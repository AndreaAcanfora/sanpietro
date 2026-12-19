import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Animator } from '../anims';
import { characterById, characterUrl, loadTemplate } from '../characters';
import { Mode } from '../player';
import { nameSprite } from '../players';
import { Allies, ALLY, type AllyKind } from './allies';
import { bake, type Baked } from './body';
import { carHitsPerson, runOverDamage } from '../runover';
import { clampToPost, MOUNT_REACH, Posts, type Post } from './posts';
import { Scenery } from './scenery';
import { HordeAudio } from './sound';
import { noiseBehind, noisePan } from '../positional';
import { HordeView } from './render';
import { applyHorde, chaseTarget, easeHorde, encodeHorde, hordeCentre, makeMirror, SNAP_HZ, type Mirror } from './coop';
import { esc } from '../sync';
import {
  cellOf, DOG, dogHp, dogsIn, dogSpeed, flowField, Horde, INF, makeGrid, MAX_ALIVE, MAX_PLANKS, POINTS, REPAIR_REACH, REPAIR_TIME, RUN,
  spawnGap, speedFor, WALK, waveHp, waveSize, Z, type Barricade, type Grid,
} from './sim';
import { ITEMS, itemName, priceOf, refusal, type Item, type ShopState } from './shop';
import { barricades, bounds, inside, MARGIN, POLICE, PORT_SHARE, PORT_X, spawns, ZONE } from './zone';

/**
 * The zombie horde (a game mode for one player, after Call of Duty's zombies but not a copy): Agente Sanna, the
 * policeman on the corner of Piazza Carlo Emanuele, starts it. The port and the first streets up to the Piazza dei
 * 4 alberi are closed by barricades (zone.ts); wave after wave the dead come up the streets, more of them, tougher,
 * then running, tear the planks off and come for you. You shoot them for points (sim.ts POINTS), and hold E (or 🔨)
 * at a barricade to put its planks back. Die, or leave the zone, and it is over: the wave you reached is kept as
 * your record. The points are the money of the shop (U, or 🛒), which sells the submachine gun. No NPCs in the
 * mission (Andrea): no allies to buy, no escort, and Sanna himself is gone once the horde starts; main.ts also
 * empties the town of its people and locks free-fly and peaceful mode while it lasts (rules.ts).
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
  gun: {
    dead: boolean; hp: number; bite(dmg: number): void; lockSmg(on: boolean): void; give(weapon: 'smg' | 'pistol'): void;
    /** the Gatling in the submachine gun's place, manning a post, and how steady the aim is (gunplay.ts) */
    setGatling(on: boolean): void; mount(on: boolean): void; spreadScale: number;
  };
  /** the shop's motorbike: put it down at (x, z) facing yaw (false while its model still loads), and whether it still runs */
  /** the zombie co-op (coop.ts): the other players of the room and the line to them (null: no server, solo only) */
  coop?: {
    id(): string | undefined;
    players(): { id: string; name: string; x: number; z: number; dead: boolean }[];
    host(): { id: string; name: string } | null;
    send(m: Record<string, unknown>): void;
    listen(f: (m: Record<string, unknown>) => void): void;
  };
  moto?: { spawn(x: number, z: number, yaw: number): boolean; alive(): boolean };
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
  /** main.ts: the mission started (true) or is over (false): empty the town, lock fly/peaceful (rules.ts) */
  onActiveChange?: (active: boolean) => void;
  /** first <-> third person (the V key everywhere, 👁 on phones): the horde shows a button for it */
  toggleView?: () => void;
  /** phones: lighter bodies */
  lite: boolean;
}

type Phase = 'off' | 'loading' | 'break' | 'wave' | 'over';
const RECORD_KEY = 'sanpietro-zombie-record';
const BREAK = 9;           // seconds between two waves
/** the aim in the horde: the game's own spread times this (the mode's weapons are steadier than in the shoot-out) */
const SPREAD = 0.4;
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
  private smg = false;
  private gatling = false;
  private allies?: Allies;
  private posts?: Posts;
  private called: AllyKind[] = [];
  /** the Gatling post being manned */
  private mounted?: Post;
  private leftDogs = 0;
  /** solo, hosting the horde for the others, or a guest drawing the host's horde (coop.ts) */
  role: 'solo' | 'host' | 'guest' = 'solo';
  /** the players who joined our horde (host side) */
  private members = new Map<string, { down: boolean }>();
  private remote: { id: string; x: number; z: number; alive: boolean }[] = [];
  private snapT = 0;
  private mirror?: Mirror;
  /** the zombies still to put down, as the host last said (guest side) */
  private coopLeft = 0;
  private chase?: string;
  private dogT = 0;
  private dogBarkT = 0;
  /** the horde's prey besides the player: the allies, then the posts (sim.ts HordeWorld.others), one array kept */
  private prey: { x: number; z: number; alive: boolean }[] = [];
  /** zombies a vehicle ran over a moment ago (they are not hit again at once) */
  private runCool = new Float32Array(200);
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
    d.coop?.listen((m) => this.onCoop(m));
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyE' && !e.repeat) {
        if (this.active && this.phase !== 'loading' && this.tryMount()) { e.stopImmediatePropagation(); return; }
        if (this.phase === 'wave' || this.phase === 'break') { if (this.repairable()) { this.repairHeld = true; e.stopImmediatePropagation(); } }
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
  get ownsE(): boolean { return this.nearCop || !!this.mounted || this.phase === 'wave' || this.phase === 'break'; }
  get active(): boolean { return this.phase !== 'off' && this.phase !== 'over'; }
  /** playing with others: the players cannot shoot each other (main.ts) */
  get friendly(): boolean { return this.active && this.role !== 'solo'; }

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
  private async start(role: 'solo' | 'host' | 'guest' = 'solo') {
    if (this.phase !== 'off' && this.phase !== 'over') return;
    this.role = role;
    this.members.clear();
    this.phase = 'loading';
    this.d.onActiveChange?.(true);   // from the click: no NPCs, no fly, no peaceful (rules.ts)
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
      this.role = 'solo';
      this.d.onActiveChange?.(false);
      this.say('Non riesco a preparare l\'orda: riprova');
      return;
    }
    this.wave = 0; this.points = 500; this.kills = 0;
    this.smg = false; this.gatling = false; this.called = []; this.mounted = undefined;
    this.allies!.clear(); this.posts!.clear();
    this.d.gun.setGatling(false);
    this.d.gun.spreadScale = SPREAD;
    this.d.gun.lockSmg(true);
    this.sound.ambience(true);
    for (const b of this.bars) b.planks = MAX_PLANKS;
    this.drawPlanks();
    this.fenceSolids(true);
    this.mirror = makeMirror(this.horde!.cap);
    this.snapT = 0; this.coopLeft = 0; this.chase = undefined;
    if (role === 'host') this.d.coop?.send({ k: 'host' });
    if (role === 'guest') { this.phase = 'break'; this.breakT = 0; this.d.coop?.send({ k: 'join', on: true }); this.say('Ti unisci alla partita…', 3); }
    else this.nextWave();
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
      this.posts = new Posts({ heightAt: (x, z) => this.d.heightAt(x, z), gone: (text) => this.say(text, 3.5, true) });
      this.group.add(this.posts.group);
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
    this.leftDogs = dogsIn(this.wave);
    this.dogT = 7 + Math.random() * 5;
    if (this.leftDogs) setTimeout(() => { if (this.active && this.phase !== 'loading') this.say(`🐕 Ondata ${this.wave}: i cani infernali`, 2.6, true); }, 3000);
    // a breath between two waves: the allies get a quarter of their health back
    for (const a of this.allies?.list ?? []) if (a.alive) a.hp = Math.min(a.spec.hp, a.hp + a.spec.hp * 0.25);
  }

  private end(why: string) {
    if (this.role === 'host') { this.tell('over', { why }); this.d.coop?.send({ k: 'end' }); }
    else if (this.role === 'guest') this.d.coop?.send({ k: 'join', on: false });
    this.members.clear();
    this.phase = 'over';
    this.d.onActiveChange?.(false);   // the town, free-fly and the peaceful preference come back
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
    this.ui.mount.hidden = true;
    this.ui.shopBtn.hidden = true;
    this.ui.viewBtn.hidden = true;
    if (this.shopOpen) this.closeShop(false);
    this.dismount();
    this.allies?.clear();
    this.posts?.clear();
    this.fenceSolids(false);
    this.d.gun.setGatling(false);
    this.d.gun.spreadScale = 1;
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
      const dog = h.variant[i] === DOG;
      out.push({ id: `z:${i}`, name: dog ? 'un cane infernale' : 'uno zombie', x: h.x[i] - Math.sin(h.yaw[i]) * (dog ? 0 : 0.18), y: h.y[i] - (dog ? 0.75 : 0.12), z: h.z[i] - Math.cos(h.yaw[i]) * 0.18 });
    }
    return out;
  }
  /** a zombie hit: points, and whether it fell */
  hit(id: string, dmg: number, part?: string): boolean {
    const h = this.horde;
    if (!h || !id.startsWith('z:')) return false;
    const i = Number(id.slice(2));
    this.points += POINTS.hit;
    if (this.role === 'guest') { this.d.coop?.send({ k: 'hit', i, dmg: Math.round(dmg), part }); return false; }   // the host's horde takes it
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
    this.cop.visible = dc < 300 && !this.active;   // Sanna starts it, then he is gone like every NPC
    if (this.cop.visible && dc < 120) this.copAnim?.update(dt, 0, Mode.Ground, 0);
    this.nearCop = dc < 3.2 && !this.active;
    this.ui.prompt.hidden = !this.nearCop || this.panelOpen;
    if (this.phase === 'off' || this.phase === 'loading') return;
    const h = this.horde!, g = this.grid!;
    if (this.phase === 'over') { h.update(dt, this.world()); this.view!.update(h); if (h.alive === 0 && ![...h.state].some((s) => s)) { this.phase = 'off'; this.role = 'solo'; } return; }
    if (this.role === 'guest') {
      if (this.phase === 'break') this.breakT = Math.max(0, this.breakT - dt);
      easeHorde(h, this.mirror!, dt, (x, z) => this.d.heightAt(x, z));
      this.view!.update(h);
      for (let i = 0; i < this.runCool.length; i++) if (this.runCool[i] > 0) this.runCool[i] -= dt;
      this.sound.update(dt, h.alive, () => this.someZombie());
      if (this.shopOpen) this.drawShop();
      this.tail(dt, p);
      return;
    }
    this.remote = this.remoteList();
    // who the horde chases: the player nearest to it (one of us, or a friend)
    const tgt = chaseTarget([{ id: 'me', x: p.x, z: p.z }, ...this.remote.filter((r) => r.alive)], hordeCentre(h), this.chase) ?? { id: 'me', x: p.x, z: p.z };
    this.chase = tgt.id;
    // the field, again when the player moved to another cell or a third of a second went by
    this.fieldT -= dt;
    const pc = cellOf(g, tgt.x, tgt.z);
    if ((pc !== this.fieldCell && this.fieldT <= 0 || this.fieldT < -0.6) && !this.asked) {
      this.fieldCell = pc; this.fieldT = 0.33;
      if (this.worker) {
        this.asked = true;
        const back = this.spare; this.spare = null;
        if (back) this.worker.postMessage({ x: tgt.x, z: tgt.z, dist: back }, [back.buffer]);
        else this.worker.postMessage({ x: tgt.x, z: tgt.z });
      } else flowField(g, tgt.x, tgt.z);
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
        const s = this.pickSpawn(tgt.x, tgt.z);
        const sp = speedFor(this.wave, Math.random());
        if (h.spawn(s[0], s[1], waveHp(this.wave), sp, Math.random() < 0.5 ? 0 : 1, Math.random()) >= 0) this.left--;
      }
      // the hellhounds: a pack of one to three at a time, out of the spawn points, every few seconds
      this.dogT -= dt;
      if (this.leftDogs > 0 && this.dogT <= 0 && h.alive < MAX_ALIVE && this.spawnAt.length) {
        this.dogT = 3 + Math.random() * 5;
        const pack = Math.min(this.leftDogs, 1 + ((Math.random() * 3) | 0));
        for (let k = 0; k < pack; k++) {
          const s = this.pickSpawn(tgt.x, tgt.z);
          if (h.spawn(s[0], s[1], dogHp(this.wave), dogSpeed(this.wave, Math.random()), DOG, Math.random()) >= 0) this.leftDogs--;
        }
        const s0 = this.pickSpawn(tgt.x, tgt.z), [d, pan, behind] = this.where(s0[0], s0[1]);
        this.sound.bark(Math.min(d, 30), pan, behind);
      }
      if (this.left === 0 && this.leftDogs === 0 && h.alive === 0) { this.sound.toll(); this.nextWave(); }
    }
    h.update(dt, this.world());
    this.view!.update(h);
    this.allies!.update(dt);
    this.posts!.update();
    this.dogBarkT -= dt;
    if (this.dogBarkT <= 0) { this.dogBarkT = 2.2 + Math.random() * 2.5; this.barkNear(); }
    for (let i = 0; i < this.runCool.length; i++) if (this.runCool[i] > 0) this.runCool[i] -= dt;
    this.sound.update(dt, h.alive, () => this.someZombie());
    if (this.shopOpen) this.drawShop();
    this.snapshots(dt);
    this.tail(dt, p);
  }

  /** what is left of a frame once the horde moved: the player's own death, the zone, the barricades, the Gatling post, the HUD */
  private tail(dt: number, p: THREE.Vector3): void {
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
      if (this.repairT >= REPAIR_TIME) {
        this.repairT = 0;
        if (this.role === 'guest') this.d.coop?.send({ k: 'plank', b: this.bars.indexOf(b) });   // the host puts it back and pays us
        else { b.planks++; this.points += POINTS.plank; this.drawPlanks(); }
        this.sound.hammer();
      }
    } else this.repairT = 0;
    // manning a Gatling post: held at it, the gun turned where we look; a wrecked post, or our death, lets go
    const m = this.mounted;
    if (m) {
      if (!m.alive || this.d.gun.dead) this.dismount();
      else { const [cx, cz] = clampToPost(p.x, p.z, m); p.x = cx; p.z = cz; this.posts!.aim(m, this.d.player.yaw); }
    }
    const nearPost = !m && !b ? this.posts!.nearest(p.x, p.z) : undefined;
    this.ui.mount.hidden = !(m || nearPost);
    if (!this.ui.mount.hidden) this.ui.mount.textContent = m ? (this.d.touch ? '⬇️ Scendi' : 'Premi E per lasciare la postazione') : (this.d.touch ? '🛡️ Usa la Gatling' : 'Premi E per usare la Gatling');
    this.hud(out);
  }

  private world() {
    const p = this.d.player.pos;
    return {
      player: { x: p.x, z: p.z, alive: !this.d.gun.dead && this.phase !== 'over' },
      ground: (x: number, z: number) => this.d.heightAt(x, z),
      bite: (dmg: number) => this.d.gun.bite(dmg),
      torn: (b: Barricade) => { this.drawPlanks(); const [d, pan, behind] = this.where((b.ax + b.bx) / 2, (b.az + b.bz) / 2); this.sound.tear(d, pan, behind); },
      others: this.preyList(),
      biteOther: (k: number, dmg: number) => {
        const n = this.allies?.list.length ?? 0, m = this.posts?.list.length ?? 0;
        if (k < n) this.allies?.bite(k, dmg);
        else if (k < n + m) this.posts?.bite(k - n, dmg);
        else { const r = this.remote[k - n - m]; if (r) this.d.coop?.send({ k: 'bite', to: r.id, dmg }); }   // a friend: bitten on their own screen
      },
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

  private preyList() {
    this.prey.length = 0;
    for (const a of this.allies?.list ?? []) this.prey.push(a);
    for (const p of this.posts?.list ?? []) this.prey.push(p);
    for (const r of this.remote) this.prey.push(r);
    return this.prey;
  }

  /** a snarl from a hound within hearing, now and then (the pack is heard before it is seen) */
  private barkNear() {
    const h = this.horde;
    if (!h) return;
    for (let i = 0; i < h.cap; i++) {
      if (h.variant[i] !== DOG || h.state[i] < Z.Walk || h.state[i] > Z.Bite) continue;
      const [d, pan, behind] = this.where(h.x[i], h.z[i]);
      if (d < 60) { this.sound.bark(d, pan, behind); return; }
    }
  }

  /** man the post at hand, or let go of the one we hold; false when there is nothing to do (E goes on to the barricade) */
  private tryMount(): boolean {
    if (this.mounted) { this.dismount(); return true; }
    if (!this.active || this.d.gun.dead || this.repairable()) return false;
    const p = this.d.player.pos, post = this.posts?.nearest(p.x, p.z, MOUNT_REACH);
    if (!post) return false;
    this.mounted = post;
    this.d.gun.mount(true);
    this.say('🔥 Gatling: tieni il grilletto', 2, true);
    return true;
  }
  private dismount() {
    if (!this.mounted) return;
    this.mounted = undefined;
    this.d.gun.mount(false);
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
  private baseMesh?: THREE.InstancedMesh;
  private makePlanks() {
    const n = Math.max(1, this.bars.length);
    const wood = woodTexture();
    const mat = new THREE.MeshStandardMaterial({ map: wood, color: 0xffffff, roughness: 0.92 });
    const postMat = new THREE.MeshStandardMaterial({ map: wood, color: 0x8a8074, roughness: 0.95 });
    const stone = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.97 });
    this.plankMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, n * MAX_PLANKS);
    this.postMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), postMat, n * 4);
    this.baseMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), stone, n * 2);
    for (const M of [this.plankMesh, this.postMesh, this.baseMesh]) {
      M.castShadow = true; M.receiveShadow = true; M.frustumCulled = false;
      this.group.add(M);
    }
    // what stands for good, placed once: the low wall (a concrete block with a slab on top: nobody walks through it,
    // the dead climb it), the two end posts and two battens the boards are nailed to
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    let k = 0, kb = 0;
    for (const [bi, b] of this.bars.entries()) {
      const len = Math.hypot(b.bx - b.ax, b.bz - b.az), yaw = Math.atan2(-(b.bz - b.az), b.bx - b.ax);
      const mx = (b.ax + b.bx) / 2, mz = (b.az + b.bz) / 2, y = this.d.heightAt(mx, mz);
      const dx = (b.bx - b.ax) / (len || 1), dz = (b.bz - b.az) / (len || 1);
      const jit = Math.sin(bi * 3.7) * 0.03;
      m.compose(v.set(mx, y + 0.47, mz), q.setFromEuler(e.set(0, yaw, 0)), sc.set(len + 0.3, 0.95, 0.5));
      this.baseMesh.setMatrixAt(kb, m); this.baseMesh.setColorAt(kb++, col.setRGB(0.5 + jit, 0.49 + jit, 0.45 + jit));
      m.compose(v.set(mx, y + 0.99, mz), q.setFromEuler(e.set(0, yaw, 0)), sc.set(len + 0.4, 0.1, 0.62));
      this.baseMesh.setMatrixAt(kb, m); this.baseMesh.setColorAt(kb++, col.setRGB(0.34, 0.34, 0.33));
      for (const t of [0, 1]) {
        const x = t ? b.bx : b.ax, z = t ? b.bz : b.az, lean = Math.sin(bi * 5.3 + t * 2.1) * 0.03;
        m.compose(v.set(x, y + 1.3, z), q.setFromEuler(e.set(lean, yaw, lean * 0.5)), sc.set(0.18, 2.6, 0.18));
        this.postMesh.setMatrixAt(k++, m);
      }
      for (const f of [-0.5, 0.5]) {                 // the battens, a third of the way along either side of the middle
        const x = mx + dx * len * f * 0.62, z = mz + dz * len * f * 0.62;
        m.compose(v.set(x, y + 1.78, z), q.setFromEuler(e.set(0, yaw, 0)), sc.set(0.1, 1.5, 0.1));
        this.postMesh.setMatrixAt(k++, m);
      }
    }
    this.baseMesh.count = kb; this.baseMesh.instanceMatrix.needsUpdate = true;
    if (this.baseMesh.instanceColor) this.baseMesh.instanceColor.needsUpdate = true;
    this.postMesh.count = k;
    this.postMesh.instanceMatrix.needsUpdate = true;
  }
  /** each barricade's boards, as many as it has left: close-set, one above the other from the low wall's top; torn off from the top */
  private drawPlanks() {
    const M = this.plankMesh;
    if (!M) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const col = new THREE.Color();
    let k = 0;
    for (const [bi, b] of this.bars.entries()) {
      const len = Math.hypot(b.bx - b.ax, b.bz - b.az), yaw = Math.atan2(-(b.bz - b.az), b.bx - b.ax);
      const mx = (b.ax + b.bx) / 2, mz = (b.az + b.bz) / 2, y = this.d.heightAt(mx, mz);
      for (let i = 0; i < b.planks; i++) {
        const r = Math.sin(bi * 12.9898 + i * 78.233) * 43758.5453, f = r - Math.floor(r);   // a steady random per board
        const shade = 0.62 + f * 0.38;
        col.setRGB(shade, shade * (0.9 + f * 0.06), shade * 0.82);
        const tilt = (f - 0.5) * 0.04, over = 0.1 + f * 0.2;
        // the boards touch (0.2 apart, 0.19 high), a little out of true; on alternate sides of the battens
        const side = i % 2 ? 0.07 : -0.07;
        const nx = Math.sin(yaw), nz = Math.cos(yaw);
        m.compose(v.set(mx + nx * side, y + 1.12 + i * 0.2, mz + nz * side), q.setFromEuler(e.set(0, yaw, tilt)), sc.set(len + over, 0.19, 0.04 + f * 0.015));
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
    const mount = document.createElement('button');
    mount.id = 'zm-mount';
    mount.hidden = true;
    mount.addEventListener('click', () => this.tryMount());
    document.body.appendChild(mount);
    this.ui.mount = mount;
    this.ui.shop = el('zm-shop');
    const shopBtn = document.createElement('button');
    shopBtn.id = 'zm-shopbtn';
    shopBtn.hidden = true;
    shopBtn.textContent = this.d.touch ? '🛒' : '🛒 U';
    shopBtn.addEventListener('click', () => (this.shopOpen ? this.closeShop(true) : this.openShop()));
    document.body.appendChild(shopBtn);
    this.ui.shopBtn = shopBtn;
    const viewBtn = document.createElement('button');
    viewBtn.id = 'zm-viewbtn';
    viewBtn.hidden = true;
    viewBtn.textContent = this.d.touch ? '👁' : '👁 V';
    viewBtn.title = 'Prima / terza persona';
    viewBtn.addEventListener('click', (e) => { (e.currentTarget as HTMLElement).blur(); this.d.toggleView?.(); });
    document.body.appendChild(viewBtn);
    this.ui.viewBtn = viewBtn;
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
    const left = this.role === 'guest' ? this.coopLeft : this.left + this.leftDogs + h.alive;
    const next = this.phase === 'break' ? ` · prossima tra ${Math.ceil(this.breakT)} s` : ` · 🧟 ${left}`;
    this.ui.hud.innerHTML = `Ondata <b>${this.wave}</b>${next} · 💰 <b>${this.points}</b>` + (out ? ' · <span class="warn">torna nella zona!</span>' : '');
    this.ui.hud.hidden = false;
    this.ui.shopBtn.hidden = false;
    this.ui.viewBtn.hidden = false;
  }
  private talk() {
    this.d.onPanelChange?.(true);
    if (document.pointerLockElement) document.exitPointerLock();
    let rec = 0;
    try { rec = Number(localStorage.getItem(RECORD_KEY)) || 0; } catch { /* private */ }
    const c = this.d.coop, host = c?.host() ?? null, joinable = !!host && host.id !== c?.id(), friends = !!c && !host && c.players().length > 0;
    this.ui.panel.innerHTML = `<h3>👮 Agente Sanna</h3>` +
      `<p>«Stanno arrivando dal paese: non li fermiamo più. Tieni il porto fino alla <b>Piazza dei 4 alberi</b>: ` +
      `le palizzate reggono poco, ripara le assi (tieni premuto <b>E</b>) e spara alla testa. Ogni zombie abbattuto sono soldi: ` +
      `col negozio (<b>U</b>) ti compri il mitra, la Gatling, alleati, una moto e le postazioni. Attento ai cani.»</p>` +
      (rec ? `<p>🏆 Il tuo record: ondata <b>${rec}</b></p>` : '') +
      `<div class="row"><button id="zm-go">🧟 Difendi il porto</button>${joinable ? `<button id="zm-join">👥 Unisciti a ${esc(host!.name || 'un amico')}</button>` : friends ? '<button id="zm-coop">👥 Difendi il porto insieme</button>' : ''}<button id="zm-close">Chiudi</button></div>` +
      (joinable ? `<p><small>${esc(host!.name || 'Un amico')} sta già difendendo il porto: unendoti combattete insieme.</small></p>` : friends ? '<p><small>Insieme: gli amici nella stanza possono unirsi parlando con me. Non vi potete sparare tra voi.</small></p>' : '');
    this.ui.panel.hidden = false;
    this.panelOpen = true;
    this.ui.panel.querySelector('#zm-go')!.addEventListener('click', () => { this.close(true); void this.start(); });
    this.ui.panel.querySelector('#zm-join')?.addEventListener('click', () => { this.close(true); void this.start('guest'); });
    this.ui.panel.querySelector('#zm-coop')?.addEventListener('click', () => { this.close(true); void this.start('host'); });
    this.ui.panel.querySelector('#zm-close')!.addEventListener('click', () => this.close(true));
  }
  private close(back: boolean) {
    this.ui.panel.hidden = true;
    this.panelOpen = false;
    this.d.onPanelChange?.(false, back);
  }

  // ---------------------------------------------------------------------------------------------- the shop
  private shopState(): ShopState {
    return {
      points: this.points, smg: this.smg, gatling: this.gatling,
      allies: (this.allies?.list ?? []).filter((a) => a.alive).map((a) => a.kind), called: this.called,
      moto: this.d.moto?.alive() ?? false, posts: (this.posts?.list ?? []).filter((q) => q.alive).length,
    };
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
    const rows = ITEMS.filter((it) => this.role !== 'guest' || it === 'smg' || it === 'gatling' || it === 'moto').map((it) => ({ it, name: itemName(it, s), price: priceOf(it, s), no: refusal(it, s) }));
    const key = this.points + '|' + rows.map((r) => r.name + r.no).join('|');
    if (key === this.shopKey) return;
    this.shopKey = key;
    const what = (it: Item) => it === 'smg' ? 'raffiche da 30 colpi' + (this.d.touch ? '' : ' (rotella)')
      : it === 'gatling' ? 'nastro da 150 colpi, cadenza altissima'
      : it === 'moto' ? 'asfalta gli zombie, ma si può distruggere'
      : it === 'post' ? 'Gatling fissa con nastro infinito: sali con E. Gli zombie la distruggono'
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
    } else if (it === 'gatling') {
      this.gatling = true;
      this.d.gun.setGatling(true);
      this.d.gun.give('smg');
      this.say('🔥 Gatling!', 2, true);
    } else if (it === 'moto') {
      const [x, z] = this.inFront(2.6), yaw = this.d.player.yaw;
      if (this.d.moto?.spawn(x, z, yaw)) this.say('🏍️ La moto è qui davanti: E per salire', 3, true);
      else { this.points += priceOf(it, s); this.say('La moto non è ancora arrivata: riprova tra un attimo', 3, true); }
    } else if (it === 'post') {
      const [x, z] = this.inFront(2.2);
      this.posts!.add(x, z, this.d.player.yaw);
      this.say('🛡️ Postazione Gatling pronta: E per usarla', 3, true);
    } else {
      if (ALLY[it].unique && !this.called.includes(it)) this.called.push(it);
      const p = this.d.player.pos, a = Math.random() * Math.PI * 2;
      void this.allies!.add(it, p.x + Math.cos(a) * 1.5, p.z + Math.sin(a) * 1.5);
      this.say(it === 'faris' ? '💪 Arriva Faris!' : it === 'danilo' ? '🦵 Arriva Danilo!' : `${ALLY[it].label} è con te`, 2.5, true);
    }
    this.drawShop();
  }

  /** a point `m` metres in front of the player, on open ground (else the player's own place) */
  private inFront(m: number): [number, number] {
    const p = this.d.player.pos, yaw = this.d.player.yaw, g = this.grid!;
    for (const k of [1, 0.7, 0.4]) {
      const x = p.x - Math.sin(yaw) * m * k, z = p.z - Math.cos(yaw) * m * k, c = cellOf(g, x, z);
      if (c >= 0 && !g.blocked[c]) return [x, z];
    }
    return [p.x, p.z];
  }

  // ---------------------------------------------------------------------------------------------- co-op (coop.ts)
  /** the friends in our horde, with where they are (a friend who left, or is down, is no prey) */
  private remoteList() {
    const out: { id: string; x: number; z: number; alive: boolean }[] = [];
    if (this.role !== 'host') return out;
    const here = new Map((this.d.coop?.players() ?? []).map((q) => [q.id, q]));
    for (const [id, m] of [...this.members]) {
      const q = here.get(id);
      if (!q) { this.members.delete(id); continue; }
      out.push({ id, x: q.x, z: q.z, alive: !m.down && !q.dead });
    }
    return out;
  }
  /** a message to every friend in our horde */
  private tell(k: string, extra: Record<string, unknown> = {}) {
    for (const id of this.members.keys()) this.d.coop?.send({ k, to: id, ...extra });
  }
  /** the host's snapshot, eight times a second, to the friends who joined */
  private snapshots(dt: number) {
    if (this.role !== 'host' || !this.members.size || !this.horde) return;
    this.snapT -= dt;
    if (this.snapT > 0) return;
    this.snapT = 1 / SNAP_HZ;
    const h = this.horde;
    this.tell('snap', {
      wave: this.wave, phase: this.phase === 'wave' ? 1 : 0, left: this.left + this.leftDogs + h.alive, breakT: Math.round(this.breakT),
      planks: this.bars.map((b) => b.planks), z: encodeHorde(h),
    });
  }
  private onCoop(m: Record<string, unknown>) {
    const k = m.k, from = typeof m.from === 'string' ? m.from : '';
    const me = this.d.coop?.id();
    if (k === 'host') {
      const hid = typeof m.host === 'string' ? m.host : null;
      if (this.role === 'host' && hid && hid !== me && this.active) this.end('Un altro giocatore aveva già aperto la partita');
      else if (this.role === 'guest' && this.active && hid === null) this.end('Chi guidava la partita se n\'è andato');
      return;
    }
    if (this.role === 'host') {
      const h = this.horde;
      if (k === 'join') {
        if (m.on === false) { this.members.delete(from); return; }
        this.members.set(from, { down: false });
        this.say(`${esc(this.d.coop?.players().find((q) => q.id === from)?.name ?? 'Un amico')} si è unito`, 2.5, true);
        this.snapT = 0;
      } else if (k === 'down') { const q = this.members.get(from); if (q) q.down = true; }
      else if (k === 'hit' && h && this.members.has(from)) {
        const i = Number(m.i), dmg = Math.max(0, Math.min(250, Number(m.dmg) || 0));
        if (Number.isInteger(i) && i >= 0 && i < h.cap && h.hurt(i, dmg)) this.d.coop?.send({ k: 'kill', to: from, part: m.part === 'head' ? 'head' : 'body' });
      } else if (k === 'plank' && this.members.has(from)) {
        const b = this.bars[Number(m.b)];
        if (b && b.planks < MAX_PLANKS) { b.planks++; this.drawPlanks(); this.d.coop?.send({ k: 'pts', to: from, n: POINTS.plank }); }
      }
      return;
    }
    if (this.role !== 'guest' || !this.horde || from !== this.d.coop?.host()?.id) return;
    if (k === 'snap') {
      const wave = Number(m.wave) || 0, wasBreak = this.phase === 'break';
      if (wave !== this.wave) { this.wave = wave; this.say(`Ondata ${wave}`, 3); }
      this.phase = m.phase === 1 ? 'wave' : 'break';
      if (this.phase === 'wave' && wasBreak && wave > 0) this.sound.siren();
      this.coopLeft = Number(m.left) || 0;
      this.breakT = Number(m.breakT) || 0;
      const pl = m.planks as unknown[] | undefined;
      if (Array.isArray(pl) && pl.length === this.bars.length) {
        let changed = false;
        this.bars.forEach((b, i) => { const n = Number(pl[i]) | 0; if (n !== b.planks) { b.planks = n; changed = true; } });
        if (changed) this.drawPlanks();
      }
      if (typeof m.z === 'string') applyHorde(this.horde, this.mirror!, m.z);
    } else if (k === 'bite') this.d.gun.bite(Math.max(0, Math.min(60, Number(m.dmg) || 0)));
    else if (k === 'kill') { this.kills++; this.points += POINTS.kill + (m.part === 'head' ? POINTS.head : 0); }
    else if (k === 'pts') this.points += Math.max(0, Math.min(200, Number(m.n) || 0));
    else if (k === 'over') this.end(typeof m.why === 'string' ? m.why : 'La partita è finita');
  }

  /** a car or motorbike of ours at speed: the dead it meets are hurt by how fast it goes (main.ts, our own vehicle) */
  runOver(body: { x: number; z: number; yaw: number; L: number; W: number; vx: number; vz: number }): void {
    const h = this.horde;
    if (!h || !this.active) return;
    for (let i = 0; i < h.cap; i++) {
      const st = h.state[i];
      if (st < Z.Walk || st > Z.Bite || this.runCool[i] > 0) continue;
      if (Math.abs(h.x[i] - body.x) > 4 || Math.abs(h.z[i] - body.z) > 4) continue;
      const hit = carHitsPerson(body, { x: h.x[i], z: h.z[i], vx: -Math.sin(h.yaw[i]) * h.speed[i], vz: -Math.cos(h.yaw[i]) * h.speed[i] });
      if (!hit || hit.speed < 3) continue;
      this.runCool[i] = 0.6;
      // a car fells the dead at once at any real speed; slowly it only hurts
      const dmg = runOverDamage(hit.speed) * 4;
      this.points += POINTS.hit;
      if (this.role === 'guest') { this.d.coop?.send({ k: 'hit', i, dmg: Math.round(dmg) }); continue; }
      if (h.hurt(i, dmg)) { this.kills++; this.points += POINTS.kill; const [d, pan] = this.where(h.x[i], h.z[i]); this.sound.blow(d, pan, true); }
      else h.push(i, hit.vx * 0.15, hit.vz * 0.15);
    }
  }

  /**
   * The low walls of the barricades stay for good, torn planks or not: they are solid to the player (one circle every
   * metre, higher than a jump) so nobody walks out of the zone through a broken barricade. The dead climb them.
   */
  private fenceSolids(on: boolean) {
    for (const b of this.bars) {
      const len = Math.hypot(b.bx - b.ax, b.bz - b.az), n = Math.max(1, Math.ceil(len / 0.9));
      for (let k = 0; k <= n; k++) {
        const x = b.ax + ((b.bx - b.ax) * k) / n, z = b.az + ((b.bz - b.az) * k) / n;
        this.d.solid?.(`zbar:${b.id}:${k}`, x, z, on ? 0.6 : 0, this.d.heightAt(x, z) + 2.6);
      }
    }
  }

  /** distance (m), stereo pan (-1 left .. 1 right) and behind (0..1) of a point, from the player's view */
  private where(x: number, z: number): [number, number, number] {
    const p = this.d.player.pos, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz) || 1;
    const yaw = this.d.player.yaw;
    return [d, noisePan(yaw, dx, dz), noiseBehind(yaw, dx, dz)];
  }
  /** a random zombie on its feet within 40 m, for a groan (a few tries, no list made) */
  private someZombie(): { d: number; pan: number; behind: number } | null {
    const h = this.horde!;
    for (let k = 0; k < 12; k++) {
      const i = (Math.random() * h.cap) | 0, s = h.state[i];
      if (s < Z.Walk || s > Z.Bite) continue;
      const [d, pan, behind] = this.where(h.x[i], h.z[i]);
      if (d < 40) return { d, pan, behind };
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
