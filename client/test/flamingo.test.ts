import { describe, expect, it } from 'vitest';
import {
  FLAMINGO_SPOTS, FLEE_DRIVING, FLEE_ON_FOOT, FLOCK_COUNT, RETURN_GAME_HOURS, TORE,
  flamingoCount, flamingoPrompt, freeSpot, gameHoursDelta, initialSpot, initialSpots, nextSpot,
  saveFlamingoCount, segmentDistance, segmentSphere, shouldFlee,
} from '../src/flamingo';
import { TOUCH_CONTROL_SELECTOR } from '../src/touch';
import { CANAL, CANAL_FRAMES } from '../src/canale-saline';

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

  it('keeps two flocks out at once, in two different zones', () => {
    expect(FLOCK_COUNT).toBe(2);
    for (let day = 0; day < 30; day++) for (let hour = 0; hour < 24; hour += 5) {
      const spots = initialSpots(day, hour);
      expect(spots).toHaveLength(2);
      expect(spots[0]).not.toBe(spots[1]);
    }
    // a returning flock lands in the zone neither flock is using
    expect(freeSpot([0, 1])).toBe(2);
    expect(freeSpot([2, 0])).toBe(1);
    expect(freeSpot([1, 2])).toBe(0);
  });

  it('stands Tore in front of the canal, on the quay sidewalk', () => {
    // nearest centreline frame: Tore is town-side of it, on the stone sidewalk
    // strip, with the channel water just behind him
    let best = Infinity, offset = 0;
    for (const f of CANAL_FRAMES) {
      const d = Math.hypot(TORE.x - f.x, TORE.z - f.z);
      if (d < best) {
        best = d;
        offset = (TORE.x - f.x) * f.nx + (TORE.z - f.z) * f.nz;
      }
    }
    expect(offset).toBeGreaterThanOrEqual(CANAL.sidewalk[0]);
    expect(offset).toBeLessThanOrEqual(CANAL.sidewalk[1]);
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

  it('near the body the prompt button picks it up, tappable on tablet and E on desktop', () => {
    expect(flamingoPrompt('pickup', true, false, true))
      .toEqual({ action: 'pickup', label: '🦩 Raccogli il fenicottero' });
    expect(flamingoPrompt('pickup', true, false, false)?.label).toContain('Premi E');
    // not yet in reach: no pickup button, the objective pill only points the way
    expect(flamingoPrompt('pickup', false, false, true)).toBeNull();
    expect(flamingoPrompt('hunt', false, false, true)).toBeNull();
    // carrying it back, the same button delivers to Tore
    expect(flamingoPrompt('carry', false, true, true))
      .toEqual({ action: 'talk', label: '🦩 Consegna il fenicottero a Tore' });
    expect(flamingoPrompt('idle', false, true, true)?.label).toContain('Parla con Tore');
  });

  it('a touch starting on the mission objective pill is not claimed as camera ground', () => {
    // the pill is a plain div with a click handler: if the touch layer claims the
    // touch and preventDefaults it, the click never fires (tablet pickup bug)
    expect(TOUCH_CONTROL_SELECTOR).toContain('#flamingo-hud');
    expect(TOUCH_CONTROL_SELECTOR).toContain('#m2-hud');
    expect(TOUCH_CONTROL_SELECTOR).toContain('button');
  });
});
