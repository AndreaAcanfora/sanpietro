import { describe, expect, it } from 'vitest';
import { Decks, STEP_UP, type Pt, type Surface } from '../src/decks';
import { Colliders, HEADROOM } from '../src/colliders';

const rect = (x0: number, x1: number, z0: number, z1: number): Pt[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

/** two decks 3 m apart with a stairwell, and a flight from the lower to the upper one */
function ship(): Decks {
  const d = new Decks();
  const s: Surface[] = [
    { ring: rect(0, 10, 0, 20), y: 1 },
    { ring: rect(0, 10, 0, 20), y: 4, holes: [rect(2, 4, 5, 10)] },
    { ring: rect(2, 4, 5, 10), a: [3, 5], b: [3, 10], ya: 1, yb: 4 },
  ];
  d.set('ship', s);
  return d;
}

describe('stacked decks', () => {
  it('a walker stands on the highest floor it can step onto, not on the one above its head', () => {
    const d = ship();
    expect(d.floorAt(8, 15, 1)).toBe(1);            // on the lower deck: the upper one is 3 m up
    expect(d.floorAt(8, 15, 4)).toBe(4);            // on the upper deck
    expect(d.floorAt(8, 15, 1 + STEP_UP)).toBe(1);
    expect(d.floorAt(30, 15, 1)).toBe(-Infinity);   // off the ship
    expect(d.topAt(8, 15)).toBe(4);
  });

  it('the stair is a ramp under the steps; the stairwell is a hole in the upper deck', () => {
    const d = ship();
    expect(d.floorAt(3, 7.5, 2.4)).toBeCloseTo(2.5, 6);
    expect(d.floorAt(3, 5, 1)).toBeCloseTo(1, 6);
    expect(d.floorAt(3, 9.99, 3.9)).toBeCloseTo(3.994, 6);
    expect(d.topAt(3, 7.5)).toBeCloseTo(2.5, 6);    // the hole: no upper deck over the stairs
  });

  it('floors stop the camera; holes and walkable gangways do not', () => {
    const d = ship();
    expect(d.ray(8, 15, 2.5, 8, 15.1, 6)).toBeCloseTo(0.429, 2);     // through the upper deck at y 4
    expect(d.ray(8, 15, 2.5, 9, 18, 3.5)).toBe(1);                    // between the decks
    expect(d.ray(2.5, 4.9, 4.5, 2.5, 4.9, 5)).toBe(1);
    const g = new Decks();
    g.set('gangway', [{ ring: rect(0, 2, 0, 10), y: 2, ceiling: false }]);
    expect(g.ray(1, 5, 1, 1, 5.1, 3)).toBe(1);
  });

  it('groups can be replaced and removed', () => {
    const d = ship();
    expect(d.count).toBe(3);
    d.set('ship', [{ ring: rect(0, 1, 0, 1), y: 2 }]);
    expect(d.count).toBe(1);
    expect(d.floorAt(8, 15, 1)).toBe(-Infinity);
    d.remove('ship');
    expect(d.count).toBe(0);
    expect(d.floorAt(0.5, 0.5, 2)).toBe(-Infinity);
  });
});

describe('obstacles with a bottom (the walls of an upper deck)', () => {
  const c = new Colliders();
  c.set('wall', [{ x0: 0, z0: -5, x1: 0, z1: 5, top: 7, bottom: 4 }]);

  it('blocks a walker on its own deck and lets one on the deck below pass under it', () => {
    expect(c.resolve(0.1, 0, 4, 0.3, -1, 0)[0]).toBeCloseTo(-0.3, 6);
    expect(c.resolve(0.1, 0, 1, 0.3, -1, 0)[0]).toBeCloseTo(0.1, 6);
    expect(c.resolve(0.1, 0, 4 - HEADROOM + 0.1, 0.3, -1, 0)[0]).toBeCloseTo(-0.3, 6);
  });

  it('stops the camera only between its bottom and its top', () => {
    expect(c.ray(-2, 0, 5, 2, 0, 5)).toBeCloseTo(0.5, 6);
    expect(c.ray(-2, 0, 2, 2, 0, 2)).toBe(1);
    expect(c.ray(-2, 0, 8, 2, 0, 8)).toBe(1);
  });
});
