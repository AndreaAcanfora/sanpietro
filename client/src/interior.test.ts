import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BENCH, BIKE, CAM_DIST, CAPRERA, CAPRERA_SPOTS, PULLUP, camDistFor, capreraBenchAt, capreraBenchHands, capreraBenchRerackAt, capreraBikeCadence, capreraBikeHands, capreraCycleSpot, capreraExitAction, capreraCamPose, capreraDoorFront, capreraNear, capreraPedalRate, capreraPullupAt, capreraPullupHands, capreraSpawn, capreraSpot, capreraSpots, capreraZone, capreraAdjustLoad, capreraExerciseStats, EXERCISE } from './interior';

describe('Via Caprera 51a interior entry', () => {
  it('puts the door prompt on the street by the corner doors', () => {
    const d = capreraDoorFront();
    // doors are 2.2 m along the right facade from corner vertex 6, prompt 1.1 m out in the street
    expect(Math.hypot(d.x - CAPRERA.corner[0], d.z - CAPRERA.corner[1])).toBeCloseTo(Math.hypot(2.2, 1.1), 1);
    expect(capreraNear({ x: d.x, y: CAPRERA.floorY + 1.7, z: d.z }, false)).toBe(true);
    expect(capreraNear({ x: d.x + 20, y: CAPRERA.floorY + 1.7, z: d.z }, false)).toBe(false);
    // the far end of the facade (where the doors were before) does not trigger entry
    const far = { x: CAPRERA.corner[0] + CAPRERA.along[0] * 10.5, z: CAPRERA.corner[1] + CAPRERA.along[1] * 10.5 };
    expect(capreraNear({ x: far.x, y: CAPRERA.floorY + 1.7, z: far.z }, false)).toBe(false);
  });

  it('sits at ground level inside the house, not flying in the sky', () => {
    expect(CAPRERA.floorY).toBe(17.619);   // published via_caprera_51a ground y
    expect(CAPRERA.floorY).toBeLessThan(25);
  });

  it('spawns inside the room facing into it, and only there can you leave', () => {
    const s = capreraSpawn();
    expect(s.x).toBeGreaterThan(CAPRERA.origin[0]);
    expect(s.x).toBeLessThan(CAPRERA.origin[0] + CAPRERA.room[0]);
    expect(s.z).toBeGreaterThan(CAPRERA.origin[1]);
    expect(s.z).toBeLessThan(CAPRERA.origin[1] + CAPRERA.room[1]);
    expect(s.y).toBe(CAPRERA.floorY + 1.7);
    expect(capreraNear({ x: s.x, y: s.y, z: s.z }, true)).toBe(true);
    expect(capreraNear({ x: s.x - 8, y: s.y, z: s.z + 5 }, true)).toBe(false);
  });
});

describe('interior camera', () => {
  it('comes closer to the character inside a building, normal outdoors', () => {
    expect(camDistFor(true, false, false)).toBe(CAM_DIST.indoor);
    expect(CAM_DIST.indoor).toBeLessThan(CAM_DIST.outdoor);
    expect(CAM_DIST.indoor).toBeLessThanOrEqual(2.0);   // fits a 2.70 m room/stanzino
    expect(camDistFor(false, false, false)).toBe(CAM_DIST.outdoor);
    expect(camDistFor(true, true, false)).toBeLessThan(camDistFor(false, true, false));
    expect(camDistFor(true, false, true)).toBe(CAM_DIST.dead);
  });
});

describe('room improvements: zones and interactables', () => {
  const at = (x: number, z: number) => ({ x: CAPRERA.origin[0] + x, z: CAPRERA.origin[1] + z });
  it('knows the tight zones for automatic first person', () => {
    expect(capreraZone(at(-0.8, 3.8))).toBe('stanzino');
    expect(capreraZone(at(7.6, 3.0))).toBe('bathroom');
    expect(capreraZone(at(3.5, 2.0))).toBe('room');
    expect(capreraZone(at(1.85, 0.85))).toBe('room');   // the spawn
  });
  it('offers sofa, rack, bike, burners and TV where they stand', () => {
    expect(capreraSpot(at(4.91, 2.30))?.id).toBe('sofa');   // in front of the centre cushion
    expect(capreraSpot(at(3.35, 2.05))?.id).toBe('rack');   // south of the diagonal bench's foot end
    expect(capreraSpot(at(1.72, 3.08))?.id).toBe('bike');
    expect(capreraSpot(at(2.60, 3.02))?.id).toBe('pullup');   // the bar prompt, not swallowed by the bike's
    expect(capreraSpot(at(-0.55, 3.8))?.id).toBe('burners');
    expect(capreraSpot(at(4.8, 3.5))?.id).toBe('tv');
    expect(capreraSpot(at(1.85, 0.85))).toBeNull();     // nothing at the door spawn
    for (const s of CAPRERA_SPOTS) {
      if (s.use) {   // using it and getting up stay inside the room footprint
        expect(s.use.at[0]).toBeGreaterThan(-1.53); expect(s.use.at[0]).toBeLessThan(8.4);
        expect(s.use.exit[1]).toBeGreaterThan(0); expect(s.use.exit[1]).toBeLessThan(4.24);
      }
    }
  });
});

describe('sofa sit and rack barbell (Danilo, 12 December)', () => {
  it('sits him on the sofa cushion facing the TV, not in the sofa or the wall', () => {
    const sofa = CAPRERA_SPOTS.find((s) => s.id === 'sofa')!;
    // CENTRE cushion measured in the GLB (E01_divano_cuscino_seduta_2 centroid 5.29,1.27,
    // top 0.64 m; cushions at 4.57,0.99 / 5.29,1.27 / 6.03,1.52): he sits in the middle,
    // not in the corner on the south armrest (6.28..6.78, 1.31..2.01) — Danilo
    expect(Math.hypot(sofa.use!.at[0] - 5.29, sofa.use!.at[1] - 1.27)).toBeLessThan(0.15);
    expect(sofa.use!.at[0]).toBeLessThan(6.28);   // clear of the south armrest/corner
    // hips clear of the backrest cushions (centroid 5.36,1.09) and the diagonal wall behind
    expect(Math.hypot(sofa.use!.at[0] - 5.36, sofa.use!.at[1] - 1.09)).toBeGreaterThan(0.08);
    // the sit clip drops the hips 0.42 m: the lift puts him on the 0.64 m cushion
    expect(sofa.use!.lift).toBeGreaterThan(0.15);
    // facing square-on to the diagonal sofa towards the TV (south wall), not due south into the backrest
    const fwd = [-Math.sin(sofa.use!.heading), -Math.cos(sofa.use!.heading)];
    expect(fwd[1]).toBeGreaterThan(0.9); expect(fwd[0]).toBeLessThan(-0.2);   // towards the TV (4.79,4.09)
  });
  it('bench-presses in the rack instead of squatting: supine along the diagonal bench, bar to chest, rerack', () => {
    const rack = CAPRERA_SPOTS.find((s) => s.id === 'rack')!;
    expect(rack.label).toContain('Panca piana');
    // the rack/bench/bar are turned with the diagonal wall (relayout matrix): cushion head end
    // (3.49,0.78) to foot end (3.12,1.76), top 0.505 — he lies ALONG that axis, back flat,
    // crown AT the head end and never beyond it (Danilo), hips on the cushion centreline
    const [ax, az] = BENCH.axis;
    const along = (x: number, z: number) => (x - BENCH.headEnd[0]) * ax + (z - BENCH.headEnd[1]) * az;
    const lateral = (x: number, z: number) =>
      (x - BENCH.headEnd[0]) * BENCH.barAxis[0] + (z - BENCH.headEnd[1]) * BENCH.barAxis[1];
    expect(rack.use!.at).toEqual([...BENCH.hips]);
    expect(Math.abs(lateral(...BENCH.hips))).toBeLessThan(0.02);          // centred on the cushion
    expect(along(...BENCH.hips)).toBeCloseTo(0.71, 1);                    // crown at the head end (rig-measured)
    expect(along(...BENCH.footEnd)).toBeCloseTo(1.05, 1);                 // hips on the cushion too
    expect(Math.abs(lateral(...BENCH.shoulder))).toBeLessThan(0.02);
    expect(Math.abs(lateral(...BENCH.rack))).toBeLessThan(0.02);          // racked bar centred over him
    expect(along(...BENCH.rack)).toBeLessThan(along(...BENCH.shoulder));  // over the head end
    const fwd = [-Math.sin(rack.use!.heading), -Math.cos(rack.use!.heading)];
    expect(fwd[0]).toBeCloseTo(ax, 2); expect(fwd[1]).toBeCloseTo(az, 2); // body along the bench axis
    expect(rack.use!.lift).toBeLessThan(0);   // hips down on the bench top, not standing in it
    const grip = capreraBenchAt(0.4);
    expect(grip.phase).toBe('grip');
    expect(grip.x).toBeCloseTo(BENCH.rack[0], 3); expect(grip.y).toBe(BENCH.rackY);
    expect(grip.z).toBeCloseTo(BENCH.rack[1], 3);
    const ready = capreraBenchAt(BENCH.out);
    expect(ready.phase).toBe('ready'); expect(ready.y).toBeCloseTo(BENCH.topY, 5);
    expect(ready.x).toBeCloseTo(BENCH.shoulder[0], 3);   // unracked over the shoulders
    expect(ready.z).toBeCloseTo(BENCH.shoulder[1], 3);
    // no automatic repetitions: holding it until the shoot button asks for one
    expect(capreraBenchAt(BENCH.out + 30).phase).toBe('ready');
    const bottom = capreraBenchAt(BENCH.out + 1, BENCH.cycle / 2);
    expect(bottom.phase).toBe('rep');
    expect(bottom.y).toBeCloseTo(BENCH.chestY, 5);   // bar down to the chest
    expect(bottom.y).toBeGreaterThan(BENCH.benchTop + 0.2);   // chest top, not through the bench
    expect(bottom.y).toBeLessThan(BENCH.benchTop + 0.35);     // ...and really at the chest, not floating
    expect(along(bottom.x, bottom.z)).toBeGreaterThan(along(ready.x, ready.z));   // lower chest, towards feet
    expect(capreraBenchAt(BENCH.out + 3, BENCH.cycle).phase).toBe('ready');
    // hands grip the bar itself at every phase, along its real diagonal axis, shoulder-width
    for (const bar of [grip, ready, bottom]) {
      const h = capreraBenchHands(bar);
      for (const hand of [h.left, h.right]) {
        expect(hand[1]).toBe(bar.y);
        expect(Math.hypot(hand[0] - bar.x, hand[2] - bar.z)).toBeCloseTo(BENCH.handHalf, 5);
      }
      expect(Math.hypot(h.left[0] - h.right[0], h.left[2] - h.right[2])).toBeCloseTo(2 * BENCH.handHalf, 5);
    }
    // rerack from ready and from mid-repetition both end on the supports
    for (const from of [ready, bottom]) {
      const end = capreraBenchRerackAt(1, from);
      expect(end.x).toBeCloseTo(BENCH.rack[0], 3); expect(end.y).toBe(BENCH.rackY);
      expect(end.z).toBeCloseTo(BENCH.rack[1], 3);
    }
    expect(capreraBenchRerackAt(0, bottom).y).toBe(bottom.y);
    // standing up lands on clear floor south-west of the bench, outside every furniture box
    const boxes: [number, number, number, number][] = [
      [0.67, 1.87, 1.92, 3.31], [0.8, 2.97, 2.11, 4.17], [2.85, 0.06, 4.15, 1.41],
      [3.54, 3.67, 5.95, 4.17], [0.49, 0.36, 0.97, 1.86]];
    for (const [x0, z0, x1, z1] of boxes) {
      const dx = Math.max(x0 - rack.use!.exit[0], 0, rack.use!.exit[0] - x1);
      const dz = Math.max(z0 - rack.use!.exit[1], 0, rack.use!.exit[1] - z1);
      expect(Math.hypot(dx, dz)).toBeGreaterThan(0.3);
    }
  });
});

describe('activity cameras (Danilo: whole character, sofa views)', () => {
  const rack = CAPRERA_SPOTS.find((s) => s.id === 'rack')!;
  const sofa = CAPRERA_SPOTS.find((s) => s.id === 'sofa')!;
  const world = (spot: typeof rack, lift = 0) => ({ x: CAPRERA.origin[0] + spot.use!.at[0],
    y: CAPRERA.floorY + 1.7 + lift, z: CAPRERA.origin[1] + spot.use!.at[1] });
  it('frames the whole bench-pressing character, bench and barbell, mobile orbit', () => {
    const pos = world(rack, rack.use!.lift);
    const pose = capreraCamPose('bench', pos, rack.use!.heading);
    const dist = Math.hypot(pose.cam[0] - pos.x, pose.cam[2] - pos.z);
    expect(dist).toBeGreaterThan(2.4);   // supine body plus the bar, whole, inside the west wall
    // WEST of the bench in the open room (Danilo: the camera clipped the wall — it was east,
    // inside the sofa/diagonal wall), a little above the bench looking slightly down
    expect(pose.cam[0] - CAPRERA.origin[0]).toBeLessThan(1.2);   // west of the diagonal bench
    expect(pose.cam[0] - CAPRERA.origin[0]).toBeGreaterThan(0.3);
    expect(pose.cam[1] - CAPRERA.floorY).toBeGreaterThan(0.9);
    expect(pose.target[1] - CAPRERA.floorY).toBeGreaterThan(0.5);
    expect(pose.target[1] - CAPRERA.floorY).toBeLessThan(1.0);   // aimed at the bench, not the head
    expect(pose.cam[1]).toBeLessThan(CAPRERA.floorY + CAPRERA.ceiling - 0.25);
    expect(pose.cam[2] - CAPRERA.origin[1]).toBeGreaterThan(0);
    expect(pose.cam[2] - CAPRERA.origin[1]).toBeLessThan(4.24);
    // mobile: orbiting moves the camera round the bench, but only in the west sector and
    // clamped in the room, so it never crosses the diagonal wall/sofa behind him
    for (const yaw of [rack.use!.heading - 2.5, rack.use!.heading + 2.5, rack.use!.heading]) {
      const orb = capreraCamPose('bench', pos, rack.use!.heading, { yaw, pitch: 0.3 });
      expect(orb.cam[0] - CAPRERA.origin[0]).toBeLessThan(5.3);   // never east into sofa/bathroom
      expect(orb.cam[0] - CAPRERA.origin[0]).toBeGreaterThan(0.3);
      expect(orb.cam[2] - CAPRERA.origin[1]).toBeGreaterThan(0.2);
      expect(orb.cam[2] - CAPRERA.origin[1]).toBeLessThan(4.0);   // inside the south wall (room-outline clamp)
      expect(orb.cam[1] - CAPRERA.floorY).toBeLessThan(CAPRERA.ceiling);
      expect(orb.cam[1] - CAPRERA.floorY).toBeGreaterThan(0.4);
    }
    const orb = capreraCamPose('bench', pos, rack.use!.heading,
      { yaw: rack.use!.heading + Math.PI / 2 + 1.6, pitch: -0.3 });   // sector edge from the diagonal default
    expect(Math.hypot(orb.cam[0] - pose.cam[0], orb.cam[2] - pose.cam[2])).toBeGreaterThan(1.5);
  });
  it('sees him seated on the sofa, and first person is his seated eyes towards the TV', () => {
    const pos = world(sofa, sofa.use!.lift);
    const third = capreraCamPose('sofa', pos, sofa.use!.heading);
    expect(Math.hypot(third.cam[0] - pos.x, third.cam[2] - pos.z)).toBeGreaterThan(1.55);
    expect(third.cam[2] - CAPRERA.origin[1]).toBeLessThan(4.24);
    expect(third.target[1] - CAPRERA.floorY).toBeLessThan(1.0);   // seated height
    const first = capreraCamPose('sofaFirst', pos, sofa.use!.heading);
    expect(first.cam[1] - CAPRERA.floorY).toBeGreaterThan(1.0);
    expect(first.cam[1] - CAPRERA.floorY).toBeGreaterThan(1.35);   // seated eyes (cushion 0.64 + torso)
    expect(first.cam[1] - CAPRERA.floorY).toBeLessThan(1.6);        // ...not standing eyes
    expect(first.target[2]).toBeGreaterThan(first.cam[2]);      // looking towards the TV wall
    expect(first.target[0]).toBeLessThan(first.cam[0]);         // square-on to the diagonal sofa
  });
  it('seated view is mobile: yaw/pitch orbit the camera round him, clamped in the room', () => {
    const pos = world(sofa, sofa.use!.lift);
    const front = capreraCamPose('sofa', pos, sofa.use!.heading, { yaw: sofa.use!.heading + Math.PI, pitch: -0.04 });
    const side = capreraCamPose('sofa', pos, sofa.use!.heading, { yaw: sofa.use!.heading + Math.PI + 1.2, pitch: 0.3 });
    const behind = capreraCamPose('sofa', pos, sofa.use!.heading, { yaw: sofa.use!.heading, pitch: -0.35 });
    // orbiting really moves the camera around the seated character
    expect(Math.hypot(side.cam[0] - front.cam[0], side.cam[2] - front.cam[2])).toBeGreaterThan(1.5);
    expect(Math.hypot(behind.cam[0] - front.cam[0], behind.cam[2] - front.cam[2])).toBeGreaterThan(2.5);
    for (const pose of [front, side, behind]) {
      // never through the diagonal wall behind the sofa: at x 5.98 the wall is at z ~1.05,
      // the old bounding-box clamp put the behind-orbit camera at z 0.25, outside the room
      const cx = pose.cam[0] - CAPRERA.origin[0], cz = pose.cam[2] - CAPRERA.origin[1];
      if (cx > 3.8 && cx < 8.35) expect(cz).toBeGreaterThan(0.256 + (cx - 3.778) * 0.414);
      expect(pose.cam[0] - CAPRERA.origin[0]).toBeGreaterThan(-1.53);
      expect(pose.cam[0] - CAPRERA.origin[0]).toBeLessThan(8.4);
      expect(pose.cam[2] - CAPRERA.origin[1]).toBeGreaterThan(0);
      expect(pose.cam[2] - CAPRERA.origin[1]).toBeLessThan(4.24);   // never through a wall
      expect(pose.cam[1] - CAPRERA.floorY).toBeLessThan(CAPRERA.ceiling);
      expect(pose.target).toEqual(front.target);   // always looking at him seated
    }
  });
  it('pull-up hands grip the bar itself, not floating near it', () => {
    const h = capreraPullupHands();
    for (const hand of [h.left, h.right]) {
      expect(hand[0]).toBeGreaterThan(2.21); expect(hand[0]).toBeLessThan(2.98);   // on the bar span
      expect(hand[1]).toBeCloseTo(2.46, 2);                                        // bar centre height
      expect(hand[2]).toBeGreaterThan(3.60); expect(hand[2]).toBeLessThan(3.63);   // bar depth
    }
    expect(h.left[0] - h.right[0]).toBeGreaterThan(0.4);   // shoulder-width grip
  });
});

describe('pull-ups and bike workout (Danilo, 12 December)', () => {
  const at = (x: number, z: number) => ({ x: CAPRERA.origin[0] + x, z: CAPRERA.origin[1] + z });
  it('hangs him from the wall bar opposite the rack, one pull-up per shoot press', () => {
    expect(capreraSpot(at(2.60, 3.02))?.id).toBe('pullup');
    expect(capreraSpot(at(2.60, 2.92))?.id).toBe('pullup');   // where getting down puts him: prompt still there
    const bar = CAPRERA_SPOTS.find((s) => s.id === 'pullup')!;
    // C06 wall bar as baked in the model spans x 2.21..2.98 at z 3.61, y 2.46, opposite the rack
    expect(bar.use!.at[0]).toBeGreaterThan(2.21); expect(bar.use!.at[0]).toBeLessThan(2.98);
    expect(bar.use!.at[1]).toBeCloseTo(3.61, 1);
    expect(bar.use!.lift).toBeGreaterThan(0.35);   // feet clear of the floor while hanging
    // physical contact (Danilo), measured on the rig: shoulder ~1.30 m standing + lift, arm
    // ~0.45 m on the shortest character, so the palms close on the 2.46 m bar with no gap
    // hanging and through the rep (at lift 0.42 they stopped 0.28 m under it)
    expect(1.30 + PULLUP.hangLift + 0.45).toBeGreaterThanOrEqual(PULLUP.barY - 0.02);
    expect(1.30 + PULLUP.hangLift).toBeLessThan(PULLUP.barY - 0.35);   // arms near-straight hanging
    // no automatic repetitions: hanging still until a press starts one
    expect(capreraPullupAt(null)).toEqual({ phase: 'hang', lift: PULLUP.hangLift });
    const top = capreraPullupAt(PULLUP.cycle / 2);
    expect(top.phase).toBe('rep');
    expect(top.lift).toBeCloseTo(PULLUP.hangLift + PULLUP.rise, 5);   // chin over the 2.46 m bar
    expect(PULLUP.hangLift + PULLUP.rise + 1.82).toBeLessThan(CAPRERA.ceiling);   // head top under the ceiling
    expect(capreraPullupAt(PULLUP.cycle).phase).toBe('hang');   // back to hanging, ready for the next press
    // whole hanging character framed from the room, camera inside the footprint
    const pos = { x: CAPRERA.origin[0] + bar.use!.at[0], y: CAPRERA.floorY + 1.7 + bar.use!.lift!,
      z: CAPRERA.origin[1] + bar.use!.at[1] };
    const pose = capreraCamPose('pullup', pos, bar.use!.heading);
    expect(Math.hypot(pose.cam[0] - pos.x, pose.cam[2] - pos.z)).toBeGreaterThan(3.1);   // farther (Danilo), whole body
    expect(pose.cam[2] - CAPRERA.origin[1]).toBeGreaterThan(0);
    expect(pose.cam[2] - CAPRERA.origin[1]).toBeLessThan(3.61);   // room side, not through the south wall
    expect(pose.cam[1]).toBeLessThan(CAPRERA.floorY + CAPRERA.ceiling - 0.25);
  });
  it('builds bike cadence with repeated presses and coasts down when he stops', () => {
    expect(capreraSpot(at(1.72, 3.08))?.id).toBe('bike');
    const bike = CAPRERA_SPOTS.find((s) => s.id === 'bike')!;
    // saddle C03 as baked in the model: x 1.73..2.06, top y 1.13, z 3.71..3.88; handlebar
    // x 1.24..1.39 west of it, crank x 1.54, flywheel x 1.21 — butt on the saddle, face and
    // hands west to the handlebar, not reversed on it (Danilo)
    expect(bike.use!.at[0]).toBeGreaterThan(1.73); expect(bike.use!.at[0]).toBeLessThan(2.06);
    expect(bike.use!.at[1]).toBeCloseTo(3.79, 1);
    const fwd = [-Math.sin(bike.use!.heading), -Math.cos(bike.use!.heading)];
    expect(fwd[0]).toBeLessThan(-0.9);   // towards the handlebar/flywheel, west
    expect(Math.abs(fwd[1])).toBeLessThan(0.1);
    // seat height: the pedal clip drops the hips 0.34 m from a ~0.95 m standing hip, so the
    // lift puts the hips just over the 1.13 m saddle top, not sunk below it (Danilo: too low)
    const hips = bike.use!.lift! + 0.95 - 0.34;
    expect(hips).toBeGreaterThan(1.13); expect(hips).toBeLessThan(1.35);
    // dismount onto clear floor, not stuck among the objects (Danilo): the exit is outside
    // every furniture collision box of caprera_interior.json (platform/bike, pendulum, rack,
    // TV console) with a walker's clearance, inside the room
    const boxes: [number, number, number, number][] = [
      [0.67, 1.87, 1.92, 3.31], [0.8, 2.97, 2.11, 4.17], [2.85, 0.06, 4.15, 1.41],
      [3.54, 3.67, 5.95, 4.17], [0.49, 0.36, 0.97, 1.86], [1.76, 0.09, 2.73, 0.44]];
    for (const [x0, z0, x1, z1] of boxes) {
      const dx = Math.max(x0 - bike.use!.exit[0], 0, bike.use!.exit[0] - x1);
      const dz = Math.max(z0 - bike.use!.exit[1], 0, bike.use!.exit[1] - z1);
      expect(Math.hypot(dx, dz)).toBeGreaterThan(0.35);
    }
    expect(bike.use!.exit[0]).toBeLessThan(3.89);   // clear of the sofa polygon too
    // stopped until he presses (Danilo): no cadence at all without a press, however long
    expect(capreraBikeCadence(0, 10, 0)).toBe(0);
    expect(capreraBikeCadence(0, 0, 1)).toBe(BIKE.pressBoost);   // one press, cadence from the press
    let rpm = 0;
    for (let i = 0; i < 10; i++) rpm = capreraBikeCadence(rpm, 0.4, 1);   // pressing ~2.5x a second
    expect(rpm).toBeGreaterThan(70);   // a real workout cadence builds up
    expect(rpm).toBeLessThanOrEqual(BIKE.maxRpm);
    const fast = rpm;
    for (let i = 0; i < 25; i++) rpm = capreraBikeCadence(rpm, 0.4, 0);   // 10 s without pressing
    expect(rpm).toBeLessThan(fast * 0.05);   // coasts down to a stop when he stops pressing
    expect(capreraBikeCadence(0, 1, 0)).toBe(0);   // no presses, no pedalling by itself
    expect(capreraPedalRate(0)).toBe(0);
    expect(capreraPedalRate(BIKE.clipRpm)).toBe(1);
    expect(capreraPedalRate(BIKE.maxRpm)).toBeGreaterThan(2);   // legs really spin up
    // side camera: whole rider in shot, inside the room
    const pos = { x: CAPRERA.origin[0] + bike.use!.at[0], y: CAPRERA.floorY + 1.7 + bike.use!.lift!,
      z: CAPRERA.origin[1] + bike.use!.at[1] };
    const pose = capreraCamPose('bike', pos, bike.use!.heading);
    expect(Math.hypot(pose.cam[0] - pos.x, pose.cam[2] - pos.z)).toBeGreaterThan(2.7);   // farther (Danilo), ~3.1 m from the bike centre
    expect(pose.cam[2] - CAPRERA.origin[1]).toBeGreaterThan(0);
    expect(pose.cam[2] - CAPRERA.origin[1]).toBeLessThan(4.24);
  });
});

describe('activity framing projection (Danilo: whole character in shot)', () => {
  // project head/feet/equipment through the real indoor FOV (62 deg base, x1.06 indoors) at a
  // phone-landscape aspect: everything must land inside the frame with margin, not cropped
  const framed = (mode: 'bench' | 'pullup' | 'bike', spotId: string, lift: number,
    points: [number, number, number][]) => {
    const spot = CAPRERA_SPOTS.find((s) => s.id === spotId)!;
    const pos = { x: CAPRERA.origin[0] + spot.use!.at[0], y: CAPRERA.floorY + 1.7 + lift,
      z: CAPRERA.origin[1] + spot.use!.at[1] };
    const pose = capreraCamPose(mode, pos, spot.use!.heading);
    const cam = new THREE.PerspectiveCamera(62 * 1.06, 16 / 9, 0.3, 100);
    cam.position.set(...pose.cam);
    cam.lookAt(new THREE.Vector3(...pose.target));
    cam.updateMatrixWorld(true);
    for (const [lx, ly, lz] of points) {
      const v = new THREE.Vector3(CAPRERA.origin[0] + lx, CAPRERA.floorY + ly, CAPRERA.origin[1] + lz)
        .project(cam);
      expect(Math.abs(v.x)).toBeLessThan(0.92);
      expect(Math.abs(v.y)).toBeLessThan(0.92);
      expect(v.z).toBeGreaterThan(-1); expect(v.z).toBeLessThan(1);
    }
    return Math.hypot(pose.cam[0] - pos.x, pose.cam[2] - pos.z);
  };
  it('bench: head, feet, bench ends and both plate ends in frame', () => {
    const rack = CAPRERA_SPOTS.find((s) => s.id === 'rack')!;
    const bar = capreraBenchAt(BENCH.out);
    const plate = (side: number): [number, number, number] =>
      [bar.x + side * BENCH.barAxis[0] * 0.93, BENCH.topY, bar.z + side * BENCH.barAxis[1] * 0.93];
    const d = framed('bench', 'rack', rack.use!.lift!, [
      [BENCH.headEnd[0], 0.62, BENCH.headEnd[1]],      // head at the bench end
      [2.95, 0.05, 2.25],                              // feet planted past the foot end
      plate(-1), plate(1),                             // both plate ends, bar held
      [BENCH.footEnd[0], BENCH.benchTop, BENCH.footEnd[1]],
    ]);
    expect(d).toBeGreaterThan(2.4);
  });
  it('pull-up: bar, head and hanging feet in frame', () => {
    const d = framed('pullup', 'pullup', PULLUP.hangLift, [
      [2.60, 2.46, 3.61], [2.60, 2.25, 3.61], [2.60, 0.44, 3.61],
      [2.25, 2.46, 3.61], [2.95, 2.46, 3.61],
    ]);
    expect(d).toBeGreaterThan(3.1);
  });
  it('bike: head, saddle, handlebar and flywheel in frame, rider facing the handlebar', () => {
    const d = framed('bike', 'bike', 0.58, [
      [1.75, 1.72, 3.79], [1.88, 1.13, 3.79],          // head and saddle
      [1.31, 1.23, 3.79], [1.21, 0.45, 3.79], [1.54, 0.1, 3.79],   // handlebar, flywheel, pedal low
    ]);
    expect(d).toBeGreaterThan(2.7);
  });
});

describe('audit 13 December: movable mounted views, contact, prompt overlaps', () => {
  const at = (x: number, z: number) => ({ x: CAPRERA.origin[0] + x, z: CAPRERA.origin[1] + z });
  it('pull-up camera is anchored to the floor and orbits in its sector, inside the room', () => {
    const bar = CAPRERA_SPOTS.find((s) => s.id === 'pullup')!;
    const hang = { x: CAPRERA.origin[0] + bar.use!.at[0], y: CAPRERA.floorY + 1.7 + PULLUP.hangLift,
      z: CAPRERA.origin[1] + bar.use!.at[1] };
    const top = { ...hang, y: hang.y + PULLUP.rise };
    const a = capreraCamPose('pullup', hang, bar.use!.heading);
    const b = capreraCamPose('pullup', top, bar.use!.heading);
    expect(b.cam).toEqual(a.cam);          // a repetition does not lift the camera with the body
    expect(b.target).toEqual(a.target);
    const orb = capreraCamPose('pullup', hang, bar.use!.heading, { yaw: -2.63 + 0.8, pitch: -0.3 });
    expect(Math.hypot(orb.cam[0] - a.cam[0], orb.cam[2] - a.cam[2])).toBeGreaterThan(1.2);   // movable
    for (const pose of [a, orb]) {
      expect(pose.cam[0] - CAPRERA.origin[0]).toBeGreaterThan(0.4);
      expect(pose.cam[2] - CAPRERA.origin[1]).toBeGreaterThan(0.2);
      expect(pose.cam[2] - CAPRERA.origin[1]).toBeLessThan(3.9);   // never through the south wall
      expect(pose.cam[1] - CAPRERA.floorY).toBeLessThan(CAPRERA.ceiling - 0.25);
    }
    // getting down faces into the room, not the wall/bar
    expect(bar.use!.exitHeading).toBe(0);
  });
  it('bike hands close on the handlebar grips and the view orbits', () => {
    const h = capreraBikeHands();
    for (const hand of [h.left, h.right]) {
      expect(hand[0]).toBeGreaterThan(1.24); expect(hand[0]).toBeLessThan(1.34);   // C03_manubrio
      expect(hand[1]).toBeCloseTo(1.23, 2);
    }
    expect(h.left[2]).toBeCloseTo(3.88, 1); expect(h.right[2]).toBeCloseTo(3.70, 1);
    const bike = CAPRERA_SPOTS.find((s) => s.id === 'bike')!;
    const pos = { x: CAPRERA.origin[0] + bike.use!.at[0], y: CAPRERA.floorY + 1.7 + bike.use!.lift!,
      z: CAPRERA.origin[1] + bike.use!.at[1] };
    const a = capreraCamPose('bike', pos, bike.use!.heading);
    const orb = capreraCamPose('bike', pos, bike.use!.heading, { yaw: 2.26 - 0.8, pitch: -0.35 });
    expect(Math.hypot(orb.cam[0] - a.cam[0], orb.cam[2] - a.cam[2])).toBeGreaterThan(1.2);
    for (const pose of [a, orb]) {
      expect(pose.cam[2] - CAPRERA.origin[1]).toBeLessThan(4.05);   // inside the south wall
      expect(pose.cam[1] - CAPRERA.floorY).toBeLessThan(CAPRERA.ceiling - 0.25);
    }
  });
  it('sofa, TV and rack prompts overlap all selectable; door exit only by the door', () => {
    const ids = capreraSpots(at(4.3, 2.2)).map((s) => s.id);
    expect(ids).toContain('sofa'); expect(ids).toContain('tv'); expect(ids).toContain('rack');
    const s = capreraSpawn();
    expect(capreraNear({ x: s.x, y: s.y, z: s.z }, true)).toBe(true);
    expect(capreraNear({ ...at(2.6, 2.0), y: s.y }, true)).toBe(false);   // mid-room is not the door
  });
});

describe('exit always works + overlapping prompt choice (Danilo)', () => {
  const at = (x: number, z: number) => ({ x: CAPRERA.origin[0] + x, z: CAPRERA.origin[1] + z });
  it('exit gets him off every equipment in every state, never discarded mid-repetition', () => {
    expect(capreraExitAction('pullup')).toBe('stop');        // hanging
    expect(capreraExitAction('bike')).toBe('stop');          // any cadence
    expect(capreraExitAction('sofa')).toBe('stop');
    expect(capreraExitAction('rack', 0.4)).toBe('stop');     // still gripping the bar
    expect(capreraExitAction('rack', BENCH.out)).toBe('rerack');       // ready
    expect(capreraExitAction('rack', BENCH.out + 5)).toBe('rerack');   // mid-repetition: rerack, not discarded
    expect(capreraExitAction('rack', BENCH.out + 5, 0.5)).toBe('wait'); // already reracking
  });
  it('between sbarra and cyclette both options stay active and selectable', () => {
    const both = capreraSpots(at(2.16, 3.05));   // midway: in reach of both prompts
    expect(both.map((s) => s.id).sort()).toEqual(['bike', 'pullup']);
    // nearest is the default, cycling selects the other, cycling again comes back
    const first = both[0];
    const second = capreraCycleSpot(both, first.id)!;
    expect(second.id).not.toBe(first.id);
    expect(capreraCycleSpot(both, second.id)?.id).toBe(first.id);
    expect(capreraCycleSpot(both, null)?.id).toBe(first.id);
    // at each equipment its own prompt is offered too
    expect(capreraSpots(at(2.60, 3.02)).map((s) => s.id)).toContain('pullup');
    expect(capreraSpots(at(1.72, 3.08)).map((s) => s.id)).toContain('bike');
  });
});


describe('compact exercise HUD: load and target repetitions (Danilo)', () => {
  it('adjusts bench load in plate steps and clamps at both ends', () => {
    expect(capreraAdjustLoad('rack', 60, 1)).toBe(80);
    expect(capreraAdjustLoad('rack', 80, 1)).toBe(100);
    expect(capreraAdjustLoad('rack', 100, 1)).toBe(100);
    expect(capreraAdjustLoad('rack', 40, -1)).toBe(40);
    expect(capreraAdjustLoad('pullup', 0, 1)).toBe(5);
    expect(capreraAdjustLoad('bike', 5, -1)).toBe(4);
  });
  it('shows load number and reps done over target, set complete at target', () => {
    expect(capreraExerciseStats('rack', 80, 3, 10)).toEqual({ load: '80 kg', reps: '3/10 rip.', done: false });
    expect(capreraExerciseStats('rack', 60, 10, 10).done).toBe(true);
    expect(capreraExerciseStats('pullup', 0, 2, 8).load).toBe('Corpo libero');
    expect(capreraExerciseStats('pullup', 10, 8, 8).reps).toContain('✓');
    expect(capreraExerciseStats('bike', 5, 12.7, 50, 83)).toEqual(
      { load: 'Liv. 5', reps: '12/50 giri · 83 rpm', done: false });
    expect(EXERCISE.rack.target).toBe(10);
  });
});
