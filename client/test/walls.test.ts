import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { wallSegments } from '../src/details';
import { Colliders } from '../src/colliders';

/** a chunk of wall geometry as pipeline/build_details.py writes it: quads of four vertices,
 * COLOR_0.a the kind (255 dry stone, 200 masonry, 230 concrete, 128 fence, 64 hedge) */
function chunk(quads: { pts: [number, number, number][]; kind: number }[]) {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  quads.forEach((q, i) => {
    for (const p of q.pts) { pos.push(...p); col.push(160, 150, 130, q.kind); }
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  return {
    pos: new THREE.BufferAttribute(new Float32Array(pos), 3),
    col: new THREE.BufferAttribute(new Uint8Array(col), 4),
    idx: new THREE.BufferAttribute(new Uint32Array(idx), 1),
  };
}
/** one face of a wall along x at z, from the ground (y0) to y1 */
const face = (z: number, y0: number, y1: number, kind = 255) =>
  ({ pts: [[0, y0, z], [3, y0, z], [3, y1, z], [0, y1, z]] as [number, number, number][], kind });

describe('wallSegments', () => {
  it('makes both faces of a dry-stone wall solid, at the chunk place, and not its top', () => {
    const g = chunk([face(-0.3, 9.7, 11), face(0.3, 9.7, 11),
      { pts: [[0, 11, -0.3], [3, 11, 0.3], [3, 11, -0.3], [0, 11, 0.3]], kind: 255 }]);   // the top
    const segs = wallSegments(g.pos, g.col, g.idx, 1000, -2000);
    expect(segs).toHaveLength(2);
    expect(segs[0].x0).toBe(1000); expect(segs[0].x1).toBe(1003); expect(segs[0].top).toBe(11);
    expect(segs[0].z0).toBeCloseTo(-2000.3); expect(segs[0].z1).toBeCloseTo(-2000.3);
    const c = new Colliders();
    c.set('wall:1_-2', segs);
    // a car (circle r 0.9, feet 0.35 over the ground at y 10) is pushed back off the wall
    expect(c.push(1001.5, -1999.2, 10.35, 0.9)).not.toBeNull();
    expect(c.push(1001.5, -1998, 10.35, 0.9)).toBeNull();
    c.remove('wall:1_-2');
    expect(c.push(1001.5, -1999.2, 10.35, 0.9)).toBeNull();
  });

  it('keeps fences, masonry and hedges, and leaves the port concrete and rock open', () => {
    const g = chunk([face(0, 0, 1.5, 128), face(5, 0, 1.8, 200), face(10, 0, 1.6, 64),
      face(15, -3, 1.3, 230), face(20, -3, 2.4, 250)]);
    const segs = wallSegments(g.pos, g.col, g.idx, 0, 0);
    expect(segs.map((s) => s.z0)).toEqual([0, 5, 10]);
    [1.5, 1.8, 1.6].forEach((top, i) => expect(segs[i].top).toBeCloseTo(top));
  });

  it('a sloped top is not a face, and the higher end of a face is its top', () => {
    const g = chunk([
      { pts: [[0, 10, 0], [3, 10.6, 0], [3, 10.6, 0.6], [0, 10, 0.6]], kind: 255 },        // sloped top
      { pts: [[0, 8.7, 5], [3, 9.3, 5], [3, 10.6, 5], [0, 10, 5]], kind: 255 },            // face on a slope
    ]);
    const segs = wallSegments(g.pos, g.col, g.idx, 0, 0);
    expect(segs).toHaveLength(1);
    expect(segs[0]).toMatchObject({ x0: 0, z0: 5, x1: 3, z1: 5 });
    expect(segs[0].top).toBeCloseTo(10.6);
  });
});
