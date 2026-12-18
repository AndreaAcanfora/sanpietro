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
 * The young man Danilo asked to stand in front of the door of Via Garibaldi 47
 * (his photo, 18 December 2026): short dark hair and beard, sunglasses, a navy
 * button shirt with rolled sleeves, white trousers, black-and-white high-top
 * sneakers, hands in his pockets and legs crossed, leaning on the door.
 * Stylised from the photo's features and clothing only — no photographic face
 * texture is committed.
 *
 * Placement is anchored to the modelled house (assets/src/houses/garibaldi.json,
 * slug via_garibaldi_47): footprint x 3337.3..3341.8, street front z -686.8,
 * and the door with the 47 plaque is the western opening, centre s 0.69 m from
 * the west corner, 1.2 m wide. The OSM address node 4492704680
 * (Via Giuseppe Garibaldi 47, 39.1458190, 8.3067553) confirms the civic on this
 * front. Local frame: x east along the facade, y up from the pavement, z out
 * towards the street (south); the root sits on the facade line at the door
 * centre, so the lean, the feet and the pockets are measurable in metres.
 * Pavement height is the published terrain height at the door (1.90 m).
 */
export const GARIBALDI_47 = {
  /** centre of the door with the 47 plaque, on the street front */
  doorX: 3337.99, facadeZ: -686.8, groundY: 1.90,
  doorS: 0.69, doorW: 1.2,
  /** feet on the pavement in front of the door, back leant on the door */
  feetZ: 0.42, shoulderZ: 0.17, headY: 1.70, headZ: 0.15,
} as const;

/** the solid spot he occupies, like the other people standing in town */
export const GARIBALDI_47_SPOT = {
  x: GARIBALDI_47.doorX, z: GARIBALDI_47.facadeZ + 0.28,
  y: GARIBALDI_47.groundY, r: 0.34, top: GARIBALDI_47.groundY + 1.84,
} as const;

const mat = (color: number, roughness = 0.85) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 });
const SKIN = mat(0xd9a37e, 0.65), HAIR = mat(0x2b211b, 0.95), SHIRT = mat(0x17263f, 0.92),
  SHIRT_DARK = mat(0x101b2e, 0.92), TROUSERS = mat(0xf2f3f1, 0.95),
  TROUSER_SHADE = mat(0xdfe3e1, 0.95), WHITE = mat(0xf7f7f5, 0.75),
  BLACK = mat(0x17181c, 0.55), LENS = new THREE.MeshStandardMaterial({
    color: 0x0b0d12, roughness: 0.18, metalness: 0.25 });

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

/** a black-and-white high-top sneaker, origin under the ankle, toe along +z */
function sneaker(side: -1 | 1): THREE.Group {
  const g = new THREE.Group();
  g.name = side < 0 ? 'sneaker-right' : 'sneaker-left';
  g.add(box(0.135, 0.045, 0.34, WHITE, 'sneaker-sole', 0, 0.023, 0.055));
  g.add(box(0.14, 0.025, 0.345, BLACK, 'sneaker-outsole', 0, 0.008, 0.055));
  const upper = box(0.125, 0.11, 0.29, WHITE, 'sneaker-upper', 0, 0.095, 0.035);
  upper.rotation.x = -0.08;
  g.add(upper);
  const toe = ball(0.056, BLACK, 'sneaker-toe', 0, 0.055, 0.175, 0.95, 0.52, 1.0);
  g.add(toe);
  // the black side swoosh and heel panel of the photo
  const swoosh = box(0.008, 0.035, 0.20, BLACK, 'sneaker-swoosh', side * 0.066, 0.085, 0.045);
  swoosh.rotation.x = 0.38;
  g.add(swoosh, box(0.13, 0.16, 0.035, BLACK, 'sneaker-heel', 0, 0.12, -0.105));
  // high ankle collar, tongue with its dark label, and the laces
  g.add(box(0.125, 0.14, 0.15, WHITE, 'sneaker-collar', 0, 0.175, -0.035));
  g.add(box(0.13, 0.03, 0.155, BLACK, 'sneaker-collar-band', 0, 0.245, -0.035));
  const tongue = box(0.08, 0.15, 0.025, WHITE, 'sneaker-tongue', 0, 0.185, 0.055);
  tongue.rotation.x = -0.22;
  g.add(tongue, box(0.04, 0.04, 0.008, BLACK, 'sneaker-tongue-label', 0, 0.245, 0.072));
  for (let i = 0; i < 5; i++) {
    const lace = box(0.085, 0.014, 0.018, WHITE, 'sneaker-lace', 0, 0.115 + i * 0.032, 0.145 - i * 0.022);
    lace.rotation.x = -0.35;
    g.add(lace);
  }
  return g;
}

/**
 * The guy at Via Garibaldi 47: back leant on the door, hands in his pockets,
 * one leg crossed over the other. `update` gives him a subtle idle sway and
 * turns his head towards a player who comes near, clamped so he never twists
 * through the facade.
 */
export class Garibaldi47Guy {
  readonly group = new THREE.Group();
  private upper = new THREE.Group();      // pivots at the hips: sway + shoulder turn
  private head = new THREE.Group();
  private phase = Math.random() * Math.PI * 2;
  private headYaw = 0;
  private headPitch = 0.03;

  constructor() {
    this.group.position.set(GARIBALDI_47.doorX, GARIBALDI_47.groundY, GARIBALDI_47.facadeZ);
    this.group.name = 'garibaldi47-guy';

    // legs crossed as in the photo: his right leg straight, his left leg over
    // it, both feet on the pavement in front of the door
    const leg = (side: -1 | 1, knee: [number, number, number], ankle: [number, number, number],
      name: string) => {
      const hip: [number, number, number] = [side * 0.14, 0.97, 0.21];
      this.group.add(limb(hip, knee, 0.082, TROUSERS, `thigh-${name}`),
        limb(knee, ankle, 0.062, TROUSERS, `shin-${name}`));
      // the trouser crease and the cuff above the high-top
      this.group.add(limb([knee[0], knee[1], knee[2] + 0.062], [ankle[0], ankle[1] + 0.05, ankle[2] + 0.055],
        0.012, TROUSER_SHADE, `crease-${name}`));
      const cuff = mesh(new THREE.CylinderGeometry(0.078, 0.082, 0.07, 14), TROUSER_SHADE,
        `cuff-${name}`, ankle[0], ankle[1] + 0.035, ankle[2]);
      this.group.add(cuff);
      const shoe = sneaker(side);
      shoe.position.set(ankle[0], 0, ankle[2] - 0.02);
      shoe.rotation.y = side * 0.10;
      this.group.add(shoe);
    };
    leg(-1, [-0.17, 0.53, 0.34], [-0.17, 0.15, 0.40], 'right');
    leg(1, [0.01, 0.56, 0.42], [-0.27, 0.15, 0.46], 'left');
    this.group.add(box(0.37, 0.23, 0.27, TROUSERS, 'pelvis', 0, 1.00, 0.21));
    for (const side of [-1, 1] as const) {  // pocket mouths his hands disappear into
      const pocket = box(0.035, 0.17, 0.018, TROUSER_SHADE, side < 0 ? 'pocket-right' : 'pocket-left',
        side * 0.195, 0.99, 0.34);
      pocket.rotation.z = side * 0.35;
      this.group.add(pocket);
    }

    // everything above the hips rides the sway pivot, leant back on the door
    this.upper.position.set(0, 0.97, 0.21);
    this.group.add(this.upper);
    const U = (m: THREE.Object3D, x: number, y: number, z: number) => {
      m.position.set(x, y - 0.97, z - 0.21);
      this.upper.add(m);
      return m;
    };
    const lean = -0.11;                   // shoulders back towards the door
    const torso = box(0.43, 0.62, 0.27, SHIRT, 'shirt-torso'); torso.rotation.x = lean;
    U(torso, 0, 1.27, 0.20);
    const chest = box(0.46, 0.34, 0.29, SHIRT, 'shirt-chest'); chest.rotation.x = lean;
    U(chest, 0, 1.44, 0.18);
    const hem = box(0.46, 0.18, 0.29, SHIRT_DARK, 'shirt-hem'); hem.rotation.x = lean;
    U(hem, 0, 1.03, 0.23);
    U(ball(0.105, SHIRT, 'shoulder-right', 0, 0, 0, 1.08, 0.82, 1), -0.23, 1.51, GARIBALDI_47.shoulderZ);
    U(ball(0.105, SHIRT, 'shoulder-left', 0, 0, 0, 1.08, 0.82, 1), 0.23, 1.51, GARIBALDI_47.shoulderZ);
    // open collar with the skin of the V, and the white buttons down the front
    const veeShape = new THREE.Shape([new THREE.Vector2(-0.042, 0.075),
      new THREE.Vector2(0.042, 0.075), new THREE.Vector2(0, -0.085)]);
    const vee = mesh(new THREE.ShapeGeometry(veeShape), SKIN, 'shirt-open-v');
    vee.rotation.x = lean;
    U(vee, 0, 1.545, 0.34);
    const placket = box(0.038, 0.52, 0.012, SHIRT_DARK, 'shirt-placket'); placket.rotation.x = lean;
    U(placket, 0, 1.24, 0.348);
    for (const side of [-1, 1] as const) {
      const collar = box(0.13, 0.045, 0.025, SHIRT_DARK, 'shirt-collar');
      collar.rotation.set(lean, side * 0.25, side * -0.55);
      U(collar, side * 0.085, 1.60, 0.315);
    }
    for (let i = 0; i < 5; i++) {
      const button = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.010, 10), WHITE, 'shirt-button');
      button.rotation.x = Math.PI / 2 + lean;
      U(button, 0, 1.42 - i * 0.105, 0.358 - i * 0.003);
    }

    // arms: navy sleeves rolled to the elbow, bare forearms, hands in pockets
    const arm = (side: -1 | 1, name: string) => {
      const shoulder: [number, number, number] = [side * 0.235, 1.51, GARIBALDI_47.shoulderZ];
      const elbow: [number, number, number] = [side * 0.335, 1.16, 0.26];
      const wrist: [number, number, number] = [side * 0.20, 1.03, 0.325];
      const seg = (a: [number, number, number], b: [number, number, number], r: number,
        m: THREE.Material, n: string) => {
        const l = limb([a[0], a[1] - 0.97, a[2] - 0.21], [b[0], b[1] - 0.97, b[2] - 0.21], r, m, n);
        this.upper.add(l);
      };
      seg(shoulder, elbow, 0.068, SHIRT, `upper-arm-${name}`);
      seg([side * 0.322, 1.23, 0.245], elbow, 0.074, SHIRT_DARK, `rolled-sleeve-${name}`);
      seg(elbow, wrist, 0.047, SKIN, `forearm-${name}`);
      if (side > 0) {                     // the black wristband of the photo
        const band = mesh(new THREE.TorusGeometry(0.05, 0.012, 8, 18), BLACK, 'wristband');
        band.position.set(wrist[0] + 0.018, wrist[1] + 0.035 - 0.97, wrist[2] - 0.018 - 0.21);
        band.rotation.set(0.5, 0.4, 1.05);
        this.upper.add(band);
      }
      // the hand itself is in the pocket: knuckles at the pocket mouth
      const hand = ball(0.042, SKIN, `hand-${name}`, 0, 0, 0, 0.85, 1.05, 0.7);
      U(hand, side * 0.19, 0.995, 0.322);
    };
    arm(-1, 'right');
    arm(1, 'left');

    // head: short dark hair, beard, sunglasses, a smile
    this.head.position.set(0, GARIBALDI_47.headY - 0.97, GARIBALDI_47.headZ - 0.21);
    this.upper.add(this.head);
    const H = (m: THREE.Object3D) => { this.head.add(m); return m; };
    H(ball(0.148, SKIN, 'head', 0, 0, 0, 0.92, 1.08, 0.98));
    H(ball(0.1, SKIN, 'jaw', 0, -0.082, 0.02, 0.9, 0.8, 0.9));
    const nose = box(0.034, 0.068, 0.048, SKIN, 'nose', 0, -0.028, 0.142); nose.rotation.x = 0.22; H(nose);
    // beard round the jaw and the moustache over the smile
    H(ball(0.12, HAIR, 'beard', 0, -0.092, 0.062, 0.96, 0.78, 0.92));
    for (const side of [-1, 1] as const) {
      H(ball(0.034, SKIN, 'ear', side * 0.132, -0.008, 0, 0.45, 0.8, 0.65));
      const mo = box(0.055, 0.015, 0.014, HAIR, 'moustache', side * 0.03, -0.07, 0.145);
      mo.rotation.z = side * 0.16; H(mo);
      const smile = box(0.042, 0.010, 0.010, mat(0x8a5a44, 0.7), 'smile', side * 0.028, -0.095, 0.148);
      smile.rotation.z = side * -0.35; H(smile);
    }
    // sunglasses: two dark lenses, bridge and temples back to the ears
    for (const side of [-1, 1] as const) {
      const lens = box(0.094, 0.07, 0.018, LENS, side < 0 ? 'sunglasses-right' : 'sunglasses-left',
        side * 0.059, 0.028, 0.138);
      lens.rotation.y = side * -0.10;
      H(lens);
      const rim = box(0.1, 0.012, 0.02, BLACK, 'sunglasses-rim', side * 0.059, 0.066, 0.138);
      H(rim);
      const temple = box(0.012, 0.014, 0.15, BLACK, 'sunglasses-temple', side * 0.128, 0.052, 0.055);
      H(temple);
    }
    H(box(0.035, 0.014, 0.016, BLACK, 'sunglasses-bridge', 0, 0.052, 0.136));
    // short hair: cropped top and sides, neat hairline over the sunglasses
    H(ball(0.15, HAIR, 'hair-top', 0, 0.098, -0.04, 0.98, 0.74, 1.0));
    H(ball(0.112, HAIR, 'hair-front', 0, 0.128, 0.05, 1.02, 0.38, 0.7));
    H(ball(0.095, HAIR, 'hair-side-right', -0.118, 0.035, -0.015, 0.5, 0.95, 0.92));
    H(ball(0.095, HAIR, 'hair-side-left', 0.118, 0.035, -0.015, 0.5, 0.95, 0.92));
    H(ball(0.105, HAIR, 'hair-back', 0, 0.015, -0.105, 0.95, 1.05, 0.62));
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
    this.upper.rotation.x = Math.sin(this.phase * 0.85) * 0.008;
    this.upper.rotation.z = Math.sin(this.phase * 0.58 + 0.7) * 0.008;
    const local = this.group.worldToLocal(new THREE.Vector3(px, py, pz));
    const near = d < 35;
    const wantYaw = near ? THREE.MathUtils.clamp(Math.atan2(local.x, Math.max(0.4, local.z)), -0.55, 0.55) : 0;
    const wantPitch = near
      ? THREE.MathUtils.clamp(Math.atan2(GARIBALDI_47.headY - local.y,
        Math.max(1, Math.hypot(local.x, local.z))), -0.10, 0.42)
      : 0.03;
    const k = Math.min(1, dt * 3.5);
    this.headYaw += (wantYaw - this.headYaw) * k;
    this.headPitch += (wantPitch - this.headPitch) * k;
    this.head.rotation.set(this.headPitch, this.headYaw, 0.02, 'YXZ');
    this.upper.rotation.y = this.headYaw * 0.25;
  }
}
