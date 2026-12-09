import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { cleanCar, cleanLeft, rider, seatRoot, STEP, STEP_TIME, stepsIn, stepsOut, stepsRestart, STEPS_OUT, type Side, type Step } from '../src/car/steal';
import { carToWorld, cluster } from '../src/car/fleet';
import type { CarSpec } from '../src/car/physics';

const specs = JSON.parse(readFileSync(new URL('../../assets/cars/cars.json', import.meta.url), 'utf8')) as Record<string, CarSpec>;
const HIPS: [number, number, number] = [0, 0.95, 0.01];

describe('getting into a car and out', () => {
  it('smashes the window and hot-wires only when needed', () => {
    expect(stepsIn(false, false)).toEqual([STEP.smash, STEP.open, STEP.enter, STEP.close, STEP.hotwire, STEP.crank, STEP.drive]);
    expect(stepsIn(true, true)).toEqual([STEP.open, STEP.enter, STEP.close, STEP.crank, STEP.drive]);
    expect(STEPS_OUT).toEqual([STEP.outOpen, STEP.exit, STEP.outClose]);
    // by the passenger's door: over to the driver's seat after shutting it; out that way: back over first
    expect(stepsIn(false, false, 'r')).toEqual([STEP.smash, STEP.open, STEP.enter, STEP.close, STEP.slide, STEP.hotwire, STEP.crank, STEP.drive]);
    expect(stepsOut('r')).toEqual([STEP.outSlide, STEP.outOpen, STEP.exit, STEP.outClose]);
  });

  it('restarting the engine (🔑 / I) cranks back into driving, never out of the car', () => {
    // regression: ignition() used to enter crank with an empty queue, so a successful restart
    // shifted undefined in next() and left the car, stranding the seated driver with no exit button
    expect(stepsRestart()).toEqual([STEP.crank, STEP.drive]);
    const queue = stepsRestart();
    expect(queue.shift()).toBe(STEP.crank);   // ignition(): next() starts the crank
    expect(queue.shift()).toBe(STEP.drive);   // crank succeeds: next() returns to driving, not leave()
    expect(queue).toEqual([]);
    // and getting out after a restart is still the usual sequence from the driving seat
    expect(stepsOut()).toEqual([STEP.outOpen, STEP.exit, STEP.outClose]);
  });

  for (const [kind, s] of Object.entries(specs)) {
    it(`${kind}: by the passenger's door, the mirror image, then over to the wheel without jumps`, () => {
      const at = (st: Step, t: number, side: Side = 'r') => rider(s, HIPS, st, t, side);
      const close = (a: { pos: number[]; yaw: number }, b: { pos: number[]; yaw: number }) => {
        expect(Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2])).toBeLessThan(0.02);
        expect(Math.abs(Math.atan2(Math.sin(a.yaw - b.yaw), Math.cos(a.yaw - b.yaw)))).toBeLessThan(0.02);
      };
      for (const order of [[...stepsIn(false, false, 'r'), ...stepsOut('r')], [...stepsIn(true, true, 'r'), ...stepsOut('l')], [...stepsIn(true, true, 'l'), ...stepsOut('r')]]) {
        const d = order.indexOf(STEP.drive);
        const sideOf = (i: number): Side => (i < d ? (order.includes(STEP.slide) ? 'r' : 'l') : (order.includes(STEP.outSlide) ? 'r' : 'l'));
        for (let i = 0; i + 1 < order.length; i++) {
          if (order[i] === STEP.drive) continue;
          close(at(order[i], STEP_TIME[order[i]] ?? 0, sideOf(i)), at(order[i + 1], 0, sideOf(i + 1)));
        }
        close(at(STEP.drive, 1, sideOf(d)), at(order[d + 1], 0, sideOf(d + 1)));
      }
      // the mirror image of the driver's side, on the right: standing at the stand point mirrored, facing the car
      const l = rider(s, HIPS, STEP.open, 0.4, 'l'), r = at(STEP.open, 0.4);
      expect(r.pos).toEqual([-l.pos[0], l.pos[1], l.pos[2]]);
      expect(r.yaw).toBeCloseTo(-l.yaw, 9);
      expect(r).toMatchObject({ side: 'r', clip: 'car_open_r', left: 'handle', right: undefined });
      expect(r.wl).toBeCloseTo(l.wr, 9);
      expect(at(STEP.smash, 0).pos).toEqual([-s.stand[0], 0, s.stand[2]]);
      // in the passenger's seat no hand on the wheel; across the car to the driver's seat, up over the gear lever
      expect(at(STEP.close, 0.65)).toMatchObject({ left: undefined });
      expect(at(STEP.close, 0).pos[0]).toBeCloseTo(-seatRoot(s, HIPS)[0], 9);
      const mid = at(STEP.slide, 0.75);
      expect(Math.abs(mid.pos[0])).toBeLessThan(0.1);
      expect(mid.pos[1]).toBeGreaterThan(seatRoot(s, HIPS)[1] + 0.07);
      expect(at(STEP.slide, STEP_TIME[STEP.slide]!)).toMatchObject({ left: 'wheel', wl: 1, door: 0 });
      // the passenger's door opens and shuts, the driver's stays shut
      expect(at(STEP.open, STEP_TIME[STEP.open]!).door).toBeCloseTo(1, 5);
      expect(at(STEP.close, STEP_TIME[STEP.close]!).door).toBeCloseTo(0, 5);
    });
  }

  for (const [kind, s] of Object.entries(specs)) {
    it(`${kind}: the body goes on from one step to the next without jumps, the door opens and shuts`, () => {
      const end = (st: Step) => rider(s, HIPS, st, STEP_TIME[st] ?? 0);
      const start = (st: Step) => rider(s, HIPS, st, 0);
      const close = (a: { pos: number[]; yaw: number }, b: { pos: number[]; yaw: number }) => {
        expect(Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2])).toBeLessThan(0.02);
        expect(Math.abs(a.yaw - b.yaw)).toBeLessThan(0.02);
      };
      const order = [...stepsIn(false, false), ...STEPS_OUT];
      for (let i = 0; i + 1 < order.length; i++) {
        if (order[i] === STEP.drive) continue;
        close(end(order[i]), start(order[i + 1]));
      }
      close(end(STEP.drive), start(STEP.outOpen));
      // standing by the door at the start and at the end, facing the car; seated facing forward
      expect(start(STEP.smash).pos).toEqual([s.stand[0], 0, s.stand[2]]);
      close(end(STEP.outClose), start(STEP.smash));
      expect(rider(s, HIPS, STEP.drive, 1).yaw).toBeCloseTo(Math.PI, 6);
      expect(rider(s, HIPS, STEP.drive, 1).pos).toEqual(seatRoot(s, HIPS));
      // the hips on the seat: the root below it by the hips' height
      expect(seatRoot(s, HIPS)[1]).toBeCloseTo(s.seat[1] - 0.95, 6);
      // the door: shut, opened, shut again from inside; opened from inside, shut from outside
      expect(start(STEP.open).door).toBe(0);
      expect(end(STEP.open).door).toBeCloseTo(1, 5);
      expect(end(STEP.close).door).toBeCloseTo(0, 5);
      expect(end(STEP.outOpen).door).toBeCloseTo(1, 5);
      expect(end(STEP.outClose).door).toBeCloseTo(0, 5);
      // the hand on the handle while the door opens, both on the wheel driving
      expect(rider(s, HIPS, STEP.open, 0.4)).toMatchObject({ right: 'handle' });
      expect(rider(s, HIPS, STEP.open, 0.4).wr).toBeGreaterThan(0.9);
      expect(rider(s, HIPS, STEP.drive, 1)).toMatchObject({ left: 'wheel', right: 'wheel', wl: 1, wr: 1 });
    });
  }

  it('the step back clears the open door (the door\'s rear edge sweeps round the hinge)', () => {
    for (const s of Object.values(specs)) {
      const len = Math.hypot(s.handle[0] - s.hinge[0], s.handle[2] - s.hinge[2]);
      const p = rider(s, HIPS, STEP.open, STEP_TIME[STEP.open]!).pos;
      expect(Math.hypot(p[0] - s.hinge[0], p[2] - s.hinge[2])).toBeGreaterThan(len + 0.15);
    }
  });
});

describe('cars over the network', () => {
  const good = { id: 'gar1', k: 'tonda', col: '#AABBCC', x: 3300, y: 2, z: -600, yaw: 1.2, pi: 0.01, ro: 0, st: 7, t: 3, w: 0.1, sw: 0.2, v: 12, rpm: 3000, l: 3, br: 1 };
  it('keeps a good car pose, lower-cased colour, only known fields', () => {
    const c = cleanCar({ ...good, evil: '<script>' })!;
    expect(c.col).toBe('#aabbcc');
    expect(c).not.toHaveProperty('evil');
    expect(c.st).toBe(7);
  });
  it('refuses bad ids, kinds, colours, places and steps', () => {
    for (const bad of [{ id: '../x' }, { id: '' }, { k: 'Tonda!' }, { col: 'red' }, { x: Infinity }, { y: 1e6 }, { st: 0 }, { st: 13 }, { st: 2.5 }]) {
      expect(cleanCar({ ...good, ...bad })).toBeUndefined();
    }
    expect(cleanCar(null)).toBeUndefined();
    expect(cleanCar('car')).toBeUndefined();
  });
  it('clamps the rest', () => {
    const c = cleanCar({ ...good, rpm: -5, t: -1, l: 255, v: 1e9 })!;
    expect(c.rpm).toBe(0); expect(c.t).toBe(0); expect(c.l).toBe(15); expect(c.v).toBe(0);
  });
  it('the windows smashed and the side of the door', () => {
    expect(cleanCar({ ...good, br: 3, sd: 1 })).toMatchObject({ br: 3, sd: 1 });
    expect(cleanCar({ ...good, br: 7, sd: 'r' })).toMatchObject({ br: 3, sd: 0 });
    expect(cleanCar({ ...good, br: true })).toMatchObject({ br: 1 });
    expect(cleanCar({ ...good, sg: 0.31 })).toMatchObject({ sg: 0.31 });
    expect(cleanCar({ ...good, sg: -0.5 })).toMatchObject({ sg: 0.2 });
    expect(cleanCar({ ...good, sg: 9 })).toMatchObject({ sg: 0.55 });
    expect(cleanCar(good)).toMatchObject({ sg: 0.55 });
  });
  it('a left car: id and place only, and the windows smashed', () => {
    expect(cleanLeft({ id: 'abc12345', x: 1, y: 2, z: 3, yaw: 0.5, more: 1 })).toEqual({ id: 'abc12345', x: 1, y: 2, z: 3, yaw: 0.5 });
    expect(cleanLeft({ id: 'abc12345', x: 1, y: 2, z: 3, yaw: 0.5, g: 2 })).toEqual({ id: 'abc12345', x: 1, y: 2, z: 3, yaw: 0.5, g: 2 });
    expect(cleanLeft({ id: 'abc12345', x: 1, y: 2, z: 3, yaw: 0.5, g: 'x' })).not.toHaveProperty('g');
    expect(cleanLeft({ id: 'abc', x: NaN, y: 2, z: 3, yaw: 0 })).toBeUndefined();
  });
});

describe('the parked cars', () => {
  it('turns a car\'s points as three.js turns the model', () => {
    const o = new THREE.Object3D(); o.position.set(10, 0, 20); o.rotation.y = 0.7; o.updateMatrixWorld();
    const p = new THREE.Vector3(-1.3, 0, 0.4).applyMatrix4(o.matrixWorld);
    const [x, z] = carToWorld(10, 20, 0.7, -1.3, 0.4);
    expect(x).toBeCloseTo(p.x, 9); expect(z).toBeCloseTo(p.z, 9);
  });
  it('a far copy has far fewer triangles and keeps the size', () => {
    const g = new THREE.SphereGeometry(1, 48, 32);
    const c = cluster(g, 0.25);
    const n = (x: THREE.BufferGeometry) => (x.index ? x.index.count : x.attributes.position.count) / 3;
    expect(n(c)).toBeLessThan(n(g) / 5);
    expect(n(c)).toBeGreaterThan(20);
    c.computeBoundingBox(); g.computeBoundingBox();
    expect(c.boundingBox!.max.x).toBeGreaterThan(0.85);
  });
});
