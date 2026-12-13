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
