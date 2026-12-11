import { describe, expect, it } from 'vitest';
import { CAM_DIST, CAPRERA, camDistFor, capreraDoorFront, capreraNear, capreraSpawn } from './interior';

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
