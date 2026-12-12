import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { Colliders } from '../src/colliders';
import { Decks } from '../src/decks';
import { modelShapes, type PlacedModel } from '../src/models';
import { raiseAt } from '../src/terrain';

// The Hotel Riviera (assets/models/hotel_riviera): a walker comes in from the port through the portal, stands on
// the hall's marble floor, goes on into the breakfast room and the lounge by their doorways; the front walls,
// the partitions and the reception desk hold.
const meta = JSON.parse(readFileSync(new URL('../../assets/models/hotel_riviera/model.json', import.meta.url), 'utf8'));
const m: PlacedModel = { ...meta, slug: 'riviera', x: 0, z: 0, y: 0, yaw: 0, scale: 1 };
const { segments, raises, decks } = modelShapes(m);
const col = new Colliders();
col.set('m', segments);
const dk = new Decks();
dk.set('m', decks);
const rs = raises.map((r) => {
  const xs = r.ring.map((p) => p[0]), zs = r.ring.map((p) => p[1]);
  return { ...r, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] as [number, number, number, number] };
});
const R = 0.3;

/** walks the path in 5 cm steps like the client's walker (terrain raises and decks, walls pushed out); returns
 * where it got and its feet, or where it was stopped */
function walk(path: [number, number][], feet = 0): { x: number; z: number; feet: number; blocked: boolean } {
  let [x, z] = path[0];
  const floor = (px: number, pz: number, f: number) => Math.max(raiseAt(rs, px, pz, 0), dk.floorAt(px, pz, f));
  feet = floor(x, z, feet);
  for (const [tx, tz] of path.slice(1)) {
    for (let i = 0; i < 2000; i++) {
      const d = Math.hypot(tx - x, tz - z);
      if (d < 0.03) break;
      const s = Math.min(0.05, d);
      const [nx, nz] = col.resolve(x + ((tx - x) / d) * s, z + ((tz - z) / d) * s, feet, R, x, z);
      if (Math.hypot(nx - x, nz - z) < 0.01) return { x, z, feet, blocked: true };
      x = nx; z = nz;
      feet = floor(x, z, feet);
    }
  }
  return { x, z, feet, blocked: false };
}

const HALL: [number, number][] = [[15, -2.25], [6.8, -2.25]];

describe('Hotel Riviera', () => {
  it('cuts itself out of the DBGT block and hides the old one until the next world release', () => {
    // EDIFC_79686 also holds the house to the west: no replaces, the hotel's footprint is carved, and the hide
    // box stops short of the west wall (x -11.8) so the house keeps its own east wall after the rebuild
    expect(meta.replaces).toBeUndefined();
    expect(meta.carve).toEqual([[[-11.8, -12.93], [11.8, -12.93], [11.8, 12.96], [-11.8, 3.745]]]);
    expect(meta.hide[0][0]).toBeGreaterThan(-11.8);
  });

  it('in from the port by the portal, onto the hall floor', () => {
    expect(walk(HALL)).toMatchObject({ blocked: false, feet: 0.3 });
  });

  it('the front is a wall beside the portal: the shop windows and the arches do not let one in', () => {
    expect(walk([[15, -8], [8, -8]]).blocked).toBe(true);
    expect(walk([[15, 6], [8, 6]]).blocked).toBe(true);
  });

  it('from the hall into the breakfast room and the lounge by their doorways', () => {
    expect(walk([...HALL, [5.4, -3.9], [5.4, -6.2]])).toMatchObject({ blocked: false, feet: 0.3 });
    expect(walk([...HALL, [6.1, -0.2], [6.1, 1.2]])).toMatchObject({ blocked: false, feet: 0.3 });
  });

  it('the partition beside the lounge doorway and the reception desk hold', () => {
    const wall = walk([...HALL, [8.6, -2.25], [8.6, 1.5]]);
    expect(wall.blocked).toBe(true);
    expect(wall.z).toBeLessThan(0.5);
    const desk = walk([...HALL, [3.0, -2.25]]);
    expect(desk.blocked).toBe(true);
    expect(desk.x).toBeGreaterThan(4.6);
  });
});
