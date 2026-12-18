import * as THREE from 'three';
import { gltfLoader } from './gltf';
import { nodeMaterial } from './backend';
import { mergeByMaterial } from './merge';
import { BASE, fetchJSON, worldUrl } from './world';
import type { Segment } from './colliders';
import type { Surface } from './decks';
import type { Raise } from './hero';
import { releaseGeometry, releaseTextures } from './release';
import { StreamQueue, streamScore } from './stream';

/** walker collision in the model's frame (metres, y above the model's origin): obstacles (from `bottom` up to `top`:
 * a gallery's parapet has a bottom, so one walks under it), platforms on the ground (`floor`) and floors above each
 * other (`deck`: a gallery, a landing, a stair flight whose height goes from y[0] at the x0 (or z0) side to y[1]) */
export type CollideShape =
  | { box: [number, number, number, number]; top: number; bottom?: number }
  | { poly: [number, number][]; top: number; bottom?: number }
  | { floor: [number, number, number, number]; h: number }
  | { deck: [number, number, number, number]; y: number | [number, number]; along?: 'x' | 'z' };
export interface PlacedModel {
  slug: string; name: string; x: number; z: number; y: number; yaw: number; scale: number; author: string; license: string;
  collide?: CollideShape[];
  /** boxes [x0, z0, x1, z1] in the model's frame where generated building geometry and outlines are hidden:
   * the building this model replaces, still in the published world until the next world release */
  hide?: [number, number, number, number][];
  /** outlines [x, z] in the model's frame where the hero ground paving is not drawn: the model
   * has laid its own paving there, and the old surface (following the DTM) would poke through it */
  ground_cut?: [number, number][][];
  /** a room interior at ground level inside its building: drawn only while the player is inside (interior.ts) */
  interior?: boolean;
  /** radius (m) around the origin where the trees found in the LiDAR are not drawn */
  clear_trees?: number;
  /** lamps of the model: where their light is, [x, y, z] in the model's frame (glass of material `lamp_light`) */
  lights?: [number, number, number][];
  /** radius (m) around the origin where the generic street lamps are not drawn (the model has the real ones) */
  clear_lamps?: number;
}

/** Models replaced by a newer model of the same building, never drawn or solid even if an
 * older published models.json still lists them: via_garibaldi_palazzo_banca is the old bank
 * palazzo, now the south half of bar_napoleone_palazzo, and stood whole, collisions and all,
 * over the new palazzo (owner check 2026-12-13). Mirrors SUPERSEDED_MODELS in pipeline/overrides.py. */
export const SUPERSEDED_MODELS = new Set(['via_garibaldi_palazzo_banca', 'pergole_porto']);
export const publishedModels = (models: PlacedModel[]): PlacedModel[] =>
  models.filter((m) => !SUPERSEDED_MODELS.has(m.slug));

/** The model's lamp lights in world coordinates (same transform as the collide shapes). */
export function modelLights(m: PlacedModel): THREE.Vector3[] {
  const c = Math.cos(m.yaw), s = Math.sin(m.yaw), k = m.scale || 1;
  return (m.lights ?? []).map(([x, y, z]) => new THREE.Vector3(m.x + k * (x * c + z * s), m.y + k * y, m.z + k * (-x * s + z * c)));
}

/** The model's hide boxes as rings in world coordinates (same transform as the collide shapes). */
export function modelHideBoxes(m: PlacedModel): [number, number][][] {
  const c = Math.cos(m.yaw), s = Math.sin(m.yaw), k = m.scale || 1;
  const w = ([x, z]: [number, number]): [number, number] => [m.x + k * (x * c + z * s), m.z + k * (-x * s + z * c)];
  return (m.hide ?? []).map(([x0, z0, x1, z1]) =>
    ([[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as [number, number][]).map(w));
}

/** The model's ground-cut outlines as rings in world coordinates (same transform as the collide shapes). */
export function modelGroundCuts(m: PlacedModel): [number, number][][] {
  const c = Math.cos(m.yaw), s = Math.sin(m.yaw), k = m.scale || 1;
  const w = ([x, z]: [number, number]): [number, number] => [m.x + k * (x * c + z * s), m.z + k * (-x * s + z * c)];
  return (m.ground_cut ?? []).map((ring) => ring.map(w));
}

/** Model textures tile: the generators lay paving/roof/wood UVs in metres per repeat, far outside
 * 0..1 (the Partenope slab's cubetti run to u=-42), but the published GLBs carry no sampler, so
 * the loader's clamp-to-edge sampled one edge texel over the whole slab -- the uniform pale-blue
 * patch in front of the dehors (owner screenshot 2026-12-13). Repeat wrapping restores the tile;
 * photo/sign textures mapped 0..1 are unaffected. */
export function tileModelTextures(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const mat of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[]) {
      if (!mat.map) continue;
      // before the first upload, so no needsUpdate: forcing a re-upload of a
      // compressed (KTX2) texture can leave it incomplete on some GPUs
      mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping;
    }
  });
}

/** Lamp glass (material `lamp_light`) glows with the lamps uniform, as the library lamps do. */
export function glowLampGlass(root: THREE.Object3D, lamps: { value: number }) {
  const swapped = new Map<THREE.Material, THREE.Material>();   // a shared lamp glass swaps once
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[];
    mats.forEach((mat, i) => {
      if (mat.name !== 'lamp_light') return;
      mat.emissive = new THREE.Color(0xffc27a);
      let node = swapped.get(mat);
      if (!node) {
        node = nodeMaterial('lamp-glass', { base: mat, night: lamps, gain: 2.4, tint: [1.0, 0.72, 0.42] });
        if (node) swapped.set(mat, node);
      }
      if (node) {
        if (Array.isArray(mesh.material)) mesh.material[i] = node; else mesh.material = node;
        return;
      }
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uNight = lamps;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vec3(1.0, 0.72, 0.42) * 2.4 * uNight;');
      };
      mat.needsUpdate = true;
    });
  });
}

let carEnv: THREE.CubeTexture | undefined;

/** What car paint and glass reflect, since the scene has no environment map: sky above, a bright horizon,
 * the street below. Built once from small canvases. */
export function carEnvironment(): THREE.CubeTexture {
  if (carEnv) return carEnv;
  const canvas = (paint: (g: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    paint(c.getContext('2d') as CanvasRenderingContext2D);
    return c;
  };
  const flat = (colour: string) => canvas((g) => { g.fillStyle = colour; g.fillRect(0, 0, 64, 64); });
  const side = canvas((g) => {
    const v = g.createLinearGradient(0, 0, 0, 64);
    v.addColorStop(0, '#6f97c4'); v.addColorStop(0.46, '#c4d2de'); v.addColorStop(0.5, '#8a8075'); v.addColorStop(1, '#3f3a35');
    g.fillStyle = v; g.fillRect(0, 0, 64, 64);
  });
  carEnv = new THREE.CubeTexture([side, side, flat('#6f9ccc'), flat('#48433d'), side, side]);
  carEnv.colorSpace = THREE.SRGBColorSpace;
  carEnv.needsUpdate = true;
  return carEnv;
}

/** Cars (materials `car_*`, assets/src/cars.py): clear-coated paint and glass that reflect the sky, less at
 * night (the reflection is of a daylight sky). */
export function carFinish(root: THREE.Object3D, lamps: { value: number }) {
  const done = new Map<THREE.Material, THREE.Material>();
  const reflect = (m: THREE.MeshStandardMaterial, k: number) => {
    m.envMap = carEnvironment();
    Object.defineProperty(m, 'envMapIntensity', { get: () => k * (1 - 0.85 * lamps.value), set: () => {}, configurable: true });
  };
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const swap = (mat: THREE.Material): THREE.Material => {
      const old = mat as THREE.MeshStandardMaterial;
      if (!old.name?.startsWith('car_')) return mat;
      if (done.has(mat)) return done.get(mat) as THREE.Material;
      let out: THREE.MeshStandardMaterial = old;
      if (old.name.startsWith('car_paint')) {
        out = new THREE.MeshPhysicalMaterial({ name: old.name, color: old.color, roughness: 0.42, metalness: 0.05,
          clearcoat: 0.7, clearcoatRoughness: 0.08 });
        reflect(out, 0.4);
      } else if (['car_glass', 'car_headlight', 'car_headlight_inner', 'car_rim', 'car_trim_black'].includes(old.name)) {
        reflect(out, { car_glass: 0.6, car_trim_black: 0.15 }[old.name] ?? 0.5);
        out.needsUpdate = true;
      }
      done.set(mat, out);
      return out;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
}

/** The model's collide shapes in world coordinates: wall segments (the outline of every box and polygon), flat
 * platforms for the terrain (highest first: raiseAt takes the first ring that contains the point) and the floors
 * above each other for the decks. */
export function modelShapes(m: PlacedModel): { segments: Segment[]; raises: Raise[]; decks: Surface[] } {
  const c = Math.cos(m.yaw), s = Math.sin(m.yaw), k = m.scale || 1;
  // same as three.js rotation.y = yaw, then scale, then position
  const w = ([x, z]: [number, number]): [number, number] => [m.x + k * (x * c + z * s), m.z + k * (-x * s + z * c)];
  const rect = ([x0, z0, x1, z1]: number[]): [number, number][] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const segments: Segment[] = [], floors: { ring: [number, number][]; h: number }[] = [], decks: Surface[] = [];
  for (const sh of m.collide ?? []) {
    if ('floor' in sh) { floors.push({ ring: rect(sh.floor).map(w), h: k * sh.h }); continue; }
    if ('deck' in sh) {
      const ring = rect(sh.deck).map(w);
      if (!Array.isArray(sh.y)) { decks.push({ ring, y: m.y + k * sh.y }); continue; }
      // a flight: the height runs from y[0] on the low side of the rectangle to y[1] on the far side
      const [x0, z0, x1, z1] = sh.deck, zc = (z0 + z1) / 2, xc = (x0 + x1) / 2;
      const [a, b] = sh.along === 'z' ? [w([xc, z0]), w([xc, z1])] : [w([x0, zc]), w([x1, zc])];
      decks.push({ ring, a, b, ya: m.y + k * sh.y[0], yb: m.y + k * sh.y[1] });
      continue;
    }
    const ring = ('box' in sh ? rect(sh.box) : sh.poly).map(w), top = m.y + k * sh.top;
    const bottom = sh.bottom === undefined ? {} : { bottom: m.y + k * sh.bottom };
    ring.forEach(([x0, z0], i) => { const [x1, z1] = ring[(i + 1) % ring.length]; segments.push({ x0, z0, x1, z1, top, ...bottom }); });
  }
  const raises = floors.sort((a, b) => b.h - a.h).map(({ ring, h }): Raise => {
    // a and b before the ring along x: every point inside is past b, so the platform is flat at m.y + h
    const x = Math.min(...ring.map((p) => p[0])) - 1, z = ring[0][1];
    return { ring, a: [x - 1, z], b: [x, z], h, floor: m.y };
  });
  return { segments, raises, decks };
}

/** Models whose parts are not merged per material when they load (merge.ts): one whose parts the game moves, hides
 * or looks up by name goes here (the interiors never are merged). */
export const KEEP_PARTS = new Set<string>([]);

/** the parts of an interior the game finds by name (interior.ts), left unmerged */
export const INTERIOR_PARTS = [/^D0[23]_/, /^C03_(volano|pedivella|pedale)/];

/** an interior merged per kind of surface, but for its named parts (shown or hidden as it is, so it merges even
 * while hidden) */
export function mergeInterior(scene: THREE.Object3D): number {
  const shown = scene.visible;
  scene.visible = true;
  const n = mergeByMaterial(scene, { keep: namedParts(scene, INTERIOR_PARTS), dedupe: true });
  scene.visible = shown;
  return n;
}

/** the objects under root whose names match one of the patterns (each with its subtree) */
export function namedParts(root: THREE.Object3D, patterns: RegExp[]): THREE.Object3D[] {
  const found: THREE.Object3D[] = [];
  root.traverse((o) => { if (patterns.some((p) => p.test(o.name))) found.push(o); });
  return found;
}

/** Furniture a generator built as one named node (`edit__<asset>__<key>`, houses.py Builder.editable):
 * the player can move or delete it in the object editor, so it is taken out of the model before the
 * rest is merged per material and handed to the editor with its world pose baked in. The building,
 * paving and planted trees stay merged and fixed. */
export function extractEditables(scene: THREE.Object3D, m: PlacedModel): THREE.Object3D[] {
  const found: THREE.Object3D[] = [];
  scene.traverse((o) => { if (/^edit__[a-z0-9]+(?:_[a-z0-9]+)*__[a-z0-9]+(?:_[a-z0-9]+)*$/.test(o.name)) found.push(o); });
  const modelMatrix = new THREE.Matrix4().compose(
    new THREE.Vector3(m.x, m.y, m.z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), m.yaw),
    new THREE.Vector3(m.scale || 1, m.scale || 1, m.scale || 1));
  for (const o of found) {
    o.removeFromParent();
    o.applyMatrix4(modelMatrix);
    // normalise to a plain yaw: the Euler XYZ form of a yaw past 90 degrees
    // flips x/z by pi and would hand the editor the wrong heading
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(o.quaternion);
    o.rotation.set(0, Math.atan2(fwd.x, fwd.z), 0);
    o.traverse((c) => { const mesh = c as THREE.Mesh; if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; } });
  }
  return found;
}

/** Community models (assets/models, published by pipeline/build_models.py), with their own materials.
 * models.json is read at start (credits); each model is loaded when the player comes within LOAD m. */
export class Models {
  group = new THREE.Group();
  models: PlacedModel[] = [];
  static LOAD = 450;
  static LOD_FAR = 120;   // beyond this a model is drawn from its distant copy (distantCopy)
  static DROP = 800;   // beyond this the model is unloaded and freed (it reloads on return)
  private loader = gltfLoader();
  /** models arrive through the streaming queue (#308): nearest/in-view first, three at a time */
  readonly queue = new StreamQueue<THREE.Object3D | undefined>(3, 2, 4);
  private loaded = new Map<string, { obj?: THREE.Object3D; lo?: THREE.Object3D; lights: THREE.Vector3[]; view: number; shown?: boolean; d?: number }>();

  /** show or hide an interior model (interior.ts: shown only while the player is inside) */
  setShown(slug: string, on: boolean): void {
    const entry = this.loaded.get(slug);
    if (entry) { entry.shown = on; if (entry.obj) entry.obj.visible = on; }
  }
  /** world positions of the lamps of the models that are loaded */
  lights: THREE.Vector3[] = [];
  /** editable furniture of a model that just loaded / unloaded (the editor registers it) */
  onEditables?: (slug: string, objs: THREE.Object3D[]) => void;
  onDrop?: (slug: string) => void;

  constructor(private lamps: { value: number } = { value: 0 }) {}

  async init() {
    try {
      this.models = publishedModels(await fetchJSON(worldUrl(`${BASE}models.json`), { cache: 'no-cache' }));
    } catch { /* no models yet */ }
  }

  /** places where the generated trees must give way to a model */
  get treeExclusions(): { x: number; z: number; r: number }[] {
    return this.models.filter((m) => m.clear_trees).map((m) => ({ x: m.x, z: m.z, r: m.clear_trees as number }));
  }

  /** places where the generic street lamps must give way to a model's own */
  get lampExclusions(): { x: number; z: number; r: number }[] {
    return this.models.filter((m) => m.clear_lamps).map((m) => ({ x: m.x, z: m.z, r: m.clear_lamps as number }));
  }

  /** load what is within `reach` m (the start asks for the near ones only, the frame loop for all within LOAD) */
  update(x: number, z: number, reach = Models.LOAD, view?: { x: number; z: number }): Promise<unknown> {
    const waits: Promise<unknown>[] = [];
    const tasks = [];
    for (const m of this.models) {
      const d = Math.hypot(m.x - x, m.z - z);
      const have = this.loaded.get(m.slug);
      if (have) have.d = d;
      // small models (cars, furniture) stop being drawn a few hundred metres away; big ones
      // (the lighthouse, whole buildings) stay visible across the bay
      if (have?.obj) have.obj.visible = m.interior ? !!have.shown : have.shown !== false && d < have.view;
      if (have?.lo && have.obj) {                    // the distant copy takes over beyond LOD_FAR
        const far = d > Models.LOD_FAR;
        have.lo.visible = have.obj.visible && far;
        have.obj.visible = have.obj.visible && !far;
      }
      if (have && d > Models.DROP) {
        this.loaded.delete(m.slug);
        this.onDrop?.(m.slug);
        if (have.obj) {
          this.group.remove(have.obj);
          if (have.lo) { this.group.remove(have.lo); have.lo.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) mesh.geometry.dispose(); }); }
          have.obj.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (mesh.isMesh) { mesh.geometry.dispose(); (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((mt) => mt.dispose()); }
          });
          this.lights = this.lights.filter((l) => !have.lights.includes(l));
        }
        continue;
      }
      if (have || d > reach) continue;
      tasks.push({ key: m.slug, score: streamScore(m.x - x, m.z - z, view), run: () => this.loadModel(m, d) });
    }
    for (const p of this.queue.want(tasks).values()) waits.push(p);
    return Promise.all(waits);
  }

  private loadModel(m: PlacedModel, d: number): Promise<THREE.Object3D | undefined> {
      const entry: { obj?: THREE.Object3D; lo?: THREE.Object3D; lights: THREE.Vector3[]; view: number; shown?: boolean; d?: number } = { lights: [], view: 450, d };
      this.loaded.set(m.slug, entry);
      const p = this.loader.loadAsync(worldUrl(`${BASE}models/${m.slug}.glb`)).then((g) => {
        if (this.loaded.get(m.slug) !== entry) return undefined;   // dropped while loading
        g.scene.position.set(m.x, m.y, m.z);
        g.scene.rotation.y = m.yaw;
        g.scene.scale.setScalar(m.scale);
        g.scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { mesh.castShadow = !m.interior; mesh.receiveShadow = true; } });
        if (m.interior) g.scene.visible = !!entry.shown;
        tileModelTextures(g.scene);
        glowLampGlass(g.scene, this.lamps);
        carFinish(g.scene, this.lamps);
        // editable furniture out before the merge and the distant copy, so a
        // moved or deleted chair is not still drawn merged into the model
        const editables = m.interior ? [] : extractEditables(g.scene, m);
        if (editables.length) this.onEditables?.(m.slug, editables);
        // a draw call per material instead of one per part (merge.ts); not the interiors, whose parts the game moves
        // and finds by name (interior.ts), nor the models listed in KEEP_PARTS
        if (!m.interior && !KEEP_PARTS.has(m.slug)) mergeByMaterial(g.scene);
        // an interior too, all but the parts the game moves or hides by name (interior.ts: the bench's barbell,
        // the bike's flywheel, cranks and pedals): Danilo's room was 2,230 parts, 2,230 draw calls while inside
        else if (m.interior) mergeInterior(g.scene);
        entry.lights = modelLights(m);
        this.lights.push(...entry.lights);
        entry.obj = g.scene;
        const sphere = new THREE.Box3().setFromObject(g.scene).getBoundingSphere(new THREE.Sphere());
        entry.view = THREE.MathUtils.clamp(sphere.radius * 45, 200, 2500);
        g.scene.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
        this.group.add(g.scene);
        if (!m.interior) void distantCopy(g.scene).then((lo) => {          // a lighter copy beyond LOD_FAR
          if (this.loaded.get(m.slug) !== entry) return;
          // merged and copied: nothing reads the model's vertices or pictures again (release.ts); its editable
          // furniture keeps them (the editor moves it, and it may load again)
          releaseGeometry([g.scene, lo]);
          releaseTextures([g.scene, lo, ...editables]);
          if (!lo) return;
          lo.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
          entry.lo = lo;
          this.group.add(lo);
          if (entry.obj) {                         // swap now: update() runs only when the player moves
            const far = (entry.d ?? 0) > Models.LOD_FAR, shown = entry.obj.visible;
            lo.visible = shown && far;
            entry.obj.visible = shown && !far;
          }
        });
        return g.scene;
      }).catch((e) => { console.warn('model', m.slug, e); this.loaded.delete(m.slug); throw e; });
      return p;
  }
}


/** Distant copies of the community models: the big ones (more than MIN_TRIS triangles) simplified in a worker
 * (simplify.worker.ts, three's SimplifyModifier, about KEEP of the vertices of each mesh); in all of them the plain parts
 * drawn with a few shared materials (flatten), the other parts with their own. */
const MIN_TRIS = 3000, KEEP = 0.3;
let worker: Worker | undefined;
let jobs = 0;
const waiting = new Map<number, (g: THREE.BufferGeometry | undefined) => void>();

function simplifyOff(geo: THREE.BufferGeometry): Promise<THREE.BufferGeometry | undefined> {
  if (typeof Worker === 'undefined') return Promise.resolve(undefined);
  worker ??= new Worker(new URL('./simplify.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const r = e.data as { id: number; error?: string; position?: Float32Array; normal?: Float32Array; uv?: Float32Array; index?: Uint32Array };
    const done = waiting.get(r.id); waiting.delete(r.id);
    if (!done) return;
    if (r.error || !r.position) { done(undefined); return; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(r.position, 3));
    if (r.normal) g.setAttribute('normal', new THREE.BufferAttribute(r.normal, 3)); else g.computeVertexNormals();
    if (r.uv) g.setAttribute('uv', new THREE.BufferAttribute(r.uv, 2));
    if (r.index) g.setIndex(new THREE.BufferAttribute(r.index, 1));
    done(g);
  };
  const id = ++jobs;
  const attr = (n: string) => (geo.getAttribute(n) as THREE.BufferAttribute | undefined)?.array.slice() as Float32Array | undefined;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    worker!.postMessage({ id, position: attr('position'), normal: attr('normal'), uv: attr('uv'),
      index: geo.getIndex()?.array.slice(), keep: KEEP });
  });
}

function triangles(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) n += (m.geometry.getIndex()?.count ?? m.geometry.getAttribute('position').count) / 3; });
  return n;
}

export async function distantCopy(scene: THREE.Object3D): Promise<THREE.Object3D | undefined> {
  // a small model is not simplified, but its plain parts still go into fewer draw calls (flatten)
  const small = triangles(scene) < MIN_TRIS;
  const lo = scene.clone(true);
  const meshes: THREE.Mesh[] = [];
  lo.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(m); });
  const simplified = new Set<THREE.Mesh>();
  if (!small) await Promise.all(meshes.map(async (m) => {
    if ((m.geometry.getIndex()?.count ?? m.geometry.getAttribute('position').count) / 3 < 200) return;   // small parts as they are
    const g = await simplifyOff(m.geometry);
    if (g) { m.geometry = g; m.castShadow = false; simplified.add(m); }
  }));
  flatten(meshes, simplified);
  const merged = mergeByMaterial(lo);
  return small && !merged ? undefined : lo;                 // nothing lighter to draw far away: the model itself
}

/** a plain material: one colour, opaque, no texture, no code of its own (what flatten may draw with vertex colours) */
const MAPS = ['map', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'lightMap',
  'displacementMap', 'envMap'] as const;
export function plainMaterial(m: THREE.Material): m is THREE.MeshStandardMaterial {
  const s = m as THREE.MeshStandardMaterial;
  if (s.type !== 'MeshStandardMaterial' || s.transparent || s.opacity < 1 || s.alphaTest > 0 || s.wireframe || s.polygonOffset) return false;
  if (!s.depthWrite || !s.depthTest || !s.colorWrite || !s.visible) return false;
  if (Object.prototype.hasOwnProperty.call(s, 'onBeforeCompile') || Object.prototype.hasOwnProperty.call(s, 'customProgramCacheKey')) return false;
  if (MAPS.some((k) => (s as unknown as Record<string, unknown>)[k])) return false;
  return s.emissiveIntensity === 0 || s.emissive.getHex() === 0;
}

/** the materials the distant copies' plain parts are drawn with, by side, roughness and metalness (rounded) */
const flatMaterials = new Map<string, THREE.MeshStandardMaterial>();

/**
 * A distant copy's plain parts (plainMaterial) drawn with a few shared materials: each part's colour baked into its
 * vertices, its roughness and metalness rounded, so mergeByMaterial draws them in one call per kind of surface
 * instead of one per colour. Beyond LOD_FAR a model is a few dozen pixels across: the distant copies made two thirds of
 * the models' draw calls on the lungomare (198 of 315) for what they show. Textured, transparent and glowing parts
 * (the lamp glass at night) keep their own materials.
 */
function flatten(meshes: THREE.Mesh[], simplified: Set<THREE.Mesh>) {
  for (const m of meshes) {
    const mat = m.material as THREE.Material;
    if (Array.isArray(m.material) || !plainMaterial(mat)) continue;
    const r = Math.round(mat.roughness * 4) / 4, k = Math.round(mat.metalness * 2) / 2;
    const key = `${mat.side}|${r}|${k}|${mat.flatShading}`;
    let flat = flatMaterials.get(key);
    if (!flat) flatMaterials.set(key, flat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: r, metalness: k, side: mat.side,
      flatShading: mat.flatShading }));
    // the small parts share their geometry with the detailed model: a copy of their own to colour
    const g = simplified.has(m) ? m.geometry : m.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'color') g.deleteAttribute(name);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const n = g.getAttribute('position').count, own = mat.vertexColors ? g.getAttribute('color') : undefined;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      c[i * 3] = mat.color.r * (own ? own.getX(i) : 1);
      c[i * 3 + 1] = mat.color.g * (own ? own.getY(i) : 1);
      c[i * 3 + 2] = mat.color.b * (own ? own.getZ(i) : 1);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    m.geometry = g;
    m.material = flat;
  }
}
