import * as THREE from 'three';
import type { Holding } from './hold';
import type { HandRig } from './fingers';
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
  // run over (runover.ts): scrubbed by the fall, not played — 0 standing, 1 flat. The bumper takes
  // the legs, the body folds over it with the arms thrown up, then it sprawls on its back, one knee
  // bent, head turned aside. Getting up is the same clip rewound.
  const fold: Pose = {
    Hips: [['x', -38]], ...arms(-150, -130, 30, 40), LeftForeArm: [['x', -35]], RightForeArm: [['x', -20]],
    LeftUpLeg: [['x', 30]], RightUpLeg: [['x', 18]], LeftLeg: [['x', 45]], RightLeg: [['x', 60]],
    LeftFoot: [['x', 30]], RightFoot: [['x', 25]], Spine02: [['x', -16]], Spine01: [['x', -8]], Head: [['x', -22]],
  };
  const sprawl: Pose = {
    Hips: [['x', -86]], ...arms(-95, -55, 55, 70), LeftForeArm: [['x', -30]], RightForeArm: [['x', -65]],
    LeftUpLeg: [['x', -18], ['z', 10]], RightUpLeg: [['x', -48], ['z', -14]], LeftLeg: [['x', 14]], RightLeg: [['x', 72]],
    LeftFoot: [['x', 45]], RightFoot: [['x', 20]], Spine02: [['x', 5]], neck: [['x', 14]], Head: [['x', 10], ['y', -55]],
  };
  clips.push(buildClip(rest, 'knock', [
    { t: 0, pose: {} }, { t: 0.18, pose: jolt, hips: [0, 0.02, -0.08] },
    { t: 0.45, pose: fold, hips: [0, -0.18, 0.12] }, { t: 0.75, pose: sprawl, hips: [0, -0.72, 0.28] },
    { t: 1.0, pose: sprawl, hips: [0, -0.84, 0.3] },
  ], 1.0));
  // emotes (the Animator's setEmote): the left arm does the talking, so the right one is free of the pistol layer
  // wave: the left arm up beside the head, the forearm and hand swinging, then back to rest
  const waveUp = (swing: number): Pose => ({
    ...arms(0, 0), Head: [['z', 6], ['y', 8]],
    LeftArm: [['z', -A + 158], ['x', -8]], LeftForeArm: [['x', -14], ['z', swing]], LeftHand: [['z', -swing * 0.8]],
  });
  clips.push(buildClip(rest, 'emote_wave', [
    { t: 0, pose: {} }, { t: 0.3, pose: waveUp(0) }, { t: 0.55, pose: waveUp(28) }, { t: 0.8, pose: waveUp(-28) },
    { t: 1.05, pose: waveUp(28) }, { t: 1.3, pose: waveUp(-28) }, { t: 1.55, pose: waveUp(18) },
    { t: 1.75, pose: waveUp(0) }, { t: 2.0, pose: {} },
  ], 2.0));
  // point: the left arm straight ahead at shoulder height (the Animator bends the spine by emotePitch), held, then down
  const pointing = (lift: number): Pose => ({
    ...arms(-88 + lift, 0, 6), LeftForeArm: [['x', -4]], LeftHand: [['x', -6]],
    Spine01: [['y', -7]], Spine02: [['y', -4]], Head: [['y', 11]],
  });
  clips.push(buildClip(rest, 'emote_point', [
    { t: 0, pose: {} }, { t: 0.35, pose: pointing(0) }, { t: 0.9, pose: pointing(-3) },
    { t: 1.45, pose: pointing(0) }, { t: 1.9, pose: {} },
  ], 1.9));
  // sit: down onto a bench (the car seat's legs, the hands resting on the thighs), held until the emote ends;
  // the hips drop by a bench's height, so the feet stay on the ground in front of it
  const bench: Pose = {
    ...sitPose(A), Spine02: [['x', 2]], neck: [['x', -2]], Head: [['x', -2]],
    LeftArm: [['z', -A + 10], ['x', -28]], RightArm: [['z', A - 10], ['x', -28]],
    LeftForeArm: [['x', -38]], RightForeArm: [['x', -38]], LeftHand: [['x', 12]], RightHand: [['x', 12]],
  };
  clips.push(buildClip(rest, 'emote_sit', [
    { t: 0, pose: {} }, { t: 0.8, pose: bench, hips: [0, -0.42, 0] },
  ], 0.8));
  // sit on the ground: legs crossed, the hands planted behind for support, held
  const groundSit: Pose = {
    Hips: [['x', -8]], Spine01: [['x', 5]], Spine02: [['x', 4]], neck: [['x', -3]], Head: [['x', -3]],
    LeftUpLeg: [['z', 60], ['x', -60]], RightUpLeg: [['z', -60], ['x', -60]],
    LeftLeg: [['z', -40], ['x', 140], ['y', 40]], RightLeg: [['z', 40], ['x', 140], ['y', -40]],
    LeftFoot: [['x', 24], ['z', -18]], RightFoot: [['x', 24], ['z', 18]],
    ...arms(20, 20, 20), LeftForeArm: [['x', -12]], RightForeArm: [['x', -12]],
    LeftHand: [['x', 28]], RightHand: [['x', 28]],
  };
  clips.push(buildClip(rest, 'emote_sit_ground', [
    { t: 0, pose: {} }, { t: 0.8, pose: groundSit, hips: [0, -0.72, -0.04] },
  ], 0.8));
  // dance: the hips sway and bounce, the arms and knees alternate, the trunk and head counter the hips
  clips.push(buildClip(rest, 'emote_dance', cycle(2.4, 12, (u) => ({
    Hips: [['y', 11 * sin(u)], ['z', 6 * sin(u)]],
    Spine01: [['y', -8 * sin(u)]], Spine02: [['y', -12 * sin(u)], ['z', -6 * sin(u)], ['x', 5 + 3 * cos(2 * u)]],
    neck: [['y', 6 * sin(u)]], Head: [['y', 10 * sin(u)], ['z', -5 * sin(u)], ['x', -3 + 4 * cos(2 * u)]],
    ...arms(-95 + 55 * sin(u), -95 - 55 * sin(u), 38 + 14 * cos(u), 38 - 14 * cos(u)),
    LeftForeArm: [['x', -38 - 26 * cos(u)]], RightForeArm: [['x', -38 + 26 * cos(u)]],
    LeftHand: [['z', 16 * sin(u)]], RightHand: [['z', 16 * sin(u)]],
    LeftUpLeg: [['x', -20 + 15 * sin(u)], ['z', 7]], RightUpLeg: [['x', -20 - 15 * sin(u)], ['z', -7]],
    LeftLeg: [['x', 34 - 16 * sin(u)]], RightLeg: [['x', 34 + 16 * sin(u)]],
    LeftFoot: [['x', -8 + 10 * cos(u)]], RightFoot: [['x', -8 - 10 * cos(u)]],
  }), (u) => [0.07 * sin(u), -0.055 + 0.03 * cos(2 * u), 0]), 2.4));
  // pedal (Danilo's spin bike): seated, leaning to the handlebar, legs circling opposite each other
  clips.push(buildClip(rest, 'emote_pedal', cycle(1.1, 12, (u) => ({
    Spine02: [['x', 34]], Spine01: [['x', 16]], neck: [['x', -14]], Head: [['x', -10]],   // leaned to the handlebar, hands on the grips
    ...arms(-62, -62, 14), LeftForeArm: [['x', -24]], RightForeArm: [['x', -24]],
    LeftUpLeg: [['x', -72 + 26 * sin(u)]], RightUpLeg: [['x', -72 - 26 * sin(u)]],
    LeftLeg: [['x', 78 - 30 * sin(u, 0.18)]], RightLeg: [['x', 78 + 30 * sin(u, 0.18)]],
    LeftFoot: [['x', 12 * cos(u * Math.PI * 2)]], RightFoot: [['x', -12 * cos(u * Math.PI * 2)]],
  }), () => [0, -0.34, 0.02]), 1.1));
  // squat (Danilo's power rack): bar on the shoulders, down and up, knees tracking out
  clips.push(buildClip(rest, 'emote_squat', cycle(2.2, 12, (u) => {
    const d = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);   // 0 standing, 1 at the bottom
    return {
      Hips: [['x', 34 * d]], Spine02: [['x', 16 * d]], Spine01: [['x', 8 * d]],
      neck: [['x', -10 * d]], Head: [['x', -8 * d]],
      ...arms(-118, -118, 52), LeftForeArm: [['x', -58]], RightForeArm: [['x', -58]],
      LeftUpLeg: [['x', -86 * d], ['z', 10 * d]], RightUpLeg: [['x', -86 * d], ['z', -10 * d]],
      LeftLeg: [['x', 96 * d]], RightLeg: [['x', 96 * d]],
      LeftFoot: [['x', -12 * d]], RightFoot: [['x', -12 * d]],
    };
  }, (u) => [0, -0.46 * (0.5 - 0.5 * Math.cos(u * Math.PI * 2)), -0.1 * (0.5 - 0.5 * Math.cos(u * Math.PI * 2))]), 2.2));
  // unrack (Danilo's power rack): duck under the bar, hands up and back to grip it, dip, then stand
  // with it on the shoulders; held at the end until the squat clip takes over (interior.ts times it)
  const grip: Pose = {
    Hips: [['x', 26]], Spine02: [['x', 12]], Spine01: [['x', 6]], neck: [['x', -8]], Head: [['x', -6]],
    ...arms(-118, -118, 52), LeftForeArm: [['x', -58]], RightForeArm: [['x', -58]],
    LeftUpLeg: [['x', -62], ['z', 8]], RightUpLeg: [['x', -62], ['z', -8]],
    LeftLeg: [['x', 70]], RightLeg: [['x', 70]], LeftFoot: [['x', -8]], RightFoot: [['x', -8]],
  };
  const gripStand: Pose = {
    ...arms(-118, -118, 52), LeftForeArm: [['x', -58]], RightForeArm: [['x', -58]],
  };
  clips.push(buildClip(rest, 'emote_unrack', [
    { t: 0, pose: {} }, { t: 0.45, pose: grip, hips: [0, -0.3, -0.06] },
    { t: 0.9, pose: grip, hips: [0, -0.36, -0.08] }, { t: 1.8, pose: gripStand, hips: [0, 0, 0] },
  ], 1.8));
  // pull-ups (Danilo's wall bar opposite the rack): hang with straight arms overhead gripping the
  // bar, legs together slightly bent behind; the rep bends the elbows and lifts the chest to the
  // bar (interior.ts raises the whole body, chin over the bar), then lowers under control
  const hang: Pose = {
    ...arms(-172, -172, 10), LeftForeArm: [['x', -6]], RightForeArm: [['x', -6]],
    LeftHand: [['x', -18]], RightHand: [['x', -18]],
    Spine02: [['x', -4]], Spine01: [['x', -2]], neck: [['x', -6]], Head: [['x', -4]],
    LeftUpLeg: [['x', 6], ['z', 4]], RightUpLeg: [['x', 6], ['z', -4]],
    LeftLeg: [['x', 14]], RightLeg: [['x', 14]], LeftFoot: [['x', 28]], RightFoot: [['x', 28]],
  };
  clips.push(buildClip(rest, 'emote_hang', [
    { t: 0, pose: {} }, { t: 0.45, pose: hang },
  ], 0.45));
  clips.push(buildClip(rest, 'emote_pullup', cycle(1.8, 12, (u) => {
    const d = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);   // 0 hanging, 1 chin over the bar
    return {
      // elbows travel down and back towards the ribs (Danilo), not flaring out/forward:
      // the upper arms stay near the body's plane while the forearms fold up to the bar
      ...arms(-172 + 50 * d, -172 + 50 * d, 10 + 6 * d),
      LeftForeArm: [['x', -6 - 112 * d]], RightForeArm: [['x', -6 - 112 * d]],
      LeftHand: [['x', -18]], RightHand: [['x', -18]],
      Spine02: [['x', -4 - 8 * d]], Spine01: [['x', -2 - 4 * d]],
      neck: [['x', -6 + 10 * d]], Head: [['x', -4 + 8 * d]],
      LeftUpLeg: [['x', 6 - 16 * d], ['z', 4]], RightUpLeg: [['x', 6 - 16 * d], ['z', -4]],
      LeftLeg: [['x', 14 + 22 * d]], RightLeg: [['x', 14 + 22 * d]],
      LeftFoot: [['x', 28]], RightFoot: [['x', 28]],
    };
  }), 1.8));
  // flat bench press (Danilo, instead of the squat: the bench is already in the rack): back
  // flat on the bench, head at the bench's end and never beyond it (interior.ts places the
  // hips for that), feet planted on the floor past the foot end. The body is STATIC through
  // the repetition — only the arms move (Danilo): elbows descend downwards as the bar comes
  // to the chest, then the arms extend to press it up and away. interior.ts IKs the palms
  // onto the bar itself all the way, with the elbow pole pointing down.
  const lieLegs: Pose = {
    LeftUpLeg: [['x', 30], ['z', 14]], RightUpLeg: [['x', 30], ['z', -14]],
    LeftLeg: [['x', 50]], RightLeg: [['x', 50]],
    LeftFoot: [['x', -70]], RightFoot: [['x', -70]],
  };
  const lie = (armX: number, out: number, fore: number): Pose => ({
    // hips exactly flat (-90: back on the cushion, chest up), spine straight, head resting
    // back with a slight chin tuck — not arched up off the bench
    Hips: [['x', -90]], Spine02: [['x', -1]], Spine01: [['x', -1]],
    neck: [['x', 5]], Head: [['x', 4]],
    ...arms(armX, armX, out), LeftForeArm: [['x', fore]], RightForeArm: [['x', fore]],
    LeftHand: [['x', -14]], RightHand: [['x', -14]], ...lieLegs,
  });
  clips.push(buildClip(rest, 'emote_bench_hold', [
    { t: 0, pose: lie(-92, 30, -10) }, { t: 0.8, pose: lie(-92, 30, -10) },
  ], 0.8));
  clips.push(buildClip(rest, 'emote_bench', cycle(2.0, 12, (u) => {
    const d = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);   // 0 bar over chest, 1 bar on chest
    // upper arms swing from straight up (-92) to elbows-down (+40: in the supine frame that
    // points the elbows at the floor by the ribs), forearms fold so the hands stay on the bar
    // over the chest; pressing is the reverse, arm extension only
    return lie(-92 + 132 * d, 30 + 8 * d, -10 - 78 * d);
  }), 2.0));
  // hammer (#339): mending a broken car — right arm raised overhead then struck down
  // at the bodywork, trunk bending into the blow, left hand braced on the car; one
  // strike a cycle, the sound in main.ts lands with the down-swing
  clips.push(buildClip(rest, 'emote_hammer', cycle(0.9, 12, (u) => {
    const strike = Math.pow(Math.max(0, Math.sin(u * Math.PI * 2 - 0.6)), 1.5);   // 0 raised, 1 struck
    return {
      Spine01: [['x', 6 + 14 * strike]], Spine02: [['x', 8 + 16 * strike]],
      neck: [['x', -4 - 8 * strike]], Head: [['x', -2 - 6 * strike]],
      ...arms(-52, -128 + 78 * strike, 16, 10),
      LeftForeArm: [['x', -18]], RightForeArm: [['x', -72 + 58 * strike]],
      LeftHand: [['x', 10]], RightHand: [['x', -24 + 30 * strike]],
      LeftUpLeg: [['x', -6], ['z', 5]], RightUpLeg: [['x', 4], ['z', -5]],
      LeftLeg: [['x', 10]], RightLeg: [['x', 8]],
    };
  }, (u) => [0, -0.03 * Math.max(0, Math.sin(u * Math.PI * 2 - 0.6)), 0]), 0.9));
  clips.push(...carClips(rest, A), ...bikeClips(rest, A), ...supClips(rest, A));
  return clips;
}

// ------------------------------------------------------------------------------------------------ cars
/** the car clips and their lengths (s); the game sets their time (car/drive.ts), they do not play by themselves */
export const CAR_CLIPS = { car_smash: 1.1, car_open: 0.9, car_enter: 1.3, car_sit: 1, car_close: 0.7, car_hotwire: 2.4, car_slide: 1.5,
  car_smash_r: 1.1, car_open_r: 0.9, car_enter_r: 1.3, car_sit_r: 1, car_close_r: 0.7,
  // two-wheelers (car/steal.ts): off the stand, on, the key, riding; a scooter's and a motorcycle's
  bike_unstand: 1.3, scooter_mount: 1.3, scooter_key: 0.9, scooter_ride: 1, scooter_passenger: 1,
  moto_mount: 1.3, moto_key: 0.9, moto_ride: 1, moto_passenger: 1,
  // stand-up paddleboard at Spiaggia Guidi (sup.ts sets the time from the stroke phase;
  // seated paddling and lying on the deck, no paddling, are the same phase clock)
  sup_stand: 1, sup_sit: 1, sup_lie: 1 } as const;
export type CarClip = keyof typeof CAR_CLIPS;
/** the strike of the elbow on the window, s into car_smash */
export const SMASH_AT = 0.45;

/** sitting at the wheel: the pelvis tipped back in the seat, thighs a little up, shins down to the pedals, the arms
 * forward to the rim (the Animator's reach puts the hands on it) */
export function sitPose(A: number): Pose {
  return {
    Hips: [['x', -16]], Spine01: [['x', 6]], Spine02: [['x', 4]], neck: [['x', 4]], Head: [['x', 6]],
    LeftUpLeg: [['x', -76], ['z', 6]], RightUpLeg: [['x', -78], ['z', -4]], LeftLeg: [['x', 78]], RightLeg: [['x', 70]],
    LeftFoot: [['x', -8]], RightFoot: [['x', -14]],
    LeftArm: [['z', -A + 14], ['x', -52]], RightArm: [['z', A - 14], ['x', -52]], LeftForeArm: [['x', -38]], RightForeArm: [['x', -38]],
  };
}

/**
 * Stealing a car and driving it, for the shared rig (axes as above), by the driver's door on the car's left:
 * - car_smash: facing the window, the right elbow drawn back with the body turned, then driven through the glass (at
 *   SMASH_AT), the left forearm up to cover the face;
 * - car_open: the right hand to the handle and the door pulled open, a step back (the game puts the hand on the
 *   handle and moves the feet);
 * - car_enter: from standing beside the seat, facing forward: the head ducked under the roof, the right leg in, down
 *   into the seat, the left leg swung in after (played backwards to get out);
 * - car_sit: at the wheel;
 * - car_close: the left arm out to the open door and pulling it shut, the body turned to it;
 * - car_hotwire: bent under the steering column, the hands at the wires, working them;
 * - car_slide: from the passenger's seat over to the driver's: leaning left, the hands pushing on the seats, the hips
 *   up over the gear lever with the knees drawn up, down into the driver's seat (the game moves the body across);
 * and the mirror images (name + '_r') of smash, open, enter, sit and close, for the passenger's door on the right.
 */
export function carClips(rest: Map<string, Rest>, A: number): THREE.AnimationClip[] {
  const sit = sitPose(A);
  const out: THREE.AnimationClip[] = [];
  const keys = new Map<string, Key[]>();
  const add = (name: CarClip, k: Key[]) => { keys.set(name, k); out.push(buildClip(rest, name, k, CAR_CLIPS[name])); };
  const guard: Pose = { LeftArm: [['z', -A + 12], ['x', -62]], LeftForeArm: [['x', -118]], LeftHand: [['x', -10]] };
  const stance: Pose = { LeftUpLeg: [['x', -14]], LeftLeg: [['x', 18]], RightUpLeg: [['x', 8]], RightLeg: [['x', 10]], LeftFoot: [['x', -4]] };
  add('car_smash', [
    { t: 0, pose: {} },
    { t: 0.3, pose: { ...stance, ...guard, Hips: [['y', -12]], Spine01: [['y', -22]], Spine02: [['y', -12]], Head: [['y', 26]],
      RightShoulder: [['y', -8]], RightArm: [['z', A - 50], ['x', -55], ['y', -40]], RightForeArm: [['x', -128]], RightHand: [['x', -15]] } },
    { t: SMASH_AT, pose: { ...stance, ...guard, Hips: [['y', 8]], Spine01: [['y', 18], ['x', 8]], Spine02: [['y', 8], ['x', 6]], Head: [['y', -16]],
      RightShoulder: [['y', 10]], RightArm: [['z', A - 30], ['x', -88], ['y', 26]], RightForeArm: [['x', -140]], RightHand: [['x', -15]] } },
    { t: 0.62, pose: { ...stance, ...guard, Hips: [['y', 4]], Spine01: [['y', 10]], Spine02: [['y', 4]], Head: [['y', -6]],
      RightArm: [['z', A - 30], ['x', -76], ['y', 12]], RightForeArm: [['x', -120]] } },
    { t: 1.1, pose: {} },
  ]);
  add('car_open', [
    { t: 0, pose: {} },
    { t: 0.3, pose: { Spine02: [['x', 8]], Spine01: [['y', 6]], RightArm: [['z', A - 16], ['x', -48], ['y', 8]], RightForeArm: [['x', -28]],
      RightHand: [['z', -10]] } },
    { t: 0.6, pose: { Spine02: [['x', 2]], Spine01: [['y', -12]], Hips: [['y', -8]], RightArm: [['z', A - 40], ['x', -46], ['y', -26]],
      RightForeArm: [['x', -22]], LeftUpLeg: [['x', 10]], LeftLeg: [['x', 14]], RightUpLeg: [['x', -12]], RightLeg: [['x', 16]] } },
    { t: 0.9, pose: { Spine01: [['y', -6]], RightArm: [['z', A - 26], ['x', -30], ['y', -14]], RightForeArm: [['x', -30]] } },
  ]);
  const duck: Pose = {
    Spine02: [['x', 30]], Spine01: [['x', 12], ['y', 10]], neck: [['x', 12]], Head: [['x', 8]],
    RightUpLeg: [['x', -62], ['z', -6]], RightLeg: [['x', 74]], RightFoot: [['x', -10]], LeftUpLeg: [['x', -8]], LeftLeg: [['x', 22]],
    LeftArm: [['z', -A + 62], ['x', -70]], LeftForeArm: [['x', -40]], RightArm: [['z', A - 24], ['x', -40]], RightForeArm: [['x', -40]],
  };
  const down: Pose = {
    Hips: [['x', -8]], Spine02: [['x', 18]], Spine01: [['x', 8]], neck: [['x', 6]], Head: [['x', 4], ['y', 18]],
    RightUpLeg: [['x', -80], ['z', -4]], RightLeg: [['x', 76]], LeftUpLeg: [['x', -62], ['z', 34]], LeftLeg: [['x', 58]], LeftFoot: [['x', -6]],
    LeftArm: [['z', -A + 30], ['x', -40]], LeftForeArm: [['x', -60]], RightArm: [['z', A - 18], ['x', -46]], RightForeArm: [['x', -40]],
  };
  add('car_enter', [
    { t: 0, pose: {} }, { t: 0.4, pose: duck }, { t: 0.85, pose: down }, { t: 1.3, pose: sit },
  ]);
  add('car_sit', [{ t: 0, pose: sit }, { t: 1, pose: sit }]);
  const reachOut: Pose = { ...sit, Spine01: [['x', 6], ['y', 16]], Spine02: [['z', -10]], Head: [['y', 30]],
    LeftArm: [['z', -A + 70], ['x', -36], ['y', 24]], LeftForeArm: [['x', -16]] };
  const pull: Pose = { ...sit, Spine01: [['x', 6], ['y', 6]], Head: [['y', 14]], LeftArm: [['z', -A + 34], ['x', -40], ['y', 6]], LeftForeArm: [['x', -76]] };
  add('car_close', [
    { t: 0, pose: sit }, { t: 0.25, pose: reachOut }, { t: 0.48, pose: pull }, { t: 0.7, pose: sit },
  ]);
  // under the column: bent forward and down, the hands working the wires in turn
  const under = (u: number): Pose => ({
    ...sit, Spine02: [['x', 26], ['y', -6]], Spine01: [['x', 16]], neck: [['x', 10]], Head: [['x', 14], ['y', -8]],
    LeftArm: [['z', -A + 10], ['x', -34 + 6 * u], ['y', 12]], LeftForeArm: [['x', -74 - 10 * u]], LeftHand: [['z', 14 * u], ['x', 10]],
    RightArm: [['z', A - 8], ['x', -36 - 6 * u], ['y', -14]], RightForeArm: [['x', -70 + 10 * u]], RightHand: [['z', -16 * u], ['x', 12]],
  });
  const hk: Key[] = [{ t: 0, pose: sit }, { t: 0.3, pose: under(0) }];
  for (let i = 1; i <= 6; i++) hk.push({ t: 0.3 + i * 0.27, pose: under(i % 2 ? 1 : -1) });
  hk.push({ t: CAR_CLIPS.car_hotwire, pose: sit });
  add('car_hotwire', hk);
  // over the gear lever: the left hand on the driver's seat and the right on the passenger's, pushing up and across
  const push: Pose = { ...sit, Spine01: [['x', 10], ['z', -8]], Spine02: [['x', 8], ['z', -6]], Head: [['y', 20], ['x', 6]],
    LeftArm: [['z', -A + 24], ['x', -24], ['y', 10]], LeftForeArm: [['x', -22]], LeftHand: [['x', 30]],
    RightArm: [['z', A - 8], ['x', -18], ['y', 6]], RightForeArm: [['x', -14]], RightHand: [['x', 30]] };
  const over: Pose = { ...push, Hips: [['x', -24], ['z', -6]], Spine01: [['x', 14], ['z', -12]], Spine02: [['x', 10], ['z', -8]],
    LeftUpLeg: [['x', -96], ['z', 4]], RightUpLeg: [['x', -98], ['z', -2]], LeftLeg: [['x', 100]], RightLeg: [['x', 96]],
    LeftFoot: [['x', 10]], RightFoot: [['x', 6]] };
  const land: Pose = { ...sit, Spine01: [['x', 8], ['z', -4]], Head: [['y', 6]], RightArm: [['z', A - 10], ['x', -22]], RightForeArm: [['x', -20]] };
  add('car_slide', [
    { t: 0, pose: mirrorPose(sit) }, { t: 0.3, pose: push }, { t: 0.75, pose: over }, { t: 1.2, pose: land }, { t: 1.5, pose: sit },
  ]);
  // the passenger's side: the mirror images
  for (const name of ['car_smash', 'car_open', 'car_enter', 'car_sit', 'car_close'] as const) {
    const mk = keys.get(name)!.map((k) => ({ t: k.t, pose: mirrorPose(k.pose), hips: k.hips && [-k.hips[0], k.hips[1], k.hips[2]] as [number, number, number] }));
    out.push(buildClip(rest, `${name}_r`, mk, CAR_CLIPS[`${name}_r`]));
  }
  return out;
}

/**
 * On a scooter or a motorcycle (car/steal.ts), from its left, for the shared rig (axes as above); the game moves the
 * body (its root from beside the bike to the seat), puts the hands on the grips and the key and moves the bike:
 * - bike_unstand: standing beside it turned to the bars, bent over to the grips, pushing the bike up off its side
 *   stand (the hips over towards it), the right foot out under it kicking the stand up and back (played backwards
 *   to put it down);
 * - <style>_mount: bent over the bars, the right leg swung back and high over the seat, down on the other side and
 *   seated, the left foot on the ground (backwards to get off);
 * - <style>_key: seated, the right hand off the grip down to the key, turning it, back to the grip;
 * - <style>_ride: seated, from the left foot on the ground (t 0, stopped) to both feet up (t 1, riding);
 * - <style>_passenger: on the back of the saddle (car/seats.ts seat 1), knees out round the rider, feet on
 *   the rear pegs, arms forward and down holding on at the rider's waist.
 * The styles: 'scooter' upright, the thighs level and the feet forward on the floorboard; 'moto' leaning to the
 * bars, the knees bent hard to the pegs under the seat and in against the tank.
 */
export function bikeClips(rest: Map<string, Rest>, A: number): THREE.AnimationClip[] {
  const out: THREE.AnimationClip[] = [];
  const add = (name: CarClip, k: Key[]) => out.push(buildClip(rest, name, k, CAR_CLIPS[name]));
  // standing beside the bike, bent over and turned to the bars, the arms out to the grips (the hands are put on them)
  const beside: Pose = {
    Spine02: [['x', 18], ['y', -12], ['z', 6]], Spine01: [['x', 12], ['y', -8], ['z', 4]], neck: [['x', -6]], Head: [['x', 4], ['y', 6]],
    LeftArm: [['z', -A + 20], ['x', -48]], LeftForeArm: [['x', -40]], RightArm: [['z', A - 34], ['x', -62]], RightForeArm: [['x', -16]],
    LeftUpLeg: [['x', -6], ['z', 3]], LeftLeg: [['x', 10]], RightUpLeg: [['x', -10], ['z', -4]], RightLeg: [['x', 14]],
  };
  // pushing the bike up: the legs braced, the body over towards it
  const push: Pose = { ...beside, Spine02: [['x', 14], ['y', -12], ['z', 12]], Spine01: [['x', 10], ['y', -8], ['z', 6]],
    LeftUpLeg: [['x', -12], ['z', 6]], LeftLeg: [['x', 18]], RightUpLeg: [['x', 4], ['z', -2]], RightLeg: [['x', 8]] };
  // the right foot out under the bike (in front of the stand's foot), then kicking it back and up
  const reach: Pose = { ...push, RightUpLeg: [['x', -22], ['z', -20]], RightLeg: [['x', 26]], RightFoot: [['x', -10]],
    LeftUpLeg: [['x', -8], ['z', 6]], LeftLeg: [['x', 16]] };
  const kick: Pose = { ...push, RightUpLeg: [['x', 16], ['z', -16]], RightLeg: [['x', 34]], RightFoot: [['x', 16]],
    LeftUpLeg: [['x', -8], ['z', 6]], LeftLeg: [['x', 16]] };
  add('bike_unstand', [
    { t: 0, pose: {} }, { t: 0.32, pose: beside }, { t: 0.72, pose: push, hips: [-0.04, -0.02, 0] }, { t: 0.82, pose: reach, hips: [-0.04, -0.02, 0] },
    { t: 0.97, pose: kick, hips: [-0.03, -0.02, 0] }, { t: 1.12, pose: push, hips: [-0.02, -0.01, 0] }, { t: 1.3, pose: beside },
  ]);
  for (const style of ['scooter', 'moto'] as const) {
    const moto = style === 'moto';
    // riding, both feet up: the scooter's upright, the feet forward; the motorcycle's leaning to the bars, the feet back
    const ride: Pose = moto ? {
      Spine01: [['x', 14]], Spine02: [['x', 14]], neck: [['x', -14]], Head: [['x', -10]],
      LeftUpLeg: [['x', -62], ['z', 10]], RightUpLeg: [['x', -62], ['z', -10]], LeftLeg: [['x', 112]], RightLeg: [['x', 112]],
      LeftFoot: [['x', -16]], RightFoot: [['x', -16]],
      LeftArm: [['z', -A + 20], ['x', -58]], RightArm: [['z', A - 20], ['x', -58]], LeftForeArm: [['x', -28]], RightForeArm: [['x', -28]],
    } : {
      Hips: [['x', -4]], Spine01: [['x', 6]], Spine02: [['x', 6]], neck: [['x', -2]], Head: [['x', 0]],
      LeftUpLeg: [['x', -76], ['z', 8]], RightUpLeg: [['x', -76], ['z', -8]], LeftLeg: [['x', 82]], RightLeg: [['x', 82]],
      LeftFoot: [['x', -4]], RightFoot: [['x', -4]],
      LeftArm: [['z', -A + 18], ['x', -48]], RightArm: [['z', A - 18], ['x', -48]], LeftForeArm: [['x', -34]], RightForeArm: [['x', -34]],
    };
    // stopped: the left foot down beside the bike
    const stop: Pose = { ...ride, LeftUpLeg: [['x', -12], ['z', 15]], LeftLeg: [['x', 12]], LeftFoot: [['x', 2]] };
    add(`${style}_ride`, [{ t: 0, pose: stop }, { t: 1, pose: ride }]);
    // two-up (car/seats.ts): behind the rider, the thighs sloping down to knees out round them, the shins
    // back to the rear pegs, the arms forward and down to hold on at the rider's waist
    const pillion: Pose = {
      Hips: [['x', -4]], Spine01: [['x', moto ? 10 : 6]], Spine02: [['x', moto ? 10 : 6]],
      neck: [['x', moto ? -8 : -2]], Head: [['x', moto ? -4 : 0]],
      LeftUpLeg: [['x', moto ? -60 : -54], ['z', 13]], RightUpLeg: [['x', moto ? -60 : -54], ['z', -13]],
      LeftLeg: [['x', moto ? 104 : 96]], RightLeg: [['x', moto ? 104 : 96]],
      LeftFoot: [['x', -12]], RightFoot: [['x', -12]],
      LeftArm: [['z', -A + 16], ['x', -40]], RightArm: [['z', A - 16], ['x', -40]],
      LeftForeArm: [['x', -20]], RightForeArm: [['x', -20]],
    };
    add(`${style}_passenger`, [{ t: 0, pose: pillion }, { t: 1, pose: pillion }]);
    // getting on: over the bars, the right leg back and up over the seat, down the other side, seated
    const lean: Pose = { ...beside, Spine02: [['x', 30], ['y', -8], ['z', 4]], Spine01: [['x', 14], ['y', -4]],
      LeftUpLeg: [['x', -10], ['z', 4]], LeftLeg: [['x', 16]], RightUpLeg: [['x', 26], ['z', -30]], RightLeg: [['x', 64]], RightFoot: [['x', 20]] };
    const over: Pose = { ...lean, Spine02: [['x', 26], ['y', -2], ['z', -4]], Spine01: [['x', 12]],
      LeftUpLeg: [['x', -8], ['z', 6]], LeftLeg: [['x', 14]], RightUpLeg: [['x', 6], ['z', -78]], RightLeg: [['x', 86]], RightFoot: [['x', 10]] };
    const down: Pose = { ...ride, LeftUpLeg: [['x', -14], ['z', 12]], LeftLeg: [['x', 14]], LeftFoot: [['x', 2]],
      RightUpLeg: [['x', -36], ['z', -26]], RightLeg: [['x', 48]], Spine02: [['x', 16]], Spine01: [['x', 10]] };
    add(`${style}_mount`, [
      { t: 0, pose: beside }, { t: 0.38, pose: lean, hips: [0, 0.02, 0] }, { t: 0.72, pose: over, hips: [0, 0.07, 0] },
      { t: 1.0, pose: down, hips: [0, 0.03, 0] }, { t: 1.3, pose: stop },
    ]);
    // the key: the right hand down to it (put there by the game), the wrist turned, back up to the grip
    const toKey: Pose = { ...stop, Spine02: [['x', (moto ? 14 : 6) + 8], ['y', 6]], Head: [['x', 14]],
      RightArm: [['z', A - 10], ['x', -36], ['y', 8]], RightForeArm: [['x', -56]], RightHand: [['x', 10]] };
    const turned: Pose = { ...toKey, RightHand: [['x', 10], ['z', -50]] };
    add(`${style}_key`, [
      { t: 0, pose: stop }, { t: 0.3, pose: toKey }, { t: 0.42, pose: turned }, { t: 0.56, pose: turned }, { t: 0.72, pose: toKey }, { t: 0.9, pose: stop },
    ]);
  }
  return out;
}

/**
 * Standing on a SUP board (sup.ts, Spiaggia Guidi): feet apart across the deck, knees soft,
 * hips a little down, torso leaning into the stroke and recovering. The clip time is the
 * stroke phase; sup.ts IKs both palms onto the paddle (top grip + shaft) every frame, so
 * the arms here are only the starting shape the reach bends from, elbows pointing down.
 */
export function supClips(rest: Map<string, Rest>, A: number): THREE.AnimationClip[] {
  const stand = (lean: number, twist: number): Pose => ({
    Spine01: [['x', lean * 0.55], ['y', twist]], Spine02: [['x', lean], ['y', twist * 1.4]],
    neck: [['x', -lean * 0.5]], Head: [['x', -lean * 0.35]],
    LeftUpLeg: [['x', -13], ['z', 8]], RightUpLeg: [['x', -13], ['z', -8]],
    LeftLeg: [['x', 20]], RightLeg: [['x', 20]],
    LeftFoot: [['x', -8]], RightFoot: [['x', -8]],
    LeftArm: [['z', -A + 18], ['x', -58]], RightArm: [['z', A - 18], ['x', -58]],
    LeftForeArm: [['x', -34]], RightForeArm: [['x', -34]],
    LeftHand: [['x', -10]], RightHand: [['x', -10]],
  });
  // seated on the deck, legs stretched forward along the board, paddling from the seat:
  // hips down on the pad, torso leaning into the stroke like standing, hands IK'd to the paddle
  const sit = (lean: number, twist: number): Pose => ({
    Hips: [['x', -10]], Spine01: [['x', lean * 0.6], ['y', twist]], Spine02: [['x', lean], ['y', twist * 1.4]],
    neck: [['x', -lean * 0.5]], Head: [['x', -lean * 0.35]],
    LeftUpLeg: [['x', -82], ['z', 7]], RightUpLeg: [['x', -82], ['z', -7]],
    LeftLeg: [['x', 10]], RightLeg: [['x', 10]],
    LeftFoot: [['x', -18]], RightFoot: [['x', -18]],
    LeftArm: [['z', -A + 18], ['x', -52]], RightArm: [['z', A - 18], ['x', -52]],
    LeftForeArm: [['x', -34]], RightForeArm: [['x', -34]],
    LeftHand: [['x', -10]], RightHand: [['x', -10]],
  });
  // lying on the back on the deck, sunbathing: back flat, legs stretched to the nose,
  // hands behind the head; no paddling in this pose (sup.ts disables the stroke)
  const lie: Pose = {
    Hips: [['x', -88]], Spine01: [['x', -2]], Spine02: [['x', -2]],
    neck: [['x', 8]], Head: [['x', 6]],
    LeftUpLeg: [['x', 4], ['z', 5]], RightUpLeg: [['x', 4], ['z', -5]],
    LeftLeg: [['x', 6]], RightLeg: [['x', 6]],
    LeftFoot: [['x', 24]], RightFoot: [['x', 24]],
    LeftArm: [['z', -A + 6], ['x', -148]], RightArm: [['z', A - 6], ['x', -148]],
    LeftForeArm: [['x', -118]], RightForeArm: [['x', -118]],
    LeftHand: [['x', -16]], RightHand: [['x', -16]],
  };
  return [buildClip(rest, 'sup_stand', [
    { t: 0, pose: stand(15, 7), hips: [0, -0.075, 0] },
    { t: 0.45, pose: stand(9, 2), hips: [0, -0.06, 0] },
    { t: 0.78, pose: stand(5, -3), hips: [0, -0.045, 0] },
    { t: 1, pose: stand(11, 4), hips: [0, -0.065, 0] },
  ], CAR_CLIPS.sup_stand),
  buildClip(rest, 'sup_sit', [
    { t: 0, pose: sit(16, 7), hips: [0, -0.80, 0.10] },
    { t: 0.45, pose: sit(10, 2), hips: [0, -0.80, 0.10] },
    { t: 0.78, pose: sit(6, -3), hips: [0, -0.79, 0.10] },
    { t: 1, pose: sit(12, 4), hips: [0, -0.80, 0.10] },
  ], CAR_CLIPS.sup_sit),
  buildClip(rest, 'sup_lie', [
    { t: 0, pose: lie, hips: [0, -0.84, 0.06] },
    { t: 1, pose: lie, hips: [0, -0.84, 0.06] },
  ], CAR_CLIPS.sup_lie)];
}

/** a pose's mirror image across the body's middle (x -> -x): left and right swapped, the turns about y and z
 * reversed (the rig's rest pose is symmetric) */
export function mirrorPose(p: Pose): Pose {
  const o: Pose = {};
  for (const [bone, turns] of Object.entries(p) as [Bone, [Axis, number][]][]) {
    const m = (bone.startsWith('Left') ? `Right${bone.slice(4)}` : bone.startsWith('Right') ? `Left${bone.slice(5)}` : bone) as Bone;
    o[m] = turns.map(([ax, v]) => [ax, ax === 'x' ? v : -v] as [Axis, number]);
  }
  return o;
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
  /** where in their cycles (0..1) the walk and the run put the left foot down (characters.ts clipGait): kept in step */
  walkPhase?: number; runPhase?: number;
  /** the hands holding the pistol: finger poses, the wrist, the left hand on the right one (hold.ts) */
  hold?: Holding;
  /** the hands' frames (fingers.ts): to close a palm on a steering wheel's rim */
  hands?: Partial<Record<'Left' | 'Right', HandRig>>;
}
/** how far the head turns to look (rad): to the side, up and down */
const LOOK_YAW = 70 * DEG, LOOK_PITCH = 35 * DEG;
/** how far a backpedal leans the body back (rad) */
const BACKPEDAL_LEAN = 0.16;
/** at most this many walk/run cycles a second (a sprint at 10 m/s is about 3.6) */
const MAX_CYCLES = 4.5;
/** lift of the body when it lies flat in the water (m), so the back is at the surface */
export const SWIM_LIFT = 0.38;
/** emotes a player can strike (setEmote): wave and point play once, sit and sitGround hold, dance loops */
export const EMOTES = { wave: 1, point: 2, sit: 3, dance: 4, sitGround: 5, pedal: 6, squat: 7, unrack: 8, hang: 9, pullup: 10, bench: 11, benchHold: 12, hammer: 13 } as const;
export type EmoteId = typeof EMOTES[keyof typeof EMOTES];
/** how long the one-shot emotes last (s); the holds and the loop are absent, they run until cleared */
export const EMOTE_DURATIONS: Partial<Record<EmoteId, number>> = { 1: 2.0, 2: 1.9 };
const EMOTE_CLIPS: Record<EmoteId, string> = {
  [EMOTES.wave]: 'emote_wave', [EMOTES.point]: 'emote_point', [EMOTES.sit]: 'emote_sit',
  [EMOTES.dance]: 'emote_dance', [EMOTES.sitGround]: 'emote_sit_ground',
  [EMOTES.pedal]: 'emote_pedal', [EMOTES.squat]: 'emote_squat', [EMOTES.unrack]: 'emote_unrack',
  [EMOTES.hang]: 'emote_hang', [EMOTES.pullup]: 'emote_pullup',
  [EMOTES.bench]: 'emote_bench', [EMOTES.benchHold]: 'emote_bench_hold', [EMOTES.hammer]: 'emote_hammer',
};
const ONCE = new Set(['land', 'die', 'emote_wave', 'emote_point', 'emote_sit', 'emote_sit_ground', 'emote_unrack', 'emote_hang', 'emote_bench_hold']);
/** where a hand goes on a car's control (world): the wrist; or, holding a bar (the steering wheel's rim), the bar's
 * middle, the way the palm faces it and the way the thumb lies along it (the wrist then follows from the hand's shape) */
export interface HandTarget { wrist: THREE.Vector3; bar?: { at: THREE.Vector3; palm: THREE.Vector3; thumb: THREE.Vector3; radius: number };
  /** where the elbow should point (world direction from the shoulder): the IK swings the elbow
   *  round the shoulder-wrist axis onto this side, so elbows go down, not wherever the clip left
   *  them (Danilo: pull-up elbows down, bench elbows down and out) */
  pole?: THREE.Vector3 }
/** hands on a car's controls, set by the car's owner every frame */
export interface CarHands { left?: HandTarget; right?: HandTarget; wl: number; wr: number }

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
  /** in or at a car: the car clip and its time (s) instead of the clips of walking; the hands put on the steering wheel,
   * the handle or the door (reach), the fingers closed round it (grip 0..1 each hand) */
  car: { clip: string; t: number } | null = null;
  /** run over (runover.ts): how far into the fall the body is, 0 standing .. 1 flat; scrubbed */
  knock = 0;
  hands: CarHands | null = null;
  /** the emote being struck, if any (read by the game, e.g. to hide the pistol while it lasts) */
  emote: { id: EmoteId; seq: number } | null = null;
  /** where a point aims, up/down in radians (+ up): the spine and head bend by it while pointing */
  emotePitch: number | undefined = 0;
  private emoteT = 0;
  /** playback rate of the pedal clip (the spin-bike cadence, interior.ts); 1 = the clip as built */
  emoteSpeed = 1;
  /** the last emote that finished or was interrupted: the same id+seq, still in the pose every frame, must not
   * start again; a new seq, or a setEmote(null) in between, lets it */
  private emoteDone: { id: EmoteId; seq: number } | null = null;
  grip = { l: 0, r: 0 };
  /** where the head looks, from where the shoulders face (yaw, + left; pitch, + up; radians), and how much (0..1):
   * the view, set by the game every frame */
  look = { yaw: 0, pitch: 0, w: 0 };
  private wLook = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  /** standing still: breathing and the weight shifting from foot to foot (each character at its own moment) */
  private wStill = 0;
  private breathT = Math.random() * 30;
  private speedNow = 0;
  private acts = new Map<string, THREE.AnimationAction>();
  private w = new Map<string, number>();
  private landT = 0;
  /** cycles of walking/running: one for both clips, so their feet land together while they blend */
  private phase = 0;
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
  private wBack = 0;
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
      if (name in CAR_CLIPS) a.timeScale = 0;                 // their time is set from outside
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

  /**
   * Strike an emote, or clear it with null. Called every frame from the player's pose, so the same id+seq is
   * idempotent (it neither restarts nor rewinds); a new seq strikes it again. `at` is how far into it the player
   * already is (a model loaded mid-emote), so everybody stays in step. A one-shot that has run out, and one cut
   * short by a car, death, swimming or flying, does not restart while the pose still carries it.
   */
  setEmote(id: EmoteId | null, seq = 0, at = 0) {
    if (id === null) { this.emote = null; this.emoteDone = null; this.emoteT = 0; return; }
    if (this.emote?.id === id && this.emote.seq === seq) return;
    if (this.emoteDone?.id === id && this.emoteDone.seq === seq) return;
    const dur = EMOTE_DURATIONS[id];
    if (dur !== undefined && at >= dur) { this.emote = null; this.emoteDone = { id, seq }; this.emoteT = 0; return; }
    this.emote = { id, seq };
    this.emoteDone = null;
    this.emoteT = Math.max(0, at);
    const a = this.acts.get(EMOTE_CLIPS[id]);
    if (a) {
      a.reset().play();
      const len = a.getClip().duration;
      a.time = dur !== undefined || id === EMOTES.sit || id === EMOTES.sitGround || id === EMOTES.unrack || id === EMOTES.hang || id === EMOTES.benchHold
        ? Math.min(this.emoteT, len - 1e-3) : this.emoteT % len;   // the dance loops, the rest clamp at their end
    }
  }

  update(dt: number, speed: number, mode: Mode, vy: number) {
    const m = this.moves, target: Record<string, number> = {}, c = this.combat;
    this.speedNow = speed;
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
    const car = this.car && this.acts.has(this.car.clip) ? this.car : null;
    // an emote is a standing-still thing: a car, death, the water or the air cut it short, and it does not resume
    // back on the ground (emoteDone keeps the pose, still carrying it, from striking it again)
    if (this.emote && (car || c.dead || mode !== Mode.Ground)) { this.emoteDone = this.emote; this.emote = null; }
    if (this.emote) {
      this.emoteT += dt * (this.emote.id === EMOTES.pedal ? this.emoteSpeed : 1);
      const dur = EMOTE_DURATIONS[this.emote.id];
      if (dur !== undefined && this.emoteT >= dur) { this.emoteDone = this.emote; this.emote = null; }
    }
    const emoting = this.emote && mode === Mode.Ground && speed < 0.8 ? EMOTE_CLIPS[this.emote.id] : null;
    if (car) {
      target[car.clip] = 1;
      const a = this.acts.get(car.clip)!;
      a.time = THREE.MathUtils.clamp(car.t, 0, a.getClip().duration - 1e-3);
    } else if (c.dead) {
      target.die = 1;
    } else if (this.knock > 0 && this.acts.has('knock')) {
      target.knock = 1;
      const a = this.acts.get('knock')!;
      a.timeScale = 0;
      a.time = Math.min(this.knock, 1) * (a.getClip().duration - 1e-3);
    } else if (emoting) {
      target[emoting] = 1;                     // over idle and the landing crouch, under the car and death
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
    const k = Math.min(1, dt * (car || emoting ? 14 : 9));
    for (const [name, a] of this.acts) {
      const cur = this.w.get(name)! + ((target[name] ?? 0) - this.w.get(name)!) * (name === 'land' || name === 'die' || name === 'knock' ? 1 : k);
      this.w.set(name, cur);
      a.setEffectiveWeight(cur);
    }
    const ts = (name: string, v: number) => { const a = this.acts.get(name); if (a) a.timeScale = v; };
    this.stride(dt, speed, c.back && !c.dead);
    ts('swim', THREE.MathUtils.clamp(speed / 1.4, 0.6, 1.6));
    ts('dive', THREE.MathUtils.clamp(speed / 1.4, 0.35, 1.5));
    // spin-bike cadence (Danilo): the pedal clip's time is driven by emoteT, which only advances
    // at emoteSpeed (the cadence) — at 0 rpm the legs are frozen, presses are what move them
    ts('emote_pedal', 0);
    if (this.emote?.id === EMOTES.pedal) {
      const a = this.acts.get('emote_pedal');
      if (a) a.time = this.emoteT % a.getClip().duration;
    }
    this.lift += (lift - this.lift) * k;
    this.pitch += (pitch - this.pitch) * Math.min(1, dt * 4);
    this.mixer.update(dt);
    this.layer(dt, mode);
  }

  /**
   * Walk and run as one: a single phase drives both clips (each from where its left foot lands), advancing at the
   * speed over the stride of their blend (the metres a cycle covers), so a planted foot stays under the body at any
   * speed and the two clips' feet land together while they blend. Backwards it runs the other way.
   */
  private stride(dt: number, speed: number, back: boolean) {
    const m = this.moves, aw = this.acts.get('walk'), ar = this.acts.get('run');
    if (!aw && !ar) return;
    const ww = this.w.get('walk') ?? 0, wr = this.w.get('run') ?? 0;
    const lw = aw ? m.walkSpeed * aw.getClip().duration : 0, lr = ar ? m.runSpeed * ar.getClip().duration : 0;
    const share = ww + wr > 1e-3 ? wr / (ww + wr) : 0;
    const stride = lw && lr ? lw + (lr - lw) * share : lw || lr;
    const rate = stride > 0 ? Math.min(MAX_CYCLES, speed / stride) : 0;
    this.phase = (((this.phase + dt * rate * (back ? -1 : 1)) % 1) + 1) % 1;
    const at = (a: THREE.AnimationAction | undefined, p0 = 0) => {
      if (!a) return;
      a.timeScale = 0;
      a.time = ((this.phase + p0) % 1) * a.getClip().duration;
    };
    at(aw, m.walkPhase); at(ar, m.runPhase);
  }

  /** the pistol layer, over what the clips just set */
  private layer(dt: number, mode: Mode) {
    this.kick *= Math.exp(-dt * 13);
    this.flinch *= Math.exp(-dt * 7);
    if (this.reloadT >= 0) { this.reloadT += dt; if (this.reloadT >= this.reloadDur) this.reloadT = -1; }
    for (const b of this.bones.values()) {
      const w = this.written.get(b), c0 = this.clean.get(b);
      if (w && c0 && b.quaternion.equals(w)) b.quaternion.copy(c0);    // the mixer left it: start again from the clip
      else if (c0) c0.copy(b.quaternion); else this.clean.set(b, b.quaternion.clone());
    }
    this.apply(dt, mode);
    this.reachCar();
    this.fingers();
    for (const b of this.bones.values()) { const w = this.written.get(b); if (w) w.copy(b.quaternion); else this.written.set(b, b.quaternion.clone()); }
  }

  private apply(dt: number, mode: Mode) {
    const c = this.combat;
    // striking an emote puts the pistol away (the ready/aim weights decay, the fingers relax with them in
    // fingers()); a hit still jolts the body, below
    const armed = c.gun && !c.dead && !this.emote && !!this.qAim && !!this.qReady
      && (mode === Mode.Ground || mode === Mode.Air);
    const k = Math.min(1, dt * 14);
    this.wAim += ((armed ? c.aim : 0) - this.wAim) * k;
    this.wReady += ((armed ? 1 - c.aim : 0) - this.wReady) * k;
    // the legs turned under the shoulders (locomotion.ts), with or without the gun, on the feet; a backpedal leans
    // the body back a little (the clips lean forward, made for going forwards)
    const onFeet = !c.dead && !this.car && !this.emote && (mode === Mode.Ground || mode === Mode.Air);
    this.legYaw += ((onFeet ? c.legYaw : 0) - this.legYaw) * Math.min(1, dt * 12);
    this.wBack += ((onFeet && c.back ? 1 : 0) - this.wBack) * Math.min(1, dt * 8);
    let wRel = 0, qRel: Map<string, THREE.Quaternion> | undefined;
    if (armed && this.reloadT >= 0) {
      const u = this.reloadT / this.reloadDur;
      wRel = THREE.MathUtils.smoothstep(u, 0, 0.14) * (1 - THREE.MathUtils.smoothstep(u, 0.88, 1));
      qRel = this.reloadPose(u);
    }
    this.wRel = wRel;
    // pointing up or down: the spine bends as it does for the aim, weighted by the clip's blend so it does not pop
    const wPoint = this.emote?.id === EMOTES.point ? (this.w.get(EMOTE_CLIPS[EMOTES.point]) ?? 0) : 0;
    const pPoint = THREE.MathUtils.clamp(this.emotePitch ?? 0, -1.2, 1.2) * wPoint;
    // standing still on the ground: breathing, the weight shifting; the head towards the view (not while aiming: the
    // aim's pose has it; not emoting, in a car, dead or in the water)
    // (aiming, the gun stays steady: no breathing in it)
    const still = onFeet && mode === Mode.Ground ? (1 - THREE.MathUtils.smoothstep(this.speedNow, 0.15, 1)) * (1 - Math.min(1, this.wAim * 2)) : 0;
    this.wStill += (still - this.wStill) * Math.min(1, dt * 3);
    this.breathT += dt;
    const lookable = onFeet ? this.look.w * (1 - Math.min(1, this.wAim * 2)) : 0;
    this.wLook += (lookable - this.wLook) * Math.min(1, dt * 6);
    const away = THREE.MathUtils.clamp(this.look.yaw, -LOOK_YAW, LOOK_YAW);
    // looking behind: the head gives up and comes back round to the front
    const behind = 1 - THREE.MathUtils.smoothstep(Math.abs(this.look.yaw), 100 * DEG, 140 * DEG);
    this.lookYaw += (away * behind - this.lookYaw) * Math.min(1, dt * 7);
    this.lookPitch += (THREE.MathUtils.clamp(this.look.pitch, -LOOK_PITCH, LOOK_PITCH) - this.lookPitch) * Math.min(1, dt * 7);
    if (this.wAim < 1e-3 && this.wReady < 1e-3 && Math.abs(this.legYaw) < 1e-3 && this.kick < 1e-3
      && this.flinch < 1e-3 && Math.abs(pPoint) < 1e-3 && this.wBack < 1e-3 && this.wStill < 1e-3 && this.wLook < 1e-3) return;
    for (const [name, b] of this.bones) {
      const qr = this.qReady?.get(name), qa = this.qAim?.get(name), ql = qRel?.get(name);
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
    // legs (and pelvis) towards the way it walks, the upper body back towards where it faces: the twist spread up
    // the spine as a body does it, most low down, never all at the waist
    turn('Hips', up, this.legYaw);
    turn('Spine02', up, -this.legYaw * 0.4); turn('Spine01', up, -this.legYaw * 0.35); turn('Spine', up, -this.legYaw * 0.25);
    turn('Spine02', left, -BACKPEDAL_LEAN * this.wBack);
    if (this.wStill > 1e-3) {
      // a breath every 4.2 s: the chest rises a little, the head with it; the weight onto one foot and back, every 7.3 s
      // (the pelvis tips, the spine keeps the chest upright)
      const br = Math.sin((this.breathT * 2 * Math.PI) / 4.2) * this.wStill, sh = Math.sin((this.breathT * 2 * Math.PI) / 7.3) * this.wStill;
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
      turn('Spine01', left, -br * 0.014); turn('Spine', left, -br * 0.01); turn('Head', left, br * 0.012);
      turn('Hips', fwd, sh * 0.022); turn('Spine02', fwd, -sh * 0.03);
    }
    if (this.wLook > 1e-3) {
      // the head (and the neck, less) towards the view
      const y = this.lookYaw * this.wLook, pt = this.lookPitch * this.wLook;
      turn('neck', up, y * 0.4); turn('Head', up, y * 0.6);
      turn('neck', left, -pt * 0.4); turn('Head', left, -pt * 0.6);
    }
    // the aim up and down: the spine bends (the arms, the head and the gun with it)
    const p = THREE.MathUtils.clamp(c.pitch, -1.2, 1.2) * this.wAim + pPoint;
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

  /** the hands on the car's controls: each wrist to its point (two-bone reach), w of the way; on a bar, the hand turned
   * so its palm closes on it, thumb along it */
  private reachCar() {
    const h = this.hands;
    if (!h) return;
    const root = this.mixer.getRoot() as THREE.Object3D;
    root.updateMatrixWorld(true);
    const go = (side: 'Left' | 'Right', t: HandTarget | undefined, w: number) => {
      const arm = this.bones.get(`${side}Arm`), fore = this.bones.get(`${side}ForeArm`), hand = this.bones.get(`${side}Hand`);
      if (!t || w < 1e-3 || !arm || !fore || !hand) return;
      const rig = this.moves.hands?.[side];
      let q = hand.getWorldQuaternion(new THREE.Quaternion()), p = t.wrist;
      if (t.bar && rig) {
        // the hand's own frame (palm out, thumb) onto the bar's
        q = frame(t.bar.palm, t.bar.thumb).multiply(frame(rig.palm, rig.thumbSide).invert());
        const s = hand.getWorldScale(new THREE.Vector3()).x;
        p = t.bar.at.clone().addScaledVector(t.bar.palm, -t.bar.radius).sub(rig.palmCenter.clone().multiplyScalar(s).applyQuaternion(q));
      }
      reach(arm, fore, hand, new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)), Math.min(1, w), t.pole);
    };
    go('Left', h.left, h.wl);
    go('Right', h.right, h.wr);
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
    const g = this.car || this.hands ? this.grip : { l: 0, r: 0 };   // fingers close round a bar too (pull-ups)
    if (h.right) set(this.fingersR, [[h.right.relaxed, 1], [h.right.straight, wGun], [h.right.trigger, wAimed],
      [h.right.squeeze, Math.max(Math.min(1, this.kick * 1.5) * wAimed, g.r)]]);
    if (h.left) {
      const u = this.reloadT >= 0 ? this.reloadT / this.reloadDur : 0;
      const grab = this.wRel * THREE.MathUtils.smoothstep(u, 0.3, 0.42) * (1 - THREE.MathUtils.smoothstep(u, 0.7, 0.8));
      set(this.fingersL, [[h.left.relaxed, 1], [h.left.support, wAimed], [h.left.grab, Math.max(grab, g.l)]]);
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
function reach(arm: THREE.Object3D, fore: THREE.Object3D, hand: THREE.Object3D, target: THREE.Matrix4, w: number, pole?: THREE.Vector3) {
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
  if (pole) {
    // swing the elbow round the shoulder-goal axis onto the pole side (hand stays on the goal)
    arm.updateMatrixWorld(true);
    const E2 = fore.getWorldPosition(new THREE.Vector3()).sub(S);
    const axis = goal.clone().sub(S).normalize();
    const eProj = E2.clone().addScaledVector(axis, -E2.dot(axis));
    const pProj = pole.clone().addScaledVector(axis, -pole.dot(axis));
    if (eProj.lengthSq() > 1e-8 && pProj.lengthSq() > 1e-8) {
      const ang = Math.atan2(eProj.clone().cross(pProj).dot(axis), eProj.dot(pProj));
      rotateWorld(arm, axis, ang * w);
      arm.updateMatrixWorld(true);
    }
  }
  const qh = hand.getWorldQuaternion(new THREE.Quaternion()).slerp(qT, w);
  const qp = hand.parent!.getWorldQuaternion(new THREE.Quaternion());
  hand.quaternion.copy(qp.invert().multiply(qh));
  hand.updateMatrixWorld(true);
}

/** the turn that takes x, y, z to a, b (made square to a), a × b */
function frame(a: THREE.Vector3, b: THREE.Vector3): THREE.Quaternion {
  const x = a.clone().normalize(), y = b.clone().addScaledVector(x, -x.dot(b)).normalize(), z = x.clone().cross(y);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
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
