import { describe, expect, it } from 'vitest';
import { speedFor, crosses, flowField, Horde, INF, makeGrid, MAX_PLANKS, runnerShare, waveHp, waveSize, wayFrom, Z, type Barricade, type HordeWorld } from '../src/zombies/sim';

// a 40 x 20 m yard with a wall down the middle at x = 20, open only between z = 14 and 17
const wall = (x: number, z: number) => x > 19.5 && x < 21 && !(z > 14 && z < 17);
const yard = () => makeGrid(0, 0, 40, 20, wall);

describe('the way to the player', () => {
  it('goes round the wall through the gap, never through it', () => {
    const g = yard();
    flowField(g, 35, 5);
    const d = (x: number, z: number) => g.dist[Math.floor(z) * g.w + Math.floor(x)];
    expect(d(35, 5)).toBe(0);
    expect(d(5, 5)).toBeGreaterThan(340);                    // the long way round through the gap (30 m straight)
    expect(d(5, 5)).toBeLessThan(INF);
    // walking down the field from the far side arrives
    let x = 5, z = 5;
    const out: [number, number] = [0, 0];
    for (let i = 0; i < 2000 && Math.hypot(x - 35, z - 5) > 1; i++) {
      wayFrom(g, x, z, out);
      x += out[0] * 0.2; z += out[1] * 0.2;
      expect(wall(x, z)).toBe(false);
    }
    expect(Math.hypot(x - 35, z - 5)).toBeLessThan(1.5);
  });
});

describe('the waves', () => {
  it('grow, get tougher and faster', () => {
    expect(waveSize(1)).toBeLessThan(15);
    expect(waveSize(10)).toBeGreaterThan(80);
    expect(waveHp(1)).toBeLessThanOrEqual(50);                  // two pistol body shots
    expect(waveHp(10)).toBeGreaterThan(waveHp(5) * 1.5);
    expect(runnerShare(2)).toBe(0);
    expect(runnerShare(12)).toBeGreaterThan(0.5);
  });

  it('mix slow and fast zombies, faster as the waves go on', () => {
    const speeds = (n: number) => Array.from({ length: 1000 }, (_, k) => speedFor(n, (k + 0.5) / 1000));
    const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    const w1 = speeds(1), w6 = speeds(6), w15 = speeds(15);
    expect(Math.max(...w1)).toBeLessThan(3);                    // no sprinters in the first wave
    expect(w1.filter((v) => v > 1.8).length).toBeGreaterThan(100);   // but joggers from the very first
    expect(w1.filter((v) => v < 0.95).length).toBeGreaterThan(80);   // a few still drag their feet
    expect(Math.max(...speeds(3))).toBeGreaterThan(3);          // sprinters from the third wave
    expect(w6.some((v) => v > 3)).toBe(true);
    expect(w15.filter((v) => v > 1.6).length).toBeGreaterThan(550);
    expect(w15.some((v) => v < 0.8)).toBe(true);                // and still a few slow ones
    expect(mean(w15)).toBeGreaterThan(mean(w6));
    expect(mean(w6)).toBeGreaterThan(mean(w1));
  });
});

function world(px: number, pz: number): HordeWorld & { bites: number } {
  const w = { player: { x: px, z: pz, alive: true }, ground: () => 0, bites: 0, bite(d: number) { w.bites += d; } };
  return w;
}

describe('the horde', () => {
  it('walks to the player and bites', () => {
    const g = yard(); flowField(g, 35, 5);
    const h = new Horde(g, []);
    h.spawn(5, 5, 50, 1.5, 0, 0);
    const w = world(35, 5);
    for (let i = 0; i < 60 * 60 && !w.bites; i++) h.update(1 / 60, w);
    expect(w.bites).toBeGreaterThan(0);
    expect(h.state[0]).toBe(Z.Bite);
  });

  it('stops at a barricade, tears its planks off, then comes through', () => {
    const g = yard(); flowField(g, 35, 15);
    const b: Barricade = { id: 'gap', ax: 20, az: 14, bx: 20, bz: 17, planks: MAX_PLANKS };
    expect(crosses(b, 19, 15.5, 21, 15.5)).toBe(true);
    expect(crosses(b, 19, 5, 21, 5)).toBe(false);
    const h = new Horde(g, [b]);
    h.spawn(5, 15, 50, 2, 0, 0);
    const w = world(35, 15);
    let tore = false;
    for (let i = 0; i < 60 * 60 && !w.bites; i++) { h.update(1 / 60, w); if (h.state[0] === Z.Tear) { tore = true; expect(h.x[0]).toBeLessThan(20.1); } }
    expect(tore).toBe(true);
    expect(b.planks).toBe(0);
    expect(w.bites).toBeGreaterThan(0);
  });

  it('falls when shot enough, and its body goes', () => {
    const g = yard(); flowField(g, 35, 5);
    const h = new Horde(g, []);
    const i = h.spawn(5, 5, 50, 1, 0, 0);
    expect(h.hurt(i, 25)).toBe(false);
    expect(h.hurt(i, 25)).toBe(true);
    expect(h.alive).toBe(0);
    for (let k = 0; k < 60 * 6; k++) h.update(1 / 60, world(35, 5));
    expect(h.state[i]).toBe(Z.Free);
  });

  it('a hundred and fifty keep apart and the frame stays cheap', () => {
    const g = makeGrid(0, 0, 120, 120, () => false); flowField(g, 60, 60);
    const h = new Horde(g, []);
    for (let k = 0; k < 150; k++) h.spawn(10 + (k % 15) * 6, 10 + Math.floor(k / 15) * 2, 100, 1.2, k % 2, 0);
    const w = world(60, 60);
    w.player.alive = false;
    const t0 = performance.now();
    for (let f = 0; f < 600; f++) { h.update(1 / 60, w); if (f % 20 === 0) flowField(g, 60, 60); }
    const ms = (performance.now() - t0) / 600;
    expect(ms).toBeLessThan(3);                                  // per frame, the whole horde and its field
    let close = 0;
    for (let a = 0; a < 150; a++) for (let b = a + 1; b < 150; b++) if (Math.hypot(h.x[a] - h.x[b], h.z[a] - h.z[b]) < 0.3) close++;
    expect(close).toBeLessThan(15);
  });
});
