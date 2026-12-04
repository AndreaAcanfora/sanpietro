import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { Character } from './character';
import type { PlayerInfo, PoseMsg } from './sync';

interface Remote {
  id: string; name: string;
  root: THREE.Group; label: THREE.Sprite;
  mixer?: THREE.AnimationMixer; idle?: THREE.AnimationAction; walk?: THREE.AnimationAction; run?: THREE.AnimationAction;
  cur: { x: number; y: number; z: number; h: number; s: number };
  target?: PoseMsg;
}

/** The other players: the same character as ours, name above the head, smoothed towards their last pose. */
export class RemotePlayers {
  group = new THREE.Group();
  private list = new Map<string, Remote>();
  constructor(private character: Character) {}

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
    const r: Remote = { id: p.id, name: p.name, root, label, cur: { x: 0, y: 0, z: 0, h: 0, s: 0 } };
    this.list.set(p.id, r);
    this.group.add(root);
    this.dress(r);
  }
  /** add the 3D character when the model is ready (it is loaded by our own Character) */
  private dress(r: Remote) {
    const t = this.character.template;
    if (!t) { setTimeout(() => this.list.get(r.id) === r && this.dress(r), 1000); return; }
    const model = cloneSkinned(t.scene);
    model.rotation.set(0, 0, 0); model.position.set(0, 0, 0);
    model.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
    r.root.add(model);
    r.mixer = new THREE.AnimationMixer(model);
    if (t.idle) r.idle = r.mixer.clipAction(t.idle);
    if (t.walk) r.walk = r.mixer.clipAction(t.walk);
    if (t.run) r.run = r.mixer.clipAction(t.run);
    for (const a of [r.idle, r.walk, r.run]) a?.play();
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
  }

  update(dt: number) {
    const t = this.character.template, k = Math.min(1, dt * 10);
    for (const r of this.list.values()) {
      const p = r.target;
      if (!p) continue;
      r.cur.x += (p.x - r.cur.x) * k; r.cur.y += (p.y - r.cur.y) * k; r.cur.z += (p.z - r.cur.z) * k;
      const dh = Math.atan2(Math.sin(p.h - r.cur.h), Math.cos(p.h - r.cur.h));
      r.cur.h += dh * k; r.cur.s += (p.s - r.cur.s) * k;
      r.root.position.set(r.cur.x, r.cur.y, r.cur.z);
      r.root.children.forEach((c) => { if (c !== r.label) c.rotation.y = r.cur.h + Math.PI; });
      if (r.mixer && t) {
        const s = r.cur.s;
        const wRun = THREE.MathUtils.smoothstep(s, t.walkSpeed * 1.3, t.runSpeed * 0.9);
        const wMove = THREE.MathUtils.smoothstep(s, 0.15, Math.min(0.9, t.walkSpeed * 0.6));
        r.idle?.setEffectiveWeight(1 - wMove);
        r.walk?.setEffectiveWeight(wMove * (1 - wRun));
        r.run?.setEffectiveWeight(wMove * wRun);
        if (r.walk) r.walk.timeScale = THREE.MathUtils.clamp(s / t.walkSpeed, 0.6, 2.2);
        if (r.run) r.run.timeScale = THREE.MathUtils.clamp(s / t.runSpeed, 0.7, 1.6);
        r.mixer.update(dt);
      }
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
