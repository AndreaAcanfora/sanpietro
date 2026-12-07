import { describe, expect, it } from 'vitest';
import { modelLights, modelShapes, type PlacedModel } from '../src/models';
import { raiseAt } from '../src/terrain';

const base: PlacedModel = { slug: 't', name: 't', x: 100, z: 200, y: 10, yaw: 0, scale: 1, author: 'a', license: 'CC0' };

describe('modelShapes', () => {
  it('a box becomes four walls at the model place, with the top above the model origin', () => {
    const { segments, raises } = modelShapes({ ...base, collide: [{ box: [-1, -2, 1, 2], top: 3 }] });
    expect(raises).toEqual([]);
    expect(segments).toHaveLength(4);
    expect(segments[0]).toMatchObject({ x0: 99, z0: 198, x1: 101, z1: 198, top: 13 });
  });

  it('turns with the model like three.js rotation.y (yaw)', () => {
    // a quarter turn: the model's +x points to world -z (north)
    const { segments } = modelShapes({ ...base, yaw: Math.PI / 2, collide: [{ poly: [[0, 0], [4, 0], [0, 1]], top: 1 }] });
    expect(segments[0].x1).toBeCloseTo(100);
    expect(segments[0].z1).toBeCloseTo(196);
    expect(segments).toHaveLength(3);
  });

  it('scales shapes and heights', () => {
    const { segments } = modelShapes({ ...base, scale: 2, collide: [{ box: [0, 0, 1, 1], top: 2 }] });
    expect(segments[0]).toMatchObject({ x1: 102, top: 14 });
  });

  it('floors become flat platforms, the highest step found first', () => {
    const { raises } = modelShapes({ ...base, collide: [{ floor: [-3, -3, 3, 3], h: 0.2 }, { floor: [-2, -2, 2, 2], h: 0.4 }] });
    expect(raises.map((r) => r.h)).toEqual([0.4, 0.2]);
    const rs = raises.map((r) => {
      const xs = r.ring.map((p) => p[0]), zs = r.ring.map((p) => p[1]);
      return { ...r, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] as [number, number, number, number] };
    });
    // standing height = terrain y + raiseAt: on the top step, on the lower step, outside
    expect(9.8 + raiseAt(rs, 100, 200, 9.8)).toBeCloseTo(10.4);
    expect(9.8 + raiseAt(rs, 102.5, 200, 9.8)).toBeCloseTo(10.2);
    expect(raiseAt(rs, 104, 200, 9.8)).toBe(0);
    expect(9.9 + raiseAt(rs, 97.1, 197.1, 9.9)).toBeCloseTo(10.2);   // the far corner too
  });
});

describe('modelLights', () => {
  it('places the lamps of a model like its collide shapes, heights above the origin', () => {
    expect(modelLights(base)).toEqual([]);
    const [a] = modelLights({ ...base, yaw: Math.PI / 2, lights: [[2, 3.5, 0]] });
    expect(a.x).toBeCloseTo(100);
    expect(a.z).toBeCloseTo(198);
    expect(a.y).toBeCloseTo(13.5);
  });
});
