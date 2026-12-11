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
  it('learns when a far player\'s poses come seldom: no stops between them, drawn further back', () => {
    const t = new Track();
    for (let ts = 0, x = 0; ts <= 4000; ts += 250, x += 1) t.push(pose(ts, x), ts + 40);
    expect(t.iv).toBeGreaterThan(200);
    expect(t.sample(4040 - 125)!.x).toBeCloseTo(15.5);          // halfway between the last two, not held
    for (let i = 0; i < 100; i++) t.adapt(16);
    expect(t.delay).toBeGreaterThan(250);
    expect(t.delay).toBeLessThan(400);
  });
  it('a far car covers more ground between seldom poses without being a teleport', () => {
    const t = new Track();
    for (let ts = 0, x = 0; ts <= 3000; ts += 1000, x += 30) t.push(pose(ts, x), ts + 40);
    expect(t.jumped).toBe(false);
  });
  it('a copy of a pose (straight, then from the server) is drawn once, with the details from the server', () => {
    const t = new Track();
    const direct = pose(1000, 0), server = pose(1000, 0, { peace: true });
    expect(t.push(direct, 1010)).toBe(true);
    expect(t.push(pose(1066, 1), 1076)).toBe(true);
    expect(t.push(pose(1066, 1, { peace: true }), 1100)).toBe(false);
    expect(t.last!.peace).toBe(true);
    expect(t.push(server, 1110)).toBe(false);                  // older than the newest: nothing changes
    expect(t.sample(1043)!.x).toBeCloseTo(0.5);
  });
  it('moves their car between its poses, and the rest of the pose comes from the earlier one', () => {
    const t = track(pose(1000, 0, { car: car(0, 0), e: 2 }), pose(1066, 0, { car: car(2, 0.2) }));
    const s = t.sample(1073)!;
    expect(s.car!.x).toBeCloseTo(1);
    expect(s.car!.yaw).toBeCloseTo(0.1);
    expect(s.pose.e).toBe(2);
  });
});
