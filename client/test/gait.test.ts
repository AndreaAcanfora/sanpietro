import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Animator } from '../src/anims';
import { clipGait, stanceSpeed } from '../src/characters';
import { Mode } from '../src/player';
import { rig } from './rig';

/**
 * An in-place gait for the rig's left foot: planted for the first half of its cycle (from `phase`), moving back over
 * `stride` metres, then swung forward 12 cm up. Ground speed: stride / (duration / 2).
 */
function gait(name: string, duration: number, stride: number, phase: number): THREE.AnimationClip {
  const n = 96, times: number[] = [], values: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (duration * i) / n, u = ((i / n - phase) % 1 + 1) % 1;
    let y = 0, z: number;
    if (u < 0.5) z = stride / 2 - (u / 0.5) * stride;                       // planted, moving back
    else { const s = (u - 0.5) / 0.5; z = -stride / 2 + s * stride; y = 0.12 * Math.sin(Math.PI * s); }
    times.push(t); values.push(0, -0.42 + y, z);
  }
  return new THREE.AnimationClip(name, duration, [new THREE.VectorKeyframeTrack('LeftFoot.position', times, values)]);
}

describe('a clip\'s ground speed', () => {
  it('is how fast the planted foot moves, not the fastest the foot ever moves near the ground', () => {
    // 1.4 m/s planted for half the cycle; lifting off it skims the ground fast for a few samples
    const n = 100, dt = 0.01, zs: number[] = [], ys: number[] = [];
    for (let i = 0; i < n; i++) {
      if (i < 50) { zs.push(0.35 - i * dt * 1.4); ys.push(0); }
      else if (i < 54) { zs.push(0.35 - 50 * dt * 1.4 - (i - 49) * dt * 6); ys.push(0.004); }
      else { zs.push(-0.35 + ((i - 54) / 46) * 0.7); ys.push(0.1); }
    }
    expect(stanceSpeed(zs, ys, dt)).toBeCloseTo(1.4, 2);
  });

  it('and where the left foot lands, read from the clip of a model', () => {
    const m = rig(), mixer = new THREE.AnimationMixer(m);
    const g = clipGait(m, gait('walk', 1, 0.7, 0.25), mixer);
    expect(g.speed).toBeCloseTo(1.4, 1);
    expect(g.phase).toBeCloseTo(0.25, 1);
  });
});

describe('walking and running', () => {
  /** a character on the rig with a walk (1 s, 0.7 m: 1.4 m/s) and a run (0.6 s, 1.35 m: 4.5 m/s), out of step */
  function body() {
    const m = rig(), mixer = new THREE.AnimationMixer(m);
    const walk = gait('walk', 1, 0.7, 0.1), run = gait('run', 0.6, 1.35, 0.6);
    const w = clipGait(m, walk, mixer), r = clipGait(m, run, mixer);
    const a = new Animator(new THREE.AnimationMixer(m), {
      clips: { idle: new THREE.AnimationClip('idle', 1, []), walk, run },
      walkSpeed: w.speed, runSpeed: r.speed, walkPhase: w.phase, runPhase: r.phase,
    });
    const foot = m.getObjectByName('LeftFoot')!;
    /** at this speed for a while, then: how fast the planted foot moves back (the median while it is down) */
    const planted = (speed: number) => {
      for (let i = 0; i < 240; i++) a.update(1 / 120, speed, Mode.Ground, 0);
      const zs: number[] = [], ys: number[] = [], p = new THREE.Vector3();
      for (let i = 0; i < 240; i++) { a.update(1 / 120, speed, Mode.Ground, 0); m.updateMatrixWorld(true); foot.getWorldPosition(p); zs.push(p.z); ys.push(p.y); }
      return stanceSpeed(zs, ys, 1 / 120);
    };
    return { planted };
  }

  it('keeps the planted foot under the body from a slow walk to a sprint: the feet do not slide', () => {
    const { planted } = body();
    for (const v of [1, 1.4, 2.5, 3.9, 6, 10.2]) expect(planted(v), `${v} m/s`).toBeCloseTo(v, 0);
    for (const v of [1, 3.9, 10.2]) expect(Math.abs(planted(v) - v) / v, `${v} m/s`).toBeLessThan(0.06);
  });
});
