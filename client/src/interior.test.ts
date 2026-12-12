import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BIKE, CAM_DIST, CAPRERA, CAPRERA_SPOTS, PULLUP, RACK_BAR, camDistFor, capreraBarbellAt, capreraBikeCadence, capreraCycleSpot, capreraExitAction, capreraCamPose, capreraDoorFront, capreraNear, capreraPedalRate, capreraPullupAt, capreraPullupHands, capreraRerackAt, capreraSpawn, capreraSpot, capreraSpots, capreraZone } from './interior';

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
    expect(capreraSpot(at(3.62, 1.72))?.id).toBe('rack');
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
  it('takes the barbell off the supports, squats with it, and reracks it', () => {
    const grip = capreraBarbellAt(0.4);
    expect(grip.phase).toBe('grip'); expect(grip.y).toBe(RACK_BAR.rackY); expect(grip.out).toBe(0);
    const out = capreraBarbellAt(RACK_BAR.out);
    expect(out.phase).toBe('ready'); expect(out.y).toBeCloseTo(RACK_BAR.shoulderY, 5);
    expect(out.out).toBeGreaterThan(0.4);   // stepped out of the rack with the bar
    // no automatic repetitions: standing ready until the shoot button asks for one
    expect(capreraBarbellAt(RACK_BAR.out + 30).phase).toBe('ready');
    expect(capreraBarbellAt(RACK_BAR.out + 30).y).toBeCloseTo(RACK_BAR.shoulderY, 5);
    const bottom = capreraBarbellAt(RACK_BAR.out + 1, RACK_BAR.squatCycle / 2);
    expect(bottom.phase).toBe('squat');
    expect(bottom.y).toBeLessThan(RACK_BAR.shoulderY - 0.35);   // the bar goes down with him
    // the bar rests on his traps (Danilo): shoulder height, a touch behind the neck, riding
    // forward with the lean at the bottom instead of floating behind/above the shoulders
    expect(RACK_BAR.shoulderY).toBeGreaterThan(1.4); expect(RACK_BAR.shoulderY).toBeLessThan(1.47);
    expect(out.back).toBeLessThan(0); expect(out.back).toBeGreaterThan(-0.09);
    expect(bottom.back).toBeGreaterThan(out.back);
    expect(grip.back).toBe(0);   // on the supports while gripping
    // the repetition ends back at ready, ready for the next press
    expect(capreraBarbellAt(RACK_BAR.out + 3, RACK_BAR.squatCycle).phase).toBe('ready');
    const back = capreraRerackAt(1);
    expect(back.y).toBe(RACK_BAR.rackY); expect(back.out).toBe(0);   // back on the supports
    const rack = CAPRERA_SPOTS.find((s) => s.id === 'rack')!;
    expect(rack.use!.at).toEqual([3.43, 0.93]);   // under the racked bar's centre (D02) as baked in the model
  });
});

describe('activity cameras (Danilo: whole character, sofa views)', () => {
  const rack = CAPRERA_SPOTS.find((s) => s.id === 'rack')!;
  const sofa = CAPRERA_SPOTS.find((s) => s.id === 'sofa')!;
  const world = (spot: typeof rack, lift = 0) => ({ x: CAPRERA.origin[0] + spot.use!.at[0],
    y: CAPRERA.floorY + 1.7 + lift, z: CAPRERA.origin[1] + spot.use!.at[1] });
  it('frames the whole squatting character and barbell from in front-side, inside the room', () => {
    const pos = world(rack);
    // stepped out of the diagonal rack into the room, as in update()
    pos.x += 0.355 * 0.52; pos.z += 0.935 * 0.52;
    const pose = capreraCamPose('squat', pos, rack.use!.heading);
    const dist = Math.hypot(pose.cam[0] - pos.x, pose.cam[2] - pos.z);
    expect(dist).toBeGreaterThan(2.85);   // farther (Danilo): head-to-feet plus the bar, whole body
    expect(pose.target[1] - CAPRERA.floorY).toBeGreaterThan(0.7);
    expect(pose.target[1] - CAPRERA.floorY).toBeLessThan(1.1);   // aimed mid-body, not at the head
    expect(pose.cam[1]).toBeLessThan(CAPRERA.floorY + CAPRERA.ceiling - 0.25);
    // camera stays inside the Planner footprint, in front of him (towards the TV side)
    expect(pose.cam[0] - CAPRERA.origin[0]).toBeGreaterThan(0);
    expect(pose.cam[0] - CAPRERA.origin[0]).toBeLessThan(8.4);
    expect(pose.cam[2] - CAPRERA.origin[1]).toBeGreaterThan(0);
    expect(pose.cam[2] - CAPRERA.origin[1]).toBeLessThan(4.24);
    expect(pose.cam[2]).toBeGreaterThan(pos.z);   // room side, not through the diagonal wall
  });
  it('sees him seated on the sofa, and first person is his seated eyes towards the TV', () => {
    const pos = world(sofa, sofa.use!.lift);
    const third = capreraCamPose('sofa', pos, sofa.use!.heading);
    expect(Math.hypot(third.cam[0] - pos.x, third.cam[2] - pos.z)).toBeGreaterThan(1.55);
    expect(third.cam[2] - CAPRERA.origin[1]).toBeLessThan(4.24);
    expect(third.target[1] - CAPRERA.floorY).toBeLessThan(1.0);   // seated height
    const first = capreraCamPose('sofaFirst', pos, sofa.use!.heading);
    expect(first.cam[1] - CAPRERA.floorY).toBeGreaterThan(1.0);
    expect(first.cam[1] - CAPRERA.floorY).toBeLessThan(1.45);   // seated eyes, not standing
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
    expect(bar.use!.lift).toBeGreaterThan(0.1);   // feet clear of the floor while hanging
    expect(bar.use!.lift! + 2.3).toBeCloseTo(PULLUP.barY, 1);   // overhead hands reach the bar
    // no automatic repetitions: hanging still until a press starts one
    expect(capreraPullupAt(null)).toEqual({ phase: 'hang', lift: PULLUP.hangLift });
    const top = capreraPullupAt(PULLUP.cycle / 2);
    expect(top.phase).toBe('rep');
    expect(top.lift).toBeCloseTo(PULLUP.hangLift + PULLUP.rise, 5);   // chin over the 2.46 m bar
    expect(PULLUP.hangLift + PULLUP.rise + 1.7).toBeLessThan(CAPRERA.ceiling);   // head under the ceiling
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
  const framed = (mode: 'squat' | 'pullup' | 'bike', spotId: string, lift: number,
    points: [number, number, number][]) => {
    const spot = CAPRERA_SPOTS.find((s) => s.id === spotId)!;
    const pos = { x: CAPRERA.origin[0] + spot.use!.at[0], y: CAPRERA.floorY + 1.7 + lift,
      z: CAPRERA.origin[1] + spot.use!.at[1] };
    if (mode === 'squat') { pos.x += 0.355 * 0.52; pos.z += 0.935 * 0.52; }   // stepped out, ready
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
  it('squat: head, feet and both plate ends in frame', () => {
    const d = framed('squat', 'rack', 0, [
      [3.61, 1.78, 1.42], [3.61, 0.02, 1.42],          // head and feet, stepped out
      [2.79, 1.44, 1.10], [4.43, 1.44, 1.74],          // plate ends of the 1.86 m bar on his shoulders
    ]);
    expect(d).toBeGreaterThan(2.85);
  });
  it('pull-up: bar, head and hanging feet in frame', () => {
    const d = framed('pullup', 'pullup', PULLUP.hangLift, [
      [2.60, 2.46, 3.61], [2.60, 1.95, 3.61], [2.60, 0.18, 3.61],
      [2.25, 2.46, 3.61], [2.95, 2.46, 3.61],
    ]);
    expect(d).toBeGreaterThan(3.1);
  });
  it('bike: head, saddle, handlebar and flywheel in frame, rider facing the handlebar', () => {
    const d = framed('bike', 'bike', 0.64, [
      [1.75, 1.72, 3.79], [1.88, 1.13, 3.79],          // head and saddle
      [1.31, 1.23, 3.79], [1.21, 0.45, 3.79], [1.54, 0.1, 3.79],   // handlebar, flywheel, pedal low
    ]);
    expect(d).toBeGreaterThan(2.7);
  });
});

describe('exit always works + overlapping prompt choice (Danilo)', () => {
  const at = (x: number, z: number) => ({ x: CAPRERA.origin[0] + x, z: CAPRERA.origin[1] + z });
  it('exit gets him off every equipment in every state, never discarded mid-repetition', () => {
    expect(capreraExitAction('pullup')).toBe('stop');        // hanging
    expect(capreraExitAction('bike')).toBe('stop');          // any cadence
    expect(capreraExitAction('sofa')).toBe('stop');
    expect(capreraExitAction('rack', 0.4)).toBe('stop');     // still gripping the bar
    expect(capreraExitAction('rack', RACK_BAR.out)).toBe('rerack');       // ready
    expect(capreraExitAction('rack', RACK_BAR.out + 5)).toBe('rerack');   // mid-repetition: rerack, not discarded
    expect(capreraExitAction('rack', RACK_BAR.out + 5, 0.5)).toBe('wait'); // already reracking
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
