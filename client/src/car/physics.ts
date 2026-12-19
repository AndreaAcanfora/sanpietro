import { ASPHALT, type Surface } from './surface';

/**
 * How a car moves: a rigid body on four tyres, stepped at 120 Hz. Pure (no three.js), so it is tested on its own
 * (test/car.test.ts).
 *
 * - Tyres: slip angle -> lateral force with a peak and a gentle fall past it (a simplified Pacejka curve), each axle
 *   limited by its friction circle (grip used to drive or brake is taken from cornering). Loads move between the
 *   axles with acceleration and braking (the nose dives, the front grips more when braking).
 * - Engine: torque curve of a small petrol engine (the class's peak torque and the rpm of the peak), rev limiter,
 *   engine braking; front-wheel drive (the race coupé and the mid-engined car, spec.drive 'rear': rear-wheel drive,
 *   the tail stepping out under power; the off-roaders and the rally hatch, 'all': four-wheel drive, the torque split
 *   between the axles by spec.drive_rear), wheelspin when the driven tyres cannot take the torque.
 * - Gearbox: automatic, five gears and reverse; up and down shifts by rpm and throttle, a short torque cut while
 *   shifting; a slipping clutch when moving off. Reverse is engaged by holding the brake at a standstill (as in
 *   driving games): then the brake pedal drives backwards and the accelerator brakes.
 * - Handling in the manner of GTA V (CAR_MU and below): sticky tyres whose grip falls off gently past a wide slip
 *   angle, so a car corners hard and slides progressively; each class its own grip (spec.grip; spec.offroad: the
 *   off-roaders keep more of it on loose ground); on the throttle with the wheel turned a rear- or four-wheel-driven
 *   car lets its tail out and holds the slide, lifting brings it back.
 * - Brakes: 75/25 front to rear with ABS (no axle locks, the car still steers; a car's stop from 100 km/h in about
 *   30 m); the handbrake locks the rear wheels (the tail slides out, the front wheels given their whole lock).
 *   Hill hold at a standstill.
 * - Ground: the car sits on the ground under its four wheels (pitch and roll of the slope), gravity pulls it down
 *   hills, it flies off crests and lands; steps higher than 30 cm (kerbs of stairs, walls) stop it. In the air it
 *   turns on as it left the ramp and the pedals and the wheel tilt it; it lands clean as the ground lies, or hard
 *   and slower, and is always back on its wheels.
 * - Obstacles: three circles along the car against the world's colliders, with an impulse at the contact point
 *   (a glancing hit turns the car).
 * - The sea: the car floats a moment, the engine drowns, it sinks.
 * - The ground (surface.ts): each axle's tyres grip, roll and drift by what is under them (asphalt, paving, a dirt
 *   track, grass, macchia); rough ground shakes the body.
 *
 * - Two-wheelers (spec.bike: the scooter and the motorcycle of assets/src/bikes.py): the same body on two tyres in line
 *   (a narrow track), driven by the rear wheel, leaning into turns (lean: the angle that balances the turn), no roll
 *   from the slope across.
 *
 * Frame: the game's (x east, y up, z south); yaw as the player's (0 faces north, forward = (-sin, -cos)).
 * In the body's frame x is forward and y to the left; positive yaw rate turns left; positive steer turns left.
 */

export interface CarSpec {
  kind: string; L: number; W: number; H: number; wheelbase: number; front_overhang: number; track: number;
  wheel_radius: number; clearance: number; mass: number; torque: number; torque_rpm: number; power: number;
  gears: number[]; final: number; redline: number;
  /** the wheels' centres by node: a car's wheel_fl, wheel_fr, wheel_rl, wheel_rr; a two-wheeler's wheel_f, wheel_r */
  wheels: Record<string, [number, number, number]>;
  seat: [number, number, number]; eye: [number, number, number]; stand: [number, number, number];
  hinge: [number, number, number]; handle: [number, number, number]; door_open: number; steer: { centre: [number, number, number]; radius: number };
  exhaust: [number, number, number]; headlights: [number, number, number][];
  /** cylinders of the engine (its note: audio.ts); four when not given */
  cylinders?: number;
  /** the driven wheels: a car's front ones unless 'rear' (the race coupé) or 'all' (four-wheel drive); a
   * two-wheeler's rear one */
  drive?: 'front' | 'rear' | 'all';
  /** four-wheel drive: the share of the torque sent to the rear wheels; 0.5 when not given */
  drive_rear?: number;
  /** the tyres' grip as a share of a city car's (a race car's more, an off-roader's less); 1 when not given */
  grip?: number;
  /** how much of the grip lost on loose ground an off-roader keeps (0..1, OFFROAD of it at most); 0 when not given */
  offroad?: number;
  /** the share of the weight on the front wheels; 0.6 (engine in front, front-wheel drive) when not given */
  weight_front?: number;
  /** a two-wheeler (assets/src/bikes.py) and what only it has: the lean on its side stand when parked (rad, to the
   * left), the grips (at rest, left and right), the ignition key, the side stand's pivot, the axis it folds up about
   * and by how much (rad) */
  bike?: boolean; lean?: number; grips?: [number, number, number][]; key?: [number, number, number];
  /** how it is sat on (steal.ts bikeStyle): 'scooter' upright, the feet forward on the floorboard; 'moto' on the pegs */
  ride?: 'scooter' | 'moto';
  stand_pivot?: [number, number, number]; stand_axis?: [number, number, number]; stand_up?: number;
}

/** what the driver does: pedals 0..1 (accelerator, brake), steering -1 (right) .. 1 (left), handbrake.
 * heldOnGrid: a race countdown is running (mission.ts) — the engine revs with the accelerator, the
 * steering still turns the wheels, but no torque reaches them and the car does not move until VIA */
export interface Controls { accel: number; brake: number; steer: number; handbrake: boolean; heldOnGrid?: boolean }
export const NO_CONTROLS: Controls = { accel: 0, brake: 0, steer: 0, handbrake: false };

/** the world around the car */
export interface CarWorld {
  /** height of the ground (or a deck) at (x, z), for something at height y */
  ground(x: number, z: number, y: number): number;
  /** push a circle of radius r at (x, z), standing on y, out of the obstacles: the correction (dx, dz), or null */
  push?(x: number, z: number, y: number, r: number): [number, number] | null;
  /** the sea's surface at (x, z) */
  sea?(x: number, z: number): number;
  /** what the ground is at (x, z) for a wheel at height y (surface.ts); asphalt when not given */
  surface?(x: number, z: number, y: number): Surface;
}

/** where the car is drawn: its pose between the last two physics steps (Car.view) */
export interface CarView {
  x: number; y: number; z: number; yaw: number;
  slopePitch: number; slopeRoll: number; leanPitch: number; leanRoll: number; lean: number; heave: number;
  /** the car's middle (the model's origin) */
  cx: number; cz: number;
}
const POSE_KEYS = ['x', 'y', 'z', 'yaw', 'slopePitch', 'slopeRoll', 'leanPitch', 'leanRoll', 'lean', 'heave'] as const;

export const G = 9.81;
const H = 1 / 120;              // physics step, s
const MU = 1.05;                 // a two-wheeler's tyre grip on dry asphalt
const MU_SLIDE = 0.8;            // locked or spinning tyres
const RHO_CDA = 1.2 * 0.33;      // air density times drag coefficient (times area below)
const CRR = 0.013;               // rolling resistance
const IDLE = 850;
const EFF = 0.9;                 // drivetrain efficiency
const SHIFT_TIME = 0.28;
const REVERSE_RATIO = 3.55;
const CG_HEIGHT = 0.52;
const STEP_MAX = 0.3;            // the highest step the wheels climb (m)
const MAX_STEER = 0.6;           // wheel lock at a standstill, rad (34 degrees)
// Handling of a car (not a two-wheeler) made to be driven, as in a driving game rather than a simulator: measured
// before, holding a steering key for two seconds spun the car round at any speed from 40 km/h, a slalom at 80 spun it,
// and braking hard in a bend left it sideways (slip angles of 34 to 80 degrees). Now it turns as hard as its tyres
// allow and stays pointing where it goes; the handbrake still throws the tail out, and the assists let it come back.
// Then made to feel as GTA V's cars do (its handling files: tyres of about 1.5 to 2 g whose grip peaks at a wide slip
// angle and falls off only a little past it; strong brakes; a car that turns as soon as it is steered): measured before,
// a car cornered at 1.05 g at most, stopped from 100 km/h in 37 m, and would not slide under power (2 to 4 degrees).
const CAR_MU = 1.42;             // a car's tyres on dry asphalt (times spec.grip): it corners at about 1.4 g...
const SLIP_WIDTH = 0.7;          // ...their grip peaking at a wider slip angle (about 11 degrees, the curve's B times this)
const BRAKE_G = 1.32;            // a car's brakes (g): from 100 km/h to a stop in about 30 m
const TURN_LIMIT = 0.9;          // at speed, full lock is the steering angle of a turn at this share of the grip...
const PEAK_SLIP = 0.14;          // ...plus about the front tyres' peak slip angle (rad)
const REAR_GRIP = 1.25;          // the rear tyres grip this much more than the front: the car understeers, it does not spin
const DRIFT = 0.8;               // with the accelerator down and the wheel turned, a rear- or four-wheel-driven car's yaw
                                 // limiter lets go by this much...
const POWER_SLIDE = 0.3;         // ...and its rear tyres hold this much less sideways: the tail steps out on the throttle,
                                 // is held there with the accelerator and the wheel, and comes back when lifting
const DRIFT_TC = 0.3;            // (and its traction control passes that much less drive then, or the tail would go round)
const HANDBRAKE_SLIDE = 0.62;    // the rear tyres locked by the handbrake slide at this grip: the tail swings round...
const AIR_TILT = 2.6;            // in the air, the pedals and the wheel tilt the car this fast (rad/s^2)...
const AIR_DAMP = 1.2;            // ...against a little damping (1/s)
const LAND_CLEAN = 0.3;          // landing within this of the ground's slope (rad) keeps the speed
const STEER_IN = 3.6, STEER_BACK = 5;   // how fast the front wheels turn (rad/s at a standstill), and back
const HANDBRAKE_LOCK = 0.45;     // ...the front wheels turned up to this much (rad) whatever the speed
const LOOSE = 1.6;               // a car's grip off asphalt: the surface's (surface.ts) to this power, so that with the
                                 // stickier tyres dirt and grass are as much slipperier than asphalt as they were
const OFFROAD = 0.5;             // spec.offroad: this share of the grip lost off asphalt comes back at most
const ESC = 9;                   // yaw rate beyond what the steering and the tyres ask for, taken out at this rate (1/s)
const COUNTER = 0.6;             // the front wheels steer into a slide by this much of the body's slip angle...
const COUNTER_MAX = 0.22;        // ...at most (rad), as a driver's hands would (and a real car's self-aligning wheel)
const TRACTION = 0.96;           // a rear-driven car's drive, at most this share of its rear tyres' grip
const ESC_RWD = 0.45;            // and its yaw limiter this much lighter: the race coupé slides more, for longer
const LEAN_MAX = 0.8;            // a two-wheeler leans at most this much into a turn, rad (46 degrees)
const TURN_G = 0.9;              // and turns at most this hard, in g (leant over by about 42 degrees)

/** torque of the engine at rpm, as a share of its peak: rising to the peak's rpm, down to three quarters of it at the
 * rev limit (a small petrol engine; a turbo one peaks low and stays flat) */
export function torqueShare(rpm: number, peakRpm: number, redline: number): number {
  if (rpm < 600) return 0;
  if (rpm < peakRpm) return 0.55 + 0.45 * Math.sin(((rpm / peakRpm) * Math.PI) / 2);
  const u = Math.min(1.2, (rpm - peakRpm) / Math.max(1, redline - peakRpm));
  return 1 - 0.25 * u * u;
}

/** smooth noise -1..1 along a distance (m): bumps of rough ground, one every metre and a half or so */
export function bumps(d: number): number {
  const i = Math.floor(d / 1.5), f = d / 1.5 - i, u = f * f * (3 - 2 * f);
  const h = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
  return h(i) + (h(i + 1) - h(i)) * u;
}

/** lateral force of a tyre as a share of its grip, for slip angle a (rad): peaks near 8 degrees, falls a little after */
export function lateralShare(a: number, B = 18): number {
  return Math.sin(1.3 * Math.atan(B * a));
}

export type Engine = 'off' | 'cranking' | 'on';

export class Car {
  // where it is
  x = 0; y = 0; z = 0; yaw = 0;
  /** body-frame speeds: forward, to the left (m/s); yaw rate (rad/s, + left); vertical speed */
  vx = 0; vy = 0; r = 0; vUp = 0;
  /** angle of the front wheels (rad, + left) */
  steer = 0;
  engine: Engine = 'off';
  /** the engine's strength left (damage.ts powerFactor): a hurt car pulls less, a wreck not at all */
  powerScale = 1;
  rpm = 0;
  /** -1 reverse, 0 neutral, 1.. forward */
  gear = 1;
  /** seconds left of a gear change */
  shifting = 0;
  // read by the game: sounds, lights, the speedometer
  /** how hard the tyres slide or spin, 0..1 (squeal, smoke, skid marks) */
  slide = 0;
  /** where they slide: front, rear (0..1 each) */
  slideF = 0; slideR = 0;
  /** the ABS is working */
  abs = false;
  /** the front wheels spin */
  spin = false;
  /** pedal and lights */
  braking = false; reversing = false;
  /** the rev limiter cut the fuel this step */
  limiter = false;
  /** the last impact: speed into the obstacle (m/s), seconds since */
  impact = 0; impactT = 99;
  /** where it was (world x, z) */
  impactAt: [number, number] = [0, 0];
  /** off the ground */
  airborne = false;
  /** in the sea: how deep the floor is under the surface (m); sunk once the roof goes under */
  wet = 0; sunk = false;
  /** the slope under the car (rad, nose up; left side up) and the body's lean on its springs (visual) */
  slopePitch = 0; slopeRoll = 0; leanPitch = 0; leanRoll = 0;
  /** the body up (+) or down on its springs, over the wheels (m, visual: bumps, landings) */
  heave = 0;
  /** how fast the body's pitch, roll and heave change (their springs) */
  private pitchV = 0; private rollV = 0; private heaveV = 0;
  /** in the air: how fast the body pitches (nose up +) and rolls (left side up +), rad/s */
  private airPitchV = 0; private airRollV = 0;
  /** the slope's pitch a step before (how fast the nose was rising at the take-off) */
  private pitchBefore = 0;
  /** what the front and the rear wheels are on (surface.ts) */
  surfF: Surface = ASPHALT; surfR: Surface = ASPHALT;
  /** metres rolled, for the roughness of the ground */
  private odo = 0;
  /** rolling angle of the front and rear wheels (rad) */
  spinF = 0; spinR = 0;
  /** a two-wheeler's lean into the turn (rad, + to the left) */
  lean = 0;
  /** accelerations in the body frame (m/s^2), for the springs and the load transfer */
  ax = 0; ay = 0;
  private acc = 0;
  /** the pose at the start of the last step, and how far the clock is past that step (0..1 of a step): for view() */
  private before: CarView = { x: 0, y: 0, z: 0, yaw: 0, slopePitch: 0, slopeRoll: 0, leanPitch: 0, leanRoll: 0, lean: 0, heave: 0, cx: 0, cz: 0 };
  private alpha = 1;
  private drawn: CarView = { ...this.before };
  private reverseHold = 0;
  /** ground under the four wheels at the last step (fl, fr, rl, rr) */
  private wheelGround = [0, 0, 0, 0];
  readonly a: number;   // centre of mass to the front axle
  readonly b: number;   // ... to the rear axle
  readonly iz: number;

  constructor(readonly spec: CarSpec) {
    this.a = (1 - (spec.weight_front ?? 0.6)) * spec.wheelbase;   // 60 % of the weight on the front wheels (engine in front)
    this.b = spec.wheelbase - this.a;
    this.iz = (spec.mass * (spec.L * spec.L + spec.W * spec.W)) / 12;
  }

  /** forward speed, m/s (negative backwards) */
  get speed() { return this.vx; }
  get kmh() { return Math.abs(this.vx) * 3.6; }
  /** how far the car's middle (the model's origin) is ahead of the centre of mass (m; negative: behind it) */
  private get mid() { return this.a - (this.spec.L / 2 - this.spec.front_overhang); }

  /** put the car's middle (the model's origin) at (x, z) facing yaw, on the ground, still */
  place(x: number, z: number, yaw: number, world: CarWorld) {
    Object.assign(this, { yaw, vx: 0, vy: 0, r: 0, vUp: 0, steer: 0, airborne: false, leanPitch: 0, leanRoll: 0, heave: 0, pitchV: 0, rollV: 0, heaveV: 0 });
    this.setCentre(x, z);
    const g = this.wheels(world);
    this.wheelGround = g;
    this.y = (g[0] + g[1] + g[2] + g[3]) / 4;
    this.slope(g);
    this.keep();
    this.alpha = 1;
  }

  /** the four wheels' contact points in the world (fl, fr, rl, rr) */
  wheelPoints(): [number, number][] {
    const s = this.spec, f = this.fwd(), l = this.left();
    const c = this.centre();
    const out: [number, number][] = [];
    for (const [along, side] of [[s.L / 2 - s.front_overhang, 1], [s.L / 2 - s.front_overhang, -1],
      [s.L / 2 - s.front_overhang - s.wheelbase, 1], [s.L / 2 - s.front_overhang - s.wheelbase, -1]]) {
      out.push([c[0] + f[0] * along + l[0] * side * s.track / 2, c[1] + f[1] * along + l[1] * side * s.track / 2]);
    }
    return out;
  }
  fwd(): [number, number] { return [-Math.sin(this.yaw), -Math.cos(this.yaw)]; }
  left(): [number, number] { return [-Math.cos(this.yaw), Math.sin(this.yaw)]; }
  /** the car's middle (the model's origin), from the centre of mass */
  centre(): [number, number] {
    const f = this.fwd(), m = this.mid;
    return [this.x + f[0] * m, this.z + f[1] * m];
  }
  /** move the car so that its middle (the model's origin) is at (x, z) */
  setCentre(x: number, z: number) {
    const f = this.fwd(), m = this.mid;
    this.x = x - f[0] * m; this.z = z - f[1] * m;
  }

  private wheels(world: CarWorld): number[] {
    return this.wheelPoints().map(([x, z]) => world.ground(x, z, this.y + 0.6));
  }
  private slope(g: number[]) {
    const s = this.spec;
    this.slopePitch = Math.atan2((g[0] + g[1]) / 2 - (g[2] + g[3]) / 2, s.wheelbase);
    // on two wheels in line nothing rolls it across the slope (the rider keeps it upright)
    this.slopeRoll = s.bike ? 0 : Math.atan2((g[0] + g[2]) / 2 - (g[1] + g[3]) / 2, s.track);
  }

  /** rpm of the engine if the clutch were closed, at the current speed and gear */
  private wheelRpm(gear = this.gear): number {
    const s = this.spec;
    const ratio = gear > 0 ? s.gears[gear - 1] * s.final : gear < 0 ? REVERSE_RATIO * s.final : 0;
    return (Math.abs(this.vx) / s.wheel_radius) * ratio * (60 / (2 * Math.PI));
  }

  /** advance dt seconds */
  update(dt: number, c: Controls, world: CarWorld) {
    this.acc += Math.min(dt, 0.1);
    this.impactT += dt;
    while (this.acc >= H) { this.acc -= H; this.keep(); this.step(c, world); }
    this.alpha = this.acc / H;
  }

  /** the pose before a step */
  private keep() {
    for (const k of POSE_KEYS) this.before[k] = this[k];
  }

  /**
   * Where to draw the car now: its pose between the last two steps, as far between as the clock is past the last one.
   * The physics runs in steps of 1/120 s and the screen at 60, 144 or anything between, so a frame saw sometimes one
   * step, sometimes two or none: drawn at the last step, the car moved in uneven jumps (about 20 cm at 100 km/h) and
   * looked as if the game stuttered. Drawn here it moves evenly, a fraction of a step (at most 8 ms) behind.
   */
  view(): CarView {
    const b = this.before, v = this.drawn, a = this.alpha;
    for (const k of POSE_KEYS) v[k] = b[k] + (this[k] - b[k]) * a;
    v.yaw = b.yaw + Math.atan2(Math.sin(this.yaw - b.yaw), Math.cos(this.yaw - b.yaw)) * a;
    const f0 = -Math.sin(v.yaw), f1 = -Math.cos(v.yaw), m = this.mid;
    v.cx = v.x + f0 * m; v.cz = v.z + f1 * m;
    return v;
  }

  private step(c: Controls, world: CarWorld) {
    const s = this.spec, m = s.mass;
    const speed = Math.abs(this.vx);
    // ---- gear selection (arcade automatic): hold the brake at a standstill for reverse, the accelerator for drive.
    // On the grid neither pedal engages anything: first gear, ready for VIA, however long the brake is held
    if (c.heldOnGrid) { if (this.gear < 1) this.gear = 1; this.reverseHold = 0; }
    else if (speed < 0.6 && this.engine === 'on') {
      if (c.brake > 0.1 && c.accel < 0.1 && this.gear > 0) { this.reverseHold += H; if (this.reverseHold > 0.2) { this.gear = -1; this.reverseHold = 0; } }
      else if (c.accel > 0.1 && this.gear < 0) { this.gear = 1; this.reverseHold = 0; }
      else if (c.brake <= 0.1) this.reverseHold = 0;
    }
    // ---- the ground under each axle
    {
      const f = this.fwd();
      this.surfF = world.surface?.(this.x + f[0] * this.a, this.z + f[1] * this.a, this.y) ?? ASPHALT;
      this.surfR = world.surface?.(this.x - f[0] * this.b, this.z - f[1] * this.b, this.y) ?? ASPHALT;
    }
    const sF = this.surfF, sR = this.surfR;
    // a car's tyres on this ground (an off-roader loses less of its grip on loose ground: spec.offroad), times its own
    const mu = s.bike ? MU : CAR_MU * (s.grip ?? 1);
    const on = (x: Surface) => { const g = x.grip ** LOOSE; return g + (1 - g) * OFFROAD * (s.offroad ?? 0); };
    const onF = s.bike ? sF.grip : on(sF), onR = s.bike ? sR.grip : on(sR);
    const held = (onF + onR) / 2;
    const rev = this.gear < 0;
    const throttle = this.engine === 'on' ? (rev ? c.brake : c.accel) : 0;
    let brake = rev ? c.accel : c.brake;
    // ---- steering: quick at low speed, less lock and slower at speed
    let lock = Math.max(0.1, MAX_STEER / (1 + (speed / 17) ** 2));
    // a two-wheeler is turned by leaning it: past walking pace no tighter than the tyres hold leant over (TURN_G)
    if (s.bike && speed > 1) lock = Math.min(lock, Math.atan((s.wheelbase * TURN_G * G) / (speed * speed)));
    // a car: no more lock than the tightest turn its tyres hold at this speed, so full lock turns hard and does not
    // slide (the same angle at a standstill: MAX_STEER)
    else if (!s.bike) lock = Math.min(MAX_STEER, Math.max(0.09, Math.atan((s.wheelbase * TURN_LIMIT * mu * held * G) / Math.max(speed * speed, 1e-3)) + PEAK_SLIP));
    // with the handbrake pulled the rear lets go anyway: the whole lock, to swing the car round
    if (!s.bike && c.handbrake) lock = Math.max(lock, HANDBRAKE_LOCK);
    // and its front wheels steer into a slide, as the driver's hands would: the body's slip angle past a few degrees
    let counter = 0;
    if (!s.bike && speed > 4 && !this.airborne && !c.handbrake) {
      const beta = Math.atan2(this.vy, Math.abs(this.vx));
      const over = Math.sign(beta) * Math.max(0, Math.abs(beta) - 0.05);
      counter = Math.max(-COUNTER_MAX, Math.min(COUNTER_MAX, over * COUNTER)) * (this.vx < 0 ? -1 : 1);
    }
    const want = c.steer * lock + counter;
    // the wheels follow the driver's hands quickly (a little slower at speed): the car turns as soon as it is steered
    const rate = (Math.abs(want) < Math.abs(this.steer) ? STEER_BACK : STEER_IN) / (1 + speed / 45);
    this.steer += Math.max(-rate * H, Math.min(rate * H, want - this.steer));
    // ---- engine and gearbox
    this.limiter = false;
    let drive = 0;                                         // force at the front wheels' contact, + forward
    if (this.shifting > 0) this.shifting -= H;
    const ratio = this.gear > 0 ? s.gears[this.gear - 1] * s.final : rev ? REVERSE_RATIO * s.final : 0;
    const peak = s.torque * this.powerScale;
    if (this.engine === 'on') {
      const wr = this.wheelRpm();
      const launch = IDLE + throttle * (Math.min(s.torque_rpm, 3200) - IDLE);
      let rpm: number, torque: number;
      if (this.shifting > 0 || ratio === 0 || c.heldOnGrid) {
        // held on the grid the engine revs as in neutral — the accelerator is free, the wheels get nothing,
        // so at VIA the car launches from a standstill exactly as if the pedal went down then
        rpm = this.rpm + ((IDLE + throttle * (s.redline - IDLE)) * (this.shifting > 0 ? 0.6 : 1) - this.rpm) * Math.min(1, H * 8);
        torque = 0;
      } else if (wr < launch) {                            // the clutch slips: the engine pulls at launch rpm
        rpm = this.rpm + (launch - this.rpm) * Math.min(1, H * 10);
        torque = throttle * peak * torqueShare(rpm, s.torque_rpm, s.redline);
      } else {
        rpm = wr;
        torque = throttle > 0 ? throttle * peak * torqueShare(rpm, s.torque_rpm, s.redline) : -peak * 0.35 * (rpm / s.redline);
      }
      if (rpm >= s.redline) { rpm = s.redline; if (torque > 0) { torque = 0; this.limiter = true; } }
      this.rpm = Math.max(IDLE * 0.9, rpm);
      drive = (torque * ratio * EFF) / s.wheel_radius * (rev ? -1 : 1);
      if (this.vx * (rev ? -1 : 1) < -0.5 && torque < 0) drive = 0;    // no engine braking rolling the other way
      // automatic: up at high rpm (sooner with a light foot), down when the rpm sinks
      if (this.gear > 0 && this.shifting <= 0) {
        const up = 2300 + throttle * (s.redline - 500 - 2300);
        const down = 1250 + throttle * 1300;
        if (wr > up && throttle > 0.05 && this.gear < s.gears.length) { this.gear++; this.shifting = SHIFT_TIME; }
        else if (this.gear > 1 && this.wheelRpm(this.gear - 1) < s.redline - 700 && wr < down) { this.gear--; this.shifting = SHIFT_TIME * 0.7; }
      }
    } else if (this.engine === 'cranking') {
      this.rpm += (260 - this.rpm) * Math.min(1, H * 6);
    } else this.rpm = Math.max(0, this.rpm - H * 1800);
    // ---- hill hold: standing still with no throttle, the car does not creep down the slope
    const hold = speed < 0.3 && throttle < 0.05 && Math.abs(this.vy) < 0.5;
    if (hold || c.heldOnGrid) brake = Math.max(brake, 1);
    // ---- loads on the axles: weight, the slope, the load moved by acceleration
    const cosS = Math.cos(this.slopePitch) * Math.cos(this.slopeRoll);
    const transfer = (m * this.ax * CG_HEIGHT) / s.wheelbase;
    const fzF = Math.max(0.15 * m * G, (m * G * cosS * this.b) / s.wheelbase - transfer);
    const fzR = Math.max(0.15 * m * G, (m * G * cosS * this.a) / s.wheelbase + transfer);
    const ground = !this.airborne;
    // ---- tyres, in each tyre's frame
    const d = this.steer, cd = Math.cos(d), sd = Math.sin(d);
    const vfy = this.vy + this.a * this.r, vry = this.vy - this.b * this.r;
    const fLong = this.vx * cd + vfy * sd, fLat = -this.vx * sd + vfy * cd;
    const rLong = this.vx, rLat = vry;
    const slip = (lat: number, long: number) => Math.atan2(lat, Math.max(Math.abs(long), 2));
    const aF = slip(fLat, fLong), aR = slip(rLat, rLong);
    // on loose ground the rear's extra grip fades (gripping less, the tail lets go more readily: a car drifts on a dirt
    // track and does not on asphalt)
    const gripF = mu * onF * fzF, gripR = mu * onR * fzR * (s.bike ? 1 : 1 + (REAR_GRIP - 1) * onR * onR);
    // brakes: 70 % front, with ABS (each axle at most 92 % of its grip, so it keeps steering)
    const total = brake * (s.bike ? 1.05 : BRAKE_G) * m * G;
    // (a car's rear brakes a little lighter since the harder braking, held well short of their grip, so that braking
    // hard in a bend leaves the rear tyres the grip to keep the tail in line)
    let bF = total * (s.bike ? 0.7 : 0.75), bR = total * (s.bike ? 0.3 : 0.25);
    this.abs = false;
    if (bF > 0.92 * gripF) { bF = 0.92 * gripF; this.abs = speed > 2; }
    const rearAbs = s.bike ? 0.92 : 0.75;
    if (bR > rearAbs * gripR) { bR = rearAbs * gripR; this.abs = this.abs || speed > 2; }
    const sgn = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);
    const fade = (v: number) => Math.min(1, Math.abs(v) / 0.4);        // brakes and rolling fade out at a standstill
    // a car drives its front wheels, a two-wheeler its rear one; a four-wheel-driven car both, split by drive_rear
    const bike = !!s.bike, rwd = bike || s.drive === 'rear', awd = !bike && s.drive === 'all';
    const toRear = rwd ? 1 : awd ? Math.max(0, Math.min(1, s.drive_rear ?? 0.5)) : 0;
    let driveF = drive * (1 - toRear), driveR = drive * toRear;
    // the throttle slide (DRIFT, POWER_SLIDE): the accelerator past 40 % and the wheel turned, forwards, on the ground
    const drift = !bike && (rwd || awd) && !rev && speed > 3
      ? Math.max(0, Math.min(1, (c.accel - 0.4) / 0.5)) * Math.min(1, Math.abs(c.steer) / 0.5) : 0;
    // (less of it on loose ground, where the tail lets go readily as it is; an off-roader's, made for it, slides on)
    const loose = 1 - (1 - onR * onR) * (1 - (s.offroad ?? 0));
    const gripRd = gripR * (1 - POWER_SLIDE * drift * loose), tc = TRACTION - DRIFT_TC * drift;
    // a rear-driven car's traction control: no more drive than its tyres take, so it launches cleanly instead of
    // smoking its tyres for three seconds; near the limit the friction circle still lets the tail step out. A
    // four-wheel-driven car's the same on each axle (its centre differential sends the torque where it grips)
    if (rwd && !bike && Math.abs(driveR) > tc * gripRd) driveR = Math.sign(driveR) * tc * gripRd;
    if (awd) {
      if (Math.abs(driveF) > TRACTION * gripF) driveF = Math.sign(driveF) * TRACTION * gripF;
      if (Math.abs(driveR) > tc * gripRd) driveR = Math.sign(driveR) * tc * gripRd;
    }
    drive = driveF + driveR;
    let FxF = driveF - (bF * fade(fLong) + (CRR + sF.roll) * fzF) * sgn(fLong);
    // the driven tyres can only pass on so much: past it they spin
    const spinFront = !!driveF && Math.abs(driveF) > gripF * 0.98 && ground;
    const spinRear = !!driveR && Math.abs(driveR) > gripRd * 0.98 && ground;
    this.spin = spinFront || spinRear;
    if (spinFront) FxF = sgn(driveF) * MU_SLIDE * sF.grip * fzF - (bF * fade(fLong)) * sgn(fLong);
    const wide = s.bike ? 1 : SLIP_WIDTH;
    let FyF = -gripF * lateralShare(aF, sF.B * wide);
    if (FxF * FxF + FyF * FyF > gripF * gripF) FyF = sgn(FyF) * Math.sqrt(Math.max(0, gripF * gripF - FxF * FxF));
    let FxR: number, FyR: number;
    const rearSpeed = Math.hypot(rLong, rLat);
    if (c.handbrake && rearSpeed > 0.3) {                  // locked rear wheels slide against their motion
      const slide = (s.bike ? MU_SLIDE : HANDBRAKE_SLIDE) * onR * fzR;
      FxR = (-slide * rLong) / rearSpeed; FyR = (-slide * rLat) / rearSpeed;
    } else {
      if (c.handbrake) bR = Math.max(bR, 0.9 * gripR);
      FxR = driveR - (bR * fade(rLong) + (CRR + sR.roll) * fzR) * sgn(rLong);
      if (spinRear) FxR = sgn(driveR) * MU_SLIDE * sR.grip * fzR - (bR * fade(rLong)) * sgn(rLong);
      FyR = -gripRd * lateralShare(aR, (sR.B + 1) * wide);
      if (FxR * FxR + FyR * FyR > gripRd * gripRd) FyR = sgn(FyR) * Math.sqrt(Math.max(0, gripRd * gripRd - FxR * FxR));
    }
    if (!ground) { FxF = FyF = FxR = FyR = 0; }
    // ---- forces on the body
    const area = s.W * s.H * 0.82;
    let Fx = FxF * cd - FyF * sd + FxR - 0.5 * RHO_CDA * area * this.vx * Math.abs(this.vx);
    let Fy = FxF * sd + FyF * cd + FyR;
    const Mz = this.a * (FxF * sd + FyF * cd) - this.b * FyR;
    if (ground) {
      Fx -= m * G * Math.sin(this.slopePitch);             // downhill
      Fy -= m * G * Math.sin(this.slopeRoll) * 0.5;
    }
    // the sea: thick drag, no grip once it floats
    if (this.wet > 0.2) { Fx -= this.vx * m * 1.5; Fy -= this.vy * m * 1.5; }
    // ---- integrate
    const axb = Fx / m, ayb = Fy / m;
    this.vx += (axb + this.vy * this.r) * H;
    this.vy += (ayb - this.vx * this.r) * H;
    this.r += (Mz / this.iz) * H;
    // stability (a car, on the ground, the handbrake off): a yaw rate beyond what the steering asks, and beyond what the
    // tyres can hold at this speed, is taken out (the spin that braking in a bend or a quick flick started)
    if (!s.bike && ground && !c.handbrake && speed > 3) {
      const ask = (this.vx * Math.tan(this.steer)) / s.wheelbase, most = (mu * held * G) / speed;
      const target = Math.max(-most, Math.min(most, ask));
      const excess = this.r - target;
      if (excess * this.r > 0) this.r -= excess * Math.min(1, H * ESC * held * held * (s.drive === 'rear' ? ESC_RWD : 1) * (1 - DRIFT * drift));
    }
    this.ax += (axb - this.ax) * Math.min(1, H * 12);
    this.ay += (ayb - this.ay) * Math.min(1, H * 12);
    // slow: blend into rolling without slip (the tyre model is stiff there)
    const slow = Math.min(1, Math.abs(this.vx) / 2.5);
    if (ground && slow < 1 && !(c.handbrake && rearSpeed > 0.3)) {
      const rk = (this.vx * Math.tan(this.steer)) / s.wheelbase;
      this.r += (rk - this.r) * (1 - slow);
      this.vy *= 1 - Math.min(1, H * 10) * (1 - slow);
    }
    // standing still: stay put (brakes, hill hold)
    if (ground && speed < 0.25 && brake > 0.3 && Math.abs(drive) < 1) { this.vx = 0; this.vy *= 0.5; this.r *= 0.5; }
    // held on the grid: no creep, no roll-in, no yaw from the steering — the car leaves only at VIA,
    // from a standstill, whatever the pedals, the handbrake or the slope under it are doing
    if (c.heldOnGrid) { this.vx = 0; this.vy = 0; this.r = 0; }
    // ---- move, with steps and obstacles
    const f = this.fwd(), l = this.left();
    const px = this.x, pz = this.z;
    if (!c.heldOnGrid) {
      this.x += (this.vx * f[0] + this.vy * l[0]) * H;
      this.z += (this.vx * f[1] + this.vy * l[1]) * H;
      this.yaw += this.r * H;
    }
    let g = this.wheels(world);
    // a step too high in front of a wheel: back off, as against a wall
    const blocked = g.some((h, i) => h - this.wheelGround[i] > STEP_MAX && h - this.y > STEP_MAX);
    if (blocked) {
      const vxw = this.vx * f[0] + this.vy * l[0], vzw = this.vx * f[1] + this.vy * l[1], v = Math.hypot(vxw, vzw);
      this.x = px; this.z = pz;
      if (v > 0.01) this.hit(-vxw / v, -vzw / v, this.centre(), 0.1);
      g = this.wheels(world);
    }
    this.collide(world);
    // ---- up and down: on the ground, or flying
    const target = (g[0] + g[1] + g[2] + g[3]) / 4;
    const prevGround = (this.wheelGround[0] + this.wheelGround[1] + this.wheelGround[2] + this.wheelGround[3]) / 4;
    if (this.airborne) {
      this.vUp -= G * H;
      this.y += this.vUp * H;
      // in the air the body keeps turning as it left the ramp, and the driver tilts it (as in GTA): the accelerator
      // dips the nose, the brake lifts it, the wheel rolls it; a car not a two-wheeler
      if (!s.bike) {
        this.airPitchV += ((c.brake - c.accel) * AIR_TILT - this.airPitchV * AIR_DAMP) * H;
        this.airRollV += (-c.steer * AIR_TILT - this.airRollV * AIR_DAMP) * H;
        this.slopePitch = Math.max(-1.2, Math.min(1.2, this.slopePitch + this.airPitchV * H));
        this.slopeRoll = Math.max(-1.2, Math.min(1.2, this.slopeRoll + this.airRollV * H));
      }
      if (this.y <= target) {
        if (this.vUp < -2.5) { this.impact = -this.vUp; this.impactT = 0; this.impactAt = this.centre(); }
        this.heaveV += this.vUp * 0.5;                     // the springs take the landing: the body sinks, comes back
        this.y = target; this.vUp = 0; this.airborne = false;
        if (!s.bike) this.land(g);
      }
    } else {
      const free = this.y + this.vUp * H - 0.5 * G * H * H;
      if (free > target + 0.04 && this.vUp > 0.5) {         // the ground fell away faster than gravity: off a crest
        this.airborne = true;
        this.y = free; this.vUp -= G * H;
        // turning as the ramp turned it: a kicker throws the nose up, a crest lets it fall
        this.airPitchV = Math.max(-1.5, Math.min(1.5, (this.slopePitch - this.pitchBefore) / H));
        this.airRollV = 0;
      } else {
        const was = this.vUp;
        this.vUp += ((target - prevGround) / H - this.vUp) * 0.5;
        this.y = target;
        // a bump pushes the wheels up faster than the body follows: the body dips and rises on its springs
        this.heaveV -= (this.vUp - was) * 0.35;
      }
    }
    this.wheelGround = g;
    this.pitchBefore = this.slopePitch;
    if (!this.airborne || s.bike) this.slope(g);
    // ---- the sea
    const sea = world.sea?.(this.x, this.z);
    if (sea !== undefined && target < sea - 0.3) {
      this.wet = sea - this.y;
      if (this.wet > 0.6 && this.engine !== 'off') { this.engine = 'off'; }
      if (this.wet > s.H + 0.2) this.sunk = true;
    } else this.wet = 0;
    // ---- what the game shows and plays
    const over = (a: number) => Math.max(0, Math.min(1, (Math.abs(a) - 0.12) / 0.25));
    const v = Math.hypot(this.vx, this.vy);
    this.slideF = ground ? Math.max(over(aF) * Math.min(1, v / 5), spinFront ? 0.8 : 0) : 0;
    this.slideR = ground ? Math.max(over(aR) * Math.min(1, v / 5), c.handbrake && rearSpeed > 2 ? 0.9 : 0, spinRear ? 0.8 : 0) : 0;
    this.slide = Math.max(this.slideF, this.slideR);
    this.braking = !!c.heldOnGrid || c.brake > 0.05 && !rev || c.accel > 0.05 && rev;
    this.reversing = rev;
    this.spinF += ((spinFront ? Math.sign(driveF) * 25 : fLong) / s.wheel_radius) * H;
    this.spinR += (c.handbrake ? 0 : (spinRear ? Math.sign(driveR) * 25 : rLong) / s.wheel_radius) * H;
    // two wheels: leaning in as far as balances the turn (the speed times the turn's rate against gravity), less
    // in the air, upright at a standstill
    if (bike) {
      const want = ground ? Math.max(-LEAN_MAX, Math.min(LEAN_MAX, Math.atan2(this.vx * this.r, G))) : this.lean * 0.98;
      this.lean += (want - this.lean) * Math.min(1, H * 9);
    }
    // the body on its springs: nose down braking, up accelerating, outwards in turns, with the little overshoot and the
    // settling of a body with weight (pitch about 1.4 Hz, roll 1.3, heave 1.9, under-damped), where it used to follow
    // the accelerations stiffly; a two-wheeler's roll is its lean
    const spring = (x: number, v: number, to: number, w: number, z: number) => v + (w * w * (to - x) - 2 * z * w * v) * H;
    // (and more of it since the GTA-style tuning, its harder braking and cornering shown: softer springs, a tall car
    // rolling more than a low one)
    const tall = Math.max(0.6, Math.min(1.5, 0.6 + (s.H - 1.1) * 1.2));
    this.pitchV = spring(this.leanPitch, this.pitchV, Math.max(-0.085, Math.min(0.085, this.ax * 0.0075)), 7.5, 0.45);
    this.rollV = spring(this.leanRoll, this.rollV, bike ? 0 : Math.max(-0.12, Math.min(0.12, -this.ay * 0.0085 * tall)), 6.8, 0.4);
    // rough ground (surface.ts): the wheels follow its bumps, about every metre and a half, more with speed
    this.odo += Math.abs(this.vx) * H;
    const rough = ground ? Math.max(sF.bump, sR.bump) * Math.min(3, Math.abs(this.vx) / 10) : 0;
    const bumpY = rough * bumps(this.odo), bumpR = rough * bumps(this.odo * 0.8 + 37);
    this.heaveV = spring(this.heave, this.heaveV, bumpY, 12, 0.45);
    if (!bike) this.rollV += (bumpR - bumpY) * 0.6 * 8 * 8 * H;
    this.leanPitch += this.pitchV * H; this.leanRoll += this.rollV * H; this.heave += this.heaveV * H;
    this.leanPitch = Math.max(-0.1, Math.min(0.1, this.leanPitch));
    this.leanRoll = Math.max(-0.13, Math.min(0.13, this.leanRoll));
    if (Math.abs(this.heave) > 0.09) { this.heave = Math.sign(this.heave) * 0.09; this.heaveV *= -0.3; }
  }

  /**
   * Down on the wheels after a jump: the body takes the ground's slope. Landing about as the ground lies (within
   * LAND_CLEAN), it keeps its speed and only rocks on its springs; landing on its nose, its tail or a side, it loses
   * speed the worse it was and rocks hard, and stands on its wheels again (a car here never ends on its roof).
   */
  private land(g: number[]) {
    const pitch = this.slopePitch, roll = this.slopeRoll;
    this.slope(g);
    const off = Math.hypot(pitch - this.slopePitch, roll - this.slopeRoll);
    // the body rocks on: what it was tilted by, into its springs (they keep it in bounds)
    this.pitchV += (pitch - this.slopePitch) * 6;
    this.rollV += (roll - this.slopeRoll) * 6;
    if (off > LAND_CLEAN) {
      const keep = Math.max(0.35, 1 - (off - LAND_CLEAN) * 0.9), lost = Math.hypot(this.vx, this.vy) * (1 - keep);
      this.vx *= keep; this.vy *= keep; this.r *= keep;
      if (lost > 1.2 && (lost > this.impact || this.impactT > 0.3)) { this.impact = lost; this.impactT = 0; this.impactAt = this.centre(); }
    }
    this.airPitchV = 0; this.airRollV = 0;
  }

  /** impulse at a contact point with normal (nx, nz) (world, pointing out of the obstacle) */
  private hit(nx: number, nz: number, at: [number, number], e = 0.25) {
    const f = this.fwd(), l = this.left();
    let vxw = this.vx * f[0] + this.vy * l[0], vzw = this.vx * f[1] + this.vy * l[1];
    const rx = at[0] - this.x, rz = at[1] - this.z;
    // velocity of the contact point: v + w x r (w about +y)
    const pvx = vxw + this.r * rz, pvz = vzw - this.r * rx;
    const vn = pvx * nx + pvz * nz;
    if (vn >= 0) return;
    const rn = rz * nx - rx * nz;
    const j = (-(1 + e) * vn) / (1 / this.spec.mass + (rn * rn) / this.iz);
    // friction along the wall
    const tx = -nz, tz = nx, vt = pvx * tx + pvz * tz;
    const jt = Math.max(-0.3 * j, Math.min(0.3 * j, (-vt) / (1 / this.spec.mass + ((rz * tx - rx * tz) ** 2) / this.iz)));
    vxw += (j * nx + jt * tx) / this.spec.mass;
    vzw += (j * nz + jt * tz) / this.spec.mass;
    this.r += (rn * j + (rz * tx - rx * tz) * jt) / this.iz;
    this.vx = vxw * f[0] + vzw * f[1];
    this.vy = vxw * l[0] + vzw * l[1];
    if (-vn > 1.2 && (-vn > this.impact || this.impactT > 0.3)) { this.impact = -vn; this.impactT = 0; this.impactAt = [at[0], at[1]]; }
  }

  /** three circles along the car against the obstacles */
  private collide(world: CarWorld) {
    if (!world.push) return;
    const s = this.spec, rc = s.W / 2;
    const off = s.L / 2 - rc;
    for (const o of [off, 0, -off]) {
      const f = this.fwd(), c = this.centre();
      const cx = c[0] + f[0] * o, cz = c[1] + f[1] * o;
      const p = world.push(cx, cz, this.y + 0.35, rc);
      if (!p) continue;
      const len = Math.hypot(p[0], p[1]);
      if (len < 1e-6) continue;
      this.x += p[0]; this.z += p[1];
      const nx = p[0] / len, nz = p[1] / len;
      this.hit(nx, nz, [cx - nx * rc + p[0], cz - nz * rc + p[1]]);
    }
  }
}
