import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GARIBALDI_47, GARIBALDI_47_SPOT, Garibaldi47Guy } from './garibaldi47-guy';

/** world position of a named part, back in the door frame (x east along the
 * facade from the door centre, y up from the pavement, z out to the street) */
function local(guy: Garibaldi47Guy, name: string): THREE.Vector3 {
  guy.group.updateMatrixWorld(true);
  const o = guy.group.getObjectByName(name);
  expect(o, name).toBeTruthy();
  return guy.group.worldToLocal(o!.getWorldPosition(new THREE.Vector3()));
}

describe('the guy in front of the door of Via Garibaldi 47', () => {
  it('stands at the modelled 47 door, feet on the pavement in front of it', () => {
    const guy = new Garibaldi47Guy();
    // garibaldi.json via_garibaldi_47: front z -686.8, the 47 door at s 0.69
    // from the west corner x 3337.3, so its centre is x 3337.99
    expect(guy.group.position.x).toBeCloseTo(3337.3 + GARIBALDI_47.doorS, 6);
    expect(guy.group.position.z).toBeCloseTo(-686.8, 6);
    expect(guy.group.position.y).toBeCloseTo(GARIBALDI_47.groundY, 6);
    for (const shoe of ['sneaker-left', 'sneaker-right']) {
      const p = local(guy, shoe);
      expect(p.y).toBeCloseTo(0, 3);                 // soles on the pavement
      expect(p.z).toBeGreaterThan(0.25);             // in front of the door
      expect(Math.abs(p.x)).toBeLessThan(GARIBALDI_47.doorW / 2 + 0.15);
    }
    // his solid spot is where he stands, in front of the facade line
    expect(GARIBALDI_47_SPOT.x).toBeCloseTo(guy.group.position.x, 6);
    expect(GARIBALDI_47_SPOT.z).toBeGreaterThan(GARIBALDI_47.facadeZ);
    expect(GARIBALDI_47_SPOT.top).toBeGreaterThan(GARIBALDI_47.groundY + 1.7);
  });

  it('leans back on the door with his legs crossed, left over right', () => {
    const guy = new Garibaldi47Guy();
    const head = local(guy, 'head');
    const leftShoe = local(guy, 'sneaker-left'), rightShoe = local(guy, 'sneaker-right');
    expect(head.z).toBeLessThan(leftShoe.z - 0.2);   // head back at the door, feet out
    expect(head.z).toBeGreaterThan(0);               // but not through the facade
    expect(head.y).toBeGreaterThan(1.55);
    expect(leftShoe.x).toBeLessThan(rightShoe.x);    // left foot crossed over to his right
    const leftShin = local(guy, 'shin-left');
    expect(leftShin.z).toBeGreaterThan(local(guy, 'shin-right').z);   // crossed leg in front
  });

  it('keeps both hands in his trouser pockets', () => {
    const guy = new Garibaldi47Guy();
    for (const side of ['left', 'right'] as const) {
      const hand = local(guy, `hand-${side}`), pocket = local(guy, `pocket-${side}`);
      expect(hand.distanceTo(pocket)).toBeLessThan(0.04);
      const forearm = local(guy, `forearm-${side}`);
      expect(forearm.y).toBeGreaterThan(hand.y);     // bare forearm down into the pocket
    }
  });

  it('has the photo\'s sunglasses, beard, navy shirt, white trousers and high-tops', () => {
    const guy = new Garibaldi47Guy();
    for (const name of ['sunglasses-left', 'sunglasses-right', 'sunglasses-bridge', 'beard',
      'moustache', 'hair-top', 'shirt-torso', 'shirt-collar', 'shirt-button', 'rolled-sleeve-left',
      'wristband', 'pelvis', 'pocket-left', 'sneaker-collar', 'sneaker-swoosh', 'sneaker-lace',
      'sneaker-tongue-label'])
      expect(guy.group.getObjectByName(name), name).toBeTruthy();
    let parts = 0;
    guy.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) parts++; });
    expect(parts).toBeGreaterThan(60);
  });

  it('turns his head towards a nearby player and hides far away', () => {
    const guy = new Garibaldi47Guy();
    const street = { x: GARIBALDI_47.doorX + 5, y: GARIBALDI_47.groundY + 1.7, z: GARIBALDI_47.facadeZ + 7 };
    for (let i = 0; i < 60; i++) guy.update(1 / 30, street.x, street.y, street.z);
    const head = guy.group.getObjectByName('head')!;
    expect(head.parent!.rotation.y).toBeGreaterThan(0.15);      // turned along the facade
    guy.update(1 / 30, street.x + 500, street.y, street.z);
    expect(guy.group.visible).toBe(false);
  });
});
