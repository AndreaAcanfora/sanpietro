import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DAM_AXIS, DAM_TOP, damRamps } from './dam';
import { inRing } from './decks';
import { Decks } from './decks';
import { portSurfaces } from './details';
import { Colliders } from './colliders';
import { HELIPAD } from './helicopter';

/** a flat top face (two triangles) of the given kind alpha at height y, 20x10 m at the origin */
function topFace(alpha: number, y: number) {
  const pos = new THREE.BufferAttribute(new Float32Array([
    -10, y, -5, 10, y, -5, 10, y, 5, -10, y, -5, 10, y, 5, -10, y, 5,
  ]), 3);
  const col = new THREE.BufferAttribute(new Float32Array(
    Array.from({ length: 6 }, () => [0.5, 0.5, 0.5, alpha]).flat()), 4);
  return { pos, col };
}

describe('dam / port decks', () => {
  it('registers drawn concrete and rock tops as floors, not walls or stone', () => {
    expect(portSurfaces(...Object.values(topFace(230 / 255, 1.8)) as [THREE.BufferAttribute, THREE.BufferAttribute], null, 0, 0)).toHaveLength(2);
    const rock = portSurfaces(...Object.values(topFace(250 / 255, DAM_TOP)) as [THREE.BufferAttribute, THREE.BufferAttribute], null, 0, 0);
    expect(rock).toHaveLength(2);
    expect(rock[0].y).toBeCloseTo(DAM_TOP, 5);
    expect(portSurfaces(...Object.values(topFace(1, 2.4)) as [THREE.BufferAttribute, THREE.BufferAttribute], null, 0, 0)).toHaveLength(0);
    expect(portSurfaces(...Object.values(topFace(200 / 255, 2.4)) as [THREE.BufferAttribute, THREE.BufferAttribute], null, 0, 0)).toHaveLength(0);
  });

  it('walker stands on the dam top (2.4) instead of sinking to the DTM, and climbs it from the quay', () => {
    const decks = new Decks();
    decks.set('port', portSurfaces(...Object.values(topFace(250 / 255, DAM_TOP)) as [THREE.BufferAttribute, THREE.BufferAttribute], null, 3800, -830));
    expect(decks.floorAt(3800, -830, DAM_TOP)).toBeCloseTo(DAM_TOP, 5);        // feet on the paving
    expect(decks.floorAt(3800, -830, 1.3)).toBeCloseTo(DAM_TOP, 5);            // climbed from quay height
    expect(decks.floorAt(3800, -830, 0)).toBe(-Infinity);            // not from the sea
  });

  it('wheels climb the dam edge gradually, never meeting a step over 0.3 m', () => {
    const decks = new Decks();
    decks.set('port', portSurfaces(...Object.values(topFace(250 / 255, DAM_TOP)) as [THREE.BufferAttribute, THREE.BufferAttribute], null, 3800, -830));
    let y = 1.3;
    for (let i = 0; i < 20 && y < DAM_TOP; i++) {
      const g = decks.driveFloorAt(3800, -830, y);
      expect(g - y).toBeLessThanOrEqual(0.3);
      y = g;
    }
    expect(y).toBeCloseTo(DAM_TOP, 5);
  });

  it('access ramp grades the town end up to the dam top with no jump', () => {
    const decks = new Decks();
    decks.set('rampe', damRamps());
    let feet = 1.3, prev = 1.3;
    // walk the axis from the town end to the junction and beyond, sampling every 2 m
    const pts: [number, number][] = [];
    for (let i = 1; i < DAM_AXIS.length; i++) {
      const [x0, z0] = DAM_AXIS[i - 1], [x1, z1] = DAM_AXIS[i];
      const L = Math.hypot(x1 - x0, z1 - z0);
      for (let s = 0; s < L; s += 2) pts.push([x0 + (x1 - x0) * s / L, z0 + (z1 - z0) * s / L]);
    }
    for (const [x, z] of pts.slice(0, 90)) {           // the ramp stretch
      const f = decks.floorAt(x, z, feet);
      if (f > -Infinity) { expect(Math.abs(f - prev)).toBeLessThan(0.2); feet = f; prev = f; }
    }
    expect(feet).toBeGreaterThan(2.2);                  // reached (nearly) the dam top
    // the spur stays at dam height from the junction
    for (const [x, z] of [[3796, -844], [3793.8, -870]] as [number, number][]) expect(decks.floorAt(x, z, DAM_TOP)).toBeCloseTo(DAM_TOP, 5);
  });

  it('the low wall and the quay edge no longer block the dam top, but still block the quay', () => {
    const c = new Colliders();
    c.add({ x0: 0, z0: -5, x1: 0, z1: 5, top: 2.6 });      // the muretto across the dam
    c.add({ x0: 3, z0: -5, x1: 3, z1: 5, top: 2.45 });     // quay edge line
    expect(c.resolve(0.1, 0, DAM_TOP, 0.3, -0.31, 0)[0]).toBeCloseTo(0.1);   // stepped over
    expect(c.resolve(3.1, 0, DAM_TOP, 0.3, 2.69, 0)[0]).toBeCloseTo(3.1);    // crossed at the junction
    expect(c.resolve(3.1, 0, 1.3, 0.3, 2.69, 0)[0]).toBeCloseTo(2.7);       // still stops a quay walker
    expect(c.push(0, 0, DAM_TOP + 0.35, 0.9)).toBeNull();                   // car over the muretto (push is called at y+0.35, car/physics.ts)
    expect(c.push(3.4, 0, 1.3 + 0.35, 0.9)).not.toBeNull();                   // car stopped at the quay edge
  });

  it('helipad sits at the dam junction spur (Eliporto d\'emergenza), at dam height', () => {
    expect(HELIPAD.y).toBe(DAM_TOP);
    // Andrea's OSM emergency-helipad spot: at the junction where the spur leaves
    // the SP103 dam road (Danilo's H symbol), a few metres from the axis centreline
    const [jx, jz] = DAM_AXIS[7];
    expect(Math.hypot(HELIPAD.x - jx, HELIPAD.z - jz)).toBeLessThan(6);
  });
});

import { onDamRoad } from './dam';
describe('dam road corridor (quay-edge walls must not cross it)', () => {
  it('covers the access ramp where the invisible wall was', () => {
    expect(onDamRoad(3561, -872)).toBe(true);
    expect(onDamRoad(3795, -857)).toBe(true);    // the spur
    expect(onDamRoad(3400, -700)).toBe(false);   // town quay keeps its edge wall
  });
});

describe('invisible decks (#341)', () => {
  it('the dam access ramp does not cross the Corso Cavour carriageway', () => {
    const ramps = damRamps();
    // the race line to La Punta crosses the dam junction here, road at ~0.86 m:
    // no ramp surface may floor it (the port deck at quay height is details.ts)
    for (const [x, z] of [[3529.6, -879.7], [3530, -880], [3527.4, -874.6], [3533.5, -887.2]] as [number, number][])
      expect(ramps.some((r) => inRing(r.ring, x, z))).toBe(false);
    // but the ramp still grades the quay up to the dam top along its axis
    const decks = new Decks();
    decks.set('rampe', ramps);
    expect(decks.floorAt(3551.8, -869.8, 1.3)).toBeGreaterThan(1.3);
    expect(decks.driveFloorAt(3551.8, -869.8, 0.86)).toBeLessThanOrEqual(0.86 + 0.28);
  });

  it('a port top inside a hero deck-cut outline is not floored: what is not drawn is not solid', () => {
    // one huge concrete triangle at pier height 1.8, cut outline over its middle
    const pos = new THREE.BufferAttribute(new Float32Array([
      -100, 1.8, -100, 100, 1.8, -100, 0, 1.8, 100,
    ]), 3);
    const col = new THREE.BufferAttribute(new Float32Array(
      Array.from({ length: 3 }, () => [0.5, 0.5, 0.5, 230 / 255]).flat()), 4);
    const cut: [number, number][] = [[-20, -20], [20, -20], [20, 20], [-20, 20]];
    const decks = new Decks();
    decks.set('port', portSurfaces(pos, col, null, 0, 0, [cut]));
    expect(decks.floorAt(0, 0, 1.45)).toBe(-Infinity);       // inside the cut: no invisible 1.8 m floor
    expect(decks.floorAt(-60, -60, 1.45)).toBeCloseTo(1.8, 5); // outside: the drawn top still floors
    expect(decks.floorAt(60, -60, 1.45)).toBeCloseTo(1.8, 5);
  });
});
