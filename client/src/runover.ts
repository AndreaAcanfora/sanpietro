/**
 * Being run over, shared by the game and the server (like combat.ts): what a car does to a person
 * on foot. The driver's game sees the impact (the car it drives, the people where they are drawn)
 * and tells the server the relative velocity; the server checks it is possible (the driver in a
 * car near the victim, the victim alive, on foot and not peaceful, not just born, no repeat while
 * they are down), applies the damage of that speed and tells everybody, so the victim's game throws
 * the body and everybody else sees it fall. No three.js here.
 *
 * The damage is by the relative speed at the impact, so running towards the car hurts more and
 * running away from it less, and reversing into somebody counts the same as driving into them.
 * A nudge at walking pace knocks you down and bruises you; at town speed it breaks you; at
 * 50 km/h it kills a person in full health. Peaceful mode protects completely, as from bullets.
 */
import { MAX_HP, PROTECT, regen, type Fighter } from './combat';

/** the damage curve: relative speed (km/h) to health lost, straight lines between the points */
const CURVE: [number, number][] = [
  [0, 0], [8, 4], [15, 12], [25, 30], [30, 45], [40, 70], [50, MAX_HP],
];
/** health lost when a car hits you at this relative speed (m/s) */
export function runOverDamage(speedMs: number): number {
  const kmh = Math.abs(speedMs) * 3.6;
  for (let i = 1; i < CURVE.length; i++) {
    const [x1, y1] = CURVE[i], [x0, y0] = CURVE[i - 1];
    if (kmh <= x1) return Math.round(y0 + (y1 - y0) * (kmh - x0) / (x1 - x0));
  }
  return MAX_HP;
}

/** below this relative speed (m/s) a touch is just contact: no fall, no damage */
export const RUN_OVER_MIN = 1.4;
/** the fastest relative velocity a report may claim (m/s): a fast car and a sprinting victim */
export const RUN_OVER_MAX = 45;

/**
 * How the body is thrown: most of the car's relative velocity, capped so a motorway hit does not
 * launch somebody across the square, and up off the bonnet the faster it is (a nudge just tips
 * you over: almost no lift, the fall itself does it).
 */
export function throwVelocity(vx: number, vz: number): { vx: number; vz: number; vy: number } {
  const speed = Math.hypot(vx, vz);
  const k = speed > 0 ? Math.min(speed * 0.82, 11) / speed : 0;
  const vy = Math.min(0.6 + speed * 0.22, 4.2);
  return { vx: vx * k, vz: vz * k, vy };
}

/** seconds on the ground before getting up, by the speed of the hit: a nudge, a breath; a hard
 * hit, a while. The dead never get up (respawn does that). */
export function downSeconds(speedMs: number): number {
  return Math.min(0.9 + Math.abs(speedMs) * 0.09, 2.6);
}

/**
 * The fall itself, run the same way for our player, the other players and the NPC companions:
 * thrown along the car's direction with gravity, a bounce and a roll on landing, a while flat on
 * the ground, then up again. `pose` is what the Animator scrubs (0 standing, 1 flat), `roll` the
 * body's roll while it tumbles, `h` the height of the feet over the ground.
 */
export class Knockdown {
  active = false;
  x = 0; z = 0; h = 0;
  pose = 0; roll = 0;
  /** the way the body was thrown (radians, the player's heading), for facing the fall */
  heading = 0;
  private vx = 0; private vz = 0; private vy = 0;
  private phase: 'air' | 'down' | 'up' = 'down';
  private t = 0; private downFor = 0; private spin = 0;

  /** thrown from (x, z) by a car moving at (vx, vz) relative to the body; false if already down
   * (one impact, one fall: a car passing over somebody on the ground does not throw them again) */
  start(x: number, z: number, vx: number, vz: number): boolean {
    if (this.active) return false;
    const speed = Math.hypot(vx, vz);
    if (speed < RUN_OVER_MIN) return false;
    const t = throwVelocity(vx, vz);
    this.x = x; this.z = z; this.h = 0;
    this.vx = t.vx; this.vz = t.vz; this.vy = t.vy;
    this.heading = Math.atan2(-vx, -vz);
    this.phase = 'air'; this.t = 0;
    this.downFor = downSeconds(speed);
    this.spin = Math.min(2 + speed * 0.55, 9) * (vx * vz >= 0 ? 1 : -1);
    this.active = true;
    return true;
  }

  /** advance; returns true while the body is still down (the caller keeps it where this says) */
  step(dt: number): boolean {
    if (!this.active) return false;
    this.t += dt;
    if (this.phase === 'air') {
      this.vy -= 9.81 * dt;
      this.x += this.vx * dt; this.z += this.vz * dt; this.h += this.vy * dt;
      this.pose = Math.min(1, this.pose + dt * 3.2);
      this.roll += this.spin * dt;
      if (this.h <= 0 && this.vy < 0) {
        this.h = 0;
        if (this.vy < -3.2) { this.vy = -this.vy * 0.28; this.vx *= 0.55; this.vz *= 0.55; this.spin *= 0.4; }
        else { this.phase = 'down'; this.t = 0; this.vx = 0; this.vz = 0; }
      }
    } else if (this.phase === 'down') {
      // settle flat: the last of the roll unwinds to lying on the back/side
      this.pose = Math.min(1, this.pose + dt * 4);
      const flat = Math.round(this.roll / Math.PI) * Math.PI;
      this.roll += (flat - this.roll) * Math.min(1, dt * 5);
      if (this.t >= this.downFor) { this.phase = 'up'; this.t = 0; }
    } else {
      // getting up: the pose rewinds, the roll comes back to upright
      const k = Math.min(1, this.t / 0.75);
      this.pose = 1 - k * k * (3 - 2 * k);
      this.roll *= Math.max(0, 1 - dt * 4);
      if (k >= 1) { this.active = false; this.pose = 0; this.roll = 0; this.h = 0; return false; }
    }
    return true;
  }

  /** cut short (respawn, teleport, got in a car): standing again at once */
  clear() { this.active = false; this.pose = 0; this.roll = 0; this.h = 0; }
}

export interface CarBody { x: number; z: number; yaw: number; L: number; W: number; vx: number; vz: number }
export interface Person { x: number; z: number; vx: number; vz: number }

/**
 * Does this car hit this person now? The person inside the car's rectangle (grown by a body's
 * radius) and the car closing on them: the relative velocity, or null. A car resting against
 * somebody, or one they walk away from as fast as it comes, does not run them over.
 */
export function carHitsPerson(car: CarBody, p: Person): { vx: number; vz: number; speed: number } | null {
  const dx = p.x - car.x, dz = p.z - car.z;
  const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw);        // the car's forward
  const rx = Math.cos(car.yaw), rz = -Math.sin(car.yaw);         // its right
  const along = dx * fx + dz * fz, across = dx * rx + dz * rz;
  if (Math.abs(along) > car.L / 2 + 0.32 || Math.abs(across) > car.W / 2 + 0.32) return null;
  const vx = car.vx - p.vx, vz = car.vz - p.vz;
  const speed = Math.hypot(vx, vz);
  if (speed < RUN_OVER_MIN) return null;
  // closing: the relative velocity must carry the car into the person, not away from them
  const dist = Math.hypot(dx, dz);
  if (dist > 0.4 && (vx * dx + vz * dz) / dist < speed * 0.25) return null;
  return { vx, vz, speed };
}

/** a run-over report off the network, checked: who was hit and the relative velocity claimed */
export function cleanRunOver(raw: unknown): { hit: string; vx: number; vz: number } | null {
  const m = raw as { hit?: unknown; vx?: unknown; vz?: unknown } | null;
  if (!m || typeof m.hit !== 'string' || !m.hit || m.hit.length > 40) return null;
  if (typeof m.vx !== 'number' || typeof m.vz !== 'number' || !Number.isFinite(m.vx) || !Number.isFinite(m.vz)) return null;
  const speed = Math.hypot(m.vx, m.vz);
  if (speed < RUN_OVER_MIN || speed > RUN_OVER_MAX) return null;
  return { hit: m.hit, vx: m.vx, vz: m.vz };
}

/**
 * A run-over the driver's game reports: the damage it does, or why it is refused. Applies it
 * (health, death, kills and deaths), like combat.ts applyHit. `speed` is the relative speed (m/s);
 * the poses must be near each other, as a car and the person it hit are.
 */
export function applyRunOver(driver: Fighter, target: Fighter, speed: number, now: number):
  { dmg: number; killed: boolean } | { refused: string } {
  if (driver === target) return { refused: 'self' };
  if (driver.deadAt || driver.hp <= 0) return { refused: 'driver dead' };
  if (target.deadAt || target.hp <= 0) return { refused: 'target dead' };
  if (now - target.bornAt < PROTECT * 1000) return { refused: 'protected' };
  if (!driver.pose || !target.pose) return { refused: 'no pose' };
  const dist = Math.hypot(driver.pose.x - target.pose.x, driver.pose.z - target.pose.z);
  if (dist > 14) return { refused: 'range' };
  const dmg = runOverDamage(speed);
  if (dmg <= 0) return { refused: 'slow' };
  regen(target, now);
  target.hp = Math.max(0, target.hp - dmg);
  target.hurtAt = now; target.regenAt = now;
  if (target.hp > 0) return { dmg, killed: false };
  target.deadAt = now;
  target.deaths++;
  driver.kills++;
  return { dmg, killed: true };
}
