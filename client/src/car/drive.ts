import * as THREE from 'three';
import { SMASH_AT, type CarHands } from '../anims';
import type { Character } from '../character';
import type { Player } from '../player';
import { CarAudio } from './audio';
import { behindGain, noiseBehind, noiseGain, noisePan } from '../positional';
import { ChaseCam } from './chase';
import { CarFx, dustColour, dustRate } from './effects';
import { carToWorld, type Fleet, type Moved, type Parked } from './fleet';
import { CarHud } from './hud';
import { toSettings } from '../touch';
import { makeModel, type VehicleModel } from './model';
import { Car, NO_CONTROLS, type CarSpec, type CarWorld, type Controls } from './physics';
import type { DrivePadInput } from '../gamepad';
import { BIKE_STEP_TIME, rider, STEP, stepsIn, stepsOut, stepTime, type CarPose, type LeftCar, type Side, type Step } from './steal';
import { RACE_CARS } from '../races';
import { carShot, PANE_BIT, type CarShot } from './glass';
import { crashDamage, mergeDamage, cleanDamage, powerFactor, shotDamage, zoneAt, FRESH_DAMAGE_CODE } from './damage';
import { BOARD_DIST, capacity, exitPoint, passengerClip, passengerEye, passengerRoot, twoUp, type BoardRefusal, type RidePose, type Seat } from './seats';

export interface DriveDeps {
  player: Player; character: Character; camera: THREE.PerspectiveCamera; scene: THREE.Scene;
  fleet: Fleet;
  /** the ground, the obstacles and the sea, for the car */
  world: CarWorld;
  /** first obstacle on a line (0..1), for the camera */
  ray?: (x0: number, z0: number, y0: number, x1: number, z1: number, y1: number) => number;
  heightAt(x: number, z: number): number;
  /** 0 by day .. 1 at night */
  lamps: { value: number };
  touch: boolean;
  /** something else has the player (map, editor, carrying, flying...): no stealing now */
  blocked: () => boolean;
  /** shot dead: out of the car at once */
  dead: () => boolean;
  /** tell the server a car was left (it keeps it there for everybody) */
  left?: (c: LeftCar) => void;
  /** the other players' poses (who drives what, who the passengers are), for boarding as a passenger */
  others?: () => { id: string; car?: CarPose; ride?: RidePose }[];
  /** ask the server for a passenger seat in that car, or give ours up (null); it answers through seatAck() */
  seat?: (car: string | null) => void;
  /** connected to the server (a passenger seat ends with the connection) */
  online?: () => boolean;
  /** a crash (strength 0..1): the gamepad/wheel vibrates, if the player left it on (gamepad.ts) */
  onBump?: (strength: number) => void;
  /** the car we are in burnt through and exploded (inside: we were seated in it): the blast, told to the server */
  onExplode?: (id: string, at: { x: number; y: number; z: number }, inside: boolean) => void;
  /** R while driving: back on the race's route (mission.ts) */
  onRespawnKey?: () => void;
  /** navigator autopilot: given the driver's own controls, returns the controls to use instead
   *  while it is engaged (navigator.ts), or null to drive manually */
  autopilot?: (manual: Controls, dt: number) => Controls | null;
  /** a race countdown is running (mission.ts): the car is held on the grid until VIA — the pedals
   *  still rev the engine, on keys, touch, pad or wheel alike, but it cannot set off early */
  heldOnGrid?: () => boolean;
}

/** gyro steering from gravity (devicemotion): tilt the phone like a wheel; +1 full left, -1 full right.
 *  ax/ay are accelerationIncludingGravity in device axes, angle the screen orientation. */
export function gyroSteer(ax: number, ay: number, angle: number): number {
  const right = angle === 90 ? -ay : angle === 270 || angle === -90 ? ay : angle === 180 ? -ax : ax;
  const tilt = Math.asin(Math.max(-1, Math.min(1, right / 9.81)));   // radians, + tilting left
  const dead = 0.05, full = 0.49;                                     // ~3° dead zone, full lock ~28°
  const s = Math.sign(tilt) * Math.max(0, (Math.abs(tilt) - dead) / (full - dead));
  return Math.max(-1, Math.min(1, -s)) || 0;   // sign checked on a real phone: tilt right must steer right
}


/** the race's ghost car: pale blue glass, seen through, casting nothing */
const GHOST = new THREE.MeshBasicMaterial({ color: 0x8fd3ff, transparent: true, opacity: 0.3, depthWrite: false });

/** slow enough to get out (m/s) */
const STOPPED = 0.7;
/** room beside a door (m) to stand and open it a little; the stand point (spec.stand) is this far from the door, or
 * closer where there is less room (cars side by side) */
const ROOM_MIN = 0.5, STAND_GAP = 0.55;
const CONTROLS_HINT = '<kbd>W</kbd><kbd>S</kbd> gas e freno (retro) · <kbd>A</kbd><kbd>D</kbd> sterzo · <kbd>Spazio</kbd> freno a mano · ' +
   '<kbd>L</kbd> fari · <kbd>B</kbd> clacson · <kbd>V</kbd> visuale · <kbd>J</kbd> autopilot · <kbd>F</kbd> scendi';
const CONTROLS_HINT_TOUCH = 'Joystick: sterzo · a destra gas e freno (fermo: retro) · Ⓟ freno a mano';
const TOUCH_HINT_SEEN = 'sanpietro-drive-hint';

/**
 * The accelerator and the brake, 0..1: the keys (W/S, arrows), a controller or a wheel's pedals, and on a phone its
 * pedals on screen (`touch`) or, with none, the joystick pushed up or down. With the pedals the joystick only steers:
 * a thumb steering hard also drifts up or down, and that used to open the throttle or brake with it.
 */
export function pedalInput(o: { up: boolean; down: boolean; stickY: number; touch?: { gas: boolean; brake: boolean } | null;
  pad?: { accel: number; brake: number } | null }): { accel: number; brake: number } {
  const st = o.touch ? 0 : o.stickY;
  return {
    accel: Math.max(o.up ? 1 : 0, st < -0.15 ? Math.min(1, (-st - 0.15) / 0.7) : 0, o.touch?.gas ? 1 : 0, o.pad?.accel ?? 0),
    brake: Math.max(o.down ? 1 : 0, st > 0.2 ? Math.min(1, (st - 0.2) / 0.6) : 0, o.touch?.brake ? 1 : 0, o.pad?.brake ?? 0),
  };
}

/**
 * The controls already held when the player boards (#374): walking to the mission scooter with W
 * (or the joystick, or a trigger) still down used to carry straight into the saddle — key repeats
 * during the mounting steps filled the driving keys, so the scooter set off by itself the moment
 * the engine caught and would not answer until the key happened to be released and pressed again.
 * A control held at boarding is dead until it is released (key up, stick centred, trigger let go)
 * and pressed afresh: the vehicle starts from a standstill under nobody's foot but the driver's,
 * from the first frame aboard.
 */
export class StaleInput {
  private keys = new Set<string>();
  private stick = false;
  private pad = false;
  /** boarding: remember what is held now (the walking keys, the stick, a controller's pedals) */
  arm(heldKeys: Iterable<string>, stickHeld: boolean, padHeld: boolean) {
    this.keys = new Set(heldKeys);
    this.stick = stickHeld;
    this.pad = padHeld;
  }
  clear() { this.keys.clear(); this.stick = false; this.pad = false; }
  /** a key let go: from now on pressing it drives again */
  release(code: string) { this.keys.delete(code); }
  /** is this driving key live (down now, and not one held since before boarding)? */
  key(code: string, down: boolean): boolean { return down && !this.keys.has(code); }
  /** the joystick, zeroed while the thumb that walked here is still pushed; centred, it is live */
  stickValue(v: { x: number; y: number }): { x: number; y: number } {
    if (!this.stick) return v;
    if (Math.hypot(v.x, v.y) < 0.08) { this.stick = false; return v; }
    return { x: 0, y: 0 };
  }
  /** a controller/wheel's pedals and steering, likewise dead until they come back to rest */
  padValue<T extends { accel: number; brake: number; steer: number }>(p: T | null): T | null {
    if (!this.pad) return p;
    if (!p || (p.accel < 0.05 && p.brake < 0.05 && Math.abs(p.steer) < 0.08)) { this.pad = false; return p; }
    return null;
  }
}

/** a phone has no lights button: the dipped beams follow the dusk, on above 0.35 of night and off below 0.25 */
export function autoLights(on: boolean, night: number): boolean {
  return on ? night > 0.25 : night > 0.35;
}
const CONTROLS_HINT_PAD = 'Stick sinistro sterzo · <kbd>RT</kbd> gas · <kbd>LT</kbd> freno (fermo: retro) · <kbd>A</kbd> freno a mano · ' +
  'stick destro camera · <kbd>Y</kbd> visuale · D-pad su autopilot · <kbd>X</kbd>/<kbd>B</kbd> scendi';
const CONTROLS_HINT_WHEEL = 'Volante sterzo · pedali gas e freno (fermo: retro) · pulsante 0 freno a mano · ' +
  'palette guarda a sinistra/destra · <kbd>Y</kbd> visuale · pulsante 12 autopilot · <kbd>X</kbd> scendi';

/** the key turned in a two-wheeler's key clip (s, of BIKE_STEP_TIME's hotwire): the engine's ignition on, or off */
const KEY_TURN = 0.42;
/** a parked two-wheeler's name in the prompts */
const BIKE_NAME: Record<string, string> = { scooter: 'lo scooter', moto: 'la moto' };
const bikeName = (kind: string) => BIKE_NAME[kind] ?? 'la moto';
/** "Auto piena (4/4)", "Scooter pieno (2/2)": no room for another passenger */
const fullText = (kind: string, occ: number, cap: number) =>
  `${kind === 'scooter' ? 'Scooter pieno' : kind === 'moto' ? 'Moto piena' : 'Auto piena'} (${occ}/${cap})`;

/**
 * Stealing a car and driving it (F, 🚗 on phones, by either front door of a parked car):
 * walk to the door, smash the side window with the elbow (the glass bursts, sometimes the alarm goes off), open the
 * door, get in and shut it (by the passenger's door: then over the gear lever into the driver's seat), hot-wire it
 * under the steering column (sparks), crank it until the engine catches, drive.
 * F again (moving: it brakes to a stop first) turns the engine off, opens the door, gets out and shuts it (by the
 * passenger's door when the driver's has no room to open): the car stays there, its window broken, and starts at once
 * next time (no more hot-wiring).
 *
 * Passengers (seats.ts): beside a stopped car somebody drives, F asks the server for a seat (at most four
 * people in all, the fifth is refused); seated, the body follows the driver's car and F gets out once it
 * stops. If the driver gets out, the passengers stay seated in the parked car until somebody drives it again.
 * With the passenger-door steal (#116): boarding waits until the driver is settled at the wheel (not closing
 * that door or sliding over, which use the front passenger seat), and that seat being taken blocks stealing
 * by the right door and the driver sliding out that way. When both a parked car to steal (either door) and
 * a driven one to board are on offer, F takes the nearer one (a tie steals); the prompt says which.
 *
 * Driving: physics.ts (engine, automatic gearbox, ABS brakes, handbrake, grip, slopes, jumps, crashes, the sea); the
 * camera behind the car (V: from the driver's seat), the mouse or the right thumb look around and the camera comes
 * back behind; the speedometer (hud.ts), the engine, tyres and wind (audio.ts), exhaust, tyre smoke and skid marks
 * (effects.ts); dipped beams (L) light the road at night.
 *
 * A scooter or a motorcycle (spec.bike) is taken the same way and driven with the same controls, by its left only
 * (steal.ts): off its side stand, the leg over the seat, the key turned, the starter; getting off, the key, the leg
 * back over, the stand down. A passenger rides two-up on the back of the saddle (seats.ts seat 1, two people
 * in all): boarding and getting off as in a car, beside the stopped bike, and the body leans with it in turns
 * (the pose's roll is the bike's lean).
 */
export class Driving {
  car?: Car;
  model?: VehicleModel;
  parked?: Parked;
  broken = false;
  hot = false;
  /** the glass panes broken (glass.ts PANE_BIT), carried in the pose and the left car */
  glass = 0;
  /** until when the pose carries the explicit fresh-car reset (race restart, damage.ts) */
  private freshUntil = 0;
  /** the door we get in or out by, and how far from it one stands (m) */
  way: Side = 'l';
  private gap = STAND_GAP;
  /** the step of getting in or out (steal.ts), 0 on foot */
  step: Step | 0 = 0;
  t = 0;
  lights = false;
  horn = false;
  audio = new CarAudio();
  /** where the car whose alarm is sounding stands, so it fades/pans as we walk away (issue #314) */
  private alarmAt?: { x: number; z: number };
  hud: CarHud;
  fx = new CarFx();
  private queue: Step[] = [];
  private approach?: { car: Parked; at: Moved; side: Side; x: number; z: number; face: number; t: number };
  private candidate?: { car: Parked; at: Moved; side: Side };
  /** riding as a passenger in somebody else's car (seats.ts), and the car we could board beside us */
  ride?: { car: string; seat: Seat; kind: string };
  private rideCandidate?: { car: CarPose; occ: number; cap: number };
  private rideFirst = false;
  private pendingSeat?: { car: string; kind: string; t: number };
  /** the car we ride in, smoothed towards the driver's poses */
  private rideCur?: { x: number; y: number; z: number; yaw: number; pi: number; ro: number; v: number };
  /** passengers in our own car last frame (to say when one gets in or out) */
  private ownPassengers = -1;
  private keys = new Set<string>();
  /** controls held since before boarding, dead until released (#374) */
  private stale = new StaleInput();
  private steerIn = 0;
  private gyro = false;
  private gyroTilt = 0;
  private crank = { for: 1, fail: false, pause: 0 };
  private camYaw = 0; private orbit = 0; private orbitPitch = -0.12; private lastYaw = 0; private lastPitch = 0; private lookT = 99;
  /** the camera behind the car while driving (chase.ts) */
  private chase = new ChaseCam();
  /** Paolino's coupé lent to us (one per player: other players see it by this id) */
  private raceCarId = `paolino_${Math.random().toString(36).slice(2, 8)}`;
  private shake = 0;
  private lastImpact = 99;
  private hazardT = 0;
  private exhaustAcc = 0; private smokeAcc = 0; private sparkT = 0;
  /** dust puffs owed, per wheel */
  private dustAcc = [0, 0, 0, 0];
  private hintT = 0; private hinted = false; private sayT = 0;
  private spot?: THREE.SpotLight;
  private baseFov: number;
  private camPos = new THREE.Vector3(); private camLook = new THREE.Vector3(); private camInit = false;
  // while stealing: the angle (from the car's heading; negative: towards its left) the camera watches from, moved where
  // a lane leaves room
  private side = -0.9; private sideT = 0;
  /** how far the door may open here (share of its full swing): against a wall it opens only as far as there is room */
  private doorMax = 1;
  private hands: CarHands = { wl: 0, wr: 0 };
  /** controller/wheel driving input (gamepad.ts), set every frame by main; merged in controls() */
  padInput: DrivePadInput | null = null;
  /** which device is in the player's hands, so the prompts name its buttons ('' = keyboard/touch) */
  padPrompt: '' | 'controller' | 'volante' = '';
  private padSteered = false;
  private ui: Record<string, HTMLButtonElement> = {};

  constructor(private d: DriveDeps) {
    this.hud = new CarHud(d.touch);
    d.scene.add(this.fx.group);
    this.baseFov = d.camera.fov;
    if (!d.touch) {
      // dipped beams: one spot light, always in the scene (adding it later would rebuild every material's shader)
      this.spot = new THREE.SpotLight(0xfff2dd, 0, 70, 0.5, 0.55, 1.2);
      this.spot.castShadow = false;
      d.scene.add(this.spot, this.spot.target);
    }
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      const k = e.code;
      if (k === 'KeyF') {
        if (this.step === STEP.drive || this.ride || (this.step === 0 && !this.approach && (this.candidate || this.rideCandidate))) { e.stopImmediatePropagation(); this.audio.resume(); this.action(); }
        else if (this.busy) e.stopImmediatePropagation();
        return;
      }
      if (!this.busy) return;
      this.audio.resume();
      this.keys.add(k);
      if (['KeyE', 'KeyR', 'KeyC', 'Space', 'KeyQ'].includes(k)) e.stopImmediatePropagation();     // no editor, reload, dive, jump
      if (e.repeat) return;
      if (k === 'KeyL' && this.seated) this.toggleLights();
      if (k === 'KeyR' && this.step === STEP.drive) this.d.onRespawnKey?.();
      if (k === 'KeyB' && this.seated) this.horn = true;
    }, true);
    addEventListener('keyup', (e) => { this.keys.delete(e.code); this.stale.release(e.code); if (e.code === 'KeyB') this.horn = false; }, true);
    addEventListener('blur', () => { this.keys.clear(); this.stale.clear(); this.pedal.gas = this.pedal.brake = false; this.handHeld = false; this.horn = false; });
    if (d.touch) this.touchUi();
  }

  /** at or in a car: the player is the car's */
  get busy() { return this.step !== 0 || !!this.approach || !!this.ride || !!this.pendingSeat; }
  /** in the seat with the door shut (the controls work) */
  get seated() {
    const s = this.step;
    return s === STEP.close || s === STEP.slide || s === STEP.hotwire || s === STEP.crank || s === STEP.drive || s === STEP.outSlide || s === STEP.outOpen;
  }
  get driving() { return this.step === STEP.drive; }
  /** put the driven car back at (x, z) facing yaw, stopped, engine on (Paolino's race restart) */
  /** Paolino's race accepted: straight into the race car picked in his panel (races.ts RACE_CARS: one of his, parked
   * nowhere, lent at the start; or, while its model loads, the nearest parked car), already at the start, engine on.
   * Driving a car of that class already: to the start in it; another: out of it where it is, into his */
  raceStart(x: number, z: number, yaw: number, kind = RACE_CARS[0].kind) {
    const rc = RACE_CARS.find((c) => c.kind === kind) ?? RACE_CARS[0];
    if (this.driving) {
      if (this.parked?.kind === rc.kind || !this.d.fleet.classOf(rc.kind)) return this.teleport(x, z, yaw, true);
      this.leave();
    }
    if (this.busy) return false;
    let best: { car: Parked; at: Moved } | undefined, bd = Infinity;
    // one of each of his cars this session (an id of at most 16 characters, as the server takes: steal.ts cleanCar)
    const own = this.d.fleet.spawn({ id: this.raceCarId + rc.code, kind: rc.kind, colour: rc.colour, x, y: this.d.heightAt(x, z), z, yaw });
    const ownAt = own && this.d.fleet.where(own.id);
    if (own && ownAt) best = { car: own, at: ownAt };
    else for (const c of this.d.fleet.cars) {
      if (this.d.fleet.classOf(c.kind)?.spec.bike) continue;          // a race is driven in a car
      const at = this.d.fleet.where(c.id);
      if (!at) continue;
      const d = Math.hypot(at.x - x, at.z - z);
      if (d < bd) { bd = d; best = { car: c, at }; }
    }
    if (!best) return false;
    this.begin(best.car, { ...best.at, broken: best.car !== own, hot: true, dm: undefined, glass: best.car !== own ? 1 : 0 }, 'l');
    this.model?.setDamage(undefined); this.glass = best.car !== own ? 1 : 0; if (this.model) this.model.smashed = this.glass;   // a race starts in a whole car
    this.queue = [STEP.drive];
    this.next();
    return this.teleport(x, z, yaw, true);
  }
  /** a see-through copy of the car being driven: the race's ghost (mission.ts); null on foot */
  ghostModel(): THREE.Object3D | null {
    const cls = this.parked ? this.d.fleet.classOf(this.parked.kind) : undefined;
    if (!cls) return null;
    const m = makeModel(cls, '#8fd3ff', { value: 0 });
    m.root.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { mesh.material = GHOST; mesh.castShadow = mesh.receiveShadow = false; } });
    return m.root;
  }
  teleport(x: number, z: number, yaw: number, fresh = false) {
    if (!this.car || this.step !== STEP.drive) return false;
    if (fresh) {   // race restart: the car back to new, and the others told so (pose dm reset)
      this.model?.repair(); this.glass = 0; this.broken = false; this.hot = true;
      this.car.powerScale = 1; this.freshUntil = performance.now() + 5000;
    }
    this.car.place(x, z, yaw, this.d.world);
    this.car.engine = 'on';
    // straight behind the car at the start, not swinging round from where it was
    this.camYaw = yaw; this.chase.reset(yaw, this.car.y);
    this.stopping = false;
    return true;
  }

  // ---------------------------------------------------------------------------------------------- input
  /**
   * X on a controller/wheel (gamepad.ts): the same as F by a car's door or in the driving seat
   * (steal/get in, or get out — braking to a stop first when moving). True when the car took it,
   * including while the stealing/getting-out steps are running, so it never falls through to
   * anything else; false on foot away from a car.
   */
  interact(): boolean {
    if (this.step === STEP.drive || this.ride || (this.step === 0 && !this.approach && (this.candidate || this.rideCandidate))) {
      this.audio.resume(); this.action(); return true;
    }
    return this.busy;
  }
  private action() {
    if (this.ride) { this.exitRide(); return; }
    if (this.step === 0 && this.rideCandidate && this.rideFirst) { this.board(); return; }
    if (this.step === STEP.drive) {
      // moving: brake to a stop first (F again, or the accelerator, changes our mind)
      if (this.stopping) { this.stopping = false; return; }
      if (this.car && Math.abs(this.car.speed) > STOPPED) { this.stopping = true; this.flash('Mi fermo e scendo…'); return; }
      this.getOut();
      return;
    }
    if (this.step === 0 && this.candidate) {
      const c = this.candidate, s = this.d.fleet.classOf(c.car.kind)?.spec;
      if (!s) return;
      this.gap = this.standGap(this.room(c.at.x, c.at.z, c.at.yaw, c.at.y, s, c.side));
      const st = this.standAt(s);
      const [x, z] = carToWorld(c.at.x, c.at.z, c.at.yaw, c.side === 'l' ? st[0] : -st[0], st[2]);
      // facing the door; beside a two-wheeler facing as its first step has it (turned to the bars)
      const face = s.bike ? c.at.yaw + rider(this.spec(s), this.hips(), STEP.open, 0).yaw - Math.PI : c.at.yaw + (c.side === 'l' ? -Math.PI / 2 : Math.PI / 2);
      this.approach = { car: c.car, at: c.at, side: c.side, x, z, face, t: 0 };
      this.d.player.frozen = true;
    }
  }
  /** out by the driver's door, or by the passenger's when the driver's cannot open far enough (a wall, a car) and
   * that one can */
  private getOut() {
    this.stopping = false;
    const car = this.car!, [cx, cz] = car.centre();
    if (car.spec.bike) {                                 // off a two-wheeler by its left, where its stand is
      this.way = 'l';
      this.gap = this.standGap(this.room(cx, cz, car.yaw, car.y, car.spec, 'l'));
      this.queue = stepsOut('l', true);
      this.next();
      return;
    }
    // out by the passenger's door means sliding through the front passenger seat: not with somebody in it
    const frontTaken = !!this.parked && (this.d.others?.() ?? []).some((o) => o.ride?.id === this.parked!.id && o.ride.seat === 1);
    const l = this.doorRoom('l'), r = !frontTaken && l < 0.55 ? this.doorRoom('r') : 0;
    this.way = r > l + 0.15 ? 'r' : 'l';
    this.gap = this.standGap(this.room(cx, cz, car.yaw, car.y, car.spec, this.way));
    this.queue = stepsOut(this.way);
    this.next();
  }
  private toggleLights() { this.lights = !this.lights; this.audio.click(); this.ui.lights?.classList.toggle('active', this.lights); }
  private flash(text: string) { this.hud.say(text); this.sayT = 1.6; }

  // ---------------------------------------------------------------------------------------------- passengers
  /** people in a car: its driver (if in it) and its passengers among the others; `self` counts us too */
  private occupants(car: string, self = false): number {
    let n = self ? 1 : 0;
    for (const o of this.d.others?.() ?? []) { if (o.car?.id === car) n++; if (o.ride?.id === car) n++; }
    return n;
  }
  /** F beside a stopped car somebody drives: ask the server for a seat (it assigns, seats.ts) */
  private board() {
    const c = this.rideCandidate!;
    if (c.occ >= c.cap) { this.flash(`${fullText(c.car.k, c.occ, c.cap)}: non c’è posto`); return; }
    if (!this.d.seat) return;
    this.pendingSeat = { car: c.car.id, kind: c.car.k, t: 0 };
    this.d.seat(c.car.id);
  }
  /** the server's answer to board() (sync.ts onSeat) */
  seatAck(ok: boolean, car: string, seat?: Seat, why?: BoardRefusal) {
    const pending = this.pendingSeat;
    this.pendingSeat = undefined;
    if (!ok || seat === undefined) {
      const kind = pending?.kind ?? '', bike = twoUp(kind);
      const text: Record<BoardRefusal, string> = {
        full: `${fullText(kind, capacity(kind), capacity(kind))}: non c’è posto`,
        moving: bike ? 'È in movimento: aspetta che si fermi' : 'L’auto è in movimento: aspetta che si fermi',
        far: bike ? `Troppo lontano da ${bikeName(kind)}` : 'Troppo lontano dall’auto',
        'no-driver': bike ? 'Il guidatore non è più in sella' : 'Il guidatore non è più in auto',
        already: 'Sei già passeggero da un’altra parte', driving: 'Stai guidando tu', dead: 'Sei morto',
      };
      this.flash(text[why ?? 'full']);
      return;
    }
    this.ride = { car, seat, kind: pending?.kind ?? this.d.fleet.get(car)?.kind ?? '' };
    this.rideCur = undefined;
    this.d.player.riding = true;
    this.d.player.frozen = true;
    this.camInit = false; this.orbit = 0; this.orbitPitch = -0.12;
    this.lastYaw = this.d.player.yaw; this.lastPitch = this.d.player.pitch;
    if (this.ui.car) this.ui.car.hidden = true;
    document.body.classList.add('riding');
    this.flash(`${twoUp(this.ride.kind) ? 'Sei salito dietro' : 'Sei salito come passeggero'} · posti ${this.occupants(car, true)}/${capacity(this.ride.kind)}`);
  }
  /** F as a passenger: out once the car has stopped (the driver decides when that is) */
  private exitRide() {
    if (this.rideCur && Math.abs(this.rideCur.v) > STOPPED) { this.flash(twoUp(this.ride!.kind) ? 'Aspetta che si fermi per scendere' : 'Aspetta che l’auto si fermi per scendere'); return; }
    this.leaveRide(true);
  }
  /** out of the passenger seat at once (got out, shot dead): the seat goes back to the server */
  private leaveRide(place: boolean) {
    const ride = this.ride;
    if (!ride) return;
    this.ride = undefined;
    this.d.seat?.(null);
    const { player, character, fleet } = this.d;
    const cur = this.rideCur;
    const spec = fleet.classOf(ride.kind)?.spec;
    player.riding = false; player.frozen = this.d.dead();   // shot dead as a passenger: stay down until respawn
    character.ride = null;
    if (place && cur && spec) {
      const [ex, ez] = exitPoint(spec, ride.seat);
      const [sx, sz] = carToWorld(cur.x, cur.z, cur.yaw, ex, ez);
      player.place(sx, sz, cur.yaw + this.orbit);
      character.heading = cur.yaw + (ex < 0 ? Math.PI / 2 : -Math.PI / 2);
    }
    this.rideCur = undefined;
    document.body.classList.remove('riding');
    this.hud.say(null);
    this.d.camera.fov = this.baseFov; this.d.camera.updateProjectionMatrix();
  }
  /** the car we ride in exploded (#317): out of the wreck at once, dead or peaceful —
   *  nobody stays seated in a burnt car waiting to press F. The seat goes back to the
   *  server through leaveRide; returns whether we were in that car */
  explodedRide(car: string): boolean {
    if (this.ride?.car !== car) return false;
    this.leaveRide(true);
    return true;
  }
  /** seated in the driver's car: the body on our seat, following it; the camera behind it (or from the seat) */
  private rideUpdate(dt: number) {
    const ride = this.ride!;
    const { player, character, fleet } = this.d;
    if (this.d.dead() || this.d.online?.() === false) { this.leaveRide(true); return; }
    const driver = (this.d.others?.() ?? []).find((o) => o.car?.id === ride.car)?.car;
    if (driver) ride.kind = driver.k;
    const parked = driver ? undefined : fleet.where(ride.car);
    // no driver: the parked car where it was left; until that place reaches us, stay where the car last was
    const stale = parked && this.rideCur && Math.hypot(parked.x - this.rideCur.x, parked.z - this.rideCur.z) > 15;
    const at = driver ?? (stale ? { ...this.rideCur!, v: 0 }
      : parked && { x: parked.x, y: parked.y, z: parked.z, yaw: parked.yaw, pi: 0, ro: 0, v: 0 });
    if (!at) return;                                   // the car is not known here yet: stay seated, wait for it
    if (!this.rideCur || Math.hypot(at.x - this.rideCur.x, at.z - this.rideCur.z) > 15)
      this.rideCur = { x: at.x, y: at.y, z: at.z, yaw: at.yaw, pi: at.pi, ro: at.ro, v: at.v };
    const cur = this.rideCur, k = Math.min(1, dt * 10);
    cur.x += (at.x - cur.x) * k; cur.y += (at.y - cur.y) * k; cur.z += (at.z - cur.z) * k;
    cur.yaw += Math.atan2(Math.sin(at.yaw - cur.yaw), Math.cos(at.yaw - cur.yaw)) * k;
    cur.pi += (at.pi - cur.pi) * k; cur.ro += (at.ro - cur.ro) * k; cur.v = at.v;
    const spec = fleet.classOf(ride.kind)?.spec;
    if (!spec) return;
    const rootQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(cur.pi, cur.yaw, -cur.ro, 'YXZ'));
    const rootM = new THREE.Matrix4().compose(new THREE.Vector3(cur.x, cur.y, cur.z), rootQ, new THREE.Vector3(1, 1, 1));
    const seatM = new THREE.Matrix4().compose(new THREE.Vector3(...passengerRoot(spec, this.hips(), ride.seat)),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), new THREE.Vector3(1, 1, 1));
    const inside = !character.thirdPerson;
    character.ride = { matrix: seatM.premultiply(rootM), clip: passengerClip(ride.seat, spec), t: 0, head: !inside };
    player.pos.set(cur.x, cur.y + 1.7, cur.z);
    // the camera, as for the driver: the mouse looks round, then it comes back behind the car
    const dy = player.yaw - this.lastYaw, dp = player.pitch - this.lastPitch;
    this.lastYaw = player.yaw; this.lastPitch = player.pitch;
    if (Math.abs(dy) + Math.abs(dp) > 1e-5) this.lookT = 0; else this.lookT += dt;
    this.orbit = THREE.MathUtils.clamp(this.orbit + dy, inside ? -2.2 : -Math.PI, inside ? 2.2 : Math.PI);
    this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dp, -0.7, inside ? 0.6 : 0.35);
    if (this.lookT > 1.2 && Math.abs(cur.v) > 2.2) {
      const kk = 1 - Math.exp(-dt * 1.6);
      this.orbit -= this.orbit * kk; this.orbitPitch += (-0.12 - this.orbitPitch) * kk;
    }
    if (inside) {
      const eye = new THREE.Vector3(...passengerEye(spec, ride.seat)).applyMatrix4(rootM);
      this.d.camera.position.copy(eye);
      this.d.camera.quaternion.copy(rootQ.clone().multiply(
        new THREE.Quaternion().setFromEuler(new THREE.Euler(this.orbitPitch + 0.05, this.orbit, 0, 'YXZ'))));
      this.camInit = false;
    } else {
      this.camYaw += Math.atan2(Math.sin(cur.yaw - this.camYaw), Math.cos(cur.yaw - this.camYaw)) * Math.min(1, dt * (2.2 + Math.abs(cur.v) / 7));
      const look = new THREE.Vector3(cur.x, cur.y + 1.05 + spec.H * 0.2, cur.z);
      const yaw = this.camYaw + this.orbit, pitch = this.orbitPitch - 0.08;
      const back = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      const cam = look.clone().addScaledVector(back, 2.7 + spec.L * 0.85).add(new THREE.Vector3(0, 0.55, 0));
      const t = this.d.ray ? this.d.ray(look.x, look.z, look.y, cam.x, cam.z, cam.y) : 1;
      if (t < 1) cam.lerpVectors(look, cam, Math.max(0.12, t - 0.3 / Math.max(look.distanceTo(cam), 0.01)));
      cam.y = Math.max(cam.y, this.d.heightAt(cam.x, cam.z) + 0.4);
      if (!this.camInit) { this.camPos.copy(this.d.camera.position); this.camLook.copy(look); this.camInit = true; }
      const kk = 1 - Math.exp(-dt * 10);
      this.camPos.lerp(cam, kk); this.camLook.lerp(look, kk);
      this.d.camera.position.copy(this.camPos);
      this.d.camera.lookAt(this.camLook);
    }
    if (this.sayT <= 0)
      this.hud.say(`${twoUp(ride.kind) ? 'Dietro' : 'Passeggero'} · posti ${this.occupants(ride.car, true)}/${capacity(ride.kind)} · ${this.d.touch ? '🚪 scendi' : '<kbd>F</kbd> scendi'}`);
  }

  /** the pedals, the steering and the handbrake from the keys or the joystick */
  /** the pedals, the steering and the handbrake from the keys, the joystick or a controller/wheel */
  private controls(dt: number): Controls {
    const k = (c: string) => this.stale.key(c, this.keys.has(c));
    const st = this.stale.stickValue(this.d.player.stick);
    const pad = this.stale.padValue(this.padInput);
    // analogue pedals stay separate (RT/LT, wheel pedals): holding the brake at a standstill
    // engages reverse in physics.ts, exactly as with S
    const { accel, brake } = pedalInput({ up: k('KeyW') || k('ArrowUp'), down: k('KeyS') || k('ArrowDown'), stickY: st.y,
      touch: this.d.touch ? this.pedal : null, pad });
    // keys steer progressively (to full lock in about a third of a second), back to straight a little faster;
    // a stick or a wheel is already analogue, so it steers directly (physics.ts rates the lock itself)
    const want = (k('KeyA') || k('ArrowLeft') ? 1 : 0) - (k('KeyD') || k('ArrowRight') ? 1 : 0);
    if (pad?.active) { this.steerIn = pad.steer; this.padSteered = true; }
    else if (this.padSteered) { this.steerIn = 0; this.padSteered = false; }
    else if (this.gyro) this.steerIn += (this.gyroTilt - this.steerIn) * Math.min(1, dt * 10);
    else if (Math.abs(st.x) > 0.08) this.steerIn = -Math.sign(st.x) * Math.min(1, (Math.abs(st.x) - 0.08) / 0.8) ** 1.3;
    // the steering keys: to full lock in under a quarter of a second, back to the middle quicker still (GTA's cars
    // answer the keys at once; it was a third of a second)
    else this.steerIn += THREE.MathUtils.clamp(want - this.steerIn, -dt * (want === 0 ? 7 : 4.5), dt * (want === 0 ? 7 : 4.5));
    return { accel, brake, steer: this.steerIn, handbrake: k('Space') || this.handHeld || !!pad?.handbrake };
  }
  private handHeld = false;
  /** the phone's pedals on screen, held */
  private pedal = { gas: false, brake: false };
  /** F pressed while moving: braking to get out */
  private stopping = false;

  // ---------------------------------------------------------------------------------------------- steps
  private begin(c: Parked, at: Moved, side: Side) {
    const { fleet, scene, world, lamps } = this.d;
    const cls = fleet.classOf(c.kind);
    if (!cls) return;
    const loose = fleet.take(c.id);
    const bike = !!cls.spec.bike;
    this.model = loose ?? makeModel(cls, c.colour, lamps);
    scene.add(this.model.root);
    this.parked = c;
    this.broken = at.broken || bike; this.hot = at.hot; this.way = side;
    this.glass = bike ? 0 : (at.glass ?? (at.broken ? 1 : 0));   // panes shot before stay broken (glass.ts)
    this.model.smashed = this.glass;
    if (!bike) {   // the bends and smoke left on it stay (damage.ts), never less than the model carries
      const dm = mergeDamage(cleanDamage(at.dm), this.model.damage.hp < 100 || this.model.damage.stage ? this.model.damage : undefined);
      if (dm) this.model.setDamage(dm);
    }
    this.car = new Car(cls.spec);
    this.car.place(at.x, at.z, at.yaw, world);
    this.car.engine = 'off';
    this.audio.cylinders = cls.spec.cylinders ?? 4;
    this.queue = stepsIn(this.broken, this.hot, side, bike);
    this.stopping = false;
    // a clean handover (#374): nothing held from walking here drives the vehicle — the keys,
    // the stick and a controller's pedals must be released and pressed afresh once aboard
    this.keys.clear(); this.pedal.gas = this.pedal.brake = false; this.handHeld = false; this.horn = false;
    this.steerIn = 0;
    const p = this.d.player;
    this.stale.arm(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']
      .filter((c) => p.held(c)),
      Math.hypot(p.stick.x, p.stick.y) > 0.08,
      !!this.padInput && (this.padInput.accel > 0.05 || this.padInput.brake > 0.05 || Math.abs(this.padInput.steer) > 0.08));
    this.hud.say(null);
    if (this.ui.car) this.ui.car.hidden = true;
    this.d.player.riding = true;
    this.d.player.frozen = true;
    this.camYaw = this.car.yaw; this.orbit = 0; this.camInit = false; this.chase.reset(this.car.yaw, this.car.y); this.side = side === 'l' ? -0.9 : 0.9; this.sideT = 0;
    this.lastYaw = this.d.player.yaw; this.lastPitch = this.d.player.pitch;
    this.next();
  }

  private next() {
    const s = this.queue.shift();
    if (s === undefined) { this.leave(); return; }
    this.step = s; this.t = 0;
    const car = this.car!;
    if (s === STEP.crank) this.startCrank();
    if (s === STEP.smash || s === STEP.open || s === STEP.outOpen) this.doorMax = this.doorRoom(this.way);
    if (s === STEP.drive && !this.hinted) {
      this.hinted = true;
      // on a phone the controls are told once ever, briefly (they are on screen); elsewhere at every session's first drive
      let seen = false;
      if (this.d.touch) { try { seen = localStorage.getItem(TOUCH_HINT_SEEN) === '1'; localStorage.setItem(TOUCH_HINT_SEEN, '1'); } catch { /* private mode */ } }
      if (!seen) this.hintT = this.d.touch ? 5 : 9;
    }
    // the engine off, the lights out (a two-wheeler's: when the key is turned back, in update())
    if (s === STEP.outOpen && !car.spec.bike) { if (car.engine !== 'off') this.audio.click(); car.engine = 'off'; this.horn = false; this.lights = false; }
    if (s === STEP.outOpen) this.horn = false;
    this.hud.show(this.seated);
    document.body.classList.toggle('driving', this.seated);
  }

  /** the swing of the door on `side` that clears what is beside the car (a wall, a pole, the next car), from rays out
   * of that side at the height of the door's belt, at the middle and the end of the door */
  private doorRoom(side: Side): number {
    const car = this.car!, s = car.spec, ray = this.d.ray;
    if (!ray || s.bike) return 1;                         // a two-wheeler has no door
    const [cx, cz] = car.centre(), y = car.y + 0.85, len = s.handle[2] - s.hinge[2] + 0.08, OUT = 1.4, sg = side === 'l' ? 1 : -1;
    let swing = THREE.MathUtils.degToRad(s.door_open);
    for (const d of [len * 0.5, len]) {
      const w = s.hinge[2] + d;
      const [x0, z0] = carToWorld(cx, cz, car.yaw, sg * (-s.W / 2 + 0.05), w);
      const [x1, z1] = carToWorld(cx, cz, car.yaw, sg * (-s.W / 2 - OUT), w);
      const room = ray(x0, z0, y, x1, z1, y) * (OUT + 0.05) - 0.05 - 0.06;
      swing = Math.min(swing, Math.asin(THREE.MathUtils.clamp(room / d, 0, 1)));
    }
    return THREE.MathUtils.clamp(swing / THREE.MathUtils.degToRad(s.door_open), 0.3, 1);
  }

  /** free room (m, up to 1.4) beside the door on `side` of a car at (x, z) facing yaw, its wheels on y: rays out of
   * that side at the height of the door's belt, where one stands and at the door's end */
  private room(x: number, z: number, yaw: number, y: number, s: CarSpec, side: Side): number {
    const ray = this.d.ray, OUT = 1.4, sg = side === 'l' ? 1 : -1;
    if (!ray) return OUT;
    let room = OUT;
    for (const w of [s.stand[2], s.handle[2] + 0.08]) {
      const [x0, z0] = carToWorld(x, z, yaw, -sg * (s.W / 2 + 0.03), w);
      const [x1, z1] = carToWorld(x, z, yaw, -sg * (s.W / 2 + 0.03 + OUT), w);
      room = Math.min(room, ray(x0, z0, y + 0.85, x1, z1, y + 0.85) * OUT);
    }
    return room;
  }
  /** how far from the door to stand with `room` beside it: a person's half depth and a little short of what is there */
  private standGap(room: number) { return THREE.MathUtils.clamp(room - 0.3, 0.22, STAND_GAP); }
  /** the stand point (car's frame, driver's side) for the gap we have */
  private standAt(s: CarSpec): [number, number, number] { return [s.stand[0] + (STAND_GAP - this.gap), s.stand[1], s.stand[2]]; }
  /** the class's spec with our stand point: what the steps (steal.ts) work from */
  private spec(s: CarSpec): CarSpec { return this.gap === STAND_GAP ? s : { ...s, stand: this.standAt(s) }; }

  private startCrank() {
    // a car just hot-wired is cold: the first try may not catch (a two-wheeler's, now and then)
    const fail = this.car!.spec.bike ? Math.random() < 0.15 : !this.hot && Math.random() < 0.35;
    this.crank = { for: (this.car!.spec.bike ? 0.4 : 0.55) + Math.random() * 0.7, fail, pause: 0 };
    this.car!.engine = 'cranking';
  }

  /** the car left where it is: back to the fleet (drawn there, an obstacle), the player on foot by the door */
  private leave() {
    const { fleet, player, character } = this.d;
    const car = this.car!, m = this.model!, c = this.parked!;
    const [x, z] = car.centre();
    const moved: Moved = { x, y: car.y, z, yaw: car.yaw, broken: this.broken, hot: this.hot, glass: this.glass, dm: m.damageCode };
    fleet.leave(c.id, moved, m);
    this.d.left?.({ id: c.id, x: +x.toFixed(2), y: +car.y.toFixed(2), z: +z.toFixed(2), yaw: +car.yaw.toFixed(4), g: this.glass || undefined, ...(m.damageCode ? { dm: m.damageCode } : performance.now() < this.freshUntil ? { dm: FRESH_DAMAGE_CODE } : {}) });
    // on foot where the body was (by the door), facing the car
    const st = this.standAt(m.spec), sg = this.way === 'l' ? 1 : -1, [sx, sz] = carToWorld(x, z, car.yaw, sg * st[0], st[2]);
    player.riding = false; player.frozen = this.d.dead();   // shot dead at the wheel: out, car parked, stay down
    player.place(sx, sz, car.yaw + this.orbit);
    player.pitch = Math.max(-0.4, Math.min(0.3, this.orbitPitch));
    character.ride = null;
    // facing the car's door; beside a two-wheeler as its last step left the body
    character.heading = car.yaw + (m.spec.bike ? rider(this.spec(m.spec), this.hips(), STEP.outClose, BIKE_STEP_TIME[STEP.outClose]!).yaw - Math.PI : -sg * Math.PI / 2);
    this.step = 0; this.car = undefined; this.model = undefined; this.parked = undefined; this.ownPassengers = -1;
    this.keys.clear(); this.stale.clear(); this.pedal.gas = this.pedal.brake = false; this.handHeld = false; this.steerIn = 0;
    this.hud.show(false); this.hud.say(null);
    document.body.classList.remove('driving');
    this.audio.hush();
    if (this.spot) this.spot.intensity = 0;
    this.d.camera.fov = this.baseFov; this.d.camera.updateProjectionMatrix();
  }

  /** arrested (#349): out of the car at once, the car stays where it stopped */
  arrestedExit() {
    if (this.ride) { this.leaveRide(false); return; }
    this.approach = undefined; this.queue = []; this.stopping = false;
    if (this.car) this.bail();
    this.d.player.frozen = false;
  }

  /** out at once (shot dead, the car sunk): no animation */
  private bail() {
    if (!this.car) return;
    if (this.car.engine !== 'off') this.car.engine = 'off';
    this.queue = [];
    this.leave();
  }

  // ---------------------------------------------------------------------------------------------- every frame
  update(dt: number) {
    this.fx.update(dt);
    this.sayT = Math.max(0, this.sayT - dt);
    if (this.pendingSeat && (this.pendingSeat.t += dt) > 3) this.pendingSeat = undefined;   // no answer: ask again
    if (this.ride) { this.rideUpdate(dt); return; }
    if (this.step === 0) { this.onFoot(dt); return; }
    if (this.parked) {                                   // a passenger got in or out of our car
      const n = this.occupants(this.parked.id);   // the passengers among the others (we drive)
      if (this.ownPassengers >= 0 && n !== this.ownPassengers)
        this.flash(n > this.ownPassengers ? `Un passeggero è salito · posti ${n + 1}/${capacity(this.parked.kind)}`
          : `Un passeggero è sceso · posti ${n + 1}/${capacity(this.parked.kind)}`);
      this.ownPassengers = n;
    }
    const { player, character, world } = this.d;
    const car = this.car!, m = this.model!, s = car.spec;
    if (this.d.dead() || car.sunk) { this.bail(); return; }
    car.powerScale = powerFactor(m.damage);              // a hurt engine pulls less (damage.ts)
    if (m.tickDamage(dt) === 'explode') {                // it burnt its seconds and went up with us by/in it
      const [cx, cz] = car.centre(), inside = this.seated, id = this.parked!.id;
      car.engine = 'off';
      this.d.onExplode?.(id, { x: cx, y: car.y, z: cz }, inside);
      this.bail();                                       // out (or down): the wreck stays where it is
      return;
    }
    const t0 = this.t;
    this.t += dt;
    const cross = (a: number) => t0 < a && this.t >= a;
    switch (this.step) {
      case STEP.smash:
        if (cross(SMASH_AT)) {
          const sg = this.way === 'l' ? 1 : -1;
          this.broken = true; this.glass |= this.way === 'l' ? 1 : 2; m.smashed = this.glass;
          const p = m.toWorld([-sg * s.W / 2, s.handle[1] + 0.22, s.stand[2] - 0.35]);
          const into = m.toWorld([sg, 0, 0]).sub(m.toWorld([0, 0, 0])).normalize();
          this.fx.glass(p, into, car.y + 0.3, car.y);
          this.audio.glass();
          if (Math.random() < 0.45) { this.audio.alarm(9); this.hazardT = 9; const [ax, az] = car.centre(); this.alarmAt = { x: ax, z: az }; }
        }
        break;
      case STEP.open: if (cross(s.bike ? 0.96 : 0.3)) this.audio.latch(s.bike ? 0.6 : 1); break;    // a bike's: the stand up
      case STEP.close: if (cross(0.47)) this.audio.slam(); break;
      case STEP.hotwire:
        if (s.bike) {                                     // the key turned: the dash lights up
          if (cross(KEY_TURN)) this.audio.click();
          if (this.t >= BIKE_STEP_TIME[STEP.hotwire]! - 0.05) this.hot = true;
          break;
        }
        if (this.t > 0.9 && this.t < 2.2 && (this.sparkT -= dt) < 0) {
          this.sparkT = 0.08 + Math.random() * 0.25;
          this.fx.spark(m.toWorld([s.steer.centre[0] + 0.12, s.steer.centre[1] - 0.24, s.steer.centre[2] + 0.1]), 6 + Math.floor(Math.random() * 10));
          this.audio.spark();
        }
        if (this.t >= stepTime(STEP.hotwire)! - 0.05) this.hot = true;
        break;
      case STEP.crank: {
        const k = this.crank;
        if (k.pause > 0) { k.pause -= dt; if (k.pause <= 0) { this.t = 0; car.engine = 'cranking'; } break; }
        if (this.t >= k.for) {
          if (k.fail) { k.fail = false; k.pause = 0.55; car.engine = 'off'; k.for = 0.6 + Math.random() * 0.5; }
          else {
            car.engine = 'on'; car.rpm = 1800; this.audio.cough();
            this.exhaustAcc += 6;
            if (this.d.lamps.value > 0.35 && !this.lights) this.toggleLights();
            this.next();
            if ((this.step as number) === 0) return;   // left the car: don't re-seat the body this frame
          }
        }
        break;
      }
      case STEP.outOpen:
        if (!s.bike) { if (cross(0.15)) this.audio.latch(); break; }
        // the key turned back: the engine stops, the lights go out
        if (cross(KEY_TURN * BIKE_STEP_TIME[STEP.outOpen]! / BIKE_STEP_TIME[STEP.hotwire]!)) {
          if (car.engine !== 'off') this.audio.click();
          car.engine = 'off'; this.lights = false;
        }
        break;
      case STEP.outClose: if (cross(s.bike ? 0.5 : 0.62)) s.bike ? this.audio.latch(0.6) : this.audio.slam(); break;   // a bike's: the stand down
    }
    const dur = this.step === STEP.crank || this.step === STEP.drive ? undefined : stepTime(this.step, s.bike);
    if (dur !== undefined && this.t >= dur) { this.next(); if ((this.step as number) === 0) return; }
    // the car
    let ctl = this.step === STEP.drive ? this.controls(dt) : { ...NO_CONTROLS, brake: this.step === STEP.outOpen ? 1 : 0, handbrake: true };
    if (this.step === STEP.drive && !this.stopping) ctl = this.d.autopilot?.(ctl, dt) ?? ctl;
    if (this.step === STEP.drive && this.stopping) {
      if (ctl.accel > 0.1) this.stopping = false;
      else if (Math.abs(car.speed) <= STOPPED) { this.getOut(); ctl = { ...NO_CONTROLS, brake: 1, handbrake: true }; }
      // the pedal that slows it: the brake going forwards, the accelerator in reverse
      else ctl = { ...ctl, accel: car.gear < 0 ? 1 : 0, brake: car.gear < 0 ? 0 : 1 };
    }
    if (this.step === STEP.drive && this.d.heldOnGrid?.()) ctl = { ...ctl, heldOnGrid: true };
    car.update(dt, ctl, world);
    // drawn between the last two physics steps (physics.ts view): smooth at any frame rate
    const v = car.view(), cx = v.cx, cz = v.cz;
    // a two-wheeler rolls into its turns (its lean, left side down) instead of with the slope across
    m.place(cx, v.y, cz, v.yaw, v.slopePitch, s.bike ? -v.lean : v.slopeRoll, v.leanPitch, v.leanRoll, v.heave);
    this.hazardT = Math.max(0, this.hazardT - dt);
    const wheelTurn = THREE.MathUtils.clamp(car.steer / 0.6, -1, 1) * 2.1;
    const r = rider(this.spec(s), this.hips(), this.step, this.t, this.way, car.vx);
    const door = r.door * this.doorMax;
    m.look({
      lights: this.lights, brake: car.braking && car.engine !== 'off' || (car.braking && this.lights), reverse: car.reversing && car.engine === 'on',
      hazard: this.hazardT > 0 && Math.floor(this.hazardT * 2.4) % 2 === 0,
      door: r.side === 'l' ? door : 0, doorR: r.side === 'r' ? door : 0, steer: car.steer, spinF: car.spinF, spinR: car.spinR, wheel: wheelTurn,
      stand: r.stand, lean: r.lean,
    });
    m.root.updateMatrixWorld(true);
    // the driver
    const mat = new THREE.Matrix4().compose(new THREE.Vector3(...r.pos), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r.yaw), new THREE.Vector3(1, 1, 1));
    mat.premultiply(m.inner.matrixWorld);
    this.hands.left = r.left ? m.hold(r.left, 'l', wheelTurn, r.side) : undefined;
    this.hands.right = r.right ? m.hold(r.right, 'r', wheelTurn, r.side) : undefined;
    this.hands.wl = r.wl; this.hands.wr = r.wr;
    const inside = this.seated && !character.thirdPerson;
    character.ride = { matrix: mat, clip: r.clip, t: r.t, hands: this.hands, grip: { l: Math.min(1, r.wl * 1.4), r: Math.min(1, r.wr * 1.4) }, head: !inside };
    player.pos.set(cx, v.y + 1.7, cz);
    this.camera(dt, inside);
    this.sound(dt, ctl, inside);
    this.dash(dt, ctl);
    this.effects(dt, ctl);
    // the beams
    if (this.spot) {
      const on = this.lights && this.seated;
      this.spot.intensity = on ? 90 * (0.25 + 0.75 * this.d.lamps.value) : 0;
      if (on) {
        this.spot.position.copy(m.toWorld([0, s.headlights[0][1], s.headlights[0][2] - 0.1]));
        this.spot.target.position.copy(m.toWorld([0, 0, s.headlights[0][2] - 22]));
        this.spot.target.updateMatrixWorld();
      }
    }
  }

  /** the body's hips standing (the model in use), for seating it */
  private hips(): [number, number, number] { return this.d.character.template?.hips ?? [0, 0.95, 0]; }

  // ---------------------------------------------------------------------------------------------- on foot
  private onFoot(dt: number) {
    const { player, character, fleet } = this.d;
    // a car alarm left sounding behind us fades and pans as we walk away (issue #314), whatever
    // else the prompt below is doing
    if (this.audio.alarming && this.alarmAt) {
      const dx = this.alarmAt.x - player.pos.x, dz = this.alarmAt.z - player.pos.z;
      this.audio.update(dt, { rpm: 0, throttle: 0, running: false, cranking: false, speed: 0, slide: 0, horn: false,
        dist: Math.hypot(dx, dz), inside: false, pan: noisePan(player.yaw, dx, dz),
        behind: noiseBehind(player.yaw, dx, dz) });
    }
    if (this.approach) {
      const a = this.approach;
      a.t += dt;
      const dx = a.x - player.pos.x, dz = a.z - player.pos.z, dist = Math.hypot(dx, dz);
      const step = Math.min(dist, 1.6 * dt);
      if (dist > 0.04 && a.t < 3) {
        player.pos.x += (dx / dist) * step; player.pos.z += (dz / dist) * step;
        if (dist < 0.3) character.heading += Math.atan2(Math.sin(a.face - character.heading), Math.cos(a.face - character.heading)) * Math.min(1, dt * 10);
      } else {
        character.heading = a.face;
        this.approach = undefined;
        this.begin(a.car, a.at, a.side);
      }
      return;
    }
    const ok = !this.d.blocked() && !this.d.dead() && !player.fly && player.mode === 0 && character.enabled && fleet.ready;
    // a door with room to stand by it (cars side by side, a wall): not the other's when one is blocked
    this.candidate = ok ? fleet.nearest(player.pos.x, player.pos.z, 1.9, (c, at, side) => {
      const s = fleet.classOf(c.kind)?.spec;
      // by the passenger's door one sits in the front passenger seat and slides over (#116): not if a
      // passenger who stayed in the parked car is sitting there (the driver's door still works)
      const frontTaken = side === 'r' && (this.d.others?.() ?? []).some((o) => o.ride?.id === c.id && o.ride.seat === 1);
      return !!s && !frontTaken && this.room(at.x, at.z, at.yaw, at.y, s, side) >= ROOM_MIN;
    }) : undefined;
    // a car parked in the way of our feet: smaller radius, so a passer-by is not offered every car
    if (this.candidate && Math.abs(player.pos.y - 1.7 - this.candidate.at.y) > 1.2) this.candidate = undefined;
    // a stopped car (or two-wheeler, two-up) somebody drives, beside us: we may board as passengers (seats.ts)
    this.rideCandidate = undefined;
    if (ok && this.d.seat && !this.pendingSeat) {
      let bd = BOARD_DIST;
      for (const o of this.d.others?.() ?? []) {
        const c = o.car;
        if (!c || c.st < 5 || c.st > 7 || Math.abs(c.v) > STOPPED) continue;   // driver settled in (seats.ts)
        const d = Math.hypot(c.x - player.pos.x, c.z - player.pos.z);
        if (d < bd && Math.abs(player.pos.y - 1.7 - c.y) <= 1.2) {
          bd = d;
          this.rideCandidate = { car: c, occ: this.occupants(c.id), cap: capacity(c.k) };
        }
      }
    }
    // both a parked car to steal (by either door) and a driven one to board: the nearer offer wins,
    // a tie steals (precedence documented in the class comment)
    this.rideFirst = !!this.rideCandidate && (!this.candidate ||
      Math.hypot(this.rideCandidate.car.x - player.pos.x, this.rideCandidate.car.z - player.pos.z) <
      Math.hypot(this.candidate.at.x - player.pos.x, this.candidate.at.z - player.pos.z));
    const c = this.candidate, rc = this.rideCandidate;
    if (this.ui.car) {
      this.ui.car.hidden = !c && !rc;
      const bikeOffer = rc && this.rideFirst ? twoUp(rc.car.k) : !!c && !!fleet.classOf(c.car.kind)?.spec.bike;
      this.ui.car.textContent = bikeOffer ? '🛵' : '🚗';
    }
    if (this.sayT > 0) return;
    if (rc && this.rideFirst)
      this.hud.say(rc.occ >= rc.cap ? fullText(rc.car.k, rc.occ, rc.cap)
        : `${this.padPrompt ? '<kbd>X</kbd>' : this.d.touch ? (twoUp(rc.car.k) ? '🛵' : '🚗') : '<kbd>F</kbd>'} ${twoUp(rc.car.k) ? 'Sali dietro' : 'Sali come passeggero'} (${rc.occ}/${rc.cap})`);
    else if (c) {
      const bike = fleet.classOf(c.car.kind)?.spec.bike;
      const what = bike ? `Prendi ${bikeName(c.car.kind)}` : c.at.broken ? 'Sali in auto' : 'Ruba l’auto';
      this.hud.say(`${this.padPrompt ? '<kbd>X</kbd>' : this.d.touch ? (bike ? '🛵' : '🚗') : '<kbd>F</kbd>'} ${what}`);
    }
    else this.hud.say(null);
  }

  // ---------------------------------------------------------------------------------------------- camera
  private camera(dt: number, inside: boolean) {
    const { camera, player } = this.d;
    const car = this.car!, m = this.model!, s = car.spec;
    // the mouse (or the right thumb) turns player.yaw / pitch: we take what it moved as a look around the car
    const dy = player.yaw - this.lastYaw, dp = player.pitch - this.lastPitch;
    this.lastYaw = player.yaw; this.lastPitch = player.pitch;
    if (Math.abs(dy) + Math.abs(dp) > 1e-5) this.lookT = 0; else this.lookT += dt;
    this.orbit = THREE.MathUtils.clamp(this.orbit + dy, inside ? -2.2 : -Math.PI, inside ? 2.2 : Math.PI);
    this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dp, -0.7, inside ? 0.6 : 0.35);
    // after a while without looking, back behind the car (sooner the faster it goes)
    if (this.lookT > 1.2 && this.driving && car.kmh > 8) {
      const k = 1 - Math.exp(-dt * 1.6);
      this.orbit -= this.orbit * k; this.orbitPitch += (-0.12 - this.orbitPitch) * k;
    }
    this.shake *= Math.exp(-dt * 6);
    const fovWant = this.baseFov + (this.driving ? Math.min(14, car.kmh / 9) : 0) - (inside ? 4 : 0);
    if (Math.abs(camera.fov - fovWant) > 0.05) { camera.fov += (fovWant - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); }
    if (inside) {
      const eye = m.toWorld(s.eye);
      const q = m.inner.getWorldQuaternion(new THREE.Quaternion()).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(this.orbitPitch + 0.05, this.orbit, 0, 'YXZ')));
      camera.position.copy(eye);
      camera.quaternion.copy(q);
      this.camInit = false;
      return;
    }
    // behind the car: its heading followed with a little lag (not when it spins on the spot); where the car is drawn
    const v = car.view(), cx = v.cx, cz = v.cz;
    const follow = this.driving ? Math.min(1, dt * (2.2 + car.kmh / 25)) : Math.min(1, dt * 1.5);
    const vYaw = Math.hypot(car.vx, car.vy) > 3 && car.vx > 0 ? v.yaw - Math.atan2(car.vy, car.vx) * 0.6 : v.yaw;
    this.camYaw += Math.atan2(Math.sin(vYaw - this.camYaw), Math.cos(vYaw - this.camYaw)) * follow;
    const outside = !this.seated;
    const dist = (outside ? 3.6 : 2.7 + s.L * 0.85) * (1 + Math.min(0.15, car.kmh / 600));
    // stealing: a little from above, so a parked car or a low wall does not stand between; from the car's other side
    // (a wall by the door) high enough to look down past the roof
    const sg = this.way === 'l' ? 1 : -1;
    const pitchAt = (off: number) => this.orbitPitch - (!outside ? 0.08 : sg * off > -0.35 ? 0.62 : 0.26);
    const look = new THREE.Vector3(cx, v.y + (outside ? 1.15 : 1.05 + s.H * 0.2), cz);
    if (outside) {
      // the body by the door in the middle of the picture
      const p = this.d.character.root.position;
      look.set(p.x, p.y + 1.1, p.z).lerp(new THREE.Vector3(cx, v.y + 0.9, cz), 0.3);
    }
    const place = (yaw: number, off: number) => {
      const pitch = pitchAt(off);
      const back = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      const c = look.clone().addScaledVector(back, dist);
      c.y += outside ? 0.2 : 0.55;
      return c;
    };
    const free = (c: THREE.Vector3) => this.d.ray ? this.d.ray(look.x, look.z, look.y, c.x, c.z, c.y) : 1;
    if (outside && (this.sideT -= dt) <= 0) {
      // in a lane the wall across is often closer than the camera: look for the angle with most room,
      // keeping the one we have while it is good enough (no jumping about)
      this.sideT = 0.4;
      const now = free(place(this.camYaw + this.orbit + this.side, this.side));
      if (now < 0.85) {
        let best = this.side, bt = now;
        for (const o of [-0.9, -0.5, -1.35, -0.15, -1.8, 0.25, -2.3, 0.7]) {
          const off = sg * o;
          const t = free(place(this.camYaw + this.orbit + off, off)) - Math.abs(o + 0.9) * 0.04;
          if (t > bt + 0.08) { bt = t; best = off; }
        }
        this.side = best;
      }
    }
    let cam: THREE.Vector3;
    if (outside) cam = place(this.camYaw + this.orbit + this.side, this.side);
    else {
      // seated: the chase camera (chase.ts), its heading where the car goes, springs on the distance and the height
      const ch = this.chase.update(dt, { x: cx, y: v.y, z: cz, yaw: v.yaw, vx: car.vx, vy: car.vy, ax: car.ax, L: s.L, H: s.H,
        orbit: this.orbit, pitch: this.orbitPitch });
      look.copy(ch.look); cam = ch.pos.clone();
      this.camYaw = ch.yaw;
    }
    const t = free(cam);
    if (t < 1) cam.lerpVectors(look, cam, Math.max(0.12, t - 0.3 / Math.max(look.distanceTo(cam), 0.01)));
    const gmin = this.d.heightAt(cam.x, cam.z) + 0.4;
    if (cam.y < gmin) cam.y = gmin;
    // smoothed (the switch from the body's camera, the steps of getting in; while driving only a wall's pull, the
    // chase camera has its own springs)
    if (!this.camInit) { this.camPos.copy(camera.position); this.camLook.copy(look); this.camInit = true; }
    const k = this.driving && this.t > 1 ? 1 - Math.exp(-dt * 30) : 1 - Math.exp(-dt * 4);
    this.camPos.lerp(cam, k); this.camLook.lerp(look, k);
    camera.position.copy(this.camPos);
    if (this.shake > 0.01) camera.position.add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(this.shake * 0.25));
    camera.lookAt(this.camLook);
  }

  // ---------------------------------------------------------------------------------------------- sound, dashboard, smoke
  private sound(dt: number, c: Controls, inside: boolean) {
    const car = this.car!;
    if (car.impactT < this.lastImpact && car.impact > 2.2) {
      this.audio.crash(car.impact); this.shake = Math.min(1, car.impact / 9);
      // a hard crash bends the part that hit (damage.ts): parking taps do nothing
      const hurt = crashDamage(car.impact);
      if (hurt > 0 && this.model && !car.spec.bike) {
        const [cx, cz] = car.centre(), dx = car.impactAt[0] - cx, dz = car.impactAt[1] - cz;
        const c = Math.cos(car.yaw), sn = Math.sin(car.yaw);
        const local: [number, number, number] = [dx * c - dz * sn, car.spec.H * 0.45, dx * sn + dz * c];
        this.model.hurt(zoneAt(local, car.spec), hurt);
        this.d.fleet.hurtNear(car.impactAt[0], car.impactAt[1], hurt * 0.8, this.parked?.id);   // the other car bends too
      }
      this.d.onBump?.(Math.min(1, car.impact / 9));
      // metal on stone: sparks where it hit
      if (car.impact > 4) this.fx.spark(new THREE.Vector3(car.impactAt[0], car.y + 0.45, car.impactAt[1]), Math.min(40, Math.round(car.impact * 3)));
    }
    this.lastImpact = car.impactT;
    const throttle = car.engine === 'on' ? (car.reversing ? c.brake : c.accel) : 0;
    this.audio.update(dt, {
      rpm: car.rpm, throttle: car.limiter ? 0.2 : throttle, running: car.engine === 'on' || car.rpm > 350, cranking: car.engine === 'cranking',
      speed: Math.hypot(car.vx, car.vy), slide: car.slide, horn: this.horn, dist: inside ? 0 : 1, inside,
      front: car.surfF, rear: car.surfR, gear: car.gear, limiter: car.limiter, airborne: car.airborne,
    });
    // the overrun's pops: a flame at the exhaust for each
    const pops = this.audio.takePops();
    if (pops > 0 && this.model) {
      const f = car.fwd(), p = this.model.toWorld(car.spec.exhaust), dir = new THREE.Vector3(-f[0], 0, -f[1]);
      for (let i = 0; i < Math.min(3, pops); i++) this.fx.flame(p, dir);
    }
  }

  private dash(dt: number, c: Controls) {
    const car = this.car!;
    if (this.d.touch && car.engine === 'on') this.lights = autoLights(this.lights, this.d.lamps.value);
    if (this.hintT > 0) { this.hintT -= dt; if (this.sayT <= 0) this.hud.say(this.padPrompt === 'volante' ? CONTROLS_HINT_WHEEL : this.padPrompt ? CONTROLS_HINT_PAD : this.d.touch ? CONTROLS_HINT_TOUCH : CONTROLS_HINT); }
    else if (this.sayT <= 0) {
      this.hud.say(this.step === STEP.hotwire ? (car.spec.bike ? 'Giro la chiave…' : 'Collego i fili sotto il piantone…') : this.step === STEP.crank ? 'Avviamento…' :
        this.step === STEP.slide ? 'Passo al posto di guida…' :
        null);
    }
    this.hud.update(dt, {
      kmh: car.kmh, rpm: car.rpm, redline: car.spec.redline, gear: car.gear, shifting: car.shifting > 0,
      ignition: this.hot && this.step !== STEP.close, running: car.engine === 'on', handbrake: c.handbrake, abs: car.abs,
      lights: this.lights, hazard: this.hazardT > 0 && Math.floor(this.hazardT * 2.4) % 2 === 0, limiter: car.limiter,
    });
  }

  private effects(dt: number, c: Controls) {
    const car = this.car!, m = this.model!, s = car.spec;
    const f = car.fwd();
    // exhaust: a thin puff now and then at idle, more with the throttle and on starting
    if (car.engine === 'on') {
      const throttle = car.reversing ? c.brake : c.accel;
      this.exhaustAcc += dt * (1.6 + 9 * throttle);
      while (this.exhaustAcc > 1) {
        this.exhaustAcc -= 1;
        const p = m.toWorld(s.exhaust);
        const v = new THREE.Vector3(-f[0] * 0.8 + (Math.random() - 0.5) * 0.3, 0.15 + Math.random() * 0.2, -f[1] * 0.8 + (Math.random() - 0.5) * 0.3);
        this.fx.puff(p, v, 0.18 + 0.2 * throttle, 1.4, 0x8c8c8c, 0.14 + 0.12 * throttle);
      }
    }
    // tyres: smoke and marks where they slide or spin
    const wheels = car.wheelPoints();
    const side = new THREE.Vector3(-car.left()[0], 0, -car.left()[1]);
    for (let i = 0; i < 4; i++) {
      if (s.bike && i % 2) continue;                       // two tyres in line: one mark each, in the middle
      const k = i < 2 ? car.slideF : car.slideR;
      const surf = i < 2 ? car.surfF : car.surfR, dust = dustColour(surf);
      const p = s.bike ? new THREE.Vector3((wheels[i][0] + wheels[i + 1][0]) / 2, 0, (wheels[i][1] + wheels[i + 1][1]) / 2)
        : new THREE.Vector3(wheels[i][0], 0, wheels[i][1]);
      // off the road: dust the colour of the ground, thrown up and back by the wheel, more when it slides
      if (dust !== undefined && !car.airborne && car.wet < 0.1) {
        this.dustAcc[i] += dt * dustRate(surf, car.vx, k) * (i < 2 ? 0.6 : 1);
        while (this.dustAcc[i] > 1) {
          this.dustAcc[i] -= 1;
          const at = new THREE.Vector3(p.x, this.d.world.ground(p.x, p.z, car.y + 0.6) + 0.25, p.z);
          const v = new THREE.Vector3(-f[0] * (0.6 + Math.abs(car.vx) * 0.08) + (Math.random() - 0.5), 0.5 + Math.random() * 0.6, -f[1] * (0.6 + Math.abs(car.vx) * 0.08) + (Math.random() - 0.5));
          this.fx.puff(at, v, 0.45 + Math.random() * 0.3 + k * 0.3, 2 + Math.random(), dust, 0.08 + 0.12 * Math.min(1, k + Math.abs(car.vx) / 30));
        }
      } else this.dustAcc[i] = 0;
      // marks: rubber on the road when the tyre slides hard; ruts in the earth as soon as it slides a little
      if (k > (dust !== undefined ? 0.15 : 0.35) && !car.airborne && car.wet < 0.1) {
        p.y = this.d.world.ground(p.x, p.z, car.y + 0.6);
        this.fx.mark(i, p, side, dust !== undefined ? Math.min(1, k * 1.5) : k, dust !== undefined);
        if (dust === undefined && (i >= 2 || car.spin)) {
          this.smokeAcc += dt * 22 * k;
          if (this.smokeAcc > 1) {
            this.smokeAcc -= 1;
            this.fx.puff(p.clone().add(new THREE.Vector3(0, 0.2, 0)), new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.4, (Math.random() - 0.5) * 0.8), 0.55, 2.4, 0xdedede, 0.22 * k);
          }
        }
      } else this.fx.lift(i);
    }
  }

  /** a pane just shattered at p (world), the shot travelling along dir: shards falling in and
   * out of the car and the glass sound, quieter from further off (the steal smash's own fx) */
  glassFx(p: THREE.Vector3, dir: THREE.Vector3) {
    const ground = this.d.heightAt(p.x, p.z);
    this.fx.glass(p, dir, ground + 0.3, ground);
    const dist = p.distanceTo(this.d.camera.position);
    const dx = p.x - this.d.camera.position.x, dz = p.z - this.d.camera.position.z;
    this.audio.resume();
    // the shared 50 m curve (issue #314): no floor keeping a far pane audible across town,
    // panned to the pane and duller behind the listener
    this.audio.glass(noiseGain(dist) * behindGain(noiseBehind(this.d.player.yaw, dx, dz)),
      noisePan(this.d.player.yaw, dx, dz));
  }
  /** somebody else's shot at the car we are in (main.ts, from their tracer): its glass breaks
   * here too and the mask rides in our pose (br) and the left car, so everybody agrees */
  shootCar(o: readonly number[], d: readonly number[], maxT: number): (CarShot & { breakIt(remote?: boolean, weapon?: string): void }) | null {
    if (this.step === 0 || !this.car || !this.model || this.car.spec.bike) return null;
    const car = this.car, [x, z] = car.centre();
    const hit = carShot(car.spec, { x, y: car.y, z, yaw: car.yaw }, o, d, maxT, this.glass);
    if (!hit) return null;
    const pane = hit.pane, local = hit.local;
    return { ...hit, breakIt: (_remote = false, weapon = 'pistol') => {
      if (!this.model) return;
      if (!pane) {   // the body: it bends there and loses health, carried in our pose (dm)
        this.model.hurt(zoneAt(local, car.spec), shotDamage(zoneAt(local, car.spec), weapon));
        return;
      }
      this.glass |= PANE_BIT[pane];
      if (pane === 'l' || pane === 'r') this.broken = true;
      this.model.breakGlass(pane, local);   // shards and sound: main.ts, glassFx (once for every car)
    } };
  }

  // ---------------------------------------------------------------------------------------------- the others
  /** our car for the other players (with the pose), or undefined on foot */
  pose(): CarPose | undefined {
    if (this.step === 0 || !this.car || !this.parked || !this.model) return undefined;
    const car = this.car, [x, z] = car.centre();
    return {
      id: this.parked.id, k: this.parked.kind, col: this.parked.colour,
      x: +x.toFixed(2), y: +car.y.toFixed(2), z: +z.toFixed(2), yaw: +car.yaw.toFixed(3),
      pi: +car.slopePitch.toFixed(3), ro: +(car.spec.bike ? -car.lean : car.slopeRoll).toFixed(3), st: this.step, t: +this.t.toFixed(2),
      w: +car.steer.toFixed(3), sw: +(THREE.MathUtils.clamp(car.steer / 0.6, -1, 1)).toFixed(2), v: +car.vx.toFixed(2), rpm: Math.round(car.rpm),
      l: (this.lights ? 1 : 0) | (car.braking ? 2 : 0) | (car.reversing && car.engine === 'on' ? 4 : 0) | (this.hazardT > 0 ? 8 : 0), br: this.glass,
      sd: this.way === 'r' ? 1 : 0, sg: +this.gap.toFixed(2), ...(this.model.damageCode ? { dm: this.model.damageCode } : performance.now() < this.freshUntil ? { dm: FRESH_DAMAGE_CODE } : {}),
    };
  }

  // ---------------------------------------------------------------------------------------------- phones
  private gyroSeen = 0;
  private async toggleGyro(btn: HTMLButtonElement) {
    if (this.gyro) {
      this.gyro = false; this.steerIn = 0;
      btn.classList.remove('active'); btn.textContent = '📱 Sterzo col giroscopio: no';
      this.flash('Giroscopio spento: sterzi col joystick');
      return;
    }
    // iOS asks permission from a tap; some browsers expose it on orientation, some on motion, some not at all
    for (const ev of [DeviceOrientationEvent, DeviceMotionEvent] as unknown as { requestPermission?: () => Promise<string> }[]) {
      if (typeof ev?.requestPermission === 'function') {
        try {
          if (await ev.requestPermission() !== 'granted') { this.flash('Giroscopio: permesso negato nelle impostazioni del browser'); return; }
          break;
        } catch { /* try the other one, then just listen */ }
      }
    }
    this.gyro = true; this.gyroTilt = 0; this.gyroSeen = 0;
    btn.classList.add('active'); btn.textContent = '📱 Sterzo col giroscopio: sì';
    this.flash('📱 Giroscopio attivo: inclina il telefono per sterzare');
    setTimeout(() => {
      if (this.gyro && this.gyroSeen === 0) {
        this.gyro = false; btn.classList.remove('active'); btn.textContent = '📱 Sterzo col giroscopio: no';
        this.flash('Giroscopio non disponibile in questo browser: prova Safari/Chrome aggiornati');
      }
    }, 2500);
  }

  private touchUi() {
    const b = (id: string, label: string, onDown: () => void, onUp?: () => void) => {
      const x = document.createElement('button'); x.id = id; x.className = 'tb'; x.textContent = label;
      x.addEventListener('touchstart', (e) => { e.preventDefault(); this.audio.resume(); onDown(); x.classList.add('down'); }, { passive: false });
      const up = (e: Event) => { e.preventDefault(); onUp?.(); x.classList.remove('down'); };
      x.addEventListener('touchend', up); x.addEventListener('touchcancel', up);
      document.body.appendChild(x);
      this.ui[id.slice(2)] = x;
      return x;
    };
    // what a phone shows while driving: the pedals and the handbrake under the right thumb, the horn beside them, the
    // way out by ⚙; the lights follow the dusk (autoLights) and the gyroscope is a setting, not a button on screen
    b('t-car', '🚗', () => this.action()).hidden = true;
    b('t-exit', '🚪', () => this.action());
    b('t-gas', '▲', () => { this.pedal.gas = true; }, () => { this.pedal.gas = false; });
    b('t-brake', '▼', () => { this.pedal.brake = true; }, () => { this.pedal.brake = false; });
    b('t-hb', 'Ⓟ', () => { this.handHeld = true; }, () => { this.handHeld = false; });
    b('t-horn', '📯', () => { this.horn = true; }, () => { this.horn = false; });
    // a pedal touch whose end Safari never delivered must not hold the throttle for ever (#374):
    // when no finger is down any more, every pedal is up, whatever the buttons last heard
    const allUp = (e: TouchEvent) => {
      if (e.touches.length > 0) return;
      this.pedal.gas = this.pedal.brake = false; this.handHeld = false; this.horn = false;
      for (const id of ['gas', 'brake', 'hb', 'horn']) this.ui[id]?.classList.remove('down');
    };
    addEventListener('touchend', allUp); addEventListener('touchcancel', allUp);
    const gyroBtn = document.createElement('button');
    gyroBtn.id = 't-gyro'; gyroBtn.type = 'button';
    gyroBtn.addEventListener('click', () => { this.audio.resume(); void this.toggleGyro(gyroBtn); });
    toSettings(gyroBtn, '📱 Sterzo col giroscopio: no');
    this.ui.gyro = gyroBtn;
    addEventListener('devicemotion', (e) => {
      if (!this.gyro) return;
      const a = e.accelerationIncludingGravity;
      if (a && a.x !== null && a.y !== null) {
        this.gyroSeen++;
        this.gyroTilt = gyroSteer(a.x, a.y, screen.orientation?.angle ?? 0);
      }
    });
    addEventListener('deviceorientation', (e) => {
      if (!this.gyro || e.gamma === null || e.beta === null) return;
      this.gyroSeen++;
      const angle = screen.orientation?.angle ?? 0;
      const tiltDeg = angle === 90 ? -e.beta : angle === 270 || angle === -90 ? e.beta : angle === 180 ? -e.gamma : e.gamma;
      const tilt = tiltDeg * Math.PI / 180;
      const s = Math.sign(tilt) * Math.max(0, (Math.abs(tilt) - 0.05) / 0.44);
      this.gyroTilt = Math.max(-1, Math.min(1, s)) || 0;
    });
  }
}
