import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { MeshoptSimplifier } from 'meshoptimizer';
import { armAngle, buildClip, restOf, type Pose } from '../anims';
import type { CharacterTemplate } from '../characters';
import { nodeMaterial } from '../backend';

/**
 * The zombies' bodies, drawn all at once: the game's own characters (characters.ts), simplified to a few thousand
 * triangles, their skinning done on the graphics card from a texture of baked bone matrices (every bone, every frame
 * of every zombie clip), each zombie an instance with its own frame. One draw call for a whole kind of zombie,
 * however many there are: a skinned mesh each (the players' way) would be a hundred and fifty draw calls and a
 * hundred and fifty skeletons to update on the main thread.
 *
 * The clips are made here from the shared rig (anims.ts poses): the shamble (arms out in front, dragging a foot), the
 * run, tearing planks off (both arms clawing), the bite (a lunge), and the fall.
 */

export interface ClipRange { start: number; frames: number; fps: number; loop: boolean }
export type ZClip = 'shamble' | 'run' | 'tear' | 'bite' | 'die';
export const FPS = 30;

/** the zombie clips from a character's rig */
export function zombieClips(model: THREE.Object3D): Record<ZClip, THREE.AnimationClip> {
  const rest = restOf(model);
  const A = armAngle(model);
  const sin = (u: number, ph = 0) => Math.sin((u + ph) * Math.PI * 2);
  const cyc = (d: number, n: number, f: (u: number) => Pose) =>
    Array.from({ length: n + 1 }, (_, i) => ({ t: (d * i) / n, pose: f((i % n) / n) }));
  // arms raised in front, a little apart, hands hanging
  const reach = (l: number, r: number): Pose => ({
    LeftArm: [['z', -A + 8], ['x', l]], RightArm: [['z', A - 8], ['x', r]],
    LeftForeArm: [['x', -12]], RightForeArm: [['x', -18]], LeftHand: [['x', 35]], RightHand: [['x', 40]],
  });
  const shamble = buildClip(rest, 'shamble', cyc(1.6, 12, (u) => ({
    ...reach(-80 + 6 * sin(u), -74 - 6 * sin(u)),
    Spine02: [['x', 14], ['z', 5 * sin(u)]], Spine01: [['y', 6 * sin(u)]], neck: [['x', -10]], Head: [['z', 14], ['x', 6 * sin(u * 2)]],
    // the left leg stiff and dragged, the right one stepping
    LeftUpLeg: [['x', -18 * sin(u)]], LeftLeg: [['x', 6 + 6 * Math.max(0, sin(u, 0.25))]], LeftFoot: [['y', 18]],
    RightUpLeg: [['x', 24 * sin(u)]], RightLeg: [['x', 10 + 34 * Math.max(0, sin(u, 0.75))]],
  })), 1.6);
  const run = buildClip(rest, 'run', cyc(0.7, 10, (u) => ({
    ...reach(-70 + 25 * sin(u), -70 - 25 * sin(u)),
    Spine02: [['x', 28]], neck: [['x', -18]], Head: [['x', -10], ['z', 10]],
    LeftUpLeg: [['x', -45 * sin(u)]], RightUpLeg: [['x', 45 * sin(u)]],
    LeftLeg: [['x', 15 + 60 * Math.max(0, sin(u, 0.25))]], RightLeg: [['x', 15 + 60 * Math.max(0, sin(u, 0.75))]],
  })), 0.7);
  const tear = buildClip(rest, 'tear', cyc(1.4, 10, (u) => ({
    LeftArm: [['z', -A + 20], ['x', -110 + 60 * sin(u)]], RightArm: [['z', A - 20], ['x', -110 - 60 * sin(u)]],
    LeftForeArm: [['x', -40 - 30 * Math.max(0, sin(u))]], RightForeArm: [['x', -40 - 30 * Math.max(0, -sin(u))]],
    Spine02: [['x', 20 + 8 * sin(u * 2)]], Head: [['x', 10]],
    LeftUpLeg: [['x', -15]], LeftLeg: [['x', 25]], RightUpLeg: [['x', 10]], RightLeg: [['x', 15]],
  })), 1.4);
  const lunge: Pose = { ...reach(-95, -95), Spine02: [['x', 32]], Head: [['x', 15]], LeftUpLeg: [['x', -30]], LeftLeg: [['x', 30]], RightUpLeg: [['x', 15]] };
  const back: Pose = { ...reach(-60, -60), Spine02: [['x', 4]], Head: [['x', -10]] };
  const bite = buildClip(rest, 'bite', [{ t: 0, pose: back }, { t: 0.45, pose: lunge }, { t: 0.65, pose: lunge }, { t: 1.1, pose: back }], 1.1);
  const fall1: Pose = { ...reach(-30, -40), Spine02: [['x', -25]], Head: [['x', -25]], LeftLeg: [['x', 40]], RightLeg: [['x', 50]], LeftUpLeg: [['x', -20]] };
  const down: Pose = {
    Hips: [['x', -88]], LeftArm: [['z', -A + 70], ['x', -20]], RightArm: [['z', A - 80], ['x', -10]],
    LeftForeArm: [['x', -20]], RightForeArm: [['x', -40]], Head: [['y', 35]], LeftUpLeg: [['x', -10], ['z', 8]], RightUpLeg: [['z', -12]],
    LeftLeg: [['x', 15]], RightLeg: [['x', 25]],
  };
  const die = buildClip(rest, 'die', [
    { t: 0, pose: {} }, { t: 0.3, pose: fall1, hips: [0, -0.25, -0.15] }, { t: 0.8, pose: down, hips: [0, -0.78, -0.7] }, { t: 1.2, pose: down, hips: [0, -0.8, -0.75] },
  ], 1.2);
  return { shamble, run, tear, bite, die };
}

export interface Baked {
  geometry: THREE.BufferGeometry;
  map: THREE.Texture | null;
  bones: THREE.DataTexture;
  clips: Record<ZClip, ClipRange>;
  triangles: number;
}

/** a character simplified to about `tris` triangles, its zombie clips baked into a bone texture */
export async function bake(t: CharacterTemplate, tris: number): Promise<Baked> {
  const root = cloneSkinned(t.scene);
  let mesh: THREE.SkinnedMesh | undefined;
  root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh && !mesh) mesh = o as THREE.SkinnedMesh; });
  if (!mesh) throw new Error('no skinned mesh');
  const sk = mesh.skeleton;
  // ---- the simplified body: positions, normals, uv and the skin, as plain floats
  const g = mesh.geometry;
  const pos = g.getAttribute('position'), nrm = g.getAttribute('normal'), uv = g.getAttribute('uv');
  const si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
  const n = pos.count;
  const P = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { P[i * 3] = pos.getX(i); P[i * 3 + 1] = pos.getY(i); P[i * 3 + 2] = pos.getZ(i); }
  const index = g.getIndex();
  const I = new Uint32Array(index ? index.count : n);
  for (let i = 0; i < I.length; i++) I[i] = index ? index.getX(i) : i;
  await MeshoptSimplifier.ready;
  // uv seams and the silhouette count: the uv as attributes, so the face and the clothes keep their place
  const UV = new Float32Array(n * 2);
  if (uv) for (let i = 0; i < n; i++) { UV[i * 2] = uv.getX(i); UV[i * 2 + 1] = uv.getY(i); }
  const [small] = MeshoptSimplifier.simplifyWithAttributes(I, P, 3, UV, 2, [0.5, 0.5], null, Math.min(I.length, tris * 3), 0.05, ['Prune']);
  const [remap, used] = MeshoptSimplifier.compactMesh(small);
  // compactMesh rewrote `small` in place to the new numbering; remap: old vertex -> new (or ~0 when unused)
  const out = new THREE.BufferGeometry();
  const a3 = new Float32Array(used * 3), n3 = new Float32Array(used * 3), u2 = new Float32Array(used * 2), i4 = new Float32Array(used * 4), w4 = new Float32Array(used * 4);
  for (let o = 0; o < n; o++) {
    const v = remap[o];
    if (v === undefined || v === 0xffffffff || v >= used) continue;
    a3[v * 3] = P[o * 3]; a3[v * 3 + 1] = P[o * 3 + 1]; a3[v * 3 + 2] = P[o * 3 + 2];
    if (nrm) { n3[v * 3] = nrm.getX(o); n3[v * 3 + 1] = nrm.getY(o); n3[v * 3 + 2] = nrm.getZ(o); }
    u2[v * 2] = UV[o * 2]; u2[v * 2 + 1] = UV[o * 2 + 1];
    for (let k = 0; k < 4; k++) { i4[v * 4 + k] = si.getComponent(o, k); w4[v * 4 + k] = sw.getComponent(o, k); }
  }
  out.setAttribute('position', new THREE.BufferAttribute(a3, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(n3, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(u2, 2));
  out.setAttribute('aBone', new THREE.BufferAttribute(i4, 4));
  out.setAttribute('aWeight', new THREE.BufferAttribute(w4, 4));
  out.setIndex(new THREE.BufferAttribute(small, 1));
  if (!nrm) out.computeVertexNormals();
  out.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2);
  // ---- the bone matrices, frame by frame, in the character's own space
  const clips = zombieClips(root);
  const order: ZClip[] = ['shamble', 'run', 'tear', 'bite', 'die'];
  const ranges = {} as Record<ZClip, ClipRange>;
  let frames = 0;
  for (const c of order) {
    const f = Math.max(2, Math.round(clips[c].duration * FPS));
    ranges[c] = { start: frames, frames: f, fps: FPS, loop: c !== 'die' };
    frames += f;
  }
  const B = sk.bones.length;
  const data = new Float32Array(B * 4 * frames * 4);
  const mixer = new THREE.AnimationMixer(root);
  const rootInv = new THREE.Matrix4();
  const m = new THREE.Matrix4(), tmp = new THREE.Matrix4();
  for (const c of order) {
    mixer.stopAllAction();
    const act = mixer.clipAction(clips[c]);
    act.reset().play();
    const r = ranges[c];
    for (let f = 0; f < r.frames; f++) {
      const time = r.loop ? (f / r.frames) * clips[c].duration : Math.min(clips[c].duration, f / FPS);
      mixer.setTime(time);
      root.updateMatrixWorld(true);
      rootInv.copy(root.matrixWorld).invert();
      sk.update();
      for (let b = 0; b < B; b++) {
        tmp.fromArray(sk.boneMatrices!, b * 16);
        // root space = root^-1 * meshWorld * bindInverse * bone * bind
        m.copy(rootInv).multiply(mesh.matrixWorld).multiply(mesh.bindMatrixInverse).multiply(tmp).multiply(mesh.bindMatrix);
        const e = m.elements;
        const row = r.start + f;
        for (let col = 0; col < 4; col++) {
          const o = ((row * B * 4) + b * 4 + col) * 4;
          data[o] = e[col * 4]; data[o + 1] = e[col * 4 + 1]; data[o + 2] = e[col * 4 + 2]; data[o + 3] = e[col * 4 + 3];
        }
      }
    }
  }
  mixer.stopAllAction();
  const bones = new THREE.DataTexture(data, B * 4, frames, THREE.RGBAFormat, THREE.FloatType);
  bones.minFilter = bones.magFilter = THREE.NearestFilter;
  bones.needsUpdate = true;
  const mat = mesh.material as THREE.MeshStandardMaterial;
  return { geometry: out, map: mat.map ?? null, bones, clips: ranges, triangles: small.length / 3 };
}

/** the material that skins each instance at its own frame (aFrame) and tints it (aTint: 0..1, how far gone) */
export function hordeMaterial(b: Baked): THREE.Material {
  const mat = new THREE.MeshStandardMaterial({ map: b.map, roughness: 0.85, metalness: 0 });
  const node = nodeMaterial('zombie-horde', { base: mat, bones: b.bones });
  if (node) return node;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBones = { value: b.bones };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aBone; attribute vec4 aWeight; attribute float aFrame; attribute float aTint;
uniform highp sampler2D uBones; varying float vTint; varying vec2 vZUv;
mat4 zBone(float i, int row) {
  int x = int(i) * 4;
  return mat4(texelFetch(uBones, ivec2(x, row), 0), texelFetch(uBones, ivec2(x + 1, row), 0),
              texelFetch(uBones, ivec2(x + 2, row), 0), texelFetch(uBones, ivec2(x + 3, row), 0));
}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
int zRow = int(aFrame);
mat4 zSkin = zBone(aBone.x, zRow) * aWeight.x + zBone(aBone.y, zRow) * aWeight.y + zBone(aBone.z, zRow) * aWeight.z + zBone(aBone.w, zRow) * aWeight.w;
objectNormal = normalize((zSkin * vec4(objectNormal, 0.0)).xyz);
vTint = aTint; vZUv = uv;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
transformed = (zSkin * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTint; varying vec2 vZUv;')
      .replace('#include <map_fragment>', `#include <map_fragment>
// sickly: greyed and green, darker the further gone, with dark blotches of dried blood and dirt over skin and
// clothes (a noise on the texture's coordinates, so each body has its own and they stay put as it moves)
float zl = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(zl) * vec3(0.55, 0.74, 0.45), 0.78 + 0.18 * vTint) * (0.78 - 0.22 * vTint);
vec2 zq = vZUv * 38.0 + vTint * 17.0;
float zn = fract(sin(dot(floor(zq), vec2(12.9898, 78.233))) * 43758.5453);
float zn2 = fract(sin(dot(floor(zq * 0.37 + 3.1), vec2(39.3468, 11.135))) * 24634.6345);
float blot = smoothstep(0.62, 0.9, zn * 0.45 + zn2 * 0.55);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22, 0.05, 0.04), blot * 0.75);`);
  };
  mat.customProgramCacheKey = () => 'horde';
  return mat;
}
