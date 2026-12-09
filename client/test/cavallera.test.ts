import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { Colliders } from '../src/colliders';
import { Decks } from '../src/decks';
import { modelShapes, type PlacedModel } from '../src/models';
import { raiseAt } from '../src/terrain';

// The Cine Teatro Cavallera (assets/models/cineteatro_cavallera): a walker goes in by the doors, climbs the stair to
// the three galleries, gets onto the stage by its steps; the galleries' parapets and the stair's guard hold.
const meta = JSON.parse(readFileSync(new URL('../../assets/models/cineteatro_cavallera/model.json', import.meta.url), 'utf8'));
const m: PlacedModel = { ...meta, slug: 'cavallera', x: 0, z: 0, y: 0, yaw: 0, scale: 1 };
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

// the stair in the north-west corner: west along the north band, east along the south band, three times
const up = (n: number): [number, number][] =>
  Array.from({ length: n }, () => [[-14.0, -8.3], [-19.3, -8.3], [-19.3, -5.1], [-14.0, -5.1]] as [number, number][]).flat();

describe('Cine Teatro Cavallera', () => {
  it('replaces the generated building and hides it until the next world release', () => {
    // EDIFC_89338 is still in the published world (walls, shader windows, roof, outline): the hide box
    // covers its whole 41.3 x 20.4 m footprint, so the client drops the old textured building under the model
    expect(meta.replaces).toEqual(['EDIFC_89338']);
    expect(meta.hide).toEqual([[-20.8, -10.35, 20.8, 10.35]]);
  });


  it('the two palms in front of the east dehors are gone, trunks and collision alike', () => {
    // removed at a contributor's request: no collide box where the trunks stood (x 25.4, z 7.2 and -6.4),
    // and one walks straight through both spots
    const boxes = meta.collide.filter((c: any) => c.box).map((c: any) => c.box);
    expect(boxes).not.toContainEqual([24.95, 6.75, 25.85, 7.65]);
    expect(boxes).not.toContainEqual([24.95, -6.85, 25.85, -5.95]);
    expect(walk([[28, 7.2], [25.4, 7.2]]).blocked).toBe(false);
    expect(walk([[28, -6.4], [25.4, -6.4]]).blocked).toBe(false);
  });

  it('the cinema door on the west and the restaurant door on the east are open', () => {
    expect(walk([[-23, 0], [-18, 0], [-15, 0.5], [-10, 0.5]])).toMatchObject({ blocked: false, feet: 0.25 });
    expect(walk([[26, 0], [16, 0]])).toMatchObject({ blocked: false, feet: 0.25 });
    expect(walk([[-23, 4], [-18, 4]]).blocked).toBe(true);
  });

  it('from the stalls, by the stair, to each gallery', () => {
    const hall: [number, number][] = [[-12, 3.1], [-12, -2.8], [-13.9, -2.8], [-13.9, -4.5]];
    const G = [3.4, 6.3, 9.2];
    for (let k = 1; k <= 3; k++) {
      const r = walk([...hall, ...up(k), [-13.9, -4.5], [-13.9, -2.9], [-10, -2.9], [-10, -1.8]]);
      expect(r.blocked).toBe(false);
      expect(r.feet).toBeCloseTo(G[k - 1]);   // the front row
      // the parapet holds
      const over = walk([[-10, -1.8], [-10, 1.0]], G[k - 1]);
      expect(over.blocked).toBe(true);
      expect(over.z).toBeLessThan(-1.3);
    }
  });

  it('one walks under the galleries, and the top landing has a guard over the last flight', () => {
    expect(walk([[-12, 3.1], [-12, -2.8], [3, -2.8]])).toMatchObject({ blocked: false, feet: 0.25 });
    const top = walk([[-12, 3.1], [-12, -2.8], [-13.9, -2.8], [-13.9, -4.5], ...up(3), [-14.0, -8.3], [-17, -8.3]]);
    expect(top.blocked).toBe(true);
    expect(top.feet).toBeCloseTo(9.2);
  });

  it('the stage by its steps, and not from the stalls over the apron', () => {
    expect(walk([[2, 0], [3.2, -0.1], [5.0, -0.1], [8, 3]])).toMatchObject({ blocked: false, feet: 1.25 });
    expect(walk([[2, 3], [5, 3]]).blocked).toBe(true);
  });
});
