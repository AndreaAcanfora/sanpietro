import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import { onDraw } from './drawhook';
import { cascadeForFrame } from './shadowsched';

/**
 * Cascaded shadow maps (high quality tier): instead of one shadow map around the player, three, each covering a
 * slice of what the camera sees: the first few metres sharp to the centimetre (a hand's shadow on the pavement),
 * the street at the usual sharpness, and shadows out to FAR metres where the single map stopped at 120.
 *
 * three's CSM addon does the lights and the shader; its materials need a define and three uniforms. The game makes
 * materials in many places (tiles, buildings, props, community models), so every lit material drawn in the scene is
 * set up just before its first draw (drawhook.ts), keeping its own onBeforeCompile and cache key. Turning the
 * cascades off puts every material back as it was.
 */
const CASCADES = 3;
const FAR = 400;      // m: shadows end here (the single map: 120 m around the player)

type Lit = THREE.Material & { onBeforeCompile: THREE.Material['onBeforeCompile'] };
const isLit = (m: THREE.Material) => {
  const f = m as unknown as Record<string, boolean>;
  return !!(f.isMeshStandardMaterial || f.isMeshLambertMaterial || f.isMeshPhongMaterial || f.isMeshToonMaterial);
};
interface Saved { obc: THREE.Material['onBeforeCompile']; key?: () => string; defines?: Record<string, unknown> }

export class Cascades {
  readonly csm: CSM;
  private breaks: THREE.Vector2[] = [];
  private uniforms: { CSM_cascades: { value: THREE.Vector2[] }; cameraNear: { value: number }; shadowFar: { value: number } };
  private saved = new Map<THREE.Material, Saved>();
  private size: number;
  private unwatch: () => void;

  constructor(scene: THREE.Scene, private camera: THREE.PerspectiveCamera | THREE.OrthographicCamera, size: number) {
    this.size = size;
    this.csm = new CSM({ camera, parent: scene, cascades: CASCADES, maxFar: FAR, mode: 'custom', shadowMapSize: size,
      // the slices: 0-20 m (a few cm per texel), 20-100 m (the single map's sharpness), 100-400 m
      customSplitsCallback: (_n, _near, _far, breaks) => { breaks.push(20 / FAR, 100 / FAR, 1); },
      lightDirection: new THREE.Vector3(-0.5, -1, -0.3).normalize(), lightIntensity: 0, shadowBias: -0.0003,
      lightMargin: 300, lightNear: 1, lightFar: 3000 });
    this.csm.fade = true;
    this.uniforms = { CSM_cascades: { value: this.breaks }, cameraNear: { value: camera.near }, shadowFar: { value: Math.min(camera.far, FAR) } };
    this.syncBreaks();
    this.unwatch = onDraw(scene, (m) => this.setup(m));
  }

  /** the shadow map size (the tier's) */
  resize(size: number) {
    if (size === this.size) return;
    this.size = size;
    for (const l of this.csm.lights) { l.shadow.mapSize.setScalar(size); l.shadow.map?.dispose(); l.shadow.map = null; }
    this.refresh();
  }

  /**
   * Mark this frame's cascade to be drawn again (shadowsched.ts), or all of them. Each cascade's shadow only redraws
   * when marked; main.ts still asks the renderer for a shadow pass, which then draws just the marked ones.
   */
  refresh(frame?: number) {
    this.csm.lights.forEach((l, i) => {
      l.shadow.autoUpdate = false;
      if (frame === undefined || i === cascadeForFrame(frame)) l.shadow.needsUpdate = true;
    });
  }

  /** a material drawn in the scene for the first time: the cascades' define and uniforms, its own code kept */
  private setup(material: THREE.Material) {
    if (this.saved.has(material) || !isLit(material)) return;
    const m = material as Lit;
    const own = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey') ? m.customProgramCacheKey : undefined;
    const saved: Saved = { obc: m.onBeforeCompile, key: own, defines: m.defines ? { ...m.defines } : undefined };
    this.saved.set(m, saved);
    const baseKey = own ? () => own.call(m) : () => saved.obc.toString();
    const u = this.uniforms;
    m.defines = { ...(m.defines ?? {}), USE_CSM: 1, CSM_CASCADES: CASCADES, CSM_FADE: '' };
    m.onBeforeCompile = (shader, renderer) => { saved.obc.call(m, shader, renderer); Object.assign(shader.uniforms, u); };
    m.customProgramCacheKey = () => baseKey() + '|csm';
    m.needsUpdate = true;
  }

  private syncBreaks() {
    const b = this.csm.breaks;
    while (this.breaks.length < CASCADES) this.breaks.push(new THREE.Vector2());
    for (let i = 0; i < CASCADES; i++) this.breaks[i].set(b[i - 1] ?? 0, b[i]);
    this.uniforms.cameraNear.value = this.camera.near;
    this.uniforms.shadowFar.value = Math.min(this.camera.far, FAR);
  }

  /**
   * Every frame, before drawing: the sun as DayNight left it (colour, strength, whether it casts shadows: the
   * cascades take its place, the sun itself is hidden meanwhile), towards `lightDir` (from the ground to the sun).
   */
  update(sun: THREE.DirectionalLight, lightDir: THREE.Vector3, camera: THREE.PerspectiveCamera | THREE.OrthographicCamera) {
    if (camera !== this.camera) { this.camera = camera; this.csm.camera = camera; this.csm.updateFrustums(); this.syncBreaks(); }
    sun.visible = false;
    this.csm.lightDirection.copy(lightDir).negate().normalize();
    this.csm.lights.forEach((l) => {
      l.color.copy(sun.color);
      // the cascades always cast shadows, as far as the shaders know (each lights its own slice of the view): the sun's
      // shadows fade with their strength (DayNight), so no material is compiled again at dusk and dawn
      l.intensity = sun.intensity;
      l.castShadow = true;
      l.shadow.intensity = sun.shadow.intensity;
      const cam = l.shadow.camera;
      l.shadow.normalBias = ((cam.right - cam.left) / this.size) * 1.5;   // about a texel and a half of this cascade
    });
    this.csm.update();
  }

  /** back to the single shadow map: every material as it was, the sun visible again */
  dispose(sun: THREE.DirectionalLight) {
    this.unwatch();
    for (const [m, s] of this.saved) {
      m.onBeforeCompile = s.obc;
      if (s.key) m.customProgramCacheKey = s.key; else delete (m as Partial<THREE.Material>).customProgramCacheKey;
      m.defines = s.defines;
      m.needsUpdate = true;
    }
    this.saved.clear();
    this.csm.remove();
    this.csm.dispose();
    sun.visible = true;
  }
}
