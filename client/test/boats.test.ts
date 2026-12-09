import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Boats, type Boat } from '../src/details';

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
