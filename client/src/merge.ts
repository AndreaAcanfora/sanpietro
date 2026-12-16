import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Fewer draw calls: the static meshes of a model that share a material drawn as one mesh.
 *
 * Every mesh is a draw call, and another in each shadow map it falls in. The community models arrive with a mesh per
 * part (one of them 2230 meshes on 96 materials), the gozzi are built of 78 boxes and tubes on 26 materials: on the
 * lungomare the models and the boats made about 700 of the frame's 711 draw calls and two thirds of the shadow pass's.
 * Merged once when they are made, they cost a call per material (or per kind of material, `dedupe`).
 *
 * Only what stays as it was is merged: visible meshes (not instanced, skinned or morphing, one material each, plain
 * float positions), outside the `keep` subtrees (parts the game moves or looks up: a boat's wheel and gangway). The
 * merged mesh is put in the root, in the root's own coordinates, where the originals were, and they are removed. A
 * merged mesh keeps the flags of its parts (shadows, render order, culling, layers): parts that
 * differ in them are not merged together.
 */

/** a key that is the same for two materials that draw the same way (dedupe), or the material's own uuid when it has
 * code of its own (onBeforeCompile, its own program key) or something the key cannot compare */
export function materialKey(m: THREE.Material): string {
  if (Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile') || Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey')) return m.uuid;
  if ((m as { isNodeMaterial?: boolean }).isNodeMaterial) return m.uuid;   // TSL graphs are code too, and JSON cannot tell two apart
  const parts: string[] = [m.type];
  const r = m as unknown as Record<string, unknown>;
  for (const k of Object.keys(m).sort()) {
    if (k === 'uuid' || k === 'name' || k === 'id' || k === 'version' || k === '_listeners') continue;
    const v = r[k] as { isColor?: boolean; isTexture?: boolean; isVector2?: boolean; isVector3?: boolean; uuid?: string;
      getHexString?: () => string; toArray?: () => number[] } | null | undefined | number | string | boolean;
    if (typeof v === 'function') return m.uuid;
    if (v === null || v === undefined || typeof v !== 'object') parts.push(`${k}=${v}`);
    else if (v.isColor) parts.push(`${k}=${v.getHexString!()}`);
    else if (v.isTexture) parts.push(`${k}=${v.uuid}`);
    else if (v.isVector2 || v.isVector3) parts.push(`${k}=${v.toArray!().join(',')}`);
    else {
      try { parts.push(`${k}=${JSON.stringify(v)}`); } catch { return m.uuid; }
    }
  }
  return parts.join('|');
}

/** a mesh that can be merged: plain, static, one material, float positions */
function mergeable(o: THREE.Object3D): o is THREE.Mesh {
  const m = o as THREE.Mesh & { isInstancedMesh?: boolean; isSkinnedMesh?: boolean; isBatchedMesh?: boolean };
  if (!m.isMesh || m.isInstancedMesh || m.isSkinnedMesh || m.isBatchedMesh || Array.isArray(m.material) || !m.material) return false;
  const g = m.geometry;
  // groups (a box has one per face) mean nothing under a single material: three draws the whole geometry
  if (!g || Object.keys(g.morphAttributes).length) return false;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  const p = g.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!p || (p as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || p.normalized || !(p.array instanceof Float32Array)) return false;
  // a part with no vertices, or a non-finite one (a truncated model), is left as it is:
  // merging it would put NaN into the merged bounding sphere and warn in the console
  if (!p.count) return false;
  for (let i = 0; i < p.array.length; i++) if (!Number.isFinite(p.array[i])) return false;
  for (const k in g.attributes) if ((g.attributes[k] as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return false;
  return true;
}

/** the attributes' names, sizes and types, and whether it is indexed: geometries that merge together */
function geometryKey(g: THREE.BufferGeometry): string {
  const a = Object.keys(g.attributes).sort().map((k) => {
    const at = g.attributes[k] as THREE.BufferAttribute;
    return `${k}:${at.itemSize}:${at.normalized ? 'n' : ''}:${at.array.constructor.name}`;
  });
  return `${a.join(',')}|${g.index ? 'i' : 'n'}`;
}

const _m = new THREE.Matrix4();

/** a part's geometry in the root's coordinates (winding turned back where the part was mirrored) */
function baked(mesh: THREE.Mesh, rootInverse: THREE.Matrix4): THREE.BufferGeometry {
  _m.multiplyMatrices(rootInverse, mesh.matrixWorld);
  const g = mesh.geometry.clone();
  g.clearGroups();
  g.applyMatrix4(_m);
  if (_m.determinant() < 0) {
    // three turns a mirrored object's faces round when it draws it: baked in, the triangles have to turn
    if (g.index) {
      const ix = g.index.array;
      for (let i = 0; i + 2 < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
      g.index.needsUpdate = true;
    } else {
      for (const k in g.attributes) {
        const at = g.attributes[k] as THREE.BufferAttribute, s = at.itemSize, arr = at.array;
        for (let v = 0; v + 2 < at.count; v += 3) {
          for (let c = 0; c < s; c++) { const t = arr[(v + 1) * s + c]; arr[(v + 1) * s + c] = arr[(v + 2) * s + c]; arr[(v + 2) * s + c] = t; }
        }
        at.needsUpdate = true;
      }
    }
  }
  return g;
}

export interface MergeOptions {
  /** subtrees left as they are: parts the game moves, hides or looks up by name */
  keep?: Iterable<THREE.Object3D | undefined>;
  /** merge parts whose materials are different objects but draw the same way (materialKey); the first one is kept */
  dedupe?: boolean;
}

/** merge the static meshes under root that share a material; returns how many meshes it removed */
export function mergeByMaterial(root: THREE.Object3D, o: MergeOptions = {}): number {
  root.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const keep = new Set([...(o.keep ?? [])].filter((x): x is THREE.Object3D => !!x));
  const groups = new Map<string, THREE.Mesh[]>();
  const visit = (obj: THREE.Object3D) => {
    if (keep.has(obj) || !obj.visible) return;            // hidden now: somebody will show it, as it is
    if (obj !== root && mergeable(obj)) {
      const mat = obj.material as THREE.Material;
      const key = [o.dedupe ? materialKey(mat) : mat.uuid, geometryKey(obj.geometry), obj.castShadow, obj.receiveShadow,
        obj.renderOrder, obj.frustumCulled, obj.layers.mask].join('#');
      let l = groups.get(key);
      if (!l) groups.set(key, l = []);
      l.push(obj);
    }
    for (const c of obj.children) visit(c);
  };
  visit(root);
  let removed = 0;
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    const merged = mergeGeometries(meshes.map((m) => baked(m, inverse)));
    if (!merged) continue;                                 // not compatible after all: left as they were
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    const first = meshes[0];
    const mesh = new THREE.Mesh(merged, first.material);
    mesh.name = `merged:${(first.material as THREE.Material).name || first.name}`;
    mesh.castShadow = first.castShadow; mesh.receiveShadow = first.receiveShadow;
    mesh.renderOrder = first.renderOrder; mesh.frustumCulled = first.frustumCulled; mesh.layers.mask = first.layers.mask;
    // nothing of theirs is on the GPU yet (they are merged when made): the garbage collector frees the rest, and a
    // geometry or material another mesh still uses is not disposed under it
    for (const m of meshes) m.removeFromParent();
    root.add(mesh);
    mesh.updateMatrixWorld(true);
    removed += meshes.length - 1;
  }
  return removed;
}

/**
 * A model as one mesh for far away: every visible mesh in the root's coordinates, its material's colour baked into
 * the vertices (textures dropped: at that distance a hull is its colour), merged into a single geometry with one
 * plain material. A boat of 21 materials costs one draw call beyond the distance its LOD switches at (boat.ts).
 * Null when the root has nothing to merge.
 */
export function farCopy(root: THREE.Object3D, material?: THREE.Material): THREE.Mesh | null {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const parts: THREE.BufferGeometry[] = [];
  let shadow = false;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible || (m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return;
    const pos = m.geometry.getAttribute('position');
    if (!pos) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const mat = mats[0] as THREE.MeshStandardMaterial;
    if (!mat || mat.visible === false || (mat.transparent && mat.opacity < 0.3)) return;   // glass and decals: gone
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', pos.clone());
    const n = m.geometry.getAttribute('normal');
    if (n) g.setAttribute('normal', n.clone());
    if (m.geometry.index) g.setIndex(m.geometry.index.clone());
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    const c = (mat.color ?? new THREE.Color(0.8, 0.8, 0.8)).clone();
    if (mat.map) c.multiplyScalar(0.85);                   // a textured part reads a little darker than its tint
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
    shadow ||= m.castShadow;
  });
  if (!parts.length) return null;
  // all indexed or none, for mergeGeometries
  const indexed = parts.every((p) => p.index);
  const same = indexed ? parts : parts.map((p) => (p.index ? p.toNonIndexed() : p));
  if (!same.every((p) => p.getAttribute('normal'))) for (const p of same) if (!p.getAttribute('normal')) p.computeVertexNormals();
  const geo = mergeGeometries(same, false);
  if (!geo) return null;
  const mesh = new THREE.Mesh(geo, material ?? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.05 }));
  mesh.castShadow = shadow; mesh.receiveShadow = true;
  mesh.name = 'far';
  return mesh;
}
