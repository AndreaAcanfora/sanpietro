import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { atan, attribute, clamp, dot, float, floor, fract, instanceColor, ivec2, materialColor,
  mat3, mat4, min, mix, normalGeometry, normalize, positionGeometry, referenceAttribute, sin, smoothstep,
  step, texture, transformNormalToView, uniform, uv, vec2, vec3, vec4, vertexColor } from 'three/tsl';

// TSL equivalents of the small onBeforeCompile GLSL patches (issue #194), built only in the lazy
// WebGPU chunk. Each call site keeps its GLSL-patched MeshStandardMaterial for the default WebGL
// renderer and asks the backend registry (backend.ts) for the node version by name, passing that
// same base material plus the uniforms the patch read; see webgpu-materials.ts for the registry.
// The patches all rewrite diffuseColor after <color_fragment>/<map_fragment> or replace
// totalEmissiveRadiance after <emissivemap_fragment>, so the ports are colorNode/emissiveNode
// expressions over materialColor (colour x map, as the GLSL diffuseColor starts) with the same
// constants, hashes and branch-free selects. None of these patches discards, so no maskNode.
type N = any;

type Args = {
  base: THREE.MeshStandardMaterial;
  night?: { value: number };
  time?: { value: number };
  gain?: number;
  tint?: [number, number, number];
  smooth?: boolean;
  bones?: THREE.Texture;
};

/** A MeshStandardNodeMaterial carrying the base material's own settings (colour, map, roughness,
 *  emissive, side, alpha test, polygon offset, env intensity...), so the node version differs
 *  from the GLSL one only in the patched expression. Callers may then override single fields
 *  (vertexColors, map) where the patch's semantics need it; see tree/metal/decal below. */
function copyBase(base: THREE.MeshStandardMaterial): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial();
  const b = base as N, o = m as N;
  for (const k of ['name', 'color', 'map', 'roughness', 'metalness', 'emissive', 'emissiveIntensity',
    'emissiveMap', 'vertexColors', 'side', 'transparent', 'opacity', 'alphaTest', 'alphaHash',
    'alphaToCoverage', 'flatShading', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits',
    'depthWrite', 'depthTest', 'depthFunc', 'blending', 'blendSrc', 'blendDst', 'blendEquation',
    'envMap', 'envMapIntensity', 'normalMap', 'normalMapType', 'normalScale', 'roughnessMap',
    'metalnessMap', 'aoMap', 'aoMapIntensity', 'lightMap', 'lightMapIntensity', 'bumpMap', 'bumpScale',
    'displacementMap', 'displacementScale', 'displacementBias', 'alphaMap', 'fog', 'toneMapped',
    'dithering', 'premultipliedAlpha', 'forceSinglePass', 'shadowSide', 'clipShadows', 'wireframe',
    'reflectivity', 'refractionRatio', 'ior', 'specularIntensity', 'specularColor', 'specularIntensityMap',
    'specularColorMap', 'visible', 'colorWrite', 'stencilWrite', 'stencilFunc', 'stencilRef',
    'stencilFuncMask', 'stencilFail', 'stencilZFail', 'stencilZPass', 'stencilWriteMask',
    'polygonOffset', 'depthPacking', 'clipIntersection', 'clippingPlanes', 'defines', 'userData']) {
    if (b[k] !== undefined) o[k] = b[k];
  }
  // colours/vectors are shared by reference above; clone the mutable ones so later edits of the
  // GLSL base (or of this copy) cannot leak into the other renderer
  m.color = base.color.clone();
  m.emissive = base.emissive.clone();
  if (base.normalScale) m.normalScale = base.normalScale.clone();
  if ((base as N).specularColor) (m as N).specularColor = (base as N).specularColor.clone();
  return m;
}

/** A scalar uniform kept in sync with the { value } object the GLSL patch reads. */
const synced = (src: { value: number }) => (uniform as N)(src.value).onRenderUpdate(() => src.value);

/** The patches' hash: fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453). */
const hash3 = (p: N) => fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
const hash2 = (p: N) => fract(sin(dot(p, vec2(12.9898, 78.233))).mul(43758.5453));

/** Lamp glass (`lamp_light`): totalEmissiveRadiance = tint * gain * uNight, replacing whatever
 *  emissive/emissiveMap the base carried, exactly as the GLSL replace does. */
function lampGlass(a: Args): THREE.Material {
  const m = copyBase(a.base);
  const t = a.tint ?? [1, 0.72, 0.42];
  m.emissiveNode = vec3(t[0], t[1], t[2]).mul(a.gain ?? 2.4).mul(synced(a.night!)) as N;
  return m;
}

/** Street-lamp heads: emissive vec3(1, .76, .48) * 6 * uNight * instanceColor.rgb, so a
 *  knocked-over lamp (instance colour near black, #342) stays dark. The diffuse instance-colour
 *  multiply is the node material's own, as vColor's was in GLSL. */
function lampHead(a: Args): THREE.Material {
  const m = copyBase(a.base);
  m.emissiveNode = vec3(1.0, 0.76, 0.48).mul(6.0).mul(synced(a.night!)).mul(instanceColor as N) as N;
  return m;
}

/** Bark (props.ts, hero.ts): diffuse scaled by streaks around the trunk (or, smooth, by a coarse
 *  cell hash with dark flecks), from the geometry position the GLSL passes as vBP. */
function bark(a: Args): THREE.Material {
  const m = copyBase(a.base);
  const p = (positionGeometry as N).toVarying('vBarkPos');
  const f = a.smooth
    ? float(0.9).add(hash3(floor(p.mul(vec3(4.0, 1.5, 4.0)))).mul(0.12))
      .sub(step(0.93, hash3(floor(p.mul(9.0)))).mul(0.08))
    : float(0.82).add(sin(atan(p.z, p.x).mul(23.0).add(p.y.mul(1.3))).mul(0.5).add(0.5).mul(0.16))
      .add(hash3(floor(p.mul(7.0))).mul(0.08));
  m.colorNode = vec4((materialColor as N).rgb.mul(f), (materialColor as N).a) as N;
  return m;
}

/** Phoenix palm trunk (props.ts): the diamond leaf-base pattern from angle and height. */
function palmTrunk(a: Args): THREE.Material {
  const m = copyBase(a.base);
  const p = (positionGeometry as N).toVarying('vPalmPos');
  const dp = vec2(atan(p.z, p.x).mul(2.2), p.y.mul(4.0));
  const f = fract(vec2(dp.x.add(dp.y), dp.x.sub(dp.y)).mul(0.5));
  const edge = min(min(f.x, float(1).sub(f.x)), min(f.y, float(1).sub(f.y)));
  const k = float(0.7).add(smoothstep(0.0, 0.25, edge).mul(0.35));
  m.colorNode = vec4((materialColor as N).rgb.mul(k), (materialColor as N).a) as N;
  return m;
}

/** Ring-bench painted metal (hero.ts): fine grain plus pale chips on up-facing spots. The chip
 *  colour replaces the vertex-coloured paint in GLSL (mix after <color_fragment>), so vertex
 *  colours are read manually here instead of letting the node material multiply them in after. */
function heroMetal(a: Args): THREE.Material {
  const m = copyBase(a.base);
  m.vertexColors = false;
  const p = (positionGeometry as N).toVarying('vMetalPos');
  const n = (normalGeometry as N).toVarying('vMetalNormal');
  const grain = float(0.95).add(hash3(floor(p.mul(26.0))).mul(0.09));
  const chip = step(0.994, hash3(floor(p.mul(130.0)))).mul(clamp(n.y, 0.0, 1.0));
  const paint = (materialColor as N).rgb.mul((vertexColor() as N).rgb).mul(grain);
  m.colorNode = vec4(mix(paint, vec3(0.42, 0.5, 0.44), chip.mul(0.4)), (materialColor as N).a) as N;
  return m;
}

/** Ring-bench raised-bed soil (hero.ts): leaf litter cells and fallen-leaf patches, from xz. */
function heroSoil(a: Args): THREE.Material {
  const m = copyBase(a.base);
  const sp = (positionGeometry as N).xz.toVarying('vSoilPos');
  const leaf = hash2(floor(sp.mul(14.0)));
  const rgb = (materialColor as N).rgb.mul(float(0.65).add(leaf.mul(0.6)));
  const fallen = step(0.93, hash2(floor(sp.mul(6.0)).add(3.0))).mul(0.7);
  m.colorNode = vec4(mix(rgb, vec3(0.45, 0.36, 0.2), fallen), (materialColor as N).a) as N;
  return m;
}

/** Instanced trees (details.ts): the crown (vertex colour white, g > 0.9) takes the instance
 *  colour, the trunk keeps its vertex colour, and the crown sways in the wind. GLSL rewrites
 *  vColor in the vertex shader; the node material would multiply vertex and instance colours
 *  together, so the chosen colour is divided by the instance colour to cancel its automatic
 *  multiply (instance colours here are crown greens, never a zero channel). The sway is added
 *  before the instance matrix, as <begin_vertex> ran before instancing in GLSL: positionNode
 *  replaces the already-instanced position, so it rebuilds it from the geometry position. */
function tree(a: Args): THREE.Material {
  const m = copyBase(a.base);
  m.vertexColors = false;
  const vc = vertexColor() as N;
  const chosen = vc.g.greaterThan(0.9).select(instanceColor as N, vc.rgb);
  m.colorNode = vec4((materialColor as N).rgb.mul(chosen).div(instanceColor as N), (materialColor as N).a) as N;
  const inst = referenceAttribute('instanceMatrix', 'mat4') as N;
  const o = inst[3].xyz;
  const sway = sin(synced(a.time!).mul(1.3).add(o.x.mul(0.13)).add(o.z.mul(0.11))).mul(0.025)
    .mul(smoothstep(0.3, 1.0, (positionGeometry as N).y));
  const local = (positionGeometry as N).add(vec3(sway, 0, sway.mul(0.6)));
  m.positionNode = inst.mul(vec4(local, 1)).xyz as N;
  return m;
}

/** Zombie horde body (zombies/body.ts): skinning from the baked bone-matrix texture (texelFetch
 *  per bone, aFrame picks the row), then the sickly tint and blotches over the map. Position and
 *  normal are skinned before the instance matrix, as <beginnormal_vertex>/<begin_vertex> ran
 *  before instancing in GLSL; positionNode therefore rebuilds the instanced position itself. */
function zombieHorde(a: Args): THREE.Material {
  const m = copyBase(a.base);
  const bones = texture(a.bones!) as N;
  const aBone = attribute('aBone', 'vec4') as N;
  const aWeight = attribute('aWeight', 'vec4') as N;
  const row = (attribute('aFrame', 'float') as N).toInt();
  const bone = (i: N) => {
    const x = i.toInt().mul(4);
    return mat4(bones.load(ivec2(x, row)), bones.load(ivec2(x.add(1), row)),
      bones.load(ivec2(x.add(2), row)), bones.load(ivec2(x.add(3), row)));
  };
  const skin = bone(aBone.x).mul(aWeight.x).add(bone(aBone.y).mul(aWeight.y))
    .add(bone(aBone.z).mul(aWeight.z)).add(bone(aBone.w).mul(aWeight.w));
  const inst = referenceAttribute('instanceMatrix', 'mat4') as N;
  const skinned = skin.mul(vec4(positionGeometry as N, 1)).xyz;
  m.positionNode = inst.mul(vec4(skinned, 1)).xyz as N;
  const skinNormal = normalize(skin.mul(vec4(normalGeometry as N, 0)).xyz);
  const instNormal = mat3(inst).mul(skinNormal).toVarying('vZombieNormal');
  m.normalNode = transformNormalToView(instNormal) as N;
  const tint = (attribute('aTint', 'float') as N).toVarying('vZombieTint');
  const diffuse = (materialColor as N).rgb;
  const zl = dot(diffuse, vec3(0.3, 0.55, 0.15));
  let rgb: N = (mix as N)(diffuse, (vec3 as N)(zl).mul(vec3(0.55, 0.74, 0.45)), float(0.78).add(tint.mul(0.18)))
    .mul(float(0.78).sub(tint.mul(0.22)));
  const zq = (uv() as N).mul(38.0).add(tint.mul(17.0));
  const zn = hash2(floor(zq));
  const zn2 = fract(sin((dot as N)((floor as N)(zq.mul(0.37).add(3.1)), vec2(39.3468, 11.135))).mul(24634.6345));
  const blot = smoothstep(0.62, 0.9, zn.mul(0.45).add(zn2.mul(0.55)));
  rgb = (mix as N)(rgb, vec3(0.22, 0.05, 0.04), blot.mul(0.75));
  m.colorNode = vec4(rgb, (materialColor as N).a) as N;
  return m;
}

/** Zombie ground decals (zombies/scenery.ts): each instance shows one quarter of the atlas,
 *  vMapUv = uv * 0.5 + aTile. The map is sampled here with that offset, so it comes off the
 *  copied base (materialColor would sample it at the plain uv as well). */
function zombieDecal(a: Args): THREE.Material {
  const m = copyBase(a.base);
  const map = a.base.map!;
  m.map = null;
  const tile = (attribute('aTile', 'vec2') as N).toVarying('vDecalTile');
  const tex = texture(map).sample((uv() as N).mul(0.5).add(tile));
  m.colorNode = vec4((materialColor as N).rgb.mul(tex.rgb), tex.a) as N;
  return m;
}

export function simpleNodeMaterial(name: string, args?: unknown): THREE.Material | undefined {
  const a = (args ?? {}) as Args;
  switch (name) {
    case 'lamp-glass': return lampGlass(a);
    case 'lamp-head': return lampHead(a);
    case 'bark': return bark(a);
    case 'palm-trunk': return palmTrunk(a);
    case 'hero-metal': return heroMetal(a);
    case 'hero-soil': return heroSoil(a);
    case 'tree': return tree(a);
    case 'zombie-horde': return zombieHorde(a);
    case 'zombie-decal': return zombieDecal(a);
    default: return undefined;
  }
}
