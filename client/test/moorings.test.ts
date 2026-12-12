import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MOORINGS, QUAY_EDGES } from '../src/moorings';
import { Passerella } from '../src/boat';
import type { Surface } from '../src/decks';
import type { Segment } from '../src/colliders';

const LEN = { gozzo: 11.2, peschereccio: 11.9, vela: 8.45, motoscafo: 6.44, console: 7.99 } as const;
const dist = (px: number, pz: number, [x0, z0, x1, z1]: [number, number, number, number]) => {
  const dx = x1 - x0, dz = z1 - z0, t = Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - x0 - t * dx, pz - z0 - t * dz);
};

describe('moorings', () => {
  it('17 boats spread round the port, none on top of another', () => {
    expect(MOORINGS.length).toBe(17);
    for (const a of MOORINGS) for (const b of MOORINGS) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(6);
  });
  it('the quay edges are open where every passerella lands, closed elsewhere along it', () => {
    for (const m of MOORINGS) {
      const sx = Math.sin(m.yaw), sz = Math.cos(m.yaw), r = LEN[m.type] / 2 + 1.0;   // the stern looks to the quay
      const land = [m.x + sx * r, m.z + sz * r];
      expect(Math.min(...QUAY_EDGES.map((e) => dist(land[0], land[1], e)))).toBeGreaterThan(0.45);
    }
  });
});

describe('Passerella', () => {
  const w = (x: number, z: number): [number, number] => [x, z];
  it('2.6 m, resting on the quay at its berth: walkable, with rails', () => {
    const p = new Passerella(new THREE.Group(), 1.42, 5.55, 1.2);
    expect(p.down).toBe(true);
    expect(p.reach).toBeLessThan(2.6);
    const floors: Surface[] = [], walls: Segment[] = [];
    p.surfaces(w, floors, walls);
    expect(floors).toHaveLength(1);
    expect(floors[0].ya).toBeCloseTo(1.42); expect(floors[0].yb).toBeCloseTo(1.2);
    expect(walls).toHaveLength(2);
  });
  it('raised: nothing to walk on; lowered again: back on the quay', () => {
    const p = new Passerella(new THREE.Group(), 1.0, 4, 1.3);
    for (let i = 0; i < 40; i++) p.update(0.05, true);
    expect(p.up).toBe(1);
    expect(p.group.rotation.x).toBeLessThan(-1.2);          // pointing up
    const floors: Surface[] = [], walls: Segment[] = [];
    p.surfaces(w, floors, walls);
    expect(floors).toHaveLength(0);
    for (let i = 0; i < 40; i++) p.update(0.05, false);
    expect(p.down).toBe(true);
  });
});
