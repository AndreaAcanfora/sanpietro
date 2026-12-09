import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Player as PlayerT } from '../src/player';

// Player listens to the keyboard and the pointer lock: a minimal window and document for node
const g = globalThis as Record<string, unknown>;
g.addEventListener ??= () => {};
g.document ??= { addEventListener: () => {}, pointerLockElement: null };
let Player: typeof PlayerT, WALK_SPEED: number, RUN_SPEED: number, AUTO_WALK_SPEED: number;
beforeAll(async () => ({ Player, WALK_SPEED, RUN_SPEED, AUTO_WALK_SPEED } = await import('../src/player')));

const ground = { heightAt: () => 1 };
const make = () => {
  const p = new Player(new THREE.PerspectiveCamera(), ground, {} as HTMLElement);
  p.place(0, 0, 0);   // facing north (-z)
  return p;
};
/** metres covered north in `seconds`, with the given keys held and/or stick pushed */
const covered = (seconds: number, keys: string[] = [], stickY = 0, nav = false) => {
  const p = make();
  keys.forEach((k) => p.press(k, true));
  p.stick.y = stickY;
  if (nav) p.navYaw = 0;
  for (let i = 0; i < seconds * 30; i++) p.update(1 / 30);
  return -p.pos.z;
};

describe('walking and running speeds', () => {
  it('walks briskly and runs properly', () => {
    expect(WALK_SPEED).toBeGreaterThanOrEqual(3.8);
    expect(RUN_SPEED).toBeGreaterThanOrEqual(10);
    expect(covered(2, ['KeyW'])).toBeCloseTo(WALK_SPEED * 2, 1);
    expect(covered(2, ['KeyW', 'ShiftLeft'])).toBeCloseTo(RUN_SPEED * 2, 1);
  });

  it('a half-pushed stick gives most of the walk, the rim eases into a run', () => {
    const half = covered(2, [], -0.5) / 2;
    expect(half).toBeGreaterThan(WALK_SPEED * 0.55);
    expect(half).toBeLessThan(WALK_SPEED);
    const rim = covered(2, [], -1) / 2;
    expect(rim).toBeCloseTo(RUN_SPEED, 1);
    const nearRim = covered(2, [], -0.9) / 2;
    expect(nearRim).toBeGreaterThan(WALK_SPEED);       // already running, no jump from walk to full run
    expect(nearRim).toBeLessThan(RUN_SPEED);
  });

  it('the navigator automatic walk is brisker than a stroll', () => {
    expect(AUTO_WALK_SPEED).toBeGreaterThan(WALK_SPEED);
    expect(covered(2, [], 0, true)).toBeCloseTo(AUTO_WALK_SPEED * 2, 1);
  });
});
