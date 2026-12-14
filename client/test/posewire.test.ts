import { describe, expect, it } from 'vitest';
import { decodePose, encodePose } from '../src/posewire';
import { cleanCar } from '../src/car/steal';
import type { PoseMsg } from '../src/sync';

const walk: PoseMsg = { x: 3404.12, y: 1.23, z: -645.67, h: -1.571, s: 4.2, fly: false, carry: null, v: true, c: 'pescatore', m: 0, ts: 123456 };

describe('posewire', () => {
  it('a pose on foot comes back as it went, in a third of the JSON', () => {
    const b = encodePose(walk);
    const d = decodePose(b, false)!;
    expect(d.x).toBeCloseTo(3404.12, 3); expect(d.z).toBeCloseTo(-645.67, 3); expect(d.y).toBeCloseTo(1.23, 5);
    expect(d.h).toBeCloseTo(-1.571, 3); expect(d.s).toBeCloseTo(4.2, 5);
    expect(d).toMatchObject({ v: true, fly: false, c: 'pescatore', m: 0, ts: 123456, carry: null, peace: false });
    expect(d.a).toBeUndefined(); expect(d.car).toBeUndefined();
    expect(b.byteLength * 3).toBeLessThan(JSON.stringify({ t: 'pose', ...walk }).length);
  });
  it('the server adds the id; aim, emote, carry and ride come through', () => {
    const p: PoseMsg = { ...walk, a: 1, p: -0.42, e: 3, q: 77, peace: true, carry: { key: 'hero:p12', asset: 'bitta', x: 1, y: 2, z: 3, yaw: 7 },
      ride: { id: 'car_7', seat: 2 } };
    const d = decodePose(encodePose(p, 'ab12cd'), true)!;
    expect(d.id).toBe('ab12cd');
    expect(d).toMatchObject({ a: 1, e: 3, q: 77, peace: true, ride: { id: 'car_7', seat: 2 } });
    expect(d.p).toBeCloseTo(-0.42, 3);
    const c = d.carry as Record<string, number | string>;
    expect(c).toMatchObject({ key: 'hero:p12', asset: 'bitta', x: 1, y: 2, z: 3 });
    expect(c.yaw).toBeCloseTo(7 - 2 * Math.PI, 3);           // angles travel wrapped
  });
  it('a car pose survives the trip and the checks', () => {
    const car = { id: 'p_12', k: 'panda', col: '#a1b2c3', x: 3400.5, y: 2.1, z: -600.25, yaw: 1.2, pi: 0.05, ro: -0.03,
      st: 6, t: 12.34, w: -3.5, sw: 0.25, v: 17.8, rpm: 3200, l: 9, br: 2, sd: 1, sg: 0.4 };
    const d = decodePose(encodePose({ ...walk, car }), false)!;
    const back = cleanCar(d.car)!;
    expect(back).toBeDefined();
    for (const [k, v] of Object.entries(car)) {
      if (typeof v === 'number') expect(back[k as keyof typeof back] as number).toBeCloseTo(v, 2); else expect(back[k as keyof typeof back]).toBe(v);
    }
  });
  it('every broken pane comes through, not just the front side windows', () => {
    const car = { id: 'p_12', k: 'panda', col: '#a1b2c3', x: 3400.5, y: 2.1, z: -600.25, yaw: 1.2, pi: 0, ro: 0,
      st: 6, t: 1, w: 0, sw: 0, v: 0, rpm: 0, l: 0, br: 63, sd: 0, sg: 0.55 };
    const d = decodePose(encodePose({ ...walk, car, ride: { id: 'car_7', seat: 1 } }), false)!;
    expect(cleanCar(d.car)).toMatchObject({ br: 63 });
    expect(d.ride).toEqual({ id: 'car_7', seat: 1 });
  });
  it('the submachine gun out comes through; the pistol is just its absence', () => {
    expect(decodePose(encodePose({ ...walk, w: 'smg' }), false)!.w).toBe('smg');
    expect(decodePose(encodePose(walk), false)!.w).toBeUndefined();
  });
  it('broken bytes are no pose', () => {
    const b = encodePose({ ...walk, c: 'pescatore' });
    expect(decodePose(b.slice(0, b.byteLength - 3), false)).toBeUndefined();
    expect(decodePose(new Uint8Array([2, 0, 0]).buffer, false)).toBeUndefined();
    expect(decodePose(new ArrayBuffer(0), false)).toBeUndefined();
  });
});
