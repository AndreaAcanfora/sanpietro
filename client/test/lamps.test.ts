import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { lampLight, type IslandLamps } from '../src/daynight';

function lamps(wall: number, yaw: number): IslandLamps {
  return {
    group: new THREE.Group(), pos: new Float32Array([10, -20, 2]), yaw: new Float32Array([yaw]), wall: new Uint8Array([wall]),
    lantern: { height: 3.7, arm: 0.7 }, set: () => {},
  } as unknown as IslandLamps;
}

describe('street lamp lights', () => {
  it('a pole lamp lights from its head, 4.85 m up', () => {
    const v = lampLight(lamps(0, 0), 0, new THREE.Vector3());
    expect(v.x).toBeCloseTo(10.25); expect(v.y).toBeCloseTo(6.85); expect(v.z).toBeCloseTo(-20);
  });
  it('a lantern lights from the end of its bracket, out from the wall the way it points', () => {
    // yaw -pi/2: the bracket points east (+x), as on the west facade of a lane
    const v = lampLight(lamps(1, -Math.PI / 2), 0, new THREE.Vector3());
    expect(v.x).toBeCloseTo(10.7); expect(v.y).toBeCloseTo(6.0); expect(v.z).toBeCloseTo(-20);
  });
});
