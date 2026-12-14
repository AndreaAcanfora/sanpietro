import { describe, expect, it } from 'vitest';
import { autoLights, pedalInput } from '../src/car/drive';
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
