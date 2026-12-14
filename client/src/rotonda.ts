import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Segment } from './colliders';
import type { Surface } from './decks';
import type { RampPlane } from './hero';
import { pavingMaterial } from './props';
import { CANAL_FRAMES, canalPoint } from './canale-saline';

/**
 * The roundabout at the harbour end of the salt-pan channel (owner's photo
 * IMG_4207, 2026-12-14): grass central island with a concrete kerb, asphalt
 * ring, zebra crossings and yield triangles at the entries, the give-way +
 * roundabout sign pair on the channel-side entry and the blue mandatory
 * direction sign on the island, ochre building and palm behind it.
 *
 * Geometry from OpenStreetMap (ODbL): the junction=roundabout ways 136506791,
 * 1158921260, 1303674334 and 1303674335 form one ring whose centreline is a
 * circle of radius 9.3 m about (3460.3, -214.7) in local metres; the arms are
 * Viale Osservatorio Astronomico (SP103, the channel road, in from the harbour
 * side and out to the west), Corso Battellieri (the pair of one-way lanes
 * north of the ring) and the parking aisle to the east. The island and ring
 * widths are measured on the 2022 orthophoto and the photo: island radius
 * 5.8 m, ring outer radius 12.8 m (a 7 m circulating carriageway), the whole
 * junction flat at the channel quay height, 1 m above the water, so the
 * channel cross-section (asphalt | sidewalk | canal | wooden fence | cycle
 * path) runs into it unchanged. The asphalt disc and arm aprons cover the
 * orthophoto under the junction: no satellite texture, no painted cars.
 */
export const ROTONDA = {
  cx: 3460.3, cz: -214.7,   // OSM ring centre, local metres (x east, z south)
  y: 1.0,                   // quay height, same deck as the channel road
  islandR: 5.8,             // grass island, kerb at its edge
  ringR: 9.3,               // OSM centreline radius of the circulating ring
  outerR: 12.8,             // outer edge of the asphalt ring
};

type Pt = [number, number];

/** one arm of the junction: unit direction out of the ring, apron width/length */
export interface RotondaArm { name: string; dx: number; dz: number; width: number; length: number }

const arm = (name: string, tx: number, tz: number, width: number, length: number): RotondaArm => {
  const dx = tx - ROTONDA.cx, dz = tz - ROTONDA.cz, l = Math.hypot(dx, dz) || 1;
  return { name, dx: dx / l, dz: dz / l, width, length };
};

export const ROTONDA_ARMS: RotondaArm[] = [
  // SP103 in from the harbour side (the channel road of IMG_4207, zebra in the foreground)
  arm('viale-porto', 3490.5, -180.4, 11, 46),
  // SP103 out to the west, along the channel
  arm('viale-ovest', 3436.8, -221.5, 8, 20),
  // Corso Battellieri, the one-way pair
  arm('corso-battellieri', 3458.3, -238.2, 9, 20),
  // parking aisle east of the ring
  arm('parcheggio', 3480.8, -220.7, 7, 16),
];

const SEG = 48;
export function rotondaRing(r: number, n = SEG): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([ROTONDA.cx + Math.cos(a) * r, ROTONDA.cz + Math.sin(a) * r]);
  }
  return pts;
}

/** the apron quad of one arm, from inside the ring out along its direction */
export function rotondaArmQuad(a: RotondaArm): Pt[] {
  const nx = -a.dz, nz = a.dx, hw = a.width / 2;
  const p = (d: number, o: number): Pt =>
    [ROTONDA.cx + a.dx * d + nx * o, ROTONDA.cz + a.dz * d + nz * o];
  return [p(4, -hw), p(4, hw), p(a.length, hw), p(a.length, -hw)];
}

/** ground planes: the terrain under the junction is lowered to the deck, orthophoto gone */
export function rotondaPlanes(): RampPlane[] {
  const flat = (ring: Pt[]): RampPlane => ({ ring, a: ring[0], b: ring[1], ya: ROTONDA.y, yb: ROTONDA.y });
  return [flat(rotondaRing(ROTONDA.outerR + 0.6)), ...ROTONDA_ARMS.map((a) => flat(rotondaArmQuad(a))),
    ...pontePlanes()];
}

/** walkable/drivable decks: the ring (island cut out) and the arm aprons */
export function rotondaDecks(): Surface[] {
  return [
    { ring: rotondaRing(ROTONDA.outerR + 0.6), holes: [rotondaRing(ROTONDA.islandR + 0.3)], y: ROTONDA.y },
    ...ROTONDA_ARMS.map((a) => ({ ring: rotondaArmQuad(a), y: ROTONDA.y })),
    ...ponteDecks(),
  ];
}

/**
 * Collisions: the island kerb and shrubs are a closed ring of segments 1.1 m
 * over the deck, like the channel fence — a walker or a car going round stays
 * in the ring, nobody crosses the island, and there is no gap to get trapped
 * in. The sign poles are short segments of their own.
 */
export function rotondaColliders(): Segment[] {
  const out: Segment[] = [];
  const ring = rotondaRing(ROTONDA.islandR + 0.15);
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
    out.push({ x0, z0, x1, z1, top: ROTONDA.y + 1.1 });
  }
  for (const s of ROTONDA_SIGNS) out.push({ x0: s.x - 0.05, z0: s.z, x1: s.x + 0.05, z1: s.z, top: ROTONDA.y + 2.6 });
  out.push(...ponteColliders());
  return out;
}

// --------------------------------------------------------------------- signs

export interface RotondaSign { x: number; z: number; yaw: number; kind: 'giveway' | 'mandatory' }

/** point at distance d out along an arm, offset o to its left */
function armPoint(a: RotondaArm, d: number, o: number): Pt {
  return [ROTONDA.cx + a.dx * d - a.dz * o, ROTONDA.cz + a.dz * d + a.dx * o];
}

export const ROTONDA_SIGNS: RotondaSign[] = (() => {
  const [porto, ovest, corso] = ROTONDA_ARMS;
  const signs: RotondaSign[] = [];
  // give-way + roundabout pair on the right of each entry, facing the traffic coming in
  for (const a of [porto, ovest, corso]) {
    const [x, z] = armPoint(a, 15.5, -(a.width / 2 + 0.8));
    signs.push({ x, z, yaw: Math.atan2(a.dx, a.dz), kind: 'giveway' });
  }
  // blue mandatory-direction sign on the island, facing the harbour-side entry (IMG_4207)
  const [x, z] = armPoint(porto, ROTONDA.islandR - 0.4, 0);
  signs.push({ x, z, yaw: Math.atan2(porto.dx, porto.dz), kind: 'mandatory' });
  return signs;
})();

function signTexture(kind: 'giveway' | 'roundabout' | 'mandatory'): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  if (kind === 'giveway') {
    g.fillStyle = '#c8102e';
    g.beginPath(); g.moveTo(8, 30); g.lineTo(248, 30); g.lineTo(128, 238); g.closePath(); g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath(); g.moveTo(52, 62); g.lineTo(204, 62); g.lineTo(128, 196); g.closePath(); g.fill();
  } else {
    g.fillStyle = '#0057a8';
    g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#ffffff'; g.fillStyle = '#ffffff'; g.lineWidth = 20;
    if (kind === 'mandatory') {
      // white arrow pointing down-right, as on the island in the photo
      g.beginPath(); g.moveTo(78, 62); g.lineTo(168, 152); g.stroke();
      g.beginPath(); g.moveTo(196, 196); g.lineTo(128, 182); g.lineTo(182, 128); g.closePath(); g.fill();
    } else {
      // three white arrows chasing each other round the circle
      for (let i = 0; i < 3; i++) {
        const a0 = (i / 3) * Math.PI * 2 + 0.5;
        g.beginPath(); g.arc(128, 128, 72, a0, a0 + 1.5); g.stroke();
        const ae = a0 + 1.5, ex = 128 + Math.cos(ae) * 72, ey = 128 + Math.sin(ae) * 72;
        const tx = -Math.sin(ae), ty = Math.cos(ae);
        g.beginPath();
        g.moveTo(ex + tx * 34, ey + ty * 34);
        g.lineTo(ex - tx * 6 - Math.cos(ae) * 20, ey - ty * 6 - Math.sin(ae) * 20);
        g.lineTo(ex - tx * 6 + Math.cos(ae) * 20, ey - ty * 6 + Math.sin(ae) * 20);
        g.closePath(); g.fill();
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function signMesh(s: RotondaSign): THREE.Group {
  const group = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x8a8d90, roughness: 0.6, metalness: 0.6 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.9, 8), poleMat);
  pole.position.set(s.x, ROTONDA.y + 1.45, s.z);
  pole.castShadow = true;
  group.add(pole);
  const plate = (kind: 'giveway' | 'roundabout' | 'mandatory', size: number, y: number) => {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(size, size),
      new THREE.MeshStandardMaterial({ map: signTexture(kind), transparent: true, alphaTest: 0.4, roughness: 0.5, side: THREE.DoubleSide }));
    face.position.set(s.x, y, s.z);
    face.rotation.y = s.yaw;
    face.castShadow = true;
    group.add(face);
  };
  if (s.kind === 'giveway') {
    plate('giveway', 0.9, ROTONDA.y + 2.45);
    plate('roundabout', 0.75, ROTONDA.y + 1.6);
  } else {
    plate('mandatory', 0.8, ROTONDA.y + 1.9);
  }
  return group;
}

// ------------------------------------------------------------------ geometry

interface PavingOpts { y: number; k: number; color: [number, number, number] }

/** flat fan/annulus between two radii (r0 = 0 for a disc), paving-material textured */
function annulus(r0: number, r1: number, o: PavingOpts, a0 = 0, a1 = Math.PI * 2, n = SEG): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n, ca = Math.cos(a), sa = Math.sin(a);
    for (const r of [r0, r1]) {
      const x = ROTONDA.cx + ca * r, z = ROTONDA.cz + sa * r;
      pos.push(x, o.y, z);
      uv.push(x, z);
      col.push(o.color[0], o.color[1], o.color[2], o.k);
    }
    if (i < n) { const v = i * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** a flat quad (arm aprons, zebra stripes, yield triangles as degenerate quads) */
function quad(pts: Pt[], o: PavingOpts): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [];
  for (const [x, z] of pts) {
    pos.push(x, o.y, z);
    uv.push(x, z);
    col.push(o.color[0], o.color[1], o.color[2], o.k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(pts.length === 3 ? [0, 1, 2] : [0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}

/** the vertical kerb face round the island */
function kerbWall(): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const ring = rotondaRing(ROTONDA.islandR + 0.3);
  for (let i = 0; i <= SEG; i++) {
    const [x, z] = ring[i % SEG];
    for (const y of [ROTONDA.y, ROTONDA.y + 0.18]) {
      pos.push(x, y, z);
      uv.push(i * 0.8, y);
      col.push(0.62, 0.60, 0.56, 1.0);
    }
    if (i < SEG) { const v = i * 2; idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const ASPHALT: PavingOpts = { y: ROTONDA.y + 0.01, k: 0.59, color: [0.47, 0.47, 0.46] };
const WHITE: PavingOpts = { y: ROTONDA.y + 0.03, k: 0.55, color: [0.85, 0.85, 0.82] };

/** zebra crossing across an arm, stripes along the arm direction */
function zebra(a: RotondaArm, d: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const hw = a.width / 2 - 0.4;
  for (let o = -hw; o + 0.55 <= hw; o += 1.1) {
    out.push(quad([armPoint(a, d - 1.4, o), armPoint(a, d - 1.4, o + 0.55),
                   armPoint(a, d + 1.4, o + 0.55), armPoint(a, d + 1.4, o)], WHITE));
  }
  return out;
}

/** yield triangles across the entry lane of an arm, points facing the traffic */
function yieldMarks(a: RotondaArm, d: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let o = -a.width / 2 + 0.7; o < 0; o += 1.6) {
    out.push(quad([armPoint(a, d, o), armPoint(a, d, o + 1.0), armPoint(a, d + 1.1, o + 0.5)], WHITE));
  }
  return out;
}

/** the whole junction: asphalt ring and aprons, grass island, kerb, markings, signs, shrubs */
export function rotondaMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'rotonda-canale';
  const paving: THREE.BufferGeometry[] = [
    // asphalt ring and the arm aprons over the orthophoto
    annulus(ROTONDA.islandR, ROTONDA.outerR, ASPHALT),
    ...ROTONDA_ARMS.map((a) => quad(rotondaArmQuad(a), ASPHALT)),
    // white edge line round the outside of the ring
    annulus(ROTONDA.outerR - 0.35, ROTONDA.outerR - 0.15, WHITE),
    // island: concrete kerb ring, then grass raised a kerb's height, as in the photo
    annulus(ROTONDA.islandR, ROTONDA.islandR + 0.3, { y: ROTONDA.y + 0.18, k: 1.0, color: [0.62, 0.60, 0.56] }),
    annulus(0, ROTONDA.islandR, { y: ROTONDA.y + 0.18, k: 0.31, color: [0.38, 0.48, 0.28] }),
    kerbWall(),
  ];
  for (const a of ROTONDA_ARMS.slice(0, 3)) {
    paving.push(...zebra(a, 16.5), ...yieldMarks(a, 13.6));
  }
  const ground = new THREE.Mesh(mergeGeometries(paving), pavingMaterial());
  ground.receiveShadow = true;
  group.add(ground);

  // low shrubs round the island and one small palm, as in IMG_4207
  const shrubMat = new THREE.MeshStandardMaterial({ color: 0x3d5a2e, roughness: 1 });
  const shrubs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.22;
    const r = ROTONDA.islandR - 1.1 - (i % 3) * 0.7;
    const g = new THREE.IcosahedronGeometry(0.55 + (i % 4) * 0.12, 1);
    g.scale(1, 0.62, 1);
    g.translate(ROTONDA.cx + Math.cos(a) * r, ROTONDA.y + 0.42, ROTONDA.cz + Math.sin(a) * r);
    shrubs.push(g);
  }
  const shrubMesh = new THREE.Mesh(mergeGeometries(shrubs.map((g) => g.toNonIndexed())), shrubMat);
  shrubMesh.castShadow = true;
  group.add(shrubMesh);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a6248, roughness: 1 });
  const palm = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 2.6, 7), trunkMat);
  trunk.position.set(ROTONDA.cx - 1.6, ROTONDA.y + 1.45, ROTONDA.cz + 1.2);
  trunk.rotation.z = 0.06;
  trunk.castShadow = true;
  palm.add(trunk);
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x47703a, roughness: 1, side: THREE.DoubleSide });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const frond = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.9, 4), frondMat);
    frond.position.set(ROTONDA.cx - 1.6 + Math.cos(a) * 0.8, ROTONDA.y + 2.95, ROTONDA.cz + 1.2 + Math.sin(a) * 0.8);
    frond.rotation.set(Math.sin(a) * 1.15, 0, -Math.cos(a) * 1.15);
    frond.castShadow = true;
    palm.add(frond);
  }
  group.add(palm);

  for (const s of ROTONDA_SIGNS) group.add(signMesh(s));
  group.add(ponteMesh());
  group.add(cancelloMesh());
  return group;
}

// ------------------------------------------------- bridge and cycle-path gate


/**
 * The bridge where Viale Osservatorio Astronomico crosses the mouth of the
 * channel (owner's StreetView screenshots 2026-12-14): asphalt with white
 * edge lines, stone sidewalks, metal railings both sides, big concrete
 * abutment blocks, stone retaining walls, and boats passing underneath
 * between the channel and the port. OSM way 136507037 (bridge=yes) runs
 * (3520,-154) to (3508,-165); the road continues south-west to the roundabout
 * and north-east towards the harbour, so the deck is built as one continuous
 * ramped strip: up from the roundabout arm, flat over the water with 1.55 m
 * of clearance underneath for small boats, and down the far approach. No
 * collider crosses the underpass: the railing segments hang with their bottom
 * at deck level, so a swimmer (or a boat) passes under the span.
 */
export const PONTE = {
  // deck axis, south-west (roundabout) to north-east (harbour)
  a: [3490.5, -180.4] as Pt,
  p1: [3502, -170] as Pt,     // start of the flat span over the water
  p2: [3526, -149] as Pt,     // end of the span
  b: [3538, -139] as Pt,
  width: 11,                  // 7 m road + two 2 m stone sidewalks
  deckY: 1.9,                 // flat span height over the water (y = 0)
  clearance: 1.55,            // underside of the span beams, boats pass under
  gateFrame: 8,               // canal frame where the cycle path starts, behind its gate
};

const ponteDir = ((): Pt => {
  const dx = PONTE.b[0] - PONTE.a[0], dz = PONTE.b[1] - PONTE.a[1], l = Math.hypot(dx, dz);
  return [dx / l, dz / l];
})();

const PONTE_SEGS: { from: Pt; to: Pt; ya: number; yb: number }[] = [
  { from: PONTE.a, to: PONTE.p1, ya: ROTONDA.y, yb: PONTE.deckY },
  { from: PONTE.p1, to: PONTE.p2, ya: PONTE.deckY, yb: PONTE.deckY },
  { from: PONTE.p2, to: PONTE.b, ya: PONTE.deckY, yb: 1.1 },
];

function ponteQuad(from: Pt, to: Pt, o0: number, o1: number): Pt[] {
  const n: Pt = [-ponteDir[1], ponteDir[0]];
  const p = (c: Pt, o: number): Pt => [c[0] + n[0] * o, c[1] + n[1] * o];
  return [p(from, o0), p(from, o1), p(to, o1), p(to, o0)];
}

/** drivable/walkable bridge deck: ramp up, flat span, ramp down; no ceiling over the boats */
export function ponteDecks(): Surface[] {
  return PONTE_SEGS.map((s) => ({
    ring: ponteQuad(s.from, s.to, -PONTE.width / 2, PONTE.width / 2),
    a: s.from, b: s.to, ya: s.ya, yb: s.yb, ceiling: false,
  }));
}

/** approach planes only: the span itself must not become ground over the water */
export function pontePlanes(): RampPlane[] {
  return [PONTE_SEGS[0], PONTE_SEGS[2]].map((s) => ({
    ring: ponteQuad(s.from, s.to, -PONTE.width / 2 - 0.6, PONTE.width / 2 + 0.6),
    a: s.from, b: s.to, ya: s.ya, yb: s.yb,
  }));
}

/** gate centre on the wooden fence line where the cycle path starts */
export function cancelloCentre(): Pt {
  return canalPoint(CANAL_FRAMES[PONTE.gateFrame], -7.2);
}

export function ponteColliders(): Segment[] {
  const out: Segment[] = [];
  // railings both sides: bottom at deck level, so the underpass stays open
  for (const s of PONTE_SEGS) for (const o of [-PONTE.width / 2 + 0.2, PONTE.width / 2 - 0.2]) {
    const [x0, z0] = ponteQuad(s.from, s.from, o, o)[0];
    const [x1, z1] = ponteQuad(s.to, s.to, o, o)[0];
    out.push({ x0, z0, x1, z1, top: Math.max(s.ya, s.yb) + 1.05, bottom: Math.min(s.ya, s.yb) - 0.3 });
  }
  // concrete abutment blocks at the four span corners
  for (const c of abutmentCentres()) {
    const hw = 1.7, hd = 1.3;
    const corners: Pt[] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]
      .map(([u, v]) => [c[0] + ponteDir[0] * u - ponteDir[1] * v, c[1] + ponteDir[1] * u + ponteDir[0] * v]);
    for (let i = 0; i < 4; i++) {
      const [x0, z0] = corners[i], [x1, z1] = corners[(i + 1) % 4];
      out.push({ x0, z0, x1, z1, top: 2.7 });
    }
  }
  // gate pillars only: the gate itself stands OPEN, nothing blocks the cycle path
  const f = CANAL_FRAMES[PONTE.gateFrame];
  for (const along of [-1.7, 1.7]) {
    const x = cancelloCentre()[0] + f.dx * along, z = cancelloCentre()[1] + f.dz * along;
    out.push({ x0: x - 0.25, z0: z, x1: x + 0.25, z1: z, top: 2.6 });
  }
  return out;
}

function abutmentCentres(): Pt[] {
  const out: Pt[] = [];
  for (const c of [PONTE.p1, PONTE.p2]) for (const o of [-PONTE.width / 2 - 1.4, PONTE.width / 2 + 1.4]) {
    out.push([c[0] - ponteDir[1] * o, c[1] + ponteDir[0] * o]);
  }
  return out;
}

/** flat quad with a height per corner (bridge deck strips on the ramps) */
function quadY(pts: [Pt, number][], k: number, color: [number, number, number]): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [];
  for (const [[x, z], y] of pts) {
    pos.push(x, y, z);
    uv.push(x, z);
    col.push(color[0], color[1], color[2], k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}

function boxAt(c: Pt, y0: number, y1: number, w: number, d: number, yaw: number,
               mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, y1 - y0, d), mat);
  m.position.set(c[0], (y0 + y1) / 2, c[1]);
  m.rotation.y = yaw;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function ponteMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ponte-canale';
  const paving: THREE.BufferGeometry[] = [];
  for (const s of PONTE_SEGS) {
    const strip = (o0: number, o1: number, k: number, color: [number, number, number], lift = 0.01) => {
      const q = ponteQuad(s.from, s.to, o0, o1);
      paving.push(quadY([[q[0], s.ya + lift], [q[1], s.ya + lift], [q[2], s.yb + lift], [q[3], s.yb + lift]], k, color));
    };
    strip(-3.5, 3.5, 0.59, [0.47, 0.47, 0.46]);                       // asphalt road
    strip(-3.45, -3.25, 0.55, [0.85, 0.85, 0.82], 0.03);              // white edge lines
    strip(3.25, 3.45, 0.55, [0.85, 0.85, 0.82], 0.03);
    strip(-PONTE.width / 2, -3.5, 66 / 255, [0.561, 0.545, 0.525]);   // stone sidewalks
    strip(3.5, PONTE.width / 2, 66 / 255, [0.561, 0.545, 0.525]);
  }
  const deck = new THREE.Mesh(mergeGeometries(paving), pavingMaterial());
  deck.receiveShadow = true;
  group.add(deck);

  const concrete = new THREE.MeshStandardMaterial({ color: 0x9a8f7d, roughness: 0.95 });
  const stone = new THREE.MeshStandardMaterial({ color: 0x8d8474, roughness: 1 });
  const yaw = -Math.atan2(ponteDir[1], ponteDir[0]);
  // span beams under the deck, underside at the boat clearance
  const mid: Pt = [(PONTE.p1[0] + PONTE.p2[0]) / 2, (PONTE.p1[1] + PONTE.p2[1]) / 2];
  const spanLen = Math.hypot(PONTE.p2[0] - PONTE.p1[0], PONTE.p2[1] - PONTE.p1[1]);
  group.add(boxAt(mid, PONTE.clearance, PONTE.deckY, spanLen, PONTE.width - 1.6, yaw, concrete));
  // big concrete abutment blocks, as in the photos
  for (const c of abutmentCentres()) group.add(boxAt(c, 0.4, 2.7, 3.4, 2.6, yaw, concrete));
  // stone retaining walls along the canal mouth under the span
  const canalYaw = -Math.atan2(-0.7, -0.71);
  group.add(boxAt([3505, -167], -0.5, 1.7, 17, 0.9, canalYaw, stone));
  group.add(boxAt([3523, -152], -0.5, 1.7, 17, 0.9, canalYaw, stone));

  // metal railings: posts and two rails, dark steel with rusty patches in the photos
  const railMat = new THREE.MeshStandardMaterial({ color: 0x4a4d4f, roughness: 0.55, metalness: 0.7 });
  const rails: THREE.BufferGeometry[] = [];
  const beam = (a: Pt, ya: number, b: Pt, yb: number, thick: number) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], yb - ya);
    const g = new THREE.BoxGeometry(len, thick, thick);
    const m = new THREE.Matrix4().makeRotationY(-Math.atan2(b[1] - a[1], b[0] - a[0]))
      .multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(yb - ya, Math.hypot(b[0] - a[0], b[1] - a[1]))))
      .setPosition((a[0] + b[0]) / 2, (ya + yb) / 2, (a[1] + b[1]) / 2);
    g.applyMatrix4(m);
    rails.push(g);
  };
  for (const s of PONTE_SEGS) for (const o of [-PONTE.width / 2 + 0.2, PONTE.width / 2 - 0.2]) {
    const a = ponteQuad(s.from, s.from, o, o)[0], b = ponteQuad(s.to, s.to, o, o)[0];
    beam(a, s.ya + 1.05, b, s.yb + 1.05, 0.07);
    beam(a, s.ya + 0.55, b, s.yb + 0.55, 0.05);
    const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.2));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
      const y = s.ya + (s.yb - s.ya) * t;
      beam([x, z], y, [x, z], y + 1.05, 0.06);
    }
  }
  const railMesh = new THREE.Mesh(mergeGeometries(rails.map((g) => g.toNonIndexed())), railMat);
  railMesh.castShadow = true;
  group.add(railMesh);
  return group;
}

/**
 * The gate at the start of the cycle path, standing OPEN as the owner asked:
 * two concrete pillars in the wooden fence line and the mesh leaves swung
 * back against the fence, so a walker or rider goes straight through onto
 * the red path along the far bank.
 */
export function cancelloMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'cancello-ciclabile';
  const f = CANAL_FRAMES[PONTE.gateFrame];
  const c = cancelloCentre();
  const concrete = new THREE.MeshStandardMaterial({ color: 0xa79c8a, roughness: 0.95 });
  const yaw = -Math.atan2(f.dz, f.dx);
  for (const along of [-1.7, 1.7]) {
    const p: Pt = [c[0] + f.dx * along, c[1] + f.dz * along];
    group.add(boxAt(p, 0.5, 2.6, 0.55, 0.55, yaw, concrete));
    group.add(boxAt(p, 2.6, 2.75, 0.75, 0.75, yaw, concrete));   // pillar cap
  }
  // mesh leaves, open flat back along the fence on both sides
  const meshTex = (() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const g = cv.getContext('2d')!;
    g.strokeStyle = 'rgba(90,95,98,1)';
    g.lineWidth = 3;
    for (let i = 0; i <= 128; i += 16) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke();
    }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 2);
    return t;
  })();
  const leafMat = new THREE.MeshStandardMaterial({
    map: meshTex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide,
    color: 0xb8bcbe, roughness: 0.6, metalness: 0.5,
  });
  for (const side of [-1, 1]) {
    const leaf = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 1.5), leafMat);
    // hinged on the pillar, swung open back along the fence line
    const hinge: Pt = [c[0] + f.dx * side * 1.7, c[1] + f.dz * side * 1.7];
    leaf.position.set(hinge[0] + f.dx * side * 0.8, 1.75, hinge[1] + f.dz * side * 0.8);
    leaf.rotation.y = yaw + Math.PI / 2;
    leaf.castShadow = true;
    group.add(leaf);
  }
  return group;
}
