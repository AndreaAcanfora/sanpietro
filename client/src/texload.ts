import * as THREE from 'three';
import type { GameRenderer } from './backend';
import { worldUrl } from './version';
import { fetchBuffer } from './world';

/**
 * Textures decoded off the main thread and uploaded to the GPU a few per frame.
 *
 * An <img> (THREE.TextureLoader) is decoded on the main thread and uploaded in full the first time it is drawn:
 * when the player moves fast (by car), the terrain tiles arriving together (photo, mask, night lights) made the
 * frame hitch. Here the browser decodes the file in the background (createImageBitmap) and the GPU upload is spread
 * over the frames (pumpUploads, about 4 ms a frame): a tile is shown once its textures are on the GPU, or after 600 ms.
 */

const canBitmap = typeof createImageBitmap === 'function' && typeof fetch === 'function';
const fallback = new THREE.TextureLoader();

/** load an image as a texture; data: true for masks and lookup images (no colour conversion of any kind) */
export async function loadTexture(rawUrl: string, data = false): Promise<THREE.Texture> {
  const url = worldUrl(rawUrl);
  if (!canBitmap) return fallback.loadAsync(url);
  // fetchBuffer retries the empty body a deploy can answer with, instead of a decode error
  const bitmap = await createImageBitmap(new Blob([await fetchBuffer(url)]), {
    imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: data ? 'none' : 'default',
  });
  const tex = new THREE.Texture(bitmap as unknown as HTMLImageElement);
  tex.flipY = false;                       // flipped while decoding, as TextureLoader's flipY would
  tex.needsUpdate = true;
  return tex;
}

interface Waiting { tex: THREE.Texture; done: () => void }
const queue: Waiting[] = [];

const WAIT_MS = 600;       // a texture not uploaded by then is shown anyway (uploaded at its first draw, as before):
                          // frames can be rare (slow phones, a background tab, software rendering in the tests)

/** resolves once every texture is on the GPU (uploaded by pumpUploads), or after WAIT_MS */
export function uploaded(textures: THREE.Texture[]): Promise<void> {
  return Promise.all(textures.map((tex) => new Promise<void>((done) => {
    const w: Waiting = { tex, done: () => { clearTimeout(timer); done(); } };
    const timer = setTimeout(() => { const i = queue.indexOf(w); if (i >= 0) queue.splice(i, 1); done(); }, WAIT_MS);
    queue.push(w);
  }))).then(() => undefined);
}

/** the frame loop's share: upload waiting textures for about `budgetMs` (at least one) */
export function pumpUploads(renderer: GameRenderer, budgetMs = 4): void {
  const t0 = performance.now();
  while (queue.length && (performance.now() - t0 < budgetMs)) {
    const w = queue.shift()!;
    try { renderer.initTexture(w.tex); } catch { /* not uploadable yet: the first draw uploads it */ }
    w.done();
  }
}

/** textures still waiting (tests, stats) */
export function pendingUploads(): number { return queue.length; }
