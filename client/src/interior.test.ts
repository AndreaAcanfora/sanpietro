import { describe, expect, it } from 'vitest';
import { CAM_DIST, CAPRERA, CAPRERA_SPOTS, RACK_BAR, camDistFor, capreraBarbellAt, capreraDoorFront, capreraNear, capreraRerackAt, capreraSpawn, capreraSpot, capreraZone } from './interior';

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
    expect(capreraSpot(at(5.2, 1.9))?.id).toBe('sofa');
    expect(capreraSpot(at(3.35, 1.7))?.id).toBe('rack');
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
    // seat cushion 2 spans x 4.87..5.72, z 0.90..1.63, top 0.64 m in the model
    expect(sofa.use!.at[0]).toBeGreaterThan(4.87); expect(sofa.use!.at[0]).toBeLessThan(5.72);
    expect(sofa.use!.at[1]).toBeGreaterThan(0.9); expect(sofa.use!.at[1]).toBeLessThan(1.63);
    // the sit clip drops the hips 0.42 m: the lift puts him on the 0.64 m cushion
    expect(sofa.use!.lift).toBeGreaterThan(0.15);
    // facing square-on to the diagonal sofa towards the TV (south wall), not due south into the backrest
    const fwd = [-Math.sin(sofa.use!.heading), -Math.cos(sofa.use!.heading)];
    expect(fwd[1]).toBeGreaterThan(0.9); expect(fwd[0]).toBeLessThan(-0.25);
  });
  it('takes the barbell off the supports, squats with it, and reracks it', () => {
    const grip = capreraBarbellAt(0.4);
    expect(grip.phase).toBe('grip'); expect(grip.y).toBe(RACK_BAR.rackY); expect(grip.out).toBe(0);
    const out = capreraBarbellAt(RACK_BAR.out);
    expect(out.phase).toBe('squat'); expect(out.y).toBeCloseTo(RACK_BAR.shoulderY, 5);
    expect(out.out).toBeGreaterThan(0.4);   // stepped out of the rack with the bar
    const bottom = capreraBarbellAt(RACK_BAR.out + RACK_BAR.squatCycle / 2);
    expect(bottom.y).toBeLessThan(RACK_BAR.shoulderY - 0.4);   // the bar goes down with him
    const back = capreraRerackAt(1);
    expect(back.y).toBe(RACK_BAR.rackY); expect(back.out).toBe(0);   // back on the supports
    const rack = CAPRERA_SPOTS.find((s) => s.id === 'rack')!;
    expect(rack.use!.at).toEqual([3.43, 0.93]);   // under the racked bar's centre in the model
  });
});
