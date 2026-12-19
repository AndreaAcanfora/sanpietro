import type { Circle, Colliders, Segment } from './colliders';
import { inRing, type Decks, type Surface } from './decks';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hideTriangles, type HideRing } from './buildings';
import { gltfLoader } from './gltf';
import { BASE, countedRecords, fetchParsed, worldUrl } from './world';
import { releaseGeometry } from './release';
import { nodeMaterial } from './backend';
import { QUAY_CUT_GLSL, quayCuts } from './cuts';

export interface DetailsIndex {
  chunk: number;
  walls: { x: number; y: number; tris: number }[];
  trees: { x: number; y: number; n: number }[];
}
export interface Boat { x: number; z: number; yaw: number; len: number; sail: boolean; c: number }

const NOISE = /* glsl */ `
float dh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float dn(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(dh(i), dh(i + vec2(1, 0)), u.x), mix(dh(i + vec2(0, 1)), dh(i + vec2(1, 1)), u.x), u.y);
}`;

// ----------------------------------------------------------------------------- walls

/**
 * Walls, fences, hedges and port structures share one material. COLOR_0.a is the kind:
 * 1.0 dry stone, ~0.98 rock, ~0.9 concrete, ~0.78 plaster, 0.5 wire fence, 0.25 hedge.
 */
/** Ramps that go below the flat DBGT quay decks (hero `raises.planes`, up to 4 quads): the deck is not drawn
 * above them. Filled by setWallCuts once the hero areas are known. */
const CUTS = 4;
const wallCuts = {
  uCutN: { value: 0 },
  uCutA: { value: Array.from({ length: CUTS }, () => new THREE.Vector4()) },   // quad corners 0, 1 (x, z)
  uCutB: { value: Array.from({ length: CUTS }, () => new THREE.Vector4()) },   // quad corners 2, 3
  uCutP: { value: Array.from({ length: CUTS }, () => new THREE.Vector4()) },   // plane: a (x, z), b (x, z)
  uCutY: { value: Array.from({ length: CUTS }, () => new THREE.Vector2()) },   // heights at a, b
};
const ZONE_PTS = 96, ZONES = 8;
Object.assign(wallCuts, {
  uZoneN: { value: 0 },
  uZoneEnd: { value: new Array(ZONES).fill(0) },
  uZone: { value: Array.from({ length: ZONE_PTS }, () => new THREE.Vector2()) },
});
/** the flat DBGT quay deck (concrete) is not drawn inside these outlines: hero paving that follows the DTM */
/** the same outlines, for the CPU side: portSurfaces must not floor what the shader
 *  does not draw (#341) */
let deckCutRings: [number, number][][] = [];
export function setDeckCuts(rings: [number, number][][]) {
  deckCutRings = rings;
  const zs = wallCuts as unknown as { uZoneN: { value: number }; uZoneEnd: { value: number[] }; uZone: { value: THREE.Vector2[] } };
  let k = 0, n = 0;
  for (const r of rings) {
    if (n >= ZONES || k + r.length > ZONE_PTS) break;
    for (const [x, z] of r) zs.uZone.value[k++].set(x, z);
    zs.uZoneEnd.value[n++] = k;
  }
  zs.uZoneN.value = n;
}

export function setWallCuts(planes: { ring: [number, number][]; a: [number, number]; b: [number, number]; ya: number; yb: number }[]) {
  const q = planes.filter((p) => p.ring.length === 4).slice(0, CUTS);
  q.forEach((p, i) => {
    const r = p.ring;
    wallCuts.uCutA.value[i].set(r[0][0], r[0][1], r[1][0], r[1][1]);
    wallCuts.uCutB.value[i].set(r[2][0], r[2][1], r[3][0], r[3][1]);
    wallCuts.uCutP.value[i].set(p.a[0], p.a[1], p.b[0], p.b[1]);
    wallCuts.uCutY.value[i].set(p.ya, p.yb);
  });
  wallCuts.uCutN.value = q.length;
}

export function wallMaterial(): THREE.MeshStandardMaterial {
  const node = nodeMaterial('details-wall', { cuts: wallCuts, quays: quayCuts });
  if (node) return node as THREE.MeshStandardMaterial;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, wallCuts);
    Object.assign(sh.uniforms, quayCuts);   // quay edges: no DBGT deck slab seaward of them (#357)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWUv; varying float vWKind; varying vec3 vWW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWUv = uv; vWKind = color.a; vWW = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vWUv; varying float vWKind; varying vec3 vWW;\n${NOISE}
uniform int uCutN; uniform vec4 uCutA[${CUTS}]; uniform vec4 uCutB[${CUTS}]; uniform vec4 uCutP[${CUTS}]; uniform vec2 uCutY[${CUTS}];
float cutSide(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return sign(d.x * (p.y - a.y) - d.y * (p.x - a.x)); }
uniform int uZoneN; uniform int uZoneEnd[${ZONES}]; uniform vec2 uZone[${ZONE_PTS}];
bool inZones(vec2 p) {
  int start = 0;
  for (int z = 0; z < ${ZONES}; z++) {
    if (z >= uZoneN) break;
    int end = uZoneEnd[z];
    bool inside = false;
    for (int i = 0; i < ${ZONE_PTS}; i++) {
      if (i < start) continue;
      if (i >= end) break;
      vec2 a = uZone[i], b = uZone[i + 1 < end ? i + 1 : start];
      if ((a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    if (inside) return true;
    start = end;
  }
  return false;
}
${QUAY_CUT_GLSL}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
for (int i = 0; i < ${CUTS}; i++) {
  if (i >= uCutN) break;
  vec2 p = vWW.xz, c0 = uCutA[i].xy, c1 = uCutA[i].zw, c2 = uCutB[i].xy, c3 = uCutB[i].zw;
  float s0 = cutSide(p, c0, c1), s1 = cutSide(p, c1, c2), s2 = cutSide(p, c2, c3), s3 = cutSide(p, c3, c0);
  if (abs(s0 + s1 + s2 + s3) < 3.5) continue;          // outside the quad
  vec2 a = uCutP[i].xy, d = uCutP[i].zw - a;
  float t = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0);
  if (vWW.y > mix(uCutY[i].x, uCutY[i].y, t) + 0.02 && vWW.y < 2.5) discard;
}
if (uZoneN > 0 && abs(vWKind - 0.9) < 0.04 && vWW.y < 2.5 && inZones(vWW.xz)) discard;
if (uQuayN > 0 && abs(vWKind - 0.9) < 0.04 && vWW.y < 2.5 && quayFlap(vWW)) discard;`)
      .replace('#include <color_fragment>', `diffuseColor.rgb *= pow(vColor.rgb, vec3(2.2));
diffuseColor.a = 1.0;
{
  float dist = length(vWW - cameraPosition);
  vec2 u = vWUv;
  if (abs(vWKind - 0.549) < 0.002) {
    // glass of windows and shop fronts: dark, a cool reflection growing towards the top, faint smudges
    float refl = 0.25 + 0.5 * smoothstep(0.0, 2.5, fract(u.y / 2.6) * 2.6) + 0.15 * dn(u * vec2(0.6, 0.3));
    diffuseColor.rgb = mix(vec3(0.035, 0.045, 0.055), vec3(0.32, 0.4, 0.48), refl * 0.55);
  } else if (abs(vWKind - 0.737) < 0.002) {
    // wooden door: vertical boards 0.11 m with grooves, grain along the boards
    float bx = fract(u.x / 0.11);
    float grain = 0.85 + 0.15 * dn(vec2(u.x * 40.0, u.y * 2.0)) + 0.06 * dn(u * vec2(90.0, 6.0));
    diffuseColor.rgb *= grain * mix(0.6, 1.0, smoothstep(0.0, 0.06, min(bx, 1.0 - bx)));
  } else if (abs(vWKind - 0.690) < 0.002) {
    // roller shutter: horizontal ribs every 6.5 cm, rust streaks running down
    float r = fract(u.y / 0.065);
    float rib = 0.72 + 0.28 * smoothstep(0.0, 0.3, r) * smoothstep(1.0, 0.6, r);
    float streak = dn(vec2(u.x * 7.0, u.y * 0.6));
    diffuseColor.rgb *= rib * (0.85 + 0.3 * streak);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.24, 0.12), 0.25 * smoothstep(0.55, 0.9, streak));
  } else if (abs(vWKind - 0.925) < 0.002) {
    // squared stone blocks (tuff, ground floors): 0.55 x 0.28 m, staggered, thin joints, each block its own tone
    vec2 q = u / vec2(0.55, 0.28);
    q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 f = fract(q);
    float joint = smoothstep(0.0, 0.04, min(min(f.x, 1.0 - f.x) * 0.55, min(f.y, 1.0 - f.y) * 0.28) / 0.02);
    float tone = 0.86 + 0.2 * dh(floor(q)) + 0.08 * dn(u * 9.0);
    diffuseColor.rgb *= tone * mix(0.7, 1.0, joint);
  } else if (vWKind > 0.99 || (vWKind > 0.97 && vWKind < 0.99)) {
    // dry stone / rock: irregular stones (Voronoi cells) with dark gaps
    vec2 q = u * vec2(3.2, 4.2);
    vec2 iq = floor(q), fq = fract(q);
    float d1 = 8.0, d2 = 8.0; vec2 id = vec2(0.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = vec2(dh(iq + g), dh(iq + g + 17.3)) * 0.8 + 0.1;
      float d = length(g + o - fq);
      if (d < d1) { d2 = d1; d1 = d; id = iq + g; } else if (d < d2) { d2 = d; }
    }
    float edge = smoothstep(0.03, 0.16, d2 - d1);
    float tone = 0.7 + 0.55 * dh(id) + 0.12 * dn(u * 11.0);
    diffuseColor.rgb *= tone * mix(0.35, 1.0, edge);
  } else if (vWKind > 0.85) {
    diffuseColor.rgb *= 0.9 + 0.12 * dn(u * 3.0) + 0.06 * dn(u * 21.0);  // concrete
  } else if (vWKind > 0.80) {
    // rusticated plaster: horizontal grooves every 0.45 m
    float gy = fract(u.y / 0.45);
    diffuseColor.rgb *= (0.93 + 0.08 * dn(u * vec2(0.7, 2.0))) * mix(0.62, 1.0, smoothstep(0.0, 0.06, min(gy, 1.0 - gy)));
  } else if (vWKind > 0.7) {
    diffuseColor.rgb *= 0.93 + 0.1 * dn(u * vec2(0.7, 2.0));             // plaster
    diffuseColor.rgb *= mix(0.8, 1.0, smoothstep(0.0, 0.5, u.y));
  } else if (vWKind > 0.56 && vWKind < 0.62) {
    // louvered shutters / wooden doors: horizontal slats with a frame
    float slat = fract(u.y / 0.055);
    diffuseColor.rgb *= 0.78 + 0.22 * smoothstep(0.0, 0.35, slat) * smoothstep(1.0, 0.75, slat);
    diffuseColor.rgb *= 0.95 + 0.05 * dn(u * 13.0);
  } else if (vWKind > 0.47) {
    // wire mesh fence: posts every 2.5 m, diamond mesh, thinned with distance
    float post = step(fract(u.x / 2.5), 0.03);
    vec2 g = fract(vec2(u.x + u.y, u.x - u.y) * 9.0);
    float wire = step(min(min(g.x, 1.0 - g.x), min(g.y, 1.0 - g.y)), 0.09);
    float keep = max(post, wire * (1.0 - smoothstep(15.0, 45.0, dist)));
    keep = max(keep, step(dh(gl_FragCoord.xy), 0.12) * smoothstep(15.0, 45.0, dist));
    if (keep < 0.5 || u.y < -0.1) discard;
  } else if (vWKind > 0.42) {
    // balustrade: vase-shaped balusters every 0.2 m between a base and the handrail
    float bx = fract(u.x / 0.2) - 0.5;
    float t = clamp(u.y / 0.9, 0.0, 1.0);
    float w = 0.12 + 0.1 * sin(3.14159 * clamp((t - 0.12) / 0.76, 0.0, 1.0)) - 0.05 * smoothstep(0.55, 0.7, t) * smoothstep(0.85, 0.7, t);
    float keep = step(abs(bx), w) + step(u.y, 0.1) + step(0.82, u.y);
    if (keep < 0.5) discard;
    diffuseColor.rgb *= 0.9 + 0.15 * (1.0 - abs(bx) / max(w, 0.01));
  } else if (vWKind > 0.3) {
    // wrought-iron railing: vertical bars, top and bottom rails, a band of rings
    float bar = step(fract(u.x / 0.13), 0.16);
    float rails = step(u.y, 0.06) + step(0.9, u.y) * step(u.y, 1.0);
    vec2 rc = vec2(fract(u.x / 0.13) - 0.5, (u.y - 0.2) / 0.13);
    float ring = step(abs(length(rc) - 0.33), 0.08) * step(abs(u.y - 0.2), 0.08);
    float far = smoothstep(25.0, 60.0, dist);
    float keep = max(max(bar, rails), ring);
    keep = mix(keep, step(dh(gl_FragCoord.xy), 0.35), far);
    if (keep < 0.5) discard;
  } else {
    // hedge: leafy clumps
    float leaf = dn(u * 6.0) * 0.6 + dn(u * 23.0) * 0.4;
    diffuseColor.rgb *= 0.6 + 0.8 * leaf;
  }
}`);
  };
  return mat;
}

/**
 * The solid faces of a walls chunk, read back from its geometry (pipeline/build_details.py): every
 * vertical quad of a dry-stone wall, a masonry wall, a fence or a hedge becomes a segment along its
 * foot, with the quad's top — so what is drawn is what a walker, and a car, runs into. The concrete
 * and rock of the port structures are left out: a quay or a pier is a floor with a drop to the sea,
 * not a wall, and its edge stays open for swimmers climbing out. The kind is COLOR_0.a (see above).
 * Positions are chunk-local; (ox, oz) is where the chunk sits in the world.
 */
export function wallSegments(pos: THREE.BufferAttribute, col: THREE.BufferAttribute | undefined,
  index: THREE.BufferAttribute | null, ox: number, oz: number): Segment[] {
  const solid = (a: number) => a > 0.99 || (a > 0.74 && a < 0.82) || (a > 0.47 && a < 0.53) || a < 0.3;
  const byEnds = new Map<string, Segment>();
  const n = index ? index.count : pos.count;
  const at = (k: number) => (index ? index.getX(k) : k);
  for (let t = 0; t + 2 < n; t += 3) {
    const vs = [at(t), at(t + 1), at(t + 2)];
    if (col) {
      let a = col.getW(vs[0]);
      if (a > 1.5) a /= 255;                       // COLOR_0 is stored as bytes, normalised in the shader
      if (!solid(a)) continue;
    }
    const ys = vs.map((v) => pos.getY(v));
    const top = Math.max(...ys);
    if (top - Math.min(...ys) < 0.3) continue;     // the flat top of a wall, not a face
    // a face's triangle has two corners over the same (x, z) (bottom and top of one end): two
    // distinct plan points, the segment. A sloped top has three and is not a face.
    const plan = new Map<string, [number, number]>();
    for (const v of vs) {
      const x = pos.getX(v) + ox, z = pos.getZ(v) + oz;
      plan.set(`${x.toFixed(2)},${z.toFixed(2)}`, [x, z]);
    }
    if (plan.size !== 2) continue;
    const [[x0, z0], [x1, z1]] = [...plan.values()];
    if (Math.hypot(x1 - x0, z1 - z0) < 0.05) continue;
    const key = x0 < x1 || (x0 === x1 && z0 <= z1) ? `${x0},${z0}|${x1},${z1}` : `${x1},${z1}|${x0},${z0}`;
    const have = byEnds.get(key);
    if (have) have.top = Math.max(have.top, top);  // the quad's two triangles: the higher end wins
    else byEnds.set(key, { x0, z0, x1, z1, top });
  }
  return [...byEnds.values()];
}

/**
 * The walkable tops of the port structures in a walls chunk (pipeline/build_details.py
 * build_port): every horizontal face of concrete (~0.90) or rock (~0.98) between 0.9 and
 * 2.5 m is the drawn top of a quay, mole, pier or breakwater, flat at its PORT height
 * (banchina 1.3, molo 1.8, pennello 1.5, barriera frangiflutti 2.4). The DTM under them
 * is lower, so without these surfaces walkers and cars sank into the paving and the
 * dam could not be walked or driven. Registered as decks: feet and wheels stand on
 * exactly what is drawn, over the whole outline, arms and junctions included.
 */
export function portSurfaces(pos: THREE.BufferAttribute, col: THREE.BufferAttribute | undefined,
  index: THREE.BufferAttribute | null, ox: number, oz: number,
  cuts: [number, number][][] = deckCutRings): Surface[] {
  const out: Surface[] = [];
  if (!col) return out;
  const n = index ? index.count : pos.count;
  const at = (k: number) => (index ? index.getX(k) : k);
  // #341: the flat DBGT quay deck is NOT drawn inside the hero deck-cut outlines (the
  // shader discards it there, setDeckCuts above — hero paving that follows the DTM is
  // drawn instead, lower). Tracing the raw triangles floored those places anyway: an
  // invisible deck at 1.3 m across Corso Cavour and at 1.8 m over the ferry pier's
  // 1.45-1.64 m paving, which a car met as a step with nothing to see. So a top face
  // is kept only where it is drawn: pieces whose centre falls in a cut outline are
  // dropped, subdividing the (often huge, chunk-spanning) triangles until the pieces
  // are ~1 m, so the kept floor follows the cut edge instead of the triangle's.
  const cut = (x: number, z: number) => cuts.some((r) => inRing(r, x, z));
  const cutBox = cuts.map((r) => [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])),
    Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))]);
  const keep = (ring: [number, number][], y: number, depth: number) => {
    const cx = (ring[0][0] + ring[1][0] + ring[2][0]) / 3, cz = (ring[0][1] + ring[1][1] + ring[2][1]) / 3;
    const edge = Math.max(...ring.map((p, i) => Math.hypot(p[0] - ring[(i + 1) % 3][0], p[1] - ring[(i + 1) % 3][1])));
    const nearCut = cutBox.some(([x0, z0, x1, z1]) =>
      Math.max(...ring.map((p) => p[0])) >= x0 && Math.min(...ring.map((p) => p[0])) <= x1 &&
      Math.max(...ring.map((p) => p[1])) >= z0 && Math.min(...ring.map((p) => p[1])) <= z1);
    if (!nearCut || edge < 2 || depth > 16) {
      if (!cut(cx, cz)) out.push({ ring, y, ceiling: false, stepUp: 1.35, driveStep: true });
      return;                                       // inside a cut: not drawn, not floored
    }
    // split the longest edge and decide each half on its own
    let li = 0, ll = -1;
    for (let i = 0; i < 3; i++) {
      const l = Math.hypot(ring[i][0] - ring[(i + 1) % 3][0], ring[i][1] - ring[(i + 1) % 3][1]);
      if (l > ll) { ll = l; li = i; }
    }
    const a = ring[li], b = ring[(li + 1) % 3], c = ring[(li + 2) % 3];
    const m: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    keep([a, m, c], y, depth + 1);
    keep([m, b, c], y, depth + 1);
  };
  for (let t = 0; t + 2 < n; t += 3) {
    const vs = [at(t), at(t + 1), at(t + 2)];
    let a = col.getW(vs[0]);
    if (a > 1.5) a /= 255;
    if (!((a > 0.88 && a < 0.92) || (a > 0.96 && a < 0.99))) continue;   // concrete / rock only
    const ys = vs.map((v) => pos.getY(v));
    const y = ys[0];
    if (y < 0.9 || y > 2.5 || Math.max(...ys) - Math.min(...ys) > 0.02) continue;   // a flat top
    const ring = vs.map((v) => [pos.getX(v) + ox, pos.getZ(v) + oz] as [number, number]);
    const area = Math.abs((ring[1][0] - ring[0][0]) * (ring[2][1] - ring[0][1]) -
      (ring[2][0] - ring[0][0]) * (ring[1][1] - ring[0][1])) / 2;
    if (area < 0.01) continue;
    keep(ring, y, 0);
  }
  return out;
}

/** The dry-stone wall across the junction before the Guidi road (2270, 4197), where Paolino's
 * race turns off the SP103 towards Guidi: the generated wall runs straight over the carriageway
 * and a car cannot pass (owner photo, 16 Dec 2026). Only the ~5 m piece over the road is
 * opened — the ring is 6 m along the wall's own line and 1.6 m across it, which drops the wall quads
 * whose centres fall in it and leaves a ~5.5 m opening centred on the road — so the wall stands
 * on both sides of the junction as before. Dropped drawn and solid (hideTriangles runs before
 * the colliders are traced), until a world release rebuilds the walls without that piece. */
export const GUIDI_WALL_OPENING: HideRing = [
  [2272.7, 4193.7], [2269.8, 4199.0], [2268.4, 4198.2], [2271.3, 4192.9],
];

/** The plastered wall whose end pokes into the Giunco road just east of the SP103 junction
 * (3125, 1880), 17 m along Paolino's Giunco race: the wall runs south from the carriageway and
 * its tip stands 0.7 m past the centreline, leaving a 1.86 m squeeze for a 1.89 m car (owner
 * audit, 16 Dec 2026). Only the first ~3.2 m quad is trimmed — the ring covers its triangles'
 * centroids (z ~1880.3 and ~1881.3) and not the next quad's (~1883.4) — so the wall now ends
 * 2.3 m south of the centreline, in line with the fence further east, and stands as before
 * behind it. Dropped drawn and solid, like the Guidi opening above. */
export const GIUNCO_WALL_TRIM: HideRing = [
  [3123.9, 1878.6], [3126.1, 1878.6], [3126.1, 1882.0], [3123.9, 1882.0],
];

/** The generated fence crossing the foot of the passerella from the bridge
 * road down to the salt-pan cycle path (owner photos, 18 Dec 2026): only
 * the piece across the wooden walkway is opened, drawn and solid, so a
 * walker descending reaches the cycle path and the fence stands either
 * side. Until a world release rebuilds the walls without that piece. */
export const PASSERELLA_FENCE_OPENING: HideRing = [
  [3497.0, -128.0], [3522.0, -147.0], [3527.0, -139.0], [3507.0, -121.0],
];

/** The Carabinieri station fence (mission 2, owner photo 19 Dec 2026): the generated
 * wire fence ran unbroken across the gate, so the officer had no way out and the
 * package exchange never happened. Only the one ~3 m quad at the gate (z -1088.5 to
 * -1085.5, centroids z -1087.5/-1086.5; the neighbouring quads' centroids fall
 * outside) is opened, drawn and solid; the fence stands either side and the swung-
 * open gate panel (mission2.ts makeGate) sits in the gap. */
export const CARABINIERI_FENCE_OPENING: HideRing = [
  [3316.8, -1088.7], [3319.2, -1088.7], [3319.2, -1085.3], [3316.8, -1085.3],
];

export class Walls {
  readonly group = new THREE.Group();
  private loaded = new Map<string, THREE.Object3D | 'loading'>();
  private loader = gltfLoader();
  radius = 1100;
  /** when set, the walls, fences and hedges of the loaded chunks are solid (wallSegments) */
  colliders?: Colliders;
  /** when set, the port structures' drawn tops are walkable/drivable decks (portSurfaces) */
  decks?: Decks;
  /** the models' hide boxes (models.ts modelHideBoxes): a wall or fence a model rebuilds itself (the Istituto
   * Nautico's fence and gate on the DBGT fence line) is dropped, drawn and solid, so it does not show through the
   * model or close its gate */
  hideBoxes: HideRing[] = [];

  constructor(private index: DetailsIndex, private mat: THREE.Material) {}

  update(x: number, z: number) {
    const C = this.index.chunk;
    for (const c of this.index.walls) {
      const key = `${c.x}_${c.y}`;
      // distance from the camera to the chunk square
      const dx = Math.max(c.x * C - x, 0, x - (c.x + 1) * C);
      const dz = Math.max(-(c.y + 1) * C - z, 0, z + c.y * C);
      const near = Math.hypot(dx, dz) < this.radius;
      const have = this.loaded.get(key);
      if (near && !have) {
        this.loaded.set(key, 'loading');
        this.loader.loadAsync(`${BASE}walls/${key}.glb`).then((g) => {
          if (this.loaded.get(key) !== 'loading') return;
          g.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            m.material = this.mat; m.castShadow = true; m.receiveShadow = true;
            if (this.hideBoxes.length) hideTriangles(m.geometry, c.x * C, -c.y * C, this.hideBoxes);
          });
          g.scene.position.set(c.x * C, 0, -c.y * C);
          g.scene.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
          this.group.add(g.scene);
          this.loaded.set(key, g.scene);
          if (this.colliders) {
            const segs: Segment[] = [];
            g.scene.traverse((o) => {
              const m = o as THREE.Mesh;
              if (m.isMesh) segs.push(...wallSegments(m.geometry.getAttribute('position') as THREE.BufferAttribute,
                m.geometry.getAttribute('color') as THREE.BufferAttribute | undefined, m.geometry.getIndex(), c.x * C, -c.y * C));
            });
            this.colliders.set(`wall:${key}`, segs);
          }
          if (this.decks) {
            const tops: Surface[] = [];
            g.scene.traverse((o) => {
              const m = o as THREE.Mesh;
              if (m.isMesh) tops.push(...portSurfaces(m.geometry.getAttribute('position') as THREE.BufferAttribute,
                m.geometry.getAttribute('color') as THREE.BufferAttribute | undefined, m.geometry.getIndex(), c.x * C, -c.y * C));
            });
            if (tops.length) this.decks.set(`port:${key}`, tops);
          }
          releaseGeometry(g.scene);   // its walls traced: the copies go once on the card (release.ts)
        }).catch(() => this.loaded.delete(key));
      } else if (!near && have && have !== 'loading') {
        this.group.remove(have);
        have.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
        this.loaded.delete(key);
        this.colliders?.remove(`wall:${key}`);
        this.decks?.remove(`port:${key}`);
      } else if (!near && have === 'loading') {
        this.loaded.delete(key);
      }
    }
  }
}

// ----------------------------------------------------------------------------- trees

/** Unit tree shapes (height 1, crown radius 1), vertex colour green channel > 0.9 marks the crown. */
/**
 * Upload only the instances in use, not the whole capacity buffer (tens of MB a rebuild): at least one slot, so a mesh
 * that has just emptied still clears its last instance, but never past the buffer. A mesh built with no room at all
 * (the moored boats are made with an empty list now that the drivable ones replaced them) uploads nothing: asking for
 * one slot of an empty buffer made WebGL refuse the call every frame ("bufferSubData: srcOffset + length too large").
 */
export function uploadInstances(attr: THREE.InstancedBufferAttribute, used: number): void {
  const n = Math.min(Math.max(used, 1), attr.count);
  attr.clearUpdateRanges();
  if (!n) return;
  attr.addUpdateRange(0, n * attr.itemSize);
  attr.needsUpdate = true;
}

function treeGeometry(kind: number, detail: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, rgb: [number, number, number]) => {
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set(rgb, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  };
  const trunk = (h: number, r: number) => {
    const g = new THREE.CylinderGeometry(r * 0.7, r, h, detail ? 5 : 3, 1, true);
    g.translate(0, h / 2, 0);
    return paint(g, [0.28, 0.2, 0.13]);
  };
  const crown = (y: number, ry: number, rx = 1) => {
    const g = new THREE.IcosahedronGeometry(1, detail);
    // lumpy crown: push each vertex in or out by a hash of its position (shared corners move together)
    const pa = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), yy = pa.getY(i), z = pa.getZ(i);
      const h = Math.abs(Math.sin(x * 12.9898 + yy * 78.233 + z * 37.719) * 43758.5453) % 1;
      const k = 0.78 + 0.4 * h;
      pa.setXYZ(i, x * k, yy * (0.85 + 0.25 * h), z * k);
    }
    g.scale(rx, ry, rx);
    g.translate(0, y, 0);
    return paint(g, [1, 1, 1]);
  };
  if (kind === 2) {        // umbrella / Aleppo pine
    if (detail) parts.push(trunk(0.75, 0.07));
    parts.push(crown(0.8, 0.2));
  } else if (kind === 1) { // broadleaf: olive, carob, eucalyptus
    if (detail) parts.push(trunk(0.45, 0.08));
    parts.push(crown(0.6, 0.4, 0.95));
  } else {                 // shrub: lentisk, juniper
    parts.push(crown(0.45, 0.5));
  }
  const g = mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p));
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

function treeMaterial(time: { value: number }): THREE.Material {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
  const node = nodeMaterial('tree', { base: mat, time });
  if (node) return node;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <color_vertex>', `#ifdef USE_INSTANCING_COLOR
vColor = vec4(color.g > 0.9 ? instanceColor.rgb : color.rgb, 1.0);
#else
vColor = vec4(color.rgb, 1.0);
#endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  // gentle wind on the crown
  vec3 o = instanceMatrix[3].xyz;
  float sway = sin(uTime * 1.3 + o.x * 0.13 + o.z * 0.11) * 0.025 * smoothstep(0.3, 1.0, position.y);
  transformed.x += sway; transformed.z += sway * 0.6;
}`);
  };
  return mat;
}

// shrub (lentisk), broadleaf (olive), pine: sRGB 0-255
const TREE_RGB = [[92, 104, 58], [104, 116, 68], [70, 96, 52]];

interface TreeChunk { key: string; n: number; x: Float32Array; z: Float32Array; y: Float32Array; h: Float32Array; r: Float32Array; col: Uint8Array; cls: Uint8Array; rgb: Float32Array; seed: Float32Array }

/** One generated tree/shrub instance, as the object editor sees it: removable
 * (its key goes in the shared edits' removed list), never placeable. */
export interface TreeInstance { key: string; cls: number; x: number; y: number; z: number; h: number; r: number;
  /** knocked over by a car (#342): it lies there, not solid at the trunk */
  fallen?: boolean }
export const treeKey = (chunk: string, i: number) => `tree:${chunk}:${i}`;

/**
 * All loaded trees, drawn with one InstancedMesh per class and level of detail; the instance
 * lists are rebuilt around the camera when it has moved enough.
 */
export class Trees {
  readonly group = new THREE.Group();
  readonly time = { value: 0 };
  private chunks = new Map<string, TreeChunk | 'loading'>();
  private meshes: THREE.InstancedMesh[][] = [];  // [class][lod]
  private last = new THREE.Vector3(1e9, 0, 1e9);
  private dirty = true;
  near = 170;      // detailed trees within (m)
  far = 1150;      // trees drawn within (m)
  shrubFar = 500;  // shrubs drawn within (m)
  exclusions: { x: number; z: number; r: number }[] = [];
  loadRadius = 1500;
  /** instances a player removed in the editor, by chunk: skipped when the
   * instance lists are rebuilt, so instancing (and its cost) is unchanged */
  private hidden = new Map<string, Set<number>>();
  /** instances a player moved in the editor (#310): key -> pose, drawn and solid there */
  private moved = new Map<string, { x: number; y: number; z: number; yaw: number }>();
  /** trees knocked over by a car (#342): key -> fall direction and tilt; only
   * the hit tree becomes dynamic, the rest stay instanced as before */
  private fallen = new Map<string, { dx: number; dz: number; angle: number }>();
  /** trees only bent by a tap (#342): drawn leaning, trunk still solid */
  private bent = new Map<string, { dx: number; dz: number; angle: number }>();

  constructor(private index: DetailsIndex) {
    const mat = treeMaterial(this.time);
    const caps = [[6000, 30000], [8000, 60000], [4000, 30000]];
    for (let k = 0; k < 3; k++) {
      this.meshes.push([0, 1].map((lod) => {
        const m = new THREE.InstancedMesh(treeGeometry(k, lod === 0 ? 1 : 0), mat, caps[k][lod]);
        m.count = 0;
        m.frustumCulled = false;
        m.castShadow = lod === 0;
        m.receiveShadow = true;
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(caps[k][lod] * 3), 3);
        this.group.add(m);
        return m;
      }));
    }
  }

  async loadChunk(c: { x: number; y: number; n: number }) {
    const key = `${c.x}_${c.y}`;
    this.chunks.set(key, 'loading');
    // a truncated chunk is retried, then dropped by the caller's catch: never a RangeError
    const { buf, n } = await fetchParsed(worldUrl(`${BASE}trees/${key}.bin`),
      (b) => ({ buf: b, n: countedRecords(b, 14, `trees/${key}.bin`) }), {}, { minBytes: 4 });
    const i16 = new Int16Array(buf, 4, n * 5);
    const u8 = new Uint8Array(buf, 4 + n * 10, n * 4);
    const C = this.index.chunk;
    const t: TreeChunk = { key, n, x: new Float32Array(n), z: new Float32Array(n), y: new Float32Array(n), h: new Float32Array(n),
      r: new Float32Array(n), col: new Uint8Array(n * 3), cls: new Uint8Array(n), rgb: new Float32Array(n * 3), seed: new Float32Array(n) };
    for (let i = 0; i < n; i++) {
      t.x[i] = c.x * C + i16[i * 5] / 10;
      t.z[i] = -c.y * C + i16[i * 5 + 1] / 10;
      t.y[i] = i16[i * 5 + 2] / 10;
      t.h[i] = i16[i * 5 + 3] / 10;
      t.r[i] = i16[i * 5 + 4] / 10;
      t.col.set([u8[i * 4], u8[i * 4 + 1], u8[i * 4 + 2]], i * 3);
      t.cls[i] = u8[i * 4 + 3];
      // crown colour and rotation, worked out once here instead of on every rebuild around the
      // camera: half orthophoto colour (brightened, the photo includes their shadow), half a
      // natural colour for the species, so the blurry interior imagery does not turn them teal
      const seed = (t.x[i] * 12.9898 + t.z[i] * 78.233) % 6.283;
      t.seed[i] = seed;
      const base = TREE_RGB[t.cls[i]];
      const v = 0.9 + 0.2 * (((seed * 1000) % 1) + 1) % 1;
      const col = new THREE.Color().setRGB(Math.min(0.5 * t.col[i * 3] * 1.3 + 0.5 * base[0] * v, 255) / 255,
        Math.min(0.5 * t.col[i * 3 + 1] * 1.3 + 0.5 * base[1] * v, 255) / 255,
        Math.min(0.5 * t.col[i * 3 + 2] * 1.1 + 0.5 * base[2] * v, 255) / 255, THREE.SRGBColorSpace);
      t.rgb.set([col.r, col.g, col.b], i * 3);
    }
    this.chunks.set(key, t);
    this.dirty = true;
    this.chunkColliders(t);
  }

  private chunkColliders(t: TreeChunk) {
    if (!this.colliders) return;
    const hid = this.hidden.get(t.key);
    const trunks: Circle[] = [];
    for (let i = 0; i < t.n; i++) {
      if (t.h[i] < 3 || hid?.has(i) || this.fallen.has(treeKey(t.key, i))) continue;
      const mv = this.moved.get(treeKey(t.key, i));
      if (!mv && this.exclusions.some((e) => Math.hypot(t.x[i] - e.x, t.z[i] - e.z) < e.r)) continue;
      trunks.push({ x: mv?.x ?? t.x[i], z: mv?.z ?? t.z[i], r: Math.min(0.35, 0.12 + t.h[i] * 0.015), top: (mv?.y ?? t.y[i]) + t.h[i] });
    }
    this.colliders.set(`tree:${t.key}`, trunks);
  }

  /** the editor's removed instances (keys `tree:<chunk>:<i>` from the shared edits) */
  setHidden(keys: Iterable<string>) {
    const next = new Map<string, Set<number>>();
    for (const k of keys) {
      const m = /^tree:(-?\d+_-?\d+):(\d+)$/.exec(k);
      if (!m) continue;
      if (!next.has(m[1])) next.set(m[1], new Set());
      next.get(m[1])!.add(Number(m[2]));
    }
    const sig = (mm: Map<string, Set<number>>) => [...mm].map(([k, v]) => `${k}:${[...v].sort((a, b) => a - b)}`).sort().join('|');
    if (sig(next) === sig(this.hidden)) return;
    this.hidden = next;
    this.dirty = true;
    for (const t of this.chunks.values()) if (t !== 'loading') this.chunkColliders(t);
  }

  /** the editor's moved instances (shared edits + the one in hand, preview) */
  setMoved(m: Map<string, { x: number; y: number; z: number; yaw: number }>) {
    const sig = (mm: typeof m) => [...mm].map(([k, v]) => `${k}:${v.x},${v.y},${v.z},${v.yaw}`).sort().join('|');
    if (sig(m) === sig(this.moved)) return;
    this.moved = new Map(m);
    this.dirty = true;
    for (const t of this.chunks.values()) if (t !== 'loading') this.chunkColliders(t);
  }

  /** a tree knocked over (angle > 0, falling towards dx, dz) or stood back up
   * (angle 0: restored, #342). Its trunk stops being solid at once, so the car
   * that hit it passes; the fallen trunk's low collider is breakables.ts. */
  setFallen(key: string, dx: number, dz: number, angle: number) {
    const was = this.fallen.has(key);
    if (angle <= 0.001) this.fallen.delete(key); else this.fallen.set(key, { dx, dz, angle });
    this.dirty = true;
    if (was !== this.fallen.has(key)) {
      const chunk = /^tree:(-?\d+_-?\d+):/.exec(key)?.[1];
      const t = chunk ? this.chunks.get(chunk) : undefined;
      if (t && t !== 'loading') this.chunkColliders(t);
    }
  }
  isFallen(key: string): boolean { return this.fallen.has(key); }
  /** lean without falling (a tap below the threshold, #342); angle 0 upright */
  setBent(key: string, dx: number, dz: number, angle: number) {
    if (angle <= 0.001) this.bent.delete(key); else this.bent.set(key, { dx, dz, angle });
    this.dirty = true;
  }

  /** generated trees/shrubs near (x, z), for the editor to pick one to move/remove:
   * only loaded chunks are scanned, and only the ones the point can reach */
  nearby(x: number, z: number, rad: number): TreeInstance[] {
    const C = this.index.chunk, out: TreeInstance[] = [];
    for (const t of this.chunks.values()) {
      if (t === 'loading') continue;
      const [cx, cy] = t.key.split('_').map(Number);
      if (x < cx * C - rad || x > (cx + 1) * C + rad || z < -cy * C - C - rad || z > -cy * C + rad) continue;
      const hid = this.hidden.get(t.key);
      for (let i = 0; i < t.n; i++) {
        if (hid?.has(i)) continue;
        const mv = this.moved.get(treeKey(t.key, i));
        const px = mv?.x ?? t.x[i], pz = mv?.z ?? t.z[i];
        if (Math.abs(px - x) > rad || Math.abs(pz - z) > rad) continue;
        if (!mv && this.exclusions.some((e) => Math.hypot(t.x[i] - e.x, t.z[i] - e.z) < e.r)) continue;
        out.push({ key: treeKey(t.key, i), cls: t.cls[i], x: px, y: mv?.y ?? t.y[i], z: pz, h: t.h[i], r: t.r[i],
          fallen: this.fallen.has(treeKey(t.key, i)) || undefined });
      }
    }
    return out;
  }

  setExclusions(ex: { x: number; z: number; r: number }[]) { this.exclusions = ex; this.dirty = true; }
  /** when set, the trunks of the loaded chunks' trees (3 m and taller; not shrubs) are solid */
  colliders?: Colliders;

  update(cam: THREE.Vector3) {
    const C = this.index.chunk;
    for (const c of this.index.trees) {
      const key = `${c.x}_${c.y}`;
      const d = Math.hypot((c.x + 0.5) * C - cam.x, -(c.y + 0.5) * C - cam.z);
      if (d < this.loadRadius + C && !this.chunks.has(key)) this.loadChunk(c).catch(() => this.chunks.delete(key));
      else if (d > this.loadRadius + 2 * C && this.chunks.get(key) && this.chunks.get(key) !== 'loading') {
        this.chunks.delete(key); this.dirty = true; this.colliders?.remove(`tree:${key}`);
      }
    }
    if (!this.dirty && Math.hypot(cam.x - this.last.x, cam.z - this.last.z) < 45) return;
    this.dirty = false;
    this.last.copy(cam);
    const counts = [[0, 0], [0, 0], [0, 0]];
    const far2 = this.far * this.far, shrub2 = this.shrubFar * this.shrubFar, near2 = this.near * this.near;
    // only exclusions that can reach a drawn tree
    const excl = this.exclusions.filter((e) => Math.hypot(e.x - cam.x, e.z - cam.z) < this.far + e.r);
    for (const t of this.chunks.values()) {
      if (t === 'loading') continue;
      // whole chunk beyond the drawn radius (centre further than far + half the diagonal)
      const [cx, cy] = t.key.split('_').map(Number);
      if (Math.hypot((cx + 0.5) * C - cam.x, -(cy + 0.5) * C - cam.z) > this.far + C * 0.71) continue;
      const hid = this.hidden.get(t.key);
      for (let i = 0; i < t.n; i++) {
        if (hid?.has(i)) continue;                 // removed in the editor
        const k = t.cls[i];
        const mv = this.moved.get(treeKey(t.key, i));
        const px = mv?.x ?? t.x[i], py = mv?.y ?? t.y[i], pz = mv?.z ?? t.z[i];
        const dx = px - cam.x, dz = pz - cam.z, d2 = dx * dx + dz * dz;
        if (d2 > (k === 0 ? shrub2 : far2)) continue;
        let excluded = false;
        for (const e of mv ? [] : excl) {
          const ex = t.x[i] - e.x, ez = t.z[i] - e.z;
          if (ex * ex + ez * ez < e.r * e.r) { excluded = true; break; }
        }
        if (excluded) continue;
        const lod = d2 < near2 ? 0 : 1;
        const mesh = this.meshes[k][lod];
        const j = counts[k][lod];
        if (j >= mesh.instanceMatrix.count) continue;
        counts[k][lod]++;
        const a = mesh.instanceMatrix.array as Float32Array, o = j * 16;
        const fall = this.fallen.get(treeKey(t.key, i)) ?? this.bent.get(treeKey(t.key, i));
        if (fall) {
          // knocked over (#342): pivot at the base, crown towards (dx, dz)
          const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(fall.dz, 0, -fall.dx).normalize(), fall.angle)
            .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.seed[i] + (mv?.yaw ?? 0)));
          const m4 = new THREE.Matrix4().compose(new THREE.Vector3(px, py - 0.15, pz), q,
            new THREE.Vector3(t.r[i], t.h[i], t.r[i]));
          a.set(m4.elements, o);
        } else {
          // rotation about Y and scale, written straight into the instance buffer
          const seed = t.seed[i] + (mv?.yaw ?? 0), c = Math.cos(seed) * t.r[i], sn = Math.sin(seed) * t.r[i];
          a[o] = c; a[o + 1] = 0; a[o + 2] = -sn; a[o + 3] = 0;
          a[o + 4] = 0; a[o + 5] = t.h[i]; a[o + 6] = 0; a[o + 7] = 0;
          a[o + 8] = sn; a[o + 9] = 0; a[o + 10] = c; a[o + 11] = 0;
          a[o + 12] = px; a[o + 13] = py - 0.15; a[o + 14] = pz; a[o + 15] = 1;
        }
        const ca = mesh.instanceColor!.array as Float32Array;
        ca[j * 3] = t.rgb[i * 3]; ca[j * 3 + 1] = t.rgb[i * 3 + 1]; ca[j * 3 + 2] = t.rgb[i * 3 + 2];
      }
    }
    for (let k = 0; k < 3; k++) for (let lod = 0; lod < 2; lod++) {
      const m = this.meshes[k][lod];
      m.count = counts[k][lod];
      uploadInstances(m.instanceMatrix, m.count);
      if (m.instanceColor) uploadInstances(m.instanceColor, m.count);
    }
  }

  get drawn(): number { return this.meshes.flat().reduce((a, m) => a + m.count, 0); }
}

// ----------------------------------------------------------------------------- boats

/** Unit boat: length 1 along -z (bow at z = -0.5), waterline at y = 0. */
function hullGeometry(): THREE.BufferGeometry {
  const st = 14;
  const pos: number[] = [], col: number[] = [];
  const station = (i: number) => {
    const t = i / (st - 1);            // 0 stern .. 1 bow
    const z = 0.5 - t;
    const w = 0.165 * Math.pow(Math.min(1, (1 - t) * 2.4), 0.55) * (t < 0.05 ? 0.92 : 1) + 0.002;
    const top = 0.11 + 0.035 * t * t;  // sheer rises to the bow
    const keel = -0.05 * (1 - Math.pow(t, 3));
    return { z, w, top, keel };
  };
  const tri = (a: number[], b: number[], c: number[], rgb: number[]) => { pos.push(...a, ...b, ...c); col.push(...rgb, ...rgb, ...rgb); };
  const hull = [1, 1, 1], stripe = [0.75, 0.75, 0.78], deck = [0.78, 0.7, 0.58], bottom = [0.55, 0.2, 0.18];
  for (let i = 0; i < st - 1; i++) {
    const a = station(i), b = station(i + 1);
    for (const sgn of [1, -1]) {
      const aT = [sgn * a.w, a.top, a.z], bT = [sgn * b.w, b.top, b.z];
      const aM = [sgn * a.w * 0.92, 0.02, a.z], bM = [sgn * b.w * 0.92, 0.02, b.z];
      const aK = [0, a.keel, a.z], bK = [0, b.keel, b.z];
      const o = sgn > 0;
      if (o) { tri(aT, aM, bT, hull); tri(bT, aM, bM, hull); tri(aM, aK, bM, bottom); tri(bM, aK, bK, bottom); }
      else { tri(aT, bT, aM, hull); tri(bT, bM, aM, hull); tri(aM, bM, aK, bottom); tri(bM, bK, aK, bottom); }
    }
    tri([-a.w, a.top - 0.01, a.z], [a.w, a.top - 0.01, a.z], [b.w, b.top - 0.01, b.z], deck);
    tri([-a.w, a.top - 0.01, a.z], [b.w, b.top - 0.01, b.z], [-b.w, b.top - 0.01, b.z], deck);
  }
  const s0 = station(0); // transom
  tri([s0.w, s0.top, s0.z], [-s0.w, s0.top, s0.z], [0, s0.keel, s0.z], stripe);
  // small cabin
  const cabin = new THREE.BoxGeometry(0.17, 0.07, 0.22).toNonIndexed();
  cabin.translate(0, 0.14, 0.02);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const cc = new Float32Array(cabin.getAttribute('position').count * 3).fill(0.93);
  cabin.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  cabin.deleteAttribute('uv');
  cabin.deleteAttribute('normal');
  const merged = mergeGeometries([g, cabin]);
  merged.computeVertexNormals();
  return merged;
}

const HULL_COLORS = [0xf4f4f2, 0xf4f4f2, 0xf0efe9, 0x1f3d6b, 0xf4f4f2, 0x8a1f1f, 0x2a6f8a];

export class Boats {
  readonly group = new THREE.Group();
  private hulls: THREE.InstancedMesh;
  private masts: THREE.InstancedMesh;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private col = new THREE.Color();

  constructor(private boats: Boat[]) {
    const hullMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
    this.hulls = new THREE.InstancedMesh(hullGeometry(), hullMat, boats.length);
    boats.forEach((b, i) => this.hulls.setColorAt(i, this.col.setHex(HULL_COLORS[b.c % HULL_COLORS.length])));
    const sails = boats.filter((b) => b.sail);
    const mastGeo = new THREE.CylinderGeometry(0.06, 0.08, 1, 5);
    mastGeo.translate(0, 0.5, 0);
    this.masts = new THREE.InstancedMesh(mastGeo, new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: 0.4, metalness: 0.6 }), Math.max(sails.length, 1));
    this.masts.count = sails.length;
    for (const m of [this.hulls, this.masts]) { m.castShadow = false; m.receiveShadow = true; m.frustumCulled = false; this.group.add(m); }
    this.update(0);
  }

  /** Bobbing boats within 650 m of (x, z); the rest are not drawn at all (there are a thousand
   * moored around the island, and the instanced mesh has no frustum culling of its own). */
  update(t: number, x = 0, z = 0) {
    let j = 0, i = 0;
    const s = new THREE.Vector3(), p = new THREE.Vector3();
    for (const b of this.boats) {
      if (Math.hypot(b.x - x, b.z - z) > 650) continue;
      const ph = b.x * 0.37 + b.z * 0.21;
      const heave = Math.sin(t * 1.1 + ph) * 0.06;
      this.e.set(Math.sin(t * 0.9 + ph) * 0.015, b.yaw, Math.sin(t * 1.3 + ph * 1.7) * 0.03, 'YXZ');
      this.q.setFromEuler(this.e);
      p.set(b.x, heave, b.z);
      s.setScalar(b.len);
      this.m4.compose(p, this.q, s);
      // The nearby boats are compacted into the first slots, so a boat's slot
      // changes as others cross the 650 m cut: write its colour with its
      // matrix, or it would take the colour of whoever held the slot before.
      this.hulls.setMatrixAt(i, this.m4);
      this.hulls.setColorAt(i, this.col.setHex(HULL_COLORS[b.c % HULL_COLORS.length]));
      i++;
      if (b.sail) {
        p.set(b.x, heave + 0.1 * b.len, b.z);
        s.set(1, b.len * 1.25, 1);
        this.m4.compose(p, this.q, s);
        this.masts.setMatrixAt(j++, this.m4);
      }
    }
    this.hulls.count = i;
    this.masts.count = j;
    for (const m of [this.hulls, this.masts]) uploadInstances(m.instanceMatrix, m.count);
    if (this.hulls.instanceColor) uploadInstances(this.hulls.instanceColor, this.hulls.count);
  }
}
