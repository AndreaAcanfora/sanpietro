import { describe, expect, it } from 'vitest';
import { autoLights, pedalInput, StaleInput } from '../src/car/drive';
import { fpsEnabled } from '../src/fps';

const none = { up: false, down: false, stickY: 0 };

describe('driving on a phone: pedals on screen, the joystick only steers', () => {
  it('opens the throttle and the brake from the pedals', () => {
    expect(pedalInput({ ...none, touch: { gas: true, brake: false } })).toEqual({ accel: 1, brake: 0 });
    expect(pedalInput({ ...none, touch: { gas: false, brake: true } })).toEqual({ accel: 0, brake: 1 });
  });

  it('ignores the joystick pushed up or down when the pedals are there (a thumb steering hard drifts)', () => {
    expect(pedalInput({ ...none, stickY: -1, touch: { gas: false, brake: false } })).toEqual({ accel: 0, brake: 0 });
    expect(pedalInput({ ...none, stickY: 1, touch: { gas: false, brake: false } })).toEqual({ accel: 0, brake: 0 });
  });

  it('keeps the keys, the joystick without pedals and a controller as before', () => {
    expect(pedalInput({ ...none, up: true })).toEqual({ accel: 1, brake: 0 });
    expect(pedalInput({ ...none, stickY: -0.85 }).accel).toBeCloseTo(1);
    expect(pedalInput({ ...none, stickY: 0.8 }).brake).toBeCloseTo(1);
    expect(pedalInput({ ...none, pad: { accel: 0.4, brake: 0.2 } })).toEqual({ accel: 0.4, brake: 0.2 });
  });
});

describe('boarding hands over a stopped vehicle (#374)', () => {
  it('a key held since walking to the scooter does not drive until released and pressed afresh', () => {
    const stale = new StaleInput();
    stale.arm(['KeyW', 'KeyA'], false, false);
    expect(stale.key('KeyW', true)).toBe(false);      // still held: no throttle
    expect(stale.key('KeyA', true)).toBe(false);      // still held: no steering
    expect(stale.key('KeyS', true)).toBe(true);       // a fresh key (the brake) works at once
    stale.release('KeyW');
    expect(stale.key('KeyW', true)).toBe(true);       // released and pressed again: drives
  });

  it('the joystick thumb that walked here is zeroed until it centres', () => {
    const stale = new StaleInput();
    stale.arm([], true, false);
    expect(stale.stickValue({ x: 0.6, y: -1 })).toEqual({ x: 0, y: 0 });
    expect(stale.stickValue({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });   // centred: live again
    expect(stale.stickValue({ x: 0.6, y: -1 })).toEqual({ x: 0.6, y: -1 });
  });

  it('a controller trigger held at boarding is dead until it comes back to rest', () => {
    const stale = new StaleInput();
    stale.arm([], false, true);
    expect(stale.padValue({ accel: 0.9, brake: 0, steer: 0 })).toBeNull();
    expect(stale.padValue({ accel: 0, brake: 0, steer: 0 })).toEqual({ accel: 0, brake: 0, steer: 0 });
    expect(stale.padValue({ accel: 0.9, brake: 0, steer: 0 })).toEqual({ accel: 0.9, brake: 0, steer: 0 });
  });
});

describe('the dipped beams follow the dusk on a phone', () => {
  it('come on above 0.35 of night and go off below 0.25, without flickering between', () => {
    expect(autoLights(false, 0.3)).toBe(false);
    expect(autoLights(false, 0.4)).toBe(true);
    expect(autoLights(true, 0.3)).toBe(true);
    expect(autoLights(true, 0.2)).toBe(false);
  });
});

describe('the FPS counter', () => {
  const store = (v?: string) => ({ getItem: () => v ?? null });
  it('is off by default on a phone and on on a computer, and the player’s choice wins on both', () => {
    expect(fpsEnabled(store(), false)).toBe(false);
    expect(fpsEnabled(store(), true)).toBe(true);
    expect(fpsEnabled(store('1'), false)).toBe(true);
    expect(fpsEnabled(store('0'), true)).toBe(false);
  });
});
