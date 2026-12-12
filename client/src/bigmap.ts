import { drawPlayerMarker, playerArrow, playerColor, playerLabel, visibleMapPlayers, type MapPlayer, type OrthoTiles } from './minimap';
import { drawPoi, POIS, type Poi } from './poi';

const MIN_K = 0.04, MAX_K = 4;   // pixels per metre: the whole island … a few metres
const START_K = 1;               // opening zoom: about a kilometre and a half across
const TILES_FROM = 0.6;          // from this zoom the 250 m tiles, below it the far image only

/**
 * The big map (M, a click on the minimap, 🗺 on phones): the orthophoto north up, the player's arrow, the points of
 * interest with their icons and names, a scale. Zoom with the wheel, a pinch, a double click or + and −; drag to move;
 * ⌖ comes back to the player; a point in the legend goes to it. The places list (teleport) sits beside it.
 */
export class BigMap {
  readonly el: HTMLElement;
  /** the side panel (the places list goes here) */
  readonly panel: HTMLElement;
  /** ✕, Esc */
  onClose?: () => void;
  /** a tap/click on the map (not a drag): set the navigator destination there */
  onPick?: (x: number, z: number) => void;
  private route: { points: { x: number; z: number }[]; dest: { x: number; z: number } | null } | null = null;
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cx = 0; private cz = 0; private k = START_K;
  private me = { x: 0, z: 0, heading: 0 };
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch?: { d: number; k: number };
  private shownK = 0;

  constructor(private tiles: OrthoTiles) {
    this.el = document.createElement('div');
    this.el.id = 'bigmap';
    this.el.hidden = true;
    this.el.innerHTML = `<div class="area"><canvas></canvas>
      <button type="button" class="close" title="Chiudi (M, Esc)">✕</button>
      <div class="zoom"><button type="button" data-z="in" title="Avvicina">+</button><button type="button" data-z="out" title="Allontana">−</button><button type="button" data-z="me" title="Torna su di te">⌖</button></div>
      <div class="legend">${POIS.map((_, i) => `<button type="button" data-poi="${i}"><canvas width="44" height="44"></canvas><span><b></b><small></small></span></button>`).join('')}</div>
      <div class="scale"><i></i><span></span></div>
      <div class="nav-hint">🧭 Tocca un punto per impostare la destinazione · trascina per spostare la mappa</div></div><div class="side"><p class="attr"></p></div>`;
    document.body.appendChild(this.el);
    this.panel = this.el.querySelector('.side')!;
    this.cv = this.el.querySelector('.area > canvas')!;
    this.ctx = this.cv.getContext('2d')!;
    // the legend: icon, name, where it is
    this.el.querySelectorAll<HTMLButtonElement>('.legend button').forEach((b) => {
      const p = POIS[Number(b.dataset.poi)];
      b.querySelector('b')!.textContent = p.name;
      b.querySelector('small')!.textContent = p.note;
      b.title = `${p.name} (${p.note})`;
      const c = b.querySelector('canvas')!.getContext('2d')!;
      drawPoi(c, p.icon, 22, 22, 18);
      b.addEventListener('click', () => this.goTo(p));
    });
    // the imagery's sources, as their licences ask (the far image has Sentinel-2 around the orthophoto)
    this.el.querySelector('.attr')!.textContent = tiles.world.attribution.filter((a) => /ortho|sentinel/i.test(a)).join(' · ') + ' · Strade del navigatore: © OpenStreetMap contributors (ODbL)';
    this.el.querySelector('.close')!.addEventListener('click', () => this.onClose?.());
    this.el.querySelectorAll<HTMLButtonElement>('.zoom button').forEach((b) => b.addEventListener('click', () => {
      const z = b.dataset.z;
      if (z === 'me') { this.cx = this.me.x; this.cz = this.me.z; }
      else this.zoomAt(z === 'in' ? 2 : 0.5);
    }));
    // wheel and double click zoom where the pointer is; drag moves; two fingers pinch
    this.cv.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomAt(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
    this.cv.addEventListener('dblclick', (e) => this.zoomAt(2, e.offsetX, e.offsetY));
    let downAt: { x: number; y: number; t: number } | null = null;
    let pickT = 0;
    this.cv.addEventListener('pointerdown', (e) => {
      this.cv.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (this.pointers.size === 1) downAt = { x: e.offsetX, y: e.offsetY, t: performance.now() };
      if (this.pointers.size === 2) { this.pinch = { d: this.spread(), k: this.k }; downAt = null; }
    });
    this.cv.addEventListener('dblclick', () => clearTimeout(pickT));
    this.cv.addEventListener('pointermove', (e) => {
      const last = this.pointers.get(e.pointerId);
      if (!last) return;
      const now = { x: e.offsetX, y: e.offsetY };
      if (this.pointers.size === 1) { this.cx -= (now.x - last.x) / this.k; this.cz -= (now.y - last.y) / this.k; }
      this.pointers.set(e.pointerId, now);
      if (this.pinch && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.zoomAt(this.pinch.k * this.spread() / this.pinch.d / this.k, (a.x + b.x) / 2, (a.y + b.y) / 2);
      }
    });
    const up = (e: PointerEvent) => {
      const wasTap = downAt && this.pointers.size === 1
        && Math.hypot(e.offsetX - downAt.x, e.offsetY - downAt.y) < 7
        && performance.now() - downAt.t < 600;
      downAt = null;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = undefined;
      if (wasTap && e.type === 'pointerup') {
        // a tap sets the destination; wait a beat so a double click still just zooms
        const wx = this.cx + (e.offsetX - this.cv.clientWidth / 2) / this.k;
        const wz = this.cz + (e.offsetY - this.cv.clientHeight / 2) / this.k;
        clearTimeout(pickT);
        pickT = window.setTimeout(() => this.onPick?.(wx, wz), 280);
      }
    };
    this.cv.addEventListener('pointerup', up);
    this.cv.addEventListener('pointercancel', up);
    addEventListener('keydown', (e) => { if (this.isOpen && e.code === 'Escape') this.onClose?.(); });
  }

  get isOpen() { return !this.el.hidden; }
  /** open on the player */
  open(x: number, z: number, heading: number) {
    this.me = { x, z, heading };
    this.cx = x; this.cz = z; this.k = START_K;
    this.el.hidden = false;
  }
  close() { this.el.hidden = true; this.pointers.clear(); this.pinch = undefined; }
  /** the navigator's route and destination, drawn over the orthophoto */
  setRoute(points: { x: number; z: number }[] | null, dest: { x: number; z: number } | null) {
    this.route = points || dest ? { points: points ?? [], dest } : null;
  }

  /** every frame while open: the player moves on, tiles arrive */
  update(x: number, z: number, heading: number, players: readonly MapPlayer[] = []) {
    if (!this.isOpen) return;
    this.me = { x, z, heading };
    this.draw(players);
  }

  private spread() { const [a, b] = [...this.pointers.values()]; return Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)); }
  /** zoom by f keeping the point under (px, py) (the centre by default) where it is */
  private zoomAt(f: number, px?: number, py?: number) {
    const W = this.cv.clientWidth, H = this.cv.clientHeight;
    Object.assign(this, zoomAround({ cx: this.cx, cz: this.cz, k: this.k }, f, px ?? W / 2, py ?? H / 2, W, H));
  }
  private goTo(p: Poi) { this.cx = p.x; this.cz = p.z; this.k = Math.max(this.k, 2); }

  private draw(players: readonly MapPlayer[] = []) {
    const dpr = Math.min(devicePixelRatio, 2);
    const W = this.cv.clientWidth, H = this.cv.clientHeight;
    if (!W || !H) return;
    if (this.cv.width !== Math.round(W * dpr) || this.cv.height !== Math.round(H * dpr)) {
      this.cv.width = Math.round(W * dpr); this.cv.height = Math.round(H * dpr);
    }
    const T = this.tiles.world.tile, k = this.k;
    const x0 = this.cx - W / 2 / k, x1 = this.cx + W / 2 / k, z0 = this.cz - H / 2 / k, z1 = this.cz + H / 2 / k;
    const sx = (x: number) => W / 2 + (x - this.cx) * k, sy = (z: number) => H / 2 + (z - this.cz) * k;
    const c = this.ctx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#1b3552'; c.fillRect(0, 0, W, H);
    const far = this.tiles.far(), fb = this.tiles.farBox;
    if (far) c.drawImage(far, sx(fb.x0), sy(fb.z0), (fb.x1 - fb.x0) * k, (fb.z1 - fb.z0) * k);
    if (k >= TILES_FROM) {
      for (let ix = Math.floor(x0 / T); ix <= Math.floor(x1 / T); ix++) {
        for (let iy = Math.floor(-z1 / T); iy <= Math.floor(-z0 / T); iy++) {
          const im = this.tiles.tile(ix, iy);
          if (im) c.drawImage(im, sx(ix * T), sy(-(iy + 1) * T), T * k + 0.5, T * k + 0.5);
        }
      }
    }
    // the navigator route: a blue line with a white casing, and the destination pin
    if (this.route && this.route.points.length > 1) {
      for (const [w, col] of [[7, 'rgba(255,255,255,.9)'], [4.5, '#1a7bff']] as const) {
        c.beginPath();
        this.route.points.forEach((p, i) => { const px = sx(p.x), py = sy(p.z); if (i) c.lineTo(px, py); else c.moveTo(px, py); });
        c.lineWidth = w; c.strokeStyle = col; c.lineJoin = 'round'; c.lineCap = 'round'; c.stroke();
      }
    }
    if (this.route?.dest) {
      const px = sx(this.route.dest.x), py = sy(this.route.dest.z);
      c.beginPath(); c.arc(px, py - 14, 9, 0, Math.PI * 2);
      c.fillStyle = '#ff4b3e'; c.fill(); c.lineWidth = 2; c.strokeStyle = '#fff'; c.stroke();
      c.beginPath(); c.moveTo(px - 6, py - 8); c.lineTo(px + 6, py - 8); c.lineTo(px, py + 2); c.closePath();
      c.fillStyle = '#ff4b3e'; c.fill();
      c.beginPath(); c.arc(px, py - 14, 3.5, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill();
    }
    // the points of interest, named: the name to the right of the icon, or left, below, above if that one would
    // cover another; zoomed out, a name with no room is left out
    const r = k < 0.2 ? 9 : 13;
    c.font = '600 13px system-ui'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    type Box = [number, number, number, number];
    // the buttons over the map count as taken, and a name stays inside the map
    const area = this.cv.getBoundingClientRect();
    const taken: Box[] = [...this.el.querySelectorAll('.area > :not(canvas)')].map((e) => {
      const b = e.getBoundingClientRect();
      return [b.left - area.left, b.top - area.top, b.right - area.left, b.bottom - area.top];
    });
    const hits = (b: Box) => b[0] < 2 || b[2] > W - 2 || b[1] < 2 || b[3] > H - 2
      || taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
    const spots = POIS.map((p) => ({ p, px: sx(p.x), py: sy(p.z) })).filter(({ px, py }) => px > -300 && py > -40 && px < W + 40 && py < H + 40);
    for (const { p, px, py } of spots) { drawPoi(c, p.icon, px, py, r); taken.push([px - r, py - r, px + r, py + r]); }
    for (const { p, px, py } of spots) {
      const w = c.measureText(p.name).width;
      const at = [[px + r + 5, py], [px - r - 5 - w, py], [px - w / 2, py + r + 11], [px - w / 2, py - r - 11]]
        .find(([x, y]) => !hits([x - 2, y - 9, x + w + 2, y + 9]));
      if (!at) continue;
      taken.push([at[0] - 2, at[1] - 9, at[0] + w + 2, at[1] + 9]);
      c.lineWidth = 3.5; c.strokeStyle = 'rgba(0,0,0,.75)'; c.strokeText(p.name, at[0], at[1]);
      c.fillStyle = '#fff'; c.fillText(p.name, at[0], at[1]);
    }
    // every other player in view, in real time, farther ones first so the near markers stay on top; a small
    // arrow in their colour at the disc's edge shows where they face without hiding the initials
    const pr = k < 0.2 ? 10 : 12;
    const others = visibleMapPlayers(players)
      .map((p) => ({ p, px: sx(p.x!), py: sy(p.z!), d: Math.hypot(p.x! - this.me.x, p.z! - this.me.z) }))
      .filter(({ px, py }) => px > -40 && py > -40 && px < W + 40 && py < H + 40)
      .sort((a, b) => a.d - b.d);
    for (const { p, px, py } of [...others].reverse()) {
      drawPlayerMarker(c, p, px, py, pr);
      if (Number.isFinite(p.h)) {
        c.save(); c.translate(px, py); c.rotate(-p.h!); c.translate(0, -pr + 1);
        playerArrow(c, 0.5, playerColor(p.id));
        c.restore();
      }
      taken.push([px - pr - 3, py - pr - 3, px + pr + 3, py + pr + 3]);
    }
    // every player's name, written next to their marker at any zoom: a dark pill with a border in their colour,
    // stacked clear of the other names instead of being left out when the map is crowded
    c.font = '600 12px system-ui'; c.textAlign = 'start'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    const labels = others.map(({ p, px, py }) => {
      const name = playerLabel(p.name);
      return { p, name, px, py, r: pr, w: c.measureText(name).width + 12 };
    });
    const boxes = placePlayerLabels(labels, W, H, taken);
    labels.forEach(({ p, name }, i) => {
      const [x, y, x1, y1] = boxes[i];
      c.beginPath(); c.roundRect(x, y, x1 - x, y1 - y, 9);
      c.fillStyle = 'rgba(8,18,28,.86)'; c.fill();
      c.lineWidth = 1.5; c.strokeStyle = playerColor(p.id); c.stroke();
      c.fillStyle = '#fff'; c.fillText(name, x + 6, (y + y1) / 2 + 0.5);
    });
    // the player: a ring and the arrow, in the game's amber (white arrows read as the mouse pointer)
    c.save();
    c.translate(sx(this.me.x), sy(this.me.z));
    c.beginPath(); c.arc(0, 0, 17, 0, Math.PI * 2);
    c.fillStyle = 'rgba(240,194,122,.25)'; c.fill();
    c.lineWidth = 2; c.strokeStyle = '#f0c27a'; c.stroke();
    c.rotate(-this.me.heading);
    playerArrow(c, 1.15, '#f0c27a');
    c.restore();
    // north and the scale
    c.fillStyle = 'rgba(10,20,30,.7)'; c.beginPath(); c.arc(W - 28, 28, 16, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = '700 13px system-ui'; c.fillText('N', W - 28, 29);
    c.beginPath(); c.moveTo(W - 28, 6); c.lineTo(W - 32, 13); c.lineTo(W - 24, 13); c.closePath(); c.fill();
    c.textAlign = 'start';
    if (this.shownK !== k) { this.shownK = k; this.scale(); }
  }
  private scale() {
    const steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
    const m = steps.find((s) => s * this.k >= 70) ?? 5000;
    (this.el.querySelector('.scale i') as HTMLElement).style.width = `${m * this.k}px`;
    this.el.querySelector('.scale span')!.textContent = m >= 1000 ? `${m / 1000} km` : `${m} m`;
  }
}

/** a box on the map, [left, top, right, bottom] in pixels */
export type MapBox = [number, number, number, number];

/**
 * Where each player's name pill goes on the big map: beside the marker (right, then left, then centred), stacked
 * a row at a time above or below when that place is taken, so a crowded map moves names instead of dropping
 * them. `spots` are the markers in priority order (nearest first) with each pill's width; `occupied` is what is
 * already drawn (buttons, points of interest, the markers themselves). One box per spot, inside the map; only
 * when the whole map is full does a pill fall back to beside its marker, overlapping whatever is there.
 */
export function placePlayerLabels(
  spots: readonly { px: number; py: number; r: number; w: number }[],
  W: number, H: number, occupied: readonly MapBox[] = [],
): MapBox[] {
  const h = 18;
  const taken: MapBox[] = [...occupied];
  const clamp = (v: number, hi: number) => Math.min(Math.max(v, 2), Math.max(2, hi));
  return spots.map(({ px, py, r, w }) => {
    const xs = [px + r + 5, px - r - 5 - w, px - w / 2];
    let placed: MapBox | undefined;
    for (let step = 0; step <= Math.ceil(H / h) + 1 && !placed; step++) {
      for (const dy of step === 0 ? [0] : [-step * h, step * h]) {
        for (const x of xs) {
          const bx = clamp(x, W - w - 2), by = clamp(py + dy - h / 2, H - h - 2);
          const box: MapBox = [bx, by, bx + w, by + h];
          if (!taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) { placed = box; break; }
        }
        if (placed) break;
      }
    }
    placed ??= (() => { const bx = clamp(xs[0], W - w - 2), by = clamp(py - h / 2, H - h - 2); return [bx, by, bx + w, by + h] as MapBox; })();
    taken.push(placed);
    return placed;
  });
}

/** a view (centre cx, cz in metres, k pixels a metre, W × H pixels) zoomed by f around the pixel (px, py), which keeps
 * showing the same place; the zoom stays between the whole island and a few metres */
export function zoomAround(v: { cx: number; cz: number; k: number }, f: number, px: number, py: number, W: number, H: number) {
  const wx = v.cx + (px - W / 2) / v.k, wz = v.cz + (py - H / 2) / v.k;
  const k = Math.min(MAX_K, Math.max(MIN_K, v.k * f));
  return { cx: wx - (px - W / 2) / k, cz: wz - (py - H / 2) / k, k };
}
