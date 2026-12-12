import { describe, expect, it } from 'vitest';
import { CAM_DIST, CAPRERA, CAPRERA_SPOTS, camDistFor, capreraDoorFront, capreraNear, capreraSpawn, capreraSpot, capreraZone } from './interior';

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
    expect(capreraSpot(at(3.5, 1.7))?.id).toBe('rack');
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
