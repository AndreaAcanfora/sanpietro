/**
 * The car's dashboard on screen while driving: a round speedometer (0-200 km/h, the needle with a little lag as a
 * real one), the speed in figures, the rev counter as an arc with its red zone, the gear (R N 1-5) and the warning
 * lights: battery and oil (ignition on, engine off), the handbrake, ABS working, dipped beams, the hazard lights.
 * Also the hints (which key steals the car, gets in, starts it): at the bottom, on a phone short and at the top.
 */
export interface Dash {
  kmh: number; rpm: number; redline: number; gear: number; shifting: boolean;
  ignition: boolean; running: boolean; handbrake: boolean; abs: boolean; lights: boolean; hazard: boolean; limiter: boolean;
}

export class CarHud {
  el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private hint: HTMLDivElement;
  private needle = 0;
  private rev = 0;
  private drawn = '';
  private size: number;

  constructor(touch: boolean) {
    this.el = document.createElement('div');
    this.el.id = 'car-hud';
    this.el.hidden = true;
    this.size = touch ? 112 : 210;   // a phone keeps it small, at the side (style.css)
    this.canvas = document.createElement('canvas');
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = this.canvas.height = Math.round(this.size * dpr);
    this.canvas.style.width = this.canvas.style.height = `${this.size}px`;
    this.g = this.canvas.getContext('2d')!;
    this.g.scale(dpr, dpr);
    this.el.appendChild(this.canvas);
    document.body.appendChild(this.el);
    this.hint = document.createElement('div');
    this.hint.id = 'car-hint';
    this.hint.hidden = true;
    document.body.appendChild(this.hint);
  }

  /** a line of help at the bottom (null: none) */
  say(html: string | null) {
    if (html === null) { this.hint.hidden = true; return; }
    if (this.hint.innerHTML !== html) this.hint.innerHTML = html;
    this.hint.hidden = false;
  }

  show(on: boolean) { this.el.hidden = !on; if (!on) this.drawn = ''; }

  update(dt: number, d: Dash) {
    if (this.el.hidden) return;
    // the needles follow with a little lag (the speedometer's spring, the rev counter's damping)
    this.needle += (d.kmh - this.needle) * Math.min(1, dt * 8);
    this.rev += (d.rpm - this.rev) * Math.min(1, dt * 14);
    const key = [Math.round(this.needle * 4), Math.round(this.rev / 25), d.gear, d.shifting, d.ignition, d.running, d.handbrake, d.abs, d.lights, d.hazard, d.limiter].join();
    if (key === this.drawn) return;
    this.drawn = key;
    this.draw(d);
  }

  private draw(d: Dash) {
    const g = this.g, S = this.size, c = S / 2, R = S * 0.46;
    g.clearRect(0, 0, S, S);
    // face
    const face = g.createRadialGradient(c, c * 0.8, R * 0.1, c, c, R);
    face.addColorStop(0, 'rgba(28,34,44,.92)'); face.addColorStop(1, 'rgba(8,10,14,.92)');
    g.fillStyle = face;
    g.beginPath(); g.arc(c, c, R, 0, Math.PI * 2); g.fill();
    g.lineWidth = S * 0.012; g.strokeStyle = 'rgba(190,200,215,.55)'; g.stroke();
    // speed scale: 0..200 over 240 degrees, from bottom left round to bottom right
    const A0 = Math.PI * 0.75, SPAN = Math.PI * 1.5, MAXK = 200;
    const ang = (k: number) => A0 + (Math.min(k, MAXK + 6) / MAXK) * SPAN;
    g.lineCap = 'round';
    for (let k = 0; k <= MAXK; k += 10) {
      const a = ang(k), big = k % 20 === 0;
      const r0 = R * (big ? 0.78 : 0.83), r1 = R * 0.9;
      g.strokeStyle = big ? '#f2f5f8' : 'rgba(220,228,238,.7)';
      g.lineWidth = S * (big ? 0.012 : 0.007);
      g.beginPath(); g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0); g.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1); g.stroke();
      if (big && k % 40 === 0) {
        g.fillStyle = '#dfe6ee'; g.font = `600 ${Math.round(S * 0.06)}px system-ui, sans-serif`;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(k), c + Math.cos(a) * R * 0.64, c + Math.sin(a) * R * 0.64);
      }
    }
    // rev counter: an arc inside, red past the redline less 600
    const rr = R * 0.5, MAXR = 7000;
    const ra = (r: number) => A0 + (Math.min(r, MAXR) / MAXR) * SPAN;
    g.lineWidth = S * 0.028;
    g.strokeStyle = 'rgba(255,255,255,.08)';
    g.beginPath(); g.arc(c, c, rr, A0, A0 + SPAN); g.stroke();
    g.strokeStyle = 'rgba(230,40,40,.55)';
    g.beginPath(); g.arc(c, c, rr, ra(d.redline - 600), ra(MAXR)); g.stroke();
    if (d.rpm > 50) {
      g.strokeStyle = d.limiter || this.rev > d.redline - 600 ? '#ff4a3a' : '#5ad1ff';
      g.beginPath(); g.arc(c, c, rr, A0, ra(this.rev)); g.stroke();
    }
    // the speed in figures, the gear, km/h
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffffff'; g.font = `700 ${Math.round(S * 0.15)}px system-ui, sans-serif`;
    g.fillText(String(Math.round(this.needle)), c, c + R * 0.08);
    g.fillStyle = 'rgba(220,228,238,.75)'; g.font = `500 ${Math.round(S * 0.05)}px system-ui, sans-serif`;
    g.fillText('km/h', c, c + R * 0.3);
    const gear = !d.running ? '–' : d.gear < 0 ? 'R' : d.gear === 0 ? 'N' : String(d.gear);
    g.fillStyle = d.gear < 0 ? '#ffb347' : d.shifting ? 'rgba(255,255,255,.45)' : '#9fe6ff';
    g.font = `700 ${Math.round(S * 0.085)}px system-ui, sans-serif`;
    g.fillText(gear, c, c - R * 0.3);
    g.fillStyle = 'rgba(220,228,238,.6)'; g.font = `500 ${Math.round(S * 0.04)}px system-ui, sans-serif`;
    g.fillText('×1000 giri', c, c + R * 0.66);
    // needle
    const a = ang(this.needle);
    g.strokeStyle = '#ff5533'; g.lineWidth = S * 0.016;
    g.beginPath(); g.moveTo(c - Math.cos(a) * R * 0.1, c - Math.sin(a) * R * 0.1); g.lineTo(c + Math.cos(a) * R * 0.86, c + Math.sin(a) * R * 0.86); g.stroke();
    g.fillStyle = '#20262e'; g.beginPath(); g.arc(c, c, S * 0.035, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#ff5533'; g.lineWidth = S * 0.008; g.stroke();
    // warning lights along the bottom
    const lamps: [boolean, string, string][] = [
      [d.ignition && !d.running, '#ff3b30', 'batt'], [d.ignition && !d.running, '#ff3b30', 'oil'], [d.handbrake && d.ignition, '#ff3b30', 'P'],
      [d.abs, '#ffb000', 'ABS'], [d.lights, '#4cd964', 'beam'], [d.hazard, '#ff9500', 'haz'],
    ];
    const on = lamps.filter((l) => l[0]);
    const w = S * 0.085, y = c + R * 0.83;
    on.forEach(([, col, kind], i) => {
      const x = c + (i - (on.length - 1) / 2) * w * 1.25;
      icon(g, kind, x, y, w, col);
    });
  }
}

/** a warning light's symbol, w wide, centred at (x, y) */
function icon(g: CanvasRenderingContext2D, kind: string, x: number, y: number, w: number, col: string) {
  g.save();
  g.strokeStyle = col; g.fillStyle = col; g.lineWidth = Math.max(1, w * 0.1);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const h = w * 0.6;
  if (kind === 'batt') {
    g.strokeRect(x - w * 0.42, y - h * 0.4, w * 0.84, h * 0.8);
    g.fillRect(x - w * 0.3, y - h * 0.58, w * 0.14, h * 0.18); g.fillRect(x + w * 0.16, y - h * 0.58, w * 0.14, h * 0.18);
  } else if (kind === 'oil') {
    g.beginPath(); g.moveTo(x - w * 0.45, y + h * 0.3); g.lineTo(x + w * 0.2, y + h * 0.3); g.lineTo(x + w * 0.45, y - h * 0.2);
    g.lineTo(x - w * 0.1, y - h * 0.05); g.lineTo(x - w * 0.45, y - h * 0.25); g.closePath(); g.stroke();
  } else if (kind === 'beam') {
    g.beginPath(); g.arc(x - w * 0.12, y, h * 0.42, Math.PI / 2, Math.PI * 1.5, true); g.closePath(); g.fill();
    for (const k of [-0.3, 0, 0.3]) { g.beginPath(); g.moveTo(x + w * 0.05, y + k * h); g.lineTo(x + w * 0.45, y + k * h + h * 0.12); g.stroke(); }
  } else if (kind === 'haz') {
    g.beginPath(); g.moveTo(x, y - h * 0.5); g.lineTo(x + w * 0.45, y + h * 0.4); g.lineTo(x - w * 0.45, y + h * 0.4); g.closePath(); g.stroke();
  } else {
    g.font = `800 ${Math.round(kind === 'ABS' ? w * 0.42 : w * 0.6)}px system-ui, sans-serif`;
    if (kind === 'P') { g.beginPath(); g.arc(x, y, h * 0.55, 0, Math.PI * 2); g.stroke(); }
    g.fillText(kind === 'P' ? '!' : kind, x, y + 1);
  }
  g.restore();
}
