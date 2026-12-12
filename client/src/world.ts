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

import { worldUrl } from './version';

export const BASE = './world/';
export { worldUrl };

export async function loadJSON<T>(name: string): Promise<T> {
  // no-cache: revalidate these small indexes instead of serving the previous deploy's copy
  // from the ten-minute browser cache (the big .bin/.glb data keeps the ordinary cache)
  const r = await fetch(worldUrl(BASE + name), { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

export async function loadHeights(name: string): Promise<Float32Array> {
  const r = await fetch(worldUrl(BASE + name));
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  const cm = new Int16Array(await r.arrayBuffer());
  const out = new Float32Array(cm.length);
  for (let i = 0; i < cm.length; i++) out[i] = cm[i] / 100;
  return out;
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
