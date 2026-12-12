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
