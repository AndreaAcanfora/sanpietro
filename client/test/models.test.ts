import { describe, expect, it } from 'vitest';
import { Decks } from '../src/decks';
import * as THREE from 'three';
import { modelLights, modelShapes, publishedModels, tileModelTextures, type PlacedModel } from '../src/models';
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

describe('model decks and raised walls', () => {
  // a gallery 4 m up along the model's x0 side, its stair along z, a parapet that starts at the gallery floor
  const m: PlacedModel = {
    ...base,
    collide: [
      { deck: [0, 0, 2, 10], y: 4 },
      { deck: [2, 6, 3, 10], y: [0, 4], along: 'z' },
      { box: [2, 0, 2.1, 6], top: 5, bottom: 4 },
    ],
  };

  it('galleries are floors above the ground: one walks under them, and steps onto them from the stair', () => {
    const { decks, raises } = modelShapes(m);
    expect(raises).toEqual([]);
    const d = new Decks();
    d.set('m', decks);
    expect(d.floorAt(101, 203, 10)).toBe(-Infinity);         // on the ground below the gallery: no floor of the model
    expect(d.floorAt(101, 203, 14)).toBeCloseTo(14);          // on the gallery
    expect(d.floorAt(102.5, 208, 11.9)).toBeCloseTo(12);      // half way up the stair (y 0 at z0 = 6, 4 at z1 = 10)
    expect(d.floorAt(102.5, 206.1, 10)).toBeCloseTo(10.1);      // the foot of the stair, a step from the ground
  });

  it('a wall with a bottom is above the walkers under it', () => {
    const { segments } = modelShapes(m);
    expect(segments).toHaveLength(4);
    expect(segments[0]).toMatchObject({ top: 15, bottom: 14 });
    const plain = modelShapes({ ...base, collide: [{ box: [0, 0, 1, 1], top: 2 }] }).segments[0];
    expect('bottom' in plain).toBe(false);
  });

  it('a flight turns with the model', () => {
    const { decks } = modelShapes({ ...m, yaw: Math.PI / 2 });
    const d = new Decks();
    d.set('m', decks);
    // model (2.5, 8) -> world (100 + 8, 200 - 2.5): half way up
    expect(d.floorAt(108, 197.5, 11.9)).toBeCloseTo(12);
  });
});

describe('publishedModels', () => {
  it('drops the old bank palazzo superseded by bar_napoleone_palazzo, geometry and collisions', () => {
    const old: PlacedModel = { ...base, slug: 'via_garibaldi_palazzo_banca', collide: [{ box: [-7.4, -8, 7.4, 8], top: 15.8 }] };
    const kept = publishedModels([old, { ...base, slug: 'bar_napoleone_palazzo' }]);
    expect(kept.map((m) => m.slug)).toEqual(['bar_napoleone_palazzo']);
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

describe('tileModelTextures', () => {
  it('repeats model maps so metre-scale UVs tile instead of clamping to one edge texel', () => {
    const mat = new THREE.MeshStandardMaterial({ name: 'piazza_cubetti', map: new THREE.Texture() });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    tileModelTextures(mesh);
    expect(mat.map?.wrapS).toBe(THREE.RepeatWrapping);
    expect(mat.map?.wrapT).toBe(THREE.RepeatWrapping);
  });
});
