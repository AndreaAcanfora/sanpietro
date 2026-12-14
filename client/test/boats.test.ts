import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Boats, uploadInstances, type Boat } from '../src/details';

const boat = (x: number, c: number): Boat => ({ x, z: 0, yaw: 0, len: 8, sail: false, c });

function hullColors(boats: Boats): number[][] {
  const hulls = boats.group.children[0] as THREE.InstancedMesh;
  const colors = hulls.instanceColor!.array;
  return Array.from({ length: hulls.count }, (_, i) => [
    colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2],
  ]);
}

describe('Boats', () => {
  it('keeps each hull colour when distance culling compacts the instances', () => {
    // The red boat starts in slot 2. Moving the viewpoint drops the first two
    // boats beyond 650 m, so the red boat is compacted into slot 0: it must
    // not inherit slot 0's white colour (the harbour boats changing colour).
    const boats = new Boats([boat(0, 0), boat(10, 3), boat(700, 5)]);
    boats.update(0, 350, 0);
    const red = hullColors(boats)[2];

    boats.update(1, 700, 0);

    expect(hullColors(boats)).toEqual([red]);
  });
});

describe('instance uploads', () => {
  const inRange = (a: THREE.InstancedBufferAttribute) => a.updateRanges.every((r) => r.start + r.count <= a.array.length);

  it('ask for nothing on a mesh built with no room (the moored boats are made with an empty list)', () => {
    // WebGL refused "one slot" of an empty buffer every frame: bufferSubData: srcOffset + length too large
    const boats = new Boats([]);
    const meshes = boats.group.children as THREE.InstancedMesh[];
    const before = meshes.map((m) => m.instanceMatrix.version);
    boats.update(1, 0, 0);
    for (const [i, m] of meshes.entries()) {
      expect(inRange(m.instanceMatrix)).toBe(true);
      if (m.instanceMatrix.array.length === 0) expect(m.instanceMatrix.version).toBe(before[i]);
    }
  });

  it('upload the slots in use, at least one, never past the buffer', () => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(4 * 16), 16);
    uploadInstances(a, 3);
    expect(a.updateRanges).toEqual([{ start: 0, count: 48 }]);
    uploadInstances(a, 0);                                // just emptied: its first slot still goes
    expect(a.updateRanges).toEqual([{ start: 0, count: 16 }]);
    uploadInstances(a, 9);
    expect(a.updateRanges).toEqual([{ start: 0, count: 64 }]);
    const empty = new THREE.InstancedBufferAttribute(new Float32Array(0), 3), v = empty.version;
    uploadInstances(empty, 0);
    expect(empty.updateRanges).toEqual([]);
    expect(empty.version).toBe(v);
  });

  it('keep the boats in range as they come and go', () => {
    const boats = new Boats([boat(0, 0), boat(10, 3), boat(700, 5)]);
    for (const x of [0, 350, 700, 2000]) {
      boats.update(1, x, 0);
      for (const m of boats.group.children as THREE.InstancedMesh[]) expect(inRange(m.instanceMatrix)).toBe(true);
    }
  });
});
