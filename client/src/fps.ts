/**
 * The FPS counter in the HUD: small, on by default on a computer and off on a phone (where the screen is crowded
 * enough), and the player can turn it on or off (P on a keyboard, the FPS button in ⚙ on phones); the choice is kept
 * in localStorage.
 *
 * Frames are counted over a half-second window, so the number updates twice a second
 * and does not jitter. A very long gap between frames (the tab was in the background,
 * the device slept) restarts the window instead of being counted as one slow frame.
 */
const STORE = 'sanpietro-fps';
const WINDOW = 0.5;          // seconds of frames per reading
const MAX_GAP = 0.25;        // a longer gap than this is a pause, not a frame

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** the player's choice on this device, or `fallback` (on a computer on, on a phone off) */
export function fpsEnabled(s: Pick<Storage, 'getItem'> = localStorage, fallback = true): boolean {
  try {
    const v = s.getItem(STORE);
    return v === '1' ? true : v === '0' ? false : fallback;
  } catch { return fallback; }
}
export function storeFpsEnabled(on: boolean, s: Pick<Storage, 'setItem'> = localStorage) {
  try { s.setItem(STORE, on ? '1' : '0'); } catch { /* private mode: the choice lasts for this session */ }
}

/** counts real rendered frames; `sample` returns true when a new reading is ready */
export class FpsMeter {
  fps = 0;
  private frames = 0;
  private elapsed = 0;

  reset(clearReading = false) { this.frames = 0; this.elapsed = 0; if (clearReading) this.fps = 0; }

  sample(dt: number): boolean {
    if (!Number.isFinite(dt) || dt <= 0) return false;
    if (dt > MAX_GAP) { this.reset(true); return false; }   // background tab / long pause: start over
    this.frames++;
    this.elapsed += dt;
    if (this.elapsed < WINDOW - 1e-9) return false;   // the epsilon: 30 frames at 60 Hz sum to a hair under 0.5
    this.fps = this.frames / this.elapsed;
    this.reset();
    return true;
  }

  get ms() { return this.fps > 0 ? 1000 / this.fps : 0; }
}

export class FpsCounter {
  enabled: boolean;
  private meter = new FpsMeter();

  constructor(private el: HTMLElement, private storage: Store = localStorage, onByDefault = true) {
    this.enabled = fpsEnabled(storage, onByDefault);
    this.el.hidden = !this.enabled;
    this.el.textContent = '— FPS';
  }

  get fps() { return this.meter.fps; }

  toggle(): boolean {
    this.enabled = !this.enabled;
    storeFpsEnabled(this.enabled, this.storage);
    this.meter.reset(true);
    this.el.hidden = !this.enabled;
    if (this.enabled) this.el.textContent = '— FPS';
    return this.enabled;
  }

  /**
   * One rendered frame, `dt` seconds since the previous one (unclamped).
   * `measure` keeps counting while the counter is off, for the H technical panel;
   * with neither, this does nothing.
   */
  frame(dt: number, measure = false) {
    if (!this.enabled && !measure) return;
    if (!this.meter.sample(dt) || !this.enabled) return;
    const text = `${Math.round(this.meter.fps)} FPS · ${this.meter.ms.toFixed(1)} ms`;
    if (this.el.textContent !== text) this.el.textContent = text;
  }
}
