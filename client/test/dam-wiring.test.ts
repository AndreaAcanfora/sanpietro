import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('dam decks wiring', () => {
  it('main wires the dam decks in (port tops, ramps, drive ground, heli landing)', () => {
    // #271 merged the deck logic but not this wiring, so the drawn tops stayed
    // drawings: feet sank and the dam blocked walkers and cars (PR #269)
    const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    expect(main).toContain('walls.decks = terrain.decks');
    expect(main).toContain("terrain.decks.set('diga-rampe', damRamps())");
    expect(main).toContain('fleet.ground = (x, z, y) => terrain.driveAt(x, z, y)');
    expect(main).toContain('world: { ground: (x, z, y) => terrain.driveAt(x, z, y)');
    expect(main).toContain('heightAt: (x, z) => terrain.topAt(x, z)');
    expect(main).toContain('top: 2.45');
  });
});
