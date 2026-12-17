import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { partsOf, propCell, PropInstances } from '../src/instances';

function template() {
  const hi = new THREE.Group(); hi.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial()));
  const lo = new THREE.Group(); lo.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial()));
  return { hi: partsOf(hi, true), lo: partsOf(lo, false), box: new THREE.Box3().setFromObject(hi) };
}

describe('instanced library objects', () => {
  it('draws copies as instances, by level of detail, hides what is hidden, follows what moves', () => {
    const scene = new THREE.Scene(), inst = new PropInstances(), t = template();
    scene.add(inst.group);
    const area = new THREE.Group(); scene.add(area);
    const near = inst.proxy('box', t), far = inst.proxy('box', t), hidden = inst.proxy('box', t);
    near.position.set(10, 0, 10); far.position.set(50, 0, 10); hidden.position.set(12, 0, 10); hidden.visible = false;
    area.add(near, far, hidden);
    scene.updateMatrixWorld(true);
    inst.update(0.3, new THREE.Vector3(10, 1.6, 12));
    inst.update(0.3, new THREE.Vector3(10, 1.6, 12));
    const meshes = inst.group.children as THREE.InstancedMesh[];
    const counts = meshes.map((m) => m.count).sort();
    expect(counts).toEqual([1, 1]);                            // one near (full model), one far (light copy)
    expect(inst.stats.instances).toBe(3);
    // the proxy keeps the asset's size for the editor (colliders, highlight)
    expect(new THREE.Box3().setFromObject(near).getSize(new THREE.Vector3()).y).toBeCloseTo(2, 3);
    // carried: the instance follows in the next frame
    near.position.x = 11; scene.updateMatrixWorld(true);
    inst.update(0.01, new THREE.Vector3(10, 1.6, 12));
    const hi = meshes[0];                                     // the full model level
    const m = new THREE.Matrix4(); hi.getMatrixAt(0, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).x).toBeCloseTo(11, 5);
  });

  it('groups copies in cells of propCell metres', () => {
    const count = (cell: number) => {
      propCell.value = cell;
      const scene = new THREE.Scene(), inst = new PropInstances(), t = template();
      scene.add(inst.group);
      const a = inst.proxy('box', t), b = inst.proxy('box', t);
      a.position.set(10, 0, 10); b.position.set(110, 0, 10);
      scene.add(a, b);
      scene.updateMatrixWorld(true);
      inst.update(0.3, new THREE.Vector3(10, 1.6, 12));
      return inst.stats.cells;
    };
    try {
      expect(count(64)).toBe(2);
      expect(count(192)).toBe(1);
    } finally { propCell.value = 64; }
  });
});
