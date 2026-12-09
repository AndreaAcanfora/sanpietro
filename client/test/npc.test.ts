import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../src/characters';
import { Ferry, QUAY_TOP } from '../src/ferry';
import { HL, RAMP } from '../src/ferry/ship';
import { NPCS, PAOLINO, npcSpot } from '../src/npc';

describe('Paolino, the NPC in front of the ferry', () => {
  it('is Paolino, with an existing character model', () => {
    expect(PAOLINO.id).toBe('paolino');
    expect(PAOLINO.name).toBe('Paolino');
    expect(CHARACTERS.some((c) => c.id === PAOLINO.character)).toBe(true);
    expect(NPCS).toContain(PAOLINO);
  });

  it('stands on the quay in front of the ferry, beside the ramp and clear of its path', () => {
    const ferry = new Ferry(false);
    const s = npcSpot(PAOLINO, ferry);
    const [sx, sz] = ferry.toShip(s.x, s.z);
    // beyond the bow ramp's tip, on the quay top
    expect(sz).toBeGreaterThan(HL + RAMP.len);
    expect(s.y).toBe(QUAY_TOP);
    // beside the ramp: clear of the path of the cars and people coming down it
    expect(Math.abs(sx)).toBeGreaterThan(RAMP.half + 1);
    // not on the ship or its ramp
    expect(ferry.covers(s.x, s.z)).toBe(false);
    // in front of the ferry, near the quay place the game itself uses for the ferry
    const [qx, , qz] = ferry.spot('quay');
    expect(Math.hypot(s.x - qx, s.z - qz)).toBeLessThan(15);
  });

  it('faces the ramp, towards the people getting off', () => {
    const ferry = new Ferry(false);
    const s = npcSpot(PAOLINO, ferry);
    const [rx, rz] = ferry.toWorld(0, HL + RAMP.len - 1);   // the middle of the ramp, near its tip
    const fwd = [-Math.sin(s.heading), -Math.cos(s.heading)];
    const to = [rx - s.x, rz - s.z];
    const dot = (fwd[0] * to[0] + fwd[1] * to[1]) / Math.hypot(...to);
    expect(dot).toBeGreaterThan(0.9);
  });
});
