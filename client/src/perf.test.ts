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

  it('does not lower the resolution for a few hitches in smooth frames', () => {
    const d = new DynamicResolution();
    for (let w = 0; w < 10; w++) {
      // per window of 45 frames: three hitches of a quarter of a second, the rest at 60 fps (the mean is 31 ms)
      for (let i = 0; i < 45; i++) expect(d.frame(i % 15 === 7 ? 0.25 : 1 / 60)).toBeUndefined();
    }
    expect(d.scale).toBe(1);
  });

  it('does not oscillate around the target', () => {
    const d = new DynamicResolution();
    run(d, 0.018, 45 * 10);         // just under the down threshold
    expect(d.scale).toBe(1);
  });

  it('follows the GPU time when it is known: a slow CPU does not lower the resolution', () => {
    const d = new DynamicResolution();
    for (let i = 0; i < 45 * 10; i++) expect(d.frame(1 / 30, 0.008)).toBeUndefined();
    expect(d.scale).toBe(1);
    expect(d.cpuBound).toBe(true);
  });

  it('lowers the resolution for a slow GPU even when the frame time alone would not tell', () => {
    const d = new DynamicResolution();
    run2(d, 1 / 30, 0.03, 45);
    expect(d.scale).toBeCloseTo(0.85);
    expect(d.cpuBound).toBe(false);
  });

  it('raises the resolution while CPU bound when the GPU has headroom', () => {
    const d = new DynamicResolution();
    run(d, 1 / 30, 90);                   // no GPU time yet: the frame time lowered it
    const low = d.scale;
    expect(low).toBeLessThan(1);
    run2(d, 1 / 30, 0.006, 45 * 20);
    expect(d.scale).toBe(1);
  });

  it('falls back to the frame time when the GPU timer answers too rarely', () => {
    const d = new DynamicResolution();
    for (let i = 0; i < 45; i++) d.frame(1 / 30, i % 4 === 0 ? 0.005 : undefined);
    expect(d.scale).toBeCloseTo(0.85);
    expect(d.cpuBound).toBe(false);
  });
});

function run2(d: DynamicResolution, dt: number, gpu: number, frames: number) {
  for (let i = 0; i < frames; i++) d.frame(dt, gpu);
}

