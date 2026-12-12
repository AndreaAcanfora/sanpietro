import { describe, expect, it } from 'vitest';
import { BIKE, CAM_DIST, CAPRERA, CAPRERA_SPOTS, PULLUP, RACK_BAR, camDistFor, capreraBarbellAt, capreraBikeCadence, capreraCamPose, capreraDoorFront, capreraNear, capreraPedalRate, capreraPullupAt, capreraRerackAt, capreraSpawn, capreraSpot, capreraZone } from './interior';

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
    expect(capreraSpot(at(6.4, 2.35))?.id).toBe('sofa');
    expect(capreraSpot(at(3.63, 1.55))?.id).toBe('rack');
    expect(capreraSpot(at(1.5, 3.2))?.id).toBe('bike');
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
    // seat cushion 2 spans x 6.26..7.15, z 1.32..2.12, top 0.64 m in the relayout model
    expect(sofa.use!.at[0]).toBeGreaterThan(6.26); expect(sofa.use!.at[0]).toBeLessThan(7.15);
    expect(sofa.use!.at[1]).toBeGreaterThan(1.32); expect(sofa.use!.at[1]).toBeLessThan(2.12);
    // the sit clip drops the hips 0.42 m: the lift puts him on the 0.64 m cushion
    expect(sofa.use!.lift).toBeGreaterThan(0.15);
    // facing square-on to the diagonal sofa towards the TV (south wall), not due south into the backrest
    const fwd = [-Math.sin(sofa.use!.heading), -Math.cos(sofa.use!.heading)];
    expect(fwd[1]).toBeGreaterThan(0.8); expect(fwd[0]).toBeLessThan(-0.35);   // towards the TV at 6.6,3.6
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
    expect(bottom.y).toBeLessThan(RACK_BAR.shoulderY - 0.4);   // the bar goes down with him
    // the repetition ends back at ready, ready for the next press
    expect(capreraBarbellAt(RACK_BAR.out + 3, RACK_BAR.squatCycle).phase).toBe('ready');
    const back = capreraRerackAt(1);
    expect(back.y).toBe(RACK_BAR.rackY); expect(back.out).toBe(0);   // back on the supports
    const rack = CAPRERA_SPOTS.find((s) => s.id === 'rack')!;
    expect(rack.use!.at).toEqual([3.63, 0.68]);   // under the racked bar's centre (D02) in the model
  });
});

describe('activity cameras (Danilo: whole character, sofa views)', () => {
  const rack = CAPRERA_SPOTS.find((s) => s.id === 'rack')!;
  const sofa = CAPRERA_SPOTS.find((s) => s.id === 'sofa')!;
  const world = (spot: typeof rack, lift = 0) => ({ x: CAPRERA.origin[0] + spot.use!.at[0],
    y: CAPRERA.floorY + 1.7 + lift, z: CAPRERA.origin[1] + spot.use!.at[1] });
  it('frames the whole squatting character and barbell from in front-side, inside the room', () => {
    const pos = world(rack);
    // stepped out of the rack towards the TV, as in update()
    pos.z += 0.52;   // stepped south out of the rack
    const pose = capreraCamPose('squat', pos, rack.use!.heading);
    const dist = Math.hypot(pose.cam[0] - pos.x, pose.cam[2] - pos.z);
    expect(dist).toBeGreaterThan(2.2);   // far enough for head-to-feet plus the bar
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
});

describe('pull-ups and bike workout (Danilo, 12 December)', () => {
  const at = (x: number, z: number) => ({ x: CAPRERA.origin[0] + x, z: CAPRERA.origin[1] + z });
  it('hangs him from the wall bar opposite the rack, one pull-up per shoot press', () => {
    expect(capreraSpot(at(2.6, 2.95))?.id).toBe('pullup');
    const bar = CAPRERA_SPOTS.find((s) => s.id === 'pullup')!;
    // C06 wall bar spans x 2.21..2.98 at z 3.62, y 2.46, on the south wall opposite the rack (z 0.68)
    expect(bar.use!.at[0]).toBeGreaterThan(2.21); expect(bar.use!.at[0]).toBeLessThan(2.98);
    expect(bar.use!.at[1]).toBeCloseTo(3.62, 1);
    expect(bar.use!.lift).toBeGreaterThan(0.2);   // feet clear of the floor while hanging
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
    expect(Math.hypot(pose.cam[0] - pos.x, pose.cam[2] - pos.z)).toBeGreaterThan(2.4);
    expect(pose.cam[2] - CAPRERA.origin[1]).toBeGreaterThan(0);
    expect(pose.cam[2] - CAPRERA.origin[1]).toBeLessThan(3.62);   // room side, not through the south wall
    expect(pose.cam[1]).toBeLessThan(CAPRERA.floorY + CAPRERA.ceiling - 0.25);
  });
  it('builds bike cadence with repeated presses and coasts down when he stops', () => {
    expect(capreraSpot(at(1.5, 3.2))?.id).toBe('bike');
    const bike = CAPRERA_SPOTS.find((s) => s.id === 'bike')!;
    // saddle C03 x 1.73..2.06 top y 1.13 z 3.79, right of the pull-up bar facing it; he faces the handlebar
    expect(bike.use!.at[0]).toBeGreaterThan(1.73); expect(bike.use!.at[0]).toBeLessThan(2.06);
    expect(bike.use!.at[0]).toBeLessThan(2.21);   // right of the bar as you face the south wall
    const fwd = [-Math.sin(bike.use!.heading), -Math.cos(bike.use!.heading)];
    expect(fwd[0]).toBeLessThan(-0.9);   // towards the handlebar/flywheel, west
    let rpm = 0;
    for (let i = 0; i < 10; i++) rpm = capreraBikeCadence(rpm, 0.4, 1);   // pressing ~2.5x a second
    expect(rpm).toBeGreaterThan(70);   // a real workout cadence builds up
    expect(rpm).toBeLessThanOrEqual(BIKE.maxRpm);
    const fast = rpm;
    for (let i = 0; i < 25; i++) rpm = capreraBikeCadence(rpm, 0.4, 0);   // 10 s without pressing
    expect(rpm).toBeLessThan(fast * 0.2);   // coasts down towards a stop
    expect(capreraBikeCadence(0, 1, 0)).toBe(0);   // no presses, no pedalling by itself
    expect(capreraPedalRate(0)).toBe(0);
    expect(capreraPedalRate(BIKE.clipRpm)).toBe(1);
    expect(capreraPedalRate(BIKE.maxRpm)).toBeGreaterThan(2);   // legs really spin up
    // side camera: whole rider in shot, inside the room
    const pos = { x: CAPRERA.origin[0] + bike.use!.at[0], y: CAPRERA.floorY + 1.7 + bike.use!.lift!,
      z: CAPRERA.origin[1] + bike.use!.at[1] };
    const pose = capreraCamPose('bike', pos, bike.use!.heading);
    expect(Math.hypot(pose.cam[0] - pos.x, pose.cam[2] - pos.z)).toBeGreaterThan(2.2);
    expect(pose.cam[2] - CAPRERA.origin[1]).toBeGreaterThan(0);
    expect(pose.cam[2] - CAPRERA.origin[1]).toBeLessThan(4.24);
  });
});
