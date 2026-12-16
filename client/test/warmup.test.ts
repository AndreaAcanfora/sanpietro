import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { materialTextures, standIn, textureBytes, uploadable, Warmup, type WarmBudget } from '../src/warmup';

/** a texture with a picture of w x h (no DOM: a plain object as its image) */
const tex = (w = 64, h = 64) => { const t = new THREE.Texture({ width: w, height: h } as unknown as HTMLImageElement); t.needsUpdate = true; return t; };

/** what Warmup asks of the renderer, recorded: uploads, compiles, the geometry draws */
function fakeRenderer() {
  const props = new WeakMap<object, Record<string, unknown>>();
  const log = { uploaded: [] as THREE.Texture[], compiled: [] as { objects: THREE.Object3D[]; scene: THREE.Scene; target: unknown }[],
    drawn: [] as THREE.Object3D[][] };
  let target: unknown = null;
  const r = {
    properties: { get: (o: object) => { let p = props.get(o); if (!p) props.set(o, p = {}); return p; } },
    initTexture: (t: THREE.Texture) => { log.uploaded.push(t); r.properties.get(t).__version = t.version; },
    compile: (g: THREE.Object3D, _c: THREE.Camera, scene: THREE.Scene) => {
      log.compiled.push({ objects: [...g.children], scene, target });
      for (const o of g.children) {
        const m = (o as THREE.Mesh).material;
        for (const x of Array.isArray(m) ? m : [m]) r.properties.get(x).currentProgram = {};
      }
    },
    render: (s: THREE.Scene) => { log.drawn.push([...s.children]); },
    setRenderTarget: (t: unknown) => { target = t; },
    getRenderTarget: () => target,
  };
  return { renderer: r as unknown as THREE.WebGLRenderer, log };
}

const BIG: WarmBudget = { ms: 1e6, texBytes: 1e12, geoBytes: 1e12, materials: 1e6, reach: 1e6 };

describe('standIn', () => {
  it('reads the object but never changes it', () => {
    const parent = new THREE.Group();
    parent.position.set(10, 0, 0);
    const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    m.position.set(1, 2, 3);
    parent.add(m, new THREE.Group());
    parent.updateMatrixWorld(true);
    const world = m.matrixWorld.clone(), mv = m.modelViewMatrix.clone();
    const p = standIn(m);
    expect(p.geometry).toBe(m.geometry);
    expect(p.material).toBe(m.material);
    expect((p as unknown as THREE.Mesh).isMesh).toBe(true);
    // drawn alone: no parent, no children, always drawn
    expect(p.parent).toBeNull();
    expect(p.children).toHaveLength(0);
    expect(p.frustumCulled).toBe(false);
    // a scene holding it updates no matrices of the object (its world matrix stays the one under its own parent)
    const s = new THREE.Scene();
    s.children = [p];
    s.updateMatrixWorld(true);
    expect(m.matrixWorld.equals(world)).toBe(true);
    // its draw-time matrices are its own
    p.modelViewMatrix.makeTranslation(5, 5, 5);
    expect(m.modelViewMatrix.equals(mv)).toBe(true);
    expect(m.parent).toBe(parent);
    expect(parent.children).toHaveLength(2);
  });

  it('draws one copy of an instanced mesh, the mesh keeps its count', () => {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 500);
    const p = standIn(im);
    expect(p.count).toBe(1);
    expect(im.count).toBe(500);
    expect(p.instanceMatrix).toBe(im.instanceMatrix);
  });

  it('keeps listeners apart', () => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const seen: string[] = [];
    m.addEventListener('dispose' as never, () => seen.push('mesh'));
    const p = standIn(m);
    p.addEventListener('dispose' as never, () => seen.push('stand-in'));
    m.dispatchEvent({ type: 'dispose' } as never);
    expect(seen).toEqual(['mesh']);
  });
});

describe('textures', () => {
  it('finds maps and textures in uniforms', () => {
    const a = tex(), b = tex(), c = tex();
    const std = new THREE.MeshStandardMaterial({ map: a, normalMap: b });
    expect([...materialTextures(std)]).toEqual(expect.arrayContaining([a, b]));
    const sh = new THREE.ShaderMaterial({ uniforms: { photo: { value: c }, list: { value: [a] }, k: { value: 1 } } });
    expect([...materialTextures(sh)]).toEqual(expect.arrayContaining([a, c]));
  });

  it('uploads only what has its picture and is not drawn into', () => {
    expect(uploadable(tex())).toBe(true);
    expect(uploadable(new THREE.Texture())).toBe(false);                        // no picture, never updated
    const loading = new THREE.Texture({ complete: false } as unknown as HTMLImageElement); loading.needsUpdate = true;
    expect(uploadable(loading)).toBe(false);                                     // an <img> still loading
    const rt = new THREE.WebGLRenderTarget(4, 4);
    expect(uploadable(rt.texture)).toBe(false);
  });

  it('counts the bytes with the mipmaps', () => {
    expect(textureBytes(tex(256, 256))).toBe(Math.round(256 * 256 * 4 * 4 / 3));
    const d = new THREE.DataTexture(new Uint8Array(1000), 10, 25);
    expect(textureBytes(d)).toBe(1000);
  });
});

describe('Warmup', () => {
  const scene = () => {
    const s = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera();
    return { s, cam };
  };

  it('prepares every object once: textures, shaders, geometry', () => {
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    const t = tex();
    const geo = new THREE.BoxGeometry();
    const mat = new THREE.MeshStandardMaterial({ map: t });
    const a = new THREE.Mesh(geo, mat), b = new THREE.Mesh(geo, mat);
    s.add(a, b);
    const w = new Warmup(renderer, BIG);
    w.watch(s, () => cam);
    w.pump(1);
    expect(log.uploaded).toEqual([t]);                     // the shared texture once
    expect(log.compiled).toHaveLength(1);
    expect(log.compiled[0].scene).toBe(s);                  // under the scene's own lights
    expect(log.compiled[0].objects).toHaveLength(1);        // the second mesh's material already has its shader
    expect(log.drawn).toHaveLength(1);
    expect(log.drawn[0]).toHaveLength(1);                   // the shared geometry drawn once
    expect(w.pending).toBe(0);
    w.pump(1);
    expect(log.uploaded).toHaveLength(1);
    expect(log.compiled).toHaveLength(1);
    expect(log.drawn).toHaveLength(1);
  });

  it('finds what arrives later, nearest first', () => {
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    const w = new Warmup(renderer, { ...BIG, materials: 1 });
    w.watch(s, () => cam);
    w.pump(1);
    const far = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const near = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    far.position.set(0, 0, -500); near.position.set(0, 0, -5);
    s.add(far, near);
    s.updateMatrixWorld(true);
    w.pump(0.1);                                             // not looked for yet (every half second)
    expect(log.compiled).toHaveLength(0);
    w.pump(0.5);
    expect(log.compiled[0].objects.map((o) => Object.getPrototypeOf(o))).toEqual([near]);   // one material a frame
    w.pump(0.016);
    expect(log.compiled[1].objects.map((o) => Object.getPrototypeOf(o))).toEqual([far]);
  });

  it('spreads big textures over frames', () => {
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    for (let i = 0; i < 4; i++) s.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: tex(1024, 1024) })));
    const w = new Warmup(renderer, { ...BIG, texBytes: 6e6 });   // a 1024 px texture is ~5.6 MB with its mipmaps
    w.watch(s, () => cam);
    const per: number[] = [];
    for (let f = 0; f < 6 && (f === 0 || w.pending); f++) { const n = log.uploaded.length; w.pump(1); per.push(log.uploaded.length - n); }
    expect(per.slice(0, 4)).toEqual([1, 1, 1, 1]);
    expect(log.uploaded).toHaveLength(4);
  });

  it('leaves alone what left the scene before its turn', () => {
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    const fx = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex() }));
    s.add(fx);
    const w = new Warmup(renderer, { ...BIG, ms: 0 });       // no time this frame: found, not prepared
    w.watch(s, () => cam);
    w.pump(1);
    expect(w.pending).toBe(2);                              // its shaders, its texture
    s.remove(fx);
    (w as unknown as { budget: WarmBudget }).budget = BIG;
    w.pump(0.5);
    expect(log.uploaded).toHaveLength(0);                   // its texture not brought back to the GPU
    expect(w.pending).toBe(0);
  });

  it('compiles for the post-processing target when the scene is drawn into one', () => {
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    s.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    const w = new Warmup(renderer, BIG);
    w.watch(s, () => cam, { offscreen: () => true });
    w.pump(1);
    expect(log.compiled[0].target).not.toBeNull();
    expect(renderer.getRenderTarget()).toBeNull();          // and back to the screen afterwards
  });

  it('compiles for the lamps that come on at dusk too, under the scene\'s lights and the lamps', () => {
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    const sun = new THREE.DirectionalLight(), hemi = new THREE.HemisphereLight();
    const lamps = new THREE.Group();
    const pool = [new THREE.PointLight(), new THREE.PointLight()];
    lamps.add(...pool);
    lamps.visible = false;                                   // by day
    s.add(sun, hemi, lamps, new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    const w = new Warmup(renderer, BIG);
    w.watch(s, () => cam, { alternates: () => pool });
    w.pump(1);
    expect(log.compiled).toHaveLength(2);
    expect(log.compiled[0].scene).toBe(s);
    const night = log.compiled[1].scene;
    expect(night).not.toBe(s);
    const lit = night.children.filter((o) => (o as THREE.Light).isLight && o.visible).map((o) => Object.getPrototypeOf(o));
    expect(lit).toHaveLength(4);
    expect(lit).toEqual(expect.arrayContaining([sun, hemi, ...pool]));
    // the lamps' group still hidden, its lights where they were
    expect(lamps.visible).toBe(false);
    expect(pool.every((l) => l.parent === lamps)).toBe(true);
  });

  it('at night compiles for the day too: the scene\'s lights without the lamps', () => {
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    const sun = new THREE.DirectionalLight();
    const lamps = new THREE.Group();
    const pool = [new THREE.PointLight()];
    lamps.add(...pool);
    s.add(sun, lamps, new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    const w = new Warmup(renderer, BIG);
    w.watch(s, () => cam, { alternates: () => pool });
    w.pump(1);
    expect(log.compiled).toHaveLength(2);
    const day = log.compiled[1].scene.children.filter((o) => (o as THREE.Light).isLight).map((o) => Object.getPrototypeOf(o));
    expect(day).toEqual([sun]);
  });

  it('compiles for the other state also the materials already drawn, once', () => {
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    const pool = [new THREE.PointLight()];
    const lamps = new THREE.Group(); lamps.add(...pool); lamps.visible = false;
    const mat = new THREE.MeshStandardMaterial();
    renderer.properties.get(mat).currentProgram = {};       // drawn already, by day
    s.add(new THREE.DirectionalLight(), lamps, new THREE.Mesh(new THREE.BoxGeometry(), mat), new THREE.Mesh(new THREE.BoxGeometry(), mat));
    const w = new Warmup(renderer, BIG);
    w.watch(s, () => cam, { alternates: () => pool });
    w.pump(1);
    expect(log.compiled).toHaveLength(1);                   // the night only: the day's shader is there
    expect(log.compiled[0].scene).not.toBe(s);
    expect(log.compiled[0].objects).toHaveLength(1);
    s.add(new THREE.Mesh(new THREE.BoxGeometry(), mat));
    w.pump(0.5);
    expect(log.compiled).toHaveLength(1);
  });

  it('compiles the shaders of what is far at once, uploads its textures once the player comes near', () => {
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    const t = tex();
    const far = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: t }));
    const gone = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: tex() }));
    far.position.set(0, 0, -2000); gone.position.set(0, 0, -3000);
    s.add(far, gone);
    s.updateMatrixWorld(true);
    const w = new Warmup(renderer, { ...BIG, reach: 800 });
    w.watch(s, () => cam);
    w.pump(1);
    expect(log.compiled).toHaveLength(1);                   // shaders: wherever it is
    expect(log.uploaded).toHaveLength(0);                   // textures: not this far
    expect(log.drawn).toHaveLength(0);
    expect(w.pending).toBe(0);
    s.remove(gone);
    cam.position.set(0, 0, -1500);                          // the player went towards it
    w.pump(0.5);
    expect(log.uploaded).toEqual([t]);
    expect(log.drawn[0].map((o) => Object.getPrototypeOf(o))).toEqual([far]);
    expect((w as unknown as { uploads: { length: number } }).uploads.length).toBe(0);
  });

  it('measures an instanced mesh by its instances, not by its origin', () => {
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    // benches all over the island in one instanced mesh whose origin is 3 km away; one of them by the player
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: tex() }), 2);
    im.setMatrixAt(0, new THREE.Matrix4().makeTranslation(3000, 0, 0));
    im.setMatrixAt(1, new THREE.Matrix4().makeTranslation(0, 0, -10));
    im.position.set(0, 0, 0);
    s.add(im);
    cam.position.set(3000, 0, 5);
    s.updateMatrixWorld(true);
    const w = new Warmup(renderer, { ...BIG, reach: 300 });
    w.watch(s, () => cam);
    w.pump(1);
    expect(log.uploaded).toHaveLength(1);
  });

  it('pays back a frame that took longer than its share in the next frames', () => {
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    for (let i = 0; i < 6; i++) s.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: tex() })));
    let now = 0;
    const clock = performance.now;
    performance.now = () => now;
    try {
      // every upload takes 9 ms: three frames' share of 3 ms
      (renderer as unknown as { initTexture: (t: THREE.Texture) => void }).initTexture = ((up) => (t: THREE.Texture) => { now += 9; up(t); })(
        (renderer as unknown as { initTexture: (t: THREE.Texture) => void }).initTexture);
      const w = new Warmup(renderer, { ...BIG, ms: 3 });
      w.watch(s, () => cam);
      const per: number[] = [];
      for (let f = 0; f < 9; f++) { const n = log.uploaded.length; w.pump(f === 0 ? 1 : 0.016); per.push(log.uploaded.length - n); }
      expect(per).toEqual([1, 0, 0, 1, 0, 0, 1, 0, 0]);
    } finally { performance.now = clock; }
  });

  it('measures a new object where it stands, before any render updated its world matrix', () => {
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    cam.position.set(3400, 0, -600);                        // the town, 3.5 km from the island's origin
    const ferry = new THREE.Group();
    ferry.position.set(3420, 0, -640);
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map: tex() }));
    ferry.add(decal);
    s.add(ferry);                                           // no updateMatrixWorld: as in the frame it was added
    const w = new Warmup(renderer, { ...BIG, reach: 300 });
    w.watch(s, () => cam);
    w.pump(1);
    expect(log.uploaded).toHaveLength(1);
  });

  it('stores no bounds on what it measures; an instanced mesh with no instances yet counts as near', () => {
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    cam.position.set(3000, 0, 0);
    const box = new THREE.BoxGeometry();
    const im = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ map: tex() }), 10);
    im.count = 0;                                           // its instances not placed yet
    s.add(im);
    const w = new Warmup(renderer, { ...BIG, reach: 300 });
    w.watch(s, () => cam);
    w.pump(1);
    expect(im.boundingSphere).toBeNull();                   // three computes its own when it culls (a sphere kept now
    expect(box.boundingSphere).toBeNull();                  // would hide the instances placed later)
    // no instances yet (the props' detailed copies, given instances when the player comes near): as good as near
    expect(log.uploaded).toHaveLength(1);
  });

  it('measures again an instanced mesh once three has its bounds', () => {
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    cam.position.set(3000, 0, 0);
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: tex() }), 2);
    im.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-2990, 0, 0));
    im.setMatrixAt(1, new THREE.Matrix4().makeTranslation(-2980, 0, 0));
    s.add(im);
    const w = new Warmup(renderer, { ...BIG, reach: 300 });
    w.watch(s, () => cam);
    w.pump(1);
    expect(log.uploaded).toHaveLength(0);                   // its instances 6 km away
    im.setMatrixAt(1, new THREE.Matrix4().makeTranslation(2990, 0, 0));
    im.computeBoundingSphere();                             // as instances.ts does when it places them again
    w.pump(0.5);
    expect(log.uploaded).toHaveLength(1);
  });

  it('runs one async compile batch at a time (?webgpu compileAsync yields between frames)', async () => {
    // the lag that made ?webgpu unplayable: a fresh compile launched every frame while the old
    // ones were still yielding, so dozens of continuations resumed in the same frames
    const { renderer, log } = fakeRenderer();
    const { s, cam } = scene();
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
      m.position.set(i * 2, 0, 0);
      s.add(m);
    }
    let resolve: (() => void) | undefined;
    let group: THREE.Object3D | undefined;
    (renderer as unknown as { compile: unknown }).compile = (g: THREE.Object3D, c: THREE.Camera, sc: THREE.Scene) => {
      group = g;
      log.compiled.push({ objects: [...g.children], scene: sc, target: null });
      return new Promise<void>((r) => { resolve = r; });
    };
    const w = new Warmup(renderer, { ...BIG, materials: 2 });
    w.watch(s, () => cam);
    w.pump(1);
    expect(log.compiled).toHaveLength(1);
    expect(w.compileInFlight).toBe(true);
    expect(group?.children).toHaveLength(2);       // compileAsync may yield before looking: stand-ins stay
    w.pump(0.016);
    w.pump(0.016);
    expect(log.compiled).toHaveLength(1);          // no second batch while the first is running
    expect(w.stats.compileBatches).toBe(1);
    resolve?.();
    await new Promise((r) => setTimeout(r, 0));
    expect(w.compileInFlight).toBe(false);
    expect(group?.children).toHaveLength(0);
    w.pump(0.016);                                  // the next batch starts only now
    expect(log.compiled).toHaveLength(2);
    expect(w.stats.compileBatches).toBe(2);
    resolve?.();
    await new Promise((r) => setTimeout(r, 0));
  });
});
