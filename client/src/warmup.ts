import * as THREE from 'three';
import { isNodeBackend, type GameRenderer } from './backend';
import { geometryUploaded } from './release';

/**
 * The graphics card made ready for what has not been drawn yet, a few milliseconds a frame.
 *
 * WebGL does three slow things the first time an object is drawn: it compiles the shaders of its materials, uploads
 * its textures and uploads its geometry. three does them in the frame that first draws the object, so a quick turn of
 * the camera that brought a street of models, the ferry and the port's boats into view at once stopped that frame for
 * a long while. Measured in Carloforte after the island had loaded and stood still for 25 s (production build): the
 * first full turn uploaded 183 textures and 591 geometries and compiled 2 shader programs, up to 31 MB of textures and
 * 208 geometries in a single frame; the second turn nothing. Here every object that arrives in a watched scene is
 * prepared ahead of that, nearest first, whether it is in view, behind the camera or hidden for now (a model's
 * detailed level, a player's character before their first pose); the same turn then uploads 41 textures and 19
 * geometries, at most 6 MB in a frame:
 *
 * - textures: uploaded with renderer.initTexture;
 * - shaders: compiled with renderer.compile on stand-ins of the objects (standIn: the object itself is not touched),
 *   under the scene's own lights, fog and render target, so the program is the very one its first draw will ask for;
 *   where the browser compiles in the background (KHR_parallel_shader_compile) the frame does not wait for it;
 * - geometry: the stand-ins drawn once into a 1x1 target with a plain material, which uploads their buffers.
 *
 * Lights that are shown and hidden as a whole (the street lamps', at dusk and dawn: `alternates`) change the shaders of
 * every lit material; each material is also compiled once for the other state (stand-ins of the scene's lights with
 * them added, or taken away), also the materials already drawn, so dusk and dawn find their shaders ready.
 *
 * On the node backend (?webgpu) renderer.compile is compileAsync: it builds the TSL graph on this thread, yielding
 * after about 8 ms to the next frame, and its promise is the only sign it has finished. Starting a new batch every
 * frame while the old ones are still yielding stacks their continuations into the same frames (each with its own
 * 8 ms share), which is how the experimental WebGPU game became unplayable while the island streamed in: thousands
 * of objects waiting, a fresh compile launched per frame, dozens resuming together. So compiles here are strictly
 * one batch at a time, the stand-ins stay in the compile group until their batch resolves (compileAsync may not
 * even look at the group until after its first yield), and the node budgets are smaller, because its texture and
 * geometry uploads also return at once and queue on the GPU instead of stopping this thread where the debt below
 * could pace them.
 */

type Drawable = THREE.Mesh | THREE.Points | THREE.Line | THREE.Sprite;
const isDrawable = (o: THREE.Object3D): o is Drawable => {
  const d = o as unknown as Record<string, boolean | undefined>;
  return !!(d.isMesh || d.isPoints || d.isLine || d.isSprite) && !d.isBatchedMesh;
};
const materialsOf = (o: Drawable): THREE.Material[] =>
  (Array.isArray(o.material) ? o.material : [o.material]).filter((m): m is THREE.Material => !!m && m.visible !== false);

/** the textures a material samples: its maps and the textures in its uniforms */
export function materialTextures(m: THREE.Material, out: Set<THREE.Texture> = new Set()): Set<THREE.Texture> {
  for (const v of Object.values(m)) if (v && (v as THREE.Texture).isTexture) out.add(v as THREE.Texture);
  const u = (m as Partial<THREE.ShaderMaterial>).uniforms;
  if (u) {
    for (const k in u) {
      const v = u[k]?.value as unknown;
      if ((v as THREE.Texture | undefined)?.isTexture) out.add(v as THREE.Texture);
      else if (Array.isArray(v)) for (const x of v) if ((x as THREE.Texture | undefined)?.isTexture) out.add(x as THREE.Texture);
    }
  }
  return out;
}

/** a texture that initTexture can upload now: it has its picture, and is not drawn into or streamed */
export function uploadable(t: THREE.Texture): boolean {
  const f = t as unknown as Record<string, boolean | undefined>;
  if (t.version === 0 || f.isRenderTargetTexture || f.isVideoTexture || f.isDepthTexture || f.isFramebufferTexture) return false;
  const im = t.image as { complete?: boolean } | null | undefined;
  return !!im && im.complete !== false;
}

/** about how many bytes a texture puts on the GPU (its mipmaps included) */
export function textureBytes(t: THREE.Texture): number {
  const mips = (t as THREE.CompressedTexture).mipmaps as { data?: ArrayBufferView }[] | undefined;
  if ((t as THREE.CompressedTexture).isCompressedTexture && mips?.length) return mips.reduce((s, m) => s + (m.data?.byteLength ?? 0), 0);
  const im = t.image as { width?: number; height?: number; data?: ArrayBufferView } | null | undefined;
  if (im?.data?.byteLength) return im.data.byteLength;
  return Math.round((im?.width ?? 0) * (im?.height ?? 0) * 4 * (t.generateMipmaps ? 4 / 3 : 1));
}

/** the bytes of a geometry's buffers */
export function geometryBytes(g: THREE.BufferGeometry): number {
  let n = g.index?.array.byteLength ?? 0;
  for (const k in g.attributes) n += (g.attributes[k] as THREE.BufferAttribute).array?.byteLength ?? 0;
  return n;
}

/**
 * A stand-in for an object: it reads everything from the object (geometry, materials, matrices, skeleton, instances)
 * through its prototype, but it has its own place in the scene graph (none), its own draw-time matrices and listeners,
 * and it is drawn whatever the camera sees. Rendering or compiling it changes nothing on the object itself.
 */
export function standIn<T extends THREE.Object3D>(o: T): T {
  const p = Object.create(o) as T;
  // Object3D's own matrices are read-only properties: define the stand-in's own instead of assigning
  Object.defineProperty(p, 'modelViewMatrix', { value: new THREE.Matrix4() });
  Object.defineProperty(p, 'normalMatrix', { value: new THREE.Matrix3() });
  const own = p as unknown as Record<string, unknown>;
  own.parent = null;
  own.children = [];
  own._listeners = undefined;
  own.matrixAutoUpdate = false;
  own.matrixWorldAutoUpdate = false;
  own.frustumCulled = false;
  own.visible = true;
  // an instanced mesh: one copy drawn is enough to upload all of its instances
  if ((o as unknown as THREE.InstancedMesh).isInstancedMesh) own.count = Math.min(1, (o as unknown as THREE.InstancedMesh).count);
  return p;
}

/**
 * What one frame may spend: milliseconds, texture and geometry bytes, materials compiled; and how far from the camera
 * (m) things are prepared ahead: farther ones wait until the player comes nearer (a phone's memory is the GPU's too,
 * and what is far away is drawn small, or not before the player walks towards it)
 */
export interface WarmBudget { ms: number; texBytes: number; geoBytes: number; materials: number; reach: number }
export const DESKTOP_BUDGET: WarmBudget = { ms: 3, texBytes: 6e6, geoBytes: 4e6, materials: 16, reach: 800 };
export const PHONE_BUDGET: WarmBudget = { ms: 2, texBytes: 3e6, geoBytes: 2e6, materials: 8, reach: 300 };

interface Watched {
  scene: THREE.Scene;
  camera: () => THREE.Camera;
  /** drawn into a render target (the post-processing's), not straight to the screen: shaders differ */
  offscreen: () => boolean;
  /** shown the materials before they are compiled, as their first draw would (drawhook.ts see) */
  see?: (m: THREE.Material) => void;
  /** lights shown and hidden as a whole: shaders compiled for both states */
  alternates?: () => readonly THREE.Light[];
  /** the scene's visible lights, as last looked for */
  lights: THREE.Light[];
}
export interface WatchOptions {
  /** drawn into a render target (the post-processing's), not straight to the screen */
  offscreen?: () => boolean;
  /** shown the materials before they are compiled (drawhook.ts see) */
  see?: (m: THREE.Material) => void;
  /** lights shown and hidden as a whole (the street lamps', at dusk and dawn): shaders compiled for both states */
  alternates?: () => readonly THREE.Light[];
}
/** an object waiting, with where it was found (its bounds, world) and how far it is from the camera (squared) */
interface Item { o: Drawable; w: Watched; x: number; y: number; z: number; r: number; d: number }

const _sphere = new THREE.Sphere(), _box = new THREE.Box3(), _m = new THREE.Matrix4(), _v = new THREE.Vector3();

/** a geometry's bounds without storing them on it (three computes and keeps its own when it first culls the object) */
function geometrySphere(g: THREE.BufferGeometry | undefined, out: THREE.Sphere): THREE.Sphere | null {
  if (g?.boundingSphere) return out.copy(g.boundingSphere);
  const p = g?.attributes?.position;
  if (!p) return null;
  _box.setFromBufferAttribute(p as THREE.BufferAttribute);
  return _box.isEmpty() ? null : _box.getBoundingSphere(out);
}

/** an instanced mesh's bounds: all of its instances (its own, once three has computed them; never stored on it here:
 * its instances may still be arriving, and a sphere kept too early would hide the later ones from the camera) */
function instancesSphere(im: THREE.InstancedMesh, out: THREE.Sphere): THREE.Sphere | null {
  if (im.boundingSphere) return out.copy(im.boundingSphere);
  if (im.count === 0) return null;
  const g = geometrySphere(im.geometry, new THREE.Sphere());
  if (!g) return null;
  _box.makeEmpty();
  let scale = 1;
  for (let i = 0; i < im.count; i++) {
    im.getMatrixAt(i, _m);
    _box.expandByPoint(_v.copy(g.center).applyMatrix4(_m));
    scale = Math.max(scale, _m.getMaxScaleOnAxis());
  }
  _box.getBoundingSphere(out);
  out.radius += g.radius * scale;
  return out;
}

/**
 * An object's bounds in the world (an instanced mesh: all of its instances): [x, y, z, radius]. An infinite radius:
 * as good as near. So are an instanced mesh with no instances yet (the props' detailed copies, given instances when
 * the player comes within a few metres of them: their textures and geometry are the props' own, shared by every
 * cell), what is drawn wherever the camera looks (frustumCulled off: the stars, by night) and the sprites.
 */
export function worldBounds(o: Drawable): [number, number, number, number] {
  const im = o as THREE.InstancedMesh;
  const e = o.matrixWorld.elements;
  if (!o.frustumCulled || (o as THREE.Sprite).isSprite) return [e[12], e[13], e[14], Infinity];
  const s = im.isInstancedMesh ? instancesSphere(im, _sphere) : geometrySphere(o.geometry as THREE.BufferGeometry, _sphere);
  if (s && s.radius >= 0) {
    s.applyMatrix4(o.matrixWorld);
    return [s.center.x, s.center.y, s.center.z, s.radius];
  }
  return [e[12], e[13], e[14], im.isInstancedMesh ? Infinity : 0];
}

/** the objects waiting, nearest first (a cursor instead of shift(): thousands wait after the island loads) */
class Waiting {
  items: Item[] = [];
  head = 0;
  get length() { return this.items.length - this.head; }
  get first(): Item | undefined { return this.items[this.head]; }
  next() { this.head++; }
  /** keep the ones still waiting, add the new ones, all in order of distance from the camera again */
  refresh(keep: (it: Item) => boolean, fresh: Item[]) {
    const all = this.items.slice(this.head).filter(keep).concat(fresh);
    for (const it of all) {
      // an instanced mesh found before its instances: measured again once three has its bounds
      if ((it.o as THREE.InstancedMesh).isInstancedMesh && (it.o as THREE.InstancedMesh).boundingSphere) [it.x, it.y, it.z, it.r] = worldBounds(it.o);
      const c = it.w.camera().position;
      it.d = Math.max(0, Math.hypot(it.x - c.x, it.y - c.y, it.z - c.z) - it.r) ** 2;
    }
    this.items = all.sort((a, b) => a.d - b.d);
    this.head = 0;
  }
  /** how many are within d2 (squared metres) */
  within(d2: number) {
    let n = 0;
    for (let i = this.head; i < this.items.length; i++) if (this.items[i].d <= d2) n++;
    return n;
  }
}

export class Warmup {
  /** objects found in a watched scene (waiting or prepared) */
  private known = new WeakSet<THREE.Object3D>();
  /** waiting for their shaders: anywhere in the scene (a shader costs no memory to speak of, and a view from the
   * hill to the far end of the island draws things kilometres away) */
  private shaders = new Waiting();
  /** waiting for their textures and geometry: those within reach */
  private uploads = new Waiting();
  private geoDone = new WeakSet<THREE.BufferGeometry>();
  /** materials compiled for the other state of the alternates (alternate()) */
  private altDone = new WeakSet<THREE.Material>();
  private compiled = new WeakSet<THREE.Material>();
  private uploadedTex = new WeakMap<THREE.Texture, number>();
  private scenes: Watched[] = [];
  private scanT = Infinity;
  private target = new THREE.RenderTarget(1, 1);
  private plain = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false });
  private geoScene = new THREE.Scene();
  private compileGroup = new THREE.Group();
  private altScene = new THREE.Scene();
  /** totals, for the technical panel and the tests */
  stats = { textures: 0, texBytes: 0, materials: 0, geometries: 0, geoBytes: 0, objects: 0, compileBatches: 0 };
  enabled = true;
  /** milliseconds spent past the frame's share (a big texture, a long compile): the next frames pay them back */
  private debt = 0;
  /** the compile batch still running (compileAsync yields between frames): no new batch until it resolves */
  private compiling: Promise<void> | undefined;

  constructor(private renderer: GameRenderer, private budget: WarmBudget = DESKTOP_BUDGET, private scanEvery = 0.5) {
    this.geoScene.overrideMaterial = this.plain;
    this.geoScene.matrixWorldAutoUpdate = false;
    this.altScene.matrixWorldAutoUpdate = false;
    // without compiling in the background (KHR_parallel_shader_compile) each new shader stops the frame: fewer a frame
    const ext = (renderer as unknown as { extensions?: { has?: (n: string) => boolean } }).extensions;
    if (!ext?.has?.('KHR_parallel_shader_compile')) this.budget = { ...budget, materials: Math.min(budget.materials, 4) };
    // the node backend queues its uploads on the GPU and returns at once, so the per-frame byte budgets above
    // would flood it at frame rate (6 MB of textures and 4 MB of geometry a frame is 600 MB/s at 60 fps, all
    // competing with the frame being drawn); a quarter of that still prepares the street ahead of the player
    if (isNodeBackend()) {
      this.budget = { ...this.budget, materials: Math.min(this.budget.materials, 2),
        texBytes: Math.min(this.budget.texBytes, 1.5e6), geoBytes: Math.min(this.budget.geoBytes, 1e6) };
    }
  }

  /** a shader compile batch is still running in the background (tests, the technical panel) */
  get compileInFlight(): boolean { return !!this.compiling; }

  /** prepare what is in this scene, and whatever arrives in it later */
  watch(scene: THREE.Scene, camera: () => THREE.Camera, o: WatchOptions = {}) {
    this.scenes.push({ scene, camera, offscreen: o.offscreen ?? (() => false), see: o.see, alternates: o.alternates, lights: [] });
    this.scanT = Infinity;
  }

  /** work waiting that can be done now: objects for their shaders, objects within reach for their uploads */
  get pending() { return this.shaders.length + this.uploads.within(this.budget.reach ** 2); }

  /** look for objects that arrived since the last look (every scanEvery seconds) */
  private scan() {
    const fresh: Item[] = [];
    for (const w of this.scenes) {
      if (w.alternates) {
        w.lights = [];
        w.scene.traverseVisible((o) => { if ((o as THREE.Light).isLight) w.lights.push(o as THREE.Light); });
      }
      w.scene.traverse((o) => {
        if (!isDrawable(o) || this.known.has(o)) return;
        this.known.add(o);
        // added since the last frame, its world matrix is not updated yet (the next render does it): where it stands
        o.updateWorldMatrix(true, false);
        const [x, y, z, r] = worldBounds(o);
        fresh.push({ o, w, x, y, z, r, d: 0 });
      });
    }
    // the ones that left their scene meanwhile (a terrain tile dropped far away, an effect that faded) are let go;
    // the others, as far as they are now (the player moved), and the new ones in order of distance
    const keep = (it: Item) => this.attached(it.o, it.w.scene);
    this.shaders.refresh(keep, fresh.map((it) => ({ ...it })));
    this.uploads.refresh(keep, fresh);
  }

  /** still in its scene (not removed or disposed meanwhile: preparing it would bring its textures back) */
  private attached(o: THREE.Object3D, scene: THREE.Scene): boolean {
    let p: THREE.Object3D | null = o;
    while (p.parent) p = p.parent;
    return p === scene;
  }

  /** the frame's share; before rendering. dt: seconds since the last frame */
  pump(dt: number) {
    if (!this.enabled || !this.scenes.length) return;
    this.scanT += dt;
    if (this.scanT >= this.scanEvery) { this.scanT = 0; this.scan(); }
    if (!this.shaders.length && !this.uploads.length) return;
    const r = this.renderer, props = (r as THREE.WebGLRenderer).properties as { get(x: object): Record<string, unknown> } | undefined, b = this.budget;
    if (this.debt > 0) { this.debt = Math.max(0, this.debt - b.ms); return; }
    const t0 = performance.now();
    const compile = new Map<Watched, Drawable[]>();
    const compileAlt = new Map<Watched, Drawable[]>();
    const draw = new Map<Watched, Drawable[]>();
    const batched = new Set<THREE.Material>(), altBatched = new Set<THREE.Material>();
    const push = (m: Map<Watched, Drawable[]>, w: Watched, o: Drawable) => { let l = m.get(w); if (!l) m.set(w, l = []); l.push(o); };

    // shaders: the materials that never had one (and are not in this frame's batch already); with alternates, every
    // material once for the other state of the lights too. While a compile batch is still running none are picked:
    // they wait in the queue instead of launching a second compileAsync whose yields would stack into the frames
    let mats = 0;
    for (let it = this.compiling ? undefined : this.shaders.first; it && performance.now() - t0 < b.ms; it = this.shaders.first) {
      const o = it.o;
      if (!this.attached(o, it.w.scene)) { this.shaders.next(); continue; }
      const ms = materialsOf(o);
      const cold = ms.filter((m) => !batched.has(m) && !this.compiled.has(m) && !(props?.get(m) as { currentProgram?: unknown } | undefined)?.currentProgram);
      const other = it.w.alternates ? ms.filter((m) => !altBatched.has(m) && !this.altDone.has(m)) : [];
      if (cold.length || other.length) {
        const n = cold.length + other.length;
        if (mats > 0 && mats + n > b.materials) break;
        mats += n;
        for (const m of cold) { batched.add(m); this.compiled.add(m); it.w.see?.(m); }
        for (const m of other) { altBatched.add(m); if (!cold.includes(m)) it.w.see?.(m); }
        if (cold.length) push(compile, it.w, o);
        if (other.length) push(compileAlt, it.w, o);
      }
      this.shaders.next();
    }

    // textures and geometry: within reach, nearest first
    let tex = 0, geo = 0;
    const reach2 = b.reach ** 2;
    for (let it = this.uploads.first; it && performance.now() - t0 < b.ms; it = this.uploads.first) {
      const o = it.o;
      if (it.d > reach2) break;                              // the rest is farther still: later, nearer
      if (!this.attached(o, it.w.scene)) { this.uploads.next(); continue; }
      // textures, one at a time within the bytes
      const textures = new Set<THREE.Texture>();
      for (const m of materialsOf(o)) materialTextures(m, textures);
      let left = false;
      for (const t of textures) {
        if (!uploadable(t) || this.uploadedTex.get(t) === t.version || (props?.get(t) as { __version?: number } | undefined)?.__version === t.version) continue;
        const n = textureBytes(t);
        if (tex > 0 && tex + n > b.texBytes) { left = true; break; }
        r.initTexture(t); this.uploadedTex.set(t, t.version);
        tex += n; this.stats.textures++; this.stats.texBytes += n;
        if (performance.now() - t0 >= b.ms) { left = true; break; }
      }
      if (left) break;
      // geometry: meshes, each geometry once (an instanced mesh: also its instances)
      const g = o.geometry as THREE.BufferGeometry | undefined;
      if ((o as THREE.Mesh).isMesh && g && (!this.geoDone.has(g) || (o as THREE.InstancedMesh).isInstancedMesh)) {
        const n = geometryBytes(g) + ((o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).instanceMatrix.array.byteLength : 0);
        if (geo > 0 && geo + n > b.geoBytes) break;
        geo += n;
        this.geoDone.add(g);
        push(draw, it.w, o);
      }
      this.uploads.next();
      this.stats.objects++;
    }

    const prev = r.getRenderTarget();
    // Compile under each scene's lights and fog, for the target the scene is drawn into, and under the lights with
    // the alternates in their other state: one batch, its parts run one after the other, and the next batch only
    // once this one has resolved. The stand-ins and the alternate lights are put in place when their part starts
    // and left there until it resolves, because compileAsync can yield before it ever looks at the group. A compile
    // that finishes at once (WebGL's, which returns nothing) stays synchronous, as it always was: only a promise
    // makes the batch, and the parts after it, wait.
    const tasks: (() => Promise<unknown> | undefined)[] = [];
    const compileTask = (w: Watched, list: Drawable[], scene: () => THREE.Scene | null, done: () => void) => () => {
      const target = scene();
      if (!target) { done(); return undefined; }
      this.compileGroup.children = list.map(standIn);
      r.setRenderTarget((w.offscreen() ? this.target : null) as never);
      const finish = () => { r.setRenderTarget(prev as never); done(); };
      let pending: Promise<unknown> | undefined;
      try { pending = r.compile(this.compileGroup, w.camera(), target) as Promise<unknown> | undefined; }
      catch (e) { finish(); throw e; }
      if (pending && typeof pending.then === 'function') return pending.then(finish, (e) => { finish(); throw e; });
      finish();
      return undefined;
    };
    for (const [w, list] of compile) {
      // compiling also uploads the geometries' buffers: their CPU copies can go (release.ts)
      tasks.push(compileTask(w, list, () => w.scene, () => {
        for (const o of list) if (o.geometry) geometryUploaded(o.geometry as THREE.BufferGeometry);
      }));
    }
    for (const [w, list] of compileAlt) {
      tasks.push(compileTask(w, list, () => this.alternate(w), () => {
        for (const o of list) for (const m of materialsOf(o)) this.altDone.add(m);
      }));
    }
    if (tasks.length) {
      this.stats.compileBatches++;
      let next = 0;
      const step = (): Promise<void> | undefined => {
        while (next < tasks.length) {
          let pending: Promise<unknown> | undefined;
          try { pending = tasks[next++](); } catch (e) { console.warn('warmup compile', e); continue; }
          if (pending) return pending.catch((e) => console.warn('warmup compile', e)).then(step);
        }
        this.compileGroup.children = [];
        return undefined;
      };
      const running = step();
      if (running) this.compiling = running.finally(() => { this.compiling = undefined; });
    }
    this.stats.materials += batched.size + altBatched.size;
    // upload the geometry: the stand-ins drawn with one plain material into the 1x1 target
    for (const [w, list] of draw) {
      this.geoScene.children = list.map(standIn);
      r.setRenderTarget(this.target as never);
      try {
        r.render(this.geoScene, w.camera());
        // drawn once, so the buffers are on the card: the CPU copies given up in release.ts can go now.
        // (WebGL says so itself through onUploadCallback; the node backend never calls it.)
        for (const o of list) if (o.geometry) geometryUploaded(o.geometry as THREE.BufferGeometry);
      } catch (e) { console.warn('warmup geometry', e); }
      this.stats.geometries += list.length;
    }
    this.geoScene.children = [];
    this.stats.geoBytes += geo;
    r.setRenderTarget(prev as never);
    // the whole frame's share counted, the compiles and the geometry draws included: on average no more than b.ms
    this.debt = Math.max(0, performance.now() - t0 - b.ms);
  }

  /**
   * The scene as it will be lit once its alternate lights change state: stand-ins of its lights (they read colour,
   * strength and shadows from the lights themselves) with the alternates added when they are hidden now, or taken
   * away when they are shown; its fog and environment. A scene of its own, so compiling for it leaves the scene's
   * lights as the frame will use them. Null: no alternates.
   */
  private alternate(w: Watched): THREE.Scene | null {
    const alts = w.alternates?.() ?? [];
    if (!alts.length) return null;
    const shown = alts.filter((l) => w.lights.includes(l));
    const lights = shown.length === alts.length
      ? w.lights.filter((l) => !alts.includes(l))                       // on now: as they will be once off
      : [...w.lights, ...alts.filter((l) => !shown.includes(l))];       // off now: as they will be once on
    const a = this.altScene;
    a.fog = w.scene.fog;
    a.environment = w.scene.environment;
    a.children = lights.map((l) => standIn(l));
    return a;
  }

  dispose() {
    this.target.dispose();
    this.plain.dispose();
    this.shaders = new Waiting();
    this.uploads = new Waiting();
  }
}
