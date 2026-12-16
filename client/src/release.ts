import * as THREE from 'three';
import type { GameRenderer } from './backend';

/**
 * The copies three.js keeps after the graphics card has a thing.
 *
 * three keeps every buffer it uploads (a geometry's positions, normals, uvs, index) and every compressed texture's
 * mipmaps in JavaScript after the upload, in case it has to upload them again. Most of the island never changes once
 * built: a model, a hero area's facades and paving, a chunk of walls or buildings, a terrain tile. Measured on a phone
 * at the default start (production build), those copies were about 95 MB of geometry and 76 MB of compressed texture
 * data, more than half of the JS heap. Here an owner that is done reading its objects (merges, colliders, distant
 * copies all made) gives them up: each buffer's copy is dropped as soon as it is on the card (at once if it already
 * is), each compressed texture's mipmaps once every texture sharing them is.
 *
 * What it costs: the object cannot be read or built from again. Its bounding box and sphere are computed first (the
 * camera's culling and the editor's boxes use those); a merge, a clone's geometry, a raycast or a vertex edit of a
 * given-up object would see no vertices. So only objects nobody reads again are given up: not skinned or morphed
 * meshes, not the library's templates and editable furniture, not interiors (interior.ts reads their floors), not
 * anything whose `keep` says so. A disposed geometry drawn again would draw nothing: owners give up only objects
 * they dispose for good when they drop them.
 */

type Buffer = THREE.BufferAttribute | THREE.InterleavedBuffer;
const onCard = new WeakSet<Buffer>();
const giveUp = new WeakSet<Buffer>();

function drop(b: Buffer) {
  const Array = b.array.constructor as new (n: number) => THREE.TypedArray;
  if (b.array.length) b.array = new Array(0);
}

// three calls onUploadCallback once a buffer is on the card (WebGLAttributes): note it, and drop a given-up copy
for (const proto of [THREE.BufferAttribute.prototype, THREE.InterleavedBuffer.prototype] as unknown as { onUploadCallback(): void }[]) {
  const before = proto.onUploadCallback;
  proto.onUploadCallback = function (this: Buffer) {
    before.call(this);
    onCard.add(this);
    if (giveUp.has(this)) drop(this);
  };
}

function giveUpBuffer(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null | undefined) {
  if (!a) return;
  const b = (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data : a as THREE.BufferAttribute;
  if (b.usage !== THREE.StaticDrawUsage) return;            // a buffer the game rewrites keeps its copy
  if (onCard.has(b)) drop(b); else giveUp.add(b);
}

/** whether a buffer's copy is (or will be) dropped: for tests */
export function givenUp(a: THREE.BufferAttribute): boolean {
  return giveUp.has(a) || (onCard.has(a) && a.array.length === 0);
}

/**
 * This geometry's buffers are on the card: drop the copies that were given up. WebGL reports each upload itself
 * (onUploadCallback above); the node backend (?webgpu) never calls it, so without this every given-up geometry
 * kept its JavaScript copy for the whole session there — the tens of megabytes this module exists to save, and
 * the garbage collection that goes with them. The warmup (warmup.ts) calls this for what it compiles and draws.
 */
export function geometryUploaded(g: THREE.BufferGeometry): void {
  const mark = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null | undefined) => {
    if (!a) return;
    const b = (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data : a as THREE.BufferAttribute;
    onCard.add(b);
    if (giveUp.has(b)) drop(b);
  };
  for (const k in g.attributes) mark(g.attributes[k] as THREE.BufferAttribute);
  mark(g.index);
}

type Roots = THREE.Object3D | undefined | (THREE.Object3D | undefined)[];

/** the meshes of the subtrees whose geometry may be given up */
function* plainMeshes(roots: Roots, keep: Set<THREE.Object3D>): Generator<THREE.Mesh> {
  const stack = (Array.isArray(roots) ? roots : [roots]).filter((o): o is THREE.Object3D => !!o);
  while (stack.length) {
    const o = stack.pop()!;
    if (keep.has(o) || o.userData.edit || o.userData.keepData) continue;
    const m = o as THREE.Mesh;
    if ((m.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) && !(m as THREE.SkinnedMesh).isSkinnedMesh
      && !(m as THREE.InstancedMesh).isInstancedMesh && !m.morphTargetInfluences) yield m;
    stack.push(...o.children);
  }
}

/**
 * Give up the CPU copy of the geometry under `roots` once it is on the card. `keep`: subtrees left as they are
 * (parts read later); objects with userData.edit (editable furniture) or userData.keepData are kept too.
 */
export function releaseGeometry(roots: Roots, keep: Iterable<THREE.Object3D | undefined> = []): void {
  const kept = new Set([...keep].filter((o): o is THREE.Object3D => !!o));
  const seen = new Set<THREE.BufferGeometry>();
  for (const m of plainMeshes(roots, kept)) {
    const g = m.geometry;
    if (!g || seen.has(g) || Object.keys(g.morphAttributes).length) continue;
    seen.add(g);
    if (!g.getAttribute('position')?.array.length) continue;
    g.boundingBox ?? g.computeBoundingBox();
    g.boundingSphere ?? g.computeBoundingSphere();
    for (const k in g.attributes) giveUpBuffer(g.attributes[k] as THREE.BufferAttribute);
    giveUpBuffer(g.index);
  }
}

let renderer: GameRenderer | undefined;
/** the renderer whose uploads the compressed textures wait for */
export function setReleaseRenderer(r: GameRenderer) { renderer = r; }

const uploaded = (t: THREE.Texture) => ((renderer as THREE.WebGLRenderer).properties?.get(t) as { __version?: number } | undefined)?.__version === t.version;

/**
 * Give up the mipmaps of the compressed textures (KTX2) the materials under `roots` sample, once the card has them.
 * Textures sharing mipmaps (a texture and its clones with other wrapping) are waited for together: the copy goes when
 * the last of them under `roots` is uploaded, so pass every object that samples them. Their settings must not change
 * afterwards (a new setting uploads again).
 */
export function releaseTextures(roots: Roots): void {
  if (!renderer) return;
  const bySource = new Map<object, Set<THREE.CompressedTexture>>();
  const stack = (Array.isArray(roots) ? roots : [roots]).filter((o): o is THREE.Object3D => !!o);
  const meshes: THREE.Mesh[] = [];
  for (const r of stack) r.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  for (const m of meshes) {
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      if (!mat) continue;
      for (const v of Object.values(mat)) {
        const t = v as THREE.CompressedTexture | undefined;
        if (!t?.isCompressedTexture || !t.mipmaps?.length) continue;
        let s = bySource.get(t.source);
        if (!s) bySource.set(t.source, s = new Set());
        s.add(t);
      }
    }
  }
  for (const set of bySource.values()) {
    const waiting = new Set([...set].filter((t) => !uploaded(t)));
    const done = () => { for (const t of set) for (const mm of t.mipmaps as { data: ArrayBufferView }[]) if (mm.data?.byteLength) mm.data = new Uint8Array(0); };
    if (!waiting.size) { done(); continue; }
    for (const t of waiting) {
      const before = t.onUpdate;
      t.onUpdate = (tex: THREE.Texture) => {
        before?.(tex);
        t.onUpdate = before;
        waiting.delete(t);
        if (!waiting.size) done();
      };
    }
  }
}
