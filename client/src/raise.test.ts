import { describe, expect, it } from 'vitest';
import { raiseAt } from './terrain';

const square = { ring: [[0, 0], [10, 0], [10, 20], [0, 20]] as [number, number][], a: [0, 0] as [number, number],
  b: [0, 10] as [number, number], h: 0.5, floor: 1.3, box: [0, 0, 10, 20] as [number, number, number, number] };

describe('raiseAt', () => {
  it('is zero outside the platform', () => expect(raiseAt([square], -1, 5, 1.3)).toBe(0));
  it('ramps from a to b', () => {
    expect(raiseAt([square], 5, 0, 1.3)).toBeCloseTo(0);
    expect(raiseAt([square], 5, 5, 1.3)).toBeCloseTo(0.25);
    expect(raiseAt([square], 5, 15, 1.3)).toBeCloseTo(0.5);
  });
  it('makes a flat quay at floor + h', () => {
    expect(1.0 + raiseAt([square], 5, 15, 1.0)).toBeCloseTo(1.8);
    expect(1.6 + raiseAt([square], 5, 15, 1.6)).toBeCloseTo(1.8);
  });
  it('puts ramps on their plane', () => {
    const pl = { ring: [[2, 12], [8, 12], [8, 18], [2, 18]] as [number, number][], a: [2, 15] as [number, number], b: [8, 15] as [number, number], ya: 0.8, yb: 1.3 };
    expect(1.0 + raiseAt([{ ...square, planes: [pl] }], 5, 15, 1.0)).toBeCloseTo(1.05);
  });
});
