import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ChaseCam, type ChaseInput } from '../src/car/chase';

const car = (o: Partial<ChaseInput> = {}): ChaseInput => ({ x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, ax: 0, L: 3.8, H: 1.5, orbit: 0, pitch: -0.12, ...o });
const run = (c: ChaseCam, s: number, dt: number, at: (t: number) => Partial<ChaseInput>) => { for (let t = 0; t < s - 1e-9; t += dt) c.update(dt, car(at(t))); return c; };

describe('the chase camera', () => {
  it('sits behind the car and above it, looking at it', () => {
    const c = new ChaseCam();
    c.reset(0, 0);
    run(c, 2, 1 / 60, () => ({}));
    expect(c.pos.z).toBeGreaterThan(5);                      // heading north (-z): behind is +z
    expect(Math.abs(c.pos.x)).toBeLessThan(1e-6);
    expect(c.pos.y).toBeGreaterThan(c.look.y);
  });

  it('swings round a bend a moment late, and settles behind without overshooting much', () => {
    const c = new ChaseCam();
    c.reset(0, 0);
    // the car turns 90 degrees left in one second at 50 km/h, then goes straight
    const lag: number[] = [];
    run(c, 3, 1 / 60, (t) => { const yaw = Math.min(1, t) * Math.PI / 2; lag.push(yaw - c.yaw); return { yaw, vx: 14 }; });
    expect(Math.max(...lag)).toBeGreaterThan(0.15);           // behind the car's heading while it turns
    expect(Math.min(...lag)).toBeGreaterThan(-0.05);         // not past it
    expect(Math.abs(c.yaw - Math.PI / 2)).toBeLessThan(0.02); // and behind it again
  });

  it('in a slide looks towards where the car is going', () => {
    // sliding: heading north, moving north-west (to its left)
    expect(ChaseCam.target(0, 10, 4)).toBeGreaterThan(0.1);
    expect(ChaseCam.target(0, 10, -4)).toBeLessThan(-0.1);
    // reversing: the car's own heading, not turned round
    expect(ChaseCam.target(0.3, -5, 1)).toBe(0.3);
  });

  it('falls back when the car pulls away, closes up when it brakes', () => {
    const go = run(new ChaseCam(), 1, 1 / 60, () => ({ ax: 4 }));
    const stop = run(new ChaseCam(), 1, 1 / 60, () => ({ ax: -8 }));
    expect(go.surge).toBeGreaterThan(0.2);
    expect(stop.surge).toBeLessThan(-0.3);
  });

  it('takes a bump smoothly: the target rises over a few tenths of a second', () => {
    const c = new ChaseCam();
    c.reset(0, 0);
    c.update(1 / 60, car({ y: 0.4 }));
    expect(c.look.y - (1.05 + 1.5 * 0.2)).toBeLessThan(0.1);
    run(c, 1, 1 / 60, () => ({ y: 0.4 }));
    expect(c.look.y - (1.05 + 1.5 * 0.2)).toBeGreaterThan(0.39);
  });

  it('is the same at 30 and 144 frames a second', () => {
    const path = (t: number) => ({ yaw: Math.sin(t * 1.3) * 0.8, vx: 20, vy: Math.sin(t * 2) * 2, ax: Math.cos(t) * 3, y: Math.sin(t * 3) * 0.2 });
    const a = run(new ChaseCam(), 3, 1 / 30, path), b = run(new ChaseCam(), 3, 1 / 144, path);
    expect(a.pos.distanceTo(b.pos)).toBeLessThan(0.15);
    expect(new THREE.Vector3().subVectors(a.look, b.look).length()).toBeLessThan(0.15);
  });
});
