import { propCull } from './instances';
import { nodeMaterial } from './backend';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gltfLoader } from './gltf';
import { BASE, fetchJSON, worldUrl } from './world';
import { napoleoneRoadLamp } from './edits';
import { hideTriangles, inHideRing, type HideRing } from './buildings';
import { patches, patternSurface } from './car/surface';
import { releaseGeometry } from './release';
import { StreamQueue, streamScore } from './stream';
import { chain, chamaeropsClump, ficusMicrocarpa, washingtonia, flowerBed, libraryAsset, libraryInstance, pavingMaterial, phoenixPalm } from './props';

export interface HeroTree { x: number; z: number; y: number; r: number; h: number; bench?: number; crown?: number; dy?: number }
export interface HeroProp {
  asset?: string; kind?: string; x: number; z: number; y: number; yaw?: number; chain_to_next?: boolean;
  rx?: number; rz?: number; seat_from?: number; seat_to?: number;
  // cables (kind 'cable'): far end, height above the ground at both ends, sag at mid-span, lamps at these fractions
  x2?: number; z2?: number; y2?: number; h?: number; sag?: number; lamps?: number[];
  // walls (kind 'wall'): [x, z, bottom y, top y] along the wall, style porphyry (road side) or granite (quay face)
  pts?: [number, number, number, number][]; style?: string;
}
export interface Raise { ring: [number, number][]; a: [number, number]; b: [number, number]; h: number; floor?: number; lift?: number; planes?: RampPlane[] }
/** a ramp: tilted plane over ring, height ya at a to yb at b */
export interface RampPlane { ring: [number, number][]; a: [number, number]; b: [number, number]; ya: number; yb: number; cut?: boolean; lift?: number;
  /** quay edges [x0, z0, x1, z1] over deep water: the terrain within 2.5 m of them is sunk below the sea, so the slope
   * between the pier's top and the sea floor stays under water and under the paving (Molo Tagliafico) */
  quay?: [number, number, number, number][];
  /** metres round the ring over which the ground outside meets the plane's edge instead of a step
   * (pipeline/build_hero.py skirt_heights draws the paving the same way) */
  skirt?: number }

export interface Hero {
  id: string; name: string; x: number; z: number; exclude: number; excl?: [number, number, number][]; glb: string | null; trees: (HeroTree & { species?: string })[];
  lanterns?: { x: number; z: number; y: number; yaw: number }[]; benches?: boolean; ground?: string | null; props?: HeroProp[];
  /** raised platforms (lungomare): outline, ramp from a (0) to b (h) */
  raises?: Raise[];
  /** ramps and the flat road at the foot of walls: the ground there is this plane */
  planes?: RampPlane[];
  /** where the flat DBGT quay deck is hidden under the paving */
  deck_cut?: [number, number][][];
}
export interface Exclusion { x: number; z: number; r: number }

/** Whether a wall lantern of a hero area hangs on a wall a model has replaced: the wall is a little behind the lamp,
 * against the direction it faces ((-sin yaw, -cos yaw)), and a model's hide rings cover the old building there. The
 * areas' lanterns are baked in the world release, on the generated walls of that day: Piazza della Repubblica 20
 * (2026-12-16) had two on the old front, where the model draws the shop's own lamps. */
export function lanternOnHiddenWall(l: { x: number; z: number; yaw: number }, boxes: HideRing[], back = 0.3): boolean {
  if (!boxes.length) return false;
  const x = l.x + back * Math.sin(l.yaw), z = l.z + back * Math.cos(l.yaw);
  return boxes.some((r) => inHideRing(x, z, r));
}

/** Deterministic random numbers. */
function rng(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

let leafTexture: THREE.Texture | undefined;
/** Rosettes of large, glossy Ficus elastica leaves (some young ones yellow-bronze), drawn once. */
/** Leaf clusters of the ficus of Piazza della Repubblica: the owner's photo IMG_4163, sky keyed out. */
export function ficusLeaves(): THREE.Texture {
  if (leafTexture) return leafTexture;
  leafTexture = new THREE.TextureLoader().load(worldUrl(`${import.meta.env.BASE_URL}textures/ficus_foglie.png`));
  leafTexture.colorSpace = THREE.SRGBColorSpace;
  leafTexture.anisotropy = 8;
  return leafTexture;
}

const toNonIndexed = (gs: THREE.BufferGeometry[]) =>
  mergeGeometries(gs.map((g) => { if (g.getAttribute('uv')) g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; }));

const barkCache = new Map<number, THREE.Material>();
function barkMaterial(color: number): THREE.Material {
  const cached = barkCache.get(color);
  if (cached) return cached;
  const bark = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
  const node = nodeMaterial('bark', { base: bark });
  if (node) { barkCache.set(color, node); return node; }
  bark.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vBP;
float bh(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float streak = sin(atan(vBP.z, vBP.x) * 23.0 + vBP.y * 1.3) * 0.5 + 0.5;
diffuseColor.rgb *= 0.82 + 0.16 * streak + 0.08 * bh(floor(vBP * 7.0));`);
  };
  barkCache.set(color, bark);
  return bark;
}

let ficusLeafMat: THREE.MeshStandardMaterial | undefined;

/**
 * Ficus elastica as in the piazza: several stems fused at a flared base, dozens of aerial roots
 * hanging from the low branches, long sinuous limbs spreading almost horizontally, and a broad
 * dome of large glossy leaves whose lowest edge hangs around 3 m.
 */
export function detailedTree(t: HeroTree, seed: number): THREE.Group {
  const r = rng(seed);
  const group = new THREE.Group();
  const k = t.h / 11.5;
  const wood: THREE.BufferGeometry[] = [];
  // flared fused base
  const base = new THREE.CylinderGeometry(0.75 * k, 1.25 * k, 1.1, 24, 4);
  base.translate(0, 0.45, 0);
  const pb = base.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pb.count; i++) {
    const x = pb.getX(i), y = pb.getY(i), z = pb.getZ(i), a = Math.atan2(z, x);
    const f = 1 + 0.18 * Math.sin(6 * a + 0.7) * (1 - (y + 0.1) / 1.1);
    pb.setXYZ(i, x * f, y, z * f);
  }
  wood.push(base);
  // stems
  const stemTops: THREE.Vector3[] = [];
  const stems = 5;
  for (let i = 0; i < stems; i++) {
    const a = (i / stems) * Math.PI * 2 + r() * 0.6;
    const b0 = new THREE.Vector3(Math.cos(a) * 0.4 * k, 0.2, Math.sin(a) * 0.4 * k);
    const top = new THREE.Vector3(Math.cos(a) * (0.9 + r() * 0.6) * k, (2.7 + r() * 0.6) * k, Math.sin(a) * (0.9 + r() * 0.6) * k);
    stemTops.push(top);
    const mid = b0.clone().lerp(top, 0.5).add(new THREE.Vector3((r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3));
    wood.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([b0, mid, top]), 8, (0.26 + r() * 0.1) * k, 9, false));
  }
  // limbs spreading low and wide, then branches towards the crown edge
  const crownBottom = t.crown ?? 3.1 * k;
  const tips: THREE.Vector3[] = [];
  const rootStarts: THREE.Vector3[] = [];
  for (let i = 0; i < 10; i++) {
    const from = stemTops[i % stems];
    const a = Math.atan2(from.z, from.x) + (r() - 0.5) * 1.2;
    const reach = t.r * (0.55 + r() * 0.3);
    const p1 = from.clone().add(new THREE.Vector3(Math.cos(a) * reach * 0.35, 0.8 + r() * 0.8, Math.sin(a) * reach * 0.35));
    const p2 = new THREE.Vector3(Math.cos(a) * reach, crownBottom + 1.4 + r() * (t.h - crownBottom) * 0.35, Math.sin(a) * reach);
    wood.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([from, p1, p2]), 12, 0.15 * k, 7, false));
    rootStarts.push(from.clone().lerp(p1, 0.5), p1.clone());
    for (let j = 0; j < 3; j++) {
      const b = a + (r() - 0.5) * 1.4;
      const tip = p2.clone().add(new THREE.Vector3(Math.cos(b) * t.r * 0.3 * r(), (t.h - p2.y) * (0.3 + r() * 0.5), Math.sin(b) * t.r * 0.3 * r()));
      tips.push(tip);
      wood.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([p2, p2.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, 0.5, 0)), tip]), 6, 0.06 * k, 5, false));
    }
  }
  const woodMesh = new THREE.Mesh(toNonIndexed(wood), barkMaterial(0x8a7d6c));
  woodMesh.geometry.computeVertexNormals();
  // aerial roots: thin cords from the low limbs to the ground, thicker ones close to the trunk
  const roots: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 46; i++) {
    const s0 = rootStarts[Math.floor(r() * rootStarts.length)];
    const near = Math.hypot(s0.x, s0.z) < 1.6 * k;
    const top = s0.clone().add(new THREE.Vector3((r() - 0.5) * 0.4, -0.1, (r() - 0.5) * 0.4));
    if (top.y < 1.5) continue;
    const thick = near ? 0.05 + r() * 0.07 : 0.015 + r() * 0.03;
    const len = top.y - (near || r() < 0.4 ? 0 : 0.6 + r() * 1.5);  // some do not reach the ground yet
    const g = new THREE.CylinderGeometry(thick * 0.7, thick, len, 5, 3);
    g.translate(top.x, top.y - len / 2, top.z);
    roots.push(g);
  }
  const rootMesh = new THREE.Mesh(toNonIndexed(roots), barkMaterial(0x7a6550));
  rootMesh.geometry.computeVertexNormals();
  for (const m of [woodMesh, rootMesh]) { m.castShadow = m.receiveShadow = true; group.add(m); }

  // crown: leaf rosette cards on a broad dome, clustered at the branch tips
  const centre = new THREE.Vector3(0, crownBottom + 0.5, 0);
  const H = t.h - centre.y;
  const cards = 1500;
  const pos = new Float32Array(cards * 12), nrm = new Float32Array(cards * 12), uv = new Float32Array(cards * 8), col = new Float32Array(cards * 12);
  const idx: number[] = [];
  const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), o = new THREE.Vector3(), nn = new THREE.Vector3();
  const size = 2.2 * Math.max(k, 0.85);   // one card = a cluster of real leaves (photo)
  for (let i = 0; i < cards; i++) {
    if (i % 3 === 0) {
      const tip = tips[Math.floor(r() * tips.length)];
      o.set((r() - 0.5) * 2.8, (r() - 0.45) * 1.8, (r() - 0.5) * 2.8).add(tip);
    } else {
      const th = r() * Math.PI * 2;
      const el = Math.asin(r() * 1.05 - 0.05);           // mostly upper dome, a little below the rim
      const rad = 0.72 + 0.28 * Math.pow(r(), 0.5);
      o.set(Math.cos(th) * Math.cos(el) * t.r * rad, Math.sin(el) * H * rad, Math.sin(th) * Math.cos(el) * t.r * rad).add(centre);
    }
    if (o.y < crownBottom - 0.4) o.y = crownBottom - 0.4 + r() * 0.4;
    nn.copy(o).sub(centre).normalize();
    e.set((r() - 0.5) * 2.2, r() * Math.PI * 2, (r() - 0.5) * 2.2);
    q.setFromEuler(e);
    const depth = Math.min(1, o.distanceTo(centre) / t.r);
    const shade = 0.68 + 0.42 * depth;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    corners.forEach(([cx, cy], j) => {
      v.set(cx * size * 0.5, cy * size * 0.5, 0).applyQuaternion(q).add(o);
      pos.set([v.x, v.y, v.z], (i * 4 + j) * 3);
      nrm.set([nn.x, nn.y + 0.35, nn.z], (i * 4 + j) * 3);
      uv.set([(cx + 1) / 2, (cy + 1) / 2], (i * 4 + j) * 2);
      col.set([shade, shade, shade], (i * 4 + j) * 3);
    });
    const b = i * 4;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const leafGeo = new THREE.BufferGeometry();
  leafGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  leafGeo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  leafGeo.normalizeNormals();
  leafGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  leafGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  leafGeo.setIndex(idx);
  ficusLeafMat ??= new THREE.MeshStandardMaterial({ map: ficusLeaves(), alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true,
    roughness: 0.42, metalness: 0.05 });
  const leafMat = ficusLeafMat;
  const leafMesh = new THREE.Mesh(leafGeo, leafMat);
  leafMesh.castShadow = leafMesh.receiveShadow = true;
  group.add(leafMesh);
  group.position.set(t.x, t.y - 0.05, t.z);
  return group;
}

let wallTex: THREE.CanvasTexture | undefined, graniteTex: THREE.CanvasTexture | undefined;
/** pink-grey porphyry slabs in courses (lungomare wall, IMG_4158): long low slabs, thin joints. 2 m x 1 m of texture */
function porphyryCourses(): THREE.CanvasTexture {
  if (wallTex) return wallTex;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d')!; const r = rng(77);
  g.fillStyle = 'rgb(130,108,102)'; g.fillRect(0, 0, 1024, 512);                // joints
  for (let row = 0; row < 5; row++) {                                            // 0.2 m courses
    let x = -r() * 300;
    while (x < 1024) {
      const w = 300 + r() * 260, k = 0.93 + r() * 0.12, t = r();              // 0.6-1.1 m long, close tones
      const base = t < 0.6 ? [176, 142, 132] : t < 0.85 ? [168, 138, 132] : [184, 152, 140];
      g.fillStyle = `rgb(${base.map((v) => Math.round(v * k)).join(',')})`;
      g.fillRect(x + 2, row * 102.4 + 2, w - 4, 98.4);
      for (let i = 0; i < 60; i++) {                                             // grain
        g.fillStyle = `rgba(${r() < 0.5 ? '90,70,66' : '230,205,195'},${0.12 + r() * 0.15})`;
        g.fillRect(x + 2 + r() * (w - 6), row * 102.4 + 2 + r() * 96, 2 + r() * 5, 1 + r() * 3);
      }
      x += w;
    }
  }
  wallTex = new THREE.CanvasTexture(c);
  wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
  wallTex.colorSpace = THREE.SRGBColorSpace;
  wallTex.anisotropy = 8;
  return wallTex;
}
/** light grey granite, black and white speckles (wall caps, quay face). 0.5 m of texture */
function graniteSpeckle(): THREE.CanvasTexture {
  if (graniteTex) return graniteTex;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!; const r = rng(31);
  g.fillStyle = 'rgb(186,183,176)'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) {
    const t = r();
    g.fillStyle = t < 0.35 ? 'rgba(60,60,62,0.75)' : t < 0.6 ? 'rgba(235,233,228,0.8)' : 'rgba(150,140,132,0.6)';
    g.fillRect(r() * 256, r() * 256, 1 + r() * 2, 1 + r() * 2);
  }
  graniteTex = new THREE.CanvasTexture(c);
  graniteTex.wrapS = graniteTex.wrapT = THREE.RepeatWrapping;
  graniteTex.colorSpace = THREE.SRGBColorSpace;
  graniteTex.anisotropy = 8;
  return graniteTex;
}

/** a wall along a polyline: front face from bottom to top (both sides), and a granite cap on the porphyry ones */
function retainingWall(pts: [number, number, number, number][], style: string): THREE.Group {
  const g = new THREE.Group();
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let along = 0;
  pts.forEach(([x, z, b, t], i) => {
    if (i) along += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
    pos.push(x, b, z, x, t, z);
    uv.push(along / (style === 'porphyry' ? 2 : 0.5), b / (style === 'porphyry' ? 1 : 0.5), along / (style === 'porphyry' ? 2 : 0.5), t / (style === 'porphyry' ? 1 : 0.5));
    if (i) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const mat = style === 'porphyry'
    ? new THREE.MeshStandardMaterial({ map: porphyryCourses(), roughness: 0.85, side: THREE.DoubleSide })
    : new THREE.MeshStandardMaterial({ map: graniteSpeckle(), roughness: 0.85, side: THREE.DoubleSide });
  const face = new THREE.Mesh(geo, mat);
  face.castShadow = face.receiveShadow = true;
  g.add(face);
  if (style === 'porphyry') {                         // granite cap 0.3 m wide, 6 cm thick, on top
    const caps: THREE.BufferGeometry[] = [];
    for (let i = 1; i < pts.length; i++) {
      const [x0, z0, , t0] = pts[i - 1], [x1, z1, , t1] = pts[i];
      const L = Math.hypot(x1 - x0, z1 - z0);
      if (L < 0.01) continue;
      const box = new THREE.BoxGeometry(L + 0.02, 0.06, 0.32);
      box.rotateZ(Math.atan2(t1 - t0, L));
      box.rotateY(-Math.atan2(z1 - z0, x1 - x0));
      box.translate((x0 + x1) / 2, (t0 + t1) / 2 + 0.03, (z0 + z1) / 2);
      caps.push(box.toNonIndexed());
    }
    // speckled granite: UVs from the world position (any non-degenerate plane mapping does for a speckle)
    for (const c of caps) {
      const pos = c.getAttribute('position'), uvs = c.getAttribute('uv');
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        uvs.setXY(i, (x + z) / 0.5, (y + 0.5 * (x - z)) / 0.5);
      }
    }
    const cap = new THREE.Mesh(mergeGeometries(caps), new THREE.MeshStandardMaterial({ map: graniteSpeckle(), roughness: 0.7 }));
    cap.castShadow = cap.receiveShadow = true;
    g.add(cap);
  }
  return g;
}

/** Cable strung across the street, dark, thin. */
function cable(pts: THREE.Vector3[]): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.008, 4, false),
    new THREE.MeshStandardMaterial({ color: 0x1c1d1e, roughness: 0.7 }));
  m.castShadow = false;
  return m;
}

/** Round bench around the trees of Piazza della Repubblica (photos 4091, 4097-4101 and a contributor's own
 * video of the piazza, December 2026): one continuous ring of thin emerald-green painted steel slats, people
 * sit facing out. The seat is eleven narrow flat bars and the back eight, plus a heavier top rail and front
 * rail, all following the curve as continuous bands (not per-segment boxes); flat uprights cross the back
 * about every metre and shaped legs with a diagonal brace and a foot pad carry the seat about every two
 * metres. Behind it a raised round bed with a concrete curb and ground cover. */
export function ringBench(radius = 3.3): THREE.Group {
  const g = new THREE.Group();
  const SEG = 44;                                   // around the ring; smooth normals hide the facets
  const pos: number[] = [], nrm: number[] = [], col: number[] = [], idx: number[] = [];
  const base = new THREE.Color(0x0cab68);           // emerald paint, bright in the sun in the video
  const paint = (shade: number) => [base.r * shade, base.g * shade, base.b * shade];
  let bandNo = 0;
  /** One continuous curved flat bar: a rectangular profile (radial width x height, turned by `tilt` in the
   * radial-vertical plane) swept round the ring, with a smooth normal along the curve on every face. */
  const band = (rr: number, y: number, width: number, height: number, tilt: number, shade = 1) => {
    const wobble = 0.96 + 0.07 * ((Math.sin(bandNo * 127.1) * 43758.5453) % 1 + 1) % 1;  // paint varies bar to bar
    bandNo++;
    const cs = Math.cos(tilt), sn = Math.sin(tilt);
    const corner = ([dr, dy]: [number, number]): [number, number] =>
      [rr + dr * cs - dy * sn, y + dr * sn + dy * cs];
    const profile: [number, number][] = [
      corner([-width / 2, -height / 2]), corner([width / 2, -height / 2]),
      corner([width / 2, height / 2]), corner([-width / 2, height / 2]),
    ];
    for (let e = 0; e < 4; e++) {
      const [r0, y0] = profile[e], [r1, y1] = profile[(e + 1) % 4];
      const er = r1 - r0, ey = y1 - y0, el = Math.hypot(er, ey) || 1;
      const nr = ey / el, ny = -er / el;             // outward normal of this face, in the (r, y) plane
      const faceShade = shade * wobble * (ny < -0.5 ? 0.8 : ny > 0.5 ? 1.05 : 0.97);
      const start = pos.length / 3;
      for (let i = 0; i <= SEG; i++) {
        const a = (i / SEG) * Math.PI * 2, sa = Math.sin(a), ca = Math.cos(a);
        const segShade = faceShade * (0.985 + 0.03 * ((Math.sin(i * 39.7 + bandNo * 17.3) * 24634.63) % 1 + 1) % 1);
        for (const [r, yy] of [[r0, y0], [r1, y1]] as [number, number][]) {
          pos.push(r * sa, yy, r * ca);
          nrm.push(nr * sa, ny, nr * ca);
          col.push(...paint(segShade));
        }
        if (i < SEG) {
          const k = start + i * 2;
          idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
        }
      }
    }
  };
  // seat: eleven thin bars over 0.50 m, outer edge at radius + 0.24, sloping gently down towards the back
  for (let k = 0; k < 11; k++) {
    const t = k / 10;
    band(radius + 0.222 - t * 0.464, 0.452 - t * 0.02, 0.03, 0.009, 0.045);
  }
  band(radius + 0.235, 0.405, 0.014, 0.055, 0);     // heavier front rail under the seat edge
  // back: eight thin bars leaning towards the tree, and the heavier top rail they hang from
  const lean = 0.21;
  for (let k = 0; k < 8; k++) {
    const y = 0.525 + k * 0.054;
    band(radius - 0.245 - (y - 0.5) * Math.tan(lean), y, 0.013, 0.036, lean);
  }
  band(radius - 0.345, 0.945, 0.018, 0.048, lean, 1.03);
  const bandGeo = new THREE.BufferGeometry();
  bandGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  bandGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  bandGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  bandGeo.setIndex(idx);

  // frames: flat uprights on the face of the back about every metre; a shaped leg, foot pad, seat support
  // and diagonal brace at every second upright, as in the video
  const frameGeos: THREE.BufferGeometry[] = [];
  const put = (geo: THREE.BufferGeometry, a: number, rr: number, y: number, tiltX = 0, shade = 0.96) => {
    if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
    const n = geo.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set(paint(shade), i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.rotateX(tiltX);
    geo.translate(0, y, rr);
    geo.rotateY(a);
    frameGeos.push(geo);
  };
  const uprights = Math.max(12, Math.round((2 * Math.PI * radius) / 1.0));
  for (let i = 0; i < uprights; i++) {
    const a = (i / uprights) * Math.PI * 2;
    put(new THREE.BoxGeometry(0.05, 0.57, 0.014), a, radius - 0.272, 0.685, -lean);
    if (i % 2) continue;
    // leg: two reaches, knee forward, foot pad on the slabs; brace back up to the rear of the seat
    put(new THREE.BoxGeometry(0.045, 0.3, 0.035), a, radius + 0.145, 0.3, -0.32, 0.94);
    put(new THREE.BoxGeometry(0.04, 0.22, 0.032), a, radius + 0.185, 0.115, 0.1, 0.94);
    put(new THREE.BoxGeometry(0.1, 0.025, 0.11), a, radius + 0.18, 0.013, 0, 0.88);
    put(new THREE.BoxGeometry(0.04, 0.025, 0.52), a, radius - 0.01, 0.412, 0, 0.9);
    put(new THREE.BoxGeometry(0.035, 0.56, 0.025), a, radius - 0.04, 0.27, -1.02, 0.92);
  }
  const metalBase = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 });
  const metal = nodeMaterial('hero-metal', { base: metalBase }) ?? metalBase;
  if (metal === metalBase) metalBase.onBeforeCompile = (sh) => {                  // slight paint wear: pale chips, mostly on top faces
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBP; varying vec3 vBN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP = position; vBN = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vBP; varying vec3 vBN;
float bh2(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb *= 0.95 + 0.09 * bh2(floor(vBP * 26.0));
float chip = step(0.994, bh2(floor(vBP * 130.0))) * clamp(vBN.y, 0.0, 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.5, 0.44), chip * 0.4);`);
  };
  const bench = new THREE.Mesh(
    mergeGeometries([bandGeo.toNonIndexed(), ...frameGeos.map((geo) => geo.toNonIndexed())]), metal);
  // raised bed: concrete curb (0.45 m, hidden behind the backs) and ground cover with fallen leaves
  const R = radius - 0.45;
  const curb = new THREE.CylinderGeometry(R + 0.12, R + 0.12, 0.45, 64, 1, true);
  curb.translate(0, 0.225, 0);
  const curbTop = new THREE.RingGeometry(R - 0.02, R + 0.12, 64, 1);
  curbTop.rotateX(-Math.PI / 2); curbTop.translate(0, 0.45, 0);
  const concrete = new THREE.MeshStandardMaterial({ color: 0xb9b2a6, roughness: 0.9, side: THREE.DoubleSide });
  const curbM = new THREE.Mesh(curb, concrete), curbT = new THREE.Mesh(curbTop, concrete);
  const soilGeo = new THREE.CircleGeometry(R, 64);
  soilGeo.rotateX(-Math.PI / 2);
  soilGeo.translate(0, 0.4, 0);
  const soilBase = new THREE.MeshStandardMaterial({ color: 0x4f6a2c, roughness: 1 });
  const soilMat = nodeMaterial('hero-soil', { base: soilBase }) ?? soilBase;
  if (soilMat === soilBase) soilBase.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSP = position.xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vSP;
float sh2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float leaf = sh2(floor(vSP * 14.0));
diffuseColor.rgb *= 0.65 + 0.6 * leaf;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45, 0.36, 0.2), step(0.93, sh2(floor(vSP * 6.0) + 3.0)) * 0.7);`);
  };
  const soil = new THREE.Mesh(soilGeo, soilMat);
  for (const m of [bench, curbM, curbT, soil]) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
  return g;
}

const heroLoader = gltfLoader();

/** what the cars drive on in a hero area's paving (car/surface.ts): its triangles by pattern, in world coordinates */
function addPatches(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry, p = g.getAttribute('position'), col = g.getAttribute('color');
    if (!p) return;
    const world = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); world.set([v.x, v.y, v.z], i * 3); }
    // the pattern of each vertex read now: the patches are drawn over the next frames, and the paving's own buffers
    // are given up once on the card (release.ts)
    const pattern = new Float32Array(p.count).fill(0.2);
    if (col && col.itemSize === 4) for (let i = 0; i < p.count; i++) pattern[i] = col.getW(i);
    patches.add(world, g.index ? g.index.array.slice() : null, (i) => patternSurface(pattern[i]));
  });
}

/** Everything of one hero area: facade details, paving, props, trees, benches, lanterns. */
async function buildHero(h: Hero, wallMat: THREE.Material, night: { value: number }, hideBoxes: HideRing[] = []): Promise<THREE.Group> {
  const group = new THREE.Group();
  group.name = h.id;
  const own: THREE.Object3D[] = [];      // built here for this area alone (released at the end)
  const loader = heroLoader;
  if (h.glb) {
    const g = await loader.loadAsync(worldUrl(BASE + h.glb));
    g.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) {
      m.material = wallMat; m.castShadow = m.receiveShadow = true;
      // a model replacing a generated building hides it here too: the facade-detail
      // mesh of the last world release (skin, windows, balconies) otherwise stands
      // over the model as a second, overlapped building (Bar Napoleone, 2026-12-12)
      if (hideBoxes.length) hideTriangles(m.geometry, h.x, h.z, hideBoxes);
    } });
    g.scene.position.set(h.x, 0, h.z);
    group.add(g.scene);
    own.push(g.scene);
  }
  if (h.ground) {
    const gg = await loader.loadAsync(worldUrl(BASE + h.ground));
    const pav = pavingMaterial();
    gg.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.material = pav; m.receiveShadow = true; } });
    gg.scene.position.set(h.x, 0, h.z);
    group.add(gg.scene);
    addPatches(gg.scene);
    own.push(gg.scene);
  }
  const props = h.props ?? [];
  await Promise.all(props.map(async (p, i) => {
    if (p.asset) {
      const obj = await libraryInstance(p.asset, night);   // drawn instanced (instances.ts)
      obj.position.set(p.x, p.y, p.z);
      obj.rotation.y = p.yaw ?? 0;
      obj.userData.edit = { key: `${h.id}:p${i}`, asset: p.asset };
      obj.userData.cullR = /^(lamp|monument|gazebo|pergola|canopy)/.test(p.asset) ? 300 : 170;
      group.add(obj);
      const next = props[i + 1];
      if (p.chain_to_next && next) {
        // the chain is its own editable object (#310: it could not be removed):
        // built around its midpoint so the editor can carry/delete it, with
        // its segment collider from the editor (asset 'catena')
        const mid = new THREE.Vector3((p.x + next.x) / 2, (p.y + next.y) / 2, (p.z + next.z) / 2);
        const yaw = Math.atan2(-(next.z - p.z), next.x - p.x);
        const len = Math.hypot(next.x - p.x, next.z - p.z);
        const holder = new THREE.Group();
        const c = chain(new THREE.Vector3(-len / 2, 0.8, 0), new THREE.Vector3(len / 2, 0.8, 0));
        holder.add(c);
        holder.position.copy(mid);
        holder.rotation.y = yaw;
        holder.userData.edit = { key: `${h.id}:chain${i}`, asset: 'catena' };
        holder.userData.chainLen = len;
        holder.userData.cullR = 170;
        group.add(holder);
      }
    } else if (p.kind === 'cable') {
      const h = p.h ?? 6.5, sag = p.sag ?? 0.5;
      const a = new THREE.Vector3(p.x, p.y + h, p.z), b = new THREE.Vector3(p.x2 ?? p.x, (p.y2 ?? p.y) + h, p.z2 ?? p.z);
      const at = (t: number) => { const q = a.clone().lerp(b, t); q.y -= 4 * sag * t * (1 - t); return q; };
      const c = cable(Array.from({ length: 25 }, (_, k) => at(k / 24)));
      c.userData.fixed = { key: `${group.name}:cable${i}`, asset: 'cavo', reason: 'cavo aereo strutturale, non si modifica' };
      group.add(c);
      own.push(c);
      for (const t of p.lamps ?? []) {
        const lamp = await libraryAsset('lamp_hanging', night);
        lamp.position.copy(at(t));
        lamp.userData.edit = { key: `${group.name}:c${i}:${t}`, asset: 'lamp_hanging' };
        group.add(lamp);
      }
    } else if (p.kind === 'wall' && p.pts) {
      const w = retainingWall(p.pts, p.style ?? 'granite');
      w.userData.fixed = { key: `${h.id}:wall${i}`, asset: 'muro_contenimento', reason: 'muro strutturale, non si modifica' };
      group.add(w);
      own.push(w);
    } else if (p.kind === 'flower_bed') {
      const bed = flowerBed(p.rx ?? 4, p.rz ?? 3, p.seat_from ?? 0, p.seat_to ?? 120, i + 7);
      bed.position.set(p.x, p.y, p.z);
      bed.userData.edit = { key: `${h.id}:bed${i}`, asset: 'aiuola' };
      bed.userData.rx = p.rx ?? 4; bed.userData.rz = p.rz ?? 3;
      bed.userData.cullR = 240;
      group.add(bed);
      own.push(bed);
    }
  }));
  h.trees.forEach((t, i) => {
    if (h.benches && t.bench !== 0) {
      const b = ringBench(t.bench ?? 3.3);
      b.position.set(t.x, t.y - 0.02, t.z);
      b.rotation.y = i * 0.4;
      b.userData.edit = { key: `${h.id}:ring${i}`, asset: 'panchina_anello' };
      b.userData.ringR = t.bench ?? 3.3;
      b.userData.cullR = 260;
      group.add(b);
      own.push(b);
    }
    const sp = (t.species ?? '').toLowerCase();
    const tree = sp === 'ficus_microcarpa' ? ficusMicrocarpa(t, 3000 + i * 31)
      : sp === 'phoenix' || sp === 'phoenix_ivy' ? phoenixPalm(t, 4000 + i * 17, sp === 'phoenix_ivy')
      : sp === 'chamaerops' ? chamaeropsClump(t, 5000 + i * 13)
      : sp === 'washingtonia' ? washingtonia(t, 6000 + i * 19)
      : detailedTree(t, 1000 + i * 77);
    tree.userData.edit = { key: `${h.id}:tree${i}`, asset: 'albero_eroe' };
    tree.userData.cullR = 320;   // a detailed crown is thousands of leaf cards
    group.add(tree);
    own.push(tree);
  });
  for (const [j, l] of (h.lanterns ?? []).entries()) {
    if (lanternOnHiddenWall(l, hideBoxes)) continue;     // its wall is gone (the key keeps its index j)
    const lamp = await libraryAsset('lamp_wall_bracket', night);
    lamp.position.set(l.x, l.y, l.z);
    lamp.rotation.y = l.yaw;
    lamp.userData.edit = { key: `${h.id}:l${j}`, asset: 'lamp_wall_bracket' };
    lamp.userData.cullR = 300;
    group.add(lamp);
  }
  // the area's own meshes (facades, paving, trees, walls, benches, beds) are built and read: their copies go once on
  // the card (release.ts). Not the library's objects, whose templates are shared and placed again by the editor
  releaseGeometry(own);
  return group;
}

/**
 * Hero areas are built when the player comes within LOAD m of their centre and hidden beyond DROP m (kept in
 * memory, so coming back is instant). hero.json is small and read at start: exclusions and places are known
 * before any area is loaded.
 */
export class Heroes {
  group = new THREE.Group();
  heroes: Hero[] = [];
  exclusions: Exclusion[] = [];
  static LOAD = 420;
  static DROP = 650;
  private built = new Map<string, Promise<THREE.Group>>();
  /** areas arrive through the streaming queue (#308): nearest/in-view first, two at a time */
  readonly queue = new StreamQueue<THREE.Group>(2, 1, 4);
  private groups = new Map<string, THREE.Group>();
  /** called once for every area when it is built (the editor registers its objects) */
  onBuilt?: (g: THREE.Group) => void;
  /** where a community model replaces a generated building (set from models.json before streaming) */
  hideBoxes: HideRing[] = [];
  constructor(private wallMat: THREE.Material, private night: { value: number }) {}

  async init() {
    try { this.heroes = await fetchJSON(worldUrl(`${BASE}hero.json`), { cache: 'no-cache' }); } catch { this.heroes = []; }
    // the ficus-row tree at (3432.4, -707.8) stood in the middle of Via Porcile's mouth, between
    // Bar Napoleone and Pizzeria Partenope: the row is interrupted by the street there (owner
    // correction, 2026-12-12). The three big ficus in front of Partenope's veranda/awning and
    // terrace go too (owner correction, 2026-12-12): they blocked the facade. Removed from the
    // hero source too; this filter only covers world releases built before that, and drops the
    // trunk colliders with the trees.
    const goneTrees: [number, number][] = [[3432.37, -707.8], [3433.38, -713.6], [3434.39, -719.4], [3435.89, -725.2],
      // Bar Napoleone's four big ficus move onto the Partenope row line (built by that model in
      // square beds) and the z=-678.8 tree stood in Via Garibaldi's sanpietrini mouth (owner 2026-12-12)
      [3431.35, -702.0], [3429.35, -696.2], [3426.84, -690.4], [3424.36, -684.6], [3422.27, -678.8]];
    for (const h of this.heroes) {
      // no lamp pole in the Napoleone carriageway/scooter bay, whatever
      // hero area or old world release it arrives from (owner 2026-12-13)
      h.props = (h.props ?? []).filter((p) => !p.asset || !napoleoneRoadLamp(p.asset, p.x, p.z));
      h.trees = h.trees.filter((t) => goneTrees.every(([x, z]) => Math.hypot(t.x - x, t.z - z) > 1.5));
    }
    // Bar Napoleone's pavement is now one uniform stone-slab surface at y=1.083 (12 cm above the road, like the sidewalk to the left) from
    // the facade to the cobbled strip (pizzeria_partenope model, owner 2026-12-12:
    // "sistema il pavimento del bar Napoleone, sulla destra della strada" -- the dehors
    // strip was hero gravel with dark patches, below the slabs). The dehors props and
    // the chain bollards along its edge were baked onto the old gravel plane
    // (y 1.02-1.17); stand them on the slab instead. Covers world releases built
    // before the slab; harmless once props are baked at slab level.
    for (const h of this.heroes) {
      // Bar Napoleone's dehors is now built by the bar_napoleone_palazzo generated model
      // (owner video 2026-12-12: 6 umbrellas in two rows, white cabinets, banner screens);
      // the hero props baked in older world releases would double it, so they are dropped.
      // the palazzo model has its own wall lanterns: the hero brackets doubled them on the facade.
      // Its facade-detail GLB is the replaced generated building itself (skin, windows, roof of
      // the whole block): triangle-hiding it left large triangles standing over the model as a
      // second building from above (owner 2026-12-13), so it is not loaded at all.
      if (h.id === 'bar_napoleone') { h.props = []; h.lanterns = []; h.glb = null; }
      // owner 2026-12-12: two rows of chain bollards stood in front of Bar
      // Napoleone; the inner/left row by the dehors (hero props, local
      // z ~10.5 in the Partenope frame) is removed, geometry and chain
      // colliders alike -- only the palazzo model's kerb row stays. The two
      // hero double-bell lamp duplicates (dehors / Via Garibaldi mouth) go
      // too: the palazzo model's lamps stand on the sidewalk corners.
      // Covers world releases built before the hero source dropped them.
      // owner 2026-12-15: no posts-and-chain barriers around the Stazione
      // Marittima -- neither the bollard_quay row in front of its doors
      // (piazza_carlo_emanuele, x=3449.5, z -637..-616.2) nor the one on
      // the south side towards the ferry apron (lungomare, x 3439-3448,
      // z -652.6..-648.7); chain and posts both go, colliders alike.
      // Covers world releases built before the hero sources dropped them.
      if (h.id === 'piazza_carlo_emanuele' || h.id === 'lungomare') {
        h.props = (h.props ?? []).filter((p) => p.asset !== 'bollard_quay');
      }
      if (h.id === 'piazza_carlo_emanuele') {
        h.props = (h.props ?? []).filter((p) => {
          // owner 2026-12-15: the chain-and-bollard ring at the moorers' island
          // end in front of the Stazione Marittima (x ~3502-3510) is removed
          // whole, posts included; geometry, chain and colliders alike.
          // Covers world releases built before the hero source dropped it.
          if (p.asset === 'bollard_chain_grey' && p.x > 3495) return false;
          // owner 2026-12-13: the white swan-neck at z=-661 by the scooter
          // parking read as a pole in the road; gone with the model lamps
          if (p.asset === 'lamp_lungomare_swan' && p.z === -661) return false;
          if (p.asset !== 'bollard_chain_grey' && p.asset !== 'lamp_double_bell_grey') return true;
          const dx = p.x - 3429.2, dz = p.z + 721.0;
          const lx = Math.cos(1.23) * dx - Math.sin(1.23) * dz;
          const lz = Math.sin(1.23) * dx + Math.cos(1.23) * dz;
          return !(lx > -42 && lx < -14 && lz > 8 && lz < 13);
        });
      }
    }
    this.exclusions = this.heroes.flatMap((h) => [{ x: h.x, z: h.z, r: h.exclude }, ...(h.excl ?? []).map(([x, z, r]) => ({ x, z, r }))]);
  }

  /** Load what is near (x, z); resolves when the areas within `reach` m (LOAD) are in the scene. Also the
   * per-area detail culling: small props and detailed trees are only drawn within their cullR
   * (hundreds of library objects, each a few draw calls, in the town heroes), and their LODs
   * are refreshed here, a few times a second, instead of every frame. */
  update(x: number, z: number, camera?: THREE.Camera, reach = Heroes.LOAD, view?: { x: number; z: number }): Promise<unknown> {
    for (const g of this.groups.values()) {
      if (!g.parent) continue;
      for (const child of g.children) {
        const r = child.userData.cullR as number | undefined;
        if (r === undefined) continue;
        const dx = child.position.x - x, dz = child.position.z - z;
        // never resurrect an object the editor hid (removed, or a lamp pole
        // stood in the Napoleone scooter bay): culling only hides far things
        const rr = Math.max(60, r * (0.5 + 0.5 * propCull.value));   // the trees and beds: half the tier's cut
        child.visible = !child.userData.editorHidden && dx * dx + dz * dz < rr * rr;
        if (child.visible && camera && (child as THREE.LOD).isLOD) (child as THREE.LOD).update(camera);
      }
    }
    const tasks = [];
    const waits: Promise<unknown>[] = [];
    for (const h of this.heroes) {
      const d = Math.hypot(h.x - x, h.z - z);
      if (d < reach) {
        if (!this.groups.has(h.id)) {
          tasks.push({ key: h.id, score: streamScore(h.x - x, h.z - z, view), run: () => {
            let p = this.built.get(h.id);
            if (!p) {
              p = buildHero(h, this.wallMat, this.night, this.hideBoxes)
                .then((g) => { this.groups.set(h.id, g); this.onBuilt?.(g); return g; })
                .catch((e) => { this.built.delete(h.id); throw e; });
              this.built.set(h.id, p);
            }
            return p;
          } });
        } else {
          const g = this.groups.get(h.id)!;
          if (!g.parent) this.group.add(g);
        }
      } else if (d > Heroes.DROP) {
        this.built.get(h.id)?.then((g) => { if (Math.hypot(h.x - x, h.z - z) > Heroes.DROP) this.group.remove(g); });
      }
    }
    for (const p of this.queue.want(tasks).values())
      waits.push(p.then((g) => { if (g && !g.parent) this.group.add(g); }));
    return Promise.all(waits);
  }
}
