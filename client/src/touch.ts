import type { Player } from './player';

/** True on phones and tablets (coarse pointer, touch screen). `?touch` forces it for testing on a desktop. */
export function isTouch(): boolean {
  return new URLSearchParams(location.search).has('touch') || matchMedia('(pointer: coarse)').matches;
}

/** elements a touch may start on without becoming joystick/camera: real controls, panels, and the
 *  mission objective pills that act as the interact button on touch (flamingo pickup, mission 2), every
 *  prompt and every panel that scrolls or holds controls (a claimed touch would kill its click or its scroll) */
export const TOUCH_CONTROL_SELECTOR =
  'button, a, input, textarea, select, label, summary, [role="button"], #nav-hud, #pause, #places, #bigmap, #minimap, ' +
  '#flamingo-hud, #m2-hud, .fly-hud, #chat-panel, .fly-panel, #editor-inventory, #npc-panel, #zm-panel, #zm-shop, #zm-over, ' +
  '#bug-panel, #start, #loading, #emote-menu, #editor, #brush, #race-tools, #race-lobby, #race-results, #race-news, ' +
  '#whats-new, #server-bar, #heli-prompt, #interior-prompt, #exercise-hud, #ios-full, #rotate';

/**
 * Mobile controls in landscape, as in third/first-person mobile games:
 * - left half: floating joystick (appears where the thumb lands), push further to run;
 * - right half: drag to look around;
 * - buttons: jump (up while flying or under water) and down (flying; dive in the sea) by the right thumb,
 *   chat (chat.ts) top left and ⚙ settings top right; everything else that used to crowd the top of the
 *   screen (map, view, FPS, fullscreen, admin time, fly, mic, emotes, editor, day/night, peaceful) lives
 *   in the settings card (#p-touch in the pause card, filled by main.ts through toSettings below).
 */
export function setupTouch(player: Player, canvas: HTMLCanvasElement, toggleMenu: () => void, cycleTime: (() => string) | undefined, toggleView: () => void = () => {}, fps?: { toggle: () => boolean; enabled: boolean }, openSettings: () => void = () => {}) {
  document.body.classList.add('touch');
  const ui = document.createElement('div');
  ui.id = 'touch';
  ui.innerHTML = `
    <div id="stick"><div id="knob"></div></div>
    <button id="t-jump" class="tb big">⤒</button>
    <button id="t-down" class="tb" hidden>⤓</button>
    <button id="t-settings" class="tb" title="Impostazioni" aria-label="Impostazioni">⚙</button>
    <div id="t-toast" hidden></div>`;
  document.body.appendChild(ui);
  // the buttons that live in the settings card now, each with its name beside it (main.ts adds mic, emotes,
  // editor, day/night and peaceful the same way)
  const mk = (id: string, label: string, title = '') => {
    const b = document.createElement('button');
    b.id = id; b.type = 'button'; b.className = 'set-btn'; b.textContent = label; if (title) b.title = title;
    toSettings(b);
    return b;
  };
  mk('t-menu', '🗺 Mappa e luoghi');
  mk('t-fly', '✈ Volo');
  mk('t-view', '👁 Visuale prima/terza persona');
  mk('t-fps', fps?.enabled ? 'FPS Contatore FPS: sì' : 'FPS Contatore FPS: no');
  mk('t-time', '☀ Ora per tutti (admin)').hidden = true;   // shown only to the admin (main.ts)
  mk('t-full', '⛶ Schermo intero');
  const stick = ui.querySelector<HTMLDivElement>('#stick')!, knob = ui.querySelector<HTMLDivElement>('#knob')!;
  const R = 60;   // joystick radius in CSS px
  let moveId: number | null = null, lookId: number | null = null;
  let ox = 0, oy = 0, lx = 0, ly = 0, moveSeen = 0;

  const showStick = (x: number, y: number) => {
    stick.style.left = `${x - R}px`; stick.style.top = `${y - R}px`; stick.classList.add('on');
  };
  // A touch whose end the browser never delivered (a system gesture, a notification, Safari dropping it while
  // another finger holds a pedal) must not keep its slot for ever: that left the joystick dead and every new
  // left-thumb touch became a camera drag, so the scooter went straight on. Reconcile with the touches the
  // browser says are really down before claiming a new one.
  const reconcile = (e: TouchEvent) => {
    const live = new Set(Array.from(e.touches, (t) => t.identifier));
    if (moveId !== null && !live.has(moveId)) {
      moveId = null; player.stick.x = player.stick.y = 0;
      knob.style.transform = ''; stick.classList.remove('on');
    }
    if (lookId !== null && !live.has(lookId)) lookId = null;
  };
  // Touches that start on a real control keep that control: buttons, panels, the map, and the mission
  // objective pills that are themselves the interact button on touch (#flamingo-hud, #m2-hud — plain
  // divs with a click handler, so without this the tap was claimed as camera ground, preventDefault
  // killed the click, and the flamingo could never be picked up on a tablet). Everything else — the
  // canvas and the display-only HUD over it (chat, hints) — is joystick/camera ground, so an overlay
  // can never swallow the steering thumb the way a canvas-only listener allowed.
  const onControl = (e: TouchEvent) => {
    const el = e.target as Element | null;
    return !!el?.closest?.(TOUCH_CONTROL_SELECTOR);
  };
  const onStart = (e: TouchEvent) => {
    reconcile(e);
    if (onControl(e)) return;
    let claimed = false;
    for (const t of Array.from(e.changedTouches)) {
      if (t.clientX < innerWidth * 0.45 && moveId === null) {
        moveId = t.identifier; ox = t.clientX; oy = t.clientY; moveSeen = performance.now(); showStick(ox, oy); claimed = true;
      } else if (lookId === null) {
        lookId = t.identifier; lx = t.clientX; ly = t.clientY; claimed = true;
      }
    }
    if (claimed) e.preventDefault();
  };
  const onMove = (e: TouchEvent) => {
    reconcile(e);
    let claimed = false;
    for (const t of Array.from(e.changedTouches)) {
      // a left-thumb touch that was demoted to camera because a stale joystick touch held the slot takes the
      // joystick over as soon as that slot frees, instead of steering the camera while the vehicle goes straight
      if (t.identifier === lookId && t.clientX < innerWidth * 0.45 &&
          (moveId === null || performance.now() - moveSeen > 400)) {
        moveId = t.identifier; lookId = null; ox = t.clientX; oy = t.clientY; moveSeen = performance.now(); showStick(ox, oy);
      }
      if (t.identifier === moveId) {
        let dx = t.clientX - ox, dy = t.clientY - oy;
        const l = Math.hypot(dx, dy);
        if (l > R) { dx *= R / l; dy *= R / l; }
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        player.stick.x = dx / R; player.stick.y = dy / R; moveSeen = performance.now(); claimed = true;
      } else if (t.identifier === lookId) {
        const k = 0.0055;
        player.yaw -= (t.clientX - lx) * k;
        player.pitch = Math.max(-1.5, Math.min(1.5, player.pitch - (t.clientY - ly) * k));
        lx = t.clientX; ly = t.clientY; claimed = true;
      }
    }
    if (claimed) e.preventDefault();
  };
  const onEnd = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === moveId) {
        moveId = null; player.stick.x = player.stick.y = 0;
        knob.style.transform = ''; stick.classList.remove('on');
      } else if (t.identifier === lookId) lookId = null;
    }
    reconcile(e);
  };
  // on the window, not only the canvas: a thumb that lands on a HUD overlay still steers (onControl above
  // keeps real buttons and panels for themselves), and an end delivered off-canvas still frees the slot
  void canvas;
  addEventListener('touchstart', onStart, { passive: false });
  addEventListener('touchmove', onMove, { passive: false });
  addEventListener('touchend', onEnd);
  addEventListener('touchcancel', onEnd);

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
    document.querySelector<HTMLButtonElement>(id)!.addEventListener('touchend', (e) => { e.preventDefault(); fn(); });
  tap('#t-settings', openSettings);
  const down = ui.querySelector<HTMLButtonElement>('#t-down')!, fly = document.querySelector<HTMLButtonElement>('#t-fly')!;
  const flyLabel = () => { fly.textContent = player.fly ? '✈ Volo: sì' : '✈ Volo: no'; fly.classList.toggle('active', player.fly); };
  tap('#t-fly', () => { player.toggleFly(); flyLabel(); });
  flyLabel();
  // ⤓: down while flying, dive in the sea (Mode.Swim / Dive); the fly row follows toggles from elsewhere too
  setInterval(() => { down.hidden = !(player.fly || player.mode >= 2); flyLabel(); }, 250);
  tap('#t-menu', toggleMenu);
  // the FPS counter on/off (fps.ts): lit while the counter is shown
  const fpsBtn = document.querySelector<HTMLButtonElement>('#t-fps')!;
  fpsBtn.classList.toggle('active', !!fps?.enabled);
  fpsBtn.setAttribute('aria-pressed', String(!!fps?.enabled));
  tap('#t-fps', () => fps?.toggle());
  tap('#t-view', toggleView);
  const toast = ui.querySelector<HTMLDivElement>('#t-toast')!;
  let toastT = 0;
  tap('#t-time', () => {
    if (!cycleTime) return;
    toast.textContent = cycleTime(); toast.hidden = false;
    clearTimeout(toastT); toastT = window.setTimeout(() => { toast.hidden = true; }, 1600);
  });
  const full = document.querySelector<HTMLButtonElement>('#t-full')!;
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

/**
 * Put a phone button into the settings card (#p-touch, in the pause card) instead of on the HUD: the top of
 * the screen keeps only chat and ⚙. The button keeps its id and handlers; `label` names it when the button
 * itself is just an icon.
 */
export function toSettings(b: HTMLButtonElement, label?: string): HTMLButtonElement {
  if (label) b.textContent = label;
  b.classList.remove('tb');
  b.classList.add('set-btn');
  document.getElementById('p-touch')?.appendChild(b);
  return b;
}
