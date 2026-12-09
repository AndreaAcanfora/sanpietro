import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ringBench } from '../src/hero';

describe('ringBench', () => {
  it('is a continuous emerald slatted ring at seat height, inside its collider', () => {
    const bench = ringBench(3.5);
    const box = new THREE.Box3().setFromObject(bench);
    // outer seat edge at radius + 0.24, within the r + 0.25 collider in main.ts; back top under 1 m
    expect(Math.max(Math.abs(box.min.x), Math.abs(box.max.x))).toBeLessThan(3.76);
    expect(Math.max(Math.abs(box.min.z), Math.abs(box.max.z))).toBeLessThan(3.76);
    expect(box.max.y).toBeGreaterThan(0.9);
    expect(box.max.y).toBeLessThan(1.0);
    expect(box.min.y).toBeGreaterThanOrEqual(0);
  });

  it('stays cheap: one merged metal mesh, a few thousand triangles', () => {
    const bench = ringBench(3.5);
    let triangles = 0;
    bench.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const g = m.geometry;
      triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    });
    expect(bench.children).toHaveLength(4);   // bench metal, curb, curb top, soil
    expect(triangles).toBeLessThan(10000);
  });
});
