import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CHARACTERS } from '../src/characters';
import { Ferry, QUAY_TOP } from '../src/ferry';
import { HL, RAMP } from '../src/ferry/ship';
import { NPCS, NPC_SEAT, npcSeatRoot, PAOLINO, npcSpot } from '../src/npc';
import type { CarSpec } from '../src/car/physics';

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

describe('the NPC companions driving (npc.ts)', () => {
  // the real specs of the rides they take (assets/cars/cars.json, published to world/cars)
  const specs = JSON.parse(readFileSync(new URL('../../assets/cars/cars.json', import.meta.url), 'utf8')) as Record<string, CarSpec>;
  const hips: [number, number, number] = [0, 0.95, 0];   // a character's hips standing (characters.ts)

  it('sits in the car seat, not on the roof: hips on the seat point, head under the roof', () => {
    const spec = specs.utilitaria;
    expect(NPC_SEAT.car).toEqual(spec.seat);              // the fallback is the real seat
    const root = npcSeatRoot('car', spec, hips);
    expect(root[1] + hips[1]).toBeCloseTo(spec.seat[1]);  // hips exactly on the seat's hip point
    expect(root[0]).toBeCloseTo(spec.seat[0]);            // driver's side, at the wheel
    expect(root[2]).toBeCloseTo(spec.seat[2]);
    expect(spec.eye[1]).toBeLessThan(spec.H);             // eyes (and head) inside the cabin
    expect(root[1]).toBeLessThan(0);                      // root below ground level, as the players' is
  });

  it('sits on the scooter saddle at the handlebar, not floating over it', () => {
    const spec = specs.scooter;
    expect(NPC_SEAT.scooter).toEqual(spec.seat);
    const root = npcSeatRoot('scooter', spec, hips);
    expect(root[1] + hips[1]).toBeCloseTo(spec.seat[1]);  // hips on the saddle
    expect(root[0]).toBeCloseTo(0);                       // centred on the scooter
    expect(root[2]).toBeCloseTo(spec.seat[2]);            // over the saddle, grips in reach ahead
    expect(spec.grips![0][2]).toBeLessThan(spec.seat[2]); // handlebar in front of the saddle
  });

  it('seats her the same before the model has loaded (fallback spec)', () => {
    expect(npcSeatRoot('car', undefined, hips)).toEqual(npcSeatRoot('car', specs.utilitaria, hips));
    expect(npcSeatRoot('scooter', undefined, hips)).toEqual(npcSeatRoot('scooter', specs.scooter, hips));
  });
});
