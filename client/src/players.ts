import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Animator, legTurn } from './anims';
import { Mode } from './player';
import { MAX_HP, RELOAD, type Target } from './combat';
import { MUZZLE, pistol } from './weapon';
import { characterById, characterUrl, loadTemplate, type CharacterTemplate } from './characters';
import type { PlayerInfo, PoseMsg } from './sync';

interface Remote {
  id: string; name: string;
  root: THREE.Group; label: THREE.Sprite;
  /** the character they picked (characters.ts), its model and template */
  c?: string; model?: THREE.Object3D; t?: CharacterTemplate;
  anim?: Animator;
  cur: { x: number; y: number; z: number; h: number; s: number };
  /** vertical speed, from the smoothed height (jumps, dives) */
  vy: number;
  target?: PoseMsg;
  /** jump to the next pose instead of gliding to it (born again) */
  snap?: boolean;
  /** the pistol in their hand, health (and its bar over the name), dead */
  gun: THREE.Group;
  hp: number; dead: boolean;
  bar: THREE.Sprite; barDrawn: number;
}

/** The other players: the character each one picked (the light model), name and health above the head, the
 * pistol in the hand (aimed or low, as they hold it), smoothed towards their last pose; they are the targets of our
 * shots (targets()). */
export class RemotePlayers {
  group = new THREE.Group();
  private list = new Map<string, Remote>();

  get count() { return this.list.size; }
  /** world position of a player's head (voice chat) */
  head(id: string): THREE.Vector3 | undefined {
    const r = this.list.get(id);
    return r?.target ? new THREE.Vector3(r.cur.x, r.cur.y + 1.6, r.cur.z) : undefined;
  }
  names() { return [...this.list.values()].map((r) => r.name); }

  set(players: PlayerInfo[]) {
    for (const id of [...this.list.keys()]) if (!players.some((p) => p.id === id)) this.remove(id);
    for (const p of players) {
      this.add(p);
      const r = this.list.get(p.id)!;
      if (p.hp !== undefined) { r.hp = p.hp; r.dead = !!p.dead; }
      if (p.x !== undefined) this.pose(p.id, p as PoseMsg);
    }
  }
  add(p: PlayerInfo) {
    if (this.list.has(p.id)) return;
    const root = new THREE.Group();
    const label = nameSprite(p.name);
    label.position.y = 2.05;
    root.add(label);
    const bar = new THREE.Sprite(new THREE.SpriteMaterial({ map: barTexture(), depthWrite: false }));
    bar.scale.set(0.9, 0.09, 1);
    bar.position.y = 1.83;
    root.add(bar);
    root.visible = false;            // until the first pose arrives
    const gun = pistol();
    gun.matrixAutoUpdate = false;
    const pi = p as PlayerInfo & { hp?: number; dead?: boolean };
    const r: Remote = { id: p.id, name: p.name, root, label, cur: { x: 0, y: 0, z: 0, h: 0, s: 0 }, vy: 0, gun,
      hp: pi.hp ?? MAX_HP, dead: !!pi.dead, bar, barDrawn: -1 };
    this.list.set(p.id, r);
    this.group.add(root);
    this.dress(r, p.c);
  }
  /** put on the character they picked (again when they change it); players of older clients get the default */
  private dress(r: Remote, c: string | undefined) {
    const id = characterById(c).id;
    if (r.c === id) return;
    r.c = id;
    loadTemplate(characterUrl(characterById(id).lite)).then((t) => {
      if (this.list.get(r.id) !== r || r.c !== id) return;          // left, or changed again meanwhile
      this.wear(r, t);
    }).catch((e) => { console.warn('character', id, e); if (r.c === id) r.c = undefined; });
  }
  private wear(r: Remote, t: CharacterTemplate) {
    if (r.model) { r.root.remove(r.model); r.anim?.mixer.stopAllAction(); }
    const model = cloneSkinned(t.scene);
    model.rotation.set(0, 0, 0); model.position.set(0, 0, 0);
    model.rotation.y = r.cur.h + Math.PI;
    r.root.add(model);
    r.model = model; r.t = t;
    r.anim = new Animator(new THREE.AnimationMixer(model), t);
    const hand = model.getObjectByName('RightHand');
    if (hand && t.grip) { r.gun.matrix.copy(t.grip); hand.add(r.gun); }
  }
  remove(id: string) {
    const r = this.list.get(id);
    if (!r) return;
    this.group.remove(r.root);
    r.label.material.map?.dispose(); r.label.material.dispose();
    r.bar.material.map?.dispose(); r.bar.material.dispose();
    this.list.delete(id);
  }
  pose(id: string, p: PoseMsg) {
    const r = this.list.get(id);
    if (!r) return;
    if (!r.target) { r.cur = { x: p.x, y: p.y, z: p.z, h: p.h, s: p.s }; r.root.visible = true; }
    r.target = p;
    this.dress(r, p.c);
  }

  // ---------------------------------------------------------------------------------------------- shoot-out
  /** the players that can be hit, where they are drawn (feet), with what they are doing */
  targets(): (Target & { id: string })[] {
    const out: (Target & { id: string })[] = [];
    for (const r of this.list.values()) {
      if (!r.target || r.dead || !r.root.visible || r.target.fly) continue;
      out.push({ id: r.id, x: r.cur.x, y: r.cur.y, z: r.cur.z, m: r.target.m });
    }
    return out;
  }
  name(id: string) { return this.list.get(id)?.name; }
  /** they fired: recoil; returns where their muzzle is (for the flash and the tracer) */
  fired(id: string): THREE.Vector3 | undefined {
    const r = this.list.get(id);
    if (!r?.target) return undefined;
    r.anim?.fire();
    if (!r.gun.parent) return new THREE.Vector3(r.cur.x, r.cur.y + 1.45, r.cur.z);
    r.root.updateMatrixWorld(true);
    return MUZZLE.clone().applyMatrix4(r.gun.matrixWorld);
  }
  reloading(id: string) { this.list.get(id)?.anim?.reload(RELOAD); }
  /** their health changed (hit: jolt) */
  setHp(id: string, hp: number) {
    const r = this.list.get(id);
    if (!r) return;
    if (hp < r.hp) r.anim?.hit();
    r.hp = hp;
  }
  /** shot dead / born again */
  setDead(id: string, dead: boolean) {
    const r = this.list.get(id);
    if (!r) return;
    r.dead = dead;
    if (!dead) { r.hp = MAX_HP; r.snap = true; }
  }

  private animT = 0;
  /** dt, and where the local player is: far players animate at 10 Hz, near ones every frame */
  update(dt: number, px = 0, pz = 0) {
    this.animT += dt;
    const k = 1 - Math.exp(-dt * 14);   // frame-rate independent smoothing towards the last pose
    for (const r of this.list.values()) {
      const p = r.target;
      if (!p) continue;
      // born again somewhere else, or a long jump (teleport): there at once, not sliding across the island
      if (r.snap || Math.hypot(p.x - r.cur.x, p.z - r.cur.z) > 15) { r.cur = { x: p.x, y: p.y, z: p.z, h: p.h, s: 0 }; r.snap = false; }
      const x0 = r.cur.x, z0 = r.cur.z;
      const y0 = r.cur.y;
      r.cur.x += (p.x - r.cur.x) * k; r.cur.y += (p.y - r.cur.y) * k; r.cur.z += (p.z - r.cur.z) * k;
      if (dt > 0) r.vy += ((r.cur.y - y0) / dt - r.vy) * Math.min(1, dt * 6);
      const dh = Math.atan2(Math.sin(p.h - r.cur.h), Math.cos(p.h - r.cur.h));
      r.cur.h += dh * k; r.cur.s += (p.s - r.cur.s) * k;
      // older clients send no mode: on the ground, or in the air when flying
      const mode = (p.m ?? (p.fly ? Mode.Air : Mode.Ground)) as Mode;
      if (r.anim) {
        // the pistol: in the hand on their feet, aimed when they aim (a = 1), up and down with their look (pitch p)
        const armed = !p.fly && (mode === Mode.Ground || mode === Mode.Air) && !p.carry;
        const stance = armed && !r.dead && p.a === 1;
        const dx = r.cur.x - x0, dz = r.cur.z - z0;
        const turn = stance && dt > 0 && Math.hypot(dx, dz) / dt > 0.3 ? legTurn(r.cur.h, Math.atan2(-dx, -dz)) : { legYaw: 0, back: false };
        Object.assign(r.anim.combat, { gun: armed, aim: stance ? 1 : 0, pitch: p.p ?? 0, dead: r.dead, ...turn });
        r.gun.visible = armed || r.dead;
      }
      const far = Math.hypot(r.cur.x - px, r.cur.z - pz) > 160;
      if (!far || this.animT > 0.1) r.anim?.update(far ? this.animT : dt, r.cur.s, mode, r.vy);
      if (r.barDrawn !== r.hp) { drawBar(r.bar, r.hp); r.barDrawn = r.hp; }
      r.bar.visible = !r.dead;
      r.root.position.set(r.cur.x, r.cur.y + (r.anim?.lift ?? 0), r.cur.z);
      if (r.model) r.model.rotation.set(r.anim?.pitch ?? 0, r.cur.h + Math.PI, 0, 'YXZ');
    }
    if (this.animT > 0.1) this.animT = 0;
  }
}

function nameSprite(name: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.font = '600 30px system-ui, sans-serif';
  const w = Math.min(250, g.measureText(name).width + 28);
  g.fillStyle = 'rgba(10,25,40,.72)';
  g.beginPath(); g.roundRect((256 - w) / 2, 10, w, 44, 22); g.fill();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(name, 128, 33, 230);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  s.scale.set(1.4, 0.35, 1);
  return s;
}

function barTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 12;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** the health bar over the name: green, yellow, red */
function drawBar(s: THREE.Sprite, hp: number) {
  const t = s.material.map as THREE.CanvasTexture, c = t.image as HTMLCanvasElement, g = c.getContext('2d')!;
  const f = Math.max(0, Math.min(1, hp / MAX_HP));
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgba(10,25,40,.75)'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = f > 0.6 ? '#4cd964' : f > 0.3 ? '#ffcc00' : '#ff3b30';
  g.fillRect(2, 2, (c.width - 4) * f, c.height - 4);
  t.needsUpdate = true;
}
