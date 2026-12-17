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

/** the north berth: ramp tip on the steel plate at (3457.5, -644.3), heading as at the south berth */
export function northBerth(): Berth {
  const south = berth();
  const tip: [number, number] = [3457.5, -644.3];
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
 * The route of one leg in pier coordinates: s metres east along the pier from the south berth's centre,
 * d metres south of it (the north berth is s ~ 0, d ~ -50.5). Written for the south -> north leg; the
 * other leg mirrors d about the mid-line between the berths. She reverses out stern-first clear of the
 * pier, turns her bow east and sails straight away until she disappears; the turn back west happens
 * out of sight, she reappears far offshore on the other lane, comes in straight and parks bow-first,
 * aligned with the pier well before the berth.
 */
const ROUTE: [number, number][] = [
  [0, 0], [70, 14], [145, 30],                 // reversing out, easing away from the pier face
  [195, 62], [265, 88],                        // the turn: bow swings east
  [520, 112], [1000, 142], [1800, 182],        // straight east, shrinking from the quay
  [2600, 218], [3200, 245],                    // into the haze: gone from the port's sight
  [3850, 205], [4320, 30], [4420, -260],       // absent: the wide turn back west, out of sight
  [4080, -540], [3350, -640],                  // reappearing far offshore, heading west-northwest
  [2300, -505], [1400, -345], [800, -205],     // straight in towards the port
  [420, -112], [170, -57], [80, -51.5], [0, -50.5], // aligned, parking bow-first into the north berth
];
/** speed along the route (m/s) by leg time: slow astern, up to ~11 m/s at sea, creeping into the berth.
 *  Roughly symmetric, so the spell beyond FADE_FAR_M from the berth lasts about ABSENT_S. */
const SPEED: [number, number][] = [
  [DOCK_S, 0], [DOCK_S + 25, 1.6], [DOCK_S + 100, 2.6], [DOCK_S + 175, 4.2],
  [DOCK_S + 270, 7.2], [DOCK_S + 380, 10.4], [DOCK_S + 525, 11.0], [DOCK_S + 675, 11.0],
  [DOCK_S + 820, 10.4], [DOCK_S + 930, 7.2], [DOCK_S + 1025, 4.2], [DOCK_S + 1100, 2.6],
  [DOCK_S + 1165, 1.6], [LEG_S, 0.55],
];

/** Catmull-Rom through ROUTE, sampled once with cumulative length */
const SAMPLES: { s: number; d: number; len: number }[] = (() => {
  const pts: [number, number][] = [];
  const at = (i: number) => ROUTE[Math.min(ROUTE.length - 1, Math.max(0, i))];
  for (let i = 0; i < ROUTE.length - 1; i++) {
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
  return pts.map(([s, d], i) => {
    if (i) len += Math.hypot(s - pts[i - 1][0], d - pts[i - 1][1]);
    return { s, d, len };
  });
})();
export const ROUTE_LEN = SAMPLES[SAMPLES.length - 1].len;

/** distance along the route at leg time t, integrating SPEED and scaled so she docks exactly at LEG_S */
const DIST: number[] = (() => {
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
  const scale = ROUTE_LEN / raw[raw.length - 1];
  return raw.map((d) => d * scale);
})();

function routeAt(dist: number): [number, number] {
  let lo = 0, hi = SAMPLES.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (SAMPLES[mid].len < dist) lo = mid + 1; else hi = mid; }
  const b = SAMPLES[lo], a = SAMPLES[Math.max(0, lo - 1)];
  const t = b.len > a.len ? (dist - a.len) / (b.len - a.len) : 0;
  return [lerp(a.s, b.s, t), lerp(a.d, b.d, t)];
}

/** pier frame (s east along the pier, d south) to world, from the south berth's centre */
const U: [number, number] = [0.9763, 0.2166];       // along the pier, west -> east
const N: [number, number] = [-0.2166, 0.9763];      // across, towards the south berth's water

/**
 * Her pose at a wall-clock second (any epoch; the cycle repeats every CYCLE_S). Pure: two clients
 * calling this with the same second get the same ship.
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
  const dist = DIST[Math.min(DIST.length - 1, Math.floor(t - DOCK_S))];
  const [s, dRoute] = routeAt(dist);
  // mirror the route for the north -> south leg about the mid-line between the berths
  const dMid = (0 + -50.5) / 2;
  const d = leg === 0 ? dRoute : 2 * dMid - dRoute;
  const origin = BERTHS[0];
  let x = origin.x + U[0] * s + N[0] * d;
  let z = origin.z + U[1] * s + N[1] * d;
  // the route is drawn in round pier coordinates; blend the last metres onto the exact berth
  const settle = smooth((t - (LEG_S - 30)) / 30), cast = 1 - smooth((t - DOCK_S) / 25);
  x = lerp(lerp(x, from.x, cast), to.x, settle);
  z = lerp(lerp(z, from.z, cast), to.z, settle);
  // heading: bow west-northwest while reversing out and while parking; east at sea; the turns between
  const away = t - DOCK_S;
  const turnEast = smooth((away - 90) / 100);       // bow swings from west to east
  const turnWest = smooth((away - 540) / 225);      // and back west during the absent spell
  const swing = (leg === 0 ? 1 : -1) * Math.PI * (turnEast - turnWest);
  const yaw = from.yaw + swing;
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
