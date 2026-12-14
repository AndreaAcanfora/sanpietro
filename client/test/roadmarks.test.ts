import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { trianglesMesh } from '../src/roadmarks';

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
});
