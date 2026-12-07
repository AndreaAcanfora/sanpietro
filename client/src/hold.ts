import * as THREE from 'three';
import { FINGERS, type Finger, type HandRig } from './fingers';

/**
 * How the hands hold the pistol, worked out once per character from its hands (fingers.ts) and the pistol's shape
 * (weapon.ts):
 * - the pistol sits in the right hand with its grip across the palm, from the web of the thumb (under the beaver
 *   tail) down towards the little finger's side of the wrist, its right side flat on the palm;
 * - middle, ring and little finger close until they touch the grip; the index goes onto the trigger (aimed) or lies
 *   straight along the frame above the trigger guard (finger off the trigger); the thumb closes over the left side;
 * - the left hand, when aiming, wraps the right one: its palm on the left of the grip, its fingers around the front
 *   over the right fingers, its thumb forward along the frame.
 *
 * Everything here is in the frame of a hand bone (its units: centimetres for these rigs) or of the pistol (metres,
 * +z along the barrel, +y up, +x to its left).
 */

/** a finger's pose: bend at its three joints (degrees, into the palm), and for the first joint a turn towards the
 * thumb's side (s) and about the finger itself (r) */
export interface FingerPose { c: [number, number, number]; s?: number; r?: number }
export type HandPose = Partial<Record<Finger, FingerPose>>;

/** local rotations of a hand's finger bones for a pose (fingers it does not name: as at rest) */
export function fingerQuats(rig: HandRig, pose: HandPose): Map<THREE.Bone, THREE.Quaternion> {
  const out = new Map<THREE.Bone, THREE.Quaternion>();
  for (const f of FINGERS) {
    const fr = rig.fingers[f], p = pose[f];
    fr.bones.forEach((b, k) => out.set(b, p ? jointQuat(rig, f, k, p) : new THREE.Quaternion()));
  }
  return out;
}

const DEG = Math.PI / 180;
function jointQuat(rig: HandRig, f: Finger, k: number, p: FingerPose): THREE.Quaternion {
  const fr = rig.fingers[f];
  const q = new THREE.Quaternion().setFromAxisAngle(fr.flex, p.c[k] * DEG);
  if (k === 0) {
    if (p.r) q.premultiply(new THREE.Quaternion().setFromAxisAngle(fr.dir, p.r * DEG));
    if (p.s) q.premultiply(new THREE.Quaternion().setFromAxisAngle(rig.palm, (rig.side === 'Right' ? p.s : -p.s) * DEG));
  }
  return q;
}

/** a finger's points (joints, the middle of each bone, the tip) in the hand's frame, for a pose */
export function fingerPoints(rig: HandRig, f: Finger, p: FingerPose): THREE.Vector3[] {
  const fr = rig.fingers[f];
  const pts = [...fr.joints, fr.tip];
  const out: THREE.Vector3[] = [pts[0].clone()];
  const q = new THREE.Quaternion();
  for (let k = 0; k < 3; k++) {
    q.multiply(jointQuat(rig, f, k, p));
    const seg = pts[k + 1].clone().sub(pts[k]).applyQuaternion(q);
    const a = out[out.length - 1];
    out.push(a.clone().addScaledVector(seg, 0.5), a.clone().add(seg));
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ the pistol's shape
const RAKE = Math.tan(18 * DEG);
interface Box { x: [number, number]; y: [number, number]; z: [number, number]; rake?: boolean }
/** the pistol as boxes (weapon.ts): grip (raked back), frame and slide, trigger guard */
const GRIP: Box = { x: [-0.0158, 0.0158], y: [-0.083, 0.04], z: [-0.026, 0.022], rake: true };
const TOP: Box = { x: [-0.0145, 0.0145], y: [0.033, 0.1], z: [-0.04, 0.172] };
const GUARD: Box = { x: [-0.006, 0.006], y: [-0.008, 0.038], z: [0.02, 0.08] };
const TRIGGER = new THREE.Vector3(0, 0.016, 0.039);
/** the height on the grip of the middle finger's knuckle line: just under the trigger guard */
const MIDDLE_Y = -0.024;
/** signed distance (m) from a point in the pistol's frame to a box (negative inside) */
function boxDist(p: THREE.Vector3, b: Box, grow = 0): number {
  const z = b.rake ? p.z - (-0.012 + RAKE * p.y) : p.z;
  const dx = Math.max(b.x[0] - grow - p.x, p.x - b.x[1] - grow), dy = Math.max(b.y[0] - grow - p.y, p.y - b.y[1] - grow);
  const dz = Math.max(b.z[0] - grow - z, z - b.z[1] - grow);
  const out = Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0));
  return out > 0 ? out : Math.max(dx, dy, dz);
}
/** distance (m) from a point in the pistol's frame to its grip (negative inside) */
export const gripDist = (p: THREE.Vector3) => boxDist(p, GRIP);
/** where the trigger is, in the pistol's frame */
export const TRIGGER_AT = TRIGGER;
const gunDist = (p: THREE.Vector3, grow = 0) => Math.min(boxDist(p, GRIP, grow), boxDist(p, TOP, grow), boxDist(p, GUARD, grow));

/** how the pistol and the fingers sit; matrices map the pistol's frame into a hand bone's frame (with its scale) */
export interface Grip {
  /** the pistol in the right hand */
  gun: THREE.Matrix4;
  /** right hand: aimed (index on the trigger), and with the index straight along the frame */
  trigger: HandPose;
  straight: HandPose;
  /** the left hand around the right one when aiming: where it sits in the pistol's frame, and its fingers */
  support?: { inGun: THREE.Matrix4; pose: HandPose };
}

/**
 * Work out the grip for a character's hands. unit: hand-bone units per metre (100 for these rigs, whose bones are
 * in centimetres).
 */
export function solveGrip(right: HandRig, left: HandRig | undefined, unit: number): Grip {
  // the palm's surface, not the bones, meets the grip: its plane leans towards the fingers (the heel of the hand
  // stands out more than the base of the fingers), so the frame here follows that plane
  const n = surfaceNormal(right);
  const t = right.thumbSide.clone().addScaledVector(n, -right.thumbSide.dot(n)).normalize();
  const a = n.clone().cross(t);
  // ---- the pistol's turn in the hand: its left side along the palm's normal, the grip from the index's side
  // towards the little finger's and the wrist (a power grip crosses the palm), raked back 18 degrees
  const g = t.clone().negate().addScaledVector(a, -Math.tan(14 * DEG));
  g.addScaledVector(n, -g.dot(n)).normalize();
  const w = n.clone().cross(g);
  const rho = 18 * DEG;
  const yg = g.clone().multiplyScalar(-Math.cos(rho)).addScaledVector(w, Math.sin(rho));
  const zg = g.clone().multiplyScalar(-Math.sin(rho)).addScaledVector(w, -Math.cos(rho));
  const R = new THREE.Matrix4().makeBasis(n, yg, zg);
  const q = new THREE.Quaternion().setFromRotationMatrix(R);
  // ---- where: a power grip, the grip's front against the fingers' first bones (just behind the knuckles), its top
  // at the web of the thumb, its right side against the palm. These hands have thick palms (cartoon-like), so a
  // grip resting on the palm's surface stays out of the fingers' reach: it may sink into the palm's pads (hidden
  // inside the pistol) as far as it takes for the fingers to come round it. Tried for a few depths and distances
  // behind the knuckles; the one where the fingers wrap best wins.
  const F = right.fingers;
  const knuckles = F.Middle.joints[0].clone().add(F.Ring.joints[0]).multiplyScalar(0.5);
  const fr = F.Middle.radius;
  const front = new THREE.Vector3(0, -0.02, -0.012 + RAKE * -0.02 + 0.022).multiplyScalar(unit).applyQuaternion(q);
  const topBack = new THREE.Vector3(0, 0.036, -0.012 + RAKE * 0.036 - 0.026).multiplyScalar(unit).applyQuaternion(q);
  const qi = q.clone().invert();
  const toGun = (p: THREE.Vector3, o: THREE.Vector3) => p.clone().sub(o).applyQuaternion(qi).multiplyScalar(1 / unit);
  const place = (behind: number) => {
    const o = new THREE.Vector3()
      .addScaledVector(a, knuckles.dot(a) - behind - front.dot(a))
      .addScaledVector(t, F.Index.joints[0].dot(t) - topBack.dot(t))
      .addScaledVector(n, right.palmCenter.dot(n));
    // up or down the grip: the middle finger's knuckle just under the trigger guard (the index on the trigger)
    for (let i = 0; i < 4; i++) {
      const y = toGun(F.Middle.joints[0], o).y;
      o.addScaledVector(t, ((y - MIDDLE_Y) * unit) / Math.max(0.3, yg.dot(t)));
    }
    // out along the palm's normal until the palm just touches it
    let lo = -0.06 * unit, hi = 0.08 * unit;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2, oo = o.clone().addScaledVector(n, mid);
      if (Math.min(...right.palmPts.map((p) => boxDist(toGun(p, oo), GRIP))) < 0) lo = mid; else hi = mid;
    }
    return o.addScaledVector(n, hi);
  };
  const rad = (rig: HandRig, f: Finger) => (rig.fingers[f].radius / unit) * 0.8;
  const wrapped = (o: THREE.Vector3) => {
    const poses: HandPose = {};
    let score = 0;
    for (const f of ['Middle', 'Ring', 'Pinky'] as Finger[]) {
      const s = f === 'Pinky' ? -6 : f === 'Ring' ? -3 : 0;
      const p = grasp(right, f, s, (x) => boxDist(toGun(x, o), GRIP), rad(right, f));
      poses[f] = p;
      // how far round the grip the tip gets: 0 on its right side (the palm's), 0.5 at the front, 1 on its left
      const tip = toGun(fingerPoints(right, f, p).at(-1)!, o);
      const zc = -0.012 + RAKE * tip.y - 0.002;
      const round = (Math.atan2(tip.x, tip.z - zc) / Math.PI) + 0.5;
      score += Math.min(1.1, round) - Math.max(0, boxDist(tip, GRIP) - 2 * rad(right, f)) / 0.01;
    }
    return { poses, score: score / 3 };
  };
  let best = { o: new THREE.Vector3(), poses: {} as HandPose, score: -Infinity };
  for (const behind of [0.5, 1, 1.5, 2, 2.5].map((k) => k * fr)) {
    const o0 = place(behind);
    for (const sink of [0, 0.004, 0.008, 0.012, 0.016, 0.02]) {
      const o = o0.clone().addScaledVector(n, -sink * unit);
      const w = wrapped(o);
      const score = w.score - sink / 0.01 * 0.15 - behind / fr * 0.03;
      if (score > best.score) best = { o, poses: w.poses, score };
    }
  }
  const origin = best.o;
  const gun = new THREE.Matrix4().compose(origin, q, new THREE.Vector3(unit, unit, unit));
  const inGun = (p: THREE.Vector3) => toGun(p, origin);

  together(best.poses, ['Middle', 'Ring', 'Pinky']);
  const trigger: HandPose = { ...best.poses }, straight: HandPose = { ...best.poses };
  // the index: its last bone onto the trigger, or straight along the frame
  {
    // the pad of its last bone onto the trigger, through the guard (not into the grip or the frame)
    trigger.Index = reachFor(right, 'Index', TRIGGER, (p) => Math.min(boxDist(inGun(p), GRIP), boxDist(inGun(p), TOP)),
      rad(right, 'Index') * 0.6, inGun, { point: 5, c0: [-10, 80], s: [-25, 25], c1: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90] });
    straight.Index = closeOn(right, 'Index', (u) => ({ c: [12 * u, 6 * u, 4 * u], s: -4 }), (p) => gunDist(inGun(p)), rad(right, 'Index'));
  }
  // the thumb: forward along the left side of the frame, under the slide (its tip over the trigger guard)
  trigger.Thumb = straight.Thumb = reachFor(right, 'Thumb', new THREE.Vector3(0.0145 + rad(right, 'Thumb') * 1.2, 0.026, 0.05),
    (p) => gunDist(inGun(p)), rad(right, 'Thumb'), inGun);

  const out: Grip = { gun, trigger, straight };
  if (left) out.support = supportGrip(left, unit, trigger, right, inGun);
  return out;
}

/** the same bend for these fingers (their mean): in some models neighbouring fingers are one piece of skin along
 * their sides, which tears into a sheet when they bend apart */
function together(pose: HandPose, fs: Finger[]) {
  const ps = fs.map((f) => pose[f]).filter((p): p is FingerPose => !!p);
  if (!ps.length) return;
  const c = [0, 1, 2].map((k) => ps.reduce((a, p) => a + p.c[k], 0) / ps.length) as [number, number, number];
  for (const f of fs) if (pose[f]) pose[f] = { ...pose[f]!, c: [...c] as [number, number, number] };
}

/** the normal of the plane that best fits the palm's surface, on the palm's side */
export function surfaceNormal(rig: HandRig): THREE.Vector3 {
  const P = rig.palmPts, c = new THREE.Vector3();
  for (const p of P) c.add(p);
  c.multiplyScalar(1 / P.length);
  const C = new THREE.Matrix3().set(0, 0, 0, 0, 0, 0, 0, 0, 0), e = C.elements;
  for (const p of P) {
    const d = p.clone().sub(c).toArray();
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) e[i * 3 + j] += d[i] * d[j];
  }
  // the direction of least spread: inverse iterations, from the bones' palm normal
  const inv = C.clone().invert(), v = rig.palm.clone();
  if (!Number.isFinite(inv.elements[0]) || P.length < 12) return v;
  for (let k = 0; k < 40; k++) v.applyMatrix3(inv).normalize();
  if (v.dot(rig.palm) < 0) v.negate();
  return v.angleTo(rig.palm) < 45 * DEG ? v : rig.palm.clone();
}

/** the left hand around the right one: palm on the left of the grip, fingers around the front, thumb forward */
function supportGrip(left: HandRig, unit: number, rightPose: HandPose, right: HandRig, rightInGun: (p: THREE.Vector3) => THREE.Vector3): Grip['support'] {
  // the left hand's frame in the pistol's: palm facing the pistol's left side, thumb side up the grip
  const G = new THREE.Vector3(0, -1, -RAKE).normalize();
  const nL = new THREE.Vector3(-1, 0, 0), tL = G.clone().negate().applyAxisAngle(nL, 12 * DEG), aL = tL.clone().cross(nL);
  // hand frame -> pistol frame: its axis, palm and thumb side onto those
  const H = new THREE.Matrix4().makeBasis(left.axis, left.palm, left.thumbSide).invert();
  const Gm = new THREE.Matrix4().makeBasis(aL, nL, tL);
  const rot = new THREE.Quaternion().setFromRotationMatrix(Gm.multiply(H));
  // the right fingers' tips on the left side: the left palm goes over them
  const rTips = (['Middle', 'Ring', 'Pinky', 'Thumb'] as Finger[]).flatMap((f) => fingerPoints(right, f, rightPose[f]!).map(rightInGun));
  const blocker = (p: THREE.Vector3) => Math.min(gunDist(p, 0.004), ...rTips.map((r) => r.distanceTo(p) - (right.fingers.Middle.radius / unit) * 1.1));
  // the palm's middle at the grip's middle height, a little behind its centre, then pushed in until it touches
  const at = new THREE.Vector3(0.05, -0.028, -0.012 + RAKE * -0.028 - 0.004);
  const toGun = (p: THREE.Vector3, o: THREE.Vector3) => p.clone().sub(left.palmCenter).multiplyScalar(1 / unit).applyQuaternion(rot).add(o);
  const palmPts = [left.palmCenter, ...(['Index', 'Middle', 'Ring', 'Pinky'] as Finger[]).map((f) => {
    const j = left.fingers[f].joints[0];
    return j.clone().addScaledVector(left.palm, left.palmCenter.dot(left.palm) - j.dot(left.palm));
  })];
  let lo = 0, hi = 0.08;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2, o = at.clone().setX(mid);
    if (Math.min(...palmPts.map((p) => blocker(toGun(p, o)))) < 0) lo = mid; else hi = mid;
  }
  const o = at.clone().setX(hi);
  // pistol frame <- hand frame: p_gun = rot * (p_hand - palmCenter) / unit + o
  const handInGun = new THREE.Matrix4().compose(o, rot, new THREE.Vector3(1 / unit, 1 / unit, 1 / unit))
    .multiply(new THREE.Matrix4().makeTranslation(-left.palmCenter.x, -left.palmCenter.y, -left.palmCenter.z));
  const inGun = (p: THREE.Vector3) => p.clone().applyMatrix4(handInGun);
  const pose: HandPose = {};
  for (const f of ['Index', 'Middle', 'Ring', 'Pinky'] as Finger[]) {
    pose[f] = closeOn(left, f, (u) => ({ c: [85 * u, 100 * u, 60 * u] }), (p) => blocker(inGun(p)), (left.fingers[f].radius / unit) * 0.8);
  }
  together(pose, ['Index', 'Middle', 'Ring', 'Pinky']);
  pose.Thumb = { c: [10, 8, 5] };
  return { inGun: handInGun, pose };
}

/** a finger's pose (its first joint's bend and turn, a light curl after it) that brings its tip nearest a point (in
 * the frame toFrame maps to), without going into what dist measures */
function reachFor(rig: HandRig, f: Finger, target: THREE.Vector3, dist: (p: THREE.Vector3) => number, r: number,
  toFrame: (p: THREE.Vector3) => THREE.Vector3, o: { point?: number; c0?: [number, number]; s?: [number, number]; c1?: number[] } = {}): FingerPose {
  let best: FingerPose = { c: [0, 0, 0] }, bestD = Infinity;
  const [c0a, c0b] = o.c0 ?? [-20, 70], [sa, sb] = o.s ?? [-40, 40];
  for (let c0 = c0a; c0 <= c0b; c0 += 5) for (let s = sa; s <= sb; s += 5) for (const c1 of o.c1 ?? [0, 12, 24]) {
    const p: FingerPose = { c: [c0, c1, c1 * 0.6], s };
    const pts = fingerPoints(rig, f, p);
    let d = toFrame(pts[o.point ?? pts.length - 1]).distanceTo(target);
    for (const q of pts.slice(2)) d += Math.max(0, r - dist(q)) * 8;
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

/**
 * A finger closing on something as a hand does: all its joints bend together (the middle one a little faster);
 * a bone that touches stops, with the joints before it, while those after it go on bending; until every bone
 * touches or its joint is fully bent. dist: distance to the thing (pistol frame or whatever the caller maps to),
 * r: how close counts as touching.
 */
const MAX_BEND = [95, 110, 80], SPEED = [1, 1.1, 0.75];
export function grasp(rig: HandRig, f: Finger, s: number, dist: (p: THREE.Vector3) => number, r: number, max = MAX_BEND): FingerPose {
  const c: [number, number, number] = [0, 0, 0], done = [false, false, false];
  const touching = (cc: [number, number, number]) => {
    const pts = fingerPoints(rig, f, { c: cc, s });
    let k = -1;
    for (let b = 0; b < 3; b++) if (dist(pts[1 + 2 * b]) < r || dist(pts[2 + 2 * b]) < r) k = b;
    return k;
  };
  for (let it = 0; it < 200 && done.includes(false); it++) {
    const next: [number, number, number] = [...c];
    for (let j = 0; j < 3; j++) if (!done[j]) next[j] = Math.min(max[j], c[j] + 2.5 * SPEED[j]);
    const k = touching(next);
    if (k < 0) {
      for (let j = 0; j < 3; j++) { c[j] = next[j]; if (c[j] >= max[j]) done[j] = true; }
      continue;
    }
    // that bone and those before it stop where they were; the rest may go on
    for (let j = 0; j <= k; j++) done[j] = true;
    const keep: [number, number, number] = [c[0], c[1], c[2]];
    for (let j = k + 1; j < 3; j++) keep[j] = next[j];
    if (touching(keep) < 0) c.splice(0, 3, ...keep);
    for (let j = 0; j < 3; j++) if (c[j] >= max[j]) done[j] = true;
  }
  return { c, s };
}

function closeOn(rig: HandRig, f: Finger, shape: (u: number) => FingerPose, dist: (p: THREE.Vector3) => number, r: number): FingerPose {
  let lo = 0, hi = 1;
  const hits = (u: number) => fingerPoints(rig, f, shape(u)).slice(2).some((p) => dist(p) < r);
  if (!hits(hi)) return shape(hi);
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (hits(m)) hi = m; else lo = m; }
  return shape(lo);
}

// ------------------------------------------------------------------------------------------ for the Animator
type Turns = [string, THREE.Quaternion][];
/** what the Animator needs to hold the pistol with the hands, per character */
export interface Holding {
  /** the right hand's turn (in its own frame) that keeps the pistol pointing where the arm poses aim it (they were
   * made for the pistol fixed in the hand, before the fingers held it) */
  wrist: THREE.Quaternion;
  /** the left hand's frame in the right hand's when both hold the pistol (aiming) */
  support?: THREE.Matrix4;
  /** finger bones by name and their turns, the same bones in the same order in each pose of a hand */
  right?: { relaxed: Turns; straight: Turns; trigger: Turns; squeeze: Turns };
  left?: { relaxed: Turns; support: Turns; grab: Turns };
}

const RELAXED: HandPose = {
  Index: { c: [10, 14, 8] }, Middle: { c: [12, 18, 10] }, Ring: { c: [14, 20, 10], s: -2 }, Pinky: { c: [16, 22, 12], s: -4 },
  Thumb: { c: [4, 6, 6] },
};
const GRAB: HandPose = {
  Index: { c: [50, 65, 40] }, Middle: { c: [55, 70, 45] }, Ring: { c: [58, 72, 45] }, Pinky: { c: [60, 72, 45] },
  Thumb: { c: [15, 25, 20], r: 30 },
};

/** the Holding of a character: its hands, the grip worked out for them, and where the pistol sat in the right hand
 * before (gripMatrix in anims.ts, which the arm poses aim) */
export function holding(hands: Partial<Record<'Left' | 'Right', HandRig>>, grip: Grip, before: THREE.Matrix4): Holding {
  const rot = (m: THREE.Matrix4) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(m));
  const turns = (rig: HandRig, p: HandPose): Turns => [...fingerQuats(rig, p)].map(([b, q]) => [b.name, q]);
  const out: Holding = { wrist: rot(before).multiply(rot(grip.gun).invert()) };
  if (grip.support) out.support = grip.gun.clone().multiply(grip.support.inGun);
  const R = hands.Right, L = hands.Left;
  if (R) {
    const ix = grip.trigger.Index!;
    const squeeze: HandPose = { ...grip.trigger, Index: { ...ix, c: [ix.c[0] + 6, ix.c[1] + 22, ix.c[2] + 14] } };
    out.right = { relaxed: turns(R, RELAXED), straight: turns(R, grip.straight), trigger: turns(R, grip.trigger), squeeze: turns(R, squeeze) };
  }
  if (L) out.left = { relaxed: turns(L, RELAXED), support: turns(L, grip.support?.pose ?? RELAXED), grab: turns(L, GRAB) };
  return out;
}
