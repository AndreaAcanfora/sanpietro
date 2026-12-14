import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Animator } from '../src/anims';
import { Lean } from '../src/locomotion';
import { Mode } from '../src/player';
import { rig } from './rig';

const DEG = Math.PI / 180;

describe('the body\'s weight', () => {
  /** facing north (yaw 0): forward is -z */
  const step = (l: Lean, s: number, vx: number, vz: number, face = 0) => {
    const out: { pitch: number; roll: number }[] = [];
    for (let i = 0; i < s * 60; i++) { l.update(1 / 60, vx, vz, face); out.push({ pitch: l.pitch, roll: l.roll }); }
    return out;
  };

  it('leans forwards getting going, settles at a steady jog, and leans back stopping', () => {
    const l = new Lean();
    step(l, 0.5, 0, 0);
    const go = step(l, 1.5, 0, -3.9);
    const peak = Math.max(...go.map((p) => p.pitch));
    expect(peak).toBeGreaterThan(4 * DEG);
    expect(peak).toBeLessThan(12 * DEG);                 // at most 10 degrees, and a little overshoot
    expect(go.findIndex((p) => p.pitch === peak)).toBeLessThan(25);      // within 0.4 s
    expect(Math.abs(go[go.length - 1].pitch)).toBeLessThan(0.5 * DEG);   // steady: upright again
    const stop = step(l, 1.5, 0, 0);
    expect(Math.min(...stop.map((p) => p.pitch))).toBeLessThan(-4 * DEG);
    expect(Math.abs(stop[stop.length - 1].pitch)).toBeLessThan(0.5 * DEG);
  });

  it('leans into a turn: running north then east, to its right', () => {
    const l = new Lean();
    step(l, 1, 0, -3.9);
    const turn = step(l, 0.4, 3.9, 0, 0);
    expect(Math.min(...turn.map((p) => p.roll))).toBeLessThan(-4 * DEG);  // right is negative
    expect(Math.max(...turn.map((p) => p.roll))).toBeLessThan(1 * DEG);
  });

  it('does not lean in the air, and a jump to a new place does not throw it', () => {
    const l = new Lean();
    for (let i = 0; i < 60; i++) l.update(1 / 60, 0, -3.9, 0, false);
    expect(Math.abs(l.pitch)).toBeLessThan(1e-9);
    l.reset();
    expect([l.pitch, l.roll]).toEqual([0, 0]);
  });
});

describe('standing still and looking', () => {
  function body() {
    const m = rig();
    const a = new Animator(new THREE.AnimationMixer(m), { clips: { idle: new THREE.AnimationClip('idle', 1, []) }, walkSpeed: 1.4, runSpeed: 4.5 });
    const run = (s: number, speed = 0) => { for (let i = 0; i < s * 60; i++) a.update(1 / 60, speed, Mode.Ground, 0); m.updateMatrixWorld(true); };
    const q = (n: string) => m.getObjectByName(n)!.getWorldQuaternion(new THREE.Quaternion());
    const yaw = (n: string) => { const f = new THREE.Vector3(0, 0, 1).applyQuaternion(q(n)); return Math.atan2(f.x, f.z) / DEG; };
    return { a, run, q, yaw };
  }

  it('breathes standing still, and not running', () => {
    const { run, q } = body();
    run(1);
    const qs: THREE.Quaternion[] = [];
    for (let i = 0; i < 40; i++) { run(0.1); qs.push(q('Spine01')); }
    const most = Math.max(...qs.map((x) => x.angleTo(qs[0])));
    expect(most).toBeGreaterThan(0.5 * DEG);
    expect(most).toBeLessThan(4 * DEG);
    run(2, 4);                                       // jogging: no breathing layer
    const r0 = q('Spine01'); run(0.6, 4);
    expect(q('Spine01').angleTo(r0)).toBeLessThan(1e-3);
  });

  it('turns the head towards the view, as far as a neck goes, and gives up looking behind', () => {
    const { a, run, yaw } = body();
    a.look.w = 1;
    a.look.yaw = 40 * DEG; run(1.5);
    expect(yaw('Head')).toBeCloseTo(40, -0.5);
    expect(Math.abs(yaw('Spine'))).toBeLessThan(3);  // the shoulders stay
    a.look.yaw = 95 * DEG; run(1.5);
    expect(yaw('Head')).toBeLessThan(72); expect(yaw('Head')).toBeGreaterThan(60);
    a.look.yaw = 170 * DEG; run(1.5);
    expect(Math.abs(yaw('Head'))).toBeLessThan(3);
    a.look.w = 0; a.look.yaw = 40 * DEG; run(1.5);
    expect(Math.abs(yaw('Head'))).toBeLessThan(3);
  });
});
