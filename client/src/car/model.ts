import * as THREE from 'three';
import { gltfLoader } from '../gltf';
import { worldUrl } from '../version';
import { fetchJSON } from '../world';
import { carEnvironment } from '../models';
import type { CarSpec } from './physics';
import type { Grip, Side } from './steal';
import type { HandTarget } from '../anims';
import { PANE_BIT, type Pane } from './glass';
import { applyDamage, cleanDamage, deformVertex, encodeDamage, FIRE_POOL, FLAME_FX, freshDamage, isDamaged, smokeFx, smokeLevel,
  tickDamage, type CarDamage, type Zone } from './damage';

/** seconds between two bendings of a body (hurt): a crash's many hits bend it a few times a second, not every frame */
const BEND_GAP = 0.15;

/**
 * The drivable cars' models (assets/src/drivable.py, published by pipeline/build_cars.py to world/cars/): one GLB
 * per class with the parts that move as nodes (the two front doors with their windows, the steering wheel, the four
 * wheels) and the class's sizes, engine and the points the game needs (cars.json).
 *
 * Frame of a model: front towards -z, right towards +x, origin on the ground under the car's middle.
 */
export interface CarClass { spec: CarSpec; scene: THREE.Object3D }

const BASE = `${import.meta.env.BASE_URL}world/cars/`;
let specs: Promise<Record<string, CarSpec>> | undefined;
const classes = new Map<string, Promise<CarClass>>();

/** the classes' specs (cars.json) */
export function carSpecs(): Promise<Record<string, CarSpec>> {
  specs ??= fetchJSON<Record<string, CarSpec>>(worldUrl(`${BASE}cars.json`));
  specs.catch(() => { specs = undefined; });   // a deploy-window failure is not cached for the session
  return specs;
}

/** a class's model and spec, loaded once */
export function carClass(kind: string): Promise<CarClass> {
  let p = classes.get(kind);
  if (!p) {
    p = Promise.all([carSpecs(), gltfLoader().loadAsync(`${BASE}car_${kind}.glb`)]).then(([all, g]) => {
      const spec = all[kind];
      if (!spec) throw new Error(`no car class ${kind}`);
      g.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      return { spec, scene: g.scene };
    });
    p.catch(() => classes.delete(kind));
    classes.set(kind, p);
  }
  return p;
}

/** what a model shows besides where it is: the lights, the door, the steering wheel, the wheels (a two-wheeler: the
 * handlebar, its side stand and its lean on it) */
export interface CarLook {
  /** dipped beams (and the tail lights) */
  lights: boolean; brake: boolean; reverse: boolean;
  /** hazard lights (the alarm), on in this blink */
  hazard: boolean;
  /** the driver's door and the passenger's (doorR), 0 shut .. 1 open (door_open degrees) */
  door: number; doorR?: number;
  /** the front wheels' angle (rad, + left) and the wheels' rolling angles (rad) */
  steer: number; spinF: number; spinR: number;
  /** the steering wheel's turn (rad, + left) */
  wheel: number;
  /** a two-wheeler's side stand, 1 down .. 0 folded up, and how far it leans on it, 0 upright .. 1 (spec.lean): both
   * 1 (parked) when not given */
  stand?: number; lean?: number;
}
export const STILL: CarLook = { lights: false, brake: false, reverse: false, hazard: false, door: 0, doorR: 0, steer: 0, spinF: 0, spinR: 0, wheel: 0 };

const LIGHT = {
  car_headlight: new THREE.Color(1, 0.97, 0.88), car_headlight_inner: new THREE.Color(1, 0.95, 0.85),
  car_tail_light: new THREE.Color(1, 0.05, 0.03), car_reverse: new THREE.Color(1, 1, 1), car_indicator: new THREE.Color(1, 0.55, 0.08),
} as const;
type LightName = keyof typeof LIGHT;

/**
 * One car drawn in full: the one being driven, stolen or left somewhere (the parked ones are instanced, fleet.ts).
 * Clear-coated paint of its colour, see-through glass (the cabin shows), lights that light up, the door, the
 * steering wheel and the wheels that turn; the body leans on its springs (pitch and roll) over the wheels.
 */
export class CarModel {
  /** at the car's middle on the ground, turned by yaw and the slope */
  root = new THREE.Group();
  /** everything but the wheels: leans on the springs about the axles' height */
  private shell = new THREE.Group();
  /** the front doors and their windows, by side */
  doors: Partial<Record<Side, THREE.Object3D>> = {};
  glass: Partial<Record<Side, THREE.Object3D>> = {};
  steering?: THREE.Object3D;
  wheels: THREE.Object3D[] = [];
  private lights = new Map<LightName, THREE.MeshStandardMaterial>();
  private paint?: THREE.MeshPhysicalMaterial;
  private paintColour = new THREE.Color(0xffffff);
  /** the car's damage (damage.ts): bent zones, smoke, fire, the burnt wreck */
  damage: CarDamage = freshDamage();
  private bent: { mesh: THREE.Mesh; orig: Float32Array; toCar: THREE.Matrix4; fromCar: THREE.Matrix4; colour?: THREE.Color }[] = [];
  private seenDamage = false;
  /** when the body was last bent, and whether a hit since waits for it (hurt) */
  private bentAt = -Infinity;
  private bendDue = false;
  private fx?: CarFireFx;
  readonly spec: CarSpec;

  constructor(cls: CarClass, colour: string, private lamps: { value: number }) {
    const s = (this.spec = cls.spec);
    const scene = cls.scene.clone(true);
    const inner = new THREE.Group();
    inner.position.y = -s.wheel_radius;
    this.shell.position.y = s.wheel_radius;
    this.shell.add(inner);
    this.root.add(this.shell);
    for (const n of ['body', 'door_l', 'door_r', 'steer_col']) { const o = scene.getObjectByName(n); if (o) inner.add(o); }
    for (const n of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
      const o = scene.getObjectByName(n);
      if (o) { this.root.add(o); this.wheels.push(o); }
    }
    this.doors = { l: this.root.getObjectByName('door_l'), r: this.root.getObjectByName('door_r') };
    this.glass = { l: this.root.getObjectByName('glass_driver'), r: this.root.getObjectByName('glass_passenger') };
    this.steering = this.root.getObjectByName('steer');
    ({ paint: this.paint, lights: this.lights } = dress(this.root, colour, lamps));
    this.paintColour.set(colour);
  }

  set colour(c: string) { this.paintColour.set(c); this.refreshDamage(); }
  /** the damage as it travels (damage.ts encodeDamage), absent for a whole car */
  get damageCode(): number | undefined { return isDamaged(this.damage) ? encodeDamage(this.damage) : undefined; }
  /**
   * Damage landed on a part of the body (a bullet, a crash): it bends there, the health
   * goes, and at none left the car catches fire ('fire' returned, once). The explosion
   * itself comes from tickDamage when the fire has burnt its seconds.
   */
  hurt(zone: Zone, amount: number): 'fire' | 'none' {
    const ev = applyDamage(this.damage, zone, amount);
    this.seenDamage = true;
    // a crash lands many hits in a few frames (every contact, every bullet of a burst): the body is bent again at
    // most every BEND_GAP seconds, the rest catches up in tickDamage, so a grinding crash does not bend every frame
    if (ev === 'fire' || performance.now() - this.bentAt > BEND_GAP * 1000) this.refreshDamage();
    else this.bendDue = true;
    return ev;
  }
  /**
   * The damage state learnt from elsewhere (a pose, a left car, the seat taken): the body
   * is bent and blackened to match. A car first seen burnt is just a wreck (no blast for
   * late joiners); one seen burning and then burnt explodes here ('explode' returned, so
   * the owner can hurt whoever is near).
   */
  setDamage(code: number | CarDamage | undefined): 'explode' | 'none' {
    const d = typeof code === 'number' || code === undefined ? cleanDamage(code) ?? freshDamage() : code;
    const was = this.damage.stage;
    this.damage = { hp: d.hp, zones: { ...d.zones }, stage: d.stage, fireLeft: d.fireLeft };
    const boom = this.seenDamage && was === 1 && d.stage === 2;
    this.seenDamage = true;
    this.refreshDamage();
    if (boom) this.fireFx().burst(this.spec);
    return boom ? 'explode' : 'none';
  }
  /** back to new (race restart): health, body, paint, glass, smoke and fire all reset */
  repair() {
    this.damage = freshDamage(); this.seenDamage = false; this.bendDue = false;
    this.refreshDamage(); this.smashed = 0; this.fx?.clear();
  }
  /** time passes on the damage: smoke and flames rise, a burning car explodes when its
   * fire is done ('explode' returned once, the burst already drawn) */
  tickDamage(dt: number): 'explode' | 'none' {
    const ev = tickDamage(this.damage, dt);
    if (ev === 'explode') { this.refreshDamage(); this.fireFx().burst(this.spec); }
    else if (this.bendDue && performance.now() - this.bentAt > BEND_GAP * 1000) this.refreshDamage();
    if (smokeLevel(this.damage) > 0 || this.damage.stage === 1 || this.fx?.busy) this.fireFx().update(dt, this.spec, this.damage);
    return ev;
  }
  /** draw the explosion burst now (the server told us this car went up) */
  burstVisual() { this.fireFx().burst(this.spec); }
  private fireFx(): CarFireFx { return this.fx ??= new CarFireFx(this.root); }
  /**
   * Bend the body to the damage: the exterior meshes get their own geometry (the class's
   * stays whole for every other car) and every vertex moves by deformVertex from its
   * original place, so repeated hits never accumulate error. A burnt car is blackened.
   */
  private refreshDamage() {
    this.bendDue = false;
    this.bentAt = performance.now();
    const d = this.damage, burnt = d.stage === 2;
    if (this.paint) {
      const bent = Math.max(0, ...Object.values(d.zones));
      this.paint.color.copy(this.paintColour).multiplyScalar(burnt ? 0.06 : d.stage === 1 ? 0.45 : 1);
      this.paint.roughness = burnt ? 0.95 : 0.42 + 0.38 * bent;   // crumpled paint is dull, not a mirror
      this.paint.clearcoat = burnt ? 0 : 0.7 - 0.55 * bent;
    }
    if (!isDamaged(d)) {   // repaired (race restart): straighten the body and un-blacken it
      for (const b of this.bent) {
        const pos = b.mesh.geometry.getAttribute('position'), v = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) { v.set(b.orig[i*3], b.orig[i*3+1], b.orig[i*3+2]).applyMatrix4(b.fromCar); pos.setXYZ(i, v.x, v.y, v.z); }
        pos.needsUpdate = true; b.mesh.geometry.computeVertexNormals(); b.mesh.geometry.computeBoundingSphere();
        const m = b.mesh.material as THREE.MeshStandardMaterial;
        if (b.colour && m.color && m.name !== 'car_paint') m.color.copy(b.colour);
      }
      return;
    }
    if (!this.bent.length) {
      this.root.updateMatrixWorld(true);
      const invInner = this.inner.matrixWorld.clone().invert();
      this.inner.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !BENDS.has((mesh.material as THREE.Material).name)) return;
        mesh.geometry = mesh.geometry.clone();        // this car's own: bending it bends nobody else
        const toCar = invInner.clone().multiply(mesh.matrixWorld);
        const pos = mesh.geometry.getAttribute('position');
        const orig = new Float32Array(pos.count * 3), v = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(toCar); orig.set([v.x, v.y, v.z], i * 3); }
        const mat = mesh.material as THREE.MeshStandardMaterial;
        this.bent.push({ mesh, orig, toCar, fromCar: toCar.clone().invert(), colour: mat.color?.clone() });
      });
    }
    const v = new THREE.Vector3();
    for (const b of this.bent) {
      const pos = b.mesh.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const [x, y, z] = deformVertex(b.orig[i * 3], b.orig[i * 3 + 1], b.orig[i * 3 + 2], this.spec, d.zones);
        v.set(x, y, z).applyMatrix4(b.fromCar);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      pos.needsUpdate = true;
      b.mesh.geometry.computeVertexNormals();
      b.mesh.geometry.computeBoundingSphere();
      const m = b.mesh.material as THREE.MeshStandardMaterial;
      if (m.color && m.name !== 'car_paint' && b.colour) m.color.copy(b.colour).multiplyScalar(burnt ? 0.25 : 1);
    }
    if (burnt) this.smashed = 63;                       // a wreck's glass is all gone or holed
  }
  /** the panes broken (glass.ts PANE_BIT): the front side windows are gone (no glass in the
   * door); the others keep their glass with a bullet-hole mark. A mask learnt from the network (a
   * left car, another player's pose) has no landing point, so its marks sit mid-pane. */
  set smashed(mask: number) {
    if (mask === 0 && this.glassMask !== 0) { for (const d of this.decals) d.removeFromParent(); this.decals = []; this.cracks.clear(); }
    this.glassMask = mask;
    if (this.glass.l) this.glass.l.visible = !(mask & 1);
    if (this.glass.r) this.glass.r.visible = !(mask & 2);
    const s = this.spec;
    for (const pane of ['front', 'rear', 'lr', 'rr'] as const) {
      if (!(mask & PANE_BIT[pane]) || this.cracks.has(pane)) continue;
      const mid: [number, number, number] = pane === 'front' ? [0, s.H * 0.74, -s.L * 0.20]
        : pane === 'rear' ? [0, s.H * 0.74, s.L * 0.26]
        : [(pane === 'lr' ? -1 : 1) * (s.W / 2 - 0.02), s.H * 0.74, s.L * 0.18];
      this.crack(pane, mid, true);
    }
  }
  /** the panes already broken (glass.ts PANE_BIT) */
  glassMask = 0;
  private cracks = new Set<Pane>();
  /** a shot broke this pane where it landed (car frame): a front side window is gone, the
   * windscreen, rear window and rear side windows keep a bullet hole with a crack spiderweb */
  breakGlass(pane: Pane, local: readonly number[]) {
    this.smashed = this.glassMask | PANE_BIT[pane];   // (draws a mid-pane mark if none yet)
    if (pane === 'l' || pane === 'r') return;          // tempered: the whole window is gone
    // a mid-pane mark from a mask learnt over the network gives way to the real landing point
    const mid = this.decals.find((d) => d.name === `hole_${pane}_mid`);
    if (mid) { mid.removeFromParent(); this.decals.splice(this.decals.indexOf(mid), 1); }
    this.crack(pane, local);
  }
  private decals: THREE.Mesh[] = [];
  /** a bullet hole in laminated glass: a decal plane on the pane at the exact landing point,
   * a procedural spiderweb (dark hole, frost ring, radial cracks and concentric arcs).
   * Every shot adds its own mark; the oldest goes past the cap. */
  private crack(pane: Pane, local: readonly number[], mid = false) {
    this.cracks.add(pane);
    const s = this.spec;
    const m = new THREE.Mesh(holeGeometry(), holeMaterial());
    const at = new THREE.Vector3(local[0], local[1], local[2]);
    // the pane's outward normal, from the same fitted planes car/glass.ts shoots against
    const belt = Math.min(s.H - 0.42, 1.02), top = s.H - 0.07;
    let n: THREE.Vector3;
    if (pane === 'lr' || pane === 'rr') n = new THREE.Vector3(pane === 'lr' ? -1 : 1, 0, 0);
    else if (pane === 'front') n = new THREE.Vector3(0, s.L * 0.20, -(top - belt + 0.06)).normalize();
    else n = new THREE.Vector3(0, s.L * 0.20, top - belt).normalize();
    at.addScaledVector(n, 0.008);                       // just proud of the glass, no z-fighting
    m.position.copy(at);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    const size = pane === 'front' ? 0.46 : 0.36;
    m.scale.set(size, size, 1);
    m.name = mid ? `hole_${pane}_mid` : `hole_${pane}`;
    m.renderOrder = 4;
    this.inner.add(m);
    this.decals.push(m);
    while (this.decals.length > 16) this.decals.shift()?.removeFromParent();
  }

  /** place it: the car's middle on the ground at (x, y, z), yaw, the slope under it (rad, nose up; left side up) and
   * the lean on the springs (nose up; left side up) */
  place(x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0, leanPitch = 0, leanRoll = 0, heave = 0) {
    this.root.position.set(x, y, z);
    this.root.rotation.set(pitch, yaw, -roll, 'YXZ');
    this.shell.rotation.set(leanPitch, 0, -leanRoll);
    this.shell.position.y = this.spec.wheel_radius + heave;    // the body on its springs, the wheels on the ground
  }

  look(l: CarLook) {
    glowAll(this.lights, l, this.damage.stage === 2 ? 0 : this.lamps.value);
    const open = THREE.MathUtils.degToRad(this.spec.door_open);
    if (this.doors.l) this.doors.l.rotation.y = -open * THREE.MathUtils.clamp(l.door, 0, 1);
    if (this.doors.r) this.doors.r.rotation.y = open * THREE.MathUtils.clamp(l.doorR ?? 0, 0, 1);
    if (this.steering) this.steering.rotation.z = l.wheel;
    this.wheels.forEach((w, i) => w.rotation.set(-(i < 2 ? l.spinF : l.spinR), i < 2 ? l.steer : 0, 0, 'YXZ'));
  }

  /** a point of the car's frame in the world (after place()) */
  toWorld(p: readonly number[], out = new THREE.Vector3()): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return out.set(p[0], p[1], p[2]).applyMatrix4(this.inner.matrixWorld);
  }
  /** a hand's target in the world (after place() and look()): on the steering wheel's rim at 10 and 2 o'clock (turned
   * with the wheel), the palm facing in to the rim and a little forward, the thumb along it towards the top; the
   * outside handle or the inside pull of the door of `door` (the passenger's: the mirror image of the driver's), the
   * wires under the column */
  hold(g: Grip, side: 'l' | 'r', wheel: number, door: Side = 'l'): HandTarget {
    const s = this.spec, sg = side === 'l' ? -1 : 1;
    this.root.updateMatrixWorld(true);
    if (g === 'wheel') {
      const col = this.steering?.parent;
      const a = THREE.MathUtils.clamp(wheel, -1.7, 1.7) - sg * 1.0;
      const R = s.steer.radius, sin = Math.sin(a), cos = Math.cos(a);
      // column frame: x right, y up, z along the column towards the driver
      const wrist = new THREE.Vector3(-sin * (R + 0.035), cos * (R + 0.035), 0.07);
      const at = new THREE.Vector3(-sin * R, cos * R, 0);
      const palm = new THREE.Vector3(sin, -cos, -0.45).normalize(), thumb = new THREE.Vector3(-sg * cos, -sg * sin, 0);
      if (!col) return { wrist: this.toWorld(s.steer.centre) };
      return { wrist: wrist.applyMatrix4(col.matrixWorld), bar: { at: at.applyMatrix4(col.matrixWorld),
        palm: palm.transformDirection(col.matrixWorld), thumb: thumb.transformDirection(col.matrixWorld), radius: 0.016 } };
    }
    const out = new THREE.Vector3();
    if (g === 'handle' || g === 'inner') {
      const hl = [s.handle[0] - s.hinge[0], s.handle[1] - s.hinge[1], s.handle[2] - s.hinge[2]];
      const mx = door === 'r' ? -1 : 1, d = this.doors[door];
      if (g === 'handle') out.set(mx * (hl[0] - 0.075), hl[1] - 0.03, hl[2] + 0.06); else out.set(mx * (hl[0] + 0.16), hl[1] + 0.02, hl[2] - 0.2);
      return { wrist: d ? out.applyMatrix4(d.matrixWorld) : this.toWorld([mx * s.handle[0], s.handle[1], s.handle[2]], out) };
    }
    return { wrist: this.toWorld([s.steer.centre[0] + 0.1, s.steer.centre[1] - 0.2, s.steer.centre[2] + 0.16], out) };
  }

  /** the frame of the leaning body (seat, steering wheel, doors) */
  get inner(): THREE.Object3D { return this.shell.children[0]; }

  dispose() {
    for (const b of this.bent) b.mesh.geometry.dispose();
    this.fx?.dispose();
    disposeModel(this.root);
  }
}

/** the exterior materials that bend with the damage (the cabin inside stays put) */
const BENDS = new Set(['car_paint', 'car_trim_black', 'car_plastic', 'car_panel_gap', 'car_seal',
  'car_headlight', 'car_headlight_inner', 'car_tail_light', 'car_indicator', 'car_reverse',
  'car_plate_band', 'car_plate_blank']);

/**
 * Smoke, flames and the explosion of one damaged car, as soft sprites in the car's frame
 * (they ride with it): grey smoke off the sides of the bonnet as the health goes (damage.ts
 * smokeFx: thin, capped, drifting outwards so the driver keeps the road in view, #318),
 * orange flames at the flanks while it burns, then a burst and a flash. Made only when a
 * car is first hurt enough to smoke, so whole cars cost nothing.
 */
class CarFireFx {
  private pool: { s: THREE.Sprite; v: THREE.Vector3; life: number; span: number; grow: number; alpha: number; max: number }[] = [];
  // No light of its own: a light added to the scene (or one turned on that was not drawn before) makes every
  // material in view compile its shaders again, a hitch of a second or more on a phone at the moment of the crash.
  // The flash is a large additive puff that fades instead, and the flames' own additive glow lights the scene.
  private flash = 0;
  private spawn = 0;
  busy = false;
  constructor(private root: THREE.Object3D) {}
  private sprite(colour: number, opacity: number, additive: boolean): THREE.Sprite {
    const m = new THREE.SpriteMaterial({ map: puffTexture(), color: colour, transparent: true, opacity,
      depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    const s = new THREE.Sprite(m);
    s.renderOrder = 6;
    this.root.add(s);
    return s;
  }
  private add(at: THREE.Vector3, v: THREE.Vector3, size: number, life: number, colour: number, opacity: number, additive: boolean, grow: number, max = 99) {
    let p = this.pool.find((q) => q.life <= 0);
    if (!p) {
      if (this.pool.length >= FIRE_POOL) return;
      p = { s: this.sprite(colour, opacity, additive), v: new THREE.Vector3(), life: 0, span: 1, grow: 0, alpha: opacity, max };
      this.pool.push(p);
    }
    const m = p.s.material as THREE.SpriteMaterial;
    m.color.set(colour); m.opacity = opacity;
    m.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    p.s.position.copy(at);
    p.s.scale.set(size, size, 1);
    p.v.copy(v); p.life = p.span = life; p.grow = grow; p.alpha = opacity; p.max = max;
    p.s.visible = true;
  }
  /** the explosion: a fireball, sparks of flame and a flash of light */
  burst(spec: CarSpec) {
    this.flash = 0.35;
    this.add(new THREE.Vector3(0, 1.2, 0), new THREE.Vector3(0, 0.5, 0), 7, 0.35, 0xfff0c0, 0.9, true, 1.5);
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * Math.PI * 2, up = Math.random() * 5.5 + 1.5, out = Math.random() * 4.5;
      this.add(new THREE.Vector3((Math.random() - 0.5) * spec.W, 0.7 + Math.random() * 0.6, (Math.random() - 0.5) * spec.L * 0.7),
        new THREE.Vector3(Math.cos(a) * out, up, Math.sin(a) * out), 1.1 + Math.random() * 1.6, 0.55 + Math.random() * 0.6,
        [0xffdd88, 0xff9933, 0xff5511, 0x553322][i % 4], 0.85, i % 4 !== 3, 2.6);
    }
    this.busy = true;
  }
  update(dt: number, spec: CarSpec, d: CarDamage) {
    const smoke = smokeLevel(d), burning = d.stage === 1, fx = smokeFx(smoke, burning);
    this.spawn -= dt;
    if ((smoke > 0 || burning) && this.spawn <= 0) {
      this.spawn = fx.interval;
      // out of the sides of the bonnet and away from the centreline (issue #318): two
      // plumes beside the A-pillars, clear of the windscreen, still obvious from outside
      const side = Math.random() < 0.5 ? -1 : 1;
      if (burning) {
        for (let i = 0; i < FLAME_FX.perTick; i++) {
          const fs = i % 2 ? -side : side;
          this.add(new THREE.Vector3(fs * (0.18 + Math.random() * 0.28) * spec.W, 0.65 + Math.random() * 0.4,
            -spec.L * 0.36 + Math.random() * spec.L * 0.5),
            new THREE.Vector3(fs * FLAME_FX.side, FLAME_FX.rise + Math.random(), FLAME_FX.back),
            FLAME_FX.size * (0.8 + Math.random() * 0.45), FLAME_FX.life * (0.8 + Math.random() * 0.45),
            [0xffcc55, 0xff8822, 0xff4400][i % 3], FLAME_FX.opacity, true, FLAME_FX.grow, FLAME_FX.maxSize);
        }
      }
      this.add(new THREE.Vector3(side * (0.28 + Math.random() * 0.25) * spec.W, 0.85,
          -spec.L * (0.30 + Math.random() * 0.10)),
        new THREE.Vector3(side * (fx.side + Math.random() * 0.3), fx.rise + Math.random() * 0.5, fx.back),
        fx.size * (0.85 + Math.random() * 0.3), fx.life * (0.85 + Math.random() * 0.3),
        burning ? 0x101010 : 0x444444, fx.opacity, false, fx.grow, fx.maxSize);
    }
    this.flash = Math.max(0, this.flash - dt);
    this.busy = this.flash > 0;
    for (const p of this.pool) {
      if (p.life <= 0) { p.s.visible = false; continue; }
      p.life -= dt;
      this.busy = true;
      p.s.position.addScaledVector(p.v, dt);
      p.v.y += dt * 0.7;                                  // hot smoke and flame keep rising
      const k = Math.min(p.max, p.s.scale.x * (1 + p.grow * dt)) / p.s.scale.x;
      p.s.scale.multiplyScalar(k);
      (p.s.material as THREE.SpriteMaterial).opacity = p.alpha * Math.max(0, p.life / p.span) ** 0.6;
    }
  }
  clear() { this.flash = 0; this.busy = false; for (const p of this.pool) { p.life = 0; p.s.visible = false; } }
  dispose() {
    for (const p of this.pool) { (p.s.material as THREE.SpriteMaterial).dispose(); p.s.removeFromParent(); }
  }
}

let puffTex: THREE.Texture | undefined;
/** one soft round puff, shared by every smoking car */
function puffTexture(): THREE.Texture {
  if (puffTex) return puffTex;
  if (typeof document === 'undefined') return puffTex = new THREE.Texture();
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  const grad = g.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.72)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  return puffTex = new THREE.CanvasTexture(cv);
}

/**
 * The materials of a model of a class: its own (the geometry stays the class's), the paint of its colour with a clear
 * coat, see-through glass, the lights ready to light up (their emissive at 0), reflections fading at night.
 */
function dress(root: THREE.Object3D, colour: string, night: { value: number }) {
  const env = carEnvironment();
  const reflect = (m: THREE.MeshStandardMaterial, k: number) => {
    m.envMap = env;
    Object.defineProperty(m, 'envMapIntensity', { get: () => k * (1 - 0.85 * night.value), set: () => {}, configurable: true });
  };
  const made = new Map<THREE.Material, THREE.Material>();
  const lights = new Map<LightName, THREE.MeshStandardMaterial>();
  let paint: THREE.MeshPhysicalMaterial | undefined;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const old = mesh.material as THREE.MeshStandardMaterial;
    let m = made.get(old) as THREE.MeshStandardMaterial | undefined;
    if (!m) {
      if (old.name === 'car_paint') {
        const p = new THREE.MeshPhysicalMaterial({ name: old.name, color: new THREE.Color(colour), roughness: 0.42, metalness: 0.05,
          clearcoat: 0.7, clearcoatRoughness: 0.08 });
        reflect(p, 0.4);
        paint = p; m = p;
      } else if (old.name === 'car_glass') {
        m = new THREE.MeshStandardMaterial({ name: old.name, color: 0x1a2026, roughness: 0.05, metalness: 0.1, transparent: true,
          opacity: 0.38, depthWrite: false, side: THREE.DoubleSide });
        reflect(m, 0.9);
      } else {
        m = old.clone();
        if (old.name in LIGHT) { lights.set(old.name as LightName, m); m.emissive = new THREE.Color(0, 0, 0); }
        if (['car_headlight', 'car_headlight_inner', 'car_rim', 'car_trim_black'].includes(old.name)) reflect(m, old.name === 'car_trim_black' ? 0.15 : 0.5);
      }
      made.set(old, m);
    }
    mesh.material = m;
    if (old.name === 'car_glass') { mesh.castShadow = false; mesh.renderOrder = 2; }
  });
  return { paint, lights };
}

/** the lights as a look wants them */
function glowAll(lights: Map<LightName, THREE.MeshStandardMaterial>, l: CarLook, night: number) {
  const glow = (n: LightName, k: number) => {
    const m = lights.get(n);
    if (m) m.emissive.copy(LIGHT[n]).multiplyScalar(k);
  };
  glow('car_headlight', l.lights ? 2.2 : 0);
  glow('car_headlight_inner', l.lights ? 1.6 : 0);
  glow('car_tail_light', l.brake ? 3 : l.lights ? 0.9 + 0.4 * night : 0);
  glow('car_reverse', l.reverse ? 2.2 : 0);
  glow('car_indicator', l.hazard ? 2.6 : 0);
}

function disposeModel(root: THREE.Object3D) {
  root.removeFromParent();
  const mats = new Set<THREE.Material>();                       // this model's own materials (the geometry is the class's)
  root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) mats.add(m); });
  for (const m of mats) m.dispose();
}

/**
 * One two-wheeler drawn in full (assets/src/bikes.py): the one being ridden, or left somewhere. Its paint, its lights
 * that light up, the handlebar turning about the raked steering axis with the front wheel, the wheels rolling, the
 * side stand folding up, and the lean: into a turn (place's roll, the whole bike about the line of its tyres) and on
 * its side stand (look's lean, the bike alone: the rider, in `inner`, stands upright beside it).
 */
export class BikeModel {
  root = new THREE.Group();
  /** the rider's frame: the bike's place, its slope and its lean into turns, not its lean on the stand */
  private frame = new THREE.Group();
  /** the bike itself, leaning on its stand about the line of the tyres */
  private tilt = new THREE.Group();
  private fork?: THREE.Object3D;
  private wheelF?: THREE.Object3D;
  private wheelR?: THREE.Object3D;
  private stand?: THREE.Object3D;
  private lights: Map<LightName, THREE.MeshStandardMaterial>;
  private paint?: THREE.MeshPhysicalMaterial;
  /** the grips (left, right) and the key in the frame of the fork and of the bike */
  private grips: THREE.Vector3[] = [];
  private key: THREE.Vector3;
  private standAxis: THREE.Vector3;
  readonly spec: CarSpec;
  /** cars only: a two-wheeler has no doors nor windows */
  doors: Partial<Record<Side, THREE.Object3D>> = {};

  constructor(cls: CarClass, colour: string, private lamps: { value: number }) {
    const s = (this.spec = cls.spec);
    const scene = cls.scene.clone(true);
    this.root.add(this.frame);
    this.frame.add(this.tilt);
    for (const n of ['body', 'fork_axis', 'wheel_r', 'stand']) { const o = scene.getObjectByName(n); if (o) this.tilt.add(o); }
    this.fork = this.tilt.getObjectByName('fork');
    this.wheelF = this.tilt.getObjectByName('wheel_f');
    this.wheelR = this.tilt.getObjectByName('wheel_r');
    this.stand = this.tilt.getObjectByName('stand');
    this.standAxis = new THREE.Vector3(...(s.stand_axis ?? [1, 0, 0])).normalize();
    this.key = new THREE.Vector3(...(s.key ?? s.steer.centre));
    // the grips into the fork's frame (built with the handlebar straight)
    this.root.updateMatrixWorld(true);
    const toFork = this.fork ? this.fork.matrixWorld.clone().invert() : new THREE.Matrix4();
    for (const g of s.grips ?? [s.handle, s.handle]) this.grips.push(new THREE.Vector3(...g).applyMatrix4(toFork));
    ({ paint: this.paint, lights: this.lights } = dress(this.root, colour, lamps));
  }

  set colour(c: string) { this.paint?.color.set(c); }
  /** cars only: a two-wheeler is not bent, burnt or exploded (damage.ts is for cars) */
  damage: CarDamage = freshDamage();
  get damageCode(): number | undefined { return undefined; }
  hurt(_zone: Zone, _amount: number): 'fire' | 'none' { return 'none'; }
  setDamage(_code: number | CarDamage | undefined): 'explode' | 'none' { return 'none'; }
  tickDamage(_dt: number): 'explode' | 'none' { return 'none'; }
  burstVisual() { /* no explosion */ }
  repair() { /* nothing to repair */ }
  /** cars only (a broken window) */
  set smashed(_mask: number) { /* no glass */ }
  glassMask = 0;
  breakGlass(_pane: Pane, _local: readonly number[]) { /* no glass */ }

  /** place it: its middle on the ground at (x, y, z), yaw, the slope under it (rad, nose up) and its roll (left side
   * up: minus its lean into a turn) */
  place(x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0) {
    this.root.position.set(x, y, z);
    this.root.rotation.set(pitch, yaw, -roll, 'YXZ');
  }

  look(l: CarLook) {
    glowAll(this.lights, l, this.lamps.value);
    this.tilt.rotation.z = (this.spec.lean ?? 0) * THREE.MathUtils.clamp(l.lean ?? 1, 0, 1);
    if (this.fork) this.fork.rotation.y = l.steer;
    this.wheelF?.rotation.set(-l.spinF, 0, 0);
    this.wheelR?.rotation.set(-l.spinR, 0, 0);
    if (this.stand) this.stand.quaternion.setFromAxisAngle(this.standAxis, (this.spec.stand_up ?? 0) * (1 - THREE.MathUtils.clamp(l.stand ?? 1, 0, 1)));
  }

  /** a point of the bike's frame (the rider's: upright) in the world (after place()) */
  toWorld(p: readonly number[], out = new THREE.Vector3()): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return out.set(p[0], p[1], p[2]).applyMatrix4(this.frame.matrixWorld);
  }

  /** a hand's target in the world (after place() and look()): on its grip of the handlebar (as it is turned and
   * leaning), the palm over the grip and a little forward, the thumb round it towards the middle; the right hand at
   * the ignition key ('column'). The other grips of a car (the door's) are the grips too */
  hold(g: Grip, side: 'l' | 'r', _wheel = 0, _door: Side = 'l'): HandTarget {
    this.root.updateMatrixWorld(true);
    if (g === 'column') return { wrist: this.key.clone().applyMatrix4(this.tilt.matrixWorld).add(new THREE.Vector3(0, 0.03, 0.05).applyQuaternion(this.frame.getWorldQuaternion(new THREE.Quaternion()))) };
    const i = side === 'l' ? 0 : 1, sg = side === 'l' ? -1 : 1;
    const m = (this.fork ?? this.tilt).matrixWorld;
    const at = this.grips[i].clone().applyMatrix4(m);
    const q = (this.fork ?? this.tilt).getWorldQuaternion(new THREE.Quaternion());
    // in the bike's frame: x right, y up, z back; the palm faces down and forward onto the grip
    const palm = new THREE.Vector3(0, -0.75, -0.66).normalize().applyQuaternion(q);
    const thumb = new THREE.Vector3(-sg, 0, 0).applyQuaternion(q);
    const wrist = at.clone().addScaledVector(palm, -0.06);
    return { wrist, bar: { at, palm, thumb, radius: 0.02 } };
  }

  /** the rider's frame (seat, eye, where one stands beside it) */
  get inner(): THREE.Object3D { return this.frame; }

  dispose() { disposeModel(this.root); }
}

/** a car or a two-wheeler, as the game handles them */
export type VehicleModel = CarModel | BikeModel;
/** the model of a class: a two-wheeler's (spec.bike) or a car's */
export function makeModel(cls: CarClass, colour: string, lamps: { value: number }): VehicleModel {
  return cls.spec.bike ? new BikeModel(cls, colour, lamps) : new CarModel(cls, colour, lamps);
}

/** the bullet-hole decal, shared by every car: one plane, one procedural texture */
let holeGeo: THREE.PlaneGeometry | undefined, holeMat: THREE.MeshBasicMaterial | undefined;
function holeGeometry(): THREE.PlaneGeometry { return holeGeo ??= new THREE.PlaneGeometry(1, 1); }
function holeMaterial(): THREE.MeshBasicMaterial {
  if (holeMat) return holeMat;
  if (typeof document === 'undefined')   // tests in Node: the mark without its texture
    return holeMat = new THREE.MeshBasicMaterial({ color: 0xeaf4ff, transparent: true, opacity: 0.6, depthWrite: false });
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d')!, c = S / 2;
  // frosted ring round the hole, fading out
  const frost = g.createRadialGradient(c, c, 4, c, c, S * 0.30);
  frost.addColorStop(0, 'rgba(235,245,255,0.95)');
  frost.addColorStop(0.35, 'rgba(220,238,250,0.55)');
  frost.addColorStop(1, 'rgba(220,238,250,0)');
  g.fillStyle = frost; g.beginPath(); g.arc(c, c, S * 0.30, 0, Math.PI * 2); g.fill();
  // radial cracks, uneven lengths, a few branching
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.strokeStyle = 'rgba(240,248,255,0.9)'; g.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + rnd() * 0.35, len = S * (0.20 + rnd() * 0.28);
    g.lineWidth = 1 + rnd() * 1.4;
    g.beginPath(); g.moveTo(c, c);
    const mx = c + Math.cos(a + 0.12) * len * 0.55, my = c + Math.sin(a + 0.12) * len * 0.55;
    g.lineTo(mx, my); g.lineTo(c + Math.cos(a) * len, c + Math.sin(a) * len); g.stroke();
    if (rnd() < 0.6) {   // a branch off the middle
      const a2 = a + (rnd() < 0.5 ? -0.7 : 0.7);
      g.lineWidth = 0.8;
      g.beginPath(); g.moveTo(mx, my); g.lineTo(mx + Math.cos(a2) * len * 0.35, my + Math.sin(a2) * len * 0.35); g.stroke();
    }
  }
  // concentric arc cracks between the radials
  for (const r of [0.10, 0.17, 0.26, 0.37]) {
    for (let i = 0; i < 7; i++) {
      if (rnd() < 0.35) continue;
      const a0 = rnd() * Math.PI * 2, sweep = 0.5 + rnd() * 0.9;
      g.lineWidth = 0.9;
      g.beginPath(); g.arc(c, c, S * r * (0.9 + rnd() * 0.2), a0, a0 + sweep); g.stroke();
    }
  }
  // the hole itself: dark, with a bright chipped rim
  g.fillStyle = 'rgba(8,10,12,0.96)';
  g.beginPath(); g.arc(c, c, S * 0.035, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 2.5;
  g.beginPath(); g.arc(c, c, S * 0.045, 0, Math.PI * 2); g.stroke();
  const tex = new THREE.CanvasTexture(cv);
  tex.anisotropy = 4;
  holeMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide });
  return holeMat;
}
