import * as THREE from 'three';
import type { Sky } from 'three/addons/objects/Sky.js';

/**
 * Light from the sky itself (image-based lighting, high quality tier): the sky is rendered into a small cube and
 * prefiltered (PMREM) as the scene's environment, so surfaces facing the sky take its colour, warmer towards the
 * sun and orange at sunset, and shiny ones (paint, glass, polished stone) reflect it. Rebuilt when the sun has
 * moved a little; the hemisphere light keeps the ground's bounce, turned down so the total stays the same.
 */
export class SkyEnvironment {
  private pmrem: THREE.PMREMGenerator;
  private scene = new THREE.Scene();
  private rt?: THREE.WebGLRenderTarget;
  private last = new THREE.Vector3(0, -2, 0);
  private disc: { value: number };
  private at = -Infinity;
  /** how much of the hemisphere light's sky colour the environment replaces */
  static HEMI = 0.75;
  /** the environment's strength (scene.environmentIntensity) */
  static STRENGTH = 0.15;

  constructor(renderer: THREE.WebGLRenderer, sky: Sky) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.disc = sky.material.uniforms.showSunDisc;
    const dome = new THREE.Mesh(sky.geometry, sky.material);
    dome.scale.setScalar(50);
    this.scene.add(dome);
  }

  /** the sun's direction now: rebuild when it moved more than about half a degree (at most twice a second, when
   * the time of day is eased to a new hour) */
  update(sunDir: THREE.Vector3, target: THREE.Scene, now = performance.now()) {
    if (this.rt && (sunDir.angleTo(this.last) < 0.009 || now - this.at < 500)) return;
    this.last.copy(sunDir);
    this.at = now;
    // without the sun's disc: the sun's light is the directional light's, and the disc would swamp the rest
    const disc = this.disc.value;
    this.disc.value = 0;
    const rt = this.pmrem.fromScene(this.scene, 0, 0.1, 100);
    this.disc.value = disc;
    this.rt?.dispose();
    this.rt = rt;
    target.environment = rt.texture;
    target.environmentIntensity = SkyEnvironment.STRENGTH;
  }

  dispose(target: THREE.Scene) {
    if (target.environment === this.rt?.texture) target.environment = null;
    this.rt?.dispose(); this.rt = undefined;
    this.pmrem.dispose();
  }
}
