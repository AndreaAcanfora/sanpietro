import { describe, expect, it } from 'vitest';
import { Colliders } from './colliders';

describe('Colliders', () => {
  const c = new Colliders();
  c.add({ x0: 0, z0: -5, x1: 0, z1: 5, top: 1.3 });   // a wall along z at x = 0
  it('stops a walker at the wall', () => {
    const [x] = c.resolve(-0.1, 0, 0.8, 0.3, -0.35, 0);
    expect(x).toBeCloseTo(-0.3);
  });
  it('does not let a step jump across it', () => {
    const [x] = c.resolve(0.1, 0, 0.8, 0.3, -0.31, 0);
    expect(x).toBeCloseTo(-0.3);
  });
  it('slides along it', () => {
    const [x, z] = c.resolve(-0.2, 1, 0.8, 0.3, -0.3, 0.9);
    expect(x).toBeCloseTo(-0.3); expect(z).toBeCloseTo(1);
  });
  it('lets the walker over when the feet are above the top', () => {
    expect(c.resolve(0.1, 0, 1.25, 0.3, -0.31, 0)[0]).toBeCloseTo(0.1);
  });
});

describe('Colliders groups and circles', () => {
  it('pushes the walker off a trunk and forgets removed groups', () => {
    const c = new Colliders();
    c.set('t', [{ x: 0, z: 0, r: 0.2, top: 5 }]);
    const [x] = c.resolve(0.3, 0, 0, 0.3, 0.6, 0);
    expect(x).toBeCloseTo(0.5);
    c.remove('t');
    expect(c.resolve(0.3, 0, 0, 0.3, 0.6, 0)[0]).toBeCloseTo(0.3);
    expect(c.count).toBe(0);
  });
});

describe('Colliders.ray', () => {
  it('finds the wall between the head and the camera, not a low one', () => {
    const c = new Colliders();
    c.add({ x0: 2, z0: -5, x1: 2, z1: 5, top: 10 });
    c.add({ x0: 1, z0: -5, x1: 1, z1: 5, top: 0.5 });
    expect(c.ray(0, 0, 1.6, 4, 0, 1.6)).toBeCloseTo(0.5);
    expect(c.ray(0, 0, 1.6, 1.5, 0, 1.6)).toBe(1);
  });
  it('a shot ignores the cars boxes, so it reaches the windscreen behind the bonnet', () => {
    const c = new Colliders();
    c.set('car:gar5', [{ x0: 1, z0: -1, x1: 1, z1: 1, top: 1.6 }]);
    c.set('wall', [{ x0: 3, z0: -5, x1: 3, z1: 5, top: 10 }]);
    expect(c.ray(0, 0, 1.2, 4, 0, 1.2)).toBeCloseTo(0.25);
    expect(c.ray(0, 0, 1.2, 4, 0, 1.2, (k) => k.startsWith('car:'))).toBeCloseTo(0.75);
  });
});
