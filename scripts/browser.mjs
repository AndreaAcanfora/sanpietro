// Chromium for the scripts: Playwright from client/node_modules (or PW_FROM, a package.json whose node_modules has
// it), the browser matching its version, else CHROMIUM_PATH, else any Chromium already on the machine.
import { createRequire } from 'module';
import { existsSync, readdirSync } from 'fs';

export const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

export function playwright() {
  for (const from of [process.env.PW_FROM, new URL('../client/package.json', import.meta.url).pathname, import.meta.url]) {
    if (!from) continue;
    try { return createRequire(from)('playwright'); } catch { /* next */ }
  }
  console.error('playwright not found: cd client && npm ci && npx playwright install chromium');
  process.exit(2);
}

export async function launch() {
  const { chromium } = playwright();
  try { return await chromium.launch({ args }); } catch (e) {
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
