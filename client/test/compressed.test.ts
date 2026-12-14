import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Document, NodeIO } from '@gltf-transform/core';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
// @ts-expect-error plain .mjs helper at the repository root, no types
import { compressGlb } from '../../scripts/compress_glb.mjs';
import { wallSegments } from '../src/details';
import { hideTriangles } from '../src/buildings';

/**
 * A walls chunk as pipeline/build_details.py writes it (POSITION, NORMAL, COLOR_0 as bytes whose alpha is the kind,
 * TEXCOORD_0, indexed), with walls of every kind: the build now publishes the walls, the hero areas and the building
 * chunks compressed (vite.config.ts), and the game reads them back (colliders, cuts under the models, the paving's
 * surfaces), so the compressed file must read back the same.
 */
async function wallsChunk(): Promise<Uint8Array> {
  const doc = new Document(), buf = doc.createBuffer();
  const pos: number[] = [], nrm: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
  const kinds = [255, 200, 128, 51, 160];                         // solid kinds and one that is not (0.63)
  let k = 0;
  for (let i = 0; i < 40; i++) {
    for (let j = 0; j < 40; j++, k++) {
      const x = i * 7 + (j % 3), z = j * 6 + (i % 4), dx = 3 + (k % 5), h = 0.8 + (k % 7) * 0.2, a = kinds[k % kinds.length];
      const base = pos.length / 3;
      // a vertical face and the wall's flat top
      pos.push(x, 0, z, x + dx, 0, z, x + dx, h, z, x, h, z, x, h, z, x + dx, h, z, x + dx, h, z - 0.5, x, h, z - 0.5);
      for (let v = 0; v < 8; v++) { nrm.push(0, v < 4 ? 0 : 1, v < 4 ? 1 : 0); col.push(120 + (k % 90), 110, 100, a); uv.push(v & 1, (v >> 1) & 1); }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3, base + 4, base + 5, base + 6, base + 4, base + 6, base + 7);
    }
  }
  const acc = (type: 'VEC2' | 'VEC3' | 'VEC4' | 'SCALAR', a: ArrayLike<number>, T: Float32ArrayConstructor | Uint8ArrayConstructor | Uint32ArrayConstructor) =>
    doc.createAccessor().setType(type).setArray(new T(a as number[])).setBuffer(buf);
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', acc('VEC3', pos, Float32Array)).setAttribute('NORMAL', acc('VEC3', nrm, Float32Array))
    .setAttribute('COLOR_0', acc('VEC4', col, Uint8Array).setNormalized(true)).setAttribute('TEXCOORD_0', acc('VEC2', uv, Float32Array))
    .setIndices(acc('SCALAR', idx, Uint32Array)).setMaterial(doc.createMaterial('walls'));
  doc.createScene().addChild(doc.createNode('walls').setMesh(doc.createMesh('walls').addPrimitive(prim)));
  return new NodeIO().writeBinary(doc);
}

const parse = (b: Uint8Array) => new Promise<THREE.Mesh>((ok, fail) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, '', (g) => {
    let mesh: THREE.Mesh | undefined;
    g.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; });
    ok(mesh!);
  }, fail));
const segments = (m: THREE.Mesh) => wallSegments(m.geometry.getAttribute('position') as THREE.BufferAttribute,
  m.geometry.getAttribute('color') as THREE.BufferAttribute, m.geometry.getIndex(), 2000, -1000)
  .map((s) => [s.x0, s.z0, s.x1, s.z1, s.top].map((v) => v.toFixed(3)).join(',')).sort();
/** the kind (colour alpha) of every triangle: what the paving's surface patches read */
const kinds = (m: THREE.Mesh) => {
  const ix = m.geometry.getIndex()!, c = m.geometry.getAttribute('color');
  const out: number[] = [];
  for (let t = 0; t < ix.count; t += 3) out.push(Math.round(c.getW(ix.getX(t)) * 255));
  return out.sort((a, b) => a - b);
};

describe('the walls, hero areas and buildings published compressed', () => {
  it('read back the same: colliders, cuts under the models, kinds of surface', async () => {
    const original = await wallsChunk();
    const packed: Uint8Array | undefined = await compressGlb(original);
    expect(packed).toBeDefined();
    expect(packed!.length).toBeLessThan(original.length);
    const [a, b] = await Promise.all([parse(original), parse(packed!)]);
    expect(segments(a).length).toBeGreaterThan(1000);
    expect(segments(b)).toEqual(segments(a));
    expect(kinds(b)).toEqual(kinds(a));
    const ring: [number, number][] = [[2050, -980], [2150, -980], [2150, -880], [2050, -880]];
    expect(hideTriangles(b.geometry, 2000, -1000, [ring])).toBe(hideTriangles(a.geometry, 2000, -1000, [ring]));
  }, 120_000);
});
