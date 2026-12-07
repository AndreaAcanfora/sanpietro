import * as THREE from 'three';
import type { Holding } from './hold';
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

export interface Rest { local: THREE.Quaternion; world: THREE.Quaternion; pos: THREE.Vector3; toLocal: THREE.Matrix4 }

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

  // shot dead: jolted back, the knees give way, down on the knees and then face down on the ground, the head
  // turned to one side, the arms thrown forward
  const jolt: Pose = {
    ...arms(-35, -30, 30, 25), LeftForeArm: [['x', -30]], RightForeArm: [['x', -35]],
    Spine02: [['x', -10]], Spine01: [['x', -6]], Head: [['x', -18]],
  };
  const knees: Pose = {
    ...arms(-25, -35, 18), LeftForeArm: [['x', -40]], RightForeArm: [['x', -30]],
    LeftUpLeg: [['x', -75]], RightUpLeg: [['x', -62]], LeftLeg: [['x', 115]], RightLeg: [['x', 105]],
    LeftFoot: [['x', 30]], RightFoot: [['x', 30]], Spine02: [['x', 28]], Spine01: [['x', 10]], Head: [['x', 15]],
  };
  const tip: Pose = {
    Hips: [['x', 55]], ...arms(-120, -110, 25), LeftForeArm: [['x', -30]], RightForeArm: [['x', -25]],
    LeftUpLeg: [['x', -45]], RightUpLeg: [['x', -35]], LeftLeg: [['x', 80]], RightLeg: [['x', 70]],
    LeftFoot: [['x', 40]], RightFoot: [['x', 40]], Spine02: [['x', 15]], Head: [['x', -20]],
  };
  const down: Pose = {
    Hips: [['x', 88]], ...arms(-165, -150, 35, 30), LeftForeArm: [['x', -20]], RightForeArm: [['x', -45]],
    LeftUpLeg: [['x', 4], ['z', 6]], RightUpLeg: [['x', -12], ['z', -8]], LeftLeg: [['x', 10]], RightLeg: [['x', 30]],
    LeftFoot: [['x', 60]], RightFoot: [['x', 55]], Spine02: [['x', -4]], neck: [['x', -20]], Head: [['x', -35], ['y', 70]],
  };
  clips.push(buildClip(rest, 'die', [
    { t: 0, pose: {} }, { t: 0.12, pose: jolt, hips: [0, 0, -0.05] }, { t: 0.45, pose: knees, hips: [0, -0.42, 0.05] },
    { t: 0.75, pose: tip, hips: [0, -0.62, 0.25] }, { t: 1.0, pose: down, hips: [0, -0.84, 0.3] }, { t: 1.4, pose: down, hips: [0, -0.84, 0.3] },
  ], 1.4));
  return clips;
}

// ------------------------------------------------------------------------------------------------ the pistol
/**
 * Upper-body poses with the pistol, about the axes of the character at rest like the clips above:
 * - aim: two hands, both arms forward and in to the middle (isosceles stance), the gun at eye height;
 * - ready: the gun low in the right hand, pointing ahead and a little down, the left arm free;
 * - reload: magazine out (the gun turned in, pulled to the chest), the left hand to the belt for a new one, the
 *   magazine in, the slide racked; four keys over the reload time.
 * A is how far the rig's arms hang from the body at rest (armAngle).
 */
export function gunPoses(A: number): { aim: Pose; ready: Pose; reload: [number, Pose][] } {
  const aim: Pose = {
    RightShoulder: [['y', 6]], RightArm: [['z', A], ['x', -86], ['y', 16]], RightForeArm: [['x', -6]], RightHand: [['x', 2]],
    LeftShoulder: [['y', -4]], LeftArm: [['z', -A], ['x', -80], ['y', -16]], LeftForeArm: [['x', -10], ['y', -4]], LeftHand: [['y', -10], ['z', -25]],
    Spine01: [['y', 8]], neck: [['y', -4]], Head: [['x', 4], ['y', -4]],
  };
  const ready: Pose = {
    RightArm: [['z', A - 8], ['x', -24], ['y', 24]], RightForeArm: [['x', -62]], RightHand: [['x', 10]],
  };
  const inR: Pose = { RightArm: [['z', A - 6], ['x', -32], ['y', 30]], RightForeArm: [['x', -58], ['y', 8]], RightHand: [['z', 38], ['x', 18]] };
  const reload: [number, Pose][] = [
    [0.16, { ...inR, LeftArm: [['z', -A + 6], ['x', -32], ['y', -26]], LeftForeArm: [['x', -72]] }],
    [0.42, { ...inR, LeftArm: [['z', -A + 14], ['x', 10]], LeftForeArm: [['x', -38]], LeftHand: [['x', 12]] }],
    [0.66, { ...inR, LeftArm: [['z', -A], ['x', -40], ['y', -30]], LeftForeArm: [['x', -88], ['y', -10]] }],
    [0.84, { ...inR, RightHand: [['z', 12]], LeftArm: [['z', -A], ['x', -56], ['y', -26]], LeftForeArm: [['x', -98], ['y', -14]] }],
  ];
  return { aim, ready, reload };
}

/** the bones the pistol poses move */
const UPPER: Bone[] = ['Spine01', 'neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand'];

/** local quaternions of a pose (bones it does not name: none) */
export function poseQuats(rest: Map<string, Rest>, pose: Pose, bones: readonly string[] = UPPER): Map<string, THREE.Quaternion> {
  const out = new Map<string, THREE.Quaternion>();
  for (const b of bones) { const r = rest.get(b); if (r && pose[b as Bone]) out.set(b, boneQuat(r, pose[b as Bone])); }
  return out;
}

/**
 * Where the pistol sits in the right hand (its matrix in the hand bone's frame): in the aim pose its barrel points
 * straight ahead and level, its grip in the palm (8 cm on from the wrist). The gun model has its origin in the
 * middle of the grip, +z along the barrel, +y up.
 */
export function gripMatrix(model: THREE.Object3D, rest: Map<string, Rest>): THREE.Matrix4 {
  const A = armAngle(model);
  const q = poseQuats(rest, gunPoses(A).aim, BONES);
  const saved = new Map<THREE.Object3D, THREE.Quaternion>();
  for (const name of BONES) {
    const b = model.getObjectByName(name);
    if (!b) continue;
    saved.set(b, b.quaternion.clone());
    b.quaternion.copy(q.get(name) ?? rest.get(name)!.local);
  }
  model.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const hand = new THREE.Matrix4().multiplyMatrices(inv, model.getObjectByName('RightHand')!.matrixWorld);
  const fore = new THREE.Matrix4().multiplyMatrices(inv, model.getObjectByName('RightForeArm')!.matrixWorld);
  const ph = new THREE.Vector3().setFromMatrixPosition(hand), pf = new THREE.Vector3().setFromMatrixPosition(fore);
  const palm = ph.clone().addScaledVector(ph.clone().sub(pf).normalize(), 0.08).add(new THREE.Vector3(0, -0.015, 0));
  for (const [b, qq] of saved) b.quaternion.copy(qq);
  model.updateMatrixWorld(true);
  return new THREE.Matrix4().copy(hand).invert().multiply(new THREE.Matrix4().makeTranslation(palm.x, palm.y, palm.z));
}

/** what the shooting layer of the Animator is told every frame */
export interface Combat {
  /** a gun in the hand (not swimming, flying or carrying) */
  gun: boolean;
  /** 0 the gun low (ready), 1 aimed */
  aim: number;
  /** up/down of the aim (radians, + up) */
  pitch: number;
  dead: boolean;
  /** legs turned this much from where the body faces (walking sideways while aiming), radians */
  legYaw: number;
  /** walking backwards (the walk cycle played in reverse) */
  back: boolean;
}

/**
 * Turned to face where it aims while walking towards dir (both yaws, radians, as the player's): the legs turn
 * towards the way it walks (at most 75 degrees each side), walking backwards past 105 degrees; the upper body keeps
 * facing the aim.
 */
export function legTurn(faceYaw: number, walkYaw: number): { legYaw: number; back: boolean } {
  const d = Math.atan2(Math.sin(walkYaw - faceYaw), Math.cos(walkYaw - faceYaw));
  const lim = (75 * Math.PI) / 180;
  if (Math.abs(d) <= (105 * Math.PI) / 180) return { legYaw: THREE.MathUtils.clamp(d, -lim, lim), back: false };
  const b = Math.atan2(Math.sin(d - Math.PI), Math.cos(d - Math.PI));
  return { legYaw: THREE.MathUtils.clamp(b, -lim, lim), back: true };
}

/** clips a character can play, by name (characters.ts): idle, walk, run and the ones above */
export interface Moves {
  clips: Record<string, THREE.AnimationClip>; walkSpeed: number; runSpeed: number; rest?: Map<string, Rest>;
  /** the hands holding the pistol: finger poses, the wrist, the left hand on the right one (hold.ts) */
  hold?: Holding;
}
/** lift of the body when it lies flat in the water (m), so the back is at the surface */
export const SWIM_LIFT = 0.38;
const ONCE = new Set(['land', 'die']);

/**
 * Blends a character's clips from what it is doing: idle / walk / run by speed on the ground, rise or fall in
 * the air (by vertical speed), a short crouch on landing, front crawl or treading water at the surface, the
 * breaststroke under water, the fall when shot dead. Also gives the lift of the body in the water and its tilt when
 * diving (pitch, radians, positive = head down). The same for our character and for the other players.
 *
 * Over the clips, a layer for the pistol (`combat`): the arms take the ready or the aim pose while the legs go on
 * walking, the upper body bends up and down with the aim, the legs turn to walk sideways (backwards past 105
 * degrees) while the body keeps facing the aim; the shots kick the arms up (recoil), a hit jolts the body back, the
 * reload goes through its keys.
 */
export class Animator {
  lift = 0;
  pitch = 0;
  combat: Combat = { gun: false, aim: 0, pitch: 0, dead: false, legYaw: 0, back: false };
  private acts = new Map<string, THREE.AnimationAction>();
  private w = new Map<string, number>();
  private landT = 0;
  private prev: Mode = Mode.Ground;
  private fallV = 0;
  private wasDead = false;
  // the pistol layer
  private bones = new Map<string, THREE.Object3D>();
  private qAim?: Map<string, THREE.Quaternion>;
  private qReady?: Map<string, THREE.Quaternion>;
  private qReload: [number, Map<string, THREE.Quaternion>][] = [];
  private wAim = 0;
  private wReady = 0;
  private kick = 0;
  private flinch = 0;
  private reloadT = -1;
  private reloadDur = 1;
  private legYaw = 0;
  /** what the clips set on each bone, and what the layer wrote over it: the mixer writes a bone only when its value
   * changes, so a still pose (idle) would keep the layer's last frame and the layer would add up on itself */
  private clean = new Map<THREE.Object3D, THREE.Quaternion>();
  private written = new Map<THREE.Object3D, THREE.Quaternion>();
  /** finger bones of each hand, in the order of the Holding's poses */
  private fingersR: (THREE.Object3D | undefined)[] = [];
  private fingersL: (THREE.Object3D | undefined)[] = [];
  private wRel = 0;

  constructor(readonly mixer: THREE.AnimationMixer, private moves: Moves) {
    for (const [name, clip] of Object.entries(moves.clips)) {
      const a = mixer.clipAction(clip);
      if (ONCE.has(name)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      a.play(); a.setEffectiveWeight(name === 'idle' ? 1 : 0);
      this.acts.set(name, a); this.w.set(name, name === 'idle' ? 1 : 0);
    }
    const root = mixer.getRoot() as THREE.Object3D;
    for (const b of BONES) { const o = root.getObjectByName?.(b); if (o) this.bones.set(b, o); }
    const h = moves.hold;
    if (h?.right) this.fingersR = h.right.relaxed.map(([n]) => root.getObjectByName?.(n));
    if (h?.left) this.fingersL = h.left.relaxed.map(([n]) => root.getObjectByName?.(n));
    if (moves.rest && this.bones.size === BONES.length) {
      const poses = gunPoses(armAngleFromRest(moves.rest));
      this.qAim = poseQuats(moves.rest, poses.aim);
      this.qReady = poseQuats(moves.rest, poses.ready);
      this.qReload = poses.reload.map(([t, p]) => [t, poseQuats(moves.rest!, p)]);
    }
  }

  /** a shot: the arms kick up */
  fire() { this.kick = Math.min(1.5, this.kick + 1); }
  /** hit by a shot: the body jolts back */
  hit() { this.flinch = 1; }
  /** change the magazine, over dur seconds */
  reload(dur: number) { this.reloadT = 0; this.reloadDur = dur; }
  get reloading() { return this.reloadT >= 0; }

  update(dt: number, speed: number, mode: Mode, vy: number) {
    const m = this.moves, target: Record<string, number> = {}, c = this.combat;
    if (mode === Mode.Air) this.fallV = Math.min(this.fallV, vy);
    if (mode === Mode.Ground && this.prev === Mode.Air && this.fallV < -3) {
      this.landT = 0.4; this.acts.get('land')?.reset().play();
    }
    if (mode !== Mode.Air) this.fallV = 0;
    this.prev = mode;
    this.landT = Math.max(0, this.landT - dt);
    if (c.dead && !this.wasDead) { this.acts.get('die')?.reset().play(); this.reloadT = -1; }
    this.wasDead = c.dead;
    let lift = 0, pitch = 0;
    if (c.dead) {
      target.die = 1;
    } else if (mode === Mode.Ground) {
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
      const cur = this.w.get(name)! + ((target[name] ?? 0) - this.w.get(name)!) * (name === 'land' || name === 'die' ? 1 : k);
      this.w.set(name, cur);
      a.setEffectiveWeight(cur);
    }
    const ts = (name: string, v: number) => { const a = this.acts.get(name); if (a) a.timeScale = v; };
    ts('walk', THREE.MathUtils.clamp(speed / m.walkSpeed, 0.6, 2.2) * (c.back && !c.dead ? -1 : 1));
    ts('run', THREE.MathUtils.clamp(speed / m.runSpeed, 0.7, 1.6));
    ts('swim', THREE.MathUtils.clamp(speed / 1.4, 0.6, 1.6));
    ts('dive', THREE.MathUtils.clamp(speed / 1.4, 0.35, 1.5));
    this.lift += (lift - this.lift) * k;
    this.pitch += (pitch - this.pitch) * Math.min(1, dt * 4);
    this.mixer.update(dt);
    this.layer(dt, mode);
  }

  /** the pistol layer, over what the clips just set */
  private layer(dt: number, mode: Mode) {
    this.kick *= Math.exp(-dt * 13);
    this.flinch *= Math.exp(-dt * 7);
    if (this.reloadT >= 0) { this.reloadT += dt; if (this.reloadT >= this.reloadDur) this.reloadT = -1; }
    if (!this.qAim || !this.qReady) return;
    for (const b of this.bones.values()) {
      const w = this.written.get(b), c0 = this.clean.get(b);
      if (w && c0 && b.quaternion.equals(w)) b.quaternion.copy(c0);    // the mixer left it: start again from the clip
      else if (c0) c0.copy(b.quaternion); else this.clean.set(b, b.quaternion.clone());
    }
    this.apply(dt, mode);
    this.fingers();
    for (const b of this.bones.values()) { const w = this.written.get(b); if (w) w.copy(b.quaternion); else this.written.set(b, b.quaternion.clone()); }
  }

  private apply(dt: number, mode: Mode) {
    const c = this.combat;
    const armed = c.gun && !c.dead && (mode === Mode.Ground || mode === Mode.Air);
    const k = Math.min(1, dt * 14);
    this.wAim += ((armed ? c.aim : 0) - this.wAim) * k;
    this.wReady += ((armed ? 1 - c.aim : 0) - this.wReady) * k;
    this.legYaw += ((armed ? c.legYaw : 0) - this.legYaw) * Math.min(1, dt * 8);
    let wRel = 0, qRel: Map<string, THREE.Quaternion> | undefined;
    if (!this.qAim || !this.qReady) return;
    if (armed && this.reloadT >= 0) {
      const u = this.reloadT / this.reloadDur;
      wRel = THREE.MathUtils.smoothstep(u, 0, 0.14) * (1 - THREE.MathUtils.smoothstep(u, 0.88, 1));
      qRel = this.reloadPose(u);
    }
    this.wRel = wRel;
    if (this.wAim < 1e-3 && this.wReady < 1e-3 && Math.abs(this.legYaw) < 1e-3 && this.kick < 1e-3 && this.flinch < 1e-3) return;
    for (const [name, b] of this.bones) {
      const qr = this.qReady.get(name), qa = this.qAim.get(name), ql = qRel?.get(name);
      if (qr && this.wReady > 1e-3) b.quaternion.slerp(qr, this.wReady);
      if (qa && this.wAim > 1e-3) b.quaternion.slerp(qa, this.wAim);
      if (ql && wRel > 1e-3) b.quaternion.slerp(ql, wRel);
    }
    // the hand's turn for the fingers' grip: the pistol keeps pointing where the poses aim it
    const hold = this.moves.hold, wGun = Math.min(1, this.wAim + this.wReady);
    const rh = this.bones.get('RightHand');
    if (hold && rh && wGun > 1e-3) rh.quaternion.multiply(new THREE.Quaternion().slerp(hold.wrist, wGun));
    const root = this.mixer.getRoot() as THREE.Object3D;
    root.updateMatrixWorld(true);
    const up = new THREE.Vector3(0, 1, 0);
    const left = new THREE.Vector3(1, 0, 0).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
    const turn = (name: string, axis: THREE.Vector3, a: number) => { const b = this.bones.get(name); if (b && Math.abs(a) > 1e-5) rotateWorld(b, axis, a); };
    // legs towards the way it walks, the upper body back towards the aim
    turn('Hips', up, this.legYaw);
    turn('Spine02', up, -this.legYaw);
    // the aim up and down: the spine bends (the arms, the head and the gun with it)
    const p = THREE.MathUtils.clamp(c.pitch, -1.2, 1.2) * this.wAim;
    turn('Spine02', left, -p * 0.25); turn('Spine01', left, -p * 0.35); turn('Spine', left, -p * 0.4);
    // recoil: the arms and the head kick up, the body a little back
    const kk = this.kick * (this.wAim + this.wReady * 0.6);
    turn('Spine', left, -kk * 0.05); turn('RightArm', left, -kk * 0.2); turn('RightForeArm', left, -kk * 0.12); turn('RightHand', left, -kk * 0.16);
    turn('LeftArm', left, -kk * 0.12 * this.wAim); turn('Head', left, -kk * 0.06);
    // hit: jolted back
    turn('Spine01', left, -this.flinch * 0.3); turn('Head', left, -this.flinch * 0.35);
    // aiming, the left hand holds the right one, wherever the right one went (bends, recoil)
    const wSup = this.wAim * (1 - wRel);
    if (hold?.support && wSup > 1e-3 && rh) {
      root.updateMatrixWorld(true);
      const target = rh.matrixWorld.clone().multiply(hold.support);
      reach(this.bones.get('LeftArm')!, this.bones.get('LeftForeArm')!, this.bones.get('LeftHand')!, target, wSup);
    }
  }

  /** the fingers: relaxed; holding the pistol (the index along the frame, or on the trigger when aiming, squeezing it
   * at a shot); the left hand around the right one when aiming, or taking a magazine from the belt while reloading */
  private fingers() {
    const h = this.moves.hold;
    if (!h) return;
    const wGun = Math.min(1, this.wAim + this.wReady), wAimed = this.wAim * (1 - this.wRel);
    const set = (bones: (THREE.Object3D | undefined)[], layers: [[string, THREE.Quaternion][], number][]) => {
      bones.forEach((b, i) => {
        if (!b) return;
        b.quaternion.copy(layers[0][0][i][1]);
        for (let k = 1; k < layers.length; k++) if (layers[k][1] > 1e-3) b.quaternion.slerp(layers[k][0][i][1], Math.min(1, layers[k][1]));
      });
    };
    if (h.right) set(this.fingersR, [[h.right.relaxed, 1], [h.right.straight, wGun], [h.right.trigger, wAimed], [h.right.squeeze, Math.min(1, this.kick * 1.5) * wAimed]]);
    if (h.left) {
      const u = this.reloadT >= 0 ? this.reloadT / this.reloadDur : 0;
      const grab = this.wRel * THREE.MathUtils.smoothstep(u, 0.3, 0.42) * (1 - THREE.MathUtils.smoothstep(u, 0.7, 0.8));
      set(this.fingersL, [[h.left.relaxed, 1], [h.left.support, wAimed], [h.left.grab, grab]]);
    }
  }

  /** the reload pose at u (0..1 of the reload time), between its keys */
  private reloadPose(u: number): Map<string, THREE.Quaternion> {
    const ks = this.qReload;
    if (u <= ks[0][0]) return ks[0][1];
    for (let i = 0; i < ks.length - 1; i++) {
      const [t0, a] = ks[i], [t1, b] = ks[i + 1];
      if (u > t1) continue;
      const f = THREE.MathUtils.smoothstep(u, t0, t1), out = new Map<string, THREE.Quaternion>();
      for (const [n, qa] of a) { const qb = b.get(n); out.set(n, qb ? qa.clone().slerp(qb, f) : qa); }
      for (const [n, qb] of b) if (!out.has(n)) out.set(n, qb);
      return out;
    }
    return ks[ks.length - 1][1];
  }
}

/**
 * Two-bone reach: bend the elbow and turn the upper arm so the hand gets to the target's place (the elbow stays on
 * the side it bends to now), and turn the hand to the target's; w of the way from where they are.
 */
function reach(arm: THREE.Object3D, fore: THREE.Object3D, hand: THREE.Object3D, target: THREE.Matrix4, w: number) {
  const P = new THREE.Vector3(), qT = new THREE.Quaternion(), sc = new THREE.Vector3();
  target.decompose(P, qT, sc);
  const S = arm.getWorldPosition(new THREE.Vector3()), E = fore.getWorldPosition(new THREE.Vector3());
  const W = hand.getWorldPosition(new THREE.Vector3());
  const goal = W.clone().lerp(P, w);
  const l1 = S.distanceTo(E), l2 = E.distanceTo(W);
  const d = THREE.MathUtils.clamp(S.distanceTo(goal), Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4);
  const u = W.clone().sub(E), v = S.clone().sub(E);
  const axis = u.clone().cross(v);
  if (axis.lengthSq() > 1e-12) {
    const want = Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
    rotateWorld(fore, axis.normalize(), u.angleTo(v) - want);
    fore.updateMatrixWorld(true);
  }
  const W2 = hand.getWorldPosition(new THREE.Vector3()).sub(S), G = goal.clone().sub(S);
  const ax2 = W2.clone().cross(G);
  if (ax2.lengthSq() > 1e-12) { rotateWorld(arm, ax2.normalize(), W2.angleTo(G)); arm.updateMatrixWorld(true); }
  const qh = hand.getWorldQuaternion(new THREE.Quaternion()).slerp(qT, w);
  const qp = hand.parent!.getWorldQuaternion(new THREE.Quaternion());
  hand.quaternion.copy(qp.invert().multiply(qh));
  hand.updateMatrixWorld(true);
}

/** turn a bone about an axis of the world (as the bones above it are now) */
function rotateWorld(b: THREE.Object3D, axis: THREE.Vector3, angle: number) {
  const qp = b.parent ? b.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
  const r = new THREE.Quaternion().setFromAxisAngle(axis, angle);
  b.quaternion.premultiply(qp.clone().invert().multiply(r).multiply(qp)).normalize();
}

/** armAngle from a rest pose: how far the left arm hangs out from the body (degrees) */
function armAngleFromRest(rest: Map<string, Rest>): number {
  const a = rest.get('LeftArm'), f = rest.get('LeftForeArm');
  if (!a || !f) return 45;
  // the forearm's position in the model at rest: its local position through the arm's frame
  const armM = new THREE.Matrix4().copy(a.toLocal).invert().multiply(new THREE.Matrix4().compose(a.pos, a.local, new THREE.Vector3(1, 1, 1)));
  const pa = new THREE.Vector3().setFromMatrixPosition(armM);
  const pf = f.pos.clone().applyMatrix4(armM);
  const d = pf.sub(pa).normalize();
  return Math.acos(THREE.MathUtils.clamp(-d.y, -1, 1)) / DEG;
}
