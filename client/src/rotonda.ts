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
    ...pontePlanes(), ...slopePlanes()];
}

/** walkable/drivable decks: the ring (island cut out) and the arm aprons */
export function rotondaDecks(): Surface[] {
  return [
    { ring: rotondaRing(ROTONDA.outerR + 0.6), holes: [rotondaRing(ROTONDA.islandR + 0.3)], y: ROTONDA.y },
    ...ROTONDA_ARMS.map((a) => ({ ring: rotondaArmQuad(a), y: ROTONDA.y })),
    ...ponteDecks(),
    ...slopeDecks(),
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
  out.push(...passerellaColliders());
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
  group.add(slopeMesh());
  return group;
}

// ------------------------------------------------- bridge and cycle-path gate


/**
 * The bridge where Viale Osservatorio Astronomico crosses the mouth of the
 * channel (owner's StreetView screenshots 2026-12-14, issue #343): asphalt
 * with white edge lines, stone sidewalks, metal railings both sides, big
 * concrete abutment blocks, stone retaining walls, and boats passing
 * underneath between the channel and the port. OSM way 136507037
 * (bridge=yes) runs (3520,-154) to (3508,-165); the road centreline
 * (OpenStreetMap, ODbL) comes from the roundabout at (3490.5,-180.4), bends
 * at (3521.6,-151.3) towards the harbour and continues to (3542.3,-126).
 * The deck used to be one straight strip to (3538,-139), so it arrived
 * metres east of the road it should join, and its approach plane ended
 * where the terrain jumps from 1.12 to 1.82 in two metres: the kink and
 * the bump the owner reported. The deck is now a curve through the OSM
 * centreline nodes, sampled every ~2 m: up from the roundabout arm with a
 * smoothstep (no slope break at either end), flat over the water with
 * 1.55 m of clearance underneath for small boats, then a gentle smoothstep
 * down to a level stretch at 1.58 m that runs past the old bump and tapers
 * into the road height, so after the bridge the road is flat. Approach
 * planes follow the same curve and flatten the terrain under the deck
 * everywhere except the span itself. No collider crosses the underpass:
 * the railing segments hang with their bottom at deck level, so a swimmer
 * (or a boat) passes under the span.
 */
export const PONTE = {
  // deck axis, roundabout (north-west) to harbour (south-east), on the road
  a: [3490.5, -180.4] as Pt,
  p1: [3501.8, -169.9] as Pt,   // start of the flat span over the water
  p2: [3524.2, -148.1] as Pt,   // end of the span, just past the bend
  b: [3552.7, -113.3] as Pt,    // end of the level approach, back on the road
  width: 11,                  // 7 m road + two 2 m stone sidewalks
  deckY: 1.9,                 // flat span height over the water (y = 0)
  flatY: 1.58,                // level road height after the bridge
  clearance: 1.55,            // underside of the span beams, boats pass under
  gateFrame: 8,               // canal frame where the cycle path starts (the old gate stood here)
};

/** OSM centreline nodes the deck axis curves through (issue #343) */
const PONTE_AXIS_PTS: Pt[] = [
  PONTE.a, [3506.1, -165.9], [3521.6, -151.3], [3542.3, -126], PONTE.b,
];

/**
 * Where the bridge draws its own painted lines, following the deck profile:
 * the harbour arm apron and the whole curved deck. The pipeline's road lines
 * (roadmarks.ts) are draped on the old ground there, up to 0.67 m over the
 * deck before the bridge, so they are dropped inside this corridor and only
 * the deck's own stripes show, 2 cm over its asphalt. The same corridor is
 * excluded when the lines are generated (pipeline/build_roadways.py).
 */
export const PONTE_MARK_CORRIDOR: Pt[] = [
  [3468.2, -205.7], ...PONTE_AXIS_PTS,   // from just outside the ring, along the arm
];
export const PONTE_MARK_RADIUS = 4.2;    // covers centre line and edge lines at ±3.2 m
/** deck asphalt and its painted stripes: the stripes sit this far over the asphalt */
export const PONTE_ASPHALT_LIFT = 0.01;
export const PONTE_STRIPE_LIFT = 0.03;
/** painted lines as on the provincial roads (pipeline/build_roadways.py): 15 cm
 *  wide here so they read at a glance, edge lines 30 cm inside the asphalt,
 *  centre dashes 4.5 m every 12 m, the whole way: the approach arm from
 *  the ring, the span and the level road after it. They used to be paving strips in a greyish vertex
 *  colour with the centre line only after the span, so from the road they
 *  all but vanished against the pale sidewalks. */
export const PONTE_STRIPE_W = 0.15;
export const PONTE_EDGE_OFFSET = 3.2;
export const PONTE_DASH = 4.5;
export const PONTE_DASH_PERIOD = 12;
/**
 * The approach arm before the deck, from just outside the ring (the start of
 * the mark corridor) to the deck axis start: the corridor drops the pipeline
 * lines there too, so the bridge stripes must cover it as well, or the road
 * runs ~34 m with no centre or edge lines before the bridge (owner, looking
 * at the approach photo). Stations are negative arc lengths on the same axis,
 * so the dash phase continues into the bridge unchanged. The zebra crossing
 * on the arm interrupts the edge lines, as on a real road.
 */
export const PONTE_APPROACH_FROM =
  -Math.hypot(PONTE.a[0] - PONTE_MARK_CORRIDOR[0][0], PONTE.a[1] - PONTE_MARK_CORRIDOR[0][1]);
const PONTE_APPROACH_ZEBRA: [number, number] = [-30.6, -27.8];  // zebra(a, 16.5) on the arm

// arc-length stations of the height profile, metres along the curve
const PONTE_RISE = 16;        // smoothstep up from the roundabout deck
const PONTE_SPAN_END = 46;    // flat span ends, descent begins
const PONTE_FLAT_FROM = 70;   // level stretch after the bridge begins
const PONTE_FLAT_TO = 82;     // ... and tapers into the road after this
const PONTE_RAIL_TO = 70;     // railings run over the bridge and its descent

const smoothstep = (t: number): number => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};

/** deck height at arc length s: smoothstep ramps, flat span, flat road after */
export function ponteY(s: number): number {
  if (s < PONTE_RISE) return ROTONDA.y + (PONTE.deckY - ROTONDA.y) * smoothstep(s / PONTE_RISE);
  if (s < PONTE_SPAN_END) return PONTE.deckY;
  if (s < PONTE_FLAT_FROM)
    return PONTE.deckY + (PONTE.flatY - PONTE.deckY) *
      smoothstep((s - PONTE_SPAN_END) / (PONTE_FLAT_FROM - PONTE_SPAN_END));
  if (s < PONTE_FLAT_TO) return PONTE.flatY;
  return PONTE.flatY + (1.5 - PONTE.flatY) * smoothstep((s - PONTE_FLAT_TO) / 12);
}

export interface PonteSample { p: Pt; s: number; y: number; dir: Pt; n: Pt }

/**
 * The curved deck axis: a Catmull-Rom spline through the OSM centreline
 * nodes, resampled every ~2 m with arc length, height, tangent and normal.
 * Tangent direction changes a few degrees per sample, never a kink.
 */
export const PONTE_AXIS: PonteSample[] = (() => {
  const pts = PONTE_AXIS_PTS;
  const raw: Pt[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const n = Math.max(4, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 2));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const cr = (a: number, b: number, c: number, d: number): number =>
        0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      raw.push([cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  const out: PonteSample[] = [];
  let s = 0;
  for (let i = 0; i < raw.length; i++) {
    if (i > 0) s += Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]);
    const a = raw[Math.max(0, i - 1)], b = raw[Math.min(raw.length - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    const dir: Pt = [dx / l, dz / l];
    out.push({ p: raw[i], s, y: ponteY(s), dir, n: [-dir[1], dir[0]] });
  }
  return out;
})();

interface PonteSeg { from: PonteSample; to: PonteSample }
const PONTE_SEGS: PonteSeg[] = PONTE_AXIS.slice(0, -1)
  .map((from, i) => ({ from, to: PONTE_AXIS[i + 1] }));

/** quad of one curve segment between lateral offsets o0..o1, normals per end */
function ponteQuad(seg: PonteSeg, o0: number, o1: number): Pt[] {
  const p = (sm: PonteSample, o: number): Pt => [sm.p[0] + sm.n[0] * o, sm.p[1] + sm.n[1] * o];
  return [p(seg.from, o0), p(seg.from, o1), p(seg.to, o1), p(seg.to, o0)];
}

function pontePoint(sm: PonteSample, o: number): Pt {
  return [sm.p[0] + sm.n[0] * o, sm.p[1] + sm.n[1] * o];
}

/** sample nearest arc length s (abutments, span ends) */
function ponteAt(s: number): PonteSample {
  let best = PONTE_AXIS[0];
  for (const sm of PONTE_AXIS) if (Math.abs(sm.s - s) < Math.abs(best.s - s)) best = sm;
  return best;
}

/** drivable/walkable curved deck, one surface per ~2 m of curve */
export function ponteDecks(): Surface[] {
  return PONTE_SEGS.map((seg) => ({
    ring: ponteQuad(seg, -PONTE.width / 2, PONTE.width / 2),
    a: seg.from.p, b: seg.to.p, ya: seg.from.y, yb: seg.to.y, ceiling: false,
  }));
}

export interface PonteStripe {
  kind: 'edge' | 'centre';
  s0: number; s1: number;          // arc length along the deck axis
  o0: number; o1: number;          // lateral offsets from the axis
  ring: Pt[]; ys: number[];        // quad corners and their heights
}

/** axis sample interpolated at arc length s (position, normal, height) */
function ponteSampleAt(s: number): PonteSample {
  const axis = PONTE_AXIS;
  if (s < 0) {
    // the straight approach arm, corridor start to deck start, at quay height
    const [ax, az] = PONTE_MARK_CORRIDOR[0];
    const dx = PONTE.a[0] - ax, dz = PONTE.a[1] - az, l = Math.hypot(dx, dz) || 1;
    const dir: Pt = [dx / l, dz / l];
    const d = Math.max(0, l + s);
    return { p: [ax + dir[0] * d, az + dir[1] * d], s, y: ROTONDA.y, dir, n: [-dir[1], dir[0]] };
  }
  if (s === 0) return axis[0];
  for (let i = 1; i < axis.length; i++) {
    if (s > axis[i].s) continue;
    const a = axis[i - 1], b = axis[i], t = (s - a.s) / Math.max(1e-9, b.s - a.s);
    const dir: Pt = [a.dir[0] + (b.dir[0] - a.dir[0]) * t, a.dir[1] + (b.dir[1] - a.dir[1]) * t];
    const l = Math.hypot(dir[0], dir[1]) || 1;
    dir[0] /= l; dir[1] /= l;
    return {
      p: [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t],
      s, y: ponteY(s), dir, n: [-dir[1], dir[0]],
    };
  }
  return axis[axis.length - 1];
}

/**
 * The bridge's painted lines as quads on the deck profile, 2 cm over the
 * asphalt: continuous edge lines and a dashed centre line from the
 * roundabout arm, over the span, down the descent and along the level
 * stretch, joining the pipeline's lines where the corridor ends.
 */
export function ponteStripes(): PonteStripe[] {
  const out: PonteStripe[] = [];
  const total = PONTE_AXIS[PONTE_AXIS.length - 1].s;
  const quad = (kind: PonteStripe['kind'], s0: number, s1: number, o0: number, o1: number) => {
    const a = ponteSampleAt(s0), b = ponteSampleAt(s1);
    out.push({
      kind, s0, s1, o0, o1,
      ring: [pontePoint(a, o0), pontePoint(a, o1), pontePoint(b, o1), pontePoint(b, o0)],
      ys: [a.y + PONTE_STRIPE_LIFT, a.y + PONTE_STRIPE_LIFT,
           b.y + PONTE_STRIPE_LIFT, b.y + PONTE_STRIPE_LIFT],
    });
  };
  const hw = PONTE_STRIPE_W / 2;
  for (const seg of PONTE_SEGS)
    for (const o of [-PONTE_EDGE_OFFSET, PONTE_EDGE_OFFSET])
      quad('edge', seg.from.s, seg.to.s, o - hw, o + hw);
  // edge lines back along the approach arm to the ring, split at the zebra
  const [z0, z1] = PONTE_APPROACH_ZEBRA;
  for (const [a, b] of [[PONTE_APPROACH_FROM, z0], [z1, 0]] as [number, number][])
    for (let s = a; s < b; s += 2)
      for (const o of [-PONTE_EDGE_OFFSET, PONTE_EDGE_OFFSET])
        quad('edge', s, Math.min(b, s + 2), o - hw, o + hw);
  // centre dashes on the same phase before, on and after the bridge
  const firstDash = Math.floor(PONTE_APPROACH_FROM / PONTE_DASH_PERIOD) * PONTE_DASH_PERIOD;
  for (let d = firstDash; d < total; d += PONTE_DASH_PERIOD) {
    const end = Math.min(total, d + PONTE_DASH);
    for (let s = Math.max(d, PONTE_APPROACH_FROM); s < end; s += 2)
      quad('centre', s, Math.min(end, s + 2), -hw, hw);
  }
  return out;
}

/**
 * Approach planes along the curve, so the terrain under the deck takes the
 * deck profile (this is what removes the 1.12 -> 1.82 bump after the old
 * straight approach). The span itself gets no plane: it must not become
 * ground over the water.
 */
export function pontePlanes(): RampPlane[] {
  return PONTE_SEGS
    .filter((seg) => seg.to.s <= PONTE_RISE + 1 || seg.from.s >= PONTE_SPAN_END - 1)
    .map((seg) => ({
      ring: ponteQuad(seg, -PONTE.width / 2 - 0.6, PONTE.width / 2 + 0.6),
      a: seg.from.p, b: seg.to.p, ya: seg.from.y, yb: seg.to.y,
    }));
}

/** gate centre on the wooden fence line where the cycle path starts */
export function cancelloCentre(): Pt {
  return canalPoint(CANAL_FRAMES[PONTE.gateFrame], -7.2);
}

export function ponteColliders(): Segment[] {
  const out: Segment[] = [];
  // railings both sides along the curve, over the bridge and its descent:
  // bottom at deck level, so the underpass stays open for boats and swimmers
  for (const seg of PONTE_SEGS) {
    if (seg.from.s >= PONTE_RAIL_TO) continue;
    for (const o of [-PONTE.width / 2 + 0.2, PONTE.width / 2 - 0.2]) {
      if (o > 0 && seg.from.s >= SLOPE.open0 && seg.to.s <= SLOPE.open1) continue;   // graded slope entrance, SW sidewalk only
      const [x0, z0] = pontePoint(seg.from, o);
      const [x1, z1] = pontePoint(seg.to, o);
      out.push({
        x0, z0, x1, z1,
        top: Math.max(seg.from.y, seg.to.y) + 1.05,
        bottom: Math.min(seg.from.y, seg.to.y) - 0.3,
      });
    }
  }
  // concrete abutment blocks at the span corners, turned with the curve;
  // bottom at the blocks' own base, so a swimmer passes under the span
  for (const { c, dir } of abutments()) {
    const hw = 1.7, hd = 1.3;
    const corners: Pt[] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]
      .map(([u, v]) => [c[0] + dir[0] * u - dir[1] * v, c[1] + dir[1] * u + dir[0] * v]);
    for (let i = 0; i < 4; i++) {
      const [x0, z0] = corners[i], [x1, z1] = corners[(i + 1) % 4];
      out.push({ x0, z0, x1, z1, top: 2.7, bottom: 0.4 });
    }
  }
  return out;
}

/** abutment block centres at the span ends, with the curve tangent there */
function abutments(): { c: Pt; dir: Pt }[] {
  const out: { c: Pt; dir: Pt }[] = [];
  for (const sm of [ponteAt(PONTE_RISE), ponteAt(PONTE_SPAN_END)])
    for (const o of [-PONTE.width / 2 - 1.4, PONTE.width / 2 + 1.4]) {
      // two blocks are gone (owner 2026-12-18, photos: "un cubo, levalo"):
      // the north-east block at the start of the span, and the south-west
      // block at the end of the span -- the cube in his cycle-path photo,
      // beside the floating slab, where the passerella now descends.
      // Mesh and colliders both come from this list, so neither remains.
      if (sm.s < PONTE_SPAN_END && o < 0) continue;
      if (sm.s >= PONTE_SPAN_END && o > 0) continue;
      out.push({ c: pontePoint(sm, o), dir: sm.dir });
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
  for (const seg of PONTE_SEGS) {
    const strip = (o0: number, o1: number, k: number, color: [number, number, number], lift = PONTE_ASPHALT_LIFT) => {
      const q = ponteQuad(seg, o0, o1);
      paving.push(quadY([[q[0], seg.from.y + lift], [q[1], seg.from.y + lift],
                         [q[2], seg.to.y + lift], [q[3], seg.to.y + lift]], k, color));
    };
    strip(-3.5, 3.5, 0.59, [0.47, 0.47, 0.46]);                       // asphalt road
    strip(-PONTE.width / 2, -3.5, 66 / 255, [0.561, 0.545, 0.525]);   // stone sidewalks
    strip(3.5, PONTE.width / 2, 66 / 255, [0.561, 0.545, 0.525]);
  }
  const deck = new THREE.Mesh(mergeGeometries(paving), pavingMaterial());
  deck.receiveShadow = true;
  group.add(deck);

  // painted lines in the road marks' own white (roadmarks.ts), not paving
  // vertex colour: same look as the lines on the road either side
  const stripePos: number[] = [], stripeNor: number[] = [];
  for (const st of ponteStripes())
    for (const i of [0, 1, 2, 0, 2, 3]) {
      stripePos.push(st.ring[i][0], st.ys[i], st.ring[i][1]);
      stripeNor.push(0, 1, 0);
    }
  const stripeGeo = new THREE.BufferGeometry();
  stripeGeo.setAttribute('position', new THREE.Float32BufferAttribute(stripePos, 3));
  stripeGeo.setAttribute('normal', new THREE.Float32BufferAttribute(stripeNor, 3));
  const stripes = new THREE.Mesh(stripeGeo, new THREE.MeshStandardMaterial({
    color: 0xe9e8e2, roughness: 0.75, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  }));
  stripes.name = 'ponte-strisce';
  stripes.receiveShadow = true;
  group.add(stripes);

  const concrete = new THREE.MeshStandardMaterial({ color: 0x9a8f7d, roughness: 0.95 });
  const stone = new THREE.MeshStandardMaterial({ color: 0x8d8474, roughness: 1 });
  // span beams under the curved deck, underside at the boat clearance
  for (const seg of PONTE_SEGS) {
    if (seg.from.s < PONTE_RISE - 1 || seg.to.s > PONTE_SPAN_END + 1) continue;
    const mid: Pt = [(seg.from.p[0] + seg.to.p[0]) / 2, (seg.from.p[1] + seg.to.p[1]) / 2];
    const len = Math.hypot(seg.to.p[0] - seg.from.p[0], seg.to.p[1] - seg.from.p[1]) + 0.15;
    const yaw = -Math.atan2(seg.from.dir[1], seg.from.dir[0]);
    group.add(boxAt(mid, PONTE.clearance, PONTE.deckY, len, PONTE.width - 1.6, yaw, concrete));
  }
  // big concrete abutment blocks, as in the photos, turned with the curve
  for (const { c, dir } of abutments())
    group.add(boxAt(c, 0.4, 2.7, 3.4, 2.6, -Math.atan2(dir[1], dir[0]), concrete));
  // stone retaining walls along the canal mouth under the span
  const canalYaw = -Math.atan2(-0.7, -0.71);
  group.add(boxAt([3505, -167], -0.5, 1.7, 17, 0.9, canalYaw, stone));
  group.add(boxAt([3523, -152], -0.5, 1.7, 17, 0.9, canalYaw, stone));

  // stone wall under both edges of the approach deck, down to the bank: the
  // deck's stone sidewalk strip hung in the air over the verge there (owner
  // 2026-12-18, photo: "una texture galleggiante, levala"), with the concrete
  // cube beside it. The cube stays gone (see abutments) and the wall carries
  // the edge; the graded slope south of the bridge does not restore either.
  const wallGeos: THREE.BufferGeometry[] = [];
  for (const seg of PONTE_SEGS) {
    if (seg.from.s >= 22) continue;
    for (const o of [-PONTE.width / 2, PONTE.width / 2]) {
      const a = pontePoint(seg.from, o), b = pontePoint(seg.to, o);
      wallGeos.push(quadY([[a, seg.from.y - 0.02], [b, seg.to.y - 0.02], [b, 0.72], [a, 0.72]],
        0.55, [0.55, 0.52, 0.46]));
    }
  }
  const edgeWall = new THREE.Mesh(mergeGeometries(wallGeos), pavingMaterial());
  edgeWall.receiveShadow = true;
  group.add(edgeWall);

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
  for (const seg of PONTE_SEGS) {
    if (seg.from.s >= PONTE_RAIL_TO) continue;
    for (const o of [-PONTE.width / 2 + 0.2, PONTE.width / 2 - 0.2]) {
      if (o > 0 && seg.from.s >= SLOPE.open0 && seg.to.s <= SLOPE.open1) continue;   // graded slope entrance, SW sidewalk only
      const a = pontePoint(seg.from, o), b = pontePoint(seg.to, o);
      beam(a, seg.from.y + 1.05, b, seg.to.y + 1.05, 0.07);
      beam(a, seg.from.y + 0.55, b, seg.to.y + 0.55, 0.05);
      beam(a, seg.from.y, a, seg.from.y + 1.05, 0.06);   // post at each sample
    }
  }
  const railMesh = new THREE.Mesh(mergeGeometries(rails.map((g) => g.toNonIndexed())), railMat);
  railMesh.castShadow = true;
  group.add(railMesh);
  return group;
}

/**
 * The broad graded slope south of the bridge road down to the cycle path
 * (owner 2026-12-18, red-marked top-down photo: "qua dove è evidenziato di
 * rosso deve scendere lentamente in modo che dalla strada si possa arrivare
 * alla pista ciclabile").
 *
 * This is the red apron itself, not a narrow passerella elsewhere: a wide
 * stone-paved ground slope whose top edge is the south-west bridge sidewalk
 * (asphalt offsets -3.5..3.5, sidewalk 3.5..5.5, slope from 5.5 outwards, so
 * the carriageway and both car lanes stay completely clear), descending with
 * a smoothstep over about 20 m to the cycle-path/verge height. The centre is
 * flush with the deck at the top and flush with the cycle path at the foot;
 * the sides feather down to the existing apron, with a low stone fascia so
 * nothing floats. The only opening in the bridge railing is over the flat
 * centre of the slope. The wooden fence already has its mouth opening here
 * (canale-saline.ts fenceGap segments 1-3) and otherwise runs continuous to
 * both sides of the slope; the old gate pillars, the concrete cube and the
 * floating sidewalk texture stay removed. The slope is south-east of the
 * canal bend, so the water passage under the bridge stays open for swimmers.
 */
export const SLOPE = {
  s0: 40, s1: 66,          // arc-length extent along the bridge axis
  open0: 46, open1: 60,    // railing opening / flat centre, SW sidewalk
  bottomY: 0.9,            // cycle path / verge height (CANAL.bankY)
  ds: 2, dv: 0.1,          // grid steps along the bridge / down the slope
};
const SLOPE_BOTTOM: [Pt, Pt] = [
  canalPoint(CANAL_FRAMES[3], -13),   // west foot on the cycle-path verge at the bend
  [3520, -118.5],                     // east foot on the apron south of the road
];

export interface SlopePoint { p: Pt; y: number; s: number; v: number }

/** point of the graded slope: s along the bridge, v 0 at the sidewalk, 1 at the foot */
export function slopePointAt(s: number, v: number): SlopePoint {
  const top = pontePoint(ponteSampleAt(s), PONTE.width / 2);
  const u = (s - SLOPE.s0) / (SLOPE.s1 - SLOPE.s0);
  const bottom: Pt = [
    SLOPE_BOTTOM[0][0] + (SLOPE_BOTTOM[1][0] - SLOPE_BOTTOM[0][0]) * u,
    SLOPE_BOTTOM[0][1] + (SLOPE_BOTTOM[1][1] - SLOPE_BOTTOM[0][1]) * u,
  ];
  const lateral = smoothstep((s - SLOPE.s0) / (SLOPE.open0 - SLOPE.s0)) *
    smoothstep((SLOPE.s1 - s) / (SLOPE.s1 - SLOPE.open1));
  return {
    p: [top[0] + (bottom[0] - top[0]) * v, top[1] + (bottom[1] - top[1]) * v],
    y: SLOPE.bottomY + (ponteY(s) - SLOPE.bottomY) * (1 - smoothstep(v)) * lateral,
    s, v,
  };
}

/** centre pedestrian route, sidewalk to cycle path, for tests and checks */
export const SLOPE_ROUTE: SlopePoint[] =
  Array.from({ length: 11 }, (_, i) => slopePointAt(53, i / 10));

interface SlopeCell { ring: Pt[]; a: Pt; b: Pt; ya: number; yb: number }
function slopeCells(): SlopeCell[] {
  const out: SlopeCell[] = [];
  // cells run a little past the foot (v > 1, flat at the verge height): the
  // grass apron there is walkable ground at the same height as the mesh
  for (let s = SLOPE.s0; s < SLOPE.s1; s += SLOPE.ds)
    for (let v = 0; v < 1.16; v += SLOPE.dv) {
      const q = [slopePointAt(s, v), slopePointAt(s, v + SLOPE.dv),
                 slopePointAt(s + SLOPE.ds, v + SLOPE.dv), slopePointAt(s + SLOPE.ds, v)];
      out.push({
        ring: q.map((x) => x.p),
        a: [(q[0].p[0] + q[3].p[0]) / 2, (q[0].p[1] + q[3].p[1]) / 2],
        b: [(q[1].p[0] + q[2].p[0]) / 2, (q[1].p[1] + q[2].p[1]) / 2],
        ya: (q[0].y + q[3].y) / 2, yb: (q[1].y + q[2].y) / 2,
      });
    }
  return out;
}

/** the slope as walkable ground, flush at the sidewalk and at the cycle path */
export function slopeDecks(): Surface[] {
  return slopeCells().map((c) => ({ ...c, ceiling: false }));
}

/** ground planes: the terrain under the slope takes the slope height */
export function slopePlanes(): RampPlane[] {
  return slopeCells().map((c) => ({ ring: c.ring, a: c.a, b: c.b, ya: c.ya, yb: c.yb }));
}

/**
 * Outline of the graded bank for the paving cuts (cuts.ts): the old-town
 * hero paving (centro_storico_sud) lays sanpietrini over this whole apron —
 * the DBGT road area south of the bridge — draped on the raised terrain, so
 * it poked through the grass bank on both sides of the passerella (owner
 * photo 2026-12-19: "Leva la texture dei sanpietrini"). Inside this ring the
 * hero paving and the terrain are not drawn and the grass bank below is the
 * ground. The top edge is the sidewalk's outer edge exactly, so the bridge
 * deck, its sidewalk and the carriageway are never cut; the other sides
 * reach a little past the bank so no sanpietrini fringe survives at its foot.
 */
export function slopePavingCut(): Pt[] {
  const ring: Pt[] = [];
  for (let s = SLOPE.s0; s <= SLOPE.s1; s += SLOPE.ds) ring.push(slopePointAt(s, 0).p);
  for (const v of [0.25, 0.5, 0.75, 1.16]) ring.push(slopePointAt(SLOPE.s1 + 0.2, v).p);
  for (let s = SLOPE.s1 - SLOPE.ds; s >= SLOPE.s0 + SLOPE.ds; s -= SLOPE.ds)
    ring.push(slopePointAt(s, 1.16).p);
  for (const v of [0.75, 0.5, 0.25]) ring.push(slopePointAt(SLOPE.s0 - 0.2, v).p);
  return ring;
}

export function slopeMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'discesa-ciclabile';
  const paving: THREE.BufferGeometry[] = [];
  // grass bank, not a stone slab: the owner rejected the broad paved
  // surface as the old floating texture still there (2026-12-18), and the
  // sanpietrini the old-town hero lays over the apron (2026-12-19, cut by
  // slopePavingCut above). The graded ground descends gently and the
  // passerella on it is the way down. Its own plain vertex-colour material,
  // not pavingMaterial: the paving shader discards fragments inside the
  // cut, which would cut the bank itself. Colours are the paving grass
  // (.45/.47/.32) and fascia (.55/.52/.46) after that shader's pow(2.2),
  // so the bank matches the grass verge beside the cycle path.
  const grass: [number, number, number] = [0.172, 0.190, 0.081];
  const fascia: [number, number, number] = [0.268, 0.237, 0.181];
  // the mesh runs a little past the foot (v > 1, flat at the verge height)
  // so the grass apron covers the whole paving cut, no terrain hole at its edge
  for (let s = SLOPE.s0; s < SLOPE.s1; s += SLOPE.ds)
    for (let v = 0; v < 1.16; v += SLOPE.dv) {
      const q = [slopePointAt(s, v), slopePointAt(s, v + SLOPE.dv),
                 slopePointAt(s + SLOPE.ds, v + SLOPE.dv), slopePointAt(s + SLOPE.ds, v)];
      // a little per-cell variation, so the bank reads as grass, not a flat sheet
      const t = 0.88 + 0.24 * (Math.sin(s * 12.9898 + v * 78.233) * 43758.5453 % 1 + 1) % 1;
      paving.push(quadY(q.map((x) => [x.p, x.y] as [Pt, number]), 0.31,
        [grass[0] * t, grass[1] * t, grass[2] * t]));
    }
  // low stone fascia round the sides and under the top edge: graded ground
  // with a body, feathered to the apron, never a floating slab
  for (const s of [SLOPE.s0, SLOPE.s1])
    for (let v = 0; v < 1; v += SLOPE.dv) {
      const a = slopePointAt(s, v), b = slopePointAt(s, v + SLOPE.dv);
      paving.push(quadY([[a.p, a.y], [b.p, b.y], [b.p, 0.72], [a.p, 0.72]], 0.55, fascia));
    }
  for (let s = SLOPE.s0; s < SLOPE.s1; s += SLOPE.ds) {
    const a = slopePointAt(s, 0), b = slopePointAt(s + SLOPE.ds, 0);
    paving.push(quadY([[a.p, a.y], [b.p, b.y], [b.p, 0.72], [a.p, 0.72]], 0.55, fascia));
  }
  const bank = mergeGeometries(paving);
  // quadY stores the paving pattern in colour alpha; a plain material wants rgb only
  const col4 = bank.getAttribute('color'), col3: number[] = [];
  for (let i = 0; i < col4.count; i++) col3.push(col4.getX(i), col4.getY(i), col4.getZ(i));
  bank.setAttribute('color', new THREE.Float32BufferAttribute(col3, 3));
  const mesh = new THREE.Mesh(bank, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.95, side: THREE.DoubleSide,
  }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  group.add(passerellaMesh());
  return group;
}

/**
 * The passerella itself: a clearly delimited wooden walkway, 3 m wide,
 * laid on the graded bank in the middle of the red-marked area, from the
 * opening in the bridge railing (south-west sidewalk, s = 47.5, west of
 * the white building south of the road) gently down
 * to the cycle path. Dark steel railings both sides, posts and stringers
 * down to the bank so nothing floats; the carriageway is untouched and
 * both car lanes stay clear. Deck a few centimetres over the bank, flush
 * enough at both ends that there is no step on or off.
 */
export const PASSERELLA = { s0: 45.8, s1: 49.2, lift: 0.12 };

export function passerellaColliders(): Segment[] {
  const out: Segment[] = [];
  for (const s of [PASSERELLA.s0, PASSERELLA.s1])
    for (let v = 0; v < 1; v += 0.1) {
      const a = slopePointAt(s, v), b = slopePointAt(s, v + 0.1);
      out.push({
        x0: a.p[0], z0: a.p[1], x1: b.p[0], z1: b.p[1],
        top: Math.max(a.y, b.y) + PASSERELLA.lift + 1.0,
        bottom: Math.min(a.y, b.y) - 0.2,
      });
    }
  return out;
}

function passerellaMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'passerella-ciclabile';
  const wood = new THREE.MeshStandardMaterial({ color: 0x9a6a34, roughness: 0.9, side: THREE.DoubleSide });
  const woodDark = new THREE.MeshStandardMaterial({ color: 0x6e4c2a, roughness: 0.95 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x3f4245, roughness: 0.55, metalness: 0.7 });
  // plank deck: transverse boards following the gentle profile
  const planks: THREE.BufferGeometry[] = [];
  for (let v = 0; v < 1; v += 0.025) {
    const q = [slopePointAt(PASSERELLA.s0, v), slopePointAt(PASSERELLA.s1, v),
               slopePointAt(PASSERELLA.s1, v + 0.022), slopePointAt(PASSERELLA.s0, v + 0.022)];
    const pos: number[] = [], nor: number[] = [];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(q[i].p[0], q[i].y + PASSERELLA.lift, q[i].p[1]);
      nor.push(0, 1, 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    planks.push(g);
  }
  const deck = new THREE.Mesh(mergeGeometries(planks), wood);
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);
  // stringers and support posts down to the bank, railings both sides
  const beams: THREE.BufferGeometry[] = [];
  const beam = (a: Pt, ya: number, b: Pt, yb: number, thick: number) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], yb - ya);
    const g = new THREE.BoxGeometry(len, thick, thick);
    const m = new THREE.Matrix4().makeRotationY(-Math.atan2(b[1] - a[1], b[0] - a[0]))
      .multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(yb - ya, Math.hypot(b[0] - a[0], b[1] - a[1]))))
      .setPosition((a[0] + b[0]) / 2, (ya + yb) / 2, (a[1] + b[1]) / 2);
    g.applyMatrix4(m);
    beams.push(g);
  };
  for (const s of [PASSERELLA.s0, PASSERELLA.s1]) {
    for (let v = 0; v < 1; v += 0.1) {
      const a = slopePointAt(s, v), b = slopePointAt(s, v + 0.1);
      beam(a.p, a.y + PASSERELLA.lift + 1.0, b.p, b.y + PASSERELLA.lift + 1.0, 0.07);
      beam(a.p, a.y + PASSERELLA.lift + 0.55, b.p, b.y + PASSERELLA.lift + 0.55, 0.05);
      beam(a.p, a.y - 0.25, a.p, a.y + PASSERELLA.lift + 1.0, 0.08);   // post into the bank
    }
    const foot = slopePointAt(s, 1);
    beam(foot.p, foot.y - 0.25, foot.p, foot.y + PASSERELLA.lift + 1.0, 0.08);
  }
  const rails = new THREE.Mesh(mergeGeometries(beams.map((g) => g.toNonIndexed())), steel);
  rails.castShadow = true;
  group.add(rails);
  // dark edge boards along both sides of the deck, so the walkway reads
  // as one built piece from above and from the cycle path
  const edges: THREE.BufferGeometry[] = [];
  for (const s of [PASSERELLA.s0, PASSERELLA.s1])
    for (let v = 0; v < 1; v += 0.1) {
      const a = slopePointAt(s, v), b = slopePointAt(s, v + 0.1);
      const g = new THREE.BoxGeometry(
        Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1], b.y - a.y), 0.16, 0.06);
      const m = new THREE.Matrix4().makeRotationY(-Math.atan2(b.p[1] - a.p[1], b.p[0] - a.p[0]))
        .multiply(new THREE.Matrix4().makeRotationZ(
          Math.atan2(b.y - a.y, Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]))))
        .setPosition((a.p[0] + b.p[0]) / 2, (a.y + b.y) / 2 + PASSERELLA.lift - 0.04,
                     (a.p[1] + b.p[1]) / 2);
      g.applyMatrix4(m);
      edges.push(g);
    }
  const edgeMesh = new THREE.Mesh(mergeGeometries(edges.map((g) => g.toNonIndexed())), woodDark);
  edgeMesh.castShadow = true;
  group.add(edgeMesh);
  return group;
}
