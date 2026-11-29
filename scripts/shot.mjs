// Usage: node scripts/shot.mjs <url> <out.png> [wait ms]
import { createRequire } from 'module';
const require = createRequire(process.env.PW_FROM ?? import.meta.url);
const { chromium } = require('playwright');
const [url, out, wait = '9000'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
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
