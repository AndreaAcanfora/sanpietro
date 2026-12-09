/**
 * Navigator core: the road graph (world/nav.json, built by pipeline/build_nav.py from OpenStreetMap),
 * A* routing on it, route progress/turns, and the autopilot controller. Pure (no three.js, no DOM),
 * so it is tested on its own (nav.test.ts).
 *
 * Graph format: nodes are [x, z] in game metres; edges are [a, b, flags, speedKmh, nameIndex] with
 * flags bit 1 = cars may use it, bit 2 = on foot, bit 4 = one-way for cars (a -> b only; on foot
 * both ways). Coordinates: x east, z south, yaw 0 faces north, forward = (-sin yaw, -cos yaw),
 * steering positive = left, as everywhere else in the game.
 */

export type NavMode = 'car' | 'foot';
export interface NavData {
  version: number;
  source?: string;
  generated?: string;
  names: string[];
  classes?: string[];
  nodes: [number, number][];
  /** [a, b, flags, speedKmh, nameIndex, classIndex?] */
  edges: [number, number, number, number, number, number?][];
}
export interface NavPoint { x: number; z: number; name?: string; speedKmh?: number }
export interface Route {
  mode: NavMode;
  points: NavPoint[];
  /** metres along the route (including the short links from/to the road) */
  distance: number;
  /** seconds, at the edge speeds (cars) or walking pace */
  duration: number;
  /** how far the start / destination were from the nearest usable road, metres */
  startSnap: number;
  goalSnap: number;
  goal: { x: number; z: number };
}
export interface Snap { x: number; z: number; dist: number; edge: number; t: number }

const CAR = 1, FOOT = 2, ONEWAY = 4;
const CELL = 100;                 // spatial grid for snapping, metres
const WALK_MS = 1.4;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

interface Adj { to: number; edge: number; len: number; time: number }

export class NavGraph {
  private adj: Record<NavMode, Adj[][]>;
  private grid = new Map<string, number[]>();
  readonly source: string;

  constructor(private data: NavData) {
    this.source = data.source ?? 'OpenStreetMap contributors (ODbL)';
    const n = data.nodes.length;
    this.adj = { car: Array.from({ length: n }, () => []), foot: Array.from({ length: n }, () => []) };
    data.edges.forEach((e, i) => {
      const [a, b, flags] = e;
      const len = this.edgeLen(i);
      if (len < 0.05) return;
      if (flags & CAR) {
        this.adj.car[a].push({ to: b, edge: i, len, time: len / this.edgeSpeed(i, 'car') });
        if (!(flags & ONEWAY)) this.adj.car[b].push({ to: a, edge: i, len, time: len / this.edgeSpeed(i, 'car') });
      }
      if (flags & FOOT) {
        this.adj.foot[a].push({ to: b, edge: i, len, time: len / this.edgeSpeed(i, 'foot') });
        this.adj.foot[b].push({ to: a, edge: i, len, time: len / this.edgeSpeed(i, 'foot') });
      }
      // spatial grid over the edge's bounding box, for snapping
      const [ax, az] = data.nodes[a], [bx, bz] = data.nodes[b];
      for (let cx = Math.floor(Math.min(ax, bx) / CELL); cx <= Math.floor(Math.max(ax, bx) / CELL); cx++)
        for (let cz = Math.floor(Math.min(az, bz) / CELL); cz <= Math.floor(Math.max(az, bz) / CELL); cz++) {
          const key = `${cx},${cz}`;
          const list = this.grid.get(key);
          if (list) list.push(i); else this.grid.set(key, [i]);
        }
    });
  }

  get nodeCount() { return this.data.nodes.length; }
  get edgeCount() { return this.data.edges.length; }

  private edgeLen(i: number): number {
    const [a, b] = this.data.edges[i];
    const [ax, az] = this.data.nodes[a], [bx, bz] = this.data.nodes[b];
    return Math.hypot(bx - ax, bz - az);
  }
  /** cruising speed on an edge, m/s (the file's km/h, kept sane; walking pace on foot) */
  edgeSpeed(i: number, mode: NavMode): number {
    const cls = this.data.classes?.[this.data.edges[i][5] ?? -1] ?? '';
    if (mode === 'foot') return cls === 'steps' ? 0.5 : cls === 'path' || cls === 'track' ? 1.1 : WALK_MS;
    const kmh = this.data.edges[i][3] || 30;
    // nobody cruises at the limit through a town; dirt tracks and service roads are slower still,
    // so the router prefers real streets over a shortcut across the fields
    const rough = cls === 'track' ? 0.55 : cls === 'service' ? 0.7 : 1;
    return clamp(kmh, 8, 60) / 3.6 * 0.85 * rough;
  }
  edgeName(i: number): string { return this.data.names[this.data.edges[i][4]] ?? ''; }

  /** nearest point on a road usable in this mode; searches widening rings up to maxDist */
  snap(x: number, z: number, mode: NavMode, maxDist = 2500): Snap | null {
    const want = mode === 'car' ? CAR : FOOT;
    let best: Snap | null = null as Snap | null;
    const seen = new Set<number>();
    for (let ring = 0; ring * CELL <= maxDist + CELL; ring++) {
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      for (let ix = cx - ring; ix <= cx + ring; ix++)
        for (let iz = cz - ring; iz <= cz + ring; iz++) {
          if (ring > 0 && Math.abs(ix - cx) !== ring && Math.abs(iz - cz) !== ring) continue;
          for (const i of this.grid.get(`${ix},${iz}`) ?? []) {
            if (seen.has(i)) continue;
            seen.add(i);
            const [a, b, flags] = this.data.edges[i];
            if (!(flags & want)) continue;
            const [ax, az] = this.data.nodes[a], [bx, bz] = this.data.nodes[b];
            const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
            const t = l2 ? clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1) : 0;
            const px = ax + dx * t, pz = az + dz * t;
            const dist = Math.hypot(x - px, z - pz);
            if (!best || dist < best.dist) best = { x: px, z: pz, dist, edge: i, t };
          }
        }
      // a whole ring beyond the best hit cannot beat it
      if (best && ring * CELL > best.dist + CELL) break;
    }
    return best && best.dist <= maxDist ? best : null;
  }

  /**
   * A* from (x0, z0) to (x1, z1). Both ends snap to the nearest usable road (so a destination in
   * the sea or inside a building routes to the closest road and says how far it snapped). Null
   * when either end has no road within reach or the graph has no way through.
   */
  route(x0: number, z0: number, x1: number, z1: number, mode: NavMode): Route | null {
    const s = this.snap(x0, z0, mode), g = this.snap(x1, z1, mode);
    if (!s || !g) return null;
    const n = this.data.nodes.length, START = n, GOAL = n + 1;
    const adj = this.adj[mode];
    const speed = (i: number) => this.edgeSpeed(i, mode);
    // virtual start/goal on their snapped edges, honouring one-ways for cars
    const fromStart: Adj[] = [];
    {
      const [a, b, flags] = this.data.edges[s.edge], len = this.edgeLen(s.edge);
      const oneway = mode === 'car' && (flags & ONEWAY);
      if (!oneway || s.t < 0.999) fromStart.push({ to: b, edge: s.edge, len: len * (1 - s.t), time: len * (1 - s.t) / speed(s.edge) });
      if (!oneway) fromStart.push({ to: a, edge: s.edge, len: len * s.t, time: len * s.t / speed(s.edge) });
      if (s.edge === g.edge && (!oneway || g.t >= s.t))
        fromStart.push({ to: GOAL, edge: s.edge, len: len * Math.abs(g.t - s.t), time: len * Math.abs(g.t - s.t) / speed(s.edge) });
    }
    const toGoal = new Map<number, Adj>();
    {
      const [a, b, flags] = this.data.edges[g.edge], len = this.edgeLen(g.edge);
      const oneway = mode === 'car' && (flags & ONEWAY);
      // arrive at the goal point travelling a->b (from a) or b->a (from b, if allowed)
      toGoal.set(a, { to: GOAL, edge: g.edge, len: len * g.t, time: len * g.t / speed(g.edge) });
      if (!oneway) toGoal.set(b, { to: GOAL, edge: g.edge, len: len * (1 - g.t), time: len * (1 - g.t) / speed(g.edge) });
    }
    const maxSpeed = mode === 'car' ? 60 / 3.6 : WALK_MS;
    const h = (i: number) => {
      if (i === GOAL) return 0;
      const [x, z] = i === START ? [s.x, s.z] : this.data.nodes[i];
      return Math.hypot(g.x - x, g.z - z) / maxSpeed;
    };
    const dist = new Float64Array(n + 2).fill(Infinity);
    const prev = new Int32Array(n + 2).fill(-1);
    const prevEdge = new Int32Array(n + 2).fill(-1);
    dist[START] = 0;
    // binary heap of [f, node]
    const heap: [number, number][] = [[h(START), START]];
    const push = (f: number, i: number) => {
      heap.push([f, i]);
      let c = heap.length - 1;
      while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; }
    };
    const pop = (): [number, number] => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let c = 0;
        for (;;) {
          const l = 2 * c + 1, r = l + 1;
          let m = c;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === c) break;
          [heap[m], heap[c]] = [heap[c], heap[m]]; c = m;
        }
      }
      return top;
    };
    let found = false;
    while (heap.length) {
      const [f, u] = pop();
      if (f > dist[u] + h(u) + 1e-9) continue;
      if (u === GOAL) { found = true; break; }
      const next: Adj[] = u === START ? fromStart : adj[u];
      const goalEdge = u !== START ? toGoal.get(u) : undefined;
      const all = goalEdge ? [...next, goalEdge] : next;
      for (const e of all) {
        const nd = dist[u] + e.time + e.len * 0.001;   // a whisper of distance, to break ties towards shorter
        if (nd < dist[e.to] - 1e-9) { dist[e.to] = nd; prev[e.to] = u; prevEdge[e.to] = e.edge; push(nd + h(e.to), e.to); }
      }
    }
    if (!found) return null;
    // rebuild: goal snap, the nodes, start snap; then the short links to the real ends
    const chain: NavPoint[] = [{ x: g.x, z: g.z, name: this.edgeName(g.edge), speedKmh: this.data.edges[g.edge][3] || undefined }];
    let distance = 0, duration = 0;
    for (let u = GOAL; prev[u] !== -1;) {
      const e = prevEdge[u];
      u = prev[u];
      const p = u === START ? { x: s.x, z: s.z } : { x: this.data.nodes[u][0], z: this.data.nodes[u][1] };
      const last = chain[chain.length - 1];
      const len = Math.hypot(last.x - p.x, last.z - p.z);
      distance += len;
      duration += len / speed(e);
      chain.push({ ...p, name: this.edgeName(e), speedKmh: this.data.edges[e][3] || undefined });
    }
    chain.reverse();
    const points: NavPoint[] = [];
    if (s.dist > 3) { points.push({ x: x0, z: z0 }); distance += s.dist; duration += s.dist / (mode === 'car' ? 3 : WALK_MS); }
    points.push(...chain);
    if (g.dist > 3) { points.push({ x: x1, z: z1 }); distance += g.dist; duration += g.dist / WALK_MS; }
    return { mode, points, distance, duration, startSnap: s.dist, goalSnap: g.dist, goal: { x: g.x, z: g.z } };
  }
}

// -------------------------------------------------------------------------------- route following

export interface Progress {
  /** metres from the start of the route to the nearest point on it */
  along: number;
  /** metres still to go */
  remaining: number;
  /** metres away from the line, sideways */
  cross: number;
  /** the point on the line nearest to us */
  x: number; z: number;
  /** the next real turn (over ~25 degrees) and how far it is, or null on a straight run to the end */
  turn: { dist: number; dir: 'left' | 'right'; name: string } | null;
  /** the road we are on now, if it has a name */
  road: string;
  total: number;
}

const segLens = (points: NavPoint[]) => {
  const cum = [0];
  for (let i = 1; i < points.length; i++)
    cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  return cum;
};

/** where we are along a route: nearest point, what's left, the next turn */
export function routeProgress(points: NavPoint[], x: number, z: number): Progress {
  const cum = segLens(points), total = cum[cum.length - 1] ?? 0;
  let best = { d2: Infinity, along: 0, x: points[0]?.x ?? x, z: points[0]?.z ?? z, seg: 0 };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
    const t = l2 ? clamp(((x - a.x) * dx + (z - a.z) * dz) / l2, 0, 1) : 0;
    const px = a.x + dx * t, pz = a.z + dz * t;
    const d2 = (x - px) ** 2 + (z - pz) ** 2;
    if (d2 < best.d2) best = { d2, along: cum[i - 1] + Math.sqrt(l2) * t, x: px, z: pz, seg: i - 1 };
  }
  // the next vertex where the heading really changes
  let turn: Progress['turn'] = null;
  for (let i = Math.max(1, best.seg + 1); i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const h1 = Math.atan2(-(b.x - a.x), -(b.z - a.z)), h2 = Math.atan2(-(c.x - b.x), -(c.z - b.z));
    const d = wrapAngle(h2 - h1);
    if (Math.abs(d) > 0.45 && cum[i] > best.along + 2) {
      turn = { dist: cum[i] - best.along, dir: d > 0 ? 'left' : 'right', name: c.name ?? '' };
      break;
    }
  }
  return {
    along: best.along, remaining: Math.max(0, total - best.along), cross: Math.sqrt(best.d2),
    x: best.x, z: best.z, turn, road: points[best.seg + 1]?.name ?? points[best.seg]?.name ?? '', total,
  };
}

/** the point `ahead` metres further along the route from `along` (the pure-pursuit target) */
export function pointAhead(points: NavPoint[], along: number, ahead: number): NavPoint {
  const cum = segLens(points);
  const want = Math.min(along + ahead, cum[cum.length - 1] ?? 0);
  let i = 1;
  while (i < cum.length - 1 && cum[i] < want) i++;
  const a = points[i - 1], b = points[i] ?? a;
  const len = (cum[i] ?? 0) - cum[i - 1];
  const t = len > 0 ? clamp((want - cum[i - 1]) / len, 0, 1) : 0;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, name: b.name, speedKmh: b.speedKmh };
}

/** the sharpest heading change in the next `window` metres (for slowing into bends and junctions) */
export function bendAhead(points: NavPoint[], along: number, window: number): number {
  const cum = segLens(points);
  let worst = 0;
  for (let i = 1; i < points.length - 1; i++) {
    if (cum[i] < along || cum[i] > along + window) continue;
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const h1 = Math.atan2(-(b.x - a.x), -(b.z - a.z)), h2 = Math.atan2(-(c.x - b.x), -(c.z - b.z));
    worst = Math.max(worst, Math.abs(wrapAngle(h2 - h1)));
  }
  return worst;
}

// -------------------------------------------------------------------------------- the autopilot

export interface AutoControls { accel: number; brake: number; steer: number; handbrake: boolean }
export type AutoStatus = 'off' | 'driving' | 'arrived' | 'blocked' | 'manual' | 'offroute';
export interface AutoInput {
  x: number; z: number; yaw: number;
  /** forward speed m/s (negative in reverse) */
  speed: number;
  dt: number;
  /** the driver touched a driving control: hand back at once */
  manual: boolean;
  /** metres to a person/car straight ahead, or null when clear */
  obstacle: number | null;
}
export interface AutoOutput {
  controls: AutoControls;
  status: AutoStatus;
  /** m/s it is aiming for */
  targetSpeed: number;
  remaining: number;
  cross: number;
}

const STOP: AutoControls = { accel: 0, brake: 0, steer: 0, handbrake: true };

/**
 * Drives along a route by feeding the ordinary driving controls (car/physics.ts): pure-pursuit
 * steering, a target speed from the road's limit, the bends ahead and the distance left, and a
 * pedal controller that brakes to a halt without ever holding the brake pedal at a standstill
 * (that would engage reverse: the handbrake holds the car instead). It gives up — with the
 * handbrake on — when the driver takes over, when it is stuck against something, or when the
 * route is lost; the caller re-routes on 'offroute' and may re-engage.
 */
export class Autopilot {
  active = false;
  status: AutoStatus = 'off';
  private stuckT = 0;
  private graceT = 0;
  private progressAt = { remaining: Infinity, t: 0 };

  engage() { this.active = true; this.status = 'driving'; this.stuckT = 0; this.graceT = 1.2; this.progressAt.t = 0; }
  disengage(status: AutoStatus = 'off') { this.active = false; this.status = status; }

  step(route: Route, inp: AutoInput): AutoOutput {
    const prog = routeProgress(route.points, inp.x, inp.z);
    const out = (controls: AutoControls, status: AutoStatus, targetSpeed = 0): AutoOutput =>
      ({ controls, status, targetSpeed, remaining: prog.remaining, cross: prog.cross });
    if (!this.active) return out(STOP, this.status);
    if (inp.manual) { this.disengage('manual'); return out(STOP, 'manual'); }
    const toGoal = Math.hypot(route.goal.x - inp.x, route.goal.z - inp.z);
    if (prog.remaining < 7 || toGoal < 7) {
      if (Math.abs(inp.speed) > 1.2) return out({ accel: 0, brake: 0.8, steer: 0, handbrake: false }, 'driving', 0);
      this.disengage('arrived');
      return out(STOP, 'arrived');
    }
    if (prog.cross > 40) { this.disengage('offroute'); return out(STOP, 'offroute'); }

    // steering: pure pursuit, looking further ahead the faster we go
    const look = clamp(6 + Math.abs(inp.speed) * 0.9, 7, 26);
    const target = pointAhead(route.points, prog.along, look);
    const wantYaw = Math.atan2(-(target.x - inp.x), -(target.z - inp.z));
    const diff = wrapAngle(wantYaw - inp.yaw);
    const steer = clamp(diff * 1.7, -1, 1);

    // target speed: the road, the bends, the end of the route, whatever is in front
    const limit = clamp((target.speedKmh || 30), 10, 50) / 3.6;
    const bend = bendAhead(route.points, prog.along, 45);
    const bendSpeed = bend > 0.9 ? 3.6 : bend > 0.55 ? 5.2 : bend > 0.32 ? 7.2 : bend > 0.17 ? 9.5 : limit;
    let v = Math.min(limit, bendSpeed);
    v = Math.min(v, Math.sqrt(2 * 1.6 * Math.max(prog.remaining - 5, 0)) + 0.8);   // arrive gently
    if (Math.abs(diff) > 0.7) v = Math.min(v, 3);                                   // pointing the wrong way: creep round
    if (inp.obstacle !== null) v = Math.min(v, clamp((inp.obstacle - 5) * 0.55, 0, v));

    // pedals
    const err = v - inp.speed;
    let accel = 0, brake = 0, handbrake = false;
    if (inp.speed < -0.3) { accel = 0.7; }                                          // rolling backwards: stop that first
    else if (err > 0.25) accel = clamp(err * 0.32, 0.12, 0.85);
    else if (err < -0.6) brake = clamp(-err * 0.4, 0.15, 1);
    if (v < 0.4 && Math.abs(inp.speed) < 0.5) { brake = 0; handbrake = true; accel = 0; }  // hold, never reverse

    // stuck against a wall/car the graph does not know about
    this.graceT = Math.max(0, this.graceT - inp.dt);
    if (this.graceT === 0 && v > 2 && Math.abs(inp.speed) < 0.35 && accel > 0.15) {
      this.stuckT += inp.dt;
      if (this.stuckT > 4) { this.disengage('blocked'); return out(STOP, 'blocked', v); }
    } else this.stuckT = 0;
    // no real progress for a while (wedged in a courtyard, against a parked car): give up
    if (this.progressAt.t === 0) this.progressAt = { remaining: prog.remaining, t: 0.001 };
    else {
      this.progressAt.t += inp.dt;
      if (prog.remaining < this.progressAt.remaining - 3)
        this.progressAt = { remaining: prog.remaining, t: 0.001 };
      else if (this.progressAt.t > 8 && v > 0.8 && this.graceT === 0) {
        this.disengage('blocked');
        return out(STOP, 'blocked', v);
      }
    }

    return out({ accel, brake, steer, handbrake }, 'driving', v);
  }
}

/** "1,2 km" / "350 m" */
export function fmtDist(m: number): string {
  if (m < 950) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toFixed(1).replace('.', ',')} km`;
}
/** "12 min" / "1 h 05 min" / "40 s" */
export function fmtTime(s: number): string {
  if (s < 90) return `${Math.max(5, Math.round(s / 5) * 5)} s`;
  const min = Math.round(s / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}
