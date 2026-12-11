import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

/**
 * Post-processing for the high quality tier (quality.ts): the scene drawn into a multisampled half-float target,
 * ambient occlusion (GTAO: corners, the foot of walls, under balconies and benches a little darker; from the depth
 * the scene left, normals rebuilt from it, so the scene is not drawn a second time), bloom on what is brighter than the lit world (lamps, windows and the lighthouse at night, the sun on the sea and
 * on car paint by day), then tone mapping (OutputPass, the renderer's exposure as DayNight sets it) and a colour
 * grade: a touch more contrast and colour, warm by day and blue at night, darker corners.
 */
const GRADE = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    contrast: { value: 1.06 },
    saturation: { value: 1.1 },
    gain: { value: new THREE.Vector3(1.02, 1.0, 0.97) },
    lift: { value: new THREE.Vector3(0.0, 0.0, 0.01) },
    vignette: { value: 0.28 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float contrast, saturation, vignette;
    uniform vec3 gain, lift;
    varying vec2 vUv;
    void main() {
      vec4 t = texture2D(tDiffuse, vUv);
      vec3 c = (t.rgb - 0.5) * contrast + 0.5;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, saturation);
      c = c * gain + lift * (1.0 - c);
      vec2 d = vUv - 0.5;
      c *= 1.0 - vignette * dot(d, d) * 1.6;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), t.a);
    }`,
};

const DAY_GAIN = new THREE.Vector3(1.02, 1.0, 0.97), NIGHT_GAIN = new THREE.Vector3(0.96, 0.99, 1.05);
const DAY_LIFT = new THREE.Vector3(0.0, 0.0, 0.01), NIGHT_LIFT = new THREE.Vector3(0.0, 0.005, 0.02);

export class Post {
  readonly composer: EffectComposer;
  private render: RenderPass;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;
  private ao: GTAOPass;
  /** bloom by day and at night: how strong, and the brightness (linear, before tone mapping) it starts at */
  tune = { day: { strength: 0.25, threshold: 10 }, night: { strength: 0.8, threshold: 0.35 } };

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    target.depthTexture = new THREE.DepthTexture(size.x, size.y, THREE.FloatType);
    this.composer = new EffectComposer(renderer, target);
    this.composer.renderTarget2.depthTexture = new THREE.DepthTexture(size.x, size.y, THREE.FloatType);
    this.render = new RenderPass(scene, camera);
    this.ao = new GTAOPass(scene, camera, size.x, size.y, { depthTexture: target.depthTexture });
    // metres: a few around each point, so doorways, the foot of walls and the underside of cars darken
    this.ao.updateGtaoMaterial({ radius: 4, distanceExponent: 2, thickness: 6, scale: 2, samples: 12 });
    this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    this.ao.blendIntensity = 0.9;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), this.tune.day.strength, 0.5, this.tune.day.threshold);
    this.grade = new ShaderPass(GRADE);
    this.composer.addPass(this.render);
    this.composer.addPass(this.ao);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.addPass(this.grade);
    this.resize();
  }

  /** follow the canvas and the pixel ratio (dynamic resolution, perf.ts) */
  resize() {
    const r = this.renderer, size = r.getSize(new THREE.Vector2());
    this.composer.setPixelRatio(r.getPixelRatio());
    this.composer.setSize(size.x, size.y);
  }

  /** draw the frame; night 0 day .. 1 night */
  draw(camera: THREE.Camera, night: number) {
    this.render.camera = camera;
    // the scene is drawn into whichever target the composer reads this frame: the AO takes that one's depth
    const depth = this.composer.readBuffer.depthTexture;
    if (depth && this.ao.depthTexture !== depth) this.ao.setGBuffer(depth);
    (this.ao as unknown as { camera: THREE.Camera }).camera = camera;
    const u = this.grade.uniforms;
    (u.gain.value as THREE.Vector3).lerpVectors(DAY_GAIN, NIGHT_GAIN, night);
    (u.lift.value as THREE.Vector3).lerpVectors(DAY_LIFT, NIGHT_LIFT, night);
    u.saturation.value = 1.1 - 0.12 * night;
    const { day, night: dark } = this.tune;
    this.bloom.strength = day.strength + (dark.strength - day.strength) * night;
    this.bloom.threshold = day.threshold + (dark.threshold - day.threshold) * night;
    this.composer.render();
  }

  dispose() {
    this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose();
    this.bloom.dispose(); this.ao.dispose(); this.composer.dispose();
  }
}
