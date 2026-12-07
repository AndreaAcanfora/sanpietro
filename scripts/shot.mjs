// Usage: node scripts/shot.mjs <url> <out.png> [wait ms]
import { launch } from './browser.mjs';
const [url, out, wait = '9000'] = process.argv.slice(2);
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
