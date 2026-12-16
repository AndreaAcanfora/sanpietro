import { describe, expect, it } from 'vitest';
import { MuseBrain, npcVehicleBody, trafficPenetration, type NpcTrafficBody, type NpcTrafficWorld } from '../src/musenpc';
import { Colliders, boxSegments } from '../src/colliders';
import { crashDamage } from '../src/car/damage';

/**
 * Issue #324: a companion at the wheel must treat every other vehicle as a
 * solid body — a player's car (stopped, slow, or coming the other way),
 * another companion's car, a parked car, a wall — braking, steering round or
 * holding instead of driving through it, reversing out when blocked, and
 * recording a hard hit for the damage system. The road here is the fake
 * straight-leg router of musenpc.test.ts; the traffic bodies are what main.ts
 * builds from the poses every client sees.
 */
const road = (x: number, z: number, tx: number, tz: number) => [{ x, z }, { x: tx, z: tz }];
const fwd = (h: number): [number, number] => [-Math.sin(h), -Math.cos(h)];

function startRide(vehicle: 'car' | 'scooter' = 'car'): MuseBrain {
  const b = new MuseBrain();
  b.command({ k: 'trip', vehicle }, { x: 3404, z: -628 });
  for (let i = 0; i < 4000 && !(b.tripPhase === 'ride' && b.speed > 5); i++)
    b.step(0.05, null, null, undefined, undefined, road);
  expect(b.tripPhase).toBe('ride');
  expect(b.speed).toBeGreaterThan(5);
  return b;
}
/** a traffic body `ahead` metres in front of her nose, `side` to her right */
function aheadOf(b: MuseBrain, ahead: number, side = 0, kind: 'car' | 'scooter' | 'person' = 'car',
  heading = b.vehicleHeading, vx = 0, vz = 0): NpcTrafficBody {
  const [fx, fz] = fwd(b.vehicleHeading);
  const rx = Math.cos(b.vehicleHeading), rz = -Math.sin(b.vehicleHeading);
  const x = b.vehicleX + fx * ahead + rx * side, z = b.vehicleZ + fz * ahead + rz * side;
  if (kind === 'person') return { id: 'person', x, z, heading, halfL: 0.35, halfW: 0.35, vx, vz, kind };
  return npcVehicleBody(kind, x, z, heading, vx, vz, 'other');
}
function ownBody(b: MuseBrain): NpcTrafficBody {
  const [fx, fz] = fwd(b.vehicleHeading);
  return npcVehicleBody(b.vehicle as 'car' | 'scooter', b.vehicleX, b.vehicleZ, b.vehicleHeading,
    fx * b.vehicleSpeed, fz * b.vehicleSpeed, 'self');
}
function overlap(b: MuseBrain, other: NpcTrafficBody): number {
  return trafficPenetration(ownBody(b), other)?.depth ?? 0;
}
/** run until she parks and gets off (vehicle null), or the step budget ends */
function runToParked(b: MuseBrain, traffic: () => NpcTrafficWorld, maxSteps = 8000): boolean {
  for (let i = 0; i < maxSteps && b.vehicle; i++)
    b.step(0.05, null, null, undefined, undefined, road, [], traffic());
  return !b.vehicle;
}

describe('NPC driving collisions (#324)', () => {
  it('traffic boxes: overlap depth, apart, and rotated', () => {
    const a = npcVehicleBody('car', 0, 0, 0);
    expect(trafficPenetration(a, npcVehicleBody('car', 0, -10, 0))).toBeNull();       // 10 m ahead (north)
    const hit = trafficPenetration(a, npcVehicleBody('car', 0, -3, 0));                // noses 3 m apart
    expect(hit).not.toBeNull();
    expect(hit!.depth).toBeCloseTo(4.02 - 3, 1);
    expect(hit!.nz).toBeGreaterThan(0.9);                                              // pushed back south, out of it
    expect(trafficPenetration(a, npcVehicleBody('car', 3.2, 0, Math.PI / 2))).toBeNull();  // beside, turned away
  });

  it('a stopped player car ahead: brakes, steers round it, never overlaps, then parks', () => {
    const b = startRide('car');
    const other = aheadOf(b, 15);
    let maxOverlap = 0, minSpeedNear = Infinity, passed = false;
    for (let i = 0; i < 1600 && b.vehicle && !passed; i++) {
      b.step(0.05, null, null, undefined, undefined, road, [], { bodies: [other] });
      maxOverlap = Math.max(maxOverlap, overlap(b, other));
      const [fx, fz] = fwd(b.vehicleHeading);
      const ahead = (other.x - b.vehicleX) * fx + (other.z - b.vehicleZ) * fz;
      if (Math.abs(ahead) < 8) minSpeedNear = Math.min(minSpeedNear, b.speed);
      if (ahead < -5) passed = true;
    }
    expect(maxOverlap).toBeLessThan(0.02);          // no compenetration, ever
    expect(passed).toBe(true);                      // she went round it, not through it
    expect(minSpeedNear).toBeLessThan(4.5);         // and slowed right down to do it
    expect(b.impacts.every((im) => crashDamage(im.speed) === 0)).toBe(true);   // no dent for a clean pass
    expect(runToParked(b, () => ({ bodies: [] }))).toBe(true);   // no regression: parks and gets off
  });

  it('a slower player car ahead: follows at its speed, no overlap, goes when it clears', () => {
    const b = startRide('car');
    const [fx, fz] = fwd(b.vehicleHeading);
    const other = aheadOf(b, 13, 0, 'car', b.vehicleHeading, fx * 3, fz * 3);
    let maxOverlap = 0, settled = 0;
    for (let i = 0; i < 400; i++) {                  // 20 s behind it at 3 m/s
      other.x += other.vx! * 0.05; other.z += other.vz! * 0.05;
      b.step(0.05, null, null, undefined, undefined, road, [], { bodies: [other] });
      maxOverlap = Math.max(maxOverlap, overlap(b, other));
      if (i > 300) settled = Math.max(settled, b.speed);
    }
    expect(maxOverlap).toBeLessThan(0.02);
    expect(settled).toBeLessThan(4.6);               // matched its pace instead of ramming it
    expect(settled).toBeGreaterThan(1.5);            // still rolling with it, not stopped dead
    expect(runToParked(b, () => ({ bodies: [] }))).toBe(true);
  });

  it('a player car coming the other way: keeps right, passes with room, no overlap', () => {
    const b = startRide('car');
    const [fx, fz] = fwd(b.vehicleHeading);
    const other = aheadOf(b, 26, 0, 'car', b.vehicleHeading + Math.PI, -fx * 5, -fz * 5);
    let maxOverlap = 0, minCentre = Infinity, passed = false;
    for (let i = 0; i < 1200 && b.vehicle && !passed; i++) {
      other.x += other.vx! * 0.05; other.z += other.vz! * 0.05;
      b.step(0.05, null, null, undefined, undefined, road, [], { bodies: [other] });
      maxOverlap = Math.max(maxOverlap, overlap(b, other));
      minCentre = Math.min(minCentre, Math.hypot(other.x - b.vehicleX, other.z - b.vehicleZ));
      const [gx, gz] = fwd(b.vehicleHeading);
      if ((other.x - b.vehicleX) * gx + (other.z - b.vehicleZ) * gz < -6) passed = true;
    }
    expect(maxOverlap).toBeLessThan(0.02);
    expect(minCentre).toBeGreaterThan(1.6);          // a body's width apart at the closest
    expect(passed).toBe(true);
    expect(runToParked(b, () => ({ bodies: [] }))).toBe(true);
  });

  it('two companions in cars: the follower never enters the leader, both park', () => {
    const a = startRide('car');
    for (let i = 0; i < 240; i++) a.step(0.05, null, null, undefined, undefined, road);   // leader away
    const b = new MuseBrain();
    b.command({ k: 'trip', vehicle: 'car' }, { x: 3404, z: -628 });
    const bodyOf = (x: MuseBrain, id: string): NpcTrafficBody[] =>
      x.vehicle === 'car' && x.tripPhase ? [{ ...ownBody(x), id }] : [];
    let maxOverlap = 0;
    for (let i = 0; i < 9000 && (a.vehicle || b.vehicle); i++) {
      if (a.vehicle) a.step(0.05, null, null, undefined, undefined, road, [], { bodies: bodyOf(b, 'follower') });
      if (b.vehicle) b.step(0.05, null, null, undefined, undefined, road, [], { bodies: bodyOf(a, 'leader') });
      if (a.vehicle === 'car' && b.vehicle === 'car')
        maxOverlap = Math.max(maxOverlap, trafficPenetration(ownBody(a), ownBody(b))?.depth ?? 0);
    }
    expect(maxOverlap).toBeLessThan(0.02);
    expect(a.vehicle).toBeNull(); expect(b.vehicle).toBeNull();   // both parked and got off
  });

  it('a parked car in the road (world colliders): probes it, steers round, no overlap', () => {
    const b = startRide('car');
    const parked = aheadOf(b, 16);
    const colliders = new Colliders();
    colliders.set('car:parked', boxSegments(parked.x, parked.z, parked.heading,
      [-parked.halfW + 0.04, -parked.halfL + 0.06], [parked.halfW - 0.04, parked.halfL - 0.06], 2));
    const push = (x: number, z: number, r: number) => colliders.push(x, z, 0, r);
    let maxOverlap = 0, passed = false;
    for (let i = 0; i < 1600 && b.vehicle && !passed; i++) {
      b.step(0.05, null, null, undefined, undefined, road, [], { push });
      maxOverlap = Math.max(maxOverlap, overlap(b, parked));
      const [fx, fz] = fwd(b.vehicleHeading);
      if ((parked.x - b.vehicleX) * fx + (parked.z - b.vehicleZ) * fz < -5) passed = true;
    }
    expect(maxOverlap).toBeLessThan(0.02);
    expect(passed).toBe(true);
    expect(runToParked(b, () => ({ push }))).toBe(true);
  });

  it('a wall across the whole road: stops, reverses out, retries, then parks instead of pushing for ever', () => {
    const b = startRide('car');
    const [fx, fz] = fwd(b.vehicleHeading);
    const rx = Math.cos(b.vehicleHeading), rz = -Math.sin(b.vehicleHeading);
    const wx = b.vehicleX + fx * 16, wz = b.vehicleZ + fz * 16;
    const colliders = new Colliders();
    colliders.add({ x0: wx - rx * 14, z0: wz - rz * 14, x1: wx + rx * 14, z1: wz + rz * 14, top: 3 });
    const push = (x: number, z: number, r: number) => colliders.push(x, z, 0, r);
    let minDist = Infinity, reversed = false;
    for (let i = 0; i < 4000 && b.vehicle; i++) {
      b.step(0.05, null, null, undefined, undefined, road, [], { push });
      minDist = Math.min(minDist, (wx - b.vehicleX) * fx + (wz - b.vehicleZ) * fz);
      if (b.vehicleSpeed < -0.5) reversed = true;
    }
    expect(minDist).toBeGreaterThan(1.85);           // the nose never entered the wall
    expect(reversed).toBe(true);                     // she manoeuvred out, not just sat there
    expect(b.vehicle).toBeNull();                    // and gave up cleanly: parked, back on foot
    expect(b.mode).toBe('wander');
  });

  it('on the scooter too: round a stopped car, no overlap, parks', () => {
    const b = startRide('scooter');
    const other = aheadOf(b, 15);
    let maxOverlap = 0, passed = false;
    for (let i = 0; i < 1600 && b.vehicle && !passed; i++) {
      b.step(0.05, null, null, undefined, undefined, road, [], { bodies: [other] });
      maxOverlap = Math.max(maxOverlap, overlap(b, other));
      const [fx, fz] = fwd(b.vehicleHeading);
      if ((other.x - b.vehicleX) * fx + (other.z - b.vehicleZ) * fz < -5) passed = true;
    }
    expect(maxOverlap).toBeLessThan(0.02);
    expect(passed).toBe(true);
    expect(runToParked(b, () => ({ bodies: [] }))).toBe(true);
  });

  it('somebody on foot in the road (traffic body): hard brake, hold, no reversing round them', () => {
    const b = startRide('car');
    const person = aheadOf(b, 10, 0, 'person');
    let maxDecel = 0, reversed = false;
    for (let i = 0; i < 300 && b.speed > 0.3; i++) {
      b.step(0.05, null, null, undefined, undefined, road, [], { bodies: [person] });
      maxDecel = Math.max(maxDecel, b.vehicleDecel);
      if (b.vehicleSpeed < -0.5) reversed = true;
    }
    expect(maxDecel).toBeGreaterThan(4.5);           // a real slam, skid territory
    expect(b.speed).toBeLessThanOrEqual(0.3);
    expect(Math.hypot(b.vehicleX - person.x, b.vehicleZ - person.z)).toBeGreaterThan(2);
    for (let i = 0; i < 200; i++) {                  // still there: she waits, never manoeuvres round a person
      b.step(0.05, null, null, undefined, undefined, road, [], { bodies: [person] });
      if (b.vehicleSpeed < -0.5) reversed = true;
    }
    expect(reversed).toBe(false);
    expect(b.speed).toBeLessThanOrEqual(0.3);
    // they step away: she goes again and parks as usual
    expect(runToParked(b, () => ({ bodies: [] }))).toBe(true);
  });

  it('a car cutting in at the last moment: solid contact, hard impact recorded for the damage', () => {
    const b = startRide('car');
    const other = aheadOf(b, 2.6);                   // suddenly right at her nose, stopped
    for (let i = 0; i < 60; i++)
      b.step(0.05, null, null, undefined, undefined, road, [], { bodies: [other] });
    expect(overlap(b, other)).toBeLessThan(0.02);    // pushed out, not left inside it
    expect(b.impacts.length).toBeGreaterThan(0);
    expect(b.impacts[0].zone).toBe('front');
    expect(crashDamage(b.impacts[0].speed)).toBeGreaterThan(0);   // bends like a player's crash
    expect(b.speed).toBeLessThan(1);                 // and the speed into it is killed
  });
});
