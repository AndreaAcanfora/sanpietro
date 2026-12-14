/**
 * Controller and racing-wheel support through the browser Gamepad API.
 *
 * A standard gamepad walks, looks, aims and shoots on foot, and drives with the
 * left stick plus analogue LT/RT in a car (car/drive.ts, car/physics.ts: the
 * pedals stay separate, so holding the brake at a standstill engages reverse
 * exactly as with the keys). A wheel (recognised heuristically from its name
 * and shape, see isWheel) takes over the driving when seated: steering from
 * its main axis, accelerator and brake from separate pedal axes (or one
 * combined pedal axis), buttons for handbrake, getting out, view, map and
 * pause. D-pad up is deliberately unused: this change brings no FPS counter
 * of its own, so it must not depend on one. The Gamepad API has no real force feedback for wheels; where
 * the browser offers a vibration actuator it is used, gently and only if the
 * player leaves it on, for bumps and the handbrake.
 *
 * Settings (sensitivities, deadzones, inversions, vibration) live in
 * localStorage like the other choices of the game and are edited from the
 * pause card. Nothing here runs when the API is absent (old browsers, some
 * Safari/iOS versions): keyboard, mouse and touch keep working as before.
 * Browsers only expose a pad after a button press on it, in a secure context.
 */

export interface PadButton { pressed: boolean; value: number }
export interface PadLike {
  id: string;
  index: number;
  connected: boolean;
  mapping: string;
  axes: readonly number[];
  buttons: readonly PadButton[];
  vibrationActuator?: {
    playEffect?: (type: string, params: Record<string, number>) => Promise<unknown>;
    reset?: () => Promise<unknown>;
  } | null;
}

export interface PadSettings {
  /** steering multiplier, gamepad stick and wheel alike */
  steerSensitivity: number;
  /** stick deadzone, radial, 0..0.4 */
  stickDeadzone: number;
  /** wheel steering deadzone, 0..0.2 */
  wheelDeadzone: number;
  /** camera Y inverted on the right stick */
  invertY: boolean;
  /** pedals read the other way round (for wheels whose axes rest/press swapped) */
  invertPedals: boolean;
  /** accelerator and brake axes swapped */
  swapPedals: boolean;
  /** vibration on bumps and handbrake, where the device offers it */
  rumble: boolean;
}

export const PAD_DEFAULTS: PadSettings = {
  steerSensitivity: 1,
  stickDeadzone: 0.14,
  wheelDeadzone: 0.02,
  invertY: false,
  invertPedals: false,
  swapPedals: false,
  rumble: true,
};

const STORE = 'sanpietro-gamepad';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const finite = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

export function cleanPadSettings(v: unknown): PadSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<PadSettings>;
  return {
    steerSensitivity: clamp(finite(o.steerSensitivity, PAD_DEFAULTS.steerSensitivity), 0.4, 1.8),
    stickDeadzone: clamp(finite(o.stickDeadzone, PAD_DEFAULTS.stickDeadzone), 0, 0.4),
    wheelDeadzone: clamp(finite(o.wheelDeadzone, PAD_DEFAULTS.wheelDeadzone), 0, 0.2),
    invertY: o.invertY === true,
    invertPedals: o.invertPedals === true,
    swapPedals: o.swapPedals === true,
    rumble: o.rumble !== false,
  };
}

export function loadPadSettings(s: Pick<Storage, 'getItem'> = localStorage): PadSettings {
  try { return cleanPadSettings(JSON.parse(s.getItem(STORE) ?? 'null')); } catch { return { ...PAD_DEFAULTS }; }
}
export function storePadSettings(v: PadSettings, s: Pick<Storage, 'setItem'> = localStorage) {
  try { s.setItem(STORE, JSON.stringify(cleanPadSettings(v))); } catch { /* private mode: this session only */ }
}

/** "Xbox 360 Controller (XInput STANDARD GAMEPAD Vendor: 045e Product: 028e)" -> "Xbox 360 Controller" */
export function cleanDeviceName(id: string): string {
  const name = id
    .replace(/\s*\((?:[^)]*(?:vendor|product|standard gamepad)[^)]*)\)\s*$/i, '')
    .replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '')               // Safari's "045e-028e-Name"
    .replace(/\s+/g, ' ')
    .trim();
  return name || 'dispositivo';
}

const WHEEL_WORDS = [
  'wheel', 'racing', 'steering', 'driving force', 'fanatec', 'thrustmaster',
  'moza', 'simagic', 'asetek', 'cammus', 'simucube', 'vrs directforce',
  'logitech g25', 'logitech g27', 'logitech g29', 'logitech g920', 'logitech g923',
  'g25', 'g27', 'g29', 'g920', 'g923', 't128', 't150', 't248', 't300', 't500', 't818',
  'tx racing', 'ts-pc', 'ts-xw', 'csl dd', 'clubsport', 'podium', 'hori racing',
];
const PAD_WORDS = ['xbox', 'dualshock', 'dualsense', 'playstation', 'wireless controller', 'pro controller', 'joy-con', '8bitdo', 'gamesir'];

/**
 * Is this a racing wheel rather than a gamepad? The name is the strong signal
 * (known wheel brands/models, "wheel"/"racing"); a non-standard mapping with
 * many axes and buttons (steering + pedals + a wheel's worth of buttons) is
 * the fallback for unbranded wheels. A standard-mapping pad is never a wheel,
 * and known gamepad names win over the shape heuristic.
 */
export function isWheel(pad: PadLike): boolean {
  const id = pad.id.toLowerCase();
  if (WHEEL_WORDS.some((w) => id.includes(w))) return true;
  if (pad.mapping === 'standard') return false;
  if (PAD_WORDS.some((w) => id.includes(w))) return false;
  return pad.axes.length >= 4 && pad.buttons.length >= 12;
}

/**
 * A PlayStation pad (DualSense PS5 / DualShock 4) the browser could not map
 * itself arrives in raw HID order: Square, Cross, Circle, Triangle, the
 * D-pad at buttons 14-17, and six axes with L2/R2 in the middle (resting at
 * -1) pushing right-stick Y to axis 5. Read as a standard pad that swaps the
 * face buttons and pins the camera up, which is why people install
 * DS4Windows/DualSenseX. Reorder it here instead: no extra app needed.
 * A pad the browser already mapped ("standard", Chrome/Edge) passes through
 * untouched, vibration actuator included.
 */
export function normalizePad(pad: PadLike): PadLike {
  if (pad.mapping === 'standard') return pad;
  if (!/054c|dualsense|dualshock|playstation|wireless controller/i.test(pad.id)) return pad;
  if (pad.axes.length < 4 || pad.buttons.length < 12) return pad;
  // standard slot -> raw button: ✕ ○ □ △ L1 R1 L2 R2 Create Options L3 R3 ↑ ↓ ← → PS touchpad
  const order = [1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11, 14, 15, 16, 17, 12, 13];
  const buttons = order.map((raw, slot) => {
    const b = pad.buttons[raw];
    let value = b?.value ?? 0;
    if ((slot === 6 || slot === 7) && pad.axes.length >= 6) {
      // L2/R2 are axes 3/4 too, resting at -1; whichever source moves, wins
      const axis = pad.axes[slot - 3];
      if (Number.isFinite(axis)) value = Math.max(value, clamp((axis + 1) / 2, 0, 1));
    }
    return { pressed: !!b?.pressed || value > 0.12, value };
  });
  return {
    ...pad,
    mapping: 'standard',
    axes: [pad.axes[0] ?? 0, pad.axes[1] ?? 0, pad.axes[2] ?? 0,
      pad.axes.length > 5 ? pad.axes[5] ?? 0 : pad.axes[3] ?? 0],
    buttons,
  };
}

/** deadzone with rescaling, so the output still reaches 1 at the rim */
export function deadzone(v: number, dz: number): number {
  if (!Number.isFinite(v)) return 0;
  const a = Math.abs(clamp(v, -1, 1));
  if (a <= dz) return 0;
  return Math.sign(v) * ((a - dz) / (1 - dz));
}

/** a stick with a radial deadzone: direction kept, magnitude rescaled 0..1 */
export function stick(x: number, y: number, dz: number): { x: number; y: number; mag: number } {
  const m = Math.hypot(x, y);
  if (!Number.isFinite(m) || m <= dz) return { x: 0, y: 0, mag: 0 };
  const scaled = Math.min(1, (m - dz) / (1 - dz));
  return { x: (x / m) * scaled, y: (y / m) * scaled, mag: scaled };
}

/** steering curve: gentle near the centre, full lock at the rim, times the sensitivity */
export function steerCurve(v: number, sensitivity = 1, exponent = 1.35): number {
  const c = clamp(v, -1, 1);
  return clamp(Math.sign(c) * Math.pow(Math.abs(c), exponent) * sensitivity, -1, 1);
}

/** an analogue trigger (button value 0..1) past a small deadzone */
export function trigger(value: number, dz = 0.08): number {
  if (!Number.isFinite(value) || value <= dz) return 0;
  return clamp((value - dz) / (1 - dz), 0, 1);
}

/**
 * One pedal axis as 0..1. Wheels disagree: Logitech pedals rest near +1 and
 * press towards -1, Fanatec/Thrustmaster mostly rest near -1 and press
 * towards +1, some rest in the middle. `rest` is the axis value captured
 * with the pedal up (calibration), so the amount is how far it moved from
 * rest towards the opposite end. `invert` flips the reading for odd axes.
 */
export function pedalAmount(value: number, rest: number, invert = false): number {
  if (!Number.isFinite(value) || !Number.isFinite(rest)) return 0;
  const v = clamp(value, -1, 1), r = clamp(rest, -1, 1);
  let amount: number;
  if (r > 0.4) amount = (r - v) / (r + 1);          // rests high, presses low
  else if (r < -0.4) amount = (v - r) / (1 - r);    // rests low, presses high
  else amount = Math.abs(v) <= 0.04 ? 0 : v;        // rests in the middle: positive travel counts
  amount = clamp(amount, 0, 1);
  return invert ? clamp(1 - amount, 0, 1) * (amount > 0.02 ? 1 : 0) : amount;
}

/**
 * A combined pedal axis (accelerator and brake on one axis, centred at rest):
 * negative is the accelerator, positive the brake, as DirectInput reports it.
 * Returns throttle -1..1 in the car's terms (positive pulls, negative brakes/reverses).
 */
export function combinedPedal(value: number, invert = false, dz = 0.04): number {
  const v = deadzone(invert ? -value : value, dz);
  return v === 0 ? 0 : clamp(-v, -1, 1);
}

/**
 * Driving input in the car's own terms (car/physics.ts Controls): steering
 * -1 (right) .. 1 (left), accelerator and brake as separate pedals 0..1.
 */
export interface DrivePadInput { steer: number; accel: number; brake: number; handbrake: boolean; active: boolean }

/**
 * A wheel's driving input. Axis 0 steers. With three or more axes the pedals
 * are separate (axis 1 accelerator, axis 2 brake — the common layout; the
 * swap/invert settings fix the rest), with two axes the pedals are combined
 * on axis 1. `rest` holds the calibrated pedal-up values per axis index.
 */
export function wheelInput(pad: PadLike, s: PadSettings, rest: readonly number[] = []): DrivePadInput {
  // the axis reads positive to the right, the car steers positive to the left
  const steer = -steerCurve(deadzone(pad.axes[0] ?? 0, s.wheelDeadzone), s.steerSensitivity, 1.12) || 0;   // || 0: no -0
  let accel = 0, brake = 0;
  if (pad.axes.length >= 3) {
    const accelAxis = s.swapPedals ? 2 : 1;
    const brakeAxis = s.swapPedals ? 1 : 2;
    accel = pedalAmount(pad.axes[accelAxis] ?? 0, rest[accelAxis] ?? -1, s.invertPedals);
    brake = pedalAmount(pad.axes[brakeAxis] ?? 0, rest[brakeAxis] ?? -1, s.invertPedals);
  } else if (pad.axes.length === 2) {
    const combined = combinedPedal(pad.axes[1] ?? 0, s.invertPedals);
    accel = Math.max(combined, 0); brake = Math.max(-combined, 0);
  }
  const handbrake = !!(pad.buttons[0]?.pressed || pad.buttons[6]?.pressed);
  return { steer, accel, brake, handbrake, active: steer !== 0 || accel !== 0 || brake !== 0 || handbrake };
}

/** a standard gamepad's driving input: left stick (or D-pad) steers, RT accelerates, LT brakes/reverses */
export function padDriveInput(pad: PadLike, s: PadSettings): DrivePadInput {
  const dpad = (pad.buttons[15]?.pressed ? 1 : 0) - (pad.buttons[14]?.pressed ? 1 : 0);   // right positive
  const raw = dpad !== 0 ? dpad : stick(pad.axes[0] ?? 0, pad.axes[1] ?? 0, s.stickDeadzone).x;
  const steer = -steerCurve(raw, s.steerSensitivity, 1.35) || 0;   // the car steers positive to the left
  const accel = trigger(pad.buttons[7]?.value ?? 0);          // RT
  const brake = trigger(pad.buttons[6]?.value ?? 0);          // LT, separate: reverse at a standstill
  const handbrake = !!pad.buttons[0]?.pressed;       // A in a car
  return { steer, accel, brake, handbrake, active: steer !== 0 || accel !== 0 || brake !== 0 || handbrake };
}

/** how much a device is being used right now, to follow the one in the player's hands */
export function padActivity(pad: PadLike): number {
  let a = 0;
  for (const b of pad.buttons) a = Math.max(a, b.pressed ? 1 : 0, b.value || 0);
  // steering/pedal axes of a wheel may rest at an extreme, so only the first
  // two axes count for a pad, and a wheel's steering axis counts from centre
  const axes = isWheel(pad) ? [pad.axes[0] ?? 0] : pad.axes.slice(0, 4);
  for (const v of axes) a = Math.max(a, Math.abs(v) > 0.3 ? Math.abs(v) : 0);
  return a;
}

/** the gamepad and the wheel to listen to: the last ones used, else the first of each kind */
export function chooseDevices(
  pads: readonly PadLike[], lastPad = -1, lastWheel = -1,
): { pad: PadLike | null; wheel: PadLike | null } {
  const live = pads.filter((p) => p && p.connected);
  const wheels = live.filter(isWheel);
  const plain = live.filter((p) => !isWheel(p));
  return {
    pad: plain.find((p) => p.index === lastPad) ?? plain[0] ?? null,
    wheel: wheels.find((p) => p.index === lastWheel) ?? wheels[0] ?? null,
  };
}

export type PadAction =
  | 'interact' | 'choice' | 'reload' | 'view' | 'map' | 'pause' | 'back' | 'voice' | 'fly' | 'fire' | 'autopilot' | 'enter';

export type PadContext = 'game' | 'menu' | 'blocked' | 'start';

export interface PadState {
  /** left stick, deadzoned, x right / y down, -1..1 */
  move: { x: number; y: number; mag: number };
  /** right stick camera, x right / y down, -1..1 (curve applied by the caller with dt) */
  look: { x: number; y: number };
  jump: boolean;
  dive: boolean;
  sprint: boolean;
  aim: boolean;
  /** RT held down (the submachine gun's burst, gunplay.ts) */
  fire: boolean;
  drive: DrivePadInput;
  /** a controller (or wheel, in a car) is connected and being listened to */
  kind: 'controller' | 'volante' | null;
}

const IDLE: PadState = {
  move: { x: 0, y: 0, mag: 0 }, look: { x: 0, y: 0 },
  jump: false, dive: false, sprint: false, aim: false, fire: false,
  drive: { steer: 0, accel: 0, brake: 0, handbrake: false, active: false }, kind: null,
};

export interface GamepadsDeps {
  onAction: (a: PadAction) => void;
  /** a line for the player (device connected/disconnected, calibration) */
  say: (msg: string) => void;
  /** game: play; menu: pause/map open (only menu buttons); blocked: chat/start screen/hidden tab */
  context: () => PadContext;
  /** at or in a car (car/drive.ts busy: stealing, seated, driving; the wheel, if any, drives) */
  seated: () => boolean;
}

interface PadEnv {
  getGamepads?: () => (PadLike | null)[];
  addEventListener?: (type: string, fn: (e: { gamepad: PadLike }) => void) => void;
  storage?: Store;
}

/**
 * Polls the Gamepad API once per frame (from the game's loop) and turns the
 * devices into movement, camera, driving and button actions. Button edges are
 * tracked per device, so holding a button never repeats an action, and while
 * the context is blocked (typing in chat, start screen, hidden tab) the
 * state is idle and edges are swallowed instead of firing later.
 */
export class Gamepads {
  settings: PadSettings;
  private prev = new Map<string, boolean>();
  private rest = new Map<number, number[]>();
  private seen = new Set<number>();
  private lastPad = -1;
  private lastWheel = -1;
  private fireArmed = true;
  private rumbleT = -Infinity;   // the first vibration is never too soon (performance.now() starts near 0)
  private current: { pad: PadLike | null; wheel: PadLike | null } = { pad: null, wheel: null };

  constructor(private d: GamepadsDeps, private env: PadEnv = {}) {
    this.settings = loadPadSettings(env.storage ?? localStorage);
    const listen = env.addEventListener ?? ((t, fn) => addEventListener(t, fn as unknown as EventListener));
    try {
      listen('gamepadconnected', (e) => {
        this.seen.add(e.gamepad.index);
        this.captureRest(e.gamepad);
        const wheel = isWheel(e.gamepad);
        if (wheel) this.lastWheel = e.gamepad.index; else this.lastPad = e.gamepad.index;
        this.d.say(wheel
          ? `🏎️ Volante collegato: ${cleanDeviceName(e.gamepad.id)} — in auto sterza e usa i pedali`
          : `🎮 Controller collegato: ${cleanDeviceName(e.gamepad.id)}`);
      });
      listen('gamepaddisconnected', (e) => {
        this.seen.delete(e.gamepad.index);
        this.rest.delete(e.gamepad.index);
        this.d.say(`${isWheel(e.gamepad) ? '🏎️ Volante' : '🎮 Controller'} scollegato: ${cleanDeviceName(e.gamepad.id)}`);
      });
    } catch { /* no Gamepad API events: polling below still finds the devices */ }
  }

  private rawPads(): PadLike[] {
    try {
      const get = this.env.getGamepads ?? (() => navigator.getGamepads?.() ?? []);
      return (get() ?? []).filter((p): p is PadLike => !!p && p.connected);
    } catch { return []; }
  }

  private pads(): PadLike[] {
    return this.rawPads().map(normalizePad);
  }

  /** one line for the pause card: what the browser actually sees, for diagnosis */
  diagnose(): string {
    const raw = this.rawPads();
    if (!raw.length) {
      return 'Stato: nessun controller visto dal browser. Collega il DualSense con cavo USB-C (o Bluetooth) e premi ✕: ' +
        'se Windows non lo vede come “Wireless Controller”, il cavo potrebbe essere solo di ricarica.';
    }
    return raw.map((p) => {
      const norm = normalizePad(p);
      const pressed = norm.buttons.map((b, i) => (b.pressed ? i : -1)).filter((i) => i >= 0);
      const axes = norm.axes.map((a) => a.toFixed(2)).join(', ');
      const how = p.mapping === 'standard' ? 'mapping standard' : 'mapping grezzo, normalizzato dal gioco';
      return `Stato: visto ${cleanDeviceName(p.id)} (${how}) · pulsanti premuti: ${pressed.length ? pressed.join(', ') : 'nessuno'} · stick: ${axes}`;
    }).join(' | ');
  }

  private captureRest(pad: PadLike) {
    if (!this.rest.has(pad.index)) this.rest.set(pad.index, [...pad.axes]);
  }

  /** pedals up, press this: the current axis values become the calibrated rest position */
  calibrate() {
    const { wheel, pad } = this.current;
    const dev = wheel ?? pad;
    if (!dev) { this.d.say('Nessun controller o volante collegato da calibrare'); return; }
    this.rest.set(dev.index, [...dev.axes]);
    this.d.say(`🎛️ Pedali calibrati su ${cleanDeviceName(dev.id)}: posizione di riposo registrata`);
  }

  setSettings(next: PadSettings) {
    this.settings = cleanPadSettings(next);
    storePadSettings(this.settings, this.env.storage ?? localStorage);
  }

  get connectedKind(): 'controller' | 'volante' | null {
    if (this.d.seated() && this.current.wheel) return 'volante';
    if (this.current.pad) return 'controller';
    return this.current.wheel ? 'volante' : null;
  }

  /** a short vibration where the device offers one (bumps, handbrake); never a real force feedback */
  rumble(strength = 0.5, ms = 120) {
    if (!this.settings.rumble) return;
    const now = performance.now();
    if (now - this.rumbleT < 180) return;            // not a buzzing wasp
    this.rumbleT = now;
    const dev = (this.d.seated() && this.current.wheel) || this.current.pad || this.current.wheel;
    const act = dev?.vibrationActuator;
    if (!act?.playEffect) return;
    try {
      void act.playEffect('dual-rumble', {
        duration: ms, strongMagnitude: clamp(strength, 0, 1), weakMagnitude: clamp(strength * 0.6, 0, 1),
      }).catch(() => undefined);
    } catch { /* some browsers throw instead of rejecting */ }
  }

  private edge(pad: PadLike, button: number): boolean {
    const key = `${pad.index}:${button}`;
    const now = !!pad.buttons[button]?.pressed;
    const was = this.prev.get(key) ?? false;
    this.prev.set(key, now);
    return now && !was;
  }

  private swallow(pads: PadLike[]) {
    for (const p of pads) p.buttons.forEach((b, i) => this.prev.set(`${p.index}:${i}`, !!b.pressed));
    this.fireArmed = false;
  }

  update(): PadState {
    const pads = this.pads();
    for (const p of pads) {
      // the connected event can fire before this class exists (pressed during loading):
      // announce the first poll that sees a device too, so the player knows it worked
      if (!this.seen.has(p.index)) {
        this.seen.add(p.index);
        this.d.say(isWheel(p)
          ? `🏎️ Volante collegato: ${cleanDeviceName(p.id)} — in auto sterza e usa i pedali`
          : `🎮 Controller collegato: ${cleanDeviceName(p.id)}`);
      }
      this.captureRest(p);
      if (padActivity(p) > 0.35) {
        if (isWheel(p)) this.lastWheel = p.index; else this.lastPad = p.index;
      }
    }
    const { pad, wheel } = chooseDevices(pads, this.lastPad, this.lastWheel);
    this.current = { pad, wheel };
    const ctx = this.d.context();
    if (ctx === 'blocked' || (!pad && !wheel)) { this.swallow(pads); return IDLE; }
    if (ctx === 'start') {
      // start screen: ✕ (or Options/Start) enters, like clicking Entra
      if (pad && (this.edge(pad, 0) || this.edge(pad, 9))) this.d.onAction('enter');
      this.swallow(pads);
      return { ...IDLE, kind: this.connectedKind };
    }

    const seated = this.d.seated();
    if (ctx === 'menu') {
      // pause/map open: Start or Back or B closes it, nothing else moves the game
      for (const dev of [pad, wheel]) {
        if (!dev) continue;
        if (this.edge(dev, 9) || this.edge(dev, 8) || this.edge(dev, 1)) this.d.onAction('back');
        dev.buttons.forEach((b, i) => { if (![1, 8, 9].includes(i)) this.prev.set(`${dev.index}:${i}`, !!b.pressed); });
      }
      this.fireArmed = false;
      return { ...IDLE, kind: this.connectedKind };
    }

    const s = this.settings;
    const state: PadState = {
      ...IDLE,
      move: { x: 0, y: 0, mag: 0 }, look: { x: 0, y: 0 },
      drive: { steer: 0, accel: 0, brake: 0, handbrake: false, active: false },
      kind: this.connectedKind,
    };

    if (pad) {
      const move = stick(pad.axes[0] ?? 0, pad.axes[1] ?? 0, s.stickDeadzone);
      const look = stick(pad.axes[2] ?? 0, pad.axes[3] ?? 0, s.stickDeadzone);
      if (!seated) state.move = move;
      state.look = { x: steerCurve(look.x, 1, 1.5), y: steerCurve(look.y, 1, 1.5) * (s.invertY ? -1 : 1) };
      state.jump = !seated && !!pad.buttons[0]?.pressed;                    // A
      state.dive = !seated && !!pad.buttons[1]?.pressed;                    // B: dive / down
      state.sprint = !seated && !!(pad.buttons[5]?.pressed || pad.buttons[10]?.pressed);   // RB or L3
      state.aim = !seated && trigger(pad.buttons[6]?.value ?? 0) > 0.25;   // LT
      // RT fires once per pull, re-armed when the trigger comes back up
      const rt = pad.buttons[7]?.value ?? 0;
      state.fire = !seated && rt > 0.55;
      if (!seated && this.fireArmed && rt > 0.55) { this.fireArmed = false; this.d.onAction('fire'); }
      if (rt < 0.3) this.fireArmed = true;
      if (this.edge(pad, 2)) this.d.onAction('interact');                   // X: car in/out
      if (seated && this.edge(pad, 1)) this.d.onAction('interact');         // B in a car: get out
      if (this.edge(pad, 4) && !seated) this.d.onAction('reload');          // LB
      if (this.edge(pad, 3)) this.d.onAction('view');                       // Y
      if (this.edge(pad, 8)) this.d.onAction('map');                        // Back/View
      if (this.edge(pad, 9)) this.d.onAction('pause');                      // Start/Menu
      if (this.edge(pad, 14) || this.edge(pad, 15)) this.d.onAction('choice');   // D-pad sideways: choose overlapping prompt
      if (this.edge(pad, 12)) this.d.onAction('autopilot');                // D-pad up: navigator autopilot
      if (this.edge(pad, 13)) this.d.onAction('voice');                     // D-pad down
      if (this.edge(pad, 11) && !seated) this.d.onAction('fly');            // R3
      // keep the edge bookkeeping for held buttons too, so a context change cannot replay them
      pad.buttons.forEach((b, i) => this.prev.set(`${pad.index}:${i}`, !!b.pressed));
    }

    if (seated) {
      // the wheel drives when there is one; the gamepad still steers/accelerates otherwise.
      // car/drive.ts only applies this in its driving step, not while stealing or getting out.
      state.drive = wheel
        ? wheelInput(wheel, s, this.rest.get(wheel.index) ?? [])
        : pad ? padDriveInput(pad, s) : state.drive;
    }
    if (wheel) {
      // wheel buttons work on foot too (get in with X), steering and pedals only seated
      if (seated && wheel.buttons[4]?.pressed) state.look.x -= 0.7;         // left paddle: look left
      if (seated && wheel.buttons[5]?.pressed) state.look.x += 0.7;         // right paddle: look right
      if (this.edge(wheel, 2)) this.d.onAction('interact');                 // get in / out
      if (this.edge(wheel, 3)) this.d.onAction('view');
      if (this.edge(wheel, 8)) this.d.onAction('map');
      if (this.edge(wheel, 9)) this.d.onAction('pause');
      if (this.edge(wheel, 12)) this.d.onAction('autopilot');              // a wheel button: autopilot
      wheel.buttons.forEach((b, i) => this.prev.set(`${wheel.index}:${i}`, !!b.pressed));
    }
    return state;
  }
}

/**
 * The controller/wheel settings in the pause card: sliders and checkboxes,
 * saved as they change. Clicks inside do not fall through to the pause card
 * (which would lock the pointer and close it).
 */
export function mountPadSettings(el: HTMLElement, pads: Gamepads) {
  const s = pads.settings;
  el.innerHTML = `
    <h2>Impostazioni</h2>
    <div class="pad-cols">
      <div><h3>Controller</h3>
        <label>Zona morta stick <input type="range" data-k="stickDeadzone" min="0" max="0.4" step="0.01" value="${s.stickDeadzone}"></label>
        <label><input type="checkbox" data-k="invertY" ${s.invertY ? 'checked' : ''}> Inverti asse Y camera</label>
        <label><input type="checkbox" data-k="rumble" ${s.rumble ? 'checked' : ''}> Vibrazione (urti e freno a mano)</label>
      </div>
      <div><h3>Volante e pedali</h3>
        <label>Sensibilità sterzo <input type="range" data-k="steerSensitivity" min="0.4" max="1.8" step="0.05" value="${s.steerSensitivity}"></label>
        <label>Zona morta volante <input type="range" data-k="wheelDeadzone" min="0" max="0.2" step="0.01" value="${s.wheelDeadzone}"></label>
        <label><input type="checkbox" data-k="invertPedals" ${s.invertPedals ? 'checked' : ''}> Inverti pedali</label>
        <label><input type="checkbox" data-k="swapPedals" ${s.swapPedals ? 'checked' : ''}> Scambia acceleratore e freno</label>
      </div>
    </div>
    <button type="button" data-calibrate>Calibra pedali (a riposo)</button>
    <p class="hint" data-pad-status></p>
    <p class="hint">Collega il dispositivo e premi un pulsante per farlo riconoscere dal browser. Controller PS5 (DualSense): cavo USB-C o Bluetooth (tieni premuti Create + PS finché la barra lampeggia, poi associalo nelle impostazioni Bluetooth del PC) — nessuna app da scaricare, meglio Chrome o Edge. Tasti: ✕ salta/freno a mano, ○ tuffati/scendi, □ sali e scendi dall’auto, △ visuale, L2 mira/freno, R2 spara/gas, L1 ricarica, R1 o L3 corri, Create mappa, Options pausa, R3 volo, D-pad su autopilot, giù microfono.</p>`;
  el.addEventListener('click', (e) => e.stopPropagation());
  el.addEventListener('input', (e) => {
    const input = e.target as HTMLInputElement;
    const k = input.dataset.k as keyof PadSettings | undefined;
    if (!k) return;
    const next = { ...pads.settings };
    if (input.type === 'checkbox') (next[k] as boolean) = input.checked;
    else (next[k] as number) = Number(input.value);
    pads.setSettings(next);
  });
  el.querySelector('[data-calibrate]')?.addEventListener('click', () => pads.calibrate());
  const status = el.querySelector('[data-pad-status]');
  if (status) {
    const show = () => { status.textContent = pads.diagnose(); };
    show();
    setInterval(show, 400);   // live while the pause card is open: press a button, see it here
  }
}
