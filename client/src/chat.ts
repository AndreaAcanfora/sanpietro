/** Chat on the left: who comes and goes, the messages; Enter (or 💬) to write. The last lines
 *  fade after a while, but opening the chat shows the history of the session above the field,
 *  on a computer and on a phone alike, so what was said before can be read while writing. */

/** how many lines the history keeps (the session's, the server stores no chat) */
import { CHAT_MAX } from './chattext';

export const HISTORY_MAX = 50;

/** how long a speech bubble stays over a head: longer messages take longer to read */
/** apparent-size cap for a bubble: world-sized sprites loom huge and overlap the name
 *  label when the speaker is close, so shrink them up close and reach full size by 7 m */
export function bubbleScale(dist: number): number {
  return Math.max(0.8, Math.min(1, 0.8 + (dist - 3) / 25));
}

export function bubbleSeconds(text: string): number {
  return Math.min(11, Math.max(6, 4.5 + text.length * 0.07));
}

/** a message wrapped for the speech bubble: at most `maxLines` lines fitting `width` by
 *  `measure`, the rest cut with an ellipsis (the whole text is in the chat history) */
export function bubbleLines(text: string, width: number, measure: (s: string) => number, maxLines = 4): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  const push = () => { if (line) lines.push(line); line = ''; };
  for (const word of words) {
    if (lines.length >= maxLines) break;
    // a single word wider than the bubble is cut to fit
    let w = word;
    while (w.length > 1 && measure(w) > width) w = w.slice(0, -1);
    if (w !== word) w += '…';
    if (!line) line = w;
    else if (measure(`${line} ${w}`) <= width) line = `${line} ${w}`;
    else { push(); line = w; }
  }
  push();
  if (lines.length > maxLines) lines.length = maxLines;
  const shown = lines.join(' ').replace(/…$/, '');
  if (shown.length < text.trim().length && lines.length) {
    let last = lines[lines.length - 1].replace(/…$/, '');
    while (last.length > 1 && measure(`${last}…`) > width) last = last.slice(0, -1);
    lines[lines.length - 1] = `${last}…`;
  }
  return lines.length ? lines : [''];
}

export class Chat {
  private box = document.createElement('div');
  private panel = document.createElement('div');
  private history = document.createElement('div');
  private empty = document.createElement('div');
  private input = document.createElement('input');
  onSend?: (text: string) => void;
  /** every line shown (main.ts puts a speech bubble over the speaker's head) */
  onLine?: (text: string, who?: string) => void;
  /** main.ts: the pause card stays away while the chat is open, the pointer locks again on close */
  onOpenChange?: (open: boolean) => void;
  /** main.ts: no chat while the pause card or the map owns the keyboard, or before entering */
  canOpen?: () => boolean;

  get open() { return !this.panel.hidden; }

  constructor(private touch: boolean) {
    this.box.id = 'chat';
    this.panel.id = 'chat-panel';
    this.panel.hidden = true;
    this.history.id = 'chat-history';
    this.empty.className = 'sys';
    this.empty.textContent = 'Nessun messaggio ancora';
    this.history.append(this.empty);
    const head = document.createElement('div');
    head.id = 'chat-head';
    const title = document.createElement('span');
    title.textContent = 'Chat';
    const close = document.createElement('button');
    close.id = 'chat-close'; close.textContent = '✕'; close.title = 'Chiudi la chat';
    close.addEventListener('mousedown', (e) => e.preventDefault());   // keep the field's focus
    close.addEventListener('click', () => this.close());
    head.append(title, close);
    const row = document.createElement('div');
    row.id = 'chat-row';
    this.input.id = 'chat-input';
    this.input.maxLength = CHAT_MAX;
    this.input.placeholder = 'Scrivi e premi Invio';
    this.input.hidden = true;
    row.append(this.input);
    if (touch) {
      const send = document.createElement('button');
      send.id = 'chat-send'; send.textContent = '➤'; send.title = 'Invia';
      send.addEventListener('mousedown', (e) => e.preventDefault());
      send.addEventListener('click', () => this.send());
      row.append(send);
    }
    this.panel.append(head, this.history, row);
    const hint = document.createElement('div');
    hint.id = 'chat-hint';
    hint.textContent = touch ? '💬 tocca per scrivere in chat' : 'Invio: scrivi in chat';
    document.body.append(this.box, this.panel, hint);
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.send();
      else if (e.key === 'Escape') this.close();
      // reading back while writing: the arrows and PgUp/PgDn scroll the history, the draft stays
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault();
        const page = this.history.clientHeight * 0.9, step = 42;
        this.history.scrollTop += e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step
          : e.key === 'PageUp' ? -page : page;
      }
    });
    // the wheel reads the history while the chat is open: it must not swap the gun (gunplay.ts
    // already needs the pointer lock for that) nor zoom the map or cycle the editor
    addEventListener('wheel', (e) => {
      if (!this.open) return;
      e.preventDefault(); e.stopPropagation();
      this.history.scrollTop += e.deltaY * (e.deltaMode === 1 ? 33 : 1);
    }, { passive: false, capture: true });
    // scrolling the history with the mouse must not blur the field (that cancels, below)
    this.history.addEventListener('mousedown', (e) => e.preventDefault());
    if (touch) {
      const b = document.createElement('button');
      b.id = 't-chat'; b.className = 'tb'; b.textContent = '💬';
      b.addEventListener('touchend', (e) => {
        e.preventDefault();
        if (!this.open && this.canOpen?.() !== false) this.openPanel();
      });
      document.body.appendChild(b);
      // the virtual keyboard: the panel rides on top of it, so the field and the last
      // messages stay visible (visualViewport shrinks where the keyboard covers)
      const vv = window.visualViewport;
      vv?.addEventListener('resize', () => this.fitKeyboard());
      vv?.addEventListener('scroll', () => this.fitKeyboard());
    } else {
      // Clicking away from the panel is stopping writing, like Escape: cancel the draft and
      // close, so main.ts locks the pointer again and mouse-look comes back. Left open but
      // unfocused, the chat would keep the pointer free and the screen would not turn.
      // A click inside the panel (the field, the history) only places the cursor / scrolls.
      addEventListener('mousedown', (e) => {
        if (this.open && !this.panel.contains(e.target as Node)) this.close();
      });
      this.input.addEventListener('blur', () => { if (this.open) this.close(); });
      addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
          || !this.onSend || this.canOpen?.() === false) return;
        this.openPanel();
      });
    }
  }

  private fitKeyboard() {
    const vv = window.visualViewport;
    if (!vv || !this.open) return;
    const covered = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    this.panel.style.bottom = covered > 0 ? `${covered + 8}px` : '';
    this.history.scrollTop = this.history.scrollHeight;
  }

  private openPanel() {
    // Announce the open chat before releasing the pointer: the release makes main.ts show
    // the pause card, whose CSS hides this very panel, so it must already know not to.
    this.panel.hidden = false;
    this.input.hidden = false;
    this.input.value = '';
    document.body.classList.add('chat-open');
    this.onOpenChange?.(true);
    if (!this.touch) document.exitPointerLock?.();
    this.input.focus();
    this.history.scrollTop = this.history.scrollHeight;   // the last messages first
    if (this.touch) this.fitKeyboard();
  }

  private send() {
    const t = this.input.value.trim().slice(0, CHAT_MAX);
    if (t) this.onSend?.(t);
    this.close();
  }

  /** stop writing without sending, as Escape does (main.ts: the pointer locked again) */
  cancel() { this.close(); }

  private close() {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    this.input.hidden = true;
    this.panel.style.bottom = '';
    document.body.classList.remove('chat-open');
    this.input.blur();
    this.onOpenChange?.(false);
  }

  /** a line; `who` bold, or a grey system line when absent. It fades from the corner after a
   *  while, and stays in the history the chat opens with. */
  add(text: string, who?: string) {
    this.onLine?.(text, who);
    const make = () => {
      const line = document.createElement('div');
      if (who) { const b = document.createElement('b'); b.textContent = `${who}: `; line.append(b); }
      else line.className = 'sys';
      line.append(text);
      return line;
    };
    const line = make();
    this.box.append(line);
    while (this.box.children.length > 9) this.box.firstChild!.remove();
    setTimeout(() => line.classList.add('old'), 30000);
    // the history: kept whole for the session (the last HISTORY_MAX), never faded
    this.empty.hidden = true;
    const atBottom = this.history.scrollHeight - this.history.scrollTop - this.history.clientHeight < 48;
    this.history.append(make());
    while (this.history.children.length > HISTORY_MAX + 1) this.history.children[1].remove();
    if (this.open && atBottom) this.history.scrollTop = this.history.scrollHeight;
  }
}
