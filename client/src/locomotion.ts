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
