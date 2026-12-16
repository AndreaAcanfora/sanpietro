/** Obstacles the walker cannot cross: walls, railings, buildings (segments with a top height) and posts, trunks,
 * small objects (circles). An obstacle can be climbed by jumping when the feet get above its top. Shapes come in
 * groups (a building chunk, an object of the map) that can be replaced or removed. An optional bottom makes the
 * obstacle hang above the ground (the walls of a ship's upper deck): a walker whose head stays below it goes under. */
export interface Segment { x0: number; z0: number; x1: number; z1: number; top: number; bottom?: number }
export interface Circle { x: number; z: number; r: number; top: number; bottom?: number }

/** a walker passes under an obstacle whose bottom is more than this above the feet */
export const HEADROOM = 1.5;
type Shape = (Segment | Circle) & { cells?: string[]; key?: string };

const CELL = 8;
const isCircle = (s: Shape): s is Circle & { cells?: string[] } => 'r' in s;

export class Colliders {
  private grid = new Map<string, Shape[]>();
  private groups = new Map<string, Shape[]>();
  count = 0;

  private insert(s: Shape): void {
    const P = 0.5;   // > walker radius: a shape is listed in every cell a walker touching it can stand in
    let x0, x1, z0, z1;
    if (isCircle(s)) { x0 = s.x - s.r; x1 = s.x + s.r; z0 = s.z - s.r; z1 = s.z + s.r; }
    else { x0 = Math.min(s.x0, s.x1); x1 = Math.max(s.x0, s.x1); z0 = Math.min(s.z0, s.z1); z1 = Math.max(s.z0, s.z1); }
    s.cells = [];
    for (let i = Math.floor((x0 - P) / CELL); i <= Math.floor((x1 + P) / CELL); i++)
      for (let j = Math.floor((z0 - P) / CELL); j <= Math.floor((z1 + P) / CELL); j++) {
        const k = `${i},${j}`;
        let l = this.grid.get(k);
        if (!l) this.grid.set(k, (l = []));
        l.push(s); s.cells.push(k);
      }
    this.count++;
  }

  add(s: Segment): void { this.insert({ ...s }); }

  /** a polyline of [x, z, top] points */
  addLine(pts: [number, number, number][]): void {
    for (let i = 1; i < pts.length; i++) {
      const [x0, z0, t0] = pts[i - 1], [x1, z1, t1] = pts[i];
      this.add({ x0, z0, x1, z1, top: Math.max(t0, t1) });
    }
  }

  /** replace the shapes of a group (an object moved, a chunk loaded) */
  set(key: string, shapes: (Segment | Circle)[]): void {
    this.remove(key);
    const own = shapes.map((s) => ({ ...s, key }) as Shape);
    for (const s of own) this.insert(s);
    this.groups.set(key, own);
  }

  /**
   * Open a gap in the obstacles around (x, z): segment parts within r of the point are
   * cut away (a gate in a fence), the rest stays. Circles inside are dropped.
   */
  carve(x: number, z: number, r: number): void {
    const seen = new Set<Shape>();
    const near: Shape[] = [];
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++)
        for (const s of this.grid.get(`${i},${j}`) ?? []) if (!seen.has(s)) { seen.add(s); near.push(s); }
    for (const s of near) {
      // detach from the grid (and its group, if any: the kept parts are reinserted loose)
      for (const k of s.cells ?? []) { const l = this.grid.get(k); if (l) { const i = l.indexOf(s); if (i >= 0) l.splice(i, 1); } }
      if (s.key) { const g = this.groups.get(s.key); if (g) { const i = g.indexOf(s); if (i >= 0) g.splice(i, 1); } }
      this.count--;
      if (isCircle(s)) { if (Math.hypot(s.x - x, s.z - z) > r + s.r) this.insert({ ...s, cells: undefined }); continue; }
      const ex = s.x1 - s.x0, ez = s.z1 - s.z0, L2 = ex * ex + ez * ez || 1e-9;
      const t0 = ((x - s.x0) * ex + (z - s.z0) * ez) / L2;
      const d2 = Math.pow(s.x0 + ex * t0 - x, 2) + Math.pow(s.z0 + ez * t0 - z, 2);
      if (d2 >= r * r) { this.insert({ ...s, cells: undefined }); continue; }
      const half = Math.sqrt(r * r - d2) / Math.sqrt(L2);
      const keep = (a: number, b: number) => {
        if (b - a < 0.05) return;
        this.insert({ x0: s.x0 + ex * a, z0: s.z0 + ez * a, x1: s.x0 + ex * b, z1: s.z0 + ez * b, top: s.top, bottom: s.bottom });
      };
      keep(0, Math.max(0, t0 - half));
      keep(Math.min(1, t0 + half), 1);
    }
  }

  remove(key: string): void {
    const old = this.groups.get(key);
    if (!old) return;
    for (const s of old) for (const k of s.cells ?? []) {
      const l = this.grid.get(k);
      if (!l) continue;
      const i = l.indexOf(s);
      if (i >= 0) l.splice(i, 1);
      if (!l.length) this.grid.delete(k);
    }
    this.count -= old.length;
    this.groups.delete(key);
  }

  /** How far along the line from (x0, z0, y0) to (x1, z1, y1) the first obstacle taller than the line is: 0..1,
   * 1 if none (walls, buildings, railings; posts and trunks are thin and left out). For the third-person camera,
   * and for shots (ignoreKey drops the cars: their glass and body are shot against in car/glass.ts, and their
   * walking box would stop every shot at the bonnet, before the windscreen). */
  ray(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number, ignoreKey?: (key: string) => boolean): number {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    const seen = new Set<string>();
    let best = 1;
    for (let k = 0; k <= Math.ceil(len / 4); k++) {
      const t = Math.min(1, (k * 4) / Math.max(len, 1e-6));
      const key = `${Math.floor((x0 + dx * t) / CELL)},${Math.floor((z0 + dz * t) / CELL)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const s of this.grid.get(key) ?? []) {
        if (isCircle(s) || (s.key && ignoreKey?.(s.key))) continue;
        const ex = s.x1 - s.x0, ez = s.z1 - s.z0;
        const den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t1 = ((s.x0 - x0) * ez - (s.z0 - z0) * ex) / den;     // along the line
        const t2 = ((s.x0 - x0) * dz - (s.z0 - z0) * dx) / den;     // along the wall
        if (t1 < 0 || t1 > best || t2 < 0 || t2 > 1) continue;
        const y = y0 + (y1 - y0) * t1;
        if (s.top <= y || (s.bottom !== undefined && s.bottom >= y)) continue;   // the line passes over or under it
        best = t1;
      }
    }
    return best;
  }

  /** How far to move a circle of radius r at (x, z), standing on `feet`, out of the obstacles taller than that (a
   * car's corner against walls, posts and the other cars): [dx, dz], or null if it touches nothing. Unlike resolve()
   * every cell the circle covers is searched, so it works for circles wider than a walker. */
  push(x: number, z: number, feet: number, r: number, ignoreKey?: (key: string) => boolean): [number, number] | null {
    const seen = new Set<Shape>();
    let dx = 0, dz = 0;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++)
        for (const s of this.grid.get(`${i},${j}`) ?? []) {
          if (seen.has(s) || (s.key && ignoreKey?.(s.key))) continue;
          seen.add(s);
          if (feet >= s.top - 0.05) continue;
          if (s.bottom !== undefined && feet + HEADROOM <= s.bottom) continue;
          const px = x + dx, pz = z + dz;
          let nx: number, nz: number, d: number, min: number;
          if (isCircle(s)) { nx = px - s.x; nz = pz - s.z; d = Math.hypot(nx, nz); min = s.r + r; }
          else {
            const ex = s.x1 - s.x0, ez = s.z1 - s.z0, L2 = ex * ex + ez * ez || 1e-9;
            const t = Math.min(1, Math.max(0, ((px - s.x0) * ex + (pz - s.z0) * ez) / L2));
            nx = px - (s.x0 + ex * t); nz = pz - (s.z0 + ez * t); d = Math.hypot(nx, nz); min = r;
          }
          if (d >= min || d < 1e-6) continue;
          dx += (nx / d) * (min - d); dz += (nz / d) * (min - d);
        }
    return dx || dz ? [dx, dz] : null;
  }

  /** Move (x, z) out of every obstacle closer than r whose top is above the feet; prev is where the walker was
   * (it decides the side when the step went right onto a line). Returns the corrected position. */
  resolve(x: number, z: number, feet: number, r: number, px: number, pz: number, ignoreKey?: (key: string) => boolean): [number, number] {
    for (let pass = 0; pass < 2; pass++) {
      const l = this.grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
      if (!l) return [x, z];
      for (const s of l) {
        if (s.key && ignoreKey?.(s.key)) continue;
        if (feet >= s.top - 0.25) continue;          // above it, or a low wall/kerb stepped over (the dam's muretto)
        if (s.bottom !== undefined && feet + HEADROOM <= s.bottom) continue;   // below it (an upper deck's wall)
        if (isCircle(s)) {
          let nx = x - s.x, nz = z - s.z;
          const d = Math.hypot(nx, nz), min = s.r + r;
          if (d >= min) continue;
          if (d < 1e-6) { nx = px - s.x; nz = pz - s.z; const e = Math.hypot(nx, nz) || 1; nx /= e; nz /= e; } else { nx /= d; nz /= d; }
          x = s.x + nx * min; z = s.z + nz * min;
          continue;
        }
        const dx = s.x1 - s.x0, dz = s.z1 - s.z0;
        const L2 = dx * dx + dz * dz || 1e-9;
        const t = Math.min(1, Math.max(0, ((x - s.x0) * dx + (z - s.z0) * dz) / L2));
        const cx = s.x0 + dx * t, cz = s.z0 + dz * t;
        let nx = x - cx, nz = z - cz;
        const d = Math.hypot(nx, nz);
        if (d >= r) continue;
        // which side: the one the walker came from
        const side = Math.sign((px - s.x0) * dz - (pz - s.z0) * dx) || 1;
        const here = Math.sign((x - s.x0) * dz - (z - s.z0) * dx);
        if (d < 1e-6 || (here !== 0 && here !== side && t > 0 && t < 1)) {
          const len = Math.sqrt(L2);
          nx = (dz / len) * side; nz = (-dx / len) * side;
        } else { nx /= d; nz /= d; }
        x = cx + nx * r; z = cz + nz * r;
      }
    }
    return [x, z];
  }
}

/** the four sides of a box of half sizes (hx, hz) around (cx, cz) in the object's frame, placed at (x, z, yaw) */
export function boxSegments(x: number, z: number, yaw: number, lo: [number, number], hi: [number, number], top: number, bottom?: number): Segment[] {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  // local (u, w) -> world: x + u cos + w sin, z - u sin + w cos  (three.js rotation about +y)
  const w2 = (u: number, w: number): [number, number] => [x + u * c + w * s, z - u * s + w * c];
  const p = [w2(lo[0], lo[1]), w2(hi[0], lo[1]), w2(hi[0], hi[1]), w2(lo[0], hi[1])];
  return p.map((a, i) => { const b = p[(i + 1) % 4]; return { x0: a[0], z0: a[1], x1: b[0], z1: b[1], top, ...(bottom === undefined ? {} : { bottom }) }; });
}
