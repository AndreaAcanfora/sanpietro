import { describe, expect, it } from 'vitest';
import { quayFlap } from '../src/cuts';

// Molo Tagliafico quay edges as the piazza hero plane carries them (#357): north, east, south,
// each running with the deck on its right.
const SEGS: [number, number, number, number][] = [
  [3455.2, -635.9, 3536.8, -617.3],
  [3537.2, -617.3, 3529.9, -585.6],
  [3529.9, -585.6, 3451.5, -603.4],
];
// a point d metres into the pier (d < 0: seaward) from the north edge, s metres along it
function north(s: number, d: number): [number, number] {
  const [x0, z0, x1, z1] = SEGS[0];
  const l = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / l, uz = (z1 - z0) / l;
  return [x0 + ux * s - uz * d, z0 + uz * s + ux * d];
}

describe('quayFlap (#357 quay-edge texture spill)', () => {
  it('cuts the inclined terrain flap seaward of the north edge, above the waterline', () => {
    const [x, z] = north(40, -1.0);            // 1 m over the water, flap height between deck and sea
    expect(quayFlap(x, 0.7, z, SEGS)).toBe(true);
    const [x2, z2] = north(40, -2.8);
    expect(quayFlap(x2, 0.1, z2, SEGS)).toBe(true);
  });

  it('keeps the deck, the seabed and the open sea', () => {
    const [xd, zd] = north(40, 1.0);           // on the pier
    expect(quayFlap(xd, 1.45, zd, SEGS)).toBe(false);
    const [xs, zs] = north(40, -1.0);          // same spot, below the waterline: seabed stays
    expect(quayFlap(xs, -0.5, zs, SEGS)).toBe(false);
    const [xo, zo] = north(40, -6.0);          // beyond the crossing triangles
    expect(quayFlap(xo, 0.7, zo, SEGS)).toBe(false);
    const [xw, zw] = north(-20, -1.0);         // past the west end of the segment
    expect(quayFlap(xw, 0.7, zw, SEGS)).toBe(false);
  });

  it('cuts flaps on the east and south edges too', () => {
    // 1 m seaward of the south edge (ferry side), mid-pier
    const [x0, z0, x1, z1] = SEGS[2];
    const l = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / l, uz = (z1 - z0) / l;
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    expect(quayFlap(mx + uz * 1.0, 0.7, mz - ux * 1.0, SEGS)).toBe(true);   // seaward
    expect(quayFlap(mx - uz * 1.0, 1.45, mz + ux * 1.0, SEGS)).toBe(false); // deck side
  });
});

describe('quayFlap south of the ferry (owner photo 2026-12-17)', () => {
  // the forecourt's east edge from the pier corner south past the ferry, as molo_apron carries it
  const SOUTH: [number, number, number, number][] = [
    [3450.35, -603.47, 3446.53, -585.88],
    [3446.53, -585.88, 3440.9, -560.0],
    [3440.9, -560.0, 3437.25, -544.0],
    [3437.25, -544.0, 3434.5, -526.75],
  ];
  it('cuts porphyry triangles spilling east of the edge all the way south', () => {
    for (const z of [-595, -575, -552, -535]) {
      // the edge x at z, by the segments; 1 m east of it is over the water
      const seg = SOUTH.find(([, z0, , z1]) => z >= z0 && z <= z1) ?? SOUTH[SOUTH.length - 1];
      const t = (z - seg[1]) / (seg[3] - seg[1]);
      const ex = seg[0] + (seg[2] - seg[0]) * t;
      expect(quayFlap(ex + 1.0, 0.8, z, SOUTH)).toBe(true);    // triangle over the water: cut
      expect(quayFlap(ex - 1.0, 1.1, z, SOUTH)).toBe(false);   // the quay itself: kept
    }
  });
});
