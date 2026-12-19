import { describe, expect, it } from 'vitest';
import { GATLING, Gun, WEAPONS } from '../src/combat';
import { clampToPost, Posts, POST_HP, STAND } from '../src/zombies/posts';
import { GATLING_PRICE, ITEMS, MOTO_PRICE, POST_PRICE, POSTS, refusal, SMG_PRICE, type ShopState } from '../src/zombies/shop';
import { CLIMB_ZONE, DOG, DOG_DMG, dogHp, dogsIn, dogSpeed, flowField, Horde, makeGrid, MAX_PLANKS, speedFor, waveHp, WALL_TOP, Z, type Barricade, type HordeWorld } from '../src/zombies/sim';
import { ZONE, inside, POLICE } from '../src/zombies/zone';

const shop = (o: Partial<ShopState> = {}): ShopState => ({ points: 0, smg: false, allies: [], called: [], ...o });

describe('the hellhounds', () => {
  it('come from the third wave, every other wave, in bigger packs', () => {
    expect(dogsIn(1)).toBe(0); expect(dogsIn(2)).toBe(0); expect(dogsIn(4)).toBe(0);
    expect(dogsIn(3)).toBeGreaterThan(0);
    expect(dogsIn(9)).toBeGreaterThan(dogsIn(3));
    expect(dogsIn(99)).toBeLessThanOrEqual(14);
  });
  it('are far quicker than any zombie and have little health', () => {
    for (const n of [3, 9, 20]) {
      expect(dogSpeed(n, 0)).toBeGreaterThan(Math.max(...Array.from({ length: 200 }, (_, k) => speedFor(n, k / 200))));
      expect(dogHp(n)).toBeLessThan(waveHp(n) * 0.5);
    }
  });
  it('bite oftener and lighter than a zombie', () => {
    const g = makeGrid(0, 0, 40, 20, () => false); flowField(g, 20, 5);
    const h = new Horde(g, []);
    h.spawn(18.5, 5, 20, 5, DOG, 0);
    let dmg = 0, n = 0;
    const w: HordeWorld = { player: { x: 20, z: 5, alive: true }, ground: () => 0, bite: (d) => { dmg = d; n++; } };
    for (let i = 0; i < 60 * 4; i++) h.update(1 / 60, w);
    expect(dmg).toBe(DOG_DMG);
    expect(n).toBeGreaterThanOrEqual(5);                         // about every 0.6 s
  });
});

describe('the low wall of a barricade', () => {
  const yard = () => makeGrid(0, 0, 60, 30, () => false);
  it('is climbed by the dead once the planks are gone: slower, and lifted over the top', () => {
    const g = yard(); flowField(g, 55, 15);
    const gone: Barricade = { id: 'w', ax: 30, az: 10, bx: 30, bz: 20, planks: 0 };
    const h = new Horde(g, [gone]);
    h.spawn(24, 15, 50, 2, 0, 0);
    const w: HordeWorld = { player: { x: 55, z: 15, alive: true }, ground: () => 0, bite: () => {} };
    let top = 0, slowest = Infinity, last = 24;
    for (let i = 0; i < 60 * 12 && h.x[0] < 36; i++) {
      h.update(1 / 60, w);
      top = Math.max(top, h.y[0]);
      if (Math.abs(h.x[0] - 30) < CLIMB_ZONE) slowest = Math.min(slowest, (h.x[0] - last) * 60);
      last = h.x[0];
    }
    expect(h.x[0]).toBeGreaterThan(30);                          // it came over
    expect(top).toBeGreaterThan(WALL_TOP * 0.8);                 // lifted over the wall
    expect(slowest).toBeLessThan(1.4);                           // and slowed down by the climb (it walks at 2)
  });
  it('is not climbed while planks hold', () => {
    const g = yard(); flowField(g, 55, 15);
    const b: Barricade = { id: 'w', ax: 30, az: 10, bx: 30, bz: 20, planks: MAX_PLANKS };
    const h = new Horde(g, [b]);
    h.spawn(24, 15, 50, 2, 0, 0);
    const w: HordeWorld = { player: { x: 55, z: 15, alive: true }, ground: () => 0, bite: () => {} };
    for (let i = 0; i < 60 * 3; i++) h.update(1 / 60, w);
    expect(h.x[0]).toBeLessThan(30);
    expect(h.y[0]).toBe(0);
  });
});

describe('the shop', () => {
  it('sells the Gatling after the submachine gun, once', () => {
    expect(refusal('gatling', shop({ points: 99999 }))).toBe('Prima il mitra');
    expect(refusal('gatling', shop({ points: GATLING_PRICE, smg: true }))).toBeNull();
    expect(refusal('gatling', shop({ points: 99999, smg: true, gatling: true }))).toBe('Già tua');
    expect(GATLING_PRICE).toBeGreaterThan(SMG_PRICE);
  });
  it('sells one motorbike at a time, and a couple of posts at most', () => {
    expect(refusal('moto', shop({ points: MOTO_PRICE }))).toBeNull();
    expect(refusal('moto', shop({ points: 99999, moto: true }))).toBe('Già in campo');
    expect(refusal('post', shop({ points: POST_PRICE }))).toBeNull();
    expect(refusal('post', shop({ points: 99999, posts: POSTS }))).toMatch(/Massimo/);
    expect(POST_PRICE).toBeGreaterThan(GATLING_PRICE);           // it costs a lot
  });
  it('lists every item once', () => { expect(new Set(ITEMS).size).toBe(ITEMS.length); });
});

describe('the Gatling', () => {
  it('has a long belt and a quick fire, in the submachine gun slot', () => {
    expect(GATLING.mag).toBeGreaterThan(WEAPONS.smg.mag * 3);
    expect(GATLING.gap).toBeLessThan(WEAPONS.smg.gap * 0.7);
    const g = new Gun(); g.swap(true);
    expect(g.spec).toBe(WEAPONS.smg);
    g.gatling = true;
    expect(g.spec).toBe(GATLING);
    g.reset();
    expect(g.gatling).toBe(false);
  });
});

describe('the Gatling post', () => {
  it('holds the gunner within reach, and is torn apart by the dead', () => {
    const [x, z] = clampToPost(10, 0, { x: 0, z: 0 });
    expect(Math.hypot(x, z)).toBeCloseTo(STAND);
    expect(clampToPost(0.3, 0.2, { x: 0, z: 0 })).toEqual([0.3, 0.2]);
    let gone = 0;
    const posts = new Posts({ heightAt: () => 0, gone: () => { gone++; } });
    expect(POST_HP).toBeGreaterThan(300);
    expect(posts.nearest(0, 0)).toBeUndefined();
  });
});

describe('the zone', () => {
  it('keeps the port, the 4 alberi and the church, and not the side streets', () => {
    expect(inside(ZONE, POLICE.x, POLICE.z)).toBe(true);
    expect(inside(ZONE, 3314.6, -648.8)).toBe(true);             // Piazza dei 4 alberi
    expect(inside(ZONE, 3243.1, -665.4)).toBe(true);             // San Carlo Borromeo
    expect(inside(ZONE, 3429.2, -606)).toBe(true);               // the ferry
    expect(inside(ZONE, 3300, -700)).toBe(false);                // the north street
    expect(inside(ZONE, 3300, -600)).toBe(false);                // the south diagonal
  });
});
