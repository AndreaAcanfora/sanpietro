import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { dropPonteMarks, trianglesMesh } from '../src/roadmarks';

describe('road lines and kerbs', () => {
  it('makes a mesh of the triangles: the lines face up, the kerbs get their faces\' normals', () => {
    const quad = new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, -1, 0, 0, 0, 1, 0, -1, 0, 0, -1]);
    const m = trianglesMesh(quad, new THREE.MeshBasicMaterial())!;
    expect(m.geometry.getAttribute('position').count).toBe(6);
    expect(m.geometry.getAttribute('normal').getY(0)).toBe(1);
    const wall = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0]);
    const k = trianglesMesh(wall, new THREE.MeshBasicMaterial(), 'kerbs')!;
    expect(Math.abs(k.geometry.getAttribute('normal').getZ(0))).toBeCloseTo(1, 5);
    expect(trianglesMesh(new Float32Array(0), new THREE.MeshBasicMaterial())).toBeUndefined();
  });

  it('drops the pipeline lines on the channel bridge, keeps the road beyond it', () => {
    const tri = (x: number, y: number, z: number) =>
      [x, y, z, x + 0.12, y, z, x, y, z + 2];
    const pos = new Float32Array([
      ...tri(3491, 1.68, -179.5),    // before the bridge: floated 0.67 m over the deck
      ...tri(3515, 1.69, -161.9),    // on the span
      ...tri(3543, 1.76, -130.1),    // level road after the bridge
      ...tri(3560, 1.51, -99.3),     // past the deck, on the road again: kept
      ...tri(3400, 1.2, -300),       // elsewhere: kept
    ]);
    const kept = dropPonteMarks(pos);
    expect(kept.length).toBe(18);
    expect(kept[0]).toBeCloseTo(3560);
    expect(kept[9]).toBeCloseTo(3400);
  });
});
