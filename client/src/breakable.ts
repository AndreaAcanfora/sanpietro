/**
 * Breakable street furniture (issue #342): road signs, the black lamp posts of
 * the outer roads and small trees fall naturally when a car hits them. The car
 * slows in proportion to what it hit and may skid a little, but it never stops
 * dead against one and never passes through it untouched.
 *
 * This module is the pure part, shared by the game and the server (like
 * car/damage.ts): the kinds and their thresholds, what an impact does to the
 * car, the fall's motion, and the shared fallen state on the wire. The world
 * side (which objects, their meshes and colliders, sounds) is breakables.ts.
 *
 * Thresholds are the speed into the object (the component of the car's
 * velocity towards it), tuned and documented in docs/breakable.md:
 *   sign  2.5 m/s ( 9 km/h)  light: bends below, snaps at the base above
 *   tree  4.0 m/s (14 km/h)  small tree: trunk breaks / uproots
 *   lamp  6.0 m/s (22 km/h)  heavy black post: bends a long way, then goes
 * Below the threshold the object only bends and springs back (oscillating);
 * the car's own collision with its collider is what checks the car then.
 */

export type BreakableKind = 'sign' | 'tree' | 'lamp';

export interface BreakableSpec {
  /** speed into it (m/s) at and above which it falls; below it only bends */
  fallSpeed: number;
  /** energy the object takes out of the car: v' = sqrt(v^2 - absorb), floored */
  absorb: number;
  /** the car keeps at least this share of its speed: it passes, never plants */
  keepShare: number;
  /** damage speed handed to car/damage.ts crashDamage, as a share of the hit */
  damageShare: number;
  /** yaw kick (rad/s) of a fully off-centre hit at speed: the skid */
  yawKick: number;
  /** how fast it topples once going (1/s^2 of angular acceleration at 45°) */
  topple: number;
  /** the angle it rests at on flat ground (rad from upright) */
  restAngle: number;
  /** bounce off the ground, share of the angular speed kept */
  bounce: number;
  /** typical height (m), for the fallen collider and the fall's reach */
  height: number;
  /** trunk/post radius (m) */
  radius: number;
}

export const BREAKABLES: Record<BreakableKind, BreakableSpec> = {
  sign: { fallSpeed: 2.5, absorb: 6, keepShare: 0.45, damageShare: 0.4, yawKick: 0.05, topple: 7.5, restAngle: 1.5, bounce: 0.18, height: 2.6, radius: 0.07 },
  tree: { fallSpeed: 4.0, absorb: 18, keepShare: 0.4, damageShare: 0.6, yawKick: 0.1, topple: 4.6, restAngle: 1.42, bounce: 0.12, height: 4.5, radius: 0.16 },
  lamp: { fallSpeed: 6.0, absorb: 38, keepShare: 0.35, damageShare: 0.85, yawKick: 0.16, topple: 3.1, restAngle: 1.52, bounce: 0.1, height: 5.1, radius: 0.11 },
};

/** a fallen object is put back after this long with nobody near it (breakables.ts) */
export const RESTORE_MS = 10 * 60 * 1000;
/** nobody within this distance (m) counts as "not watching" for the restore */
export const RESTORE_CLEAR_M = 120;
/** the server keeps at most this many fallen objects; older ones are restored */
export const FALLEN_MAX = 200;

export interface ImpactOutcome {
  falls: boolean;
  /** the car's speed after (m/s, same direction, never zero when it falls) */
  speedAfter: number;
  /** share of the speed kept, for scaling a velocity vector */
  keep: number;
  /** yaw rate to add (rad/s, + left): an off-centre hit slews the car */
  yawKick: number;
  /** speed handed to crashDamage (car/damage.ts) for the dent in that zone */
  damageSpeed: number;
  /** how far it bends when it does not fall (rad), springing back */
  bend: number;
}

/**
 * What hitting a breakable does. `speed` is the car's speed (m/s), `into` the
 * component towards the object, `offset` where across the car's nose it hit:
 * -1 at the right corner, +1 at the left, 0 dead centre. A centred hit slows
 * the car straight; a corner hit also slews it away from that corner, and the
 * object falls a little sideways (fallDirection).
 */
export function impactOutcome(kind: BreakableKind, speed: number, into: number, offset: number): ImpactOutcome {
  const s = BREAKABLES[kind];
  const v = Math.max(0, speed), hit = Math.max(0, into);
  const off = Math.max(-1, Math.min(1, offset));
  if (hit < s.fallSpeed) {
    // a tap: it bends in proportion to the hit and oscillates back; the car
    // is checked by the collider itself, this only says how far it leans
    return { falls: false, speedAfter: v, keep: 1, yawKick: 0, damageSpeed: hit * s.damageShare * 0.5,
      bend: 0.16 * (hit / s.fallSpeed) ** 1.5 };
  }
  const after = Math.max(Math.sqrt(Math.max(0, v * v - s.absorb)), v * s.keepShare, 0.8);
  return {
    falls: true,
    speedAfter: after,
    keep: v > 0 ? after / v : 1,
    // hitting with the left corner pushes the nose right (yaw -), and back
    yawKick: off === 0 ? 0 : -off * s.yawKick * Math.min(1, hit / 12),
    damageSpeed: hit * s.damageShare,
    bend: 0,
  };
}

/**
 * Which way it falls: mostly where the car was going, turned a little towards
 * the side that was hit (a corner clip throws it sideways). Unit vector.
 */
export function fallDirection(vx: number, vz: number, offset: number): [number, number] {
  const v = Math.hypot(vx, vz) || 1;
  const fx = vx / v, fz = vz / v;
  // left of travel, in world axes (x east, z south): rotate forward by +90°
  const lx = fz, lz = -fx;
  const side = Math.max(-1, Math.min(1, offset)) * 0.55;
  const dx = fx + lx * side, dz = fz + lz * side;
  const d = Math.hypot(dx, dz) || 1;
  return [dx / d, dz / d];
}

/**
 * The fall itself: a rod pivoting at its base under gravity, slower the taller
 * and heavier it is (the lamp takes its time), hitting the ground with a small
 * bounce and settling. `angle` from upright, `vel` its rate; step it with dt.
 * Returns true once it has come to rest on the ground.
 */
export class Topple {
  angle: number;
  vel: number;
  resting = false;
  /** it has hit the ground at least once (the thud, the sparks, the leaves) */
  landed = false;
  constructor(private kind: BreakableKind, private rest = BREAKABLES[kind].restAngle, kick = 0.55) {
    // the car's shove starts it past the point of no return, faster for a sign
    this.angle = 0.06;
    this.vel = kick * (kind === 'sign' ? 1.5 : kind === 'tree' ? 1.05 : 0.7);
  }
  step(dt: number): boolean {
    if (this.resting) return true;
    const s = BREAKABLES[this.kind];
    // gravity torque of a rod: nothing while upright, most at 45°, easing as
    // it nears the ground; a little air drag on the crown / the lamp head
    const acc = s.topple * Math.sin(this.angle + 0.1) - 0.35 * this.vel;
    this.vel += acc * dt;
    this.angle += this.vel * dt;
    if (this.angle >= this.rest) {
      this.angle = this.rest;
      this.landed = true;
      if (Math.abs(this.vel) > 0.55) this.vel = -this.vel * s.bounce;   // bounce and settle
      else { this.vel = 0; this.resting = true; }
    }
    return this.resting;
  }
}

/** A bend that does not fall: lean to `bend`, then spring back oscillating. */
export class Bend {
  angle = 0;
  private vel: number;
  done = false;
  constructor(private kind: BreakableKind, bend: number) {
    // thrown towards the bend, the spring (stiffer for a sign's thin post)
    this.vel = bend * (kind === 'lamp' ? 5 : 8);
  }
  step(dt: number): boolean {
    const stiff = this.kind === 'lamp' ? 26 : this.kind === 'tree' ? 40 : 64;
    const damp = this.kind === 'lamp' ? 2.2 : 3.2;
    this.vel += (-stiff * this.angle - damp * this.vel) * dt;
    this.angle += this.vel * dt;
    if (Math.abs(this.angle) < 0.002 && Math.abs(this.vel) < 0.01) { this.angle = 0; this.done = true; }
    return this.done;
  }
}

/** one fallen object, as shared between players and kept by the server */
export interface FallenState {
  key: string;
  kind: BreakableKind;
  x: number; z: number;
  /** fall direction, unit vector */
  dx: number; dz: number;
  /** when it fell (ms epoch, the server's word once it has it) */
  at: number;
}

const finite = (v: unknown, lim: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim;

/** a fallen state off the network, checked; undefined when it is not one */
export function cleanFallen(raw: unknown): FallenState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.key !== 'string' || !r.key || r.key.length > 90) return undefined;
  if (r.kind !== 'sign' && r.kind !== 'tree' && r.kind !== 'lamp') return undefined;
  if (!finite(r.x, 30000) || !finite(r.z, 30000) || !finite(r.dx, 1.01) || !finite(r.dz, 1.01)) return undefined;
  const d = Math.hypot(r.dx, r.dz);
  if (d < 0.5) return undefined;
  return { key: r.key, kind: r.kind, x: r.x, z: r.z, dx: r.dx / d, dz: r.dz / d,
    at: finite(r.at, 2 ** 43) && r.at > 0 ? Math.round(r.at) : 0 };
}

/** may this fallen object be put back now: old enough, and nobody watching */
export function restoreDue(f: FallenState, now: number, nearestPlayerM: number): boolean {
  return now - f.at >= RESTORE_MS && nearestPlayerM > RESTORE_CLEAR_M;
}
