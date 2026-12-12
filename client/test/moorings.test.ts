import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MOORINGS, QUAY_EDGES, cutEdges, type Edge } from '../src/moorings';
import { Passerella } from '../src/boat';
import type { Surface } from '../src/decks';
import type { Segment } from '../src/colliders';

// main.ts: the boats' length, and where each passerella is hinged (the gozzo's on its steps, the others' on the deck)
const LEN = { gozzo: 11.2, peschereccio: 11.9, vela: 8.45, motoscafo: 6.44, console: 7.99 } as const;
const DECK = { peschereccio: 1.5, vela: 1.1, motoscafo: 0.8, console: 0.9 } as const;
const dist = (px: number, pz: number, [x0, z0, x1, z1]: Edge) => {
  const dx = x1 - x0, dz = z1 - z0, t = Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - x0 - t * dx, pz - z0 - t * dz);
};
/** each passerella lying on its quay, from its hinge to its far end (as GozzoDrive reports it) */
const passerellas: Edge[] = MOORINGS.map((m) => {
  const [hingeY, hingeZ] = m.type === 'gozzo' ? [1.42, 5.55] : [DECK[m.type] + 0.03, LEN[m.type] / 2 - 0.3];
  const r = Passerella.reachFor(2.6, hingeY, m.quay), s = Math.sin(m.yaw), c = Math.cos(m.yaw);
  return [m.x + hingeZ * s, m.z + hingeZ * c, m.x + (hingeZ + r) * s, m.z + (hingeZ + r) * c];
});
/** how close an edge comes to the middle of a passerella (sampled along it) */
const gap = (edges: Edge[], [x0, z0, x1, z1]: Edge) => {
  let best = Infinity;
  for (let k = 0; k <= 20; k++) for (const e of edges) best = Math.min(best, dist(x0 + (x1 - x0) * k / 20, z0 + (z1 - z0) * k / 20, e));
  return best;
};

describe('moorings', () => {
  it('17 boats spread round the port, none on top of another', () => {
    expect(MOORINGS.length).toBe(17);
    for (const a of MOORINGS) for (const b of MOORINGS) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(6);
  });
  it('every passerella crosses a quay edge, which opens under it while it lies there', () => {
    const near = (e: Edge, p: Edge) => Math.min(dist(e[0], e[1], p), dist(e[2], e[3], p)) < 8;
    for (const p of passerellas) {
      const local = QUAY_EDGES.filter((e) => near(e, p));
      expect(gap(local, p)).toBeLessThan(0.3);                    // the edge is there: a wall across it
      expect(gap(cutEdges(local, [p]), p)).toBeGreaterThan(0.5);  // open while it lies on the quay
    }
    // all of them at once, as at the start
    const open = cutEdges(QUAY_EDGES, passerellas);
    for (const p of passerellas) expect(gap(open.filter((e) => near(e, p)), p)).toBeGreaterThan(0.5);
  });
  it('the edges reach the north: the ferry quays and the marina', () => {
    const north = QUAY_EDGES.filter((e) => e[1] < -900 && e[3] < -900);
    expect(north.length).toBeGreaterThan(200);
    expect(QUAY_EDGES.some((e) => e[0] > 3650 && e[1] < -1100)).toBe(true);     // the north breakwater
  });
});

describe('cutEdges', () => {
  it('opens a straight edge across a passerella, 1.1 m wide, and keeps the rest', () => {
    const out = cutEdges([[0, 0, 10, 0]], [[5, -1, 5, 2]]);
    expect(out).toHaveLength(2);
    expect(out[0][2]).toBeCloseTo(4.45, 1); expect(out[1][0]).toBeCloseTo(5.55, 1);
    expect(cutEdges([[0, 0, 10, 0]], [[20, -1, 20, 2]])).toEqual([[0, 0, 10, 0]]);
    expect(cutEdges([[0, 0, 10, 0]], [])).toEqual([[0, 0, 10, 0]]);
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
  it('rests on another quay: a lower one, so it reaches less far, steeper', () => {
    const p = new Passerella(new THREE.Group(), 1.4, 5, 1.35);
    const flat = p.reach;
    p.setQuay(0.6);
    expect(p.quay).toBe(0.6); expect(p.berth).toBe(1.35);
    expect(p.reach).toBeLessThan(flat);
    expect(p.reach).toBeCloseTo(Math.sqrt(2.6 ** 2 - 0.8 ** 2));
    const floors: Surface[] = [];
    p.surfaces(w, floors, []);
    expect(floors[0].yb).toBeCloseTo(0.6);
  });
});
