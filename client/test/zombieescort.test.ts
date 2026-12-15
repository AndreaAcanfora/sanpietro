import { describe, expect, it } from 'vitest';
import { escortAfter, escortHorde, escortReward, Girl, GIRL_HP, openNear, SAFE } from '../src/zombies/escort';
import { flowField, makeGrid } from '../src/zombies/sim';

// a 60 x 30 m yard with a wall across at x = 30, open only between z = 22 and 26; the "ferry" on the far side
const wall = (x: number, z: number) => x > 29.5 && x < 31 && !(z > 22 && z < 26);
const yard = () => makeGrid(0, 0, 60, 30, wall);

describe('the escort', () => {
  it('comes every fifth wave, and pays more each time', () => {
    expect([1, 4, 5, 6, 10, 15].map(escortAfter)).toEqual([false, false, true, false, true, true]);
    expect(escortReward(2)).toBeGreaterThan(escortReward(1));
    expect(escortHorde(3)).toBeGreaterThan(escortHorde(1));
  });

  it('waits until you come, follows you round the wall, and is saved at the ferry', () => {
    const g = yard();
    const girl = new Girl(5, 5, { x: 55, z: 5 });
    let px = 20, pz = 5;
    flowField(g, px, pz);
    for (let i = 0; i < 120; i++) girl.update(1 / 30, g, px, pz);
    expect(girl.state).toBe('wait');
    expect(girl.x).toBe(5);
    // you come to her, then walk to the ferry through the gap; she keeps up and never walks through the wall
    const path: [number, number][] = [[6, 6], [25, 24], [35, 24], [55, 6]];
    for (const [tx, tz] of path) {
      for (let i = 0; i < 30 * 40; i++) {
        const d = Math.hypot(tx - px, tz - pz);
        if (d > 0.1) { px += ((tx - px) / d) * Math.min(d, 3 / 30); pz += ((tz - pz) / d) * Math.min(d, 3 / 30); }
        if (i % 10 === 0) flowField(g, px, pz);
        girl.update(1 / 30, g, px, pz);
        expect(wall(girl.x, girl.z)).toBe(false);
        if (d <= 0.1 && Math.hypot(px - girl.x, pz - girl.z) < 3) break;
      }
    }
    expect(girl.state).toBe('saved');
    expect(girl.toGo).toBeLessThan(SAFE);
  });

  it('is lost when bitten enough', () => {
    const girl = new Girl(5, 5, { x: 55, z: 5 });
    girl.bite(GIRL_HP - 1);
    expect(girl.alive).toBe(true);
    girl.bite(5);
    expect(girl.state).toBe('lost');
    expect(girl.alive).toBe(false);
  });

  it('waits on open ground near the church, not inside it', () => {
    const g = makeGrid(0, 0, 40, 40, (x, z) => x > 10 && x < 20 && z > 10 && z < 20);
    flowField(g, 35, 35);
    const at = openNear(g, 15, 15)!;
    expect(at).not.toBeNull();
    const c = Math.floor(at[1]) * g.w + Math.floor(at[0]);
    expect(g.blocked[c]).toBe(0);
    expect(Math.hypot(at[0] - 15, at[1] - 15)).toBeLessThan(8);
  });
});
