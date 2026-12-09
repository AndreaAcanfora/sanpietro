// The game's day: one hour of day, ten minutes of sunset, one hour of night, ten minutes of dawn (real minutes),
// the same for everybody because it follows the clock (UTC). The sun still moves as it does over Carloforte on that
// date: the cycle only says which hour of the real day it is, running fast by day and by night and slowly across
// sunset and dawn, so that the sky, the lights, the street lamps and the stars (daynight.ts) change as at sunset.

import { romeToUTC, sunPosition } from './sun';

const LAT = 39.14, LON = 8.31; // Carloforte

/** real minutes of each part of the cycle, in order */
export const CYCLE = { day: 60, dusk: 10, night: 60, dawn: 10 };
export const CYCLE_MINUTES = CYCLE.day + CYCLE.dusk + CYCLE.night + CYCLE.dawn;
/** sun elevation (degrees) where the day ends and the sunset starts: the sky begins to turn orange */
export const EL_DAY = 8;
/** where the sunset ends and the night starts: the sky is dark and all the stars are out (daynight.ts) */
export const EL_NIGHT = -11;

/** Rome hours on that date when the sun crosses EL_DAY going up (rise) and down (set), and EL_NIGHT going down
 * (dusk) and up (dawn); `el` is the sun's elevation (degrees) at a Rome hour of that date */
export interface SunMarks { rise: number; set: number; dusk: number; dawn: number; el: (h: number) => number }

/** the sun's elevation through the sunset, by the fraction of its ten minutes: about two minutes of golden light,
 * five with the sun on the horizon (the red sky, then the afterglow), three of the blue hour; the dawn is the same
 * backwards */
export const DUSK: [number, number][] = [[0, EL_DAY], [0.2, 4], [0.7, -4], [1, EL_NIGHT]];
const DAWN: [number, number][] = DUSK.map(([f, e]) => [1 - f, e] as [number, number]).reverse();
const along = (keys: [number, number][], f: number) => {
  for (let i = 1; i < keys.length; i++) {
    if (f <= keys[i][0]) return keys[i - 1][1] + ((f - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])) * (keys[i][1] - keys[i - 1][1]);
  }
  return keys[keys.length - 1][1];
};

const elevationAt = (year: number, month: number, day: number, h: number) =>
  (sunPosition(romeToUTC(year, month, day, h), LAT, LON).elevation * 180) / Math.PI;

export function sunMarks(year: number, month: number, day: number): SunMarks {
  const el = (h: number) => elevationAt(year, month, day, h);
  // the hour in [a, b] where the elevation crosses `to` (it is monotonic there): bisection
  const cross = (a: number, b: number, to: number) => {
    const up = el(b) > el(a);
    for (let i = 0; i < 40; i++) {
      const m = (a + b) / 2;
      if ((el(m) < to) === up) a = m; else b = m;
    }
    return (a + b) / 2;
  };
  // the highest and the lowest sun of the day, to the minute: the crossings lie between them
  let noon = 0, low = 0;
  for (let m = 0; m < 24 * 60; m += 5) {
    const h = m / 60;
    if (el(h) > el(noon)) noon = h;
    if (el(h) < el(low)) low = h;
  }
  const midnight = low > noon ? low - 24 : low;   // the low before noon
  return {
    rise: cross(midnight, noon, EL_DAY), set: cross(noon, midnight + 24, EL_DAY),
    dawn: cross(midnight, noon, EL_NIGHT), dusk: cross(noon, midnight + 24, EL_NIGHT), el,
  };
}

export type Phase = 'day' | 'dusk' | 'night' | 'dawn';

/** where in the cycle `nowMs` is: the part, how far through it (0..1) and the Rome hour it shows */
export function cycleAt(nowMs: number, marks: SunMarks): { phase: Phase; f: number; hours: number } {
  const p = (((nowMs / 60000) % CYCLE_MINUTES) + CYCLE_MINUTES) % CYCLE_MINUTES;
  const wrap = (h: number) => ((h % 24) + 24) % 24;
  const { rise, set, dusk, dawn } = marks;
  const span = (a: number, b: number) => wrap(b - a);   // hours from a to b, across midnight if need be
  const parts: [Phase, number, number, number][] = [
    ['day', CYCLE.day, rise, span(rise, set)],
    ['dusk', CYCLE.dusk, set, span(set, dusk)],
    ['night', CYCLE.night, dusk, span(dusk, dawn)],
    ['dawn', CYCLE.dawn, dawn, span(dawn, rise)],
  ];
  // the hour between a and b (the sun monotonic there) when the sun is at elevation `to`
  const when = (a: number, b: number, to: number) => {
    const up = marks.el(b) > marks.el(a);
    for (let i = 0; i < 30; i++) {
      const m = (a + b) / 2;
      if ((marks.el(m) < to) === up) a = m; else b = m;
    }
    return (a + b) / 2;
  };
  let t = p;
  for (const [phase, minutes, from, hours] of parts) {
    if (t < minutes) {
      const f = t / minutes;
      // by day and by night the hours run evenly; across sunset and dawn the sun goes by DUSK / DAWN
      if (phase === 'dusk' || phase === 'dawn') return { phase, f, hours: wrap(when(from, from + hours, along(phase === 'dusk' ? DUSK : DAWN, f))) };
      return { phase, f, hours: wrap(from + f * hours) };
    }
    t -= minutes;
  }
  return { phase: 'day', f: 0, hours: wrap(rise) };
}
