import { beforeEach, describe, expect, it } from 'vitest';
import { Chat, bubbleLines, bubbleScale, bubbleSeconds, HISTORY_MAX } from '../src/chat';
import { CHAT_MAX, cleanChatText } from '../src/chattext';

// Chat builds its elements in the page: a page with just enough of it
class FakeEl {
  id = ''; className = ''; textContent = ''; hidden = false; focused = false; title = '';
  style: Record<string, string> = {};
  scrollTop = 0; scrollHeight = 1000; clientHeight = 200;
  children: FakeEl[] = []; parent?: FakeEl;
  listeners = new Map<string, ((e: never) => void)[]>();
  classes = new Set<string>();
  classList = { add: (c: string) => this.classes.add(c), remove: (c: string) => this.classes.delete(c) };
  append(...els: (FakeEl | string)[]) { for (const e of els) if (e instanceof FakeEl) { e.parent = this; this.children.push(e); } }
  appendChild(e: FakeEl) { e.parent = this; this.children.push(e); return e; }
  addEventListener(t: string, f: (e: never) => void) { this.listeners.set(t, [...(this.listeners.get(t) ?? []), f]); }
  focus() { this.focused = true; }
  blur() { this.focused = false; }
  get firstChild() { return this.children[0]; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  contains(e: unknown): boolean { return e === this || this.children.some((c) => c.contains(e)); }
  find(id: string): FakeEl | undefined {
    return this.id === id ? this : this.children.map((c) => c.find(id)).find(Boolean);
  }
}
class FakeInput extends FakeEl { value = ''; maxLength = 0; placeholder = ''; }

let body: FakeEl, keyHandlers: ((e: never) => void)[], mouseHandlers: ((e: never) => void)[], wheelHandlers: ((e: never) => void)[], events: string[];
beforeEach(() => {
  body = new FakeEl(); keyHandlers = []; mouseHandlers = []; wheelHandlers = []; events = [];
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
      if (t === 'wheel') wheelHandlers.push(f);
    },
    window: {},
  });
});

const press = (key: string, target: unknown = body) => {
  for (const f of keyHandlers) f({ key, target } as never);
};
const click = (target: unknown) => { for (const f of mouseHandlers) f({ target } as never); };
const inputOf = () => body.find('chat-input') as FakeInput;
const panelOf = () => body.find('chat-panel')!;
const historyOf = () => body.find('chat-history')!;
const typeKey = (input: FakeInput, key: string) => {
  let stopped = false;
  for (const f of input.listeners.get('keydown') ?? [])
    f({ key, target: input, preventDefault: () => {}, stopPropagation: () => { stopped = true; } } as never);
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

  it('touch ignores Enter and opens the same panel from the 💬 button', () => {
    const chat = new Chat(true);
    const sent: string[] = [];
    chat.onSend = (t) => sent.push(t);
    press('Enter');
    expect(chat.open).toBe(false);
    const b = body.find('t-chat')!;
    for (const f of b.listeners.get('touchend') ?? []) f({ preventDefault: () => {} } as never);
    expect(chat.open).toBe(true);
    expect(panelOf().hidden).toBe(false);
    expect(inputOf().focused).toBe(true);
    inputOf().value = 'ciao dal telefono';
    for (const f of body.find('chat-send')!.listeners.get('click') ?? []) f({} as never);
    expect(sent).toEqual(['ciao dal telefono']);
    expect(chat.open).toBe(false);
  });

  it('the history keeps the session, opens at the last line and scrolls without losing the draft', () => {
    const chat = new Chat(false);
    chat.onSend = () => {};
    for (let i = 0; i < HISTORY_MAX + 5; i++) chat.add(`messaggio ${i}`, 'Andrea');
    chat.add('è entrato');
    // the placeholder plus the last HISTORY_MAX lines, the oldest gone
    expect(historyOf().children.length).toBe(HISTORY_MAX + 1);
    press('Enter');
    expect(panelOf().hidden).toBe(false);
    expect(historyOf().scrollTop).toBe(historyOf().scrollHeight);
    const input = inputOf();
    input.value = 'bozza';
    typeKey(input, 'PageUp');
    expect(historyOf().scrollTop).toBeLessThan(historyOf().scrollHeight);
    expect(input.value).toBe('bozza');
    expect(chat.open).toBe(true);
    // the wheel reads the history and is swallowed: no gun swap, no map zoom
    let stopped = false;
    for (const f of wheelHandlers)
      f({ deltaY: -120, deltaMode: 0, preventDefault: () => {}, stopPropagation: () => { stopped = true; } } as never);
    expect(stopped).toBe(true);
    typeKey(input, 'Escape');
    expect(panelOf().hidden).toBe(true);
    // closed, the wheel is the game's again
    stopped = false;
    for (const f of wheelHandlers)
      f({ deltaY: 120, deltaMode: 0, preventDefault: () => {}, stopPropagation: () => { stopped = true; } } as never);
    expect(stopped).toBe(false);
  });

  it('clicking the history keeps writing, the ✕ closes', () => {
    const chat = new Chat(false);
    chat.onSend = () => {};
    chat.add('ciao', 'Andrea');
    press('Enter');
    click(historyOf());
    expect(chat.open).toBe(true);
    for (const f of body.find('chat-close')!.listeners.get('click') ?? []) f({} as never);
    expect(chat.open).toBe(false);
  });
});

describe('the speech bubble text', () => {
  const measure = (s: string) => s.length * 10;
  it('wraps to the width and cuts a long message with an ellipsis', () => {
    expect(bubbleLines('ciao a tutti', 100, measure)).toEqual(['ciao a', 'tutti']);
    const lines = bubbleLines('parola '.repeat(40).trim(), 100, measure);
    expect(lines.length).toBe(4);
    expect(lines[3].endsWith('…')).toBe(true);
    for (const l of lines) expect(measure(l)).toBeLessThanOrEqual(100);
  });
  it('caps the apparent size up close, full size from afar', () => {
    expect(bubbleScale(0)).toBe(0.8);
    expect(bubbleScale(3)).toBe(0.8);
    expect(bubbleScale(5)).toBeCloseTo(0.88);
    expect(bubbleScale(8)).toBe(1);
    expect(bubbleScale(30)).toBe(1);
  });
  it('stays up longer for longer messages, within bounds', () => {
    expect(bubbleSeconds('ciao')).toBe(6);
    expect(bubbleSeconds('x'.repeat(60))).toBeGreaterThan(8);
    expect(bubbleSeconds('x'.repeat(200))).toBe(11);
  });
});

describe('the 1000-character chat limit', () => {
  it('the field allows 1000 characters', () => {
    new Chat(false);
    expect(inputOf().maxLength).toBe(1000);
    expect(CHAT_MAX).toBe(1000);
  });
  it('cleanChatText (the server clip) keeps 1000 and cuts 1001', () => {
    expect(cleanChatText('x'.repeat(1000))).toHaveLength(1000);
    expect(cleanChatText('x'.repeat(1001))).toHaveLength(1000);
    expect(cleanChatText('  ciao  ')).toBe('ciao');
    expect(cleanChatText(42)).toBe('');
    expect(cleanChatText(undefined)).toBe('');
  });
  it('a 1000-character message bubbles as at most 4 lines with an ellipsis', () => {
    const measure = (s: string) => s.length * 10;
    const lines = bubbleLines('parola '.repeat(150).trim(), 400, measure);
    expect(lines.length).toBeLessThanOrEqual(4);
    expect(lines[lines.length - 1].endsWith('…')).toBe(true);
  });
});
