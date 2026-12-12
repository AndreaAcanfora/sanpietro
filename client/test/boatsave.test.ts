import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { cleanBoat } from '../src/boatsave';
import type { DrivableBoat, GozzoDrive as Drive } from '../src/boat';

describe('cleanBoat', () => {
  it('keeps a boat left somewhere, only its known fields', () => {
    expect(cleanBoat({ id: 'gozzo-3', x: 3500.5, z: -700.25, yaw: -1.2, more: 1 })).toEqual({ id: 'gozzo-3', x: 3500.5, z: -700.25, yaw: -1.2 });
    expect(cleanBoat({ id: 'peschereccio-0', x: 1, z: 2, yaw: 0 })).toBeDefined();
  });
  it('refuses anything else', () => {
    for (const b of [null, 'x', { id: 'Gozzo-3', x: 1, z: 2, yaw: 0 }, { id: 'gozzo', x: 1, z: 2, yaw: 0 }, { id: 'gozzo-1', x: NaN, z: 2, yaw: 0 },
      { id: 'gozzo-1', x: 1e9, z: 2, yaw: 0 }, { id: 'gozzo-1', x: 1, z: '2', yaw: 0 }, { id: 'a'.repeat(20) + '-1', x: 1, z: 2, yaw: 0 }])
      expect(cleanBoat(b)).toBeUndefined();
  });
});

// GozzoDrive builds its buttons in the page: a page with just enough of it
const handlers = new Map<string, (e: unknown) => void>();
beforeAll(() => {
  const el = () => ({ style: {} as Record<string, string>, append() {}, onclick: null, textContent: '' });
  Object.assign(globalThis, {
    document: { createElement: el, body: { append() {} }, hidden: false },
    addEventListener: (t: string, f: (e: unknown) => void) => handlers.set(t, f),
    // the engine's sound
    AudioContext: class {
      currentTime = 0; destination = {};
      resume() { return Promise.resolve(); }
      createOscillator() { return { type: '', frequency: { value: 0 }, connect: (n: unknown) => n, start() {} }; }
      createBiquadFilter() { return { type: '', frequency: { value: 0 }, connect: (n: unknown) => n }; }
      createGain() { return { gain: { value: 0, linearRampToValueAtTime() {} }, connect: (n: unknown) => n }; }
    },
  });
});

describe('GozzoDrive: boats left where they stop', () => {
  // the sea everywhere, with a quay north of z = 0 (1.2 m high) and a low one east of x = 100 (0.6 m)
  const ground = (x: number, z: number) => (z < 0 ? 1.2 : x > 100 ? 0.6 : -3);
  const make = async () => {
    const { Gozzo, GozzoDrive } = await import('../src/boat');
    // both berths stern to the quay north (yaw pi: the bow points south); the second one was left in open water
    const a = new Gozzo({ x: 0, z: 7.1, yaw: Math.PI }, 1.2, 'gozzo-0'), b = new Gozzo({ x: 30, z: 7.1, yaw: Math.PI }, 1.2, 'gozzo-1');
    const left: { id: string; x: number; z: number }[] = [], openings: unknown[][] = [];
    const player = { pos: new THREE.Vector3(0, 3, 30), yaw: 0, stick: { x: 0, y: 0 } };
    const drive = new GozzoDrive([a, b], {
      player, camera: new THREE.PerspectiveCamera(), heightAt: ground, quayAt: ground, sync: () => {},
      left: (bb: DrivableBoat) => left.push({ id: bb.name, x: bb.at.x, z: bb.at.z }), openings: (o) => openings.push(o),
    });
    drive.place([{ id: 'gozzo-1', x: 40, z: 40, yaw: 0 }]);
    return { a, b, drive, left, openings, player };
  };
  const priv = (d: Drive) => d as unknown as { toggle(): void; boat: DrivableBoat; speed: number };

  it('the passerellas: the moored one lies on the quay, the one at sea has none', async () => {
    const { a, b, drive, openings } = await make();
    for (let i = 0; i < 60; i++) drive.update(0.05);
    expect(a.passerella.down).toBe(true);
    expect(b.passerella.up).toBe(1);
    expect(openings.at(-1)).toHaveLength(1);                    // the quay's edge opens under one passerella
  });
  it('stepping off: she coasts to a stop, then she is saved where she lies, once', async () => {
    const { b, drive, left } = await make();
    const d = priv(drive);
    d.boat = b; d.toggle();                                     // at the helm of the one at sea
    expect(drive.driving).toBe(true);
    d.speed = 4;
    d.toggle();                                                 // step off under way
    for (let i = 0; i < 20; i++) drive.update(0.05);
    expect(left).toHaveLength(0);                               // still coasting
    expect(b.at.z).toBeLessThan(40);                            // ahead is -z
    for (let i = 0; i < 1200 && !left.length; i++) drive.update(0.05);
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ id: 'gozzo-1', x: b.at.x, z: b.at.z });
    for (let i = 0; i < 100; i++) drive.update(0.05);
    expect(left).toHaveLength(1);
  });
  it('closing the page at the helm saves her too', async () => {
    const { b, drive, left } = await make();
    const d = priv(drive);
    d.boat = b; d.toggle();
    (globalThis.document as unknown as { hidden: boolean }).hidden = true;
    handlers.get('visibilitychange')!({});
    (globalThis.document as unknown as { hidden: boolean }).hidden = false;
    expect(left.at(-1)?.id).toBe('gozzo-1');
  });
  it('where the others left them; the full list sends the rest back to their berths', async () => {
    const { a, b, drive } = await make();
    drive.place([{ id: 'gozzo-0', x: 120, z: 5, yaw: 0.3 }]);
    expect(a.at).toEqual({ x: 120, z: 5, yaw: 0.3 });
    drive.place([{ id: 'gozzo-1', x: 50, z: 50, yaw: 1 }], true);
    expect(b.at).toEqual({ x: 50, z: 50, yaw: 1 });
    expect(a.at).toEqual(a.home);
  });
  it('left by another quay, her passerella rests on it (a lower one here)', async () => {
    const { a, drive } = await make();
    // stern to the low quay east of x = 100: yaw pi/2 points the bow west, the stern east
    drive.place([{ id: 'gozzo-0', x: 100 - 5.55 - 1.0, z: 30, yaw: Math.PI / 2 }]);
    expect(drive.quayAstern(a)).toBeCloseTo(0.6);
    for (let i = 0; i < 60; i++) drive.update(0.05);
    expect(a.passerella.down).toBe(true);
    expect(a.passerella.quay).toBeCloseTo(0.6);
    // in open water: none, and it stays raised
    drive.place([{ id: 'gozzo-0', x: 60, z: 30, yaw: Math.PI / 2 }]);
    expect(drive.quayAstern(a)).toBeNaN();
    for (let i = 0; i < 60; i++) drive.update(0.05);
    expect(a.passerella.up).toBe(1);
  });
});
