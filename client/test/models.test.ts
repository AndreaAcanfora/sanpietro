import { describe, expect, it } from 'vitest';
import { Decks } from '../src/decks';
import * as THREE from 'three';
import { distantCopy, extractEditables, modelLights, modelShapes, modelTreeClears, plainMaterial, publishedModels, tileModelTextures, type PlacedModel } from '../src/models';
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

describe('distant copies of the models', () => {
  const sphere = (m: THREE.Material, x: number) => { const s = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), m); s.position.x = x; return s; };

  it('draws the plain parts with a few shared materials, their colours in the vertices; the rest as it was', async () => {
    const scene = new THREE.Group();
    const plain = [0xb33a2a, 0xe8d8b0, 0x2a5a8a, 0x6b6b6b].map((c, i) => sphere(new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }), i * 3));
    const tex = new THREE.Texture(); tex.needsUpdate = true;
    const textured = sphere(new THREE.MeshStandardMaterial({ map: tex }), 20);
    const glass = sphere(new THREE.MeshStandardMaterial({ color: 0x223344, transparent: true, opacity: 0.4 }), 23);
    const lamp = new THREE.MeshStandardMaterial({ name: 'lamp_light' }); lamp.onBeforeCompile = () => {};
    const glowing = sphere(lamp, 26);
    scene.add(...plain, textured, glass, glowing);
    scene.updateMatrixWorld(true);
    const lo = (await distantCopy(scene))!;
    const meshes: THREE.Mesh[] = [];
    lo.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    const flat = meshes.filter((m) => (m.material as THREE.MeshStandardMaterial).vertexColors);
    expect(flat).toHaveLength(1);                            // four colours, one draw call
    expect(meshes).toHaveLength(4);                          // and the textured, the transparent, the glowing ones
    expect(meshes.map((m) => m.material)).toEqual(expect.arrayContaining([textured.material, glass.material, lamp]));
    // the red part's colour is in the merged mesh's vertices
    const col = flat[0].geometry.getAttribute('color');
    const red = new THREE.Color(0xb33a2a);
    let found = false;
    for (let i = 0; i < col.count && !found; i++) found = Math.abs(col.getX(i) - red.r) < 1e-6 && Math.abs(col.getY(i) - red.g) < 1e-6;
    expect(found).toBe(true);
    // the detailed model is untouched
    expect(plain.every((p) => p.parent === scene && !p.geometry.getAttribute('color') && p.geometry.getAttribute('uv'))).toBe(true);
  });

  it('knows a plain material', () => {
    expect(plainMaterial(new THREE.MeshStandardMaterial({ color: 0x808080 }))).toBe(true);
    expect(plainMaterial(new THREE.MeshStandardMaterial({ emissive: 0xffc27a }))).toBe(false);
    expect(plainMaterial(new THREE.MeshPhysicalMaterial())).toBe(false);
    expect(plainMaterial(new THREE.MeshStandardMaterial({ transparent: true }))).toBe(false);
  });

  it('gives a small model a distant copy too when its plain parts go into fewer calls, and none when they do not', async () => {
    const small = new THREE.Group();
    small.add(...[0xb33a2a, 0xe8d8b0, 0x2a5a8a].map((c, i) => { const b = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ color: c })); b.position.x = i * 2; return b; }));
    const lo = (await distantCopy(small))!;
    expect(lo).toBeDefined();
    let n = 0; lo.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; });
    expect(n).toBe(1);
    const one = new THREE.Group();
    one.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: new THREE.Texture() })));
    expect(await distantCopy(one)).toBeUndefined();
  });
});

describe('modelTreeClears', () => {
  const base = { slug: 's', name: 'n', x: 100, z: -200, y: 1, yaw: 0, scale: 1, author: 'a', license: 'CC0' };

  it('keeps the single radius around the origin', () => {
    expect(modelTreeClears({ ...base, clear_trees: 12 })).toEqual([{ x: 100, z: -200, r: 12 }]);
    expect(modelTreeClears(base)).toEqual([]);
  });

  it('places one circle per listed tree in the model frame, rotated with the model', () => {
    // yaw pi/2: the model's +x points north (-z), its +z east (+x)
    const m: PlacedModel = { ...base, yaw: Math.PI / 2, clear_trees: [[10, 0, 3], [0, 4, 2]] };
    const [a, b] = modelTreeClears(m);
    expect(a.x).toBeCloseTo(100); expect(a.z).toBeCloseTo(-210); expect(a.r).toBe(3);
    expect(b.x).toBeCloseTo(104); expect(b.z).toBeCloseTo(-200); expect(b.r).toBe(2);
  });
});

describe('extractEditables', () => {
  it('takes edit__<asset>__<key> nodes out with their world pose, leaves the building merged', () => {
    const scene = new THREE.Group();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.2));
    const chair = new THREE.Group(); chair.name = 'edit__chair_resin_black__sedia_0';
    chair.position.set(2, 0, 1); chair.rotation.y = 0.5;
    chair.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.8, 0.4)));
    const child = new THREE.Group(); child.name = 'edit__chair_resin_black__sedia_0__seat';
    chair.add(child);
    scene.add(wall, chair);
    const out = extractEditables(scene, { ...base, x: 100, z: 200, y: 10, yaw: Math.PI / 2 });
    expect(out).toEqual([chair]);
    expect(wall.parent).toBe(scene);
    expect(chair.parent).toBeNull();
    // yaw pi/2: local (2,1) -> world x 100+1, z 200-2
    expect(chair.position.x).toBeCloseTo(101);
    expect(chair.position.z).toBeCloseTo(198);
    expect(chair.position.y).toBeCloseTo(10);
    expect(chair.rotation.y).toBeCloseTo(Math.PI / 2 + 0.5);
  });
});
