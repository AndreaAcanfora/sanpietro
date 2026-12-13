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
