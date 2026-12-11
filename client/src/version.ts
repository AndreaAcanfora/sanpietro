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

const RELOADED_FOR = 'sanpietro-reloaded-for';

function reloadOnto(build: string) {
  try { sessionStorage.setItem(RELOADED_FOR, build); } catch { /* private mode */ }
  location.replace(reloadUrl(location.href, build));
}

function showBanner(build: string) {
  if (document.getElementById('new-version')) return;
  const banner = document.createElement('button');
  banner.id = 'new-version';
  banner.type = 'button';
  banner.textContent = '✨ Nuova versione disponibile — tocca per aggiornare';
  banner.addEventListener('click', () => reloadOnto(build));
  document.body.appendChild(banner);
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
      const { build } = await r.json() as { build?: unknown };
      if (!isNewerBuild(BUILD_ID, build)) return;
      let alreadyTried = false;
      try { alreadyTried = sessionStorage.getItem(RELOADED_FOR) === build; } catch { /* private mode */ }
      if (!inGame() && !alreadyTried) reloadOnto(build as string);
      else showBanner(build as string);
    } catch { /* offline or mid-deploy: the next check will see it */ }
    finally { checking = false; }
  };
  void check();
  setInterval(() => void check(), 60_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void check(); });
  addEventListener('focus', () => void check());
}
