import * as THREE from 'three';

/** Outlines where a community model has laid its own paving (a model's `ground_cut`):
 * neither the hero ground paving nor the detailed terrain inside them is drawn, so the
 * old surface, which follows the DTM and undulates above the model's flat slab/road,
 * cannot poke through it (Via Garibaldi mouth, owner audit 2026-12-12: terrain at
 * 1.16 m over the 0.96 m sanpietrini at the south edge). Filled by setPavingCuts once
 * the models are known (main.ts); the uniform objects are shared, so it works whether
 * a material is built before or after. */
export const PAV_CUT_PTS = 96, PAV_CUTS = 8;
export const pavingCuts = {
  uPavCutN: { value: 0 },
  uPavCutEnd: { value: new Array(PAV_CUTS).fill(0) },
  uPavCut: { value: Array.from({ length: PAV_CUT_PTS }, () => new THREE.Vector2()) },
};
export function setPavingCuts(rings: [number, number][][]) {
  let k = 0, n = 0;
  for (const r of rings) {
    if (n >= PAV_CUTS || k + r.length > PAV_CUT_PTS) break;
    for (const [x, z] of r) pavingCuts.uPavCut.value[k++].set(x, z);
    pavingCuts.uPavCutEnd.value[n++] = k;
  }
  pavingCuts.uPavCutN.value = n;
}

/** Quay edges (hero planes' `quay` segments, filled by Terrain.addPlanes): the detailed terrain
 * is not drawn on the seaward side of them above the waterline. Sinking the seaward grid vertices
 * below the sea (terrain.ts carve) is not enough on its own: the ~2 m terrain triangles cross the
 * edge, joining deck-height vertices to sunk ones, and the inclined orthophoto flap between the
 * edge and the waterline spilled over the water as dark triangles along the pier (owner, #357,
 * twice). The fragment is the only place the true edge can be cut. Segments run with the deck on
 * their right (cross > 0 is the deck side); below the waterline the terrain is the seabed and
 * stays. The uniform objects are shared, so materials built before the planes arrive still work. */
export const QUAY_SEGS = 16;
export const quayCuts = {
  uQuayN: { value: 0 },
  uQuaySeg: { value: Array.from({ length: QUAY_SEGS }, () => new THREE.Vector4()) },
};
const quaySegList: [number, number, number, number][] = [];
export function setQuayCuts(segs: [number, number, number, number][]) {
  for (const s of segs) {
    if (quaySegList.length >= QUAY_SEGS) break;
    if (!quaySegList.some((q) => q.every((v, i) => v === s[i]))) quaySegList.push(s);
  }
  quaySegList.forEach((s, i) => quayCuts.uQuaySeg.value[i].set(s[0], s[1], s[2], s[3]));
  quayCuts.uQuayN.value = quaySegList.length;
}

/** The same test in plain TypeScript (the GLSL below mirrors it): is (x, y, z) a terrain fragment
 * on the seaward side of a quay edge, above the waterline, close enough to the edge to be one of
 * the crossing triangles' flaps (grid step ~2 m, so 3 m covers the whole flap)? */
export function quayFlap(x: number, y: number, z: number,
  segs: [number, number, number, number][] = quaySegList): boolean {
  if (y <= -0.05) return false;
  for (const [x0, z0, x1, z1] of segs) {
    const ex = x1 - x0, ez = z1 - z0, l2 = ex * ex + ez * ez || 1e-9;
    if (ex * (z - z0) - ez * (x - x0) >= 0) continue;              // deck side (or on the line)
    const u = ((x - x0) * ex + (z - z0) * ez) / l2;
    if (u < -0.02 || u > 1.02) continue;
    if (Math.hypot(x - (x0 + ex * u), z - (z0 + ez * u)) < 3.0) return true;
  }
  return false;
}

/** GLSL: uniform declarations + quay-flap test, for fragment shaders. Mirrors quayFlap(). */
export const QUAY_CUT_GLSL = `
uniform int uQuayN; uniform vec4 uQuaySeg[${QUAY_SEGS}];
bool quayFlap(vec3 p) {
  if (p.y <= -0.05) return false;
  for (int i = 0; i < ${QUAY_SEGS}; i++) {
    if (i >= uQuayN) break;
    vec2 a = uQuaySeg[i].xy, e = uQuaySeg[i].zw - a, d = p.xz - a;
    if (e.x * d.y - e.y * d.x >= 0.0) continue;
    float u = dot(d, e) / max(dot(e, e), 1e-9);
    if (u < -0.02 || u > 1.02) continue;
    if (length(d - e * u) < 3.0) return true;
  }
  return false;
}`;

/** GLSL: uniform declarations + point-in-rings test, for fragment shaders. */
export const PAV_CUT_GLSL = `
uniform int uPavCutN; uniform int uPavCutEnd[${PAV_CUTS}]; uniform vec2 uPavCut[${PAV_CUT_PTS}];
bool inPavCuts(vec2 p) {
  int start = 0;
  for (int z = 0; z < ${PAV_CUTS}; z++) {
    if (z >= uPavCutN) break;
    int end = uPavCutEnd[z];
    bool inside = false;
    for (int i = 0; i < ${PAV_CUT_PTS}; i++) {
      if (i < start) continue;
      if (i >= end) break;
      vec2 a = uPavCut[i], b = uPavCut[i + 1 < end ? i + 1 : start];
      if ((a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    if (inside) return true;
    start = end;
  }
  return false;
}`;
