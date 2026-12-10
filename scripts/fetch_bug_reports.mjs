#!/usr/bin/env node
// Download the in-game bug reports (roadmap 13, #139) into a bug-reports/ folder:
// one .md with text + coordinates and one .jpg screenshot per report, ready to analyse.
// Usage: ADMIN_TOKEN=… node scripts/fetch_bug_reports.mjs [server https base]
import { mkdir, writeFile } from 'node:fs/promises';

const base = (process.argv[2] ?? process.env.SANPIETRO_SERVER ?? '').replace(/\/$/, '');
const token = process.env.ADMIN_TOKEN;
if (!base || !token) { console.error('Usage: ADMIN_TOKEN=… node scripts/fetch_bug_reports.mjs https://<server>'); process.exit(1); }
const r = await fetch(`${base}/admin/bug-reports`, { headers: { Authorization: `Bearer ${token}` } });
if (!r.ok) { console.error(`Server said ${r.status}`); process.exit(1); }
const reports = await r.json();
await mkdir('bug-reports', { recursive: true });
for (const b of reports) {
  const when = new Date(b.ts).toISOString();
  const slug = `bug-${String(b.id).padStart(4, '0')}`;
  const md = `# ${slug}\n\n- When: ${when}\n- Who: ${b.name || '—'}\n- Where: x=${b.x}, z=${b.z}, yaw=${b.yaw} (game metres; open with ?x=${b.x}&z=${b.z})\n` +
    `- Game time: ${b.hours}\n- Screen: ${b.screen}\n- Device: ${b.ua}\n\n${b.text || '(no text)'}\n`;
  await writeFile(`bug-reports/${slug}.md`, md);
  if (b.shot?.startsWith('data:image/jpeg;base64,'))
    await writeFile(`bug-reports/${slug}.jpg`, Buffer.from(b.shot.split(',')[1], 'base64'));
}
console.log(`${reports.length} reports in bug-reports/`);
