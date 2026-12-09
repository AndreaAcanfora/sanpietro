import { describe, expect, it } from 'vitest';
import { Autopilot, NavGraph, bendSpeedFor, bendTargetSpeed, fmtDist, fmtTime, routeProgress, type NavData, type Route } from '../src/nav';

// a little town: a square of streets, a one-way, a footpath shortcut, an island component
// nodes: 0(0,0) 1(100,0) 2(100,-100) 3(0,-100) 4(50,-50) 5(500,500) 6(600,500)
const data: NavData = {
  version: 1,
  names: ['', 'Via Roma', 'Via Mare'],
  classes: ['residential', 'path', 'track'],
  nodes: [[0, 0], [100, 0], [100, -100], [0, -100], [50, -50], [500, 500], [600, 500]],
  edges: [
    [0, 1, 3, 30, 1, 0],
    [1, 2, 3, 30, 1, 0],
    [2, 3, 3, 30, 2, 0],
    [3, 0, 3 | 4, 30, 2, 0],      // one-way 3 -> 0 for cars
    [0, 4, 2, 5, 0, 1],          // footpath only
    [4, 2, 2, 5, 0, 1],
    [5, 6, 3, 30, 0, 0],         // disconnected
  ],
};
const graph = new NavGraph(data);

describe('NavGraph routing', () => {
  it('routes a car around the square', () => {
    const r = graph.route(0, 0, 100, -100, 'car')!;
    expect(r).not.toBeNull();
    expect(r.distance).toBeCloseTo(200, 0);
    expect(r.duration).toBeGreaterThan(15);
    expect(r.points[0]).toMatchObject({ x: 0, z: 0 });
    expect(r.goal).toEqual({ x: 100, z: -100 });
  });

  it('respects one-ways for cars but not on foot', () => {
    // 0 -> 3 is against the one-way on the west street: the car goes the long way round
    const car = graph.route(0, 0, 0, -100, 'car')!;
    expect(car.distance).toBeCloseTo(300, 0);
    const foot = graph.route(0, 0, 0, -100, 'foot')!;
    expect(foot.distance).toBeCloseTo(100, 0);
  });

  it('uses the footpath shortcut on foot, never in a car', () => {
    const foot = graph.route(0, 0, 100, -100, 'foot')!;
    expect(foot.distance).toBeLessThan(150);
    const car = graph.route(0, 0, 100, -100, 'car')!;
    expect(car.points.some((p) => p.x === 50 && p.z === -50)).toBe(false);
  });

  it('snaps an off-road destination to the nearest road and says how far', () => {
    const r = graph.route(0, 0, 130, -50, 'car')!;   // 30 m east of Via Roma's east side
    expect(r.goalSnap).toBeCloseTo(30, 0);
    expect(r.goal.x).toBeCloseTo(100, 0);
    expect(r.points[r.points.length - 1]).toMatchObject({ x: 130, z: -50 });
  });

  it('returns null for a disconnected destination', () => {
    expect(graph.route(0, 0, 600, 500, 'car')).toBeNull();
    expect(graph.route(0, 0, 600, 500, 'foot')).toBeNull();
  });

  it('snaps to the nearest usable road for the mode', () => {
    const s = graph.snap(50, -44, 'car')!;           // beside the footpath, cars snap to a street
    expect(s.dist).toBeGreaterThan(40);
    const f = graph.snap(50, -44, 'foot')!;
    expect(f.dist).toBeLessThan(8);
  });
});

describe('routeProgress', () => {
  it('reports remaining distance and the next turn', () => {
    const r = graph.route(0, 0, 100, -100, 'car')!;
    const p = routeProgress(r.points, 40, 1);
    expect(p.remaining).toBeCloseTo(160, 0);
    expect(p.cross).toBeCloseTo(1, 0);
    expect(p.turn?.dir).toBe('left');                // east along Via Roma, then north: a left
    expect(p.turn?.dist).toBeCloseTo(60, 0);
    expect(p.road).toBe('Via Roma');
  });
});

const straight = (len = 400, speedKmh = 30): Route => ({
  mode: 'car',
  points: [{ x: 0, z: 0, speedKmh }, { x: 0, z: -len, speedKmh }],
  distance: len, duration: len / 8, startSnap: 0, goalSnap: 0, goal: { x: 0, z: -len },
});

describe('Autopilot', () => {
  it('steers towards the line and accelerates on a straight', () => {
    const ap = new Autopilot(); ap.engage();
    const out = ap.step(straight(), { x: 3, z: -20, yaw: 0, speed: 0, dt: 0.1, manual: false, obstacle: null });
    expect(out.status).toBe('driving');
    expect(out.controls.accel).toBeGreaterThan(0);
    expect(out.controls.steer).toBeGreaterThan(0);   // the line is west of us, west is left facing north: steer left
  });

  it('slows for a bend ahead', () => {
    const bend: Route = {
      mode: 'car', distance: 200, duration: 30, startSnap: 0, goalSnap: 0, goal: { x: 100, z: -100 },
      points: [{ x: 0, z: 0, speedKmh: 50 }, { x: 0, z: -100, speedKmh: 50 }, { x: 100, z: -100, speedKmh: 50 }],
    };
    const ap = new Autopilot(); ap.engage();
    const far = ap.step(bend, { x: 0, z: -10, yaw: 0, speed: 12, dt: 0.1, manual: false, obstacle: null });
    const near = ap.step(bend, { x: 0, z: -75, yaw: 0, speed: 12, dt: 0.1, manual: false, obstacle: null });
    expect(near.targetSpeed).toBeLessThan(far.targetSpeed);
    expect(near.controls.brake).toBeGreaterThan(0);
  });

  it('stops at the destination with the handbrake, never holding the brake pedal', () => {
    const ap = new Autopilot(); ap.engage();
    const out = ap.step(straight(100), { x: 0, z: -96, yaw: 0, speed: 0.4, dt: 0.1, manual: false, obstacle: null });
    expect(out.status).toBe('arrived');
    expect(out.controls.handbrake).toBe(true);
    expect(out.controls.brake).toBe(0);
    expect(ap.active).toBe(false);
  });

  it('hands back at once on manual input', () => {
    const ap = new Autopilot(); ap.engage();
    const out = ap.step(straight(), { x: 0, z: -20, yaw: 0, speed: 5, dt: 0.1, manual: true, obstacle: null });
    expect(out.status).toBe('manual');
    expect(ap.active).toBe(false);
  });

  it('brakes for somebody in front', () => {
    const ap = new Autopilot(); ap.engage();
    const out = ap.step(straight(), { x: 0, z: -20, yaw: 0, speed: 8, dt: 0.1, manual: false, obstacle: 9 });
    expect(out.targetSpeed).toBeLessThan(4.5);   // braking curve down to a halt behind them
    expect(out.controls.brake).toBeGreaterThan(0);
  });

  it('gives up when stuck against something', () => {
    const ap = new Autopilot(); ap.engage();
    let out = ap.step(straight(), { x: 0, z: -20, yaw: 0, speed: 0, dt: 0.5, manual: false, obstacle: null });
    for (let i = 0; i < 14 && out.status === 'driving'; i++)
      out = ap.step(straight(), { x: 0, z: -20, yaw: 0, speed: 0, dt: 0.5, manual: false, obstacle: null });
    expect(out.status).toBe('blocked');
    expect(out.controls.handbrake).toBe(true);
  });

  it('reports offroute when far from the line', () => {
    const ap = new Autopilot(); ap.engage();
    const out = ap.step(straight(), { x: 80, z: -20, yaw: 0, speed: 5, dt: 0.1, manual: false, obstacle: null });
    expect(out.status).toBe('offroute');
  });
});

describe('bend braking profile', () => {
  // north 200 m, then a 90-degree turn east; 30 km/h road
  const corner: Route = {
    mode: 'car', distance: 400, duration: 60, startSnap: 0, goalSnap: 0, goal: { x: 200, z: -200 },
    points: [{ x: 0, z: 0, speedKmh: 30 }, { x: 0, z: -200, speedKmh: 30 }, { x: 200, z: -200, speedKmh: 30 }],
  };
  const limit = 30 / 3.6;

  it('holds cruising speed until a comfortable braking distance before the bend', () => {
    // 60 m and 40 m before the corner: still (nearly) cruising, no early crawl
    expect(bendTargetSpeed(corner.points, 140, limit)).toBeGreaterThan(limit * 0.95);
    expect(bendTargetSpeed(corner.points, 160, limit)).toBeGreaterThan(7);
    // 15 m before: braking has begun; at the corner: down to bend speed
    expect(bendTargetSpeed(corner.points, 185, limit)).toBeLessThan(6.5);
    expect(bendTargetSpeed(corner.points, 198, limit)).toBeLessThanOrEqual(bendSpeedFor(1.5) + 0.6);
    // past the corner it lets the car accelerate away again
    expect(bendTargetSpeed(corner.points, 230, limit)).toBeGreaterThan(limit * 0.9);
  });

  it('a gentle bend is taken faster than a sharp one', () => {
    const gentle = [{ x: 0, z: 0, speedKmh: 50 }, { x: 0, z: -200, speedKmh: 50 }, { x: 70, z: -390, speedKmh: 50 }];
    expect(bendTargetSpeed(gentle, 198, 50 / 3.6)).toBeGreaterThan(bendTargetSpeed(corner.points, 198, limit) + 1.5);
    expect(bendSpeedFor(0.2)).toBeGreaterThan(bendSpeedFor(0.6));
    expect(bendSpeedFor(0.6)).toBeGreaterThan(bendSpeedFor(1.2));
  });

  it('drives through the corner: late braking, slow at the apex, accelerates out', () => {
    const ap = new Autopilot(); ap.engage();
    let x = 0, z = -60, yaw = 0, speed = limit, atApex = Infinity, beforeBraking = 0, maxCross = 0;
    for (let t = 0; t < 60; t += 0.05) {
      const out = ap.step(corner, { x, z, yaw, speed, dt: 0.05, manual: false, obstacle: null });
      if (out.status !== 'driving') break;
      if (z < -150 && z > -165) beforeBraking = Math.max(beforeBraking, speed);   // 35-50 m before the corner
      if (Math.hypot(x, z + 200) < 12) atApex = Math.min(atApex, speed);
      maxCross = Math.max(maxCross, out.cross);
      speed = Math.max(0, speed + (out.controls.accel * 3.2 - out.controls.brake * 5.5 - speed * 0.08) * 0.05);
      if (out.controls.handbrake) speed = Math.max(0, speed - 4 * 0.05);
      yaw += out.controls.steer * Math.min(speed, 6) * 0.16 * 0.05 * (speed > 0.2 ? 1 : 0);
      x += -Math.sin(yaw) * speed * 0.05;
      z += -Math.cos(yaw) * speed * 0.05;
      if (x > 120) break;
    }
    expect(beforeBraking).toBeGreaterThan(7);        // no crawling far from the bend
    expect(atApex).toBeLessThan(5.5);                // but slow through it
    expect(x).toBeGreaterThan(120);                  // made the turn and drove away
    expect(speed).toBeGreaterThan(6);                // accelerating back towards the limit
    expect(maxCross).toBeLessThan(6);                // stayed near the line
  });
});

describe('formatting', () => {
  it('formats distances and times in Italian style', () => {
    expect(fmtDist(350)).toBe('350 m');
    expect(fmtDist(1234)).toBe('1,2 km');
    expect(fmtTime(240)).toBe('4 min');
    expect(fmtTime(3900)).toBe('1 h 05 min');
  });
});

describe('the real island graph (pipeline/overrides/nav.json)', () => {
  it('routes across the island and snaps a destination in the sea to the coast road', async () => {
    const fs = await import('node:fs');
    const data = JSON.parse(fs.readFileSync(new URL('../../pipeline/overrides/nav.json', import.meta.url), 'utf8')) as NavData;
    const g = new NavGraph(data);
    expect(g.nodeCount).toBeGreaterThan(10000);
    const west = g.route(3314, -649, -2000, -1000, 'car');   // Piazza Repubblica towards Capo Sandalo
    expect(west).not.toBeNull();
    expect(west!.distance).toBeGreaterThan(5000);
    expect(west!.distance).toBeLessThan(16000);
    const sea = g.route(3314, -649, 5200, -650, 'foot');      // out in the harbour: snap to shore
    expect(sea).not.toBeNull();
    expect(sea!.goalSnap).toBeGreaterThan(100);
  });
});

describe('Autopilot past parked cars', () => {
  // a simple kinematic car fed by the autopilot's controls, north along the straight route
  const drive = (obstacles: { x: number; z: number; kind: 'person' | 'parked' | 'moving'; yaw?: number }[], seconds = 60) => {
    const ap = new Autopilot(); ap.engage();
    let x = 0, z = 0, yaw = 0, speed = 0, minGap = Infinity, sawAvoid = false, last = null as ReturnType<Autopilot['step']> | null;
    for (let t = 0; t < seconds; t += 0.05) {
      last = ap.step(straight(400), { x, z, yaw, speed, dt: 0.05, manual: false, obstacles });
      sawAvoid ||= last.avoiding;
      if (last.status !== 'driving') break;
      speed = Math.max(0, speed + (last.controls.accel * 3.2 - last.controls.brake * 5.5 - speed * 0.08) * 0.05);
      if (last.controls.handbrake) speed = Math.max(0, speed - 4 * 0.05);
      yaw += last.controls.steer * Math.min(speed, 6) * 0.16 * 0.05 * (speed > 0.2 ? 1 : 0);
      x += -Math.sin(yaw) * speed * 0.05;
      z += -Math.cos(yaw) * speed * 0.05;
      for (const o of obstacles) if (o.kind === 'parked')
        minGap = Math.min(minGap, Math.hypot(x - o.x, z - o.z));
    }
    return { x, z, speed, minGap, sawAvoid, last };
  };
  const parked = (x: number, z: number) => ({ x, z, kind: 'parked' as const, yaw: 0 });

  it('does not stop for a parked car well clear of the line', () => {
    const ap = new Autopilot(); ap.engage();
    const out = ap.step(straight(), { x: 0, z: -20, yaw: 0, speed: 6, dt: 0.1, manual: false, obstacles: [parked(3.6, -38)] });
    expect(out.waiting).toBe(false);
    expect(out.avoiding).toBe(false);
    expect(out.targetSpeed).toBeGreaterThan(5);
  });

  it('slows and steers around a parked car encroaching on the centreline, instead of stopping', () => {
    const ap = new Autopilot(); ap.engage();
    // parked row centre ~1.1 m right of the centreline, as on Carloforte's narrow streets
    const out = ap.step(straight(), { x: 0, z: -20, yaw: 0, speed: 5, dt: 0.5, manual: false, obstacles: [parked(1.1, -38)] });
    expect(out.waiting).toBe(false);
    expect(out.avoiding).toBe(true);
    expect(out.laneOffset).toBeGreaterThan(0.2);        // offset left, away from the parked car
    expect(out.controls.steer).toBeGreaterThan(0);
    expect(out.targetSpeed).toBeGreaterThan(1);         // creeping past, not stopped
    expect(out.targetSpeed).toBeLessThan(4.5);
  });

  it('drives past a whole parked row and rejoins the line afterwards', () => {
    const row = Array.from({ length: 8 }, (_, i) => parked(1.1, -40 - i * 13));
    const r = drive(row, 90);
    expect(r.sawAvoid).toBe(true);
    expect(r.z).toBeLessThan(-170);                     // got past the row, never gave up
    expect(r.minGap).toBeGreaterThan(1.7);              // and never touched a parked car
    expect(Math.abs(r.x)).toBeLessThan(1.2);            // back near the centreline
  });

  it('weaves past staggered parked cars on alternate sides', () => {
    const row = Array.from({ length: 6 }, (_, i) => parked(i % 2 ? -1.3 : 1.3, -40 - i * 22));
    const r = drive(row, 90);
    expect(r.z).toBeLessThan(-180);
    expect(r.minGap).toBeGreaterThan(1.6);
  });

  it('waits when parked cars close the street on both sides', () => {
    const ap = new Autopilot(); ap.engage();
    const out = ap.step(straight(), {
      x: 0, z: -30, yaw: 0, speed: 3, dt: 0.1, manual: false,
      obstacles: [parked(1.1, -40), parked(-1.1, -40)],
    });
    expect(out.waiting).toBe(true);
    expect(out.targetSpeed).toBeLessThan(2.5);   // braking to a halt short of them
  });

  it('waits behind a person and never squeezes past them', () => {
    const ap = new Autopilot(); ap.engage();
    const out = ap.step(straight(), {
      x: 0, z: -20, yaw: 0, speed: 6, dt: 0.5, manual: false,
      obstacles: [{ x: 0.8, z: -32, kind: 'person' }],
    });
    expect(out.waiting).toBe(true);
    expect(out.avoiding).toBe(false);
    expect(out.targetSpeed).toBeLessThan(4.5);   // braking curve down to a halt behind them
    expect(out.controls.brake).toBeGreaterThan(0);
  });

  it('does not false-stop for parked cars on a bend', () => {
    const bend: Route = {
      mode: 'car', distance: 200, duration: 30, startSnap: 0, goalSnap: 0, goal: { x: 100, z: -100 },
      points: [{ x: 0, z: 0, speedKmh: 30, cls: 'residential' }, { x: 0, z: -100, speedKmh: 30, cls: 'residential' }, { x: 100, z: -100, speedKmh: 30, cls: 'residential' }],
    };
    const ap = new Autopilot(); ap.engage();
    // parked row on the outside of the bend and along the next street, clear of the line
    const out = ap.step(bend, {
      x: 0, z: -78, yaw: 0, speed: 5, dt: 0.1, manual: false,
      obstacles: [parked(-3.4, -102), parked(30, -103.4), parked(45, -103.4)],
    });
    expect(out.waiting).toBe(false);
    expect(out.targetSpeed).toBeGreaterThan(2);
  });

  it('does not brake for a moving car in the opposite lane', () => {
    const ap = new Autopilot(); ap.engage();
    const out = ap.step(straight(), {
      x: 0, z: -20, yaw: 0, speed: 6, dt: 0.1, manual: false,
      obstacles: [{ x: -3.2, z: -36, kind: 'moving', yaw: Math.PI }],
    });
    expect(out.waiting).toBe(false);
    expect(out.targetSpeed).toBeGreaterThan(5);
  });
});

describe('routing prefers wider streets', () => {
  // direct narrow residential street vs a slightly longer wide tertiary detour
  const wide: NavData = {
    version: 1, names: [''], classes: ['residential', 'tertiary'],
    nodes: [[0, 0], [100, 0], [50, -24], [200, 0], [-100, 0]],
    edges: [
      [0, 1, 3, 30, 0, 0],       // 100 m residential
      [0, 2, 3, 30, 0, 1],       // ~55 m tertiary
      [2, 1, 3, 30, 0, 1],       // ~55 m tertiary
      [1, 3, 3, 30, 0, 0],       // onward, residential only
      [4, 0, 3, 30, 0, 1],       // approach on the wide road
    ],
  };
  it('takes the wider road for a reasonable detour', () => {
    const r = new NavGraph(wide).route(-100, 0, 100, 0, 'car')!;
    expect(r.points.some((p) => p.z < -10)).toBe(true);
  });
  it('still reaches a destination only served by a narrow street', () => {
    const r = new NavGraph(wide).route(0, 0, 200, 0, 'car')!;
    expect(r).not.toBeNull();
    expect(r.goal).toEqual({ x: 200, z: 0 });
  });
});
