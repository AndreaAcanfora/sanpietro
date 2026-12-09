import { describe, expect, it } from 'vitest';
import { CYCLE, CYCLE_MINUTES, cycleAt, EL_DAY, EL_NIGHT, sunMarks } from '../src/cycle';
import { romeToUTC, sunPosition } from '../src/sun';

const LAT = 39.14, LON = 8.31;
const el = (y: number, m: number, d: number, h: number) => (sunPosition(romeToUTC(y, m, d, h), LAT, LON).elevation * 180) / Math.PI;
const MIN = 60000;
/** the instant `min` minutes into a cycle (cycles start at multiples of CYCLE_MINUTES since 1970) */
const at = (min: number) => (Math.floor(Date.UTC(2026, 11, 9) / MIN / CYCLE_MINUTES) * CYCLE_MINUTES + min) * MIN;

describe('sunMarks', () => {
  for (const [y, m, d] of [[2026, 12, 21], [2026, 6, 21], [2026, 3, 20]]) {
    it(`finds where the sun crosses ${EL_DAY}° and ${EL_NIGHT}° on ${y}-${m}-${d}`, () => {
      const k = sunMarks(y, m, d);
      for (const [h, to] of [[k.rise, EL_DAY], [k.set, EL_DAY], [k.dusk, EL_NIGHT], [k.dawn, EL_NIGHT]]) expect(el(y, m, d, h)).toBeCloseTo(to, 2);
      expect(k.dawn).toBeLessThan(k.rise);
      expect(k.rise).toBeLessThan(k.set);
      expect(k.set).toBeLessThan(k.dusk);
      expect(el(y, m, d, k.rise + 0.1)).toBeGreaterThan(EL_DAY);   // going up in the morning
      expect(el(y, m, d, k.set + 0.1)).toBeLessThan(EL_DAY);       // going down in the evening
    });
  }
  it('has longer days in summer', () => {
    const w = sunMarks(2026, 12, 21), s = sunMarks(2026, 6, 21);
    expect(s.set - s.rise).toBeGreaterThan(w.set - w.rise + 4);
  });
});

describe('cycleAt', () => {
  const k = sunMarks(2026, 12, 9);
  const elAt = (min: number) => el(2026, 12, 9, cycleAt(at(min), k).hours);
  it('is an hour of day, ten minutes of sunset, an hour of night and ten minutes of dawn', () => {
    expect(CYCLE).toEqual({ day: 60, dusk: 10, night: 60, dawn: 10 });
    const phases = Array.from({ length: CYCLE_MINUTES }, (_, i) => cycleAt(at(i + 0.5), k).phase);
    const count = (p: string) => phases.filter((x) => x === p).length;
    expect([count('day'), count('dusk'), count('night'), count('dawn')]).toEqual([60, 10, 60, 10]);
    expect(phases.slice(0, 60).every((p) => p === 'day')).toBe(true);
    expect(phases.slice(60, 70).every((p) => p === 'dusk')).toBe(true);
    expect(phases.slice(70, 130).every((p) => p === 'night')).toBe(true);
    expect(phases.slice(130).every((p) => p === 'dawn')).toBe(true);
  });
  it('keeps the sun up by day and down by night', () => {
    for (let i = 0; i <= 60; i += 2) expect(elAt(i)).toBeGreaterThanOrEqual(EL_DAY - 0.01);
    for (let i = 70; i <= 130; i += 2) expect(elAt(i)).toBeLessThanOrEqual(EL_NIGHT + 0.01);
    expect(elAt(30)).toBeGreaterThan(25);    // about noon in December
    expect(elAt(100)).toBeLessThan(-60);     // about midnight
  });
  it('sets the sun over the ten minutes of sunset and raises it over the ten of dawn, steadily', () => {
    const dusk = Array.from({ length: 11 }, (_, i) => elAt(60 + i));
    const dawn = Array.from({ length: 11 }, (_, i) => elAt(130 + i));
    expect(dusk[0]).toBeCloseTo(EL_DAY, 1);
    expect(dusk[10]).toBeCloseTo(EL_NIGHT, 1);
    expect(dawn[0]).toBeCloseTo(EL_NIGHT, 1);
    expect(dawn[10]).toBeCloseTo(EL_DAY, 1);
    for (let i = 1; i <= 10; i++) {
      expect(dusk[i]).toBeLessThan(dusk[i - 1]);
      expect(dawn[i]).toBeGreaterThan(dawn[i - 1]);
      // about 1.9 degrees a minute: no jumps
      expect(Math.abs(dusk[i] - dusk[i - 1])).toBeLessThan(2.6);
      expect(Math.abs(dawn[i] - dawn[i - 1])).toBeLessThan(2.6);
    }
    // the sun touches the horizon a few minutes into the sunset
    expect(dusk[3]).toBeGreaterThan(0);
    expect(dusk[6]).toBeLessThan(0);
  });
  it('runs continuously: the hour never jumps backwards except across midnight, and loops', () => {
    let last = cycleAt(at(0), k).hours;
    for (let s = 1; s <= CYCLE_MINUTES * 60; s += 10) {
      const h = cycleAt(at(s / 60), k).hours;
      const step = (h - last + 24) % 24;
      expect(step).toBeLessThan(0.2);
      last = h;
    }
    expect(cycleAt(at(CYCLE_MINUTES), k).hours).toBeCloseTo(cycleAt(at(0), k).hours, 6);
    expect(cycleAt(at(0), k).hours).toBeCloseTo(k.rise, 6);
  });
});
