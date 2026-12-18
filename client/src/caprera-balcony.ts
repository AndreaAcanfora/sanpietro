import * as THREE from 'three';
import { mergeByMaterial } from './merge';

/** beyond this (m) the figure is a few pixels: not drawn (before: up to 260 m, every one of its parts a draw call) */
const VIEW = 90;

/**
 * The figure's parts merged per material, each moving piece on its own: the body under the root, the upper body
 * under its sway pivot, the head under its turning pivot. Some eighty parts, built from primitives, were each a draw
 * call; now a few per piece.
 */
function mergeParts(root: THREE.Object3D, upper: THREE.Object3D, head: THREE.Object3D) {
  mergeByMaterial(head);
  mergeByMaterial(upper, { keep: [head] });
  mergeByMaterial(root, { keep: [upper] });
}

/**
 * The young man leaning from the upper-left balcony of Via Caprera 51a (Danilo's
 * photo, 17 December 2026): dark voluminous hair with a mullet, light moustache,
 * gold earring, brown suede shearling hooded jacket with a cream collar, aiming
 * a tan-and-black rifle towards the street. Stylised from the photo's features
 * and clothing only — no photographic face texture is committed.
 *
 * Placement is anchored to the house spec (assets/src/houses/caprera.json):
 * the balcony is on the left facade, footprint edge 5 -> 6, s 0.95..3.85 m,
 * slab top 3.92 m over the house ground (17.619 m, interior.ts CAPRERA.floorY),
 * 0.75 m deep with a 0.95 m iron railing whose front bars stand at 0.71 m out
 * (assets/src/houses.py). Local frame: x along the facade (s), y up from the
 * slab top, z out towards the street; the root sits on the facade line at the
 * balcony centre, so feet, railing and lean are all measurable in metres.
 */
export const CAPRERA_BALCONY = {
  /** footprint vertices 5 and 6 (caprera.json), the left facade */
  edge: [[3326.93, -824.90], [3329.87, -818.61]] as const,
  s0: 0.95, s1: 3.85, centreS: 2.40,
  groundY: 17.619, slabY: 3.92, depth: 0.75, railH: 0.95, railZ: 0.71,
  /** where his feet stand: on the slab, toes just behind the front bars */
  feetZ: 0.48, toeZ: 0.70,
  /** shoulders and head, leant out over the railing */
  shoulderZ: 0.78, headZ: 0.94, headY: 1.66,
} as const;

const [ax, az] = CAPRERA_BALCONY.edge[0];
const [bx, bz] = CAPRERA_BALCONY.edge[1];
const edgeLen = Math.hypot(bx - ax, bz - az);
/** unit vector along the left facade, vertex 5 -> 6 */
export const BALCONY_ALONG: readonly [number, number] = [(bx - ax) / edgeLen, (bz - az) / edgeLen];
/** unit vector out of the facade towards the street (west-northwest) */
export const BALCONY_OUT: readonly [number, number] = [-BALCONY_ALONG[1], BALCONY_ALONG[0]];

/** a point of the balcony frame in world coordinates: s along the facade from
 * vertex 5, z out from the facade line, y up from the slab top */
export function balconyPoint(s: number, z: number, y: number): { x: number; y: number; z: number } {
  return {
    x: ax + BALCONY_ALONG[0] * s + BALCONY_OUT[0] * z,
    y: CAPRERA_BALCONY.groundY + CAPRERA_BALCONY.slabY + y,
    z: az + BALCONY_ALONG[1] * s + BALCONY_OUT[1] * z,
  };
}

const mat = (color: number, roughness = 0.85) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 });
const SKIN = mat(0xd9a37e, 0.65), HAIR = mat(0x2a1c14, 0.95), JACKET = mat(0x7a4a2b, 0.98),
  JACKET_DARK = mat(0x5f3820, 0.98), CREAM = mat(0xe8dcc0, 1), TROUSERS = mat(0x2e3138, 0.95),
  SHOE = mat(0x1d1d20, 0.8), TAN = mat(0x9a8a6d, 0.7), BLACK = mat(0x22242a, 0.55),
  GOLD = new THREE.MeshStandardMaterial({ color: 0xd8a928, roughness: 0.3, metalness: 0.85 });

function mesh(geo: THREE.BufferGeometry, material: THREE.Material, name: string,
  x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, material);
  m.name = name; m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
const box = (w: number, h: number, d: number, material: THREE.Material, name: string, x = 0, y = 0, z = 0) =>
  mesh(new THREE.BoxGeometry(w, h, d), material, name, x, y, z);
const ball = (r: number, material: THREE.Material, name: string, x = 0, y = 0, z = 0,
  sx = 1, sy = 1, sz = 1) => {
  const m = mesh(new THREE.SphereGeometry(r, 20, 14), material, name, x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
};
/** a limb/sleeve segment between two points of the local frame */
function limb(a: [number, number, number], b: [number, number, number], r: number,
  material: THREE.Material, name: string): THREE.Mesh {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const d = vb.clone().sub(va), len = d.length();
  const m = mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, len - r), 4, 12), material, name);
  m.position.copy(va).add(vb).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}

/** the tan-and-black rifle of the photo, origin at the stock, barrel along +z */
export function balconyRifle(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'rifle';
  const stock = box(0.055, 0.13, 0.24, TAN, 'rifle-stock', 0, -0.015, 0.10); stock.rotation.x = 0.10;
  const receiver = box(0.065, 0.095, 0.34, TAN, 'rifle-receiver', 0, 0.01, 0.36);
  const handguard = box(0.062, 0.082, 0.34, TAN, 'rifle-handguard', 0, 0.005, 0.69);
  g.add(stock, receiver, handguard);
  // top rail with slots, the long flat rail of the photo
  g.add(box(0.045, 0.022, 0.62, TAN, 'rifle-rail', 0, 0.072, 0.55));
  for (let i = 0; i < 11; i++) g.add(box(0.052, 0.012, 0.018, BLACK, 'rifle-rail-slot', 0, 0.086, 0.28 + i * 0.055));
  for (let i = 0; i < 6; i++) {           // handguard slots, both sides
    g.add(box(0.004, 0.016, 0.035, BLACK, 'rifle-slot', -0.033, 0.005, 0.57 + i * 0.05));
    g.add(box(0.004, 0.016, 0.035, BLACK, 'rifle-slot', 0.033, 0.005, 0.57 + i * 0.05));
  }
  const barrel = mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.30, 12), BLACK, 'rifle-barrel', 0, 0.012, 1.00);
  barrel.rotation.x = Math.PI / 2;
  const muzzle = mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.09, 12), BLACK, 'rifle-muzzle', 0, 0.012, 1.17);
  muzzle.rotation.x = Math.PI / 2;
  g.add(barrel, muzzle);
  // flip-up sights, front and rear, as in the photo
  for (const [z, h] of [[0.24, 0.075], [0.82, 0.085]] as const) {
    g.add(box(0.05, 0.018, 0.05, TAN, 'rifle-sight-base', 0, 0.09, z));
    g.add(box(0.008, h, 0.012, TAN, 'rifle-sight-post', -0.018, 0.09 + h / 2, z));
    g.add(box(0.008, h, 0.012, TAN, 'rifle-sight-post', 0.018, 0.09 + h / 2, z));
    g.add(box(0.006, h * 0.8, 0.006, BLACK, 'rifle-sight-pin', 0, 0.09 + h * 0.4, z));
  }
  // pistol grip, trigger guard and the long black magazine
  const grip = box(0.045, 0.13, 0.055, BLACK, 'rifle-grip', 0, -0.10, 0.30); grip.rotation.x = 0.35;
  g.add(grip, box(0.012, 0.045, 0.11, BLACK, 'rifle-trigger-guard', 0, -0.075, 0.42));
  for (let i = 0; i < 3; i++) {
    const mag = box(0.042, 0.11, 0.07, BLACK, 'rifle-magazine', 0, -0.09 - i * 0.085, 0.52 + i * 0.018);
    mag.rotation.x = 0.16 + i * 0.05;
    g.add(mag);
  }
  g.add(box(0.07, 0.02, 0.05, BLACK, 'rifle-charging-handle', 0, 0.045, 0.17));
  return g;
}

/**
 * The balcony guy: feet on the slab behind the railing, torso leant over it,
 * both hands on the rifle, head turned to the street. `update` gives him a
 * subtle idle sway and turns his head (and a little of his shoulders) towards
 * a player who comes near, clamped so he never twists through the facade.
 */
export class CapreraBalconyGuy {
  readonly group = new THREE.Group();
  private upper = new THREE.Group();      // pivots at the hips: sway + shoulder turn
  private head = new THREE.Group();
  private phase = Math.random() * Math.PI * 2;
  private headYaw = 0;
  private headPitch = 0.28;

  constructor() {
    const c = balconyPoint(CAPRERA_BALCONY.centreS, 0, 0);
    this.group.position.set(c.x, c.y, c.z);
    const basis = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(BALCONY_ALONG[0], 0, BALCONY_ALONG[1]),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(BALCONY_OUT[0], 0, BALCONY_OUT[1]));
    this.group.quaternion.setFromRotationMatrix(basis);
    this.group.name = 'caprera-balcony-guy';

    // legs: feet on the slab, toes behind the front bars, knees bent into the lean
    for (const side of [-1, 1] as const) {
      const hip: [number, number, number] = [side * 0.13, 0.96, CAPRERA_BALCONY.feetZ];
      const knee: [number, number, number] = [side * 0.16, 0.55, 0.56];
      const ankle: [number, number, number] = [side * 0.17, 0.12, 0.50];
      this.group.add(limb(hip, knee, 0.085, TROUSERS, 'thigh'), limb(knee, ankle, 0.065, TROUSERS, 'shin'));
      const shoe = box(0.13, 0.09, 0.30, SHOE, side < 0 ? 'foot-right' : 'foot-left',
        side * 0.17, 0.045, 0.55);
      this.group.add(shoe);
    }
    this.group.add(box(0.40, 0.22, 0.26, TROUSERS, 'pelvis', 0, 0.99, CAPRERA_BALCONY.feetZ));

    // everything above the hips rides the sway pivot
    this.upper.position.set(0, 0.96, CAPRERA_BALCONY.feetZ);
    this.group.add(this.upper);
    const U = (m: THREE.Object3D, x: number, y: number, z: number) => {
      m.position.set(x, y - 0.96, z - CAPRERA_BALCONY.feetZ);
      this.upper.add(m);
      return m;
    };
    const lean = 0.52;                    // torso pitch out over the railing
    const torso = box(0.48, 0.64, 0.30, JACKET, 'jacket-torso'); torso.rotation.x = lean;
    U(torso, 0, 1.23, 0.65);
    const chest = box(0.53, 0.36, 0.33, JACKET, 'jacket-chest'); chest.rotation.x = lean;
    U(chest, 0, 1.40, 0.74);
    const hem = box(0.47, 0.20, 0.31, JACKET_DARK, 'jacket-hem'); hem.rotation.x = lean;
    U(hem, 0, 1.02, 0.54);
    U(ball(0.16, JACKET, 'shoulder-right', 0, 0, 0, 1, 0.85, 1), -0.25, 1.47, 0.77);
    U(ball(0.16, JACKET, 'shoulder-left', 0, 0, 0, 1, 0.85, 1), 0.25, 1.47, 0.77);
    // cream shearling lining down the front, collar and the hood behind his neck
    const lining = box(0.10, 0.58, 0.02, CREAM, 'shearling-lining'); lining.rotation.x = lean;
    U(lining, 0, 1.24, 0.84);
    const collar = mesh(new THREE.TorusGeometry(0.155, 0.045, 10, 22), CREAM, 'shearling-collar');
    collar.rotation.x = 1.15;
    U(collar, 0, 1.55, 0.82);
    U(ball(0.20, JACKET_DARK, 'hood', 0, 0, 0, 1.25, 0.95, 0.8), 0, 1.56, 0.56);
    U(ball(0.15, CREAM, 'hood-lining', 0, 0, 0, 1.15, 0.85, 0.7), 0, 1.58, 0.62);
    for (const side of [-1, 1] as const) {
      const pocket = box(0.15, 0.13, 0.025, JACKET_DARK, 'jacket-pocket'); pocket.rotation.x = lean;
      U(pocket, side * 0.15, 1.10, 0.75);
      const button = mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.012, 10), BLACK, 'jacket-button');
      button.rotation.x = Math.PI / 2 + lean;
      U(button, side * 0.085, 1.38, 0.92);
    }

    // arms: right hand on the pistol grip, left hand under the handguard
    const arm = (side: -1 | 1, elbow: [number, number, number], hand: [number, number, number], name: string) => {
      const shoulder: [number, number, number] = [side * 0.25, 1.47, 0.77];
      const seg = (a: [number, number, number], b: [number, number, number], r: number, m: THREE.Material, n: string) => {
        const l = limb([a[0], a[1] - 0.96, a[2] - CAPRERA_BALCONY.feetZ],
          [b[0], b[1] - 0.96, b[2] - CAPRERA_BALCONY.feetZ], r, m, n);
        this.upper.add(l);
      };
      seg(shoulder, elbow, 0.085, JACKET, `${name}-upper-arm`);
      seg(elbow, hand, 0.072, JACKET, `${name}-forearm`);
      seg([hand[0] * 1.06, hand[1] + 0.015, hand[2] - 0.09], hand, 0.078, JACKET_DARK, `${name}-cuff`);
      const palm = ball(0.055, SKIN, `hand-${name}`, 0, 0, 0, 0.9, 0.75, 1.15);
      U(palm, hand[0], hand[1], hand[2]);
      for (let i = 0; i < 4; i++)        // fingers curled round the grip/handguard
        seg([hand[0] - 0.035 + i * 0.023, hand[1] + 0.035, hand[2] + 0.015],
          [hand[0] - 0.035 + i * 0.023, hand[1] - 0.045, hand[2] - 0.01], 0.013, SKIN, `finger-${name}`);
    };
    arm(-1, [-0.36, 1.17, 0.70], [-0.10, 1.34, 0.94], 'right');
    arm(1, [0.35, 1.19, 0.90], [0.07, 1.40, 1.28], 'left');

    // the rifle, stock at his right shoulder, muzzle out over the street
    const rifle = balconyRifle();
    rifle.rotation.x = 0.10;              // aimed a little down at the street
    rifle.rotation.y = -0.04;
    U(rifle, -0.06, 1.47, 0.66);

    // head: face, moustache, voluminous hair with mullet, gold earring
    this.head.position.set(0.02, CAPRERA_BALCONY.headY - 0.96, CAPRERA_BALCONY.headZ - CAPRERA_BALCONY.feetZ);
    this.upper.add(this.head);
    const H = (m: THREE.Object3D) => { this.head.add(m); return m; };
    H(ball(0.145, SKIN, 'head', 0, 0, 0, 0.92, 1.08, 0.98));
    H(ball(0.105, SKIN, 'jaw', 0, -0.085, 0.035, 0.9, 0.8, 0.9));
    const nose = box(0.035, 0.07, 0.05, SKIN, 'nose', 0, -0.025, 0.145); nose.rotation.x = 0.25; H(nose);
    for (const side of [-1, 1] as const) {
      H(ball(0.035, SKIN, 'ear', side * 0.135, -0.01, 0, 0.45, 0.8, 0.65));
      H(ball(0.016, BLACK, 'eye', side * 0.052, 0.025, 0.132));
      const brow = box(0.055, 0.012, 0.012, HAIR, 'brow', side * 0.055, 0.062, 0.138);
      brow.rotation.z = side * -0.12; H(brow);
      const mo = box(0.062, 0.016, 0.014, HAIR, 'moustache', side * 0.034, -0.082, 0.128);
      mo.rotation.z = side * 0.18; H(mo);
    }
    const earring = mesh(new THREE.TorusGeometry(0.026, 0.006, 8, 18), GOLD, 'gold-earring', 0.145, -0.065, 0);
    H(earring);
    H(ball(0.15, HAIR, 'hair-top', 0, 0.12, -0.055, 1.02, 0.9, 1.02));
    H(ball(0.125, HAIR, 'hair-fringe', -0.025, 0.155, 0.065, 1.12, 0.5, 0.75));
    H(ball(0.10, HAIR, 'hair-side-right', -0.125, 0.045, -0.02, 0.55, 1.0, 0.95));
    H(ball(0.10, HAIR, 'hair-side-left', 0.125, 0.045, -0.02, 0.55, 1.0, 0.95));
    const mullet = limb([0, 0.02, -0.13], [0, -0.30, -0.20], 0.105, HAIR, 'hair-mullet');
    H(mullet);
    H(ball(0.09, HAIR, 'hair-nape', 0, -0.16, -0.15, 1.05, 1.15, 0.75));
  }

  /** the parts merged for drawing (main.ts, once): a few draw calls instead of some eighty; the named parts are
   * gone after it, so the tests, which look them up by name, do not call it */
  bake() { mergeParts(this.group, this.upper, this.head); }

  /** idle sway and head tracking; px/py/pz is the player's eye position */
  update(dt: number, px: number, py: number, pz: number) {
    const c = this.group.position;
    const d = Math.hypot(px - c.x, pz - c.z);
    this.group.visible = d < VIEW;
    if (!this.group.visible) return;
    this.phase += dt;
    this.upper.rotation.x = Math.sin(this.phase * 0.9) * 0.012;
    this.upper.rotation.z = Math.sin(this.phase * 0.63 + 1.2) * 0.010;
    // where the player stands in the balcony frame, for the head turn
    const local = this.group.worldToLocal(new THREE.Vector3(px, py, pz));
    const near = d < 45;
    const wantYaw = near ? THREE.MathUtils.clamp(Math.atan2(local.x, Math.max(0.4, local.z)), -0.55, 0.55) : 0;
    const headY = CAPRERA_BALCONY.headY;
    const wantPitch = near
      ? THREE.MathUtils.clamp(Math.atan2(headY - local.y, Math.max(1, Math.hypot(local.x, local.z))), -0.08, 0.55)
      : 0.28;
    const k = Math.min(1, dt * 3.5);
    this.headYaw += (wantYaw - this.headYaw) * k;
    this.headPitch += (wantPitch - this.headPitch) * k;
    this.head.rotation.set(this.headPitch, this.headYaw, 0.04, 'YXZ');
    this.upper.rotation.y = this.headYaw * 0.30;
  }
}
