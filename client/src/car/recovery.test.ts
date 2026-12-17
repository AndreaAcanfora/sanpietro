import { describe, expect, it } from 'vitest';
import { encodeDamage, freshDamage } from './damage';
import {
  carsOverlap, inTown, isBrokenDamage, RecoveryQueue, repairCodeAt, repairDamageAt,
  repairGlassAt, unseenReset, REPAIR_SECONDS,
} from './recovery';

const dmg = (hp: number, stage: 0 | 1 | 2 = 0) =>
  encodeDamage({ hp, stage, fireLeft: 0, zones: { front: 0.8, rear: 0.2, left: 0.5, right: 0, roof: 0.4 } });

describe('broken cars (#339)', () => {
  it('a burnt wreck and a barely-driving car are broken; a dented or burning one is not', () => {
    expect(isBrokenDamage(dmg(0, 2))).toBe(true);
    expect(isBrokenDamage(dmg(20))).toBe(true);
    expect(isBrokenDamage(dmg(21))).toBe(false);
    expect(isBrokenDamage(dmg(60))).toBe(false);
    expect(isBrokenDamage(dmg(0, 1))).toBe(false);   // burning: let it explode first
    expect(isBrokenDamage(undefined)).toBe(false);
    expect(isBrokenDamage(encodeDamage(freshDamage()))).toBe(false);
  });

  it('the town ellipse covers Carloforte and leaves the coast roads outside', () => {
    expect(inTown(3400, -650)).toBe(true);     // lungomare / statue
    expect(inTown(3241, -342)).toBe(true);     // Piazza Pegli
    expect(inTown(3323, -1087)).toBe(true);    // Carabinieri
    expect(inTown(2950, -700)).toBe(true);     // western streets
    expect(inTown(2500, -200)).toBe(false);    // towards Giunco
    expect(inTown(3600, 600)).toBe(false);     // south coast road
    expect(inTown(3320, -1500)).toBe(false);   // past the walls, open country
  });

  it('one minute of hammering straightens the car progressively to new', () => {
    expect(REPAIR_SECONDS).toBe(60);
    const start = dmg(0, 2);
    const mid = repairDamageAt(start, 0.5);
    expect(mid.zones.front).toBeCloseTo(0.4);
    expect(mid.stage).toBe(2);                  // still a burnt shell half-way
    const late = repairDamageAt(start, 0.9);
    expect(late.stage).toBe(0);
    expect(late.hp).toBeGreaterThan(80);
    const done = repairDamageAt(start, 1);
    expect(done.hp).toBe(100);
    expect(done.zones.front).toBe(0);
    expect(repairCodeAt(start, 1)).toBe(encodeDamage(freshDamage()));
    // health never goes backwards as the minute passes
    let prev = -1;
    for (let p = 0; p <= 1.001; p += 0.1) {
      const hp = repairDamageAt(start, Math.min(1, p)).hp;
      expect(hp).toBeGreaterThanOrEqual(prev);
      prev = hp;
    }
  });

  it('broken panes come back over the minute, all of them by the end', () => {
    expect(repairGlassAt(63, 0)).toBe(63);
    expect(repairGlassAt(63, 0.5)).not.toBe(63);
    expect(repairGlassAt(63, 0.5)).not.toBe(0);
    expect(repairGlassAt(63, 1)).toBe(0);
    expect(repairGlassAt(0, 0.5)).toBe(0);
  });

  it('an outside-town wreck resets only when nobody can see either end', () => {
    const car = { id: 'a', x: 2000, z: 0, glass: 0 };
    const home = { x: 3400, z: -650 };
    expect(unseenReset(car, home, [])).toBe(true);
    expect(unseenReset(car, home, [{ x: 2050, z: 0 }])).toBe(false);      // watching the wreck
    expect(unseenReset(car, home, [{ x: 3450, z: -650 }])).toBe(false);   // watching its parking place
    expect(unseenReset(car, home, [{ x: 3000, z: 500 }])).toBe(true);
    expect(unseenReset({ ...car, x: 3400, z: -650 }, home, [])).toBe(false); // in town: NPC job
  });

  it('the queue hands out one town car at a time, oldest first, with cooldowns', () => {
    const q = new RecoveryQueue();
    const a = { id: 'a', x: 3400, z: -650, glass: 0 };
    const b = { id: 'b', x: 3350, z: -700, glass: 0 };
    const out = { id: 'c', x: 2000, z: 0, glass: 0 };
    q.observe([a, out], new Set(), 0);
    q.observe([a, b, out], new Set(), 1);
    expect(q.size).toBe(2);                       // the outside one is not queued
    expect(q.next(undefined, 1)?.id).toBe('a');   // oldest first
    expect(q.next('a', 1)).toBeUndefined();       // one job at a time
    q.cool('a', 1, 30);                           // player took it: retry later
    expect(q.next(undefined, 2)?.id).toBe('b');
    q.observe([b], new Set(), 40);               // a gone (repaired/taken): forgotten
    expect(q.next(undefined, 40)?.id).toBe('b');
    q.observe([a, b], new Set(['b']), 41);        // b taken by a player: not handed out
    expect(q.next(undefined, 41)?.id).toBe('a');
  });

  it('a home parking place counts occupied only on a real overlap', () => {
    const home = { x: 0, z: 0, yaw: 0, W: 1.8, L: 4.2 };
    expect(carsOverlap(home, { ...home, x: 0.5 })).toBe(true);          // another car in the bay
    expect(carsOverlap(home, { ...home, x: 2.0 })).toBe(false);         // the next bay along
    expect(carsOverlap(home, { ...home, z: 4.6 })).toBe(false);         // nose-to-tail, clear
    expect(carsOverlap(home, { ...home, x: 1.2, yaw: Math.PI / 2 })).toBe(true);
  });
});
