import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LANTERN_FAR, LANTERN_NEAR, lampLight, pickLamps, POLE_FAR, type IslandLamps } from '../src/daynight';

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

import { NAPOLEONE_LAMP_EXCLUSIONS } from '../src/daynight';

describe('generated poles in the Corso Cavour carriageway (Napoleone-Partenope)', () => {
  const excluded = (x: number, z: number) =>
    NAPOLEONE_LAMP_EXCLUSIONS.some((e) => Math.hypot(x - e.x, z - e.z) < e.r);
  it('suppresses the surviving lamps.bin poles past the kerb', () => {
    // audited in the published lamps.bin: just past the slanted kerb, in the
    // parking/carriageway north of Partenope (owner screenshot 2026-12-12)
    expect(excluded(3454.97, -735.56)).toBe(true);   // pole 1244
    expect(excluded(3464.71, -756.28)).toBe(true);   // pole 1245
    expect(excluded(3420.48, -680.09)).toBe(true);   // pole 235, in Via Garibaldi
    expect(excluded(3435.3, -710.28)).toBe(true);    // pole 281, Via Porcile mouth
    expect(excluded(3434.97, -666.57)).toBe(true);  // pole 1491, carriageway south of Garibaldi
  });
  it('keeps the sidewalk lamps: palazzo corners and the Partenope swan-necks', () => {
    expect(excluded(3437.1, -700.8)).toBe(false);    // Napoleone north corner
    expect(excluded(3454.96, -751.12)).toBe(false);  // generated pole on the pavement
  });
});

import { napoleoneRoadLamp, napoleoneScooterBay } from '../src/edits';

describe('lamp poles in the Napoleone scooter bay, any source', () => {
  it('catches the white pole in the south stall of the owner photo', () => {
    expect(napoleoneRoadLamp('lamp_lungomare_swan', 3428.3, -680.7)).toBe(true);
    expect(napoleoneRoadLamp('lamp_double_bell_grey', 3437.1, -700.8)).toBe(true);
    expect(napoleoneRoadLamp('lampione', 3428.3, -680.7)).toBe(true);
    expect(napoleoneRoadLamp('sign_no_parking', 3428.3, -680.7)).toBe(true);
  });
  it('keeps lamps on the pavement and elsewhere, and non-lamps in the bay', () => {
    expect(napoleoneRoadLamp('lamp_lungomare_swan', 3415.27, -643)).toBe(false);
    expect(napoleoneRoadLamp('bench_lungomare', 3428.3, -680.7)).toBe(false);
  });
  it('the bay rectangle itself, for the geometry guard in instances/editor', () => {
    expect(napoleoneScooterBay(3428.3, -680.7)).toBe(true);
    expect(napoleoneScooterBay(3422, -690)).toBe(false);   // dehors slab
    expect(napoleoneScooterBay(3450, -680)).toBe(false);   // median
  });
});

describe('street lamps by distance (pickLamps)', () => {
  // x, z, y (ground) per lamp, as lamps.bin
  const pos = new Float32Array([
    0, 0, 10,          // 0: a pole by the camera
    0, -1100, 10,      // 1: a pole 1.1 km away
    0, -1300, 10,      // 2: a pole 1.3 km away
    30, 0, 10,         // 3: a wall lantern 30 m away
    200, 0, 10,        // 4: a wall lantern 200 m away
    600, 0, 10,        // 5: a wall lantern 600 m away
    10, 0, 10,         // 6: a wall lantern, hidden in the editor
  ]);
  const wall = new Uint8Array([0, 0, 0, 1, 1, 1, 1]);
  const shown = new Uint8Array([1, 1, 1, 1, 1, 1, 0]);

  it('draws each lamp once, in the detail its distance calls for, and none of the far or hidden ones', () => {
    const p = pickLamps(pos, wall, shown, true, 0, 11.7, 0);
    expect(p.poles).toEqual([0, 1]);
    expect(p.near).toEqual([3]);
    expect(p.far).toEqual([4]);
    expect(POLE_FAR).toBeGreaterThan(1100);
    expect(LANTERN_FAR).toBeLessThan(600);
  });

  it('counts the height of the eye: flying over a lantern it is drawn in its light copy', () => {
    const p = pickLamps(pos, wall, shown, true, 30, 10 + LANTERN_NEAR + 20, 0);
    expect(p.near).toEqual([]);
    expect(p.far).toContain(3);
  });

  it('without the lanterns every lamp is a pole', () => {
    const p = pickLamps(pos, wall, shown, false, 0, 11.7, 0);
    expect(p.poles).toEqual([0, 1, 3, 4, 5]);
    expect(p.near).toEqual([]);
  });
});
