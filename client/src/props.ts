import * as THREE from 'three';
import { partsOf, propInstances, type InstancedTemplate } from './instances';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gltfLoader, loadKtx2 } from './gltf';
import { BASE, worldUrl } from './world';
import { relief, RELIEF_GLSL } from './relief';
import { PAV_CUT_GLSL, pavingCuts } from './cuts';
import { nodeMaterial } from './backend';

/** Deterministic random numbers. */
export function rng(seed: number) {
  let s = Math.abs(Math.floor(seed)) % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const merge = (gs: THREE.BufferGeometry[]) =>
  mergeGeometries(gs.map((g) => { for (const k of ['uv', 'uv1']) if (g.getAttribute(k) && !gs.every((x) => x.getAttribute(k))) g.deleteAttribute(k); return g.index ? g.toNonIndexed() : g; }));

// ----------------------------------------------------------------------------- paving

/**
 * Paving drawn by the hero ground meshes. COLOR_0.a = pattern, uv = metres (rotated per surface):
 * 1.0 granite squares, .90 porphyry setts, .78 cubetti, .67 gravel, .55 concrete, .47 basalt slabs, .39 zebra,
 * .59 asphalt, .31 grass, .24/.16 terrazzo (grey / pink by colour), .08 porphyry cubetti in fan arcs.
 */
const texCache = new Map<string, THREE.Texture>();
/** Leaf clusters cut from the owner's photo of the ficus (IMG_4163), for every ficus crown. */
export function photoLeaves(): THREE.Texture { return photoTex('ficus_foglie.png'); }
function photoTex(name: string): THREE.Texture {
  let t = texCache.get(name);
  if (!t) {
    t = new THREE.TextureLoader().load(worldUrl(`${import.meta.env.BASE_URL}textures/${name}`));
    if (!name.endsWith('.png')) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 16;   // clamped by three.js to the GPU maximum
    texCache.set(name, t);
  }
  return t;
}
/**
 * The two 2048 px paving photos, the porphyry setts of the waterfront (the owner's photo IMG_4126, perspective-corrected
 * and made seamless, one tile = 0.85 m, about 7 setts) and the terrazzo, are 22 MB each on the card as JPEGs. The
 * published game also has them as KTX2 (vite.config.ts, scripts/ktx2_textures.mjs), 3-6 MB, their rows flipped as the
 * JPEGs' are, about as big to download. The paving's shaders read each through one shared uniform: in the published
 * game it holds the photo's average colour for the moment the KTX2 copy takes to arrive, then that copy (the JPEG if
 * it is missing); in development the JPEG.
 */
const KTX2_PHOTOS: Record<string, number> = { 'porfido.jpg': 0x827c75, 'graniglia.jpg': 0xa58f89 };
const photoUniforms = new Map<string, { value: THREE.Texture }>();
function photoUniform(name: string): { value: THREE.Texture } {
  let u = photoUniforms.get(name);
  if (u) return u;
  const average = KTX2_PHOTOS[name];
  if (!import.meta.env.PROD || average === undefined) {
    u = { value: photoTex(name) };
  } else {
    const c = new THREE.Color(average), stand = new THREE.DataTexture(new Uint8Array([c.r * 255, c.g * 255, c.b * 255, 255]), 1, 1);
    stand.colorSpace = THREE.SRGBColorSpace;
    stand.needsUpdate = true;
    const uniform = u = { value: stand as THREE.Texture };
    loadKtx2(`${import.meta.env.BASE_URL}textures/${name.replace(/\.jpg$/, '.ktx2')}`).then((k) => {
      k.wrapS = k.wrapT = THREE.RepeatWrapping;
      k.colorSpace = THREE.SRGBColorSpace;
      k.anisotropy = 16;
      return k as THREE.Texture;
    }).catch(() => photoTex(name)).then((t) => { uniform.value = t; stand.dispose(); });
  }
  photoUniforms.set(name, u);
  return u;
}

export function pavingMaterial(): THREE.MeshStandardMaterial {
  const node = nodeMaterial('paving', {
    textures: {
      porfido: photoUniform('porfido.jpg'), graniglia: photoUniform('graniglia.jpg'),
      asfalto: { value: photoTex('asfalto.jpg') }, lamieraR: { value: photoTex('lamiera_ruggine.jpg') },
      lamieraG: { value: photoTex('lamiera_grigia.jpg') }, marciapiede: { value: photoTex('marciapiede.jpg') },
      cordolo: { value: photoTex('cordolo.jpg') }, ciottoli: { value: photoTex('ciottoli.jpg') },
      lastre: { value: photoTex('lastre_solferino.jpg') }, fascia: { value: photoTex('fascia_granito.jpg') },
      grata: { value: photoTex('grata.jpg') },
    },
    cuts: pavingCuts, relief,
  });
  if (node) return node as THREE.MeshStandardMaterial;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uPorfido = photoUniform('porfido.jpg');
    sh.uniforms.uGraniglia = photoUniform('graniglia.jpg');
    sh.uniforms.uAsfalto = { value: photoTex('asfalto.jpg') };
    sh.uniforms.uLamieraR = { value: photoTex('lamiera_ruggine.jpg') };
    sh.uniforms.uLamieraG = { value: photoTex('lamiera_grigia.jpg') };
    sh.uniforms.uMarciapiede = { value: photoTex('marciapiede.jpg') };
    sh.uniforms.uCordolo = { value: photoTex('cordolo.jpg') };
    sh.uniforms.uCiottoli = { value: photoTex('ciottoli.jpg') };
    sh.uniforms.uLastreS = { value: photoTex('lastre_solferino.jpg') };
    sh.uniforms.uFasciaG = { value: photoTex('fascia_granito.jpg') };
    sh.uniforms.uGrata = { value: photoTex('grata.jpg') };
    sh.uniforms.uRelief = relief;
    Object.assign(sh.uniforms, pavingCuts);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPv; varying float vPk; varying vec3 vPw;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPv = uv; vPk = color.a; vPw = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vPv; varying float vPk; varying vec3 vPw;
uniform sampler2D uPorfido; uniform sampler2D uGraniglia; uniform sampler2D uAsfalto; uniform sampler2D uLamieraR; uniform sampler2D uLamieraG;
uniform sampler2D uMarciapiede; uniform sampler2D uCordolo;
uniform sampler2D uCiottoli; uniform sampler2D uLastreS; uniform sampler2D uFasciaG; uniform sampler2D uGrata;
${PAV_CUT_GLSL}
// v across a strip of width w: 0 on the edge the photo starts from, mirrored (not clamped) past the far edge
float across(float v, float w) { return clamp(1.0 - abs(mod(v / w, 2.0) - 1.0), 0.004, 0.996); }
float ph(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float pn(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(ph(i), ph(i + vec2(1, 0)), u.x), mix(ph(i + vec2(0, 1)), ph(i + vec2(1, 1)), u.x), u.y); }
float gAA = 0.0; // pattern metres per pixel, set once per fragment (outside the branches)
// relief (relief.ts): the pattern's joints (0 in the joint, 1 on the stone) and a photo's brightness (-1: none)
float gJ = 1.0, gPhoto = -1.0, gFine = 1.0;
${RELIEF_GLSL}
// tile joints, anti-aliased: widened to the pixel footprint and faded out once thinner than a pixel
float joints(vec2 f, vec2 size, float w) {
  vec2 d = min(f, 1.0 - f) * size;
  float m = smoothstep(0.0, w + gAA, min(d.x, d.y));
  return mix(m, 1.0 - 0.5 * w / max(gAA, w), smoothstep(w, 3.0 * w, gAA));
}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (uPavCutN > 0 && inPavCuts(vPw.xz)) discard;`)
      .replace('#include <color_fragment>', `diffuseColor.rgb *= pow(vColor.rgb, vec3(2.2));
diffuseColor.a = 1.0;
{
  vec2 p = vPv;
  float k = vPk;
  gAA = max(fwidth(vPv.x), fwidth(vPv.y));
  float dist = length(vPw - cameraPosition);
  float fine = 1.0 - smoothstep(30.0, 120.0, dist);
  float tone = 1.0, j = 1.0;
  vec3 mortar = vec3(0.0);   // > 0: light mortar colour shown in the joints instead of darkening
  // first stretch of Via Solferino, the contributor's photo of December 2026 (assets/src/tex_solferino.py): textures
  // as they are for the colour #808080; v = 0 on the strip's edge given by the surface offset
  if (abs(k - 0.1333) < 0.002) {         // river cobbles in mortar (34): 2.08 m along, 2.27 m across (east edge at v = 0)
    diffuseColor.rgb = texture2D(uCiottoli, vec2(p.x / 2.08, 1.0 - across(p.y, 2.27))).rgb * (diffuseColor.rgb / vec3(0.2195));
    gPhoto = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) / 0.2195;
  } else if (abs(k - 0.1804) < 0.002) {  // grey stone slabs (46): 2.98 m along, 1.27 m from the granite band (v = 0)
    diffuseColor.rgb = texture2D(uLastreS, vec2(p.x / 2.98, across(p.y, 1.267))).rgb * (diffuseColor.rgb / vec3(0.2195));
    gPhoto = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) / 0.2195;
  } else if (abs(k - 0.1961) < 0.002) {  // granite band (50): slabs of 0.9 m, 4.28 m along, 21 cm (pavement side at v = 0)
    diffuseColor.rgb = texture2D(uFasciaG, vec2(p.x / 4.28, 1.0 - across(p.y, 0.21))).rgb * (diffuseColor.rgb / vec3(0.2195));
    gPhoto = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) / 0.2195;
  } else if (abs(k - 0.3608) < 0.002) {  // steel drain grate (92): 0.55 m modules of bars, 0.665 m deep (north edge at v = 0)
    diffuseColor.rgb = texture2D(uGrata, vec2(p.x / 1.1, 1.0 - across(p.y, 0.665))).rgb * (diffuseColor.rgb / vec3(0.2195));
    gPhoto = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) / 0.2195;
  } else if (abs(k - 0.2588) < 0.002) {  // old-town pavement (66): rectangular porphyry setts, the contributor's photo
    // (December 2026), one tile 1.1 m along the street x 1.0 m across; v = 0 on the house front, so the courses
    // run from the wall to the kerb; tinted by the surface colour relative to #8f8b86 (the photo as it is). Where a
    // house front is not parallel to the street, v leaves 0..1: mirrored, not clamped (clamping smears the edge row)
    vec2 t = vec2(p.x / 1.1, 1.0 - clamp(1.0 - abs(mod(p.y, 2.0) - 1.0), 0.002, 0.998));
    vec3 ph0 = texture2D(uMarciapiede, t).rgb;
    diffuseColor.rgb = ph0 * (diffuseColor.rgb / vec3(0.2801, 0.2632, 0.2428));
    gPhoto = dot(ph0, vec3(0.3, 0.59, 0.11)) / 0.265;
  } else if (abs(k - 0.2745) < 0.002) {  // granite kerb strip (70) between the pavement and the cubetti, same photo;
    // one tile 1.8 m along x 0.15 m across, v = 0 on the pavement side
    vec2 t = vec2(p.x / 1.8, 1.0 - clamp(1.0 - abs(mod(p.y / 0.15, 2.0) - 1.0), 0.01, 0.99));
    vec3 ph0 = texture2D(uCordolo, t).rgb;
    diffuseColor.rgb = ph0 * (diffuseColor.rgb / vec3(0.2801, 0.2632, 0.2428));
    gPhoto = dot(ph0, vec3(0.3, 0.59, 0.11)) / 0.265;
  } else if (abs(k - 0.102) < 0.002) {   // sanpietrini (26): porphyry cubes of about 10 cm in fan arcs, as in the same
    // photo: rounded and slightly uneven stones, some redder, in a wide light-grey mortar
    vec2 c = p / 1.6; vec2 ci = floor(c); vec2 cf = (fract(c) - vec2(0.5, 0.0)) * 1.6;
    float r = length(cf + vec2(0.0, 0.3));
    float ring = r / 0.1;
    vec2 q = vec2(atan(cf.x, cf.y + 0.3) * r / 0.1 + 0.5 * mod(floor(ring), 2.0), ring);
    vec2 id = floor(q) + ci * 17.0;
    vec2 jit = vec2(ph(id + 1.7), ph(id + 5.3)) - 0.5;
    float hs = 0.43 - 0.06 * ph(id + 9.1);                    // half the stone, in stone units (joint ~1.5 cm)
    vec2 dd = abs(fract(q) - 0.5 - jit * 0.08) - (hs - 0.14);
    float sd = (length(max(dd, 0.0)) + min(max(dd.x, dd.y), 0.0) - 0.14) * 0.1;   // metres from the stone's edge
    j = smoothstep(0.0, 0.003 + gAA, -sd);
    tone = 0.7 + 0.45 * ph(id) + 0.08 * (ph(floor(p * 120.0)) - 0.5) * fine;
    diffuseColor.rgb *= mix(vec3(1.0), vec3(1.1, 0.95, 0.9), step(0.65, ph(id + 2.2)));
    mortar = vec3(0.64, 0.62, 0.57);
  } else if (k > 0.95) {            // granite: 50 cm squares (laid at the surface angle), speckled, thin dark joints
    vec2 q = p / 0.5;
    j = joints(fract(q), vec2(0.5), 0.008);
    float speck = ph(floor(p * 140.0)) * fine;
    tone = 0.9 + 0.12 * ph(floor(q)) + 0.18 * (speck - 0.5) + 0.04 * pn(p * 3.0);
    vec2 b = abs(fract(p / 6.0 + 0.5) - 0.5) * 6.0;
    if (min(b.x, b.y) < 0.06) { diffuseColor.rgb *= vec3(0.45); j = 1.0; }
  } else if (k > 0.86) {     // porphyry setts: the owner's photo (IMG_4126) as a seamless texture, 0.85 m tile
    // tinted by the surface colour relative to #8f8b86 (the photo as it is)
    vec3 ph0 = texture2D(uPorfido, p / 0.85).rgb;
    diffuseColor.rgb = ph0 * (diffuseColor.rgb / vec3(0.2801, 0.2632, 0.2428));
    gPhoto = dot(ph0, vec3(0.3, 0.59, 0.11)) / 0.265;
  } else if (k > 0.72) {     // cubetti 10 cm, slightly irregular courses, light mortar; basalt bands every 2.6 m
    vec2 q = p / 0.1; q.x += 0.5 * ph(vec2(floor(q.y), 4.0)) + 0.06 * sin(q.y * 0.7);
    j = joints(fract(q), vec2(0.1), 0.011);
    tone = 0.78 + 0.38 * ph(floor(q)) + 0.08 * (ph(floor(p * 120.0)) - 0.5) * fine;
    mortar = vec3(0.6, 0.58, 0.54);
    float band = abs(fract(p.y / 2.6) - 0.5) * 2.6;
    if (band < 0.2) { diffuseColor.rgb = vec3(0.12, 0.12, 0.12); mortar = vec3(0.0); tone = 0.9 + 0.2 * ph(floor(p / vec2(0.45, 0.4))); j = joints(fract(p / vec2(0.45, 0.4)), vec2(0.45, 0.4), 0.01); }
  } else if (k > 0.6) {      // gravel
    tone = 0.85 + 0.25 * ph(floor(p * 60.0)) * fine + 0.1 * pn(p * 3.0);
  } else if (k > 0.57) {     // asphalt: ambientCG Asphalt031 (CC0), 3 m tile, tinted by the surface colour; slow patches
    vec3 ph0 = texture2D(uAsfalto, p / 3.0).rgb;
    diffuseColor.rgb = ph0 * (diffuseColor.rgb / vec3(0.47, 0.47, 0.46));
    gPhoto = dot(ph0, vec3(0.3, 0.59, 0.11)) / 0.47;
    tone = 0.94 + 0.08 * pn(p * 0.35);
    // oil stains where cars stand, and in places a few hairline cracks (low: they take the relief too)
    tone *= 1.0 - 0.3 * smoothstep(0.6, 0.82, pn(p * 0.45 + 13.0));
    float crack = (1.0 - smoothstep(0.0, 0.01 + gAA, abs(pn(p * 0.8 + 5.0) - 0.5))) * step(0.6, pn(p * 0.15 + 3.0)) * fine;
    tone *= 1.0 - 0.5 * crack;
    j = 1.0 - crack;
  } else if (k > 0.5) {      // concrete with joints every 4 m, stains and a few hairline cracks
    vec2 f = fract(p / 4.0);
    float crack = (1.0 - smoothstep(0.0, 0.008 + gAA, abs(pn(p * 0.9 + 2.0) - 0.5))) * step(0.62, pn(p * 0.2 + 8.0)) * fine;
    j = min(joints(f, vec2(4.0), 0.02), 1.0 - crack);
    tone = (0.9 + 0.12 * pn(p * 0.7) + 0.05 * pn(p * 11.0) * fine) * (1.0 - 0.18 * smoothstep(0.62, 0.85, pn(p * 0.5 + 21.0)));
  } else if (k > 0.43) {     // basalt slabs 30 x 50 cm in rows (photo 4128)
    vec2 q = p / vec2(0.5, 0.3); q.x += 0.5 * ph(vec2(floor(q.y), 9.0));
    j = joints(fract(q), vec2(0.5, 0.3), 0.01);
    tone = 0.85 + 0.25 * ph(floor(q)) + 0.08 * (ph(floor(p * 80.0)) - 0.5) * fine;
  } else if (k > 0.35) {     // zebra stripes 50 cm on, 50 cm off
    if (fract(p.x / 1.0) > 0.5) discard;
    tone = 0.95 + 0.05 * pn(p * 6.0);
  } else if (k > 0.325) {    // steel plate of the ferry ramp: the owner's photo IMG_4224, rusty steel with scratches and
    // worn grey steel where the wheels run (2.4 x 1.2 m tiles, blended by a slow noise), welded seams every 2.4 m.
    // Rust stays dominant and dark (owner 2026-12-18, twice: "Non si vede la lastra di ferro"): the grey worn
    // steel only lightens patches, never takes over, and a warm tint keeps the plate clearly apart from the
    // pale porphyry square and the asphalt around it, in sun glare as well as in shade
    vec3 rust = texture2D(uLamieraR, p / vec2(2.4, 1.2)).rgb;
    vec3 grey = texture2D(uLamieraG, (p + vec2(0.7, 0.3)) / vec2(2.4, 1.2)).rgb;
    diffuseColor.rgb = mix(rust, grey, 0.45 * smoothstep(0.55, 0.85, pn(p * 0.3))) * vec3(1.1, 0.65, 0.45);
    gPhoto = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) / 0.16;
    vec2 sq = abs(fract(p / vec2(2.4, 1.2) + 0.5) - 0.5) * vec2(2.4, 1.2);
    if (min(sq.x, sq.y) < 0.018) diffuseColor.rgb *= 0.45;
  } else if (k > 0.28) {     // grass
    tone = 0.75 + 0.35 * pn(p * 2.5) + 0.2 * ph(floor(p * 40.0)) * fine;
  } else if (k > 0.13) {     // terrazzo slabs 40 x 40: the owner's photo IMG_4125 (3 x 3 slabs = 1.2 m), tinted by the
                             // surface colour relative to the base terrazzo #ccb1a5 (rose and light grey rows)
    vec3 ref = vec3(0.604, 0.434, 0.381);
    vec3 ph0 = texture2D(uGraniglia, p / 1.2).rgb;
    diffuseColor.rgb = ph0 * (diffuseColor.rgb / ref);
    gPhoto = dot(ph0, vec3(0.3, 0.59, 0.11)) / 0.48;
  } else if (k < 0.06) {     // cobbles: rounded dark stones of uneven size in grey mortar (photos 4106, 4109)
    vec2 q = p / 0.13;
    vec2 ci = floor(q), cf = fract(q);
    float dmin = 9.0, id = 0.0;
    for (int yy = -1; yy <= 1; yy++) for (int xx = -1; xx <= 1; xx++) {
      vec2 o = vec2(float(xx), float(yy));
      vec2 c = o + 0.2 + 0.6 * vec2(ph(ci + o), ph(ci + o + 7.3));
      float d = length(cf - c);
      if (d < dmin) { dmin = d; id = ph(ci + o + 3.1); }
    }
    j = mix(1.0, smoothstep(0.38, 0.3, dmin), fine);
    tone = 0.55 + 0.45 * id + 0.1 * (1.0 - dmin);
    mortar = vec3(0.5, 0.48, 0.45);
  } else {                   // porphyry cubetti in fan arcs ("coda di pavone"), wide light mortar (photo 4124)
    vec2 c = p / 1.8; vec2 ci = floor(c); vec2 cf = (fract(c) - vec2(0.5, 0.0)) * 1.8;
    cf.x += 0.9 * step(1.0, mod(ci.y, 2.0)) * sign(cf.x + 0.0001) * 0.0;
    float r = length(cf + vec2(0.0, 0.25));
    float ring = r / 0.095;
    float ang = atan(cf.x, cf.y + 0.25) * r / 0.095;
    vec2 q = vec2(ang + 0.5 * mod(floor(ring), 2.0), ring);
    j = joints(fract(q), vec2(0.095), 0.016);
    tone = 0.75 + 0.4 * ph(floor(q) + ci * 13.0) + 0.08 * (ph(floor(p * 110.0)) - 0.5) * fine;
    mortar = vec3(0.62, 0.6, 0.57);
  }
  gJ = j; gFine = fine;
  if (mortar.r > 0.0) {
    diffuseColor.rgb = mix(pow(mortar, vec3(2.2)), diffuseColor.rgb * tone, mix(1.0, j, fine));
    tone = 1.0; j = 1.0;
  }
  diffuseColor.rgb *= tone * mix(1.0, mix(0.45, 1.0, j), fine);
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
// mortar and cracks rougher, the top of worn stones a little smoother
roughnessFactor = clamp(roughnessFactor + 0.1 * (1.0 - gJ) - (gPhoto >= 0.0 ? 0.12 * (gPhoto - 1.0) : 0.0), 0.35, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
// relief (relief.ts): joints a couple of centimetres down, a photo's dark gaps lower than its light stones
normal = reliefNormal(-vViewPosition, normal, gJ * 0.6 + max(gPhoto, 0.0) * 0.9, gFine * 3.0, faceDirection);`);
  };
  return mat;
}

// ----------------------------------------------------------------------------- library assets

const loader = gltfLoader();
const library = new Map<string, Promise<THREE.Group>>();

function prepare(g: THREE.Group, night: { value: number }): THREE.Group {
  const swapped = new Map<THREE.Material, THREE.Material>();   // a shared lamp glass swaps once
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.receiveShadow = true;
    const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
    mats.forEach((mat, i) => {
      if (mat.name !== 'lamp_light') return;
      mat.emissive = new THREE.Color(0xffc27a);
      let node = swapped.get(mat);
      if (!node) {
        node = nodeMaterial('lamp-glass', { base: mat, night, gain: 2.4, tint: [1.0, 0.72, 0.42] });
        if (node) swapped.set(mat, node);
      }
      if (node) {
        if (Array.isArray(m.material)) m.material[i] = node; else m.material = node;
        return;
      }
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uNight = night;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vec3(1.0, 0.72, 0.42) * 2.4 * uNight;');
      };
    });
  });
  return g;
}

/** Loads assets/library/<name>.glb once, with its light copy <name>_lo.glb (about a third of the triangles,
 * built by assets/src/library.py) used beyond 35 m; lamp glass (material `lamp_light`) glows with `night`. */
export function libraryAsset(name: string, night: { value: number }): Promise<THREE.Object3D> {
  let p = library.get(name);
  if (!p) {
    p = Promise.all([loader.loadAsync(`${BASE}library/${name}.glb`),
      loader.loadAsync(`${BASE}library/${name}_lo.glb`).catch(() => undefined)]).then(([hi, lo]) => {
      const lod = new THREE.LOD();
      lod.addLevel(prepare(hi.scene, night), 0);
      if (lo) {
        const l = prepare(lo.scene, night);
        l.traverse((o) => { o.castShadow = false; });
        lod.addLevel(l, 35);
      }
      lod.autoUpdate = false;   // heroes.ts updates the LODs a few times a second, not every frame
      return lod as unknown as THREE.Group;
    });
    library.set(name, p);
  }
  return p.then((s) => s.clone());
}

const templates = new Map<string, Promise<InstancedTemplate>>();

/** Like libraryAsset, but the copy is drawn instanced (instances.ts): an empty proxy to place, rotate and hide, with
 * an invisible box of the asset's size. For the many fixed objects of the detailed areas. */
export function libraryInstance(name: string, night: { value: number }): Promise<THREE.Object3D> {
  let t = templates.get(name);
  if (!t) {
    t = libraryAsset(name, night).then((lod) => {
      const levels = (lod as unknown as THREE.LOD).levels ?? [];
      const hiRoot = levels[0]?.object ?? lod, loRoot = levels[1]?.object;
      const box = new THREE.Box3().setFromObject(hiRoot);
      return { hi: partsOf(hiRoot, true), lo: loRoot ? partsOf(loRoot, false) : [], box };
    });
    templates.set(name, t);
  }
  return t.then((tt) => propInstances.proxy(name, tt));
}

// ----------------------------------------------------------------------------- bark and leaves

const barkCache = new Map<string, THREE.Material>();
function barkMaterial(color: number, smooth = false): THREE.Material {
  const key = `${color}:${smooth}`;
  const cached = barkCache.get(key);
  if (cached) return cached;
  const bark = new THREE.MeshStandardMaterial({ color, roughness: smooth ? 0.75 : 0.95 });
  const node = nodeMaterial('bark', { base: bark, smooth });
  if (node) { barkCache.set(key, node); return node; }
  bark.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vBP;
float bh(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
${smooth ? 'diffuseColor.rgb *= 0.9 + 0.12 * bh(floor(vBP * vec3(4.0, 1.5, 4.0))) - 0.08 * step(0.93, bh(floor(vBP * 9.0)));'
    : 'float st = sin(atan(vBP.z, vBP.x) * 23.0 + vBP.y * 1.3) * 0.5 + 0.5; diffuseColor.rgb *= 0.82 + 0.16 * st + 0.08 * bh(floor(vBP * 7.0));'}`);
  };
  barkCache.set(key, bark);
  return bark;
}

const textures = new Map<string, THREE.Texture>();
const leafCardCache = new Map<string, THREE.MeshStandardMaterial>();
function leafCardMaterial(tex: THREE.Texture, roughness: number): THREE.MeshStandardMaterial {
  const key = `${tex.uuid}:${roughness}`;
  let m = leafCardCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, vertexColors: true, roughness });
    leafCardCache.set(key, m);
  }
  return m;
}
function canvasTexture(key: string, draw: (g: CanvasRenderingContext2D, r: () => number) => void): THREE.Texture {
  let t = textures.get(key);
  if (!t) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    draw(c.getContext('2d')!, rng(key.length * 97 + 13));
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    textures.set(key, t);
  }
  return t;
}


const palmFrond = () => canvasTexture('palm-frond', (g) => {
  // texture of a pinnate frond: rachis along x, leaflets at ±60° (u along the frond, v across)
  g.strokeStyle = 'rgb(120,120,60)'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(0, 128); g.lineTo(256, 128); g.stroke();
  for (let x = 4; x < 252; x += 5) {
    const len = 118 * Math.sin(Math.PI * (0.15 + 0.85 * x / 256)) ** 0.6;
    for (const s of [-1, 1]) {
      const k = 0.75 + 0.25 * Math.sin(x * 1.7 + s);
      g.strokeStyle = `rgb(${Math.round(78 * k)},${Math.round(108 * k)},${Math.round(52 * k)})`;
      g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(x, 128); g.lineTo(x + len * 0.45, 128 + s * len); g.stroke();
    }
  }
});

const fanLeaf = () => canvasTexture('fan-leaf', (g) => {
  // Chamaerops fan: ~28 stiff segments from the bottom centre
  for (let i = 0; i < 28; i++) {
    const a = Math.PI * (0.05 + 0.9 * i / 27);
    const k = 0.75 + 0.25 * Math.sin(i * 2.3);
    g.strokeStyle = `rgb(${Math.round(70 * k)},${Math.round(104 * k)},${Math.round(70 * k)})`;
    g.lineWidth = 6;
    g.beginPath(); g.moveTo(128, 250); g.lineTo(128 - Math.cos(a) * 120, 250 - Math.sin(a) * 240); g.stroke();
  }
});

const ivyLeaves = () => canvasTexture('ivy', (g, r) => {
  // creeper on the palm trunk (photo 12): mostly bronze and rust leaves, some green
  for (let i = 0; i < 130; i++) {
    const x = 10 + r() * 236, y = 10 + r() * 236, s = 9 + r() * 9;
    const t = r();
    const c = t < 0.45 ? [150, 90, 40] : t < 0.75 ? [120, 70, 35] : t < 0.9 ? [90, 100, 45] : [170, 120, 50];
    const k = 0.7 + r() * 0.4;
    g.fillStyle = `rgb(${Math.round(c[0] * k)},${Math.round(c[1] * k)},${Math.round(c[2] * k)})`;
    g.beginPath();
    for (let j = 0; j < 5; j++) {
      const a = j * Math.PI * 2 / 5 + r() * 0.3;
      g.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s);
      g.lineTo(x + Math.cos(a + 0.6) * s * 0.45, y + Math.sin(a + 0.6) * s * 0.45);
    }
    g.fill();
  }
});

/** Leaf cards scattered by `place` (returns centre and outward normal), as one mesh. */
function cards(count: number, size: number, tex: THREE.Texture, place: (i: number, o: THREE.Vector3, n: THREE.Vector3) => void,
  seed: number, opts: { roughness?: number; shadeIn?: number } = {}): THREE.Mesh {
  const r = rng(seed);
  const pos = new Float32Array(count * 12), nrm = new Float32Array(count * 12), uv = new Float32Array(count * 8), col = new Float32Array(count * 12);
  const idx: number[] = [];
  const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), o = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    place(i, o, n);
    e.set((r() - 0.5) * 2.4, r() * Math.PI * 2, (r() - 0.5) * 2.4);
    q.setFromEuler(e);
    const shade = (opts.shadeIn ?? 0.7) + (1 - (opts.shadeIn ?? 0.7)) * r();
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([cx, cy], j) => {
      v.set(cx * size * 0.5, cy * size * 0.5, 0).applyQuaternion(q).add(o);
      pos.set([v.x, v.y, v.z], (i * 4 + j) * 3);
      nrm.set([n.x, n.y, n.z], (i * 4 + j) * 3);
      uv.set([(cx + 1) / 2, (cy + 1) / 2], (i * 4 + j) * 2);
      col.set([shade, shade, shade], (i * 4 + j) * 3);
    });
    const b = i * 4;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.normalizeNormals();
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, leafCardMaterial(tex, opts.roughness ?? 0.8));
  m.castShadow = m.receiveShadow = true;
  return m;
}

// ----------------------------------------------------------------------------- trees

export interface PlantSpec { x: number; z: number; y: number; r: number; h: number; species?: string; crown?: number; dy?: number;
  /** lean of the whole tree, degrees from upright, towards lean_dir (radians from +x towards +z) */
  lean?: number; lean_dir?: number }

/** Ficus microcarpa of the waterfront row (photos 5, 6, 9): two or three smooth pale-grey trunks
 * forking low into many limbs, dense crown of small leaves, flat-ish dome. */
export function ficusMicrocarpa(t: PlantSpec, seed: number): THREE.Group {
  const r = rng(seed);
  const g = new THREE.Group();
  const wood: THREE.BufferGeometry[] = [];
  const crownBottom = t.crown ?? 2.9;
  const base = new THREE.CylinderGeometry(0.3, 0.5, 0.45, 16);
  base.translate(0, 0.18, 0);
  wood.push(base);
  const tips: THREE.Vector3[] = [];
  const stems = 2 + Math.floor(r() * 2);
  for (let i = 0; i < stems; i++) {
    const a = (i / stems) * Math.PI * 2 + r() * 0.8;
    const fork = new THREE.Vector3(Math.cos(a) * 0.45, 1.6 + r() * 0.5, Math.sin(a) * 0.45);
    wood.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.15, 0),
      new THREE.Vector3(Math.cos(a) * 0.12, fork.y * 0.55, Math.sin(a) * 0.12), fork]), 10, 0.19, 10, false));
    for (let j = 0; j < 2; j++) {
      const b = a + (j === 0 ? -0.5 : 0.5) + (r() - 0.5) * 0.4;
      // limbs stop inside the crown: they are only seen under it, as in the photos
      const end = new THREE.Vector3(Math.cos(b) * t.r * 0.45, crownBottom + 1.2 + r() * 0.8, Math.sin(b) * t.r * 0.45);
      const mid = fork.clone().lerp(end, 0.5).add(new THREE.Vector3(0, 0.25, 0));
      wood.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([fork, mid, end]), 10, 0.12, 8, false));
      tips.push(end);
    }
  }
  const wm = new THREE.Mesh(merge(wood), barkMaterial(0x9c978c, true));
  wm.geometry.computeVertexNormals();
  wm.castShadow = wm.receiveShadow = true;
  g.add(wm);
  // dense, slightly flattened dome from about 2.9 m to the top
  const crownC = new THREE.Vector3(0, (crownBottom + t.h) / 2, 0);
  const H = (t.h - crownBottom) / 2;
  g.add(cards(900, 2.0, photoLeaves(), (i, o, n) => {
    if (i % 5 === 0) {
      const tip = tips[Math.floor(r() * tips.length)];
      o.set((r() - 0.5) * 2.0, (r() - 0.3) * 1.0, (r() - 0.5) * 2.0).add(tip);
    } else {
      const th = r() * Math.PI * 2, el = Math.asin(r() * 2 - 1), rad = 0.7 + 0.3 * Math.sqrt(r());
      o.set(Math.cos(th) * Math.cos(el) * t.r * rad, Math.sin(el) * H * rad, Math.sin(th) * Math.cos(el) * t.r * rad).add(crownC);
    }
    n.copy(o).sub(crownC).normalize(); n.y += 0.4;
  }, seed + 1, { roughness: 0.6, shadeIn: 0.55 }));
  g.position.set(t.x, t.y - 0.05, t.z);
  if (t.lean) {                // leaning trunks (the row by Bar Napoleone): a shear, the base stays where it is
    const k = Math.tan(THREE.MathUtils.degToRad(t.lean)), d = t.lean_dir ?? 0;
    g.matrixAutoUpdate = false;
    g.matrix.compose(g.position, g.quaternion, g.scale).multiply(new THREE.Matrix4().makeShear(0, 0, k * Math.cos(d), k * Math.sin(d), 0, 0));
  }
  return g;
}

function palmCrown(g: THREE.Group, top: THREE.Vector3, fronds: number, len: number, seed: number) {
  const r = rng(seed);
  const tex = palmFrond();
  const geos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < fronds; i++) {
    const az = i * 2.39996 + r() * 0.2;              // golden angle
    const el = THREE.MathUtils.degToRad(70 - (i / fronds) * 110 + (r() - 0.5) * 12);
    const L = len * (0.8 + r() * 0.3);
    const segs = 10;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const dir = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const a = el - t * t * 0.75;                    // arching: the stiff fronds of a Phoenix bend only near the tip
      const d = L * t;
      const p = top.clone().add(dir.clone().multiplyScalar(Math.cos(el) * d * (1 - 0.15 * t))).add(new THREE.Vector3(0, Math.sin(a) * d * 0.9 - t * t * L * 0.12, 0));
      const w = 0.55 * Math.sin(Math.PI * (0.15 + 0.85 * t)) ** 0.6 + 0.05;
      const tilt = new THREE.Vector3(0, 0.35, 0);
      const pa = p.clone().add(side.clone().multiplyScalar(w)).add(tilt.clone().multiplyScalar(w));
      const pb = p.clone().sub(side.clone().multiplyScalar(w)).add(tilt.clone().multiplyScalar(w));
      pos.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
      uv.push(t, 1, t, 0);
      if (s > 0) { const b = (s - 1) * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    geos.push(geo.toNonIndexed());
  }
  const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.7 }));
  m.castShadow = m.receiveShadow = true;
  g.add(m);
}

/** Canary Island date palm (photo 16), optionally with the trunk wrapped in a creeper (photo 12). */
export function phoenixPalm(t: PlantSpec, seed: number, ivy: boolean): THREE.Group {
  const g = new THREE.Group();
  const trunkH = t.h - 2.2;
  const trunk = new THREE.CylinderGeometry(0.42, 0.5, trunkH, 18, 12);
  trunk.translate(0, trunkH / 2, 0);
  const trunkBase = new THREE.MeshStandardMaterial({ color: 0x8a7458, roughness: 0.95 });
  const tm = new THREE.Mesh(trunk, nodeMaterial('palm-trunk', { base: trunkBase }) ?? trunkBase);
  if (tm.material === trunkBase) trunkBase.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTP;')
      .replace('#include <color_fragment>', `#include <color_fragment>
vec2 dp = vec2(atan(vTP.z, vTP.x) * 2.2, vTP.y * 4.0);
vec2 f = fract(vec2(dp.x + dp.y, dp.x - dp.y) * 0.5);
diffuseColor.rgb *= 0.7 + 0.35 * smoothstep(0.0, 0.25, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));`);
  };
  tm.castShadow = tm.receiveShadow = true;
  g.add(tm);
  const head = new THREE.SphereGeometry(0.75, 14, 10);
  head.scale(1, 0.8, 1);
  head.translate(0, trunkH + 0.25, 0);
  const hm = new THREE.Mesh(head, new THREE.MeshStandardMaterial({ color: 0x9a8360, roughness: 1 }));
  g.add(hm);
  palmCrown(g, new THREE.Vector3(0, trunkH + 0.5, 0), 64, t.r * 1.25, seed);   // a full round head (IMG_4198, 4204)
  if (ivy) {
    const r = rng(seed + 3);
    g.add(cards(900, 0.65, ivyLeaves(), (_i, o, n) => {
      const a = r() * Math.PI * 2, y = Math.pow(r(), 0.85) * (trunkH - 0.6) + 0.2;
      const bulge = 0.5 + 0.22 * Math.sin(y * 1.7 + a * 2) + 0.12 * r();
      o.set(Math.cos(a) * bulge, y, Math.sin(a) * bulge);
      n.set(Math.cos(a), 0.2, Math.sin(a));
    }, seed + 5, { roughness: 0.75, shadeIn: 0.6 }));
  }
  g.position.set(t.x, t.y - 0.05, t.z);
  return g;
}

/** Clump of Mediterranean fan palms (photos 6, 10, 11): several slim trunks leaning out from one base. */
export function chamaeropsClump(t: PlantSpec, seed: number): THREE.Group {
  const r = rng(seed);
  const g = new THREE.Group();
  const trunks: THREE.BufferGeometry[] = [];
  const crowns: THREE.Vector3[] = [];
  const n = 4 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.6;
    const h = t.h * (0.55 + r() * 0.45);
    const lean = 0.35 + r() * 0.35;
    const top = new THREE.Vector3(Math.cos(a) * h * lean * 0.45, h, Math.sin(a) * h * lean * 0.45);
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15),
      new THREE.Vector3(Math.cos(a) * h * lean * 0.18, h * 0.5, Math.sin(a) * h * lean * 0.18), top]);
    trunks.push(new THREE.TubeGeometry(curve, 10, 0.13, 8, false));
    crowns.push(top);
  }
  const tm = new THREE.Mesh(merge(trunks), barkMaterial(0x5e5040));
  tm.geometry.computeVertexNormals();
  tm.castShadow = tm.receiveShadow = true;
  g.add(tm);
  const leaves: THREE.BufferGeometry[] = [];
  for (const c of crowns) {
    for (let k = 0; k < 16; k++) {
      const az = k * 2.39996, el = THREE.MathUtils.degToRad(75 - (k / 16) * 100);
      const dir = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
      const L = 0.9 + r() * 0.3;
      const plane = new THREE.PlaneGeometry(L * 1.1, L);
      plane.translate(0, L / 2 + 0.35, 0);       // fan above its petiole
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      plane.applyQuaternion(quat);
      plane.translate(c.x, c.y, c.z);
      leaves.push(plane.toNonIndexed());
    }
  }
  const lm = new THREE.Mesh(mergeGeometries(leaves), new THREE.MeshStandardMaterial({ map: fanLeaf(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.75 }));
  lm.castShadow = lm.receiveShadow = true;
  g.add(lm);
  g.position.set(t.x, t.y - 0.05, t.z);
  return g;
}

/** Washingtonia of the lungomare (owner's photos IMG_4155, 4156): straight trunk wider at the foot, a shaggy
 * skirt of dry leaf bases under the crown, a round head of large stiff fans on long petioles. */
export function washingtonia(t: PlantSpec, seed: number): THREE.Group {
  const r = rng(seed);
  const g = new THREE.Group();
  const H = t.h, top = H - 0.4;
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const y = (i / 16) * top;
    const k = y / top;
    const rad = 0.24 + 0.16 * Math.exp(-k * 9) + 0.03 * Math.sin(k * 40) * (k < 0.5 ? 1 : 0) + (k > 0.45 ? 0.08 * (k - 0.45) : 0);
    prof.push(new THREE.Vector2(rad, y));
  }
  const trunk = new THREE.Mesh(new THREE.LatheGeometry(prof, 12), barkMaterial(0x6d6458));
  trunk.castShadow = trunk.receiveShadow = true;
  g.add(trunk);
  // skirt: dry leaf bases hanging down, from 45 % of the height to the crown
  const skirt: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 140; i++) {
    const y = top * (0.45 + 0.5 * r()), a = r() * Math.PI * 2;
    const w = 0.28 + r() * 0.15, l = 0.45 + r() * 0.35;
    const p = new THREE.PlaneGeometry(w, l);
    p.translate(0, -l / 2, 0);
    p.rotateX(0.35 + r() * 0.4);
    p.rotateY(a);
    p.translate(Math.sin(a) * (0.3 + 0.06 * r()), y, Math.cos(a) * (0.3 + 0.06 * r()));
    skirt.push(p.toNonIndexed());
  }
  const sm = new THREE.Mesh(mergeGeometries(skirt), new THREE.MeshStandardMaterial({ color: 0xa08a68, roughness: 0.95, side: THREE.DoubleSide }));
  sm.castShadow = true;
  g.add(sm);
  // crown: fans on petioles, pointing up and out, a few hanging lower
  const leaves: THREE.BufferGeometry[] = [], stems: THREE.BufferGeometry[] = [];
  const c = new THREE.Vector3(0, top, 0);
  for (let k = 0; k < 26; k++) {
    const az = k * 2.39996 + r() * 0.3, el = THREE.MathUtils.degToRad(80 - (k / 26) * 105);
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const pet = 0.7 + r() * 0.4;
    const base = c.clone().addScaledVector(dir, pet);
    const stem = new THREE.CylinderGeometry(0.02, 0.03, pet, 4);
    stem.translate(0, pet / 2, 0);
    stem.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    stem.translate(c.x, c.y, c.z);
    stems.push(stem.toNonIndexed());
    const L = 1.5 + r() * 0.4;
    const plane = new THREE.PlaneGeometry(L * 1.15, L);
    plane.translate(0, L / 2, 0);
    plane.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    plane.translate(base.x, base.y, base.z);
    leaves.push(plane.toNonIndexed());
  }
  const st = new THREE.Mesh(mergeGeometries(stems), new THREE.MeshStandardMaterial({ color: 0x6f7a4a, roughness: 0.8 }));
  const lm = new THREE.Mesh(mergeGeometries(leaves), new THREE.MeshStandardMaterial({ map: fanLeaf(), color: 0xd6e8b8, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.7 }));
  for (const m of [st, lm]) { m.castShadow = m.receiveShadow = true; g.add(m); }
  g.position.set(t.x, t.y + (t.dy ?? 0), t.z);
  return g;
}

// ----------------------------------------------------------------------------- small structures

/** Oval flower bed (photos 6, 10, 11): border of rough stones and a curved granite seat along part of the edge. */
export function flowerBed(rx: number, rz: number, seatFromDeg: number, seatToDeg: number, seed: number): THREE.Group {
  const r = rng(seed);
  const g = new THREE.Group();
  const stones: THREE.BufferGeometry[] = [];
  const n = 46;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const s = new THREE.IcosahedronGeometry(0.28 + r() * 0.12, 0);
    s.scale(1.2, 0.6 + r() * 0.3, 0.9);
    s.rotateY(r() * 3);
    s.translate(Math.cos(a) * (rx - 0.45), 0.1, Math.sin(a) * (rz - 0.45));
    stones.push(s);
  }
  const sm = new THREE.Mesh(merge(stones), new THREE.MeshStandardMaterial({ color: 0x9a948a, roughness: 0.95, flatShading: true }));
  sm.castShadow = sm.receiveShadow = true;
  g.add(sm);
  // seat: rounded granite curb 0.48 high, 0.5 thick, swept along the edge (profile: offset across, height)
  const prof: [number, number][] = [[-0.25, 0], [-0.25, 0.38], [-0.2, 0.46], [-0.12, 0.48], [0.12, 0.48], [0.2, 0.46], [0.25, 0.38], [0.25, 0]];
  const a0 = THREE.MathUtils.degToRad(seatFromDeg), a1 = THREE.MathUtils.degToRad(seatToDeg);
  const steps = 48;
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (a1 - a0) * i / steps;
    const cx = Math.cos(a) * (rx + 0.1), cz = Math.sin(a) * (rz + 0.1);
    const nx = Math.cos(a) / rx, nz = Math.sin(a) / rz, nl = Math.hypot(nx, nz);
    for (const [d, y] of prof) pos.push(cx + (nx / nl) * d, y, cz + (nz / nl) * d);
    if (i > 0) {
      const b0 = (i - 1) * prof.length, b1 = i * prof.length;
      for (let k = 0; k < prof.length - 1; k++) idx.push(b0 + k, b1 + k, b0 + k + 1, b0 + k + 1, b1 + k, b1 + k + 1);
    }
  }
  const seat = new THREE.BufferGeometry();
  seat.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  seat.setIndex(idx);
  seat.computeVertexNormals();
  const st = new THREE.Mesh(seat, new THREE.MeshStandardMaterial({ color: 0xc9c7c1, roughness: 0.6, side: THREE.DoubleSide }));
  st.castShadow = st.receiveShadow = true;
  g.add(st);
  return g;
}

/** Catenary chain between two points (quay bollards, photos 3, 4). */
export function chain(a: THREE.Vector3, b: THREE.Vector3): THREE.Mesh {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const p = a.clone().lerp(b, t);
    p.y -= Math.sin(Math.PI * t) * 0.28;
    pts.push(p);
  }
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.012, 5, false),
    new THREE.MeshStandardMaterial({ color: 0x2c2f31, metalness: 0.6, roughness: 0.5 }));
  m.castShadow = true;
  return m;
}
