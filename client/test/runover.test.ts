import { describe, expect, it } from 'vitest';
import { applyRunOver, carHitsPerson, cleanRunOver, downSeconds, Knockdown, runOverDamage, throwVelocity } from '../src/runover';
import { newFighter } from '../src/combat';
import { MuseBrain } from '../src/musenpc';

const kmh = (v: number) => v / 3.6;

describe('run-over damage by speed', () => {
  it('a nudge bruises, town speed breaks, 50 km/h kills from full health', () => {
    expect(runOverDamage(0)).toBe(0);
    expect(runOverDamage(kmh(8))).toBe(4);
    expect(runOverDamage(kmh(15))).toBe(12);
    expect(runOverDamage(kmh(30))).toBe(45);
    expect(runOverDamage(kmh(40))).toBe(70);
    expect(runOverDamage(kmh(50))).toBe(100);
    expect(runOverDamage(kmh(90))).toBe(100);
  });
  it('grows with the speed, never shrinks', () => {
    let last = -1;
    for (let v = 0; v <= 20; v += 0.5) { const d = runOverDamage(v); expect(d).toBeGreaterThanOrEqual(last); last = d; }
  });
  it('the throw follows the car direction and lifts more the faster it is', () => {
    const slow = throwVelocity(0, -kmh(12));            // car heading north (-z)
    const fast = throwVelocity(0, -kmh(50));
    expect(slow.vz).toBeLessThan(0); expect(slow.vx).toBe(0);
    expect(Math.abs(fast.vz)).toBeGreaterThan(Math.abs(slow.vz));
    expect(fast.vy).toBeGreaterThan(slow.vy);
    expect(Math.hypot(fast.vx, fast.vz)).toBeLessThanOrEqual(11);
  });
  it('down longer after a harder hit', () => {
    expect(downSeconds(kmh(10))).toBeLessThan(downSeconds(kmh(40)));
  });
});

describe('the fall', () => {
  it('throws the body along the car, lands, lies, gets up', () => {
    const k = new Knockdown();
    expect(k.start(100, 200, 0, -kmh(30))).toBe(true);   // hit towards north
    let peak = 0, sawFlat = false;
    for (let t = 0; t < 8 && k.active; t += 1 / 60) {
      k.step(1 / 60);
      peak = Math.max(peak, k.h);
      if (k.pose >= 0.99 && k.h === 0) sawFlat = true;
    }
    expect(k.active).toBe(false);
    expect(k.z).toBeLessThan(200 - 2);                   // carried north, metres from the impact
    expect(peak).toBeGreaterThan(0.15);                  // off the ground
    expect(sawFlat).toBe(true);
    expect(k.pose).toBe(0);
  });
  it('a low-speed push just tips them over near the spot', () => {
    const k = new Knockdown();
    expect(k.start(0, 0, kmh(9), 0)).toBe(true);
    for (let t = 0; t < 8 && k.active; t += 1 / 60) k.step(1 / 60);
    expect(Math.abs(k.x)).toBeLessThan(2.5);
    expect(k.active).toBe(false);
  });
  it('one impact, one fall: no re-throw while down, and a touch does nothing', () => {
    const k = new Knockdown();
    expect(k.start(0, 0, 0.5, 0)).toBe(false);           // contact, not a hit
    expect(k.start(0, 0, 6, 0)).toBe(true);
    expect(k.start(0, 0, 12, 0)).toBe(false);            // already down: no grinding
    k.step(0.5);
    expect(k.start(k.x, k.z, 12, 0)).toBe(false);
  });
});

describe('car hits person', () => {
  const car = { x: 0, z: 0, yaw: 0, L: 4.2, W: 1.8, vx: 0, vz: -kmh(30) };   // heading north
  it('a person in front of a moving car is hit, with the relative velocity', () => {
    const hit = carHitsPerson(car, { x: 0.2, z: -2.2, vx: 0, vz: 0 });
    expect(hit).not.toBeNull();
    expect(hit!.vz).toBeCloseTo(-kmh(30));
    expect(runOverDamage(hit!.speed)).toBe(45);
  });
  it('running towards the car hurts more, running away less', () => {
    const towards = carHitsPerson(car, { x: 0, z: -2.2, vx: 0, vz: 4 })!;
    const away = carHitsPerson(car, { x: 0, z: -2.2, vx: 0, vz: -4 })!;
    expect(towards.speed).toBeGreaterThan(away.speed);
    expect(runOverDamage(towards.speed)).toBeGreaterThan(runOverDamage(away.speed));
  });
  it('reversing into somebody counts too', () => {
    const hit = carHitsPerson({ ...car, vz: kmh(20) }, { x: 0, z: 2.2, vx: 0, vz: 0 });
    expect(hit).not.toBeNull();
    expect(hit!.vz).toBeGreaterThan(0);
  });
  it('no hit: beside the car, far away, parked against them, or moving away', () => {
    expect(carHitsPerson(car, { x: 3, z: -2, vx: 0, vz: 0 })).toBeNull();
    expect(carHitsPerson(car, { x: 0, z: -9, vx: 0, vz: 0 })).toBeNull();
    expect(carHitsPerson({ ...car, vz: 0 }, { x: 0, z: -2.2, vx: 0, vz: 0 })).toBeNull();
    expect(carHitsPerson(car, { x: 0, z: 2.2, vx: 0, vz: 0 })).toBeNull();   // behind, car leaving
  });
});

describe('the server side', () => {
  const at = (x: number, z: number) => { const f = newFighter(0); f.bornAt = -10000; f.pose = { x, y: 0, z }; return f; };
  it('applies the speed damage and credits the kill at 50 km/h', () => {
    const driver = at(0, 0), target = at(0, -3);
    expect(applyRunOver(driver, target, kmh(30), 1000)).toEqual({ dmg: 45, killed: false });
    expect(target.hp).toBe(55);
    const r = applyRunOver(driver, target, kmh(50), 2000);
    expect(r).toEqual({ dmg: 100, killed: true });
    expect(target.deadAt).toBe(2000); expect(driver.kills).toBe(1); expect(target.deaths).toBe(1);
  });
  it('refuses the dead, the just-born and somebody nowhere near the car', () => {
    const driver = at(0, 0), target = at(0, -3);
    target.deadAt = 5;
    expect(applyRunOver(driver, target, kmh(30), 1000)).toEqual({ refused: 'target dead' });
    const fresh = at(0, -3); fresh.bornAt = 900;
    expect(applyRunOver(driver, fresh, kmh(30), 1000)).toEqual({ refused: 'protected' });
    expect(applyRunOver(driver, at(0, -80), kmh(30), 1000)).toEqual({ refused: 'range' });
    expect(applyRunOver(driver, driver, kmh(30), 1000)).toEqual({ refused: 'self' });
  });
  it('cleans reports: bounded speed, a named victim', () => {
    expect(cleanRunOver({ hit: 'abc', vx: 0, vz: -8 })).toEqual({ hit: 'abc', vx: 0, vz: -8 });
    expect(cleanRunOver({ hit: 'abc', vx: 0, vz: -100 })).toBeNull();
    expect(cleanRunOver({ hit: '', vx: 0, vz: -8 })).toBeNull();
    expect(cleanRunOver({ vx: 0, vz: -8 })).toBeNull();
    expect(cleanRunOver(null)).toBeNull();
  });
});

describe('a companion run over', () => {
  it('falls, loses health by the speed, gets up and walks on', () => {
    const b = new MuseBrain([[0, 0], [50, 0]], 0);
    b.mode = 'stop';
    expect(b.runOver(0, -kmh(30))).toBe(false);
    expect(b.hp).toBe(55);
    expect(b.knock.active).toBe(true);
    expect(b.runOver(0, -kmh(50))).toBe(false);          // already down: no second hit
    expect(b.hp).toBe(55);
    for (let t = 0; t < 8 && b.knock.active; t += 1 / 60) b.step(1 / 60, null);
    expect(b.knock.active).toBe(false);
    expect(b.z).toBeLessThan(-2);                        // thrown north of where she stood
    expect(b.dead).toBe(false);
  });
  it('dies at 50 km/h and the body still lands', () => {
    const b = new MuseBrain([[0, 0], [50, 0]], 0);
    b.mode = 'stop';
    expect(b.runOver(kmh(50), 0)).toBe(true);
    expect(b.dead).toBe(true);
    for (let t = 0; t < 3; t += 1 / 60) b.step(1 / 60, null);
    expect(b.x).toBeGreaterThan(3);
  });
});
