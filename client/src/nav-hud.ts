/**
 * The navigator panel: next turn, destination, distance and time left, and the two buttons that
 * matter while moving — autopilot on/off and cancel. Destination picking lives on the big map.
 * On desktop the pointer is locked while playing, so the panel buttons cannot be clicked: their
 * labels carry the keyboard shortcuts (J and K, wired in main.ts) where the player can see them.
 * The key hints are hidden on touch devices by CSS (body.touch .nav-key in style.css).
 */
export interface NavHudState {
  dest: string;
  /** e.g. "↰ 120 m · Via Roma" or "Arrivo tra 80 m" */
  instruction: string;
  /** e.g. "1,2 km · 4 min · in auto" */
  summary: string;
  /** a warning line (snapped destination, re-routing, autopilot gave up…), '' for none */
  note: string;
  /** null: no autopilot offered here (passenger, flying…); otherwise its state */
  autopilot: boolean | null;
  autopilotLabel: string;
}

/** a panel button's label with its desktop keyboard shortcut, e.g. "🚶 Cammina per me · J" */
export function navButtonText(label: string, key: string): string {
  return `${label} · ${key}`;
}

/**
 * The map/places cancel button's label, or null when no destination is active and the button
 * stays hidden. The map is where the mouse is free on desktop, so cancelling must be clickable
 * there, not only on the (pointer-locked) panel or the K key.
 */
export function mapNavCancelLabel(dest: { name: string } | null | undefined): string | null {
  return dest ? `✕ Annulla destinazione: ${dest.name}` : null;
}

export class NavHud {
  readonly el: HTMLDivElement;
  onCancel?: () => void;
  onAutopilot?: () => void;
  private destEl: HTMLElement;
  private insEl: HTMLElement;
  private sumEl: HTMLElement;
  private noteEl: HTMLElement;
  private autoBtn: HTMLButtonElement;
  private autoLabelEl: HTMLElement;
  private shown = '';

  constructor() {
    this.el = document.createElement('div');
    this.el.id = 'nav-hud';
    this.el.hidden = true;
    this.el.innerHTML = `
      <div class="nav-main">
        <div class="nav-ins"></div>
        <div class="nav-dest"></div>
        <div class="nav-sum"></div>
        <div class="nav-note"></div>
      </div>
      <div class="nav-btns">
        <button type="button" class="nav-auto" title="Autopilot / cammina per me (J)"><span class="nav-auto-label"></span><span class="nav-key"> · J</span></button>
        <button type="button" class="nav-cancel" title="Annulla destinazione (K)" aria-label="Annulla destinazione">✕ Annulla<span class="nav-key"> · K</span></button>
      </div>`;
    document.body.appendChild(this.el);
    this.insEl = this.el.querySelector('.nav-ins')!;
    this.destEl = this.el.querySelector('.nav-dest')!;
    this.sumEl = this.el.querySelector('.nav-sum')!;
    this.noteEl = this.el.querySelector('.nav-note')!;
    this.autoBtn = this.el.querySelector('.nav-auto')!;
    this.autoLabelEl = this.el.querySelector('.nav-auto-label')!;
    this.el.querySelector('.nav-cancel')!.addEventListener('click', () => this.onCancel?.());
    this.autoBtn.addEventListener('click', () => this.onAutopilot?.());
  }

  show(state: NavHudState | null) {
    if (!state) { this.el.hidden = true; this.shown = ''; return; }
    const key = JSON.stringify(state);
    if (key === this.shown) return;
    this.shown = key;
    this.el.hidden = false;
    this.insEl.textContent = state.instruction;
    this.destEl.textContent = `📍 ${state.dest}`;
    this.sumEl.textContent = state.summary;
    this.noteEl.textContent = state.note;
    this.noteEl.hidden = !state.note;
    this.autoBtn.hidden = state.autopilot === null;
    this.autoLabelEl.textContent = state.autopilotLabel;
    if (state.autopilotLabel) this.autoBtn.setAttribute('aria-label', navButtonText(state.autopilotLabel, 'J'));
    this.autoBtn.classList.toggle('on', state.autopilot === true);
    this.autoBtn.setAttribute('aria-pressed', String(state.autopilot === true));
  }
}
