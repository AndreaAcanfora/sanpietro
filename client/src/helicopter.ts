import * as THREE from 'three';
import { mergeByMaterial } from './merge';
import type { Player } from './player';
import type { Character } from './character';
import { gltfLoader } from './gltf';
import { fetchBuffer, worldUrl } from './world';

/**
 * The yellow helicopter on the Carloforte dam (Danilo's screenshot, 14 Dec 2026):
 * a painted H helipad where the dam arm turns south-east, a usable helicopter parked on it.
 * F (🚁 on phones, X on a pad) gets in and out (out only once landed). Flight controls follow
 * the cars/scooters: W/S pitch forward/back, A/D yaw, Space up, C or Shift down, V swaps the
 * rear chase view (like the cars) with the first-person cockpit (dashboard, sticks, windshield).
 * Twin machine guns under the fuselage fire with the dedicated right-hand button (also mouse
 * click / X key / pad RT): tracers, muzzle flash, sound, heat. Touch gets right-side buttons
 * for fire, up, down, camera and exit. Landing on terrain or the pad settles it; ditching in
 * the sea resets it to the pad.
 */

/** helipad centre on the dam (local metres; the dam arm junction in Danilo's screenshot) */
/** paved dam arm is ~8 m wide here: the whole marking (disc, ring, H, lamps) stays inside it */
export const DAM_PAVED_WIDTH = 8;
export const HELIPAD = { x: 3796, z: -835, y: 2.4, r: 3.55, yaw: -0.72 }; // Eliporto d'emergenza Carloforte, Diga Nord (OSM/open coords 39.147177, 8.311979)

export interface HeliState { x: number; y: number; z: number; yaw: number; vx: number; vy: number; vz: number; pitch: number; roll: number; rotor: number; landed: boolean }
export interface HeliInput { pitch: number; yaw: number; lift: number }   // each -1..1

export type { HeliShared } from './helisave';
export { cleanHeli } from './helisave';
import { heliBoardBlock, type HeliShared } from './helisave';
import { KeyHint, controlsMode } from './keyhint';
export const heliStart = (): HeliState => ({ x: HELIPAD.x, y: HELIPAD.y + 0.55, z: HELIPAD.z, yaw: HELIPAD.yaw, vx: 0, vy: 0, vz: 0, pitch: 0, roll: 0, rotor: 0, landed: true });

/** Every desktop key that works in flight, shown like the car's hints when
 * the pilot gets in (keyhint.ts). Kept next to input() so they cannot drift. */
export const HELI_DESKTOP_KEYS =
  '<kbd>W</kbd><kbd>S</kbd> avanti/indietro · <kbd>A</kbd><kbd>D</kbd> gira · <kbd>Spazio</kbd> sali · ' +
  '<kbd>C</kbd>/<kbd>Shift</kbd> scendi · <kbd>V</kbd> visuale cabina · <kbd>F</kbd> scendi (da atterrato)';

/**
 * Occupants in the helicopter's own frame (origin on the skids under the mast, nose -z, metres),
 * matched to the tour model's cabin (about 2.1 m wide, nose at z=-3.5, cabin z=-3..0.3): the hip
 * point of each seat, the pilot's eye above his hips, and where his hands hold the controls.
 * Every occupant is placed from these points through the helicopter's yaw/pitch/roll, so a body
 * turns with the helicopter instead of staying behind and poking out of the door in a turn.
 * The pilot sits on the left, as the game has always had him.
 */
export const HELI_SEATS: [number, number, number][] = [
  [-0.48, 1.08, -1.35], [0.48, 1.08, -1.35], [-0.48, 1.08, -0.15], [0.48, 1.08, -0.15],
];
export const HELI_EYE: [number, number, number] = [-0.48, 1.67, -1.36];
export const HELI_CYCLIC: [number, number, number] = [-0.48, 0.98, -1.82];       // the grip, between the pilot's legs
export const HELI_COLLECTIVE: [number, number, number] = [-0.86, 0.98, -1.28];   // the grip, at his left hand
/** where a seated body's root goes so its hips land on the seat's hip point (car/steal.ts seatRoot) */
export function heliSeatRoot(seat: number, hips: readonly [number, number, number]): [number, number, number] {
  const p = HELI_SEATS[seat % HELI_SEATS.length];
  return [p[0] + hips[0], p[1] - hips[1], p[2] + hips[2]];
}
/** a point of the helicopter's frame in the world, through its yaw/pitch/roll */
export function heliToWorld(s: Pick<HeliState, 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'roll'>,
  p: readonly [number, number, number]): THREE.Vector3 {
  return new THREE.Vector3(p[0], p[1], p[2])
    .applyEuler(new THREE.Euler(s.pitch, s.yaw, s.roll, 'YXZ'))
    .add(new THREE.Vector3(s.x, s.y - 0.55, s.z));
}

/**
 * The orientation of a body seated in the helicopter: the helicopter's own yaw/pitch/roll, then
 * the half-turn that faces the glTF model (it faces +z) towards the nose (-z). The half-turn must
 * come last: Euler(pitch, yaw + PI, roll) instead flips the pitch and the roll, so in a right
 * bank the body leaned left, out of the door, while the cabin banked right around it.
 */
export function heliBodyQuat(s: Pick<HeliState, 'yaw' | 'pitch' | 'roll'>): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(s.pitch, s.yaw, s.roll, 'YXZ'))
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
}

/**
 * Can the pilot get out now? Landed, or effectively on the ground (a hand's breadth above the
 * surface and barely moving) even if the landed flag has not caught up: pressing F then must
 * work, never silently do nothing. In the air it is false and the HUD says to land first.
 */
export function canExitHeli(s: HeliState, groundY: number): boolean {
  if (s.landed) return true;
  const alt = s.y - (groundY + 0.55);
  return alt < 0.4 && Math.hypot(s.vx, s.vz) < 3 && Math.abs(s.vy) < 3;
}
/** where the pilot's eyes end up after getting out: beside the right door, feet on the skid line */
export function heliExitSpot(s: Pick<HeliState, 'x' | 'y' | 'z' | 'yaw'>): THREE.Vector3 {
  return new THREE.Vector3(s.x + Math.cos(s.yaw) * 2.6, s.y + 1.15, s.z - Math.sin(s.yaw) * 2.6);
}

/** one physics step; groundY is the surface under the skids (terrain, pad deck or sea) */
export function stepHeli(s: HeliState, input: HeliInput, dt: number, groundY: number, flying: boolean): HeliState {
  const o = { ...s };
  o.rotor = Math.min(1, Math.max(0, o.rotor + (flying ? dt * 0.45 : -dt * 0.25)));
  if (!flying || o.rotor < 0.55) { o.vx *= 0.9; o.vz *= 0.9; o.vy = 0; o.pitch *= 0.9; o.roll *= 0.9; return o; }
  o.yaw += input.yaw * dt * 1.15;
  const fx = -Math.sin(o.yaw), fz = -Math.cos(o.yaw);          // forward (yaw 0 = north)
  const accel = 13;
  o.vx += fx * input.pitch * accel * dt;
  o.vz += fz * input.pitch * accel * dt;
  o.vy += (input.lift * 9 - o.vy * 1.6) * dt * 2.2;
  const drag = Math.exp(-dt * 0.55);
  o.vx *= drag; o.vz *= drag;
  const sp = Math.hypot(o.vx, o.vz), max = 46;
  if (sp > max) { o.vx *= max / sp; o.vz *= max / sp; }
  o.x += o.vx * dt; o.z += o.vz * dt; o.y += o.vy * dt;
  o.pitch += ((-input.pitch * 0.32) - o.pitch) // nose -z: forward = nose down (negative rotation.x) * Math.min(1, dt * 3);
  o.roll += ((-input.yaw * 0.28) - o.roll) * Math.min(1, dt * 3);
  const floor = groundY + 0.55;
  if (o.y <= floor) {
    o.y = floor;
    o.landed = Math.abs(o.vy) < 3.5 && sp < 9;
    if (o.vy < 0) o.vy = 0;
    if (o.landed) { o.vx *= Math.exp(-dt * 4); o.vz *= Math.exp(-dt * 4); }
  } else o.landed = false;
  return o;
}

/** heat/ammo for the twin guns: shots per second, heat 0..1, overheated locks until cool */
export class HeliGuns {
  ammo = 900; heat = 0; private cool = 0;
  get canFire() { return this.ammo > 0 && this.cool <= 0; }
  /** returns shots fired this frame */
  update(dt: number, firing: boolean): number {
    this.cool = Math.max(0, this.cool - dt);
    this.heat = Math.max(0, this.heat - dt * (firing ? 0.12 : 0.35));
    if (!firing || !this.canFire) return 0;
    const shots = Math.min(this.ammo, Math.max(1, Math.round(dt * 14)));
    this.ammo -= shots; this.heat += shots * 0.055;
    if (this.heat >= 1) { this.heat = 1; this.cool = 2.2; }
    return shots;
  }
}

const mat = (c: number, r = 0.55, m = 0.15) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
function box(g: THREE.Group, w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z); mesh.castShadow = true; g.add(mesh); return mesh;
}
function cyl(g: THREE.Group, r0: number, r1: number, len: number, x: number, y: number, z: number, material: THREE.Material, rx = 0, rz = 0) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, len, 14), material);
  mesh.position.set(x, y, z); mesh.rotation.set(rx, 0, rz); mesh.castShadow = true; g.add(mesh); return mesh;
}

/** yellow rescue helicopter in the spirit of Danilo's reference (AW109-like): sleek nose,
 * dark tinted glazing, black stripe, blue medical star, wheeled gear, 4-blade rotor with
 * yellow tips, striped tail fin; nose towards -z, cockpit interior for first person. */
export function makeHelicopter(): { group: THREE.Group; rotor: THREE.Group; tailRotor: THREE.Group; guns: THREE.Object3D[]; cockpit: THREE.Group } {
  const g = new THREE.Group(); g.name = 'elicottero-giallo-soccorso';
  const yellow = mat(0xf5b800, 0.34, 0.22), yellow2 = mat(0xffcf1f, 0.36, 0.2), dark = mat(0x17191d, 0.55, 0.45);
  const black = mat(0x0d0f12, 0.7, 0.2), blue = mat(0x1668b4, 0.45, 0.1), white = mat(0xf4f1e8, 0.5, 0.05);
  const glass = new THREE.MeshStandardMaterial({ color: 0x14202c, roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.88 });
  const sph = (sx: number, sy: number, sz: number, x: number, y: number, z: number, material: THREE.Material, name = '') => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), material);
    m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.castShadow = true; m.name = name; g.add(m); return m;
  };
  // sleek fuselage: rounded cabin, tapered nose, raised engine deck
  sph(0.98, 0.92, 2.05, 0, 1.48, 0.28, yellow, 'fuselage');
  sph(0.82, 0.72, 1.05, 0, 1.30, -1.45, yellow2, 'nose');
  sph(0.55, 0.48, 0.72, 0, 1.18, -2.18, yellow, 'nose-tip');
  box(g, 1.72, 0.52, 3.15, 0, 0.78, 0.18, yellow);                              // belly
  box(g, 1.28, 0.42, 2.05, 0, 2.34, 0.42, yellow2);                            // engine deck
  for (const sx of [-0.42, 0.42]) {                                            // intakes + exhausts
    box(g, 0.52, 0.24, 0.72, sx, 2.56, -0.18, dark).name = 'intake';
    cyl(g, 0.17, 0.21, 0.72, sx * 1.55, 2.34, 1.28, dark, Math.PI / 2).name = 'exhaust';
    box(g, 0.06, 0.30, 1.55, sx * 2.02, 1.08, 0.72, black);                    // black cheatline
    // tinted cockpit + cabin windows, door outlines
    const win = box(g, 0.05, 0.62, 0.92, sx * 1.94, 1.78, -1.02, glass); win.name = 'cockpit-window'; win.rotation.z = sx > 0 ? -0.10 : 0.10;
    const win2 = box(g, 0.05, 0.58, 0.78, sx * 2.00, 1.76, -0.02, glass); win2.name = 'cabin-window';
    const win3 = box(g, 0.05, 0.50, 0.62, sx * 1.94, 1.74, 0.82, glass); win3.name = 'rear-window';
    for (const dz of [-1.48, -0.52, 0.42, 1.18]) box(g, 0.035, 1.28, 0.045, sx * 2.01, 1.42, dz, black);
    box(g, 0.035, 0.045, 2.70, sx * 2.01, 2.08, -0.15, black);
    box(g, 0.05, 0.07, 0.34, sx * 2.03, 1.48, -0.62, dark);                    // handles
    // blue medical star-of-life emblem on the rear cabin
    const star = new THREE.Group(); star.name = 'medical-star'; star.position.set(sx * 2.04, 1.38, 1.02); star.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2; g.add(star);
    for (let i = 0; i < 3; i++) { const bar = box(star, 0.13, 0.62, 0.03, 0, 0, 0, blue); bar.rotation.z = i * Math.PI / 3; }
    // RESCUE decal (canvas texture, no external asset)
    const cv = typeof document !== 'undefined' ? document.createElement('canvas') : null; if (cv) { cv.width = 256; cv.height = 48; }
    const ctx = cv?.getContext('2d'); if (ctx) { ctx.fillStyle = '#f5b800'; ctx.fillRect(0, 0, 256, 48); ctx.fillStyle = '#17191d'; ctx.font = 'bold 34px system-ui'; ctx.textAlign = 'center'; ctx.fillText('RESCUE', 128, 36); }
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.24), new THREE.MeshStandardMaterial({ map: cv ? new THREE.CanvasTexture(cv) : undefined, color: 0xf5b800, roughness: 0.5 }));
    decal.name = 'rescue-decal'; decal.position.set(sx * 2.03, 2.18, 0.18); decal.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2; g.add(decal);
    // sponsons + main wheels (wheeled gear like the reference, no skids)
    const spon = box(g, 0.42, 0.34, 1.55, sx * 2.05, 0.72, 0.55, yellow); spon.name = 'sponson';
    cyl(g, 0.07, 0.07, 0.62, sx * 2.10, 0.42, 0.82, dark, 0, sx > 0 ? 0.28 : -0.28).name = 'gear-strut';
    const wheel = cyl(g, 0.30, 0.30, 0.22, sx * 2.22, 0.30, 0.92, black, 0, Math.PI / 2); wheel.name = 'main-wheel';
    cyl(g, 0.13, 0.13, 0.24, sx * 2.22, 0.30, 0.92, white, 0, Math.PI / 2);
  }
  // windshield: two raked dark panes with centre pillar
  for (const sx of [-0.42, 0.42]) {
    const pane = box(g, 0.78, 0.88, 0.06, sx, 1.86, -1.86, glass); pane.name = 'windshield';
    pane.rotation.x = -0.42; pane.rotation.y = sx > 0 ? -0.22 : 0.22;
  }
  box(g, 0.09, 0.95, 0.09, 0, 1.88, -1.92, yellow).rotation.x = -0.42;
  // nose wheel
  cyl(g, 0.055, 0.055, 0.62, 0, 0.48, -1.82, dark).name = 'nose-strut';
  const nw = cyl(g, 0.21, 0.21, 0.16, 0, 0.21, -1.82, black, 0, Math.PI / 2); nw.name = 'nose-wheel';
  cyl(g, 0.09, 0.09, 0.18, 0, 0.21, -1.82, white, 0, Math.PI / 2);
  // tail boom, striped fin, stabiliser, tail rotor
  cyl(g, 0.34, 0.12, 4.35, 0, 1.72, 3.85, yellow, Math.PI / 2 - 0.045).name = 'tail-boom';
  box(g, 0.05, 0.16, 3.7, 0.24, 1.62, 3.85, black); box(g, 0.05, 0.16, 3.7, -0.24, 1.62, 3.85, black);
  const fin = box(g, 0.11, 1.55, 0.92, 0, 2.28, 5.92, yellow); fin.name = 'tail-fin'; fin.rotation.x = 0.18;
  for (let i = 0; i < 3; i++) box(g, 0.13, 0.17, 0.80, 0, 1.86 + i * 0.34, 5.98 - i * 0.06, i % 2 ? white : black);
  box(g, 1.85, 0.08, 0.52, 0, 1.94, 5.05, yellow).name = 'stabiliser';
  for (const sx of [-0.88, 0.88]) box(g, 0.08, 0.42, 0.46, sx, 2.02, 5.05, yellow2);
  const tailRotor = new THREE.Group(); tailRotor.name = 'tail-rotor'; tailRotor.position.set(0.17, 2.42, 5.92); g.add(tailRotor);
  for (let i = 0; i < 2; i++) { const b = box(tailRotor, 0.05, 1.62, 0.17, 0, 0, 0, dark); b.rotation.x = i * Math.PI / 2; }
  cyl(tailRotor, 0.11, 0.11, 0.16, 0, 0, 0, yellow, 0, Math.PI / 2);
  // main rotor: mast, hub, swashplate, pitch links, 4 long blades with yellow tips
  cyl(g, 0.15, 0.19, 0.62, 0, 2.78, 0.28, dark).name = 'mast';
  cyl(g, 0.34, 0.34, 0.10, 0, 2.86, 0.28, dark).name = 'swashplate';
  const rotor = new THREE.Group(); rotor.name = 'main-rotor'; rotor.position.set(0, 3.12, 0.28); g.add(rotor);
  cyl(rotor, 0.30, 0.36, 0.24, 0, 0.02, 0, dark).name = 'rotor-hub';
  sph(0.30, 0.18, 0.30, 0, 3.28, 0.28, yellow2, 'hub-cap');
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Group(); blade.rotation.y = i * Math.PI / 2 + 0.4; rotor.add(blade);
    const b = box(blade, 0.30, 0.045, 5.15, 0, 0, -2.85, dark); b.name = 'rotor-blade'; b.rotation.x = 0.035;
    box(blade, 0.31, 0.05, 0.72, 0, 0.01, -5.12, yellow2).name = 'blade-tip';
    cyl(blade, 0.025, 0.025, 0.42, 0.16, -0.22, -0.42, dark).name = 'pitch-link';
  }
  // navigation lights + beacon + pitot + antennas + wipers
  for (const [sx, c] of [[-1.28, 0xff2a1a], [1.28, 0x2aff5a]] as const) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), mat(c, 0.25));
    lamp.name = 'nav-light'; lamp.position.set(sx, 0.78, 0.95); g.add(lamp);
  }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), mat(0xff2a1a, 0.3));
  beacon.position.set(0, 3.12, 5.92); g.add(beacon);
  cyl(g, 0.018, 0.018, 0.72, 0.35, 1.05, -2.72, dark, Math.PI / 2).name = 'pitot';
  box(g, 0.04, 0.34, 0.22, 0, 0.42, 1.55, dark).name = 'antenna';
  for (const sx of [-0.42, 0.42]) { const w = box(g, 0.035, 0.62, 0.035, sx, 1.72, -2.02, black); w.rotation.x = -0.42; w.rotation.z = sx > 0 ? 0.35 : -0.35; }
  // twin machine guns underneath, detailed mounts/barrels/ammo boxes
  const guns: THREE.Object3D[] = [];
  for (const sx of [-1.02, 1.02]) {
    const gun = new THREE.Group(); gun.name = 'machine-gun'; gun.position.set(sx, 0.46, -0.62); g.add(gun);
    box(gun, 0.34, 0.38, 1.28, 0, 0, 0, dark);
    box(gun, 0.40, 0.16, 0.72, 0, 0.27, -0.18, mat(0x2c3036, 0.6, 0.4));
    for (const bx of [-0.09, 0.09]) {
      cyl(gun, 0.042, 0.042, 1.45, bx, 0.03, -1.28, black, Math.PI / 2).name = 'gun-barrel';
      cyl(gun, 0.065, 0.065, 0.24, bx, 0.03, -1.92, dark, Math.PI / 2).name = 'muzzle-brake';
    }
    box(gun, 0.42, 0.46, 0.62, 0, -0.06, 0.62, mat(0x3a3f35, 0.8)).name = 'ammo-box';
    cyl(gun, 0.05, 0.05, 0.55, 0, 0.42, 0.28, dark, 0, sx > 0 ? -0.35 : 0.35).name = 'gun-mount';
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.03, -2.08); gun.add(muzzle); guns.push(muzzle);
  }
  // cockpit interior: glareshield, glass screens, gauges, console, seats+belts, sticks, pedals
  const cockpit = new THREE.Group(); cockpit.name = 'cockpit'; g.add(cockpit);
  const dash = box(cockpit, 1.58, 0.66, 0.30, 0, 1.30, -1.58, mat(0x1d2127, 0.85)); dash.rotation.x = -0.16;
  box(cockpit, 1.62, 0.10, 0.52, 0, 1.68, -1.50, mat(0x14171c, 0.9));
  for (let i = 0; i < 4; i++) {
    const scr = box(cockpit, 0.34, 0.30, 0.035, -0.57 + i * 0.38, 1.44, -1.745, mat(i % 2 ? 0x1d5f7a : 0x274b2e, 0.25));
    scr.name = 'cockpit-screen'; scr.rotation.y = Math.PI;
  }
  for (let i = 0; i < 6; i++) {
    const gauge = new THREE.Mesh(new THREE.CircleGeometry(0.085, 18), mat(i % 2 ? 0x7fd4ff : 0xffd34d, 0.3));
    gauge.position.set(-0.58 + (i % 3) * 0.58, 1.10 - Math.floor(i / 3) * 0.02, -1.745); gauge.rotation.y = Math.PI; cockpit.add(gauge);
  }
  box(cockpit, 0.42, 0.34, 1.05, 0, 1.02, -0.92, mat(0x22262e, 0.85)).name = 'centre-console';
  for (let i = 0; i < 8; i++) box(cockpit, 0.055, 0.035, 0.055, -0.12 + (i % 4) * 0.08, 1.21, -1.18 + Math.floor(i / 4) * 0.30, mat(i % 3 ? 0xd8d8d8 : 0xff4444, 0.4));
  for (const sx of [-0.44, 0.44]) {
    box(cockpit, 0.56, 0.17, 0.56, sx, 0.94, -0.42, mat(0x3d4a55, 0.95)).name = 'seat';
    const back = box(cockpit, 0.56, 0.95, 0.15, sx, 1.42, -0.12, mat(0x3d4a55, 0.95)); back.rotation.x = 0.10;
    box(cockpit, 0.34, 0.22, 0.12, sx, 2.02, -0.08, mat(0x2c3842, 0.95)).name = 'headrest';
    for (const bx of [-0.14, 0.14]) { const belt = box(cockpit, 0.09, 0.78, 0.03, sx + bx, 1.45, -0.21, mat(0xc22a1e, 0.8)); belt.rotation.z = bx > 0 ? 0.28 : -0.28; }
    cyl(cockpit, 0.035, 0.048, 0.66, sx, 1.08, -1.00, dark, 0.22).name = 'cyclic';
    box(cockpit, 0.10, 0.16, 0.10, sx, 1.42, -1.08, black);
    cyl(cockpit, 0.03, 0.03, 0.58, sx - 0.40, 1.04, -0.58, dark, 0, 0.5).name = 'collective';
    for (const px of [-0.13, 0.13]) box(cockpit, 0.16, 0.05, 0.24, sx + px, 0.72, -1.38, dark).name = 'pedal';
  }
  for (const sx of [-0.84, 0, 0.84]) box(cockpit, 0.07, 1.18, 0.07, sx, 1.90, -1.54, dark);
  box(cockpit, 1.76, 0.09, 0.09, 0, 2.48, -1.46, dark);
  box(cockpit, 1.70, 0.10, 1.55, 0, 2.52, -0.72, mat(0xd8cfb8, 0.9)).name = 'cabin-roof-liner';
  return { group: g, rotor, tailRotor, guns, cockpit };
}


/** Sightseeing Tour Helicopter, Mint CC0 (https://mint.gg/free-3d-models/sightseeing-tour-helicopter),
 * embedded .glb.b64 like the boats. One static mesh: the main-rotor blades (high, wide triangles)
 * are split into their own mesh so they can spin; nose is +z in the file, turned to -z. */
export async function loadTourHelicopter(): Promise<{ group: THREE.Group; rotor: THREE.Group }> {
  const buf = await fetchBuffer(worldUrl(import.meta.env.BASE_URL + 'helicopter/sightseeing-tour-helicopter.glb.b64'));
  const txt = new TextDecoder().decode(buf), bin = atob(txt.trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const g = await gltfLoader().parseAsync(bytes.buffer, '');
  let src: THREE.Mesh | undefined;
  g.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) src = o as THREE.Mesh; });
  const geo = src!.geometry.toNonIndexed(), pos = geo.getAttribute('position');
  const bodyIdx: number[] = [], rotorIdx: number[] = [];
  for (let f = 0; f < pos.count; f += 3) {
    let cy = 0, cx = 0;
    for (let k = 0; k < 3; k++) { cy += pos.getY(f + k) / 3; cx += pos.getX(f + k) / 3; }
    const dst = cy > 0.36 && Math.abs(cx) > 0.2 ? rotorIdx : bodyIdx;
    dst.push(f, f + 1, f + 2);
  }
  const part = (idx: number[]) => {
    const out = new THREE.BufferGeometry();
    for (const name of Object.keys(geo.attributes)) {
      const a = geo.getAttribute(name), arr = new Float32Array(idx.length * a.itemSize);
      idx.forEach((vi, i) => { for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.getComponent(vi, k); });
      out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
    }
    const m = new THREE.Mesh(out, src!.material); m.castShadow = true; m.receiveShadow = true; return m;
  };
  const inner = new THREE.Group(); inner.name = 'elicottero-turistico';
  inner.add(part(bodyIdx));
  const rotor = new THREE.Group(); rotor.name = 'main-rotor'; rotor.position.set(0, 0.405, 0.176);
  const blades = part(rotorIdx); blades.position.set(0, -0.405, -0.176); rotor.add(blades); inner.add(rotor);
  const scale = 4.4, group = new THREE.Group();
  inner.scale.setScalar(scale); inner.rotation.y = Math.PI;
  inner.position.y = 0.458 * scale;
  group.add(inner);
  return { group, rotor };
}

/** painted H helipad disc, Eliporto d'emergenza Carloforte (Diga Nord breakwater) */
export function makeHelipad(): THREE.Group {
  const g = new THREE.Group(); g.name = 'eliporto-diga';
  g.position.set(HELIPAD.x, HELIPAD.y, HELIPAD.z); g.rotation.y = HELIPAD.yaw;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(HELIPAD.r, 40), mat(0x33373c, 0.95));
  disc.rotation.x = -Math.PI / 2; disc.position.y = 0.03; disc.receiveShadow = true; g.add(disc);
  const ring = new THREE.Mesh(new THREE.RingGeometry(HELIPAD.r - 0.45, HELIPAD.r - 0.05, 40), mat(0xf5f2e8, 0.8));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; g.add(ring);
  const paint = mat(0xffd21a, 0.8);
  box(g, 0.52, 0.04, 3.35, -0.92, 0.05, 0, paint); box(g, 0.52, 0.04, 3.35, 0.92, 0.05, 0, paint);
  box(g, 2.36, 0.04, 0.52, 0, 0.05, 0, paint);                          // the H
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2;
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), mat(0x53ff7a, 0.3));
    lamp.position.set(Math.cos(a) * (HELIPAD.r - 0.38), 0.14, Math.sin(a) * (HELIPAD.r - 0.38)); g.add(lamp);
  }
  return g;
}


/** a round instrument dial drawn on canvas: ticks, numbers and a needle, readable in first person */
function dialTexture(label: string, needle: number, sky = false): THREE.Texture | undefined {
  if (typeof document === 'undefined') return undefined;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c = cv.getContext('2d'); if (!c) return undefined;
  c.fillStyle = '#101216'; c.beginPath(); c.arc(64, 64, 62, 0, 7); c.fill();
  if (sky) {  // attitude indicator: sky over ground, the little wings level
    c.save(); c.beginPath(); c.arc(64, 64, 54, 0, 7); c.clip();
    c.fillStyle = '#3d7ab8'; c.fillRect(0, 0, 128, 64);
    c.fillStyle = '#7a5a34'; c.fillRect(0, 64, 128, 64);
    c.strokeStyle = '#fff'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(24, 64); c.lineTo(52, 64); c.moveTo(76, 64); c.lineTo(104, 64); c.stroke();
    c.restore();
  } else {
    c.strokeStyle = '#e8e8e8'; c.fillStyle = '#e8e8e8'; c.font = 'bold 17px system-ui'; c.textAlign = 'center';
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
      c.lineWidth = i % 5 === 0 ? 4 : 2;
      c.beginPath();
      c.moveTo(64 + Math.cos(a) * 44, 64 + Math.sin(a) * 44);
      c.lineTo(64 + Math.cos(a) * 54, 64 + Math.sin(a) * 54); c.stroke();
      if (i % 2 === 0) c.fillText(String(i), 64 + Math.cos(a) * 33, 70 + Math.sin(a) * 33);
    }
    const a = Math.PI * 0.75 + needle * Math.PI * 1.5;
    c.strokeStyle = '#ffb020'; c.lineWidth = 5; c.beginPath();
    c.moveTo(64, 64); c.lineTo(64 + Math.cos(a) * 46, 64 + Math.sin(a) * 46); c.stroke();
  }
  c.fillStyle = '#cfd4da'; c.font = 'bold 13px system-ui'; c.textAlign = 'center';
  c.fillText(label, 64, 104);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/**
 * First-person cockpit in the spirit of Andrea's Robinson R44 photos: a wide bubble with thin
 * black pillars and a compass on the centre post, a compact central instrument panel with round
 * dials, a low console, a cyclic between each front seat's legs and the collective at the outer
 * hand, pedals ahead of the feet. Built in the helicopter's frame around HELI_SEATS/HELI_EYE, so
 * from the pilot's eye the panel sits low in the middle, his legs and the passenger are in shot
 * below, and the view out is wide and downwards too. Shown only in cockpit view (V); the exterior
 * model is hidden then, so nothing clips through the bubble.
 */
export function makeCockpit(): THREE.Group {
  const g = new THREE.Group(); g.name = 'heli-cockpit';
  const dark = mat(0x1d2127, 0.85), black = mat(0x11141a, 0.9), trim = mat(0x2a2e35, 0.95);
  const seatMat = mat(0x4a4238, 0.98), floorMat = mat(0x23262b, 0.98);
  const glass = new THREE.MeshStandardMaterial({ color: 0xbfe0ee, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.045, side: THREE.DoubleSide, depthWrite: false });
  const tube = (a: [number, number, number], b: [number, number, number], r: number, m: THREE.Material, name = '') => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const len = va.distanceTo(vb);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), m);
    mesh.position.copy(va).add(vb).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.sub(va).normalize());
    mesh.castShadow = true; if (name) mesh.name = name; g.add(mesh); return mesh;
  };
  // floor and lower bubble frame: the view down past the pedals stays open
  box(g, 1.86, 0.07, 2.5, 0, 0.50, -1.25, floorMat).name = 'cabin-floor';
  box(g, 1.86, 0.30, 0.10, 0, 0.66, -2.42, trim).name = 'lower-bubble-frame';
  for (const sx of [-0.93, 0.93]) box(g, 0.08, 0.34, 2.3, sx, 0.68, -1.25, trim).name = 'door-sill';
  // seats: cushion under the hip point, back and headrest behind it
  for (const [sx, , sz] of HELI_SEATS) {
    box(g, 0.56, 0.15, 0.56, sx, 0.99, sz + 0.03, seatMat).name = 'seat';
    const back = box(g, 0.56, 0.92, 0.14, sx, 1.42, sz + 0.34, seatMat); back.rotation.x = 0.12; back.name = 'seat-back';
    box(g, 0.32, 0.20, 0.11, sx, 1.96, sz + 0.40, seatMat).name = 'headrest';
  }
  // central instrument panel, low and compact, round dials facing the seats
  const panel = box(g, 0.94, 0.52, 0.15, 0, 1.06, -2.28, dark); panel.rotation.x = -0.16; panel.name = 'dashboard';
  const cowl = box(g, 1.00, 0.06, 0.30, 0, 1.36, -2.24, black); cowl.rotation.x = -0.16; cowl.name = 'glareshield';
  const dials: [string, number, boolean?][] = [
    ['IAS', 0.35], ['ATT', 0, true], ['ALT', 0.55], ['RPM', 0.8], ['MAP', 0.62], ['HDG', 0.25],
  ];
  dials.forEach(([label, needle, sky], i) => {
    const x = -0.31 + (i % 3) * 0.31, y = i < 3 ? 1.20 : 0.94;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.092, 0.03, 24), black);
    ring.rotation.x = Math.PI / 2 - 0.16; ring.position.set(x, y, -2.205); ring.name = 'gauge'; g.add(ring);
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.083, 24),
      new THREE.MeshStandardMaterial({ map: dialTexture(label, needle, sky), roughness: 0.4 }));
    face.position.set(x, y + 0.003, -2.188); face.rotation.x = -0.16; face.name = 'gauge-face'; g.add(face);
  });
  // low centre console from the panel back between the front seats, switches on top
  const console_ = box(g, 0.32, 0.28, 1.30, 0, 0.70, -1.68, dark); console_.name = 'centre-console';
  for (let i = 0; i < 8; i++) box(g, 0.05, 0.03, 0.05, -0.09 + (i % 4) * 0.06, 0.89, -1.92 + Math.floor(i / 4) * 0.22, mat(i % 3 ? 0xd8d8d8 : 0xff4444, 0.4));
  box(g, 0.20, 0.13, 0.03, 0, 0.86, -2.14, mat(0x14384a, 0.3)).name = 'console-screen';
  // cyclic between the legs of each front seat, collective at the outer hand, pedals at the feet
  for (const sx of [-0.48, 0.48]) {
    tube([sx, 0.54, -1.94], [sx, 0.96, -1.83], 0.026, black, 'cyclic');
    const grip = tube([sx - 0.09, 0.98, -1.82], [sx + 0.09, 0.98, -1.82], 0.024, black, 'cyclic-grip');
    grip.rotation.z = 0; // the T grip the right hand holds (HELI_CYCLIC on the pilot's side)
    const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.11, 0.22, 12), trim);
    boot.position.set(sx, 0.62, -1.92); g.add(boot);
    const outer = sx + Math.sign(sx) * 0.38;
    tube([outer, 0.62, -1.02], [outer, 0.96, -1.26], 0.026, black, 'collective');
    tube([outer, 0.96, -1.26], [outer, 1.00, -1.44], 0.030, black, 'collective-grip');
    for (const px of [-0.16, 0.16]) {
      const pedal = box(g, 0.15, 0.20, 0.04, sx + px, 0.66, -2.08, dark);
      pedal.rotation.x = -0.5; pedal.name = 'pedal';
      tube([sx + px, 0.54, -1.96], [sx + px, 0.62, -2.06], 0.016, black);
    }
  }
  // bubble frame: thin side pillars, centre post with the compass, roof frame, light glass
  for (const sx of [-0.94, 0.94]) {
    tube([sx, 0.82, -1.72], [sx * 0.92, 2.30, -2.08], 0.018, black, 'pillar');
    tube([sx * 0.92, 2.30, -2.08], [sx * 0.92, 2.34, -0.55], 0.032, black, 'roof-rail');
    tube([sx, 0.82, -0.42], [sx * 0.92, 2.34, -0.55], 0.032, black, 'rear-pillar');
    const side = box(g, 0.02, 1.35, 1.55, sx, 1.58, -1.28, glass);
    side.name = 'side-glass'; side.castShadow = false;
    const pane = box(g, 0.88, 1.42, 0.02, sx * 0.49, 1.62, -2.24, glass);
    pane.rotation.x = -0.30; pane.rotation.y = sx > 0 ? -0.18 : 0.18;
    pane.name = 'windshield-glass'; pane.castShadow = false;
  }
  tube([0, 1.40, -2.38], [0, 2.36, -2.14], 0.021, black, 'centre-pillar');
  tube([-0.86, 2.32, -2.08], [0.86, 2.32, -2.08], 0.034, black, 'roof-frame');
  box(g, 1.78, 0.06, 1.15, 0, 2.38, -1.05, mat(0xd8cfb8, 0.95)).name = 'cabin-roof';
  // compass hanging on the centre post, as in the photos
  const compass = new THREE.Mesh(new THREE.CylinderGeometry(0.070, 0.070, 0.06, 20), black);
  compass.rotation.x = Math.PI / 2 - 0.25; compass.position.set(0, 1.98, -2.26); compass.name = 'compass'; g.add(compass);
  const cface = new THREE.Mesh(new THREE.CircleGeometry(0.059, 20),
    new THREE.MeshStandardMaterial({ map: dialTexture('N', 0.12), roughness: 0.4 }));
  cface.position.set(0, 1.99, -2.22); cface.rotation.x = -0.25; g.add(cface);
  return g;
}

export interface HeliDeps {
  player: Player; character: Character; camera: THREE.PerspectiveCamera; scene: THREE.Scene;
  heightAt(x: number, z: number): number;
  seaAt(x: number, z: number): number;
  touch: boolean;
  blocked: () => boolean;
  share?: (h: HeliShared) => void;
  ownId?: () => string | undefined;
}

export class Helicopter {
  state: HeliState = heliStart();
  flying = false;
  cockpitView = false;
  guns = new HeliGuns();
  private model = makeHelicopter();
  private tourRotor?: THREE.Group;
  /** enter/exit animation: walk to the door, climb in, settle in the seat (and back out) */
  boarding: 'out' | 'in-anim' | 'in' | 'out-anim' = 'out';
  private boardT = 0; private boardFrom = new THREE.Vector3();
  private keys = new Set<string>();
  private touchFlags = { up: false, down: false };
  private prompt: HTMLButtonElement;
  private hud: HTMLDivElement;
  private camPos = new THREE.Vector3();
  private shareT = 0; private remote?: HeliShared;
  private cockpit = makeCockpit();
  private lookYaw = 0; private lookPitch = 0;
  private warnT = 0;   // seconds left showing the land-first warning after F in the air
  private keysHint: KeyHint;

  constructor(private d: HeliDeps) {
    d.scene.add(makeHelipad());
    // its 150 parts merged per material, the rotors and the cockpit (they turn, or show alone) apart: until the
    // sightseeing model below arrives (or when it cannot), this one is drawn, and each part was a draw call
    mergeByMaterial(this.model.group, { keep: [this.model.rotor, this.model.tailRotor, this.model.cockpit] });
    d.scene.add(this.model.group);
    this.cockpit.visible = false; d.scene.add(this.cockpit);
    this.syncModel(0);
    loadTourHelicopter().then((tour) => {   // the CC0 sightseeing model replaces the code-built one
      this.model.group.visible = false;
      tour.group.name = 'elicottero-turistico';
      d.scene.add(tour.group);
      (this.model as { group: THREE.Group }).group = tour.group;
      this.tourRotor = tour.rotor;
      this.syncModel(0);
    }).catch((e) => console.warn('tour helicopter', e));
    // a real button, like the boat/SUP prompts: as a plain div the touch layer claimed the tap
    // as camera ground and preventDefault killed the click, so on tablet/phone it never boarded
    this.prompt = document.createElement('button');
    this.prompt.id = 'heli-prompt'; this.prompt.type = 'button';
    this.prompt.style.cssText = 'position:fixed;left:50%;bottom:18%;transform:translateX(-50%);background:rgba(10,14,20,.85);color:#fff;padding:14px 22px;min-height:52px;border:2px solid rgba(255,255,255,.55);border-radius:999px;font:600 16px system-ui;z-index:40;display:none;pointer-events:none;touch-action:none';
    document.body.appendChild(this.prompt);
    this.hud = document.createElement('div'); this.hud.id = 'heli-hud';
    this.hud.style.cssText = 'position:fixed;right:14px;top:50%;transform:translateY(-50%);display:none;flex-direction:column;gap:10px;z-index:41;align-items:center';
    const btn = (label: string, title: string, down: () => void, up?: () => void) => {
      const b = document.createElement('button'); b.textContent = label; b.title = title;
      b.style.cssText = 'width:62px;height:62px;border-radius:50%;border:2px solid rgba(255,255,255,.65);background:rgba(10,14,20,.62);color:#fff;font-size:25px;touch-action:none';
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); down(); });
      if (up) { b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); }
      this.hud.appendChild(b); return b;
    };
    // the round buttons are the phone controls: on desktop the keys are told
    // instead (keysHint below) and no mobile button is ever created
    if (controlsMode(d.touch) === 'touch') {
      btn('⬆', 'Sali', () => { this.touchFlags.up = true; }, () => { this.touchFlags.up = false; });
      btn('⬇', 'Scendi', () => { this.touchFlags.down = true; }, () => { this.touchFlags.down = false; });
      btn('🎥', 'Visuale cabina/dietro (V)', () => this.toggleView());
      btn('🚪', 'Scendi (F, da atterrato)', () => this.interact());
    }
    const info = document.createElement('div');
    info.id = 'heli-info'; info.style.cssText = 'color:#fff;background:rgba(10,14,20,.62);border-radius:10px;padding:5px 9px;font:600 13px system-ui;text-align:center';
    this.hud.appendChild(info);
    document.body.appendChild(this.hud);
    this.keysHint = new KeyHint('heli-keys');
    // F is the helicopter's while the pilot is in it (or standing by it ready to get in): capture
    // it before player.ts hears it as the free-fly toggle, which used to flip fly mode on every
    // enter/exit press and leave the pilot in free-fly instead of on foot after getting out
    addEventListener('keydown', (e) => {
      if (e.code !== 'KeyF' || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (!this.busy && (this.d.blocked() || !this.nearPad())) return;
      e.stopImmediatePropagation();
      if (!e.repeat) this.interact();
    }, true);
    addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      // V here is the cockpit camera; character.ts also hears it as first/third person, so undo
      // that flip: the on-foot preference must be the same when the pilot gets out
      if (this.flying && e.code === 'KeyV') { this.toggleView(); this.d.character.thirdPerson = !this.d.character.thirdPerson; }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('mousemove', (e) => { if (this.flying && this.cockpitView && document.pointerLockElement) {
      this.lookYaw = Math.max(-1.9, Math.min(1.9, this.lookYaw - e.movementX * 0.0022));
      this.lookPitch = Math.max(-0.95, Math.min(0.65, this.lookPitch - e.movementY * 0.0022));
    } });
  }

  get busy() { return this.flying || this.boarding !== 'out'; }
  toggleView() { if (this.flying) { this.cockpitView = !this.cockpitView; this.lookYaw = 0; this.lookPitch = -0.16; } }

  /** shared state from server/other pilot: apply unless we are flying it ourselves */
  setRemote(h: HeliShared) {
    if (this.flying || this.boarding !== 'out') return;
    // our own share coming back (reconnect / saved state): never let it drive the model,
    // or after we land and get out the helicopter would slide back to that stale place
    if (h.pilot && h.pilot === this.d.ownId?.()) { this.remote = undefined; return; }
    this.remote = h;
  }
  /** why F cannot take it now: another pilot, or not landed; null = take it */
  private boardBlock(): 'occupied' | 'airborne' | null {
    if (this.remote) return heliBoardBlock(this.remote, this.d.ownId?.(), this.groundY(this.state.x, this.state.z));
    return this.state.landed ? null : 'airborne';
  }
  private shareNow() { const s=this.state; this.d.share?.({x:+s.x.toFixed(2),y:+s.y.toFixed(2),z:+s.z.toFixed(2),yaw:+s.yaw.toFixed(3),pitch:+s.pitch.toFixed(3),roll:+s.roll.toFixed(3),rotor:+s.rotor.toFixed(2),landed:s.landed,pilot:this.flying?'me':null}); }
  private nearPad() { return Math.hypot(this.d.player.pos.x - this.state.x, this.d.player.pos.z - this.state.z) < 6.5; }

  /** a seat's hip point in world space: 0 pilot (left), 1 front passenger, 2/3 rear passengers */
  seatWorld(i: number): THREE.Vector3 {
    return heliToWorld(this.state, HELI_SEATS[i % HELI_SEATS.length]);
  }
  interact(): boolean {
    if (this.d.blocked() || this.boarding === 'in-anim' || this.boarding === 'out-anim') return false;
    if (!this.flying) {
      if (!this.nearPad()) return false;
      if (this.boardBlock()) { this.warnT = 3.5; return true; }   // say why, never silently nothing
      this.state.landed = true;
      this.remote = undefined;   // we own it now: the stale shared place must not pull it back after landing
      this.boarding = 'in-anim'; this.boardT = 0;
      if (controlsMode(this.d.touch) === 'keys') this.keysHint.show(HELI_DESKTOP_KEYS);
      this.boardFrom.copy(this.d.player.pos);
      this.d.player.riding = true; this.d.player.fly = false; this.shareNow();
      return true;
    }
    if (!canExitHeli(this.state, this.groundY(this.state.x, this.state.z))) {
      this.warnT = 3.5;                                 // out only once landed: say so, never silently nothing
      return true;
    }
    this.state.landed = true; this.state.vy = 0;
    this.keysHint.hide();
    this.boarding = 'out-anim'; this.boardT = 0;
    this.boardFrom.copy(this.seatWorld(0)).y += 1.0;
    this.d.character.ride = null; this.d.character.root.visible = true;
    this.cockpitView = false;                           // watch himself climb out, exterior model back
    return true;
  }
  private boardStep(dt: number) {
    if (this.boarding !== 'in-anim' && this.boarding !== 'out-anim') return;
    this.boardT += dt / 1.4;
    const t = Math.min(1, this.boardT), ease = t * t * (3 - 2 * t), s = this.state;
    const door = heliExitSpot(s);
    const seat = heliToWorld(s, HELI_EYE);   // the eyes settle where the cockpit camera sits
    const [a, b] = this.boarding === 'in-anim' ? [this.boardFrom, seat] : [this.boardFrom, door];
    this.d.player.pos.lerpVectors(a, b, ease);
    this.d.player.pos.y += Math.sin(ease * Math.PI) * 0.25;   // the climb up into the cabin
    this.d.player.yaw = s.yaw;
    this.d.character.root.visible = true;
    if (t >= 1) {
      if (this.boarding === 'in-anim') { this.boarding = 'in'; this.flying = true; this.cockpitView = false; }
      else {
        this.boarding = 'out'; this.flying = false;
        this.d.player.riding = false; this.d.player.fly = false; this.d.player.vy = 0;
        this.d.character.ride = null; this.d.character.root.visible = true;
        this.d.player.pos.copy(door); this.d.player.yaw = s.yaw;
        this.shareNow();
      }
    }
  }


  /** the bottom prompt: get in by the helicopter, get out once landed, land-first warning in the air */
  private promptStep(dt: number) {
    this.warnT = Math.max(0, this.warnT - dt);
    if (this.flying && canExitHeli(this.state, this.groundY(this.state.x, this.state.z))) this.warnT = 0;
    let text = '';
    const block = !this.flying && this.boarding === 'out' && this.nearPad() && !this.d.blocked() ? this.boardBlock() : null;
    if (this.warnT > 0 && this.flying) text = this.d.touch
      ? '🚁 Atterra prima di scendere: tieni premuto ⬇, poi tocca 🚪'
      : '🚁 Atterra prima di scendere: tieni premuto C (o Shift) per scendere, poi premi F';
    else if (block === 'occupied') text = '🚁 Elicottero occupato: lo sta usando un altro giocatore';
    else if (block === 'airborne') text = '🚁 Elicottero in volo: aspetta che atterri per salirci';
    else if (this.flying && this.boarding === 'in' && canExitHeli(this.state, this.groundY(this.state.x, this.state.z)))
      text = this.d.touch ? '🚪 Tocca 🚪 per scendere dall’elicottero' : 'F — Scendi dall’elicottero';
    else if (!this.flying && this.boarding === 'out' && this.nearPad() && !this.d.blocked())
      text = this.d.touch ? '🚁 Tocca per salire sull’elicottero turistico' : 'F — Sali sull’elicottero turistico';
    this.prompt.style.display = text ? 'block' : 'none';
    if (text) this.prompt.textContent = text;
    const tappable = this.d.touch && !this.flying && this.boarding === 'out' && this.nearPad() && !block;
    this.prompt.style.pointerEvents = tappable ? 'auto' : 'none';
    this.prompt.onclick = tappable ? () => this.interact() : null;
  }

  private groundY(x: number, z: number): number {
    const pad = Math.hypot(x - HELIPAD.x, z - HELIPAD.z) < HELIPAD.r ? HELIPAD.y : -Infinity;
    return Math.max(this.d.heightAt(x, z), this.d.seaAt(x, z), pad);
  }

  private input(): HeliInput & { fire: boolean } {
    const k = (c: string) => this.keys.has(c);
    let pitch = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
    let yaw = (k('KeyA') || k('ArrowLeft') ? 1 : 0) - (k('KeyD') || k('ArrowRight') ? 1 : 0);
    let lift = (k('Space') ? 1 : 0) - (k('KeyC') || k('ShiftLeft') || k('ShiftRight') ? 1 : 0);
    const stick = this.d.player.stick;
    if (Math.abs(stick.y) > 0.12) pitch = -stick.y;
    if (Math.abs(stick.x) > 0.12) yaw = -stick.x;
    if (this.touchFlags.up) lift = 1;
    if (this.touchFlags.down) lift = -1;
    let fire = false;
    const pad = navigator.getGamepads?.().find((p) => p?.connected);
    if (pad) {
      if (Math.abs(pad.axes[1] ?? 0) > 0.15) pitch = -(pad.axes[1] ?? 0);
      if (Math.abs(pad.axes[0] ?? 0) > 0.15) yaw = -(pad.axes[0] ?? 0);
      lift += (pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0);
      if (pad.buttons[3]?.pressed && !this.keys.has('padY')) { this.keys.add('padY'); this.toggleView(); }
      if (!pad.buttons[3]?.pressed) this.keys.delete('padY');
    }
    return { pitch: Math.max(-1, Math.min(1, pitch)), yaw: Math.max(-1, Math.min(1, yaw)), lift: Math.max(-1, Math.min(1, lift)), fire };
  }

  private syncModel(dt: number) {
    const s = this.state, g = this.model.group;
    g.position.set(s.x, s.y - 0.55, s.z);
    g.rotation.set(s.pitch, s.yaw, s.roll, 'YXZ');
    this.model.rotor.rotation.y += dt * (4 + s.rotor * 55);
    if (this.tourRotor) this.tourRotor.rotation.y -= dt * s.rotor * 55;
    this.model.tailRotor.rotation.x += dt * (4 + s.rotor * 80);
    this.cockpit.position.copy(g.position); this.cockpit.rotation.copy(g.rotation);
    this.cockpit.visible = this.flying && this.cockpitView;
    // from the pilot's eye the bubble interior replaces the exterior model, so nothing of the
    // fuselage clips through the glass or the body; third person keeps the whole helicopter
    g.visible = !(this.flying && this.cockpitView);
  }

  update(dt: number) {
    if (this.remote && !this.flying && this.boarding === 'out') {
      const r=this.remote, k=Math.min(1,dt*8), ang=(a:number,b:number)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*k;
      const s=this.state;
      if (Math.hypot(r.x-s.x,r.z-s.z)>80) Object.assign(s,{x:r.x,y:r.y,z:r.z,yaw:r.yaw,pitch:r.pitch,roll:r.roll,rotor:r.rotor,landed:r.landed,vx:0,vy:0,vz:0});
      else { s.x+=(r.x-s.x)*k; s.y+=(r.y-s.y)*k; s.z+=(r.z-s.z)*k; s.yaw=ang(s.yaw,r.yaw); s.pitch+=(r.pitch-s.pitch)*k; s.roll+=(r.roll-s.roll)*k; s.rotor+=(r.rotor-s.rotor)*k; s.landed=r.landed; }
      this.syncModel(dt); this.promptStep(dt); this.keysHint.update(dt);
      return;
    }
    const input = this.input();
    const ground = this.groundY(this.state.x, this.state.z);
    this.state = stepHeli(this.state, input, dt, ground, this.flying);
    const s = this.state;
    // ditched in the sea away from the pad: back to the helipad, pilot beside it
    if (this.flying && s.y < this.d.seaAt(s.x, s.z) + 0.8 && Math.hypot(s.x - HELIPAD.x, s.z - HELIPAD.z) > HELIPAD.r && s.vy < -2) {
      this.state = heliStart(); this.flying = false; this.keysHint.hide(); this.boarding = 'out'; this.d.player.riding = false; this.d.character.ride = null; this.d.character.root.visible = true;
      this.d.player.pos.set(HELIPAD.x + 4, HELIPAD.y + 1.7, HELIPAD.z);
    }
    this.syncModel(dt);
    this.boardStep(dt);
    this.shareT += dt; if ((this.flying || this.boarding !== 'out') && this.shareT > 0.1) { this.shareT = 0; this.shareNow(); }
    this.promptStep(dt); this.keysHint.update(dt);
    this.hud.style.display = this.flying && this.boarding === 'in' ? 'flex' : 'none';
    if (!this.flying) return;
    const info = this.hud.querySelector('#heli-info');
    if (info) info.textContent = `${Math.round(Math.hypot(s.vx, s.vz) * 3.6)} km/h · ${Math.max(0, Math.round(s.y - ground))} m\nrotore ${Math.round(s.rotor * 100)}%`;
    if (this.boarding === 'in') { this.d.player.pos.set(s.x, s.y + 1.15, s.z); this.d.player.yaw = s.yaw; }
    if (this.boarding === 'in') { // the body on its seat, turned with the helicopter (yaw, pitch and roll), right hand on the
      // cyclic between the legs and left on the collective, as in the R44 photos
      const hips = this.d.character.template?.hips ?? [0, 0.95, 0.03] as [number, number, number];
      const root = heliToWorld(s, heliSeatRoot(0, hips));
      const m = new THREE.Matrix4().compose(root, heliBodyQuat(s), new THREE.Vector3(1, 1, 1));
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(s.pitch, s.yaw, s.roll, 'YXZ'));
      const dir = (v: [number, number, number]) => new THREE.Vector3(...v).applyQuaternion(q);
      this.d.character.ride = { matrix: m, clip: 'car_sit', t: 0.15, head: !this.cockpitView,
        hands: {
          right: { wrist: heliToWorld(s, HELI_CYCLIC), bar: { at: heliToWorld(s, HELI_CYCLIC), palm: dir([0, -1, 0.35]).normalize(), thumb: dir([-1, 0, 0]), radius: 0.026 }, pole: dir([0.7, -1, 0.4]).normalize() },
          left: { wrist: heliToWorld(s, HELI_COLLECTIVE), bar: { at: heliToWorld(s, HELI_COLLECTIVE), palm: dir([0.4, -1, 0]).normalize(), thumb: dir([0, 0, -1]), radius: 0.03 }, pole: dir([-0.8, -1, 0.3]).normalize() },
          wl: 1, wr: 1,
        },
        grip: { l: 1, r: 1 } }; }
    const cam = this.d.camera;
    if (this.cockpitView) {
      if (cam.fov !== 88) { cam.fov = 88; cam.updateProjectionMatrix(); }
      cam.near = 0.05;
      const eye = heliToWorld(s, HELI_EYE);
      cam.position.copy(eye);
      // the eyes turn with the helicopter (full pitch and roll, so the horizon banks in a turn),
      // the mouse only looks around inside that frame
      cam.quaternion.setFromEuler(new THREE.Euler(s.pitch, s.yaw, s.roll, 'YXZ'))
        .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(this.lookPitch, this.lookYaw, 0, 'YXZ')));
    } else {
      if (cam.fov !== 62) { cam.fov = 62; cam.updateProjectionMatrix(); }
      cam.near = 0.3;
      const back = new THREE.Vector3(Math.sin(s.yaw) * 17, 6.2, Math.cos(s.yaw) * 17).add(new THREE.Vector3(s.x, s.y, s.z));
      if (this.camPos.lengthSq() === 0) this.camPos.copy(back);
      this.camPos.lerp(back, Math.min(1, dt * 3.2));
      cam.position.copy(this.camPos);
      cam.lookAt(s.x, s.y + 1.2, s.z);
    }
  }
}
