#!/usr/bin/env node
// Read the Muse NPC inbox and answer in game chat (musenpc.ts). No paid API: Andrea's own
// Muse runs this. The admin token comes from ADMIN_TOKEN or ~/.config/sanpietro/admin.env.
// Usage:
//   node scripts/muse_inbox.mjs [--since <id>] [--unreplied]
//   node scripts/muse_inbox.mjs --reply <id> "text" [--cmd "vai alla statua"] [--npc valeria]
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
const args = process.argv.slice(2);
const base = (args.find((a) => a.startsWith('http')) ?? process.env.SANPIETRO_SERVER ?? 'https://sanpietro.andreaacanfora.workers.dev').replace(/\/$/, '');
let token = process.env.ADMIN_TOKEN;
if (!token) {
  try {
    for (const line of readFileSync(join(homedir(), '.config/sanpietro/admin.env'), 'utf8').split('\n'))
      if (line.startsWith('ADMIN_TOKEN=')) token = line.slice('ADMIN_TOKEN='.length).trim();
  } catch { /* reported below */ }
}
if (!token) { console.error('ADMIN_TOKEN required (environment or ~/.config/sanpietro/admin.env)'); process.exit(1); }
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const ri = args.indexOf('--reply');
if (ri >= 0) {
  const id = Number(args[ri + 1]), text = args[ri + 2] ?? '';
  const r = await fetch(`${base}/admin/muse-reply`, { method: 'POST', headers,
    body: JSON.stringify({ id: Number.isInteger(id) ? id : undefined, text, cmd: opt('--cmd'), npc: opt('--npc') }) });
  console.log(r.status, await r.text());
} else {
  const q = new URLSearchParams();
  if (opt('--since')) q.set('since', opt('--since'));
  if (args.includes('--unreplied')) q.set('unreplied', '1');
  const r = await fetch(`${base}/admin/muse-inbox?${q}`, { headers });
  if (!r.ok) { console.error(`Server said ${r.status}`); process.exit(1); }
  for (const m of await r.json())
    console.log(`#${m.id} ${new Date(m.ts).toISOString()} ${m.name || '?'} @${m.x},${m.z}${m.replied ? ' [replied]' : ''}: ${m.text}`);
}
