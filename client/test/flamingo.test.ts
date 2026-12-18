import { describe, expect, it } from 'vitest';
import {
  FLAMINGO_SPOTS, FLEE_DRIVING, FLEE_ON_FOOT, RETURN_GAME_HOURS,
  flamingoCount, gameHoursDelta, initialSpot, nextSpot, saveFlamingoCount,
  segmentDistance, segmentSphere, shouldFlee,
} from '../src/flamingo';

describe('the shy flock (#247)', () => {
  it('flees a walker who comes too close, and a vehicle from further off', () => {
    expect(shouldFlee(FLEE_ON_FOOT - 1, false, 0)).toBe(true);
    expect(shouldFlee(FLEE_ON_FOOT + 5, false, 0)).toBe(false);
    expect(shouldFlee(FLEE_ON_FOOT + 5, true, 3)).toBe(true);
    expect(shouldFlee(FLEE_DRIVING + 5, true, 12)).toBe(false);
    expect(shouldFlee(30, false, 9)).toBe(true);   // running at them counts too
  });

  it('has three spots in the pans, and returns to a different one', () => {
    expect(FLAMINGO_SPOTS).toHaveLength(3);
    for (let i = 0; i < 3; i++) expect(nextSpot(i)).not.toBe(i);
    // the starting spot is the same for everybody at the same game hour
    expect(initialSpot(20000, 10.2)).toBe(initialSpot(20000, 10.9));
    expect(initialSpot(20000, 10)).toBeGreaterThanOrEqual(0);
    expect(initialSpot(20000, 10)).toBeLessThan(3);
  });

  it('comes back after one in-game hour, across midnight', () => {
    expect(RETURN_GAME_HOURS).toBe(1);
    expect(gameHoursDelta(10, 11)).toBe(1);
    expect(gameHoursDelta(23.5, 0.5)).toBe(1);
    expect(gameHoursDelta(10, 10.25)).toBeCloseTo(0.25);
    expect(gameHoursDelta(0.5, 23.5)).toBe(-1);
  });

  it('a shot through the body hits; a shot past it only scares', () => {
    const bird = [100, 1, 200];
    // straight at the bird from 40 m west
    expect(segmentSphere([60, 1.4, 200], [140, 0.6, 200], bird, 0.55)).not.toBeNull();
    // 3 m to the side: no hit, but well inside the scare pass
    expect(segmentSphere([60, 1.4, 203], [140, 0.6, 203], bird, 0.55)).toBeNull();
    expect(segmentDistance([60, 1.4, 203], [140, 0.6, 203], bird)).toBeLessThan(14);
    // fired the other way: nothing
    expect(segmentSphere([60, 1.4, 200], [20, 1.4, 200], bird, 0.55)).toBeNull();
  });

  it('deliveries are counted per profile, so Tore can ask again', () => {
    const store = new Map<string, string>();
    const s = { getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); } };
    expect(flamingoCount('Andrea', s)).toBe(0);
    saveFlamingoCount('Andrea', 2, s);
    expect(flamingoCount('andrea', s)).toBe(2);
    expect(flamingoCount('Lisanna', s)).toBe(0);
  });
});
