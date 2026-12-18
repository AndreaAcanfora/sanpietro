import { describe, expect, it } from 'vitest';
import { DOCK_S, LEG_S, ferryPoseAt } from '../src/ferry/loop';
import { FerryWake, WAKE_AGES, WAKE_S, bowWaveStrength, wakeAlpha, wakeStrength } from '../src/ferry/wake';

const maxAlpha = (w: FerryWake) => {
  const col = w.mesh.geometry.getAttribute('color');
  let m = 0;
  for (let i = 0; i < col.count; i++) m = Math.max(m, col.getW(i));
  return m;
};

describe('the ferry wake', () => {
  it('is speed-dependent: nothing docked, a whisper manoeuvring, full at sea', () => {
    expect(wakeStrength(0)).toBe(0);
    expect(wakeStrength(0.5)).toBe(0);
    expect(wakeStrength(1.6)).toBeGreaterThan(0);
    expect(wakeStrength(1.6)).toBeLessThan(0.25);       // creeping off the berth
    expect(wakeStrength(11)).toBe(1);
    // the bow wave needs way on forwards: reversing out of the berth makes none
    expect(bowWaveStrength(-2)).toBe(0);
    expect(bowWaveStrength(1)).toBe(0);
    expect(bowWaveStrength(8)).toBe(1);
  });

  it('foam is a V: bright arms and churned middle, clear edges, dissolving with age', () => {
    expect(wakeAlpha(0.74, 2, 11)).toBeGreaterThan(wakeAlpha(0.45, 2, 11));  // the arm of the V
    expect(wakeAlpha(-0.74, 2, 11)).toBeCloseTo(wakeAlpha(0.74, 2, 11));     // both sides alike
    expect(wakeAlpha(0, 2, 11)).toBeGreaterThan(0.2);                        // prop wash astern
    expect(wakeAlpha(1, 2, 11)).toBe(0);                                     // clean edge
    expect(wakeAlpha(0.74, WAKE_S, 11)).toBe(0);                             // fully dissolved
    expect(wakeAlpha(0.74, 30, 11)).toBeLessThan(wakeAlpha(0.74, 5, 11) * 0.4);
    expect(WAKE_AGES[WAKE_AGES.length - 1]).toBe(WAKE_S);
  });

  it('one light mesh: docked invisible, sailing visible, same for a late joiner', () => {
    const w = new FerryWake();
    const pos = w.mesh.geometry.getAttribute('position');
    expect(pos.count).toBeLessThan(300);                 // one ribbon, no particles
    expect(w.mesh.geometry.getIndex()!.count / 3).toBeLessThan(500);

    const docked = ferryPoseAt(120);
    w.update(120, docked.x, docked.z);
    expect(w.mesh.visible).toBe(false);                  // tied up: no foam, no draw call
    expect(maxAlpha(w)).toBe(0);

    const sailing = DOCK_S + 350;                        // at sea speed, outbound
    const pose = ferryPoseAt(sailing);
    w.update(sailing, pose.x, pose.z);
    expect(w.mesh.visible).toBe(true);
    expect(maxAlpha(w)).toBeGreaterThan(0.3);
    // the trail really trails: its far end is hundreds of metres behind the stern
    let farthest = 0;
    for (let i = 0; i < pos.count; i++)
      farthest = Math.max(farthest, Math.hypot(pos.getX(i) - pose.x, pos.getZ(i) - pose.z));
    expect(farthest).toBeGreaterThan(250);
    expect(farthest).toBeLessThan(700);

    // a pure function of the clock: another client, cycles later, draws the identical wake
    const w2 = new FerryWake();
    w2.update(sailing + LEG_S * 4, pose.x, pose.z);
    const pos2 = w2.mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      expect(pos2.getX(i)).toBeCloseTo(pos.getX(i), 4);
      expect(pos2.getZ(i)).toBeCloseTo(pos.getZ(i), 4);
    }
  });

  it('manoeuvring into the berth leaves only a faint trace', () => {
    const w = new FerryWake();
    const docking = LEG_S - 60;
    const pose = ferryPoseAt(docking);
    w.update(docking, pose.x, pose.z);
    const faint = maxAlpha(w);
    const sailing = DOCK_S + 350, sp = ferryPoseAt(sailing);
    w.update(sailing, sp.x, sp.z);
    expect(faint).toBeLessThan(maxAlpha(w) * 0.75);
  });
});
