import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { hideSegments, hideTriangles, inHideRing, type HideRing } from '../src/buildings';
import { modelHideBoxes, type PlacedModel } from '../src/models';

// A community model that replaces a generated building (the Cine Teatro Cavallera) hides the old textured
// building in the client until a world release rebuilds the buildings without it: the published world
// still contains it, walls, shader windows, roof and collision outline.
const box: HideRing = [[3338.4, -424.2], [3379.9, -424.2], [3379.9, -403.4], [3338.4, -403.4]];

describe('hiding a replaced building', () => {
  it('the hide ring contains the footprint, not the street beside it', () => {
    expect(inHideRing(3359.2, -413.8, box)).toBe(true);
    expect(inHideRing(3330, -413.8, box)).toBe(false);
    expect(inHideRing(3359.2, -430, box)).toBe(false);
  });

  it('drops the old building triangles, keeps the neighbour', () => {
    // chunk-local positions (chunk 3_0 sits at x +3000): one wall triangle of the replaced building
    // (centre inside the ring) and one of a building across the street
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      338.5, 0, -424, 379.8, 0, -424, 379.8, 14, -424, // replaced building wall
      300, 0, -424, 320, 0, -424, 320, 9, -424, // neighbour wall
    ]), 3));
    g.setIndex([0, 1, 2, 3, 4, 5]);
    expect(hideTriangles(g, 3000, 0, [box])).toBe(1);
    expect(Array.from(g.getIndex()!.array)).toEqual([3, 4, 5]);
    // no hide boxes: nothing dropped
    expect(hideTriangles(g, 3000, 0, [])).toBe(0);
  });

  it('drops the hero facade-detail mesh too (non-indexed triangle soup)', () => {
    // hero/<id>.glb geometry is local to the hero centre and may be non-indexed:
    // Bar Napoleone's facade skin/windows/balconies stood over the palazzo model
    // because only the building chunk was filtered (owner, 2026-12-12)
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      -20, 0, -10, 20, 0, -10, 20, 16, -10, // replaced facade, centre in the ring
      -60, 0, -10, -40, 0, -10, -40, 9, -10, // neighbour facade
    ]), 3));
    expect(hideTriangles(g, 3359.2, -403.8, [box])).toBe(1);
    expect(Array.from(g.getIndex()!.array)).toEqual([3, 4, 5]);
  });

  it('keeps the attached neighbour whose triangles only touch the ring', () => {
    // bar south of Via Garibaldi (owner photos 2026-12-14): the attached
    // neighbour shares the party wall, so its big roof/wall triangles have
    // vertices and edge midpoints inside the hide ring while most of the
    // building stands outside it. Dropping those erased the whole body and
    // left floating balconies; only a triangle mostly inside is replaced.
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      3300, 15, -424, 3450, 15, -390, 3450, 15, -424, // neighbour roof touching the ring
      3340, 0, -420, 3380, 0, -420, 3380, 0, -400, // mostly inside, centroid outside
    ]), 3));
    g.setIndex([0, 1, 2, 3, 4, 5]);
    expect(hideTriangles(g, 0, 0, [box])).toBe(1);
    expect(Array.from(g.getIndex()!.array)).toEqual([0, 1, 2]);
  });

  it('drops a wall triangle whose vertices sit in different hide boxes, centroid in the gap', () => {
    // bar south of Via Garibaldi (owner photo 2026-12-14): the generated
    // north wall is one long triangle from the east corner to the west
    // corner; the tiled hide boxes cover both ends but its centroid falls
    // in the diagonal gap between them, so it stayed as a beige strip
    // across the salmon wall. Every vertex inside = wholly replaced.
    // The attached neighbour shares the party wall and has only some
    // vertices inside: it must stay whole.
    const east: HideRing = [[3393, -682], [3403, -682], [3403, -672], [3393, -672]];
    const west: HideRing = [[3376, -684], [3386, -684], [3386, -674], [3376, -674]];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      3401.5, 0, -679.5, 3380, 0, -680.1, 3380, 12.4, -680.1, // replaced north wall, centroid in the gap
      3380, 0, -680.1, 3370, 0, -660, 3370, 12, -660, // attached neighbour touching the ring
    ]), 3));
    g.setIndex([0, 1, 2, 3, 4, 5]);
    expect(hideTriangles(g, 0, 0, [east, west])).toBe(1);
    expect(Array.from(g.getIndex()!.array)).toEqual([3, 4, 5]);
  });

  it('drops the replaced building collision outline, keeps the neighbour', () => {
    const segs = [
      { x0: 3338.5, z0: -424, x1: 3379.8, z1: -424, top: 16.8 },
      { x0: 3379.8, z0: -424, x1: 3379.8, z1: -403.6, top: 16.8 },
      { x0: 3300, z0: -424, x1: 3320, z1: -424, top: 9 },
    ];
    expect(hideSegments(segs, [box])).toEqual([segs[2]]);
    expect(hideSegments(segs, [])).toEqual(segs);
  });

  it('model hide boxes follow the model transform', () => {
    const m: PlacedModel = {
      slug: 'm', name: 'm', x: 100, z: -50, y: 0, yaw: Math.PI / 2, scale: 1, author: 'a', license: 'CC0',
      hide: [[0, 0, 2, 1]],
    };
    const [ring] = modelHideBoxes(m);
    // three.js rotation.y = +90 degrees turns +x to -z (as modelShapes and pipeline model_outlines)
    expect(ring[1][0]).toBeCloseTo(100);
    expect(ring[1][1]).toBeCloseTo(-52);
    expect(modelHideBoxes({ ...m, hide: undefined })).toEqual([]);
  });
});

describe('the facade shader (audit D-001/D-002)', () => {
  it('the injected fragment is brace-balanced and decodes every wall code build_facades.py writes', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/buildings.ts', import.meta.url), 'utf8');
    const frag = src.match(/replace\('#include <color_fragment>', `([\s\S]*?)`\)/)?.[1] ?? '';
    expect(frag.length).toBeGreaterThan(1000);
    // an unbalanced brace here compiles to nothing in WebGL and every building vanishes,
    // with no page error: count them (the fragment opens no scope of its own)
    expect(frag.split('{').length).toBe(frag.split('}').length);
    for (const code of ['221.0', '187.0', '230.0', '196.0', '162.0', '103.0']) expect(frag).toContain(code);
  });
});
