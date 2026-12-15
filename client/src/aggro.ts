/**
 * Retaliation ("se spari a un NPC, prende il mitra e ti uccide"): a companion who is shot
 * at — hit, or missed by a whisker — takes out her submachine gun and hunts the shooter.
 * Pure (no three.js/DOM), so the trigger, the burst cadence and the lethality are tested
 * alone. Every client runs the same check on the same shot segment (the shooter's own
 * game locally, everybody else's from the server's shot relay), so all of them put her
 * on the same target; only the target's own client applies the damage (main.ts), so
 * nobody is hurt twice for one burst.
 */

/** how close a shot must pass to her body (metres, axis to axis) to count as shot at her:
 * a hit is inside her body's radius (combat.ts hitPlayer, 0.26 m), a near miss or an
 * impact in the wall just beside her is within this; unrelated gunfire across the
 * square is metres away and never triggers her */
export const AGGRO_NEAR_M = 1.15;
/** she opens fire inside this range (metres) with a clear line; farther, she pursues */
export const MITRA_RANGE = 42;
/** one damage tick: a short burst landing, the pistol body damage the server already
 * knows for npc-shot (25), at most twice a second — lethal in about two seconds of
 * sustained fire at close range, never an instant scripted death */
export const MITRA_DAMAGE = 25;
export const MITRA_TICK_S = 0.5;
/** the burst the eye and ear get: rounds at this gap, this many, then a breath */
export const MITRA_ROUND_GAP_S = 0.09;
export const MITRA_BURST_ROUNDS = 6;
export const MITRA_BURST_PAUSE_S = 0.45;
/** she gives up on a shooter who truly got away: this far for a few seconds, or out of
 * sight this long while not close, or after this long altogether */
export const AGGRO_ESCAPE_M = 70;
export const AGGRO_ESCAPE_S = 3;
export const AGGRO_LOST_S = 12;
export const AGGRO_MAX_S = 120;

type V3 = readonly [number, number, number];

/** distance between two segments in 3D (the standard closest-points solution) */
export function segmentDistance(p1: V3, p2: V3, q1: V3, q2: V3): number {
  const d1 = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]];
  const d2 = [q2[0] - q1[0], q2[1] - q1[1], q2[2] - q1[2]];
  const r = [p1[0] - q1[0], p1[1] - q1[1], p1[2] - q1[2]];
  const a = d1[0] ** 2 + d1[1] ** 2 + d1[2] ** 2;
  const e = d2[0] ** 2 + d2[1] ** 2 + d2[2] ** 2;
  const f = d2[0] * r[0] + d2[1] * r[1] + d2[2] * r[2];
  let s = 0, t = 0;
  if (a > 1e-12 && e > 1e-12) {
    const c = d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2];
    const b = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2];
    const den = a * e - b * b;
    s = den > 1e-12 ? Math.max(0, Math.min(1, (b * f - c * e) / den)) : 0;
    t = (b * s + f) / e;
    if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -c / a)); }
    else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (b - c) / a)); }
  } else if (a > 1e-12) {
    s = Math.max(0, Math.min(1, -(d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2]) / a));
  } else if (e > 1e-12) {
    t = Math.max(0, Math.min(1, f / e));
  }
  const dx = p1[0] + d1[0] * s - (q1[0] + d2[0] * t);
  const dy = p1[1] + d1[1] * s - (q1[1] + d2[1] * t);
  const dz = p1[2] + d1[2] * s - (q1[2] + d2[2] * t);
  return Math.hypot(dx, dy, dz);
}

/**
 * Was this shot fired at her? The shot segment (muzzle to where it stopped: a wall, the
 * ground, a body) against her body's axis (feet to head). A hit, a round cracking past
 * her, and a round thudding into the wall right beside her all count; a shot that
 * stopped well short of her, or passed metres away, does not.
 */
export function shotThreatensNpc(o: V3, e: V3, feet: { x: number; y: number; z: number }): boolean {
  return segmentDistance(o, e, [feet.x, feet.y + 0.1, feet.z], [feet.x, feet.y + 1.65, feet.z]) <= AGGRO_NEAR_M;
}

/**
 * The chance one damage tick (a burst) lands: deadly up close and in the open, worse at
 * range, against a runner, and through a car window; cover (no line of sight, bodywork
 * in the way) is handled before this is ever rolled, in main.ts.
 */
export function mitraHitChance(dist: number, targetSpeed = 0, throughGlass = false): number {
  let p = dist <= 12 ? 0.92 : dist <= 25 ? 0.8 : dist <= MITRA_RANGE ? 0.62 : 0;
  p -= Math.min(0.25, Math.max(0, targetSpeed - 4) * 0.035);   // a sprinting target is harder, not safe
  if (throughGlass) p *= 0.75;
  return Math.max(0, Math.min(0.95, p));
}

/**
 * Her trigger finger: bursts of MITRA_BURST_ROUNDS at MITRA_ROUND_GAP_S, a breath
 * between bursts, and a damage tick every MITRA_TICK_S while she can actually fire
 * (in range, line of sight). Losing the line pauses the burst where it is; the first
 * round goes at once when she gets the shot.
 */
export class MitraFire {
  private roundT = 0;
  private burstLeft = MITRA_BURST_ROUNDS;
  private pauseT = 0;
  private tickT = 0;
  /** advance; returns the rounds to show/hear this frame and whether a damage tick fell */
  update(dt: number, canFire: boolean): { rounds: number; tick: boolean } {
    if (!canFire) { this.tickT = 0; return { rounds: 0, tick: false }; }
    let rounds = 0;
    if (this.pauseT > 0) {
      this.pauseT -= dt;
      if (this.pauseT <= 0) { this.burstLeft = MITRA_BURST_ROUNDS; this.roundT = 0; }
    } else {
      this.roundT -= dt;
      while (this.roundT <= 0 && this.burstLeft > 0) {
        rounds++;
        this.burstLeft--;
        this.roundT += MITRA_ROUND_GAP_S;
        if (this.burstLeft === 0) { this.pauseT = MITRA_BURST_PAUSE_S; break; }
      }
    }
    this.tickT += dt;
    const tick = this.tickT >= MITRA_TICK_S;
    if (tick) this.tickT = 0;
    return { rounds, tick };
  }
  reset() { this.roundT = 0; this.burstLeft = MITRA_BURST_ROUNDS; this.pauseT = 0; this.tickT = 0; }
}

/** has the shooter got away, so she puts the mitra away and goes back to her stroll? */
export function aggroExpired(s: { dist: number; farT: number; noLosT: number; aggroT: number }): boolean {
  return s.farT >= AGGRO_ESCAPE_S && s.dist > AGGRO_ESCAPE_M
    || s.noLosT >= AGGRO_LOST_S && s.dist > 30
    || s.aggroT >= AGGRO_MAX_S;
}
