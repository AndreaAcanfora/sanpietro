/**
 * What the ground under a wheel is, and how a tyre holds on it.
 *
 * The terrain mask of each tile (pipeline: masks/<tile>.png, 512 px for 250 m) says what the ground is: red asphalt,
 * green stone paving, blue the land cover (0 bare rock or town ground, 64 fields and meadows, 128 macchia, 191 pine
 * wood, 255 a dirt track). The shader draws the ground from it (terrain.ts); the car reads the same pixels here, so a
 * car that leaves the road for a field slides, slows and shakes there, as it looks.
 *
 * Pure: the grid is built from the mask's pixels (terrain.ts reads them from the decoded image) and tested in Node.
 */

export type SurfaceKind = 'asphalt' | 'paving' | 'ground' | 'grass' | 'scrub' | 'wood' | 'dirt';

export interface Surface {
  kind: SurfaceKind;
  /** grip as a share of dry asphalt's */
  grip: number;
  /** rolling resistance added to the tyres' own (a share of the load): soft ground holds the car back */
  roll: number;
  /** stiffness of the tyre's curve (lateralShare B): on loose ground the grip builds slowly and falls off gently,
   * so the car drifts instead of snapping */
  B: number;
  /** how rough it is: vertical bumps of the body (m at 10 m/s) */
  bump: number;
  /** loose: dust and gravel noise behind the wheels */
  loose: boolean;
}

export const SURFACES: readonly Surface[] = [
  { kind: 'asphalt', grip: 1, roll: 0, B: 18, bump: 0, loose: false },
  // Carloforte's streets of smooth stone slabs: a little less grip, a faint rumble
  { kind: 'paving', grip: 0.88, roll: 0.002, B: 17, bump: 0.004, loose: false },
  // bare rock, packed earth, the town's unpaved ground
  { kind: 'ground', grip: 0.8, roll: 0.008, B: 15, bump: 0.01, loose: true },
  { kind: 'grass', grip: 0.58, roll: 0.035, B: 9, bump: 0.016, loose: false },
  // macchia: low bushes over stones
  { kind: 'scrub', grip: 0.55, roll: 0.07, B: 9, bump: 0.03, loose: true },
  // pine needles on soft soil
  { kind: 'wood', grip: 0.6, roll: 0.04, B: 10, bump: 0.02, loose: true },
  // a dirt track: gravel and sand, drifting ground
  { kind: 'dirt', grip: 0.68, roll: 0.015, B: 11, bump: 0.012, loose: true },
];
export const ASPHALT = SURFACES[0];
const COVER: readonly number[] = [2, 3, 4, 5, 6];   // the land cover class (0..4) -> SURFACES index

/** the surface of one mask pixel (r asphalt, g paving, b cover), as an index into SURFACES */
export function classify(r: number, g: number, b: number): number {
  if (r >= 128) return 0;
  if (g >= 128) return 1;
  return COVER[Math.max(0, Math.min(4, Math.floor((b * 4) / 255 + 0.5)))];
}

/**
 * The surfaces of a tile from its mask's pixels (RGBA, w x h). flipped: the image was decoded upside down (row 0 is the
 * tile's south edge, as createImageBitmap with flipY gives it); otherwise row 0 is the north edge.
 * Out: one SURFACES index per pixel, row 0 north.
 */
export function surfaceGrid(rgba: ArrayLike<number>, w: number, h: number, flipped: boolean): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let r = 0; r < h; r++) {
    const src = (flipped ? h - 1 - r : r) * w * 4;
    for (let c = 0; c < w; c++) {
      const i = src + c * 4;
      out[r * w + c] = classify(rgba[i], rgba[i + 1], rgba[i + 2]);
    }
  }
  return out;
}

/** the surface at (u, v) of a tile's grid (u east 0..1 from the west edge, v south 0..1 from the north edge) */
export function sampleSurface(grid: Uint8Array, w: number, h: number, u: number, v: number): Surface {
  const c = Math.max(0, Math.min(w - 1, Math.floor(u * w))), r = Math.max(0, Math.min(h - 1, Math.floor(v * h)));
  return SURFACES[grid[r * w + c]] ?? ASPHALT;
}

/** the surface of a detailed area's paving by its pattern code (props.ts pavingMaterial: COLOR_0.a) */
export function patternSurface(k: number): number {
  if (k > 0.72) return 1;          // granite squares, porphyry setts, cubetti
  if (k > 0.6) return 6;           // gravel: as a dirt track
  if (k > 0.5) return 0;           // asphalt, concrete
  if (k > 0.43) return 1;          // basalt slabs
  if (k > 0.325) return 0;         // zebra stripes (on asphalt), the steel plate of the ferry ramp
  if (k > 0.28) return 3;          // grass
  return 1;                        // terrazzo, the old town's pavements and kerbs, sanpietrini, cobbles
}

const CELL = 1, BLOCK = 32;
/**
 * The ground laid by the detailed areas (their paving meshes, hero.ts) over the terrain: the terrain's mask does not
 * know it (the squares and the waterfront's porphyry read as bare ground there). Triangles drawn into 1 m cells, in
 * blocks of 32 m that exist only where there is paving, a few thousand a frame (pump) so loading an area never hitches.
 */
export class Patches {
  private blocks = new Map<number, Uint8Array>();
  private key(bx: number, bz: number) { return (bx + 32768) * 65536 + (bz + 32768); }

  private jobs: { pos: ArrayLike<number>; index: ArrayLike<number> | null; surfaceOf: (vertex: number) => number; t: number; n: number }[] = [];

  /** add triangles: world positions (x, y, z per vertex), an index (or none), each triangle's SURFACES index. Drawn
   * into the cells a little at a time by pump() (all the areas together are 200,000 triangles, 60 ms on a laptop) */
  add(pos: ArrayLike<number>, index: ArrayLike<number> | null, surfaceOf: (vertex: number) => number) {
    this.jobs.push({ pos, index, surfaceOf, t: 0, n: index ? index.length : pos.length / 3 });
  }
  /** triangles still to draw */
  get pending() { return this.jobs.reduce((a, j) => a + (j.n - j.t) / 3, 0); }
  /** draw waiting triangles for about ms milliseconds (the frame loop's share) */
  pump(ms = 1, now: () => number = () => performance.now()) {
    const t0 = now();
    while (this.jobs.length) {
      const j = this.jobs[0];
      const end = Math.min(j.n, j.t + 3 * 600);
      for (; j.t + 2 < end; j.t += 3) this.triangle(j.pos, j.index, j.surfaceOf, j.t);
      if (j.t + 2 >= j.n) this.jobs.shift();
      if (now() - t0 > ms) return;
    }
  }
  /** draw everything now (tests) */
  flush() { this.pump(Infinity); }

  private triangle(pos: ArrayLike<number>, index: ArrayLike<number> | null, surfaceOf: (vertex: number) => number, t: number) {
    const i0 = index ? index[t] : t, i1 = index ? index[t + 1] : t + 1, i2 = index ? index[t + 2] : t + 2;
    const ax = pos[i0 * 3], az = pos[i0 * 3 + 2], bx = pos[i1 * 3], bz = pos[i1 * 3 + 2], cx = pos[i2 * 3], cz = pos[i2 * 3 + 2];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) return;                  // on edge (a kerb's face): nothing to drive on from above
    const v = surfaceOf(i0) + 1;
    const x0 = Math.floor(Math.min(ax, bx, cx) / CELL), x1 = Math.floor(Math.max(ax, bx, cx) / CELL);
    const z0 = Math.floor(Math.min(az, bz, cz) / CELL), z1 = Math.floor(Math.max(az, bz, cz) / CELL);
    for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
      const px = (gx + 0.5) * CELL, pz = (gz + 0.5) * CELL;
      const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d;
      const l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d;
      if (l1 < 0 || l2 < 0 || l1 + l2 > 1) continue;
      const bkx = Math.floor(gx / BLOCK), bkz = Math.floor(gz / BLOCK), k = this.key(bkx, bkz);
      let b = this.blocks.get(k);
      if (!b) { b = new Uint8Array(BLOCK * BLOCK); this.blocks.set(k, b); }
      b[(gz - bkz * BLOCK) * BLOCK + (gx - bkx * BLOCK)] = v;
    }
  }

  /** the paving's surface at (x, z), or undefined where no detailed area laid any */
  at(x: number, z: number): Surface | undefined {
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    const bkx = Math.floor(gx / BLOCK), bkz = Math.floor(gz / BLOCK);
    const b = this.blocks.get(this.key(bkx, bkz));
    if (!b) return undefined;
    const v = b[(gz - bkz * BLOCK) * BLOCK + (gx - bkx * BLOCK)];
    return v ? SURFACES[v - 1] : undefined;
  }

  get size() { return this.blocks.size; }
}
/** the detailed areas' paving, filled by hero.ts as their ground meshes load, read by Terrain.surfaceAt */
export const patches = new Patches();
