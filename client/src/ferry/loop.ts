import { berth, type Berth } from './index';

/**
 * The ferry's crossing loop (#363): docked with the bow ramp down, ramp up, out of the port and away
 * east towards Calasetta/Portoscuso (which are not in the game) until she has disappeared from the
 * quay, five minutes absent, then a ferry reappears far offshore, comes back in straight, makes a
 * parking manoeuvre and berths bow-first at the other pier, ramp down at once. It is the one ship
 * model playing both sailings; whoever is aboard travels with her through the absence. The two
 * berths are the south face of the pier (where she has always lain, bow ramp on the iron base, #340) and the north face, bow ramp on the raised steel plate south of the Stella Maris
 * column (#357): same heading, the hull along the pier's north face, the ramp tip on the plate.
 *
 * The whole loop is a pure function of the wall clock: every client, late joiners and private rooms
 * included, computes the same pose for the same second, and the cycle advances with nobody online.
 * No server state and no deploy. One leg is 6 minutes docked (ramp down, warning, ramp up) and
 * 20 minutes away, five of them beyond sight of the port; the full cycle, both berths, is 52 minutes.
 */

/** the north berth: ramp tip on the steel plate at (3458.38, -644.54), heading as at the south berth;
 *  ship and rotated apron 3.5 m closer to the lateral pier, hull ~0.5 m off its north face (owner 2026-12-18) */
export function northBerth(): Berth {
  const south = berth();
  const tip: [number, number] = [3458.38, -644.54];   // plate rotated in line with the ship and moved with her to the pier
  const back = 38.525 + 6.3;                       // hinge to centre plus the ramp (HL + RAMP.len)
  return { x: tip[0] - Math.sin(south.yaw) * back, z: tip[1] - Math.cos(south.yaw) * back, yaw: south.yaw };
}

export const BERTHS: [Berth, Berth] = [berth(), northBerth()];
export const DOCK_S = 360;                          // alongside: ramp down, then warning and ramp up
export const AWAY_S = 1200;                         // out until she disappears, 5 min absent, back and docked again
export const ABSENT_S = 300;                        // beyond sight of the quay (the Calasetta/Portoscuso spell)
/** from the quay she fades into the haze between these distances and is gone beyond the second */
export const FADE_NEAR_M = 1900;
export const FADE_FAR_M = 2900;
export const LEG_S = DOCK_S + AWAY_S;
export const CYCLE_S = LEG_S * 2;
const RAMP_DOWN_S = 20;                             // ramp lowering, from the moment she stops
const WARN_S = 300;                                 // horn and message: departure in a minute
const RAMP_UP_S = 315;                              // ramp starts rising
const RAMP_UP_END_S = 345;                          // ramp fully up, she casts off at DOCK_S

export type FerryPhase = 'docked' | 'warning' | 'ramp-up' | 'departing' | 'sailing' | 'absent' | 'returning' | 'docking';
export interface FerryPose {
  x: number; z: number; yaw: number;
  /** 0 ramp down on the quay .. 1 ramp raised, closing the bow */
  rampUp: number;
  phase: FerryPhase;
  /** berth she is at (docked) or left; destination is the other one */
  berth: 0 | 1;
  /** seconds until she casts off (docked) or docks (away) */
  eta: number;
}

const smooth = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * t * (t * (t * 6 - 15) + 10); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * The route of one leg in world coordinates, one explicit route per leg (south -> north and
 * north -> south). Both legs, out and back, go through the harbour mouth: the passage between
 * the tip of the long breakwater (4214, -674) and the tip of the south breakwater (4242, -516),
 * as in water-zones.ts HARBOUR_MOUTHS. The old mirrored route cut across the south-east
 * breakwater on one direction of each leg (Andrea's photo, 18 Dec 2026: the hull over the rocks);
 * now the departure lane crosses the mouth on its north side (z ~ -618) and the arrival lane on
 * its south side (z ~ -570), each more than 50 m from the nearer tip, so the 17.2 m beam clears
 * the rocks with room to spare. Inside the port she keeps to the open basin south of the pier;
 * offshore she sails east-south-east towards Calasetta/Portoscuso until she disappears, turns
 * back out of sight and reappears heading west for the mouth, then parks bow-first, aligned
 * with the pier well before the berth.
 */
export const HARBOUR_MOUTH: [[number, number], [number, number]] = [[4214, -674], [4242, -516]];
const OFFSHORE: [number, number][] = [
  [4550, -640], [5450, -430], [6500, -120], [7450, 220],   // straight away east-south-east, shrinking
  [8000, 620], [7750, 1020],                                // absent: the wide turn back west, out of sight
  [6800, 720], [5750, 260], [4900, -260], [4520, -500],    // reappearing far offshore, heading west
  [4360, -558], [4240, -570],                               // in through the mouth, arrival lane
];
const ROUTES: [number, number][][] = [
  // south berth -> north berth
  [[3490, -585], [3560, -556], [3660, -540], [3840, -562], [4040, -590], [4240, -618],
   ...OFFSHORE,
   [4040, -578], [3840, -596], [3660, -616], [3560, -627], [3501.88, -635.24]],
  // north berth -> south berth
  [[3501.88, -635.24], [3575, -629], [3680, -626], [3860, -618], [4040, -612], [4240, -618],
   ...OFFSHORE,
   [4040, -568], [3840, -564], [3660, -572], [3565, -580], [3490, -585]],
];
/** speed along the route (m/s) by leg time: slow astern, up to ~11 m/s at sea, creeping into the berth.
 *  Roughly symmetric, so the spell beyond FADE_FAR_M from the berth lasts about ABSENT_S. */
const SPEED: [number, number][] = [
  [DOCK_S, 0], [DOCK_S + 25, 1.6], [DOCK_S + 100, 2.6], [DOCK_S + 175, 4.2],
  [DOCK_S + 270, 7.2], [DOCK_S + 380, 10.4], [DOCK_S + 525, 11.0], [DOCK_S + 675, 11.0],
  [DOCK_S + 820, 10.4], [DOCK_S + 930, 7.2], [DOCK_S + 1025, 4.2], [DOCK_S + 1100, 2.6],
  [DOCK_S + 1165, 1.6], [LEG_S, 0.55],
];

/** Catmull-Rom through a route, sampled once with cumulative length */
type Sample = { x: number; z: number; len: number };
function sampleRoute(route: [number, number][]): Sample[] {
  const pts: [number, number][] = [];
  const at = (i: number) => route[Math.min(route.length - 1, Math.max(0, i))];
  for (let i = 0; i < route.length - 1; i++) {
    const [x0, y0] = at(i - 1), [x1, y1] = at(i), [x2, y2] = at(i + 1), [x3, y3] = at(i + 2);
    const seg = Math.hypot(x2 - x1, y2 - y1), n = Math.max(4, Math.round(seg / 4));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      pts.push([
        0.5 * (2 * x1 + (-x0 + x2) * t + (2 * x0 - 5 * x1 + 4 * x2 - x3) * t2 + (-x0 + 3 * x1 - 3 * x2 + x3) * t3),
        0.5 * (2 * y1 + (-y0 + y2) * t + (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2 + (-y0 + 3 * y1 - 3 * y2 + y3) * t3),
      ]);
    }
  }
  let len = 0;
  return pts.map(([x, z], i) => {
    if (i) len += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
    return { x, z, len };
  });
}
const SAMPLES = ROUTES.map(sampleRoute);
export const ROUTE_LEN = SAMPLES[0][SAMPLES[0].length - 1].len;

/**
 * Distance along the route at leg time t, integrating SPEED and scaled so she docks exactly at
 * LEG_S, as a continuous function of t. The first version read a table indexed by whole seconds
 * (Math.floor), so she stood still for a second and then jumped up to 11 m (Andrea: "va un po'
 * a scatti"); now the table is interpolated with a Hermite spline whose endpoint slopes are the
 * neighbouring seconds' speeds, so the pose moves every frame, in proportion to the frame time.
 */
const DIST: number[][] = SAMPLES.map((samples) => {
  const speedAt = (t: number) => {
    for (let i = 1; i < SPEED.length; i++) {
      if (t <= SPEED[i][0]) {
        const [t0, v0] = SPEED[i - 1], [t1, v1] = SPEED[i];
        return lerp(v0, v1, smooth((t - t0) / (t1 - t0)));
      }
    }
    return SPEED[SPEED.length - 1][1];
  };
  const raw: number[] = [0];
  for (let t = DOCK_S + 1; t <= LEG_S; t++) raw.push(raw[raw.length - 1] + speedAt(t - 0.5));
  const scale = samples[samples.length - 1].len / raw[raw.length - 1];
  return raw.map((d) => d * scale);
});
function distAt(leg: number, away: number): number {
  const table = DIST[leg];
  const i = Math.min(table.length - 2, Math.max(0, Math.floor(away)));
  const f = Math.min(1, Math.max(0, away - i));
  const d0 = table[i], d1 = table[i + 1];
  const v0 = (table[Math.min(table.length - 1, i + 1)] - table[Math.max(0, i - 1)]) / (i === 0 ? 1 : 2);
  const v1 = (table[Math.min(table.length - 1, i + 2)] - table[i]) / 2;
  const f2 = f * f, f3 = f2 * f;
  return (2 * f3 - 3 * f2 + 1) * d0 + (f3 - 2 * f2 + f) * v0 + (-2 * f3 + 3 * f2) * d1 + (f3 - f2) * v1;
}

/** point on a leg's route at a distance along it, cubic between the 4 m samples so the
 *  direction does not kink at every sample */
function routeAt(leg: number, dist: number): [number, number] {
  const samples = SAMPLES[leg];
  let lo = 0, hi = samples.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (samples[mid].len < dist) lo = mid + 1; else hi = mid; }
  const b = samples[lo], a = samples[Math.max(0, lo - 1)];
  const span = b.len - a.len;
  if (span <= 0) return [b.x, b.z];
  const t = (dist - a.len) / span, t2 = t * t, t3 = t2 * t;
  const pa = samples[Math.max(0, lo - 2)], pb = samples[Math.min(samples.length - 1, lo + 1)];
  const hermite = (p0: number, p1: number, m0: number, m1: number) =>
    (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 * span + (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * m1 * span;
  const mx0 = (b.x - pa.x) / Math.max(1, b.len - pa.len), mz0 = (b.z - pa.z) / Math.max(1, b.len - pa.len);
  const mx1 = (pb.x - a.x) / Math.max(1, pb.len - a.len), mz1 = (pb.z - a.z) / Math.max(1, pb.len - a.len);
  return [hermite(a.x, b.x, mx0, mx1), hermite(a.z, b.z, mz0, mz1)];
}

/** shortest-arc blend between two headings */
function blendYaw(a: number, b: number, t: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

/**
 * Her pose at a wall-clock moment (any epoch, fractional seconds included; the cycle repeats
 * every CYCLE_S). Pure: two clients calling this with the same moment get the same ship, and
 * the pose is continuous in time, so she glides frame by frame instead of stepping each second.
 */
export function ferryPoseAt(epochS: number): FerryPose {
  const cycle = ((epochS % CYCLE_S) + CYCLE_S) % CYCLE_S;
  const leg = cycle >= LEG_S ? 1 : 0;
  const t = cycle - leg * LEG_S;
  const from = BERTHS[leg], to = BERTHS[1 - leg];
  if (t < DOCK_S) {
    const rampUp = t < RAMP_DOWN_S ? 1 - smooth(t / RAMP_DOWN_S)
      : t < RAMP_UP_S ? 0 : smooth((t - RAMP_UP_S) / (RAMP_UP_END_S - RAMP_UP_S));
    return { x: from.x, z: from.z, yaw: from.yaw, rampUp,
      phase: t < WARN_S ? 'docked' : t < RAMP_UP_S ? 'warning' : 'ramp-up',
      berth: leg as 0 | 1, eta: DOCK_S - t };
  }
  const away = t - DOCK_S;
  const dist = distAt(leg, away);
  let [x, z] = routeAt(leg, dist);
  // the route ends are drawn in round coordinates; blend the last metres onto the exact berths
  const settle = smooth((t - (LEG_S - 30)) / 30), cast = 1 - smooth(away / 25);
  x = lerp(lerp(x, from.x, cast), to.x, settle);
  z = lerp(lerp(z, from.z, cast), to.z, settle);
  // heading: bow west-northwest (the berth heading) while reversing out, swinging round to follow
  // the route east through the mouth and back west on the return, then onto the berth heading to
  // park. The route direction is read over a 60 m chord so the bow turns smoothly, never in steps.
  const [ax, az] = routeAt(leg, Math.max(0, dist - 30));
  const [bx, bz] = routeAt(leg, dist + 30);
  const routeYaw = Math.atan2(bx - ax, bz - az);
  const turnEast = smooth((away - 90) / 100);       // bow swings from west to the route's east
  const yaw = blendYaw(blendYaw(from.yaw, routeYaw, turnEast), to.yaw, settle);
  const phase: FerryPhase = away < 130 ? 'departing' : away < 455 ? 'sailing'
    : away < 750 ? 'absent' : away < 1060 ? 'returning' : 'docking';
  return { x, z, yaw, rampUp: 1, phase, berth: leg as 0 | 1, eta: LEG_S - t };
}

/**
 * The dredged corridors of one leg near the port (the DTM sea floor is about a metre down; she draws
 * 2.4 m): the departure lane and the arrival lane as separate rings, so the bay between them and the
 * long offshore route are not dredged.
 */
export function routeBasins(leg: 0 | 1): [number, number][][] {
  const corridor = (from: number, to: number): [number, number][] => {
    const left: [number, number][] = [], right: [number, number][] = [];
    for (let t = from; t <= to; t += 15) {
      const p = ferryPoseAt(leg * LEG_S + t), q = ferryPoseAt(leg * LEG_S + Math.min(to, t + 15));
      let dx = q.x - p.x, dz = q.z - p.z;
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      left.push([p.x - dz * 30, p.z + dx * 30]);
      right.push([p.x + dz * 30, p.z - dx * 30]);
    }
    return [...left, ...right.reverse()];
  };
  return [corridor(DOCK_S, DOCK_S + 175), corridor(LEG_S - 175, LEG_S)];
}
