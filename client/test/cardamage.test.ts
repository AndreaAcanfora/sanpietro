import { describe, expect, it } from 'vitest';
import { applyDamage, blastDamage, cleanDamage, crashDamage, deformVertex, encodeDamage, FIRE_MIN_LEFT, FIRE_POOL,
  FIRE_SECONDS, FLAME_FX, freshDamage, mergeDamage, powerFactor, shotDamage, smokeFx, smokeLevel, tickDamage, zoneAt, FRESH_DAMAGE_CODE } from '../src/car/damage';
import { cleanCar, cleanLeft } from '../src/car/steal';
import { decodePose, encodePose } from '../src/posewire';
import type { PoseMsg } from '../src/sync';

const spec = { L: 4.0, W: 1.72, H: 1.48 };

describe('car damage zones', () => {
  it('a hit lands on the part it meets', () => {
    expect(zoneAt([0, 0.7, -1.9], spec)).toBe('front');
    expect(zoneAt([0, 0.7, 1.9], spec)).toBe('rear');
    expect(zoneAt([-0.86, 0.7, 0], spec)).toBe('left');
    expect(zoneAt([0.86, 0.7, 0], spec)).toBe('right');
    expect(zoneAt([0, 1.45, 0.1], spec)).toBe('roof');
  });
  it('body shots accumulate where they hit; the engine hurts most', () => {
    const d = freshDamage();
    for (let i = 0; i < 4; i++) applyDamage(d, 'front', shotDamage('front'));
    expect(d.hp).toBe(64);                       // smoking already
    expect(smokeLevel(d)).toBeGreaterThan(0);
    expect(d.zones.front).toBeGreaterThan(0.6);
    expect(d.zones.rear).toBe(0);
    expect(shotDamage('front')).toBeGreaterThan(shotDamage('left'));
    expect(shotDamage('front', 'smg')).toBeLessThan(shotDamage('front'));
  });
  it('twelve pistol shots in the engine set it on fire, not straight to explosion', () => {
    const d = freshDamage();
    let ev = 'none';
    for (let i = 0; i < 12; i++) ev = applyDamage(d, 'front', shotDamage('front'));
    expect(ev).toBe('fire');
    expect(d.stage).toBe(1);
    expect(d.fireLeft).toBe(FIRE_SECONDS);
  });
});

describe('crash damage', () => {
  it('parking taps do nothing, a wall at speed folds it', () => {
    expect(crashDamage(2)).toBe(0);
    expect(crashDamage(3.5)).toBe(0);
    expect(crashDamage(30 / 3.6)).toBeGreaterThan(6);    // 30 km/h
    expect(crashDamage(50 / 3.6)).toBeGreaterThan(20);   // 50 km/h: a quarter of the car
    expect(crashDamage(90 / 3.6)).toBeLessThanOrEqual(55);
    const d = freshDamage();
    applyDamage(d, 'front', crashDamage(50 / 3.6));
    applyDamage(d, 'front', crashDamage(50 / 3.6));
    expect(d.hp).toBeLessThan(50);
    expect(d.zones.front).toBe(1);
  });
});

describe('fire before explosion', () => {
  it('burns the whole fire, then explodes once and stays a wreck', () => {
    const d = freshDamage();
    applyDamage(d, 'front', 500);                // even a massive hit only sets it on fire
    expect(d.stage).toBe(1);
    expect(tickDamage(d, FIRE_SECONDS - 0.1)).toBe('none');
    expect(d.stage).toBe(1);
    expect(tickDamage(d, 0.2)).toBe('explode');
    expect(d.stage).toBe(2);
    expect(tickDamage(d, 10)).toBe('none');      // never twice
    expect(applyDamage(d, 'front', 50)).toBe('none');
    expect(powerFactor(d)).toBe(0);
  });
  it('continued damage hurries the fire but never below the minimum', () => {
    const d = freshDamage();
    applyDamage(d, 'rear', 500);
    for (let i = 0; i < 30; i++) applyDamage(d, 'rear', 50);
    expect(d.stage).toBe(1);
    expect(d.fireLeft).toBe(FIRE_MIN_LEFT);
  });
  it('the engine fades as the car is hurt', () => {
    const d = freshDamage();
    expect(powerFactor(d)).toBe(1);
    applyDamage(d, 'front', 60);
    expect(powerFactor(d)).toBeLessThan(1);
    expect(smokeLevel(d)).toBe(0.45);
  });
});

describe('the blast', () => {
  it('inside the car it kills outright', () => {
    expect(blastDamage(0, true, false)).toBe(100);
    expect(blastDamage(2, true, false)).toBe(100);
  });
  it('nearby it hurts by distance, far away nothing', () => {
    expect(blastDamage(2, false, false)).toBe(80);
    expect(blastDamage(5, false, false)).toBeGreaterThan(40);
    expect(blastDamage(8, false, false)).toBeLessThan(blastDamage(5, false, false));
    expect(blastDamage(12, false, false)).toBe(0);
    expect(blastDamage(30, false, false)).toBe(0);
  });
  it('peaceful mode protects completely, inside too', () => {
    expect(blastDamage(0, true, true)).toBe(0);
    expect(blastDamage(1, false, true)).toBe(0);
  });
});

describe('deformation', () => {
  it('a frontal hit folds the nose back and buckles the bonnet up, the cabin stays', () => {
    const zones = { front: 1, rear: 0, left: 0, right: 0, roof: 0 };
    const nose = deformVertex(0.5, 0.75, -2.0, spec, zones);
    expect(nose[2]).toBeGreaterThan(-2.0 + 0.3);         // pushed back
    expect(nose[1]).toBeGreaterThan(0.75);               // bonnet buckled up
    expect(Math.abs(nose[0])).toBeLessThan(0.5);         // pinched in
    const cabin = deformVertex(0.5, 1.2, 0.1, spec, zones);
    expect(Math.abs(cabin[2] - 0.1)).toBeLessThan(0.02);
  });
  it('a side hit pushes the door in, a rear hit shortens the boot, a roof hit presses down', () => {
    const left = deformVertex(-0.86, 0.7, 0, spec, { front: 0, rear: 0, left: 1, right: 0, roof: 0 });
    expect(left[0]).toBeGreaterThan(-0.86 + 0.2);
    const rear = deformVertex(0.4, 0.8, 2.0, spec, { front: 0, rear: 1, left: 0, right: 0, roof: 0 });
    expect(rear[2]).toBeLessThan(2.0 - 0.35);
    const roof = deformVertex(0, 1.48, 0.1, spec, { front: 0, rear: 0, left: 0, right: 0, roof: 1 });
    expect(roof[1]).toBeLessThan(1.48 - 0.2);
  });
  it('a whole car is untouched', () => {
    expect(deformVertex(0.3, 0.9, -1.2, spec, freshDamage().zones)).toEqual([0.3, 0.9, -1.2]);
  });
});

describe('damage on the wire', () => {
  it('encode/clean round-trips, junk and a whole car are nothing', () => {
    const d = freshDamage();
    applyDamage(d, 'front', 40); applyDamage(d, 'left', 10);
    const back = cleanDamage(encodeDamage(d))!;
    expect(back.hp).toBe(50);
    expect(back.zones.front).toBeCloseTo(d.zones.front, 1);
    expect(back.zones.left).toBeCloseTo(d.zones.left, 1);
    expect(cleanDamage(encodeDamage(freshDamage()))).toBeUndefined();
    expect(cleanDamage(-1)).toBeUndefined();
    expect(cleanDamage(1.5)).toBeUndefined();
    expect(cleanDamage('x')).toBeUndefined();
    expect(cleanDamage((3 << 27) | 10)).toBeUndefined();   // no such stage
  });
  it('a burning car learnt from the wire gets its whole fire; a burnt one stays burnt', () => {
    const d = freshDamage(); applyDamage(d, 'front', 500);
    const burning = cleanDamage(encodeDamage(d))!;
    expect(burning.stage).toBe(1);
    expect(burning.fireLeft).toBe(FIRE_SECONDS);
    tickDamage(d, FIRE_SECONDS + 1);
    expect(cleanDamage(encodeDamage(d))!.stage).toBe(2);
  });
  it('merging keeps the worse report (damage only accumulates)', () => {
    const a = freshDamage(); applyDamage(a, 'front', 30);
    const b = freshDamage(); applyDamage(b, 'left', 60);
    const m = mergeDamage(a, b)!;
    expect(m.hp).toBe(40);
    expect(m.zones.front).toBeGreaterThan(0);
    expect(m.zones.left).toBeGreaterThan(0);
    expect(mergeDamage(undefined, b)).toBe(b);
    expect(mergeDamage(a, undefined)).toBe(a);
  });
  it('cleanCar and cleanLeft carry dm, checked', () => {
    const d = freshDamage(); applyDamage(d, 'rear', 55);
    const dm = encodeDamage(d);
    const car = cleanCar({ id: 'p_1', k: 'panda', col: '#a1b2c3', x: 1, y: 2, z: 3, yaw: 0, st: 6, dm })!;
    expect(cleanDamage(car.dm)!.hp).toBe(45);
    expect(cleanCar({ id: 'p_1', k: 'panda', col: '#a1b2c3', x: 1, y: 2, z: 3, yaw: 0, st: 6, dm: 'junk' })!.dm).toBeUndefined();
    const left = cleanLeft({ id: 'p_1', x: 1, y: 2, z: 3, yaw: 0, s: 1, dm })!;
    expect(cleanDamage(left.dm)!.zones.rear).toBeGreaterThan(0.9);
  });
  it('race restart reset travels as the fresh code, in pose and left car', () => {
    expect(FRESH_DAMAGE_CODE).toBe(encodeDamage(freshDamage()));
    const car = cleanCar({ id: 'p_1', k: 'sportiva', col: '#c1121f', x: 1, y: 2, z: 3, yaw: 0, st: 6, br: 0, dm: FRESH_DAMAGE_CODE })!;
    expect(car.dm).toBe(FRESH_DAMAGE_CODE);
    const left = cleanLeft({ id: 'p_1', x: 1, y: 2, z: 3, yaw: 0, dm: FRESH_DAMAGE_CODE })!;
    expect(left.dm).toBe(FRESH_DAMAGE_CODE);
    const walk: PoseMsg = { x: 1, y: 2, z: 3, h: 0, s: 0, ts: 5 };
    const back = decodePose(encodePose({ ...walk, car }), false)!;
    expect(back.car!.dm).toBe(FRESH_DAMAGE_CODE);
  });
  it('posewire carries dm last, and a pose without it still reads', () => {
    const walk: PoseMsg = { x: 1, y: 2, z: 3, h: 0, s: 0, ts: 5 };
    const d = freshDamage(); applyDamage(d, 'front', 70);
    const car = { id: 'p_1', k: 'panda', col: '#a1b2c3', x: 1, y: 2, z: 3, yaw: 0, pi: 0, ro: 0, st: 6, t: 1,
      w: 0, sw: 0, v: 0, rpm: 0, l: 0, br: 63, sd: 0, sg: 0.55, dm: encodeDamage(d) };
    const back = decodePose(encodePose({ ...walk, car, sup: { b: 1, slot: 0, pose: 0, phase: 0.5, side: 1 } }), false)!;
    expect(cleanDamage(back.car!.dm)!.hp).toBe(30);
    expect(back.car!.br).toBe(63);
    expect(back.sup).toBeDefined();
    const plain = decodePose(encodePose({ ...walk, car: { ...car, dm: undefined } }), false)!;
    expect(plain.car!.dm).toBeUndefined();
  });
});

describe('damage smoke stays out of the driver\'s view (#318)', () => {
  const phases = [
    ['light', smokeFx(0.45, false), 8],
    ['dense', smokeFx(1, false), 16],
    ['burning', smokeFx(1, true), 20],
  ] as const;
  it('few, thin, capped puffs in every phase (the old plume was dozens, huge and opaque)', () => {
    for (const [, fx, aliveCap] of phases) {
      expect(fx.life / fx.interval).toBeLessThanOrEqual(aliveCap);   // steady puffs alive
      expect(fx.opacity).toBeLessThanOrEqual(0.5);
      expect(fx.size * Math.exp(fx.grow * fx.life)).toBeLessThanOrEqual(fx.maxSize + 0.05);
      expect(fx.maxSize).toBeLessThanOrEqual(2);
    }
    expect(smokeFx(0.45, false).opacity).toBeLessThan(smokeFx(1, false).opacity);
    expect(smokeFx(1, false).opacity).toBeLessThan(smokeFx(1, true).opacity);
  });
  it('the smoke drifts out to the flanks and up, never back over the windscreen centre', () => {
    for (const [, fx] of phases) {
      expect(fx.side).toBeGreaterThanOrEqual(0.8);       // away from the centreline
      expect(fx.side).toBeGreaterThan(fx.back);          // sideways wins over rearward
      expect(fx.rise).toBeGreaterThan(1.2);
    }
  });
  it('the fire phase signals danger without blinding, inside the same pool', () => {
    const burning = smokeFx(1, true);
    const flamesAlive = FLAME_FX.perTick * FLAME_FX.life / burning.interval;
    expect(flamesAlive).toBeLessThanOrEqual(14);
    expect(FLAME_FX.opacity).toBeLessThan(0.85);
    expect(FLAME_FX.size * Math.exp(FLAME_FX.grow * FLAME_FX.life)).toBeLessThanOrEqual(FLAME_FX.maxSize + 0.1);
    expect(burning.life / burning.interval + flamesAlive).toBeLessThan(FIRE_POOL);
    expect(FIRE_POOL).toBeGreaterThanOrEqual(47);        // the explosion burst still fits
  });
});
