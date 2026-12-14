import type { CarSpec } from './physics';

/** a car's glass panes a shot can break: the two front side windows (the model's
 * glass_driver/glass_passenger nodes, hidden when smashed), the windscreen and the rear window
 * (a crack star is drawn where the shot landed, car/model.ts) */
export type Pane = 'l' | 'r' | 'front' | 'rear';
export const PANE_BIT: Record<Pane, number> = { l: 1, r: 2, front: 4, rear: 8 };

export interface CarShot {
  /** metres along the ray to the glass (or to the body, when pane is null) */
  t: number;
  pane: Pane | null;
  /** where it landed, in the car's frame (x right, y up, z back, origin on the ground) */
  local: [number, number, number];
}

/**
 * Where a shot (origin o, unit direction d, world) meets a car standing at (x, y, z) turned by
 * yaw: first the glass panes, else the body box (which stops the shot, so an occupant is only
 * hit through glass or an open window, never through a door). Panes are planes fitted to the
 * class's sizes: side glass over the doors, a raked windscreen and rear window. A pane whose
 * bit is in `broken` is already gone: the shot passes through it. Null when it misses the car.
 */
export function carShot(spec: CarSpec, at: { x: number; y: number; z: number; yaw: number },
  o: readonly number[], d: readonly number[], maxT: number, broken = 0): CarShot | null {
  if (spec.bike) return null;
  // into the car's frame (yaw 0 = nose north, -z; forward (-sin yaw, -cos yaw))
  const c = Math.cos(at.yaw), s = Math.sin(at.yaw);
  const ox = o[0] - at.x, oy = o[1] - at.y, oz = o[2] - at.z;
  const lo = [ox * c - oz * s, oy, ox * s + oz * c];
  const ld = [d[0] * c - d[2] * s, d[1], d[0] * s + d[2] * c];
  const { W, L, H } = spec;
  let best: CarShot | null = null;
  const take = (t: number, pane: Pane | null) => {
    if (t < 0 || t > maxT || (best && t >= best.t)) return;
    best = { t, pane, local: [lo[0] + ld[0] * t, lo[1] + ld[1] * t, lo[2] + ld[2] * t] };
  };
  // a plane through point p with normal n, kept where `inside` holds for the landing point
  const plane = (p: number[], n: number[], pane: Pane, inside: (q: number[]) => boolean) => {
    if (broken & PANE_BIT[pane]) return;
    const den = ld[0] * n[0] + ld[1] * n[1] + ld[2] * n[2];
    if (Math.abs(den) < 1e-9) return;
    const t = ((p[0] - lo[0]) * n[0] + (p[1] - lo[1]) * n[1] + (p[2] - lo[2]) * n[2]) / den;
    if (t < 0 || t > maxT) return;
    const q = [lo[0] + ld[0] * t, lo[1] + ld[1] * t, lo[2] + ld[2] * t];
    if (inside(q)) take(t, pane);
  };
  const belt = Math.min(H - 0.42, 1.02);              // the waistline the glass rises from
  const top = H - 0.07;
  // side glass: over both doors, front window and the rear one behind it
  for (const side of ['l', 'r'] as const) {
    const x = (side === 'l' ? -1 : 1) * (W / 2 - 0.03);
    plane([x, 0, 0], [1, 0, 0], side, (q) => q[1] >= belt && q[1] <= top && q[2] >= spec.hinge[2] + 0.08 && q[2] <= L * 0.34);
  }
  // windscreen: raked, from the bonnet's end up to the roof's front edge
  const wf: [number, number] = [belt - 0.06, -L * 0.30], wt: [number, number] = [top, -L * 0.10];
  plane([0, wf[0], wf[1]], [0, -(wt[1] - wf[1]), wt[0] - wf[0]], 'front',
    (q) => Math.abs(q[0]) <= W * 0.40 && q[1] >= wf[0] - 0.02 && q[1] <= wt[0] + 0.02);
  // rear window: raked the other way, roof's back edge down to the boot
  const rf: [number, number] = [belt, L * 0.36], rt: [number, number] = [top, L * 0.16];
  plane([0, rf[0], rf[1]], [0, rt[1] - rf[1], -(rt[0] - rf[0])], 'rear',
    (q) => Math.abs(q[0]) <= W * 0.38 && q[1] >= rf[0] - 0.02 && q[1] <= rt[0] + 0.02);
  if (best) {
    // the body in front of the glass (a wing, a pillar) still stops it first
    const body = boxHit(lo, ld, [-W / 2, 0.12, -L / 2], [W / 2, belt, L / 2]);
    if (body !== null && body < (best as CarShot).t - 0.05) { best = null; take(body, null); }
    return best;
  }
  // no glass: the whole body box, cabin included, stops the shot
  // a pane already broken is an open window: above the waistline the shot passes through it
  const body = boxHit(lo, ld, [-W / 2, 0.12, -L / 2], [W / 2, broken ? belt : H - 0.04, L / 2]);
  if (body !== null) take(body, null);
  return best;
}

/** ray against an axis-aligned box in the car's frame: entry distance, or null */
function boxHit(o: number[], d: number[], lo: number[], hi: number[]): number | null {
  let t0 = 0, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < lo[i] || o[i] > hi[i]) return null; continue; }
    let a = (lo[i] - o[i]) / d[i], b = (hi[i] - o[i]) / d[i];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return t0;
}
