// RenderPipeline post chain for ?webgpu (issue #194): the node equivalent of post.ts, in the same
// order and with the same numbers. The scene is drawn once into a multisampled half-float target
// (PassNode; its depth texture feeds GTAO, normals rebuilt from depth exactly as the WebGL GTAOPass
// does, so no second scene draw and no MRT normal target for transparent water/sky to overwrite),
// the AO is blended over the colour, bloom is added on the AO'd colour, then tone mapping and the
// sRGB conversion (renderOutput, the OutputPass equivalent, exposure read live from the renderer as
// DayNight sets it), and only then the colour grade, in display space, as the GLSL grade runs after
// OutputPass. RenderPipeline's own output transform is off so the grade is not tone mapped twice.
import * as THREE from 'three';
import { RenderPipeline } from 'three/webgpu';
import { clamp, dot, float, mix, pass, renderOutput, screenUV, uniform, vec3, vec4 } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { GameRenderer, PostLike } from './backend';

type N = any;   // TSL node graphs, as in webgpu-materials.ts

const DAY_GAIN = new THREE.Vector3(1.02, 1.0, 0.97), NIGHT_GAIN = new THREE.Vector3(0.96, 0.99, 1.05);
const DAY_LIFT = new THREE.Vector3(0.0, 0.0, 0.01), NIGHT_LIFT = new THREE.Vector3(0.0, 0.005, 0.02);

class NodePost implements PostLike {
  private pipeline: RenderPipeline;
  private scenePass: N;
  private aoNode: N;
  private bloomNode: N;
  private camera: THREE.Camera;
  private gain = uniform(new THREE.Vector3().copy(DAY_GAIN));
  private lift = uniform(new THREE.Vector3().copy(DAY_LIFT));
  private saturation = uniform(1.1);
  /** bloom by day and at night, as post.ts: strength, and the linear brightness it starts at */
  private tune = { day: { strength: 0.25, threshold: 10 }, night: { strength: 0.8, threshold: 0.35 } };

  constructor(renderer: GameRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    this.camera = camera;
    this.pipeline = new RenderPipeline(renderer as N);
    this.pipeline.outputColorTransform = false;   // renderOutput + grade below do it, in that order
    // samples: 4 as the WebGL composer's target; the depth texture is FloatType under reversed
    // depth (PassNode.setup), which GTAO's background test and view-position rebuild rely on
    this.scenePass = pass(scene, camera, { samples: 4 });
    this.build(camera);
  }

  /** (re)build the effect graph for a camera: GTAONode binds the camera's matrices and near/far at
   *  construction, so the orthographic ?top camera (or back) needs a fresh node, not a swapped
   *  reference. The scene pass itself just takes the new camera. */
  private build(camera: THREE.Camera) {
    this.aoNode?.dispose();
    this.bloomNode?.dispose();
    this.scenePass.camera = camera;
    const color = this.scenePass.getTextureNode('output');
    const depth = this.scenePass.getTextureNode('depth');
    // metres, as post.ts: radius 4, thickness 6, scale 2, 12 samples, blended at 0.9. The node
    // GTAO has no poisson denoise pass; its noise texture dithers the slices instead. It runs at
    // half resolution, unlike the WebGL pass: AO is a soft, low-frequency darkening, the composite
    // upsamples it smoothly (which also hides the missing denoise), and at the high tier's pixel
    // ratio on a retina screen full resolution is four times the fragments for no visible gain.
    this.aoNode = ao(depth, null as N, camera);
    this.aoNode.resolutionScale = 0.5;
    this.aoNode.radius.value = 4;
    this.aoNode.thickness.value = 6;
    this.aoNode.scale.value = 2;
    this.aoNode.samples.value = 12;
    const aoTex = this.aoNode.getTextureNode();
    const occluded = vec4(color.rgb.mul(mix(1.0, aoTex.sample(screenUV).r, 0.9)), color.a);
    this.bloomNode = bloom(occluded as N, this.tune.day.strength, 0.5, this.tune.day.threshold);
    const lit = occluded.add(this.bloomNode);
    // tone mapping + sRGB first (exposure live from the renderer), grade after, as in post.ts
    const display = renderOutput(lit as N);
    const d = screenUV.sub(0.5);
    let c: N = display.rgb.sub(0.5).mul(1.06).add(0.5);                       // contrast
    const l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = (mix as N)(vec3(l, l, l), c, this.saturation);
    c = c.mul(this.gain).add(this.lift.mul(c.oneMinus()));
    c = c.mul(float(1).sub(dot(d, d).mul(0.28 * 1.6)));                       // vignette
    this.pipeline.outputNode = vec4((clamp as N)(c, 0.0, 1.0), display.a) as N;
    this.pipeline.needsUpdate = true;
  }

  /** PassNode, GTAO and bloom all size themselves from the drawing buffer every frame, so a canvas
   *  resize and the dynamic resolution (pixel ratio) need nothing here; the hook stays for parity
   *  with Post.resize and so main.ts need not know which backend is drawing. */
  resize() {}

  /** draw the frame; night 0 day .. 1 night. The viewmodel is drawn by gunplay afterwards, over
   *  the canvas with autoClear off and the depth cleared, exactly as over the WebGL composer. */
  draw(camera: THREE.Camera, night: number) {
    if (camera !== this.camera) { this.camera = camera; this.build(camera); }
    (this.gain.value as THREE.Vector3).lerpVectors(DAY_GAIN, NIGHT_GAIN, night);
    (this.lift.value as THREE.Vector3).lerpVectors(DAY_LIFT, NIGHT_LIFT, night);
    this.saturation.value = 1.1 - 0.12 * night;
    const { day, night: dark } = this.tune;
    this.bloomNode.strength.value = day.strength + (dark.strength - day.strength) * night;
    this.bloomNode.threshold.value = day.threshold + (dark.threshold - day.threshold) * night;
    this.pipeline.render();
  }

  dispose() {
    this.aoNode?.dispose();
    this.bloomNode?.dispose();
    this.scenePass.dispose();
    this.pipeline.dispose();
  }
}

export function createNodePost(renderer: GameRenderer, scene: THREE.Scene, camera: THREE.Camera): PostLike {
  return new NodePost(renderer, scene, camera);
}
