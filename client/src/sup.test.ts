import { describe, expect, it } from 'vitest';
import {
  BOARD_LENGTH, BOARD_WIDTH, DECK_Y, GUIDI, SEA_DIR, SUP_DESKTOP_KEYS, SUP_HUD, SUP_YAW, supHudMode,
  canPaddle, findLaunchSpot, findShoreSpot, makeSupBoard, paddlePose, restPose,
  slotZ, stepSup, strokeBoard, strokeSup, supStart,
} from './sup';
import { SupBook, cleanSupPose } from './supsave';
import { decodePose, encodePose } from './posewire';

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

  it('a rider stroke from rest actually moves the board (phase gate not pre-zeroed)', () => {
    const s = supStart(GUIDI.x, GUIDI.z);
    expect(strokeBoard(s, 'stand')).toBe(true);
    expect(s.strokes).toBe(1);
    expect(s.speed).toBeGreaterThan(0.9);
    expect(strokeBoard(s, 'stand')).toBe(false);      // mid-stroke press refused
    s.phase = 1;
    expect(strokeBoard(s, 'sit')).toBe(true);         // seated stroke pushes too
    expect(s.strokes).toBe(2);
    s.phase = 1;
    expect(strokeBoard(s, 'lie')).toBe(false);        // lying cannot paddle
    expect(s.strokes).toBe(2);
  });

  it('resting boards follow the beach slope instead of burying the uphill half', () => {
    // Guidi-like shore: sand falls towards the sea, tilts a little sideways
    const seaU = { x: SEA_DIR.x / Math.hypot(SEA_DIR.x, SEA_DIR.z), z: SEA_DIR.z / Math.hypot(SEA_DIR.x, SEA_DIR.z) };
    const rightU = { x: Math.cos(SUP_YAW), z: -Math.sin(SUP_YAW) };
    const beach = (x: number, z: number) =>
      1.2 - 0.28 * (x * seaU.x + z * seaU.z) + 0.1 * (x * rightU.x + z * rightU.z);
    const pose = restPose(beach, 0, 0);
    expect(pose.pitch).toBeCloseTo(Math.atan(-0.28), 2);   // nose down towards the sea
    expect(pose.roll).toBeCloseTo(Math.atan(0.1), 2);
    // hull bottom (group y - 0.025, pitched/rolled) clears the sand at both ends
    for (const u of [-1.45, 1.45]) {
      const bottom = pose.y - 0.025 + Math.tan(pose.pitch) * u;
      expect(bottom).toBeGreaterThan(beach(seaU.x * u, seaU.z * u) - 0.02);
      expect(bottom).toBeLessThan(beach(seaU.x * u, seaU.z * u) + 0.06);
    }
  });

  it('resting spot is dry under the whole board, launch floats the tail too', () => {
    const seaU = { x: SEA_DIR.x / Math.hypot(SEA_DIR.x, SEA_DIR.z), z: SEA_DIR.z / Math.hypot(SEA_DIR.x, SEA_DIR.z) };
    // waterline at the base point: centre barely dry, nose in the sea
    const beach = (x: number, z: number) => 0.2 - 0.28 * ((x - GUIDI.x) * seaU.x + (z - GUIDI.z) * seaU.z);
    const home = findShoreSpot(beach, GUIDI.x, GUIDI.z);
    expect(restPose(beach, home.x, home.z).minH).toBeGreaterThan(0.04);
    const launch = findLaunchSpot(home, beach, flatSea);
    const tailDepth = -beach(launch.x - seaU.x * 1.45, launch.z - seaU.z * 1.45);
    expect(tailDepth).toBeGreaterThanOrEqual(0.22);
    expect(launch.x).toBeGreaterThan(home.x);              // seaward of the rack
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

  it('HUD layout: stroke big on the right, turn arrows left, sit/lie smaller on the right', () => {
    expect(SUP_HUD.paddle.side).toBe('right');
    expect(SUP_HUD.turn.side).toBe('left');
    expect(SUP_HUD.sit.side).toBe('right');
    expect(SUP_HUD.lie.side).toBe('right');
    expect(SUP_HUD.sit.size).toBeLessThan(SUP_HUD.paddle.size);
    expect(SUP_HUD.lie.size).toBeLessThan(SUP_HUD.paddle.size);
  });

  it('desktop gets key hints, never the mobile buttons; touch keeps its buttons', () => {
    expect(supHudMode(false)).toBe('keys');       // desktop / fine pointer
    expect(supHudMode(true)).toBe('touch');       // phone / coarse pointer
    for (const key of ['Spazio', 'X', 'W', 'A', 'D', 'C', 'B', 'F'])
      expect(SUP_DESKTOP_KEYS).toContain(`<kbd>${key}</kbd>`);
    expect(SUP_DESKTOP_KEYS).toContain('Q/E');
    expect(SUP_DESKTOP_KEYS).toContain('remata');
    expect(SUP_DESKTOP_KEYS).toContain('scendi');
  });

  it('seated paddling works lower; lying cannot paddle', () => {
    expect(canPaddle('stand')).toBe(true);
    expect(canPaddle('sit')).toBe(true);
    expect(canPaddle('lie')).toBe(false);
    const seated = paddlePose(1, 0.3, 'sit', slotZ(0, 2));
    const standing = paddlePose(1, 0.3, 'stand', slotZ(0, 2));
    expect(seated.top.y).toBeLessThan(standing.top.y);        // grip at seated chest height
    expect(seated.inWater).toBe(true);                        // blade still pulls in the water
    expect(paddlePose(1, 0.08, 'sit', slotZ(0, 2)).blade.z).toBeLessThan(slotZ(0, 2));  // planted ahead of the seat
    const along = seated.lower.clone().sub(seated.blade).normalize();
    expect(along.dot(seated.shaft)).toBeCloseTo(1, 5);        // hands on the shaft seated too
  });

  it('two aboard: slots front/rear, both strokes push, third refused, exit frees', () => {
    const book = new SupBook();
    expect(book.join('anna', 2)).toBe(0);
    expect(book.join('bob', 2)).toBe(1);
    expect(book.join('cleo', 2)).toBeUndefined();             // capacity 2
    expect(slotZ(0, 2)).toBeLessThan(slotZ(1, 2));            // front and rear, no overlap
    expect(Math.abs(slotZ(0, 2) - slotZ(1, 2))).toBeGreaterThan(1.1);
    expect(book.driver(2)).toBe('anna');
    // both riders' strokes impulse the same board (owner applies the relayed one)
    const s = supStart(0, 0, 0);
    expect(strokeSup(s, 1.05)).toBe(true);
    s.phase = 1;
    expect(strokeSup(s, 0.8)).toBe(true);                     // seated second rider
    expect(s.strokes).toBe(2);
    expect(s.speed).toBeGreaterThan(1.5);
    // lying rider: server book knows, stroke relay is refused there
    book.setPose('bob', 2);
    expect(book.poseOf('bob')).toBe(2);
    expect(canPaddle('lie')).toBe(false);
    // independent exit: bob leaves, anna keeps the board; anna leaves, board resets
    expect(book.leave('bob')).toBe(2);
    expect(book.shared(2)?.slots).toEqual(['anna', null]);
    expect(book.join('cleo', 2)).toBe(1);
    book.leave('anna');
    expect(book.driver(2)).toBe('cleo');                      // alone in slot 1 simulates
    book.leave('cleo');
    expect(book.shared(2)).toBeUndefined();
  });

  it('pose wire carries board/slot/pose/phase/side and cleans bad values', () => {
    const wire = encodePose({ x: 1, y: 2, z: 3, h: 0.5, s: 0, sup: { b: 2, slot: 1, pose: 1, phase: 0.42, side: -1 } }, 'bob');
    const back = decodePose(wire, true);
    expect(back?.sup).toEqual({ b: 2, slot: 1, pose: 1, phase: 0.42, side: -1 });
    expect(cleanSupPose({ b: 9, slot: 0, pose: 0, phase: 0, side: 1 })).toBeUndefined();
    expect(cleanSupPose({ b: 1, slot: 5, pose: 0, phase: 0, side: 1 })).toBeUndefined();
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
