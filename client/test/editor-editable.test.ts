import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Trees } from '../src/details';
import { cloneObject, hasRealMeshes } from '../src/editor';
import { buildCatalog } from '../src/editor-catalog';

// Andrea, 2026-12-14: a duplicated white chair came out black, and a floating
// generated bush could not be removed. The duplicate clones the source object's
// own meshes; the bush is hidden by key, and stays out of the inventory.
describe('duplicate clone', () => {
  it('keeps the exact materials and colours of a white chair and a textured object', () => {
    const chair = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.6 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 0.5), white);
    mesh.userData.edit = { key: 'm:bar_sud:sedia_grigia_0', asset: 'chair_resin_black' };
    chair.add(mesh);
    const copy = cloneObject(chair);
    const copied = copy.children[0] as THREE.Mesh;
    expect((copied.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xf2f2ee);   // white stays white
    expect(copied.geometry).toBe(mesh.geometry);
    expect(copied.userData.edit).toBeUndefined();

    const tex = new THREE.Texture();
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.1),
      new THREE.MeshStandardMaterial({ color: 0xc0392b, map: tex }));
    const signCopy = cloneObject(sign) as THREE.Mesh;
    const m = signCopy.material as THREE.MeshStandardMaterial;
    expect(m.color.getHex()).toBe(0xc0392b);
    expect(m.map).toBe(tex);                                                                  // texture carried too
  });

  it('an instanced proxy has no meshes of its own to clone', () => {
    const proxy = new THREE.Group();
    const bounds = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ visible: false }));
    bounds.visible = false;
    proxy.add(bounds);
    expect(hasRealMeshes(proxy)).toBe(false);
    expect(hasRealMeshes(cloneObject(proxy))).toBe(false);
  });
});

describe('generated trees and shrubs in the editor', () => {
  const trees = () => {
    const t = new Trees({ chunk: 1000, walls: [], trees: [] });
    const chunk = {
      key: '3_0', n: 3,
      x: new Float32Array([3460.5, 3465, 3400]), z: new Float32Array([-680.5, -690, -600]),
      y: new Float32Array([1.3, 1, 1]), h: new Float32Array([2.9, 6, 2]), r: new Float32Array([1.5, 2.5, 1]),
      col: new Uint8Array(9), cls: new Uint8Array([1, 1, 0]), rgb: new Float32Array(9), seed: new Float32Array(3),
    };
    (t as unknown as { chunks: Map<string, unknown> }).chunks.set('3_0', chunk);
    return t;
  };

  it('finds the floating bush near the player, by stable key', () => {
    const near = trees().nearby(3458, -678, 12);
    expect(near.map((t) => t.key)).toContain('tree:3_0:0');
    expect(near.find((t) => t.key === 'tree:3_0:0')).toMatchObject({ cls: 1, x: 3460.5, z: -680.5 });
  });

  it('a removed instance is gone from nearby and comes back when restored', () => {
    const t = trees();
    t.setHidden(['tree:3_0:0']);
    expect(t.nearby(3458, -678, 12).map((x) => x.key)).not.toContain('tree:3_0:0');
    t.setHidden([]);
    expect(t.nearby(3458, -678, 12).map((x) => x.key)).toContain('tree:3_0:0');
    t.setHidden(['not-a-tree', 'tree:bad']);   // junk keys are ignored, not fatal
  });

  it('the generated bush is not in the placeable inventory', () => {
    const catalog = buildCatalog([{ name: 'cafe_chair' }, { name: 'pot_topiary' }]);
    expect(catalog.map((e) => e.name)).not.toContain('cespuglio');
    expect(catalog.map((e) => e.name)).not.toContain('albero');
  });
});
