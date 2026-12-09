import { describe, expect, it } from 'vitest';
import { Autopilot, NavGraph, fmtDist, fmtTime, routeProgress, type NavData, type Route } from '../src/nav';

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
    expect(out.targetSpeed).toBeLessThan(3);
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
