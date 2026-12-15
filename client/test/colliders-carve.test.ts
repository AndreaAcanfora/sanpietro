import { describe, expect, it } from 'vitest';
import { Colliders } from '../src/colliders';

describe('colliders carve (fence gate)', () => {
  it('opens a gap at the gate and keeps the rest of the fence', () => {
    const c = new Colliders();
    c.add({ x0: 10, z0: -20, x1: 10, z1: 20, top: 3 });
    // before: walking east through x=10 is stopped
    expect(c.resolve(10.2, 0, 0, 0.3, 9, 0)[0]).toBeLessThan(10);
    c.carve(10, 0, 1.5);
    // through the gate: free
    expect(c.resolve(10.2, 0, 0, 0.3, 9, 0)[0]).toBeCloseTo(10.2);
    // away from the gate: still fenced
    expect(c.resolve(10.2, 10, 0, 0.3, 9, 10)[0]).toBeLessThan(10);
    expect(c.resolve(10.2, -10, 0, 0.3, 9, -10)[0]).toBeLessThan(10);
  });
});
