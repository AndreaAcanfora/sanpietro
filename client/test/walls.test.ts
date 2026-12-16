import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GIUNCO_WALL_TRIM, GUIDI_WALL_OPENING, wallSegments } from '../src/details';
import { hideTriangles, type HideRing } from '../src/buildings';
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

describe('walls under a model\'s hide box', () => {
  it('drops the fence a model rebuilds, drawn and solid, and keeps the rest of the chunk', () => {
    // two fence quads along x at z 5 in chunk 1_-2 (x 1000.., z -2000..): the first under the box of a model's gate
    const g = chunk([face(5, 0.8, 2.1, 128),
      { pts: [[10, 0.8, 5], [13, 0.8, 5], [13, 2.1, 5], [10, 2.1, 5]], kind: 128 }]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', g.pos);
    geo.setAttribute('color', g.col);
    geo.setIndex(g.idx);
    const box: HideRing = [[999, -1996], [1004, -1996], [1004, -1994], [999, -1994]];
    expect(hideTriangles(geo, 1000, -2000, [box])).toBe(2);
    const segs = wallSegments(geo.getAttribute('position') as THREE.BufferAttribute,
      geo.getAttribute('color') as THREE.BufferAttribute, geo.getIndex(), 1000, -2000);
    expect(segs).toHaveLength(1);
    expect(segs[0]).toMatchObject({ x0: 1010, z0: -1995, x1: 1013, z1: -1995 });
  });
});

describe('the Guidi junction wall opening', () => {
  it('opens only about 5 m of wall, centred where the race crosses it', () => {
    const [a, b] = GUIDI_WALL_OPENING;
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeGreaterThan(5.5);
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeLessThan(6.5);
    const cx = GUIDI_WALL_OPENING.reduce((t, p) => t + p[0], 0) / 4;
    const cz = GUIDI_WALL_OPENING.reduce((t, p) => t + p[1], 0) / 4;
    expect(Math.hypot(cx - 2270, cz - 4197)).toBeLessThan(1.5);   // the SP103 -> Guidi turn
  });
});

describe('the Giunco wall trim', () => {
  it('trims only the wall tip poking past the Giunco road centreline', () => {
    const xs = GIUNCO_WALL_TRIM.map((p) => p[0]), zs = GIUNCO_WALL_TRIM.map((p) => p[1]);
    // centred on the wall line x ~3125, over its first quad (z 1879.2..1882.4) and no further:
    // the next quad's triangle centroids (z ~1883.4) stay outside, so the wall stands behind
    expect(Math.min(...xs)).toBeLessThan(3124.7);
    expect(Math.max(...xs)).toBeGreaterThan(3125.3);
    expect(Math.min(...zs)).toBeLessThan(1879.2);
    expect(Math.max(...zs)).toBeGreaterThan(1881.3);   // both triangle centroids of the first quad
    expect(Math.max(...zs)).toBeLessThan(1883.4);      // and none of the next quad
  });
});
