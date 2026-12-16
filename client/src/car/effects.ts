import * as THREE from 'three';
import type { Surface, SurfaceKind } from './surface';
import { nodeMaterial } from '../backend';

/**
 * What a car leaves about: pieces of the smashed window falling and bouncing, sparks from the wires, exhaust puffs
 * (more on starting and revving), smoke of tyres that slide or spin, and dark skid marks on the road (a ring of quads
 * that fade, the oldest reused). Off the road (surface.ts) the wheels throw up dust the colour of the ground and leave
 * earth-coloured ruts instead of rubber; a pop of the exhaust on the overrun shows a short flame.
 */

/** the dust a wheel raises on each ground (none on asphalt and paving) */
const DUST: Partial<Record<SurfaceKind, number>> = { dirt: 0xc9b48e, ground: 0xb3a48a, wood: 0x8f7d60, scrub: 0xa69878, grass: 0x9c9a72 };
export function dustColour(s: Surface): number | undefined { return DUST[s.kind]; }
/** dust puffs a second from one wheel rolling at speed (m/s) and sliding this much (0..1) on the ground s */
export function dustRate(s: Surface, speed: number, slide: number): number {
  if (!DUST[s.kind]) return 0;
  const v = Math.abs(speed);
  if (v < 2) return 0;
  const k = s.kind === 'grass' ? 0.35 : s.kind === 'dirt' ? 1 : 0.7;   // a dirt track is the dustiest
  return k * (Math.min(1, v / 20) * 4 + slide * Math.min(1, v / 8) * 12);
}
export class CarFx {
  group = new THREE.Group();
  // glass: small triangles, instanced
  private shards: THREE.InstancedMesh;
  private sh: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3; t: number; floor: number }[] = [];
  // sparks and smoke: points
  private sparks: Particles;
  private smoke: Particles;
  // skid marks
  private skid: THREE.Mesh;
  private skidPos: Float32Array;
  private skidAlpha: Float32Array;
  private skidTone: Float32Array;
  private skidN = 0;
  private lastMark = new Map<number, THREE.Vector3>();
  private static SKIDS = 1400;

  constructor() {
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.03, 0, -0.025, -0.02, 0, 0.028, -0.015, 0], 3));
    tri.computeVertexNormals();
    this.shards = new THREE.InstancedMesh(tri, new THREE.MeshStandardMaterial({ color: 0xbfd6dd, roughness: 0.1, metalness: 0.3,
      transparent: true, opacity: 0.8, side: THREE.DoubleSide }), 90);
    this.shards.count = 0; this.shards.frustumCulled = false;
    this.sparks = new Particles(220, 0.06, true);
    this.smoke = new Particles(420, 0.9, false);
    const n = CarFx.SKIDS;
    this.skidPos = new Float32Array(n * 4 * 3);
    this.skidAlpha = new Float32Array(n * 4);
    this.skidTone = new Float32Array(n * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.skidPos, 3));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.skidAlpha, 1));
    g.setAttribute('tone', new THREE.BufferAttribute(this.skidTone, 1));
    const idx: number[] = [];
    for (let i = 0; i < n; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    g.setIndex(idx);
    this.skid = new THREE.Mesh(g, nodeMaterial('car-skid') ?? new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      // tone 0: rubber on the road (near black), 1: a rut in the earth (dark brown, softer)
      vertexShader: 'attribute float alpha; attribute float tone; varying float a; varying float t; void main(){ a = alpha; t = tone; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float a; varying float t; void main(){ gl_FragColor = vec4(mix(vec3(0.05), vec3(0.21, 0.16, 0.1), t), a * mix(0.55, 0.42, t)); }',
    }));
    this.skid.frustumCulled = false;
    this.skid.renderOrder = 1;
    this.group.add(this.shards, this.sparks.points, this.smoke.points, this.skid);
  }

  /** the window bursts at p (world), the pieces flying along dir (into the car) and down to floor (inside) or ground */
  glass(p: THREE.Vector3, dir: THREE.Vector3, floorIn: number, ground: number) {
    for (let i = 0; i < 70; i++) {
      const inside = Math.random() < 0.7;
      const v = dir.clone().multiplyScalar((inside ? 1 : -0.6) * (0.6 + Math.random() * 1.8));
      v.x += (Math.random() - 0.5) * 1.4; v.z += (Math.random() - 0.5) * 1.4; v.y += Math.random() * 1.2 - 0.2;
      const at = p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.35));
      this.sh.push({ p: at, v, r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        w: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(30), t: 0, floor: inside ? floorIn : ground });
    }
    if (this.sh.length > 90) this.sh.splice(0, this.sh.length - 90);
  }

  /** sparks at p (the wires) */
  spark(p: THREE.Vector3, n = 14) {
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(3);
      this.sparks.add(p, v, 0.25 + Math.random() * 0.35, 0xffd27a, 1, 0.06);
    }
  }

  /** a puff of smoke at p drifting along v; grey for exhaust, white for tyres */
  puff(p: THREE.Vector3, v: THREE.Vector3, size: number, life: number, colour = 0x9a9a9a, opacity = 0.35) {
    this.smoke.add(p, v, life, colour, opacity, size);
  }

  /** a stretch of skid mark for wheel w (0..3) at p (on the ground), across the car's side direction (unit) */
  mark(w: number, p: THREE.Vector3, side: THREE.Vector3, k: number, rut = false) {
    const last = this.lastMark.get(w);
    if (!last || last.distanceTo(p) > 1.5) { this.lastMark.set(w, p.clone()); return; }
    if (last.distanceTo(p) < 0.25) return;
    const i = this.skidN++ % CarFx.SKIDS, o = i * 12, hw = 0.09;
    const put = (j: number, q: THREE.Vector3, s: number) => {
      this.skidPos[o + j * 3] = q.x + side.x * hw * s; this.skidPos[o + j * 3 + 1] = q.y + 0.02; this.skidPos[o + j * 3 + 2] = q.z + side.z * hw * s;
    };
    put(0, last, -1); put(1, last, 1); put(2, p, 1); put(3, p, -1);
    for (let j = 0; j < 4; j++) { this.skidAlpha[i * 4 + j] = Math.min(1, k); this.skidTone[i * 4 + j] = rut ? 1 : 0; }
    last.copy(p);
    const g = this.skid.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.alpha as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.tone as THREE.BufferAttribute).needsUpdate = true;
  }
  /** a pop of the exhaust at p, the pipe pointing along dir: a short orange flame and a wisp */
  flame(p: THREE.Vector3, dir: THREE.Vector3) {
    for (let i = 0; i < 6; i++) {
      const v = dir.clone().multiplyScalar(2 + Math.random() * 3);
      v.x += (Math.random() - 0.5) * 0.6; v.y += Math.random() * 0.4; v.z += (Math.random() - 0.5) * 0.6;
      this.sparks.add(p, v, 0.05 + Math.random() * 0.07, i < 2 ? 0xfff0b0 : 0xff8a2a, 1, 0.16 + Math.random() * 0.1);
    }
  }
  /** wheel w lifted: the next mark starts afresh */
  lift(w: number) { this.lastMark.delete(w); }

  update(dt: number) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    this.sh = this.sh.filter((s) => (s.t += dt) < 6);
    this.sh.forEach((s, i) => {
      if (s.p.y > s.floor + 0.005) {
        s.v.y -= 9.81 * dt;
        s.p.addScaledVector(s.v, dt);
        s.r.x += s.w.x * dt; s.r.y += s.w.y * dt; s.r.z += s.w.z * dt;
        if (s.p.y <= s.floor) {
          s.p.y = s.floor + 0.003;
          if (Math.abs(s.v.y) > 1) { s.v.y *= -0.25; s.v.x *= 0.5; s.v.z *= 0.5; } else { s.v.set(0, 0, 0); s.r.x = Math.PI / 2; s.w.set(0, 0, 0); }
        }
      }
      this.shards.setMatrixAt(i, m.compose(s.p, q.setFromEuler(s.r), one));
    });
    this.shards.count = this.sh.length;
    this.shards.instanceMatrix.needsUpdate = true;
    this.sparks.update(dt, 9.81);
    this.smoke.update(dt, -0.6);
    // the skid marks fade very slowly
    if (this.skidN > 0) {
      let any = false;
      for (let i = 0; i < this.skidAlpha.length; i++) if (this.skidAlpha[i] > 0) { this.skidAlpha[i] = Math.max(0, this.skidAlpha[i] - dt * 0.004); any = true; }
      if (any) (this.skid.geometry.attributes.alpha as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}

/** a pool of round soft points: position, speed, life, colour, size; gravity g (negative: they rise) */
class Particles {
  points: THREE.Points;
  private p: Float32Array; private v: Float32Array; private life: Float32Array; private age: Float32Array;
  private col: Float32Array; private alpha: Float32Array; private size: Float32Array; private base: Float32Array; private op: Float32Array;
  private next = 0;

  constructor(private n: number, size: number, additive: boolean) {
    this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.age = new Float32Array(n).fill(1e9);
    this.col = new Float32Array(n * 3); this.alpha = new Float32Array(n); this.size = new Float32Array(n).fill(size); this.base = new Float32Array(n).fill(size);
    this.op = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    this.points = new THREE.Points(g, nodeMaterial('car-particles', { additive }) ?? new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute float alpha; attribute float size; attribute vec3 color; varying float a; varying vec3 c;
        void main(){ a = alpha; c = color; vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * 600.0 / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float a; varying vec3 c; void main(){ float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard; gl_FragColor = vec4(c, a * smoothstep(0.5, 0.15, d)); }`,
    }));
    this.points.frustumCulled = false;
  }

  add(p: THREE.Vector3, v: THREE.Vector3, life: number, colour: number, opacity: number, size?: number) {
    const i = this.next++ % this.n, c = new THREE.Color(colour);
    this.p.set([p.x, p.y, p.z], i * 3); this.v.set([v.x, v.y, v.z], i * 3);
    this.col.set([c.r, c.g, c.b], i * 3);
    this.life[i] = life; this.age[i] = 0; this.op[i] = opacity;
    if (size !== undefined) this.base[i] = size;
  }

  update(dt: number, g: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.age[i] >= this.life[i]) { this.alpha[i] = 0; continue; }
      this.age[i] += dt;
      const u = this.age[i] / this.life[i];
      this.v[i * 3 + 1] -= g * dt;
      const drag = g < 0 ? Math.exp(-dt * 1.5) : 1;
      this.v[i * 3] *= drag; this.v[i * 3 + 2] *= drag;
      for (let k = 0; k < 3; k++) this.p[i * 3 + k] += this.v[i * 3 + k] * dt;
      this.alpha[i] = this.op[i] * (g < 0 ? Math.sin(Math.min(1, u) * Math.PI) : 1 - u);
      this.size[i] = this.base[i] * (g < 0 ? 0.5 + 2 * u : 1);
    }
    const a = this.points.geometry.attributes;
    for (const k of ['position', 'color', 'alpha', 'size']) (a[k] as THREE.BufferAttribute).needsUpdate = true;
  }
}
