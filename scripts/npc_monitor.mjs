// Monitor the four NPC companions (Lisanna, Valeria, Elena, Sara): where they go
// and what they are doing, sampled every 2 seconds, then analysed.
//
//   # record a session (game must be served; sync off so nobody else is disturbed)
//   cd client && npx vite build && npx vite preview --port 4173 &
//   node scripts/npc_monitor.mjs record --url http://localhost:4173/ --minutes 8 --out /tmp/npc-run1
//   # -> /tmp/npc-run1.jsonl, /tmp/npc-run1.csv, /tmp/npc-run1-events.jsonl
//
//   # analyse a recording (also writes <out>-map.svg and <out>-report.json)
//   node scripts/npc_monitor.mjs analyze /tmp/npc-run1.jsonl --out /tmp/npc-run1
//
//   # download the live telemetry (the game reports a sample every 2 s, npclog.ts;
//   # admin token from ADMIN_TOKEN or ~/.config/sanpietro/admin.env), then analyse it
//   node scripts/npc_monitor.mjs fetch --out /tmp/npc-live [--since <batch id>] [--limit <batches>]
//
//   # bar probe: send a pair to each venue in turn from ~35 m away (real colliders
//   # and road graph), record whether the whole sequence completes, screenshot it
//   node scripts/npc_monitor.mjs bar-probe --url http://localhost:4173/ --out /tmp/npc-bar
//
// Options: --interval <s> (default 2), --minutes <n>, --shots <dir> (screenshot when
// a bar outing first reaches 'sit', and at the end). Read-only: it never commands
// the NPCs except in bar-probe, and never touches the live server (sync=off).
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { activityOf, analyze, BARS, objectiveOf, pathMapSvg, toCsv } from './npc_monitor_lib.mjs';

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (name, dflt) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : dflt; };

/** snapshot every companion's brain, in the page */
const SNAPSHOT = `(() => {
  const g = window.__game; if (!g) return null;
  return g.companions.map((c) => { const b = c.brain; return {
    id: c.persona.id, name: c.persona.name,
    x: +b.x.toFixed(2), z: +b.z.toFixed(2),
    y: +(g.terrain.heightAt(b.x, b.z) + (b.alt || 0) + (b.hop || 0)).toFixed(2),
    heading: +b.heading.toFixed(3), speed: +b.speed.toFixed(2),
    mode: b.mode, emote: b.emote, prey: b.prey || null, hp: Math.round(b.hp), dead: b.dead,
    knock: !!b.knock?.active, fly: b.fly, alt: +(b.alt || 0).toFixed(1),
    vehicle: b.vehicle, tripPhase: b.tripPhase, sitting: b.sitting, seated: b.seated,
    bar: b.bar?.id ?? null, barPhase: b.barPhase, barSeat: b.barSeat, barPartner: b.barPartner || null,
    target: b.target ? { x: +b.target.x.toFixed(1), z: +b.target.z.toFixed(1) } : null,
    wp: b.wp, pause: +(b.pause || 0).toFixed(1), pathLen: b.path?.length ?? 0, stuckStage: b.stuckStage,
  }; });
})()`;

async function openGame(url) {
  const { launch } = await import('./browser.mjs');
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: 720, height: 405 } });
  page.on('pageerror', (e) => console.log(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') console.log(`console: ${m.text()}`); });
  const u = new URL(url);
  // lite + low quality: headless software rendering must still run the NPC brains
  // near real time, or the sample is a slideshow of a frozen town
  for (const [k, v] of Object.entries({ nointro: '', sync: 'off', shadows: '0', lite: '', quality: 'low', dev: '', time: '11' })) u.searchParams.set(k, v);
  await page.goto(u.href);
  await page.waitForFunction(() => window.__game?.companions?.length === 4, null, { timeout: 300_000, polling: 500 });
  return { browser, page };
}

function stamp(rows, t0) {
  const t = (Date.now() - t0) / 1000, iso = new Date().toISOString();
  return rows.map((r) => ({ t: +t.toFixed(1), iso, ...r, activity: activityOf(r), objective: objectiveOf(r) }));
}


/**
 * Fast-forward the brains inside the page: call each companion's update() with
 * dt=0.1 in a tight loop (real colliders + real road graph, no rendering), so
 * 10 game-minutes take seconds even on software WebGL, where a rendered frame
 * can take seconds and the town would barely move. Samples every 2 game-seconds.
 * The bar-outing timer of npc.ts updateBarOutings is replicated here (75 s to
 * the first outing, then every 170 s, venues in turn, first two strollers).
 */
const FAST_FORWARD = `(async ([seconds, barState]) => {
  const g = window.__game, dt = 0.1, out = [];
  const snap = () => g.companions.map((c) => { const b = c.brain; return {
    id: c.persona.id, name: c.persona.name, x: +b.x.toFixed(2), z: +b.z.toFixed(2),
    y: +(g.terrain.heightAt(b.x, b.z) + (b.alt || 0) + (b.hop || 0)).toFixed(2),
    heading: +b.heading.toFixed(3), speed: +b.speed.toFixed(2), mode: b.mode, emote: b.emote,
    prey: b.prey || null, hp: Math.round(b.hp), dead: b.dead, knock: !!b.knock?.active,
    fly: b.fly, alt: +(b.alt || 0).toFixed(1), vehicle: b.vehicle, tripPhase: b.tripPhase,
    sitting: b.sitting, seated: b.seated, bar: b.bar?.id ?? null, barPhase: b.barPhase,
    barSeat: b.barSeat, barPartner: b.barPartner || null,
    target: b.target ? { x: +b.target.x.toFixed(1), z: +b.target.z.toFixed(1) } : null,
    wp: b.wp, pause: +(b.pause || 0).toFixed(1), pathLen: b.path?.length ?? 0, stuckStage: b.stuckStage }; });
  const bars = ${JSON.stringify(BARS)};
  let { timer, turn } = barState;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    if (barState.enabled && !g.companions.some((c) => c.brain.mode === 'bar')) {
      timer -= dt;
      if (timer <= 0) {
        timer = 170;
        const free = g.companions.filter((c) => !c.brain.dead && c.brain.mode === 'wander' && !c.brain.vehicle);
        if (free.length >= 2) {
          const v = bars[turn++ % bars.length];
          free[0].brain.startBar(v, 0, free[1].persona.id);
          free[1].brain.startBar(v, 1, free[0].persona.id);
        }
      }
    }
    for (const c of g.companions) {
      const peers = g.companions.filter((x) => x !== c && !x.brain.dead && !x.brain.seated && x.brain.alt < 2)
        .map((x) => ({ id: x.persona.id, x: x.brain.x, z: x.brain.z, heading: x.brain.heading, speed: x.brain.speed }));
      // player far away: no animation work, brains still step with real colliders
      c.update(dt, -3000, 3000, true, null, peers);
    }
    if ((i + 1) % 20 === 0) out.push(snap());
  }
  return { samples: out, barState: { ...barState, timer, turn } };
})`;

async function simulate() {
  const url = opt('url', 'http://localhost:4173/');
  const minutes = Number(opt('minutes', '10'));
  const out = opt('out', '/tmp/npc-sim');
  const { browser, page } = await openGame(url);
  console.log(`simulating ${minutes} game-minutes (fast-forward, sample every 2 s) -> ${out}.jsonl`);
  const all = []; let barState = { enabled: true, timer: 75, turn: 0 };
  writeFileSync(`${out}.jsonl`, ''); writeFileSync(`${out}-events.jsonl`, '');
  const prev = new Map();
  for (let done = 0; done < minutes * 60; done += 60) {
    const r = await page.evaluate(`(${FAST_FORWARD})(${JSON.stringify([Math.min(60, minutes * 60 - done), barState])})`);
    barState = r.barState;
    r.samples.forEach((rows, k) => {
      const t = done + (k + 1) * 2;
      const stamped = rows.map((row) => ({ t, iso: new Date().toISOString(), ...row, activity: activityOf(row), objective: objectiveOf(row) }));
      all.push(...stamped);
      appendFileSync(`${out}.jsonl`, stamped.map((x) => JSON.stringify(x)).join('\n') + '\n');
      for (const x of stamped) { const p = prev.get(x.id);
        if (p && (p.activity !== x.activity || p.objective !== x.objective))
          appendFileSync(`${out}-events.jsonl`, JSON.stringify({ t: x.t, id: x.id, from: p.activity, to: x.activity, objective: x.objective, x: x.x, z: x.z }) + '\n');
        prev.set(x.id, x); }
    });
    console.log(`  ${Math.min(minutes * 60, done + 60)}s: ` + [...prev.values()].map((x) => `${x.name}:${x.activity}`).join('  '));
  }
  writeFileSync(`${out}.csv`, toCsv(all));
  await browser.close();
  report(all, out, 2);
}

async function record() {
  const url = opt('url', 'http://localhost:4173/');
  const minutes = Number(opt('minutes', '8'));
  const intervalS = Number(opt('interval', '2'));
  const out = opt('out', '/tmp/npc-monitor');
  const shots = opt('shots', null);
  if (shots) mkdirSync(shots, { recursive: true });
  writeFileSync(`${out}.jsonl`, ''); writeFileSync(`${out}-events.jsonl`, '');
  const { browser, page } = await openGame(url);
  console.log(`recording ${minutes} min every ${intervalS} s -> ${out}.jsonl`);
  const t0 = Date.now(), all = [], prev = new Map();
  let shotSit = false;
  while ((Date.now() - t0) / 60000 < minutes) {
    const rows = await page.evaluate(SNAPSHOT).catch(() => null);
    if (rows) {
      const stamped = stamp(rows, t0);
      all.push(...stamped);
      appendFileSync(`${out}.jsonl`, stamped.map((s) => JSON.stringify(s)).join('\n') + '\n');
      for (const s of stamped) {
        const p = prev.get(s.id);
        if (p && (p.activity !== s.activity || p.objective !== s.objective))
          appendFileSync(`${out}-events.jsonl`, JSON.stringify({ t: s.t, id: s.id, from: p.activity, to: s.activity, objective: s.objective, x: s.x, z: s.z }) + '\n');
        prev.set(s.id, s);
      }
      const line = stamped.map((s) => `${s.name}:${s.activity}@${s.x.toFixed(0)},${s.z.toFixed(0)}`).join('  ');
      console.log(`[${stamped[0].t.toFixed(0)}s] ${line}`);
      if (shots && !shotSit && stamped.some((s) => s.activity === 'bar-sit')) {
        shotSit = true;
        await focusOn(page, stamped.find((s) => s.activity === 'bar-sit'));
        await page.screenshot({ path: `${shots}/bar-sit.png` }).catch(() => {});
        console.log(`screenshot ${shots}/bar-sit.png`);
      }
    }
    await page.waitForTimeout(intervalS * 1000);
  }
  if (shots) await page.screenshot({ path: `${shots}/end.png` }).catch(() => {});
  writeFileSync(`${out}.csv`, toCsv(all));
  await browser.close();
  console.log(`done: ${all.length} samples, ${out}.jsonl / .csv / -events.jsonl`);
  report(all, out, intervalS);
}

/** point the local player/camera at an NPC so a screenshot actually shows her */
async function focusOn(page, s) {
  await page.evaluate(([x, z]) => {
    const g = window.__game;
    g.player.pos.set(x + 9, g.terrain.heightAt(x, z) + 5, z + 9);
    g.player.yaw = Math.atan2(-(x - (x + 9)), -(z - (z + 9)));
    if (g.player.pitch !== undefined) g.player.pitch = -0.35;
  }, [s.x, s.z]).catch(() => {});
  await page.waitForTimeout(1200);
}

/**
 * Bar probe: for each venue, put Lisanna+Sara ~35 m away on the lungomare side,
 * startBar both seats, then sample every 2 s until both stood up again, the
 * outing is interrupted, or a timeout. Screenshots at sit (or at failure).
 * This exercises the real colliders + foot router, unlike the unit tests.
 */
async function barProbe() {
  const url = opt('url', 'http://localhost:4173/');
  const out = opt('out', '/tmp/npc-bar-probe');
  const timeoutS = Number(opt('timeout', '180'));
  mkdirSync(`${out}-shots`, { recursive: true });
  writeFileSync(`${out}.jsonl`, '');
  const { browser, page } = await openGame(url);
  const all = []; let clock = 0;
  for (const venue of BARS) {
    console.log(`\n=== ${venue.name} (${venue.id}) table ${venue.table} ===`);
    await page.evaluate(([v]) => {
      const g = window.__game;
      const a = g.companions[0], b = g.companions[3];
      a.brain.x = v.table[0] + 35; a.brain.z = v.table[1] - 4;
      b.brain.x = v.table[0] + 35; b.brain.z = v.table[1] + 4;
      a.brain.startBar(v, 0, b.persona.id, 25);
      b.brain.startBar(v, 1, a.persona.id, 25);
    }, [venue]);
    let sat = false, done = false, elapsed = 0, last = null;
    while (!done && elapsed < timeoutS) {
      const r = await page.evaluate(`(${FAST_FORWARD})(${JSON.stringify([10, { enabled: false, timer: 0, turn: 0 }])})`);
      elapsed += 10; clock += 10;
      r.samples.forEach((rows, k) => {
        const t = clock - 10 + (k + 1) * 2;
        const stamped = rows.map((row) => ({ t, iso: new Date().toISOString(), ...row, activity: activityOf(row), objective: objectiveOf(row) }));
        all.push(...stamped);
        appendFileSync(`${out}.jsonl`, stamped.map((x) => JSON.stringify(x)).join('\n') + '\n');
        last = stamped.filter((x) => ['lisanna', 'sara'].includes(x.id));
        if (last.every((x) => x.activity === 'bar-sit')) sat = true;
      });
      console.log(`  [${elapsed}s] ` + last.map((x) => `${x.name}:${x.activity}@${x.x.toFixed(1)},${x.z.toFixed(1)}`).join('  '));
      if (last.every((x) => x.mode !== 'bar')) done = true;
    }
    if (last?.[0]) await focusOn(page, last[0]);
    const shot = `${out}-shots/${venue.id}-${sat ? 'sit' : 'FAIL'}.png`;
    await page.screenshot({ path: shot }).catch(() => {});
    console.log(`  ${sat ? 'BOTH SEATED' : 'NOT SEATED'} in ${elapsed}s, screenshot ${shot}`);
  }
  writeFileSync(`${out}.csv`, toCsv(all));
  await browser.close();
  report(all, out, 2);
}

function report(samples, out, intervalS) {
  const r = analyze(samples, { intervalS });
  writeFileSync(`${out}-report.json`, JSON.stringify(r, null, 1));
  writeFileSync(`${out}-map.svg`, pathMapSvg(samples));
  console.log(`\n--- analysis (${samples.length} samples) ---`);
  for (const [id, n] of Object.entries(r.npcs)) {
    const acts = Object.entries(n.activity).slice(0, 5).map(([k, v]) => `${k} ${v.pct}%`).join(', ');
    console.log(`${n.name}: ${n.distanceM} m in ${n.spanS}s, idle ${n.idleS}s, objective changes ${n.objectiveChanges} (${n.objectiveChangesPerHour}/h), backtracks ${n.backtracks}, cell revisits ${n.cellRevisits}, stuck ${n.stuck.length}`);
    console.log(`  activities: ${acts}`);
    console.log(`  places: ${Object.entries(n.places).slice(0, 4).map(([k, v]) => `${k} ${v.s}s`).join(', ') || '-'}`);
  }
  console.log(`bar outings: ${r.bar.complete}/${r.bar.total} reached sit`);
  for (const o of r.bar.outings)
    console.log(`  ${o.name} -> ${o.venueName} with ${o.partner ?? '-'}: phases [${o.phases.join('>')}] ${o.durationS}s, sit ${o.sitS}s, closest chair ${o.minChairDist} m, ended ${o.endedBy}${o.complete ? '' : `  <-- INCOMPLETE, last ${o.lastPhase} at ${o.lastPos} (${o.lastChairDist} m from chair)`}`);
  for (const a of r.anomalies.slice(0, 30)) console.log(`  ! ${a.kind} ${a.id} t=${a.t}s ${a.detail}`);
  console.log(`wrote ${out}-report.json and ${out}-map.svg`);
}

async function fetchLive() {
  const { homedir } = await import('os');
  const { join } = await import('path');
  const base = (opt('server', process.env.SANPIETRO_SERVER ?? 'https://sanpietro.andreaacanfora.workers.dev')).replace(/\/$/, '');
  const out = opt('out', '/tmp/npc-live');
  let token = process.env.ADMIN_TOKEN;
  if (!token) {
    try {
      for (const line of readFileSync(join(homedir(), '.config/sanpietro/admin.env'), 'utf8').split('\n'))
        if (line.startsWith('ADMIN_TOKEN=')) token = line.slice('ADMIN_TOKEN='.length).trim();
    } catch { /* reported below */ }
  }
  if (!token) { console.error('ADMIN_TOKEN required (environment or ~/.config/sanpietro/admin.env)'); process.exit(1); }
  const q = new URLSearchParams({ limit: opt('limit', '20000') });
  if (opt('since', null)) q.set('since', opt('since'));
  const r = await fetch(`${base}/admin/npc-samples?${q}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) { console.error(`Server said ${r.status}`); process.exit(1); }
  const text = await r.text();
  const samples = text.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  writeFileSync(`${out}.jsonl`, text.endsWith('\n') || !text ? text : text + '\n');
  writeFileSync(`${out}.csv`, toCsv(samples));
  const batches = new Set(samples.map((x) => x.batch));
  console.log(`fetched ${samples.length} samples in ${batches.size} batches -> ${out}.jsonl / .csv`);
  if (samples.length) report(samples, out, 2);
}

if (cmd === 'fetch') await fetchLive();
else if (cmd === 'record') await record();
else if (cmd === 'simulate') await simulate();
else if (cmd === 'bar-probe') await barProbe();
else if (cmd === 'analyze') {
  const file = args[1];
  const samples = readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  report(samples, opt('out', file.replace(/\.jsonl$/, '')), Number(opt('interval', '2')));
} else {
  console.error('usage: npc_monitor.mjs fetch|record|simulate|bar-probe|analyze [file] [--url U] [--minutes N] [--interval S] [--out PREFIX] [--shots DIR] [--since ID] [--limit N]');
  process.exit(2);
}
