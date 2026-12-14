import * as THREE from 'three';
import type { Player } from './player';
import type { Character } from './character';

/**
 * The yellow helicopter on the Carloforte dam (Danilo's screenshot, 14 Dec 2026):
 * a painted H helipad just east of the junction spur on the SP103 dam road, a usable helicopter parked on it.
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
export const HELIPAD = { x: 3814, z: -824, y: 2.4, r: 3.55, yaw: -1.95 };

export interface HeliState { x: number; y: number; z: number; yaw: number; vx: number; vy: number; vz: number; pitch: number; roll: number; rotor: number; landed: boolean }
export interface HeliInput { pitch: number; yaw: number; lift: number }   // each -1..1

export const heliStart = (): HeliState => ({ x: HELIPAD.x, y: HELIPAD.y + 0.55, z: HELIPAD.z, yaw: HELIPAD.yaw, vx: 0, vy: 0, vz: 0, pitch: 0, roll: 0, rotor: 0, landed: true });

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
  o.pitch += ((input.pitch * 0.32) - o.pitch) * Math.min(1, dt * 3);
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

/** painted H helipad disc for the dam */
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

export interface HeliDeps {
  player: Player; character: Character; camera: THREE.PerspectiveCamera; scene: THREE.Scene;
  heightAt(x: number, z: number): number;
  seaAt(x: number, z: number): number;
  touch: boolean;
  blocked: () => boolean;
}

export class Helicopter {
  state: HeliState = heliStart();
  flying = false;
  cockpitView = false;
  guns = new HeliGuns();
  private model = makeHelicopter();
  private keys = new Set<string>();
  private touchFlags = { fire: false, up: false, down: false };
  private mouseFire = false;
  private prompt: HTMLDivElement;
  private hud: HTMLDivElement;
  private tracers: { line: THREE.Line; life: number }[] = [];
  private flash = new THREE.PointLight(0xffc46b, 0, 18);
  private audio?: AudioContext;
  private gunSide = 0;
  private camPos = new THREE.Vector3();

  constructor(private d: HeliDeps) {
    d.scene.add(makeHelipad());
    d.scene.add(this.model.group);
    d.scene.add(this.flash);
    this.syncModel(0);
    this.prompt = document.createElement('div');
    this.prompt.style.cssText = 'position:fixed;left:50%;bottom:18%;transform:translateX(-50%);background:rgba(10,14,20,.78);color:#fff;padding:10px 16px;border-radius:999px;font:600 15px system-ui;z-index:40;display:none;pointer-events:none';
    document.body.appendChild(this.prompt);
    this.hud = document.createElement('div');
    this.hud.style.cssText = 'position:fixed;right:14px;top:50%;transform:translateY(-50%);display:none;flex-direction:column;gap:10px;z-index:41;align-items:center';
    const btn = (label: string, title: string, down: () => void, up?: () => void) => {
      const b = document.createElement('button'); b.textContent = label; b.title = title;
      b.style.cssText = 'width:62px;height:62px;border-radius:50%;border:2px solid rgba(255,255,255,.65);background:rgba(10,14,20,.62);color:#fff;font-size:25px;touch-action:none';
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); down(); });
      if (up) { b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); }
      this.hud.appendChild(b); return b;
    };
    btn('🔫', 'Mitragliette', () => { this.touchFlags.fire = true; }, () => { this.touchFlags.fire = false; });
    btn('⬆', 'Sali', () => { this.touchFlags.up = true; }, () => { this.touchFlags.up = false; });
    btn('⬇', 'Scendi', () => { this.touchFlags.down = true; }, () => { this.touchFlags.down = false; });
    btn('🎥', 'Visuale cabina/dietro (V)', () => this.toggleView());
    btn('🚪', 'Scendi (F, da atterrato)', () => this.interact());
    const info = document.createElement('div');
    info.id = 'heli-info'; info.style.cssText = 'color:#fff;background:rgba(10,14,20,.62);border-radius:10px;padding:5px 9px;font:600 13px system-ui;text-align:center';
    this.hud.appendChild(info);
    document.body.appendChild(this.hud);
    addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'KeyF') this.interact();
      if (this.flying && e.code === 'KeyV') this.toggleView();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('mousedown', (e) => { if (this.flying && e.button === 0) this.mouseFire = true; });
    addEventListener('mouseup', () => { this.mouseFire = false; });
  }

  get busy() { return this.flying; }
  toggleView() { if (this.flying) this.cockpitView = !this.cockpitView; }

  private nearPad() { return Math.hypot(this.d.player.pos.x - this.state.x, this.d.player.pos.z - this.state.z) < 6.5; }

  interact(): boolean {
    if (this.d.blocked()) return false;
    if (!this.flying) {
      if (!this.nearPad()) return false;
      this.flying = true; this.cockpitView = false;
      this.d.player.riding = true; this.d.character.root.visible = false;
      return true;
    }
    if (!this.state.landed) return true;               // out only once landed
    this.flying = false; this.d.player.riding = false; this.d.character.root.visible = true;
    const s = this.state, side = 3.4;
    this.d.player.pos.set(s.x + Math.cos(s.yaw) * side, s.y + 1.7, s.z - Math.sin(s.yaw) * side);
    this.d.player.yaw = s.yaw;
    return true;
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
    let fire = this.mouseFire || this.touchFlags.fire || k('KeyX');
    const pad = navigator.getGamepads?.().find((p) => p?.connected);
    if (pad) {
      if (Math.abs(pad.axes[1] ?? 0) > 0.15) pitch = -(pad.axes[1] ?? 0);
      if (Math.abs(pad.axes[0] ?? 0) > 0.15) yaw = -(pad.axes[0] ?? 0);
      lift += (pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0);
      fire = fire || (pad.buttons[5]?.pressed ?? false);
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
    this.model.tailRotor.rotation.x += dt * (4 + s.rotor * 80);
  }

  private shoot(dt: number, firing: boolean) {
    const shots = this.guns.update(dt, firing && this.flying && this.state.rotor > 0.6);
    if (!shots) { this.flash.intensity = 0; return; }
    const s = this.state;
    for (let i = 0; i < Math.min(shots, 3); i++) {
      const muzzle = this.model.guns[this.gunSide++ % 2];
      const from = new THREE.Vector3(); muzzle.getWorldPosition(from);
      const dir = new THREE.Vector3(-Math.sin(s.yaw), -0.06, -Math.cos(s.yaw));
      const to = from.clone().addScaledVector(dir, 160);
      const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffd76b, transparent: true, opacity: 0.95 }));
      this.d.scene.add(line); this.tracers.push({ line, life: 0.07 });
      this.flash.position.copy(from); this.flash.intensity = 26;
    }
    try {
      this.audio ??= new AudioContext();
      const t = this.audio.currentTime, osc = this.audio.createOscillator(), gain = this.audio.createGain();
      osc.type = 'square'; osc.frequency.setValueAtTime(150, t); osc.frequency.exponentialRampToValueAtTime(55, t + 0.07);
      gain.gain.setValueAtTime(0.12, t); gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      osc.connect(gain).connect(this.audio.destination); osc.start(t); osc.stop(t + 0.09);
    } catch { /* sound is optional */ }
  }

  update(dt: number) {
    const input = this.input();
    const ground = this.groundY(this.state.x, this.state.z);
    this.state = stepHeli(this.state, input, dt, ground, this.flying);
    const s = this.state;
    // ditched in the sea away from the pad: back to the helipad, pilot beside it
    if (this.flying && s.y < this.d.seaAt(s.x, s.z) + 0.8 && Math.hypot(s.x - HELIPAD.x, s.z - HELIPAD.z) > HELIPAD.r && s.vy < -2) {
      this.state = heliStart(); this.flying = false; this.d.player.riding = false; this.d.character.root.visible = true;
      this.d.player.pos.set(HELIPAD.x + 4, HELIPAD.y + 1.7, HELIPAD.z);
    }
    this.syncModel(dt);
    this.shoot(dt, input.fire);
    for (const t of [...this.tracers]) {
      t.life -= dt;
      if (t.life <= 0) { this.d.scene.remove(t.line); t.line.geometry.dispose(); this.tracers.splice(this.tracers.indexOf(t), 1); }
    }
    this.prompt.style.display = !this.flying && this.nearPad() && !this.d.blocked() ? 'block' : 'none';
    this.prompt.textContent = this.d.touch ? '🚁 Tocca per salire sull’elicottero giallo' : 'F — Sali sull’elicottero giallo';
    if (this.d.touch && !this.flying && this.nearPad()) this.prompt.style.pointerEvents = 'auto', this.prompt.onclick = () => this.interact();
    this.hud.style.display = this.flying ? 'flex' : 'none';
    if (!this.flying) return;
    const info = this.hud.querySelector('#heli-info');
    if (info) info.textContent = `${Math.round(Math.hypot(s.vx, s.vz) * 3.6)} km/h · ${Math.max(0, Math.round(s.y - ground))} m\n🔫 ${this.guns.ammo}${this.guns.heat > 0.75 ? ' 🔥' : ''}`;
    this.d.player.pos.set(s.x, s.y + 1.15, s.z);
    this.d.player.yaw = s.yaw;
    const cam = this.d.camera;
    if (this.cockpitView) {
      const eye = new THREE.Vector3(-0.42, 1.78, -0.55).applyEuler(new THREE.Euler(s.pitch, s.yaw, s.roll, 'YXZ')).add(new THREE.Vector3(s.x, s.y - 0.55, s.z));
      cam.position.copy(eye);
      const look = new THREE.Vector3(-Math.sin(s.yaw), -0.04 + s.pitch * -0.4, -Math.cos(s.yaw)).add(eye);
      cam.lookAt(look);
    } else {
      const back = new THREE.Vector3(Math.sin(s.yaw) * 17, 6.2, Math.cos(s.yaw) * 17).add(new THREE.Vector3(s.x, s.y, s.z));
      if (this.camPos.lengthSq() === 0) this.camPos.copy(back);
      this.camPos.lerp(back, Math.min(1, dt * 3.2));
      cam.position.copy(this.camPos);
      cam.lookAt(s.x, s.y + 1.2, s.z);
    }
  }
}
