import { describe, expect, it } from 'vitest';
import { Overrun, tyreMix } from '../src/car/audio';
import { dustColour, dustRate } from '../src/car/effects';
import { SURFACES, type SurfaceKind } from '../src/car/surface';

const S = (k: SurfaceKind) => SURFACES.find((s) => s.kind === k)!;

describe('the tyres on each ground', () => {
  it('squeal only on asphalt and paving', () => {
    expect(tyreMix(15, 0.8, S('asphalt'), S('asphalt')).squeal).toBeGreaterThan(0.2);
    expect(tyreMix(15, 0.8, S('paving'), S('paving')).squeal).toBeGreaterThan(0.2);
    for (const k of ['dirt', 'grass', 'scrub', 'ground'] as const) expect(tyreMix(15, 0.8, S(k), S(k)).squeal).toBe(0);
    expect(tyreMix(15, 0, S('asphalt'), S('asphalt')).squeal).toBe(0);
  });

  it('crunch gravel on a dirt track, louder sliding; swish on grass; nothing of either on asphalt', () => {
    const roll = tyreMix(15, 0, S('dirt'), S('dirt')).gravel, slide = tyreMix(15, 0.8, S('dirt'), S('dirt')).gravel;
    expect(roll).toBeGreaterThan(0.1);
    expect(slide).toBeGreaterThan(roll * 2);
    expect(tyreMix(15, 0, S('grass'), S('grass')).swish).toBeGreaterThan(0.1);
    const tar = tyreMix(15, 0.8, S('asphalt'), S('asphalt'));
    expect(tar.gravel + tar.swish + tar.rumble).toBe(0);
    // half on the verge: half the crunch
    expect(tyreMix(15, 0, S('asphalt'), S('dirt')).gravel).toBeCloseTo(roll / 2, 6);
  });

  it('drum over the paving joints faster with speed, and the road roars louder on rough ground', () => {
    const slow = tyreMix(5, 0, S('paving'), S('paving')), fast = tyreMix(15, 0, S('paving'), S('paving'));
    expect(fast.rumbleHz).toBeCloseTo(slow.rumbleHz * 3, 6);
    expect(fast.rumble).toBeGreaterThan(0);
    expect(tyreMix(15, 0, S('scrub'), S('scrub')).road).toBeGreaterThan(tyreMix(15, 0, S('asphalt'), S('asphalt')).road * 1.5);
  });
});

describe('the exhaust on the overrun', () => {
  const steady = () => 0.5;
  it('pops for a moment when the throttle is lifted at high rpm, then stops', () => {
    const o = new Overrun(steady);
    o.update(1 / 60, 5500, 1, 30, false);
    let pops = 0;
    for (let i = 0; i < 120; i++) pops += o.update(1 / 60, 5500 - i * 20, 0, 30, false);
    expect(pops).toBeGreaterThan(3);
    let later = 0;
    for (let i = 0; i < 60; i++) later += o.update(1 / 60, 3000, 0, 25, false);
    expect(later).toBe(0);
  });

  it('stays quiet when lifting at low rpm or standing still, and stops when the throttle comes back', () => {
    const low = new Overrun(steady);
    low.update(1 / 60, 2500, 1, 30, false);
    let pops = 0;
    for (let i = 0; i < 60; i++) pops += low.update(1 / 60, 2500, 0, 30, false);
    expect(pops).toBe(0);
    const still = new Overrun(steady);
    still.update(1 / 60, 6000, 1, 0, false);
    for (let i = 0; i < 60; i++) pops += still.update(1 / 60, 6000, 0, 0, false);
    expect(pops).toBe(0);
    const back = new Overrun(steady);
    back.update(1 / 60, 5500, 1, 30, false);
    back.update(1 / 60, 5500, 0, 30, false);
    for (let i = 0; i < 30; i++) pops += back.update(1 / 60, 5500, 1, 30, false);
    expect(pops).toBe(0);
  });
});

describe('dust', () => {
  it('rises off the road only, the colour of the ground, more at speed and sliding', () => {
    expect(dustColour(S('asphalt'))).toBeUndefined();
    expect(dustColour(S('paving'))).toBeUndefined();
    expect(dustColour(S('dirt'))).toBeDefined();
    expect(dustRate(S('asphalt'), 20, 1)).toBe(0);
    expect(dustRate(S('dirt'), 1, 0)).toBe(0);
    expect(dustRate(S('dirt'), 20, 0)).toBeGreaterThan(dustRate(S('dirt'), 8, 0));
    expect(dustRate(S('dirt'), 15, 0.8)).toBeGreaterThan(dustRate(S('dirt'), 15, 0) * 2);
    expect(dustRate(S('grass'), 15, 0)).toBeLessThan(dustRate(S('dirt'), 15, 0));
  });
});
