import { describe, expect, it } from 'vitest';
import { Breakables } from '../src/breakables';
import { Colliders } from '../src/colliders';
import type { Editor } from '../src/editor';
import type { Trees } from '../src/details';

/** a fake editor with one lamp post and one sign standing at known places */
function fakeEditor() {
  const items = [
    { key: 'lamp:100.0,200.0', kind: 'lamp' as const, asset: 'lampione', x: 100, y: 5, z: 200, yaw: 0, height: 5.1, radius: 0.11 },
    { key: 'hero:p1', kind: 'sign' as const, asset: 'sign_stop', x: 120, y: 5, z: 200, yaw: 0, height: 2.55, radius: 0.07 },
  ];
  const tilts = new Map<string, number>();
  const editor = {
    breakablesNear: (x: number, z: number, rad: number) =>
      items.filter((i) => Math.abs(i.x - x) <= rad && Math.abs(i.z - z) <= rad && !tilts.has(i.key)),
    breakablePose: (key: string) => items.find((i) => i.key === key),
    setTilt: (key: string, _dx: number, _dz: number, angle: number) => {
      if (angle <= 0.001) tilts.delete(key); else tilts.set(key, angle);
    },
    isTilted: (key: string) => tilts.has(key),
  };
  return { editor: editor as unknown as Editor, tilts };
}

function fakeTrees() {
  const fallen = new Map<string, number>();
  const trees = {
    nearby: () => [{ key: 'tree:0_0:7', cls: 1, x: 140, y: 5, z: 200, h: 4.5, r: 1.8 }],
    setFallen: (key: string, _dx: number, _dz: number, angle: number) => {
      if (angle <= 0.001) fallen.delete(key); else fallen.set(key, angle);
    },
    setBent: () => {},
  };
  return { trees: trees as unknown as Trees, fallen };
}

const carAt = (x: number, z: number, vz: number) => ({
  id: 'player', x, z, yaw: 0, vx: 0, vz, halfL: 2, halfW: 0.9, dt: 1 / 60,
});

describe('breakables in the world (#342)', () => {
  it('a car at 36 km/h knocks the black lamp over and is slowed, not stopped', () => {
    const { editor, tilts } = fakeEditor();
    const { trees } = fakeTrees();
    const b = new Breakables(editor, trees, new Colliders(), () => 5);
    const shared: string[] = [];
    b.onFallen = (f) => shared.push(f.key);
    const hit = b.checkVehicle(carAt(100, 202.2, -10));
    expect(hit?.outcome.falls).toBe(true);
    expect(hit!.outcome.speedAfter).toBeCloseTo(7.87, 1);
    expect(b.isFallen('lamp:100.0,200.0')).toBe(true);
    expect(shared).toEqual(['lamp:100.0,200.0']);
    // it topples over the next second and comes to rest lying down
    for (let i = 0; i < 240; i++) b.update(1 / 60, [{ x: 100, z: 210 }]);
    expect(tilts.get('lamp:100.0,200.0')).toBeGreaterThan(1.4);
    // the same contact is not counted twice
    expect(b.checkVehicle(carAt(100, 202.2, -10))).toBeNull();
  });

  it('a tap bends the lamp and it springs back, never falling', () => {
    const { editor, tilts } = fakeEditor();
    const { trees } = fakeTrees();
    const b = new Breakables(editor, trees, new Colliders(), () => 5);
    const hit = b.checkVehicle(carAt(100, 202.2, -3));
    expect(hit?.outcome.falls).toBe(false);
    expect(hit!.outcome.bend).toBeGreaterThan(0.02);
    let peak = 0;
    for (let i = 0; i < 240; i++) { b.update(1 / 60, [{ x: 100, z: 210 }]); peak = Math.max(peak, tilts.get('lamp:100.0,200.0') ?? 0); }
    expect(peak).toBeGreaterThan(0.01);
    expect(b.isFallen('lamp:100.0,200.0')).toBe(false);
    expect(tilts.has('lamp:100.0,200.0')).toBe(false);   // upright again
  });

  it('a sign falls easier than a lamp, a small tree between the two', () => {
    const { editor } = fakeEditor();
    const { trees, fallen } = fakeTrees();
    const b = new Breakables(editor, trees, new Colliders(), () => 5);
    expect(b.checkVehicle(carAt(120, 202.2, -3))?.outcome.falls).toBe(true);   // sign at 3 m/s
    expect(b.checkVehicle(carAt(140, 202.2, -5))?.outcome.falls).toBe(true);   // tree at 5 m/s
    expect(fallen.has('tree:0_0:7')).toBe(true);
  });

  it('shared state: a late joiner finds it down, restore puts it back', () => {
    const { editor, tilts } = fakeEditor();
    const { trees } = fakeTrees();
    const b = new Breakables(editor, trees, new Colliders(), () => 5);
    b.applyShared([{ key: 'lamp:100.0,200.0', kind: 'lamp', x: 100, z: 200, dx: 0, dz: -1, at: Date.now() - 60000 }], true);
    expect(b.isFallen('lamp:100.0,200.0')).toBe(true);
    expect(tilts.get('lamp:100.0,200.0')).toBeGreaterThan(1.4);   // already lying, no replay
    b.restore('lamp:100.0,200.0', false);
    expect(b.isFallen('lamp:100.0,200.0')).toBe(false);
    expect(tilts.has('lamp:100.0,200.0')).toBe(false);
  });

  it('the fallen tree leaves a low collider where it lies', () => {
    const { editor } = fakeEditor();
    const { trees } = fakeTrees();
    const colliders = new Colliders();
    const b = new Breakables(editor, trees, colliders, () => 5);
    b.checkVehicle(carAt(140, 202.2, -8));
    for (let i = 0; i < 240; i++) b.update(1 / 60, [{ x: 140, z: 220 }]);
    // a walker at the trunk line is pushed aside; a car circle above it is not walled
    expect(colliders.push(140.2, 197, 5, 0.45)).not.toBeNull();
    expect(colliders.push(140.2, 197, 5.35, 0.9)).toBeNull();
  });
});
