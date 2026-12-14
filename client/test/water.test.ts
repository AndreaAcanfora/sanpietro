import { describe, expect, it } from 'vitest';
import { buildZoneMask, sampleZoneMask, waterTints } from '../src/water';
import { HARBOUR_POLYGONS, SALT_POLYGONS } from '../src/water-zones';

// Coordinates are local metres (x east, z south) checked against the OSM coastline,
// piers and Saline multipolygon the zone polygons were derived from
// (pipeline/water_zones.py): inside points are in the water of the basin/lagoon,
// outside points a few metres the other side of the same breakwater or shore.
describe('water tints by place, exact perimeters', () => {
  it('both harbour basins are harbour water, right up to the quays', () => {
    expect(waterTints(3680, -980)[0]).toBe(1);    // north basin centre
    expect(waterTints(3620, -1000)[0]).toBe(1);   // north basin, by the west quay
    expect(waterTints(3750, -400)[0]).toBe(1);    // south basin centre
    expect(waterTints(3600, -800)[0]).toBe(1);    // south basin north-west corner
    expect(waterTints(3700, -80)[0]).toBe(1);     // marina, south end
    expect(waterTints(3450, -470)[0]).toBe(1);    // west canal inside the south basin
    // along the inside of the curved south-east breakwater, right up to the rocks:
    // a straight root-to-tip cut used to leave this strip untinted (turquoise)
    expect(waterTints(4030, -180)[0]).toBe(1);
    expect(waterTints(4080, -220)[0]).toBe(1);
    expect(waterTints(4090, -260)[0]).toBe(1);
    expect(waterTints(4140, -380)[0]).toBe(1);
  });

  it('the salt-pan channel is murky green like the harbours, not salt pink', () => {
    expect(waterTints(3424, -220)).toEqual([1, 0]);   // east reach, by the roundabout
    expect(waterTints(3069, -119)).toEqual([1, 0]);   // north-west reach
    expect(waterTints(2963, 214)).toEqual([1, 0]);    // south reach along the pans
  });

  it('no harbour tint outside the breakwaters', () => {
    expect(waterTints(3900, -820)[0]).toBe(0);    // just north of the long breakwater
    expect(waterTints(4000, -780)[0]).toBe(0);    // open sea north of it
    expect(waterTints(4250, -300)[0]).toBe(0);    // east of the south breakwater
    expect(waterTints(4200, -220)[0]).toBe(0);    // just outside the south-east breakwater
    expect(waterTints(3900, -1000)[0]).toBe(0);   // east of the north basin breakwater
    expect(waterTints(4200, -920)).toEqual([0, 0]);
  });

  it('the tint feathers only through the harbour mouths', () => {
    const north = waterTints(3793, -894)[0];      // middle of the north mouth, between the tips
    const south = waterTints(4228, -595)[0];      // middle of the south mouth
    expect(north).toBeGreaterThan(0.3);
    expect(north).toBeLessThan(0.7);
    expect(south).toBeGreaterThan(0.3);
    expect(south).toBeLessThan(0.7);
    expect(waterTints(3915, -894)[0]).toBe(0);    // 120 m out of the north mouth: open sea
    expect(waterTints(4340, -580)[0]).toBe(0);    // 120 m out of the south mouth
  });

  it('the salt pans are salt water up to their real shore, on all four sides', () => {
    expect(waterTints(3260, 450)).toEqual([0, 1]);    // centre of the lagoon
    expect(waterTints(3300, -180)[1]).toBe(1);        // north shore, inside
    expect(waterTints(3300, -300)[1]).toBe(0);        // just north of it
    expect(waterTints(3000, 1080)[1]).toBe(1);        // south shore, inside
    expect(waterTints(3000, 1250)[1]).toBe(0);        // just south of it
    expect(waterTints(2850, 700)[1]).toBe(1);         // west shore, inside
    expect(waterTints(2750, 700)[1]).toBe(0);         // just west of it
    expect(waterTints(3550, 300)[1]).toBe(1);         // east shore, inside
    expect(waterTints(3700, 300)[1]).toBe(0);         // just east of it
    // the north pond beyond the straight diagonal where the two OSM outer rings
    // touch, and on the diagonal itself: salt water, no untinted seam
    expect(waterTints(3100, 0)[1]).toBe(1);
    expect(waterTints(3150, -50)[1]).toBe(1);
    expect(waterTints(3200, -150)[1]).toBe(1);
    expect(waterTints(3144, -52)[1]).toBe(1);         // on the diagonal
  });

  it('the open sea is neither', () => {
    expect(waterTints(4200, 1600)).toEqual([0, 0]);   // off Giunco beach
    expect(waterTints(-3000, 0)).toEqual([0, 0]);     // west coast
  });

  it('the rasterised masks the shader samples agree with waterTints', () => {
    const harbour = buildZoneMask(HARBOUR_POLYGONS, true);
    const salt = buildZoneMask(SALT_POLYGONS, false);
    const points: [number, number][] = [
      [3680, -980], [3750, -400], [3900, -820], [4250, -300], [3793, -894], [4228, -595],
      [4080, -220], [4090, -260], [4200, -220],
      [3260, 450], [3300, -180], [3300, -300], [2850, 700], [2750, 700], [4200, 1600],
      [3100, 0], [3150, -50], [3144, -52],
    ];
    for (const [x, z] of points) {
      const [h, s] = waterTints(x, z);
      expect(Math.abs(sampleZoneMask(harbour, x, z) - h)).toBeLessThan(0.05);
      expect(Math.abs(sampleZoneMask(salt, x, z) - s)).toBeLessThan(0.05);
    }
  });

  it('overlapping zone polygons never cancel each other in the mask', () => {
    const a = { outer: [[0, 0], [100, 0], [100, 100], [0, 100]] as [number, number][], holes: [] };
    const b = { outer: [[50, 0], [150, 0], [150, 100], [50, 100]] as [number, number][], holes: [] };
    const mask = buildZoneMask([a, b], false);
    expect(sampleZoneMask(mask, 25, 50)).toBe(1);    // only a
    expect(sampleZoneMask(mask, 75, 50)).toBe(1);    // the overlap: still tinted
    expect(sampleZoneMask(mask, 125, 50)).toBe(1);   // only b
    expect(sampleZoneMask(mask, 175, 50)).toBe(0);   // neither
  });
});
