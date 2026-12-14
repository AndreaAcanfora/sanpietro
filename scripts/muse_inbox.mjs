#!/usr/bin/env node
// Read the Muse NPC inbox and answer in game chat (musenpc.ts). No paid API: Andrea's own
// Muse runs this. Usage:
//   ADMIN_TOKEN=... node scripts/muse_inbox.mjs [server]
//   ADMIN_TOKEN=... node scripts/muse_inbox.mjs [server] --reply <id> "text" [--cmd "vai al faro"]
const args = process.argv.slice(2);
const base = (args.find((a) => a.startsWith('http')) ?? process.env.SANPIETRO_SERVER ?? 'https://sanpietro.andreaacanfora.workers.dev').replace(/\/$/, '');
const token = process.env.ADMIN_TOKEN;
if (!token) { console.error('ADMIN_TOKEN required'); process.exit(1); }
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const ri = args.indexOf('--reply');
if (ri >= 0) {
  const id = Number(args[ri + 1]), text = args[ri + 2] ?? '';
  const ci = args.indexOf('--cmd');
  const r = await fetch(`${base}/admin/muse-reply`, { method: 'POST', headers,
    body: JSON.stringify({ id: Number.isInteger(id) ? id : undefined, text, cmd: ci >= 0 ? args[ci + 1] : undefined }) });
  console.log(r.status, await r.text());
} else {
  const r = await fetch(`${base}/admin/muse-inbox`, { headers });
  if (!r.ok) { console.error(`Server said ${r.status}`); process.exit(1); }
  for (const m of await r.json())
    console.log(`#${m.id} ${new Date(m.ts).toISOString()} ${m.name || '?'} @${m.x},${m.z}${m.replied ? ' [replied]' : ''}: ${m.text}`);
}
