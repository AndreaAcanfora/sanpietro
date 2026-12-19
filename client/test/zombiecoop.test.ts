import { describe, expect, it } from 'vitest';
import { applyHorde, chaseTarget, easeHorde, encodeHorde, hordeCentre, makeMirror, RECORD } from '../src/zombies/coop';
import { Horde, makeGrid, Z } from '../src/zombies/sim';

const mk = () => new Horde(makeGrid(3200, -800, 3300, -700, () => false), []);

describe('zombie co-op snapshot', () => {
  it('carries the horde to a guest: positions, bodies, states, speeds', () => {
    const a = mk(), b = mk(), m = makeMirror(b.cap);
    const i = a.spawn(3250.3, -750.6, 90, 2.5, 1, 0.5);
    const j = a.spawn(3260, -740, 40, 5.4, 2, 0.1);          // a hound
    a.yaw[i] = 1.2; a.lift[i] = 0.5; a.state[j] = Z.Bite;
    applyHorde(b, m, encodeHorde(a));
    expect(b.state[i]).toBe(Z.Walk); expect(b.state[j]).toBe(Z.Bite);
    expect(b.variant[i]).toBe(1); expect(b.variant[j]).toBe(2);
    expect(Math.abs(b.x[i] - 3250.3)).toBeLessThan(0.06); expect(Math.abs(b.z[i] + 750.6)).toBeLessThan(0.06);
    expect(Math.abs(b.yaw[i] - 1.2)).toBeLessThan(0.03);
    expect(Math.abs(b.speed[i] - 2.5)).toBeLessThan(0.03); expect(Math.abs(b.lift[i] - 0.5)).toBeLessThan(0.01);
    expect(encodeHorde(a).length).toBeLessThanOrEqual(Math.ceil(2 * RECORD / 3) * 4 + 4);   // two records, base64
  });

  it('frees the slots the host no longer lists, and restarts a clock on a change of state', () => {
    const a = mk(), b = mk(), m = makeMirror(b.cap);
    const i = a.spawn(3250, -750, 90, 2, 0, 0), j = a.spawn(3255, -750, 90, 2, 0, 0);
    applyHorde(b, m, encodeHorde(a));
    b.t[i] = 3;
    a.state[j] = Z.Free;
    a.hurt(i, 1000);                                        // i is dying now
    applyHorde(b, m, encodeHorde(a));
    expect(b.state[j]).toBe(Z.Free);
    expect(b.state[i]).toBe(Z.Dying); expect(b.t[i]).toBe(0);
  });

  it('a guest eases the bodies to the host\'s place and runs their clocks', () => {
    const a = mk(), b = mk(), m = makeMirror(b.cap);
    const i = a.spawn(3250, -750, 90, 2, 0, 0);
    applyHorde(b, m, encodeHorde(a));
    a.x[i] = 3252; applyHorde(b, m, encodeHorde(a));
    easeHorde(b, m, 1 / 60, () => 1);
    expect(b.x[i]).toBeGreaterThan(3250.1); expect(b.x[i]).toBeLessThan(3252);
    for (let k = 0; k < 60; k++) easeHorde(b, m, 1 / 60, () => 1);
    expect(Math.abs(b.x[i] - 3252)).toBeLessThan(0.05); expect(b.y[i]).toBeCloseTo(1, 5);
  });

  it('survives garbage', () => {
    const b = mk(), m = makeMirror(b.cap);
    expect(() => applyHorde(b, m, '%%%not base64')).not.toThrow();
    expect(b.alive).toBe(0);
  });
});

describe('who the horde chases', () => {
  const me = { id: 'me', x: 0, z: 0 }, you = { id: 'you', x: 100, z: 0 };
  it('the nearest to the horde, and the one it follows until another is clearly nearer', () => {
    expect(chaseTarget([me, you], { x: 90, z: 0 })?.id).toBe('you');
    expect(chaseTarget([me, you], { x: 10, z: 0 })?.id).toBe('me');
    expect(chaseTarget([me, you], { x: 48, z: 0 }, 'me')?.id).toBe('me');       // nearly even: no flip
    expect(chaseTarget([me, you], { x: 48, z: 0 }, 'you')?.id).toBe('you');
    expect(chaseTarget([me, you], { x: 95, z: 0 }, 'me')?.id).toBe('you');      // clearly nearer: it turns
  });
  it('alone, or with nothing alive', () => {
    expect(chaseTarget([me], null)?.id).toBe('me');
    expect(chaseTarget([], { x: 1, z: 1 })).toBeUndefined();
    expect(hordeCentre(mk())).toBeNull();
  });
});
