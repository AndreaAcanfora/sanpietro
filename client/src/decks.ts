/**
 * Walkable surfaces stacked above each other: the decks of a ship, its stairs and ramps. The terrain has one height
 * per (x, z); here a point can have many floors, and the walker stands on the highest one its feet can step onto.
 * A surface is flat (y) or a ramp (y from ya at a to yb at b, like the flights of a stair), over a ring with optional
 * holes (stairwells). Floors are also ceilings: the third-person camera does not go through them.
 */
export type Pt = [number, number];
export interface Surface {
  ring: Pt[];
  holes?: Pt[][];
  /** flat height */
  y?: number;
  /** ramp: height ya at a, yb at b, constant across a-b */
  a?: Pt; b?: Pt; ya?: number; yb?: number;
  /** stops the camera (default true; false for thin things like a gangway) */
  ceiling?: boolean;
  /** a walker may climb onto it from this far below (port decks: the drawn quay/dam top
   *  stands about a metre over the DTM; default STEP_UP) */
  stepUp?: number;
  /** wheels climb onto it gradually (the ground rises at most a wheel-step per sample)
   *  instead of meeting it as a wall: the port decks again */
  driveStep?: boolean;
}

/** the ground under a wheel: terrain/plane height and deck floor combined, but a rise of
 *  at most a walker's step (STEP_UP) over the wheel is reported as a wheel-step (0.28 m,
 *  under car/physics.ts STEP_MAX) so the car climbs it gradually sample by sample instead
 *  of meeting it as a wall. #341: hero paving planes end in a hard edge (the ferry pier
 *  plane at 1.43 m against the 0.95 m road west of it) and deck surfaces did the same;
 *  either one, reported whole, backed the car off with damage and nothing to see.
 *  A higher rise stays whole: that is a cliff or a wall, and the car must stop. */
export function driveGround(height: number, deck: number, y: number): number {
  const g = Math.max(height, deck);
  return g > y + 0.3 && g <= y + STEP_UP ? y + 0.28 : g;
}

/** how high a walker steps up by itself (stairs are ramps; this covers the step from a quay onto a ramp, a sill) */
export const STEP_UP = 0.55;
const CELL = 8;

type Entry = Surface & { box: [number, number, number, number]; lo: number; hi: number; cells: string[] };

export function inRing(ring: Pt[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function onSurface(s: Surface, x: number, z: number): boolean {
  return inRing(s.ring, x, z) && !(s.holes ?? []).some((h) => inRing(h, x, z));
}

/** height of the surface at (x, z) (whether or not the point is on it) */
export function surfaceY(s: Surface, x: number, z: number): number {
  if (s.a === undefined || s.b === undefined) return s.y ?? 0;
  const [ax, az] = s.a, [bx, bz] = s.b;
  const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1e-9)));
  return s.ya! + (s.yb! - s.ya!) * t;
}

export class Decks {
  private grid = new Map<string, Entry[]>();
  private groups = new Map<string, Entry[]>();

  get count(): number { let n = 0; for (const g of this.groups.values()) n += g.length; return n; }

  /** replace the surfaces of a group (a ship) */
  set(key: string, surfaces: Surface[]): void {
    this.remove(key);
    const own: Entry[] = [];
    for (const s of surfaces) {
      const xs = s.ring.map((p) => p[0]), zs = s.ring.map((p) => p[1]);
      const ys = s.a ? [s.ya!, s.yb!] : [s.y ?? 0];
      const e: Entry = { ...s, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], lo: Math.min(...ys), hi: Math.max(...ys), cells: [] };
      for (let i = Math.floor(e.box[0] / CELL); i <= Math.floor(e.box[2] / CELL); i++)
        for (let j = Math.floor(e.box[1] / CELL); j <= Math.floor(e.box[3] / CELL); j++) {
          const k = `${i},${j}`;
          let l = this.grid.get(k);
          if (!l) this.grid.set(k, (l = []));
          l.push(e); e.cells.push(k);
        }
      own.push(e);
    }
    this.groups.set(key, own);
  }

  remove(key: string): void {
    for (const e of this.groups.get(key) ?? []) for (const k of e.cells) {
      const l = this.grid.get(k)!;
      l.splice(l.indexOf(e), 1);
      if (!l.length) this.grid.delete(k);
    }
    this.groups.delete(key);
  }

  private at(x: number, z: number): Entry[] {
    return (this.grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? [])
      .filter((e) => x >= e.box[0] && x <= e.box[2] && z >= e.box[1] && z <= e.box[3] && onSurface(e, x, z));
  }

  /** the floor under a walker with feet at feet: the highest surface at most STEP_UP above the feet;
   *  failing that, the lowest climbable one (stepUp) above, so a ramp is preferred over the flat
   *  deck beside it and the deck is only climbed where no ramp reaches. -Infinity if none */
  floorAt(x: number, z: number, feet: number): number {
    let best = -Infinity, climb = Infinity;
    for (const e of this.at(x, z)) {
      const y = surfaceY(e, x, z);
      if (y <= feet + STEP_UP) best = Math.max(best, y);
      else if (y <= feet + (e.stepUp ?? STEP_UP)) climb = Math.min(climb, y);
    }
    return best > -Infinity ? best : climb < Infinity ? climb : -Infinity;
  }

  /** the floor under a wheel at height y: like floorAt, but a surface more than a wheel-step
   *  (0.3 m, car/physics.ts STEP_MAX) above the wheel reports only a wheel-step above it, so
   *  the car climbs the quay/dam edge gradually over a few metres instead of being stopped
   *  by it as by a wall. This holds for every deck, not only driveStep ones (#341: the dam
   *  access ramp strip crosses Corso Cavour at the junction 0.44 m over the road, and a
   *  non-driveStep surface within the walker's STEP_UP reported its full height at once —
   *  an invisible step that backed the car off and damaged it at race speed). */
  driveFloorAt(x: number, z: number, y: number): number {
    let best = -Infinity, climb = Infinity;
    for (const e of this.at(x, z)) {
      const sy = surfaceY(e, x, z);
      if (sy <= y + 0.3) best = Math.max(best, sy);
      else if (sy <= y + (e.stepUp ?? STEP_UP)) climb = Math.min(climb, sy);
    }
    if (best > -Infinity) return best;
    return climb < Infinity ? Math.min(climb, y + 0.28) : -Infinity;
  }

  /** the highest surface at (x, z), -Infinity if none (where to put a walker dropped there) */
  topAt(x: number, z: number): number {
    let best = -Infinity;
    for (const e of this.at(x, z)) best = Math.max(best, surfaceY(e, x, z));
    return best;
  }

  /** How far along the line from (x0, z0, y0) to (x1, z1, y1) it first goes through a surface: 0..1, 1 if never */
  ray(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number): number {
    const seen = new Set<Entry>();
    let best = 1;
    const len = Math.hypot(x1 - x0, z1 - z0);
    for (let k = 0; k <= Math.ceil(len / 4); k++) {
      const t = Math.min(1, (k * 4) / Math.max(len, 1e-6));
      for (const e of this.grid.get(`${Math.floor((x0 + (x1 - x0) * t) / CELL)},${Math.floor((z0 + (z1 - z0) * t) / CELL)}`) ?? []) {
        if (seen.has(e) || e.ceiling === false) continue;
        seen.add(e);
        if (Math.max(y0, y1) < e.lo - 0.01 || Math.min(y0, y1) > e.hi + 0.01) continue;
        // the line's height minus the surface's changes sign where it crosses: bisect on a few samples
        const f = (u: number) => y0 + (y1 - y0) * u - surfaceY(e, x0 + (x1 - x0) * u, z0 + (z1 - z0) * u);
        const N = 8;
        let prev = f(0);
        for (let i = 1; i <= N; i++) {
          const u1 = i / N, cur = f(u1);
          if (prev === 0 || Math.sign(cur) !== Math.sign(prev)) {
            let a = (i - 1) / N, b = u1, fa = prev;
            for (let it = 0; it < 20; it++) { const m = (a + b) / 2, fm = f(m); if (Math.sign(fm) === Math.sign(fa)) { a = m; fa = fm; } else b = m; }
            const u = (a + b) / 2;
            if (u < best && u > 1e-4 && onSurface(e, x0 + (x1 - x0) * u, z0 + (z1 - z0) * u)) best = u;
            break;
          }
          prev = cur;
        }
      }
    }
    return best;
  }
}
