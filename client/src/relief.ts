/**
 * Relief for the surfaces drawn by shaders (pavements: props.ts pavingMaterial; walls: buildings.ts): the height
 * each shader already knows (the joints of its pattern, the brightness of its photo) bends the normal through its
 * screen-space slope, as a bump map would, so the sun picks out setts, mortar and ashlar courses and they stop
 * looking printed on a flat sheet. Free of textures and geometry; faded out with distance by the caller (where it
 * would only shimmer) and switched off on the low quality tier (relief.value = 0).
 */
export const relief = { value: 1 };

export const RELIEF_GLSL = /* glsl */`
uniform float uRelief;
// three's perturbNormalArb (bumpmap_pars_fragment): the normal bent by the screen-space slope of a height
vec3 reliefNormal(vec3 pos, vec3 n, float h, float strength, float face) {
  vec2 dH = vec2(dFdx(h), dFdy(h)) * strength * uRelief;
  vec3 sx = normalize(dFdx(pos)), sy = normalize(dFdy(pos));
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * face;
  vec3 grad = sign(det) * (dH.x * r1 + dH.y * r2);
  return normalize(abs(det) * n - grad);
}`;
