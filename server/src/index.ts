/**
 * San Pietro 1:1 shared world server (Cloudflare Worker + one Durable Object).
 *
 * GET  /ws                       WebSocket. Client: { t:'hello', name, dev }, { t:'op', op }, { t:'pose', … }, { t:'chat', text }.
 *                                Server: { t:'welcome', id }, { t:'state', edits }, { t:'op', op, by }, { t:'online', n },
 *                                { t:'players', list }, { t:'join'|'leave', id, name }, { t:'pose', id, … }, { t:'chat', name, text },
 *                                { t:'time', mode, hours }, { t:'admin', ok }, { t:'rtc', from, data }, { t:'error', msg }
 *                                Client also: { t:'time', mode, hours } (admin only), { t:'rtc', to, data } (voice signalling).
 *                                Presence (players, poses, carried objects) and chat are relayed, not stored.
 * GET  /state                    current edits (JSON)
 * GET  /admin/log?limit=          last operations with who and when
 * POST /admin/revert?name=X | ?since=<op id>   drop those operations and rebuild the map for everybody
 *                                Admin routes need the header Authorization: Bearer <ADMIN_TOKEN> (not in the URL, which
 *                                ends up in logs and browser history).
 *
 * Every operation is stored (table ops) with the player's name: the map is the fold of the log, so vandalism
 * can be reverted by name or from a point in time. Rate limit per connection; at most MAX_ADDED new objects.
 */
import { DurableObject } from 'cloudflare:workers';
import { applyOp, emptyEdits, invalid, type Edits, type Op } from '../../client/src/edits';

export interface Env { ISLAND: DurableObjectNamespace<Island>; ADMIN_TOKEN?: string }

const RATE = 40;          // operations per minute per connection
const MAX_ADDED = 5000;
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization' };

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const stub = env.ISLAND.get(env.ISLAND.idFromName('island'));
    return stub.fetch(req);
  },
};

interface Att { id: string; name: string; dev: string; times: number[]; chat: number[]; joined: boolean; admin?: boolean; pose?: Pose }
/** time of day for everybody: the real Carloforte time, or a fixed hour set by the admin */
interface TimeState { mode: 'real' | 'fixed'; hours?: number }
interface Pose { x: number; y: number; z: number; h: number; s: number; fly?: boolean; carry?: unknown; v?: boolean }
/** constant-time comparison with the admin token (no early exit that would leak how much of a guess is right) */
function isAdmin(given: unknown, token: string | undefined): boolean {
  if (!token || typeof given !== 'string' || !given) return false;
  const a = new TextEncoder().encode(given), b = new TextEncoder().encode(token);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i];
  return diff === 0;
}
const bearer = (req: Request) => req.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/)?.[1];
const clip = (v: unknown, n: number) => (typeof v === 'string' ? v : '').replace(/[^\p{L}\p{N} _.,:;!?'"()@#&+\-]/gu, '').trim().slice(0, n);

export class Island extends DurableObject<Env> {
  private edits: Edits = emptyEdits();
  private time: TimeState = { mode: 'real' };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS ops (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, name TEXT, op TEXT)`);
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)`);
      for (const r of ctx.storage.sql.exec<{ v: string }>(`SELECT v FROM kv WHERE k = 'time'`)) this.time = JSON.parse(r.v);
      this.rebuild();
    });
  }

  private rebuild() {
    const e = emptyEdits();
    for (const r of this.ctx.storage.sql.exec<{ op: string }>('SELECT op FROM ops ORDER BY id')) applyOp(e, JSON.parse(r.op));
    this.edits = e;
  }

  private broadcast(msg: unknown, except?: WebSocket) {
    const s = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) if (ws !== except) { try { ws.send(s); } catch { /* closed */ } }
  }
  private online() { this.broadcast({ t: 'online', n: this.ctx.getWebSockets().filter((w) => w.readyState === WebSocket.OPEN).length }); }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      const id = crypto.randomUUID().slice(0, 8);
      server.serializeAttachment({ id, name: 'ospite', dev: '', times: [], chat: [], joined: false } satisfies Att);
      server.send(JSON.stringify({ t: 'welcome', id }));
      server.send(JSON.stringify({ t: 'state', edits: this.edits }));
      server.send(JSON.stringify({ t: 'time', ...this.time }));
      const list = this.ctx.getWebSockets().map((w) => w.deserializeAttachment() as Att).filter((a) => a.joined && a.id !== id)
        .map((a) => ({ id: a.id, name: a.name, ...a.pose }));
      server.send(JSON.stringify({ t: 'players', list }));
      this.online();
      return new Response(null, { status: 101, webSocket: client });
    }
    if (url.pathname === '/state') return Response.json(this.edits, { headers: cors });
    if (url.pathname.startsWith('/admin/')) {
      if (!isAdmin(bearer(req), this.env.ADMIN_TOKEN)) return new Response('forbidden', { status: 403, headers: cors });
      if (url.pathname === '/admin/log') {
        const limit = Math.min(Number(url.searchParams.get('limit') ?? 200), 5000);
        const rows = [...this.ctx.storage.sql.exec('SELECT id, ts, name, op FROM ops ORDER BY id DESC LIMIT ?', limit)];
        return Response.json(rows, { headers: cors });
      }
      if (url.pathname === '/admin/revert' && req.method === 'POST') {
        const name = url.searchParams.get('name'), since = url.searchParams.get('since');
        const dev = url.searchParams.get('dev');
        if (name) this.ctx.storage.sql.exec('DELETE FROM ops WHERE name = ?', name);
        else if (dev) this.ctx.storage.sql.exec('DELETE FROM ops WHERE name LIKE ?', `%(${dev})`);
        else if (since) this.ctx.storage.sql.exec('DELETE FROM ops WHERE id >= ?', Number(since));
        else return new Response('name, dev or since required', { status: 400 });
        this.rebuild();
        this.broadcast({ t: 'state', edits: this.edits });
        return Response.json({ ok: true, added: this.edits.added.length, moved: Object.keys(this.edits.moved).length, removed: this.edits.removed.length }, { headers: cors });
      }
    }
    return new Response('San Pietro 1:1 server', { headers: cors });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    let msg: { t?: string; name?: string; op?: Op };
    try { msg = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data)); } catch { return; }
    const att = ws.deserializeAttachment() as Att;
    if (msg.t === 'hello') {
      const m = msg as { name?: string; dev?: string; admin?: string };
      if (isAdmin(m.admin, this.env.ADMIN_TOKEN)) { att.admin = true; ws.send(JSON.stringify({ t: 'admin', ok: true })); }
      const first = !att.joined;
      att.name = clip(m.name, 20) || 'ospite';
      att.dev = clip(m.dev, 20);
      att.joined = true;
      ws.serializeAttachment(att);
      if (first) this.broadcast({ t: 'join', id: att.id, name: att.name }, ws);
      return;
    }
    if (msg.t === 'pose') {
      const p = msg as unknown as Pose;
      if (![p.x, p.y, p.z, p.h, p.s].every((v) => typeof v === 'number' && Number.isFinite(v))) return;
      att.pose = { x: p.x, y: p.y, z: p.z, h: p.h, s: p.s, fly: !!p.fly, carry: p.carry ?? null, v: !!(p as { v?: boolean }).v };
      ws.serializeAttachment(att);
      if (att.joined) this.broadcast({ t: 'pose', id: att.id, ...att.pose }, ws);
      return;
    }
    if (msg.t === 'time') {                         // only the admin sets the time of day
      if (!att.admin) return;
      const m = msg as { mode?: string; hours?: number };
      this.time = m.mode === 'fixed' && typeof m.hours === 'number' && m.hours >= 0 && m.hours < 24 ? { mode: 'fixed', hours: m.hours } : { mode: 'real' };
      this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO kv (k, v) VALUES ('time', ?)`, JSON.stringify(this.time));
      this.broadcast({ t: 'time', ...this.time });
      return;
    }
    if (msg.t === 'rtc') {                          // voice chat signalling (WebRTC offer / answer / ICE), relayed to one player
      const m = msg as { to?: string; data?: unknown };
      if (!att.joined || typeof m.to !== 'string' || JSON.stringify(m.data ?? null).length > 20000) return;
      for (const w of this.ctx.getWebSockets()) {
        if ((w.deserializeAttachment() as Att).id === m.to) { try { w.send(JSON.stringify({ t: 'rtc', from: att.id, data: m.data })); } catch { /* gone */ } break; }
      }
      return;
    }
    if (msg.t === 'chat') {
      const text = clip((msg as { text?: string }).text, 200);
      const now = Date.now();
      att.chat = att.chat.filter((t) => now - t < 10000);
      if (!text || !att.joined) return;
      if (att.chat.length >= 5) { ws.send(JSON.stringify({ t: 'error', msg: 'Troppi messaggi: aspetta qualche secondo' })); return; }
      att.chat.push(now); ws.serializeAttachment(att);
      this.broadcast({ t: 'chat', id: att.id, name: att.name, text });
      return;
    }
    if (msg.t !== 'op') return;
    const bad = invalid(msg.op);
    if (bad) { ws.send(JSON.stringify({ t: 'error', msg: bad })); return; }
    const now = Date.now();
    att.times = att.times.filter((t) => now - t < 60000);
    if (att.times.length >= RATE) { ws.send(JSON.stringify({ t: 'error', msg: 'Troppe modifiche: aspetta un minuto' })); ws.send(JSON.stringify({ t: 'state', edits: this.edits })); return; }
    if (msg.op!.k === 'add' && this.edits.added.length >= MAX_ADDED) { ws.send(JSON.stringify({ t: 'error', msg: 'Troppi oggetti sulla mappa' })); return; }
    att.times.push(now);
    ws.serializeAttachment(att);
    this.ctx.storage.sql.exec('INSERT INTO ops (ts, name, op) VALUES (?, ?, ?)', now, `${att.name} (${att.dev || att.id})`, JSON.stringify(msg.op));
    applyOp(this.edits, msg.op!);
    this.broadcast({ t: 'op', op: msg.op, by: att.name, id: att.id }, ws);
  }

  private left(ws: WebSocket) {
    const att = ws.deserializeAttachment() as Att | null;
    if (att?.joined) this.broadcast({ t: 'leave', id: att.id, name: att.name }, ws);
  }
  async webSocketClose(ws: WebSocket) { this.left(ws); try { ws.close(); } catch { /* already closed */ } this.online(); }
  async webSocketError(ws: WebSocket) { this.left(ws); this.online(); }
}
