// The game's own cache of published files (src/version.ts). A world file (or a character, a texture, a boat...) asked
// for by its content fingerprint (?h=, the first 12 hex digits of its SHA-256: scripts/file_hashes.mjs) never changes
// under that address, so it is kept
// here and served from here on later visits and after updates, whatever GitHub Pages' ten-minute cache says: a new
// deploy changes the address only of the files that changed, and a returning player downloads those alone.
// Each file is checked against its fingerprint before it is kept: during a deploy Pages can answer an empty body or the
// previous file for a few seconds, and that must not be kept for good. Everything else (the page, the code, any other
// address) is left to the network as before. The page sends the fingerprints the running build uses ({ keep }) and
// the copies no fingerprint points to any more are deleted.
const CACHE = 'sanpietro-files-1';
/** the published folders the game asks for by fingerprint (src/version.ts FINGERPRINTED) */
const FOLDERS = /\/(world|characters|textures|boats|weapons|loading)\//;

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });

/** the fingerprint a request asks for, or null when it is not one of the kept files */
function wanted(request) {
  if (request.method !== 'GET') return null;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return null;
  const h = url.searchParams.get('h');
  return h && /^[0-9a-f]{12}$/.test(h) && FOLDERS.test(url.pathname) ? h : null;
}

/** the address a kept file is stored under: its path and fingerprint only (no retry stamp) */
function keyOf(request, h) {
  const url = new URL(request.url);
  return `${url.origin}${url.pathname}?h=${h}`;
}

async function fingerprint(buf) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  let s = '';
  for (let i = 0; i < 6; i++) s += d[i].toString(16).padStart(2, '0');
  return s;
}

/** a copy of a downloaded file, kept only if it is the file the fingerprint names */
async function keep(cache, key, res, h) {
  const buf = await res.arrayBuffer();
  if (buf.byteLength === 0 || (await fingerprint(buf)) !== h) return;
  const headers = new Headers();
  const type = res.headers.get('content-type');
  if (type) headers.set('content-type', type);
  await cache.put(key, new Response(buf, { status: 200, headers }));
}

/** the kept copy, or the network's answer at once (the page does not wait for the check: it is kept meanwhile) */
async function serve(request, h, later) {
  const cache = await caches.open(CACHE);
  const key = keyOf(request, h);
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.status === 200) later(keep(cache, key, res.clone(), h).catch(() => undefined));
  return res;
}

self.addEventListener('fetch', (e) => {
  const h = wanted(e.request);
  if (h) e.respondWith(serve(e.request, h, (p) => e.waitUntil(p)).catch(() => fetch(e.request)));
});

/** the page's fingerprints: the copies of any other are files of an older build */
async function prune(keep) {
  const set = new Set(keep);
  const cache = await caches.open(CACHE);
  for (const req of await cache.keys()) {
    const h = new URL(req.url).searchParams.get('h');
    if (!h || !set.has(h)) await cache.delete(req);
  }
}

self.addEventListener('message', (e) => {
  const keep = e.data && e.data.keep;
  if (Array.isArray(keep) && keep.length) e.waitUntil(prune(keep));
});
