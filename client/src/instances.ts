import * as THREE from 'three';
import { napoleoneScooterBay } from './edits';

/**
 * Instanced drawing of the library objects of the detailed areas (benches, lamps, bollards, kerbs, tables...).
 *
 * Every placed object stays an Object3D of its own (a "proxy" holding the editor key, the position and the
 * rotation, with an invisible box of the asset's size for the editor's colliders and highlight), but its meshes are
 * drawn by shared InstancedMeshes: one per asset, part (geometry + material) and level of detail, in cells of 64 m
 * so that frustum culling still works. Hundreds of copies of a model cost a handful of draw calls instead of
 * hundreds.
 *
 * The level of detail (the full model within 35 m, the light copy beyond, nothing past the object's cullR) and the
 * visibility (hidden or removed objects) are reassigned a few times a second; matrices of objects that moved (one
 * carried in the editor) are refreshed every frame.
 */

export interface InstancedPart { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; matrix: THREE.Matrix4; shadow: boolean }
export interface InstancedTemplate { hi: InstancedPart[]; lo: InstancedPart[]; box: THREE.Box3 }

const CELL = 64;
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

interface Slot { proxy: THREE.Object3D; seen: Float32Array; lod: -1 | 0 | 1; index: number; cullR: number }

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
      s.index = counts[s.lod]++;
      this.write(s);
    }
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
      this.write(s);
      moved = true;
    }
    if (moved) this.meshes.forEach((level) => level.forEach((m) => { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); }));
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

  constructor() { this.group.name = 'prop-instances'; }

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
      const cx = Math.floor(e[12] / CELL), cz = Math.floor(e[14] / CELL);
      const key = `${q.key}|${cx}|${cz}`;
      let cell = this.cells.get(key);
      if (!cell) { cell = new Cell(q.t, this.group, cx, cz); this.cells.set(key, cell); }
      cell.add({ proxy: q.proxy, seen: new Float32Array(16), lod: -1, index: 0, cullR: (q.proxy.userData.cullR as number | undefined) ?? 400 });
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
