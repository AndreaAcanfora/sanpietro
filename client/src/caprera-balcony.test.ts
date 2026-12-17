import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BALCONY_ALONG, BALCONY_OUT, CAPRERA_BALCONY, CapreraBalconyGuy, balconyPoint } from './caprera-balcony';

/** world position of a named part, back in the balcony frame (x along the facade
 * from its centre, y up from the slab, z out towards the street) */
function local(guy: CapreraBalconyGuy, name: string): THREE.Vector3 {
  guy.group.updateMatrixWorld(true);
  const o = guy.group.getObjectByName(name);
  expect(o, name).toBeTruthy();
  return guy.group.worldToLocal(o!.getWorldPosition(new THREE.Vector3()));
}

describe('the guy on the Via Caprera 51a balcony', () => {
  it('stands on the real balcony of the left facade, feet on the slab behind the railing', () => {
    const guy = new CapreraBalconyGuy();
    // the balcony centre of caprera.json: edge 5->6, s 0.95..3.85, slab 3.92 m over 17.619 m
    const c = balconyPoint(CAPRERA_BALCONY.centreS, 0, 0);
    expect(guy.group.position.x).toBeCloseTo(c.x, 6);
    expect(guy.group.position.z).toBeCloseTo(c.z, 6);
    expect(guy.group.position.y).toBeCloseTo(17.619 + 3.92, 6);
    expect(Math.hypot(...BALCONY_ALONG)).toBeCloseTo(1, 6);
    expect(BALCONY_ALONG[0] * BALCONY_OUT[0] + BALCONY_ALONG[1] * BALCONY_OUT[1]).toBeCloseTo(0, 6);
    expect(BALCONY_OUT[0]).toBeLessThan(0);          // out towards the street, west of the facade
    for (const foot of ['foot-left', 'foot-right']) {
      const p = local(guy, foot);
      expect(p.y).toBeCloseTo(0.045, 3);             // shoe sole on the slab top
      expect(p.z + 0.15).toBeLessThan(CAPRERA_BALCONY.railZ);   // toes behind the front bars
      expect(p.z - 0.15).toBeGreaterThan(0);         // heels clear of the facade
    }
  });

  it('leans out over the railing, head and rifle towards the street', () => {
    const guy = new CapreraBalconyGuy();
    const head = local(guy, 'head');
    expect(head.z).toBeGreaterThan(CAPRERA_BALCONY.railZ);      // head past the railing
    expect(head.y).toBeGreaterThan(CAPRERA_BALCONY.railH + 0.5);
    const muzzle = local(guy, 'rifle-muzzle');
    expect(muzzle.z).toBeGreaterThan(head.z + 0.5);             // muzzle well out over the street
    const hood = local(guy, 'hood');
    expect(hood.z).toBeGreaterThan(0.25);                       // back clear of the facade
    expect(hood.z).toBeLessThan(CAPRERA_BALCONY.railZ);
  });

  it('holds the rifle with both hands, on the grip and the handguard', () => {
    const guy = new CapreraBalconyGuy();
    const right = local(guy, 'hand-right'), grip = local(guy, 'rifle-grip');
    expect(right.distanceTo(grip)).toBeLessThan(0.09);
    const left = local(guy, 'hand-left'), guard = local(guy, 'rifle-handguard');
    expect(Math.abs(left.z - guard.z)).toBeLessThan(0.12);
    expect(left.y).toBeLessThan(guard.y + 0.02);    // palm under the handguard
    expect(left.y).toBeGreaterThan(guard.y - 0.10);
  });

  it('has the photo\'s hair, moustache, earring, shearling jacket and rifle details', () => {
    const guy = new CapreraBalconyGuy();
    for (const name of ['hair-top', 'hair-fringe', 'hair-mullet', 'moustache', 'gold-earring',
      'jacket-torso', 'shearling-collar', 'shearling-lining', 'hood', 'rifle-rail',
      'rifle-sight-post', 'rifle-magazine', 'rifle-barrel'])
      expect(guy.group.getObjectByName(name), name).toBeTruthy();
    let parts = 0;
    guy.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) parts++; });
    expect(parts).toBeGreaterThan(70);
  });

  it('turns his head towards a nearby player and hides far away', () => {
    const guy = new CapreraBalconyGuy();
    const street = balconyPoint(CAPRERA_BALCONY.centreS + 6, 9, -2.2);
    for (let i = 0; i < 60; i++) guy.update(1 / 30, street.x, street.y, street.z);
    const head = guy.group.getObjectByName('head')!;
    expect(head.parent!.rotation.y).toBeGreaterThan(0.15);      // turned along the facade
    expect(head.parent!.rotation.x).toBeGreaterThan(0.2);       // looking down at the street
    guy.update(1 / 30, street.x + 500, street.y, street.z);
    expect(guy.group.visible).toBe(false);
  });
});
