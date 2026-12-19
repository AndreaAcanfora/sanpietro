/**
 * The zombie horde's rules, without three.js (tested in test/zombies.test.ts): the waves, the way to the player for
 * the whole horde at once, the barricades, the zombies themselves.
 *
 * - The way: a grid of 1 m cells over the zone and the streets around it, walls blocked (the buildings' colliders).
 *   One distance field from the player for everybody (Dijkstra, 8 neighbours), made again a few times a second:
 *   each zombie only looks at the cells around it and steps down the field. Hundreds of zombies cost hardly more
 *   than one.
 * - The barricades: a segment across a street's mouth with up to MAX_PLANKS planks. A zombie whose step would cross
 *   a barricade that still has planks stops there and tears them off one by one; the player puts them back.
 * - The zombies: arrays, not objects (positions, health, state, timers), so a hundred and fifty are a few loops.
 *   Far from the player they think less often (every third frame), as nobody can see the difference.
 */

export const MAX_PLANKS = 6;
/** seconds a zombie takes to tear off a plank, and the player to put one back (holding the key) */
export const TEAR_TIME = 1.4;
export const REPAIR_TIME = 0.9;
/** how close the player must be to a barricade to repair it (m) */
export const REPAIR_REACH = 2.6;
/** a zombie's reach (m), how often it hits (s) and how hard (hp of 100) */
export const REACH = 1.05;
export const HIT_GAP = 1.1;
export const HIT_DMG = 22;
/** the hellhounds (variant DOG): small, quick, little health, a bite that comes oftener but hurts less */
export const DOG = 2;
export const DOG_DMG = 14;
export const DOG_GAP = 0.6;
export const DOG_REACH = 0.95;
/** dogs in wave n: none for the first two, then a pack every other wave that grows with it */
export function dogsIn(n: number): number { return n < 3 || n % 2 === 0 ? 0 : Math.min(14, 2 + Math.floor(n * 0.9)); }
/** a dog's health (a third of a zombie's: it is the speed that kills) and its speed (m/s), r in [0, 1) */
export function dogHp(n: number): number { return Math.round(waveHp(n) * 0.35); }
export function dogSpeed(n: number, r: number): number { return 5.2 + Math.min(1.6, 0.12 * n) + r * 0.9; }
/** how far the low wall's top is from the ground (m): a zombie climbing over it is lifted by this much at the wall */
export const WALL_TOP = 0.95;
/** metres each side of a broken barricade where the dead slow down and climb */
export const CLIMB_ZONE = 0.9;
/** zombies alive at once, at most (the rest wait their turn at the spawn points) */
export const MAX_ALIVE = 150;
export const RADIUS = 0.32;

// ------------------------------------------------------------------------------------------------- the waves

/** how many zombies make wave n (1, 2, ...): a handful first, then more and more */
export function waveSize(n: number): number { return Math.round(6 + 4 * n + 0.45 * n * n); }
/** a zombie's health in wave n: the pistol's body shot (25) kills the first wave in two */
export function waveHp(n: number): number { return Math.round(45 + 28 * (n - 1) + 2.5 * (n - 1) * (n - 1)); }
/** the share of runners in wave n: none at first, then up to two thirds */
export function runnerShare(n: number): number { return n < 4 ? 0 : Math.min(0.66, 0.08 * (n - 3)); }
/** walking and running speed (m/s), a little different for each */
export const WALK = 1.05, RUN = 2.9;

/**
 * The kinds of gait in a wave, slowest first: [m/s from, m/s to, share in wave n]. Early waves are mostly shamblers and
 * draggers; later the joggers and then the sprinters take over (the draggers almost vanish), so a wave is a mix that
 * comes in strung out rather than in a block.
 */
const GAITS: [number, number, (n: number) => number][] = [
  [0.6, 0.9, (n) => Math.max(0.03, 0.14 - 0.012 * (n - 1))],             // draggers: only a few, and fewer later
  [1.15, 1.65, () => 1],                                                   // shamblers: what the others leave (brisk already)
  [1.9, 2.6, (n) => Math.min(0.36, 0.16 + 0.05 * (n - 1))],                // joggers: from the first wave
  [3.1, 4.1, (n) => (n < 3 ? 0 : Math.min(0.42, 0.06 * (n - 2)))],         // sprinters: from the third
];
/** the speed of a zombie of wave n, from a random r in [0, 1): its gait by r, its pace within the gait by what is left */
export function speedFor(n: number, r: number): number {
  const drag = GAITS[0][2](n), jog = GAITS[2][2](n), sprint = GAITS[3][2](n);
  const shares = [drag, Math.max(0, 1 - drag - jog - sprint), jog, sprint];
  let at = 0;
  for (let k = 0; k < GAITS.length; k++) {
    if (r < at + shares[k] || k === GAITS.length - 1) {
      const f = shares[k] > 0 ? Math.min(1, Math.max(0, (r - at) / shares[k])) : 0.5;
      return GAITS[k][0] + (GAITS[k][1] - GAITS[k][0]) * f;
    }
    at += shares[k];
  }
  return WALK;
}
/** seconds between two zombies leaving the spawn points: quicker in later waves */
export function spawnGap(n: number): number { return Math.max(0.25, 1.6 - 0.12 * n); }

/** points: a hit, a kill (more at the head), a plank put back */
export const POINTS = { hit: 10, kill: 60, head: 40, plank: 10 } as const;

// ------------------------------------------------------------------------------------------------- the grid

export interface Grid {
  x0: number; z0: number; w: number; h: number;
  /** 1: a wall (or under the sea): never walked */
  blocked: Uint8Array;
  /** distance to the player in tenths of a metre (cell steps 10 and 14), INF where it cannot be reached */
  dist: Int32Array;
}
export const INF = 0x3fffffff;

export function makeGrid(x0: number, z0: number, x1: number, z1: number, blocked: (x: number, z: number) => boolean): Grid {
  const w = Math.ceil(x1 - x0), h = Math.ceil(z1 - z0);
  const g: Grid = { x0, z0, w, h, blocked: new Uint8Array(w * h), dist: new Int32Array(w * h).fill(INF) };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) g.blocked[j * w + i] = blocked(x0 + i + 0.5, z0 + j + 0.5) ? 1 : 0;
  return g;
}
export const cellOf = (g: Grid, x: number, z: number): number => {
  const i = Math.floor(x - g.x0), j = Math.floor(z - g.z0);
  return i < 0 || j < 0 || i >= g.w || j >= g.h ? -1 : j * g.w + i;
};

const NB = [[1, 0, 10], [-1, 0, 10], [0, 1, 10], [0, -1, 10], [1, 1, 14], [1, -1, 14], [-1, 1, 14], [-1, -1, 14]] as const;
let heap = new Int32Array(0), heapD = new Int32Array(0);

/** the distance of every cell to (tx, tz) through free cells (Dijkstra with a binary heap; diagonals only where both
 * sides are free, so nobody cuts a corner through a wall) */
export function flowField(g: Grid, tx: number, tz: number): void {
  const { w, h, blocked, dist } = g;
  dist.fill(INF);
  let start = cellOf(g, tx, tz);
  if (start < 0) return;
  if (blocked[start]) {                               // the player against a wall: the nearest free cell
    let best = -1, bd = Infinity;
    const si = start % w, sj = (start / w) | 0;
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const i = si + di, j = sj + dj;
      if (i < 0 || j < 0 || i >= w || j >= h || blocked[j * w + i]) continue;
      const d = di * di + dj * dj;
      if (d < bd) { bd = d; best = j * w + i; }
    }
    if (best < 0) return;
    start = best;
  }
  if (heap.length < w * h * 4) { heap = new Int32Array(w * h * 4); heapD = new Int32Array(w * h * 4); }
  let n = 0;
  const push = (c: number, d: number) => {
    let k = n++;
    while (k > 0) { const p = (k - 1) >> 1; if (heapD[p] <= d) break; heap[k] = heap[p]; heapD[k] = heapD[p]; k = p; }
    heap[k] = c; heapD[k] = d;
  };
  const pop = (): number => {
    const top = heap[0];
    const c = heap[--n], d = heapD[n];
    let k = 0;
    for (;;) {
      let m = 2 * k + 1;
      if (m >= n) break;
      if (m + 1 < n && heapD[m + 1] < heapD[m]) m++;
      if (heapD[m] >= d) break;
      heap[k] = heap[m]; heapD[k] = heapD[m]; k = m;
    }
    heap[k] = c; heapD[k] = d;
    return top;
  };
  dist[start] = 0; push(start, 0);
  while (n > 0) {
    const dTop = heapD[0];
    const c = pop();
    if (dTop > dist[c]) continue;
    const i = c % w, j = (c / w) | 0;
    for (const [di, dj, cost] of NB) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= w || jj >= h) continue;
      const nc = jj * w + ii;
      if (blocked[nc]) continue;
      if (di && dj && (blocked[j * w + ii] || blocked[jj * w + i])) continue;
      const nd = dist[c] + cost;
      if (nd < dist[nc]) { dist[nc] = nd; push(nc, nd); }
    }
  }
}

/** the way down the field from (x, z): a unit vector (blended over the neighbours, so the paths are not grid-like),
 * or [0, 0] where there is none */
export function wayFrom(g: Grid, x: number, z: number, out: [number, number]): [number, number] {
  const c = cellOf(g, x, z);
  out[0] = 0; out[1] = 0;
  if (c < 0) return out;
  const { w, h, dist, blocked } = g;
  const i = c % w, j = (c / w) | 0;
  const here = dist[c];
  let sx = 0, sz = 0;
  for (const [di, dj, cost] of NB) {
    const ii = i + di, jj = j + dj;
    if (ii < 0 || jj < 0 || ii >= w || jj >= h) continue;
    const nc = jj * w + ii;
    if (blocked[nc] || dist[nc] >= INF) continue;
    if (di && dj && (blocked[j * w + ii] || blocked[jj * w + i])) continue;
    const drop = (here >= INF ? dist[nc] + 100 : here) - dist[nc];
    if (drop <= 0) continue;
    const k = drop / cost;
    sx += di * k; sz += dj * k;
  }
  const l = Math.hypot(sx, sz);
  if (l > 1e-6) { out[0] = sx / l; out[1] = sz / l; }
  return out;
}

// ------------------------------------------------------------------------------------------------- barricades

export interface Barricade { id: string; ax: number; az: number; bx: number; bz: number; planks: number }

/** does the step from (x0, z0) to (x1, z1) cross the segment (with a zombie's radius)? */
export function crosses(b: Barricade, x0: number, z0: number, x1: number, z1: number): boolean {
  const side = (x: number, z: number) => (b.bx - b.ax) * (z - b.az) - (b.bz - b.az) * (x - b.ax);
  const s0 = side(x0, z0), s1 = side(x1, z1);
  if ((s0 > 0) === (s1 > 0) && Math.abs(s1) > 1e-9) {
    // not across the line: still at the barricade if within the radius of it (a body leans on the planks)
    return false;
  }
  const t0 = (x1 - x0) * (z0 - b.az) - (z1 - z0) * (x0 - b.ax);
  const t1 = (x1 - x0) * (z0 - b.bz) - (z1 - z0) * (x0 - b.bx);
  return (t0 > 0) !== (t1 > 0) || Math.abs(t0) < 1e-9 || Math.abs(t1) < 1e-9;
}
/** distance from (x, z) to the barricade's segment */
export function distTo(b: Barricade, x: number, z: number): number {
  const dx = b.bx - b.ax, dz = b.bz - b.az, l2 = dx * dx + dz * dz || 1e-9;
  const t = Math.max(0, Math.min(1, ((x - b.ax) * dx + (z - b.az) * dz) / l2));
  return Math.hypot(x - (b.ax + t * dx), z - (b.az + t * dz));
}

// ------------------------------------------------------------------------------------------------- the horde

export const enum Z { Free = 0, Walk = 1, Tear = 2, Bite = 3, Dying = 4 }

export interface HordeWorld {
  /** the player (feet), alive or not */
  player: { x: number; z: number; alive: boolean };
  ground(x: number, z: number): number;
  /** the player is bitten (hp) */
  bite(dmg: number): void;
  /** a plank was torn off a barricade */
  torn?(b: Barricade): void;
  /** the player's allies (allies.ts): bitten too when they are the nearest */
  others?: { x: number; z: number; alive: boolean }[];
  biteOther?(k: number, dmg: number): void;
}

export class Horde {
  readonly cap: number;
  readonly x: Float32Array; readonly z: Float32Array; readonly y: Float32Array;
  readonly yaw: Float32Array; readonly hp: Float32Array; readonly speed: Float32Array;
  readonly state: Uint8Array; readonly t: Float32Array;          // seconds in the state (the animation's clock)
  readonly variant: Uint8Array;                                   // which body (render.ts)
  readonly tint: Float32Array;
  private bar: Int16Array;                                         // the barricade being torn
  private prey: Int16Array;                                        // who it bites: -1 the player, k an ally
  private hitT: Float32Array;
  /** how high a zombie climbing over a broken barricade's low wall is lifted (m) */
  readonly lift: Float32Array;
  private think: Uint8Array;
  private frame = 0;
  private dir: [number, number] = [0, 0];
  /** spatial hash for keeping apart: cell -> first zombie, and the next in the same cell */
  private cellHead = new Map<number, number>();
  private next: Int32Array;

  constructor(readonly grid: Grid, readonly barricades: Barricade[], cap = MAX_ALIVE + 20) {
    this.cap = cap;
    const f = () => new Float32Array(cap);
    this.x = f(); this.z = f(); this.y = f(); this.yaw = f(); this.hp = f(); this.speed = f(); this.t = f(); this.tint = f(); this.hitT = f(); this.lift = f();
    this.state = new Uint8Array(cap); this.variant = new Uint8Array(cap); this.think = new Uint8Array(cap);
    this.bar = new Int16Array(cap).fill(-1);
    this.prey = new Int16Array(cap).fill(-1);
    this.next = new Int32Array(cap);
  }

  /** zombies on their feet (walking, tearing, biting) */
  get alive(): number { let n = 0; for (let i = 0; i < this.cap; i++) if (this.state[i] >= Z.Walk && this.state[i] <= Z.Bite) n++; return n; }
  /** a free slot (a dead one whose body has gone), or -1 */
  slot(): number { for (let i = 0; i < this.cap; i++) if (this.state[i] === Z.Free) return i; return -1; }

  spawn(x: number, z: number, hp: number, speed: number, variant: number, tint: number): number {
    const i = this.slot();
    if (i < 0) return -1;
    this.x[i] = x; this.z[i] = z; this.hp[i] = hp; this.speed[i] = speed; this.variant[i] = variant; this.tint[i] = tint;
    this.lift[i] = 0; this.state[i] = Z.Walk; this.t[i] = Math.random() * 3; this.bar[i] = -1; this.prey[i] = -1; this.hitT[i] = 0; this.yaw[i] = 0;
    this.think[i] = i % 3;
    return i;
  }

  /** knocked back (an ally's blow): moved by (dx, dz) only onto open ground, never into a wall or the sea */
  push(i: number, dx: number, dz: number) {
    const nx = this.x[i] + dx, nz = this.z[i] + dz, c = cellOf(this.grid, nx, nz);
    if (c >= 0 && !this.grid.blocked[c]) { this.x[i] = nx; this.z[i] = nz; }
  }

  /** a shot on zombie i: true when it falls */
  hurt(i: number, dmg: number): boolean {
    if (this.state[i] < Z.Walk || this.state[i] > Z.Bite) return false;
    this.hp[i] -= dmg;
    if (this.hp[i] > 0) return false;
    this.state[i] = Z.Dying; this.t[i] = 0; this.bar[i] = -1;
    return true;
  }

  /** after the dying animation, the body lies this long, then sinks away and the slot is free */
  static readonly BODY = 4.5;

  update(dt: number, w: HordeWorld): void {
    this.frame++;
    const { x, z, state, t, speed, yaw } = this;
    const P = w.player;
    this.hash();
    for (let i = 0; i < this.cap; i++) {
      const s = state[i];
      if (s === Z.Free) continue;
      t[i] += dt;
      if (s === Z.Dying) { this.lift[i] = 0; if (t[i] > Horde.BODY) state[i] = Z.Free; continue; }
      const dog = this.variant[i] === DOG;
      const reach = dog ? DOG_REACH : REACH, gap = dog ? DOG_GAP : HIT_GAP, dmg = dog ? DOG_DMG : HIT_DMG;
      const dxp = P.x - x[i], dzp = P.z - z[i], dp = Math.hypot(dxp, dzp);
      // an ally within reach is bitten first (the player is who they walk to)
      if (w.others && s === Z.Walk) {
        for (let k = 0; k < w.others.length; k++) {
          const o = w.others[k];
          if (o.alive && Math.hypot(o.x - x[i], o.z - z[i]) < reach) { state[i] = Z.Bite; t[i] = 0; this.hitT[i] = 0.45; this.prey[i] = k; break; }
        }
        if (state[i] === Z.Bite) continue;
      }
      if (s === Z.Bite && this.prey[i] >= 0) {
        const o = w.others?.[this.prey[i]];
        if (!o || !o.alive || Math.hypot(o.x - x[i], o.z - z[i]) > reach * 1.35) { state[i] = Z.Walk; this.prey[i] = -1; continue; }
        yaw[i] = Math.atan2(-(o.x - x[i]), -(o.z - z[i]));
        this.hitT[i] -= dt;
        if (this.hitT[i] <= 0) { this.hitT[i] = gap; w.biteOther?.(this.prey[i], dmg); }
        continue;
      }
      // far away: think every third frame, with three frames' time
      const far = dp > 45;
      if (far && (this.frame + this.think[i]) % 3) continue;
      const h = far ? dt * 3 : dt;
      if (s === Z.Bite || (P.alive && dp < reach && s === Z.Walk)) {
        this.lift[i] = 0;
        if (!P.alive || dp > reach * 1.35) { state[i] = Z.Walk; continue; }
        if (s !== Z.Bite) { state[i] = Z.Bite; t[i] = 0; this.hitT[i] = 0.45; this.prey[i] = -1; }
        yaw[i] = Math.atan2(-dxp, -dzp);
        this.hitT[i] -= h;
        if (this.hitT[i] <= 0) { this.hitT[i] = gap; w.bite(dmg); }
        continue;
      }
      if (s === Z.Tear) {
        this.lift[i] = 0;
        const b = this.barricades[this.bar[i]];
        if (!b || b.planks <= 0) { state[i] = Z.Walk; this.bar[i] = -1; continue; }
        this.hitT[i] -= h;
        if (this.hitT[i] <= 0) { this.hitT[i] = dog ? TEAR_TIME * 0.6 : TEAR_TIME; b.planks--; w.torn?.(b); }
        continue;
      }
      // walking: down the field, kept apart from the others, stopped by a barricade with planks
      let [ux, uz] = wayFrom(this.grid, x[i], z[i], this.dir);
      if (ux === 0 && uz === 0 && dp > 0.01) { ux = dxp / dp; uz = dzp / dp; }
      if (dp < 6 && P.alive) { const k = 1 - dp / 6; ux = ux * (1 - k) + (dxp / dp) * k; uz = uz * (1 - k) + (dzp / dp) * k; }
      const [sx, sz] = this.apart(i);
      let vx = ux + sx, vz = uz + sz;
      const vl = Math.hypot(vx, vz);
      if (vl > 1e-6) { vx /= vl; vz /= vl; }
      // a broken barricade's low wall is still there: the dead climb it, slowly, lifted over its top
      let climb = 0;
      for (let k = 0; k < this.barricades.length; k++) {
        const b = this.barricades[k];
        if (b.planks > 0) continue;
        const d = distTo(b, x[i], z[i]);
        if (d < CLIMB_ZONE) climb = Math.max(climb, 1 - d / CLIMB_ZONE);
      }
      this.lift[i] = WALL_TOP * Math.sin(Math.min(1, climb * 1.4) * Math.PI / 2) * (dog ? 0.8 : 1);
      const pace = speed[i] * (1 - 0.55 * climb);
      const nx = x[i] + vx * pace * h, nz = z[i] + vz * pace * h;
      let stop = false;
      for (let k = 0; k < this.barricades.length; k++) {
        const b = this.barricades[k];
        if (b.planks > 0 && (crosses(b, x[i], z[i], nx, nz) || distTo(b, nx, nz) < RADIUS)) {
          const side0 = (b.bx - b.ax) * (z[i] - b.az) - (b.bz - b.az) * (x[i] - b.ax);
          const sideP = (b.bx - b.ax) * (P.z - b.az) - (b.bz - b.az) * (P.x - b.ax);
          if ((side0 > 0) !== (sideP > 0)) {                 // between it and the player: tear it down
            state[i] = Z.Tear; this.bar[i] = k; this.hitT[i] = TEAR_TIME * (0.5 + Math.random() * 0.5); stop = true;
            yaw[i] = Math.atan2(-(nx - x[i]), -(nz - z[i]));
            break;
          }
        }
      }
      if (stop) continue;
      const c = cellOf(this.grid, nx, nz);
      if (c >= 0 && this.grid.blocked[c]) {
        // a wall: slide along it (the component that is free)
        const cx = cellOf(this.grid, nx, z[i]), cz = cellOf(this.grid, x[i], nz);
        if (cx >= 0 && !this.grid.blocked[cx]) x[i] = nx; else if (cz >= 0 && !this.grid.blocked[cz]) z[i] = nz;
      } else { x[i] = nx; z[i] = nz; }
      const want = Math.atan2(-vx, -vz);
      const d = Math.atan2(Math.sin(want - yaw[i]), Math.cos(want - yaw[i]));
      yaw[i] += d * Math.min(1, h * 6);
    }
    for (let i = 0; i < this.cap; i++) if (state[i] !== Z.Free) this.y[i] = w.ground(x[i], z[i]) + this.lift[i];
  }

  private key(x: number, z: number) { return (Math.floor(x / 2) + 4096) * 8192 + (Math.floor(z / 2) + 4096); }
  private hash() {
    this.cellHead.clear();
    for (let i = 0; i < this.cap; i++) {
      if (this.state[i] < Z.Walk || this.state[i] > Z.Bite) continue;
      const k = this.key(this.x[i], this.z[i]);
      this.next[i] = this.cellHead.get(k) ?? -1;
      this.cellHead.set(k, i);
    }
  }
  /** a push away from the zombies closer than two radii */
  private apart(i: number): [number, number] {
    let sx = 0, sz = 0;
    const x = this.x[i], z = this.z[i];
    const ci = Math.floor(x / 2), cj = Math.floor(z / 2);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      let j = this.cellHead.get((ci + a + 4096) * 8192 + (cj + b + 4096)) ?? -1;
      while (j >= 0) {
        if (j !== i) {
          const dx = x - this.x[j], dz = z - this.z[j], d = Math.hypot(dx, dz);
          if (d < RADIUS * 2.2 && d > 1e-4) { const k = (RADIUS * 2.2 - d) / (RADIUS * 2.2) * 2.5; sx += (dx / d) * k; sz += (dz / d) * k; }
        }
        j = this.next[j];
      }
    }
    return [sx, sz];
  }
}
