import { describe, expect, it } from 'vitest';
import { Bend, BREAKABLES, cleanFallen, fallDirection, impactOutcome, restoreDue, Topple, RESTORE_MS } from '../src/breakable';

describe('breakable thresholds (#342)', () => {
  it('below the threshold it only bends, more the harder the tap', () => {
    for (const kind of ['sign', 'tree', 'lamp'] as const) {
      const s = BREAKABLES[kind];
      const soft = impactOutcome(kind, s.fallSpeed * 0.4, s.fallSpeed * 0.4, 0);
      const hard = impactOutcome(kind, s.fallSpeed * 0.95, s.fallSpeed * 0.95, 0);
      expect(soft.falls).toBe(false);
      expect(hard.falls).toBe(false);
      expect(hard.bend).toBeGreaterThan(soft.bend);
      expect(hard.bend).toBeLessThan(0.2);
    }
  });

  it('thresholds differ by kind: sign easiest, black lamp hardest', () => {
    expect(BREAKABLES.sign.fallSpeed).toBeLessThan(BREAKABLES.tree.fallSpeed);
    expect(BREAKABLES.tree.fallSpeed).toBeLessThan(BREAKABLES.lamp.fallSpeed);
    // 3 m/s into each: the sign falls, the tree and the lamp only bend
    expect(impactOutcome('sign', 3, 3, 0).falls).toBe(true);
    expect(impactOutcome('tree', 3, 3, 0).falls).toBe(false);
    expect(impactOutcome('lamp', 3, 3, 0).falls).toBe(false);
    // 5 m/s: sign and tree fall, the lamp still stands
    expect(impactOutcome('tree', 5, 5, 0).falls).toBe(true);
    expect(impactOutcome('lamp', 5, 5, 0).falls).toBe(false);
  });

  it('a glancing blow is judged by the speed into it, not along it', () => {
    // fast along the road, barely into the post: no fall
    expect(impactOutcome('lamp', 20, 2, 0.9).falls).toBe(false);
  });
});

describe('the car slows but never stops (#342)', () => {
  it('speed after, by kind, at the same speed in', () => {
    // measured table (docs/breakable.md): 36 km/h in
    const v = 10;
    expect(impactOutcome('sign', v, v, 0).speedAfter).toBeCloseTo(9.7, 1);
    expect(impactOutcome('tree', v, v, 0).speedAfter).toBeCloseTo(9.06, 1);
    expect(impactOutcome('lamp', v, v, 0).speedAfter).toBeCloseTo(7.87, 1);
    // 72 km/h in: everything is a smaller share of the speed
    expect(impactOutcome('lamp', 20, 20, 0).speedAfter).toBeCloseTo(19.03, 1);
  });

  it('just over the threshold it still passes, slowed hard', () => {
    for (const kind of ['sign', 'tree', 'lamp'] as const) {
      const s = BREAKABLES[kind];
      const o = impactOutcome(kind, s.fallSpeed, s.fallSpeed, 0);
      expect(o.falls).toBe(true);
      expect(o.speedAfter).toBeGreaterThan(0.7);
      expect(o.speedAfter).toBeLessThan(s.fallSpeed);
      expect(o.keep).toBeGreaterThanOrEqual(s.keepShare - 1e-9);
    }
  });

  it('damage grows with the kind and the speed', () => {
    expect(impactOutcome('sign', 12, 12, 0).damageSpeed)
      .toBeLessThan(impactOutcome('tree', 12, 12, 0).damageSpeed);
    expect(impactOutcome('tree', 12, 12, 0).damageSpeed)
      .toBeLessThan(impactOutcome('lamp', 12, 12, 0).damageSpeed);
  });

  it('an off-centre hit slews the car away from that corner', () => {
    // left corner (+1) hit: nose pushed right, yaw rate negative; and back
    expect(impactOutcome('lamp', 12, 12, 1).yawKick).toBeLessThan(0);
    expect(impactOutcome('lamp', 12, 12, -1).yawKick).toBeGreaterThan(0);
    expect(impactOutcome('lamp', 12, 12, 0).yawKick).toBe(0);
    // contained: a skid, not a spin
    expect(Math.abs(impactOutcome('lamp', 30, 30, 1).yawKick)).toBeLessThan(0.2);
  });
});

describe('fall direction (#342)', () => {
  it('dead centre: straight where the car was going', () => {
    const [dx, dz] = fallDirection(0, -10, 0);   // heading north
    expect(dx).toBeCloseTo(0);
    expect(dz).toBeCloseTo(-1);
  });
  it('a corner clip throws it towards that side', () => {
    // heading north, left corner hits: falls north-west of the line of travel
    const [dx, dz] = fallDirection(0, -10, 1);
    expect(dx).toBeLessThan(-0.3);
    expect(dz).toBeLessThan(-0.8);
    const [rx] = fallDirection(0, -10, -1);
    expect(rx).toBeGreaterThan(0.3);
  });
});

describe('the topple (#342)', () => {
  const fallTime = (kind: 'sign' | 'tree' | 'lamp') => {
    const t = new Topple(kind);
    let time = 0;
    while (!t.landed && time < 10) { t.step(1 / 120); time += 1 / 120; }
    return { t, time };
  };
  it('the sign snaps down fast, the black lamp goes slowly with inertia', () => {
    expect(fallTime('sign').time).toBeLessThan(fallTime('tree').time);
    expect(fallTime('tree').time).toBeLessThan(fallTime('lamp').time);
    expect(fallTime('sign').time).toBeLessThan(0.9);
    expect(fallTime('lamp').time).toBeGreaterThan(1.0);
  });
  it('it bounces a little and settles at its rest angle', () => {
    const t = new Topple('tree');
    let bounced = false, time = 0;
    while (!t.step(1 / 120) && time < 10) { if (t.landed && t.angle < BREAKABLES.tree.restAngle - 0.01) bounced = true; time += 1 / 120; }
    expect(bounced).toBe(true);
    expect(t.resting).toBe(true);
    expect(t.angle).toBeCloseTo(BREAKABLES.tree.restAngle);
  });
  it('a bend leans, oscillates and comes back upright', () => {
    const b = new Bend('sign', 0.14);
    let peak = 0, crossed = false, time = 0;
    while (!b.step(1 / 120) && time < 10) {
      peak = Math.max(peak, b.angle);
      if (peak > 0.05 && b.angle < 0) crossed = true;
      time += 1 / 120;
    }
    expect(peak).toBeGreaterThan(0.08);
    expect(crossed).toBe(true);
    expect(b.angle).toBe(0);
  });
});

describe('shared fallen state (#342)', () => {
  it('cleanFallen accepts a real one and normalises the direction', () => {
    const f = cleanFallen({ key: 'lamp:1.0,2.0', kind: 'lamp', x: 1, z: 2, dx: 0.6, dz: 0.8, at: 123 });
    expect(f).toMatchObject({ key: 'lamp:1.0,2.0', kind: 'lamp', at: 123 });
    expect(Math.hypot(f!.dx, f!.dz)).toBeCloseTo(1);
  });
  it('cleanFallen refuses junk', () => {
    expect(cleanFallen(null)).toBeUndefined();
    expect(cleanFallen({ key: '', kind: 'lamp', x: 0, z: 0, dx: 1, dz: 0 })).toBeUndefined();
    expect(cleanFallen({ key: 'a', kind: 'wall', x: 0, z: 0, dx: 1, dz: 0 })).toBeUndefined();
    expect(cleanFallen({ key: 'a', kind: 'sign', x: 1e9, z: 0, dx: 1, dz: 0 })).toBeUndefined();
    expect(cleanFallen({ key: 'a', kind: 'sign', x: 0, z: 0, dx: 0, dz: 0 })).toBeUndefined();
    expect(cleanFallen({ key: 'x'.repeat(200), kind: 'sign', x: 0, z: 0, dx: 1, dz: 0 })).toBeUndefined();
  });
  it('restore only when old enough and nobody is watching', () => {
    const f = { key: 'a', kind: 'sign' as const, x: 0, z: 0, dx: 1, dz: 0, at: 1000 };
    expect(restoreDue(f, 1000 + RESTORE_MS - 1, 500)).toBe(false);
    expect(restoreDue(f, 1000 + RESTORE_MS, 50)).toBe(false);
    expect(restoreDue(f, 1000 + RESTORE_MS, 500)).toBe(true);
  });
});
