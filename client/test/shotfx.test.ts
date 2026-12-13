import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ShotFx } from '../src/weapon';

describe('ShotFx', () => {
  it('uses the same flashes, streaks and puffs again, shot after shot, and fades every one out', () => {
    const fx = new ShotFx();
    const from = new THREE.Vector3(0, 1.5, 0), to = new THREE.Vector3(0, 1, -20);
    const seen = new Set<THREE.Object3D>(), materials = new Set<THREE.Material>();
    let disposed = 0;
    for (let shot = 0; shot < 30; shot++) {
      fx.shot(from, to, 'world', shot % 2 === 0);
      for (const o of fx.group.children) {
        if (o === fx.light) continue;
        seen.add(o);
        const m = (o as THREE.Mesh).material as THREE.Material;
        if (!materials.has(m)) { materials.add(m); m.addEventListener('dispose', () => disposed++); }
      }
      for (let f = 0; f < 60; f++) fx.update(1 / 60);         // a second: every effect has faded
      expect(fx.count).toBe(0);
      expect(fx.group.children.filter((o) => o !== fx.light)).toHaveLength(0);
    }
    // one shot: a flash, a streak and three puffs; the next shots take the same ones
    expect(seen.size).toBe(5);
    expect(materials.size).toBe(5);
    expect(disposed).toBe(0);
  });

  it('keeps a bounded number of spares after a burst', () => {
    const fx = new ShotFx();
    const from = new THREE.Vector3(0, 1.5, 0), to = new THREE.Vector3(0, 1, -20);
    for (let shot = 0; shot < 100; shot++) fx.shot(from, to, 'player');   // 100 shots in one frame (players together)
    expect(fx.count).toBe(500);
    for (let f = 0; f < 60; f++) fx.update(1 / 60);
    expect(fx.count).toBe(0);
    const spare = (fx as unknown as { spare: Record<string, unknown[]> }).spare;
    for (const k of Object.keys(spare)) expect(spare[k].length).toBeLessThanOrEqual(48);
  });
});
