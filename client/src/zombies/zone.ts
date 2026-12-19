import { cellOf, MAX_PLANKS, type Barricade, type Grid } from './sim';

/**
 * Where the horde comes: the port, the main street and the Piazza dei 4 alberi (Piazza della Repubblica,
 * client/src/poi.ts) as far as San Carlo Borromeo, and nothing else: the side streets are left out (Matteo), so the
 * fight is one long way from the quay to the church. The outline runs through the blocks beside the main street;
 * wherever it crosses open ground (a side street's mouth, the waterfront road) a barricade closes it, found on the
 * grid itself (barricades below), so no way in is left open whatever the buildings are like there.
 */
export const ZONE: [number, number][] = [
  [3228, -674], [3401, -674], [3418, -701], [3466, -708], [3462, -562], [3432, -561], [3376, -578], [3376, -632], [3228, -632],
];
/** the grid's reach around the zone (m): the streets the horde walks in on */
export const MARGIN = 55;
/** the policeman who starts it all, on the corner of Piazza Carlo Emanuele, looking at the square */
export const POLICE = { x: 3434, z: -640, heading: -Math.PI / 2 };   // on the open quay beside the ferry, looking at it (east): easy to spot, 2026-12-19
/** the church the girl is fetched from (San Carlo Borromeo, on its square at the zone's west end), and the ferry she
 * leaves on (the escort quest, escort.ts); the church's point is its building's middle: she waits at the nearest open
 * ground */
export const CHURCH = { x: 3243.1, z: -665.4, name: 'San Carlo Borromeo' };
export const FERRY = { x: 3429.2, z: -606, name: 'Traghetto' };
/** the port side: the spawn points east of this (the quay, along the water) send most of the horde (mode.ts) */
export const PORT_X = 3425;
export const PORT_SHARE = 0.7;

export function inside(poly: [number, number][], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

export function bounds(poly: [number, number][], m = MARGIN): [number, number, number, number] {
  const xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1]);
  return [Math.min(...xs) - m, Math.min(...zs) - m, Math.max(...xs) + m, Math.max(...zs) + m];
}

/**
 * The barricades along the outline: walking it in 0.5 m steps, each run of free cells (between two walls) becomes
 * one, split where it is longer than `most` metres; runs shorter than a metre are a gap no one fits through.
 */
export function barricades(g: Grid, poly: [number, number][], most = 9): Barricade[] {
  const out: Barricade[] = [];
  let run: [number, number][] = [];
  const close = () => {
    if (run.length >= 2) {
      const len = Math.hypot(run[run.length - 1][0] - run[0][0], run[run.length - 1][1] - run[0][1]);
      if (len >= 1) {
        const parts = Math.max(1, Math.ceil(len / most));
        for (let k = 0; k < parts; k++) {
          const a = run[Math.floor((k * (run.length - 1)) / parts)], b = run[Math.floor(((k + 1) * (run.length - 1)) / parts)];
          out.push({ id: `b${out.length}`, ax: a[0], az: a[1], bx: b[0], bz: b[1], planks: MAX_PLANKS });
        }
      }
    }
    run = [];
  };
  for (let i = 0; i < poly.length; i++) {
    const [x0, z0] = poly[i], [x1, z1] = poly[(i + 1) % poly.length];
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(L / 0.5);
    for (let s = 0; s <= n; s++) {
      const x = x0 + ((x1 - x0) * s) / n, z = z0 + ((z1 - z0) * s) / n;
      const c = cellOf(g, x, z);
      if (c >= 0 && !g.blocked[c]) run.push([x, z]); else close();
    }
    close();                                   // a corner closes a run: barricades stay straight
  }
  return out;
}

/** a spawn point for each barricade: out from it (away from the zone) as far as `reach` m on free cells */
export function spawns(g: Grid, poly: [number, number][], bars: Barricade[], reach = 18): [number, number][] {
  const out: [number, number][] = [];
  for (const b of bars) {
    const mx = (b.ax + b.bx) / 2, mz = (b.az + b.bz) / 2;
    let nx = -(b.bz - b.az), nz = b.bx - b.ax;
    const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    if (inside(poly, mx + nx * 2, mz + nz * 2)) { nx = -nx; nz = -nz; }
    let best: [number, number] | null = null;
    for (let d = 3; d <= reach; d += 1) {
      const x = mx + nx * d, z = mz + nz * d, c = cellOf(g, x, z);
      if (c < 0 || g.blocked[c]) break;
      best = [x, z];
    }
    if (best) out.push(best);
  }
  return out;
}
