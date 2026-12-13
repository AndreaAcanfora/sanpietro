/** Chat on the left: who comes and goes, the messages; Enter (or 💬) to write. Lines fade after a while. */
export class Chat {
  private box = document.createElement('div');
  private input = document.createElement('input');
  onSend?: (text: string) => void;
  /** main.ts: the pause card stays away while the chat is open, the pointer locks again on close */
  onOpenChange?: (open: boolean) => void;
  /** main.ts: no chat while the pause card or the map owns the keyboard, or before entering */
  canOpen?: () => boolean;

  get open() { return !this.input.hidden; }

  constructor(touch: boolean) {
    this.box.id = 'chat';
    this.input.id = 'chat-input';
    this.input.maxLength = 200;
    this.input.placeholder = 'Scrivi e premi Invio';
    this.input.hidden = true;
    const hint = document.createElement('div');
    hint.id = 'chat-hint';
    hint.textContent = touch ? '💬 tocca per scrivere in chat' : 'Invio: scrivi in chat';
    document.body.append(this.box, this.input, hint);
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { const t = this.input.value.trim(); if (t) this.onSend?.(t); this.close(); }
      if (e.key === 'Escape') this.close();
    });
    if (touch) {
      const b = document.createElement('button');
      b.id = 't-chat'; b.className = 'tb'; b.textContent = '💬';
      b.addEventListener('touchend', (e) => {
        e.preventDefault();
        const t = prompt('Messaggio')?.trim();
        if (t) this.onSend?.(t);
      });
      document.body.appendChild(b);
    } else {
      // Clicking away from the field is stopping writing, like Escape: cancel the draft and
      // close, so main.ts locks the pointer again and mouse-look comes back. Left open but
      // unfocused, the chat would keep the pointer free and the screen would not turn.
      // A click inside the field only places the cursor and keeps writing.
      addEventListener('mousedown', (e) => { if (this.open && e.target !== this.input) this.close(); });
      this.input.addEventListener('blur', () => { if (this.open) this.close(); });
      addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
          || !this.onSend || this.canOpen?.() === false) return;
        // Announce the open chat before releasing the pointer: the release makes main.ts show
        // the pause card, whose CSS hides this very field, so it must already know not to.
        this.input.hidden = false; this.input.value = '';
        this.onOpenChange?.(true);
        document.exitPointerLock?.();
        this.input.focus();
      });
    }
  }
  /** stop writing without sending, as Escape does (main.ts: the pointer locked again) */
  cancel() { this.close(); }

  private close() {
    if (this.input.hidden) return;
    this.input.hidden = true; this.input.blur();
    this.onOpenChange?.(false);
  }

  /** a line; `who` bold, or a grey system line when absent */
  add(text: string, who?: string) {
    const line = document.createElement('div');
    if (who) { const b = document.createElement('b'); b.textContent = `${who}: `; line.append(b); }
    else line.className = 'sys';
    line.append(text);
    this.box.append(line);
    while (this.box.children.length > 9) this.box.firstChild!.remove();
    setTimeout(() => line.classList.add('old'), 30000);
  }
}
