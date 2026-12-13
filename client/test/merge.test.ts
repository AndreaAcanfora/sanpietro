import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { materialKey, mergeByMaterial } from '../src/merge';

const box = (m: THREE.Material, x: number, y = 0, z = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(), m); b.position.set(x, y, z); return b; };
const worldBox = (o: THREE.Object3D) => { o.updateMatrixWorld(true); return new THREE.Box3().setFromObject(o, true); };   // precise: every vertex
const meshes = (o: THREE.Object3D) => { const l: THREE.Mesh[] = []; o.traverse((c) => { if ((c as THREE.Mesh).isMesh) l.push(c as THREE.Mesh); }); return l; };

describe('mergeByMaterial', () => {
  it('draws the parts that share a material as one mesh, where they were', () => {
    const root = new THREE.Group();
    root.position.set(100, 5, -40); root.rotation.y = 0.7; root.scale.setScalar(2);
    const a = new THREE.MeshStandardMaterial(), b = new THREE.MeshStandardMaterial();
    const sub = new THREE.Group(); sub.position.set(0, 3, 0); sub.rotation.x = 0.4;
    sub.add(box(a, 4), box(b, 6));
    root.add(box(a, 0), box(a, 2), sub, box(b, 8));
    const before = worldBox(root);
    expect(mergeByMaterial(root)).toBe(3);                   // five meshes become two
    const after = meshes(root);
    expect(after).toHaveLength(2);
    expect(after.map((m) => m.material).sort((x, y) => (x === a ? -1 : 1))).toEqual([a, b]);
    const now = worldBox(root);
    expect(now.min.distanceTo(before.min)).toBeLessThan(1e-4);
    expect(now.max.distanceTo(before.max)).toBeLessThan(1e-4);
  });

  it('leaves alone what the game moves, what is hidden, and parts that differ in their flags', () => {
    const root = new THREE.Group();
    const a = new THREE.MeshStandardMaterial();
    const wheel = box(a, 1), hidden = box(a, 2), noShadow = box(a, 3);
    hidden.visible = false;
    noShadow.castShadow = false;
    const shadows = [box(a, 4), box(a, 5)];
    for (const s of shadows) s.castShadow = true;
    root.add(wheel, hidden, noShadow, ...shadows);
    mergeByMaterial(root, { keep: [wheel, undefined] });
    expect(wheel.parent).toBe(root);
    expect(hidden.parent).toBe(root);
    expect(noShadow.parent).toBe(root);                      // alone with its flags: nothing to merge it with
    expect(shadows.every((s) => s.parent === null)).toBe(true);
    const merged = meshes(root).filter((m) => m.name.startsWith('merged'));
    expect(merged).toHaveLength(1);
    expect(merged[0].castShadow).toBe(true);
  });

  it('turns back the triangles of a mirrored part, so its faces still face out', () => {
    const root = new THREE.Group();
    const a = new THREE.MeshStandardMaterial();
    const plain = new THREE.Mesh(new THREE.PlaneGeometry(), a);           // faces +z
    const mirrored = new THREE.Mesh(new THREE.PlaneGeometry(), a);
    mirrored.position.set(5, 0, 0); mirrored.scale.set(-1, 1, 1);         // drawn by three facing +z as well
    root.add(plain, mirrored);
    mergeByMaterial(root);
    const g = meshes(root)[0].geometry;
    const p = g.attributes.position, ix = g.index!.array;
    const tri = (t: number) => [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p as THREE.BufferAttribute, ix[t * 3 + k]));
    for (let t = 0; t < ix.length / 3; t++) {
      const [v0, v1, v2] = tri(t);
      const n = new THREE.Vector3().subVectors(v1, v0).cross(new THREE.Vector3().subVectors(v2, v0));
      expect(n.z).toBeGreaterThan(0);
    }
  });

  it('merges materials that draw the same way with dedupe, never ones with code of their own', () => {
    const root = new THREE.Group();
    const m1 = new THREE.MeshStandardMaterial({ color: 0xb08954, roughness: 0.8 });
    const m2 = new THREE.MeshStandardMaterial({ color: 0xb08954, roughness: 0.8 });
    const m3 = new THREE.MeshStandardMaterial({ color: 0xb08954, roughness: 0.7 });
    const glow = new THREE.MeshStandardMaterial({ color: 0xb08954, roughness: 0.8 });
    glow.onBeforeCompile = () => {};
    expect(materialKey(m1)).toBe(materialKey(m2));
    expect(materialKey(m1)).not.toBe(materialKey(m3));
    expect(materialKey(glow)).toBe(glow.uuid);
    root.add(box(m1, 0), box(m2, 2), box(m3, 4), box(glow, 6), box(glow, 8));
    mergeByMaterial(root, { dedupe: true });
    const left = meshes(root);
    expect(left).toHaveLength(3);                            // m1+m2, m3 alone, the two glowing ones
    expect(left.filter((m) => m.material === glow)).toHaveLength(1);
  });

  it('does not merge geometries with different attributes, nor instanced or multi-material meshes', () => {
    const root = new THREE.Group();
    const a = new THREE.MeshStandardMaterial();
    const noUv = box(a, 0); noUv.geometry.deleteAttribute('uv');
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(), a, 3);
    const multi = new THREE.Mesh(new THREE.BoxGeometry(), [a, a]);
    root.add(noUv, box(a, 2), im, multi);
    mergeByMaterial(root);
    expect(meshes(root)).toHaveLength(4);
  });
});

describe('mergeByMaterial with a truncated part', () => {
  it('leaves a part with non-finite or no vertices unmerged, no NaN sphere', () => {
    const root = new THREE.Group();
    const a = new THREE.MeshStandardMaterial();
    const good = [box(a, 0), box(a, 2)];
    const nanGeo = new THREE.BoxGeometry();
    (nanGeo.getAttribute('position') as THREE.BufferAttribute).setX(0, NaN);
    const bad = new THREE.Mesh(nanGeo, a); bad.position.set(4, 0, 0);
    const empty = new THREE.Mesh(new THREE.BufferGeometry(), a);
    empty.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
    root.add(...good, bad, empty);
    expect(mergeByMaterial(root)).toBe(1);          // only the two good boxes merge
    expect(bad.parent).toBe(root);
    expect(empty.parent).toBe(root);
    for (const m of meshes(root).filter((x) => x.name.startsWith('merged'))) {
      expect(Number.isFinite(m.geometry.boundingSphere!.radius)).toBe(true);
    }
  });
});
