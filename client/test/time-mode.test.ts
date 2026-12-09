import { describe, expect, it } from 'vitest';
import { blendHours, loadTimePreference, nextTimePreference, preferenceHours, storeTimePreference, TIME_MODES } from '../src/time-mode';
import { sunElevation } from '../src/cycle';

const fakeStore = (initial: Record<string, string> = {}) => {
  const m = new Map(Object.entries(initial));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m };
};

describe('time preference (HUD day/night symbol)', () => {
  it('cycles auto -> day -> night -> auto, with a symbol for each', () => {
    expect(nextTimePreference('auto')).toBe('day');
    expect(nextTimePreference('day')).toBe('night');
    expect(nextTimePreference('night')).toBe('auto');
    expect(TIME_MODES.auto.icon).toBe('🌓');
    expect(TIME_MODES.day.icon).toBe('☀️');
    expect(TIME_MODES.night.icon).toBe('🌙');
  });

  it('asks for a high sun by day, a dark sky by night, and the shared time on auto', () => {
    expect(preferenceHours('auto')).toBeNull();
    expect(sunElevation(preferenceHours('day')!)).toBeGreaterThan(30);
    expect(sunElevation(preferenceHours('night')!)).toBeLessThan(-11);
  });

  it('remembers the choice, and defaults to the shared cycle', () => {
    const s = fakeStore();
    expect(loadTimePreference(s)).toBe('auto');
    storeTimePreference('night', s);
    expect(loadTimePreference(s)).toBe('night');
    storeTimePreference('auto', s);
    expect(loadTimePreference(s)).toBe('auto');
    expect(loadTimePreference(fakeStore({ 'sanpietro-time-mode': 'bogus' }))).toBe('auto');
    const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    expect(loadTimePreference(broken)).toBe('auto');
    expect(() => storeTimePreference('day', broken)).not.toThrow();
  });

  it('blends toward the target hour the shorter way round, and settles on it', () => {
    // night (22) to day (11) goes forward through dawn, not backwards through the evening
    let h = 22;
    for (let i = 0; i < 600; i++) h = blendHours(h, 11, 1 / 60);
    expect(h).toBeCloseTo(11, 2);
    // day to night goes forward through sunset
    h = 11;
    const seen: number[] = [];
    for (let i = 0; i < 600; i++) { h = blendHours(h, 22, 1 / 60); seen.push(h); }
    expect(h).toBeCloseTo(22, 2);
    expect(Math.max(...seen)).toBeLessThanOrEqual(22);
    // no jump in one frame, invalid input is ignored
    expect(Math.abs(blendHours(11, 22, 1 / 60) - 11)).toBeLessThan(0.5);
    expect(blendHours(11, 22, 0)).toBe(11);
    expect(blendHours(11, Number.NaN, 1)).toBe(11);
  });
});
