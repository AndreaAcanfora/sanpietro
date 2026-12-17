import * as THREE from 'three';
import { napoleoneScooterBay } from './edits';
import { farCopy } from './merge';

/**
 * Instanced drawing of the library objects of the detailed areas (benches, lamps, bollards, kerbs, tables...).
 *
 * Every placed object stays an Object3D of its own (a "proxy" holding the editor key, the position and the
 * rotation, with an invisible box of the asset's size for the editor's colliders and highlight), but its meshes are
 * drawn by shared InstancedMeshes: one per asset, part (geometry + material) and level of detail, in cells (propCell)
 * so that frustum culling still works. Hundreds of copies of a model cost a handful of draw calls instead of
 * hundreds.
 *
 * The level of detail (the full model within 35 m, the light copy beyond, nothing past the object's cullR) and the
 * visibility (hidden or removed objects) are reassigned a few times a second; matrices of objects that moved (one
 * carried in the editor) are refreshed every frame.
 */

export interface InstancedPart { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; matrix: THREE.Matrix4; shadow: boolean }
export interface InstancedTemplate { hi: InstancedPart[]; lo: InstancedPart[]; box: THREE.Box3 }

/**
 * The side of the cells (m), set once before the first objects are placed (main.ts). 64 m on phones, where the GPU is
 * the limit and finer culling saves it work; 192 m on desktop, where the main thread is: on the lungomare the props
 * were ~700 of the frame's ~1300 draw calls with 64 m cells, a few hundred fewer with 192 m, for no measurable GPU
 * time (WebGL 41 -> 44 fps, ?webgpu 28 -> 32 fps on an M1 Pro, #194).
 */
export const propCell = { value: 64 };
const LOD_FAR = 35;
/** a share of every object's cullR, set by the graphics tier (quality.ts detail): fewer far props on phones */
export const propCull = { value: 1 };
/** however low the tier, things at least this far are drawn (m): the street around the player stays furnished */
const CULL_MIN = 45;
const boxMaterial = new THREE.MeshBasicMaterial({ visible: false });

/** the parts of a prepared scene: every mesh with its matrix relative to the scene's root */
export function partsOf(root: THREE.Object3D, shadow: boolean): InstancedPart[] {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const out: InstancedPart[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    out.push({ geometry: m.geometry, material: m.material, matrix: new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld), shadow: shadow && m.castShadow });
  });
  return out;
}

/** lod 2: drawn by the far batch (FarBatch below), with its instance there */
interface Slot { proxy: THREE.Object3D; seen: Float32Array; lod: -1 | 0 | 1 | 2; index: number; cullR: number; far: number }

/**
 * The light copies of every asset, on the phones' tiers, in one BatchedMesh for the whole island: each asset's light
 * copy made one mesh of its colours (merge.ts farCopy, textures dropped: the copy is drawn beyond 10-16 m there), and
 * every object beyond the near distance an instance of it. Where each asset and part in each 64 m cell was a draw call
 * of its own (the squares by the port: two hundred of them on a phone), all of them together are one.
 */
class FarBatch {
  readonly mesh: THREE.BatchedMesh;
  private ids = new Map<InstancedTemplate, number>();
  private verts = 0;
  private indices = 0;
  private instances = 0;
  private maxVerts = 120000;
  private maxIndices = 240000;
  private free: number[] = [];
  constructor(group: THREE.Group) {
    this.mesh = new THREE.BatchedMesh(1024, this.maxVerts, this.maxIndices, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05 }));
    this.mesh.name = 'props-far';
    this.mesh.frustumCulled = false;                   // each instance is culled on its own (perObjectFrustumCulled)
    this.mesh.castShadow = false; this.mesh.receiveShadow = true;
    this.mesh.sortObjects = false;
    group.add(this.mesh);
  }
  /** the asset's geometry in the batch, made the first time (-1: nothing to draw) */
  geometry(t: InstancedTemplate): number {
    const known = this.ids.get(t);
    if (known !== undefined) return known;
    const holder = new THREE.Group();
    for (const p of t.lo.length ? t.lo : t.hi) {
      const m = new THREE.Mesh(p.geometry, Array.isArray(p.material) ? p.material[0] : p.material);
      m.matrixAutoUpdate = false; m.matrix.copy(p.matrix);
      holder.add(m);
    }
    const far = farCopy(holder);
    let id = -1;
    if (far) {
      const g = far.geometry;
      if (!g.index) g.setIndex([...Array(g.getAttribute('position').count).keys()]);
      const nv = g.getAttribute('position').count, ni = g.index!.count;
      if (this.verts + nv > this.maxVerts || this.indices + ni > this.maxIndices) {
        this.maxVerts = Math.max(this.maxVerts * 2, this.verts + nv); this.maxIndices = Math.max(this.maxIndices * 2, this.indices + ni);
        this.mesh.setGeometrySize(this.maxVerts, this.maxIndices);
      }
      id = this.mesh.addGeometry(g);
      this.verts += nv; this.indices += ni;
      (far.material as THREE.Material).dispose();
    }
    this.ids.set(t, id);
    return id;
  }
  /** an instance for a slot, placed at its matrix and shown */
  show(s: Slot, geometry: number, matrix: THREE.Matrix4) {
    if (s.far < 0) {
      if (this.free.length) { s.far = this.free.pop()!; this.mesh.setGeometryIdAt(s.far, geometry); }
      else {
        if (this.instances >= this.mesh.maxInstanceCount) this.mesh.setInstanceCount(this.mesh.maxInstanceCount * 2);
        s.far = this.mesh.addInstance(geometry); this.instances++;
      }
    }
    this.mesh.setMatrixAt(s.far, matrix);
    this.mesh.setVisibleAt(s.far, true);
  }
  hide(s: Slot) {
    if (s.far < 0) return;
    this.mesh.setVisibleAt(s.far, false);
    this.free.push(s.far);
    s.far = -1;
  }
}
let farBatch: FarBatch | null = null;

class Cell {
  slots: Slot[] = [];
  meshes: [THREE.InstancedMesh[], THREE.InstancedMesh[]] = [[], []];
  capacity = 0;
  constructor(readonly t: InstancedTemplate, readonly group: THREE.Group, readonly cx: number, readonly cz: number) {}

  private build(capacity: number) {
    for (const level of this.meshes) for (const m of level) { this.group.remove(m); m.dispose(); }
    this.capacity = capacity;
    this.meshes = [this.t.hi, this.t.lo.length ? this.t.lo : this.t.hi].map((parts, lod) => parts.map((p) => {
      const m = new THREE.InstancedMesh(p.geometry, p.material, capacity);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.castShadow = lod === 0 && p.shadow;
      m.receiveShadow = true;
      m.frustumCulled = true;
      this.group.add(m);
      return m;
    })) as [THREE.InstancedMesh[], THREE.InstancedMesh[]];
  }

  add(s: Slot) {
    this.slots.push(s);
    if (this.slots.length > this.capacity) this.build(Math.max(8, this.capacity * 2));
  }

  /** levels of detail and visibility, then every matrix (a few times a second) */
  assign(eye: THREE.Vector3) {
    const counts = [0, 0];
    for (const s of this.slots) {
      s.lod = -1;
      if (!visibleInScene(s.proxy)) continue;
      const p = s.proxy.matrixWorld.elements;
      // no tall thin thing stands in the Napoleone scooter bay, whatever
      // asset or layer placed it there (owner photo 2026-12-13, pole still
      // there after every named source was removed): judged by geometry
      // and position, not by asset name
      const size = this.t.box.getSize(new THREE.Vector3());
      if (size.y > 2.2 && size.x < 3.5 && size.z < 3.5 && napoleoneScooterBay(p[12], p[14])) continue;
      const d = Math.hypot(p[12] - eye.x, p[14] - eye.z);
      if (d > Math.max(CULL_MIN, s.cullR * propCull.value)) continue;
      s.lod = d < Math.max(10, LOD_FAR * propCull.value) ? 0 : 1;   // phones: the light copy from closer by
      if (s.lod === 1 && farBatch && propCull.value < 1) {
        const id = farBatch.geometry(this.t);
        if (id >= 0) { s.lod = 2; this.writeFar(s, id); continue; }
      }
      s.index = counts[s.lod as 0 | 1]++;
      this.write(s);
    }
    for (const s of this.slots) if (s.lod !== 2 && s.far >= 0) farBatch?.hide(s);
    this.meshes.forEach((level, lod) => level.forEach((m) => {
      m.count = counts[lod];
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }));
  }

  /** matrices of the objects that moved since the last frame */
  refresh() {
    let moved = false;
    for (const s of this.slots) {
      if (s.lod < 0) continue;
      const e = s.proxy.matrixWorld.elements;
      let same = true;
      for (let i = 0; i < 16; i++) if (e[i] !== s.seen[i]) { same = false; break; }
      if (same) continue;
      if (s.lod === 2) { this.writeFar(s, farBatch!.geometry(this.t)); continue; }
      this.write(s);
      moved = true;
    }
    if (moved) this.meshes.forEach((level) => level.forEach((m) => { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); }));
  }

  /** the whole asset at the slot's place, one instance of the far batch */
  private writeFar(s: Slot, id: number) {
    s.seen.set(s.proxy.matrixWorld.elements);
    farBatch!.show(s, id, s.proxy.matrixWorld);
  }

  private write(s: Slot) {
    s.seen.set(s.proxy.matrixWorld.elements);
    const parts = s.lod === 0 ? this.t.hi : (this.t.lo.length ? this.t.lo : this.t.hi);
    const level = this.meshes[s.lod as 0 | 1];
    parts.forEach((p, k) => level[k].setMatrixAt(s.index, tmp.multiplyMatrices(s.proxy.matrixWorld, p.matrix)));
  }
}

const tmp = new THREE.Matrix4();

function visibleInScene(o: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = o;
  let root: THREE.Object3D = o;
  while (p) { if (!p.visible) return false; root = p; p = p.parent; }
  return (root as THREE.Scene).isScene === true;
}

export class PropInstances {
  readonly group = new THREE.Group();
  private cells = new Map<string, Cell>();
  private pending: { proxy: THREE.Object3D; t: InstancedTemplate; key: string; cullR?: number }[] = [];
  private clock = 0;

  constructor() { this.group.name = 'prop-instances'; if (typeof document !== 'undefined') farBatch = new FarBatch(this.group); }

  /** a proxy for one copy of an asset: place it, rotate it, hide it like any object; its meshes are instances */
  proxy(asset: string, t: InstancedTemplate): THREE.Object3D {
    const proxy = new THREE.Group();
    proxy.name = asset;
    const size = t.box.getSize(new THREE.Vector3()), centre = t.box.getCenter(new THREE.Vector3());
    const bounds = new THREE.Mesh(new THREE.BoxGeometry(Math.max(size.x, 0.01), Math.max(size.y, 0.01), Math.max(size.z, 0.01)), boxMaterial);
    bounds.position.copy(centre);
    bounds.visible = false;
    proxy.add(bounds);
    this.pending.push({ proxy, t, key: asset });
    return proxy;
  }

  /** after the proxies are placed (and their cullR set): put them in their cells */
  private settle() {
    const left: typeof this.pending = [];
    for (const q of this.pending) {
      if (!visibleInScene(q.proxy) && !q.proxy.parent) { left.push(q); continue; }
      q.proxy.updateWorldMatrix(true, false);
      const e = q.proxy.matrixWorld.elements;
      const size = propCell.value;
      const cx = Math.floor(e[12] / size), cz = Math.floor(e[14] / size);
      const key = `${q.key}|${size}|${cx}|${cz}`;
      let cell = this.cells.get(key);
      if (!cell) { cell = new Cell(q.t, this.group, cx, cz); this.cells.set(key, cell); }
      cell.add({ proxy: q.proxy, seen: new Float32Array(16), lod: -1, index: 0, cullR: (q.proxy.userData.cullR as number | undefined) ?? 400, far: -1 });
    }
    this.pending = left;
  }

  /** every frame: reassign levels of detail a few times a second, refresh what moved */
  update(dt: number, eye: THREE.Vector3) {
    this.clock += dt;
    if (this.pending.length) this.settle();
    if (this.clock > 0.25) {
      this.clock = 0;
      for (const c of this.cells.values()) c.assign(eye);
    } else {
      for (const c of this.cells.values()) c.refresh();
    }
  }

  /** draw calls this replaces, for the tests and the stats */
  get stats() {
    let cells = 0, instances = 0;
    for (const c of this.cells.values()) { cells++; instances += c.slots.length; }
    return { cells, instances };
  }
}

export const propInstances = new PropInstances();
