// Cascaded shadows and sky IBL for ?webgpu (issue #194): the node equivalents of cascades.ts and
// skyenv.ts, same numbers, driven through the same hooks main.ts already calls on the WebGL path.
import * as THREE from 'three';
import { PMREMGenerator } from 'three/webgpu';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import { onDraw } from './drawhook';
import type { CascadesLike, GameRenderer, SkyEnvironmentLike } from './backend';
import { cascadeForFrame } from './shadowsched';

type N = any;

/**
 * Cascaded shadow maps on the node backend: three's CSMShadowNode on the existing sun, not
 * SunLight. SunLight (three/addons/lights) is a different light class with a fixed two cascades, a
 * practical split out to the shadow camera's far plane and a direction taken from its position
 * alone (no target); main.ts and DayNight drive a DirectionalLight around the player, and the
 * WebGL tier has three cascades split at 20/100/400 m. CSMShadowNode keeps the DirectionalLight
 * (colour, intensity and the moon swap stay DayNight's), takes the same custom splits and fade,
 * and derives the direction from the sun's position/target, which main.ts already places along
 * DayNight's light direction. No material wrapping is needed: the node graph picks the shadow
 * node up from light.shadow.shadowNode (AnalyticLightNode.setupShadow).
 *
 * Tier switching: materials already built cache the old shadow node in the light's node, keyed by
 * its version. Dispatching the light's 'dispose' event is the renderer's own invalidation for
 * exactly this (AnalyticLightNode listens and drops its cached shadow, bumping the version, so
 * the lights hash changes and materials rebuild with the new shadow node); it also disposes the
 * shadow node being removed. Before the first build there is no listener and nothing to undo.
 */
const CASCADES = 3;
const FAR = 400;      // m: shadows end here, as cascades.ts (the single map: 120 m around the player)

class NodeCascades implements CascadesLike {
  private node: CSMShadowNode | undefined;
  private sun: THREE.DirectionalLight | undefined;
  private size: number;
  private cameraSig = '';

  constructor(scene: THREE.Scene, _camera: THREE.PerspectiveCamera, size: number) {
    this.size = size;
    // the sun is the scene's only shadow-casting directional light (main.ts); if a future scene
    // has none yet, attach on the first update, which hands the sun over explicitly
    scene.traverse((o) => {
      const l = o as THREE.DirectionalLight;
      if (!this.sun && l.isDirectionalLight && l.castShadow) this.sun = l;
    });
    if (this.sun) this.attach(this.sun);
  }

  private attach(sun: THREE.DirectionalLight) {
    this.sun = sun;
    const node = new CSMShadowNode(sun as N, {
      cascades: CASCADES, maxFar: FAR, mode: 'custom',
      // the slices of cascades.ts: 0-20 m, 20-100 m, 100-400 m
      customSplitsCallback: (_n: number, _near: number, _far: number, breaks: number[]) => { breaks.push(20 / FAR, 100 / FAR, 1); },
      lightMargin: 300,
    });
    node.fade = true;
    this.node = node;
    (sun.shadow as N).shadowNode = node;
    sun.dispatchEvent({ type: 'dispose' } as N);   // drop any cached single-map shadow node (above)
  }

  /** the shadow map size (the tier's); applied to the cascade maps in update, once they exist */
  resize(size: number) { this.size = size; }

  /** mark this frame's cascade to be drawn again (shadowsched.ts), or all of them (before the first build: in update) */
  refresh(frame?: number) {
    const lights = this.node?.lights;
    if (!lights?.length) { if (this.sun) this.sun.shadow.needsUpdate = true; return; }
    lights.forEach((l, i) => { if (frame === undefined || i === cascadeForFrame(frame)) l.shadow!.needsUpdate = true; });
  }

  /**
   * Every frame, before drawing. The sun stays visible and lit (unlike the WebGL CSM, which hides
   * it and lights from three clone lights): here the cascades are only its shadow. What does not
   * follow the sun by itself is synced: CSMShadowNode clones the shadow at first build, so the
   * day/night shadow fade (intensity) and the bias are copied to the clones. A refresh asked on
   * sun.shadow (a new tier, a new map size) redraws every cascade; it is consumed here, because the
   * sun's own shadow node never runs to clear it and it would otherwise stay set every frame. The
   * per-frame redraw is refresh(frame), one cascade a frame (shadowsched.ts).
   */
  update(sun: THREE.DirectionalLight, _dir: THREE.Vector3, camera: THREE.Camera) {
    if (!this.node || sun !== this.sun) this.attach(sun);
    const node = this.node!;
    // the node's frustums follow the view camera; before its first build the builder supplies it
    // (setting camera early would skip that init), afterwards a swap (?top) or a projection
    // change (resize, fov) refits the cascades
    if (node.mainFrustum) {
      const c = camera as THREE.PerspectiveCamera & THREE.OrthographicCamera;
      const sig = [camera.uuid, c.fov, c.aspect, c.left, c.right, c.top, c.bottom, c.near, c.far].join('|');
      if (sig !== this.cameraSig) {
        this.cameraSig = sig;
        node.camera = camera as N;
        node.updateFrustums();
      }
    }
    const refresh = sun.shadow.needsUpdate;
    if (refresh) sun.shadow.needsUpdate = false;
    node.lights.forEach((l, i) => {
      const sh = l.shadow!;
      sh.autoUpdate = false;
      sh.intensity = sun.shadow.intensity;
      sh.bias = -0.0003 * (i + 1);                  // cascades.ts shadowBias, scaled per cascade as the node clone does
      const cam = sh.camera;
      if (cam.near !== 1 || cam.far !== 3000) { cam.near = 1; cam.far = 3000; cam.updateProjectionMatrix(); }
      sh.normalBias = ((cam.right - cam.left) / this.size) * 1.5;   // about a texel and a half, as cascades.ts
      if (sh.mapSize.x !== this.size) { sh.mapSize.setScalar(this.size); sh.needsUpdate = true; }
      if (refresh) sh.needsUpdate = true;
    });
  }

  /** back to the single shadow map: the shadow node off the sun, cached materials rebuilt */
  dispose(sun: THREE.DirectionalLight) {
    const node = this.node;
    this.node = undefined;
    delete (sun.shadow as N).shadowNode;
    sun.dispatchEvent({ type: 'dispose' } as N);   // disposes the CSM node and invalidates the cache
    node?.dispose();                               // no-op if the dispatch already did it
    sun.shadow.needsUpdate = true;
    sun.visible = true;
  }
}

export function createNodeCascades(scene: THREE.Scene, camera: THREE.PerspectiveCamera, size: number): CascadesLike {
  return new NodeCascades(scene, camera, size);
}

/**
 * Reflections of the sky, as skyenv.ts: the SkyMesh rendered into a small cube, prefiltered with
 * the node PMREMGenerator, and given as envMap to the shiny materials only (glass, metal, polished
 * stone), not as scene.environment — lighting every matte wall with it washed the island out when
 * that was tested on WebGL, and the hemisphere light does that job. Rebuilt when the sun has moved
 * about half a degree, at most twice a second, so dawn and dusk colours follow; the intensity
 * eases down with the sun's height on top of the cube itself darkening, so the night exposure
 * lift (DayNight) does not bring a daylight reflection back.
 */
const shiny = (m: THREE.Material): m is THREE.MeshStandardMaterial => {
  const s = m as THREE.MeshStandardMaterial;
  return !!s.isMeshStandardMaterial && !s.envMap && (s.metalness >= 0.5 || s.roughness <= 0.2);
};
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

class NodeSkyEnvironment implements SkyEnvironmentLike {
  private pmrem: PMREMGenerator;
  private scene = new THREE.Scene();
  private rt: N;
  private last = new THREE.Vector3(0, -2, 0);
  private disc: { value: number };
  private at = -Infinity;
  private given = new Map<THREE.MeshStandardMaterial, number>();   // material -> its own envMapIntensity
  private seen = new WeakSet<THREE.Material>();
  private unwatch: () => void;
  private intensity = 1;

  constructor(renderer: GameRenderer, sky: THREE.Mesh, target: THREE.Scene) {
    this.pmrem = new PMREMGenerator(renderer as N);
    this.disc = (sky.material as N).uniforms.showSunDisc;
    const dome = new THREE.Mesh(sky.geometry, sky.material);
    dome.scale.setScalar(50);
    // below the horizon the sky shader goes on as a pale haze; the real world there is ground, much darker
    const ground = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x2b2620, side: THREE.BackSide, fog: false, toneMapped: false }));
    this.scene.add(dome, ground);
    this.unwatch = onDraw(target, (m) => {
      if (this.seen.has(m)) return;
      this.seen.add(m);
      if (!shiny(m) || !this.rt) return;
      m.envMap = this.rt.texture;
      this.given.set(m, m.envMapIntensity);
      m.envMapIntensity = this.given.get(m)! * this.intensity;
      m.needsUpdate = true;
    });
  }

  /** the sun's direction now: rebuild when it moved more than about half a degree */
  update(sunDir: THREE.Vector3) {
    const now = performance.now();
    // full by day, a quarter at night (the cube is near black then anyway; this keeps the
    // exposure lift from reviving it), easing through dawn and dusk with the sun's height
    const intensity = 0.25 + 0.75 * smooth(-0.12, 0.08, sunDir.y);
    if (Math.abs(intensity - this.intensity) > 0.001) {
      this.intensity = intensity;
      for (const [m, own] of this.given) m.envMapIntensity = own * intensity;
    }
    if (this.rt && (sunDir.angleTo(this.last) < 0.009 || now - this.at < 500)) return;
    this.last.copy(sunDir);
    this.at = now;
    // without the sun's disc: the sun's light is the directional light's, and the disc would swamp the rest
    const disc = this.disc.value;
    this.disc.value = 0;
    // reuse the cube: the texture object stays the same, so materials keep pointing at it
    this.rt = this.pmrem.fromScene(this.scene, 0, 0.1, 100, { renderTarget: this.rt ?? null });
    this.disc.value = disc;
    if (this.given.size === 0) this.seen = new WeakSet();   // materials seen before the first cube: look again
  }

  dispose() {
    this.unwatch();
    for (const [m, own] of this.given) { m.envMap = null; m.envMapIntensity = own; m.needsUpdate = true; }
    this.given.clear();
    this.rt?.dispose(); this.rt = undefined;
    this.pmrem.dispose();
  }
}

export function createNodeSkyEnvironment(renderer: GameRenderer, sky: THREE.Mesh, scene: THREE.Scene): SkyEnvironmentLike {
  return new NodeSkyEnvironment(renderer, sky, scene);
}
