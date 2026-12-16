import { RACE_START, RACES } from './races';

/**
 * Races with the server (shared by the game and server/src/index.ts, as seats.ts is):
 *
 * - The leaderboard: each finished race sends its time ({ t:'lap', race, time }); the server keeps every player's best
 *   per race (by device) and sends the top of each race ({ t:'boards', boards }) when asked ({ t:'boards' }) and after a
 *   lap. A time faster than the route allows (straight lines at 60 m/s) is refused. A new first place is told to
 *   everybody ({ t:'record', race, name, time }).
 * - Group races (RallyBook, kept by the server in its storage, since an idle server is put to sleep and loses its
 *   memory; a group still ends with its players' connections): a player opens one at Paolino
 *   ({ t:'rally', op:'open', race }), the others join ({ op:'join', id }) or leave; its host starts it ({ op:'go' }) and
 *   every member gets the same start time ({ op:'start', id, race, at, now, grid }: their place on the grid); each
 *   checkpoint passed ({ op:'cp', n, at }: its number and the race time, relayed with who and name; not `t`, the
 *   message's own type) and the finish ({ op:'done', time }) go to
 *   the others, who rank the group by them (standings). The server tells everybody the open groups ({ op:'list', list }).
 */

export const BOARD_TOP = 10;
export const RALLY_MAX = 8;
/** a group not started this long after opening is closed (ms) */
export const RALLY_OPEN_MS = 5 * 60_000;
/** and a started one this long after its start */
export const RALLY_RACE_MS = 40 * 60_000;
/** from "go" to the start, for everybody to be put on the grid and count down (ms) */
export const RALLY_LEAD_MS = 6000;

/** the shortest a race can be done in: its route as straight lines at 60 m/s (216 km/h), from the start */
export function minTime(raceId: string): number {
  const r = RACES.find((x) => x.id === raceId);
  if (!r) return Infinity;
  let d = 0, prev = RACE_START;
  for (const cp of r.route) { d += Math.hypot(cp.x - prev.x, cp.z - prev.z); prev = cp; }
  return d / 60;
}

/** a finished race's time, checked: a known race, plausible, at most an hour */
export function cleanLap(m: unknown): { race: string; time: number } | null {
  if (!m || typeof m !== 'object') return null;
  const o = m as { race?: unknown; time?: unknown };
  if (typeof o.race !== 'string' || typeof o.time !== 'number' || !Number.isFinite(o.time)) return null;
  if (o.time < minTime(o.race) || o.time > 3600) return null;
  return { race: o.race, time: Math.round(o.time * 10) / 10 };
}

export interface BoardRow { name: string; time: number }
export type Boards = Record<string, BoardRow[]>;
/** the boards as sent by the server, checked */
export function cleanBoards(b: unknown): Boards {
  const out: Boards = {};
  if (!b || typeof b !== 'object') return out;
  for (const r of RACES) {
    const list = (b as Record<string, unknown>)[r.id];
    if (!Array.isArray(list)) continue;
    out[r.id] = list.slice(0, BOARD_TOP).filter((x): x is BoardRow => !!x && typeof (x as BoardRow).name === 'string' &&
      typeof (x as BoardRow).time === 'number' && Number.isFinite((x as BoardRow).time)).map((x) => ({ name: x.name.slice(0, 24), time: x.time }));
  }
  return out;
}

// ----------------------------------------------------------------------------------------------- group races
export interface RallyMember { id: string; name: string; cp: number; t: number; done?: number; /** left the started race (died, #331, or gave up): ritirato/DNF, the others race on */ dnf?: boolean }
export interface Rally { id: string; race: string; host: string; hostName: string; members: RallyMember[]; opened: number; at?: number }
/** a group as everybody sees it (the open ones, and one's own) */
export interface RallyView { id: string; race: string; host: string; hostName: string; members: { id: string; name: string }[]; started: boolean }

export type RallyRefusal = 'race' | 'busy' | 'full' | 'gone' | 'started' | 'host';

export class RallyBook {
  private rallies = new Map<string, Rally>();
  /** the group each player is in */
  private of = new Map<string, string>();

  /** a player opens a group for a race: its id is the host's */
  open(host: string, name: string, race: string, now: number): Rally | RallyRefusal {
    if (!RACES.some((r) => r.id === race)) return 'race';
    this.leave(host);
    const r: Rally = { id: host, race, host, hostName: name, members: [{ id: host, name, cp: 0, t: 0 }], opened: now };
    this.rallies.set(r.id, r);
    this.of.set(host, r.id);
    return r;
  }
  join(id: string, who: string, name: string): Rally | RallyRefusal {
    const r = this.rallies.get(id);
    if (!r) return 'gone';
    if (r.at !== undefined) return 'started';
    if (this.of.get(who) === id) return r;
    if (r.members.length >= RALLY_MAX) return 'full';
    this.leave(who);
    r.members.push({ id: who, name, cp: 0, t: 0 });
    this.of.set(who, id);
    return r;
  }
  /** a player leaves their group (or their connection ends): the group they left, and whether it closed (its host
   * left before the start, or nobody is left) */
  leave(who: string): { rally: Rally; closed: boolean } | undefined {
    const id = this.of.get(who);
    if (!id) return undefined;
    this.of.delete(who);
    const r = this.rallies.get(id);
    if (!r) return undefined;
    r.members = r.members.filter((m) => m.id !== who);
    const closed = !r.members.length || (r.host === who && r.at === undefined);
    if (closed) this.close(id);
    return { rally: r, closed };
  }
  /** the host starts it: everybody's start time */
  go(id: string, who: string, now: number): Rally | RallyRefusal {
    const r = this.rallies.get(id);
    if (!r) return 'gone';
    if (r.host !== who) return 'host';
    if (r.at !== undefined) return 'started';
    r.at = now + RALLY_LEAD_MS;
    return r;
  }
  /** a member passed checkpoint n at race time t (only forwards, only after the start) */
  cp(who: string, n: number, t: number, now: number): Rally | undefined {
    const r = this.rallyOf(who);
    const m = r?.members.find((x) => x.id === who);
    if (!r || !m || r.at === undefined || now < r.at || !Number.isInteger(n) || n <= m.cp || n > 200 || !(t >= 0) || t > 3600) return undefined;
    m.cp = n; m.t = t;
    return r;
  }
  /** a member finished in `time` (checked against the route as a lap is) */
  done(who: string, time: number, now: number): Rally | undefined {
    const r = this.rallyOf(who);
    const m = r?.members.find((x) => x.id === who);
    if (!r || !m || r.at === undefined || m.done !== undefined) return undefined;
    if (!cleanLap({ race: r.race, time }) || time > (now - r.at) / 1000 + 5) return undefined;   // no faster than the clock since the start
    m.done = Math.round(time * 10) / 10;
    return r;
  }
  /** groups past their time: closed, their ids */
  expire(now: number): string[] {
    const out: string[] = [];
    for (const r of this.rallies.values()) {
      if (r.at === undefined ? now - r.opened > RALLY_OPEN_MS : now - r.at > RALLY_RACE_MS) { this.close(r.id); out.push(r.id); }
    }
    return out;
  }
  rallyOf(who: string): Rally | undefined { const id = this.of.get(who); return id ? this.rallies.get(id) : undefined; }
  /** everything, to keep (the server's storage) */
  save(): string { return JSON.stringify([...this.rallies.values()]); }
  /** back from save(), checked; groups of players no longer connected (not in `alive`) are dropped */
  load(json: string, alive?: Set<string>) {
    this.rallies.clear(); this.of.clear();
    let list: unknown;
    try { list = JSON.parse(json); } catch { return; }
    if (!Array.isArray(list)) return;
    for (const o of list as Rally[]) {
      if (!o || typeof o.id !== 'string' || !RACES.some((r) => r.id === o.race) || !Array.isArray(o.members)) continue;
      const members = o.members.filter((m) => m && typeof m.id === 'string' && (!alive || alive.has(m.id)));
      if (!members.length || (o.at === undefined && !members.some((m) => m.id === o.host))) continue;
      const r: Rally = { ...o, members };
      this.rallies.set(r.id, r);
      for (const m of members) this.of.set(m.id, r.id);
    }
  }
  get(id: string): Rally | undefined { return this.rallies.get(id); }
  /** what everybody is told: the groups not started yet */
  list(): RallyView[] {
    return [...this.rallies.values()].filter((r) => r.at === undefined).map(view);
  }
  private close(id: string) {
    const r = this.rallies.get(id);
    if (!r) return;
    for (const m of r.members) if (this.of.get(m.id) === id) this.of.delete(m.id);
    this.rallies.delete(id);
  }
}
export const view = (r: Rally): RallyView => ({ id: r.id, race: r.race, host: r.host, hostName: r.hostName,
  members: r.members.map((m) => ({ id: m.id, name: m.name })), started: r.at !== undefined });

/** a group as the server sent it, checked (null: none) */
export function cleanRallyView(v: unknown): RallyView | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || typeof o.race !== 'string' || !RACES.some((r) => r.id === o.race) || typeof o.host !== 'string' ||
    typeof o.hostName !== 'string' || !Array.isArray(o.members)) return null;
  const members = o.members.slice(0, RALLY_MAX).filter((m): m is { id: string; name: string } =>
    !!m && typeof (m as { id?: unknown }).id === 'string' && typeof (m as { name?: unknown }).name === 'string')
    .map((m) => ({ id: m.id.slice(0, 16), name: m.name.slice(0, 24) }));
  return { id: o.id.slice(0, 16), race: o.race, host: o.host.slice(0, 16), hostName: o.hostName.slice(0, 24), members, started: !!o.started };
}

/** a group's order: the finished first by time, then those still racing by checkpoints passed and when,
 *  the retired (DNF, #331) last, by checkpoints reached */
export function standings(members: RallyMember[]): RallyMember[] {
  const rank = (m: RallyMember) => m.done !== undefined ? 0 : m.dnf ? 2 : 1;
  return [...members].sort((a, b) =>
    rank(a) !== rank(b) ? rank(a) - rank(b)
      : a.done !== undefined ? a.done - b.done!
        : b.cp - a.cp || a.t - b.t);
}

/** where the i-th member of a group starts: two by two, 4 m apart, rows 8 m back from the start along the first leg */
export function gridSpot(i: number, yaw: number): { x: number; z: number } {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);     // forward
  const lx = fz, lz = -fx;                            // to the left (as Car.left())
  const side = i % 2 ? -2 : 2, back = Math.floor(i / 2) * 8;
  return { x: RACE_START.x + lx * side - fx * back, z: RACE_START.z + lz * side - fz * back };
}
