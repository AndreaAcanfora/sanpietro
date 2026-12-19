import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { UNIFORM, dressOfficer } from './uniform';

/** a stand-in for the manager model: same bone names, armature scaled 0.01
 * like the GLB, bones at their standing heights (model faces +z) */
function fakeManager() {
  const model = new THREE.Group();
  const armature = new THREE.Group(); armature.scale.setScalar(0.01); model.add(armature);
  const bone = (name: string, x: number, y: number, z = 0) => {
    const b = new THREE.Bone(); b.name = name;
    b.position.set(x * 100, y * 100, z * 100); armature.add(b); return b;
  };
  bone('Hips', 0, 0.96); bone('Spine02', 0, 1.3); bone('Head', 0, 1.52);
  for (const side of [1, -1]) {
    const leg = side > 0 ? 'Left' : 'Right';
    bone(`${leg}UpLeg`, side * 0.082, 0.87); bone(`${leg}Leg`, side * 0.085, 0.5);
  }
  return model;
}
const world = (model: THREE.Object3D, name: string) => {
  model.updateMatrixWorld(true);
  const o = model.getObjectByName(name)!;
  return o.getWorldPosition(new THREE.Vector3());
};

describe('Carabiniere uniform (owner photo 19 Dec 2026)', () => {
  it('cap sits on the 1.70 m head, not floating above it', () => {
    const m = fakeManager(); dressOfficer(m);
    expect(world(m, 'uniform-cap').y).toBeCloseTo(UNIFORM.capY, 2);
    expect(UNIFORM.capY).toBeLessThan(1.66);
  });
  it('red banda on the outer seam of each leg, turning with the body', () => {
    const m = fakeManager(); dressOfficer(m);
    for (const name of ['uniform-stripe-thigh', 'uniform-stripe-shin']) {
      const xs = m.children.length; void xs;
      const found: THREE.Object3D[] = [];
      m.traverse((o) => { if (o.name === name) found.push(o); });
      expect(found.length).toBe(2);
      const pts = found.map((o) => { m.updateMatrixWorld(true); return o.getWorldPosition(new THREE.Vector3()); });
      // one on each side (|x| = the outer seam), never in front of the legs
      expect(pts.map((p) => Math.sign(p.x)).sort()).toEqual([-1, 1]);
      for (const p of pts) expect(Math.abs(p.x)).toBeCloseTo(UNIFORM.stripeX, 2);
    }
    // turned to face west, the stripes are still on her sides, not her front:
    // the old root-hung sticks stayed put and ended up in front of her legs
    m.rotation.y = Math.PI / 2;
    const p = world(m, 'uniform-stripe-thigh');
    expect(Math.abs(p.z)).toBeCloseTo(UNIFORM.stripeX, 1);
    expect(Math.abs(p.x)).toBeLessThan(0.06);
  });
  it('no white ring: the belt is dark, thin and waist-sized; white is the chest strap', () => {
    const m = fakeManager(); dressOfficer(m);
    const belt = m.getObjectByName('uniform-belt') as THREE.Mesh;
    const mat = belt.material as THREE.MeshStandardMaterial;
    expect(mat.color.getHex()).not.toBe(0xf2f2f2);
    expect((belt.geometry as THREE.CylinderGeometry).parameters.openEnded).toBe(true);
    expect((belt.geometry as THREE.CylinderGeometry).parameters.radiusTop).toBeLessThan(0.18);
    expect(world(m, 'uniform-belt').y).toBeCloseTo(UNIFORM.beltY, 2);
    const strap = world(m, 'uniform-bandoliera');
    expect(strap.y).toBeGreaterThan(1.1);          // across the chest
    expect(strap.z).toBeGreaterThan(0.1);          // on the front of the jacket
  });
});
