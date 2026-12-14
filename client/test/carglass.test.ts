import { describe, expect, it } from 'vitest';
import { carShot, PANE_BIT } from '../src/car/glass';
import { hitPlayer } from '../src/combat';
import type { CarSpec } from '../src/car/physics';

const spec = { kind: 'utilitaria', L: 4.02, W: 1.72, H: 1.48, hinge: [-0.87, 0, -1.1], seat: [-0.38, 0.57, -0.05] } as CarSpec;
const at = { x: 100, y: 1, z: 200, yaw: 0 };   // nose north (-z), driver on the left (-x)

describe('shooting a car', () => {
  it('breaks the driver side window, and the shot reaches the driver behind it', () => {
    const o = [96, 2.25, 199.95], d = [1, 0, 0];
    const hit = carShot(spec, at, o, d, 120);
    expect(hit?.pane).toBe('l');
    expect(hit!.t).toBeCloseTo(3.17, 1);
    // the seated driver (feet-equivalent y) is hit through the glass
    const driver = { x: 100 + spec.seat[0], y: 1 - 0.45, z: 200 + spec.seat[2] };
    const h = hitPlayer(o, d, 120, driver);
    expect(h).not.toBeNull();
    expect(h!.t).toBeGreaterThan(hit!.t - 0.35);
  });
  it('the door below the window stops the shot', () => {
    const hit = carShot(spec, at, [96, 1.5, 199.95], [1, 0, 0], 120);
    expect(hit?.pane).toBeNull();
  });
  it('breaks the windscreen from the front and the rear window from behind', () => {
    expect(carShot(spec, at, [100, 2.2, 194], [0, 0, 1], 120)?.pane).toBe('front');
    expect(carShot(spec, at, [100, 2.2, 206], [0, 0, -1], 120)?.pane).toBe('rear');
  });
  it('an already broken pane is an open window: the shot passes above the waistline', () => {
    const hit = carShot(spec, at, [96, 2.25, 199.95], [1, 0, 0], 120, PANE_BIT.l);
    // only the far side glass remains in the way
    expect(hit?.pane).toBe('r');
  });
  it('misses a car it does not point at, and two-wheelers have no glass', () => {
    expect(carShot(spec, at, [96, 2.25, 190], [1, 0, 0], 120)).toBeNull();
    expect(carShot({ ...spec, bike: true }, at, [96, 2.25, 199.95], [1, 0, 0], 120)).toBeNull();
  });
  it('turns with the car', () => {
    const east = { ...at, yaw: -Math.PI / 2 };   // nose east: driver side faces north
    expect(carShot(spec, east, [99.95, 2.25, 196], [0, 0, 1], 120)?.pane).toBe('l');
  });
});
