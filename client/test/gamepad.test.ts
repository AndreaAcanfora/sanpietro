import { describe, expect, it } from 'vitest';
import {
  Gamepads, PAD_DEFAULTS, chooseDevices, cleanDeviceName, cleanPadSettings, combinedPedal, deadzone,
  isWheel, loadPadSettings, normalizePad, padDriveInput, pedalAmount, steerCurve, stick, storePadSettings, trigger,
  wheelInput, type PadAction, type PadContext, type PadLike,
} from '../src/gamepad';

const buttons = (n: number, pressed: Record<number, number> = {}) =>
  Array.from({ length: n }, (_, i) => ({ pressed: (pressed[i] ?? 0) > 0.5, value: pressed[i] ?? 0 }));
const pad = (over: Partial<PadLike> = {}): PadLike => ({
  id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD Vendor: 045e Product: 028e)',
  index: 0, connected: true, mapping: 'standard',
  axes: [0, 0, 0, 0], buttons: buttons(17), ...over,
});
const wheel = (over: Partial<PadLike> = {}): PadLike => pad({
  id: 'Logitech G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)',
  index: 1, mapping: '', axes: [0, 1, 1, 1], buttons: buttons(24), ...over,
});
const fakeStore = (init: Record<string, string> = {}) => {
  const data = { ...init };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
};

describe('deadzone, stick and curves', () => {
  it('deadzone swallows the centre and rescales to full at the rim', () => {
    expect(deadzone(0.1, 0.14)).toBe(0);
    expect(deadzone(1, 0.14)).toBe(1);
    expect(deadzone(-0.57, 0.14)).toBeCloseTo(-0.5);
    expect(deadzone(NaN, 0.14)).toBe(0);
  });
  it('stick deadzone is radial: direction kept, magnitude rescaled', () => {
    expect(stick(0.05, 0.05, 0.14).mag).toBe(0);
    const s = stick(0.6, -0.8, 0.14);
    expect(s.mag).toBeCloseTo(1);
    expect(s.x).toBeCloseTo(0.6);
    expect(s.y).toBeCloseTo(-0.8);
    expect(stick(0.3, 0, 0.14).mag).toBeCloseTo(0.16 / 0.86);
  });
  it('steering curve is gentle in the middle and reaches full lock', () => {
    expect(steerCurve(0)).toBe(0);
    expect(steerCurve(0.5)).toBeLessThan(0.5);
    expect(steerCurve(1)).toBe(1);
    expect(steerCurve(-1, 1.5)).toBe(-1);            // sensitivity clamps at full lock
    expect(steerCurve(0.5, 1.5)).toBeGreaterThan(steerCurve(0.5, 1));
  });
  it('triggers are analogue past a small deadzone', () => {
    expect(trigger(0.05)).toBe(0);
    expect(trigger(1)).toBe(1);
    expect(trigger(0.54)).toBeCloseTo(0.5);
  });
});

describe('wheel recognition', () => {
  it('knows wheel brands and models by name', () => {
    for (const id of ['Logitech G29 Driving Force Racing Wheel', 'Thrustmaster T300RS Racing Wheel',
      'FANATEC CSL DD', 'MOZA R9', 'HORI Racing Wheel Apex', 'Generic USB Steering Wheel']) {
      expect(isWheel(pad({ id, mapping: '' })), id).toBe(true);
    }
  });
  it('a standard gamepad is never a wheel, whatever its shape', () => {
    expect(isWheel(pad())).toBe(false);
    expect(isWheel(pad({ id: 'DualSense Wireless Controller', axes: [0, 0, 0, 0, 0, 0], buttons: buttons(18) }))).toBe(false);
  });
  it('an unbranded non-standard device with pedal axes and many buttons reads as a wheel', () => {
    expect(isWheel(pad({ id: 'USB Device', mapping: '', axes: [0, 1, 1, 1], buttons: buttons(16) }))).toBe(true);
    expect(isWheel(pad({ id: 'USB Device', mapping: '', axes: [0, 0], buttons: buttons(8) }))).toBe(false);
    expect(isWheel(pad({ id: '8BitDo Pro 2', mapping: '', axes: [0, 0, 0, 0], buttons: buttons(16) }))).toBe(false);
  });
  it('device names are cleaned for the toast', () => {
    expect(cleanDeviceName('Xbox 360 Controller (XInput STANDARD GAMEPAD Vendor: 045e Product: 028e)')).toBe('Xbox 360 Controller');
    expect(cleanDeviceName('046d-c24f-Logitech G29')).toBe('Logitech G29');
    expect(cleanDeviceName('')).toBe('dispositivo');
  });
});

describe('PlayStation pads without a standard mapping', () => {
  it('reorders a raw DualSense report so no extra app is needed', () => {
    const raw = pad({
      id: '054c-0ce6-Wireless Controller', mapping: '',
      // left stick, right-stick X, L2/R2 axes resting at -1, right-stick Y
      axes: [0.1, -0.2, 0.5, 0, -1, -0.5],
      // raw HID order: Square, Cross, Circle, Triangle, ..., D-pad at 14..17
      buttons: buttons(18, { 0: 1, 1: 1, 14: 1 }),
    });
    const p = normalizePad(raw);
    expect(p.mapping).toBe('standard');
    expect(p.axes).toEqual([0.1, -0.2, 0.5, -0.5]);
    expect(p.buttons[0].pressed).toBe(true);       // Cross, not Circle
    expect(p.buttons[2].pressed).toBe(true);       // Square
    expect(p.buttons[12].pressed).toBe(true);      // D-pad up
    expect(p.buttons[6].value).toBeCloseTo(0.5);   // L2 from its axis
    expect(p.buttons[7].value).toBe(0);            // R2 at rest
  });
  it('leaves a pad the browser already mapped untouched', () => {
    const standard = pad({ id: 'DualSense Wireless Controller', mapping: 'standard' });
    expect(normalizePad(standard)).toBe(standard);
  });
});

describe('pedals', () => {
  it('separate pedals: rest high (Logitech) and rest low (Fanatec) both read 0..1', () => {
    expect(pedalAmount(1, 1)).toBe(0);
    expect(pedalAmount(-1, 1)).toBe(1);
    expect(pedalAmount(0, 1)).toBeCloseTo(0.5);
    expect(pedalAmount(-1, -1)).toBe(0);
    expect(pedalAmount(1, -1)).toBe(1);
    expect(pedalAmount(0, -1)).toBeCloseTo(0.5);
    expect(pedalAmount(0.5, 0)).toBeCloseTo(0.5);    // rests in the middle
    expect(pedalAmount(0, 0)).toBe(0);
  });
  it('combined pedal axis: negative accelerates, positive brakes, invert flips', () => {
    expect(combinedPedal(0)).toBe(0);
    expect(combinedPedal(-1)).toBe(1);
    expect(combinedPedal(1)).toBe(-1);
    expect(combinedPedal(-1, true)).toBe(-1);
    expect(combinedPedal(0.02)).toBe(0);             // centre deadzone
  });
  it('wheel input: steering, separate pedals with calibrated rest, handbrake button', () => {
    const rest = [0, 1, 1, 1];                      // Logitech: pedals rest at +1
    const go = wheelInput(wheel({ axes: [0.5, -1, 1, 1] }), PAD_DEFAULTS, rest);
    expect(go.steer).toBeLessThan(-0.4);             // axis right = car steer negative (right)
    expect(go.accel).toBe(1);
    expect(go.brake).toBe(0);
    expect(go.active).toBe(true);
    const stop = wheelInput(wheel({ axes: [0, 1, -0.5, 1], buttons: buttons(24, { 0: 1 }) }), PAD_DEFAULTS, rest);
    expect(stop.brake).toBeCloseTo(0.75);            // brake pedal three quarters down, its own pedal
    expect(stop.accel).toBe(0);
    expect(stop.handbrake).toBe(true);
    const both = wheelInput(wheel({ axes: [0, -1, -1, 1] }), PAD_DEFAULTS, rest);
    expect(both.accel).toBe(1);                      // separate pedals: both can be down at once,
    expect(both.brake).toBe(1);                      // the car's gearbox logic decides (reverse etc.)
    const idle = wheelInput(wheel(), PAD_DEFAULTS, rest);
    expect(idle).toEqual({ steer: 0, accel: 0, brake: 0, handbrake: false, active: false });
  });
  it('wheel input: swapped pedals and combined-axis wheels', () => {
    const swapped = wheelInput(wheel({ axes: [0, 1, -1, 1] }), { ...PAD_DEFAULTS, swapPedals: true }, [0, 1, 1, 1]);
    expect(swapped.accel).toBe(1);                   // axis 2 is now the accelerator
    const combined = wheelInput(wheel({ axes: [0, -0.8] }), PAD_DEFAULTS, [0, 0]);
    expect(combined.accel).toBeGreaterThan(0.7);
    expect(combined.brake).toBe(0);
    const combinedBrake = wheelInput(wheel({ axes: [0, 0.8] }), PAD_DEFAULTS, [0, 0]);
    expect(combinedBrake.brake).toBeGreaterThan(0.7);
    expect(combinedBrake.accel).toBe(0);
  });
  it('gamepad driving: stick or D-pad steers, RT/LT are analogue throttle and brake', () => {
    const go = padDriveInput(pad({ axes: [1, 0, 0, 0], buttons: buttons(17, { 7: 0.54 }) }), PAD_DEFAULTS);
    expect(go.steer).toBe(-1);                       // stick right = car steer negative (right)
    expect(go.accel).toBeCloseTo(0.5);
    expect(go.brake).toBe(0);
    const brake = padDriveInput(pad({ buttons: buttons(17, { 6: 1, 14: 1 }) }), PAD_DEFAULTS);
    expect(brake.brake).toBe(1);                     // LT is its own pedal (reverse at a standstill)
    expect(brake.accel).toBe(0);
    expect(brake.steer).toBe(1);                     // D-pad left = car steer positive (left)
    expect(padDriveInput(pad({ buttons: buttons(17, { 0: 1 }) }), PAD_DEFAULTS).handbrake).toBe(true);
  });
});

describe('device selection and settings', () => {
  it('the last used pad and wheel win; disconnected devices are ignored', () => {
    const a = pad({ index: 0 }), b = pad({ index: 2, id: 'DualSense Wireless Controller' });
    const w = wheel({ index: 1 }), off = wheel({ index: 3, connected: false });
    expect(chooseDevices([a, b, w, off], 2, 1)).toEqual({ pad: b, wheel: w });
    expect(chooseDevices([a, w])).toEqual({ pad: a, wheel: w });
    expect(chooseDevices([])).toEqual({ pad: null, wheel: null });
  });
  it('settings are clamped, defaulted and persisted', () => {
    expect(cleanPadSettings(null)).toEqual(PAD_DEFAULTS);
    expect(cleanPadSettings({ steerSensitivity: 99, stickDeadzone: -1, invertY: true }).steerSensitivity).toBe(1.8);
    expect(cleanPadSettings({ steerSensitivity: 99, stickDeadzone: -1 }).stickDeadzone).toBe(0);
    const s = fakeStore();
    storePadSettings({ ...PAD_DEFAULTS, invertPedals: true, rumble: false }, s);
    const back = loadPadSettings(s);
    expect(back.invertPedals).toBe(true);
    expect(back.rumble).toBe(false);
    expect(loadPadSettings(fakeStore({ 'sanpietro-gamepad': 'junk' }))).toEqual(PAD_DEFAULTS);
  });
});

describe('Gamepads polling and actions', () => {
  const harness = (initial: PadLike[], seated = false) => {
    let pads = initial;
    let ctx: PadContext = 'game';
    const actions: PadAction[] = [];
    const said: string[] = [];
    const gp = new Gamepads(
      { onAction: (a) => actions.push(a), say: (m) => said.push(m), context: () => ctx, seated: () => seated },
      { getGamepads: () => pads, addEventListener: () => {}, storage: fakeStore() },
    );
    return { gp, actions, said, set: (p: PadLike[]) => { pads = p; }, setCtx: (c: PadContext) => { ctx = c; } };
  };

  it('on foot: sticks, held buttons, and button edges fire once', () => {
    const h = harness([pad({ axes: [0, -1, 0.5, 0], buttons: buttons(17, { 0: 1, 5: 1, 6: 1 }) })]);
    const st = h.gp.update();
    expect(st.move.y).toBeCloseTo(-1);               // left stick forward
    expect(st.look.x).toBeGreaterThan(0);
    expect(st.jump).toBe(true);                      // A held
    expect(st.sprint).toBe(true);                    // RB held
    expect(st.aim).toBe(true);                       // LT held
    expect(st.kind).toBe('controller');
    h.set([pad({ buttons: buttons(17, { 2: 1 }) })]);
    h.gp.update(); h.gp.update();                   // X held across frames
    expect(h.actions).toEqual(['interact']);         // once, not per frame
  });

  it('RT fires once per pull and re-arms when released', () => {
    const h = harness([pad({ buttons: buttons(17, { 7: 1 }) })]);
    h.gp.update(); h.gp.update();
    expect(h.actions).toEqual(['fire']);
    h.set([pad()]); h.gp.update();
    h.set([pad({ buttons: buttons(17, { 7: 1 }) })]); h.gp.update();
    expect(h.actions).toEqual(['fire', 'fire']);
  });

  it('blocked context (chat/start/hidden) is idle and swallows edges', () => {
    const h = harness([pad({ axes: [1, 0, 0, 0], buttons: buttons(17, { 2: 1 }) })]);
    h.setCtx('blocked');
    const st = h.gp.update();
    expect(st.move.mag).toBe(0);
    expect(h.actions).toEqual([]);
    h.setCtx('game');                                // X still held from before: no ghost interact
    h.gp.update();
    expect(h.actions).toEqual([]);
  });

  it('menu context: only Start/Back/B act, as back', () => {
    const h = harness([pad({ axes: [1, 0, 0, 0], buttons: buttons(17, { 2: 1 }) })]);
    h.setCtx('menu');
    expect(h.gp.update().move.mag).toBe(0);
    expect(h.actions).toEqual([]);
    h.set([pad({ buttons: buttons(17, { 9: 1 }) })]);
    h.gp.update();
    expect(h.actions).toEqual(['back']);
  });

  it('seated: the wheel drives, its buttons act, the pad does not walk', () => {
    const h = harness([pad({ axes: [1, 0, 0, 0] }), wheel()], true);
    h.gp.update();                                   // pedals up: rest position captured
    h.set([pad({ axes: [1, 0, 0, 0] }), wheel({ axes: [-1, -1, 1, 1] })]);
    const st = h.gp.update();
    expect(st.kind).toBe('volante');
    expect(st.move.mag).toBe(0);
    expect(st.drive.steer).toBe(1);                  // wheel full left = car steer positive
    expect(st.drive.accel).toBe(1);                  // accelerator to the floor (rest captured at +1)
    h.set([pad(), wheel({ buttons: buttons(24, { 2: 1 }) })]);
    h.gp.update();
    expect(h.actions).toEqual(['interact']);         // wheel X: get out
  });

  it('seated without a wheel: the gamepad drives; A is the handbrake, not jump', () => {
    const h = harness([pad({ axes: [0.5, 0, 0, 0], buttons: buttons(17, { 7: 1 }) })], true);
    const st = h.gp.update();
    expect(st.drive.accel).toBe(1);
    expect(st.drive.steer).toBeLessThan(-0.3);       // stick right steers right
    expect(st.jump).toBe(false);                     // A is the handbrake in a car, not jump
    expect(st.drive.handbrake).toBe(false);
  });

  it('D-pad up is the navigator autopilot; D-pad down is voice', () => {
    const h = harness([pad({ buttons: buttons(17, { 12: 1 }) })]);
    h.gp.update();
    expect(h.actions).toEqual(['autopilot']);
    h.set([pad({ buttons: buttons(17, { 13: 1 }) })]);
    h.gp.update();
    expect(h.actions).toEqual(['autopilot', 'voice']);
  });

  it('seated: B gets out too, and RT does not fire the pistol', () => {
    const h = harness([pad({ buttons: buttons(17, { 7: 1 }) })], true);
    h.gp.update();
    expect(h.actions).toEqual([]);
    h.set([pad({ buttons: buttons(17, { 1: 1 }) })]);
    h.gp.update();
    expect(h.actions).toEqual(['interact']);
  });

  it('calibration records the pedal rest position and says so in Italian', () => {
    const h = harness([wheel({ axes: [0, 0.9, 0.9, 1] })], true);
    h.gp.update();
    h.gp.calibrate();
    expect(h.said.at(-1)).toContain('Pedali calibrati');
    h.set([wheel({ axes: [0, -1, 0.9, 1] })]);
    expect(h.gp.update().drive.accel).toBe(1);
  });

  it('vibration is optional: off means no actuator call, on means a gentle dual-rumble', () => {
    const calls: unknown[] = [];
    const actuator = { playEffect: (...a: unknown[]) => { calls.push(a); return Promise.resolve(); } };
    const h = harness([pad({ vibrationActuator: actuator })]);
    h.gp.update();
    h.gp.setSettings({ ...PAD_DEFAULTS, rumble: false });
    h.gp.rumble(0.8, 100);
    expect(calls).toEqual([]);
    h.gp.setSettings({ ...PAD_DEFAULTS, rumble: true });
    h.gp.rumble(0.8, 100);
    expect(calls).toHaveLength(1);
    expect((calls[0] as [string])[0]).toBe('dual-rumble');
  });

  it('start screen: Cross enters once, and the first poll announces the pad', () => {
    const dualsense = pad({ id: 'Wireless Controller (Vendor: 054c Product: 0ce6)', buttons: buttons(18, { 0: 1 }) });
    const h = harness([dualsense]);
    h.setCtx('start');
    h.gp.update(); h.gp.update();                    // Cross held across frames
    expect(h.actions).toEqual(['enter']);
    expect(h.said).toEqual(['🎮 Controller collegato: Wireless Controller']);
  });

  it('diagnose says what the browser sees, or that it sees nothing', () => {
    expect(harness([]).gp.diagnose()).toContain('nessun controller visto');
    const raw = pad({
      id: '054c-0ce6-Wireless Controller', mapping: '',
      axes: [0, 0, 0, -1, -1, 0], buttons: buttons(18, { 1: 1 }),
    });
    const line = harness([raw]).gp.diagnose();
    expect(line).toContain('Wireless Controller');
    expect(line).toContain('normalizzato');
    expect(line).toContain('pulsanti premuti: 0');   // raw Cross reported in standard slot 0
  });

  it('no devices and no API: idle, silent', () => {
    const h = harness([]);
    expect(h.gp.update().kind).toBeNull();
    const bare = new Gamepads(
      { onAction: () => {}, say: () => {}, context: () => 'game', seated: () => false },
      { getGamepads: () => { throw new Error('no api'); }, addEventListener: () => {}, storage: fakeStore() },
    );
    expect(bare.update().kind).toBeNull();
  });
});
