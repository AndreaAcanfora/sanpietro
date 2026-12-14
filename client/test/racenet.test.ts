import { describe, expect, it } from 'vitest';
import { cleanBoards, cleanLap, cleanRallyView, gridSpot, minTime, RALLY_LEAD_MS, RALLY_MAX, RALLY_OPEN_MS, RallyBook, standings, view, type Rally } from '../src/racenet';
import { RACE_START, RACES } from '../src/races';

describe('race times', () => {
  it('refuses a time faster than the route allows, an unknown race, or nonsense', () => {
    const giunco = minTime('giunco');
    expect(giunco).toBeGreaterThan(40);                        // 3.2 km of route: well over 40 s at 216 km/h
    expect(cleanLap({ race: 'giunco', time: giunco + 60 })).toEqual({ race: 'giunco', time: Math.round((giunco + 60) * 10) / 10 });
    expect(cleanLap({ race: 'giunco', time: giunco - 1 })).toBeNull();
    expect(cleanLap({ race: 'nowhere', time: 300 })).toBeNull();
    expect(cleanLap({ race: 'giunco', time: 4000 })).toBeNull();
    expect(cleanLap({ race: 'giunco', time: NaN })).toBeNull();
    expect(cleanLap({ race: 'giunco', time: '200' })).toBeNull();
    expect(cleanLap(null)).toBeNull();
    for (const r of RACES) expect(minTime(r.id)).toBeLessThan(400);
  });

  it('reads the boards the server sends, and only them', () => {
    const b = cleanBoards({ giunco: [{ name: 'Luca', time: 181.2 }, { name: 3, time: 1 }, null], nowhere: [{ name: 'x', time: 1 }] });
    expect(b).toEqual({ giunco: [{ name: 'Luca', time: 181.2 }] });
    expect(cleanBoards('x')).toEqual({});
  });
});

describe('group races', () => {
  const t0 = 1_000_000;
  const group = () => {
    const book = new RallyBook();
    const r = book.open('a', 'Anna', 'giunco', t0) as Rally;
    book.join(r.id, 'b', 'Bruno');
    book.join(r.id, 'c', 'Carla');
    return { book, r };
  };

  it('opens, takes members up to the limit, and moves a player from one group to another', () => {
    const { book, r } = group();
    expect(view(r).members.map((m) => m.name)).toEqual(['Anna', 'Bruno', 'Carla']);
    expect(book.open('x', 'X', 'nowhere', t0)).toBe('race');
    for (let i = 3; i < RALLY_MAX; i++) book.join(r.id, `p${i}`, `P${i}`);
    expect(book.join(r.id, 'late', 'Late')).toBe('full');
    const other = book.open('d', 'Dario', 'faro', t0) as Rally;
    book.join(other.id, 'b', 'Bruno');                          // Bruno changes group
    expect(book.get(r.id)!.members.some((m) => m.id === 'b')).toBe(false);
    expect(book.rallyOf('b')!.id).toBe(other.id);
    expect(book.join('nobody', 'b', 'Bruno')).toBe('gone');
  });

  it('closes when its host leaves before the start, and not after', () => {
    const { book, r } = group();
    expect(book.leave('b')).toEqual({ rally: r, closed: false });
    expect(book.leave('a')!.closed).toBe(true);
    expect(book.get(r.id)).toBeUndefined();
    expect(book.rallyOf('c')).toBeUndefined();
    const g = group();
    g.book.go(g.r.id, 'a', t0);
    expect(g.book.leave('a')!.closed).toBe(false);              // started: the others race on
    expect(g.book.leave('b')!.closed).toBe(false);
    expect(g.book.leave('c')!.closed).toBe(true);               // the last one out
  });

  it('only the host starts it, once, a few seconds ahead; then nobody joins', () => {
    const { book, r } = group();
    expect(book.go(r.id, 'b', t0)).toBe('host');
    expect((book.go(r.id, 'a', t0) as Rally).at).toBe(t0 + RALLY_LEAD_MS);
    expect(book.go(r.id, 'a', t0)).toBe('started');
    expect(book.join(r.id, 'z', 'Zeno')).toBe('started');
    expect(book.list()).toEqual([]);                            // no longer open
  });

  it('takes checkpoints forwards after the start and finishes no faster than the clock', () => {
    const { book, r } = group();
    expect(book.cp('b', 1, 20, t0)).toBeUndefined();             // not started
    book.go(r.id, 'a', t0);
    const start = t0 + RALLY_LEAD_MS;
    expect(book.cp('b', 1, 20, start - 1)).toBeUndefined();      // before the start
    expect(book.cp('b', 1, 20, start + 21_000)).toBe(r);
    expect(book.cp('b', 1, 25, start + 26_000)).toBeUndefined(); // not forwards
    expect(book.cp('b', 2.5, 30, start + 31_000)).toBeUndefined();
    const fast = minTime('giunco') + 10;
    expect(book.done('c', fast, start + 5_000)).toBeUndefined(); // faster than the clock since the start
    expect(book.done('c', fast, start + fast * 1000)).toBe(r);
    expect(book.done('c', fast, start + fast * 1000)).toBeUndefined();   // once
  });

  it('ranks the finished by time, then the others by checkpoints and when', () => {
    const order = standings([
      { id: 'a', name: 'A', cp: 3, t: 50 }, { id: 'b', name: 'B', cp: 9, t: 200, done: 210 },
      { id: 'c', name: 'C', cp: 5, t: 90 }, { id: 'd', name: 'D', cp: 5, t: 80 }, { id: 'e', name: 'E', cp: 9, t: 190, done: 195 },
    ]).map((m) => m.id);
    expect(order).toEqual(['e', 'b', 'd', 'c', 'a']);
  });

  it('closes groups left open too long', () => {
    const { book, r } = group();
    expect(book.expire(t0 + RALLY_OPEN_MS - 1)).toEqual([]);
    expect(book.expire(t0 + RALLY_OPEN_MS + 1)).toEqual([r.id]);
    expect(book.rallyOf('a')).toBeUndefined();
  });

  it('puts everybody on a grid behind the start, two by two, apart', () => {
    const yaw = Math.PI;                                        // facing south (+z)
    const spots = Array.from({ length: RALLY_MAX }, (_, i) => gridSpot(i, yaw));
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
      expect(Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z)).toBeGreaterThan(3.9);
    }
    for (const s of spots) expect(s.z).toBeLessThanOrEqual(RACE_START.z + 1e-9);   // behind the line (north of it)
    expect(gridSpot(0, yaw).x).toBeGreaterThan(RACE_START.x);   // facing south, the left is east
  });

  it('reads a group as the server sends it, and nothing else', () => {
    const { r } = group();
    expect(cleanRallyView(JSON.parse(JSON.stringify(view(r))))).toEqual(view(r));
    expect(cleanRallyView({ ...view(r), race: 'nowhere' })).toBeNull();
    expect(cleanRallyView(null)).toBeNull();
  });

  it('survives being saved and loaded, dropping who is no longer connected', () => {
    const { book, r } = group();
    book.go(r.id, 'a', t0);
    book.cp('b', 1, 20, t0 + RALLY_LEAD_MS + 21_000);
    const back = new RallyBook();
    back.load(book.save(), new Set(['a', 'b']));
    expect(back.get(r.id)!.members.map((m) => [m.id, m.cp])).toEqual([['a', 0], ['b', 1]]);
    expect(back.rallyOf('b')!.id).toBe(r.id);
    expect(back.rallyOf('c')).toBeUndefined();
    // not started, and its host gone: not brought back
    const open = new RallyBook();
    open.open('h', 'Host', 'faro', t0); open.join('h', 'g', 'Guest');
    const again = new RallyBook();
    again.load(open.save(), new Set(['g']));
    expect(again.list()).toEqual([]);
    again.load('not json');
    expect(again.list()).toEqual([]);
  });
});
