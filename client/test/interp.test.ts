import { describe, expect, it } from 'vitest';
import { EXTRA, SenderClock, Track } from '../src/interp';
import type { PoseMsg } from '../src/sync';
import type { CarPose } from '../src/car/steal';

const pose = (ts: number, x: number, more: Partial<PoseMsg> = {}): PoseMsg => ({ x, y: 0, z: 0, h: 0, s: 1.5, ts, ...more });
const car = (x: number, yaw: number): CarPose => ({ id: 'c1', k: 'panda', col: '#ffffff', x, y: 0, z: 0, yaw, pi: 0, ro: 0,
  st: 6, t: 0, w: 0, sw: 0, v: 10, rpm: 900, l: 0, br: 0, sd: 0, sg: 1 });

/** a track fed with poses sent at `ts` and delivered 40 ms later */
function track(...ps: PoseMsg[]) {
  const t = new Track();
  for (const p of ps) t.push(p, p.ts! + 40);
  return t;
}

describe('SenderClock', () => {
  it('maps by the fastest delivery and never into the future', () => {
    const c = new SenderClock();
    expect(c.map(1000, 1060)).toBe(1060);
    expect(c.map(1066, 1106)).toBe(1106);        // faster: the offset drops to 40
    expect(c.map(1132, 1222)).toBeCloseTo(1172.5);  // slower: creeps up half a millisecond
    expect(c.map(undefined, 5000)).toBe(5000);   // no clock: when it arrived
  });
});

describe('Track', () => {
  it('draws them between the two poses around the moment', () => {
    const t = track(pose(1000, 0), pose(1066, 6.6));
    expect(t.sample(1073)!.x).toBeCloseTo(3.3);
  });
  it('turns the short way round', () => {
    const t = track(pose(1000, 0, { h: 3.1 }), pose(1066, 0.1, { h: -3.1 }));
    expect(Math.abs(t.sample(1073)!.h)).toBeGreaterThan(3.1);
  });
  it('carries them on for a while when the next pose is late, then waits', () => {
    const t = track(pose(1000, 0), pose(1066, 6.6));
    expect(t.sample(1106 + 66)!.x).toBeCloseTo(13.2);
    expect(t.sample(1106 + 2000)!.x).toBeCloseTo(6.6 + 6.6 * EXTRA / 66);
  });
  it('does not carry on who stopped', () => {
    const t = track(pose(1000, 0), pose(1066, 0.5, { s: 0 }));
    expect(t.sample(1300)!.x).toBe(0.5);
  });
  it('holds a still player until just before they move again', () => {
    const t = track(pose(1000, 0, { s: 0 }), pose(3000, 1));
    expect(t.sample(2900)!.x).toBe(0);
    expect(t.sample(3040 - 33)!.x).toBeCloseTo(0.5);
  });
  it('puts them at a far place at once', () => {
    const t = track(pose(1000, 0), pose(1066, 100));
    expect(t.jumped).toBe(true);
    expect(t.sample(1073)!.x).toBe(100);
  });
  it('starts afresh after reset (born again)', () => {
    const t = track(pose(1000, 0), pose(1066, 1));
    t.jumped = false;
    t.reset();
    t.push(pose(1132, 5), 1172);
    expect(t.jumped).toBe(true);
    expect(t.sample(1140)!.x).toBe(5);
  });
  it('moves their car between its poses, and the rest of the pose comes from the earlier one', () => {
    const t = track(pose(1000, 0, { car: car(0, 0), e: 2 }), pose(1066, 0, { car: car(2, 0.2) }));
    const s = t.sample(1073)!;
    expect(s.car!.x).toBeCloseTo(1);
    expect(s.car!.yaw).toBeCloseTo(0.1);
    expect(s.pose.e).toBe(2);
  });
});
