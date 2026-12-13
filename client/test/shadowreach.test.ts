import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SHADOW_NEAR, shadowReach, ShadowReach } from '../src/shadowreach';

const caster = (size: number, x: number) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshStandardMaterial());
  m.position.set(x, 0, 0); m.castShadow = true; m.updateMatrixWorld();
  return m;
};

describe('shadows by distance', () => {
  it('reaches farther for bigger things, never under SHADOW_NEAR', () => {
    expect(shadowReach(0.1)).toBe(SHADOW_NEAR);
    expect(shadowReach(2)).toBeGreaterThan(shadowReach(1));
    expect(shadowReach(5)).toBeGreaterThan(240);            // a building: as far as the shadow map goes
  });

  it('a small thing casts its shadow near the camera only, a big one far away too', () => {
    const scene = new THREE.Scene();
    const sign = caster(0.4, 60), house = caster(12, 150), near = caster(0.4, 10);
    scene.add(sign, house, near);
    scene.updateMatrixWorld(true);
    const s = new ShadowReach();
    s.watch(scene);
    const cam = new THREE.Vector3(0, 1.7, 0);
    s.update(1, cam);
    expect(sign.castShadow).toBe(false);
    expect(near.castShadow).toBe(true);
    expect(house.castShadow).toBe(true);
    cam.set(55, 1.7, 0);                                      // walked up to the sign
    s.update(1, cam);
    expect(sign.castShadow).toBe(true);
  });

  it('leaves alone what casts no shadow, instanced meshes, and a caster its own code turned off', () => {
    const scene = new THREE.Scene();
    const none = caster(0.4, 5); none.castShadow = false;
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 2);
    im.castShadow = true; im.position.set(500, 0, 0);
    const door = caster(0.4, 5);
    scene.add(none, im, door);
    scene.updateMatrixWorld(true);
    const s = new ShadowReach();
    s.watch(scene);
    const cam = new THREE.Vector3(0, 1.7, 0);
    s.update(1, cam);
    expect(s.count).toBe(1);
    expect(none.castShadow).toBe(false);
    expect(im.castShadow).toBe(true);
    door.castShadow = false;                                 // its own code: no shadow now
    s.update(1, cam.set(1, 1.7, 0));
    expect(door.castShadow).toBe(false);
    door.castShadow = true;                                  // and back
    s.update(1, cam.set(2, 1.7, 0));
    expect(door.castShadow).toBe(true);
  });

  it('gives a caster back its shadow when it leaves the scene, and when turned off', () => {
    const scene = new THREE.Scene();
    const far = caster(0.4, 200);
    scene.add(far);
    scene.updateMatrixWorld(true);
    const s = new ShadowReach();
    s.watch(scene);
    s.update(1, new THREE.Vector3());
    expect(far.castShadow).toBe(false);
    s.enabled = false;
    s.update(1, new THREE.Vector3(0, 0, 3));
    expect(far.castShadow).toBe(true);
    s.enabled = true;
    s.update(1, new THREE.Vector3(0, 0, 6));
    expect(far.castShadow).toBe(false);
    scene.remove(far);
    s.update(1, new THREE.Vector3(0, 0, 9));
    expect(far.castShadow).toBe(true);
    expect(s.count).toBe(0);
  });
});
