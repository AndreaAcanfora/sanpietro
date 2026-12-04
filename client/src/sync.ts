import type { Edits, Op } from './edits';

/**
 * Connection to the shared world server (server/, Cloudflare). Reconnects with backoff; the server sends the full
 * state on every (re)connection, then single operations. Later the same socket will carry the multiplayer.
 */
export class Sync {
  online = 0;
  connected = false;
  onState?: (e: Edits) => void;
  onOp?: (op: Op, by: string) => void;
  onStatus?: () => void;
  onError?: (msg: string) => void;
  private ws?: WebSocket;
  private retry = 1000;
  private queue: string[] = [];

  constructor(private url: string, private name: () => string) { this.connect(); }

  private connect() {
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true; this.retry = 1000;
      ws.send(JSON.stringify({ t: 'hello', name: this.name() }));
      for (const m of this.queue.splice(0)) ws.send(m);
      this.onStatus?.();
    };
    ws.onmessage = (ev) => {
      let m: { t: string; edits?: Edits; op?: Op; by?: string; n?: number; msg?: string };
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'state' && m.edits) this.onState?.(m.edits);
      else if (m.t === 'op' && m.op) this.onOp?.(m.op, m.by ?? '');
      else if (m.t === 'online') { this.online = m.n ?? 0; this.onStatus?.(); }
      else if (m.t === 'error') this.onError?.(m.msg ?? '');
    };
    ws.onclose = () => {
      this.connected = false; this.onStatus?.();
      setTimeout(() => this.connect(), this.retry);
      this.retry = Math.min(this.retry * 2, 30000);
    };
  }

  hello() { if (this.connected) this.ws!.send(JSON.stringify({ t: 'hello', name: this.name() })); }

  send(op: Op) {
    const m = JSON.stringify({ t: 'op', op });
    if (this.connected) this.ws!.send(m); else this.queue.push(m);
  }
}
