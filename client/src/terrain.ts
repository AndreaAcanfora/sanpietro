import type { Raise, RampPlane } from './hero';
import { streamScore } from './stream';
import { Colliders } from './colliders';
import { Decks, driveGround } from './decks';
import * as THREE from 'three';
import { nodeMaterial, type GameRenderer } from './backend';
import { loadTexture, uploaded } from './texload';
import { BASE, fetchJSON, loadHeights, worldUrl, sampleGrid, type TileInfo, type World } from './world';
import { PAV_CUT_GLSL, pavingCuts, QUAY_CUT_GLSL, quayCuts, setQuayCuts } from './cuts';
import { ASPHALT as SMOOTH, patches, sampleSurface, surfaceGrid, SURFACES, type Surface } from './car/surface';
import type { PaintField } from './paint';
import { loadKtx2 } from './gltf';
import { releaseGeometry } from './release';
import { RoadMarks } from './roadmarks';
import { BEACHES, sandGLSL, type Beach } from './sand';

const SKIRT = 6;

/** Grid mesh from a height array (row 0 = north), with skirts against cracks between LODs. */
export function gridGeometry(h: Float32Array, n: number, rowsN: number, step: number, stride: number, dropBelow?: number): THREE.BufferGeometry {
  const w = Math.floor((n - 1) / stride) + 1;
  const hh = Math.floor((rowsN - 1) / stride) + 1;
  const vcount = w * hh + 2 * (w + hh) * 1;
  const pos = new Float32Array(vcount * 3);
  const nrm = new Float32Array(vcount * 3);
  const uv = new Float32Array(vcount * 2);
  // a missing or non-finite height is sea level, never NaN into the geometry (bounding sphere)
  const at = (c: number, r: number) => { const v = h[Math.min(r, rowsN - 1) * n + Math.min(c, n - 1)]; return Number.isFinite(v) ? v : 0; };
  let v = 0;
  for (let r = 0; r < hh; r++) {
    for (let c = 0; c < w; c++) {
      const sc = c * stride, sr = r * stride;
      pos.set([sc * step, at(sc, sr), sr * step], v * 3);
      const dx = (at(Math.min(sc + 1, n - 1), sr) - at(Math.max(sc - 1, 0), sr)) / (2 * step);
      const dz = (at(sc, Math.min(sr + 1, rowsN - 1)) - at(sc, Math.max(sr - 1, 0))) / (2 * step);
      const l = Math.hypot(dx, 1, dz);
      nrm.set([-dx / l, 1 / l, -dz / l], v * 3);
      uv.set([sc / (n - 1), 1 - sr / (rowsN - 1)], v * 2);
      v++;
    }
  }
  const idx: number[] = [];
  for (let r = 0; r < hh - 1; r++) {
    for (let c = 0; c < w - 1; c++) {
      const a = r * w + c, b = a + 1, d = a + w, e = d + 1;
      // far terrain: no cells that lie entirely under the sea (hidden by the opaque far water)
      if (dropBelow !== undefined && Math.max(pos[a * 3 + 1], pos[b * 3 + 1], pos[d * 3 + 1], pos[e * 3 + 1]) < dropBelow) continue;
      idx.push(a, d, b, b, d, e);
    }
  }
  // skirts: copy each edge vertex SKIRT metres lower and stitch a vertical strip
  const edge = (cells: number[]) => {
    const start = v;
    for (const i of cells) {
      pos.set([pos[i * 3], pos[i * 3 + 1] - SKIRT, pos[i * 3 + 2]], v * 3);
      nrm.set([nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]], v * 3);
      uv.set([uv[i * 2], uv[i * 2 + 1]], v * 2);
      v++;
    }
    for (let k = 0; k < cells.length - 1; k++) {
      const a = cells[k], b = cells[k + 1], a2 = start + k, b2 = start + k + 1;
      idx.push(a, a2, b, b, a2, b2, a, b, a2, b, b2, a2); // both sides: no culling worries
    }
  };
  const north = [...Array(w).keys()];
  const south = north.map((c) => (hh - 1) * w + c);
  const west = [...Array(hh).keys()].map((r) => r * w);
  const east = west.map((i) => i + w - 1);
  edge(north); edge(south); edge(west); edge(east);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, v * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm.subarray(0, v * 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv.subarray(0, v * 2), 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

interface Loaded {
  info: TileInfo;
  heights: Float32Array;
  mesh?: THREE.Mesh;
  stride: number;
  tex?: THREE.Texture;
  mask?: THREE.Texture;
  lights?: THREE.Texture;
  /** the painted lines and the kerbs of its roads (roadmarks.ts), if it has any */
  marks?: THREE.Mesh[];
  /** what the ground is (car/surface.ts), read from the mask the first time a car asks; null: it could not be read */
  surface?: Uint8Array | null;
  /** the heights as loaded, before any carve: a skirt's lowering is computed from them, so carving again
   * (every addPlanes/addRaises call carves the ready tiles) does not sink the terrain a little more each time */
  base?: Float32Array;
  state: 'loading' | 'ready';
}

/** the surface grid's size per tile: about 1 m a cell (the mask has 0.5 m pixels; roads are several metres wide) */
const SURF_N = 256;
let surfCanvas: { ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D } | null | undefined;
/** the surfaces of a tile from its mask texture's image (an ImageBitmap, or an <img> without createImageBitmap) */
function readSurface(mask: THREE.Texture): Uint8Array | null {
  try {
    if (surfCanvas === undefined) {
      const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(SURF_N, SURF_N)
        : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: SURF_N, height: SURF_N }) : null;
      const ctx = c?.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null | undefined;
      surfCanvas = ctx ? { ctx } : null;
    }
    if (!surfCanvas || !mask.image) return null;
    const { ctx } = surfCanvas;
    ctx.imageSmoothingEnabled = false;       // the classes are exact values: no blending between them
    ctx.drawImage(mask.image as CanvasImageSource, 0, 0, SURF_N, SURF_N);
    // decoded with flipY (texload.ts) the image's first row is the tile's south edge
    return surfaceGrid(ctx.getImageData(0, 0, SURF_N, SURF_N).data, SURF_N, SURF_N, !mask.flipY);
  } catch {
    return null;
  }
}

const NOISE = /* glsl */ `
float th(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float tn(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(th(i), th(i + vec2(1, 0)), u.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), u.x), u.y);
}`;

/**
 * Worn road asphalt at (x, z) metres, linear colour: grey bitumen with light aggregate, darker resurfaced patches
 * with crisp edges, sealed cracks and faint stains. Fine detail fades with distance so it does not shimmer.
 */
/** a zebra crossing from roads.json: centre, unit vector along the road, half across, half depth, skew (tan) */
export interface Crossing { x: number; z: number; ux: number; uz: number; a: number; d: number; sk: number }
/** crossings drawn per terrain tile (a 250 m tile holds at most a handful) */
export const MAX_CROSSINGS = 8;

export const ASPHALT = /* glsl */ `
vec3 asphalt(vec2 p, float dist) {
  float near = 1.0 - smoothstep(6.0, 30.0, dist), mid = 1.0 - smoothstep(30.0, 160.0, dist);
  float base = 0.115 * (0.9 + 0.2 * tn(p * 0.21)) * (0.95 + 0.1 * tn(p * 1.7));
  // resurfaced patches: blobs of newer, darker asphalt with a sharp seam
  float pf = tn(p * 0.11 + 7.3) * 0.65 + tn(p * 0.47) * 0.35;
  float patchv = smoothstep(0.715, 0.725, pf);
  base *= mix(1.0, 0.84, patchv);
  float seam = 1.0 - smoothstep(0.0, 0.01, abs(pf - 0.72));
  // sealed cracks: thin dark lines where a ridged noise is near its crest, only in some stretches
  float cn = tn(p * 0.9 + 3.1) * 0.7 + tn(p * 3.7) * 0.3;
  float cw = max(fwidth(cn) * 0.8, 0.004);
  float crack = (1.0 - smoothstep(0.0, cw, abs(cn - 0.5))) * smoothstep(0.68, 0.8, tn(p * 0.05 + 11.0)) * (1.0 - patchv);
  // stains: oil and water marks, soft and rare
  float stain = smoothstep(0.78, 0.92, tn(p * 0.6 + 19.0) * 0.6 + tn(p * 2.3) * 0.4);
  float v = base * (1.0 - 0.15 * stain) * (1.0 - 0.35 * crack * mid) * (1.0 - 0.3 * seam * mid);
  // aggregate: round light and dark grains (one per 2.5 cm cell, jittered), fine bitumen grain; close up only
  vec2 gp = p * 40.0, gi = floor(gp);
  float gh = th(gi), gr = 0.18 + 0.22 * th(gi + 17.0);
  float dot1 = 1.0 - smoothstep(gr * 0.6, gr, length(fract(gp) - 0.5 - 0.25 * (vec2(gh, th(gi + 5.0)) - 0.5)));
  float grain = dot1 * (step(0.55, gh) * 0.55 - step(gh, 0.2) * 0.3);
  v *= 1.0 + near * (grain + 0.16 * (tn(p * 23.0) - 0.5)) + mid * 0.1 * (tn(p * 7.0) - 0.5);
  return vec3(v * 1.03, v, v * 0.95);
}`;

/**
 * The sea floor, drawn in the shader and never from the orthophoto: the photo of the sea shows the
 * sunlit surface and every boat that was moored on it in 2022, drawn on the floor. Only a heavily
 * blurred copy of the photo is read, and only to say what the real floor is there — pale sand,
 * posidonia meadow or rock, in the places the photo shows them — while the detail (sand ripples,
 * weed clumps, mottled rock) and the blue-green darkening with depth are the game's own.
 * `photo` is that blurred colour (linear), `y` the floor height, `detail` 1 close up, 0 far away.
 */
export const SEABED = /* glsl */ `
vec3 seabed(vec2 p, float y, vec3 photo, float detail) {
  float depth = max(-y, 0.0);
  float lum = dot(photo, vec3(0.2126, 0.7152, 0.0722));
  float mosaic = tn(p * 0.045) * 0.6 + tn(p * 0.17 + 13.1) * 0.4;
  // bright turquoise in the photo is pale sand seen through shallow water, dark green is posidonia
  // (or deep, murky water over it), warm grey is rock; a moored boat, blurred to a patch of one of
  // those, disappears into the floor it was floating over
  float sandW = smoothstep(0.10, 0.30, lum + (photo.g - photo.r) * 0.30 + (mosaic - 0.5) * 0.07);
  float weedW = (1.0 - sandW) * smoothstep(-0.015, 0.045, photo.g - photo.r + (mosaic - 0.5) * 0.035);
  float ripple = sin(dot(p, vec2(0.82, 0.57)) * 2.3 + tn(p * 0.32) * 5.0);
  vec3 sand = vec3(0.47, 0.42, 0.30)
    * (0.90 + 0.12 * tn(p * 0.9) + detail * (0.10 * (tn(p * 6.0) - 0.5) + 0.08 * (tn(p * 21.0) - 0.5)))
    * (1.0 + 0.045 * ripple * (1.0 - smoothstep(1.5, 5.0, depth)));
  float clump = tn(p * 0.75) * 0.55 + tn(p * 2.6 + 4.7) * 0.45;
  vec3 weed = vec3(0.030, 0.085, 0.045) * (0.65 + 0.75 * clump)
    * (1.0 + detail * 0.25 * (tn(p * vec2(7.0, 1.6)) - 0.5));
  vec3 rock = vec3(0.145, 0.130, 0.110)
    * (0.72 + 0.55 * tn(p * 1.35 + 8.2) + detail * 0.22 * (tn(p * 8.0) - 0.5));
  vec3 col = mix(mix(rock, weed, weedW), sand, sandW);
  // water absorbs red first, then green: the same floor turns blue-green and dark with depth
  col *= exp(-depth * vec3(0.30, 0.11, 0.055));
  return mix(col, vec3(0.012, 0.065, 0.085), smoothstep(4.0, 12.0, depth) * 0.65);
}`;

/**
 * Ground detail on top of the orthophoto. The mask (R asphalt, G stone paving, B cover class)
 * says what the ground is; the shader keeps the photo colour and adds close-range texture.
 * Under the sea there is no photo at all: the floor is seabed() and the water over it is water.ts.
 */
export function detailTerrainMaterial(map: THREE.Texture, mask: THREE.Texture, lights: THREE.Texture, night: { value: number },
  crossings: Crossing[] = [], beaches: Beach[] = BEACHES): THREE.MeshStandardMaterial {
  const xs = crossings.slice(0, MAX_CROSSINGS);
  const node = nodeMaterial('terrain-detail', { map, mask, lights, night, crossings: xs, beaches, cuts: pavingCuts, quays: quayCuts });
  if (node) return node as THREE.MeshStandardMaterial;
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 1, metalness: 0 });
  const uXA = Array.from({ length: MAX_CROSSINGS }, (_, i) => xs[i] ? new THREE.Vector4(xs[i].x, xs[i].z, xs[i].ux, xs[i].uz) : new THREE.Vector4());
  const uXB = Array.from({ length: MAX_CROSSINGS }, (_, i) => xs[i] ? new THREE.Vector4(xs[i].a, xs[i].d, xs[i].sk, 0) : new THREE.Vector4());
  let shader: { uniforms: Record<string, { value: number }> } | undefined;
  mat.onBeforeRender = () => { if (shader) shader.uniforms.uSandT.value = performance.now() / 1000; };
  mat.onBeforeCompile = (sh) => {
    shader = sh as never;
    sh.uniforms.uSandT = { value: 0 };
    sh.uniforms.uXN = { value: xs.length };
    sh.uniforms.uXA = { value: uXA };
    sh.uniforms.uXB = { value: uXB };
    sh.uniforms.uMask = { value: mask };
    sh.uniforms.uLights = { value: lights };
    sh.uniforms.uNight = night;
    Object.assign(sh.uniforms, pavingCuts);   // model paving cuts (cuts.ts): terrain under a model's slab/road is not drawn
    Object.assign(sh.uniforms, quayCuts);     // quay edges (cuts.ts): no terrain flap seaward of them (#357)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTW; varying vec3 vTN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvTW = (modelMatrix * vec4(transformed, 1.0)).xyz; vTN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vTW; varying vec3 vTN; uniform sampler2D uMask; uniform sampler2D uLights; uniform float uNight; uniform float uSandT;
uniform int uXN; uniform vec4 uXA[${MAX_CROSSINGS}]; uniform vec4 uXB[${MAX_CROSSINGS}];
${NOISE}
${ASPHALT}
${SEABED}
${PAV_CUT_GLSL}
${QUAY_CUT_GLSL}
${sandGLSL(beaches)}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nif (uPavCutN > 0 && inPavCuts(vTW.xz)) discard;\nif (uQuayN > 0 && quayFlap(vTW)) discard;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float sandWetF = 0.0; float sandWF = 0.0; vec3 sandColF = vec3(0.0);
{
  vec3 m = texture2D(uMask, vMapUv).rgb;
  float dist = length(vTW - cameraPosition);
  float k = 1.0 - smoothstep(40.0, 260.0, dist);
  vec2 p = vTW.xz;
  vec3 c = diffuseColor.rgb;
  float n1 = tn(p * 1.3), n2 = tn(p * 5.1), n3 = tn(p * 17.0), n4 = tn(p * 0.23);
  float cover = floor(m.b * 4.0 + 0.5);
  // every ground: soft large-scale variation and fine grain
  c *= 0.92 + 0.16 * n4;
  if (cover == 1.0) {        // fields and meadows: grass streaks
    c *= 1.0 + k * (0.22 * (tn(p * vec2(3.0, 11.0)) - 0.5) + 0.12 * (n3 - 0.5));
  } else if (cover == 2.0) { // macchia: dark clumps
    float clump = smoothstep(0.45, 0.75, tn(p * 0.9) * 0.6 + n2 * 0.4);
    c *= 1.0 + k * (-0.18 * clump + 0.12 * (n3 - 0.5));
  } else if (cover == 3.0) { // pine wood: needles and shade
    c *= 1.0 + k * (-0.25 * smoothstep(0.4, 0.8, n1) + 0.15 * (n3 - 0.5));
  } else if (cover == 4.0) { // dirt track: sandy, pebbles
    c = mix(c, c * vec3(1.12, 1.06, 0.96), k);
    c *= 1.0 + k * (0.18 * (n3 - 0.5) - 0.25 * step(0.92, th(floor(p * 9.0))));
  } else {                   // bare rock and urban ground
    c *= 1.0 + k * (0.16 * (n2 - 0.5) + 0.1 * (n3 - 0.5));
  }
  // the real sand beaches (sand.ts): procedural sand, no texture to download.
  // Wet/dry by height over the waterline with an animated swash edge, large
  // colour variation, wind ripples (~18 cm), grain speckle and sun glints
  // close up, sparse shells; the asphalt and paving below still win over it,
  // so a beach road or a quay inside a capsule is never painted sand.
  if (${beaches.length} > 0) {
    vec3 scol; float score; float sw = sandZone(p, scol, score);
    float band = smoothstep(-4.5, -2.0, vTW.y) * (1.0 - smoothstep(1.7, 3.4, vTW.y));
    band *= smoothstep(0.5, 0.85, vTN.y);            // not on cliffs and steep banks
    sw *= band; score *= band;
    // Inside the strip the photo is replaced outright by clean sand: no
    // 2022 umbrella, towel or shadow drawn in it survives (#319). Only
    // the edge reads the photo, blurred past any umbrella (+3.5 mip
    // levels, about 5 m a pixel on a tile), so scrub, rock and roofs at
    // the backshore keep their colour and the strip still matches the
    // pale strip on the minimap; below the waterline the photo is sea
    // surface, not floor, so the shallows are not gated at all.
    float paint = sandPaint(sw, score, texture2D(map, vMapUv, 3.5).rgb);
    float swPaint = mix(sw, paint, smoothstep(-0.15, 0.45, vTW.y));
    if (sw > 0.001) {
      float wet = 1.0 - smoothstep(0.12, 0.85, vTW.y);
      float swash = 0.5 + 0.5 * sin(uSandT * 0.55 + tn(p * 0.08) * 6.2831);
      wet = max(wet, (1.0 - smoothstep(0.02, 0.5, vTW.y)) * (0.5 + 0.5 * swash));
      float nearK = 1.0 - smoothstep(8.0, 45.0, dist);
      vec3 sc = scol * (0.90 + 0.20 * tn(p * 0.11) + 0.08 * (tn(p * 0.9) - 0.5));
      if (nearK > 0.01) {   // grain detail only where it can be seen
        float rip = sin(dot(p, vec2(0.83, 0.55)) * 34.0 + tn(p * 0.7) * 7.0);
        sc *= 1.0 + nearK * (1.0 - wet * 0.7) * (0.055 * rip + 0.11 * (tn(p * 23.0) - 0.5) + 0.07 * (tn(p * 61.0) - 0.5));
        float g = th(floor(p * 90.0));
        sc *= 1.0 + nearK * (step(0.93, g) * 0.35 - step(g, 0.07) * 0.25);
        sc += nearK * (1.0 - wet) * step(0.997, th(floor(p * 140.0))) * 0.30;   // glinting grains
        sc = mix(sc, vec3(0.72, 0.69, 0.64), step(0.997, th(floor(p * 16.0) + 31.0)) * nearK * 0.4);  // shells
      }
      sc *= mix(1.0, 0.56, wet) * mix(vec3(1.0), vec3(0.92, 0.96, 1.03), wet);
      c = mix(c, sc, swPaint);
      sandWetF = swPaint * wet; sandWF = sw; sandColF = scol;
    }
  }
  // asphalt: its own texture, not the photo (the orthophoto's shadows and parked cars would show as stains)
  c = mix(c, asphalt(p, dist), smoothstep(0.25, 0.75, m.r));
  // stone paving: large smooth slabs, warm beige-pink (as in Carloforte's pedestrian streets)
  vec2 q = p * vec2(1.15, 1.75);
  q.x += th(vec2(floor(q.y), 5.0)) * 0.8;
  vec2 f = fract(q);
  float joint = 1.0 - smoothstep(0.0, 0.035, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
  float slab = th(floor(q));
  vec3 stone = vec3(0.50, 0.38, 0.31) * (0.9 + 0.16 * slab) * (0.96 + 0.08 * tn(p * 3.0)) * (1.0 - 0.3 * joint * k);
  c = mix(c, stone, m.g * 0.85);
  // zebra crossings (roads.json): white stripes 0.5 m wide every 1 m along the road, centred on the band, worn
  for (int i = 0; i < ${MAX_CROSSINGS}; i++) {
    if (i >= uXN) break;
    vec2 d = p - uXA[i].xy, u = uXA[i].zw, nn = vec2(-u.y, u.x);
    float ac = dot(d, nn), al = dot(d, u) - ac * uXB[i].z;
    float k = floor(2.0 * uXB[i].x + 1.0);                 // number of stripes
    float ha = (k - 1.0) * 0.5 + 0.25, hd = uXB[i].y;
    float aw = max(fwidth(ac), 1e-4), lw = max(fwidth(al), 1e-4);
    float inside = (1.0 - smoothstep(ha - aw, ha + aw, abs(ac))) * (1.0 - smoothstep(hd - lw, hd + lw, abs(al)));
    float f = abs(fract(ac + (k - 1.0) * 0.5 + 0.5) - 0.5);   // distance to the nearest stripe centre
    float stripe = mix(1.0 - smoothstep(0.25 - aw, 0.25 + aw, f), 0.5, smoothstep(0.15, 0.45, aw));
    float wear = smoothstep(0.5, 0.85, tn(p * 1.9 + float(i) * 7.0) * 0.6 + tn(p * 8.0) * 0.4);
    float paint = inside * stripe * (0.92 - 0.55 * wear) * (0.9 + 0.1 * n3);
    c = mix(c, vec3(0.62, 0.62, 0.6), paint);
  }
  // No orthophoto under the sea, at any depth: it shows the sunlit surface and the boats moored on
  // it, drawn on the floor. The floor is the game's seabed (sand, posidonia, rock where the real
  // one is, read from a copy of the photo blurred past any boat: +4 mip levels is about 8 m a pixel
  // on a tile), and what is seen over it is the game's water. The change is complete just below the
  // waterline, so even a harbour floor a metre down in the world data shows no photo at all; the
  // wet strip above it blends into the beach and the foot of the quays.
  float sea = 1.0 - smoothstep(-0.12, 0.18, vTW.y);
  if (sea > 0.0) c = mix(c, seabed(p, vTW.y, texture2D(map, vMapUv, 4.0).rgb, k), sea);
  if (sea > 0.0 && sandWF > 0.001) {
    float depth = max(-vTW.y, 0.0);
    vec3 under = sandColF * 0.62 * exp(-depth * vec3(0.30, 0.11, 0.055));
    c = mix(c, under, sandWF * sea * 0.8);
  }
  diffuseColor.rgb = c;
  // street lamps: warm pools of light at night
  float pool = texture2D(uLights, vMapUv).r;
  totalEmissiveRadiance += (c * 0.7 + 0.015) * vec3(1.0, 0.58, 0.26) * pool * pool * 1.6 * uNight;
}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.38, sandWetF);');
  };
  return mat;
}

/** Detailed terrain tiles streamed around the camera, plus the always-on far terrain. */
export class Terrain {
  readonly group = new THREE.Group();
  far!: THREE.Mesh;
  private farHeights!: Float32Array;
  private tiles = new Map<string, Loaded>();
  private infos = new Map<string, TileInfo>();
  private mask: THREE.DataTexture;
  private maskOrigin: [number, number];
  private maskSize: [number, number];
  private texLoader = new THREE.TextureLoader();
  private inflight = 0;
  private lit = new Set<string>();
  private crossings: Crossing[] = [];
  /** the provincial roads' painted lines, by tile */
  readonly marks = new RoadMarks();
  private black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  night = { value: 0 };
  private anisotropy: number;
  near = 380;       // full detail within this distance (m)
  radius = 900;     // tiles loaded within this distance (m); the far terrain covers the rest

  constructor(private world: World, renderer: GameRenderer) {
    this.anisotropy = Math.min(4, (renderer as THREE.WebGLRenderer).capabilities?.getMaxAnisotropy?.() ?? 4);
    for (const t of world.tiles) this.infos.set(`${t.x}_${t.y}`, t);
    const xs = world.tiles.map((t) => t.x), ys = world.tiles.map((t) => t.y);
    this.maskOrigin = [Math.min(...xs), Math.min(...ys)];
    this.maskSize = [Math.max(...xs) - this.maskOrigin[0] + 1, Math.max(...ys) - this.maskOrigin[1] + 1];
    this.mask = new THREE.DataTexture(new Uint8Array(this.maskSize[0] * this.maskSize[1]), this.maskSize[0], this.maskSize[1],
      THREE.RedFormat, THREE.UnsignedByteType);
    this.mask.magFilter = this.mask.minFilter = THREE.NearestFilter;
    // one byte per texel and a width that is not a multiple of 4: without this, WebGL reads the
    // rows shifted and the far terrain is not discarded under some detailed tiles
    this.mask.unpackAlignment = 1;
    this.mask.needsUpdate = true;
  }

  async init(): Promise<void> {
    this.black.needsUpdate = true;
    // everything the far island needs, asked for at once (#308): these used to
    // queue up one after another in front of the first playable frame
    const [farLights, farHeights, tex] = await Promise.all([
      this.texLoader.loadAsync(worldUrl(BASE + 'far_lights.png')).catch(() => this.black),
      loadHeights('far.bin'),
      this.farPicture(),
      fetchJSON<{ tiles: string[] }>(worldUrl(BASE + 'lights.json'), { cache: 'no-cache' })
        .then((l) => { this.lit = new Set(l.tiles); }).catch(() => { /* no light maps: fine */ }),
      fetchJSON<{ crossings: Crossing[] }>(worldUrl(BASE + 'roads.json'), { cache: 'no-cache' })
        .then((r) => { this.crossings = r.crossings ?? []; }).catch(() => { /* no road corrections: fine */ }),
      this.marks.init(),
    ]);
    const f = this.world.far;
    this.farHeights = farHeights;
    const geo = gridGeometry(this.farHeights, f.w, f.h, f.step, 1, -6);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.anisotropy;
    const tileSize = this.world.tile;
    const node = nodeMaterial('terrain-far', {
      map: tex, lights: farLights, night: this.night, mask: this.mask,
      maskOrigin: this.maskOrigin, maskSize: this.maskSize, tileSize, beaches: BEACHES,
    });
    const mat = (node ?? new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 })) as THREE.MeshStandardMaterial;
    if (!node) mat.onBeforeCompile = (sh) => {
      sh.uniforms.uFarLights = { value: farLights };
      sh.uniforms.uNight = this.night;
      sh.uniforms.uMask = { value: this.mask };
      sh.uniforms.uMaskOrigin = { value: new THREE.Vector2(...this.maskOrigin) };
      sh.uniforms.uMaskSize = { value: new THREE.Vector2(...this.maskSize) };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vWPos;
uniform sampler2D uMask; uniform vec2 uMaskOrigin; uniform vec2 uMaskSize;
uniform sampler2D uFarLights; uniform float uNight;
${NOISE}
${SEABED}
${sandGLSL()}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
{
  // as on the detailed tiles: no orthophoto under the sea (the far mesh sits 0.4 m low, hence +0.4)
  float floorY = vWPos.y + 0.4;
  float sea = 1.0 - smoothstep(-0.12, 0.18, floorY);
  if (sea > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb,
    seabed(vWPos.xz, floorY, texture2D(map, vMapUv, 2.0).rgb, 0.0), sea);
  vec3 scol; float score; float sw = sandZone(vWPos.xz, scol, score);
  float band = smoothstep(-4.5, -2.0, floorY) * (1.0 - smoothstep(1.7, 3.4, floorY));
  sw *= band; score *= band;
  // as on the detailed tiles: clean sand replaces the photo inside the
  // strip (#319); the far picture is already about 7 m a pixel, blurred
  // past any umbrella, so it gates the edge as it is
  float paint = sandPaint(sw, score, diffuseColor.rgb);
  sw = mix(sw, paint, smoothstep(-0.15, 0.45, floorY));
  if (sw > 0.001) {
    float wet = 1.0 - smoothstep(0.12, 0.85, floorY);
    diffuseColor.rgb = mix(diffuseColor.rgb, scol * mix(1.0, 0.56, wet) * (0.92 + 0.16 * tn(vWPos.xz * 0.11)), sw * 0.98);
  }
}
totalEmissiveRadiance += vec3(1.0, 0.6, 0.3) * pow(texture2D(uFarLights, vMapUv).r, 1.5) * 0.3 * uNight;`)
        .replace('void main() {', `void main() {
  vec2 ti = floor(vec2(vWPos.x, -vWPos.z) / ${tileSize.toFixed(1)}) - uMaskOrigin;
  if (all(greaterThanEqual(ti, vec2(0.0))) && all(lessThan(ti, uMaskSize))) {
    if (texture2D(uMask, (ti + 0.5) / uMaskSize).r > 0.5) discard;
  }`);
    };
    this.far = new THREE.Mesh(geo, mat);
    // a little below the detailed tiles, so the two never fight where both are drawn
    this.far.position.set(f.minx, -0.4, -(f.miny + (f.h - 1) * f.step));
    this.far.receiveShadow = true;
    this.far.matrixAutoUpdate = false; this.far.updateMatrix();
    this.group.add(this.far);
    releaseGeometry(this.far);   // its heights are kept apart (farHeights): the copy goes once on the card
  }

  /**
   * The island seen from afar, 2048 px over the whole of it: as a JPEG it is 22 MB on the card (and its decoded copy
   * 17 MB more in the page); the published game also has it as KTX2 (vite.config.ts, scripts/ktx2_textures.mjs), which
   * the card keeps compressed, 3-6 MB by the GPU's format, its rows flipped as the JPEG's are. Where that copy is missing (development,
   * a build without the native gltfpack) or unreadable, the JPEG as before.
   */
  private async farPicture(): Promise<THREE.Texture> {
    if (import.meta.env.PROD) {
      try { return await loadKtx2(BASE + 'far.ktx2'); } catch { /* not published: the JPEG */ }
    }
    return this.texLoader.loadAsync(worldUrl(BASE + 'far.jpg'));
  }

  /** beaches whose capsule reaches into tile t: the sand shader only carries those
   * (most tiles have none and pay nothing for the beaches) */
  private beachesIn(t: TileInfo): Beach[] {
    const T = this.world.tile, x0 = t.x * T, z0 = -(t.y + 1) * T;
    return BEACHES.filter((b) => {
      const r = b.len / 2 + Math.max(b.land, b.sea) + 12;
      return b.x > x0 - r && b.x < x0 + T + r && b.z > z0 - r && b.z < z0 + T + r;
    });
  }

  /** crossings that reach into tile t (bounding circle against the tile's square) */
  private crossingsIn(t: TileInfo): Crossing[] {
    const T = this.world.tile, x0 = t.x * T, z0 = -(t.y + 1) * T;
    return this.crossings.filter((c) => {
      const r = Math.hypot(c.a * (1 + Math.abs(c.sk)), c.d) + 1;
      return c.x > x0 - r && c.x < x0 + T + r && c.z > z0 - r && c.z < z0 + T + r;
    });
  }

  private setMask(t: TileInfo, on: boolean) {
    const i = (t.y - this.maskOrigin[1]) * this.maskSize[0] + (t.x - this.maskOrigin[0]);
    (this.mask.image.data as Uint8Array)[i] = on ? 255 : 0;
    this.mask.needsUpdate = true;
  }

  /** walls of raised quays and railings (filled from hero.json) */
  colliders = new Colliders();
  /** floors above each other (the decks and stairs of the ferry) */
  decks = new Decks();
  collide(x: number, z: number, feet: number, px: number, pz: number, r = 0.3, ignoreKey?: (key: string) => boolean): [number, number] {
    return this.colliders.resolve(x, z, feet, r, px, pz, ignoreKey);
  }
  ray(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number): number {
    return Math.min(this.colliders.ray(x0, z0, y0, x1, z1, y1), this.decks.ray(x0, z0, y0, x1, z1, y1));
  }
  /** the same for a shot: the cars' walking boxes do not count (car/glass.ts stops the shot on
   * the body and breaks the glass; the box would eat it at the bonnet, short of the windscreen) */
  rayShot(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number): number {
    return Math.min(this.colliders.ray(x0, z0, y0, x1, z1, y1, (k) => k.startsWith('car:') || k.startsWith('rcar:') || k === 'quay-edges'),
      this.decks.ray(x0, z0, y0, x1, z1, y1));
  }
  /** what a walker with feet at feet stands on: the ground, or a deck it can step onto */
  floorAt(x: number, z: number, feet: number): number {
    return Math.max(this.heightAt(x, z), this.decks.floorAt(x, z, feet));
  }
  /** what a wheel at height y stands on: the ground, or a deck it climbs gradually (decks.driveFloorAt) */
  driveAt(x: number, z: number, y: number): number {
    return driveGround(this.heightAt(x, z), this.decks.driveFloorAt(x, z, y), y);
  }
  /**
   * What the ground is at (x, z) for a wheel at height y (car/surface.ts): from the detailed tile's mask; on a deck
   * (a quay, a pier, a model's floor) a smooth built surface; asphalt where no detailed tile is loaded. The mask is read
   * once per tile, the first time a car asks (a millisecond or two, one tile every few seconds at speed).
   */
  surfaceAt(x: number, z: number, y = -Infinity): Surface {
    if (this.paint) {
      // painted ground feels like what it looks like (paint.ts): sand and earth
      // are loose dirt under a tyre, grass is grass, stones and rock are scrub
      const w = this.paint.weightsAt(x, z);
      const top = Math.max(...w);
      if (top > 0.45) return SURFACES[[6, 3, 6, 4, 4][w.indexOf(top)]];
    }
    const T = this.world.tile;
    const ix = Math.floor(x / T), iy = Math.floor(-z / T);
    const t = this.tiles.get(`${ix}_${iy}`);
    if (!t || t.state !== 'ready' || !t.mask) return SMOOTH;
    if (y > -Infinity && this.decks.floorAt(x, z, y) > this.heightAt(x, z) + 0.15) return SMOOTH;
    const laid = patches.at(x, z);                       // a detailed area's paving over the terrain
    if (laid) return laid;
    if (t.surface === undefined) t.surface = readSurface(t.mask);
    if (!t.surface) return SMOOTH;
    return sampleSurface(t.surface, SURF_N, SURF_N, (x - ix * T) / T, (z + (iy + 1) * T) / T);
  }
  /** the highest thing to stand on at (x, z) */
  topAt(x: number, z: number): number {
    return Math.max(this.heightAt(x, z), this.decks.topAt(x, z));
  }

  private basins: { ring: [number, number][]; floor: number; margin: number; upTo: number; box: [number, number, number, number] }[] = [];
  /** A dredged berth: the sea floor (where the terrain is below `upTo`) at least `floor` deep inside the ring, rising
   * back to the terrain over `margin` metres outside it. The DTM has no bathymetry: the sea floor it gives along the
   * quays is about a metre down, where the ferry needs its 2.4 m draught and more. */
  addBasin(ring: [number, number][], floor: number, margin: number, upTo = 0.9): void {
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    this.basins.push({ ring, floor, margin, upTo, box: [Math.min(...xs) - margin, Math.min(...zs) - margin, Math.max(...xs) + margin, Math.max(...zs) + margin] });
    for (const t of this.tiles.values()) if (t.state === 'ready' && this.carve(t)) this.rebuild(t, t.stride);
  }
  /** the basin's floor at (x, z) for a terrain height y (y itself where there is no basin) */
  private basinAt(x: number, z: number, y: number): number {
    for (const b of this.basins) {
      if (x < b.box[0] || x > b.box[2] || z < b.box[1] || z > b.box[3]) continue;
      const inside = inRing(b.ring, x, z);
      if (inside ? y >= b.upTo : y >= 0) continue;             // land and quays stay as they are
      const d = inside ? 0 : ringDistance(b.ring, x, z);
      if (d >= b.margin) continue;
      const s = d / b.margin, k = s * s * (3 - 2 * s);
      y = Math.min(y, b.floor + (Math.min(y, 0) - b.floor) * k);
    }
    return y;
  }

  private raises: (Raise & { box: [number, number, number, number] })[] = [];
  private planes: (RampPlane & { box: [number, number, number, number] })[] = [];
  // 64 m grid over the raises/planes, so heightAt (called tens of thousands of times for the
  // water depth map, and every frame for the walker) only tests the ones that can contain it
  private raiseGrid = new Map<string, number[]>();
  private planeGrid = new Map<string, number[]>();
  private static gridAdd(grid: Map<string, number[]>, box: [number, number, number, number], i: number) {
    for (let cx = Math.floor(box[0] / 64); cx <= Math.floor(box[2] / 64); cx++)
      for (let cz = Math.floor(box[1] / 64); cz <= Math.floor(box[3] / 64); cz++) {
        const k = `${cx},${cz}`;
        const l = grid.get(k);
        if (l) l.push(i); else grid.set(k, [i]);
      }
  }
  /** rooms the player is inside (interior.ts): there the room's floor is the ground, whatever the terrain outside
   *  does (Via Caprera 51a stands on a slope: the street's ground rises up to 0.9 m above its floor) */
  private rooms = new Map<string, { ring: [number, number][]; box: [number, number, number, number]; y: number }[]>();
  setRoom(key: string, floors: { ring: [number, number][]; y: number }[] | null): void {
    if (!floors) { this.rooms.delete(key); return; }
    this.rooms.set(key, floors.map((f) => {
      const xs = f.ring.map((q) => q[0]), zs = f.ring.map((q) => q[1]);
      return { ...f, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
    }));
  }

  /** ramps and flat road strips (hero planes): the ground is the plane, the terrain is lowered under it */
  addPlanes(ps: RampPlane[]): void {
    setQuayCuts(ps.flatMap((p) => p.quay ?? []));   // the terrain shader cuts its flaps at these edges (#357)
    for (const p of ps) {
      const xs = p.ring.map((q) => q[0]), zs = p.ring.map((q) => q[1]);
      const box: [number, number, number, number] = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
      const k = p.skirt ?? 0;     // the grid covers the skirt too; box stays the ring's (planeAt tests it)
      Terrain.gridAdd(this.planeGrid, [box[0] - k, box[1] - k, box[2] + k, box[3] + k], this.planes.length);
      this.planes.push({ ...p, box });
    }
    for (const t of this.tiles.values()) if (t.state === 'ready' && this.carve(t)) this.rebuild(t, t.stride);
  }

  /** The ground y outside every plane, pulled towards the edge of a plane with a skirt: the paving round it
   * meets its edge over the skirt instead of a step (build_hero.py skirt_heights draws it the same way:
   * fully at the edge, linearly less with the distance), so walker and wheels stay on the paving drawn. */
  private skirtAt(x: number, z: number, y: number): number {
    // blended from the terrain as loaded, like the paving (the pipeline drapes it on the published tiles):
    // the carved terrain under a skirt is already lowered towards it
    let s: number | undefined;
    for (const i of this.planeGrid.get(`${Math.floor(x / 64)},${Math.floor(z / 64)}`) ?? []) {
      const p = this.planes[i];
      const k = p.skirt;
      if (!k || x < p.box[0] - k || x > p.box[2] + k || z < p.box[1] - k || z > p.box[3] + k) continue;
      const [d, ex, ez] = ringNearest(p.ring, x, z);
      if (d >= k || inRing(p.ring, x, z)) continue;
      s ??= this.terrainAt(x, z, true);
      s += (1 - d / k) * (planeY(p, ex, ez) + (p.lift ?? 0) - s);
    }
    return s ?? y;
  }

  private planeAt(x: number, z: number): number | undefined {
    // overlapping planes (the quay approach ramp over the lungomare strip, #357): the ground is the
    // highest paving there, not whichever hero happened to load first -- first-wins left a dip and
    // a step in the westbound lane where the flat lungomare plane crossed the ramp
    let best: number | undefined;
    for (const i of this.planeGrid.get(`${Math.floor(x / 64)},${Math.floor(z / 64)}`) ?? []) {
      const p = this.planes[i];
      if (x < p.box[0] || x > p.box[2] || z < p.box[1] || z > p.box[3] || !inRing(p.ring, x, z)) continue;
      const y = planeY(p, x, z) + (p.lift ?? 0);   // the paving's top, not the plane under it
      if (best === undefined || y > best) best = y;
    }
    return best;
  }

  /** platforms built above the terrain (the raised lungomare): the walker stands on them */
  addRaises(rs: Raise[]): void {
    for (const r of rs) {
      const xs = r.ring.map((p) => p[0]), zs = r.ring.map((p) => p[1]);
      const box: [number, number, number, number] = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
      Terrain.gridAdd(this.raiseGrid, box, this.raises.length);
      this.raises.push({ ...r, box });
    }
    for (const t of this.tiles.values()) if (t.state === 'ready' && this.carve(t)) this.rebuild(t, t.stride);
  }

  /** Ramps go below the smoothed DTM: lower the terrain under them (and a grid step around) so it does not show
   * through. Returns whether anything changed. */
  private carve(t: Loaded): boolean {
    const n = this.world.n, T = this.world.tile, step = T / (n - 1);
    const x0 = t.info.x * T, zTop = -(t.info.y + 1) * T;
    let changed = false;
    const base = (t.base ??= t.heights.slice());
    if (this.basins.length) {
      for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) {
        const i = row * n + col, y = this.basinAt(x0 + col * step, zTop + row * step, t.heights[i]);
        if (y < t.heights[i]) { t.heights[i] = y; changed = true; }
      }
    }
    // under raised flat quays: the terrain no higher than the quay (its bumps showed through the paving)
    for (const r of this.raises) {
      if (r.floor === undefined) continue;
      const top = r.floor + r.h - 0.1;
      const c0 = Math.max(0, Math.floor((r.box[0] - x0) / step)), c1 = Math.min(n - 1, Math.ceil((r.box[2] - x0) / step));
      const r0 = Math.max(0, Math.floor((r.box[1] - zTop) / step)), r1 = Math.min(n - 1, Math.ceil((r.box[3] - zTop) / step));
      for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) {
        const x = x0 + col * step, z = zTop + row * step, i = row * n + col;
        if (t.heights[i] > top && raiseAt([r], x, z, t.heights[i]) !== 0) { t.heights[i] = top; changed = true; }
      }
    }
    for (const pl of this.planes) {                  // quay edges: the terrain near them sinks below the sea
      for (const [qx0, qz0, qx1, qz1] of pl.quay ?? []) {
        const W = 2.5;
        const c0 = Math.max(0, Math.floor((Math.min(qx0, qx1) - W - x0) / step)), c1 = Math.min(n - 1, Math.ceil((Math.max(qx0, qx1) + W - x0) / step));
        const r0 = Math.max(0, Math.floor((Math.min(qz0, qz1) - W - zTop) / step)), r1 = Math.min(n - 1, Math.ceil((Math.max(qz0, qz1) + W - zTop) / step));
        const ex = qx1 - qx0, ez = qz1 - qz0, L2 = ex * ex + ez * ez || 1e-9;
        for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) {
          const x = x0 + col * step, z = zTop + row * step, i = row * n + col;
          const u = Math.min(1, Math.max(0, ((x - qx0) * ex + (z - qz0) * ez) / L2));
          if (Math.hypot(x - (qx0 + ex * u), z - (qz0 + ez * u)) > W) continue;
          // quay edges run with the pier on their right (cross > 0 is the deck side): sink only the
          // seaward side. Sinking the deck side too cut a notch under the paving edge. The triangles
          // crossing the edge still formed an inclined flap above the waterline seaward of it, so
          // the shader discards those fragments outright (cuts.ts quayFlap, #357).
          if (ex * (z - qz0) - ez * (x - qx0) > 0) continue;
          if (t.heights[i] > -1.5) { t.heights[i] = -1.5; changed = true; }
        }
      }
    }
    for (const pl of this.planes) {
      const xs = pl.ring.map((p) => p[0]), zs = pl.ring.map((p) => p[1]);
      const pad = Math.max(step * 1.5, pl.skirt ?? 0);   // a skirt pulls the paving down too: the terrain goes under it
      const c0 = Math.max(0, Math.floor((Math.min(...xs) - pad - x0) / step)), c1 = Math.min(n - 1, Math.ceil((Math.max(...xs) + pad - x0) / step));
      const r0 = Math.max(0, Math.floor((Math.min(...zs) - pad - zTop) / step)), r1 = Math.min(n - 1, Math.ceil((Math.max(...zs) + pad - zTop) / step));
      for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) {
        const x = x0 + col * step, z = zTop + row * step;
        const i = row * n + col;
        let y: number;
        if (inRing(pl.ring, x, z)) y = planeY(pl, x, z) - 0.1;
        else {
          const [d, ex, ez] = ringNearest(pl.ring, x, z);
          if (d > pad) continue;
          // the skirt's paving over this point, or (no skirt) the plane's own height near its edge
          y = (pl.skirt ? base[i] + (1 - d / pl.skirt) * (planeY(pl, ex, ez) - base[i]) : planeY(pl, x, z)) - 0.1;
        }
        if (t.heights[i] > y) { t.heights[i] = y; changed = true; }
      }
    }
    return changed;
  }

  /** the editor's painted ground (paint.ts, issue #337), set by main.ts: its rock
   * height is part of the ground for walker, wheels, NPCs and camera alike */
  paint?: PaintField;

  /** Ground height at local (x, z): detailed tile when loaded, far grid otherwise; raised platforms on top. */
  heightAt(x: number, z: number): number {
    if (this.rooms.size) {
      for (const l of this.rooms.values()) for (const r of l) {
        if (x >= r.box[0] && x <= r.box[2] && z >= r.box[1] && z <= r.box[3] && inRing(r.ring, x, z)) return r.y;
      }
    }
    const p = this.planeAt(x, z);
    if (p !== undefined) return p;
    const y = this.skirtAt(x, z, this.terrainAt(x, z));
    const near = this.raiseGrid.get(`${Math.floor(x / 64)},${Math.floor(z / 64)}`);
    const base = near ? y + raiseAt(near.map((i) => this.raises[i]), x, z, y) : y;
    // painted rock only where the ground itself is the floor: not stacked on a
    // raised quay or platform (raiseAt added something there)
    return this.paint && base === y ? base + this.paint.heightAt(x, z) : base;
  }

  /** the ground without the painted rock: what the paint overlay drapes over */
  baseHeightAt(x: number, z: number): number {
    const p = this.planeAt(x, z);
    if (p !== undefined) return p;
    const y = this.skirtAt(x, z, this.terrainAt(x, z));
    const near = this.raiseGrid.get(`${Math.floor(x / 64)},${Math.floor(z / 64)}`);
    return near ? y + raiseAt(near.map((i) => this.raises[i]), x, z, y) : y;
  }

  /** asLoaded: the tile's heights before any carve (skirtAt) */
  private terrainAt(x: number, z: number, asLoaded = false): number {
    const T = this.world.tile;
    const ix = Math.floor(x / T), iy = Math.floor(-z / T);
    const t = this.tiles.get(`${ix}_${iy}`);
    if (t && t.state === 'ready') {
      const n = this.world.n;
      const step = T / (n - 1);
      return sampleGrid(asLoaded ? t.base ?? t.heights : t.heights, n, n, (x - ix * T) / step, ((-(iy + 1) * T) - z) / -step);
    }
    const f = this.world.far;
    const north = f.miny + (f.h - 1) * f.step;
    return this.basinAt(x, z, sampleGrid(this.farHeights, f.w, f.h, (x - f.minx) / f.step, (north + z) / f.step));
  }

  /** Stream tiles around (x, z). Call a few times per second. */
  private retryAt = new Map<string, number>();
  update(x: number, z: number, view?: { x: number; z: number }): void {
    const T = this.world.tile;
    const want: { key: string; d: number }[] = [];
    for (const [key, t] of this.infos) {
      const d = Math.hypot((t.x + 0.5) * T - x, -(t.y + 0.5) * T - z);
      if (d < this.radius) want.push({ key, d: streamScore((t.x + 0.5) * T - x, -(t.y + 0.5) * T - z, view) });
    }
    want.sort((a, b) => a.d - b.d);
    const wanted = new Set(want.map((w) => w.key));
    for (const [key, t] of this.tiles) {
      if (!wanted.has(key) && t.state === 'ready') this.drop(key, t);
    }
    let rebuilds = 0;
    for (const { key } of want) {
      const info = this.infos.get(key)!;
      const d = Math.hypot((info.x + 0.5) * T - x, -(info.y + 0.5) * T - z);
      // four levels of detail (tile centre distance): 2 m, 4 m, 8 m, 16 m between vertices.
      // Rebuilding a tile's geometry is main-thread work: at most two per call, nearest first,
      // so crossing a LOD ring never hitches a frame (the rest follow a quarter second later).
      const stride = d < 200 ? 1 : d < 450 ? 2 : d < 800 ? 4 : 8;
      const t = this.tiles.get(key);
      if (!t) {
        if (this.inflight < 4 && performance.now() >= (this.retryAt.get(key) ?? 0)) this.load(key, stride);
      } else if (t.state === 'ready' && t.stride !== stride && rebuilds < 2) {
        rebuilds++;
        this.rebuild(t, stride);
      }
    }
  }

  private async load(key: string, stride: number) {
    const info = this.infos.get(key)!;
    const entry: Loaded = { info, heights: new Float32Array(0), stride, state: 'loading' };
    this.tiles.set(key, entry);
    this.inflight++;
    try {
      // decoded off the main thread, uploaded a few per frame (texload.ts): no hitch when tiles arrive by the dozen
      const [h, tex, mask, lights] = await Promise.all([loadHeights(`terrain/${key}.bin`), loadTexture(`${BASE}ortho/${key}.jpg`),
        loadTexture(`${BASE}masks/${key}.png`, true),
        this.lit.has(key) ? loadTexture(`${BASE}lights/${key}.png`, true) : Promise.resolve(this.black)]);
      lights.colorSpace = THREE.NoColorSpace;
      entry.lights = lights === this.black ? undefined : lights;
      mask.colorSpace = THREE.NoColorSpace;
      mask.wrapS = mask.wrapT = THREE.ClampToEdgeWrapping;
      entry.mask = mask;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.anisotropy;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      entry.heights = h;
      this.carve(entry);
      entry.tex = tex;
      await uploaded(lights === this.black ? [tex, mask] : [tex, mask, lights]);
      if (this.tiles.get(key) !== entry) { tex.dispose(); mask.dispose(); entry.lights?.dispose(); return; }
      const mat = detailTerrainMaterial(tex, mask, lights, this.night, this.crossingsIn(info), this.beachesIn(info));
      entry.mesh = new THREE.Mesh(gridGeometry(h, this.world.n, this.world.n, this.world.tile / (this.world.n - 1), stride), mat);
      releaseGeometry(entry.mesh);   // the heights are its own data (heightAt): the copy goes once on the card
      entry.mesh.position.set(info.x * this.world.tile, 0, -(info.y + 1) * this.world.tile);
      entry.mesh.receiveShadow = true;
      entry.mesh.matrixAutoUpdate = false; entry.mesh.updateMatrix();
      this.group.add(entry.mesh);
      entry.state = 'ready';
      this.setMask(info, true);
      // the road lines, once the ground they lie on is there
      if (this.marks.has(key)) {
        this.marks.load(key).then((ms) => {
          if (this.tiles.get(key) !== entry) { for (const m of ms) m.geometry.dispose(); return; }
          entry.marks = ms;
          for (const m of ms) { m.visible = entry.stride <= 2; this.group.add(m); }   // the coarser levels lie under them
        });
      }
    } catch (e) {
      console.warn('tile', key, e);
      this.tiles.delete(key);
      this.retryAt.set(key, performance.now() + 3000);   // back off, do not hammer (#308)
    } finally {
      this.inflight--;
    }
  }

  private rebuild(t: Loaded, stride: number) {
    if (!t.mesh) return;
    t.mesh.geometry.dispose();
    t.mesh.geometry = gridGeometry(t.heights, this.world.n, this.world.n, this.world.tile / (this.world.n - 1), stride);
    releaseGeometry(t.mesh);   // rebuilt from the heights, never read: the copy goes once on the card (release.ts)
    t.stride = stride;
    for (const m of t.marks ?? []) m.visible = stride <= 2;
  }

  private drop(key: string, t: Loaded) {
    if (t.mesh) {
      this.group.remove(t.mesh);
      t.mesh.geometry.dispose();
      (t.mesh.material as THREE.Material).dispose();
    }
    for (const m of t.marks ?? []) { this.group.remove(m); m.geometry.dispose(); }
    t.tex?.dispose();
    t.mask?.dispose();
    t.lights?.dispose();
    this.setMask(t.info, false);
    this.tiles.delete(key);
  }

  get loadedCount(): number { return [...this.tiles.values()].filter((t) => t.state === 'ready').length; }
  get pending(): number { return this.inflight; }
}

/** height a raised platform adds at (x, z): 0 outside, ramping from a to b, h beyond */
export function raiseAt(rs: (Raise & { box: [number, number, number, number] })[], x: number, z: number, y: number): number {
  for (const r of rs) {
    if (x < r.box[0] || x > r.box[2] || z < r.box[1] || z > r.box[3]) continue;
    const inside = inRing(r.ring, x, z);
    if (!inside) continue;
    for (const pl of r.planes ?? []) {
      if (!inRing(pl.ring, x, z)) continue;
      const [ax, az] = pl.a, [bx, bz] = pl.b;
      const s = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      return pl.ya + (pl.yb - pl.ya) * s - y;
    }
    const [ax, az] = r.a, [bx, bz] = r.b;
    const L2 = (bx - ax) ** 2 + (bz - az) ** 2;
    const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L2));
    return r.floor === undefined ? t * r.h : t * (r.floor + r.h + (r.lift ?? 0) - y);   // a flat quay (its paving's top)
  }
  return 0;
}

function inRing(ring: [number, number][], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function ringDistance(ring: [number, number][], x: number, z: number): number {
  let d = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x0, z0] = ring[j], [x1, z1] = ring[i];
    const dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1e-9;
    const t = Math.min(1, Math.max(0, ((x - x0) * dx + (z - z0) * dz) / L2));
    d = Math.min(d, Math.hypot(x - x0 - dx * t, z - z0 - dz * t));
  }
  return d;
}

/** distance from (x, z) to a ring's outline, and the nearest point on it */
function ringNearest(ring: [number, number][], x: number, z: number): [number, number, number] {
  let best: [number, number, number] = [Infinity, x, z];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x0, z0] = ring[j], [x1, z1] = ring[i];
    const dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1e-9;
    const t = Math.min(1, Math.max(0, ((x - x0) * dx + (z - z0) * dz) / L2));
    const px = x0 + dx * t, pz = z0 + dz * t, d = Math.hypot(x - px, z - pz);
    if (d < best[0]) best = [d, px, pz];
  }
  return best;
}

function planeY(p: RampPlane, x: number, z: number): number {
  const [ax, az] = p.a, [bx, bz] = p.b;
  const s = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
  return p.ya + (p.yb - p.ya) * s;
}
