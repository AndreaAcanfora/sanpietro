import { beforeEach, describe, expect, it } from 'vitest';
import { Chat } from '../src/chat';

// Chat builds its elements in the page: a page with just enough of it
class FakeEl {
  id = ''; className = ''; textContent = ''; hidden = false; focused = false;
  children: FakeEl[] = [];
  listeners = new Map<string, ((e: never) => void)[]>();
  classList = { add: () => {} };
  append(...els: (FakeEl | string)[]) { for (const e of els) if (e instanceof FakeEl) this.children.push(e); }
  appendChild(e: FakeEl) { this.children.push(e); return e; }
  addEventListener(t: string, f: (e: never) => void) { this.listeners.set(t, [...(this.listeners.get(t) ?? []), f]); }
  focus() { this.focused = true; }
  blur() { this.focused = false; }
  get firstChild() { return this.children[0]; }
  remove() {}
}
class FakeInput extends FakeEl { value = ''; maxLength = 0; placeholder = ''; }

let body: FakeEl, keyHandlers: ((e: never) => void)[], mouseHandlers: ((e: never) => void)[], events: string[];
beforeEach(() => {
  body = new FakeEl(); keyHandlers = []; mouseHandlers = []; events = [];
  Object.assign(globalThis, {
    HTMLInputElement: FakeInput,
    HTMLTextAreaElement: class extends FakeEl {},
    document: {
      createElement: (t: string) => (t === 'input' ? new FakeInput() : new FakeEl()),
      body,
      exitPointerLock: () => events.push('exitPointerLock'),
    },
    addEventListener: (t: string, f: (e: never) => void) => {
      if (t === 'keydown') keyHandlers.push(f);
      if (t === 'mousedown') mouseHandlers.push(f);
    },
  });
});

const press = (key: string, target: unknown = body) => {
  for (const f of keyHandlers) f({ key, target } as never);
};
const click = (target: unknown) => { for (const f of mouseHandlers) f({ target } as never); };
const inputOf = () => body.children.find((e) => e.id === 'chat-input') as FakeInput;
const typeKey = (input: FakeInput, key: string) => {
  let stopped = false;
  for (const f of input.listeners.get('keydown') ?? [])
    f({ key, target: input, stopPropagation: () => { stopped = true; } } as never);
  return stopped;
};

describe('desktop chat (Enter to write)', () => {
  it('opens visible and focused, announcing it before the pointer lock is released', () => {
    const chat = new Chat(false);
    chat.onSend = () => {};
    chat.onOpenChange = (open) => events.push(`open:${open}`);
    press('Enter');
    const input = inputOf();
    expect(chat.open).toBe(true);
    expect(input.hidden).toBe(false);
    expect(input.focused).toBe(true);
    // main.ts hides the pause card on open:true; it must hear it before pointerlockchange
    // fires, or the pause card appears and its CSS hides the chat field again
    expect(events).toEqual(['open:true', 'exitPointerLock']);
  });

  it('typing stays in the field, Enter sends and closes', () => {
    const chat = new Chat(false);
    const sent: string[] = [], states: boolean[] = [];
    chat.onSend = (t) => sent.push(t);
    chat.onOpenChange = (open) => states.push(open);
    press('Enter');
    const input = inputOf();
    expect(typeKey(input, 'w')).toBe(true);        // game keys never see it
    expect(chat.open).toBe(true);
    input.value = '  ciao a tutti  ';
    typeKey(input, 'Enter');
    expect(sent).toEqual(['ciao a tutti']);
    expect(chat.open).toBe(false);
    expect(input.hidden).toBe(true);
    expect(input.focused).toBe(false);
    expect(states).toEqual([true, false]);          // main.ts re-locks the pointer on false
  });

  it('Escape closes without sending', () => {
    const chat = new Chat(false);
    const sent: string[] = [], states: boolean[] = [];
    chat.onSend = (t) => sent.push(t);
    chat.onOpenChange = (open) => states.push(open);
    press('Enter');
    const input = inputOf();
    input.value = 'mai inviato';
    typeKey(input, 'Escape');
    expect(sent).toEqual([]);
    expect(chat.open).toBe(false);
    expect(states).toEqual([true, false]);
  });

  it('clicking back into the game cancels like Escape, so the pointer locks and the screen turns again', () => {
    const chat = new Chat(false);
    const sent: string[] = [], states: boolean[] = [];
    chat.onSend = (t) => sent.push(t);
    chat.onOpenChange = (open) => states.push(open);
    press('Enter');
    const input = inputOf();
    input.value = 'bozza mai inviata';
    click(body);                                    // the canvas / anywhere outside the field
    expect(sent).toEqual([]);
    expect(chat.open).toBe(false);
    expect(input.hidden).toBe(true);
    expect(input.focused).toBe(false);
    expect(states).toEqual([true, false]);          // main.ts re-locks the pointer on false
    click(body);                                    // already closed: nothing more happens
    expect(states).toEqual([true, false]);
  });

  it('clicking inside the field keeps writing, losing focus cancels', () => {
    const chat = new Chat(false);
    const sent: string[] = [], states: boolean[] = [];
    chat.onSend = (t) => sent.push(t);
    chat.onOpenChange = (open) => states.push(open);
    press('Enter');
    const input = inputOf();
    input.value = 'ancora qui';
    click(input);                                   // placing the cursor, still typing
    expect(chat.open).toBe(true);
    expect(states).toEqual([true]);
    for (const f of input.listeners.get('blur') ?? []) f({} as never);
    expect(sent).toEqual([]);
    expect(chat.open).toBe(false);
    expect(states).toEqual([true, false]);
  });

  it('does not open while the pause card or another field owns the keyboard', () => {
    const chat = new Chat(false);
    chat.onSend = () => {};
    chat.canOpen = () => false;                     // pause/map open, or not in the game yet
    press('Enter');
    expect(chat.open).toBe(false);
    chat.canOpen = () => true;
    press('Enter', inputOf());                      // already typing somewhere
    expect(chat.open).toBe(false);
    press('Enter');
    expect(chat.open).toBe(true);
  });

  it('touch keeps its prompt button and ignores Enter', () => {
    const chat = new Chat(true);
    chat.onSend = () => {};
    press('Enter');
    expect(chat.open).toBe(false);
    expect(body.children.some((e) => e.id === 't-chat')).toBe(true);
  });
});
