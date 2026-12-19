import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Car, lateralShare, NO_CONTROLS, torqueShare, type CarSpec, type CarWorld, type Controls } from '../src/car/physics';
import { Colliders } from '../src/colliders';
import { SURFACES } from '../src/car/surface';

const specs = JSON.parse(readFileSync(new URL('../../assets/cars/cars.json', import.meta.url), 'utf8')) as Record<string, CarSpec>;
const flat: CarWorld = { ground: () => 0 };
const go = (c: Partial<Controls>): Controls => ({ ...NO_CONTROLS, ...c });

function running(kind = 'tonda', world = flat) {
  const car = new Car(specs[kind]);
  car.place(0, 0, 0, world);
  car.engine = 'on';
  car.rpm = 850;
  return car;
}
/** run until done() or t seconds; returns the time taken */
function run(car: Car, c: Controls, world: CarWorld, done: () => boolean, t = 60): number {
  for (let k = 0; k < t * 60; k++) {
    if (done()) return k / 60;
    car.update(1 / 60, c, world);
  }
  return Infinity;
}

describe('engine and tyres', () => {
  it('torque peaks at its rpm and falls off both sides', () => {
    expect(torqueShare(3000, 3000, 6200)).toBeCloseTo(1, 5);
    expect(torqueShare(1500, 3000, 6200)).toBeLessThan(0.95);
    expect(torqueShare(6000, 3000, 6200)).toBeLessThan(torqueShare(4000, 3000, 6200));
    expect(torqueShare(6200, 3000, 6200)).toBeCloseTo(0.75, 5);
    expect(torqueShare(300, 3000, 6200)).toBe(0);
  });
  it('the lateral force peaks near 8 degrees and falls only a little after', () => {
    const at = (deg: number) => lateralShare((deg * Math.PI) / 180);
    expect(at(8.5)).toBeGreaterThan(0.99);
    expect(at(30)).toBeGreaterThan(0.8);
    expect(at(-8.5)).toBeCloseTo(-at(8.5), 9);
  });
});

describe('driving on the flat', () => {
  it('every class of the streets reaches 100 km/h in 9 to 18 s, changing up through the gears', () => {
    // the race cars (the coupé, the mid-engined car, the rally hatch): below
    for (const kind of Object.keys(specs).filter((k) => !specs[k].bike && !['sportiva', 'supercar', 'rally'].includes(k))) {
      const car = running(kind);
      const t = run(car, go({ accel: 1 }), flat, () => car.kmh >= 100);
      expect(t, kind).toBeGreaterThan(8);
      expect(t, kind).toBeLessThan(18);
      expect(car.gear, kind).toBeGreaterThanOrEqual(3);
      expect(car.rpm, kind).toBeLessThanOrEqual(specs[kind].redline);
    }
  });

  it('tops out between 140 and 190 km/h', () => {
    const car = running('utilitaria');
    run(car, go({ accel: 1 }), flat, () => false, 90);
    expect(car.kmh).toBeGreaterThan(140);
    expect(car.kmh).toBeLessThan(190);
  });

  it('brakes from 100 km/h to a stop in 26 to 36 m (as hard as GTA\'s cars), straight, the ABS working', () => {
    const car = running();
    run(car, go({ accel: 1 }), flat, () => car.kmh >= 100);
    const x0 = car.x, z0 = car.z, yaw = car.yaw;
    let abs = false;
    run(car, go({ brake: 1 }), flat, () => { abs ||= car.abs; return car.kmh < 0.5; });
    const d = Math.hypot(car.x - x0, car.z - z0);
    expect(d).toBeGreaterThan(26);
    expect(d).toBeLessThan(36);
    expect(abs).toBe(true);
    expect(Math.abs(car.yaw - yaw)).toBeLessThan(0.02);
  });

  it('lifting off slows the car down (engine braking, drag)', () => {
    const car = running();
    run(car, go({ accel: 1 }), flat, () => car.kmh >= 80);
    run(car, NO_CONTROLS, flat, () => false, 5);
    expect(car.kmh).toBeLessThan(70);
    expect(car.kmh).toBeGreaterThan(40);
  });

  it('turns on full lock in a circle about 9-10 m across (outer front wheel), to the left with positive steer', () => {
    const car = running();
    run(car, go({ accel: 0.35, steer: 1 }), flat, () => false, 4);
    expect(car.r).toBeGreaterThan(0);          // left: yaw grows
    const R = Math.abs(car.vx / car.r);        // radius of the path of the centre of mass
    const s = specs.tonda, outer = Math.hypot(Math.sqrt(Math.max(0, R * R - car.a * car.a)) + s.track / 2, s.wheelbase);
    expect(2 * outer).toBeGreaterThan(8.5);
    expect(2 * outer).toBeLessThan(11);
  });

  it('holds the road in a fast bend and the handbrake swings the tail out', () => {
    const car = running();
    run(car, go({ accel: 1 }), flat, () => car.kmh >= 60);
    run(car, go({ accel: 0.5, steer: 0.2 }), flat, () => false, 1.5);
    const grip = Math.abs(car.vy);
    expect(grip).toBeLessThan(1);
    expect(car.slide).toBeLessThan(0.2);
    run(car, go({ steer: 0.2, handbrake: true }), flat, () => false, 0.6);
    expect(car.slideR).toBeGreaterThan(0.5);
    expect(Math.abs(car.vy)).toBeGreaterThan(grip);
  });

  it('reverses when the brake is held at a standstill', () => {
    const car = running();
    run(car, go({ brake: 1 }), flat, () => false, 2);
    expect(car.gear).toBe(-1);
    expect(car.speed).toBeLessThan(-1);
    expect(car.reversing).toBe(true);
    // the accelerator brakes it, then drives forward again
    run(car, go({ accel: 1 }), flat, () => car.speed > 1, 5);
    expect(car.gear).toBe(1);
  });

  it('stays put with the engine off, and does not drive', () => {
    const car = new Car(specs.tonda);
    car.place(0, 0, 0, flat);
    run(car, go({ accel: 1 }), flat, () => false, 3);
    expect(Math.hypot(car.x, car.z)).toBeLessThan(0.3);
    expect(Number.isFinite(car.x + car.z + car.yaw + car.rpm)).toBe(true);
  });
});

describe('slopes, steps and walls', () => {
  // a 10 % slope rising towards the north (-z)
  const hill: CarWorld = { ground: (_x, z) => -z * 0.1 };
  it('holds on a hill at a standstill, rolls back in neutral without the hold, and climbs it', () => {
    const car = running('tonda', hill);
    run(car, NO_CONTROLS, hill, () => false, 3);
    expect(Math.abs(car.speed)).toBeLessThan(0.05);
    expect(car.slopePitch).toBeCloseTo(Math.atan(0.1), 2);
    const t = run(car, go({ accel: 1 }), hill, () => car.kmh > 50, 30);
    expect(t).toBeLessThan(15);
    expect(car.y).toBeGreaterThan(3);
  });

  it('flies off a crest and lands', () => {
    // flat, then a ramp up, then a drop of 3 m
    const ramp: CarWorld = { ground: (_x, z) => (z > -40 ? 0 : z > -55 ? (-40 - z) * 0.15 : -1) };
    const car = running('tonda', ramp);
    let flew = false;
    run(car, go({ accel: 1 }), ramp, () => { flew ||= car.airborne; return car.z < -90; }, 30);
    expect(flew).toBe(true);
    expect(car.airborne).toBe(false);
  });

  it('does not climb a 50 cm step', () => {
    const step: CarWorld = { ground: (_x, z) => (z < -15 ? 0.5 : 0) };
    const car = running('tonda', step);
    run(car, go({ accel: 1 }), step, () => false, 6);
    expect(car.centre()[1]).toBeGreaterThan(-15);
    expect(car.y).toBeLessThan(0.2);
  });

  it('bounces off a wall and a glancing hit turns it', () => {
    const col = new Colliders();
    col.add({ x0: -50, z0: -30, x1: 50, z1: -30, top: 5 });          // a wall across the road, 30 m north
    const world: CarWorld = { ground: () => 0, push: (x, z, y, r) => col.push(x, z, y, r) };
    const car = running('tonda', world);
    run(car, go({ accel: 1 }), world, () => car.impactT < 0.05 && car.impact > 0, 10);
    expect(car.impact).toBeGreaterThan(5);
    expect(car.centre()[1]).toBeGreaterThan(-30 + specs.tonda.L / 2 - 0.2);   // the front stops at the wall
    // at an angle
    const car2 = running('tonda', world);
    car2.place(0, 0, 0.9, world);
    run(car2, go({ accel: 1 }), world, () => car2.impactT < 0.05 && car2.impact > 0, 10);
    const yaw = car2.yaw;
    run(car2, go({ accel: 0.3 }), world, () => false, 0.5);
    expect(Math.abs(car2.yaw - yaw)).toBeGreaterThan(0.05);
  });

  it('drowns in the sea', () => {
    const sea: CarWorld = { ground: (_x, z) => (z > -20 ? 0.5 : -6), sea: () => 0 };
    const car = running('tonda', sea);
    run(car, go({ accel: 1 }), sea, () => car.sunk, 30);
    expect(car.engine).toBe('off');
    expect(car.sunk).toBe(true);
  });
});

describe('two-wheelers', () => {
  it('a scooter tops out near 100 km/h, a motorcycle gets to 100 in 5 to 10 s, both within their rev limits', () => {
    const sc = running('scooter');
    expect(run(sc, go({ accel: 1 }), flat, () => sc.kmh >= 80)).toBeLessThan(14);
    run(sc, go({ accel: 1 }), flat, () => false, 30);
    expect(sc.kmh).toBeGreaterThan(90);
    expect(sc.kmh).toBeLessThan(115);
    expect(sc.rpm).toBeLessThanOrEqual(specs.scooter.redline);
    const mo = running('moto');
    const t = run(mo, go({ accel: 1 }), flat, () => mo.kmh >= 100);
    expect(t).toBeGreaterThan(5);
    expect(t).toBeLessThan(10);
  });

  it('driven by the rear wheel: a hard launch spins the rear tyre, not the front', () => {
    const mo = running('moto');
    let rear = 0, front = 0;
    run(mo, go({ accel: 1 }), flat, () => { rear = Math.max(rear, mo.slideR); front = Math.max(front, mo.slideF); return false; }, 1);
    expect(rear).toBeGreaterThan(0.5);
    expect(front).toBe(0);
    expect(mo.spinR).toBeGreaterThan(mo.spinF);
  });

  it('leans into a turn (left with positive steer) as far as balances it, without sliding, and stands upright stopped', () => {
    for (const kind of ['scooter', 'moto']) {
      const b = running(kind);
      expect(b.lean).toBe(0);
      run(b, go({ accel: 1 }), flat, () => b.kmh >= 40);
      expect(Math.abs(b.lean)).toBeLessThan(0.02);
      run(b, go({ accel: 0.4 }), flat, () => false, 0.3);     // off full throttle first (the rear tyre spun up to here)
      let slide = 0;
      run(b, go({ accel: 0.4, steer: 1 }), flat, () => { slide = Math.max(slide, b.slide); return false; }, 2);
      expect(b.r, kind).toBeGreaterThan(0);
      expect(b.lean, kind).toBeGreaterThan(0.45);
      expect(b.lean, kind).toBeLessThan(0.8);
      expect(b.lean, kind).toBeCloseTo(Math.atan2(b.vx * b.r, 9.81), 1);
      expect(slide, kind).toBeLessThan(0.3);
      expect(b.kmh, kind).toBeGreaterThan(30);
      run(b, go({ accel: 0.4, steer: -1 }), flat, () => false, 2);
      expect(b.lean, kind).toBeLessThan(-0.45);
      run(b, go({ brake: 1 }), flat, () => b.kmh < 0.5);
      run(b, NO_CONTROLS, flat, () => false, 1);
      expect(Math.abs(b.lean), kind).toBeLessThan(0.05);
    }
  });

  it('is not rolled by a slope across it (a car is)', () => {
    const across: CarWorld = { ground: (x) => 0.15 * x };
    const car = running('tonda', across), bike = running('scooter', across);
    run(car, NO_CONTROLS, across, () => false, 1);
    run(bike, NO_CONTROLS, across, () => false, 1);
    expect(Math.abs(car.slopeRoll)).toBeGreaterThan(0.1);
    expect(bike.slopeRoll).toBe(0);
  });
});

describe('colliders push a wide circle out', () => {
  it('from a wall in the next cell and from a post', () => {
    const col = new Colliders();
    col.add({ x0: 8.5, z0: -20, x1: 8.5, z1: 20, top: 3 });     // in the next grid cell (8 m)
    const p = col.push(7.9, 0, 0, 0.8);
    expect(p![0]).toBeCloseTo(-0.2, 5);
    col.set('post', [{ x: 0, z: 0, r: 0.1, top: 1 }]);
    const q = col.push(0.5, 0, 0, 0.8)!;
    expect(q[0]).toBeCloseTo(0.4, 5);
    expect(col.push(0.5, 0, 1.2, 0.8)).toBeNull();                 // over the post
  });
});

describe('drawing between the steps', () => {
  it('a car cruising at a steady speed is drawn moving evenly at 144 Hz, though the physics steps at 120', () => {
    const car = running('tonda');
    run(car, go({ accel: 1 }), flat, () => car.kmh >= 90);
    const moves: number[] = [];
    let last = car.view().cz;
    for (let k = 0; k < 144; k++) {
      car.update(1 / 144, go({ accel: 0.2 }), flat);
      const z = car.view().cz;
      moves.push(Math.abs(z - last));
      last = z;
    }
    // drawn at the last step it moved 0 or one step's distance a frame (frames with no step at all); drawn between
    // the steps every frame moves about the same
    const avg = moves.reduce((a, b) => a + b, 0) / moves.length;
    expect(Math.min(...moves)).toBeGreaterThan(avg * 0.8);
    expect(Math.max(...moves)).toBeLessThan(avg * 1.2);
  });

  it('is drawn where it was put, at once', () => {
    const car = running('tonda');
    run(car, go({ accel: 1 }), flat, () => car.kmh >= 50);
    car.place(500, -300, 1, flat);
    const v = car.view();
    const [cx, cz] = car.centre();
    expect(v.cx).toBeCloseTo(cx, 6);
    expect(v.cz).toBeCloseTo(cz, 6);
    expect(v.yaw).toBeCloseTo(1, 9);
  });

  it('turns the short way round between two steps across ±π', () => {
    const car = running('tonda');
    car.place(0, 0, Math.PI - 0.001, flat);
    (car as unknown as { before: { yaw: number } }).before.yaw = Math.PI - 0.001;
    car.yaw = -Math.PI + 0.001;
    (car as unknown as { alpha: number }).alpha = 0.5;
    expect(Math.abs(Math.abs(car.view().yaw) - Math.PI)).toBeLessThan(0.0011);
  });
});

describe('handling made to be driven', () => {
  // a steering key: to full lock in under a quarter of a second, back faster (drive.ts controls)
  const key = (cur: number, want: number, dt: number) => { const r = want === 0 ? 7 : 4.5; return cur + Math.max(-dt * r, Math.min(dt * r, want - cur)); };
  const slip = (c: Car) => Math.abs(Math.atan2(c.vy, Math.max(0.1, Math.abs(c.vx))));

  it('holding a steering key at any speed turns as hard as the tyres allow and does not spin', () => {
    for (const kmh of [40, 70, 100, 130]) {
      const car = running();
      run(car, go({ accel: 1 }), flat, () => car.kmh >= kmh);
      let s = 0, most = 0, g = 0;
      for (let i = 0; i < 120; i++) { s = key(s, 1, 1 / 60); car.update(1 / 60, go({ accel: 0.5, steer: s }), flat); most = Math.max(most, slip(car)); g = Math.max(g, Math.abs(car.ay) / 9.81); }
      expect(most, `${kmh} km/h`).toBeLessThan(0.16);           // it was 34 to 68 degrees: round it went
      expect(g, `${kmh} km/h`).toBeGreaterThan(1.3);            // and it turns hard (GTA's cars: 1.05 g before)
      for (let i = 0; i < 60; i++) { s = key(s, 0, 1 / 60); car.update(1 / 60, go({ accel: 0.5, steer: s }), flat); }
      expect(Math.abs(car.r), `${kmh} km/h`).toBeLessThan(0.05);  // straight again within a second of letting go
    }
  });

  it('a slalom at 80 and hard braking in a bend at 90 keep it pointing where it goes', () => {
    const car = running();
    run(car, go({ accel: 1 }), flat, () => car.kmh >= 80);
    let s = 0, most = 0;
    for (let i = 0; i < 360; i++) { s = key(s, Math.floor(i / 60) % 2 ? -1 : 1, 1 / 60); car.update(1 / 60, go({ accel: 0.6, steer: s }), flat); most = Math.max(most, slip(car)); }
    expect(most).toBeLessThan(0.1);
    const b = running();
    run(b, go({ accel: 1 }), flat, () => b.kmh >= 90);
    s = 0; most = 0;
    for (let i = 0; i < 90; i++) { s = key(s, 0.6, 1 / 60); b.update(1 / 60, go({ brake: i > 20 ? 1 : 0, accel: i > 20 ? 0 : 0.5, steer: s }), flat); most = Math.max(most, slip(b)); }
    expect(most).toBeLessThan(0.4);                           // a little tail, no spin (it was 80 degrees)
  });

  it('a handbrake turn swings it round, and it comes straight again when let go', () => {
    const car = running();
    run(car, go({ accel: 1 }), flat, () => car.kmh >= 50);
    const yaw0 = car.yaw;
    let s = 0;
    for (let i = 0; i < 42; i++) { s = key(s, 1, 1 / 60); car.update(1 / 60, go({ steer: s, handbrake: true }), flat); }
    expect(car.yaw - yaw0).toBeGreaterThan(0.8);              // more than 45 degrees in 0.7 s
    for (let i = 0; i < 90; i++) { s = key(s, 0, 1 / 60); car.update(1 / 60, go({ accel: 0.6, steer: s }), flat); }
    expect(Math.abs(car.r)).toBeLessThan(0.1);
    expect(slip(car)).toBeLessThan(0.05);
  });

  it('the body pitches and rolls on its springs, past where it settles and back', () => {
    const car = running();
    run(car, go({ accel: 1 }), flat, () => car.kmh >= 60);
    let peak = 0;
    for (let i = 0; i < 90; i++) { car.update(1 / 60, go({ brake: 1 }), flat); peak = Math.min(peak, car.leanPitch); }
    expect(peak).toBeLessThan(-0.04);                         // nose down braking
    run(car, NO_CONTROLS, flat, () => false, 2);
    expect(Math.abs(car.leanPitch)).toBeLessThan(0.01);       // and level again, stopped
  });
});

describe('the race coupé', () => {
  const coupe = () => running('sportiva');
  it('drives its rear wheels, launches without smoking them, and is much quicker than a city car', () => {
    expect(specs.sportiva.drive).toBe('rear');
    const car = coupe();
    let spun = 0;
    const t = run(car, go({ accel: 1 }), flat, () => { if (car.spin) spun++; return car.kmh >= 100; });
    expect(spun).toBe(0);                                      // traction control
    const city = running();
    expect(t).toBeLessThan(run(city, go({ accel: 1 }), flat, () => city.kmh >= 100) * 0.6);
    expect(t).toBeLessThan(6);
  });

  it('holds a full lock at speed, lets the tail out a little under power, and comes back', () => {
    for (const kmh of [70, 110]) {
      const car = coupe();
      run(car, go({ accel: 1 }), flat, () => car.kmh >= kmh);
      let s = 0, most = 0;
      for (let i = 0; i < 120; i++) { s = Math.min(1, s + 3.2 / 60); car.update(1 / 60, go({ accel: 0.5, steer: s }), flat); most = Math.max(most, Math.abs(Math.atan2(car.vy, Math.max(0.1, car.vx)))); }
      expect(most, `${kmh} km/h`).toBeLessThan(0.15);
    }
    const car = coupe();
    run(car, go({ accel: 1 }), flat, () => car.kmh >= 40);
    let s = 0, most = 0;
    for (let i = 0; i < 150; i++) { s = Math.min(1, s + 3.2 / 60); car.update(1 / 60, go({ accel: 1, steer: s }), flat); most = Math.max(most, Math.abs(Math.atan2(car.vy, Math.max(0.1, Math.abs(car.vx))))); }
    expect(most).toBeGreaterThan(0.25);                        // the tail steps out on the throttle (a drift)...
    expect(most).toBeLessThan(0.75);                           // ...and the car does not spin
    for (let i = 0; i < 120; i++) { s = Math.max(0, s - 5 / 60); car.update(1 / 60, go({ accel: 0.5, steer: s }), flat); }
    expect(Math.abs(car.r)).toBeLessThan(0.08);
  });

  it('carries its weight evenly (front-wheel-drive cars keep 60 % in front)', () => {
    const c = coupe(), t = running();
    expect(c.a / c.spec.wheelbase).toBeCloseTo(0.5, 6);
    expect(t.a / t.spec.wheelbase).toBeCloseTo(0.4, 6);
  });
});

describe('held on the grid (a race countdown, mission.ts)', () => {
  it('full throttle for the whole countdown revs the engine but the car does not move, then it launches at VIA', () => {
    const car = running('sportiva');
    const x0 = car.x, z0 = car.z, yaw0 = car.yaw;
    run(car, go({ accel: 1, heldOnGrid: true }), flat, () => false, 3);
    expect(Math.hypot(car.x - x0, car.z - z0)).toBe(0);        // still on its grid spot at VIA
    expect(car.yaw).toBe(yaw0);
    expect(car.speed).toBe(0);
    expect(car.rpm).toBeGreaterThan(4000);                     // but the engine revved freely
    expect(car.gear).toBe(1);
    // VIA: the same pedal now drives it, from a standstill, no stored-up jump
    run(car, go({ accel: 1 }), flat, () => false, 1);
    expect(car.kmh).toBeGreaterThan(15);
    expect(car.kmh).toBeLessThan(60);
    expect(Math.hypot(car.x - x0, car.z - z0)).toBeGreaterThan(2);
  });

  it('neither the brake (no reverse), the steering nor the handbrake shifts it, even rolling in or on a slope', () => {
    for (const c of [go({ brake: 1, heldOnGrid: true }), go({ accel: 1, steer: 1, heldOnGrid: true }),
      go({ accel: 1, handbrake: true, heldOnGrid: true }), go({ brake: 1, steer: -1, handbrake: true, heldOnGrid: true })]) {
      const car = running('sportiva');
      const x0 = car.x, z0 = car.z, yaw0 = car.yaw;
      run(car, c, flat, () => false, 3);
      expect(Math.hypot(car.x - x0, car.z - z0)).toBe(0);
      expect(car.yaw).toBe(yaw0);
      expect(car.gear).toBe(1);                                // holding the brake never engaged reverse
    }
    const slope: CarWorld = { ground: (_x, z) => -z * 0.15 };
    const car = running('sportiva', slope);
    car.vx = 1.5;                                              // rolled into the ring still moving
    const x0 = car.x, z0 = car.z;
    run(car, go({ accel: 1, heldOnGrid: true }), slope, () => false, 3);
    expect(Math.hypot(car.x - x0, car.z - z0)).toBe(0);
    expect(car.speed).toBe(0);
  });
});

describe('four-wheel drive', () => {
  const dirt = SURFACES.find((x) => x.kind === 'dirt')!;
  const onDirt: CarWorld = { ground: () => 0, surface: () => dirt };
  it('the off-roaders and the rally hatch drive all four wheels, the rally hatch a little more the rear', () => {
    for (const k of ['classica', 'fuoristrada', 'rally']) expect(specs[k].drive, k).toBe('all');
    expect(specs.rally.drive_rear).toBeGreaterThan(0.5);
    expect(specs.supercar.drive).toBe('rear');
  });

  it('the rally hatch launches without spinning its tyres and is much quicker than a city car', () => {
    const car = running('rally');
    let spun = 0;
    const t = run(car, go({ accel: 1 }), flat, () => { if (car.spin) spun++; return car.kmh >= 100; });
    expect(spun).toBe(0);
    const city = running();
    expect(t).toBeLessThan(run(city, go({ accel: 1 }), flat, () => city.kmh >= 100) * 0.6);
    expect(t).toBeLessThan(6.5);
  });

  it('on dirt, the same car pulls away harder on four driven wheels than on two', () => {
    const at = (drive: 'front' | 'rear' | 'all') => {
      const car = new Car({ ...specs.rally, drive });
      car.place(0, 0, 0, onDirt);
      car.engine = 'on';
      car.rpm = 850;
      return run(car, go({ accel: 1 }), onDirt, () => car.kmh >= 60, 20);
    };
    const all = at('all');
    expect(all).toBeLessThan(at('front') * 0.92);
    expect(all).toBeLessThan(at('rear') * 0.97);
  });

  it('the mid-engined car is the quickest, launches cleanly, and holds a fast bend', () => {
    const car = running('supercar');
    let spun = 0;
    const t = run(car, go({ accel: 1 }), flat, () => { if (car.spin) spun++; return car.kmh >= 100; });
    expect(spun).toBe(0);
    const coupe = running('sportiva');
    expect(t).toBeLessThan(run(coupe, go({ accel: 1 }), flat, () => coupe.kmh >= 100));
    run(car, go({ accel: 1 }), flat, () => car.kmh >= 110);
    let s = 0, most = 0;
    for (let i = 0; i < 120; i++) { s = Math.min(1, s + 3.2 / 60); car.update(1 / 60, go({ accel: 0.5, steer: s }), flat); most = Math.max(most, Math.abs(Math.atan2(car.vy, Math.max(0.1, car.vx)))); }
    expect(most).toBeLessThan(0.15);
  });
});

describe('driven as GTA V\'s cars are', () => {
  const dirt = SURFACES.find((x) => x.kind === 'dirt')!;
  const onDirt: CarWorld = { ground: () => 0, surface: () => dirt };
  const slip = (c: Car) => Math.abs(Math.atan2(c.vy, Math.max(0.1, Math.abs(c.vx))));
  /** the most lateral g holding full lock from `kmh`, the accelerator at `accel` */
  const corner = (kind: string, kmh: number, world = flat, accel = 0.6) => {
    const car = running(kind, world);
    run(car, go({ accel: 1 }), world, () => car.kmh >= kmh);
    let s = 0, g = 0, most = 0;
    for (let i = 0; i < 150; i++) { s = Math.min(1, s + 3.2 / 60); car.update(1 / 60, go({ accel, steer: s }), world); g = Math.max(g, Math.abs(car.ay) / 9.81); most = Math.max(most, slip(car)); }
    return { g, most, car };
  };

  it('each class has its grip: the supercar sticks hardest, the off-roader least on asphalt and best on dirt', () => {
    const asphalt = (k: string) => corner(k, 90).g;
    expect(asphalt('tonda')).toBeGreaterThan(1.35);
    expect(asphalt('supercar')).toBeGreaterThan(asphalt('tonda') + 0.1);
    expect(asphalt('fuoristrada')).toBeLessThan(asphalt('tonda') - 0.08);
    // dirt takes a good part of the grip (more than it did when asphalt held 1.05 g)...
    expect(corner('tonda', 60, onDirt).g).toBeLessThan(0.85);
    // ...less of an off-roader's
    expect(corner('fuoristrada', 60, onDirt).g / asphalt('fuoristrada')).toBeGreaterThan(corner('tonda', 60, onDirt).g / asphalt('tonda'));
  });

  it('on the throttle with the wheel turned the tail steps out of a rear-driven car, and a front-driven one does not', () => {
    expect(corner('sportiva', 40, flat, 1).most).toBeGreaterThan(0.25);
    expect(corner('tonda', 40, flat, 1).most).toBeLessThan(0.12);
    // the rally hatch slides on dirt, and is held there
    const r = corner('rally', 60, onDirt, 0.8);
    expect(r.most).toBeGreaterThan(0.15);
    expect(r.most).toBeLessThan(0.6);
    expect(r.g).toBeGreaterThan(0.8);
    // lifting off, it is straight again within a second
    let s = 1;
    for (let i = 0; i < 60; i++) { s = Math.max(0, s - 5 / 60); r.car.update(1 / 60, go({ accel: 0.3, steer: s }), onDirt); }
    expect(slip(r.car)).toBeLessThan(0.08);
  });

  it('the front wheels follow the wheel quickly, and the handbrake gives them the whole lock to swing the car round', () => {
    const car = running();
    run(car, go({ accel: 1 }), flat, () => car.kmh >= 60);
    car.update(0.15, go({ accel: 0.5, steer: 1 }), flat);
    expect(car.steer).toBeGreaterThan(0.2);                      // a quarter of a radian in 0.15 s at 60 km/h
    const h = running();
    run(h, go({ accel: 1 }), flat, () => h.kmh >= 60);
    run(h, go({ steer: 1, handbrake: true }), flat, () => false, 0.5);
    expect(h.steer).toBeGreaterThan(0.4);
  });

  it('in the air the pedals tilt the car, and it lands clean as the ground lies, or hard and slower when not', () => {
    // a kicker: flat, a 20 % ramp for 10 m, then a drop of 4 m onto the flat
    const kick: CarWorld = { ground: (_x, z) => (z > -40 ? 0 : z > -50 ? (-40 - z) * 0.2 : -2) };
    const jump = (c: Partial<Controls>) => {
      const car = running('tonda', kick);
      car.place(0, 200, 0, kick);                                  // 240 m of run-up
      run(car, go({ accel: 1 }), kick, () => car.kmh >= 70);
      run(car, go({ accel: 1 }), kick, () => car.airborne, 10);
      let most = car.slopePitch, least = car.slopePitch;
      run(car, go(c), kick, () => { most = Math.max(most, car.slopePitch); least = Math.min(least, car.slopePitch); return !car.airborne; }, 10);
      return { car, most, least, kmh: car.kmh };
    };
    const up = jump({ brake: 1 }), down = jump({ accel: 1 });
    expect(up.most).toBeGreaterThan(down.most + 0.2);            // the brake lifts the nose, the accelerator dips it
    expect(down.least).toBeLessThan(up.least - 0.2);
    // let go, it lands about level on the flat and keeps its speed; nose up as far as it went, it lands hard and slower
    const level = jump({});
    expect(Math.abs(level.car.slopePitch)).toBeLessThan(0.01);   // on its wheels again either way
    expect(Math.abs(up.car.slopePitch)).toBeLessThan(0.01);
    expect(up.kmh).toBeLessThan(level.kmh - 8);
  });

  it('the body leans with its weight: a tall car rolls more than a low one in the same turn', () => {
    const roll = (k: string) => { const c = corner(k, 60).car; return Math.abs(c.leanRoll); };
    expect(roll('fuoristrada')).toBeGreaterThan(roll('supercar') * 1.3);
    expect(roll('tonda')).toBeGreaterThan(0.06);
  });
});
