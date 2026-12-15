import { describe, expect, it } from 'vitest';
import {
  arrowDeg, flightDone, flightNextAsk, FLY_RINGS, FLY_TIME, flyCommand, frontSpot,
  pickCompanion, RING_RADIUS, saveFlightDone, saveFlightNextAsk, segmentHitsRing,
} from '../src/flymission';

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
};

describe('first flight mission (#270)', () => {
  it('route: statue → Piazza Pegli → elementary school and walls → lungomare → statue', () => {
    expect(FLY_RINGS.length).toBeGreaterThanOrEqual(13);
    expect(FLY_RINGS[0].name).toContain('statua');
    expect(FLY_RINGS.at(-1)!.name).toContain('statua');
    const at = (name: string) => FLY_RINGS.findIndex((r) => r.name === name);
    // after Piazza Pegli the loop goes to the elementary school and the walls, then
    // down the lungomare and back to the statue (owner, 2026-12-15)
    expect(at('Piazza Pegli')).toBeGreaterThan(0);
    expect(at('le scuole elementari')).toBeGreaterThan(at('Piazza Pegli'));
    expect(at('le mura')).toBeGreaterThan(at('Piazza Pegli'));
    expect(at('il lungomare')).toBeGreaterThan(at('le scuole elementari'));
    expect(at('il lungomare')).toBeLessThan(FLY_RINGS.length - 1);
    // the school ring is over the Scuola Primaria footprint along the Castello walls
    const school = FLY_RINGS[at('le scuole elementari')];
    expect(school.x).toBeGreaterThan(3237); expect(school.x).toBeLessThan(3315);
    expect(school.z).toBeGreaterThan(-963); expect(school.z).toBeLessThan(-881);
    // no jump is a leap in the void, and the longer loop (~1.43 km) fits the
    // 40 seconds from the first ring at the normal fly speed (40 m/s), barely
    let total = 0;
    for (let i = 1; i < FLY_RINGS.length; i++) {
      const d = Math.hypot(FLY_RINGS[i].x - FLY_RINGS[i - 1].x, FLY_RINGS[i].z - FLY_RINGS[i - 1].z);
      expect(d).toBeLessThan(180);
      total += d;
    }
    expect(total).toBeGreaterThan(1300);          // longer than the first 0.69 km loop
    expect(FLY_TIME).toBe(40);
    expect(total / 40).toBeLessThan(FLY_TIME);    // ~36 s of straight flight at full speed
    expect(FLY_RINGS.every((r) => r.alt >= 35)).toBe(true);   // clear of the roofs
  });

  it('the real fly command per platform', () => {
    expect(flyCommand(false, false)).toContain('F');
    expect(flyCommand(false, true)).toContain('R3');
    expect(flyCommand(true, false)).toContain('✈ Volo');
  });

  it('a fast segment through the ring counts, a miss does not', () => {
    const c = { x: 0, y: 40, z: 0 };
    expect(segmentHitsRing({ x: -100, y: 40, z: 0 }, { x: 100, y: 40, z: 0 }, c)).toBe(true);
    expect(segmentHitsRing({ x: -100, y: 40, z: RING_RADIUS + 2 }, { x: 100, y: 40, z: RING_RADIUS + 2 }, c)).toBe(false);
    expect(segmentHitsRing({ x: 0, y: 40, z: 0 }, { x: 0, y: 40, z: 0 }, c)).toBe(true);
  });

  it('HUD arrow: ahead 0, right +90, behind 180', () => {
    const p = { x: 0, z: 0 };
    expect(arrowDeg(0, p, { x: 0, z: -10 })).toBeCloseTo(0);      // north, facing north
    expect(arrowDeg(0, p, { x: 10, z: 0 })).toBeCloseTo(90);      // east is to the right
    expect(Math.abs(arrowDeg(0, p, { x: 0, z: 10 }))).toBeCloseTo(180);
  });

  it('completion and cooldown persist per profile name', () => {
    const s = store();
    expect(flightDone('Andrea', s)).toBe(false);
    saveFlightDone('Andrea', 83, s);
    expect(flightDone('andrea ', s)).toBe(true);
    expect(flightDone('Roy', s)).toBe(false);          // another player still gets the mission
    saveFlightNextAsk('Roy', 123456, s);
    expect(flightNextAsk('Roy', s)).toBe(123456);
    expect(flightNextAsk('Andrea', s)).toBe(0);
  });

  it('picks a free companion who is not already by the player', () => {
    const p = { x: 3400, z: -630 };
    const busy = { id: 'lisanna', x: 3000, z: 0, dead: false, mode: 'hunt', vehicle: null };
    const near = { id: 'elena', x: 3410, z: -630, dead: false, mode: 'wander', vehicle: null };
    expect(pickCompanion([busy, near], p)).toBeNull();            // postpone, never steal/double
    const free = { ...near, x: 3200, z: -400 };
    expect(pickCompanion([busy, free], p)?.name).toBe('Elena');
    // the nearest available one proposes, whoever she is — not necessarily Lisanna
    const saraNear = { id: 'sara', x: 3360, z: -660, dead: false, mode: 'wander', vehicle: null };
    const lisannaFar = { ...busy, mode: 'wander' };
    expect(pickCompanion([lisannaFar, free, saraNear], p)?.name).toBe('Sara');
    expect(pickCompanion([lisannaFar, free], p)?.name).toBe('Elena');   // Elena nearer than Lisanna
    expect(pickCompanion([{ ...saraNear, vehicle: 'car' }, free], p)?.name).toBe('Elena');
  });

  it('stands in front, offset to the side, and tries around a wall', () => {
    const p = { x: 0, z: 0, yaw: 0 };   // facing north (-z)
    const open = frontSpot(p, (x, z) => ({ x, z }))!;
    expect(open.z).toBeLessThan(-3);
    expect(Math.abs(open.x)).toBeGreaterThan(0.5);   // not blocking the way
    const walled = frontSpot(p, (x, z) => (z < -2 ? null : { x, z }))!;
    expect(walled.z).toBeGreaterThanOrEqual(-2);
    expect(frontSpot(p, () => null)).toBeNull();
  });
});
