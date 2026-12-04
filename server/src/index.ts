/**
 * San Pietro 1:1 shared world server (Cloudflare Worker + one Durable Object).
 *
 * GET  /ws                       WebSocket: { t:'hello', name } then { t:'op', op } ; receives
 *                                { t:'state', edits }, { t:'op', op, by }, { t:'online', n }, { t:'error', msg }
 * GET  /state                    current edits (JSON)
 * GET  /admin/log?token=&limit=  last operations with who and when
 * POST /admin/revert?token=&name=X | &since=<op id>   drop those operations and rebuild the map for everybody
 *
 * Every operation is stored (table ops) with the player's name: the map is the fold of the log, so vandalism
 * can be reverted by name or from a point in time. Rate limit per connection; at most MAX_ADDED new objects.
 */
import { DurableObject } from 'cloudflare:workers';
import { applyOp, emptyEdits, invalid, type Edits, type Op } from '../../client/src/edits';

export interface Env { ISLAND: DurableObjectNamespace<Island>; ADMIN_TOKEN?: string }

const RATE = 40;          // operations per minute per connection
const MAX_ADDED = 5000;
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const stub = env.ISLAND.get(env.ISLAND.idFromName('island'));
    return stub.fetch(req);
  },
};

interface Att { name: string; times: number[] }

export class Island extends DurableObject<Env> {
  private edits: Edits = emptyEdits();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS ops (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, name TEXT, op TEXT)`);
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
  private online() { this.broadcast({ t: 'online', n: this.ctx.getWebSockets().length }); }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ name: 'anonimo', times: [] } satisfies Att);
      server.send(JSON.stringify({ t: 'state', edits: this.edits }));
      this.online();
      return new Response(null, { status: 101, webSocket: client });
    }
    if (url.pathname === '/state') return Response.json(this.edits, { headers: cors });
    if (url.pathname.startsWith('/admin/')) {
      if (!this.env.ADMIN_TOKEN || url.searchParams.get('token') !== this.env.ADMIN_TOKEN) return new Response('forbidden', { status: 403 });
      if (url.pathname === '/admin/log') {
        const limit = Math.min(Number(url.searchParams.get('limit') ?? 200), 5000);
        const rows = [...this.ctx.storage.sql.exec('SELECT id, ts, name, op FROM ops ORDER BY id DESC LIMIT ?', limit)];
        return Response.json(rows, { headers: cors });
      }
      if (url.pathname === '/admin/revert' && req.method === 'POST') {
        const name = url.searchParams.get('name'), since = url.searchParams.get('since');
        if (name) this.ctx.storage.sql.exec('DELETE FROM ops WHERE name = ?', name);
        else if (since) this.ctx.storage.sql.exec('DELETE FROM ops WHERE id >= ?', Number(since));
        else return new Response('name or since required', { status: 400 });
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
    if (msg.t === 'hello' && typeof msg.name === 'string') {
      att.name = msg.name.replace(/[^\p{L}\p{N} _.\-]/gu, '').slice(0, 24) || 'anonimo';
      ws.serializeAttachment(att);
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
    this.ctx.storage.sql.exec('INSERT INTO ops (ts, name, op) VALUES (?, ?, ?)', now, att.name, JSON.stringify(msg.op));
    applyOp(this.edits, msg.op!);
    this.broadcast({ t: 'op', op: msg.op, by: att.name }, ws);
  }

  async webSocketClose(ws: WebSocket) { try { ws.close(); } catch { /* already closed */ } this.online(); }
  async webSocketError() { this.online(); }
}
