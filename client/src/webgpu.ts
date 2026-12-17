// Issue #194: the lazy ?webgpu chunk. It registers the WebGPURenderer, SkyMesh and the TSL
// material/post/shadow factories in backend.ts, then main.ts builds the complete normal game on
// top of them. There is no separate stock scene any more: roads, water, trees, lamps, vehicles,
// props, NPCs, sky and day/night all come from the same scene graph as WebGL.
//
// Fallback is explicit, never silent: without WebGPU (or if init fails) the page says so and links
// back to the normal game. ?webgpu=gl forces the WebGL 2 backend of WebGPURenderer, which is how
// the TSL materials run on devices without WebGPU; it is measured separately, on purpose.
import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { setWebgpuHooks, type GameRenderer } from './backend';
import { ResolvingGpuTimer } from './gputime';
import { nodeMaterialFactory } from './webgpu-materials';
import { createNodePost } from './webgpu-post';
import { createNodeCascades, createNodeSkyEnvironment } from './webgpu-sky';

export function webgpuMode(params: URLSearchParams, hasGpu: boolean, hasAdapter: boolean):
  'webgpu' | 'webgl2' | 'unavailable' {
  if (params.get('webgpu') === 'gl') return 'webgl2';
  return hasGpu && hasAdapter ? 'webgpu' : 'unavailable';
}

/** The adapter's name for quality detection (quality.ts), from GPUAdapter.info. Browsers mask it
 *  to vendor/architecture at most (often all empty): what is there is joined, and '' is the honest
 *  masked fallback detectTier already treats as integrated graphics. */
export function adapterGpuName(info: { vendor?: string; architecture?: string; device?: string; description?: string } | undefined | null): string {
  if (!info) return '';
  return [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' ');
}

function unavailable(why: string): undefined {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;background:#0a1928;color:#e8eef4;'
    + 'font:16px/1.5 system-ui,sans-serif;text-align:center;padding:24px;z-index:9999';
  const back = new URL(location.href);
  back.searchParams.delete('webgpu');
  box.innerHTML = `<div><p>WebGPU non disponibile su questo browser/dispositivo (${why}).</p>`
    + `<p><a style="color:#8ecbff" href="${back.href}">Apri il gioco normale (WebGL)</a></p></div>`;
  for (const el of [...document.body.children]) el.remove();
  document.body.appendChild(box);
  console.warn(`[webgpu] unavailable: ${why}`);
  return undefined;
}

/** SkyMesh with the uniform shape DayNight/skyenv/zombie mood already drive on the GLSL Sky:
 *  sky.material.uniforms.<name>.value. The node uniforms themselves are the storage, so writes
 *  through the adapter land in the TSL graph with no per-frame copying. */
export function createNodeSky(): THREE.Mesh {
  const sky = new SkyMesh() as unknown as THREE.Mesh & Record<string, { value: unknown }>;
  const uniforms: Record<string, { value: unknown }> = {};
  for (const name of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG', 'sunPosition', 'showSunDisc']) {
    uniforms[name] = sky[name] as { value: unknown };
  }
  (sky.material as unknown as { uniforms: typeof uniforms }).uniforms = uniforms;
  // SkyMesh clouds are an extra the GLSL Sky does not have; parity first, clouds can be a choice.
  (sky as unknown as { cloudCoverage: { value: number } }).cloudCoverage.value = 0;
  return sky;
}

async function createRenderer(canvas: HTMLCanvasElement, params: URLSearchParams): Promise<GameRenderer | undefined> {
  const forceGl = params.get('webgpu') === 'gl';
  const hasGpu = 'gpu' in navigator;
  // the same preference the renderer asks for, so the info below describes the adapter it will get
  const adapter = hasGpu && !forceGl
    ? await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null) : null;
  if (webgpuMode(params, hasGpu, !!adapter) === 'unavailable') {
    return unavailable(hasGpu ? 'nessun adapter' : 'navigator.gpu assente');
  }
  const gpu = adapterGpuName(adapter?.info);
  const renderer = new THREE.WebGPURenderer({
    canvas, antialias: true, alpha: false, forceWebGL: forceGl, powerPreference: 'high-performance',
    reversedDepthBuffer: !params.has('logdepth'),
    logarithmicDepthBuffer: params.has('logdepth'),
    // GPU time per frame for the dynamic resolution (gputime.ts, perf.ts), on the WebGL 2 backend only
    // (?webgpu=gl, or no WebGPU adapter): EXT_disjoint_timer_query_webgl2 times the frame. On the WebGPU
    // backend three sums the timestamps of each pass, and on Apple GPUs those spans overlap (every pass of
    // a frame reports about the whole frame): 200 ms a frame at 25 fps. There the scale keeps following
    // the frame time.
    trackTimestamp: !params.has('nogputime') && (forceGl || !adapter),
  });
  try {
    await renderer.init();
  } catch (e) {
    return unavailable(e instanceof Error ? e.message : String(e));
  }
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2-node';
  // a lost device (driver reset, GPU hang, tab eviction) cannot be recovered in place: say so and
  // offer the normal game instead of leaving a frozen frame. 'destroyed' is our own teardown.
  const device = (renderer.backend as { device?: GPUDevice }).device;
  device?.lost.then((info) => {
    if (info.reason === 'destroyed') return;
    console.error(`[webgpu] device lost: ${info.reason} ${info.message}`);
    unavailable(`dispositivo grafico perso (${info.reason}); ricarica la pagina`);
  }).catch(() => undefined);
  setWebgpuHooks({
    createRenderer,
    createSky: createNodeSky,
    createPost: createNodePost,
    createCascades: createNodeCascades,
    createSkyEnvironment: createNodeSkyEnvironment,
    material: nodeMaterialFactory,
    createGpuTimer: (r) => {
      const node = r as THREE.WebGPURenderer;
      const b = node.backend as { trackTimestamp?: boolean; isWebGLBackend?: boolean };
      return b.trackTimestamp && b.isWebGLBackend
        ? new ResolvingGpuTimer(() => node.resolveTimestampsAsync('render')) : undefined;
    },
    renderThumb: async (scene, camera, size) => {
      const rt = new THREE.RenderTarget(size, size, { samples: 4 });
      rt.texture.colorSpace = THREE.SRGBColorSpace;
      const prevTarget = renderer.getRenderTarget();
      const prevClear = renderer.getClearColor(new THREE.Color());
      const prevAlpha = renderer.getClearAlpha();
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 0);
      renderer.render(scene as never, camera as never);
      const px = await renderer.readRenderTargetPixelsAsync(rt, 0, 0, size, size);
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(prevClear, prevAlpha);
      rt.dispose();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d')!;
      const img = ctx.createImageData(size, size);
      const row = size * 4;
      for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * row, (size - y) * row), y * row);
      ctx.putImageData(img, 0, 0);
      return canvas.toDataURL('image/png');
    },
    gpuName: gpu,
  }, backend);
  (window as unknown as { __webgpu: unknown }).__webgpu = { backend, renderer, gpu };
  console.log(`[webgpu] ${backend} renderer ready (${gpu || 'adapter masked'}); building the complete game scene`);
  return renderer as unknown as GameRenderer;
}

/** Called by main.ts before anything is built when ?webgpu is present. Returns the renderer to
 *  build the game on, or undefined after showing the explicit fallback page. */
export async function startWebgpu(canvas: HTMLCanvasElement, params: URLSearchParams): Promise<GameRenderer | undefined> {
  return createRenderer(canvas, params);
}
