import type { Pt, Surface } from './decks';

/**
 * The Carloforte breakwater (diga): its top is drawn by the port structures
 * (pipeline/build_details.py, "barriera frangiflutti" flat at 2.4 m, rock
 * texture), but the DTM under it is about a metre lower, so walkers and cars
 * sank into the paving (Danilo's screenshots, 14 Dec 2026). The drawn top
 * faces are now registered as walkable/drivable decks (details.ts
 * portSurfaces); these ramp strips grade the town end of the dam road
 * (SP103, OpenStreetMap centreline in pipeline/overrides/nav.json) from the
 * quay height up to the dam top, so feet and wheels climb gradually instead
 * of meeting a 1 m step where the road reaches the breakwater.
 */
export const DAM_TOP = 2.4;

/** SP103 centreline along the dam, town (west) to the east tip */
export const DAM_AXIS: Pt[] = [
  [3529.6, -879.7], [3551.8, -869.8], [3639.6, -892.8], [3671.1, -880.4],
  [3702.5, -868.0], [3734.0, -855.6], [3765.5, -843.2], [3797.0, -830.8],
  [3828.4, -818.3], [3859.8, -805.8], [3891.3, -793.4], [3922.7, -780.9],
  [3954.1, -768.4], [3985.5, -755.9], [4017.0, -743.5], [4048.4, -731.0],
  [4079.8, -718.5], [4111.2, -706.0], [4142.7, -693.6], [4174.1, -681.1],
];

/** the spur leaving the dam northwards at the junction (Danilo's H is just east of it) */
export const DAM_SPUR: Pt[] = [[3797.0, -830.8], [3794.9, -857.2], [3792.8, -883.6]];

/** a graded strip along a polyline: height ya at the start, yb at the end, width across */
export function rampStrip(line: Pt[], width: number, ya: number, yb: number): Surface[] {
  const out: Surface[] = [];
  const lens = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1]));
  const total = lens.reduce((a, b) => a + b, 0) || 1;
  let done = 0;
  for (let i = 0; i < lens.length; i++) {
    const [x0, z0] = line[i], [x1, z1] = line[i + 1];
    const L = lens[i] || 1, nx = (-(z1 - z0) / L) * (width / 2), nz = ((x1 - x0) / L) * (width / 2);
    const y0 = ya + (yb - ya) * (done / total), y1 = ya + (yb - ya) * ((done + L) / total);
    out.push({
      ring: [[x0 + nx, z0 + nz], [x1 + nx, z1 + nz], [x1 - nx, z1 - nz], [x0 - nx, z0 - nz]],
      a: [x0, z0], b: [x1, z1], ya: y0, yb: y1, ceiling: false, stepUp: 1.35, driveStep: true,
    });
    done += L;
  }
  return out;
}

/** access ramps: town quay (1.3 m) up to the dam top along the first stretch of SP103,
 *  and the junction spur kept at dam height so the turn onto it never drops */
export function damRamps(): Surface[] {
  // The strip starts east of the Corso Cavour carriageway, not on it (#341): DAM_AXIS[0]
  // sits in the middle of the lungomare road (ground ~0.85 m) and the 18 m wide strip at
  // quay height 1.3 m crossed the whole carriageway there — an invisible 0.44 m step
  // across the race line to La Punta. The port deck (details.ts portSurfaces, 1.3 m)
  // already floors the quay between the road's east edge and this start.
  const access: Pt[] = [[3541, -874.5], ...DAM_AXIS.slice(1, 5)];   // to x≈3702, then the flat top takes over
  return [...rampStrip(access, 18, 1.3, DAM_TOP), ...rampStrip(DAM_SPUR, 14, DAM_TOP, DAM_TOP)];
}

/** Is (x, z) on the dam access road / spur corridor? The quay-edge walls (top 2.45 m)
 * must not cross it: on the access ramp the feet are at ~1.5 m, so the edge line was
 * an invisible wall across the road that only a jump cleared (Andrea, 15 Dec 2026). */
export function onDamRoad(x: number, z: number, halfWidth = 7): boolean {
  const near = (line: Pt[]) => line.slice(1).some((p, i) => {
    const [ax, az] = line[i], dx = p[0] - ax, dz = p[1] - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9)));
    return Math.hypot(x - (ax + dx * t), z - (az + dz * t)) < halfWidth;
  });
  return near(DAM_AXIS) || near(DAM_SPUR);
}
