import { describe, expect, it } from 'vitest';
import {
  anchoredFrontSpot, arrowDeg, flightDone, flightNextAsk, FLY_RINGS, FLY_TIME, flyCommand, frontSpot, missionArrived,
  missionCandidates, MISSION_RANGE, pickCompanion, RING_RADIUS, saveFlightDone, saveFlightNextAsk, segmentHitsRing,
} from '../src/flymission';
import { MuseBrain } from '../src/musenpc';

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
    expect(flyCommand(true, false)).toContain('✈ Attiva volo');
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

  it('#313: only a companion already within 50 m can come, nearest eligible first', () => {
    const p = { x: 3400, z: -630 };
    const st = (id: string, x: number, z: number, extra = {}) =>
      ({ id, x, z, dead: false, mode: 'wander', vehicle: null, eligible: true, ...extra });
    expect(MISSION_RANGE).toBe(50);
    // 49 m: she comes; 51 m: nobody appears, the mission waits
    expect(pickCompanion([st('elena', p.x + 49, p.z)], p)?.name).toBe('Elena');
    expect(pickCompanion([st('elena', p.x + 51, p.z)], p)).toBeNull();
    expect(pickCompanion([st('elena', p.x + 400, p.z)], p)).toBeNull();
    // nearest ineligible (hunting / riding / reserved / dead): the next within 50 m
    const sara = st('sara', p.x + 30, p.z);
    expect(pickCompanion([st('lisanna', p.x + 5, p.z, { eligible: false, mode: 'hunt' }), sara], p)?.name).toBe('Sara');
    expect(pickCompanion([st('lisanna', p.x + 5, p.z, { eligible: false, vehicle: 'car' }), sara], p)?.name).toBe('Sara');
    expect(pickCompanion([st('lisanna', p.x + 5, p.z, { eligible: false }), sara], p)?.name).toBe('Sara');
    // candidates are nearest-first, so a denied reservation falls to the next one
    const list = missionCandidates([sara, st('valeria', p.x + 12, p.z), st('elena', p.x + 49, p.z)], p);
    expect(list.map((n) => n.name)).toEqual(['Valeria', 'Sara', 'Elena']);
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

  it('the dialogue spot is anchored: turning on the spot does not swing it round the player', () => {
    const safe = (x: number, z: number) => ({ x, z });
    const first = anchoredFrontSpot(null, { x: 0, z: 0, yaw: 0 }, safe)!;
    // Andrea on the phone turns to look at her: same spot, she can actually arrive
    for (const yaw of [0.8, 1.6, 3.1, -2.2])
      expect(anchoredFrontSpot(first, { x: 0.4, z: -0.3, yaw }, safe)).toBe(first);
    // the player walks away: a fresh spot in front of the new position
    const moved = anchoredFrontSpot(first, { x: 10, z: 0, yaw: Math.PI / 2 }, safe)!;
    expect(moved).not.toBe(first);
    expect(Math.hypot(moved.spot.x - 10, moved.spot.z)).toBeGreaterThan(3);
    // nowhere safe to stand: keep the old spot instead of targeting the player
    expect(anchoredFrontSpot(first, { x: 20, z: 0, yaw: 0 }, () => null)).toBe(first);
    expect(anchoredFrontSpot(null, { x: 0, z: 0, yaw: 0 }, () => null)).toBeNull();
  });

  it('arrival: on the spot, or stopped at talking distance — never while circling', () => {
    const p = { x: 0, z: 0 }, spot = { x: 0.9, z: -3.6 };
    expect(missionArrived({ x: 0.9, z: -3.4, speed: 2 }, spot, p)).toBe(true);       // on the spot
    expect(missionArrived({ x: -3.4, z: 0.6, speed: 0 }, spot, p)).toBe(true);       // host spot, synced heading differed
    expect(missionArrived({ x: -3.4, z: 0.6, speed: 2.5 }, spot, p)).toBe(false);    // still circling her
    expect(missionArrived({ x: 0, z: -1.2, speed: 0 }, spot, p)).toBe(false);        // inside personal space
    expect(missionArrived({ x: 0, z: -6, speed: 0 }, spot, p)).toBe(false);          // stopped too far away
  });

  it('she stops in front and proposes instead of orbiting the player (Andrea, phone)', () => {
    // the player stands still turning to look at her; she comes from 20 m away
    const player = { x: 0, z: 0 };
    const peers = [{ id: 'local-player', player: true, x: 0, z: 0, heading: 0, speed: 0 }];
    const run = (targetOf: (yaw: number) => { x: number; z: number }) => {
      const b = new MuseBrain([[20, 0], [40, 0]], 0);
      b.x = 20; b.z = 0;
      b.reserveMission('andrea', 0, 0);
      let arrivedAt = -1;
      for (let i = 0; i < 1800; i++) {           // 60 s at 30 Hz
        const yaw = i / 30 * 0.7;                // turning on the phone
        const t = targetOf(yaw);
        b.missionTo(t.x, t.z);
        b.step(1 / 30, player, null, undefined, undefined, undefined, peers);
        const spot = anchoredFrontSpot(null, { ...player, yaw: 0 }, (x, z) => ({ x, z }))!.spot;
        if (arrivedAt < 0 && missionArrived(b, spot, player)) arrivedAt = i / 30;
      }
      return { b, arrivedAt };
    };
    // old host behaviour: target = the player's exact position, every frame.
    // Personal space keeps pushing her off it: a minute later she is still
    // moving round him, never stopped at talking distance.
    const old = run(() => player);
    expect(Math.hypot(old.b.x, old.b.z)).toBeGreaterThan(0.8);
    expect(old.b.speed).toBeGreaterThan(0.05);
    // anchored front spot: she arrives, stops in front, dialogue can fire
    let anchored: ReturnType<typeof anchoredFrontSpot> = null;
    const fixed = run((yaw) => {
      anchored = anchoredFrontSpot(anchored, { ...player, yaw }, (x, z) => ({ x, z }));
      return anchored!.spot;
    });
    expect(fixed.arrivedAt).toBeGreaterThan(0);
    expect(fixed.arrivedAt).toBeLessThan(30);
    expect(fixed.b.speed).toBe(0);
    const d = Math.hypot(fixed.b.x, fixed.b.z);
    expect(d).toBeGreaterThan(2.6);              // outside personal space, talking distance
    expect(d).toBeLessThan(4.6);
  });
});
