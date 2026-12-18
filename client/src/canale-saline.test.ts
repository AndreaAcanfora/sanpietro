import { describe, expect, it } from 'vitest';
import { CANAL, CANAL_FRAMES, canalBasins, canalColliders, canalDecks, canalPlanes, canalPoint, fenceGap, mouthBasin, mouthWedge } from './canale-saline';
import { Colliders } from './colliders';
import { Decks } from './decks';
import { waterTints } from './water';

describe('salt-pan channel cross-section', () => {
  it('water 1 m below the road, bed 1.5 m under the surface', () => {
    expect(CANAL.quayY - CANAL.waterY).toBe(1);
    expect(CANAL.waterY - CANAL.bedY).toBe(1.5);
  });

  it("the owner's order: asphalt, sidewalk, canal, wooden fence, cycle path", () => {
    // town side: sidewalk against the channel, then the asphalt road
    expect(CANAL.sidewalk[0]).toBe(CANAL.halfWidth);
    expect(CANAL.road[0]).toBe(CANAL.sidewalk[1]);
    // far bank: gravel bank, wooden fence, then the cycle path beyond it
    expect(CANAL.bank[1]).toBe(-CANAL.halfWidth);
    expect(CANAL.fenceSalt).toBeLessThan(CANAL.bank[0]);
    expect(CANAL.cycle[1]).toBeLessThan(CANAL.fenceSalt);
    expect(CANAL.verge[1]).toBe(CANAL.cycle[0]);
    // widths: sidewalk 3 m, road 8 m, bank 2 m, cycle path 2.7 m
    expect(CANAL.sidewalk[1] - CANAL.sidewalk[0]).toBe(3);
    expect(CANAL.road[1] - CANAL.road[0]).toBe(8);
    expect(CANAL.bank[1] - CANAL.bank[0]).toBe(2);
    expect(CANAL.cycle[1] - CANAL.cycle[0]).toBeCloseTo(2.7);
  });

  it('the town side faces away from the salt pans along the whole line', () => {
    // a point 14 m towards the town is never inside the pink salt-pan tint
    for (const f of CANAL_FRAMES) {
      const [x, z] = canalPoint(f, 14);
      expect(waterTints(x, z)[1]).toBe(0);
    }
  });

  it('channel water is the murky harbour green, not salt pink', () => {
    for (const f of CANAL_FRAMES.filter((_, i) => i % 12 === 0)) {
      const [harbour, salt] = waterTints(f.x, f.z);
      expect(harbour).toBe(1);
      expect(salt).toBe(0);
    }
  });

  it('decks: road/sidewalk at quay height, bank/cycle/verge lower, nothing over the water', () => {
    const decks = new Decks();
    decks.set('canal', canalDecks());
    const f = CANAL_FRAMES[40];
    for (const off of [6.5, 12]) {
      const [x, z] = canalPoint(f, off);
      expect(decks.floorAt(x, z, CANAL.quayY)).toBeCloseTo(CANAL.quayY);
    }
    for (const off of [-6, -8.85, -11.5]) {   // gravel bank, cycle path, verge
      const [bx, bz] = canalPoint(f, off);
      expect(decks.floorAt(bx, bz, CANAL.bankY)).toBeCloseTo(CANAL.bankY);
    }
    expect(decks.floorAt(f.x, f.z, 0)).toBe(-Infinity);
    // and at every frame, not only where the long ring happened to wind the right way
    for (const fr of CANAL_FRAMES.slice(1, -1)) {
      const [x, z] = canalPoint(fr, 6);
      expect(decks.floorAt(x, z, CANAL.quayY)).toBeCloseTo(CANAL.quayY);
    }
  });

  it('basin ring covers the channel and a little under both decks', () => {
    expect(canalBasins().length).toBe(CANAL_FRAMES.length);   // per-segment quads + the mouth ring
    // the carve must end well before the fence, or its slope traps a swimmer
    // between the far wall and the fence, below the bank deck
    expect(CANAL.basinHalf).toBeLessThan(-CANAL.fenceSalt - 1.5);
    // ground planes at deck height on both banks, so a swimmer climbs out
    const planes = canalPlanes();
    expect(planes.some((pl) => pl.ya === CANAL.quayY)).toBe(true);
    expect(planes.some((pl) => pl.ya === CANAL.bankY)).toBe(true);
  });
});

describe('salt-pan channel edge collisions', () => {
  const colliders = new Colliders();
  colliders.set('canal', canalColliders());
  const f = CANAL_FRAMES[40];
  // a point on the quay sidewalk, 0.4 m from the edge, and one just over the water
  const onQuay = canalPoint(f, CANAL.halfWidth + 0.4);
  const overWater = canalPoint(f, CANAL.halfWidth - 0.4);

  it('a walker on the quay is stopped at the edge, not slid into the channel', () => {
    // stepped like the player (10 cm at a time) from the quay towards the water
    let [x, z] = onQuay;
    for (let i = 0; i < 20; i++) {
      const px = x, pz = z;
      x += (overWater[0] - onQuay[0]) / 20; z += (overWater[1] - onQuay[1]) / 20;
      [x, z] = colliders.resolve(x, z, CANAL.quayY, 0.3, px, pz);
    }
    expect(Math.hypot(x - f.x, z - f.z)).toBeGreaterThan(CANAL.halfWidth);
  });

  it('a car on the road is stopped at the edge too', () => {
    const road = canalPoint(f, 12);
    const push = colliders.push(overWater[0], overWater[1], CANAL.quayY + 0.35, 0.9);
    expect(push).not.toBeNull();
    expect(Math.hypot(road[0] - f.x, road[1] - f.z)).toBeGreaterThan(CANAL.halfWidth);
  });

  it('a swimmer passes under the edge wall and can climb out (deck 1 m over the water)', () => {
    // swimming feet about 1.45 m under the surface: below the wall bottom, no push
    const [x, z] = colliders.resolve(overWater[0], overWater[1], -1.45, 0.3, f.x, f.z);
    expect([x, z]).toEqual(overWater);
    expect(CANAL.quayY - CANAL.waterY).toBeLessThanOrEqual(1.6);   // player CLIMB
  });

  it('the wooden fence is continuous: no gate, no crossings every ~160 m', () => {
    // only the harbour mouth under the bridge, where the graded slope from
    // the road meets the cycle path; the old gate segment is fenced again
    const gaps = CANAL_FRAMES.map((_, i) => i).filter((i) => i > 0 && fenceGap(i));
    expect(gaps).toEqual([1, 2, 3]);
    for (const i of [8, 20, 40, 60, 100]) {
      const a = canalPoint(CANAL_FRAMES[i - 1], CANAL.fenceSalt), b = canalPoint(CANAL_FRAMES[i], CANAL.fenceSalt);
      const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      expect(colliders.push(mid[0] + 0.15, mid[1], CANAL.bankY, 0.3)).not.toBeNull();
    }
  });

  it('the mouth under the bridge is carved water, wedge flush at quay height', () => {
    // the basin ring covers the bend and runs out under the span
    const ring = mouthBasin();
    expect(canalBasins()).toContainEqual(ring);
    expect(ring.length).toBeGreaterThan(8);
    // town-side wedge inside the bend: deck and plane at quay height, no mound notch
    const decks2 = new Decks();
    decks2.set('canal', canalDecks());
    const wedge = mouthWedge(CANAL.sidewalk[0], CANAL.road[1]);
    const cx = wedge.reduce((a, p) => a + p[0], 0) / wedge.length;
    const cz = wedge.reduce((a, p) => a + p[1], 0) / wedge.length;
    expect(decks2.floorAt(cx, cz, CANAL.quayY)).toBeCloseTo(CANAL.quayY);
    expect(canalPlanes().some((pl) => pl.ring.length === wedge.length && pl.ya === CANAL.quayY)).toBe(true);
  });

  it('the wooden fence cannot be walked through', () => {
    const inside = canalPoint(f, CANAL.fenceSalt + 0.4);    // on the gravel bank
    const outside = canalPoint(f, CANAL.fenceSalt - 0.4);   // on the cycle path
    let [x, z] = inside;
    for (let i = 0; i < 20; i++) {
      const px = x, pz = z;
      x += (outside[0] - inside[0]) / 20; z += (outside[1] - inside[1]) / 20;
      [x, z] = colliders.resolve(x, z, CANAL.bankY, 0.3, px, pz);
    }
    // stopped on the bank side of the fence: the cycle path is not reached here
    expect(Math.hypot(x - f.x, z - f.z)).toBeLessThan(-CANAL.fenceSalt);
  });
});
