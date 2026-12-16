/**
 * Terrain painting (issue #337): the shared data of the editor's ground
 * brush and the deterministic rasteriser every client runs on it.
 *
 * A stroke is one brush drag: a material, a radius, a strength and the
 * polyline of ground points it passed over. Strokes travel as editor
 * operations (edits.ts), so the server's operation log is their storage,
 * their broadcast and their backup (admin revert/compact work on them
 * like on moved chairs), and a late joiner folds the same list in the
 * same order. Nobody stores pixels: every client rasterises the strokes
 * into the same sparse grid of 64 m chunks, so what one player paints is
 * exactly what the others stand on, rocks included.
 *
 * A chunk cell (0.5 m) holds five material weights (sand, grass, earth,
 * stones, rock) and a rock height. Painting a material raises its weight
 * towards 1 and pushes the others down, so the newest material wins and
 * the edge of a stroke is a blend, never a hard cut. The eraser lowers
 * every weight (and the rock) back towards the original ground. Rock
 * also raises the height a little with every pass, capped, and that
 * height is part of the ground (terrain.ts heightAt), so a painted
 * outcrop is walked on, climbed where the slope allows and hit by cars
 * exactly as it looks.
 */

export const PAINT_MATERIALS = ['sand', 'grass', 'earth', 'stones', 'rock', 'erase'] as const;
export type PaintMaterial = typeof PAINT_MATERIALS[number];
/** weight slots in a cell, in PAINT_MATERIALS order without the eraser */
export const PAINT_SLOTS = 5;

export interface Stroke {
  id: string;
  mat: PaintMaterial;
  /** brush radius, metres */
  r: number;
  /** strength 0..1: how far one pass pushes the weights (and the rock up) */
  f: number;
  /** stones only: stone size 0..1 and density 0..1, baked into the stroke */
  size?: number;
  dens?: number;
  /** ground points the brush centre passed over, [x, z, x, z, ...] metres */
  pts: number[];
}

export const CHUNK = 64;              // metres a side
export const CELL = 0.5;              // metres per raster cell
export const CELLS = CHUNK / CELL;    // 128
export const ROCK_MAX = 3.2;          // metres a painted outcrop can rise
export const MAX_STROKES = 4000;      // server cap: the log stays a sane size
export const MAX_POINTS = 240;        // per stroke; the brush simplifies as it goes

const ID = /^paint:[\w-]{1,40}$/;
const fin = (v: unknown, lim: number) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim;

/** null if the stroke is well formed, else the reason (the server refuses it) */
export function invalidStroke(s: unknown): string | null {
  const q = s as Stroke;
  if (!q || typeof q !== 'object') return 'bad stroke';
  if (!ID.test(q.id ?? '')) return 'bad stroke id';
  if (!PAINT_MATERIALS.includes(q.mat)) return 'bad material';
  if (!fin(q.r, 40) || q.r < 0.5) return 'bad radius';
  if (!fin(q.f, 1) || q.f <= 0) return 'bad strength';
  if (q.size !== undefined && (!fin(q.size, 1) || q.size < 0)) return 'bad size';
  if (q.dens !== undefined && (!fin(q.dens, 1) || q.dens < 0)) return 'bad density';
  if (!Array.isArray(q.pts) || q.pts.length < 2 || q.pts.length > MAX_POINTS * 2 || q.pts.length % 2) return 'bad points';
  for (const v of q.pts) if (!fin(v, 30000)) return 'bad points';
  return null;
}

/** the stroke with its numbers rounded the way every client stores them */
export function cleanStroke(s: Stroke): Stroke {
  const out: Stroke = {
    id: s.id, mat: s.mat,
    r: +s.r.toFixed(2), f: +s.f.toFixed(3),
    pts: s.pts.map((v) => +v.toFixed(2)),
  };
  if (s.size !== undefined) out.size = +s.size.toFixed(3);
  if (s.dens !== undefined) out.dens = +s.dens.toFixed(3);
  return out;
}

/** soft brush falloff: 1 at the centre, 0 at the rim, flat derivative at both */
export function falloff(d: number, r: number): number {
  if (d >= r) return 0;
  const t = 1 - (d / r) ** 2;
  return t * t;
}

export interface PaintChunk {
  cx: number; cz: number;
  /** CELLS*CELLS*(PAINT_SLOTS+1): five weights then the rock height in metres */
  data: Float32Array;
  /** stones parameters of the newest stones stroke touching each cell pair
   * (size, density), so scattered stones keep the size they were painted with */
  stone: Float32Array;
  /** bumped on every change: the renderer rebuilds what moved */
  rev: number;
}

const key = (cx: number, cz: number) => `${cx},${cz}`;

/**
 * The rasterised painting: sparse chunks, built by folding strokes in
 * order. Pure data, no Three.js: the renderer (terrainpaint.ts) drapes
 * a mesh over each chunk and terrain.ts asks heightAt() for the rock.
 */
export class PaintField {
  chunks = new Map<string, PaintChunk>();
  /** strokes folded in, in order (for undo by id and re-folding) */
  strokes: Stroke[] = [];

  private chunk(cx: number, cz: number, make: boolean): PaintChunk | undefined {
    const k = key(cx, cz);
    let c = this.chunks.get(k);
    if (!c && make) {
      c = { cx, cz, data: new Float32Array(CELLS * CELLS * (PAINT_SLOTS + 1)),
        stone: new Float32Array(CELLS * CELLS * 2), rev: 0 };
      this.chunks.set(k, c);
    }
    return c;
  }

  /** start again from a stroke list (server state, undo of an old stroke) */
  setStrokes(strokes: Stroke[]): void {
    this.chunks.clear();
    this.strokes = [];
    for (const s of strokes) this.apply(s);
  }

  /** fold one stroke in; returns the chunks it touched */
  apply(raw: Stroke): PaintChunk[] {
    const s = cleanStroke(raw);
    this.strokes.push(s);
    const touched = new Map<string, PaintChunk>();
    const slot = PAINT_MATERIALS.indexOf(s.mat);   // 5 = erase
    // stamp the brush along the polyline, a stamp every third of the radius
    // (at least every metre), so a fast drag leaves no gaps and a slow one
    // does not pile the same pass up dozens of times
    const step = Math.max(0.6, s.r / 3);
    const stamps: [number, number][] = [];
    for (let i = 0; i + 3 < s.pts.length; i += 2) {
      const ax = s.pts[i], az = s.pts[i + 1], bx = s.pts[i + 2], bz = s.pts[i + 3];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
      for (let j = i === 0 ? 0 : 1; j <= n; j++) stamps.push([ax + (bx - ax) * j / n, az + (bz - az) * j / n]);
    }
    if (s.pts.length === 2) stamps.push([s.pts[0], s.pts[1]]);
    for (const [px, pz] of stamps) this.stamp(s, slot, px, pz, touched);
    for (const c of touched.values()) c.rev++;
    return [...touched.values()];
  }

  private stamp(s: Stroke, slot: number, px: number, pz: number, touched: Map<string, PaintChunk>): void {
    const r = s.r;
    const x0 = Math.floor((px - r) / CELL), x1 = Math.floor((px + r) / CELL);
    const z0 = Math.floor((pz - r) / CELL), z1 = Math.floor((pz + r) / CELL);
    for (let gz = z0; gz <= z1; gz++) for (let gx = x0; gx <= x1; gx++) {
      const wx = (gx + 0.5) * CELL, wz = (gz + 0.5) * CELL;
      const w = falloff(Math.hypot(wx - px, wz - pz), r) * s.f;
      if (w <= 0.001) continue;
      const cx = Math.floor(gx / CELLS), cz = Math.floor(gz / CELLS);
      const c = this.chunk(cx, cz, true)!;
      touched.set(key(cx, cz), c);
      const i = ((gz - cz * CELLS) * CELLS + (gx - cx * CELLS)) * (PAINT_SLOTS + 1);
      const d = c.data;
      if (slot === PAINT_SLOTS) {
        // eraser: everything back towards the original ground, rock included
        const keep = 1 - Math.min(1, w * 1.6);
        for (let k = 0; k <= PAINT_SLOTS; k++) d[i + k] *= keep;
      } else {
        // the painted material rises towards 1, the others yield: the
        // newest pass wins, edges stay blends of the two
        for (let k = 0; k < PAINT_SLOTS; k++)
          d[i + k] = k === slot ? d[i + k] + (1 - d[i + k]) * w : d[i + k] * (1 - w * 0.85);
        if (s.mat === 'rock') {
          // every pass raises the outcrop a little, less as it nears the cap:
          // a low rocky patch first, a proper crag after several passes
          const h = d[i + PAINT_SLOTS];
          d[i + PAINT_SLOTS] = Math.min(ROCK_MAX, h + w * 0.55 * Math.max(0, 1 - h / ROCK_MAX) ** 0.7);
        } else if (s.mat === 'stones') {
          const si = (i / (PAINT_SLOTS + 1)) * 2;
          c.stone[si] = s.size ?? 0.5;
          c.stone[si + 1] = s.dens ?? 0.5;
        }
      }
    }
  }

  /** remove one stroke (undo): re-fold the rest, in order */
  removeStroke(id: string): boolean {
    if (!this.strokes.some((s) => s.id === id)) return false;
    this.setStrokes(this.strokes.filter((s) => s.id !== id));
    return true;
  }

  /** the cell at a world point, or undefined where nothing was painted */
  private cell(x: number, z: number): { c: PaintChunk; i: number } | undefined {
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    const c = this.chunk(Math.floor(gx / CELLS), Math.floor(gz / CELLS), false);
    if (!c) return undefined;
    return { c, i: ((gz - c.cz * CELLS) * CELLS + (gx - c.cx * CELLS)) * (PAINT_SLOTS + 1) };
  }

  /** material weights at (x, z): [sand, grass, earth, stones, rock], zeros off-paint */
  weightsAt(x: number, z: number): number[] {
    const hit = this.cell(x, z);
    if (!hit) return [0, 0, 0, 0, 0];
    return [...hit.c.data.subarray(hit.i, hit.i + PAINT_SLOTS)];
  }

  /** rock height added at (x, z), bilinear over the cells so slopes are smooth */
  heightAt(x: number, z: number): number {
    const fx = x / CELL - 0.5, fz = z / CELL - 0.5;
    const gx = Math.floor(fx), gz = Math.floor(fz);
    const tx = fx - gx, tz = fz - gz;
    const at = (cx: number, cz: number) => {
      const hit = this.cell((cx + 0.5) * CELL, (cz + 0.5) * CELL);
      return hit ? hit.c.data[hit.i + PAINT_SLOTS] : 0;
    };
    const a = at(gx, gz), b = at(gx + 1, gz), c = at(gx, gz + 1), d = at(gx + 1, gz + 1);
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }

  /** how much paint covers (x, z) in all, 0..1: the overlay's opacity there */
  coverAt(x: number, z: number): number {
    const w = this.weightsAt(x, z);
    return Math.min(1, w.reduce((a, b) => a + b, 0));
  }
}
