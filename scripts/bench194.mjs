// Issue #194 benchmark: the COMPLETE game at the same viewpoints on the default WebGL
// renderer, on WebGPURenderer (?webgpu) and on its WebGL2 backend (?webgpu=gl).
//   xvfb-run -a node scripts/bench194.mjs [baseUrl] [shotsDir]
// Env: BENCH_BACKENDS=webgl,webgpu,gl  BENCH_VIEWS=lungomare,porto  BENCH_QUALITY=high
//      BENCH_TIME=11 (or 23 for night)  BENCH_SETTLE_MS=15000
// Fixed viewport/hour, sync off, no intro. On a GPU-less machine (SwiftShader) frame ms
// measures software rendering on every side: draw calls/triangles/memory are the comparable
// numbers there, ms are a floor, not a verdict on real GPUs.
import { mkdirSync, existsSync, readdirSync } from 'fs';
import { playwright } from './browser.mjs';

const BASE = process.argv[2] ?? 'http://127.0.0.1:5173';
const SHOTS = process.argv[3];
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

export const VIEWPOINTS = [
  { name: 'lungomare', x: 3430, z: -690, yaw: 1.9, pitch: -0.12, above: 14 },
  { name: 'piazza-pegli', x: 3242, z: -342, yaw: 0.6, pitch: -0.1, above: 12 },
  { name: 'porto', x: 3480, z: -900, yaw: 2.4, pitch: -0.08, above: 16 },
  { name: 'saline', x: 3650, z: -1450, yaw: 2.6, pitch: -0.18, above: 25 },
  { name: 'centro-alto', x: 3300, z: -600, yaw: 0.8, pitch: -0.55, above: 70 },
];
const BACKENDS = {
  webgl: { flag: '', headed: false },
  webgpu: { flag: 'webgpu&', headed: true },
  gl: { flag: 'webgpu=gl&', headed: true },
};
const QUALITY = process.env.BENCH_QUALITY ?? 'high';
const TIME = process.env.BENCH_TIME ?? '11';
const SETTLE = Number(process.env.BENCH_SETTLE_MS ?? 15000);

async function launch(headless, webgpu = false) {
  const { chromium } = playwright();
  // --use-angle=swiftshader makes the WebGPU canvas present white even headed; the game needs it
  const args = webgpu ? ['--ignore-gpu-blocklist', '--enable-unsafe-webgpu']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  // SwiftShader presentation, measured: WebGPU is a white canvas headless and WebGL is a white
  // canvas headed under Xvfb (both even for a stock cube), so WebGL runs headless, WebGPU
  // headed under xvfb-run; without a display its metrics still collect
  try { return await chromium.launch({ args, headless }); } catch { /* fall through to a local chromium */ }
  const home = process.env.HOME ?? '';
  const candidates = [process.env.CHROMIUM_PATH, '/opt/pw-browsers/chromium'];
  try {
    for (const d of readdirSync(`${home}/.cache/ms-playwright`).filter((d) => d.startsWith('chromium-')).sort().reverse()) {
      for (const sub of ['chrome-linux', 'chrome-linux64', 'chrome-linux-arm64']) {
        candidates.push(`${home}/.cache/ms-playwright/${d}/${sub}/chrome`);
      }
    }
  } catch { /* no cache */ }
  for (const c of candidates) if (c && existsSync(c)) return chromium.launch({ args, headless, executablePath: c });
  throw new Error('no chromium found (cd client && npx playwright install chromium)');
}

const qs = (v) => `x=${v.x}&z=${v.z}&yaw=${v.yaw}&pitch=${v.pitch}&above=${v.above}&fly`;

async function measure(browser, v, name) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const t0 = Date.now();
  await page.goto(`${BASE}/?${BACKENDS[name].flag}sync=off&nointro&dev&time=${TIME}&speed=0&quality=${QUALITY}&${qs(v)}`);
  await page.waitForFunction(() => window.__game?.renderer, null, { timeout: 180000 });
  await page.getByRole('button', { name: 'Ok' }).click({ timeout: 3000 }).catch(() => {});
  // streaming (#308) in SwiftShader takes minutes: settle a fixed time, record progress
  await page.waitForTimeout(SETTLE);
  const loadMs = Date.now() - t0;
  const m = await page.evaluate(async () => {
    const g = window.__game, info = g.renderer.info;
    const streamed = document.body.textContent.match(/Carico il resto[^%]*?(\d+)%/)?.[1] ?? '100';
    // frame time from the renderer's own frame counter over wall time: rAF does not
    // fire reliably in headless SwiftShader, and the HUD figure is absent on some tiers
    const frameOf = () => info.render.frame ?? info.render.calls;
    const f0 = frameOf(), t0 = performance.now();
    await new Promise((r) => setTimeout(r, 5000));
    const frames = Math.max(0, frameOf() - f0);
    const med = frames ? (performance.now() - t0) / frames : 0;
    const p95 = med;
    // info shapes differ: WebGLRenderer info.render.calls, WebGPURenderer info.render.drawCalls
    const r = info.render, mem = info.memory;
    return {
      backend: g.backend, streamed, medianMs: med, p95Ms: p95, frames,
      drawCalls: r.drawCalls ?? r.calls, triangles: r.triangles,
      geometries: mem.geometries, textures: mem.textures,
      programs: Array.isArray(info.programs) ? info.programs.length : mem.programs,
      gpuMB: mem.total ? Math.round(mem.total / 1048576) : undefined,
    };
  });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/bench194-${v.name}-${name}-${TIME}h.png`, timeout: 120000 }).catch(() => {});
  await page.close();
  return { loadMs, errors: [...new Set(errors)].slice(0, 5), ...m };
}

const wanted = (process.env.BENCH_BACKENDS ?? 'webgl,webgpu').split(',');
const views = VIEWPOINTS.filter((v) => !process.env.BENCH_VIEWS || process.env.BENCH_VIEWS.split(',').includes(v.name));
const browsers = {};
for (const name of wanted) browsers[name] = await launch(!BACKENDS[name].headed || !process.env.DISPLAY, BACKENDS[name].headed);
const rows = [];
for (const v of views) for (const name of wanted) {
  try {
    console.log(`${v.name} ${name} ...`);
    const r = await measure(browsers[name], v, name);
    rows.push({ viewpoint: v.name, quality: QUALITY, time: TIME, ...r });
    console.log(`${v.name.padEnd(13)} ${String(r.backend).padEnd(12)} load ${String(r.loadMs).padStart(6)} ms streamed ${r.streamed}%  `
      + `frame med ${r.medianMs.toFixed(1)} p95 ${r.p95Ms.toFixed(1)} ms  draws ${r.drawCalls}  `
      + `tris ${(r.triangles / 1e6).toFixed(2)}M  geo ${r.geometries} tex ${r.textures} prog ${r.programs}`
      + (r.gpuMB ? ` gpu ${r.gpuMB}MB` : '') + (r.errors.length ? `  ERRORS ${r.errors.join('; ')}` : ''));
  } catch (e) {
    console.log(`${v.name} ${name} FAILED: ${e.message.split('\n')[0]}`);
    rows.push({ viewpoint: v.name, backend: name, error: e.message });
  }
}
for (const b of Object.values(browsers)) await b.close();
console.log(JSON.stringify(rows, null, 1));
