import type * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { retryUrl, worldUrl } from './version';

/**
 * A GLTFLoader that also reads the compressed files of the published game: meshopt geometry
 * (EXT_meshopt_compression) and KTX2 textures (KHR_texture_basisu, BasisU ETC1S). The community models and the asset
 * library are compressed at build time (scripts/compress_glb.mjs); the files in the repository and on the dev server
 * are not. Every loader of the game comes from here.
 *
 * KTX2 textures are transcoded in workers to the format the GPU reads compressed (BC, ETC2 or ASTC), which needs the
 * renderer: main.ts calls useRenderer as soon as it has one, and the loaders made before then get it too. The
 * transcoder (three's basis_transcoder.js/.wasm) is found by KTX2Loader itself, so Vite publishes it with the game.
 */
const loaders: GLTFLoader[] = [];
let ktx2: KTX2Loader | undefined;

export function gltfLoader(): GLTFLoader {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.manager.setURLModifier((url) => worldUrl(url));
  // A model fetched while a deploy goes live can come back as an empty or truncated body and
  // fail to parse; retry it twice with a cache-busting stamp before giving up (the callers'
  // fallbacks then run as before). A genuinely missing file (a _lo copy that was never made)
  // just takes the two short retries to reach the same fallback.
  const load = loader.loadAsync.bind(loader);
  loader.loadAsync = async (url, onProgress) => {
    let last: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { return await load(attempt ? retryUrl(url, attempt) : url, onProgress); }
      catch (e) {
        last = e;
        if (attempt < 2) await new Promise((r) => setTimeout(r, attempt ? 750 : 250));
      }
    }
    throw last;
  };
  if (ktx2) loader.setKTX2Loader(ktx2);
  else loaders.push(loader);
  return loader;
}

/** a KTX2 picture on its own (world/far.ktx2, written at build): after useRenderer */
export function loadKtx2(url: string): Promise<THREE.CompressedTexture> {
  if (!ktx2) return Promise.reject(new Error('KTX2 before the renderer'));
  return ktx2.loadAsync(worldUrl(url));
}

/** the renderer the KTX2 textures are for: once, before the first compressed model is read */
export function useRenderer(renderer: THREE.WebGLRenderer | import('three/webgpu').WebGPURenderer): void {
  if (ktx2) return;
  ktx2 = new KTX2Loader().detectSupport(renderer);
  for (const l of loaders.splice(0)) l.setKTX2Loader(ktx2);
}
