import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { carEnvironment } from '../models';
import type { CarSpec } from './physics';
import type { Grip, Side } from './steal';
import type { HandTarget } from '../anims';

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
  specs ??= fetch(`${BASE}cars.json`).then((r) => { if (!r.ok) throw new Error(`cars.json ${r.status}`); return r.json(); });
  return specs;
}

/** a class's model and spec, loaded once */
export function carClass(kind: string): Promise<CarClass> {
  let p = classes.get(kind);
  if (!p) {
    p = Promise.all([carSpecs(), new GLTFLoader().loadAsync(`${BASE}car_${kind}.glb`)]).then(([all, g]) => {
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

/** what a model shows besides where it is: the lights, the door, the steering wheel, the wheels */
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
    const env = carEnvironment();
    const night = lamps;
    const reflect = (m: THREE.MeshStandardMaterial, k: number) => {
      m.envMap = env;
      Object.defineProperty(m, 'envMapIntensity', { get: () => k * (1 - 0.85 * night.value), set: () => {}, configurable: true });
    };
    const made = new Map<THREE.Material, THREE.Material>();
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const old = mesh.material as THREE.MeshStandardMaterial;
      let m = made.get(old) as THREE.MeshStandardMaterial | undefined;
      if (!m) {
        if (old.name === 'car_paint') {
          const p = new THREE.MeshPhysicalMaterial({ name: old.name, color: new THREE.Color(colour), roughness: 0.42, metalness: 0.05,
            clearcoat: 0.7, clearcoatRoughness: 0.08 });
          reflect(p, 0.4);
          this.paint = p; m = p;
        } else if (old.name === 'car_glass') {
          m = new THREE.MeshStandardMaterial({ name: old.name, color: 0x1a2026, roughness: 0.05, metalness: 0.1, transparent: true,
            opacity: 0.38, depthWrite: false, side: THREE.DoubleSide });
          reflect(m, 0.9);
        } else {
          m = old.clone();
          if (old.name in LIGHT) { this.lights.set(old.name as LightName, m); m.emissive = new THREE.Color(0, 0, 0); }
          if (['car_headlight', 'car_headlight_inner', 'car_rim', 'car_trim_black'].includes(old.name)) reflect(m, old.name === 'car_trim_black' ? 0.15 : 0.5);
        }
        made.set(old, m);
      }
      mesh.material = m;
      if (old.name === 'car_glass') { mesh.castShadow = false; mesh.renderOrder = 2; }
    });
  }

  set colour(c: string) { this.paint?.color.set(c); }
  /** the side windows smashed (no glass in the door): 1 the driver's, 2 the passenger's */
  set smashed(mask: number) {
    if (this.glass.l) this.glass.l.visible = !(mask & 1);
    if (this.glass.r) this.glass.r.visible = !(mask & 2);
  }

  /** place it: the car's middle on the ground at (x, y, z), yaw, the slope under it (rad, nose up; left side up) and
   * the lean on the springs (nose up; left side up) */
  place(x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0, leanPitch = 0, leanRoll = 0) {
    this.root.position.set(x, y, z);
    this.root.rotation.set(pitch, yaw, -roll, 'YXZ');
    this.shell.rotation.set(leanPitch, 0, -leanRoll);
  }

  look(l: CarLook) {
    const night = this.lamps.value;
    const glow = (n: LightName, k: number) => {
      const m = this.lights.get(n);
      if (m) m.emissive.copy(LIGHT[n]).multiplyScalar(k);
    };
    glow('car_headlight', l.lights ? 2.2 : 0);
    glow('car_headlight_inner', l.lights ? 1.6 : 0);
    glow('car_tail_light', l.brake ? 3 : l.lights ? 0.9 + 0.4 * night : 0);
    glow('car_reverse', l.reverse ? 2.2 : 0);
    glow('car_indicator', l.hazard ? 2.6 : 0);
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
    this.root.removeFromParent();
    const mats = new Set<THREE.Material>();                     // this car's own materials (the geometry is the class's)
    this.root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) mats.add(m); });
    for (const m of mats) m.dispose();
  }
}
