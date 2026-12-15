// New-version check, against the stale-cache problem: GitHub Pages serves everything with a fixed
// ten-minute cache and no custom headers, so a phone can keep running the previous build long
// after a deploy finished (it happened with the boats: published, but not seen). Every build
// embeds its id (vite.config.ts) and publishes it as version.json; the running game fetches that
// file with no cache at start, every minute and when the tab comes back to the foreground. A
// different id means a newer deploy is live: before entering the game the page reloads itself
// onto it, during play a banner offers the reload instead of throwing the player out mid-race.

import { allEntries, groupUpdates, latestNote, loginNews, markAllSeen, noteKey } from './updates';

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

/** Clean update notes from the network: strings only, trimmed, capped for display. */
export function cleanNotes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((n): n is string => typeof n === 'string').map((n) => n.trim().slice(0, 120)).filter(Boolean).slice(0, 5);
}
/** The notes of a published build at full length: their identity for the seen marker
 *  (updates.ts), where the banner's truncated copy would not match the history. */
export function fullNotes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((n): n is string => typeof n === 'string').map((n) => n.trim()).filter(Boolean).slice(0, 50);
}
/** Banner lines for a new build: only the latest change, the rest waits for the login. */
export function bannerLines(notes: string[]): string[] {
  const latest = latestNote(cleanNotes(notes));
  return ['✨ Nuovo aggiornamento', ...(latest ? [`• ${latest}`] : []), 'Tocca per aggiornare'];
}

/**
 * Which update notes this player has already seen, kept on the device: at login they
 * are shown every note that appeared since, and the online banner marks its one note
 * seen too, so it is not shown again as new at the next login. The old panel's marker
 * (SEEN_NOTES) only says the player is not new here; it cannot say which notes they
 * saw, so it counts as "seen everything so far" instead of flooding them (updates.ts).
 */
const SEEN_MARKER = 'sanpietro-seen-update-notes';
const SEEN_NOTES = 'sanpietro-seen-notes';
function readSeen(): { seen: string[] | null; legacy: boolean } {
  try {
    const raw = localStorage.getItem(SEEN_MARKER);
    if (raw) {
      const list = JSON.parse(raw) as unknown;
      if (Array.isArray(list)) return { seen: list.filter((k): k is string => typeof k === 'string'), legacy: false };
    }
    return { seen: null, legacy: localStorage.getItem(SEEN_NOTES) !== null };
  } catch { return { seen: null, legacy: false }; }
}
function writeSeen(keys: string[]) {
  try { localStorage.setItem(SEEN_MARKER, JSON.stringify(keys)); } catch { /* private mode */ }
}
/** Mark one note seen (the online banner's), leaving the rest for the next login. */
export function markNoteSeen(note: string) {
  const { seen } = readSeen();
  writeSeen([...new Set([noteKey(note), ...(seen ?? [])])].slice(0, 1000));
}

function showBanner(build: string, notes: string[] = []) {
  const latest = latestNote(notes);
  if (latest) markNoteSeen(latest);
  let banner = document.getElementById('new-version') as HTMLButtonElement | null;
  if (!banner) {
    banner = document.createElement('button');
    banner.id = 'new-version'; banner.type = 'button';
    document.body.appendChild(banner);
  }
  // a second deploy while the banner is up replaces it with its own latest change
  banner.replaceChildren();
  for (const line of bannerLines(notes)) { const d = document.createElement('div'); d.textContent = line; banner.appendChild(d); }
  banner.onclick = () => reloadOnto(build);
}

/**
 * At login (the running build is the published one): show every note that appeared
 * since this player last logged in, grouped by day, scrollable, then mark them seen.
 * A first login ever shows only the latest note. Returns how many were shown.
 */
export function showWhatsNew(notes: string[]): number {
  if (document.getElementById('whats-new')) return 0;
  const entries = allEntries(fullNotes(notes).length ? fullNotes(notes) : undefined);
  const { seen, legacy } = readSeen();
  const { show, first } = loginNews(entries, seen, legacy);
  writeSeen(markAllSeen(entries, seen ?? []));
  if (!show.length) return 0;
  const panel = document.createElement('div'); panel.id = 'whats-new';
  const h = document.createElement('strong');
  h.textContent = first ? '✨ Ultimo aggiornamento' : '✨ Novità dall’ultima volta';
  panel.appendChild(h);
  const list = document.createElement('div'); list.className = 'wn-list';
  for (const g of groupUpdates(show)) {
    const day = document.createElement('div'); day.className = 'wn-day'; day.textContent = g.label;
    list.appendChild(day);
    for (const n of g.notes) { const d = document.createElement('div'); d.textContent = `• ${n}`; list.appendChild(d); }
  }
  panel.appendChild(list);
  const ok = document.createElement('button'); ok.type = 'button'; ok.textContent = 'Ok';
  ok.addEventListener('click', () => panel.remove()); panel.appendChild(ok);
  document.body.appendChild(panel);
  return show.length;
}

/**
 * Watch for a newer published build. `inGame` says whether the player has already entered:
 * before that the page reloads itself onto the new build (once per build, never in a loop),
 * after that only the banner is shown, with the latest change alone. On the published
 * build, the first check is the login: every note since the last login, once.
 */
export function watchForNewVersion(inGame: () => boolean) {
  if (!import.meta.env.PROD || BUILD_ID === 'dev') return;
  let checking = false;
  let loginShown = false;
  const check = async () => {
    if (checking || document.hidden) return;
    checking = true;
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' });
      if (!r.ok) return;
      const data = await r.json() as { build?: unknown; notes?: unknown };
      const { build } = data; const notes = fullNotes(data.notes);
      if (!isNewerBuild(BUILD_ID, build)) {
        if (!loginShown) { loginShown = true; showWhatsNew(notes); }
        return;
      }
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
