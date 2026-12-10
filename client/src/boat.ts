import * as THREE from 'three';
import type { Circle, Segment } from './colliders';
import type { Pt, Surface } from './decks';

/**
 * A Mediterranean gozzo (11.2 m x 3.7 m, the proportions of the classic Sorrento gozzo) moored on the
 * north side of the ferry pier, opposite the GB Conte. Built in code like the ferry: lofted hull with
 * a rising sheer, teak deck, wheelhouse, cockpit benches and table, rails, fenders and a gangway to
 * the quay. The deck is a walkable surface and the hull, cabin and furniture are solid, so you can
 * step aboard from the pier and walk around her.
 * Local frame: x across, z along (bow at -z), y up from the waterline.
 */
export const BOAT_AT = { x: 3492, z: -637, yaw: Math.atan2(-55, -12.2) };  // behind the ferry, on the far side of its pier
const DECK = 1.02, QUAY = 1.3;

// hull sections from stern (z=L/2) to bow (z=-L/2): half-beam at deck, sheer height, keel depth
const SEC: [number, number, number, number][] = [
  [5.6, 1.55, 1.02, -0.55], [4.5, 1.78, 1.0, -0.85], [2.5, 1.85, 1.02, -0.95], [0, 1.82, 1.08, -0.95],
  [-2.5, 1.68, 1.18, -0.8], [-4.2, 1.32, 1.34, -0.45], [-5.2, 0.72, 1.5, 0.05], [-5.6, 0.06, 1.58, 0.55],
];

function hullGeometry(): THREE.BufferGeometry {
  // loft: for each section, points from port deck edge down round the keel to starboard deck edge
  const ring = (s: [number, number, number, number]): [number, number, number][] => {
    const [z, hb, sheer, keel] = s, pts: [number, number, number][] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8, a = Math.PI * t;                       // 0 at port rail, pi at starboard
      const x = -Math.cos(a) * hb;
      const y = sheer - (sheer - keel) * Math.pow(Math.sin(a), 0.72);
      pts.push([x, y, z]);
    }
    return pts;
  };
  const rings = SEC.map(ring), pos: number[] = [], idx: number[] = [];
  rings.forEach((r) => r.forEach((p) => pos.push(...p)));
  for (let s = 0; s < rings.length - 1; s++) for (let i = 0; i < 8; i++) {
    const a = s * 9 + i, b = a + 9;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  // transom
  const base = pos.length / 3;
  rings[0].forEach((p) => pos.push(...p));
  for (let i = 1; i < 8; i++) idx.push(base, base + i + 1, base + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const mat = (c: number, r = 0.55, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
function box(g: THREE.Group, w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material, ry = 0, rx = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, 0);
  mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); return mesh;
}
function cyl(g: THREE.Group, r0: number, r1: number, h: number, x: number, y: number, z: number, material: THREE.Material, rz = 0, rx = 0) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, 12), material);
  mesh.position.set(x, y, z); mesh.rotation.set(rx, 0, rz);
  mesh.castShadow = true; g.add(mesh); return mesh;
}

export class Gozzo {
  group = new THREE.Group();
  floors: Surface[] = [];
  walls: Segment[] = [];
  circles: Circle[] = [];

  constructor() {
    const g = this.group;
    g.position.set(BOAT_AT.x, 0, BOAT_AT.z); g.rotation.y = BOAT_AT.yaw; g.name = 'gozzo';
    const white = mat(0xf4f1ea, 0.35), navy = mat(0x14406e, 0.4), teak = mat(0xb08954, 0.8),
      cream = mat(0xe8ddc8, 0.7), glass = mat(0x1c2e3a, 0.15, 0.4), steel = mat(0xb9bec2, 0.35, 0.7),
      dark = mat(0x2b2f33, 0.6);

    const hull = new THREE.Mesh(hullGeometry(), white);
    hull.castShadow = hull.receiveShadow = true; g.add(hull);
    // navy boot-top stripe and rubbing strake following the sheer
    for (const side of [-1, 1]) {
      const pts = SEC.map(([z, hb, sheer]) => new THREE.Vector3(side * (hb + 0.02), sheer - 0.34, z));
      const stripe = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.09, 6), navy);
      g.add(stripe);
      const railPts = SEC.map(([z, hb, sheer]) => new THREE.Vector3(side * hb, sheer + 0.02, z));
      g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 32, 0.045, 6), teak));
    }
    // deck (teak) inset inside the bulwark, and the bulwark cap
    const deckShape = new THREE.Shape();
    SEC.forEach(([z, hb], i) => { const x = -(hb - 0.16); i ? deckShape.lineTo(x, -z) : deckShape.moveTo(x, -z); });
    [...SEC].reverse().forEach(([z, hb]) => deckShape.lineTo(hb - 0.16, -z));
    const deck = new THREE.Mesh(new THREE.ShapeGeometry(deckShape), teak);
    deck.rotation.x = -Math.PI / 2; deck.position.y = DECK; deck.receiveShadow = true; g.add(deck);
    for (let i = 0; i < 9; i++) box(g, 3.1 - Math.abs(i - 4) * 0.12, 0.012, 0.03, 0, DECK + 0.006, -4.6 + i * 1.15, mat(0x8a6a3e, 0.85));

    // wheelhouse with windows all round and a white roof
    box(g, 2.3, 1.55, 2.6, 0, DECK + 0.78, -1.7, white);
    box(g, 2.34, 0.62, 2.64, 0, DECK + 1.22, -1.7, glass);
    box(g, 2.5, 0.09, 2.85, 0, DECK + 1.62, -1.7, white);
    box(g, 0.8, 1.3, 0.06, 0, DECK + 0.66, -0.38, dark);                    // aft door
    cyl(g, 0.03, 0.03, 1.1, 0.9, DECK + 2.2, -2.6, steel);                  // aerials
    cyl(g, 0.025, 0.025, 0.9, -0.9, DECK + 2.1, -2.6, steel);
    box(g, 0.5, 0.16, 0.34, 0, DECK + 1.78, -2.2, white);                   // radar
    // foredeck: hatch, anchor windlass, cleats
    box(g, 1.1, 0.14, 1.3, 0, 1.32, -4.1, cream);
    box(g, 0.55, 0.3, 0.45, 0, 1.5, -5.0, steel);
    cyl(g, 0.05, 0.05, 0.7, 0, 1.42, -5.45, steel, 0, Math.PI / 2.4);       // anchor roller
    // cockpit: U-shaped bench with cushions, table, helm seat
    box(g, 2.9, 0.45, 0.55, 0, DECK + 0.23, 4.95, white);
    box(g, 2.9, 0.16, 0.6, 0, DECK + 0.53, 4.95, navy);
    for (const side of [-1, 1]) {
      box(g, 0.55, 0.45, 3.4, side * 1.32, DECK + 0.23, 3.1, white);
      box(g, 0.6, 0.16, 3.4, side * 1.32, DECK + 0.53, 3.1, navy);
    }
    box(g, 1.5, 0.07, 0.9, 0, DECK + 0.72, 3.6, teak);
    cyl(g, 0.05, 0.07, 0.68, 0, DECK + 0.36, 3.6, steel);
    box(g, 0.62, 0.9, 0.55, 0.75, DECK + 0.45, 0.55, cream);                // helm seat
    cyl(g, 0.26, 0.26, 0.05, 0.75, DECK + 1.05, 0.05, dark, 0, Math.PI / 3); // wheel
    // stainless rails round the foredeck and cockpit, stanchions
    for (const side of [-1, 1]) {
      const pts = SEC.slice(2).map(([z, hb, sheer]) => new THREE.Vector3(side * (hb - 0.14), sheer + 0.52, z));
      g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.022, 6), steel));
      for (const [z, hb, sheer] of SEC.slice(2)) cyl(g, 0.018, 0.018, 0.52, side * (hb - 0.14), sheer + 0.26, z, steel);
    }
    // fenders on the pier side (starboard, +x faces the pier), mooring lines, ensign staff
    for (const z of [-3.4, -0.6, 2.4, 4.6]) cyl(g, 0.13, 0.13, 0.62, 1.92, 0.62, z, navy);
    cyl(g, 0.02, 0.03, 1.5, 0, 1.75, 5.55, teak, 0, -0.35);
    const flag = box(g, 0.02, 0.34, 0.55, 0, 2.28, 5.85, mat(0x1d7a4a, 0.8));
    flag.rotation.x = -0.2;
    // swim platform and ladder at the stern
    box(g, 2.6, 0.09, 0.7, 0, 0.32, 5.95, teak);
    for (const side of [-1, 1]) cyl(g, 0.02, 0.02, 0.75, 0.8 + side * 0.18, 0.0, 6.28, steel);
    // gangway from the quay (starboard side, amidships) down to the deck
    const gang = box(g, 2.6, 0.06, 0.62, 2.95, (QUAY + DECK) / 2 + 0.03, 1.2, teak, 0, 0);
    gang.rotation.z = -Math.atan2(QUAY - DECK, 2.6);
    for (const dz of [-0.28, 0.28]) {
      const hand = box(g, 2.6, 0.04, 0.04, 2.95, (QUAY + DECK) / 2 + 0.62, 1.2 + dz, steel);
      hand.rotation.z = gang.rotation.z;
    }

    // ---- walkable surfaces and collisions, in world coordinates
    const w = (x: number, z: number): Pt => {
      const c = Math.cos(BOAT_AT.yaw), s = Math.sin(BOAT_AT.yaw);
      return [BOAT_AT.x + x * c + z * s, BOAT_AT.z - x * s + z * c];
    };
    const outline: Pt[] = [];
    SEC.forEach(([z, hb]) => outline.push(w(-(hb - 0.2), z)));
    [...SEC].reverse().forEach(([z, hb]) => outline.push(w(hb - 0.2, z)));
    this.floors.push({ ring: outline, y: DECK });
    // gangway ramp: from the quay edge to the deck
    this.floors.push({
      ring: [w(4.25, 0.89), w(1.65, 0.89), w(1.65, 1.51), w(4.25, 1.51)],
      a: w(4.25, 1.2), b: w(1.65, 1.2), ya: QUAY, yb: DECK, ceiling: false,
    });
    // hull sides solid (gap where the gangway lands), transom, cabin, benches, table
    const seg = (x0: number, z0: number, x1: number, z1: number, top = 2.2) => {
      const [ax, az] = w(x0, z0), [bx, bz] = w(x1, z1);
      this.walls.push({ x0: ax, z0: az, x1: bx, z1: bz, top });
    };
    for (let i = 0; i < SEC.length - 1; i++) {
      const [z0, hb0] = SEC[i], [z1, hb1] = SEC[i + 1];
      seg(-(hb0 - 0.18), z0, -(hb1 - 0.18), z1);                            // port
      if (!(z0 > 0.6 && z1 < 2.6)) seg(hb0 - 0.18, z0, hb1 - 0.18, z1);    // starboard, gap at gangway
    }
    seg(-1.37, 5.6, 1.37, 5.6);
    seg(-1.15, -3.0, 1.15, -3.0, DECK + 1.7); seg(-1.15, -0.4, 1.15, -0.4, DECK + 1.7);
    seg(-1.15, -3.0, -1.15, -0.4, DECK + 1.7); seg(1.15, -3.0, 1.15, -0.4, DECK + 1.7);
    seg(-1.45, 4.68, 1.45, 4.68, DECK + 0.62);
    seg(-1.05, 1.4, -1.05, 4.8, DECK + 0.62); seg(1.05, 1.4, 1.05, 4.8, DECK + 0.62);
    const circ = (x: number, z: number, r: number, top: number) => {
      const [cx, cz] = w(x, z); this.circles.push({ x: cx, z: cz, r, top });
    };
    circ(0, 3.6, 0.55, DECK + 0.76); circ(0.75, 0.55, 0.4, DECK + 0.92); circ(0, -4.1, 0.6, 1.4);
  }
}
