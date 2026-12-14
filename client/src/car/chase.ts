import * as THREE from 'three';

/**
 * The camera behind the car you drive, made to feel like a driving game's.
 *
 * It used to follow the car's heading with a short exponential lag and sit 18 times a second on its spot: rigid, and in
 * a slide it turned away from where the car was going. Here:
 * - its heading is a spring (critically damped, quicker at speed) towards where the car is going, its heading turned
 *   about half way to its path in a slide, so a drift is seen from the side of the slide and a bend swings it round
 *   a moment late;
 * - it falls back a little when the car pulls away and closes up when it brakes (a spring on the distance, driven by
 *   the car's acceleration), and pulls back and comes down a little at speed;
 * - its height and its target are smoothed over bumps and jumps, so the car moves in the picture and the horizon does
 *   not;
 * - it looks a little ahead of the car at speed, and shakes very slightly past 80 km/h.
 * Pure (three's vectors only): car/drive.ts adds what the mouse moved, the walls between, the smoothing out of a
 * collision.
 */

export interface ChaseInput {
  /** where the car is drawn: its middle (x, z), its ground y, its heading */
  x: number; y: number; z: number; yaw: number;
  /** body-frame speeds (m/s): forward, to the left; forward acceleration (m/s^2) */
  vx: number; vy: number; ax: number;
  /** the car's length and height (m) */
  L: number; H: number;
  /** the look around the car (mouse, right stick): yaw added, pitch */
  orbit: number; pitch: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const STEP = 1 / 120;

export class ChaseCam {
  /** the heading it looks along, and how fast it turns */
  yaw = 0; private yawV = 0;
  /** how far it has fallen behind (+) or closed up (-) with the car's acceleration (m) */
  surge = 0; private surgeV = 0;
  /** its height and its target's, smoothed over bumps */
  private y = NaN;
  private t = 0;
  readonly pos = new THREE.Vector3();
  readonly look = new THREE.Vector3();

  /** behind the car at once (getting in) */
  reset(yaw: number, y: number) { this.yaw = yaw; this.yawV = 0; this.surge = 0; this.surgeV = 0; this.y = y; }

  /** the heading it turns to: the car's, turned about half way to its path when it slides; the car's own reversing */
  static target(yaw: number, vx: number, vy: number): number {
    if (vx < 2) return yaw;
    const slip = Math.max(-0.8, Math.min(0.8, Math.atan2(vy, vx)));
    return yaw + slip * 0.55;
  }

  update(dt: number, c: ChaseInput): this {
    if (!Number.isFinite(this.y)) this.reset(c.yaw, c.y);
    const speed = Math.hypot(c.vx, c.vy);
    this.t += dt;
    const target = ChaseCam.target(c.yaw, c.vx, c.vy);
    const w = 3.2 + Math.min(4, speed * 0.12);                 // heading spring: 3.2 /s standing, 6.8 at 110 km/h
    const surgeTo = Math.max(-0.5, Math.min(0.7, c.ax * 0.09));  // back when it pulls away, closer when it brakes
    // in small steps: a slow frame must not throw the springs
    for (let left = Math.min(dt, 0.25); left > 1e-6; left -= STEP) {
      const h = Math.min(STEP, left);
      this.yawV += (w * w * wrap(target - this.yaw) - 2 * w * this.yawV) * h;
      this.yaw = wrap(this.yaw + this.yawV * h);
      this.surgeV += (9 * (surgeTo - this.surge) - 2 * 0.7 * 3 * this.surgeV) * h;
      this.surge += this.surgeV * h;
    }
    this.y += (c.y - this.y) * (1 - Math.exp(-dt * 6));     // over bumps and jumps, a moment late
    const fast = Math.min(1, speed / 30);
    const dist = 2.7 + c.L * 0.85 + fast * 1.0 + this.surge;
    const ahead = Math.min(2.5, speed * 0.07);
    const yaw = this.yaw + c.orbit;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    this.look.set(c.x + fx * ahead, this.y + 1.05 + c.H * 0.2, c.z + fz * ahead);
    const pitch = c.pitch - 0.08;
    this.pos.set(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      .multiplyScalar(dist).add(this.look);
    this.pos.y += 0.55 - fast * 0.15;
    // a slight shake past 80 km/h, smooth (two sines), not a jitter
    const shake = Math.max(0, Math.min(1, (speed * 3.6 - 80) / 120)) * 0.025;
    if (shake > 0) {
      this.pos.y += shake * (Math.sin(this.t * 31) + Math.sin(this.t * 47.3 + 1.7)) * 0.5;
      this.pos.x += shake * Math.sin(this.t * 37.7 + 0.4) * 0.5;
    }
    return this;
  }
}
