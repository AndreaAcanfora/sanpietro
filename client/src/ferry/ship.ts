/**
 * The ferry GB Conte (ex St Catherine, Henry Robb, Leith 1983), one of the three Delcomar "Saint class" sisters that
 * link Carloforte to Calasetta and Portovesme. Built in its own frame: x across (+x = port), y up from the waterline,
 * z along (+z = bow), the bow at z = +L/2.
 *
 * Dimensions from Wikipedia (it/en: GB Conte, MV St Catherine, Anna Mur): 77.05 m long, 17.2 m beam, 2.4 m draught,
 * 142 cars (the car deck is drawn empty), two passenger decks above the car deck, bridge forward. Heights, window bays, funnel, masts and lettering
 * measured on the Wikimedia Commons photos of GB Conte at Carloforte (Juan Gutierrez Andres, CC BY-SA 4.0); the
 * stairs and lounges after the photos of the sisters' interiors (St Helen lounge, St Faith car deck, CC BY 2.0) and
 * the usual layout of these drive-through ferries. See assets/ferry/SOURCES.md.
 *
 * Everything walkable or solid is declared here together with what is drawn: floors (decks.ts surfaces, stairs are
 * ramps under the steps) and walls (colliders with a bottom and a top), so what is seen is what is walked on.
 */
import type { Surface, Pt } from '../decks';
import type { Circle, Segment } from '../colliders';
import { Geom, type V3 } from './geom';

export const L = 77.05;
export const HL = L / 2;
export const HB = 8.6;          // half beam
export const KEEL = -2.4;       // draught
export const CD = 1.1;          // car deck
export const DA = 5.25;         // deck A (lower lounge), the hull's sheer
export const DB = 8.15;         // deck B (upper lounge)
export const SUN = 10.9;        // sun deck
export const BR = 13.3;         // bridge floor
export const BR_ROOF = 16.7;
export const SF = 16.6;         // front of the superstructure
export const SA = -26.9;        // aft end of the superstructure
export const SLAB = 0.35;
/** the wheelhouse, fore and aft and its half width: GB_Conte4.jpg puts its roof 20.5 m to 24.9 m from the bow */
export const BZ0 = 13.7, BZ1 = 17.6, BW = 9.1;
const IN = 8.45;                // inner face of the superstructure's sides
const STERN_SHEER = 3.8;
/** where the bow ramp rests: its tip this far beyond the bow at this height (the quay) */
export const RAMP = { len: 6.3, half: 3.8 };
/** the iron base in front of the ramp, on the quay (#340): half width, how far it reaches seaward of the quay's
 * edge and how far inland; its plate top sits this far above the quay, just under the ramp's tip */
export const BASE = { half: 4.6, back: 1.4, front: 3.0, lift: 0.04 };

export interface Decal { key: string; corners: [V3, V3, V3, V3] }
export interface Ship {
  floors: Surface[];
  walls: Segment[];
  circles: Circle[];
  decals: Decal[];
  geom?: Geom;
  /** the bow ramp on its own, in hinge coordinates (0, CD, HL is the origin): it raises and lowers (#363) */
  rampGeom?: Geom;
  /** the iron base on its own, in the ship's frame at the south berth: it stays on the quay when she sails */
  baseGeom?: Geom;
  baseFloors: Surface[];
  baseWalls: Segment[];
  /** outline of the hull at the waterline (for the berth and the boats kept away) */
  outline: Pt[];
  /** named places on board (local x, y = floor, z), for tests and the start position */
  spots: Record<string, V3>;
}

const smooth = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
/** half width of the hull at the sheer: parallel middle body, the ends drawn in towards the ramps */
export const hw = (z: number) => HB - 1.5 * Math.pow(smooth((Math.abs(z) - 28.5) / (HL - 28.5)), 1.3);
/** the keel rises towards the spoon-shaped ends (Voith-Schneider propellers fore and aft) */
const keel = (z: number) => KEEL + 2.1 * Math.pow(smooth((Math.abs(z) - 27) / (HL - 27)), 1.4);
const sheer = (z: number) => (z < SA - 0.25 ? STERN_SHEER : DA);
const inner = (z: number) => hw(z) - 0.25;

export function buildShip(visual = true, rampTipY = 1.3, quayEdgeZ = HL + 4.6): Ship {
  const g = visual ? new Geom() : undefined;
  const rg = visual ? new Geom() : undefined;   // bow ramp, hinge frame
  const bg = visual ? new Geom() : undefined;   // iron base, stays ashore
  const baseFloors: Surface[] = [], baseWalls: Segment[] = [];
  const floors: Surface[] = [], walls: Segment[] = [], circles: Circle[] = [], decals: Decal[] = [];
  const spots: Record<string, V3> = {};

  // ------------------------------------------------------------------ helpers
  const rect = (x0: number, x1: number, z0: number, z1: number): Pt[] =>
    [[Math.min(x0, x1), Math.min(z0, z1)], [Math.max(x0, x1), Math.min(z0, z1)], [Math.max(x0, x1), Math.max(z0, z1)], [Math.min(x0, x1), Math.max(z0, z1)]];
  const seg = (x0: number, z0: number, x1: number, z1: number, bottom: number | undefined, top: number) =>
    walls.push(bottom === undefined ? { x0, z0, x1, z1, top } : { x0, z0, x1, z1, top, bottom });
  const floor = (ring: Pt[], y: number, holes?: Pt[][]) => floors.push(holes?.length ? { ring, y, holes } : { ring, y });
  /** a stair or ramp walked as a slope from (za, ya) to (zb, yb), across x0..x1 */
  const ramp = (x0: number, x1: number, za: number, zb: number, ya: number, yb: number) => {
    const d = Math.sign(zb - za) * 0.06;
    floors.push({ ring: rect(x0, x1, za - d, zb + d), a: [(x0 + x1) / 2, za], b: [(x0 + x1) / 2, zb], ya, yb });
  };
  /** a solid box: drawn, and walls around it from y0 to y1 */
  const solid = (mat: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, skip = '', bottom: number | undefined = y0) => {
    g?.box(mat, x0, x1, y0, y1, z0, z1, skip);
    seg(x0, z0, x1, z0, bottom, y1); seg(x1, z0, x1, z1, bottom, y1); seg(x1, z1, x0, z1, bottom, y1); seg(x0, z1, x0, z0, bottom, y1);
  };
  const both = (f: (s: 1 | -1) => void) => { f(1); f(-1); };

  interface Hole { a: number; b: number; v0: number; v1: number; glass?: boolean }
  /**
   * A wall along (x0, z0) -> (x1, z1) from y0 to y1, `t` thick, with openings (a..b along it, v0..v1 high): outer face
   * `out` on the side (dz, -dx), inner face `inn`. Doors (openings from the floor) leave gaps in the collider.
   */
  const wall = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, holes: Hole[], out: string, inn: string | null, t = 0.15, collide = true) => {
    const Lw = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / Lw, dz = (z1 - z0) / Lw;
    const fx = dz, fz = -dx, h = t / 2;
    if (g) {
      g.panel(out, x0 + fx * h, z0 + fz * h, x1 + fx * h, z1 + fz * h, y0, y1, holes.map((o) => ({ u0: o.a, u1: o.b, v0: o.v0, v1: o.v1 })));
      if (inn) g.panel(inn, x1 - fx * h, z1 - fz * h, x0 - fx * h, z0 - fz * h, y0, y1, holes.map((o) => ({ u0: Lw - o.b, u1: Lw - o.a, v0: o.v0, v1: o.v1 })));
      for (const o of holes) {
        const P = (u: number, y: number, s: number): V3 => [x0 + dx * u + fx * h * s, y, z0 + dz * u + fz * h * s];
        // the reveals of the opening, in the frame colour, and the glass
        g.quadFacing('frame', P(o.a, o.v1, 1), P(o.b, o.v1, 1), P(o.b, o.v1, -1), P(o.a, o.v1, -1), [0, -1, 0]);
        if (o.v0 > y0 + 0.01) g.quadFacing('frame', P(o.a, o.v0, 1), P(o.b, o.v0, 1), P(o.b, o.v0, -1), P(o.a, o.v0, -1), [0, 1, 0]);
        g.quadFacing('frame', P(o.a, o.v0, 1), P(o.a, o.v1, 1), P(o.a, o.v1, -1), P(o.a, o.v0, -1), [dx, 0, dz]);
        g.quadFacing('frame', P(o.b, o.v0, 1), P(o.b, o.v1, 1), P(o.b, o.v1, -1), P(o.b, o.v0, -1), [-dx, 0, -dz]);
        if (o.glass) g.quadFacing('glass', P(o.a, o.v0, 0), P(o.b, o.v0, 0), P(o.b, o.v1, 0), P(o.a, o.v1, 0), [fx, 0, fz]);
      }
    }
    if (!collide) return;
    const doors = holes.filter((o) => o.v0 <= y0 + 0.05).sort((p, q) => p.a - q.a);
    let u = 0;
    for (const d of [...doors, { a: Lw, b: Lw }]) {
      if (d.a - u > 0.02) seg(x0 + dx * u, z0 + dz * u, x0 + dx * d.a, z0 + dz * d.a, y0, y1);
      u = Math.max(u, d.b);
    }
  };

  /** a railing along a polyline at floor y: posts, top rail, two lower rails; walkers stop at it */
  const railing = (pts: Pt[], y: number, mat = 'rail', h = 1.05, collide = true, into: Geom | undefined = g) => { const g = into;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      if (g) {
        for (const k of [h, h * 0.62, h * 0.3]) g.tube(mat, [ax, y + k, az], [bx, y + k, bz], k === h ? 0.03 : 0.012, k === h ? 6 : 4);
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.4));
        for (let j = i === 1 ? 0 : 1; j <= n; j++) { const s = j / n; g.tube(mat, [ax + (bx - ax) * s, y, az + (bz - az) * s], [ax + (bx - ax) * s, y + h, az + (bz - az) * s], 0.022, 5); }
      }
      if (collide) seg(ax, az, bx, bz, y, y + h);
    }
  };

  /** a stair flight along z, x0..x1, from (za, ya) to (zb, yb): open blue steel steps on two stringers, handrails */
  const flight = (x0: number, x1: number, za: number, zb: number, ya: number, yb: number, rails: [boolean, boolean] = [true, true], mat = 'stairs') => {
    ramp(x0, x1, za, zb, ya, yb);
    if (!g) return;
    const n = Math.max(2, Math.round(Math.abs(yb - ya) / 0.18));
    const r = (yb - ya) / n, s = (zb - za) / n;
    for (let k = 1; k < n; k++) {
      const y = ya + k * r, z = za + k * s;
      g.box('tread', x0 + 0.06, x1 - 0.06, y - 0.045, y, z - Math.abs(s) * 0.5 - 0.02, z + Math.abs(s) * 0.5 + 0.02);
      g.box(mat, x0 + 0.06, x1 - 0.06, y - 0.045 - 0.02, y - 0.045, z - Math.abs(s) * 0.5, z - Math.abs(s) * 0.5 + 0.03);
    }
    // stringers: sloped plates on both sides
    for (const x of [x0 + 0.03, x1 - 0.03]) {
      const dir: V3 = [x < (x0 + x1) / 2 ? -1 : 1, 0, 0];
      g.quadFacing(mat, [x, ya - 0.28, za], [x, yb - 0.28, zb], [x, yb + 0.02, zb], [x, ya + 0.02, za], dir);
      g.quadFacing(mat, [x, ya - 0.28, za], [x, yb - 0.28, zb], [x, yb + 0.02, zb], [x, ya + 0.02, za], [-dir[0], 0, 0]);
    }
    rails.forEach((on, i) => {
      if (!on) return;
      const x = i === 0 ? x0 + 0.05 : x1 - 0.05;
      g.tube('handrail', [x, ya + 0.95, za], [x, yb + 0.95, zb], 0.025, 6);
      for (let k = 0; k <= 2; k++) { const t = k / 2; g.tube(mat, [x, ya + (yb - ya) * t, za + (zb - za) * t], [x, ya + (yb - ya) * t + 0.95, za + (zb - za) * t], 0.02, 4); }
    });
  };

  /** a horizontal slab: walkable top (top material), ceiling underneath, edges */
  const slab = (ring: Pt[], y: number, holes: Pt[][], top: string, under: string, edge = 'white', walk = true) => {
    if (walk) floor(ring, y, holes);
    if (!g) return;
    g.flat(top, ring, y, true, holes);
    g.flat(under, ring, y - SLAB, false, holes);
    for (const h of holes) for (let i = 0; i < h.length; i++) {
      const [ax, az] = h[i], [bx, bz] = h[(i + 1) % h.length];
      g.quadFacing(edge, [ax, y - SLAB, az], [bx, y - SLAB, bz], [bx, y, bz], [ax, y, az], [-(bz - az), 0, bx - ax]);
      g.quadFacing(edge, [ax, y - SLAB, az], [bx, y - SLAB, bz], [bx, y, bz], [ax, y, az], [bz - az, 0, -(bx - ax)]);
    }
  };

  // ------------------------------------------------------------------ hull
  const zs: number[] = [];
  for (let z = -HL; z < HL - 1e-6; z += Math.abs(z) > 26 ? 0.5 : 1.5) zs.push(z);
  zs.push(HL, SA - 0.25, SA);
  zs.sort((a, b) => a - b);
  const bands: [number, string][] = [[0.15, 'antifoul'], [2.45, 'hullBlue'], [2.57, 'white'], [2.67, 'hullBlue']];
  const section = (z: number): { p: [number, number][]; m: string[] } => {
    const w = hw(z), k = keel(z), R = Math.min(1.3, -k * 0.55), top = sheer(z);
    const p: [number, number][] = [[0, k], [w - R, k]];
    for (let i = 1; i <= 4; i++) { const t = (i / 4) * Math.PI / 2; p.push([w - R + R * Math.sin(t), k + R - R * Math.cos(t)]); }
    const m = ['antifoul', 'antifoul', 'antifoul', 'antifoul', 'antifoul', 'antifoul'];
    for (const [b, mat] of bands) { p.push([w, b]); m.push(mat); }
    p.push([w, top]); m.push('white');
    return { p, m };
  };
  if (g) {
    for (let i = 0; i < zs.length - 1; i++) {
      const A = section(zs[i]), B = section(zs[i + 1]);
      for (let j = 0; j < A.p.length - 1; j++) {
        both((s) => {
          const a: V3 = [s * A.p[j][0], A.p[j][1], zs[i]], b: V3 = [s * B.p[j][0], B.p[j][1], zs[i + 1]];
          const c: V3 = [s * B.p[j + 1][0], B.p[j + 1][1], zs[i + 1]], d: V3 = [s * A.p[j + 1][0], A.p[j + 1][1], zs[i]];
          // outward: away from the centre line and down for the bottom
          const mx = (A.p[j][0] + A.p[j + 1][0]) / 2, my = (A.p[j][1] + A.p[j + 1][1]) / 2;
          const nx = A.p[j + 1][1] - A.p[j][1], ny = -(A.p[j + 1][0] - A.p[j][0]);
          g.quadFacing(A.m[j + 1], a, b, c, d, [s * nx, ny, 0], [zs[i], my + mx * 0]);
        });
      }
    }
    // the ends below the car deck
    for (const zEnd of [-HL, HL]) {
      const { p } = section(zEnd);
      const half = p.filter(([, y]) => y < CD);
      const poly: [number, number][] = [...half.map(([x, y]) => [x, y] as [number, number]), [hw(zEnd), CD], [-hw(zEnd), CD], ...half.slice().reverse().map(([x, y]) => [-x, y] as [number, number])];
      const uniq = poly.filter((q, i) => i === 0 || Math.hypot(q[0] - poly[i - 1][0], q[1] - poly[i - 1][1]) > 1e-4);
      if (Math.hypot(uniq[0][0] - uniq[uniq.length - 1][0], uniq[0][1] - uniq[uniq.length - 1][1]) < 1e-4) uniq.pop();
      g.vpoly('hullBlue', uniq, zEnd, zEnd > 0);
    }
    // the hull's inside above the car deck (white plating with frames) and the top of the bulwarks
    for (let i = 0; i < zs.length - 1; i++) {
      const z0 = zs[i], z1 = zs[i + 1];
      both((s) => {
        const t0 = Math.min(sheer(z0), z0 > SA && z0 < SF ? DA - SLAB : sheer(z0)), t1 = Math.min(sheer(z1), z1 > SA && z1 < SF ? DA - SLAB : sheer(z1));
        g.quadFacing('carWall', [s * inner(z0), CD, z0], [s * inner(z1), CD, z1], [s * inner(z1), t1, z1], [s * inner(z0), t0, z0], [-s, 0, 0]);
        if (!(z0 >= SA && z1 <= SF)) {
          g.quadFacing('white', [s * inner(z0), sheer(z0), z0], [s * hw(z0), sheer(z0), z0], [s * hw(z1), sheer(z1), z1], [s * inner(z1), sheer(z1), z1], [0, 1, 0]);
        }
      });
    }
    // web frames along the open parts of the car deck
    for (let z = -HL + 1.5; z < HL - 1; z += 2.2) {
      if (z > SA && z < SF) continue;
      both((s) => g.box('carWall', s * (inner(z) - 0.16), s * inner(z), CD, sheer(z) - 0.05, z - 0.08, z + 0.08));
    }
  }
  // the hull stops walkers (on the car deck) and swimmers (outside) alike: no bottom
  for (let i = 0; i < zs.length - 1; i++) both((s) => seg(s * inner(zs[i]), zs[i], s * inner(zs[i + 1]), zs[i + 1], undefined, sheer(zs[i]) > sheer(zs[i + 1]) ? sheer(zs[i]) : sheer(zs[i + 1])));

  // bow: bulwark ends beside the ramp opening, ramp lowered onto the quay, hydraulic posts
  const bowIn = HL - 0.3;
  both((s) => {
    solid('white', s * RAMP.half + s * 0.1, s * hw(HL), CD, DA, bowIn, HL, '', undefined);
    // fairleads and the name on the bulwark
    g?.box('black', s * (hw(HL) - 0.02), s * (hw(HL) + 0.01), 3.95, 4.45, 31.8, 32.3);
    g?.box('black', s * (hw(33) + 0.0), s * (hw(33) + 0.02), 3.95, 4.45, 35.4, 35.9);
  });
  floor(rect(-RAMP.half, RAMP.half, HL - 0.31, HL + 0.01), CD);
  // the ramp's walkable surface is made by Ferry at its current angle (index.ts); here only what is drawn,
  // in hinge coordinates so the whole ramp can pitch about (0, CD, HL)
  if (g && rg) {
    const yA = 0, yB = 0, zA = 0, zB = RAMP.len;   // flat in hinge frame; Ferry pitches it (down angle rests the tip on the quay)
    rg.quadFacing('ramp', [-RAMP.half, yA, zA], [RAMP.half, yA, zA], [RAMP.half, yB, zB], [-RAMP.half, yB, zB], [0, 1, 0]);
    rg.quadFacing('ramp', [-RAMP.half, yA - 0.3, zA], [RAMP.half, yA - 0.3, zA], [RAMP.half, yB - 0.25, zB], [-RAMP.half, yB - 0.25, zB], [0, -1, 0]);
    both((s) => rg.quadFacing('ramp', [s * RAMP.half, yA - 0.3, zA], [s * RAMP.half, yB - 0.25, zB], [s * RAMP.half, yB + 0.2, zB], [s * RAMP.half, yA + 0.2, zA], [s, 0, 0]));
    rg.quadFacing('ramp', [-RAMP.half, yB - 0.25, zB], [RAMP.half, yB - 0.25, zB], [RAMP.half, yB, zB], [-RAMP.half, yB, zB], [0, 0, 1]);
    for (let k = 1; k < 16; k++) {      // anti-skid bars
      const t = k / 16, y = yA + (yB - yA) * t, z = zA + (zB - zA) * t;
      rg.box('rampBar', -RAMP.half + 0.2, RAMP.half - 0.2, y, y + 0.025, z - 0.03, z + 0.03);
    }
    rg.quadFacing('rampStripe', [-0.45, yA + 0.004, zA], [0.45, yA + 0.004, zA], [0.45, yB + 0.004, zB], [-0.45, yB + 0.004, zB], [0, 1, 0]);
    both((s) => {   // curbs
      rg.box('ramp', s * (RAMP.half - 0.12), s * RAMP.half, yA, yA + 0.2, zA, zA + 0.05);
      const cs = (k: number): V3 => [s * (RAMP.half - 0.06), yA + (yB - yA) * k + 0.1, zA + (zB - zA) * k];
      rg.tube('ramp', cs(0), cs(1), 0.09, 4);
      // hydraulic posts and rams
      g.box('white', s * (RAMP.half + 0.25), s * (RAMP.half + 0.95), CD, 7.4, HL - 0.8, HL - 0.05);
      g.box('hullBlue', s * (RAMP.half + 0.2), s * (RAMP.half + 1.0), 7.4, 7.6, HL - 0.85, HL);
      g.tube('chrome', [s * (RAMP.half + 0.5), 6.9, HL - 0.1], [s * (RAMP.half + 0.1), CD + (rampTipY + 0.06 - CD) * 0.55 + 0.25, HL + RAMP.len * 0.55], 0.09, 8);
      g.box('yellow', s * (RAMP.half + 0.25), s * (RAMP.half + 0.95), 7.6, 7.75, HL - 0.6, HL - 0.25);
    });
  }
  both((s) => seg(s * (RAMP.half + 0.25), HL - 0.8, s * (RAMP.half + 0.95), HL - 0.8, undefined, 7.4));

  // the iron base in front of the ramp (#340): a steel plate on a frame of beams and legs, straddling the quay's
  // edge, that the ramp's tip rests on; walkers and cars cross quay -> base -> ramp without a step worth the name
  const baseZ0 = quayEdgeZ - BASE.back, baseZ1 = quayEdgeZ + BASE.front, baseTop = rampTipY + BASE.lift;
  const floorsBeforeBase = floors.length, wallsBeforeBase = walls.length;
  floor(rect(-BASE.half, BASE.half, baseZ0, baseZ1), baseTop);
  if (bg) { const g = bg;
    g.box('iron', -BASE.half, BASE.half, baseTop - 0.14, baseTop, baseZ0, baseZ1);            // the plate
    for (const x of [-BASE.half + 0.3, -1.55, 1.55, BASE.half - 0.3])                        // longitudinal beams
      g.box('ironDark', x - 0.13, x + 0.13, baseTop - 0.58, baseTop - 0.14, baseZ0 + 0.1, baseZ1 - 0.1);
    for (let z = baseZ0 + 0.35; z < baseZ1; z += 1.1)                                        // cross beams
      g.box('ironDark', -BASE.half + 0.15, BASE.half - 0.15, baseTop - 0.5, baseTop - 0.14, z - 0.11, z + 0.11);
    both((s) => {
      for (const z of [baseZ0 + 0.35, quayEdgeZ + 0.4, baseZ1 - 0.35])                       // legs, into the water / on the quay
        g.box('ironDark', s * (BASE.half - 0.45) - 0.14, s * (BASE.half - 0.45) + 0.14, -0.6, baseTop - 0.14, z - 0.14, z + 0.14);
      g.tube('ironDark', [s * (BASE.half - 0.45), 0.05, baseZ0 + 0.35], [s * (BASE.half - 0.45), baseTop - 0.2, quayEdgeZ + 0.4], 0.055, 6);   // braces
      g.tube('ironDark', [s * (BASE.half - 0.45), 0.05, quayEdgeZ + 0.4], [s * (BASE.half - 0.45), baseTop - 0.2, baseZ0 + 0.35], 0.055, 6);
      g.box('iron', s * (BASE.half - 0.16), s * BASE.half, baseTop, baseTop + 0.18, baseZ0, baseZ1);   // kerbs
      g.box('yellow', s * (BASE.half - 0.34), s * (BASE.half - 0.18), baseTop, baseTop + 0.012, baseZ0 + 0.1, baseZ1 - 0.1);
    });
    for (let z = baseZ0 + 0.4; z < baseZ1 - 0.2; z += 0.55)                                  // anti-skid bars, like the ramp's
      g.box('ironDark', -RAMP.half + 0.2, RAMP.half - 0.2, baseTop, baseTop + 0.025, z - 0.03, z + 0.03);
  }
  both((s) => railing([[s * (BASE.half - 0.08), baseZ0 + 0.05], [s * (BASE.half - 0.08), baseZ1 - 0.05]], baseTop, 'ironRail', 1.05, true, bg));
  baseFloors.push(...floors.splice(floorsBeforeBase));
  baseWalls.push(...walls.splice(wallsBeforeBase));

  // stern: the ramp raised, closing the car deck; a deckhouse and bollards
  solid('ramp', -RAMP.half, RAMP.half, CD, CD + 6.0, -HL - 0.45, -HL + 0.05, '', undefined);
  if (g) {
    g.quadFacing('rampStripe', [-0.45, CD + 0.3, -HL + 0.06], [0.45, CD + 0.3, -HL + 0.06], [0.45, CD + 5.8, -HL + 0.06], [-0.45, CD + 5.8, -HL + 0.06], [0, 0, 1]);
    g.box('hullBlue', -RAMP.half - 0.1, RAMP.half + 0.1, CD + 6.0, CD + 6.25, -HL - 0.6, -HL + 0.1);
    both((s) => g.box('white', s * (RAMP.half + 0.1), s * (RAMP.half + 0.75), CD, 6.9, -HL, -HL + 0.6));
  }
  both((s) => solid('white', s * (RAMP.half + 0.1), s * hw(-HL), CD, STERN_SHEER, -HL, -HL + 0.3, '', undefined));
  solid('white', 4.2, 7.0, CD, 4.7, -34.9, -30.6);
  solid('white', -6.9, -5.6, CD, 2.8, -33.4, -31.6);
  if (g) {
    g.box('black', 4.6, 5.4, CD, 3.2, -30.62, -30.55);   // its door
    g.box('hullBlue', 4.1, 7.1, 4.7, 4.85, -35.0, -30.5);
    g.box('black', 7.0, 7.02, 3.0, 3.8, -33.6, -32.0);
  }

  // car deck: blue plating with yellow lanes
  const carRing: Pt[] = [];
  const zz = [-HL + 0.04, ...zs.filter((z) => z > -HL + 0.1 && z < bowIn - 0.05), bowIn];
  for (const z of zz) carRing.push([inner(z), z]);
  for (const z of zz.slice().reverse()) carRing.push([-inner(z), z]);
  floor(carRing, CD);
  if (g) {
    g.flat('carDeck', carRing, CD, true);
    for (const x of [-5.8, -2.9, 0, 2.9, 5.8]) {
      const z0 = Math.abs(x) > 5 ? SF + 0.3 : -HL + 1.2, z1 = Math.abs(x) > 5 ? 27.5 : HL - 1.2;
      g.quadFacing('yellow', [x - 0.06, CD + 0.004, z0], [x + 0.06, CD + 0.004, z0], [x + 0.06, CD + 0.004, z1], [x - 0.06, CD + 0.004, z1], [0, 1, 0]);
    }
    for (const z of [SF + 0.6, SA - 0.6]) g.quadFacing('yellow', [-5.9, CD + 0.004, z - 0.06], [5.9, CD + 0.004, z - 0.06], [5.9, CD + 0.004, z + 0.06], [-5.9, CD + 0.004, z + 0.06], [0, 1, 0]);
  }

  // bow mooring decks, raised along the bulwarks, with a ladder each
  const MOOR = 4.1;
  both((s) => {
    const ring: Pt[] = [];
    for (let z = 28; z <= 37.61; z += 0.8) ring.push([s * inner(z), z]);
    ring.push([s * inner(37.6), 37.6], [s * 5.3, 37.6], [s * 5.3, 28]);
    if (s < 0) ring.reverse();
    floor(ring, MOOR);
    if (g) {
      g.flat('sunDeck', ring, MOOR, true);
      g.quadFacing('white', [s * 5.3, CD, 28], [s * 5.3, CD, 37.6], [s * 5.3, MOOR, 37.6], [s * 5.3, MOOR, 28], [-s, 0, 0]);
      g.quadFacing('white', [s * 5.3, CD, 28], [s * inner(28), CD, 28], [s * inner(28), MOOR, 28], [s * 5.3, MOOR, 28], [0, 0, -1]);
      g.quadFacing('white', [s * 5.3, CD, 37.6], [s * inner(37.6), CD, 37.6], [s * inner(37.6), MOOR, 37.6], [s * 5.3, MOOR, 37.6], [0, 0, 1]);
      for (const z of [30.0, 35.5]) { g.tube('black', [s * 6.6, MOOR, z], [s * 6.6, MOOR + 0.6, z], 0.16, 8, true); g.tube('black', [s * 6.6, MOOR, z + 0.6], [s * 6.6, MOOR + 0.6, z + 0.6], 0.16, 8, true); }
      g.tube('hullBlue', [s * 6.0, MOOR + 0.55, 32.6], [s * 7.0, MOOR + 0.55, 32.6], 0.42, 12, true);   // winch drum
      g.box('hullBlue', s * 5.8, s * 7.2, MOOR, MOOR + 0.3, 32.0, 33.2);
    }
    seg(s * 5.3, 37.6, s * 5.3, 28, undefined, MOOR);
    seg(s * 6.4, 28, s * inner(28), 28, undefined, MOOR);
    seg(s * inner(37.6), 37.6, s * 5.3, 37.6, undefined, MOOR);
    railing([[s * 5.3, 37.5], [s * 5.3, 28.05]], MOOR, 'rail', 1.05, false);
    seg(s * 5.3, 37.5, s * 5.3, 28.05, MOOR, MOOR + 1.05);
    flight(Math.min(s * 5.4, s * 6.4), Math.max(s * 5.4, s * 6.4), 24.6, 28.0, CD, MOOR);
    seg(s * 5.4, 24.6, s * 5.4, 28, CD, MOOR + 1.0);
    seg(s * 6.4, 24.6, s * 6.4, 28, CD, MOOR + 1.0);
  });
  spots.bowDeck = [0, CD, 30];
  spots.quay = [1.45, rampTipY, HL + RAMP.len + 6];
  spots.mooring = [6.5, MOOR, 33];

  // ------------------------------------------------------------------ superstructure shell
  // stair towers in the side casings: forward pair car deck -> A -> B, aft pair car deck -> A -> B -> sun deck
  const XA = 6.1, XB = IN;
  const towers = [
    { z0: 8.0, z1: 13.0, levels: [CD, DA, DB] },
    { z0: -21.0, z1: -26.0, levels: [CD, DA, DB, SUN] },
  ];
  const holeAt = (level: number): Pt[][] => {
    const out: Pt[][] = [];
    for (const t of towers) {
      if (!t.levels.includes(level) || level === t.levels[0]) continue;
      const dir = Math.sign(t.z1 - t.z0), zs0 = t.z0 + dir * 1.0;
      both((s) => out.push(rect(s * XA, s * XB, zs0, t.z1)));
    }
    return out;
  };

  // deck A: floor (red carpet), the car deck's deckhead underneath with beams and lights
  const shellRing = rect(-IN, IN, SA + 0.15, SF);
  slab(shellRing, DA, holeAt(DA), 'carpet', 'deckhead');
  // deck B
  slab(shellRing, DB, holeAt(DB), 'carpet2', 'ceiling');
  // sun deck (roof of deck B)
  slab(rect(-IN, IN, SA + 0.15, BZ0), SUN, holeAt(SUN), 'sunDeck', 'ceiling');
  if (g) {
    g.flat('ceiling', rect(-IN, IN, BZ0, SF), SUN - SLAB, false);
    // slab edges at the front and the back of the superstructure
    for (const [y, top] of [[DA, 'white'], [DB, 'white'], [SUN, 'white']] as [number, string][]) {
      g.quadFacing(top, [-HB, y - SLAB, SF], [HB, y - SLAB, SF], [HB, y, SF], [-HB, y, SF], [0, 0, 1]);
      g.quadFacing(top, [-HB, y - SLAB, SA], [HB, y - SLAB, SA], [HB, y, SA], [-HB, y, SA], [0, 0, -1]);
    }
    // deckhead beams and strip lights over the car deck
    for (let z = SA + 1.6; z < SF - 0.5; z += 2.4) {
      g.box('beam', -IN, IN, DA - SLAB - 0.42, DA - SLAB, z - 0.1, z + 0.1);
      if (Math.round((z - SA) / 2.4) % 2 === 0) for (const x of [-4.4, -1.5, 1.5, 4.4]) g.box('lamp', x - 0.08, x + 0.08, DA - SLAB - 0.12, DA - SLAB - 0.02, z + 0.4, z + 1.6);
    }
    for (const x of [-7.6, -7.2, 7.2, 7.6]) g.tube('pipe', [x, DA - SLAB - 0.2, SA + 0.3], [x, DA - SLAB - 0.2, SF - 0.3], 0.07, 6);
  }

  // outer walls of decks A and B, both sides: window bays as measured on the photos (metres from the bow)
  const fromBow = (d: number) => HL - d;
  const bays: [number, number][] = [[24.9, 29.7], [30.5, 35.5], [36.1, 41.1], [47.3, 52.3], [52.9, 57.7], [58.3, 63.1]];
  const winA: Hole[] = [];
  for (const [d0, d1] of bays) {
    const z0 = fromBow(d1), z1 = Math.min(fromBow(d0), 13.4);
    const n = Math.round((z1 - z0) / 1.25), w = (z1 - z0) / n;
    for (let k = 0; k < n; k++) winA.push({ a: z0 - SA + k * w + 0.05, b: z0 - SA + (k + 1) * w - 0.05, v0: DA + 0.7, v1: DA + 2.2, glass: true });
  }
  const winB: Hole[] = [];
  for (let k = 0; k <= 36; k++) { const zc = 13.4 - k * 1.08; winB.push({ a: zc - 0.36 - SA, b: zc + 0.36 - SA, v0: DB + 0.6, v1: DB + 1.9, glass: true }); }
  both((s) => {
    // walls run aft -> forward on the port side (facing +x), forward -> aft on starboard
    const p = (zA: number, zB: number, y0: number, y1: number, holes: Hole[]) => {
      if (s > 0) wall(HB - 0.075, zA, HB - 0.075, zB, y0, y1, holes, 'white', 'interior');
      else { const Lw = zB - zA; wall(-HB + 0.075, zB, -HB + 0.075, zA, y0, y1, holes.map((o) => ({ ...o, a: Lw - o.b, b: Lw - o.a })), 'white', 'interior'); }
    };
    p(SA, SF, DA, DB - SLAB, winA);
    p(SA, SF, DB - SLAB, DB, []);
    p(SA, SF, DB, SUN - SLAB, winB);
    p(SA, SF, SUN - SLAB, SUN + 0.12, []);
  });

  // deck A front: two open recesses (with the doors into the lounge) either side of a central pier
  const RZ = 13.6;
  both((s) => {
    const xo = s > 0 ? [0.8, 7.0] : [-7.0, -0.8];
    // recess back wall with a door and windows, facing forward
    const x0 = s > 0 ? xo[0] : xo[0], x1 = s > 0 ? xo[1] : xo[1];
    const Lw = x1 - x0;
    const doorA = s > 0 ? 3.2 - 0.8 : Lw - (4.6 - 0.8);
    const holes: Hole[] = [{ a: doorA, b: doorA + 1.4, v0: DA, v1: DA + 2.1, glass: false }];
    for (const c of s > 0 ? [1.4, 5.6] : [Lw - 1.4, Lw - 5.6]) holes.push({ a: c - 0.5, b: c + 0.5, v0: DA + 0.9, v1: DA + 2.1, glass: true });
    // travelling -x -> +x at z = RZ faces -z; the recess (outside) is at +z: walk +x -> -x
    wall(x1, RZ, x0, RZ, DA, DB - SLAB, holes.map((o) => ({ ...o, a: Lw - o.b, b: Lw - o.a })), 'white', 'interior');
    // recess sides and fronts of the solid blocks
    // the sides of the recess, facing into it
    if (s > 0) { wall(7.0, SF, 7.0, RZ, DA, DB - SLAB, [], 'white', null, 0.1); wall(0.8, RZ, 0.8, SF, DA, DB - SLAB, [], 'white', null, 0.1); }
    else { wall(-7.0, RZ, -7.0, SF, DA, DB - SLAB, [], 'white', null, 0.1); wall(-0.8, SF, -0.8, RZ, DA, DB - SLAB, [], 'white', null, 0.1); }
    g?.flat('sunDeck', rect(s * 0.8, s * 7.0, RZ, SF), DA + 0.003, true);
    railing([[s * 0.9, SF - 0.1], [s * 6.9, SF - 0.1]], DA);
    if (g) {
      g.box('white', s * 7.0, s * HB, DA, DB - SLAB, SF - 0.15, SF);
      g.box('white', -0.8 * s, 0, DA, DB - SLAB, SF - 0.15, SF, 'x0');
      g.box('interior', s * 7.0, s * IN, DA, DB - SLAB, RZ - 0.1, RZ);    // back of the block, seen from the lounge
      g.box('lamp', s * 3.4, s * 4.4, DB - SLAB - 0.03, DB - SLAB - 0.01, 14.7, 15.5);
    }
    seg(s * 7.0, RZ, s * IN, RZ, DA, DB);
  });
  spots.recess = [4, DA, 15.5];

  // deck B front: windows looking forward over the bow
  {
    const holes: Hole[] = [];
    for (const c of [-6.1, -3.65, -1.2, 1.2, 3.65, 6.1]) holes.push({ a: c - 0.95 + HB, b: c + 0.95 + HB, v0: DB + 0.65, v1: DB + 1.95, glass: true });
    wall(HB, SF - 0.075, -HB, SF - 0.075, DB - SLAB, SUN, holes.map((o) => ({ ...o, a: 2 * HB - o.b, b: 2 * HB - o.a })), 'white', 'interior');
  }
  // aft walls of A and B
  for (const [y0, y1, v0, v1] of [[DA, DB - SLAB, DA + 0.7, DA + 2.2], [DB - SLAB, SUN, DB + 0.6, DB + 1.9]]) {
    const holes: Hole[] = [];
    for (const c of [-4.6, -2.3, 0, 2.3, 4.6]) holes.push({ a: c - 0.8 + HB, b: c + 0.8 + HB, v0, v1, glass: true });
    wall(-HB, SA + 0.075, HB, SA + 0.075, y0, y1, holes, 'white', 'interior');
  }

  // ------------------------------------------------------------------ stair towers
  for (const t of towers) {
    const dir = Math.sign(t.z1 - t.z0);
    const zS = t.z0 + dir * 1.0, zE = t.z1 - dir * 1.1;
    both((s) => {
      const xa = s * XA, xb = s * XB, xm = s * ((XA + XB) / 2);
      const lo = (p: number, q: number) => Math.min(p, q), hi = (p: number, q: number) => Math.max(p, q);
      for (let i = 0; i < t.levels.length - 1; i++) {
        const y0 = t.levels[i], y1 = t.levels[i + 1], ym = (y0 + y1) / 2;
        const inb: [number, number] = [lo(xa, xm - s * 0.06), hi(xa, xm - s * 0.06)], outb: [number, number] = [lo(xm + s * 0.06, xb), hi(xm + s * 0.06, xb)];
        flight(inb[0], inb[1], zS, zE, y0, ym);
        flight(outb[0], outb[1], zE, zS, ym, y1);
        // half landing at the far end
        floor(rect(xa, xb, zE, t.z1), ym);
        if (g) {
          g.box('tread', lo(xa, xb), hi(xa, xb), ym - 0.06, ym, lo(zE, t.z1), hi(zE, t.z1));
          g.box('stairs', lo(xa, xb), hi(xa, xb), ym - 0.22, ym - 0.06, lo(zE, t.z1), hi(zE, t.z1));
        }
        // central wall between the two flights
        const wallTop = i === t.levels.length - 2 ? y1 + 1.0 : y1;
        g?.box('interior', xm - 0.05, xm + 0.05, y0, wallTop, lo(zS, zE), hi(zS, zE));
        seg(xm, zS, xm, zE, y0, wallTop);
        // the bulkhead at the far end
        const roof = y1 + (i === t.levels.length - 2 && y1 === SUN ? 2.4 : 0);
        g?.box('interior', lo(xa, xb), hi(xa, xb), y0, roof, dir > 0 ? t.z1 : t.z1 - 0.12, dir > 0 ? t.z1 + 0.12 : t.z1);
        seg(xa, t.z1, xb, t.z1, y0, roof);
      }
      // the casing on the car deck: door from the lanes into the stairwell
      {
        const zA = lo(t.z0, t.z1), zB = hi(t.z0, t.z1), Lw = zB - zA;
        const dA = lo(t.z0, zS) - zA + 0.08, dB = hi(t.z0, zS) - zA - 0.08;
        // walls run so that their outer face looks at the car lanes (-x on port, +x on starboard)
        if (s > 0) wall(xa, zB, xa, zA, CD, DA - SLAB, [{ a: Lw - dB, b: Lw - dA, v0: CD, v1: CD + 2.1 }], 'carWall', 'stairWall');
        else wall(xa, zA, xa, zB, CD, DA - SLAB, [{ a: dA, b: dB, v0: CD, v1: CD + 2.1 }], 'carWall', 'stairWall');
        const zEnd = t.z0;
        const towards = dir > 0 ? -1 : 1;  // the casing's end wall faces away from the stairs
        if (s * towards < 0) wall(xa, zEnd, xb, zEnd, CD, DA - SLAB, [], 'carWall', 'stairWall');
        else wall(xb, zEnd, xa, zEnd, CD, DA - SLAB, [], 'carWall', 'stairWall');
        g?.box('signGreen', xa - s * 0.03, xa - s * 0.01, CD + 2.25, CD + 2.55, lo(t.z0, zS) + 0.2, hi(t.z0, zS) - 0.2);
      }
      // upper levels: glass balustrade along the stairwell; at the top a rail across the rising flight's gap
      for (const y of t.levels.slice(1)) {
        const top = y === t.levels[t.levels.length - 1];
        railing([[xa, zS], [xa, t.z1]], y, 'balustrade', 1.05);
        if (g) g.quadFacing('glass', [xa, y + 0.1, zS], [xa, y + 0.1, t.z1], [xa, y + 1.0, t.z1], [xa, y + 1.0, zS], [-s, 0, 0]);
        if (top) railing([[xa, zS], [xm, zS]], y, 'balustrade', 1.05);
      }
      // aft towers end in a companionway on the sun deck, its door facing forward
      if (t.levels[t.levels.length - 1] === SUN) {
        const zA = lo(t.z0, t.z1), zB = hi(t.z0, t.z1), H = SUN + 2.4;
        if (s > 0) wall(xa, zB, xa, zA, SUN, H, [], 'white', 'stairWall');
        else wall(xa, zA, xa, zB, SUN, H, [], 'white', 'stairWall');
        const W = XB - XA;
        const door: Hole = { a: 0.35, b: W - 0.35, v0: SUN, v1: SUN + 2.05 };
        if (s > 0) wall(xb, t.z0, xa, t.z0, SUN, H, [door], 'white', 'stairWall');
        else wall(xa, t.z0, xb, t.z0, SUN, H, [door], 'white', 'stairWall');
        if (g) {
          g.box('white', lo(xa, xb) - 0.1, hi(xa, xb) + 0.15, H, H + 0.15, zA - 0.1, zB + 0.1);
          g.box('white', lo(s * XB, s * HB), hi(s * XB, s * HB), SUN, H, zA, zB);
        }
      }
    });
  }
  spots.fwdStairBottom = [-(XA + 0.6), CD, 8.5];
  spots.aftStairBottom = [-(XA + 0.6), CD, -21.5];

  // car deck casings around the engine uptakes, under the funnel
  both((s) => {
    solid('carWall', s * XA, s * IN, CD, DA - SLAB, -9.2, 1.6);
    if (g) {
      g.box('black', s * (XA - 0.02), s * XA, CD, CD + 2.0, -4.5, -3.6);
      g.box('red', s * (XA - 0.08), s * (XA - 0.02), CD + 1.2, CD + 1.75, -6.5, -6.0);    // fire hose box
    }
  });

  // ------------------------------------------------------------------ lounges
  // central core on A and B: toilets, the bar's back on A
  for (const [y0, y1] of [[DA, DB - SLAB], [DB, SUN - SLAB]]) {
    solid('interior', -1.8, 1.8, y0, y1, -9.0, -2.5);
    if (g) both((s) => { g.box('door', s * 1.8, s * 1.83, y0, y0 + 2.05, -7.6, -6.8); g.box('signBlue', s * 1.83, s * 1.85, y0 + 2.12, y0 + 2.35, -7.5, -6.9); });
  }
  // bar on deck A
  solid('bar', -2.6, 2.6, DA, DA + 1.1, -1.9, -1.3);
  if (g) {
    g.box('wood', -2.7, 2.7, DA + 1.1, DA + 1.16, -1.95, -1.2);
    g.box('shelf', -1.7, 1.7, DA + 0.9, DA + 2.0, -2.5, -2.3);
    g.box('screen', -1.4, -0.6, DA + 1.25, DA + 1.75, -2.31, -2.29);
    g.box('chrome', 0.2, 0.9, DA + 1.0, DA + 1.45, -2.45, -2.05);    // coffee machine
    g.box('signBlue', -1.2, 1.2, DB - SLAB - 0.55, DB - SLAB - 0.15, -1.98, -1.94);
    for (const x of [-2.0, -1.0, 0, 1.0, 2.0]) g.tube('chrome', [x, DA, -0.95], [x, DA + 0.75, -0.95], 0.03, 5, true);
    for (const x of [-2.0, -1.0, 0, 1.0, 2.0]) g.tube('seatBase', [x, DA + 0.75, -0.95], [x, DA + 0.82, -0.95], 0.2, 10, true);
  }
  spots.bar = [0, DA, -0.3];

  /** an armchair facing +z (f = 1) or -z (f = -1) at (x, z) on floor y */
  const seat = (x: number, z: number, y: number, f: 1 | -1, back = 'seatBack') => {
    if (!g) return;
    g.box('seatBase', x - 0.27, x + 0.27, y + 0.18, y + 0.45, z - 0.25, z + 0.25);
    g.box(back, x - 0.27, x + 0.27, y + 0.4, y + 1.12, z - f * 0.25 - 0.06, z - f * 0.25 + 0.06);
    g.box('wood', x - 0.3, x - 0.25, y + 0.2, y + 0.65, z - 0.25, z + 0.2);
    g.box('wood', x + 0.25, x + 0.3, y + 0.2, y + 0.65, z - 0.25, z + 0.2);
    g.box('chrome', x - 0.2, x + 0.2, y, y + 0.18, z - 0.15, z + 0.15);
  };
  /** a row of n armchairs from x0 (to +x), one collider for the row */
  const row = (x0: number, n: number, z: number, y: number, f: 1 | -1, back?: string) => {
    for (let k = 0; k < n; k++) seat(x0 + 0.3 + k * 0.6, z, y, f, back);
    const x1 = x0 + n * 0.6;
    seg(x0, z - 0.32, x1, z - 0.32, y, y + 1.12); seg(x1, z - 0.32, x1, z + 0.32, y, y + 1.12);
    seg(x1, z + 0.32, x0, z + 0.32, y, y + 1.12); seg(x0, z + 0.32, x0, z - 0.32, y, y + 1.12);
  };
  const table = (x: number, z: number, y: number, chairs = true) => {
    g?.tube('chrome', [x, y, z], [x, y + 0.72, z], 0.04, 6);
    g?.tube('tableTop', [x, y + 0.72, z], [x, y + 0.75, z], 0.42, 14, true);
    circles.push({ x, z, r: 0.42, top: y + 0.75, bottom: y });
    if (!chairs) return;
    for (const [dx, dz] of [[0.75, 0], [-0.75, 0], [0, 0.75], [0, -0.75]]) {
      const cx = x + dx, cz = z + dz;
      if (g) {
        g.box('seatBack', cx - 0.22, cx + 0.22, y + 0.42, y + 0.48, cz - 0.22, cz + 0.22);
        const bx = cx + Math.sign(dx) * 0.2, bz = cz + Math.sign(dz) * 0.2;
        if (dx) g.box('seatBack', bx - 0.03, bx + 0.03, y + 0.48, y + 0.95, cz - 0.22, cz + 0.22);
        else g.box('seatBack', cx - 0.22, cx + 0.22, y + 0.48, y + 0.95, bz - 0.03, bz + 0.03);
        for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [0.18, 0.18], [-0.18, 0.18]]) g.tube('chrome', [cx + lx, y, cz + lz], [cx + lx, y + 0.42, cz + lz], 0.015, 4);
      }
      circles.push({ x: cx, z: cz, r: 0.25, top: y + 0.95, bottom: y });
    }
  };
  /** a bay of two sofas facing each other across a table, against the side wall */
  const bay = (s: 1 | -1, zc: number, y: number) => {
    for (const f of [1, -1] as const) for (const x of [6.95, 7.75]) seat(s * x, zc - f * 0.85, y, f);
    g?.box('tableTop', s * 6.75, s * 8.1, y + 0.7, y + 0.74, zc - 0.35, zc + 0.35);
    g?.box('chrome', s * 7.35, s * 7.5, y, y + 0.7, zc - 0.05, zc + 0.05);
    const x0 = Math.min(s * 6.6, s * IN), x1 = Math.max(s * 6.6, s * IN);
    seg(s * 6.6, zc - 1.15, s * 6.6, zc + 1.15, y, y + 1.12);
    seg(x0, zc - 1.15, x1, zc - 1.15, y, y + 1.12);
    seg(x0, zc + 1.15, x1, zc + 1.15, y, y + 1.12);
  };

  // deck A: tables in front of the bar, rows of armchairs facing forward, bays along the windows
  for (const z of [0.9, 3.1, 5.3]) for (const x of [-4.4, -2.0, 2.0, 4.4]) table(x, z, DA);
  for (let z = 10.0; z <= 12.6; z += 1.05) both((s) => row(s > 0 ? 0.6 : -5.4, 8, z, DA, 1));
  for (let z = -11.0; z >= -19.5; z -= 1.05) both((s) => row(s > 0 ? 0.5 : -5.3, 8, z, DA, 1));
  for (const zc of [2.9, 5.6, -11.5, -14.4, -17.3]) both((s) => bay(s, zc, DA));
  spots.deckA = [0, DA, 7.0];
  // lights in the ceiling of A and B
  if (g) for (const y of [DB - SLAB - 0.01, SUN - SLAB - 0.01]) for (let z = SA + 2.5; z < SF - 1.5; z += 3.2) for (const x of [-5.5, -1.8, 1.8, 5.5]) g.box('light', x - 0.6, x + 0.6, y - 0.02, y, z - 0.35, z + 0.35);
  // pillars
  for (const y0 of [DA, DB]) for (const z of [-9.7, 7.4]) both((s) => { g?.tube('interior', [s * 3.0, y0, z], [s * 3.0, y0 + 2.6, z], 0.12, 10); circles.push({ x: s * 3.0, z, r: 0.12, top: y0 + 2.6, bottom: y0 }); });

  // deck B: rows of armchairs across, a panoramic row at the front, bays along the windows
  for (let z = 15.2; z >= 14.1; z -= 1.05) both((s) => row(s > 0 ? 0.6 : -6.0, 9, z, DB, 1, 'seatBack2'));
  for (let z = 12.6; z >= 10.0; z -= 1.05) both((s) => row(s > 0 ? 0.6 : -5.4, 8, z, DB, 1, 'seatBack2'));
  for (let z = 6.3; z >= -1.2; z -= 1.05) both((s) => row(s > 0 ? 0.6 : -5.4, 8, z, DB, 1, 'seatBack2'));
  for (let z = -10.4; z >= -19.8; z -= 1.05) both((s) => row(s > 0 ? 0.6 : -5.4, 8, z, DB, 1, 'seatBack2'));
  for (const zc of [3.0, -11.5, -14.4, -17.3]) both((s) => bay(s, zc, DB));
  spots.deckB = [0, DB, 8.5];

  // ------------------------------------------------------------------ sun deck
  // railings round the edge
  // (round the companionways of the aft stairs)
  railing([[IN - 0.02, BZ0 - 0.05], [IN - 0.02, -20.95]], SUN, 'rail', 1.1);
  railing([[IN - 0.02, -26.05], [IN - 0.02, SA + 0.2], [-IN + 0.02, SA + 0.2], [-IN + 0.02, -26.05]], SUN, 'rail', 1.1);
  railing([[-IN + 0.02, -20.95], [-IN + 0.02, BZ0 - 0.05]], SUN, 'rail', 1.1);
  // funnel house and funnel (white, blue top, the D of Delcomar)
  solid('white', -3.2, 3.2, SUN, 13.4, -9.2, 1.6);
  if (g) {
    g.box('white', -1.5, 1.5, 13.4, 16.9, -6.2, -1.2);
    g.box('funnelBlue', -1.55, 1.55, 16.9, 17.7, -6.25, -1.15);
    g.box('black', -0.9, 0.9, 17.7, 17.75, -5.6, -1.8);
    for (const x of [-0.5, 0.5]) g.tube('black', [x, 17.5, -4.6], [x, 18.3, -4.8], 0.22, 10, true);
    both((s) => decals.push({ key: 'logo', corners: s > 0
      ? [[1.51, 14.5, -1.4], [1.51, 14.5, -6.0], [1.51, 16.7, -6.0], [1.51, 16.7, -1.4]]
      : [[-1.51, 14.5, -6.0], [-1.51, 14.5, -1.4], [-1.51, 16.7, -1.4], [-1.51, 16.7, -6.0]] }));
    both((s) => {
      g.box('door', s * 3.2, s * 3.23, SUN, SUN + 2.0, -3.0, -2.1);
      g.box('red', s * 3.2, s * 3.26, SUN + 1.4, SUN + 2.1, -7.6, -6.3);       // life-saving equipment box
    });
    g.box('white', -1.0, 1.0, 13.4, 14.0, -8.6, -7.0);
  }
  // shelter over the aft sun deck, liferafts on its roof, aft mast
  const SH = 13.1;
  if (g) {
    g.box('white', -5.6, 5.6, SH, SH + 0.15, -20.5, -10.2);
    for (const z of [-20.3, -17.1, -13.6, -10.4]) both((s) => g.tube('white', [s * 5.45, SUN, z], [s * 5.45, SH, z], 0.08, 8));
    for (const [x, z] of [[-3.5, -12.5], [-3.5, -14.3], [3.5, -12.5], [3.5, -14.3]]) {
      g.tube('liferaft', [x - 0.7, SH + 0.55, z], [x + 0.7, SH + 0.55, z], 0.38, 12, true);
      g.box('stairs', x - 0.8, x + 0.8, SH + 0.15, SH + 0.2, z - 0.4, z + 0.4);
    }
    g.tube('white', [0, SH, -18.9], [0, 21.3, -18.9], 0.18, 10);
    g.box('white', -0.9, 0.9, 16.0, 16.15, -19.6, -18.2);
    g.box('radar', -1.6, 1.6, 16.7, 16.8, -19.0, -18.8);
    g.tube('white', [0, 16.15, -18.9], [0, 16.7, -18.9], 0.06, 6);
    g.box('white', -0.7, 0.7, 19.5, 19.6, -18.95, -18.85);
    for (const x of [-0.7, 0.7]) g.box('lampWhite', x - 0.06, x + 0.06, 19.6, 19.8, -18.96, -18.84);
    g.box('lampWhite', -0.08, 0.08, 21.3, 21.5, -18.98, -18.82);
  }
  // benches under the shelter and along the funnel house
  const bench = (x: number, z: number, along: boolean, len = 2.4) => {
    const hx = along ? 0.25 : len / 2, hz = along ? len / 2 : 0.25;
    g?.box('wood', x - hx, x + hx, SUN + 0.42, SUN + 0.47, z - hz, z + hz);
    if (g) for (const k of [-0.38, 0.38]) {
      const lx = x + (along ? 0 : k * len), lz = z + (along ? k * len : 0);
      g.box('chrome', lx - (along ? 0.2 : 0.04), lx + (along ? 0.2 : 0.04), SUN, SUN + 0.42, lz - (along ? 0.04 : 0.2), lz + (along ? 0.04 : 0.2));
    }
    seg(x - hx, z - hz, x + hx, z - hz, SUN, SUN + 0.47); seg(x + hx, z - hz, x + hx, z + hz, SUN, SUN + 0.47);
    seg(x + hx, z + hz, x - hx, z + hz, SUN, SUN + 0.47); seg(x - hx, z + hz, x - hx, z - hz, SUN, SUN + 0.47);
  };
  for (const z of [-11.6, -14.6, -17.6]) for (const x of [-3.0, 3.0]) bench(x, z, false, 3.2);
  both((s) => { bench(s * 4.2, -6.0, true, 3.0); bench(s * 7.6, -15.5, true, 3.6); bench(s * 7.6, -2.0, true, 3.0); });
  // liferaft racks by the bridge, the rescue boat on the port side
  both((s) => {
    for (const z of [8.9, 10.0, 11.1]) g?.tube('liferaft', [s * 6.9, SUN + 0.6, z], [s * 8.1, SUN + 0.6, z], 0.33, 12, true);
    solid('stairs', s * 6.75, s * 8.25, SUN, SUN + 0.25, 8.4, 11.6);
    seg(s * 6.75, 8.4, s * 6.75, 11.6, SUN, SUN + 1.0);
  });
  if (g) {
    // rescue boat in its cradle, with the davit
    const bx = 6.5, b0 = 2.4, b1 = 6.9, by = SUN + 0.9;
    g.box('orange', bx - 0.85, bx + 0.85, by, by + 0.55, b0 + 0.3, b1 - 0.4);
    g.box('orange', bx - 0.6, bx + 0.6, by - 0.25, by, b0 + 0.5, b1 - 0.6);
    g.box('orange', bx - 0.5, bx + 0.5, by, by + 0.5, b1 - 0.4, b1);
    g.box('white', bx - 0.75, bx + 0.75, by + 0.55, by + 0.62, b0 + 0.4, b1 - 0.9);
    g.box('black', bx - 0.3, bx + 0.3, by + 0.62, by + 1.0, b1 - 1.8, b1 - 1.2);
    for (const z of [b0 + 0.8, b1 - 1.0]) g.box('stairs', bx - 0.7, bx + 0.7, SUN, by - 0.2, z - 0.1, z + 0.1);
    g.tube('white', [bx - 1.6, SUN, 4.6], [bx - 1.6, SUN + 3.2, 4.6], 0.12, 8);
    g.tube('white', [bx - 1.6, SUN + 3.2, 4.6], [bx, SUN + 3.0, 4.6], 0.1, 8);
    g.tube('black', [bx, SUN + 3.0, 4.6], [bx, by + 0.62, 4.6], 0.015, 4);
  }
  solid('white', 5.6, 7.4, SUN, SUN + 1.6, 2.4, 6.9, 'x0x1y0y1z0z1');
  circles.push({ x: 4.9, z: 4.6, r: 0.15, top: SUN + 3.2, bottom: SUN });
  spots.sunDeck = [0, SUN, -15.5];

  // ------------------------------------------------------------------ bridge
  // lower level (officers, closed) on the sun deck, the overhang down to 10.1 in front of the superstructure
  solid('white', -HB, HB, SUN, BR - SLAB, BZ0, BZ1, '', SUN);
  if (g) {
    g.box('white', -HB, HB, 10.1, SUN, SF, BZ1);
    both((s) => { for (const z of [14.6, 16.4]) g.tube('frame', [s * (HB + 0.01), 12.0, z], [s * (HB + 0.01), 12.0, z], 0.25, 12, true); });
    for (const z of [14.6, 16.4]) both((s) => g.box('glass', s * HB, s * (HB + 0.015), 11.8, 12.3, z - 0.25, z + 0.25));
  }
  // bridge floor, walls with the windows all round, roof
  floor(rect(-BW + 0.15, BW - 0.15, BZ0 + 0.15, BZ1 - 0.15), BR);
  if (g) {
    g.box('white', -BW, BW, BR - SLAB, BR, BZ0, BZ1, 'y1');
    g.flat('bridgeFloor', rect(-BW + 0.15, BW - 0.15, BZ0 + 0.15, BZ1 - 0.15), BR, true);
    g.box('white', -BW - 0.15, BW + 0.15, BR_ROOF - 0.25, BR_ROOF, BZ0 - 0.1, BZ1 + 0.45);
    g.flat('ceiling', rect(-BW + 0.15, BW - 0.15, BZ0 + 0.15, BZ1 - 0.15), BR_ROOF - 0.26, false);
    g.box('funnelBlue', -BW - 0.16, BW + 0.16, BR_ROOF - 0.12, BR_ROOF + 0.02, BZ1 + 0.1, BZ1 + 0.46);
    // the windscreen leans out at the top, as on the photos
    g.box('white', -BW, BW, BR, BR + 0.95, BZ1 - 0.15, BZ1);
    for (let k = 0; k < 12; k++) {
      const x0 = -BW + 0.2 + k * ((2 * BW - 0.4) / 12), x1 = x0 + (2 * BW - 0.4) / 12;
      g.quadFacing('glass', [x0 + 0.04, BR + 0.95, BZ1 - 0.08], [x1 - 0.04, BR + 0.95, BZ1 - 0.08], [x1 - 0.04, BR_ROOF - 0.3, BZ1 + 0.3], [x0 + 0.04, BR_ROOF - 0.3, BZ1 + 0.3], [0, 0, 1]);
      g.quadFacing('frame', [x0 - 0.04, BR + 0.95, BZ1 - 0.08], [x0 + 0.04, BR + 0.95, BZ1 - 0.08], [x0 + 0.04, BR_ROOF - 0.3, BZ1 + 0.3], [x0 - 0.04, BR_ROOF - 0.3, BZ1 + 0.3], [0, 0, 1]);
    }
    g.box('frame', -BW, BW, BR_ROOF - 0.32, BR_ROOF - 0.25, BZ1 - 0.1, BZ1 + 0.4);
  }
  seg(-BW + 0.15, BZ1 - 0.15, BW - 0.15, BZ1 - 0.15, BR, BR_ROOF);
  both((s) => {
    const holes: Hole[] = [];
    const Lw = BZ1 - BZ0, n = 3, pitch = (Lw - 0.5) / n;   // three side windows a side, as on the photo
    for (let k = 0; k < n; k++) { const a = 0.3 + k * pitch; holes.push({ a, b: a + pitch - 0.2, v0: BR + 0.95, v1: BR + 2.5, glass: true }); }
    if (s > 0) wall(BW - 0.075, BZ0, BW - 0.075, BZ1, BR, BR_ROOF - 0.25, holes, 'white', 'interior');
    else wall(-BW + 0.075, BZ1, -BW + 0.075, BZ0, BR, BR_ROOF - 0.25, holes.map((o) => ({ ...o, a: Lw - o.b, b: Lw - o.a })), 'white', 'interior');
  });
  {
    const holes: Hole[] = [{ a: BW - 0.5, b: BW + 0.5, v0: BR, v1: BR + 2.05 }];
    for (const c of [-6.5, -3.5, 3.5, 6.5]) holes.push({ a: BW + c - 0.6, b: BW + c + 0.6, v0: BR + 1.0, v1: BR + 2.2, glass: true });
    wall(-BW, BZ0 + 0.075, BW, BZ0 + 0.075, BR, BR_ROOF - 0.25, holes, 'white', 'interior');
  }
  // consoles: the main desk under the windscreen, the steering stand, chairs, chart table, wings
  solid('console', -6.5, 6.5, BR, BR + 1.0, BZ1 - 1.05, BZ1 - 0.2);
  solid('console', -0.45, 0.45, BR, BR + 1.15, BZ1 - 2.2, BZ1 - 1.6);
  solid('console', -8.6, -7.6, BR, BR + 1.0, BZ1 - 1.6, BZ1 - 0.3);
  solid('console', 7.6, 8.6, BR, BR + 1.0, BZ1 - 1.6, BZ1 - 0.3);
  solid('wood', -4.0, -2.4, BR, BR + 0.95, BZ0 + 0.3, BZ0 + 1.2);
  if (g) {
    g.quadFacing('consoleTop', [-6.5, BR + 1.0, BZ1 - 1.05], [6.5, BR + 1.0, BZ1 - 1.05], [6.5, BR + 1.12, BZ1 - 0.2], [-6.5, BR + 1.12, BZ1 - 0.2], [0, 1, -0.3]);
    for (const x of [-5.3, -3.6, -1.9, 1.9, 3.6, 5.3]) g.quadFacing('screen', [x - 0.55, BR + 1.03, BZ1 - 0.95], [x + 0.55, BR + 1.03, BZ1 - 0.95], [x + 0.55, BR + 1.1, BZ1 - 0.45], [x - 0.55, BR + 1.03 + 0.07, BZ1 - 0.45], [0, 1, -0.4]);
    for (const x of [-4.4, 4.4]) g.box('screen', x - 0.5, x + 0.5, BR + 1.12, BR + 1.6, BZ1 - 0.4, BZ1 - 0.36);
    g.tube('black', [0, BR + 1.15, BZ1 - 1.9], [0, BR + 1.35, BZ1 - 1.98], 0.03, 6);
    g.tube('black', [-0.25, BR + 1.35, BZ1 - 1.98], [0.25, BR + 1.35, BZ1 - 1.98], 0.04, 6);
    g.box('chrome', -0.1, 0.1, BR + 1.15, BR + 1.4, BZ1 - 1.75, BZ1 - 1.65);
    g.box('chartTable', -3.95, -2.45, BR + 0.95, BR + 0.97, BZ0 + 0.35, BZ0 + 1.15);
  }
  for (const x of [-1.6, 1.6]) {
    if (g) {
      g.tube('chrome', [x, BR, BZ1 - 1.9], [x, BR + 0.6, BZ1 - 1.9], 0.05, 6);
      g.box('seatBase', x - 0.32, x + 0.32, BR + 0.6, BR + 0.78, BZ1 - 2.2, BZ1 - 1.6);
      g.box('seatBase', x - 0.32, x + 0.32, BR + 0.78, BR + 1.45, BZ1 - 2.3, BZ1 - 2.18);
    }
    circles.push({ x, z: BZ1 - 1.9, r: 0.35, top: BR + 1.45, bottom: BR });
  }
  spots.bridge = [0, BR, (BZ0 + BZ1) / 2];
  // fore mast: a raked tower against the wheelhouse's back, over the stair landing (its foot 2.3 m above it), with the
  // radar platform at the roof's height plus 1.7 m and the pole with the masthead light (GB_Conte4.jpg)
  if (g) {
    const tower = (y0: number, y1: number, b: [number, number, number], t: [number, number, number]) => {
      // b, t: half width, aft z, fore z at the foot and at the top
      const P = (w: number, z: number, y: number): V3 => [w, y, z];
      const fb = [P(-b[0], b[1], y0), P(b[0], b[1], y0), P(b[0], b[2], y0), P(-b[0], b[2], y0)];
      const ft = [P(-t[0], t[1], y1), P(t[0], t[1], y1), P(t[0], t[2], y1), P(-t[0], t[2], y1)];
      const dirs: V3[] = [[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]];
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; g.quadFacing('white', fb[i], fb[j], ft[j], ft[i], dirs[i]); }
      g.quadFacing('white', ft[0], ft[1], ft[2], ft[3], [0, 1, 0]);
      g.quadFacing('white', fb[0], fb[1], fb[2], fb[3], [0, -1, 0]);
    };
    tower(15.6, 18.4, [0.8, 11.0, BZ0], [0.5, 11.9, 13.0]);
    g.box('white', -1.3, 1.3, 18.4, 18.55, 11.6, 13.6);                 // radar platform
    for (const x of [-1.3, 1.3]) g.tube('rail', [x, 18.55, 11.6], [x, 19.4, 11.6], 0.025, 4);
    g.tube('rail', [-1.3, 19.4, 11.6], [1.3, 19.4, 11.6], 0.025, 4);
    g.tube('white', [0, 18.4, 12.5], [0, 22.7, 12.3], 0.12, 10);
    g.box('radar', -1.9, 1.9, 19.7, 19.8, 12.8, 13.0);                   // the scanner on its pedestal
    g.tube('white', [0, 18.55, 12.9], [0, 19.7, 12.9], 0.1, 6);
    g.box('white', -1.4, 1.4, 20.6, 20.72, 12.2, 12.5);                  // the crossbar with the lights
    for (const x of [-1.3, 1.3]) g.box('lampWhite', x - 0.07, x + 0.07, 20.72, 20.92, 12.29, 12.41);
    g.box('lampWhite', -0.08, 0.08, 22.7, 22.9, 12.22, 12.38);
    g.box('radar', -1.1, 1.1, BR_ROOF + 0.5, BR_ROOF + 0.58, 15.5, 15.7);  // the small radar on the roof
    g.tube('white', [0, BR_ROOF, 15.6], [0, BR_ROOF + 0.5, 15.6], 0.06, 6);
    g.tube('rail', [-BW, BR_ROOF + 1.0, BZ0], [BW, BR_ROOF + 1.0, BZ0], 0.03, 6);
    both((s) => {
      g.tube('rail', [s * BW, BR_ROOF + 1.0, BZ0], [s * BW, BR_ROOF + 1.0, BZ1], 0.03, 6);
      g.box('lampGreen', s * (BW + 0.1), s * (BW + 0.25), BR_ROOF - 0.9, BR_ROOF - 0.6, BZ1 - 0.6, BZ1 - 0.3);
    });
    // the Italian flag at the aft mast's gaff
    g.box('flagG', 0.05, 0.07, 18.9, 19.4, -19.55, -19.15);
    g.box('flagW', 0.05, 0.07, 18.9, 19.4, -19.95, -19.55);
    g.box('flagR', 0.05, 0.07, 18.9, 19.4, -20.35, -19.95);
  }

  // stair from the sun deck up to the bridge, behind it on the centre line
  const LZ = BZ0 - 1.05;
  flight(-0.6, 0.6, 7.4, LZ, SUN, BR);
  floor(rect(-0.95, 0.95, LZ - 0.02, BZ0 + 0.16), BR);
  if (g) {
    g.box('tread', -0.95, 0.95, BR - 0.06, BR, LZ, BZ0);
    g.box('stairs', -0.95, 0.95, BR - 0.25, BR - 0.06, LZ, BZ0);
  }
  railing([[-0.6, LZ], [-0.95, LZ], [-0.95, BZ0 - 0.02]], BR, 'handrail', 1.0, false);
  railing([[0.6, LZ], [0.95, LZ], [0.95, BZ0 - 0.02]], BR, 'handrail', 1.0, false);
  both((s) => {
    seg(s * 0.62, 7.4, s * 0.62, LZ, SUN, BR + 1.0);
    seg(s * 0.62, LZ, s * 0.97, LZ, SUN, BR + 1.0);
    seg(s * 0.97, LZ, s * 0.97, BZ0, SUN, BR + 1.0);
  });

  // the car deck is left empty: no parked vehicles
  spots.carDeck = [1.45, CD, 0];

  // waterline outline (the berth, boats kept away)
  const outline: Pt[] = [];
  for (const z of zs) outline.push([hw(z) - (z > 27 || z < -27 ? 0.3 : 0.05), z]);
  for (const z of zs.slice().reverse()) outline.push([-(hw(z) - (z > 27 || z < -27 ? 0.3 : 0.05)), z]);

  // lettering: Delcomar along both sides, the name at bow and stern
  both((s) => {
    const x = s * (HB + 0.012);
    const zF = fromBow(41.7), zA2 = fromBow(54.9);
    decals.push({ key: 'delcomar', corners: s > 0
      ? [[x, 3.75, zF], [x, 3.75, zA2], [x, 6.95, zA2], [x, 6.95, zF]]
      : [[x, 3.75, zA2], [x, 3.75, zF], [x, 6.95, zF], [x, 6.95, zA2]] });
    const nb0 = fromBow(5.2), nb1 = fromBow(7.9), xb = s * (hw(32) + 0.012);
    decals.push({ key: 'name', corners: s > 0
      ? [[xb, 4.05, nb0], [xb, 4.05, nb1], [xb, 4.55, nb1], [xb, 4.55, nb0]]
      : [[xb, 4.05, nb1], [xb, 4.05, nb0], [xb, 4.55, nb0], [xb, 4.55, nb1]] });
  });
  both((s) => {
    const x = s * (hw(-33) + 0.012), z0 = -31.6, z1 = -34.4;
    decals.push({ key: 'stern', corners: s > 0
      ? [[x, 2.85, z0], [x, 2.85, z1], [x, 3.6, z1], [x, 3.6, z0]]
      : [[x, 2.85, z1], [x, 2.85, z0], [x, 3.6, z0], [x, 3.6, z1]] });
  });
  decals.push({ key: 'bar', corners: [[-1.15, DB - SLAB - 0.5, -1.93], [1.15, DB - SLAB - 0.5, -1.93], [1.15, DB - SLAB - 0.2, -1.93], [-1.15, DB - SLAB - 0.2, -1.93]] });

  return { floors, walls, circles, decals, geom: g, rampGeom: rg, baseGeom: bg, baseFloors, baseWalls, outline, spots };
}
