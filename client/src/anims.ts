import * as THREE from 'three';
import { Mode } from './player';

/**
 * Animations made in code for the characters' shared rig (24 bones, Mixamo-like names, characters.ts): jump,
 * fall, landing, swimming (front crawl), treading water and swimming under water (breaststroke). Every character
 * gets them from its own rest pose, so they fit all body sizes.
 *
 * A pose rotates bones about the axes of the character at rest (x = its left, y = up, z = forward), each bone in
 * the frame of its parent as moved by the pose (forward kinematics): {LeftUpLeg: [['x', -60]]} lifts the left
 * thigh forward by 60 degrees; several rotations on a bone apply in order. Signs: +x bends a knee, points the toes
 * and leans the body forward, -x lifts a leg or an arm forward; +z raises the left arm sideways, -z the right one.
 */
export type Axis = 'x' | 'y' | 'z';
export type Pose = Partial<Record<Bone, [Axis, number][]>>;
interface Key { t: number; pose: Pose; hips?: [number, number, number] }   // hips: offset in metres (character space)

export const BONES = ['Hips', 'Spine02', 'Spine01', 'Spine', 'neck', 'Head',
  'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase'] as const;
export type Bone = typeof BONES[number];

const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const DEG = Math.PI / 180;

interface Rest { local: THREE.Quaternion; world: THREE.Quaternion; pos: THREE.Vector3; toLocal: THREE.Matrix4 }

/** rest pose of the rig, relative to the model (call before any animation moved the bones) */
export function restOf(model: THREE.Object3D): Map<string, Rest> {
  model.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const out = new Map<string, Rest>();
  for (const name of BONES) {
    const b = model.getObjectByName(name);
    if (!b) continue;
    const m = new THREE.Matrix4().multiplyMatrices(inv, b.matrixWorld);
    const world = new THREE.Quaternion().setFromRotationMatrix(m.clone().extractRotation(m));
    world.normalize();
    const parent = new THREE.Matrix4().multiplyMatrices(inv, b.parent!.matrixWorld);
    out.set(name, { local: b.quaternion.clone(), world, pos: b.position.clone(), toLocal: parent.invert() });
  }
  return out;
}

/** the arms of the rig hang this much away from the body at rest (A-pose), degrees */
export function armAngle(model: THREE.Object3D): number {
  const a = model.getObjectByName('LeftArm'), f = model.getObjectByName('LeftForeArm');
  if (!a || !f) return 45;
  const pa = new THREE.Vector3().setFromMatrixPosition(a.matrixWorld), pf = new THREE.Vector3().setFromMatrixPosition(f.matrixWorld);
  const d = pf.sub(pa).normalize();
  return Math.acos(THREE.MathUtils.clamp(-d.y, -1, 1)) / DEG;     // 0 = hanging straight down
}

function boneQuat(r: Rest, rots: [Axis, number][] | undefined): THREE.Quaternion {
  if (!rots?.length) return r.local.clone();
  const q = new THREE.Quaternion();
  for (const [a, deg] of rots) q.premultiply(new THREE.Quaternion().setFromAxisAngle(AX[a], deg * DEG));
  // local' = local * (world^-1 * q * world): q about the character's axes, seen from the bone at rest
  const d = r.world.clone().invert().multiply(q).multiply(r.world);
  return r.local.clone().multiply(d).normalize();
}

/** an AnimationClip from key poses (times in seconds); every bone gets a track so the clip blends cleanly */
export function buildClip(rest: Map<string, Rest>, name: string, keys: Key[], duration: number): THREE.AnimationClip {
  const times = keys.map((k) => k.t);
  const tracks: THREE.KeyframeTrack[] = [];
  for (const [bone, r] of rest) {
    const v: number[] = [];
    let prev: THREE.Quaternion | undefined;
    for (const k of keys) {
      const q = boneQuat(r, k.pose[bone as Bone]);
      if (prev && prev.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);       // shortest way between keys
      v.push(q.x, q.y, q.z, q.w); prev = q;
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, v));
    if (bone === 'Hips') {
      const p: number[] = [];
      const o = new THREE.Vector3().applyMatrix4(r.toLocal);
      for (const k of keys) {
        const d = new THREE.Vector3(...(k.hips ?? [0, 0, 0])).applyMatrix4(r.toLocal).sub(o);
        p.push(r.pos.x + d.x, r.pos.y + d.y, r.pos.z + d.z);
      }
      tracks.push(new THREE.VectorKeyframeTrack('Hips.position', times, p));
    }
  }
  return new THREE.AnimationClip(name, duration, tracks);
}

/** sample a periodic pose function into keys (n per cycle, the last equal to the first) */
function cycle(duration: number, n: number, f: (u: number) => Key['pose'], hips?: (u: number) => [number, number, number]): Key[] {
  const keys: Key[] = [];
  for (let i = 0; i <= n; i++) {
    const u = (i % n) / n;
    keys.push({ t: (duration * i) / n, pose: f(u), hips: hips?.(u) });
  }
  return keys;
}
const sin = (u: number, ph = 0) => Math.sin((u + ph) * Math.PI * 2);
const cos = (u: number, ph = 0) => Math.cos((u + ph) * Math.PI * 2);

/** the extra clips for a character: jump (rise), fall, land, swim, tread, dive */
export function extraClips(model: THREE.Object3D): THREE.AnimationClip[] {
  const rest = restOf(model);
  const A = armAngle(model);
  // arms: first along the body, then turned about x (forward and up is negative), then out sideways (abduct)
  const arms = (l: number, r: number, out = 0, outR = out): Pose => ({
    LeftArm: [['z', -A + out], ['x', l]], RightArm: [['z', A - outR], ['x', r]],
  });
  const clips: THREE.AnimationClip[] = [];

  // jump, going up: arms swing forward and up, left knee up, right leg pushing back
  clips.push(buildClip(rest, 'rise', [0, 0.6].map((t) => ({ t, pose: {
    ...arms(-115, -100, 15),
    LeftForeArm: [['x', -25]], RightForeArm: [['x', -30]],
    LeftUpLeg: [['x', -65]], LeftLeg: [['x', 85]], LeftFoot: [['x', 25]],
    RightUpLeg: [['x', 12]], RightLeg: [['x', 25]], RightFoot: [['x', 35]],
    Spine02: [['x', -6]], Head: [['x', -8]],
  } })), 0.6));

  // falling: arms out to the sides, waving a little, legs apart and a bit bent
  clips.push(buildClip(rest, 'fall', cycle(0.9, 6, (u) => ({
    ...arms(-20 + 12 * sin(u), -20 - 12 * sin(u), 75 + 10 * cos(u), 75 - 10 * cos(u)),
    LeftForeArm: [['x', -25]], RightForeArm: [['x', -25]],
    LeftUpLeg: [['x', -25 + 8 * sin(u)], ['z', 10]], RightUpLeg: [['x', -10 - 8 * sin(u)], ['z', -10]],
    LeftLeg: [['x', 35]], RightLeg: [['x', 25]],
    Spine02: [['x', 8]], Head: [['x', -10]],
  })), 0.9));

  // landing: a quick crouch and back up
  const crouch: Pose = {
    ...arms(-35, -35, 15),
    LeftForeArm: [['x', -35]], RightForeArm: [['x', -35]],
    LeftUpLeg: [['x', -55]], RightUpLeg: [['x', -55]], LeftLeg: [['x', 95]], RightLeg: [['x', 95]],
    LeftFoot: [['x', -38]], RightFoot: [['x', -38]], Spine02: [['x', 22]], Head: [['x', -15]],
  };
  clips.push(buildClip(rest, 'land', [
    { t: 0, pose: {} }, { t: 0.1, pose: crouch, hips: [0, -0.3, 0] }, { t: 0.4, pose: {} },
  ], 0.4));

  // front crawl at the surface: body face down (head forward), arms turning in turn (pull under the water from
  // -180, forward, to 0, along the body; back over the water to 180), flutter kick, the body rolling with the arms
  const flat: [Axis, number][] = [['x', 90]];
  clips.push(buildClip(rest, 'swim', cycle(1.4, 16, (u) => {
    const la = -180 + 360 * u, ra = la > 0 ? la - 180 : la + 180;
    const bend = (a: number) => (a > 0 ? -55 * Math.sin((a / 180) * Math.PI) : -20 * Math.sin((-a / 180) * Math.PI));
    return {
      Hips: [...flat, ['y', 14 * sin(u, 0.25)]],
      Spine02: [['y', 6 * sin(u, 0.25)]],
      neck: [['x', -18]], Head: [['x', -22], ['y', 25 * Math.max(0, sin(u, 0.6)) ** 3]],
      LeftArm: [['z', -A + 8], ['x', la]], RightArm: [['z', A - 8], ['x', ra]],
      LeftForeArm: [['x', bend(la)]], RightForeArm: [['x', bend(ra)]],
      LeftUpLeg: [['x', 16 * sin(u * 3)]], RightUpLeg: [['x', -16 * sin(u * 3)]],
      LeftLeg: [['x', 14 + 10 * Math.max(0, sin(u * 3, 0.25))]], RightLeg: [['x', 14 + 10 * Math.max(0, -sin(u * 3, 0.25))]],
      LeftFoot: [['x', 60]], RightFoot: [['x', 60]],
    };
  }), 1.4));

  // treading water: upright, legs cycling (eggbeater), hands sculling in front at chest height
  clips.push(buildClip(rest, 'tread', cycle(1.6, 8, (u) => ({
    Hips: [['x', 8]],
    LeftArm: [['z', -A + 35], ['x', -35], ['y', 22 * sin(u)]], RightArm: [['z', A - 35], ['x', -35], ['y', 22 * sin(u)]],
    LeftForeArm: [['x', -45]], RightForeArm: [['x', -45]],
    LeftHand: [['z', 20 * sin(u)]], RightHand: [['z', 20 * sin(u)]],
    LeftUpLeg: [['x', -45 + 18 * sin(u)], ['z', 12]], RightUpLeg: [['x', -45 - 18 * sin(u)], ['z', -12]],
    LeftLeg: [['x', 70 + 20 * cos(u)]], RightLeg: [['x', 70 - 20 * cos(u)]],
    LeftFoot: [['x', 20]], RightFoot: [['x', 20]],
    Head: [['x', -6]],
  })), 1.6));

  // under water, breaststroke: glide with the arms forward, pull out and back to the chest while the knees come
  // up, arms forward again with the frog kick, glide
  const glide: Pose = {
    Hips: [...flat], neck: [['x', -10]], Head: [['x', -10]],
    LeftArm: [['z', -A + 4], ['x', -178]], RightArm: [['z', A - 4], ['x', -178]],
    LeftFoot: [['x', 70]], RightFoot: [['x', 70]],
  };
  const pull: Pose = {
    Hips: [...flat], neck: [['x', -22]], Head: [['x', -18]],
    LeftArm: [['z', -A + 60], ['x', -100]], RightArm: [['z', A - 60], ['x', -100]],
    LeftForeArm: [['x', -80]], RightForeArm: [['x', -80]],
    LeftUpLeg: [['x', -35], ['z', 28]], RightUpLeg: [['x', -35], ['z', -28]],
    LeftLeg: [['x', 105]], RightLeg: [['x', 105]], LeftFoot: [['x', -20]], RightFoot: [['x', -20]],
  };
  const reach: Pose = {
    Hips: [...flat], neck: [['x', -14]], Head: [['x', -12]],
    LeftArm: [['z', -A + 10], ['x', -150]], RightArm: [['z', A - 10], ['x', -150]],
    LeftForeArm: [['x', -40]], RightForeArm: [['x', -40]],
    LeftUpLeg: [['x', -10], ['z', 30]], RightUpLeg: [['x', -10], ['z', -30]],
    LeftLeg: [['x', 40]], RightLeg: [['x', 40]], LeftFoot: [['x', 10]], RightFoot: [['x', 10]],
  };
  clips.push(buildClip(rest, 'dive', [
    { t: 0, pose: glide }, { t: 0.45, pose: glide }, { t: 0.85, pose: pull }, { t: 1.15, pose: reach }, { t: 1.4, pose: glide }, { t: 1.8, pose: glide },
  ], 1.8));
  return clips;
}

/** clips a character can play, by name (characters.ts): idle, walk, run and the ones above */
export interface Moves { clips: Record<string, THREE.AnimationClip>; walkSpeed: number; runSpeed: number }
/** lift of the body when it lies flat in the water (m), so the back is at the surface */
export const SWIM_LIFT = 0.38;
const ONCE = new Set(['land']);

/**
 * Blends a character's clips from what it is doing: idle / walk / run by speed on the ground, rise or fall in
 * the air (by vertical speed), a short crouch on landing, front crawl or treading water at the surface, the
 * breaststroke under water. Also gives the lift of the body in the water and its tilt when diving (pitch, radians,
 * positive = head down). The same for our character and for the other players.
 */
export class Animator {
  lift = 0;
  pitch = 0;
  private acts = new Map<string, THREE.AnimationAction>();
  private w = new Map<string, number>();
  private landT = 0;
  private prev: Mode = Mode.Ground;
  private fallV = 0;

  constructor(readonly mixer: THREE.AnimationMixer, private moves: Moves) {
    for (const [name, clip] of Object.entries(moves.clips)) {
      const a = mixer.clipAction(clip);
      if (ONCE.has(name)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      a.play(); a.setEffectiveWeight(name === 'idle' ? 1 : 0);
      this.acts.set(name, a); this.w.set(name, name === 'idle' ? 1 : 0);
    }
  }

  update(dt: number, speed: number, mode: Mode, vy: number) {
    const m = this.moves, target: Record<string, number> = {};
    if (mode === Mode.Air) this.fallV = Math.min(this.fallV, vy);
    if (mode === Mode.Ground && this.prev === Mode.Air && this.fallV < -3) {
      this.landT = 0.4; this.acts.get('land')?.reset().play();
    }
    if (mode !== Mode.Air) this.fallV = 0;
    this.prev = mode;
    this.landT = Math.max(0, this.landT - dt);
    let lift = 0, pitch = 0;
    if (mode === Mode.Ground) {
      const wRun = THREE.MathUtils.smoothstep(speed, m.walkSpeed * 1.3, m.runSpeed * 0.9);
      const wMove = THREE.MathUtils.smoothstep(speed, 0.15, Math.min(0.9, m.walkSpeed * 0.6));
      const land = this.landT > 0 ? Math.min(1, this.landT / 0.15) : 0;
      target.idle = (1 - wMove) * (1 - land); target.walk = wMove * (1 - wRun) * (1 - land); target.run = wMove * wRun * (1 - land);
      target.land = land;
    } else if (mode === Mode.Air) {
      const rise = THREE.MathUtils.smoothstep(vy, -3, 0.5);
      target.rise = rise; target.fall = 1 - rise;
    } else if (mode === Mode.Swim) {
      const crawl = THREE.MathUtils.smoothstep(speed, 0.25, 0.9);
      target.swim = crawl; target.tread = 1 - crawl;
      lift = crawl * SWIM_LIFT;
    } else {
      target.dive = 1;
      lift = SWIM_LIFT;
      pitch = THREE.MathUtils.clamp(-Math.atan2(vy, Math.max(speed, 0.6)), -1.1, 1.1);
    }
    // clips missing on this model: their weight goes to idle
    let missing = 0;
    for (const [k, v] of Object.entries(target)) if (!this.acts.has(k)) missing += v;
    target.idle = (target.idle ?? 0) + missing;
    const k = Math.min(1, dt * 9);
    for (const [name, a] of this.acts) {
      const cur = this.w.get(name)! + ((target[name] ?? 0) - this.w.get(name)!) * (name === 'land' ? 1 : k);
      this.w.set(name, cur);
      a.setEffectiveWeight(cur);
    }
    const ts = (name: string, v: number) => { const a = this.acts.get(name); if (a) a.timeScale = v; };
    ts('walk', THREE.MathUtils.clamp(speed / m.walkSpeed, 0.6, 2.2));
    ts('run', THREE.MathUtils.clamp(speed / m.runSpeed, 0.7, 1.6));
    ts('swim', THREE.MathUtils.clamp(speed / 1.4, 0.6, 1.6));
    ts('dive', THREE.MathUtils.clamp(speed / 1.4, 0.35, 1.5));
    this.lift += (lift - this.lift) * k;
    this.pitch += (pitch - this.pitch) * Math.min(1, dt * 4);
    this.mixer.update(dt);
  }
}
