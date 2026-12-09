import type { Player } from './player';

/** True on phones and tablets (coarse pointer, touch screen). `?touch` forces it for testing on a desktop. */
export function isTouch(): boolean {
  return new URLSearchParams(location.search).has('touch') || matchMedia('(pointer: coarse)').matches;
}

/**
 * Mobile controls in landscape, as in third/first-person mobile games:
 * - left half: floating joystick (appears where the thumb lands), push further to run;
 * - right half: drag to look around;
 * - buttons: jump (up while flying or under water), down (flying; dive in the sea), fly, map and places, fullscreen.
 */
export function setupTouch(player: Player, canvas: HTMLCanvasElement, toggleMenu: () => void, cycleTime: (() => string) | undefined, toggleView: () => void = () => {}, fps?: { toggle: () => boolean; enabled: boolean }) {
  document.body.classList.add('touch');
  const ui = document.createElement('div');
  ui.id = 'touch';
  ui.innerHTML = `
    <div id="stick"><div id="knob"></div></div>
    <button id="t-jump" class="tb big">⤒</button>
    <button id="t-down" class="tb" hidden>⤓</button>
    <button id="t-fly" class="tb">✈</button>
    <button id="t-menu" class="tb" title="Mappa e luoghi">🗺</button>
    <button id="t-time" class="tb" title="Ora per tutti (admin)">☀</button>
    <button id="t-view" class="tb">👁</button>
    <button id="t-fps" class="tb" title="Contatore FPS" aria-pressed="false">FPS</button>
    <button id="t-full" class="tb">⛶</button>
    <div id="t-toast" hidden></div>`;
  document.body.appendChild(ui);
  // top-right buttons in one row that closes up when some are hidden (☀ only for the admin, ⛶ not in the app)
  const top = document.createElement('div');
  top.id = 't-top';
  for (const id of ['#t-fps', '#t-view', '#t-time', '#t-full', '#t-menu']) { const b = ui.querySelector(id); if (b) top.appendChild(b); }
  ui.appendChild(top);
  const stick = ui.querySelector<HTMLDivElement>('#stick')!, knob = ui.querySelector<HTMLDivElement>('#knob')!;
  const R = 60;   // joystick radius in CSS px
  let moveId: number | null = null, lookId: number | null = null;
  let ox = 0, oy = 0, lx = 0, ly = 0;

  const showStick = (x: number, y: number) => {
    stick.style.left = `${x - R}px`; stick.style.top = `${y - R}px`; stick.classList.add('on');
  };
  const onStart = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.clientX < innerWidth * 0.45 && moveId === null) {
        moveId = t.identifier; ox = t.clientX; oy = t.clientY; showStick(ox, oy);
      } else if (lookId === null) {
        lookId = t.identifier; lx = t.clientX; ly = t.clientY;
      }
    }
    e.preventDefault();
  };
  const onMove = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === moveId) {
        let dx = t.clientX - ox, dy = t.clientY - oy;
        const l = Math.hypot(dx, dy);
        if (l > R) { dx *= R / l; dy *= R / l; }
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        player.stick.x = dx / R; player.stick.y = dy / R;
      } else if (t.identifier === lookId) {
        const k = 0.0055;
        player.yaw -= (t.clientX - lx) * k;
        player.pitch = Math.max(-1.5, Math.min(1.5, player.pitch - (t.clientY - ly) * k));
        lx = t.clientX; ly = t.clientY;
      }
    }
    e.preventDefault();
  };
  const onEnd = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === moveId) {
        moveId = null; player.stick.x = player.stick.y = 0;
        knob.style.transform = ''; stick.classList.remove('on');
      } else if (t.identifier === lookId) lookId = null;
    }
  };
  for (const el of [canvas]) {
    el.addEventListener('touchstart', onStart, { passive: false });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
  }

  // hold-type buttons map to the same keys as the keyboard
  const hold = (id: string, code: string) => {
    const b = ui.querySelector<HTMLButtonElement>(id)!;
    b.addEventListener('touchstart', (e) => { e.preventDefault(); player.press(code, true); b.classList.add('down'); }, { passive: false });
    const up = () => { player.press(code, false); b.classList.remove('down'); };
    b.addEventListener('touchend', up); b.addEventListener('touchcancel', up);
  };
  hold('#t-jump', 'Space');
  hold('#t-down', 'KeyC');
  const tap = (id: string, fn: () => void) =>
    ui.querySelector<HTMLButtonElement>(id)!.addEventListener('touchend', (e) => { e.preventDefault(); fn(); });
  const down = ui.querySelector<HTMLButtonElement>('#t-down')!, fly = ui.querySelector<HTMLButtonElement>('#t-fly')!;
  tap('#t-fly', () => { player.toggleFly(); fly.classList.toggle('active', player.fly); });
  // ⤓: down while flying, dive in the sea (Mode.Swim / Dive)
  setInterval(() => { down.hidden = !(player.fly || player.mode >= 2); }, 250);
  tap('#t-menu', toggleMenu);
  // the FPS counter on/off (fps.ts): lit while the counter is shown
  const fpsBtn = ui.querySelector<HTMLButtonElement>('#t-fps')!;
  fpsBtn.classList.toggle('active', !!fps?.enabled);
  fpsBtn.setAttribute('aria-pressed', String(!!fps?.enabled));
  tap('#t-fps', () => fps?.toggle());
  tap('#t-view', toggleView);
  const toast = ui.querySelector<HTMLDivElement>('#t-toast')!;
  let toastT = 0;
  const tb = ui.querySelector<HTMLButtonElement>('#t-time')!;
  tb.hidden = true;                               // shown only to the admin (main.ts)
  tap('#t-time', () => {
    if (!cycleTime) return;
    toast.textContent = cycleTime(); toast.hidden = false;
    clearTimeout(toastT); toastT = window.setTimeout(() => { toast.hidden = true; }, 1600);
  });
  const full = ui.querySelector<HTMLButtonElement>('#t-full')!;
  if (standalone()) full.hidden = true;          // already an installed app, full screen
  tap('#t-full', () => {
    if (isIOS()) { document.getElementById('ios-full')!.hidden = false; return; }
    enterLandscape();
  });
  document.querySelector('#ios-full button')?.addEventListener('click', () => { document.getElementById('ios-full')!.hidden = true; });
}

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Fullscreen and landscape lock where the browser allows it (Android Chrome; iPhone Safari ignores both). */
export function enterLandscape() {
  if (isIOS()) return;
  const d = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  const p = d.requestFullscreen ? d.requestFullscreen({ navigationUI: 'hide' }) : (d.webkitRequestFullscreen?.(), Promise.resolve());
  Promise.resolve(p).then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
    .catch(() => { /* not supported */ });
}
