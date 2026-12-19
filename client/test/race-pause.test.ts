import { beforeEach, describe, expect, it } from 'vitest';
import { RaceMission, RACE_START } from '../src/mission';
import { PAUSE_TABS, setupPauseMenu } from '../src/pause-menu';

// The race's three actions (⟲ checkpoint, ↻ restart, ✕ cancel) were HUD icons on the right:
// on desktop the pointer is locked in the game, so they could never be clicked, and Escape's
// pause card hid them anyway. They live in the pause menu's Gara tab now (main.ts wires the
// buttons to respawn/restart/cancel and locks the pointer again); the icons stay on touch.
class FakeEl {
  id = ''; className = ''; textContent = ''; hidden = false; tabIndex = 0;
  dataset: Record<string, string> = {};
  children: FakeEl[] = [];
  listeners = new Map<string, ((e: never) => void)[]>();
  classList = { add: () => {}, toggle: () => {} };
  appendChild(e: FakeEl) { this.children.push(e); return e; }
  addEventListener(t: string, f: (e: never) => void) { this.listeners.set(t, [...(this.listeners.get(t) ?? []), f]); }
  setAttribute() {}
  focus() {}
  set innerHTML(_v: string) {}
  get innerHTML() { return ''; }
  querySelector() { return new FakeEl(); }
  querySelectorAll() { return [] as FakeEl[]; }
}

let body: FakeEl;
beforeEach(() => {
  body = new FakeEl();
  Object.assign(globalThis, {
    document: {
      createElement: () => new FakeEl(),
      body,
      pointerLockElement: null,
      exitPointerLock: () => {},
    },
    matchMedia: () => ({ matches: false }),
    addEventListener: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  });
});

function setup(touch: boolean) {
  body.children = [];
  const teleports: string[] = [];
  const race = new RaceMission({
    scene: { add: () => {}, remove: () => {} } as never,
    npcSpot: () => ({ x: 0, z: 0 }),
    player: () => ({ x: 500, z: 500 }),
    car: () => ({ x: RACE_START.x, z: RACE_START.z, speed: 0 }),
    heightAt: () => 0,
    restartCar: (x, z) => { teleports.push(`${Math.round(x)},${Math.round(z)}`); return true; },
    startCar: () => true,
    navTo: () => {}, navOff: () => {},
    touch,
  });
  const tools = () => body.children.find((e) => e.id === 'race-tools')!;
  return { race, tools, teleports };
}

describe('race actions on desktop and touch', () => {
  it('no race: not active, no info for the Gara tab, icons away on both', () => {
    for (const touch of [false, true]) {
      const { race, tools } = setup(touch);
      race.update(0.016);
      expect(race.active).toBe(false);
      expect(race.raceInfo).toBeNull();
      expect(tools().hidden).toBe(true);
    }
  });

  it('in a race the icons show only on touch; desktop gets the Gara tab info instead', () => {
    const desktop = setup(false);
    desktop.race.start('giunco');
    desktop.race.update(0.016);
    expect(desktop.race.active).toBe(true);
    expect(desktop.tools().hidden).toBe(true);   // unclickable under the pointer lock
    expect(desktop.race.raceInfo).toMatchObject({ phase: 'countdown', grouped: false });
    expect(desktop.race.raceInfo!.name).toContain('Giunco');

    const touch = setup(true);
    touch.race.start('giunco');
    touch.race.update(0.016);
    expect(touch.tools().hidden).toBe(false);    // tappable, and no Escape on a phone
  });

  it('the tab actions work: checkpoint only while racing, restart and cancel end or redo it', () => {
    const { race, teleports } = setup(false);
    race.start('giunco');
    expect(race.respawn()).toBe(false);          // still counting down: the button is disabled
    race.update(3.1);                            // VIA
    expect(race.raceInfo!.phase).toBe('racing');
    expect(race.respawn()).toBe(true);           // ⟲ back on the start, facing the first checkpoint
    race.restart();                              // ↻ countdown again from the statue
    expect(race.raceInfo!.phase).toBe('countdown');
    expect(teleports.length).toBeGreaterThanOrEqual(2);
    race.cancel();                               // ✕ over: the Gara tab goes away with it
    expect(race.active).toBe(false);
    expect(race.raceInfo).toBeNull();
  });

  it('countdown holds the car on the grid until VIA, and only then', () => {
    const { race } = setup(false);
    expect(race.countdown).toBe(false);          // no race: free to drive
    race.start('giunco');
    expect(race.countdown).toBe(true);           // 3, 2, 1: held (main.ts -> car/physics.ts heldOnGrid)
    race.update(1.5);
    expect(race.countdown).toBe(true);
    race.update(1.6);                            // VIA
    expect(race.countdown).toBe(false);
    race.restart();                              // ↻ held again for the new countdown
    expect(race.countdown).toBe(true);
    race.cancel();
    expect(race.countdown).toBe(false);
  });
});

describe('the Gara tab in the pause menu', () => {
  function menu() {
    const buttons = PAUSE_TABS.map((t) => {
      const b = new FakeEl(); b.dataset.pauseTab = t; b.hidden = t === 'race'; return b;
    });
    const panels = PAUSE_TABS.map((t) => {
      const p = new FakeEl(); p.dataset.pausePanel = t; return p;
    });
    const tablist = new FakeEl();
    const root = new FakeEl() as FakeEl & Record<string, unknown>;
    root.hidden = true;
    root.querySelectorAll = ((sel: string) =>
      sel === '[data-pause-tab]' ? buttons : sel === '[data-pause-panel]' ? panels : []) as never;
    root.querySelector = ((sel: string) => sel === '[role="tablist"]' ? tablist : null) as never;
    const pause = setupPauseMenu(root as never);
    const arrow = (key: string) => {
      for (const f of tablist.listeners.get('keydown') ?? []) f({ key, preventDefault: () => {} } as never);
    };
    return { pause, buttons, panels, arrow };
  }

  it('hidden with no race, arrow keys skip it, and the pause menu is unchanged', () => {
    const { pause, buttons, arrow } = menu();
    expect(pause.current()).toBe('game');
    arrow('ArrowRight');
    expect(pause.current()).toBe('keys');        // Gara skipped
    expect(buttons.find((b) => b.dataset.pauseTab === 'race')!.hidden).toBe(true);
  });

  it('shown while a race is on (Escape lands here), hidden again when it ends', () => {
    const { pause, buttons, panels, arrow } = menu();
    pause.setVisible('race', true);
    pause.show('race');                          // what main.ts does on Escape in a race
    expect(pause.current()).toBe('race');
    expect(panels.find((p) => p.dataset.pausePanel === 'race')!.hidden).toBe(false);
    arrow('ArrowRight');
    expect(pause.current()).toBe('keys');
    arrow('ArrowLeft');
    expect(pause.current()).toBe('race');
    pause.setVisible('race', false);             // cancelled from the tab: back to Partita
    expect(pause.current()).toBe('game');
    expect(buttons.find((b) => b.dataset.pauseTab === 'race')!.hidden).toBe(true);
  });
});
