import * as THREE from 'three';
import { sandSink, sandSpeedFactor } from './sand';

export interface Ground {
  heightAt(x: number, z: number): number;
  /** what a walker with feet at feet stands on, when there are floors above each other (decks.ts); heightAt if absent */
  floorAt?(x: number, z: number, feet: number): number;
  /** the highest floor at (x, z), where place() puts the walker */
  topAt?(x: number, z: number): number;
  /** walls and railings: corrected (x, z) for a walker with feet at feet, coming from (px, pz) */
  collide?(x: number, z: number, feet: number, px: number, pz: number): [number, number];
  /** first obstacle on the line (0..1), for the camera */
  ray?(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number): number;
}

const EYE = 1.7;
const GRAVITY = 9.81;
/** swimming: where the sea is deeper than this the feet no longer touch and the walker swims */
export const SWIM_DEPTH = 1.35;
const FLOAT = 0.25;        // eyes above the surface while swimming
const CLIMB = 1.6;         // a swimmer climbs out where the shore is at most this high above the water
const STEP_DOWN = 0.45;
/** ground speeds, m/s: a brisk walk and a proper run, so crossing the 1:1 town on foot does not drag */
export const WALK_SPEED = 3.9;
export const RUN_SPEED = 10.2;
/** the navigator's automatic walk: brisker than a stroll, short of a run */
export const AUTO_WALK_SPEED = 4.8;
const NO_KEYS: ReadonlySet<string> = new Set();    // walking down stairs and slopes the feet stay on the ground (no hops) for drops up to this

/** what the walker is doing, for the animations (and the other players) */
export const Mode = { Ground: 0, Air: 1, Swim: 2, Dive: 3 } as const;
export type Mode = typeof Mode[keyof typeof Mode];

/**
 * First-person walker with an optional free-fly mode. In the sea it swims at the surface (deeper than SWIM_DEPTH),
 * dives with C (down while flying) and swims under water where it looks, Space goes up; it floats up by itself and
 * climbs out onto quays and rocks that are low enough.
 */
export class Player {
  pos = new THREE.Vector3();
  yaw = 0;    // radians, 0 = looking north (-z)
  pitch = 0;
  fly = false;
  /** set by main.ts: free-fly cannot be switched on now (the zombie mission); switching off always works */
  flyLocked?: () => boolean;
  onFlyRefused?: () => void;
  mode: Mode = Mode.Ground as Mode;
  /** height of the sea surface at (x, z) (water.ts); without it the sea is flat at 0 */
  seaAt?: (x: number, z: number) => number;
  vy = 0;
  private onGround = false;
  private keys = new Set<string>();
  locked = false;
  /** touch joystick: x right, y down, each -1..1 (touch.ts) */
  stick = { x: 0, y: 0 };
  /** gamepad left stick and held buttons (gamepad.ts), merged with touch and keys in update */
  padStick = { x: 0, y: 0 };
  padJump = false;
  padDive = false;
  padSprint = false;
  /** dead: no walking, jumping or looking with the arrows (gravity still pulls) */
  frozen = false;
  /** aiming: walks at this fraction of the speed and does not run */
  aimSlow = 1;
  /** at or in a car (car/drive.ts): the car moves pos and the camera, nothing here */
  riding = false;
  /** seated on a bench or chair (emote, main.ts): no gravity, collisions or walking, the camera still looks */
  seated = false;
  /** navigator autopilot on foot: walk towards this yaw (navigator.ts); null = manual */
  navYaw: number | null = null;
  /** the walker is pushing a movement control (keys or a stick): cancels the automatic walk */
  get manualMove(): boolean {
    return ['KeyW', 'KeyA', 'KeyS', 'KeyD'].some((c) => this.keys.has(c))
      || Math.hypot(this.stick.x, this.stick.y) > 0.25
      || Math.hypot(this.padStick.x, this.padStick.y) > 0.25;
  }

  /** virtual key from the touch buttons */
  press(code: string, on: boolean) { if (on) this.keys.add(code); else this.keys.delete(code); }
  /** a key held now (the car reads the pedals from here) */
  held(code: string): boolean { return this.keys.has(code); }

  constructor(private camera: THREE.PerspectiveCamera, private ground: Ground, private dom: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return; // typing in the places search
      this.keys.add(e.code);
      if (e.code === 'KeyF') this.toggleFly();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === this.dom; });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * 0.0022, -1.5, 1.5);
    });
  }

  toggleFly() {
    if (!this.fly && this.flyLocked?.()) { this.onFlyRefused?.(); return; }
    this.fly = !this.fly;
    this.vy = 0;
    this.mode = Mode.Ground;
  }

  place(x: number, z: number, yaw = this.yaw, y?: number) {
    this.seated = false;
    const top = this.ground.topAt?.(x, z) ?? this.ground.heightAt(x, z);
    this.pos.set(x, y ?? top + EYE, z);
    if (this.pos.y < EYE) this.pos.y = EYE;
    if (y === undefined && this.sea(x, z) - top >= SWIM_DEPTH) { this.pos.y = this.sea(x, z) + FLOAT; this.mode = Mode.Swim; }
    else this.mode = Mode.Ground;
    this.yaw = yaw;
    this.vy = 0;
  }

  private sea(x: number, z: number) { return this.seaAt?.(x, z) ?? 0; }
  /** what the walker stands on at (x, z): the ground, or a deck under its feet */
  private floor(x: number, z: number) {
    return this.ground.floorAt ? this.ground.floorAt(x, z, this.pos.y - EYE) : this.ground.heightAt(x, z);
  }

  /** on the ground (or in water shallow enough to stand): gravity, jumps */
  private walk(g: number, jump: boolean, dt: number) {
    // on dry beach sand the feet sink a few centimetres (sand.ts)
    const floor = g + EYE - sandSink(this.pos.x, this.pos.z, g);
    if (jump && this.onGround) { this.vy = 4.2; this.onGround = false; }
    else if (this.onGround && this.pos.y > floor && this.pos.y - floor <= STEP_DOWN) {
      // down a stair or a slope: stay on it
      this.pos.y = floor;
      this.vy = 0;
      this.mode = Mode.Ground;
      return;
    }
    this.vy -= GRAVITY * dt;
    this.pos.y += this.vy * dt;
    if (this.pos.y <= floor) {
      this.pos.y = floor;
      this.vy = 0;
      this.onGround = true;
    }
    this.mode = this.onGround ? Mode.Ground : Mode.Air;
  }

  /** in deep water: falling in, floating at the surface, diving, swimming under water (climb: vertical speed
   * the stroke gives when looking up or down) */
  private swim(g: number, sea: number, dt: number, up: boolean, down: boolean, climb: number) {
    const top = sea + FLOAT;
    this.onGround = false;
    if (this.pos.y > top + 0.05 && this.mode !== Mode.Dive && this.mode !== Mode.Swim) {
      // still in the air above the water (jumped off a quay)
      this.vy -= GRAVITY * dt;
      this.pos.y += this.vy * dt;
      this.mode = Mode.Air;
      if (this.pos.y > top) return;
      // into the water: a fall from high up goes under, deeper the higher it was
      if (this.vy < -4) { this.vy *= 0.3; this.mode = Mode.Dive; } else { this.vy = 0; this.mode = Mode.Swim; }
    }
    if (this.mode === Mode.Swim && !down) {
      // at the surface: ride the waves
      this.vy = (top - this.pos.y) * 5;
      this.pos.y += this.vy * dt;
      this.mode = Mode.Swim;
      return;
    }
    // under water: dive (C), up (Space), the stroke, or float up slowly
    this.mode = Mode.Dive;
    let target = climb + (up ? 1.6 : 0) - (down ? 1.6 : 0);
    if (!up && !down && climb === 0) target = 0.6;          // floats up by itself
    this.vy += (target - this.vy) * Math.min(1, dt * 3);
    this.pos.y += this.vy * dt;
    if (this.pos.y < g + 0.45) { this.pos.y = g + 0.45; this.vy = Math.max(this.vy, 0); }
    if (this.pos.y >= top - 0.05 && this.vy >= 0 && !down) { this.pos.y = Math.min(this.pos.y, top); this.mode = Mode.Swim; }
  }

  update(dt: number) {
    if (this.riding) { this.vy = 0; this.onGround = true; this.mode = Mode.Ground; return; }
    if (this.seated) {
      const k = this.frozen ? NO_KEYS : this.keys;
      if (k.has('ArrowLeft')) this.yaw += dt * 1.6;
      if (k.has('ArrowRight')) this.yaw -= dt * 1.6;
      if (k.has('ArrowUp')) this.pitch = Math.min(this.pitch + dt * 1.2, 1.5);
      if (k.has('ArrowDown')) this.pitch = Math.max(this.pitch - dt * 1.2, -1.5);
      this.vy = 0; this.onGround = true; this.mode = Mode.Ground;
      this.camera.position.copy(this.pos);
      this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      return;
    }
    const k = this.frozen ? NO_KEYS : this.keys;
    const stick = this.frozen ? { x: 0, y: 0 }
      : Math.hypot(this.padStick.x, this.padStick.y) > Math.hypot(this.stick.x, this.stick.y) ? this.padStick : this.stick;
    if (!Number.isFinite(this.pos.y)) this.pos.y = Math.max(this.ground.topAt?.(this.pos.x, this.pos.z) ?? this.ground.heightAt(this.pos.x, this.pos.z), 0) + EYE;
    // arrow keys look around as well (no mouse needed)
    if (k.has('ArrowLeft')) this.yaw += dt * 1.6;
    if (k.has('ArrowRight')) this.yaw -= dt * 1.6;
    if (k.has('ArrowUp')) this.pitch = Math.min(this.pitch + dt * 1.2, 1.5);
    if (k.has('ArrowDown')) this.pitch = Math.max(this.pitch - dt * 1.2, -1.5);

    const amount = Math.min(Math.hypot(stick.x, stick.y), 1);
    let fwd = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0) - stick.y;
    let side = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) + stick.x;
    if (this.navYaw !== null && !this.fly && !this.frozen && this.mode === Mode.Ground) {
      // automatic walk along the navigator line: turn smoothly onto it and walk (never run)
      const diff = Math.atan2(Math.sin(this.navYaw - this.yaw), Math.cos(this.navYaw - this.yaw));
      this.yaw += Math.max(-2.4 * dt, Math.min(2.4 * dt, diff));
      fwd = Math.abs(diff) > 1.2 ? 0.25 : 1;
      side = 0;
    }
    // joystick: speed grows with how far it is pushed, easing into a run near the rim (a thumb
    // rarely holds the very edge, and the old 0.92 threshold made running nearly unreachable);
    // no running while aiming. The curve gives a half-pushed stick most of the walk, not half.
    const keysMove = k.has('KeyW') || k.has('KeyS') || k.has('KeyA') || k.has('KeyD');
    const stickOnly = amount > 0 && !keysMove && this.navYaw === null;
    const sprint = k.has('ShiftLeft') || k.has('ShiftRight') || (!this.frozen && this.padSprint);
    const run = this.navYaw === null && (sprint || amount > 0.85) && this.aimSlow === 1;
    const scale = stickOnly && !(run && amount > 0.85 && !sprint) ? 0.3 + 0.7 * amount : 1;
    const inWater = !this.fly && (this.mode === Mode.Swim || this.mode === Mode.Dive);
    const wading = !this.fly && !inWater && this.sea(this.pos.x, this.pos.z) - this.floor(this.pos.x, this.pos.z) > 0.6;
    // on land: walk, run, the stick's walk-to-run blend, or the navigator's brisk automatic walk
    let land = WALK_SPEED;
    if (this.navYaw !== null) land = AUTO_WALK_SPEED;
    else if (run && stickOnly && amount > 0.85 && !sprint)
      land = WALK_SPEED + (RUN_SPEED - WALK_SPEED) * Math.min(1, (amount - 0.85) / 0.15);
    else if (run) land = RUN_SPEED;
    // dry sand is slow going, the wet strip at the waterline almost firm (sand.ts)
    const sandK = !this.fly && !inWater && !wading
      ? sandSpeedFactor(this.pos.x, this.pos.z, this.floor(this.pos.x, this.pos.z), run) : 1;
    const speed = (this.fly ? (run ? 180 : 40) : inWater ? (run ? 2.4 : 1.4) : wading ? (run ? 3 : 1.8) : land * this.aimSlow * sandK) * scale;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    // forward = (-sin(yaw), -cos(yaw)) in x/z, right = (cos(yaw), -sin(yaw))
    let mx = -sy * fwd + cy * side;
    let mz = -cy * fwd - sy * side;
    const l = Math.hypot(mx, mz);
    if (l > 0) { mx /= l; mz /= l; }

    const jump = k.has('Space') || (!this.frozen && this.padJump);
    const dive = k.has('KeyC') || k.has('ControlLeft') || (!this.frozen && this.padDive);
    if (this.fly) {
      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      this.pos.x += (mx * (fwd !== 0 ? cp : 1)) * speed * dt;
      this.pos.z += (mz * (fwd !== 0 ? cp : 1)) * speed * dt;
      this.pos.y += (fwd * sp + ((jump ? 1 : 0) - (dive ? 1 : 0))) * speed * dt;
      const g = Math.max(this.ground.heightAt(this.pos.x, this.pos.z), 0) + 1;
      if (this.pos.y < g) this.pos.y = g;
    } else {
      // under water the stroke goes where the camera looks (up and down too)
      const under = this.mode === Mode.Dive;
      const hor = under && fwd !== 0 ? Math.cos(this.pitch) : 1;
      // in steps of at most 10 cm: a run (9 m/s) or a slow frame must not jump over a wall line in one go
      const total = speed * dt * (l > 0 ? 1 : 0) * hor;
      const steps = Math.max(1, Math.ceil(total / 0.1));
      for (let i = 0; i < steps; i++) {
        const px = this.pos.x, pz = this.pos.z;
        this.pos.x += (mx * total) / steps;
        this.pos.z += (mz * total) / steps;
        if (this.ground.collide) {
          [this.pos.x, this.pos.z] = this.ground.collide(this.pos.x, this.pos.z, this.pos.y - EYE, px, pz);
        }
        // a swimmer cannot climb a cliff or a high quay
        if (inWater && this.floor(this.pos.x, this.pos.z) > this.sea(this.pos.x, this.pos.z) + CLIMB) { this.pos.x = px; this.pos.z = pz; break; }
      }
      const g = this.floor(this.pos.x, this.pos.z);
      const sea = this.sea(this.pos.x, this.pos.z);
      if (sea - g < SWIM_DEPTH) this.walk(g, jump, dt);
      else this.swim(g, sea, dt, jump, dive, under && fwd !== 0 ? fwd * Math.sin(this.pitch) * speed : 0);
    }
    this.camera.position.copy(this.pos);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}
