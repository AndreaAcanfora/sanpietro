import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Animator } from '../anims';
import { characterById, characterUrl, loadTemplate } from '../characters';
import { Mode } from '../player';
import { nameSprite } from '../players';
import { Allies, ALLY, type AllyKind } from './allies';
import { bake, type Baked } from './body';
import { Scenery } from './scenery';
import { HordeAudio } from './sound';
import { escortAfter, escortHorde, escortReward, Girl, openNear } from './escort';
import { HordeView } from './render';
import {
  cellOf, flowField, Horde, INF, makeGrid, MAX_ALIVE, MAX_PLANKS, POINTS, REPAIR_REACH, REPAIR_TIME, RUN,
  spawnGap, speedFor, WALK, waveHp, waveSize, Z, type Barricade, type Grid,
} from './sim';
import { ITEMS, itemName, priceOf, refusal, type Item, type ShopState } from './shop';
import { barricades, bounds, CHURCH, FERRY, inside, MARGIN, POLICE, PORT_SHARE, PORT_X, spawns, ZONE } from './zone';

/**
 * The zombie horde (a game mode for one player, after Call of Duty's zombies but not a copy): Agente Sanna, the
 * policeman on the corner of Piazza Carlo Emanuele, starts it. The port and the first streets up to the Piazza dei
 * 4 alberi are closed by barricades (zone.ts); wave after wave the dead come up the streets, more of them, tougher,
 * then running, tear the planks off and come for you. You shoot them for points (sim.ts POINTS), and hold E (or 🔨)
 * at a barricade to put its planks back. Die, or leave the zone, and it is over: the wave you reached is kept as
 * your record. The points are the money of the shop (U, or 🛒): first the submachine gun, then the allies who fight
 * beside you (allies.ts), up to Faris and Danilo themselves. Every fifth wave is an escort instead (escort.ts): a girl
 * waits at San Carlo and has to reach the ferry alive, with the dead coming all the way.
 *
 * Built to keep the frame rate with 150 zombies (sim.ts, body.ts, render.ts): one draw call per kind of body,
 * the way to the player worked out once for the whole horde, the far ones thinking every third frame.
 */
export interface ZombieDeps {
  scene: THREE.Scene;
  heightAt(x: number, z: number): number;
  /** a wall there (the buildings' colliders), for the grid */
  wall(x: number, z: number): boolean;
  player: { pos: THREE.Vector3; mode: Mode; fly: boolean; yaw: number };
  gun: { dead: boolean; hp: number; bite(dmg: number): void; lockSmg(on: boolean): void; give(weapon: 'smg' | 'pistol'): void };
  /** the camera, for the flames and the smoke turned to it (scenery.ts) */
  camera?: THREE.Camera;
  /** a solid for the player to walk into (the burnt cars), or r 0 to take it away (main.ts: the colliders) */
  solid?(key: string, x: number, z: number, r: number, top: number): void;
  /** an ally's shot: the tracer and the bang (main.ts shotFx) */
  shot?(from: THREE.Vector3, to: THREE.Vector3): void;
  touch: boolean;
  /** main.ts: the pause card stays away while the panel is open; closing back into the game locks the pointer */
  onPanelChange?: (open: boolean, backToGame?: boolean) => void;
  canTalk?: () => boolean;
  /** phones: lighter bodies */
  lite: boolean;
}

const at = (g: Girl) => ({ x: g.x, z: g.z });
type Phase = 'off' | 'loading' | 'break' | 'wave' | 'escort' | 'over';
const RECORD_KEY = 'sanpietro-zombie-record';
const BREAK = 9;           // seconds between two waves
const LEAVE = 6;           // seconds outside the zone before it counts as running away

export class ZombieMode {
  readonly group = new THREE.Group();
  phase: Phase = 'off';
  wave = 0;
  points = 0;
  kills = 0;
  private grid?: Grid;
  private bars: Barricade[] = [];
  private spawnAt: [number, number][] = [];
  private horde?: Horde;
  private view?: HordeView;
  private bodies?: Baked[];
  private left = 0;               // zombies of this wave still to come out
  private spawnT = 0;
  private breakT = 0;
  private fieldT = 0;
  private fieldCell = -1;
  /** the field worked out off the main thread (field.worker.ts); null: on this thread (no workers here) */
  private worker: Worker | null = null;
  private asked = false;
  private spare: Int32Array | null = null;
  private outsideT = 0;
  private repairT = 0;
  private repairHeld = false;
  private plankMesh?: THREE.InstancedMesh;
  private cop = new THREE.Group();
  private copAnim?: Animator;
  private nearCop = false;
  private ui: Record<string, HTMLElement> = {};
  private panelOpen = false;
  private shopOpen = false;
  private allies?: Allies;
  private smg = false;
  private called: AllyKind[] = [];
  private girl?: Girl;
  private girlBody = new THREE.Group();
  private girlAnim?: Animator;
  private girlLabel?: THREE.Sprite;
  private girlHp = -1;
  private beacon?: THREE.Mesh;
  private escorts = 0;
  /** the horde's prey besides the player: the allies, then the girl (sim.ts HordeWorld.others), one array kept */
  private prey: { x: number; z: number; alive: boolean }[] = [];
  readonly sound = new HordeAudio();
  private scenery?: Scenery;
  /** 0 .. 1: how far the town has turned grim (main.ts darkens the light, the fog and the sky by it) */
  mood = 0;
  /** how long the bodies took to load and bake (ms), for the probes */
  timing = { load: 0, bake: 0 };

  constructor(private d: ZombieDeps) {
    this.group.name = 'zombies';
    d.scene.add(this.group);
    this.policeman();
    this.makeUi();
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyE' && !e.repeat) {
        if (this.phase === 'wave' || this.phase === 'break' || this.phase === 'escort') { if (this.repairable()) { this.repairHeld = true; e.stopImmediatePropagation(); } }
        else if (this.nearCop && !this.panelOpen && this.d.canTalk?.() !== false) { e.stopImmediatePropagation(); this.talk(); }
      }
      if (e.code === 'KeyU' && !e.repeat && this.active && this.phase !== 'loading' && this.d.canTalk?.() !== false || e.code === 'KeyU' && this.shopOpen) {
        e.stopImmediatePropagation();
        if (this.shopOpen) this.closeShop(true); else this.openShop();
      }
      if (e.code === 'Escape' && this.panelOpen) this.close(true);
      if (e.code === 'Escape' && this.shopOpen) this.closeShop(true);
    }, true);
    addEventListener('keyup', (e) => { if (e.code === 'KeyE') this.repairHeld = false; });
  }

  get dialogOpen(): boolean { return this.panelOpen || this.shopOpen; }
  /** E is the policeman's (or the barricade's) here, not the editor's */
  get ownsE(): boolean { return this.nearCop || this.phase === 'wave' || this.phase === 'break' || this.phase === 'escort'; }
  get active(): boolean { return this.phase !== 'off' && this.phase !== 'over'; }

  // ---------------------------------------------------------------------------------------------- the policeman
  private policeman() {
    const y = this.d.heightAt(POLICE.x, POLICE.z);
    this.cop.position.set(POLICE.x, y, POLICE.z);
    const label = nameSprite('👮 Agente Sanna');
    label.position.y = 2.05;
    this.cop.add(label);
    this.group.add(this.cop);
    const c = characterById('ragazzo');
    loadTemplate(characterUrl(c.lite)).then((t) => {
      const model = cloneSkinned(t.scene);
      model.rotation.y = POLICE.heading + Math.PI;
      // the uniform: his clothes dark blue (a material of his own, the players' stays as it is)
      model.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) { const mat = (m.material as THREE.MeshStandardMaterial).clone(); mat.color = new THREE.Color(0.32, 0.4, 0.72); m.material = mat; }
      });
      this.cop.add(model);
      this.copAnim = new Animator(new THREE.AnimationMixer(model), t);
    }).catch((e) => console.warn('police', e));
  }

  // ---------------------------------------------------------------------------------------------- start and end
  private async start() {
    if (this.phase !== 'off' && this.phase !== 'over') return;
    this.phase = 'loading';
    this.sound.resume();                                // on the click that starts it: browsers allow audio then
    this.loading('Carloforte, il giorno dopo…', 0);
    try {
      if (!this.bodies) {
        const tris = this.d.lite ? 1800 : 3600;
        const t0 = performance.now();
        this.loading('I morti si alzano', 0.1);
        const [a, b] = await Promise.all(['ragazzo', 'pescatore'].map((id) => loadTemplate(characterUrl(characterById(id).lite))));
        const t1 = performance.now();
        this.bodies = [await bake(a, tris), await bake(b, tris)];
        this.timing = { load: Math.round(t1 - t0), bake: Math.round(performance.now() - t1) };
      }
      await this.build();
      this.scenery!.show(true);
      this.loading('', 1);
    } catch (e) {
      console.warn('zombies', e);
      this.loading('', 1);
      this.phase = 'off';
      this.say('Non riesco a preparare l\'orda: riprova');
      return;
    }
    this.wave = 0; this.points = 500; this.kills = 0;
    this.smg = false; this.called = []; this.escorts = 0;
    this.dropGirl();
    this.allies!.clear();
    this.d.gun.lockSmg(true);
    this.sound.ambience(true);
    for (const b of this.bars) b.planks = MAX_PLANKS;
    this.drawPlanks();
    this.nextWave();
  }

  /** the grid, the barricades, the spawn points and the ruined town of the zone, and the horde (once) */
  private async build() {
    if (!this.grid) {
      const [x0, z0, x1, z1] = bounds(ZONE, MARGIN);
      this.grid = makeGrid(x0, z0, x1, z1, (x, z) => this.d.wall(x, z) || this.d.heightAt(x, z) < 0.15);
      // the barricades the horde can reach from outside and that lead in: none in a closed courtyard
      flowField(this.grid, POLICE.x, POLICE.z);                 // from the square by the port: open ground
      const g = this.grid;
      this.bars = barricades(g, ZONE).filter((b) => {
        const mx = (b.ax + b.bx) / 2, mz = (b.az + b.bz) / 2;
        let nx = -(b.bz - b.az), nz = b.bx - b.ax; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
        const a = cellOf(g, mx + nx * 2, mz + nz * 2), c = cellOf(g, mx - nx * 2, mz - nz * 2);
        return a >= 0 && c >= 0 && g.dist[a] < INF && g.dist[c] < INF;
      });
      // only spawn points the horde can walk from (the field from the square is still in g.dist)
      this.spawnAt = spawns(g, ZONE, this.bars).filter(([x, z]) => { const c = cellOf(g, x, z); return c >= 0 && g.dist[c] < INF; });
      // the town after the end of the world: before the worker gets the grid, since the wrecks block their cells
      this.loading('Le strade', 0.35);
      this.scenery = new Scenery({ grid: g, zone: ZONE, bars: this.bars, heightAt: (x, z) => this.d.heightAt(x, z), lite: this.d.lite, solid: this.d.solid });
      this.group.add(this.scenery.group);
      const steps = ['Strade devastate', 'Fuochi', 'Oggetti abbandonati', 'Auto bruciate'];
      await this.scenery.build((what) => this.loading(what, 0.4 + 0.12 * steps.indexOf(what)));
      this.loading('Le palizzate', 0.9);
      this.horde = new Horde(g, this.bars);
      try {
        this.worker = new Worker(new URL('./field.worker.ts', import.meta.url), { type: 'module' });
        this.worker.postMessage({ grid: { x0: g.x0, z0: g.z0, w: g.w, h: g.h, blocked: g.blocked } });
        this.worker.onmessage = (e: MessageEvent<{ dist: Int32Array }>) => {
          // the new field in, the old one back to the worker next time
          this.spare = this.grid!.dist; this.grid!.dist = e.data.dist; this.asked = false;
        };
        this.worker.onerror = () => { this.worker = null; this.asked = false; };
      } catch { this.worker = null; }
      this.view = new HordeView(this.bodies!, this.horde.cap);
      this.group.add(this.view.group);
      this.makePlanks();
      this.allies = new Allies({
        horde: this.horde,
        heightAt: (x, z) => this.d.heightAt(x, z),
        // they stay inside the barricades, and walk around the walls
        blocked: (x, z) => { const c = cellOf(g, x, z); return c < 0 || g.blocked[c] === 1 || !inside(ZONE, x, z); },
        player: this.d.player.pos,
        felled: () => { this.kills++; this.points += POINTS.kill; },
        blow: (x, z, heavy) => { const [d, pan] = this.where(x, z); this.sound.blow(d, pan, heavy); },
        shot: (a, b) => this.d.shot?.(a, b),
        gone: (text) => this.say(text, 4, true),
      });
      this.group.add(this.allies.group);
    }
    const h = this.horde!;
    for (let i = 0; i < h.cap; i++) h.state[i] = Z.Free;
  }

  private nextWave() {
    this.wave++;
    this.left = waveSize(this.wave);
    this.phase = 'break';
    this.breakT = this.wave === 1 ? 4 : BREAK;
    this.say(`Ondata ${this.wave}`, 3);
    // a breath between two waves: the allies get a quarter of their health back
    for (const a of this.allies?.list ?? []) if (a.alive) a.hp = Math.min(a.spec.hp, a.hp + a.spec.hp * 0.25);
  }

  private end(why: string) {
    this.phase = 'over';
    let rec = 0;
    try { rec = Number(localStorage.getItem(RECORD_KEY)) || 0; if (this.wave > rec) localStorage.setItem(RECORD_KEY, String(this.wave)); } catch { /* private */ }
    const best = this.wave > rec ? ' · 🏆 nuovo record!' : rec ? ` · record: ondata ${rec}` : '';
    this.ui.over.innerHTML = `<b>${why}</b><p>Sei arrivato all'ondata <b>${this.wave}</b> con ${this.kills} zombie abbattuti${best}</p>` +
      `<p>Torna dall'Agente Sanna per riprovare.</p><button id="zm-over-close">OK</button>`;
    this.ui.over.hidden = false;
    this.ui.over.querySelector('#zm-over-close')!.addEventListener('click', () => { this.ui.over.hidden = true; });
    setTimeout(() => { this.ui.over.hidden = true; }, 9000);
    const h = this.horde;
    if (h) for (let i = 0; i < h.cap; i++) if (h.state[i] !== Z.Free && h.state[i] !== Z.Dying) { h.state[i] = Z.Dying; h.t[i] = 0; }
    this.ui.hud.hidden = true;
    this.ui.fix.hidden = true;
    this.ui.shopBtn.hidden = true;
    if (this.shopOpen) this.closeShop(false);
    this.allies?.clear();
    this.dropGirl();
    this.scenery?.show(false);
    this.sound.ambience(false);
    this.d.gun.lockSmg(false);
    if (this.d.touch) this.d.gun.give('pistol');
  }

  // ---------------------------------------------------------------------------------------------- shots
  /** the zombies a shot can hit (gunplay.ts npcs): their feet, a little forward (they stoop) */
  targets(): { id: string; name: string; x: number; y: number; z: number }[] {
    const h = this.horde;
    if (!h || !this.active) return [];
    const out = [];
    for (let i = 0; i < h.cap; i++) {
      const s = h.state[i];
      if (s < Z.Walk || s > Z.Bite) continue;
      out.push({ id: `z:${i}`, name: 'uno zombie', x: h.x[i] - Math.sin(h.yaw[i]) * 0.18, y: h.y[i] - 0.12, z: h.z[i] - Math.cos(h.yaw[i]) * 0.18 });
    }
    return out;
  }
  /** a zombie hit: points, and whether it fell */
  hit(id: string, dmg: number, part?: string): boolean {
    const h = this.horde;
    if (!h || !id.startsWith('z:')) return false;
    const i = Number(id.slice(2));
    this.points += POINTS.hit;
    const fell = h.hurt(i, dmg);
    if (fell) { this.kills++; this.points += POINTS.kill + (part === 'head' ? POINTS.head : 0); }
    return fell;
  }

  // ---------------------------------------------------------------------------------------------- every frame
  update(dt: number): void {
    const p = this.d.player.pos;
    // the town turns grim over a few seconds when the horde starts, and comes back when it is over
    const want = this.phase === 'off' || this.phase === 'over' ? 0 : this.phase === 'loading' ? 0.6 : 1;
    this.mood += Math.max(-dt / 4, Math.min(dt / 3, want - this.mood));
    const vig = this.ui.vignette;
    if (this.mood > 0.01) { vig.hidden = false; const o = (this.mood * 0.9).toFixed(2); if (vig.style.opacity !== o) vig.style.opacity = o; }
    else if (!vig.hidden) vig.hidden = true;
    if (this.d.camera) this.scenery?.update(dt, this.d.camera);
    // the policeman: idle, and E near him
    const dc = Math.hypot(p.x - POLICE.x, p.z - POLICE.z);
    this.cop.visible = dc < 300;
    if (this.cop.visible && dc < 120) this.copAnim?.update(dt, 0, Mode.Ground, 0);
    this.nearCop = dc < 3.2 && !this.active;
    this.ui.prompt.hidden = !this.nearCop || this.panelOpen;
    if (this.phase === 'off' || this.phase === 'loading') return;
    const h = this.horde!, g = this.grid!;
    if (this.phase === 'over') { h.update(dt, this.world()); this.view!.update(h); if (h.alive === 0 && ![...h.state].some((s) => s)) this.phase = 'off'; return; }
    // the field, again when the player moved to another cell or a third of a second went by
    this.fieldT -= dt;
    const pc = cellOf(g, p.x, p.z);
    if ((pc !== this.fieldCell && this.fieldT <= 0 || this.fieldT < -0.6) && !this.asked) {
      this.fieldCell = pc; this.fieldT = 0.33;
      if (this.worker) {
        this.asked = true;
        const back = this.spare; this.spare = null;
        if (back) this.worker.postMessage({ x: p.x, z: p.z, dist: back }, [back.buffer]);
        else this.worker.postMessage({ x: p.x, z: p.z });
      } else flowField(g, p.x, p.z);
    }
    // the waves
    if (this.phase === 'break') {
      this.breakT -= dt;
      if (this.breakT <= 0) { this.phase = 'wave'; this.spawnT = 0; this.sound.siren(); }
    } else if (this.phase === 'wave') {
      this.spawnT -= dt;
      if (this.left > 0 && this.spawnT <= 0 && h.alive < MAX_ALIVE && this.spawnAt.length) {
        this.spawnT = spawnGap(this.wave);
        // from the spawn points nearer the player more often (they come where the fight is)
        const s = this.pickSpawn(p.x, p.z);
        const sp = speedFor(this.wave, Math.random());
        if (h.spawn(s[0], s[1], waveHp(this.wave), sp, Math.random() < 0.5 ? 0 : 1, Math.random()) >= 0) this.left--;
      }
      if (this.left === 0 && h.alive === 0) { this.sound.toll(); if (escortAfter(this.wave)) this.startEscort(); else this.nextWave(); }
    } else if (this.phase === 'escort') this.escortStep(dt, h);
    h.update(dt, this.world());
    this.view!.update(h);
    this.allies!.update(dt);
    this.sound.update(dt, h.alive, () => this.someZombie());
    if (this.shopOpen) this.drawShop();
    // the player: dead, or gone
    if (this.d.gun.dead) { this.end('Ti hanno preso'); return; }
    const out = !inside(ZONE, p.x, p.z) && !this.d.player.fly;
    this.outsideT = out ? this.outsideT + dt : 0;
    if (this.outsideT > LEAVE) { this.end('Sei scappato dalla zona'); return; }
    // repairing
    const b = this.repairable();
    this.ui.fix.hidden = !b;
    if (b && this.d.touch) this.ui.fix.textContent = `🔨 ${b.planks}/${MAX_PLANKS}`;
    if (b && this.repairHeld) {
      this.repairT += dt;
      if (this.repairT >= REPAIR_TIME) { this.repairT = 0; b.planks++; this.points += POINTS.plank; this.drawPlanks(); this.sound.hammer(); }
    } else this.repairT = 0;
    this.hud(out);
  }

  private world() {
    const p = this.d.player.pos;
    return {
      player: { x: p.x, z: p.z, alive: !this.d.gun.dead && this.phase !== 'over' },
      ground: (x: number, z: number) => this.d.heightAt(x, z),
      bite: (dmg: number) => this.d.gun.bite(dmg),
      torn: (b: Barricade) => { this.drawPlanks(); const [d, pan] = this.where((b.ax + b.bx) / 2, (b.az + b.bz) / 2); this.sound.tear(d, pan); },
      others: this.preyList(),
      biteOther: (k: number, dmg: number) => { const n = this.allies?.list.length ?? 0; if (k < n) this.allies?.bite(k, dmg); else this.girl?.bite(dmg); },
    };
  }

  /**
   * Where the next one comes out: most from the port (the quay along the water, PORT_SHARE of them), the rest from
   * the town's streets; among those, the points nearer the player more often (they come where the fight is). A little
   * scatter around the point, but only onto open ground the horde can walk from: never inside a wall.
   */
  private pickSpawn(px: number, pz: number): [number, number] {
    const port = Math.random() < PORT_SHARE;
    let pool = this.spawnAt.filter(([x]) => (x > PORT_X) === port);
    if (!pool.length) pool = this.spawnAt;
    const w = pool.map(([x, z]) => 1 / (10 + Math.hypot(x - px, z - pz)));
    let r = Math.random() * w.reduce((a, b) => a + b, 0), s = pool[0];
    for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) { s = pool[i]; break; } }
    const g = this.grid!;
    for (let k = 0; k < 4; k++) {
      const x = s[0] + (Math.random() - 0.5) * 2.4, z = s[1] + (Math.random() - 0.5) * 2.4, c = cellOf(g, x, z);
      if (c >= 0 && !g.blocked[c] && g.dist[c] < INF) return [x, z];
    }
    return s;
  }

  /** the damaged barricade within reach, if any */
  private repairable(): Barricade | undefined {
    const p = this.d.player.pos;
    let best: Barricade | undefined, bd = REPAIR_REACH;
    for (const b of this.bars) {
      if (b.planks >= MAX_PLANKS) continue;
      const dx = b.bx - b.ax, dz = b.bz - b.az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((p.x - b.ax) * dx + (p.z - b.az) * dz) / l2));
      const d = Math.hypot(p.x - (b.ax + t * dx), p.z - (b.az + t * dz));
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  // ---------------------------------------------------------------------------------------------- the planks
  /**
   * The barricades: two squared posts set in the street, a beam along the foot, and the planks nailed across from
   * post to post, each its own width, shade and tilt, the last one a brace corner to corner. Torn off, the planks go
   * from the top down; put back, they come back in the same places. Two instanced meshes for all of them, the wood a
   * texture drawn once (grain and knots).
   */
  private postMesh?: THREE.InstancedMesh;
  private makePlanks() {
    const n = Math.max(1, this.bars.length);
    const wood = woodTexture();
    const mat = new THREE.MeshStandardMaterial({ map: wood, color: 0xffffff, roughness: 0.92 });
    const postMat = new THREE.MeshStandardMaterial({ map: wood, color: 0x8a8074, roughness: 0.95 });
    this.plankMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, n * (MAX_PLANKS + 1));
    this.postMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), postMat, n * 2);
    for (const M of [this.plankMesh, this.postMesh]) {
      M.castShadow = true; M.receiveShadow = true; M.frustumCulled = false;
      this.group.add(M);
    }
    // the posts stand for good: placed once
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    let k = 0;
    for (const [bi, b] of this.bars.entries()) {
      const yaw = Math.atan2(-(b.bz - b.az), b.bx - b.ax);
      for (const t of [0, 1]) {
        const x = t ? b.bx : b.ax, z = t ? b.bz : b.az, lean = Math.sin(bi * 5.3 + t * 2.1) * 0.04;
        m.compose(v.set(x, this.d.heightAt(x, z) + 1.05, z), q.setFromEuler(e.set(lean, yaw, lean * 0.5)), sc.set(0.16, 2.1, 0.16));
        this.postMesh.setMatrixAt(k++, m);
      }
    }
    this.postMesh.count = k;
    this.postMesh.instanceMatrix.needsUpdate = true;
  }
  /** each barricade's beam and as many planks as it has left */
  private drawPlanks() {
    const M = this.plankMesh;
    if (!M) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const col = new THREE.Color();
    let k = 0;
    for (const [bi, b] of this.bars.entries()) {
      const len = Math.hypot(b.bx - b.ax, b.bz - b.az), yaw = Math.atan2(-(b.bz - b.az), b.bx - b.ax);
      const mx = (b.ax + b.bx) / 2, mz = (b.az + b.bz) / 2, y = this.d.heightAt(mx, mz);
      // the beam along the foot: always there (they tear the planks, not the frame)
      m.compose(v.set(mx, y + 0.12, mz), q.setFromEuler(e.set(0, yaw, 0)), sc.set(len + 0.2, 0.22, 0.2));
      M.setMatrixAt(k, m); M.setColorAt(k++, col.setRGB(0.55, 0.5, 0.45));
      for (let i = 0; i < b.planks; i++) {
        const r = Math.sin(bi * 12.9898 + i * 78.233) * 43758.5453, f = r - Math.floor(r);   // a steady random per plank
        const shade = 0.62 + f * 0.38;
        col.setRGB(shade, shade * (0.9 + f * 0.06), shade * 0.82);
        if (i === MAX_PLANKS - 1) {
          // the brace: corner to corner across the others, a little in front of them
          const h = 1.6, d = Math.hypot(len, h), tilt = Math.atan2(h, len) * (bi % 2 ? 1 : -1);
          m.compose(v.set(mx, y + 0.35 + h / 2, mz), q.setFromEuler(e.set(0, yaw, tilt)), sc.set(d + 0.1, 0.17, 0.05));
          // pushed out of the planks' plane, towards the outside of the zone
          const nx = Math.sin(yaw), nz = Math.cos(yaw);
          const out = inside(ZONE, mx + nx, mz + nz) ? -0.06 : 0.06;
          m.elements[12] += nx * out; m.elements[14] += nz * out;
        } else {
          const tilt = (f - 0.5) * 0.16, width = 0.2 + f * 0.1, over = 0.15 + f * 0.25;
          m.compose(v.set(mx, y + 0.45 + i * 0.4, mz), q.setFromEuler(e.set(0, yaw, tilt)), sc.set(len + over, width, 0.035 + f * 0.02));
        }
        M.setMatrixAt(k, m); M.setColorAt(k++, col);
      }
    }
    M.count = k;
    M.instanceMatrix.needsUpdate = true;
    if (M.instanceColor) M.instanceColor.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------------------------- the panel and the hud
  private makeUi() {
    const el = (id: string, cls = '') => { const e = document.createElement('div'); e.id = id; if (cls) e.className = cls; e.hidden = true; document.body.appendChild(e); return e; };
    const prompt = document.createElement('button');
    prompt.id = 'zm-prompt';
    prompt.hidden = true;
    prompt.textContent = this.d.touch ? '💬 Parla con l\'Agente Sanna' : '💬 Premi E per parlare con l\'Agente Sanna';
    prompt.addEventListener('click', () => this.talk());
    document.body.appendChild(prompt);
    this.ui.prompt = prompt;
    this.ui.panel = el('zm-panel');
    this.ui.hud = el('zm-hud');
    this.ui.big = el('zm-big');
    this.ui.over = el('zm-over');
    this.ui.loading = el('zm-loading');
    this.ui.vignette = el('zm-vignette');
    const fix = document.createElement('button');
    fix.id = 'zm-fix';
    fix.hidden = true;
    fix.textContent = this.d.touch ? '🔨' : 'Tieni premuto E per riparare la palizzata';
    if (this.d.touch) {
      fix.addEventListener('touchstart', (e) => { e.preventDefault(); this.repairHeld = true; }, { passive: false });
      fix.addEventListener('touchend', (e) => { e.preventDefault(); this.repairHeld = false; });
    }
    document.body.appendChild(fix);
    this.ui.fix = fix;
    this.ui.shop = el('zm-shop');
    const shopBtn = document.createElement('button');
    shopBtn.id = 'zm-shopbtn';
    shopBtn.hidden = true;
    shopBtn.textContent = this.d.touch ? '🛒' : '🛒 U';
    shopBtn.addEventListener('click', () => (this.shopOpen ? this.closeShop(true) : this.openShop()));
    document.body.appendChild(shopBtn);
    this.ui.shopBtn = shopBtn;
    this.ui.shop.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      if (b.dataset.item) this.buy(b.dataset.item as Item);
      else this.closeShop(true);
    });
  }
  /** the loading card while the horde and its town are made: what it is on, and how far (1: gone) */
  private loading(what: string, done: number) {
    const el = this.ui.loading;
    if (done >= 1) { el.hidden = true; return; }
    el.innerHTML = `<b>🧟 Arriva l'orda</b><p>${what}</p><div class="bar"><i style="width:${Math.round(done * 100)}%"></i></div>`;
    el.hidden = false;
  }
  private bigT?: ReturnType<typeof setTimeout>;
  private say(text: string, seconds = 2.5, small = false) {
    this.ui.big.textContent = text;
    this.ui.big.classList.toggle('small', small);
    this.ui.big.hidden = false;
    clearTimeout(this.bigT);
    this.bigT = setTimeout(() => { this.ui.big.hidden = true; }, seconds * 1000);
  }
  private hud(out: boolean) {
    const h = this.horde!;
    const left = this.left + h.alive;
    const next = this.phase === 'break' ? ` · prossima tra ${Math.ceil(this.breakT)} s` : ` · 🧟 ${left}`;
    const g = this.girl;
    if (this.phase === 'escort' && g) {
      const what = g.state === 'wait' ? `vai a prenderla a <b>${CHURCH.name}</b>` : `🚢 traghetto a <b>${Math.round(g.toGo)} m</b>`;
      this.ui.hud.innerHTML = `🚨 Scorta · ${what} · ❤️ ${Math.ceil(g.hp)} · 💰 <b>${this.points}</b>` + (out ? ' · <span class="warn">torna nella zona!</span>' : '');
      this.ui.hud.hidden = false; this.ui.shopBtn.hidden = false;
      return;
    }
    this.ui.hud.innerHTML = `Ondata <b>${this.wave}</b>${next} · 💰 <b>${this.points}</b>` + (out ? ' · <span class="warn">torna nella zona!</span>' : '');
    this.ui.hud.hidden = false;
    this.ui.shopBtn.hidden = false;
  }
  private talk() {
    this.d.onPanelChange?.(true);
    if (document.pointerLockElement) document.exitPointerLock();
    let rec = 0;
    try { rec = Number(localStorage.getItem(RECORD_KEY)) || 0; } catch { /* private */ }
    this.ui.panel.innerHTML = `<h3>👮 Agente Sanna</h3>` +
      `<p>«Stanno arrivando dal paese: non li fermiamo più. Tieni il porto fino alla <b>Piazza dei 4 alberi</b>: ` +
      `le palizzate reggono poco, ripara le assi (tieni premuto <b>E</b>) e spara alla testa. Ogni zombie abbattuto sono soldi.»</p>` +
      (rec ? `<p>🏆 Il tuo record: ondata <b>${rec}</b></p>` : '') +
      `<div class="row"><button id="zm-go">🧟 Difendi il porto</button><button id="zm-close">Chiudi</button></div>`;
    this.ui.panel.hidden = false;
    this.panelOpen = true;
    this.ui.panel.querySelector('#zm-go')!.addEventListener('click', () => { this.close(true); void this.start(); });
    this.ui.panel.querySelector('#zm-close')!.addEventListener('click', () => this.close(true));
  }
  private close(back: boolean) {
    this.ui.panel.hidden = true;
    this.panelOpen = false;
    this.d.onPanelChange?.(false, back);
  }

  // ---------------------------------------------------------------------------------------------- the escort
  private startEscort() {
    const g = this.grid!;
    const at = openNear(g, CHURCH.x, CHURCH.z) ?? [CHURCH.x, CHURCH.z];
    this.escorts++;
    this.girl = new Girl(at[0], at[1], FERRY);
    this.left = escortHorde(this.escorts);
    this.spawnT = 6;                                    // a moment to start running
    this.phase = 'escort';
    this.girlHp = -1;
    this.showGirl();
    this.say('🚨 Salva la ragazza a San Carlo!', 3.5, true);
  }
  private escortStep(dt: number, h: Horde) {
    const girl = this.girl!, p = this.d.player.pos;
    const was = girl.state;
    girl.update(dt, this.grid!, p.x, p.z);
    if (was === 'wait' && girl.state === 'follow') this.say('«Portami al traghetto!»', 2.5, true);
    // the dead keep coming while she walks, a little slower than in a wave
    this.spawnT -= dt;
    if (this.left > 0 && this.spawnT <= 0 && h.alive < MAX_ALIVE && this.spawnAt.length) {
      this.spawnT = spawnGap(this.wave) * 1.4;
      const s = this.pickSpawn(girl.x, girl.z);
      if (h.spawn(s[0], s[1], waveHp(this.wave), speedFor(this.wave, Math.random()), Math.random() < 0.5 ? 0 : 1, Math.random()) >= 0) this.left--;
    }
    // her body
    this.girlBody.position.set(girl.x, this.d.heightAt(girl.x, girl.z), girl.z);
    this.girlBody.rotation.y = girl.yaw;
    this.girlAnim?.update(dt, girl.speed, Mode.Ground, 0);
    const hp = Math.ceil(girl.hp);
    if (this.girlLabel && hp !== this.girlHp) {
      this.girlHp = hp;
      const s = nameSprite(`👧 Giulia · ❤️ ${hp}`);
      (this.girlLabel.material as THREE.SpriteMaterial).map?.dispose();
      this.girlLabel.material = s.material;
    }
    if (this.beacon) {
      const to = girl.state === 'wait' ? at(girl) : FERRY;
      this.beacon.position.set(to.x, this.d.heightAt(to.x, to.z) + 15, to.z);
      (this.beacon.material as THREE.MeshBasicMaterial).opacity = 0.28 + 0.12 * Math.sin(performance.now() / 300);
    }
    if (girl.state === 'saved') {
      const r = escortReward(this.escorts);
      this.points += r;
      for (const b of this.bars) b.planks = MAX_PLANKS;   // the town thanks you: the barricades are put back
      this.drawPlanks();
      this.dropGirl();
      this.nextWave();
      this.say(`🚢 Salvata! +${r} 💰`, 4, true);
      this.sound.sting(true);       // over the next wave's number: the HUD shows that
    } else if (girl.state === 'lost') {
      this.dropGirl();
      this.nextWave();
      this.say('💀 Hanno preso Giulia', 4, true);
      this.sound.sting(false);
    }
  }
  private showGirl() {
    const g = this.girl!;
    if (!this.girlLabel) {
      this.girlLabel = nameSprite('👧 Giulia');
      this.girlLabel.position.y = 2.0;
      this.girlBody.add(this.girlLabel);
      const c = characterById('manager');
      loadTemplate(characterUrl(c.lite)).then((t) => {
        const model = cloneSkinned(t.scene);
        model.rotation.y = Math.PI;
        this.girlBody.add(model);
        this.girlAnim = new Animator(new THREE.AnimationMixer(model), t);
      }).catch((e) => console.warn('girl', e));
      // a column of light over where to go: the church, then the ferry
      this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 30, 16, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x6fd3ff, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
      this.beacon.frustumCulled = false;
    }
    this.girlBody.position.set(g.x, this.d.heightAt(g.x, g.z), g.z);
    this.group.add(this.girlBody);
    this.group.add(this.beacon!);
  }
  private dropGirl() {
    this.girl = undefined;
    this.group.remove(this.girlBody);
    if (this.beacon) this.group.remove(this.beacon);
  }
  private preyList() {
    this.prey.length = 0;
    for (const a of this.allies?.list ?? []) this.prey.push(a);
    if (this.girl) this.prey.push(this.girl);
    return this.prey;
  }
  /** for tests: skip to the escort */
  debugEscort() { if (this.active && this.grid) this.startEscort(); }

  // ---------------------------------------------------------------------------------------------- the shop
  private shopState(): ShopState {
    return { points: this.points, smg: this.smg, allies: (this.allies?.list ?? []).filter((a) => a.alive).map((a) => a.kind), called: this.called };
  }
  private openShop() {
    if (!this.active || this.phase === 'loading') return;
    this.shopOpen = true;
    this.d.onPanelChange?.(true);
    if (document.pointerLockElement) document.exitPointerLock();
    this.ui.shop.hidden = false;
    this.shopKey = '';
    this.drawShop();
  }
  private closeShop(back: boolean) {
    this.shopOpen = false;
    this.ui.shop.hidden = true;
    this.d.onPanelChange?.(false, back);
  }
  private shopKey = '';
  /** the list, again only when something it shows changed (the points go up while it is open: the horde keeps coming) */
  private drawShop() {
    const s = this.shopState();
    const rows = ITEMS.map((it) => ({ it, name: itemName(it, s), price: priceOf(it, s), no: refusal(it, s) }));
    const key = this.points + '|' + rows.map((r) => r.name + r.no).join('|');
    if (key === this.shopKey) return;
    this.shopKey = key;
    const what = (it: Item) => it === 'smg' ? 'raffiche da 30 colpi' + (this.d.touch ? '' : ' (rotella)')
      : ALLY[it].move === 'shoot' ? 'spara agli zombie vicini' : ALLY[it].move === 'punch' ? 'pugni' + (ALLY[it].cleave > 1 ? ' che ne abbattono tre' : '')
        : 'calci' + (ALLY[it].cleave > 1 ? ' che ne abbattono tre' : '');
    this.ui.shop.innerHTML = `<h3>🛒 Negozio · 💰 ${this.points}</h3>` +
      rows.map((r) => `<button data-item="${r.it}"${r.no ? ' disabled' : ''}><span>${r.name}<small>${what(r.it)}</small></span>` +
        `<b>${r.no ?? r.price + ' 💰'}</b></button>`).join('') +
      `<button class="close">Chiudi</button>`;
  }
  private buy(it: Item) {
    const s = this.shopState();
    if (refusal(it, s)) return;
    this.points -= priceOf(it, s);
    if (it === 'smg') {
      this.smg = true;
      this.d.gun.lockSmg(false);
      this.d.gun.give('smg');
      this.say('🔫 Mitra!', 2, true);
    } else {
      if (ALLY[it].unique && !this.called.includes(it)) this.called.push(it);
      const p = this.d.player.pos, a = Math.random() * Math.PI * 2;
      void this.allies!.add(it, p.x + Math.cos(a) * 1.5, p.z + Math.sin(a) * 1.5);
      this.say(it === 'faris' ? '💪 Arriva Faris!' : it === 'danilo' ? '🦵 Arriva Danilo!' : `${ALLY[it].label} è con te`, 2.5, true);
    }
    this.drawShop();
  }

  /** distance (m) and stereo pan (-1 left .. 1 right) of a point, from the player's view */
  private where(x: number, z: number): [number, number] {
    const p = this.d.player.pos, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz) || 1;
    const yaw = this.d.player.yaw;
    return [d, (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d];
  }
  /** a random zombie on its feet within 40 m, for a groan (a few tries, no list made) */
  private someZombie(): { d: number; pan: number } | null {
    const h = this.horde!;
    for (let k = 0; k < 12; k++) {
      const i = (Math.random() * h.cap) | 0, s = h.state[i];
      if (s < Z.Walk || s > Z.Bite) continue;
      const [d, pan] = this.where(h.x[i], h.z[i]);
      if (d < 40) return { d, pan };
    }
    return null;
  }

  /** every zombie on its feet, for the minimap's red dots (main.ts) */
  eachZombie = (each: (x: number, z: number) => void) => {
    const h = this.horde;
    if (!h || this.phase === 'off') return;
    for (let i = 0; i < h.cap; i++) { const s = h.state[i]; if (s >= Z.Walk && s <= Z.Bite) each(h.x[i], h.z[i]); }
  };

  /** for tests and screenshots: how many are drawn, and how many triangles */
  stats() { return { ...this.timing, alive: this.horde?.alive ?? 0, triangles: this.view?.triangles ?? 0, barricades: this.bars.length, spawns: this.spawnAt.length }; }
  /** for tests: a wave of n at once */
  debugWave(n: number) { if (!this.horde) return; for (let k = 0; k < n; k++) { const s = this.spawnAt[k % this.spawnAt.length]; this.horde.spawn(s[0] + Math.random() * 3, s[1] + Math.random() * 3, 1e6, Math.random() < 0.5 ? WALK : RUN, k % 2, Math.random()); } }
  get dbgStart() { return () => this.start(); }
}

/** weathered planks: a pale grey-brown grain with darker streaks and a knot or two, drawn once on a canvas */
let woodTex: THREE.Texture | undefined;
function woodTexture(): THREE.Texture {
  if (woodTex) return woodTex;
  if (typeof document === 'undefined') return woodTex = new THREE.Texture();
  const W = 256, H = 64, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#9a7f62'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 70; i++) {                         // the grain along the plank
    const y = Math.random() * H, a = 0.05 + Math.random() * 0.12;
    g.strokeStyle = Math.random() < 0.5 ? `rgba(60,40,25,${a})` : `rgba(200,180,150,${a})`;
    g.lineWidth = 0.5 + Math.random() * 1.6;
    g.beginPath(); g.moveTo(0, y);
    for (let x = 0; x <= W; x += 16) g.lineTo(x, y + Math.sin(x * 0.03 + i) * 1.5);
    g.stroke();
  }
  for (let i = 0; i < 3; i++) {                          // knots
    const x = 30 + Math.random() * (W - 60), y = 12 + Math.random() * (H - 24);
    const r = g.createRadialGradient(x, y, 0, x, y, 7);
    r.addColorStop(0, 'rgba(50,30,18,.9)'); r.addColorStop(1, 'rgba(50,30,18,0)');
    g.fillStyle = r; g.beginPath(); g.ellipse(x, y, 9, 5, 0, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = 'rgba(30,20,12,.35)'; g.fillRect(0, 0, W, 3); g.fillRect(0, H - 3, W, 3);   // worn edges
  woodTex = new THREE.CanvasTexture(cv);
  woodTex.colorSpace = THREE.SRGBColorSpace;
  woodTex.anisotropy = 4;
  return woodTex;
}
