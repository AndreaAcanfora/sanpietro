import { describe, expect, it } from 'vitest';
import { gyroSteer } from '../src/car/drive';

describe('gyro steering', () => {
  it('level phone steers straight, tilt right steers right, tilt left steers left', () => {
    expect(gyroSteer(0, 9.81, 0)).toBe(0);
    expect(gyroSteer(-9.81 * Math.sin(0.49), 9.81 * Math.cos(0.49), 0)).toBeCloseTo(-1);
    expect(gyroSteer(9.81 * Math.sin(0.49), 9.81 * Math.cos(0.49), 0)).toBeCloseTo(1);
  });
  it('works in landscape too', () => {
    expect(gyroSteer(9.81, 0, 90)).toBe(0);
    expect(gyroSteer(9.81 * Math.cos(0.49), 9.81 * Math.sin(0.49), 90)).toBeCloseTo(-1);
  });
});
