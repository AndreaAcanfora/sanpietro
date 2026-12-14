import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Animator } from '../src/anims';
import { carry, legYawFrom, LEG_MAX } from '../src/locomotion';
import { Mode } from '../src/player';
import { rig } from './rig';

const DEG = Math.PI / 180;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const JOG = 3.9, SPRINT = 10.2;

describe('how the body carries a walk', () => {
  const view = 0.4;                                   // any view: everything is relative to it
  const at = (deg: number, speed = JOG, aim = false, back = false) => carry(view, view + deg * DEG, speed, aim, back);
  const rel = (a: number) => wrap(a - view) / DEG;

  it('forwards: shoulders and legs towards the view', () => {
    const c = at(0);
    expect(rel(c.face)).toBeCloseTo(0, 6); expect(rel(c.legs)).toBeCloseTo(0, 6); expect(c.back).toBe(false);
  });

  it('diagonally and sideways: the legs go the way, the shoulders turn a third of it', () => {
    const d = at(45);
    expect(rel(d.legs)).toBeCloseTo(45, 6);
    expect(rel(d.face)).toBeGreaterThan(10); expect(rel(d.face)).toBeLessThan(20);
    const s = at(-90);
    expect(rel(s.legs)).toBeCloseTo(-90, 6);
    expect(rel(s.face)).toBeLessThan(-25); expect(rel(s.face)).toBeGreaterThan(-40);   // the chest still towards the view
    expect(s.back).toBe(false);
  });

  it('backwards: a backpedal, the chest towards the view, legs stepping back', () => {
    const b = at(180);
    expect(b.back).toBe(true);
    expect(rel(b.face)).toBeCloseTo(0, 6);
    expect(rel(b.legs)).toBeCloseTo(0, 6);             // the legs face the view and the walk runs backwards
    const bd = at(140);
    expect(bd.back).toBe(true);
    expect(rel(bd.legs)).toBeCloseTo(-40, 6);
  });

  it('does not flicker between forwards and backwards at the edge', () => {
    expect(at(105, JOG, false, false).back).toBe(false);
    expect(at(105, JOG, false, true).back).toBe(true);
    expect(at(90, JOG, false, true).back).toBe(false);
  });

  it('sprinting, the whole body turns where it runs, even backwards', () => {
    for (const deg of [90, -135, 180]) {
      const c = at(deg, SPRINT);
      expect(c.back).toBe(false);
      expect(Math.abs(wrap(c.face - (view + deg * DEG)))).toBeLessThan(1e-6);
      expect(Math.abs(wrap(c.legs - (view + deg * DEG)))).toBeLessThan(1e-6);
    }
  });

  it('aiming, the shoulders face the aim and the legs turn under them, backwards past 105 degrees', () => {
    const s = at(90, JOG, true);
    expect(rel(s.face)).toBeCloseTo(0, 6);
    expect(rel(s.legs)).toBeCloseTo(75, 6);
    const b = at(150, JOG, true);
    expect(b.back).toBe(true);
    expect(rel(b.legs)).toBeCloseTo(-30, 6);
  });

  it('never twists the legs more than the body allows, whatever the way and speed', () => {
    for (let deg = -180; deg <= 180; deg += 5) for (const v of [1, JOG, 6, 7, SPRINT]) for (const back of [false, true]) {
      const c = at(deg, v, false, back);
      expect(Math.abs(wrap(c.legs - c.face))).toBeLessThanOrEqual(LEG_MAX + 1e-9);
      expect(Math.abs(legYawFrom(c.face, c))).toBeLessThanOrEqual(LEG_MAX + 1e-9);
    }
  });
});

describe('the twist in the body', () => {
  it('turns the pelvis and legs, and spreads the way back up the spine: the shoulders stay', () => {
    const m = rig();
    const a = new Animator(new THREE.AnimationMixer(m), { clips: { idle: new THREE.AnimationClip('idle', 1, []) }, walkSpeed: 1.4, runSpeed: 4.5 });
    a.combat.legYaw = 60 * DEG;                       // no gun: the legs turn all the same
    for (let i = 0; i < 60; i++) a.update(1 / 60, 3, Mode.Ground, 0);
    m.updateMatrixWorld(true);
    const yaw = (n: string) => { const f = new THREE.Vector3(0, 0, 1).applyQuaternion(m.getObjectByName(n)!.getWorldQuaternion(new THREE.Quaternion())); return Math.atan2(f.x, f.z) / DEG; };
    expect(yaw('Hips')).toBeCloseTo(60, 0);
    expect(yaw('LeftUpLeg')).toBeCloseTo(60, 0);
    expect(Math.abs(yaw('Spine'))).toBeLessThan(1);   // shoulders where the body faces
    expect(yaw('Spine02')).toBeLessThan(55); expect(yaw('Spine02')).toBeGreaterThan(yaw('Spine01'));   // the turn undone a bit at a time
    expect(yaw('Spine01')).toBeGreaterThan(5);
  });
});
