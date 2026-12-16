#!/usr/bin/env node
// Lisanna MCP server (stdio, no dependencies, no paid API).
//
// Andrea's own Muse uses this to control the NPCs directly, without opening
// the game: read the inbox of non-automatic chat messages addressed to
// Lisanna, answer in game chat, and command any of the eleven companions (#311).
//
// Environment:
//   SANPIETRO_SERVER  game server base URL (default: the public one)
//   ADMIN_TOKEN       the server admin token, or put ADMIN_TOKEN=... in
//                     ~/.config/sanpietro/admin.env (never in the repository)
//
// MCP client config example:
//   { "mcpServers": { "lisanna": { "command": "node", "args": ["scripts/lisanna_mcp.mjs"] } } }
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import readline from 'node:readline';

const base = (process.env.SANPIETRO_SERVER ?? 'https://sanpietro.andreaacanfora.workers.dev').replace(/\/$/, '');
let token = process.env.ADMIN_TOKEN;
if (!token) {
  try {
    for (const line of readFileSync(join(homedir(), '.config/sanpietro/admin.env'), 'utf8').split('\n'))
      if (line.startsWith('ADMIN_TOKEN=')) token = line.slice('ADMIN_TOKEN='.length).trim();
  } catch { /* no config file: tools that need the token will say so */ }
}
const headers = () => {
  if (!token) throw new Error('ADMIN_TOKEN missing: set it in the environment or ~/.config/sanpietro/admin.env');
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
};
async function call(path, init) {
  const r = await fetch(`${base}${path}`, init);
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  if (!r.ok) throw new Error(`server ${r.status}: ${typeof data === 'string' ? data : JSON.stringify(data)}`);
  return data;
}
const NPCS = ['lisanna', 'valeria', 'elena', 'sara', 'rossana', 'carla', 'francesca', 'giada', 'daniela', 'giulia', 'carolina'];
const tools = [
  { name: 'lisanna_latest', description: 'Counts only: latest inbox id and unreplied count. Cheap poll, no message text.',
    inputSchema: { type: 'object', properties: {} },
    run: () => call('/muse-inbox/latest') },
  { name: 'lisanna_inbox', description: 'Read non-automatic messages addressed to Lisanna (id, time, player, text, x, z).',
    inputSchema: { type: 'object', properties: {
      since: { type: 'number', description: 'only messages with id greater than this' },
      unreplied: { type: 'boolean', description: 'only messages not yet answered' },
      limit: { type: 'number' } } },
    run: (a) => call(`/admin/muse-inbox?since=${Number(a.since) || 0}&limit=${Number(a.limit) || 100}${a.unreplied ? '&unreplied=1' : ''}`,
      { headers: headers() }) },
  { name: 'lisanna_reply', description: 'Answer in game chat as an NPC and mark an inbox message replied; optionally also run a command.',
    inputSchema: { type: 'object', required: ['text'], properties: {
      id: { type: 'number' }, text: { type: 'string' }, cmd: { type: 'string' },
      npc: { type: 'string', enum: NPCS } } },
    run: (a) => call('/admin/muse-reply', { method: 'POST', headers: headers(),
      body: JSON.stringify({ id: a.id, text: a.text, cmd: a.cmd, npc: a.npc ?? 'lisanna' }) }) },
  { name: 'npc_command', description: 'Command any of the eleven companions directly (Italian command: seguimi, fermati, vieni qui, vai alla statua, teletrasportati da me, vola, atterra, balla, siediti, saluta), without opening the game.',
    inputSchema: { type: 'object', properties: {
      npc: { type: 'string', enum: NPCS }, cmd: { type: 'string' },
      place: { type: 'string', description: 'place id to teleport to: statua, napoleone, partenope, traghetto, repubblica, pegli, faro, giunco, caletta, guidi' },
      text: { type: 'string', description: 'optional chat line spoken by the NPC' } } },
    run: (a) => call('/admin/muse-command', { method: 'POST', headers: headers(),
      body: JSON.stringify({ npc: a.npc ?? 'lisanna', cmd: a.cmd, place: a.place, text: a.text }) }) },
];
const byName = new Map(tools.map((t) => [t.name, t]));
const send = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  if (!line.trim()) return;
  let req; try { req = JSON.parse(line); } catch { return; }
  const { id, method, params } = req;
  try {
    if (method === 'initialize') send({ jsonrpc: '2.0', id, result: {
      protocolVersion: params?.protocolVersion ?? '2024-11-05', capabilities: { tools: {} },
      serverInfo: { name: 'lisanna', version: '1.0.0' } } });
    else if (method === 'tools/list') send({ jsonrpc: '2.0', id, result: {
      tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) } });
    else if (method === 'tools/call') {
      const tool = byName.get(params?.name);
      if (!tool) throw new Error(`unknown tool ${params?.name}`);
      const out = await tool.run(params?.arguments ?? {});
      send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] } });
    } else if (method === 'ping') send({ jsonrpc: '2.0', id, result: {} });
    else if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${method}` } });
  } catch (e) {
    if (id !== undefined) send({ jsonrpc: '2.0', id, result: {
      content: [{ type: 'text', text: String(e?.message ?? e) }], isError: true } });
  }
});
