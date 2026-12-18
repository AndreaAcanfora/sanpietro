import * as THREE from 'three';
import { existsSync, readFileSync } from 'fs';

/**
 * A character GLB read in Node without GLTFLoader (no images, no DOM): the node tree with its transforms and the
 * skinned meshes (positions, triangles, joints, weights, bind matrices). Enough for tests on the rig.
 */
export function loadGlb(url: URL): THREE.Object3D {
  // Cittadino is committed base64-encoded (vite.config.ts decodes it for the game)
  const parts = [1, 2, 3, 4].filter((k) => existsSync(new URL(`${url.pathname}.b64.${k}`, url)))
    .map((k) => readFileSync(new URL(`${url.pathname}.b64.${k}`, url), 'utf8')).join('');
  const b = existsSync(url) ? readFileSync(url)
    : Buffer.from(parts || readFileSync(new URL(`${url.pathname}.b64`, url), 'utf8'), 'base64');
  const jl = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + jl).toString());
  const binOff = 20 + jl + 8, bin = b.subarray(binOff, binOff + b.readUInt32LE(20 + jl));
  const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const TYPE: Record<number, new (b: ArrayBuffer, o: number, n: number) => ArrayLike<number>> = {
    5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array,
  };
  const acc = (i: number) => {
    const a = j.accessors[i], bv = j.bufferViews[a.bufferView], n = SIZE[a.type], T = TYPE[a.componentType];
    const bytes = (T as unknown as { BYTES_PER_ELEMENT: number }).BYTES_PER_ELEMENT;
    const stride = bv.byteStride ?? n * bytes, start = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out = new Float32Array(a.count * n);
    const buf = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);
    for (let e = 0; e < a.count; e++) {
      const arr = new T(buf, start + e * stride, n);
      for (let k = 0; k < n; k++) out[e * n + k] = a.normalized ? arr[k] / (bytes === 1 ? 255 : 65535) : arr[k];
    }
    return { out, n, count: a.count };
  };
  const objs: THREE.Object3D[] = j.nodes.map((nd: { name?: string; skin?: number; mesh?: number; translation?: number[]; rotation?: number[]; scale?: number[] }, i: number) => {
    const isBone = j.skins?.some((s: { joints: number[] }) => s.joints.includes(i));
    const o = isBone ? new THREE.Bone() : new THREE.Group();
    o.name = nd.name ?? '';
    if (nd.translation) o.position.fromArray(nd.translation);
    if (nd.rotation) o.quaternion.fromArray(nd.rotation);
    if (nd.scale) o.scale.fromArray(nd.scale);
    return o;
  });
  j.nodes.forEach((nd: { children?: number[] }, i: number) => nd.children?.forEach((c) => objs[i].add(objs[c])));
  const root = new THREE.Group();
  for (const i of j.scenes[j.scene ?? 0].nodes) root.add(objs[i]);
  j.nodes.forEach((nd: { mesh?: number; skin?: number }, i: number) => {
    if (nd.mesh === undefined) return;
    for (const pr of j.meshes[nd.mesh].primitives) {
      const g = new THREE.BufferGeometry();
      const p = acc(pr.attributes.POSITION), J = acc(pr.attributes.JOINTS_0), W = acc(pr.attributes.WEIGHTS_0);
      g.setAttribute('position', new THREE.BufferAttribute(p.out, 3));
      g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(J.out), 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(W.out, 4));
      if (pr.indices !== undefined) g.setIndex(new THREE.BufferAttribute(new Uint32Array(acc(pr.indices).out), 1));
      const m = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
      objs[i].add(m);
      const skin = j.skins[nd.skin!], ibm = acc(skin.inverseBindMatrices).out;
      const bones = skin.joints.map((k: number) => objs[k] as THREE.Bone);
      const inv = bones.map((_: unknown, k: number) => new THREE.Matrix4().fromArray(ibm, k * 16));
      m.bind(new THREE.Skeleton(bones, inv), new THREE.Matrix4());     // as GLTFLoader does
    }
  });
  root.updateMatrixWorld(true);
  return root;
}
