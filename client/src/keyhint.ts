/**
 * The desktop key hints shown when you get into a vehicle, as the car does it
 * (car/drive.ts + car/hud.ts): a line of <kbd> keys at the bottom of the
 * screen for nine seconds, then it disappears. Touch devices get their
 * on-screen buttons instead and never see this.
 */
export const KEY_HINT_SECONDS = 9;

/** Which controls a vehicle shows: touch buttons only on a coarse pointer
 * (phone/tablet, touch.ts isTouch), key hints on desktop. A touchscreen
 * laptop has a fine primary pointer, so it gets the keys, not the buttons. */
export const controlsMode = (touch: boolean): 'touch' | 'keys' => (touch ? 'touch' : 'keys');

export class KeyHint {
  private el: HTMLDivElement;
  private t = 0;

  constructor(id: string) {
    this.el = document.createElement('div');
    this.el.id = id;
    this.el.className = 'key-hint';
    this.el.hidden = true;
    document.body.appendChild(this.el);
  }

  /** show the keys for a little while (the car's nine seconds), then hide */
  show(html: string, seconds = KEY_HINT_SECONDS) {
    if (this.el.innerHTML !== html) this.el.innerHTML = html;
    this.el.hidden = false;
    this.t = seconds;
  }

  hide() { this.t = 0; this.el.hidden = true; }
  get visible() { return !this.el.hidden; }

  update(dt: number) {
    if (this.t <= 0) return;
    this.t -= dt;
    if (this.t <= 0) this.el.hidden = true;
  }
}
