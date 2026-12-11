import * as THREE from 'three';

/**
 * Textures decoded off the main thread and uploaded to the GPU a few per frame.
 *
 * An <img> (THREE.TextureLoader) is decoded on the main thread and uploaded in full the first time it is drawn:
 * when the player moves fast (by car), the terrain tiles arriving together (photo, mask, night lights) made the
 * frame hitch. Here the browser decodes the file in the background (createImageBitmap) and the GPU upload is spread
 * over the frames (pumpUploads, called by the frame loop): a tile is shown once its textures are on the GPU.
 */

const canBitmap = typeof createImageBitmap === 'function' && typeof fetch === 'function';
const fallback = new THREE.TextureLoader();

/** load an image as a texture; data: true for masks and lookup images (no colour conversion of any kind) */
export async function loadTexture(url: string, data = false): Promise<THREE.Texture> {
  if (!canBitmap) return fallback.loadAsync(url);
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const bitmap = await createImageBitmap(await r.blob(), {
    imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: data ? 'none' : 'default',
  });
  const tex = new THREE.Texture(bitmap as unknown as HTMLImageElement);
  tex.flipY = false;                       // flipped while decoding, as TextureLoader's flipY would
  tex.needsUpdate = true;
  return tex;
}

interface Waiting { tex: THREE.Texture; done: () => void }
const queue: Waiting[] = [];

/** resolves once every texture is on the GPU (uploaded by pumpUploads, a few per frame) */
export function uploaded(textures: THREE.Texture[]): Promise<void> {
  return Promise.all(textures.map((tex) => new Promise<void>((done) => queue.push({ tex, done })))).then(() => undefined);
}

/** the frame loop's share: upload at most `n` waiting textures (each a few hundred KB) */
export function pumpUploads(renderer: THREE.WebGLRenderer, n = 2): void {
  for (let k = 0; k < n && queue.length; k++) {
    const w = queue.shift()!;
    try { renderer.initTexture(w.tex); } catch { /* not uploadable yet: the first draw uploads it */ }
    w.done();
  }
}

/** textures still waiting (tests, stats) */
export function pendingUploads(): number { return queue.length; }
