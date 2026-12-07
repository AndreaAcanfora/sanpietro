// End-to-end check of a built game: it starts without errors, loads the terrain around the player and draws.
//   node scripts/smoke.mjs <url of the game> [screenshot.png]
// e.g. cd client && npx vite build && npx vite preview --port 4173 &  node scripts/smoke.mjs http://localhost:4173/
// Needs the world data in client/public/world (make world-release, or the release world.tar). Exit 1 on failure.
import { launch } from './browser.mjs';

const [base, out] = process.argv.slice(2);
if (!base) { console.error('usage: node scripts/smoke.mjs <url> [screenshot.png]'); process.exit(2); }
const START = 300_000, TILES = 180_000;     // ms; software WebGL on a CI runner is slow

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
const errors = [], warnings = [];
page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') warnings.push(`console: ${m.text()}${m.location()?.url ? ` [${m.location().url}]` : ''}`); });
const host = new URL(base).host;
page.on('response', (r) => { if (new URL(r.url()).host === host && r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
page.on('requestfailed', (r) => { if (new URL(r.url()).host === host) errors.push(`failed ${r.url()}: ${r.failure()?.errorText}`); });

const checks = [];
const check = (name, ok, extra = '') => { checks.push(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`); return ok; };
const url = new URL(base);
for (const [k, v] of Object.entries({ nointro: '', sync: 'off', shadows: '0' })) url.searchParams.set(k, v);
const t0 = Date.now();
try {
  await page.goto(url.href);
  const started = await page.waitForFunction(() => (window).__game || document.getElementById('status')?.textContent?.startsWith('Errore'),
    null, { timeout: START, polling: 500 }).then(() => page.evaluate(() => !!(window).__game)).catch(() => false);
  const status = await page.evaluate(() => document.getElementById('status')?.textContent ?? '');
  if (check('game started', started, started ? `${((Date.now() - t0) / 1000).toFixed(0)} s` : status || 'timeout')) {
    const loaded = await page.waitForFunction(() => (window).__game.terrain.pending === 0, null, { timeout: TILES, polling: 500 })
      .then(() => true).catch(() => false);
    check('terrain tiles loaded', loaded);
    const s = await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => {
      const { player, terrain, renderer, scene } = (window).__game;
      const p = player.pos;
      res({ x: p?.x, z: p?.z, ground: p ? terrain.heightAt(p.x, p.z) : NaN, triangles: renderer.info.render.triangles, objects: scene.children.length });
    }))));
    check('ground under the player', Number.isFinite(s.ground) && s.ground > -50 && s.ground < 300, `x ${s.x?.toFixed(0)} z ${s.z?.toFixed(0)} y ${s.ground?.toFixed(1)}`);
    check('scene drawn', s.triangles > 1000, `${s.triangles} triangles, ${s.objects} objects`);
  }
  if (out) await page.screenshot({ path: out, timeout: 120_000 }).catch((e) => warnings.push(`screenshot: ${e.message}`));
} catch (e) { errors.push(String(e)); }
check('no errors', errors.length === 0, errors.slice(0, 10).join('; '));
await browser.close();
console.log(checks.join('\n'));
if (warnings.length) console.log(`\n${warnings.length} console errors (not fatal):\n${warnings.slice(0, 10).join('\n')}`);
process.exit(checks.some((c) => c.startsWith('FAIL')) ? 1 : 0);
