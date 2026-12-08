import { describe, expect, it } from 'vitest';
import { DynamicResolution } from './perf';

const run = (d: DynamicResolution, dt: number, frames: number) => {
  let changed: number | undefined;
  for (let i = 0; i < frames; i++) changed = d.frame(dt) ?? changed;
  return changed;
};

describe('DynamicResolution', () => {
  it('holds full scale at 60 fps', () => {
    const d = new DynamicResolution();
    expect(run(d, 1 / 60, 500)).toBeUndefined();
    expect(d.scale).toBe(1);
  });

  it('steps down when frames run long, to the floor', () => {
    const d = new DynamicResolution();
    run(d, 1 / 30, 45);
    expect(d.scale).toBeCloseTo(0.85);
    run(d, 1 / 30, 45 * 10);
    expect(d.scale).toBe(0.55);
  });

  it('comes back up slowly, only with sustained headroom', () => {
    const d = new DynamicResolution();
    run(d, 1 / 30, 90);
    const low = d.scale;
    run(d, 1 / 120, 45);            // one fast window is not enough
    expect(d.scale).toBe(low);
    run(d, 1 / 120, 45);
    expect(d.scale).toBeGreaterThan(low);
    run(d, 1 / 120, 45 * 20);
    expect(d.scale).toBe(1);
  });

  it('does not oscillate around the target', () => {
    const d = new DynamicResolution();
    run(d, 0.018, 45 * 10);         // just under the down threshold
    expect(d.scale).toBe(1);
  });
});
