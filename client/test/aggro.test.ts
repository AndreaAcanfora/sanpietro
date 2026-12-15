import { describe, expect, it } from 'vitest';
import { aggroExpired, mitraHitChance, MITRA_DAMAGE, MitraFire, segmentDistance, shotThreatensNpc } from '../src/aggro';
import { MuseBrain, NPC_PERSONAS } from '../src/musenpc';

// Lisanna standing at the origin, feet at y=2 (the lungomare)
const feet = { x: 0, y: 2, z: 0 };

describe('shot at a companion: the retaliation trigger', () => {
  it('a hit triggers her', () => {
    // muzzle 10 m west at chest height, round stopping in her body
    expect(shotThreatensNpc([-10, 3.15, 0], [-0.2, 3.15, 0], feet)).toBe(true);
  });
  it('a near miss cracking past her triggers her', () => {
    expect(shotThreatensNpc([-10, 3.3, 0.7], [10, 3.3, 0.7], feet)).toBe(true);
    expect(shotThreatensNpc([-10, 3.0, -1.0], [10, 3.0, -1.0], feet)).toBe(true);
  });
  it('a round thudding into the wall just beside her triggers her', () => {
    // stopped by a wall half a metre in front of her, a little to the side
    expect(shotThreatensNpc([-10, 3.15, 0.4], [-0.5, 3.15, 0.4], feet)).toBe(true);
  });
  it('unrelated distant gunfire does not', () => {
    expect(shotThreatensNpc([-30, 3.15, 8], [30, 3.15, 8], feet)).toBe(false);      // across the square
    expect(shotThreatensNpc([-10, 3.15, 0], [-4, 3.15, 0], feet)).toBe(false);      // stopped well short
    expect(shotThreatensNpc([-10, 6.5, 0], [10, 6.5, 0], feet)).toBe(false);        // over her head
    expect(shotThreatensNpc([5, 3.15, 0], [20, 3.15, 0], feet)).toBe(false);        // fired away from her
  });
  it('segment distance is the true closest approach', () => {
    expect(segmentDistance([0, 0, 0], [10, 0, 0], [5, 3, 0], [5, 5, 0])).toBeCloseTo(3);
    expect(segmentDistance([0, 0, 0], [10, 0, 0], [5, -1, 0], [5, 1, 0])).toBeCloseTo(0);
  });
});

describe('the mitra burst', () => {
  it('fires bursts with a breath between, first round at once', () => {
    const f = new MitraFire();
    let rounds = 0;
    for (let t = 0; t < 1.0; t += 0.01) rounds += f.update(0.01, true).rounds;
    expect(rounds).toBeGreaterThanOrEqual(6);          // a full burst inside a second
    expect(rounds).toBeLessThanOrEqual(12);            // not a continuous hose
  });
  it('no line of sight, no rounds and no damage ticks', () => {
    const f = new MitraFire();
    for (let t = 0; t < 3; t += 0.05) {
      const r = f.update(0.05, false);
      expect(r.rounds).toBe(0);
      expect(r.tick).toBe(false);
    }
  });
  it('damage ticks at most twice a second', () => {
    const f = new MitraFire();
    let ticks = 0;
    for (let t = 0; t < 4; t += 0.01) if (f.update(0.01, true).tick) ticks++;
    expect(ticks).toBeGreaterThanOrEqual(7);
    expect(ticks).toBeLessThanOrEqual(8);
  });
  it('is genuinely lethal in the open, but not instant', () => {
    // expected seconds to kill a standing shooter who stays and fights, by distance
    for (const [dist, maxS] of [[8, 3.5], [18, 4.5], [35, 7]] as const) {
      const ticksToKill = 100 / (MITRA_DAMAGE * mitraHitChance(dist, 0));
      expect(ticksToKill * 0.5).toBeLessThan(maxS);
      expect(ticksToKill * 0.5).toBeGreaterThan(1.5);   // time to run or take cover
    }
    // running helps, never makes her harmless nearby
    expect(mitraHitChance(10, 10.2)).toBeGreaterThan(0.55);
    expect(mitraHitChance(60, 0)).toBe(0);               // out of range: she pursues instead
  });
});

describe('she stops when the shooter is gone', () => {
  it('escaped far away, lost for good, or long enough', () => {
    expect(aggroExpired({ dist: 90, farT: 3, noLosT: 0, aggroT: 10 })).toBe(true);
    expect(aggroExpired({ dist: 90, farT: 1, noLosT: 0, aggroT: 10 })).toBe(false);
    expect(aggroExpired({ dist: 40, farT: 0, noLosT: 12, aggroT: 30 })).toBe(true);
    expect(aggroExpired({ dist: 15, farT: 0, noLosT: 12, aggroT: 30 })).toBe(false);  // hiding close: she comes round
    expect(aggroExpired({ dist: 15, farT: 0, noLosT: 0, aggroT: 121 })).toBe(true);
  });
});

describe('the brain: retaliation interrupts anything', () => {
  it('all four companions retaliate the same way', () => {
    for (const p of NPC_PERSONAS) {
      const b = new MuseBrain(p.route, p.start);
      expect(b.retaliate('self:roy', { x: b.x + 5, z: b.z })).toBe(true);
      expect(b.mode).toBe('hunt');
      expect(b.mitra).toBe(true);
      expect(b.prey).toBe('self:roy');
    }
  });
  it('sitting, following and routines are interrupted; calm resumes the stroll', () => {
    const b = new MuseBrain();
    b.command({ k: 'emote', emote: 'sit' }, { x: b.x + 2, z: b.z });
    expect(b.emote).toBe('sit');
    b.retaliate('self:roy', { x: b.x + 6, z: b.z });
    expect(b.emote).toBeNull();
    expect(b.mitra).toBe(true);
    b.calm();
    expect(b.mitra).toBe(false);
    expect(b.prey).toBe('');
    expect(b.mode).toBe('wander');
  });
  it('she pursues the shooter, faster than a commanded hunt', () => {
    const b = new MuseBrain([[0, 0], [0, 10]], 0);
    b.x = 0; b.z = 0;
    b.retaliate('self:roy', { x: 30, z: 0 });
    let maxSpeed = 0;
    for (let i = 0; i < 40; i++) { b.step(0.1, null, { x: 30, z: 0 }); maxSpeed = Math.max(maxSpeed, b.speed); }
    expect(maxSpeed).toBeGreaterThan(6);
    expect(b.x).toBeGreaterThan(10);                    // closing on the shooter
    expect(Math.abs(b.heading - -Math.PI / 2)).toBeLessThan(0.6);   // facing east, at them
  });
  it('the dead do not retaliate, and death puts the mitra away', () => {
    const b = new MuseBrain();
    b.retaliate('self:roy');
    expect(b.hurt(200)).toBe(true);
    expect(b.dead).toBe(true);
    expect(b.mitra).toBe(false);
    expect(b.retaliate('self:roy')).toBe(false);
    for (let i = 0; i < 60; i++) b.step(0.1, null);     // respawn: strolling, unarmed
    expect(b.dead).toBe(false);
    expect(b.mitra).toBe(false);
    expect(b.mode).toBe('wander');
  });
  it('a command puts the mitra away (fermati works)', () => {
    const b = new MuseBrain();
    b.retaliate('self:roy');
    b.command({ k: 'stop' }, { x: b.x + 3, z: b.z });
    expect(b.mitra).toBe(false);
    expect(b.mode).toBe('stop');
  });
  it('behind cover she closes right in instead of holding her ring', () => {
    const b = new MuseBrain([[0, 0], [0, 10]], 0);
    b.x = 0; b.z = 0;
    b.retaliate('self:roy', { x: 12, z: 0 });
    b.closeIn = true;
    for (let i = 0; i < 60; i++) b.step(0.1, null, { x: 12, z: 0 });
    expect(Math.hypot(b.x - 12, b.z)).toBeLessThan(5);
  });
  it('shot at while riding: she stops the vehicle first, then takes out the mitra', () => {
    const b = new MuseBrain();
    b.command({ k: 'trip', vehicle: 'scooter' }, { x: b.x, z: b.z });
    // walk to the scooter, mount, ride a while
    const routeCar = (x: number, z: number, tx: number, tz: number) => [{ x, z }, { x: tx, z: tz }];
    for (let i = 0; i < 4000 && !(b.tripPhase === 'ride' && b.speed > 2); i++)
      b.step(0.05, null, null, undefined, undefined, routeCar);
    expect(b.tripPhase).toBe('ride');
    expect(b.speed).toBeGreaterThan(2);
    expect(b.retaliate('self:roy')).toBe(true);
    expect(b.mitra).toBe(false);                        // not firing from the saddle
    for (let i = 0; i < 600 && !b.mitra; i++) b.step(0.05, null, { x: b.x + 10, z: b.z }, undefined, undefined, routeCar);
    expect(b.vehicle).toBeNull();                       // stopped and off it
    expect(b.mitra).toBe(true);
    expect(b.mode).toBe('hunt');
    expect(b.prey).toBe('self:roy');
  });
});
