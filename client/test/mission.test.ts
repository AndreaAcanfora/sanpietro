import { describe, expect, it } from 'vitest';
import { formatTime, missedCheckpoint, RACES, RACE_CHECKPOINTS, RACE_FINISH, RACE_ROUTE, RACE_START, respawnAt } from '../src/mission';

describe("Paolino's race: statue to La Caletta", () => {
  it('runs from the statue through every checkpoint to La Caletta, in order', () => {
    expect(RACE_START.name).toContain('Statua');
    expect(RACE_FINISH.name).toBe('La Caletta');
    expect(RACE_ROUTE).toEqual([...RACE_CHECKPOINTS, RACE_FINISH]);
    expect(RACE_CHECKPOINTS.length).toBeGreaterThanOrEqual(18);
    // each leg is a drivable stretch, none a teleport across the island
    let prev = RACE_START;
    for (const cp of RACE_ROUTE) {
      const leg = Math.hypot(cp.x - prev.x, cp.z - prev.z);
      expect(leg).toBeGreaterThan(50);    // checkpoints not bunched (the route keeps being tuned: legs of 93 m)
      expect(leg).toBeLessThan(900);
      prev = cp;
    }
  });
  it('formats race times', () => {
    expect(formatTime(0)).toBe('0:00.0');
    expect(formatTime(65.25)).toBe('1:05.3');
    expect(formatTime(600)).toBe('10:00.0');
  });
});

describe("Paolino's races: Giunco, Guidi, La Caletta, Faro, La Punta", () => {
  it('offers five races from the statue, each a drivable route', () => {
    expect(RACES.map((r) => r.id)).toEqual(['giunco', 'guidi', 'caletta', 'faro', 'punta']);
    for (const race of RACES) {
      expect(race.route.length).toBeGreaterThanOrEqual(8);
      let prev = RACE_START;
      for (const cp of race.route) {
        const leg = Math.hypot(cp.x - prev.x, cp.z - prev.z);
        expect(leg).toBeGreaterThan(50);
        expect(leg).toBeLessThan(900);
        prev = cp;
      }
    }
    expect(RACES.find((r) => r.id === 'faro')!.route.at(-1)!.name).toContain('Faro');
    expect(RACES.find((r) => r.id === 'punta')!.route.at(-1)!.name).toBe('La Punta');
  });
  it('La Punta stays on the main road, off the walled service road', () => {
    const punta = RACES.find((r) => r.id === 'punta')!;
    // the old service-road checkpoint and the walls across it at (3123,-2151): no checkpoint
    // may send the navigator back down there
    for (const cp of punta.route) {
      expect(Math.hypot(cp.x - 2992.1, cp.z + 2260.1)).toBeGreaterThan(150);
      expect(Math.hypot(cp.x - 3123, cp.z + 2151)).toBeGreaterThan(60);
    }
    // instead it follows the Strada Provinciale la Punta east of the service road
    expect(punta.route.some((cp) => Math.hypot(cp.x - 3202.5, cp.z + 2250.4) < 1)).toBe(true);
    expect(punta.km).toBe('5,4 km');
  });
});

describe('back on the route', () => {
  it('R puts the car on the last checkpoint passed, facing the next', () => {
    const route = RACE_ROUTE;
    const first = respawnAt(route, 0);
    expect([first.x, first.z]).toEqual([RACE_START.x, RACE_START.z]);
    const p = respawnAt(route, 3);
    expect([p.x, p.z]).toEqual([route[2].x, route[2].z]);
    // facing the next: forward (-sin yaw, -cos yaw) points at checkpoint 3
    const dx = route[3].x - p.x, dz = route[3].z - p.z, l = Math.hypot(dx, dz);
    expect(-Math.sin(p.yaw)).toBeCloseTo(dx / l, 9);
    expect(-Math.cos(p.yaw)).toBeCloseTo(dz / l, 9);
  });

  it('tells a missed checkpoint from one not reached yet', () => {
    const route = [{ x: 0, z: 0 }, { x: 0, z: -300 }, { x: 0, z: -600 }];
    expect(missedCheckpoint({ x: 0, z: 100 }, route, 0)).toBe(false);       // on the way to it
    expect(missedCheckpoint({ x: 40, z: -20 }, route, 0)).toBe(false);      // just beside it
    expect(missedCheckpoint({ x: 60, z: -200 }, route, 0)).toBe(true);      // well past it, nearer the next
    expect(missedCheckpoint({ x: 0, z: -500 }, route, 2)).toBe(false);      // the last one: nothing after
  });
});
