/** Vertical obstacles the walker cannot cross: the walls of raised quays and railings (segments with a top height).
 * A wall can be climbed by jumping when the feet get above its top; a railing (top ~1 m over its base) cannot. */
export interface Segment { x0: number; z0: number; x1: number; z1: number; top: number }

const CELL = 8;

export class Colliders {
  private grid = new Map<string, Segment[]>();
  count = 0;

  add(s: Segment): void {
    const P = 0.5;   // > walker radius: a segment is listed in every cell a walker touching it can stand in
    const x0 = Math.floor((Math.min(s.x0, s.x1) - P) / CELL), x1 = Math.floor((Math.max(s.x0, s.x1) + P) / CELL);
    const z0 = Math.floor((Math.min(s.z0, s.z1) - P) / CELL), z1 = Math.floor((Math.max(s.z0, s.z1) + P) / CELL);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const k = `${i},${j}`;
      let l = this.grid.get(k);
      if (!l) this.grid.set(k, (l = []));
      l.push(s);
    }
    this.count++;
  }

  /** a polyline of [x, z, top] points */
  addLine(pts: [number, number, number][]): void {
    for (let i = 1; i < pts.length; i++) {
      const [x0, z0, t0] = pts[i - 1], [x1, z1, t1] = pts[i];
      this.add({ x0, z0, x1, z1, top: Math.max(t0, t1) });
    }
  }

  /** Move (x, z) out of every obstacle closer than r whose top is above the feet; prev is where the walker was
   * (it decides the side when the step went right onto the line). Returns the corrected position. */
  resolve(x: number, z: number, feet: number, r: number, px: number, pz: number): [number, number] {
    const l = this.grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (!l) return [x, z];
    for (let pass = 0; pass < 2; pass++) {
      for (const s of l) {
        if (feet >= s.top - 0.12) continue;          // above it (jumping onto a wall)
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
