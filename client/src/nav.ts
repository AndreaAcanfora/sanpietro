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
export interface NavPoint { x: number; z: number; name?: string; speedKmh?: number; cls?: string }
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
/** pace on foot for ETAs and routing, m/s: the player's brisk walk, discounted for turns */
const WALK_MS = 3.2;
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
        // routing cost only (ETA still uses the plain speed): narrow streets, where the parked
        // row sits almost on the centreline and the autopilot must squeeze past, cost extra, so
        // a reasonably short detour on wider roads wins; a destination in a narrow street is
        // still reached, there is simply no alternative to prefer
        const t = len / this.edgeSpeed(i, 'car') * this.comfort(i);
        this.adj.car[a].push({ to: b, edge: i, len, time: t });
        if (!(flags & ONEWAY)) this.adj.car[b].push({ to: a, edge: i, len, time: t });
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
    if (mode === 'foot') return cls === 'steps' ? 1.2 : cls === 'path' || cls === 'track' ? 2.6 : WALK_MS;
    const kmh = this.data.edges[i][3] || 30;
    // nobody cruises at the limit through a town; dirt tracks and service roads are slower still,
    // so the router prefers real streets over a shortcut across the fields
    const rough = cls === 'track' ? 0.55 : cls === 'service' ? 0.7 : 1;
    return clamp(kmh, 8, 60) / 3.6 * 0.85 * rough;
  }
  edgeName(i: number): string { return this.data.names[this.data.edges[i][4]] ?? ''; }
  edgeClass(i: number): string { return this.data.classes?.[this.data.edges[i][5] ?? -1] ?? ''; }
  /** how much a car edge's routing cost is inflated for narrowness (see the constructor) */
  private comfort(i: number): number {
    switch (this.edgeClass(i)) {
      case 'living_street': return 1.7;
      case 'service': return 1.55;
      case 'track': return 1.8;
      case 'residential': return 1.18;
      case 'unclassified': return 1.05;
      default: return 1;
    }
  }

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
    const cf = (i: number) => mode === 'car' ? this.comfort(i) : 1;   // virtual edges pay it too
    // virtual start/goal on their snapped edges, honouring one-ways for cars
    const fromStart: Adj[] = [];
    {
      const [a, b, flags] = this.data.edges[s.edge], len = this.edgeLen(s.edge);
      const oneway = mode === 'car' && (flags & ONEWAY);
      if (!oneway || s.t < 0.999) fromStart.push({ to: b, edge: s.edge, len: len * (1 - s.t), time: len * (1 - s.t) / speed(s.edge) * cf(s.edge) });
      if (!oneway) fromStart.push({ to: a, edge: s.edge, len: len * s.t, time: len * s.t / speed(s.edge) * cf(s.edge) });
      if (s.edge === g.edge && (!oneway || g.t >= s.t))
        fromStart.push({ to: GOAL, edge: s.edge, len: len * Math.abs(g.t - s.t), time: len * Math.abs(g.t - s.t) / speed(s.edge) * cf(s.edge) });
    }
    const toGoal = new Map<number, Adj>();
    {
      const [a, b, flags] = this.data.edges[g.edge], len = this.edgeLen(g.edge);
      const oneway = mode === 'car' && (flags & ONEWAY);
      // arrive at the goal point travelling a->b (from a) or b->a (from b, if allowed)
      toGoal.set(a, { to: GOAL, edge: g.edge, len: len * g.t, time: len * g.t / speed(g.edge) * cf(g.edge) });
      if (!oneway) toGoal.set(b, { to: GOAL, edge: g.edge, len: len * (1 - g.t), time: len * (1 - g.t) / speed(g.edge) * cf(g.edge) });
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
    const chain: NavPoint[] = [{ x: g.x, z: g.z, name: this.edgeName(g.edge), speedKmh: this.data.edges[g.edge][3] || undefined, cls: this.edgeClass(g.edge) }];
    let distance = 0, duration = 0;
    for (let u = GOAL; prev[u] !== -1;) {
      const e = prevEdge[u];
      u = prev[u];
      const p = u === START ? { x: s.x, z: s.z } : { x: this.data.nodes[u][0], z: this.data.nodes[u][1] };
      const last = chain[chain.length - 1];
      const len = Math.hypot(last.x - p.x, last.z - p.z);
      distance += len;
      duration += len / speed(e);
      chain.push({ ...p, name: this.edgeName(e), speedKmh: this.data.edges[e][3] || undefined, cls: this.edgeClass(e) });
    }
    chain.reverse();
    // in a car, iron out the small zig-zags of the OSM centreline so the line (and the car
    // following it) runs down the middle of the carriageway instead of weaving towards the
    // parked rows; sharp junctions keep their corner, only gentle bends are smoothed
    const smoothed = mode === 'car' ? smoothCentreline(chain) : chain;
    const points: NavPoint[] = [];
    if (s.dist > 3) { points.push({ x: x0, z: z0 }); distance += s.dist; duration += s.dist / (mode === 'car' ? 3 : WALK_MS); }
    points.push(...smoothed);
    if (g.dist > 3) { points.push({ x: x1, z: z1 }); distance += g.dist; duration += g.dist / WALK_MS; }
    return { mode, points, distance, duration, startSnap: s.dist, goalSnap: g.dist, goal: { x: g.x, z: g.z } };
  }
}

/** gentle Laplacian smoothing of a route's centreline, preserving sharp corners (junctions) */
export function smoothCentreline(points: NavPoint[]): NavPoint[] {
  if (points.length < 3) return points;
  // densify first, so smoothing moves the line by decimetres, not metres
  const dense: NavPoint[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(len / 12));
    for (let s = 1; s <= steps; s++)
      dense.push({ ...(s === steps ? b : a), x: a.x + (b.x - a.x) * s / steps, z: a.z + (b.z - a.z) * s / steps });
  }
  let cur = dense;
  for (let pass = 0; pass < 2; pass++) {
    const next = cur.map((p) => ({ ...p }));
    for (let i = 1; i < cur.length - 1; i++) {
      const a = cur[i - 1], b = cur[i], c = cur[i + 1];
      const h1 = Math.atan2(-(b.x - a.x), -(b.z - a.z)), h2 = Math.atan2(-(c.x - b.x), -(c.z - b.z));
      if (Math.abs(wrapAngle(h2 - h1)) > 0.7) continue;   // a real corner: keep it
      next[i].x = b.x + ((a.x + c.x) / 2 - b.x) * 0.35;
      next[i].z = b.z + ((a.z + c.z) / 2 - b.z) * 0.35;
    }
    cur = next;
  }
  return cur;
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
  // the next place where the heading really changes (measured over ~18 m either side, so a
  // smoothed bend still counts as one turn)
  let turn: Progress['turn'] = null;
  const headingAt = (from: number, to: number) => {
    const a = pointAhead(points, from, 0), b = pointAhead(points, to, 0);
    return Math.atan2(-(b.x - a.x), -(b.z - a.z));
  };
  let peak = 0;
  for (let i = Math.max(1, best.seg + 1); i < points.length - 1; i++) {
    if (cum[i] < best.along + 2) continue;
    const d = wrapAngle(headingAt(cum[i], cum[i] + 18) - headingAt(Math.max(0, cum[i] - 18), cum[i]));
    if (Math.abs(d) > peak) {
      peak = Math.abs(d);
      if (peak > 0.45) turn = { dist: cum[i] - best.along, dir: d > 0 ? 'left' : 'right', name: points[i + 1].name ?? '' };
    } else if (turn && Math.abs(d) < peak * 0.5) break;   // past the corner itself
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
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, name: b.name, speedKmh: b.speedKmh, cls: b.cls };
}

/** the sharpest heading change in the next `window` metres (for slowing into bends and junctions) */
export function bendAhead(points: NavPoint[], along: number, window: number): number {
  const headingAt = (from: number, to: number) => {
    const a = pointAhead(points, from, 0), b = pointAhead(points, to, 0);
    return Math.atan2(-(b.x - a.x), -(b.z - a.z));
  };
  let worst = 0;
  for (let s = along; s < along + window; s += 6)
    worst = Math.max(worst, Math.abs(wrapAngle(headingAt(s + 12, s + 30) - headingAt(Math.max(0, s - 6), s + 12))));
  return worst;
}

/** speed for a bend of this heading change, m/s (Infinity: no need to slow); interpolated
 * between anchor angles so the braking profile has no steps */
export function bendSpeedFor(angle: number): number {
  const anchors: [number, number][] = [[0.17, 9.8], [0.32, 7.8], [0.55, 5.8], [0.9, 4.0], [1.4, 3.4]];
  if (angle <= anchors[0][0]) return Infinity;
  for (let i = 1; i < anchors.length; i++) {
    if (angle <= anchors[i][0]) {
      const [a0, v0] = anchors[i - 1], [a1, v1] = anchors[i];
      return v0 + (v1 - v0) * ((angle - a0) / (a1 - a0));
    }
  }
  return anchors[anchors.length - 1][1];
}

/**
 * Target speed for the bends ahead, braking only as late as the bend requires: each bend
 * allows sqrt(bendSpeed^2 + 2 * decel * distanceToBend), so the car holds its cruising
 * speed until a comfortable braking distance before the bend instead of dropping to bend
 * speed the moment a turn appears 50 m ahead (the old behaviour, which crawled).
 */
export function bendTargetSpeed(points: NavPoint[], along: number, limit: number): number {
  const headingAt = (from: number, to: number) => {
    const a = pointAhead(points, from, 0), b = pointAhead(points, to, 0);
    return Math.atan2(-(b.x - a.x), -(b.z - a.z));
  };
  const DECEL = 2.1;   // comfortable braking, m/s^2
  let v = limit;
  for (let s = along - 12; s < along + 54; s += 2) {
    const angle = Math.abs(wrapAngle(headingAt(s + 12, s + 30) - headingAt(Math.max(0, s - 6), s + 12)));
    const vb = bendSpeedFor(angle);
    if (!Number.isFinite(vb)) continue;
    // the heading pivot is s + 12; the bend itself starts a little before it
    const dist = Math.max(0, s + 6 - along);
    v = Math.min(v, Math.sqrt(vb * vb + 2 * DECEL * dist));
  }
  return v;
}

/** signed position of a point in the route's frame: metres along, metres left of the line */
export function routeFrame(points: NavPoint[], x: number, z: number): { along: number; left: number; dirX: number; dirZ: number } {
  const cum = segLens(points);
  let best = { d2: Infinity, along: 0, left: 0, dirX: 0, dirZ: -1 };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
    const t = l2 ? clamp(((x - a.x) * dx + (z - a.z) * dz) / l2, 0, 1) : 0;
    const px = a.x + dx * t, pz = a.z + dz * t;
    const d2 = (x - px) ** 2 + (z - pz) ** 2;
    if (d2 < best.d2) {
      const l = Math.sqrt(l2) || 1, ux = dx / l, uz = dz / l;
      // left of travel (facing north, left is west): (uz, -ux)
      best = { d2, along: cum[i - 1] + l * t, left: (x - px) * uz - (z - pz) * ux, dirX: ux, dirZ: uz };
    }
  }
  return best;
}

// -------------------------------------------------------------------------------- the autopilot

export interface AutoControls { accel: number; brake: number; steer: number; handbrake: boolean }
export type AutoStatus = 'off' | 'driving' | 'arrived' | 'blocked' | 'manual' | 'offroute';
/** something in the street the autopilot must not hit. Parked cars may be squeezed past when
 * there is a gap; people and moving cars are never overtaken, the car waits behind them. */
export interface NavObstacle {
  x: number; z: number;
  kind: 'person' | 'parked' | 'moving';
  yaw?: number;
  halfLen?: number;
  halfWid?: number;
}
export interface AutoInput {
  x: number; z: number; yaw: number;
  /** forward speed m/s (negative in reverse) */
  speed: number;
  dt: number;
  /** the driver touched a driving control: hand back at once */
  manual: boolean;
  /** people and cars near the route (parked ones included) */
  obstacles?: NavObstacle[];
  /** legacy: metres to a person/car straight ahead, or null when clear */
  obstacle?: number | null;
}
export interface AutoOutput {
  controls: AutoControls;
  status: AutoStatus;
  /** m/s it is aiming for */
  targetSpeed: number;
  remaining: number;
  cross: number;
  /** lateral offset from the line it is aiming for, metres left (squeezing past parked cars) */
  laneOffset: number;
  /** it is offset from the line to pass something parked */
  avoiding: boolean;
  /** it is stopped/slowing because the way ahead is truly blocked (person, moving car, no gap) */
  waiting: boolean;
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
  /** smoothed lateral offset from the line (metres left), for passing parked cars */
  private offset = 0;
  private progressAt = { remaining: Infinity, t: 0 };

  engage() { this.active = true; this.status = 'driving'; this.stuckT = 0; this.graceT = 1.2; this.progressAt.t = 0; this.offset = 0; }
  disengage(status: AutoStatus = 'off') { this.active = false; this.status = status; }

  step(route: Route, inp: AutoInput): AutoOutput {
    const prog = routeProgress(route.points, inp.x, inp.z);
    let avoiding = false, waiting = false;
    const out = (controls: AutoControls, status: AutoStatus, targetSpeed = 0): AutoOutput =>
      ({ controls, status, targetSpeed, remaining: prog.remaining, cross: prog.cross, laneOffset: this.offset, avoiding, waiting });
    if (!this.active) return out(STOP, this.status);
    if (inp.manual) { this.disengage('manual'); return out(STOP, 'manual'); }
    const toGoal = Math.hypot(route.goal.x - inp.x, route.goal.z - inp.z);
    if (prog.remaining < 7 || toGoal < 7) {
      if (Math.abs(inp.speed) > 1.2) return out({ accel: 0, brake: 0.8, steer: 0, handbrake: false }, 'driving', 0);
      this.disengage('arrived');
      return out(STOP, 'arrived');
    }
    if (prog.cross > 40) { this.disengage('offroute'); return out(STOP, 'offroute'); }

    // --- what is in the street ahead, in the route's frame ---------------------------------
    // On Carloforte's narrow streets the parked row stands 25 cm from the kerb, so its centre
    // is often barely a metre from the OSM centreline: following the line literally means
    // driving at the parked cars, and braking for every one of them means never moving. So
    // the autopilot picks a lateral offset with a clear corridor (slowly squeezing past when
    // the gap is tight) and only waits when there is no gap, or a person / moving car is in
    // the way (those are never overtaken).
    const me = routeFrame(route.points, inp.x, inp.z);
    const here = pointAhead(route.points, prog.along, 0);
    const halfRoad = here.cls === 'living_street' || here.cls === 'service' ? 2.7
      : here.cls === 'track' ? 2.5
      : here.cls === 'residential' ? 3.2
      : here.cls === 'unclassified' ? 3.5
      : here.cls === 'tertiary' ? 3.9
      : here.cls ? 4.3
      : (here.speedKmh || 30) <= 20 ? 2.8 : 3.4;
    const maxOffset = Math.min(2.3, Math.max(0, halfRoad - 1.05));
    interface Seen { dAlong: number; left: number; latExt: number; lonExt: number; kind: NavObstacle['kind'] }
    const seen: Seen[] = [];
    const window = clamp(16 + Math.abs(inp.speed) * 3, 18, 36);
    for (const o of inp.obstacles ?? []) {
      const f = routeFrame(route.points, o.x, o.z);
      const dAlong = f.along - me.along;
      if (dAlong < -5 || dAlong > window || Math.abs(f.left) > halfRoad + 2.5) continue;
      const halfLen = o.halfLen ?? (o.kind === 'person' ? 0.35 : 2.15);
      const halfWid = o.halfWid ?? (o.kind === 'person' ? 0.35 : 0.9);
      // the obstacle's footprint projected across/along the route (a parked car may be angled)
      let latExt = halfWid, lonExt = halfLen;
      if (o.yaw !== undefined && o.kind !== 'person') {
        const fx = -Math.sin(o.yaw), fz = -Math.cos(o.yaw);        // its forward
        const across = Math.abs(fx * f.dirZ - fz * f.dirX);        // |forward x routeDir|
        const alongDot = Math.abs(fx * f.dirX + fz * f.dirZ);
        latExt = halfLen * across + halfWid * alongDot;
        lonExt = halfLen * alongDot + halfWid * across;
      }
      seen.push({ dAlong, left: f.left, latExt, lonExt, kind: o.kind });
    }
    const NEED = 1.0;   // half our width plus a margin
    // people and moving cars in/near our corridor: wait behind them, never squeeze past
    let waitGap: number | null = null;
    for (const o of seen) {
      if (o.kind === 'parked') continue;
      if (o.dAlong > -2 && Math.abs(o.left) < o.latExt + NEED + 0.55)
        waitGap = Math.min(waitGap ?? Infinity, o.dAlong - o.lonExt - 2.2);
    }
    if (inp.obstacle !== null && inp.obstacle !== undefined)
      waitGap = Math.min(waitGap ?? Infinity, inp.obstacle - 2.2);
    // choose the offset with a clear corridor past the parked cars
    let chosen = 0, chosenClear = Infinity, squeeze = false;
    // only the next cluster of parked cars decides the offset: staggered rows on alternate
    // sides are passed one cluster at a time, weaving gently, not with one impossible offset
    const cluster = seen.filter((o) => o.kind === 'parked' && o.dAlong > -o.lonExt - 2);
    const clusterLimit = cluster.length ? Math.min(...cluster.map((o) => o.dAlong)) + 7 : Infinity;
    if (waitGap === null) {
      let bestCost = Infinity;
      for (let cand = -maxOffset; cand <= maxOffset + 1e-6; cand += 0.4) {
        let clear = Infinity, feasible = true;
        for (const o of seen) {
          if (o.dAlong < -o.lonExt - 2 || o.dAlong > clusterLimit) continue;
          // can we actually shift that far before reaching it?
          if (Math.abs(cand - this.offset) > 0.4 * Math.max(o.dAlong, 0) + 0.5) { feasible = false; break; }
          clear = Math.min(clear, Math.abs(cand - o.left) - o.latExt - NEED);
        }
        if (!feasible) continue;
        if (clear < -0.28) continue;                               // no gap that side
        const cost = Math.abs(cand) * 0.55
          + (Math.abs(this.offset) > 0.3 && Math.sign(cand) !== Math.sign(this.offset) && cand !== 0 ? 0.7 : 0)
          + (clear < 0.5 ? (0.5 - clear) * 1.4 : 0)
          + (clear < 0 ? 1.5 : 0);
        if (cost < bestCost) { bestCost = cost; chosen = cand; chosenClear = clear; }
      }
      if (bestCost === Infinity) {
        // no corridor at all: wait behind the nearest thing blocking the line
        for (const o of seen)
          if (o.dAlong > -2 && Math.abs(o.left) < o.latExt + NEED + maxOffset)
            waitGap = Math.min(waitGap ?? Infinity, o.dAlong - o.lonExt - 2.2);
        chosen = this.offset;
      } else squeeze = chosenClear < 0.05;
    } else chosen = this.offset;
    avoiding = waitGap === null && Math.abs(chosen) > 0.35 && seen.some((o) => o.kind === 'parked' && o.dAlong > -5);
    waiting = waitGap !== null;
    // ease towards the chosen offset (no swerving, and no stop/go oscillation: the sign
    // penalty above keeps us on the side we picked until the car is behind us)
    const shiftRate = clamp(Math.abs(inp.speed) * 0.45, 0.35, 1.6);
    this.offset += clamp(chosen - this.offset, -shiftRate * inp.dt, shiftRate * inp.dt);

    // steering: pure pursuit of the line, shifted by the offset; look further ahead the
    // faster we go, but not so far that bends are cut towards the parked row
    const look = clamp(5.5 + Math.abs(inp.speed) * 0.75, 6.5, 19);
    const target = pointAhead(route.points, prog.along, look);
    const tf = routeFrame(route.points, target.x, target.z);
    const tx = target.x + tf.dirZ * this.offset, tz = target.z - tf.dirX * this.offset;
    const wantYaw = Math.atan2(-(tx - inp.x), -(tz - inp.z));
    const diff = wrapAngle(wantYaw - inp.yaw);
    const steer = clamp(diff * 1.7, -1, 1);

    // target speed: the road, the bends, the end of the route, whatever is in front
    const limit = clamp((target.speedKmh || 30), 10, 50) / 3.6;
    let v = bendTargetSpeed(route.points, prog.along, limit);
    v = Math.min(v, Math.sqrt(2 * 2.0 * Math.max(prog.remaining - 5, 0)) + 0.8);   // arrive gently
    if (Math.abs(diff) > 0.7) v = Math.min(v, 3);                                   // pointing the wrong way: creep round
    if (avoiding) v = Math.min(v, squeeze ? 1.7 : 3.8);                             // pass parked cars slowly
    else if (chosenClear < 0.45 && seen.length) v = Math.min(v, 4.5);                // close pass on the line: ease off, don't stop
    if (waitGap !== null) v = Math.min(v, clamp((waitGap - 1.6) * 0.55, 0, v));      // stop ~1.6 m short of it

    // pedals
    const err = v - inp.speed;
    let accel = 0, brake = 0, handbrake = false;
    if (inp.speed < -0.3) { accel = 0.7; }                                          // rolling backwards: stop that first
    else if (err > 0.25) accel = clamp(err * 0.4, 0.12, 0.95);                     // prompt out of bends
    else if (err < -0.35) brake = clamp(-err * 0.35, 0.12, 1);                     // track the braking profile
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
