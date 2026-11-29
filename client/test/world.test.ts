import { describe, expect, it } from 'vitest';
import { gridGeometry } from '../src/terrain';
import { sampleGrid } from '../src/world';

describe('sampleGrid', () => {
  const g = new Float32Array([0, 10, 20, 30]); // 2 x 2, row 0 = north
  it('returns corner values', () => {
    expect(sampleGrid(g, 2, 2, 0, 0)).toBeCloseTo(0);
    expect(sampleGrid(g, 2, 2, 1, 1)).toBeCloseTo(30, 2);
  });
  it('interpolates bilinearly', () => {
    expect(sampleGrid(g, 2, 2, 0.5, 0.5)).toBeCloseTo(15);
  });
  it('clamps outside the grid', () => {
    expect(sampleGrid(g, 2, 2, -5, -5)).toBeCloseTo(0);
  });
});

describe('gridGeometry', () => {
  const n = 5;
  const flat = new Float32Array(n * n).fill(3);
  it('builds n x n vertices plus skirts, normals up on flat ground', () => {
    const geo = gridGeometry(flat, n, n, 2, 1);
    const pos = geo.getAttribute('position');
    expect(pos.count).toBe(n * n + 4 * n);
    const nrm = geo.getAttribute('normal');
    expect(nrm.getY(0)).toBeCloseTo(1);
    expect(pos.getY(n * n)).toBeCloseTo(3 - 6);
  });
  it('subsamples with a stride', () => {
    const geo = gridGeometry(flat, n, n, 2, 4);
    expect(geo.getAttribute('position').count).toBe(4 + 4 * 2);
  });
  it('faces up', () => {
    const geo = gridGeometry(flat, n, n, 2, 1);
    const idx = geo.getIndex()!;
    const p = geo.getAttribute('position');
    const [a, b, c] = [idx.getX(0), idx.getX(1), idx.getX(2)];
    const ux = p.getX(b) - p.getX(a), uz = p.getZ(b) - p.getZ(a);
    const vx = p.getX(c) - p.getX(a), vz = p.getZ(c) - p.getZ(a);
    expect(uz * vx - ux * vz).toBeGreaterThan(0); // y of (u x v)
  });
});
