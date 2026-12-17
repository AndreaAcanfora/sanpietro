// Issue #194: one game scene, two renderers. The default path is the existing WebGLRenderer with
// GLSL-patched materials. With ?webgpu, main.ts lazy-imports webgpu.ts before building anything;
// that chunk registers TSL/node factories here and the same scene, gameplay and streaming code run
// on WebGPURenderer. Keeping the registry in this tiny module means the normal bundle contains no
// three/webgpu or three/tsl code at all (only these hooks), while material modules can ask for
// their node equivalent without importing the lazy chunk themselves.
import type * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import type { GpuTimer } from './gputime';

export type GameRenderer = THREE.WebGLRenderer | WebGPURenderer;
export type BackendMode = 'webgl' | 'webgpu' | 'webgl2-node';

/** Factories supplied by the lazy webgpu chunk. Arguments stay feature-shaped at each call site;
 *  the registry only avoids a static import cycle/bundle leak, it is not a second material system. */
export interface WebgpuHooks {
  createRenderer(canvas: HTMLCanvasElement, params: URLSearchParams): Promise<GameRenderer | undefined>;
  createSky(): THREE.Mesh;
  createPost?(renderer: GameRenderer, scene: THREE.Scene, camera: THREE.Camera): PostLike;
  createCascades?(scene: THREE.Scene, camera: THREE.PerspectiveCamera, size: number): CascadesLike;
  createSkyEnvironment?(renderer: GameRenderer, sky: THREE.Mesh, scene: THREE.Scene): SkyEnvironmentLike;
  material?(name: string, args: Record<string, unknown>): THREE.Material | undefined;
  warmup?(renderer: GameRenderer, scene: THREE.Scene): void;
  /** editor inventory fallback thumbnail on the game renderer (no second WebGL context) */
  renderThumb?(scene: THREE.Scene, camera: THREE.Camera, size: number): Promise<string>;
  /** the GPU time of each frame, from the renderer's timestamps (gputime.ts); undefined without the feature */
  createGpuTimer?(renderer: GameRenderer): GpuTimer | undefined;
  /** the adapter's name for quality detection (quality.ts detectTier), '' when masked or unknown */
  gpuName?: string;
}

export interface PostLike {
  draw(camera: THREE.Camera, night: number): void;
  resize(): void;
  dispose(): void;
}
export interface CascadesLike {
  update(sun: THREE.DirectionalLight, dir: THREE.Vector3, camera: THREE.Camera): void;
  /** draw this frame's cascade again (shadowsched.ts), or every cascade without a frame (new maps, a new size) */
  refresh(frame?: number): void;
  resize(size: number): void;
  dispose(sun: THREE.DirectionalLight): void;
}
export interface SkyEnvironmentLike {
  update(sunDir: THREE.Vector3): void;
  dispose(): void;
}

let mode: BackendMode = 'webgl';
let hooks: WebgpuHooks | undefined;

export function setWebgpuHooks(next: WebgpuHooks, nextMode: BackendMode): void {
  hooks = next;
  mode = nextMode;
}
export function backendMode(): BackendMode { return mode; }
export function isNodeBackend(): boolean { return mode !== 'webgl'; }
export function webgpuHooks(): WebgpuHooks | undefined { return hooks; }

/** A TSL equivalent for a custom material family, when the lazy chunk provides one. Returning
 *  undefined is explicit in callers: they either keep a stock material (geometry still present)
 *  or, for ShaderMaterial families, a node/stock replacement defined next to the GLSL version. */
export function nodeMaterial(name: string, args: Record<string, unknown> = {}): THREE.Material | undefined {
  return hooks?.material?.(name, args);
}
