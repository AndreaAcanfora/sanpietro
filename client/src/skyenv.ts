import * as THREE from 'three';
import type { Sky } from 'three/addons/objects/Sky.js';
import { onDraw } from './drawhook';

/**
 * Reflections of the sky (high quality tier): the sky is rendered into a small cube, prefiltered (PMREM), and given
 * as the environment map of the shiny materials only (glass, metal, polished stone: roughness up to 0.2 or metallic), so
 * windows and metal reflect the sky of the hour, blue at noon and orange at sunset. Not as the scene's environment:
 * lighting every matte wall and pavement with it washed the island out (tested), the hemisphere light does that.
 * Rebuilt when the sun has moved about half a degree, at most twice a second.
 */
const shiny = (m: THREE.Material): m is THREE.MeshStandardMaterial => {
  const s = m as THREE.MeshStandardMaterial;
  return !!s.isMeshStandardMaterial && !s.envMap && (s.metalness >= 0.5 || s.roughness <= 0.2);
};

export class SkyEnvironment {
  private pmrem: THREE.PMREMGenerator;
  private scene = new THREE.Scene();
  private rt?: THREE.WebGLRenderTarget;
  private last = new THREE.Vector3(0, -2, 0);
  private disc: { value: number };
  private at = -Infinity;
  private given = new Set<THREE.MeshStandardMaterial>();
  private seen = new WeakSet<THREE.Material>();
  private unwatch: () => void;

  constructor(renderer: THREE.WebGLRenderer, sky: Sky, target: THREE.Scene) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.disc = sky.material.uniforms.showSunDisc;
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
      m.needsUpdate = true;
      this.given.add(m);
    });
  }

  /** the sun's direction now: rebuild when it moved more than about half a degree */
  update(sunDir: THREE.Vector3, now = performance.now()) {
    if (this.rt && (sunDir.angleTo(this.last) < 0.009 || now - this.at < 500)) return;
    this.last.copy(sunDir);
    this.at = now;
    // without the sun's disc: the sun's light is the directional light's, and the disc would swamp the rest
    const disc = this.disc.value;
    this.disc.value = 0;
    const rt = this.pmrem.fromScene(this.scene, 0, 0.1, 100);
    this.disc.value = disc;
    const first = !this.rt;
    this.rt?.dispose();
    this.rt = rt;
    for (const m of this.given) m.envMap = rt.texture;
    if (first) this.seen = new WeakSet();          // materials seen before the first cube: look at them again
  }

  dispose() {
    this.unwatch();
    for (const m of this.given) { m.envMap = null; m.needsUpdate = true; }
    this.given.clear();
    this.rt?.dispose(); this.rt = undefined;
    this.pmrem.dispose();
  }
}
