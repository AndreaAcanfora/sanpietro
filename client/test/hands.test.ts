import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { FINGERS, rigFingers, type HandRig } from '../src/fingers';
import { fingerPoints, gripDist, holding, solveGrip, TRIGGER_AT, type Grip } from '../src/hold';
import { Animator, EMOTES, extraClips, gripMatrix, restOf } from '../src/anims';
import { CHARACTERS } from '../src/characters';
import { Mode } from '../src/player';
import { loadGlb } from './glb';

const file = (f: string) => new URL(`../public/characters/${f}`, import.meta.url);
const FILES = CHARACTERS.flatMap((c) => [c.lite, c.hd]);
const along = (h: HandRig, v: THREE.Vector3) => v.dot(h.thumbSide);

describe('finger bones from the shape of the hands', () => {
  for (const f of FILES) {
    it(`${f}: both hands, five fingers each, in their places`, () => {
      const m = loadGlb(file(f));
      const meshes: THREE.SkinnedMesh[] = [];
      m.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); });
      const before = meshes[0].skeleton.bones.length;
      const hands = rigFingers(m);
      for (const side of ['Right', 'Left'] as const) {
        const h = hands[side]!;
        expect(h, side).toBeDefined();
        // a frame: along the hand, out of the palm, towards the thumb; the palm's side follows from the hand's side
        expect(Math.abs(h.axis.dot(h.palm)) + Math.abs(h.axis.dot(h.thumbSide)) + Math.abs(h.palm.dot(h.thumbSide))).toBeLessThan(1e-6);
        const thumbFromAxis = side === 'Right' ? h.axis.clone().cross(h.palm) : h.palm.clone().cross(h.axis);
        expect(thumbFromAxis.dot(h.thumbSide)).toBeGreaterThan(0.999);
        for (const fg of FINGERS) {
          const r = h.fingers[fg];
          expect(r.bones.map((b) => b.name)).toEqual([1, 2, 3].map((k) => `${side}Hand${fg}${k}`));
          expect(r.bones[0].parent).toBe(h.hand);
          expect(r.length / h.size, `${side} ${fg} length`).toBeGreaterThan(0.25);
          expect(r.length / h.size, `${side} ${fg} length`).toBeLessThan(0.75);
          expect(r.radius / h.size).toBeGreaterThan(0.015);
          expect(r.radius / h.size).toBeLessThan(0.12);
        }
        // little finger, ring, middle, index across the hand towards the thumb, knuckles and tips alike
        const row = (['Pinky', 'Ring', 'Middle', 'Index'] as const).map((fg) => h.fingers[fg]);
        for (let k = 1; k < 4; k++) {
          expect(along(h, row[k].joints[0])).toBeGreaterThan(along(h, row[k - 1].joints[0]));
          expect(along(h, row[k].tip)).toBeGreaterThan(along(h, row[k - 1].tip));
        }
        // the middle finger is the longest reach; the thumb starts deep in the palm
        expect(h.fingers.Middle.tip.dot(h.axis)).toBeGreaterThan(h.fingers.Pinky.tip.dot(h.axis));
        expect(h.fingers.Thumb.joints[0].dot(h.axis)).toBeLessThan(h.fingers.Index.joints[0].dot(h.axis) - 0.2 * h.size);
      }
      // the bones are in the skeleton, and every finger moves some skin (the thumb's middle bone is short on some
      // hands: its last one counts); the weights still add up to one
      const sk = meshes[0].skeleton;
      expect(sk.bones.length).toBe(before + 30);
      const g = meshes[0].geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
      const owned = new Map<string, number>();
      for (let i = 0; i < si.count; i++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          sum += w;
          if (w > 0.5) { const n = sk.bones[si.getComponent(i, k)].name; owned.set(n, (owned.get(n) ?? 0) + 1); }
        }
        if (sum > 0) expect(Math.abs(sum - 1)).toBeLessThan(1e-3);
      }
      for (const side of ['Right', 'Left']) for (const fg of FINGERS) expect(owned.get(`${side}Hand${fg}${fg === 'Thumb' ? 3 : 2}`) ?? 0, `${side} ${fg}`).toBeGreaterThan(4);
      // once is enough; a copy of the model has the bones too
      expect(rigFingers(m)).toEqual({});
      expect(clone(m).getObjectByName('LeftHandPinky3')).toBeDefined();
    });
  }
});

/** a character rigged, with its grip worked out */
function gripped(f: string) {
  const m = loadGlb(file(f));
  const hands = rigFingers(m);
  m.updateMatrixWorld(true);
  const unit = 1 / m.getObjectByName('RightHand')!.getWorldScale(new THREE.Vector3()).x;
  return { m, hands, unit, grip: solveGrip(hands.Right!, hands.Left, unit) };
}

describe('the pistol held with the fingers', () => {
  for (const f of FILES) {
    it(`${f}: the fingers wrap the grip, the index finds the trigger, the left hand comes round`, () => {
      const { hands, unit, grip } = gripped(f);
      const R = hands.Right!;
      const toGun = new THREE.Matrix4().copy(grip.gun).invert();
      const inGun = (p: THREE.Vector3) => p.clone().applyMatrix4(toGun);
      expect(new THREE.Vector3().setFromMatrixScale(grip.gun).x).toBeCloseTo(unit, 3);
      for (const fg of ['Middle', 'Ring', 'Pinky'] as const) {
        const p = grip.trigger[fg]!;
        expect(p.c[0] + p.c[1] + p.c[2], fg).toBeGreaterThan(60);                // bent round it
        const pts = fingerPoints(R, fg, p).map(inGun);
        // touching it, not through it, and round it: the tip past the grip's front
        expect(Math.min(...pts.slice(2).map(gripDist)), fg).toBeLessThan(0.022);
        expect(Math.min(...pts.slice(2).map(gripDist)), fg).toBeGreaterThan(-0.012);
        expect(pts.at(-1)!.x, fg).toBeGreaterThan(-0.012);
      }
      // aimed, the index's last bone on the trigger; off it, the index lies straighter than the others
      const ix = fingerPoints(R, 'Index', grip.trigger.Index!).map(inGun);
      expect(ix[5].distanceTo(TRIGGER_AT)).toBeLessThan(0.025);
      expect(grip.straight.Index!.c[1]).toBeLessThan(grip.trigger.Middle!.c[1]);
      // the left hand's palm on the left of the pistol, its fingers bent
      const s = grip.support!;
      expect(s).toBeDefined();
      expect(hands.Left!.palmCenter.clone().applyMatrix4(s.inGun).x).toBeGreaterThan(0);
      expect(s.pose.Middle!.c[0]).toBeGreaterThan(15);
    });
  }
});

describe('holding the pistol in the animations', () => {
  /** a real character as the game makes it, its gun in the hand, the animator with the hands */
  function armed(f = 'player.glb') {
    const m = loadGlb(file(f));
    const hands = rigFingers(m);
    m.updateMatrixWorld(true);
    const unit = 1 / m.getObjectByName('RightHand')!.getWorldScale(new THREE.Vector3()).x;
    const solved: Grip = solveGrip(hands.Right!, hands.Left, unit);
    const rest = restOf(m);
    const clips: Record<string, THREE.AnimationClip> = { idle: new THREE.AnimationClip('idle', 1, []) };
    for (const c of extraClips(m)) clips[c.name] = c;
    const hold = holding(hands, solved, gripMatrix(m, rest));
    const gun = new THREE.Object3D(); gun.matrixAutoUpdate = false; gun.matrix.copy(solved.gun);
    m.getObjectByName('RightHand')!.add(gun);
    const a = new Animator(new THREE.AnimationMixer(m), { clips, walkSpeed: 1.4, runSpeed: 4, rest, hold });
    const run = (s: number) => { for (let i = 0; i < Math.max(1, s * 60); i++) a.update(1 / 60, 0, Mode.Ground, 0); m.updateMatrixWorld(true); };
    const dir = () => new THREE.Vector3(0, 0, 1).applyQuaternion(gun.getWorldQuaternion(new THREE.Quaternion()));
    const q = (n: string) => m.getObjectByName(n)!.quaternion.clone();
    const turn = (list: [string, THREE.Quaternion][] | undefined, n: string) => list!.find(([b]) => b === n)![1];
    return { m, a, run, dir, q, hold, turn };
  }

  it('aimed: the barrel ahead, the index on the trigger, the left hand on the right one', () => {
    const { m, a, run, dir, q, hold, turn } = armed();
    a.combat.gun = true; a.combat.aim = 1; run(1);
    expect(dir().z).toBeGreaterThan(0.95);
    expect(Math.abs(Math.asin(dir().y))).toBeLessThan(8 * Math.PI / 180);
    expect(q('RightHandIndex2').angleTo(turn(hold.right?.trigger, 'RightHandIndex2'))).toBeLessThan(1e-3);
    expect(q('RightHandMiddle1').angleTo(turn(hold.right?.trigger, 'RightHandMiddle1'))).toBeLessThan(1e-3);
    expect(q('LeftHandMiddle2').angleTo(turn(hold.left?.support, 'LeftHandMiddle2'))).toBeLessThan(1e-3);
    // the left hand where the grip puts it (it reaches from the shoulder: a few cm at most)
    const want = new THREE.Vector3().setFromMatrixPosition(m.getObjectByName('RightHand')!.matrixWorld.clone().multiply(hold.support!));
    const lh = m.getObjectByName('LeftHand')!.getWorldPosition(new THREE.Vector3());
    expect(lh.distanceTo(want)).toBeLessThan(0.03);
    // a shot: the index squeezes, and the hands stay together through the kick
    a.fire(); run(1 / 30);
    expect(q('RightHandIndex2').angleTo(turn(hold.right?.relaxed, 'RightHandIndex2')))
      .toBeGreaterThan(turn(hold.right?.trigger, 'RightHandIndex2').angleTo(turn(hold.right?.relaxed, 'RightHandIndex2')));
    const want2 = new THREE.Vector3().setFromMatrixPosition(m.getObjectByName('RightHand')!.matrixWorld.clone().multiply(hold.support!));
    expect(m.getObjectByName('LeftHand')!.getWorldPosition(new THREE.Vector3()).distanceTo(want2)).toBeLessThan(0.03);
  });

  it('low and ready the index lies along the frame; without the pistol the hands relax; reloading the left hand grabs', () => {
    const { a, run, q, hold, turn } = armed();
    a.combat.gun = true; a.combat.aim = 0; run(1);
    expect(q('RightHandIndex1').angleTo(turn(hold.right?.straight, 'RightHandIndex1'))).toBeLessThan(1e-3);
    expect(q('RightHandRing2').angleTo(turn(hold.right?.straight, 'RightHandRing2'))).toBeLessThan(1e-3);
    a.reload(2); run(1);                                       // halfway: the new magazine in the left hand
    expect(q('LeftHandMiddle2').angleTo(turn(hold.left?.grab, 'LeftHandMiddle2'))).toBeLessThan(0.05);
    run(2);
    a.combat.gun = false; run(1);
    expect(q('RightHandRing2').angleTo(turn(hold.right?.relaxed, 'RightHandRing2'))).toBeLessThan(1e-3);
    expect(q('LeftHandMiddle2').angleTo(turn(hold.left?.relaxed, 'LeftHandMiddle2'))).toBeLessThan(1e-3);
  });

  it('during an emote the fingers relax, pistol or not', () => {
    const { a, run, q, hold, turn } = armed();
    a.combat.gun = true; a.combat.aim = 1; run(1);
    expect(q('RightHandIndex2').angleTo(turn(hold.right?.trigger, 'RightHandIndex2'))).toBeLessThan(1e-3);
    a.setEmote(EMOTES.wave, 1); run(1);
    expect(q('RightHandIndex2').angleTo(turn(hold.right?.relaxed, 'RightHandIndex2'))).toBeLessThan(0.05);
    expect(q('RightHandRing2').angleTo(turn(hold.right?.relaxed, 'RightHandRing2'))).toBeLessThan(0.05);
    expect(q('LeftHandMiddle2').angleTo(turn(hold.left?.relaxed, 'LeftHandMiddle2'))).toBeLessThan(0.05);
  });

  it('the wrist turns little for the new grip on every character', () => {
    for (const f of FILES) {
      const { m, hands, grip } = gripped(f);
      const h = holding(hands, grip, gripMatrix(m, restOf(m)));
      expect(2 * Math.acos(Math.min(1, Math.abs(h.wrist.w))) * 180 / Math.PI, f).toBeLessThan(45);
    }
  });
});
