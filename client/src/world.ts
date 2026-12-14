// World data produced by the pipeline (client/public/world).
// Coordinates: three.js metres, x = east, y = up, z = south, relative to world.origin (UTM 32N).

export interface TileInfo { x: number; y: number; min: number; max: number }
export interface World {
  crs: string;
  origin: [number, number];
  tile: number;
  n: number;
  far: { minx: number; miny: number; w: number; h: number; step: number };
  tiles: TileInfo[];
  attribution: string[];
}
export interface Place { name: string; x: number; z: number; y: number; kind?: string; /** looking this way on arrival */ yaw?: number }
export interface BuildingIndex { chunk: number; chunks: { x: number; y: number; tris: number }[] }

import { retryUrl, worldUrl } from './version';

export const BASE = './world/';
export { worldUrl };

export interface FetchRetryOptions {
  /** smallest body that can be the real file; anything shorter is a deploy-window stub */
  minBytes?: number;
  attempts?: number;
  fetchFn?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Fetch a published file and parse it, retrying the answers a deploy can give for a few seconds:
 * GitHub Pages was seen answering 200 with a 0-byte body for the manifest, lamps.bin, models.json
 * and even index.html while a new build went live (2026-12-13). An empty or truncated body, a
 * non-OK status and a parse failure are all retried with a cache-busting stamp; only the last
 * failure is thrown, so callers keep their usual fallback instead of a DataView RangeError or a
 * JSON syntax error from a file that was never really there.
 */
export async function fetchParsed<T>(url: string, parse: (buf: ArrayBuffer) => T,
  init: RequestInit = {}, o: FetchRetryOptions = {}): Promise<T> {
  const attempts = Math.max(1, o.attempts ?? 3);
  const fetchFn = o.fetchFn ?? fetch;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const r = await fetchFn(attempt ? retryUrl(url, attempt) : url, init);
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
      const buf = await r.arrayBuffer();
      if (buf.byteLength < Math.max(1, o.minBytes ?? 1)) {
        throw new Error(`${url}: ${buf.byteLength} bytes, expected at least ${Math.max(1, o.minBytes ?? 1)}`);
      }
      return parse(buf);
    } catch (e) {
      last = e;
      if (attempt + 1 < attempts) await sleep(attempt ? 750 : 250);
    }
  }
  throw last;
}

/** a published binary file, whole: see fetchParsed */
export function fetchBuffer(url: string, init: RequestInit = {}, o: FetchRetryOptions = {}): Promise<ArrayBuffer> {
  return fetchParsed(url, (buf) => buf, init, o);
}

/** a published JSON file, parsed: an empty deploy-window body is retried, not a syntax error */
export function fetchJSON<T>(url: string, init: RequestInit = {}, o: FetchRetryOptions = {}): Promise<T> {
  return fetchParsed(url, (buf) => JSON.parse(new TextDecoder().decode(buf)) as T, init, o);
}

/**
 * The record count heading a counted binary file (a little-endian u32, then that many records),
 * checked against the body that actually arrived: a truncated file is an error the caller can
 * retry or drop, never a RangeError from reading past the end.
 */
export function countedRecords(buf: ArrayBuffer, recordBytes: number, name: string): number {
  if (buf.byteLength < 4) throw new Error(`${name}: ${buf.byteLength} bytes, no record count`);
  const n = new DataView(buf).getUint32(0, true);
  const need = 4 + n * recordBytes;
  if (buf.byteLength < need) throw new Error(`${name}: ${buf.byteLength} bytes for ${n} records, expected ${need}`);
  return n;
}

export async function loadJSON<T>(name: string): Promise<T> {
  // no-cache: revalidate these small indexes instead of serving the previous deploy's copy
  // from the ten-minute browser cache (the big .bin/.glb data keeps the ordinary cache)
  return fetchJSON<T>(worldUrl(BASE + name), { cache: 'no-cache' });
}

export async function loadHeights(name: string): Promise<Float32Array> {
  // a short or odd body is retried inside fetchParsed: an empty grid would put NaN heights into
  // the terrain geometry (and a NaN bounding sphere in the console)
  return fetchParsed(worldUrl(BASE + name), (buf) => {
    if (buf.byteLength % 2) throw new Error(`${name}: odd byte count ${buf.byteLength}`);
    const cm = new Int16Array(buf);
    const out = new Float32Array(cm.length);
    for (let i = 0; i < cm.length; i++) out[i] = cm[i] / 100;
    return out;
  }, {}, { minBytes: 2 });
}

/** Bilinear sample of a row-major grid whose row 0 is the north edge. */
export function sampleGrid(h: Float32Array, w: number, rows: number, col: number, row: number): number {
  const c = Math.min(Math.max(col, 0), w - 1.0001);
  const r = Math.min(Math.max(row, 0), rows - 1.0001);
  const c0 = Math.floor(c), r0 = Math.floor(r);
  const fc = c - c0, fr = r - r0;
  const i = r0 * w + c0;
  const a = h[i], b = h[i + 1], d = h[i + w], e = h[i + w + 1];
  return (a * (1 - fc) + b * fc) * (1 - fr) + (d * (1 - fc) + e * fc) * fr;
}

/** UTM metres from local three.js coordinates. */
export function toUTM(world: World, x: number, z: number): [number, number] {
  return [world.origin[0] + x, world.origin[1] - z];
}
