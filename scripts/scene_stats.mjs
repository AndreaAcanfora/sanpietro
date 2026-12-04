// Print the ?stats triangle breakdown of the game at a viewpoint.
//   PW_FROM=~/workspace/lume/package.json node scripts/scene_stats.mjs "x=3316&z=-652&yaw=3"
import { createRequire } from 'module';
const require = createRequire(process.env.PW_FROM ?? import.meta.url);
const { chromium } = require('playwright');
const q = process.argv[2] ?? '';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
const done = new Promise((res) => page.on('console', (m) => { if (m.text().startsWith('STATS')) res(m.text()); }));
await page.goto(`http://127.0.0.1:5181/?nointro&dev&sync=off&shadows=0&stats&${q}`);
console.log(await Promise.race([done, new Promise((r) => setTimeout(() => r('timeout'), 300000))]));
await browser.close();
