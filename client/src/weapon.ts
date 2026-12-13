import * as THREE from 'three';
import { Geom } from './ferry/geom';

/**
 * The pistol and what a shot looks and sounds like: a generic compact semi-automatic (19 cm long, 13.5 cm high,
 * the slide, the frame with its rail, the grip raked back with its panels, trigger and guard, the sights), drawn in
 * code; the muzzle flash, the tracer, the dust or blood where it hits; the bang made with Web Audio (no recordings).
 *
 * The gun's frame: origin in the middle of the grip (where the palm holds it), +z along the barrel, +y up.
 */
export const MUZZLE = new THREE.Vector3(0, 0.079, 0.177);

let mats: Record<string, THREE.Material> | undefined;
function materials(): Record<string, THREE.Material> {
  if (mats) return mats;
  mats = {
    slide: new THREE.MeshStandardMaterial({ color: 0x2b2e33, metalness: 0.75, roughness: 0.32 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x18191b, metalness: 0.1, roughness: 0.75 }),
    grip: new THREE.MeshStandardMaterial({ color: 0x121314, metalness: 0.05, roughness: 0.95 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 0.9, roughness: 0.25 }),
    bore: new THREE.MeshBasicMaterial({ color: 0x050505 }),
    dot: new THREE.MeshBasicMaterial({ color: 0xf2f2f2 }),
  };
  return mats;
}

let pistolGeom: THREE.Group | undefined;
/** a new pistol (meshes shared between all pistols) */
export function pistol(): THREE.Group {
  if (!pistolGeom) {
    const g = new Geom();
    // slide: from behind the grip to the muzzle, serrations at the back, the ejection port
    g.box('slide', -0.0145, 0.0145, 0.062, 0.096, -0.035, 0.172);
    g.box('slide', -0.012, 0.012, 0.096, 0.1, -0.035, 0.172, 'y0');            // the rounded top, a step in
    for (let i = 0; i < 6; i++) g.box('frame', -0.0152, 0.0152, 0.068, 0.092, -0.03 + i * 0.0055, -0.028 + i * 0.0055);
    g.box('steel', -0.0148, -0.004, 0.086, 0.096, 0.035, 0.07, 'x1');            // the barrel showing in the port
    // the bore and the barrel's end
    g.tube('steel', [0, 0.079, 0.168], [0, 0.079, 0.1745], 0.0085, 10, true);
    g.tube('bore', [0, 0.079, 0.1746], [0, 0.079, 0.1747], 0.0055, 10, true);
    // sights: front blade with a white dot, rear notch with two dots
    g.box('frame', -0.0025, 0.0025, 0.1, 0.108, 0.155, 0.165);
    g.box('dot', -0.0012, 0.0012, 0.103, 0.106, 0.1651, 0.1652);
    for (const s of [-1, 1]) {
      g.box('frame', s * 0.0035, s * 0.0105, 0.1, 0.109, -0.03, -0.02);
      g.box('dot', s * 0.0055, s * 0.0075, 0.103, 0.106, -0.0199, -0.0198);
    }
    // frame: under the slide, the dust cover with a rail to the front
    g.box('frame', -0.0135, 0.0135, 0.038, 0.062, -0.028, 0.15);
    for (let i = 0; i < 3; i++) g.box('frame', -0.0138, 0.0138, 0.033, 0.038, 0.085 + i * 0.02, 0.097 + i * 0.02);
    // trigger guard (a loop under the frame) and the trigger
    g.box('frame', -0.006, 0.006, -0.002, 0.038, 0.072, 0.08);
    g.box('frame', -0.006, 0.006, -0.008, -0.001, 0.02, 0.08);
    g.box('steel', -0.003, 0.003, 0.006, 0.03, 0.035, 0.042);
    // the grip, raked back 18 degrees: a stack of slices, with a beaver tail at the top and the magazine's base
    const rake = Math.tan((18 * Math.PI) / 180);
    const N = 7, y0 = -0.075, y1 = 0.038;
    for (let i = 0; i < N; i++) {
      const ya = y0 + ((y1 - y0) * i) / N, yb = y0 + ((y1 - y0) * (i + 1)) / N, zc = -0.012 + rake * ((ya + yb) / 2);
      g.box('grip', -0.0158, 0.0158, ya, yb, zc - 0.026, zc + 0.022);
    }
    g.box('frame', -0.012, 0.012, 0.03, 0.045, -0.05, -0.03);                     // beaver tail
    g.box('frame', -0.0165, 0.0165, y0 - 0.008, y0, -0.012 + rake * y0 - 0.028, -0.012 + rake * y0 + 0.024);   // magazine base
    pistolGeom = g.build(materials(), () => ({ cast: true, receive: false }));
  }
  const p = new THREE.Group();
  for (const m of pistolGeom.children) p.add(new THREE.Mesh((m as THREE.Mesh).geometry, (m as THREE.Mesh).material));
  p.name = 'pistol';
  return p;
}

// ------------------------------------------------------------------------------------------------ effects
function radial(stops: [number, string][], size = 64): THREE.CanvasTexture | undefined {
  if (typeof document === 'undefined') return undefined;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** the muzzle flash: a star with a hot core */
function flashTexture(): THREE.CanvasTexture | undefined {
  if (typeof document === 'undefined') return undefined;
  const c = document.createElement('canvas'), S = 128;
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.translate(S / 2, S / 2);
  for (let i = 0; i < 7; i++) {
    g.rotate((Math.PI * 2) / 7 + (i % 2) * 0.2);
    const gr = g.createLinearGradient(0, 0, S / 2, 0);
    gr.addColorStop(0, 'rgba(255,240,190,1)'); gr.addColorStop(1, 'rgba(255,140,30,0)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(0, -5); g.lineTo(S / 2 * (0.6 + 0.4 * ((i * 37) % 5) / 5), 0); g.lineTo(0, 5); g.fill();
  }
  const core = g.createRadialGradient(0, 0, 0, 0, 0, S / 5);
  core.addColorStop(0, 'rgba(255,255,240,1)'); core.addColorStop(1, 'rgba(255,190,80,0)');
  g.fillStyle = core; g.fillRect(-S / 2, -S / 2, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Fx { o: THREE.Object3D; t: number; life: number; tick: (u: number) => void; pool: THREE.Object3D[] }

/** at most this many spare flashes, tracers and puffs kept for the next shots, each */
const POOL_MAX = 48;

/**
 * Shots seen in the world: flashes at the muzzle, tracers, puffs of dust (or red, on a player) where they hit, a
 * light at the muzzle for our own shots. Pooled: the sprites and streaks of a shot (each with its own material, for
 * its own fade) are kept when they fade and used again by the next shots, instead of new materials made and thrown
 * away five times a shot, every shot of every player; update() every frame.
 */
export class ShotFx {
  group = new THREE.Group();
  private live: Fx[] = [];
  private spare = { flash: [] as THREE.Object3D[], tracer: [] as THREE.Object3D[], puff: [] as THREE.Object3D[] };
  private flashMat: THREE.SpriteMaterial;
  private puffMat: THREE.SpriteMaterial;
  private tracerGeo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
  private tracerMat = new THREE.MeshBasicMaterial({ color: 0xffd890, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  /** a light that flashes at the muzzle of our own shots (always in the scene: lights added later recompile the shaders) */
  light = new THREE.PointLight(0xffb35a, 0, 9, 2);

  constructor() {
    this.flashMat = new THREE.SpriteMaterial({ map: flashTexture(), color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.puffMat = new THREE.SpriteMaterial({ map: radial([[0, 'rgba(255,255,255,0.9)'], [0.5, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,0)']]), depthWrite: false, transparent: true });
    this.group.add(this.light);
    this.group.name = 'shots';
  }

  /** a shot from `from` to `to`; `hit`: what it hit (a player, or the world), `mine`: our own shot (the light) */
  shot(from: THREE.Vector3, to: THREE.Vector3, hit: 'player' | 'world' | null, mine = false) {
    // muzzle flash, turned at random
    const f = this.take(this.spare.flash, () => new THREE.Sprite(this.flashMat.clone())) as THREE.Sprite;
    f.position.copy(from);
    (f.material as THREE.SpriteMaterial).rotation = Math.random() * Math.PI;
    this.add(f, 0.06, (u) => { f.scale.setScalar(0.32 * (1 - u * 0.5)); (f.material as THREE.SpriteMaterial).opacity = 1 - u; }, this.spare.flash);
    if (mine) { this.light.position.copy(from); this.light.intensity = 30; }
    // tracer: a thin streak along the shot, from a little ahead of the muzzle
    const len = from.distanceTo(to);
    if (len > 1.5) {
      const tr = this.take(this.spare.tracer, () => new THREE.Mesh(this.tracerGeo, this.tracerMat.clone())) as THREE.Mesh;
      tr.position.copy(from).lerp(to, 0.6 / len);
      tr.lookAt(to);
      this.add(tr, 0.07, (u) => {
        const head = Math.min(1, 0.2 + u * 1.4), tail = Math.max(0, u * 1.4 - 0.4);
        tr.position.copy(from).lerp(to, Math.max(0.6 / len, tail));
        tr.scale.set(0.012, 0.012, Math.max(0.01, (head - tail) * len));
        (tr.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - u);
      }, this.spare.tracer);
    }
    if (hit) this.puff(to, hit === 'player' ? 0x9c1010 : 0xb7ab96, hit === 'player' ? 0.35 : 0.5);
  }

  /** a puff of dust or blood */
  puff(at: THREE.Vector3, color: number, size: number) {
    for (let i = 0; i < 3; i++) {
      const p = this.take(this.spare.puff, () => new THREE.Sprite(this.puffMat.clone())) as THREE.Sprite;
      (p.material as THREE.SpriteMaterial).color.setHex(color);
      const d = new THREE.Vector3((Math.random() - 0.5) * 0.6, Math.random() * 0.5, (Math.random() - 0.5) * 0.6);
      p.position.copy(at);
      this.add(p, 0.45 + i * 0.1, (u) => {
        p.position.copy(at).addScaledVector(d, u);
        p.scale.setScalar(size * (0.3 + u));
        (p.material as THREE.SpriteMaterial).opacity = 0.8 * (1 - u);
      }, this.spare.puff);
    }
  }

  /** a spare one from the pool, or a new one */
  private take(pool: THREE.Object3D[], make: () => THREE.Object3D): THREE.Object3D {
    return pool.pop() ?? make();
  }

  private add(o: THREE.Object3D, life: number, tick: (u: number) => void, pool: THREE.Object3D[]) {
    tick(0);
    this.group.add(o);
    this.live.push({ o, t: 0, life, tick, pool });
  }

  /** effects alive now (tests) */
  get count() { return this.live.length; }

  update(dt: number) {
    this.light.intensity *= Math.exp(-dt * 40);
    for (let i = this.live.length - 1; i >= 0; i--) {
      const f = this.live[i];
      f.t += dt;
      if (f.t >= f.life) {
        this.group.remove(f.o);
        if (f.pool.length < POOL_MAX) f.pool.push(f.o);
        else ((f.o as THREE.Mesh).material as THREE.Material).dispose();
        this.live.splice(i, 1);
      } else f.tick(f.t / f.life);
    }
  }
}

// ------------------------------------------------------------------------------------------------ sound
/**
 * The sounds of the pistol, made with Web Audio: the bang (a burst of noise through a filter, a low thump), duller
 * and softer far away; the dry click of an empty gun, the magazine and the slide, the tick of a hit.
 */
export class GunAudio {
  private ctx?: AudioContext;
  private noise?: AudioBuffer;

  /** after a click or a key (browsers start audio only then) */
  resume() {
    if (!this.ctx) {
      const AC = (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const n = this.ctx.sampleRate * 0.6, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      this.noise = b;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  /** a shot dist metres away (0: ours), pan -1 (left) .. 1 (right) */
  bang(dist = 0, pan = 0) {
    const c = this.ctx;
    if (!c || !this.noise || dist > 400) return;
    const t = c.currentTime + dist / 343;                       // the sound comes late from far away
    const vol = 0.9 / (1 + dist / 12);
    const out = c.createStereoPanner(); out.pan.value = THREE.MathUtils.clamp(pan, -1, 1); out.connect(c.destination);
    const src = c.createBufferSource(); src.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(dist < 30 ? 6000 : 2500 / (1 + dist / 80), t);
    f.frequency.exponentialRampToValueAtTime(500, t + 0.25);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.002); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35 + dist / 400);
    src.connect(f); f.connect(g); g.connect(out);
    src.start(t); src.stop(t + 0.6);
    // the thump
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    const og = c.createGain(); og.gain.setValueAtTime(vol * 0.9, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.2);
  }

  /** short metal clicks: 'empty' (dry fire), 'out' and 'in' (the magazine), 'slide', 'hit' (we hit someone) */
  click(kind: 'empty' | 'out' | 'in' | 'slide' | 'hit', delay = 0) {
    const c = this.ctx;
    if (!c || !this.noise) return;
    const t = c.currentTime + delay;
    const spec = { empty: [3200, 0.25, 0.03], out: [1400, 0.3, 0.05], in: [1800, 0.4, 0.04], slide: [2400, 0.45, 0.09], hit: [5200, 0.22, 0.04] }[kind];
    const src = c.createBufferSource(); src.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = spec[0]; f.Q.value = 6;
    const g = c.createGain(); g.gain.setValueAtTime(spec[1], t); g.gain.exponentialRampToValueAtTime(0.001, t + spec[2]);
    src.connect(f); f.connect(g); g.connect(c.destination);
    src.start(t); src.stop(t + spec[2] + 0.02);
  }
}
