import type { CarSpec } from './physics';

/**
 * Getting into a car and out of it, step by step: where the driver is (in the car's frame), which of the car clips
 * (anims.ts) the body plays and at what time, how far the door is open and where the hands go. Pure (no three.js): our
 * game and the other players' (players.ts) work out the same from the step, its time and the side.
 *
 * By the driver's door (side 'l', Italy: the car's left):
 *   smash    (if the window is whole) the elbow through the side window
 *   open     the hand on the handle, the door pulled open, a step back
 *   enter    turned forward, ducked in, down into the seat, the legs swung in
 *   close    the left arm out to the door, pulled shut
 *   hotwire  (if the car has not been started without its key yet) under the steering column, at the wires
 *   crank    the starter turning until the engine catches (its length varies)
 *   drive
 *   outOpen  the door opened from inside
 *   exit     enter backwards
 *   outClose open backwards: the door pushed shut from outside
 *
 * By the passenger's door (side 'r'): smash, open, enter and close the mirror image of the above, into the passenger's
 * seat, then
 *   slide    over the gear lever into the driver's seat, the hands on the seats, the left one to the wheel at the end
 * and on as by the driver's door. Getting out that side (the driver's door against a wall): outSlide (slide
 * backwards), then outOpen, exit and outClose mirrored.
 */
export const STEP = { smash: 1, open: 2, enter: 3, close: 4, hotwire: 5, crank: 6, drive: 7, outOpen: 8, exit: 9, outClose: 10, slide: 11, outSlide: 12 } as const;
export type Step = typeof STEP[keyof typeof STEP];
/** the car's side a door is on: 'l' the driver's, 'r' the front passenger's */
export type Side = 'l' | 'r';
/** seconds each step lasts (crank and drive: as long as needed) */
export const STEP_TIME: Partial<Record<Step, number>> = { 1: 1.1, 2: 0.9, 3: 1.3, 4: 0.7, 5: 2.4, 8: 0.6, 9: 1.3, 10: 0.9, 11: 1.5, 12: 1.3 };
/** the order of the steps getting in (smash and hotwire when needed) and getting out, by a side's door */
export function stepsIn(broken: boolean, hot: boolean, side: Side = 'l'): Step[] {
  return [...(broken ? [] : [STEP.smash]), STEP.open, STEP.enter, STEP.close, ...(side === 'r' ? [STEP.slide] : []),
    ...(hot ? [] : [STEP.hotwire]), STEP.crank, STEP.drive] as Step[];
}
export function stepsOut(side: Side = 'l'): Step[] {
  return [...(side === 'r' ? [STEP.outSlide] : []), STEP.outOpen, STEP.exit, STEP.outClose] as Step[];
}
/** restarting the engine from the driving seat (🔑 / I with the engine off): crank, then back to driving.
 * Crank must never be queued alone: next() on an empty queue means "leave the car", which stranded the
 * driver seated with no exit button when the restart succeeded. */
export function stepsRestart(): Step[] {
  return [STEP.crank, STEP.drive] as Step[];
}
export const STEPS_OUT: Step[] = stepsOut('l');
/** the steps done the mirror image by the passenger's door (the others are in the driver's seat) */
const MIRRORED = new Set<Step>([STEP.smash, STEP.open, STEP.enter, STEP.close, STEP.outOpen, STEP.exit, STEP.outClose]);
/** the clips that have a mirror image (anims.ts: name + '_r') */
const MIRROR_CLIPS = new Set(['car_smash', 'car_open', 'car_enter', 'car_sit', 'car_close']);

/** what a hand holds: the steering wheel's rim, the outside handle, the inside pull of the door, the wires under
 * the column */
export type Grip = 'wheel' | 'handle' | 'inner' | 'column';
export interface Rider {
  /** the body's root (between the feet) in the car's frame, and its turn about y (three.js rotation.y in the car's
   * frame: pi/2 faces the car from the left, pi faces forward) */
  pos: [number, number, number]; yaw: number;
  clip: string; t: number;
  /** the door of `side`, 0 shut .. 1 open */
  door: number;
  side: Side;
  left?: Grip; right?: Grip; wl: number; wr: number;
}

const ss = (x: number, a: number, b: number) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
/** how much of the step back from the handle has been taken in car_open at t */
const backAt = (t: number) => ss(t, 0.3, 0.75);
/** the door in car_open at t */
const doorOpen = (t: number) => ss(t, 0.28, 0.72);
const handleW = (t: number) => ss(t, 0.06, 0.28) * (1 - ss(t, 0.62, 0.82));

/** the body's root on the seat: so that its hips (hips: their place in the model standing, x left, y up, z forward)
 * are at the seat's hip point, facing forward */
export function seatRoot(spec: CarSpec, hips: [number, number, number]): [number, number, number] {
  return [spec.seat[0] + hips[0], spec.seat[1] - hips[1], spec.seat[2] + hips[2]];
}

/** where the driver is at time t of a step, getting in or out by the door of `side` */
export function rider(spec: CarSpec, hips: [number, number, number], step: Step, t: number, side: Side = 'l'): Rider {
  if (step === STEP.slide || step === STEP.outSlide) return slide(spec, hips, step === STEP.slide ? t : STEP_TIME[STEP.outSlide]! - t, step === STEP.slide);
  const r = byDriversDoor(spec, hips, step, t);
  return side === 'r' && MIRRORED.has(step) ? mirror(r) : r;
}

/** the mirror image (x -> -x) of a rider by the driver's door: by the passenger's. A hand on the steering wheel or the
 * column is let go (out of reach from the passenger's seat) */
function mirror(r: Rider): Rider {
  const far = (g?: Grip) => g === 'wheel' || g === 'column';
  return {
    ...r, pos: [-r.pos[0], r.pos[1], r.pos[2]], yaw: -r.yaw, side: 'r', clip: MIRROR_CLIPS.has(r.clip) ? `${r.clip}_r` : r.clip,
    left: far(r.right) ? undefined : r.right, wl: far(r.right) ? 0 : r.wr, right: far(r.left) ? undefined : r.left, wr: far(r.left) ? 0 : r.wl,
  };
}

/** from the passenger's seat over to the driver's at time t of car_slide (forward: getting in; back: getting out, the
 * left hand leaving the wheel first) */
function slide(spec: CarSpec, hips: [number, number, number], t: number, forward: boolean): Rider {
  const to = seatRoot(spec, hips), from: [number, number, number] = [-to[0], to[1], to[2]];
  const u = ss(t, 0.3, 1.2);
  const pos: [number, number, number] = [lerp(from[0], to[0], u), to[1] + 0.1 * Math.sin(Math.PI * u), to[2]];
  const wl = forward ? ss(t, 1.05, 1.45) : ss(t, 1.0, 1.3);
  return { pos, yaw: Math.PI, clip: 'car_slide', t, door: 0, side: 'l', left: 'wheel', wl, wr: 0 };
}

/** by the driver's door */
function byDriversDoor(spec: CarSpec, hips: [number, number, number], step: Step, t: number): Rider {
  const stand = spec.stand, back: [number, number, number] = [stand[0] - 0.1, 0, stand[2] + 0.22];
  const seat = seatRoot(spec, hips);
  const door: [number, number, number] = [-spec.W / 2 - 0.22, 0, spec.seat[2] + 0.06];   // in the doorway
  const at = (p: [number, number, number], yaw: number, clip: string, ct: number, d: number): Rider => ({ pos: p, yaw, clip, t: ct, door: d, side: 'l', wl: 0, wr: 0 });
  const mix = (a: [number, number, number], b: [number, number, number], u: number): [number, number, number] => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];
  /** the way in: from the step back to the doorway turning forward, then down into the seat */
  const path = (u: number): { p: [number, number, number]; yaw: number } => {
    const a = ss(u, 0, 0.36);
    const p0 = mix(back, door, a);
    const b = ss(u, 0.32, 0.78), c = ss(u, 0.45, 0.85);
    return { p: [lerp(p0[0], seat[0], b), lerp(0, seat[1], c), lerp(p0[2], seat[2], b)], yaw: lerp(Math.PI / 2, Math.PI, ss(u, 0, 0.32)) };
  };
  const E = STEP_TIME[STEP.enter]!;
  switch (step) {
    case STEP.smash: return at([stand[0], 0, stand[2]], Math.PI / 2, 'car_smash', t, 0);
    case STEP.open: {
      const r = at(mix([stand[0], 0, stand[2]], back, backAt(t)), Math.PI / 2, 'car_open', t, doorOpen(t));
      return { ...r, right: 'handle', wr: handleW(t) };
    }
    case STEP.enter: { const q = path(t / E); return at(q.p, q.yaw, 'car_enter', t, 1); }
    case STEP.close: {
      const d = 1 - ss(t, 0.24, 0.48) ** 1.6;
      return { ...at(seat, Math.PI, 'car_close', t, d), left: 'inner', wl: ss(t, 0.08, 0.24) * (1 - ss(t, 0.48, 0.64)), right: 'wheel', wr: ss(t, 0.3, 0.7) };
    }
    case STEP.hotwire: return at(seat, Math.PI, 'car_hotwire', t, 0);
    case STEP.crank: return { ...at(seat, Math.PI, 'car_sit', 0, 0), left: 'wheel', wl: 1, right: 'column', wr: ss(t, 0, 0.18) };
    case STEP.drive: return { ...at(seat, Math.PI, 'car_sit', 0, 0), left: 'wheel', wl: 1, right: 'wheel', wr: ss(t, 0, 0.3) };
    case STEP.outOpen: return { ...at(seat, Math.PI, 'car_sit', 0, ss(t, 0.15, 0.5)), left: 'inner', wl: ss(t, 0, 0.14) * (1 - ss(t, 0.45, 0.6)),
      right: 'wheel', wr: 1 - ss(t, 0.3, 0.55) };
    case STEP.exit: { const q = path(1 - t / E); return at(q.p, q.yaw, 'car_enter', E - t, 1); }
    case STEP.outClose: {
      const u = STEP_TIME[STEP.open]! - t;
      return { ...at(mix([stand[0], 0, stand[2]], back, backAt(u)), Math.PI / 2, 'car_open', u, doorOpen(u)), right: 'handle', wr: handleW(u) };
    }
  }
  return at(seat, Math.PI, 'car_sit', 0, 0);
}

/** the car of a player who drives (or is getting in or out), sent with the pose: which car, its place (its middle,
 * yaw, the slope), the step and its time, the steering wheel and the front wheels (rad), speed (m/s), rpm, lights
 * (1 dipped beams, 2 brake, 4 reverse, 8 hazard), the side windows smashed (1 the driver's, 2 the passenger's), the
 * door they get in or out by (sd 1: the passenger's) and how far from it they stand (sg, m: less than the class's
 * stand point where cars are side by side) */
export interface CarPose {
  id: string; k: string; col: string;
  x: number; y: number; z: number; yaw: number; pi: number; ro: number;
  st: number; t: number; w: number; sw: number; v: number; rpm: number; l: number; br: number; sd: number; sg: number;
}

const fin = (v: unknown, lim: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim;
/** a car pose from the network, only its known fields, checked (the server and the game both use it) */
export function cleanCar(c: unknown): CarPose | undefined {
  if (!c || typeof c !== 'object') return undefined;
  const o = c as Record<string, unknown>;
  if (typeof o.id !== 'string' || !/^[0-9a-z_]{1,16}$/.test(o.id)) return undefined;
  if (typeof o.k !== 'string' || !/^[a-z_]{1,16}$/.test(o.k)) return undefined;
  if (typeof o.col !== 'string' || !/^#[0-9a-f]{6}$/i.test(o.col)) return undefined;
  if (![o.x, o.z].every((v) => fin(v, 30000)) || !fin(o.y, 2000) || !fin(o.yaw, 1000)) return undefined;
  if (!Number.isInteger(o.st) || (o.st as number) < 1 || (o.st as number) > 12) return undefined;
  const num = (v: unknown, lim: number, d = 0) => (fin(v, lim) ? v : d);
  return {
    id: o.id, k: o.k, col: o.col.toLowerCase(), x: o.x as number, y: o.y as number, z: o.z as number, yaw: o.yaw as number,
    pi: num(o.pi, 1.6), ro: num(o.ro, 1.6), st: o.st as number, t: Math.max(0, num(o.t, 60)), w: num(o.w, 7), sw: num(o.sw, 1),
    v: num(o.v, 120), rpm: Math.max(0, num(o.rpm, 9000)), l: Number.isInteger(o.l) ? (o.l as number) & 15 : 0,
    br: Number.isInteger(o.br) ? (o.br as number) & 3 : o.br ? 1 : 0, sd: o.sd === 1 ? 1 : 0, sg: Math.min(0.55, Math.max(0.2, num(o.sg, 1, 0.55))),
  };
}

/** a car left somewhere by a player (stored by the server, sent to who comes in): its id and place, the side windows
 * smashed (g: 1 the driver's, 2 the passenger's; none: the driver's) */
export interface LeftCar { id: string; x: number; y: number; z: number; yaw: number; g?: number }
export function cleanLeft(c: unknown): LeftCar | undefined {
  if (!c || typeof c !== 'object') return undefined;
  const o = c as Record<string, unknown>;
  if (typeof o.id !== 'string' || !/^[0-9a-z_]{1,16}$/.test(o.id)) return undefined;
  if (![o.x, o.z].every((v) => fin(v, 30000)) || !fin(o.y, 2000) || !fin(o.yaw, 1000)) return undefined;
  const g = Number.isInteger(o.g) ? (o.g as number) & 3 : 0;
  return { id: o.id, x: o.x as number, y: o.y as number, z: o.z as number, yaw: o.yaw as number, ...(g ? { g } : {}) };
}
