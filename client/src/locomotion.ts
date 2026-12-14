import * as THREE from 'three';

/**
 * How a character carries a walk in a direction (character.ts, anims.ts): where its shoulders face, the way its legs
 * walk under them, and whether it walks backwards.
 *
 * Walking or jogging, the shoulders stay towards the view and turn only part of the way to where it goes (a third),
 * the legs walk where it goes, turned under them up to 70 degrees: a diagonal is a walk with the body slightly turned,
 * a step to the side the hips turned and the chest still towards the view, backwards (past 115 degrees, back to
 * forwards under 95) a backpedal with the chest towards the view. Sprinting, the whole body turns where it runs.
 * Aiming, the shoulders face the aim exactly (the old legTurn: the legs up to 75 degrees, backwards past 105).
 */
export interface Carry {
  /** where the shoulders face (yaw, as the player's: 0 north) */
  face: number;
  /** the way the legs walk (yaw): where it goes, or the opposite when walking backwards */
  legs: number;
  back: boolean;
}

const DEG = Math.PI / 180;
export const LEG_MAX = 70 * DEG;
const AIM_LEG_MAX = 75 * DEG;
const BACK_ON = 115 * DEG, BACK_OFF = 95 * DEG;
const AIM_BACK = 105 * DEG;
/** the share of the angle between view and way the shoulders follow, walking or jogging */
const FOLLOW = 0.35;
/** from a jog into a sprint (m/s): the body turns into the way it runs */
const SPRINT_FROM = 5.5, SPRINT_AT = 8.5;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * view: where the camera looks (yaw); way: where the character goes (yaw); speed (m/s); aim: the gun up;
 * back: it was walking backwards (the threshold back to forwards is lower, so it does not flicker at the edge).
 */
export function carry(view: number, way: number, speed: number, aim = false, back = false): Carry {
  const phi = wrap(way - view);
  if (aim) {
    const b = Math.abs(phi) > AIM_BACK;
    const legs = b ? way + Math.PI : way;
    return { face: view, legs: view + THREE.MathUtils.clamp(wrap(legs - view), -AIM_LEG_MAX, AIM_LEG_MAX), back: b };
  }
  const sprint = THREE.MathUtils.smoothstep(speed, SPRINT_FROM, SPRINT_AT);
  const b = sprint < 0.5 && Math.abs(phi) > (back ? BACK_OFF : BACK_ON);
  const legs = b ? way + Math.PI : way;
  const rel = wrap(legs - view);                       // the legs' way from the view
  const follow = FOLLOW + (1 - FOLLOW) * (b ? 0 : sprint);
  let face = view + rel * follow;
  // the legs never more than LEG_MAX from the shoulders: past it the whole body turns
  const twist = wrap(legs - face);
  if (Math.abs(twist) > LEG_MAX) face = legs - Math.sign(twist) * LEG_MAX;
  return { face: wrap(face), legs: wrap(legs), back: b };
}

/** the legs' turn from where the shoulders face now (heading), clamped as the body allows */
export function legYawFrom(heading: number, c: Carry, aim = false): number {
  const max = aim ? AIM_LEG_MAX : LEG_MAX;
  return THREE.MathUtils.clamp(wrap(c.legs - heading), -max, max);
}

/** how long the body takes to catch up with a change of speed or way (s): the controls are instant, the body is not */
const CATCH_UP = 0.18;
/** the lean for the body's acceleration: this share of the angle that balances it, at most MAX_LEAN */
const LEAN_GAIN = 0.4;
const MAX_LEAN = 10 * DEG;
/**
 * The body's weight, seen and not felt: the controls move the character at once, the body leans as if it had to get
 * going. Its own velocity follows the character's with a short lag; the difference is the acceleration it feels, and
 * it leans into it on a damped spring: forwards starting off, back stopping, into a turn, with a little overshoot.
 */
export class Lean {
  /** lean forwards (+) and to the left (+), radians, in the frame of where the shoulders face */
  pitch = 0;
  roll = 0;
  private vx = 0; private vz = 0;
  private vp = 0; private vr = 0;
  private started = false;

  /** dt; the character's velocity (m/s, world x and z); where its shoulders face (yaw); on the ground (else it eases off) */
  update(dt: number, vx: number, vz: number, face: number, ground = true): this {
    if (!this.started) { this.vx = vx; this.vz = vz; this.started = true; }
    const h = Math.min(dt, 0.1);
    const k = 1 - Math.exp(-h / CATCH_UP);
    const ax = ((vx - this.vx) * k) / Math.max(h, 1e-4), az = ((vz - this.vz) * k) / Math.max(h, 1e-4);
    this.vx += (vx - this.vx) * k; this.vz += (vz - this.vz) * k;
    // the acceleration in the shoulders' frame: forward (-sin face, -cos face), left (-cos face, sin face)
    const fa = ground ? -Math.sin(face) * ax - Math.cos(face) * az : 0;
    const la = ground ? -Math.cos(face) * ax + Math.sin(face) * az : 0;
    const want = (a: number) => THREE.MathUtils.clamp(Math.atan(a / 9.81) * LEAN_GAIN, -MAX_LEAN, MAX_LEAN);
    // damped springs (about 1.4 Hz, a little overshoot), in small steps
    const w = 9, z = 0.55;
    for (let left = h; left > 1e-6; left -= 1 / 120) {
      const s = Math.min(1 / 120, left);
      this.vp += (w * w * (want(fa) - this.pitch) - 2 * z * w * this.vp) * s; this.pitch += this.vp * s;
      this.vr += (w * w * (want(la) - this.roll) - 2 * z * w * this.vr) * s; this.roll += this.vr * s;
    }
    return this;
  }
  /** a jump to a new place (respawn, a car left): no lean from it */
  reset(vx = 0, vz = 0) { this.vx = vx; this.vz = vz; this.pitch = this.roll = this.vp = this.vr = 0; }
}
