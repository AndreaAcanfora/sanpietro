import { describe, expect, it } from 'vitest';
import { RaceMission, RACE_START, RACES, loadBest } from '../src/mission';
import { standings } from '../src/racenet';

/**
 * Dying during a race cancels it (#331): the real RaceMission over a minimal fake DOM.
 * No result is recorded for the interrupted run, a finished race keeps its result, and in a
 * group race the dead player is ritirato/DNF while the others race on.
 */

class FakeEl {
  hidden = false; innerHTML = ''; textContent = ''; className = ''; id = '';
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  addEventListener() {}
  appendChild() {}
  querySelector() { return new FakeEl(); }
  querySelectorAll() { return []; }
}

function setup(id = 'me') {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
  (globalThis as Record<string, unknown>).document = {
    createElement: () => new FakeEl(), body: new FakeEl(), pointerLockElement: null,
  };
  (globalThis as Record<string, unknown>).matchMedia = () => ({ matches: false });
  (globalThis as Record<string, unknown>).addEventListener = () => {};
  const car = { x: RACE_START.x, z: RACE_START.z, speed: 0, y: 0, yaw: 0, sunk: false };
  const rally: Record<string, unknown>[] = [], laps: [string, number][] = [];
  let navOffs = 0;
  const mission = new RaceMission({
    scene: { add() {}, remove() {} } as never,
    npcSpot: () => ({ x: 0, z: 0 }),
    player: () => ({ x: car.x, z: car.z }),
    car: () => car,
    heightAt: () => 0,
    restartCar: () => true,
    startCar: (x, z) => { car.x = x; car.z = z; return true; },
    navTo: () => {},
    navOff: () => { navOffs++; },
    net: {
      id: () => id, online: () => true,
      lap: (race, time) => { laps.push([race, time]); },
      askBoards: () => {},
      rally: (m) => { rally.push(m); },
    },
  });
  const anyM = mission as unknown as {
    phase: string; hud: FakeEl; big: FakeEl; news: FakeEl; results: FakeEl;
    field: { id: string; dnf?: boolean }[]; grouped: boolean;
  };
  return { mission, anyM, car, rally, laps, store, navOffs: () => navOffs };
}

/** countdown over: racing, the clock running (a group's countdown is the longer one) */
function toRacing(m: RaceMission) { m.update(6.1); }

describe('death during a race (#331)', () => {
  it('cancels a race being run: message, clean state, nothing recorded, restartable', () => {
    const { mission, anyM, car, laps, store } = setup();
    mission.start('giunco');
    toRacing(mission);
    car.x = RACES[0].route[0].x; car.z = RACES[0].route[0].z;
    mission.update(5);                       // a checkpoint passed, five seconds on the clock
    expect(mission.active).toBe(true);

    expect(mission.onDeath()).toBe(true);
    expect(mission.active).toBe(false);
    expect(mission.raceInfo).toBeNull();
    expect(anyM.phase).toBe('idle');
    expect(anyM.big.textContent).toBe('Gara annullata');
    expect(anyM.hud.innerHTML).toContain('Gara annullata');
    expect(laps).toEqual([]);                                   // no leaderboard lap
    expect(loadBest('giunco')).toBeNull();                      // no best time
    expect([...store.keys()].some((k) => k.includes('ghost'))).toBe(false);   // no ghost

    mission.start('giunco');                                    // restartable from scratch
    expect(mission.active).toBe(true);
    expect(anyM.phase).toBe('countdown');
  });

  it('cancels during the countdown and on the way to the start', () => {
    const a = setup();
    a.mission.start('guidi');
    expect(a.anyM.phase).toBe('countdown');
    expect(a.mission.onDeath()).toBe(true);
    expect(a.mission.active).toBe(false);
    expect(a.anyM.hud.innerHTML).toContain('Gara annullata');

    const b = setup();
    (b.mission as unknown as { d: { startCar: () => boolean } }).d.startCar = () => false;
    b.mission.start('guidi');
    expect(b.anyM.phase).toBe('toStart');
    expect(b.mission.onDeath()).toBe(true);
    expect(b.mission.active).toBe(false);
  });

  it('does nothing with no race on, and a finished race keeps its result', () => {
    const { mission, anyM, car, laps } = setup();
    expect(mission.onDeath()).toBe(false);
    mission.start('giunco');
    toRacing(mission);
    for (const cp of RACES[0].route) { car.x = cp.x; car.z = cp.z; mission.update(1); }
    expect(anyM.phase).toBe('done');
    expect(laps.length).toBe(1);
    const best = loadBest('giunco');
    expect(best).not.toBeNull();

    expect(mission.onDeath()).toBe(false);   // died right after the last checkpoint: result stands
    expect(anyM.phase).toBe('done');
    expect(loadBest('giunco')).toBe(best);
    expect(anyM.hud.innerHTML).toContain('Arrivato');
  });

  it('group race: the dead player leaves (DNF), the other races on and can finish', () => {
    const group = (members: string[]) => ({
      op: 'group',
      rally: { id: 'me', race: 'giunco', host: 'me', hostName: 'Io', started: false,
        members: members.map((id) => ({ id, name: id === 'me' ? 'Io' : 'Amico' })) },
    });
    const start = { op: 'start', race: 'giunco', at: 6000, now: 0, grid: 0 };

    const dead = setup('me');
    dead.mission.onRally(group(['me', 'other']));
    dead.mission.onRally(start);
    toRacing(dead.mission);
    expect(dead.mission.onDeath()).toBe(true);
    expect(dead.mission.active).toBe(false);
    expect(dead.rally).toContainEqual({ op: 'leave' });   // out of the group: DNF for the others
    expect(dead.laps).toEqual([]);
    expect(dead.anyM.hud.innerHTML).toContain('ritirato (DNF)');

    const alive = setup('other');
    alive.mission.onRally(group(['me', 'other']));
    alive.mission.onRally({ ...start, grid: 1 });
    toRacing(alive.mission);
    // the server takes the dead player out of the group and tells the rest
    alive.mission.onRally({ op: 'group', rally: { id: 'me', race: 'giunco', host: 'me', hostName: 'Io',
      started: true, members: [{ id: 'other', name: 'Amico' }] } });
    expect(alive.mission.active).toBe(true);                       // the race goes on for them
    expect(alive.anyM.field.find((f) => f.id === 'me')?.dnf).toBe(true);
    expect(alive.anyM.news.innerHTML).toContain('ritirato');
    for (const cp of RACES[0].route) { alive.car.x = cp.x; alive.car.z = cp.z; alive.mission.update(1); }
    expect(alive.anyM.phase).toBe('done');                         // and they can finish
    expect(alive.anyM.results.innerHTML).toContain('ritirato (DNF)');
  });

  it('death in the group lobby leaves the group before the start', () => {
    const { mission, rally } = setup('me');
    mission.onRally({ op: 'group', rally: { id: 'me', race: 'giunco', host: 'me', hostName: 'Io',
      started: false, members: [{ id: 'me', name: 'Io' }, { id: 'other', name: 'Amico' }] } });
    expect(mission.onDeath()).toBe(true);
    expect(rally).toContainEqual({ op: 'leave' });
  });

  it('standings put the retired last, behind everybody still racing', () => {
    const order = standings([
      { id: 'dnf', name: 'D', cp: 9, t: 60, dnf: true },
      { id: 'racing', name: 'R', cp: 2, t: 90 },
      { id: 'done', name: 'F', cp: 10, t: 100, done: 100 },
    ]).map((m) => m.id);
    expect(order).toEqual(['done', 'racing', 'dnf']);
  });
});
