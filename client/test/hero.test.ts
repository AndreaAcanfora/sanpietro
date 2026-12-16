import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { lanternOnHiddenWall, ringBench } from '../src/hero';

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

describe('lanternOnHiddenWall', () => {
  // the hide ring of Piazza della Repubblica 20 (model edicola_giurnoli: its front from the lane's corner to the
  // pink house, the old blocks behind it) and the two lanterns the world release baked on the old front
  const c = Math.cos(2.91479), s = Math.sin(2.91479);
  const w = (x: number, z: number): [number, number] => [3304.05 + x * c + z * s, -633.25 - x * s + z * c];
  const ring = [w(-5.1, -12.35), w(4.67, -12.35), w(4.67, 0.12), w(-5.1, 0.12)];

  it('drops the lanterns on the replaced front', () => {
    expect(lanternOnHiddenWall({ x: 3308.28, z: -632.29, yaw: -0.225 }, [ring])).toBe(true);
    expect(lanternOnHiddenWall({ x: 3302.47, z: -633.62, yaw: -0.227 }, [ring])).toBe(true);
  });

  it('keeps the lanterns on the walls round it and everywhere without hide rings', () => {
    // the pink house next door, a metre west of the model's corner, and the house across the lane, facing it
    expect(lanternOnHiddenWall({ x: 3298.5, z: -634.53, yaw: -0.227 }, [ring])).toBe(false);
    expect(lanternOnHiddenWall({ x: 3311.18, z: -626.22, yaw: 1.376 }, [ring])).toBe(false);
    expect(lanternOnHiddenWall({ x: 3308.28, z: -632.29, yaw: -0.225 }, [])).toBe(false);
  });
});
