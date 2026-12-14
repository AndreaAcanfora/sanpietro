import { describe, expect, it } from 'vitest';
import {
  BOARD_LENGTH, BOARD_WIDTH, DECK_Y, GUIDI, SEA_DIR, SUP_YAW,
  makeSupBoard, paddlePose, stepSup, strokeSup, supStart,
} from './sup';

const deep = () => -4;
const flatSea = () => 0;

describe('SUP at Spiaggia Guidi', () => {
  it('launches nose-first out to sea from the Guidi shore', () => {
    const s = supStart(GUIDI.x, GUIDI.z);
    // forward (-sin yaw, -cos yaw) is the sea direction, south-east
    expect(-Math.sin(s.yaw)).toBeCloseTo(SEA_DIR.x / Math.hypot(SEA_DIR.x, SEA_DIR.z), 2);
    expect(-Math.cos(s.yaw)).toBeCloseTo(SEA_DIR.z / Math.hypot(SEA_DIR.x, SEA_DIR.z), 2);
    expect(s.yaw).toBe(SUP_YAW);
    expect(s.speed).toBe(0);
  });

  it('moves only on stroke presses: one press, one impulse, sides alternate', () => {
    const s = supStart(0, 0, 0);
    // no press: stepping never creates speed on its own
    let coast = stepSup(s, 0.5, 0, deep, flatSea);
    expect(coast.speed).toBe(0);
    expect(coast.strokes).toBe(0);
    // first press: impulse, paddle to the left for the next stroke
    expect(strokeSup(s)).toBe(true);
    expect(s.strokes).toBe(1);
    expect(s.speed).toBeGreaterThan(0.9);
    expect(s.side).toBe(-1);
    // a second press mid-stroke is not queued into an automatic stroke
    expect(strokeSup(s)).toBe(false);
    expect(s.strokes).toBe(1);
    // it coasts and drag slows it; after the stroke, the next press works
    let t = { ...s };
    for (let i = 0; i < 20; i++) t = stepSup(t, 0.1, 0, deep, flatSea);
    expect(t.z).toBeLessThan(-1);                    // travelled forward (nose -z at yaw 0)
    expect(t.speed).toBeLessThan(s.speed);
    expect(t.phase).toBe(1);
    expect(strokeSup(t)).toBe(true);
    expect(t.side).toBe(1);                          // sides keep alternating
    expect(t.strokes).toBe(2);
  });

  it('turns left and right with the turn control', () => {
    let left = { ...supStart(0, 0, 0), speed: 1.5 };
    let right = { ...supStart(0, 0, 0), speed: 1.5 };
    for (let i = 0; i < 10; i++) {
      left = stepSup(left, 0.1, 1, deep, flatSea);
      right = stepSup(right, 0.1, -1, deep, flatSea);
    }
    expect(left.yaw).toBeGreaterThan(0.5);
    expect(right.yaw).toBeLessThan(-0.5);
  });

  it('stops on sand/rocks instead of crossing the shore', () => {
    // sea floor rising to the surface 6 m ahead (towards -z)
    const shore = (_x: number, z: number) => (z < -5 ? 0.4 : -2);
    let s = { ...supStart(0, 0, 0), speed: 2.5 };
    for (let i = 0; i < 80; i++) s = stepSup(s, 0.1, 0, shore, flatSea);
    expect(s.grounded).toBe(true);
    expect(s.speed).toBe(0);
    expect(s.z).toBeGreaterThan(-5 - BOARD_LENGTH / 2);
  });

  it('paddle blade pulls through the water on the stroke side, hands on the shaft', () => {
    for (const side of [1, -1] as const) {
      const plant = paddlePose(side, 0.08);
      const pull = paddlePose(side, 0.55);
      const exit = paddlePose(side, 0.95);
      expect(Math.sign(plant.blade.x)).toBe(side);
      expect(plant.blade.z).toBeLessThan(-0.4);      // planted ahead of the feet
      expect(plant.inWater).toBe(true);
      expect(pull.blade.z).toBeGreaterThan(plant.blade.z);   // pulled backwards
      expect(exit.blade.y).toBeGreaterThan(pull.blade.y);    // lifted out
      // both grips lie on the shaft line, top grip above deck at chest height
      for (const pose of [plant, pull, exit]) {
        const along = pose.lower.clone().sub(pose.blade).normalize();
        expect(along.dot(pose.shaft)).toBeCloseTo(1, 5);
        expect(pose.top.y).toBeGreaterThan(DECK_Y + 1.1);
        expect(pose.top.y).toBeLessThan(DECK_Y + 1.6);
        expect(Math.abs(pose.lower.x)).toBeLessThan(BOARD_WIDTH);
      }
    }
  });

  it('board model: hull, deck pad, fin, leash and a paddle with blade and grip', () => {
    const { group, paddle } = makeSupBoard(0xffcf3f, 0x0e6e8c);
    const names: string[] = [];
    group.traverse((o) => names.push(o.name));
    expect(names).toContain('sup-hull');
    expect(names).toContain('sup-deck-pad');
    expect(names).toContain('sup-fin');
    expect(names).toContain('sup-leash');
    expect(names).toContain('paddle-shaft');
    expect(names).toContain('paddle-blade');
    expect(names).toContain('paddle-grip');
    expect(paddle.parent).toBe(group);
    expect(BOARD_LENGTH).toBeGreaterThan(3);
    expect(DECK_Y).toBeGreaterThan(0.1);
  });
});
