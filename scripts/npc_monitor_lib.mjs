// Pure logic for scripts/npc_monitor.mjs: activity naming, CSV, and the analysis
// of a recorded sample stream. No DOM/three, so it is unit-tested alone
// (scripts/npc_monitor.test.mjs, `node --test scripts/npc_monitor.test.mjs`).

export const NPC_IDS = ['lisanna', 'valeria', 'elena', 'sara', 'rossana', 'carla', 'francesca', 'giada', 'daniela', 'giulia', 'carolina'];

/** named places (game metres, from client/src/musenpc.ts MUSE_PLACES + NPC_BARS) */
export const PLACES = [
  { id: 'statua', name: 'Statua / Piazza Carlo Emanuele', x: 3404.3, z: -631.5 },
  { id: 'napoleone', name: 'Bar Napoleone', x: 3440, z: -690 },
  { id: 'partenope', name: 'Pizzeria Partenope', x: 3445, z: -718 },
  { id: 'traghetto', name: 'Traghetto / porto', x: 3462, z: -600 },
  { id: 'repubblica', name: 'Piazza della Repubblica', x: 3314.6, z: -648.8 },
  { id: 'pegli', name: 'Piazza Pegli', x: 3241.5, z: -342.5 },
  { id: 'cipollina', name: 'Bar Cipollina', x: 3341.87, z: -640.99 },
  { id: '1738', name: 'Locanda 1738', x: 3410.13, z: -672.76 },
  { id: 'fontana', name: 'Caffè della Fontana', x: 3398.8, z: -617.3 },
];
export const BARS = [
  { id: 'cipollina', name: 'il Bar Cipollina', table: [3341.87, -640.99], chairs: [[3342.09, -640.41], [3341.64, -641.57]], via: [[[3347, -636], [3345, -641]]] },
  { id: 'napoleone', name: 'il Bar Napoleone', table: [3425.88, -698.78], chairs: [[3425.2, -699.02], [3426.56, -698.54]], via: [[[3438, -684], [3427, -685], [3427, -694]], [[3438, -710], [3427, -708], [3427, -702]]] },
  { id: '1738', name: 'la Locanda 1738', table: [3410.13, -672.76], chairs: [[3409.43, -672.91], [3410.84, -672.62]], via: [[[3410, -666], [3410.8, -670.5]]] },
  { id: 'fontana', name: 'il caffè della Fontana', table: [3398.8, -617.3], chairs: [[3398.8, -617.92], [3398.8, -616.68]], via: [] },
  { id: 'partenope', name: 'la Pizzeria Partenope', table: [3432.67, -721.52], chairs: [[3431.79, -721.36], [3433.26, -720.83]], via: [[[3439, -711], [3433.5, -713], [3433.5, -718], [3432.7, -719.3]], [[3439, -730], [3434, -729], [3433.5, -724], [3432.7, -723.8]]] },
];
export function barApproach(bar, seat) {
  const [cx, cz] = bar.chairs[seat], dx = cx - bar.table[0], dz = cz - bar.table[1], d = Math.hypot(dx, dz) || 1;
  return { x: cx + dx / d * 0.55, z: cz + dz / d * 0.55 };
}

/**
 * One human activity label from a raw brain snapshot. Order matters: the most
 * specific state wins (dead > down > bar phase > vehicle phase > hunt > emote >
 * follow/goto > moving > idle).
 */
export function activityOf(s) {
  if (s.dead) return 'dead';
  if (s.knock) return 'down';
  if (s.mode === 'bar') return `bar-${s.barPhase ?? 'go'}`;
  if (s.mode === 'trip' || s.vehicle) {
    if (s.tripPhase === 'ride') return `drive-${s.vehicle ?? 'vehicle'}`;
    if (s.tripPhase === 'board') return `board-${s.vehicle ?? 'vehicle'}`;
    if (s.tripPhase) return `${s.tripPhase}-${s.vehicle ?? 'vehicle'}`; // mount / dismount
  }
  if (s.mode === 'passenger') return 'passenger';
  if (s.mode === 'hunt') return 'hunt';
  if (s.emote) return `emote-${s.emote}`;
  if (s.fly || (s.alt ?? 0) > 2) return 'fly';
  if (s.mode === 'follow') return 'follow';
  if (s.mode === 'goto') return 'goto';
  if (s.mode === 'manual') return 'mission';
  if ((s.speed ?? 0) > 3.2) return 'run';
  if ((s.speed ?? 0) > 0.25) return s.mode === 'wander' ? 'stroll' : 'walk';
  if (s.mode === 'stop') return 'talk/idle';
  if (s.mode === 'wander') return 'pause';
  return s.mode ?? 'unknown';
}

/** what she is heading for, as a stable string (objective-change counting) */
export function objectiveOf(s) {
  if (s.mode === 'bar' && s.bar) return `bar:${s.bar}:${s.barPhase ?? 'go'}`;
  if (s.mode === 'trip' && s.vehicle) return `trip:${s.vehicle}:${s.tripPhase ?? ''}`;
  if (s.mode === 'hunt') return `hunt:${s.prey ?? ''}`;
  if (s.target) return `${s.mode}:${Math.round(s.target.x)},${Math.round(s.target.z)}`;
  if (s.mode === 'wander' && s.wp !== undefined) return `wander:wp${s.wp}`;
  return s.mode ?? '';
}

export const CSV_COLS = ['t', 'iso', 'id', 'name', 'x', 'y', 'z', 'heading', 'speed', 'activity', 'mode',
  'bar', 'barPhase', 'barPartner', 'vehicle', 'tripPhase', 'emote', 'prey', 'objective', 'hp', 'dead', 'alt'];
export function toCsv(samples) {
  const esc = (v) => v === null || v === undefined ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v);
  return [CSV_COLS.join(','), ...samples.map((s) => CSV_COLS.map((c) => esc(s[c])).join(','))].join('\n') + '\n';
}

const dist = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);

/** A gap longer than this between two samples of the same NPC is a session
 * break (nobody playing, reporter gone, another client reporting), not time
 * the NPC spent doing whatever the last sample said. The online export is
 * many short sessions stitched together: counting the holes as activity
 * invented stuck episodes and wall-clock percentages. */
export const SESSION_GAP_S = 30;
export const isSessionGap = (prevT, t) => t - prevT > SESSION_GAP_S;

/**
 * Analyse samples (one object per NPC per tick, `t` in seconds from start).
 * Returns per-NPC stats plus bar-outing reconstruction and anomalies.
 */
export function analyze(samples, { intervalS = 2 } = {}) {
  const byId = new Map();
  for (const s of samples) {
    if (!byId.has(s.id)) byId.set(s.id, []);
    byId.get(s.id).push(s);
  }
  const npcs = {};
  const anomalies = [];
  for (const [id, rows] of byId) {
    rows.sort((a, b) => a.t - b.t);
    // active span: sampled time only, session gaps excluded
    let span = 0, sessions = rows.length ? 1 : 0;
    for (let i = 0; i < rows.length; i++) {
      if (!i) { span += intervalS; continue; }
      if (isSessionGap(rows[i - 1].t, rows[i].t)) sessions++;
      else span += Math.min(intervalS * 2, rows[i].t - rows[i - 1].t);
    }
    let distance = 0, idleS = 0, objectiveChanges = 0, backtracks = 0, sharpTurns = 0;
    const activityS = {}, zones = {}, places = {};
    let prevDir = null, prevCell = null, cellVisits = {}, loops = 0;
    const stuck = [];
    let stuckStart = null;
    for (let i = 0; i < rows.length; i++) {
      const s = rows[i], gap = i > 0 && isSessionGap(rows[i - 1].t, s.t);
      const dt = !i || gap ? intervalS : Math.min(intervalS * 2, s.t - rows[i - 1].t);
      activityS[s.activity] = (activityS[s.activity] ?? 0) + dt;
      if (['pause', 'talk/idle', 'bar-sit'].includes(s.activity)) idleS += dt;
      const cell = `${Math.round(s.x / 50)},${Math.round(s.z / 50)}`;
      zones[cell] = (zones[cell] ?? 0) + dt;
      if (cell !== prevCell) {
        if (cellVisits[cell]) loops++;
        cellVisits[cell] = (cellVisits[cell] ?? 0) + 1;
        prevCell = cell;
      }
      let best = null, bestD = 60;
      for (const p of PLACES) { const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < bestD) { bestD = d; best = p.name; } }
      if (best) places[best] = (places[best] ?? 0) + dt;
      if (!i) continue;
      const p = rows[i - 1], d = dist(p, s), stepDt = s.t - p.t;
      if (gap) {
        // a new session: nothing carries across the hole — no distance, no
        // teleport, no objective change, and any stuck run ends at the gap
        if (stuckStart) {
          const dur = p.t - stuckStart.t;
          if (dur >= 8) stuck.push({ ...stuckStart, durS: +dur.toFixed(1), endT: p.t });
          stuckStart = null;
        }
        prevDir = null; prevCell = cell;
        continue;
      }
      distance += d;
      if (s.objective !== p.objective) objectiveChanges++;
      if (stepDt > 0 && d / stepDt > 25 && !s.vehicle && !p.vehicle)
        anomalies.push({ kind: 'teleport', id, t: s.t, detail: `${d.toFixed(0)} m in ${stepDt.toFixed(1)} s (${p.activity} -> ${s.activity}) at ${s.x.toFixed(0)},${s.z.toFixed(0)}` });
      else if (stepDt > 0 && d / stepDt > 9 && !s.vehicle && s.activity !== 'hunt')
        anomalies.push({ kind: 'unnatural-speed', id, t: s.t, detail: `${(d / stepDt).toFixed(1)} m/s on foot (${s.activity}) at ${s.x.toFixed(0)},${s.z.toFixed(0)}` });
      if (d > 1.5) {
        const dir = Math.atan2(s.z - p.z, s.x - p.x);
        if (prevDir !== null) {
          let turn = Math.abs(Math.atan2(Math.sin(dir - prevDir), Math.cos(dir - prevDir)));
          if (turn > 2.6) backtracks++;
          else if (turn > 1.9 && d / Math.max(stepDt, 0.1) > 2) sharpTurns++;
        }
        prevDir = dir;
      }
      // stuck: means to move (moving activity, reported speed) but barely displaced
      const wantsMove = ['stroll', 'walk', 'run', 'follow', 'goto', 'bar-go', 'hunt'].includes(s.activity) && (s.speed ?? 0) > 0.5;
      if (wantsMove && d < 0.35 * Math.max(stepDt, 0.1)) {
        if (!stuckStart) stuckStart = { t: p.t, x: s.x, z: s.z, activity: s.activity, objective: s.objective };
      } else if (stuckStart) {
        const dur = s.t - stuckStart.t;
        if (dur >= 8) stuck.push({ ...stuckStart, durS: +dur.toFixed(1), endT: s.t });
        stuckStart = null;
      }
    }
    if (stuckStart && rows.length) {
      const dur = rows[rows.length - 1].t - stuckStart.t;
      if (dur >= 8) stuck.push({ ...stuckStart, durS: +dur.toFixed(1), endT: rows[rows.length - 1].t, open: true });
    }
    for (const st of stuck)
      anomalies.push({ kind: 'stuck', id, t: st.t, detail: `${st.durS} s at ${st.x.toFixed(0)},${st.z.toFixed(0)} during ${st.activity} (${st.objective})` });
    const pct = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1])
      .map(([k, v]) => [k, { s: +v.toFixed(1), pct: span ? +(100 * v / span).toFixed(1) : 0 }]));
    npcs[id] = {
      name: rows[0]?.name ?? id, samples: rows.length, spanS: +span.toFixed(1), sessions,
      distanceM: +distance.toFixed(0), idleS: +idleS.toFixed(0),
      activity: pct(activityS), places: pct(places),
      topZones: Object.entries(zones).sort((a, b) => b[1] - a[1]).slice(0, 6)
        .map(([cell, s]) => ({ cell, s: +s.toFixed(0) })),
      objectiveChanges, objectiveChangesPerHour: span ? +(objectiveChanges / (span / 3600)).toFixed(1) : 0,
      backtracks, sharpTurns, cellRevisits: loops, stuck,
    };
  }
  return { npcs, anomalies, bar: analyzeBar(samples) };
}

/**
 * Reconstruct bar outings: contiguous mode==='bar' runs per NPC. An outing is
 * complete only if it reaches bar-sit; otherwise record where it broke
 * (last phase, closest approach to the chair, how it ended).
 */
export function analyzeBar(samples) {
  const byId = new Map();
  for (const s of samples) { if (!byId.has(s.id)) byId.set(s.id, []); byId.get(s.id).push(s); }
  const outings = [];
  for (const [id, rows] of byId) {
    rows.sort((a, b) => a.t - b.t);
    let cur = null;
    const finish = (endRow, endedBy) => {
      if (!cur) return;
      cur.endT = endRow?.t ?? cur.lastT;
      cur.durationS = +(cur.endT - cur.startT).toFixed(1);
      cur.endedBy = endedBy;
      cur.complete = cur.phases.includes('sit');
      outings.push(cur); cur = null;
    };
    let prevRow = null;
    for (const s of rows) {
      const gap = prevRow && isSessionGap(prevRow.t, s.t);
      if (gap && cur) finish(prevRow, 'session-gap');
      const rowDt = !prevRow || gap ? 2 : Math.min(4, s.t - prevRow.t);
      prevRow = s;
      if (s.mode === 'bar') {
        if (!cur || cur.venue !== s.bar) {
          finish(s, 'switched-venue');
          const venue = BARS.find((b) => b.id === s.bar);
          cur = { id, name: s.name, venue: s.bar, venueName: venue?.name ?? s.bar, partner: s.barPartner || null,
            startT: s.t, lastT: s.t, phases: [], phaseS: {}, minChairDist: Infinity, minApproachDist: Infinity,
            startDist: venue ? +Math.hypot(s.x - venue.table[0], s.z - venue.table[1]).toFixed(1) : null, sitS: 0 };
        }
        cur.lastT = s.t;
        const phase = s.barPhase ?? 'go';
        if (!cur.phases.includes(phase)) cur.phases.push(phase);
        cur.phaseS[phase] = +(((cur.phaseS[phase] ?? 0) + rowDt)).toFixed(1);
        if (phase === 'sit') cur.sitS += rowDt;
        const venue = BARS.find((b) => b.id === s.bar);
        if (venue) {
          const seat = s.barSeat ?? 0;
          cur.minChairDist = Math.min(cur.minChairDist, Math.hypot(s.x - venue.chairs[seat][0], s.z - venue.chairs[seat][1]));
          const ap = barApproach(venue, seat);
          cur.minApproachDist = Math.min(cur.minApproachDist, Math.hypot(s.x - ap.x, s.z - ap.z));
          cur.lastPos = [Math.round(s.x), Math.round(s.z)];
          cur.lastChairDist = +Math.hypot(s.x - venue.chairs[seat][0], s.z - venue.chairs[seat][1]).toFixed(2);
        }
        cur.lastPhase = phase;
      } else if (cur) {
        finish(s, cur.phases.includes('stand') ? 'stood-up' : `interrupted->${s.activity}`);
      }
    }
    finish(rows[rows.length - 1], cur?.phases.includes('stand') ? 'stood-up' : 'recording-ended');
  }
  for (const o of outings) {
    o.minChairDist = Number.isFinite(o.minChairDist) ? +o.minChairDist.toFixed(2) : null;
    o.minApproachDist = Number.isFinite(o.minApproachDist) ? +o.minApproachDist.toFixed(2) : null;
  }
  outings.sort((a, b) => a.startT - b.startT);
  const byVenue = {};
  for (const o of outings) {
    byVenue[o.venue] ??= { venue: o.venue, name: o.venueName, outings: 0, complete: 0, failed: 0 };
    byVenue[o.venue].outings++;
    if (o.complete) byVenue[o.venue].complete++; else byVenue[o.venue].failed++;
  }
  return { outings, byVenue: Object.values(byVenue),
    total: outings.length, complete: outings.filter((o) => o.complete).length };
}

/** SVG map of the four paths (game coords, z south = down), bars + places marked. */
export function pathMapSvg(samples, { width = 1200, height = 900 } = {}) {
  const colors = { lisanna: '#e91e63', valeria: '#2196f3', elena: '#4caf50', sara: '#ff9800', rossana: '#d6336c', carla: '#e8590c', francesca: '#0ca678', giada: '#7048e8', daniela: '#1971c2', giulia: '#f08c00', carolina: '#c2255c' };
  const pts = samples.filter((s) => Number.isFinite(s.x));
  if (!pts.length) return '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="80"><text x="10" y="40">no samples</text></svg>';
  let minX = Math.min(...pts.map((s) => s.x)), maxX = Math.max(...pts.map((s) => s.x));
  let minZ = Math.min(...pts.map((s) => s.z)), maxZ = Math.max(...pts.map((s) => s.z));
  for (const b of BARS) { minX = Math.min(minX, b.table[0]); maxX = Math.max(maxX, b.table[0]); minZ = Math.min(minZ, b.table[1]); maxZ = Math.max(maxZ, b.table[1]); }
  const pad = 60; minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;
  const k = Math.min(width / (maxX - minX), height / (maxZ - minZ));
  const X = (x) => ((x - minX) * k).toFixed(1), Y = (z) => ((z - minZ) * k).toFixed(1);
  const byId = new Map();
  for (const s of pts) { if (!byId.has(s.id)) byId.set(s.id, []); byId.get(s.id).push(s); }
  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
  out += `<rect width="100%" height="100%" fill="#0e2233"/><text x="16" y="28" fill="#fff" font-family="sans-serif" font-size="20">NPC paths (sample every 2 s) — x east, z south</text>`;
  for (const p of PLACES)
    out += `<circle cx="${X(p.x)}" cy="${Y(p.z)}" r="3" fill="#9db8cc"/><text x="${+X(p.x) + 6}" y="${Y(p.z)}" fill="#cfe3f2" font-family="sans-serif" font-size="12">${p.name}</text>`;
  for (const b of BARS)
    out += `<rect x="${+X(b.table[0]) - 5}" y="${+Y(b.table[1]) - 5}" width="10" height="10" fill="none" stroke="#ffd54f" stroke-width="2"/><text x="${+X(b.table[0]) + 8}" y="${+Y(b.table[1]) + 14}" fill="#ffd54f" font-family="sans-serif" font-size="12">BAR ${b.id}</text>`;
  let ly = 56;
  for (const [id, rows] of byId) {
    rows.sort((a, b) => a.t - b.t);
    let seg = [];
    const flushSeg = () => {
      if (seg.length > 1)
        out += `<polyline points="${seg.map((s) => `${X(s.x)},${Y(s.z)}`).join(' ')}" fill="none" stroke="${colors[id] ?? '#fff'}" stroke-width="2" opacity="0.85"/>`;
      seg = [];
    };
    for (const s of rows) {
      if (seg.length && isSessionGap(seg[seg.length - 1].t, s.t)) flushSeg();
      seg.push(s);
    }
    flushSeg();
    for (const s of rows.filter((r) => r.mode === 'bar'))
      out += `<circle cx="${X(s.x)}" cy="${Y(s.z)}" r="3.5" fill="${s.barPhase === 'sit' ? '#fff' : colors[id]}" stroke="#000" stroke-width="0.5"/>`;
    const a = rows[0], z = rows[rows.length - 1];
    out += `<circle cx="${X(a.x)}" cy="${Y(a.z)}" r="6" fill="none" stroke="${colors[id]}" stroke-width="2"/><circle cx="${X(z.x)}" cy="${Y(z.z)}" r="5" fill="${colors[id]}"/>`;
    out += `<text x="16" y="${ly}" fill="${colors[id]}" font-family="sans-serif" font-size="16">— ${a.name ?? id}</text>`; ly += 22;
  }
  out += `<text x="16" y="${height - 14}" fill="#9db8cc" font-family="sans-serif" font-size="12">○ start · ● end · dots on path = bar outing (white = seated)</text></svg>`;
  return out;
}
