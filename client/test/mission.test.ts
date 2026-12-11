import { describe, expect, it } from 'vitest';
import { formatTime, RACES, RACE_CHECKPOINTS, RACE_FINISH, RACE_ROUTE, RACE_START } from '../src/mission';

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
});
