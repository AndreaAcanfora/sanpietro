import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { farCopy } from '../src/merge';

describe('farCopy', () => {
  it('makes one mesh of a model, its colours in the vertices, where the parts were, glass left out', () => {
    const root = new THREE.Group();
    const red = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xff0000 }));
    const blue = new THREE.Mesh(new THREE.SphereGeometry(0.5), new THREE.MeshStandardMaterial({ color: 0x0000ff }));
    blue.position.set(0, 3, 0);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.2 }));
    const holder = new THREE.Group(); holder.add(blue); root.add(red, holder, glass);
    const far = farCopy(root)!;
    expect(far).toBeTruthy();
    const pos = far.geometry.getAttribute('position'), col = far.geometry.getAttribute('color');
    expect(pos.count).toBe(red.geometry.getAttribute('position').count + blue.geometry.getAttribute('position').count);
    far.geometry.computeBoundingBox();
    expect(far.geometry.boundingBox!.max.y).toBeCloseTo(3.5, 3);          // the sphere stays up where it was
    let reds = 0, blues = 0;
    for (let i = 0; i < col.count; i++) { if (col.getX(i) > 0.9) reds++; if (col.getZ(i) > 0.9) blues++; }
    expect(reds).toBe(red.geometry.getAttribute('position').count);
    expect(blues).toBe(blue.geometry.getAttribute('position').count);
    expect((far.material as THREE.MeshStandardMaterial).vertexColors).toBe(true);
  });
  it('is null for nothing to merge', () => { expect(farCopy(new THREE.Group())).toBeNull(); });
});
