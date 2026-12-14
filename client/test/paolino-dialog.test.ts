import { beforeEach, describe, expect, it } from 'vitest';
import { Editor } from '../src/editor';
import { loadRaceCar, RACE_CARS, RaceMission, saveRaceCar } from '../src/mission';

// Paolino's panel and the object editor share the E key, and the panel releases the pointer
// to click a race: that used to open the pause card over the races and turn edit mode on.
// Just enough page for both classes, wired the way main.ts wires them.
class FakeEl {
  id = ''; className = ''; textContent = ''; hidden = false; dataset: Record<string, string> = {};
  children: FakeEl[] = [];
  private html = '';
  listeners = new Map<string, ((e: never) => void)[]>();
  classList = { add: () => {}, toggle: () => {} };
  append(...els: (FakeEl | string)[]) { for (const e of els) if (e instanceof FakeEl) this.children.push(e); }
  appendChild(e: FakeEl) { this.children.push(e); return e; }
  addEventListener(t: string, f: (e: never) => void) { this.listeners.set(t, [...(this.listeners.get(t) ?? []), f]); }
  click() { for (const f of this.listeners.get('click') ?? []) f({ preventDefault: () => {} } as never); }
  set innerHTML(v: string) { this.html = v; }
  get innerHTML() { return this.html; }
  querySelector(sel: string) {
    if (sel === '#npc-close') return this.closeBtn ??= new FakeEl();
    if (sel.includes('data-race')) return this.raceBtns().find((b) => sel.includes(b.dataset.race)) ?? null;
    return new FakeEl();
  }
  querySelectorAll(sel: string) {
    if (sel === '.race-pick') return this.raceBtns();
    if (sel === '.race-car') {            // the same buttons until the panel is drawn again
      if (this.carsOf !== this.html) {
        this.carsOf = this.html;
        this.cars = [...this.html.matchAll(/class="race-car[^"]*" data-car="(\w+)"/g)].map((m) => {
          const b = new FakeEl(); b.dataset.car = m[1]; return b;
        });
      }
      return this.cars;
    }
    return [] as FakeEl[];
  }
  private closeBtn?: FakeEl;
  private cars: FakeEl[] = [];
  private carsOf = '';
  private picks?: FakeEl[];
  private picksOf = '';
  private raceBtns() {
    if (!this.picks || this.picksOf !== this.html) {      // new buttons when the panel is drawn again, as a page's
      this.picksOf = this.html;
      this.picks = [...this.html.matchAll(/class="race-pick" data-race="(\w+)"/g)].map((m) => {
        const b = new FakeEl(); b.dataset.race = m[1]; return b;
      });
    }
    return this.picks;
  }
}
class FakeInput extends FakeEl { value = ''; }

let body: FakeEl, keyHandlers: ((e: never) => void)[], events: string[], at: { x: number; z: number };
beforeEach(() => {
  body = new FakeEl(); keyHandlers = []; events = []; at = { x: 0, z: 0 };
  Object.assign(globalThis, {
    HTMLInputElement: FakeInput,
    HTMLTextAreaElement: class extends FakeEl {},
    document: {
      createElement: () => new FakeEl(),
      body,
      pointerLockElement: body,
      exitPointerLock: () => events.push('exitPointerLock'),
    },
    matchMedia: () => ({ matches: false }),
    addEventListener: (t: string, f: (e: never) => void) => { if (t === 'keydown') keyHandlers.push(f); },
    fetch: () => Promise.reject(new Error('no network in tests')),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  });
});
const press = (code: string) => {
  for (const f of keyHandlers) f({ code, target: body, preventDefault: () => {} } as never);
};

function setup(canTalk = true) {
  const scene = { add: () => {}, remove: () => {} };
  // the editor binds its E handler first, as in main.ts: the guard must hold anyway
  const editor = new Editor(scene as never, { heightAt: () => 0 } as never, { value: 0 });
  const started: string[] = [], kinds: string[] = [], preloaded: string[] = [];
  const race = new RaceMission({
    scene: scene as never,
    npcSpot: () => ({ x: 0, z: 0 }),
    player: () => at,
    car: () => null,
    heightAt: () => 0,
    restartCar: () => true,
    startCar: (_x, _z, _yaw, kind) => { started.push('car'); kinds.push(kind); return true; },
    preloadCar: (kind) => preloaded.push(kind),
    navTo: () => {}, navOff: () => {},
    canTalk: () => canTalk,
    onPanelChange: (open, back = true) => events.push(`panel:${open}:${back}`),
  });
  editor.canToggle = () => !race.dialogOpen && !race.nearPaolino;
  race.update(0.016);   // standing in front of Paolino: the prompt is up
  return { editor, race, started, kinds, preloaded };
}
const panelOf = () => body.children.find((e) => e.id === 'npc-panel')!;

describe('E at Paolino (desktop)', () => {
  it('opens only the race panel: announced before the pointer is released, edit mode stays off', () => {
    const { editor, race } = setup();
    expect(race.nearPaolino).toBe(true);
    press('KeyE');
    expect(race.panelOpen).toBe(true);
    expect(panelOf().hidden).toBe(false);
    expect(editor.active).toBe(false);
    // main.ts hides the pause card on panel:true; it must hear it before pointerlockchange
    // fires, or the pause card appears over the races and they cannot be clicked
    expect(events).toEqual(['panel:true:true', 'exitPointerLock']);
    // E again with the panel up does not turn the editor on either
    press('KeyE');
    expect(editor.active).toBe(false);
    expect(race.panelOpen).toBe(true);
  });

  it('a race is clickable and picking it closes the panel back into the game', () => {
    const { race, started } = setup();
    press('KeyE');
    const giunco = panelOf().querySelectorAll('.race-pick').find((b) => b.dataset.race === 'giunco')!;
    giunco.click();
    expect(started).toEqual(['car']);
    expect(race.panelOpen).toBe(false);
    expect(events.at(-1)).toBe('panel:false:true');   // main.ts locks the pointer again for driving
  });

  it('Escape in the panel closes the panel, not into the pause card', () => {
    const { editor, race } = setup();
    press('KeyE');
    press('Escape');
    expect(race.panelOpen).toBe(false);
    expect(editor.active).toBe(false);
    expect(events.at(-1)).toBe('panel:false:true');
  });

  it('Chiudi closes the panel back into the game', () => {
    const { race } = setup();
    press('KeyE');
    panelOf().querySelector('#npc-close')!.click();
    expect(race.panelOpen).toBe(false);
    expect(events.at(-1)).toBe('panel:false:true');
  });

  it('no talking while another card owns the keyboard, and E is the editor\'s away from Paolino', () => {
    const blocked = setup(false);
    press('KeyE');
    expect(blocked.race.panelOpen).toBe(false);
    expect(blocked.editor.active).toBe(false);   // still Paolino's ground: no edit mode either

    const { editor, race } = setup();
    at = { x: 100, z: 100 };
    race.update(0.016);
    expect(race.nearPaolino).toBe(false);
    press('KeyE');
    expect(editor.active).toBe(true);
    expect(race.panelOpen).toBe(false);
  });
});

describe('the race car', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) } });
  });

  it('the coupé until another is picked; a picked one is kept, an unknown one ignored', () => {
    expect(loadRaceCar().kind).toBe('sportiva');
    saveRaceCar('rally');
    expect(loadRaceCar().kind).toBe('rally');
    saveRaceCar('tank');
    expect(loadRaceCar().kind).toBe('rally');
    Object.assign(globalThis, { localStorage: { getItem: () => { throw new Error('private'); }, setItem: () => { throw new Error('private'); } } });
    expect(loadRaceCar().kind).toBe('sportiva');
    expect(() => saveRaceCar('supercar')).not.toThrow();
  });

  it('picked in the panel, loaded at once, and lent at the start of the race', () => {
    const { kinds, preloaded } = setup();
    press('KeyE');
    expect(panelOf().innerHTML).toContain('data-car="sportiva" aria-pressed="true"');
    panelOf().querySelectorAll('.race-car').find((b) => b.dataset.car === 'rally')!.click();
    expect(store.get('sanpietro-race-car')).toBe('rally');
    expect(preloaded).toEqual(['rally']);
    expect(panelOf().hidden).toBe(false);                      // the panel stays, the pick shown
    expect(panelOf().innerHTML).toContain('data-car="rally" aria-pressed="true"');
    panelOf().querySelectorAll('.race-pick').find((b) => b.dataset.race === 'giunco')!.click();
    expect(kinds).toEqual(['rally']);
  });

  it('every race car is a drivable class, with an id the server takes', () => {
    const codes = new Set(RACE_CARS.map((c) => c.code));
    expect(codes.size).toBe(RACE_CARS.length);
    for (const c of RACE_CARS) {
      // car/drive.ts raceStart: 'paolino_' and six letters, then the car's letter (steal.ts cleanCar: at most 16)
      expect(`paolino_abcdef${c.code}`).toMatch(/^[0-9a-z_]{1,16}$/);
      expect(c.colour).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(RACE_CARS.map((c) => c.kind)).toEqual(['sportiva', 'supercar', 'rally']);
  });
});
