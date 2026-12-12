import { beforeAll, describe, expect, it } from 'vitest';
import { cleanIce, hasRelay, STUN, TURN_REUSE_MS, TURN_TTL_S, TurnMinter } from '../src/ice';

const RELAY = [
  { urls: ['stun:stun.cloudflare.com:3478'] },
  { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'u1', credential: 'c1' },
];

describe('cleanIce', () => {
  it('keeps well-formed STUN and TURN entries, a relay only with its credentials', () => {
    expect(cleanIce(RELAY)).toEqual(RELAY);
    expect(cleanIce([{ urls: 'stun:stun.l.google.com:19302' }])).toEqual([{ urls: ['stun:stun.l.google.com:19302'] }]);
    expect(cleanIce([{ urls: ['turn:turn.cloudflare.com:3478'] }])).toEqual([]);            // no credentials
    expect(cleanIce([{ urls: ['http://evil.example'] }, { urls: ['turn:x:1 onerror'] }, null, 'x'])).toEqual([]);
    expect(cleanIce('nope')).toEqual([]);
    expect(cleanIce(Array(20).fill(RELAY[0]))).toHaveLength(8);
  });
  it('tells a list with a relay from plain STUN', () => {
    expect(hasRelay(cleanIce(RELAY))).toBe(true);
    expect(hasRelay(STUN)).toBe(false);
  });
});

describe('TurnMinter', () => {
  const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  it('without a key: plain STUN, Cloudflare never asked', async () => {
    let asked = 0;
    const m = new TurnMinter(undefined, undefined, () => { asked++; return ok({ iceServers: RELAY }); });
    expect(await m.servers()).toEqual(STUN);
    expect(asked).toBe(0);
  });
  it('mints with the key, 4 h credentials, one set reused for an hour', async () => {
    let t = 1_000_000, asked = 0, seen: { url: string; init: RequestInit } | undefined;
    const m = new TurnMinter('key-id', 'api-token', (url, init) => { asked++; seen = { url, init }; return ok({ iceServers: RELAY }); }, () => t);
    expect(hasRelay(await m.servers())).toBe(true);
    expect(seen!.url).toBe('https://rtc.live.cloudflare.com/v1/turn/keys/key-id/credentials/generate-ice-servers');
    expect((seen!.init.headers as Record<string, string>).Authorization).toBe('Bearer api-token');
    expect(JSON.parse(seen!.init.body as string)).toEqual({ ttl: TURN_TTL_S });
    t += TURN_REUSE_MS - 1;
    await m.servers();
    expect(asked).toBe(1);
    t += 2;
    await m.servers();
    expect(asked).toBe(2);
  });
  it('Cloudflare failing or answering without a relay: STUN, and not asked again for a minute', async () => {
    let t = 0, asked = 0;
    const answers = [() => Promise.reject(new Error('down')), () => ok({ iceServers: [RELAY[0]] }), () => ok({ iceServers: RELAY })];
    const m = new TurnMinter('k', 't', () => answers[asked++](), () => t);
    expect(await m.servers()).toEqual(STUN);
    t += 30_000;
    expect(await m.servers()).toEqual(STUN);
    expect(asked).toBe(1);
    t += 31_000;
    expect(await m.servers()).toEqual(STUN);               // answered, but no relay in it
    t += 61_000;
    expect(hasRelay(await m.servers())).toBe(true);
    expect(asked).toBe(3);
  });
  it('a refused key (401): STUN', async () => {
    const m = new TurnMinter('k', 'bad', () => Promise.resolve(new Response('{"error":"unauthorized"}', { status: 401 })));
    expect(await m.servers()).toEqual(STUN);
  });
});

// Sync asks over its WebSocket: a socket that records what is sent and lets the test answer
class FakeSocket {
  static last: FakeSocket;
  sent: string[] = [];
  binaryType = '';
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) { FakeSocket.last = this; }
  send(m: string) { this.sent.push(m); }
  close() {}
}

describe('Sync.iceServers', () => {
  beforeAll(() => {
    Object.assign(globalThis, {
      WebSocket: FakeSocket,
      localStorage: { getItem: () => null, setItem: () => {} },
    });
  });
  const connected = async () => {
    const { Sync } = await import('../src/sync');
    const s = new Sync('ws://localhost:8788/ws', () => 'tester', () => 'dev');
    FakeSocket.last.onopen!();
    return { s, ws: FakeSocket.last };
  };
  it('asks over the connection and takes the answer, relay included', async () => {
    const { s, ws } = await connected();
    const p = s.iceServers();
    expect(JSON.parse(ws.sent.at(-1)!)).toEqual({ t: 'ice' });
    ws.onmessage!({ data: JSON.stringify({ t: 'ice', iceServers: RELAY }) });
    expect(await p).toEqual(RELAY);
  });
  it('a malformed answer or no answer: the STUN pair', async () => {
    const { s, ws } = await connected();
    const p = s.iceServers();
    ws.onmessage!({ data: JSON.stringify({ t: 'ice', iceServers: [{ urls: 'javascript:alert(1)' }] }) });
    expect(await p).toEqual(STUN);
    expect(await s.iceServers(20)).toEqual(STUN);            // an older server never answers
  });
  it('not connected: the STUN pair without asking', async () => {
    const { Sync } = await import('../src/sync');
    const s = new Sync('ws://localhost:8788/ws', () => 'tester', () => 'dev');
    expect(await s.iceServers()).toEqual(STUN);
    expect(FakeSocket.last.sent).toEqual([]);
  });
});
