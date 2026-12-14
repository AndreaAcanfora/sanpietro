import { beforeEach, describe, expect, it } from 'vitest';
import { Editor } from '../src/editor';
import { RaceMission } from '../src/mission';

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
    return [] as FakeEl[];
  }
  private closeBtn?: FakeEl;
  private picks?: FakeEl[];
  private raceBtns() {
    if (!this.picks) {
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
  const started: string[] = [];
  const race = new RaceMission({
    scene: scene as never,
    npcSpot: () => ({ x: 0, z: 0 }),
    player: () => at,
    car: () => null,
    heightAt: () => 0,
    restartCar: () => true,
    startCar: () => { started.push('car'); return true; },
    navTo: () => {}, navOff: () => {},
    canTalk: () => canTalk,
    onPanelChange: (open, back = true) => events.push(`panel:${open}:${back}`),
  });
  editor.canToggle = () => !race.dialogOpen && !race.nearPaolino;
  race.update(0.016);   // standing in front of Paolino: the prompt is up
  return { editor, race, started };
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
