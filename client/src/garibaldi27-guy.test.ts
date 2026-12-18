import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GARIBALDI_27, GARIBALDI_27_LINE, GARIBALDI_27_SPOT, Garibaldi27Guy, Garibaldi27Line } from './garibaldi27-guy';

/** world position of a named part, back in the door frame (x east along the
 * facade from the door centre, y up from the pavement, z out to the street) */
function local(guy: Garibaldi27Guy, name: string): THREE.Vector3 {
  guy.group.updateMatrixWorld(true);
  const o = guy.group.getObjectByName(name);
  expect(o, name).toBeTruthy();
  return guy.group.worldToLocal(o!.getWorldPosition(new THREE.Vector3()));
}

describe('the guy in front of the door of Via Garibaldi 27', () => {
  it('stands at the Via Garibaldi 27 door, feet on the pavement in front of it', () => {
    const guy = new Garibaldi27Guy();
    // the 27 falls between the OSM address nodes for the 35 and the 25 on
    // this front, at about x 3359.3; the building front is z -686.5
    expect(guy.group.position.x).toBeCloseTo(3359.3, 6);
    expect(guy.group.position.z).toBeCloseTo(-686.5, 6);
    expect(guy.group.position.y).toBeCloseTo(GARIBALDI_27.groundY, 6);
    for (const shoe of ['sneaker-left', 'sneaker-right']) {
      const p = local(guy, shoe);
      expect(p.y).toBeCloseTo(0, 3);                 // soles on the pavement
      expect(p.z).toBeGreaterThan(0.25);             // in front of the door
      expect(Math.abs(p.x)).toBeLessThan(GARIBALDI_27.doorW / 2 + 0.15);
    }
    // his solid spot is where he stands, in front of the facade line
    expect(GARIBALDI_27_SPOT.x).toBeCloseTo(guy.group.position.x, 6);
    expect(GARIBALDI_27_SPOT.z).toBeGreaterThan(GARIBALDI_27.facadeZ);
    expect(GARIBALDI_27_SPOT.top).toBeGreaterThan(GARIBALDI_27.groundY + 1.7);
  });

  it('leans back on the door with his legs crossed, left over right', () => {
    const guy = new Garibaldi27Guy();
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
    const guy = new Garibaldi27Guy();
    for (const side of ['left', 'right'] as const) {
      const hand = local(guy, `hand-${side}`), pocket = local(guy, `pocket-${side}`);
      expect(hand.distanceTo(pocket)).toBeLessThan(0.04);
      const forearm = local(guy, `forearm-${side}`);
      expect(forearm.y).toBeGreaterThan(hand.y);     // bare forearm down into the pocket
    }
  });

  it('has the photo\'s sunglasses, beard, navy shirt, white trousers and high-tops', () => {
    const guy = new Garibaldi27Guy();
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
    const guy = new Garibaldi27Guy();
    const street = { x: GARIBALDI_27.doorX + 5, y: GARIBALDI_27.groundY + 1.7, z: GARIBALDI_27.facadeZ + 7 };
    for (let i = 0; i < 60; i++) guy.update(1 / 30, street.x, street.y, street.z);
    const head = guy.group.getObjectByName('head')!;
    expect(head.parent!.rotation.y).toBeGreaterThan(0.15);      // turned along the facade
    guy.update(1 / 30, street.x + 500, street.y, street.z);
    expect(guy.group.visible).toBe(false);
  });

  it('says his line once to each player or NPC who walks past, and again on their return', () => {
    expect(GARIBALDI_27_LINE).toBe("EIA TU?");
    const line = new Garibaldi27Line();
    const front = (id: string, dx = 0, dz = 2) => ({
      id, x: GARIBALDI_27.doorX + dx, z: GARIBALDI_27.facadeZ + dz,
    });
    const away = (id: string) => front(id, 30, 2);
    // nobody there, somebody behind the facade, somebody still far down the street
    expect(line.update([], 0)).toBe(false);
    expect(line.update([front('player', 0, -1)], 0)).toBe(false);
    expect(line.update([front('player', 12, 2)], 0)).toBe(false);
    // a player walks in front of the door: he speaks, once, however long they stay
    expect(line.update([front('player')], 1)).toBe(true);
    expect(line.update([front('player')], 2)).toBe(false);
    expect(line.update([front('player', 1, 1)], 30)).toBe(false);
    // an NPC arriving right behind them does not set him off again at once,
    // but the next passer-by after the pause does
    expect(line.update([front('player'), front('lisanna')], 31)).toBe(true);
    expect(line.update([front('player'), front('lisanna'), front('sara')], 32)).toBe(false);
    expect(line.update([front('player'), front('lisanna'), front('sara')], 60)).toBe(false);
    // going well clear and coming back earns the line again
    expect(line.update([away('player')], 61)).toBe(false);
    expect(line.update([front('player')], 62)).toBe(true);
  });
});
