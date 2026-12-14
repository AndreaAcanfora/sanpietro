// New-version check, against the stale-cache problem: GitHub Pages serves everything with a fixed
// ten-minute cache and no custom headers, so a phone can keep running the previous build long
// after a deploy finished (it happened with the boats: published, but not seen). Every build
// embeds its id (vite.config.ts) and publishes it as version.json; the running game fetches that
// file with no cache at start, every minute and when the tab comes back to the foreground. A
// different id means a newer deploy is live: before entering the game the page reloads itself
// onto it, during play a banner offers the reload instead of throwing the player out mid-race.

/** The id of the build this page is running ('dev' outside a production build). */
export const BUILD_ID: string = import.meta.env.VITE_BUILD_ID ?? 'dev';

/** True when the published build is a different one from the running build. */
export function isNewerBuild(running: string, published: unknown): boolean {
  return typeof published === 'string' && published.length > 0 && running !== 'dev' && published !== running;
}

/** The same address with the cache-busting version parameter set, other parameters kept
 *  (a private-server invite in ?room= must survive the reload). */
export function reloadUrl(href: string, build: string): string {
  const url = new URL(href);
  url.searchParams.set('v', build);
  return url.toString();
}

/** the fingerprint of every published file of the FINGERPRINTED folders, by its path from the site
 * ("world/terrain/12_3.bin"): dist/hashes.json, written at build (scripts/file_hashes.mjs); null until loaded, or in
 * development */
let hashes: Record<string, string> | null = null;
export function setFileHashes(h: Record<string, string> | null) { hashes = h; }

/** the published folders whose files are asked for by fingerprint (scripts/file_hashes.mjs, vite.config.ts, sw.js) */
export const FINGERPRINTED = ['world', 'characters', 'textures', 'boats', 'weapons', 'loading'] as const;
const PUBLISHED = new RegExp(`(?:^|/)((?:${FINGERPRINTED.join('|')})/[^?#]*)`);

/** a published file's path from the site ("world/models/x.glb"), whatever its form (./world/..., an absolute URL) */
export function worldKey(url: string): string | null {
  const m = PUBLISHED.exec(url);
  return m ? m[1] : null;
}

/**
 * A world-data address, made unique to its content. World files keep the same names (models/bar_napoleone_palazzo.glb,
 * hero.json, building chunks) under GitHub Pages' ten-minute cache, so a reload onto a new build could still draw the
 * previous deploy's palazzo. Each one is asked for by its fingerprint (?h=, hashes.json): a file that changed gets a new
 * address, one that did not keeps its own, and the service worker (public/sw.js) serves that from the copy it kept,
 * so after an update a returning player downloads only what changed. The same for the other published folders
 * (FINGERPRINTED: the characters, the textures, the boats...), whose files GitHub Pages would otherwise send again
 * after every deploy. A file missing from the list (or before the list is loaded) is stamped with the build id as it
 * used to be: always its own data, cached for that build only.
 */
export function worldUrl(url: string, build: string = BUILD_ID, table: Record<string, string> | null = hashes): string {
  const key = worldKey(url);
  if (build === 'dev' || !key || /[?&](v|h)=/.test(url)) return url;
  const h = table?.[key];
  return `${url}${url.includes('?') ? '&' : '?'}${h ? `h=${h}` : `v=${build}`}`;
}

/**
 * Before the first world file: the fingerprints of this build (hashes.json, its own for each build), and the service
 * worker that keeps the fingerprinted files between visits. ?nosw takes the worker and its copies away (should it ever
 * serve something wrong, a link with ?nosw repairs a browser).
 */
export async function loadFileHashes(): Promise<void> {
  if (!import.meta.env.PROD || BUILD_ID === 'dev') return;
  const base = import.meta.env.BASE_URL;
  try {
    const r = await fetch(`${base}hashes.json?v=${BUILD_ID}`);
    if (r.ok) {
      const h = await r.json() as unknown;
      if (h && typeof h === 'object') hashes = h as Record<string, string>;
    }
  } catch { /* offline or mid-deploy: the build stamps, as before */ }
  const sw = navigator.serviceWorker;
  if (!sw || !isSecureContext) return;
  if (new URLSearchParams(location.search).has('nosw')) {
    for (const reg of await sw.getRegistrations().catch(() => [])) await reg.unregister();
    for (const k of await caches.keys().catch(() => [] as string[])) if (k.startsWith('sanpietro-files')) await caches.delete(k);
    return;
  }
  try {
    await sw.register(`${base}sw.js`, { scope: base });
    // once the game is up, the worker may forget the files no fingerprint of this build points to
    const keep = hashes ? Object.values(hashes) : null;
    if (keep) setTimeout(() => { void sw.ready.then((reg) => reg.active?.postMessage({ keep })); }, 60_000);
  } catch { /* no worker (private mode, a browser without one): the network as before */ }
}

/** the same address with a retry stamp, so a retry does not get an empty deploy-window body
 *  again from cache (world.ts fetchParsed, gltf.ts model loads) */
export function retryUrl(url: string, attempt: number): string {
  return `${url}${url.includes('?') ? '&' : '?'}retry=${attempt}`;
}

const RELOADED_FOR = 'sanpietro-reloaded-for';

function reloadOnto(build: string) {
  try { sessionStorage.setItem(RELOADED_FOR, build); } catch { /* private mode */ }
  location.replace(reloadUrl(location.href, build));
}

/** Clean update notes from the network: strings only, trimmed, capped. */
export function cleanNotes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((n): n is string => typeof n === 'string').map((n) => n.trim().slice(0, 120)).filter(Boolean).slice(0, 5);
}
/** Banner lines for a new build. */
export function bannerLines(notes: string[]): string[] {
  return ['✨ Nuovo aggiornamento', ...notes.map((n) => `• ${n}`), 'Tocca per aggiornare'];
}
const SEEN_NOTES = 'sanpietro-seen-notes';
function showBanner(build: string, notes: string[] = []) {
  if (document.getElementById('new-version')) return;
  const banner = document.createElement('button');
  banner.id = 'new-version'; banner.type = 'button';
  for (const line of bannerLines(notes)) { const d = document.createElement('div'); d.textContent = line; banner.appendChild(d); }
  banner.addEventListener('click', () => reloadOnto(build));
  document.body.appendChild(banner);
}
/** After reloading onto a build with new notes, show them once. */
export function showWhatsNew(notes: string[]) {
  const clean = cleanNotes(notes); if (!clean.length || document.getElementById('whats-new')) return;
  const key = clean.join('|');
  try { if (localStorage.getItem(SEEN_NOTES) === key) return; localStorage.setItem(SEEN_NOTES, key); } catch { /* private mode */ }
  const panel = document.createElement('div'); panel.id = 'whats-new';
  const h = document.createElement('strong'); h.textContent = '✨ Novità'; panel.appendChild(h);
  for (const n of clean) { const d = document.createElement('div'); d.textContent = `• ${n}`; panel.appendChild(d); }
  const ok = document.createElement('button'); ok.type = 'button'; ok.textContent = 'Ok';
  ok.addEventListener('click', () => panel.remove()); panel.appendChild(ok);
  document.body.appendChild(panel);
  setTimeout(() => panel.remove(), 20000);
}

/**
 * Watch for a newer published build. `inGame` says whether the player has already entered:
 * before that the page reloads itself onto the new build (once per build, never in a loop),
 * after that only the banner is shown.
 */
export function watchForNewVersion(inGame: () => boolean) {
  if (!import.meta.env.PROD || BUILD_ID === 'dev') return;
  let checking = false;
  const check = async () => {
    if (checking || document.hidden) return;
    checking = true;
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' });
      if (!r.ok) return;
      const data = await r.json() as { build?: unknown; notes?: unknown };
      const { build } = data; const notes = cleanNotes(data.notes);
      if (!isNewerBuild(BUILD_ID, build)) { showWhatsNew(notes); return; }
      let alreadyTried = false;
      try { alreadyTried = sessionStorage.getItem(RELOADED_FOR) === build; } catch { /* private mode */ }
      if (!inGame() && !alreadyTried) reloadOnto(build as string);
      else showBanner(build as string, notes);
    } catch { /* offline or mid-deploy: the next check will see it */ }
    finally { checking = false; }
  };
  void check();
  setInterval(() => void check(), 60_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void check(); });
  addEventListener('focus', () => void check());
}
