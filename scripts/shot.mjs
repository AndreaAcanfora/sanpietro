// Usage: node scripts/shot.mjs <url> <out.png> [wait ms]
import { createRequire } from 'module';
// playwright from client/node_modules, or from PW_FROM (a package.json whose node_modules has it)
let chromium;
for (const from of [process.env.PW_FROM, new URL('../client/package.json', import.meta.url).pathname, import.meta.url]) {
  if (!from) continue;
  try { ({ chromium } = createRequire(from)('playwright')); break; } catch { /* next */ }
}
if (!chromium) { console.error('playwright not found: cd client && npm i -D playwright && npx playwright install chromium'); process.exit(2); }
const [url, out, wait = '9000'] = process.argv.slice(2);
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
// the browser matching this Playwright version, else CHROMIUM_PATH, else any Chromium already on the machine
async function launch() {
  try { return await chromium.launch({ args }); } catch (e) {
    const { existsSync, readdirSync } = await import('fs');
    const home = process.env.HOME ?? '';
    const candidates = [process.env.CHROMIUM_PATH, '/opt/pw-browsers/chromium'];
    try {
      for (const d of readdirSync(`${home}/.cache/ms-playwright`).filter((d) => d.startsWith('chromium-')).sort().reverse()) {
        for (const sub of ['chrome-linux', 'chrome-linux64', 'chrome-linux-arm64']) candidates.push(`${home}/.cache/ms-playwright/${d}/${sub}/chrome`);
      }
    } catch { /* no cache */ }
    for (const c of candidates) if (c && existsSync(c)) return chromium.launch({ args, executablePath: c });
    throw e;
  }
}
const browser = await launch();
const page = await browser.newPage({ viewport: { width: Number(process.env.SHOT_W ?? 1280), height: Number(process.env.SHOT_H ?? 720) }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
await page.goto(url);
await page.waitForTimeout(Number(wait));
await page.screenshot({ path: out, timeout: 120000 });
const hud = await page.evaluate(() => document.getElementById('hud')?.textContent);
console.log(hud);
console.log(logs.filter((l) => !l.includes('GPU stall')).slice(0, 15).join('\n'));
await browser.close();
