import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Animator } from './anims';
import { Mode } from './player';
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
}

/** The other players: the character each one picked (the light model), name above the head, smoothed towards
 * their last pose. */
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
    for (const p of players) { this.add(p); if (p.x !== undefined) this.pose(p.id, p as PoseMsg); }
  }
  add(p: PlayerInfo) {
    if (this.list.has(p.id)) return;
    const root = new THREE.Group();
    const label = nameSprite(p.name);
    label.position.y = 2.05;
    root.add(label);
    root.visible = false;            // until the first pose arrives
    const r: Remote = { id: p.id, name: p.name, root, label, cur: { x: 0, y: 0, z: 0, h: 0, s: 0 }, vy: 0 };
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
  }
  remove(id: string) {
    const r = this.list.get(id);
    if (!r) return;
    this.group.remove(r.root);
    r.label.material.map?.dispose(); r.label.material.dispose();
    this.list.delete(id);
  }
  pose(id: string, p: PoseMsg) {
    const r = this.list.get(id);
    if (!r) return;
    if (!r.target) { r.cur = { x: p.x, y: p.y, z: p.z, h: p.h, s: p.s }; r.root.visible = true; }
    r.target = p;
    this.dress(r, p.c);
  }

  update(dt: number) {
    const k = Math.min(1, dt * 10);
    for (const r of this.list.values()) {
      const p = r.target;
      if (!p) continue;
      const y0 = r.cur.y;
      r.cur.x += (p.x - r.cur.x) * k; r.cur.y += (p.y - r.cur.y) * k; r.cur.z += (p.z - r.cur.z) * k;
      if (dt > 0) r.vy += ((r.cur.y - y0) / dt - r.vy) * Math.min(1, dt * 6);
      const dh = Math.atan2(Math.sin(p.h - r.cur.h), Math.cos(p.h - r.cur.h));
      r.cur.h += dh * k; r.cur.s += (p.s - r.cur.s) * k;
      // older clients send no mode: on the ground, or in the air when flying
      const mode = (p.m ?? (p.fly ? Mode.Air : Mode.Ground)) as Mode;
      r.anim?.update(dt, r.cur.s, mode, r.vy);
      r.root.position.set(r.cur.x, r.cur.y + (r.anim?.lift ?? 0), r.cur.z);
      if (r.model) r.model.rotation.set(r.anim?.pitch ?? 0, r.cur.h + Math.PI, 0, 'YXZ');
    }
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
