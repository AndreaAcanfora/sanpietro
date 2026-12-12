/**
 * The ICE servers of the voice chat (voice.ts). STUN alone cannot connect two phones behind mobile-carrier NATs, so the
 * game server can add a TURN relay: short-lived credentials minted from a Cloudflare Realtime TURN key
 * (server/src/index.ts). They go only to players connected to the server, over the WebSocket ({ t:'ice' }), never
 * through a public URL: whoever holds them can relay any traffic through the key, and beyond the free 1,000 GB a month
 * Cloudflare bills it by the gigabyte. Shared by the game and the server.
 */
export interface IceServer { urls: string | string[]; username?: string; credential?: string }

export const STUN: IceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }];

const URL_RE = /^(stun|turns?):[\w.\-[\]:]{1,200}(\?transport=(udp|tcp))?$/;
const str = (v: unknown, n: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= n;

/** ICE servers from the network: only well-formed stun:, turn: and turns: entries (at most 8, 8 urls each) */
export function cleanIce(v: unknown): IceServer[] {
  if (!Array.isArray(v)) return [];
  const out: IceServer[] = [];
  for (const s of v.slice(0, 8)) {
    if (!s || typeof s !== 'object') continue;
    const o = s as Record<string, unknown>;
    const urls = (Array.isArray(o.urls) ? o.urls : [o.urls]).filter((u): u is string => typeof u === 'string' && URL_RE.test(u)).slice(0, 8);
    if (!urls.length) continue;
    const relay = urls.some((u) => u.startsWith('turn'));
    if (relay && !(str(o.username, 256) && str(o.credential, 256))) continue;   // a relay needs its credentials
    out.push(relay ? { urls, username: o.username as string, credential: o.credential as string } : { urls });
  }
  return out;
}

/** does the list have a TURN relay (with its credentials)? */
export const hasRelay = (list: IceServer[]) => list.some((s) => (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) => u.startsWith('turn')));

/** how long minted credentials stay valid, and how long one set is handed out: whoever gets them last still has 3 h */
export const TURN_TTL_S = 4 * 3600;
export const TURN_REUSE_MS = 3600_000;
const RETRY_MS = 60_000;   // after Cloudflare failed, plain STUN for a minute before asking again

/**
 * TURN credentials minted from a Cloudflare Realtime TURN key: one set for everybody, reused for an hour, minted with a
 * 4 h lifetime; plain STUN without a key or when Cloudflare does not answer well. The key never leaves the server.
 */
export class TurnMinter {
  private cache?: { until: number; list: IceServer[] };
  private failedAt = -Infinity;
  constructor(private keyId: string | undefined, private token: string | undefined,
              private fetchFn: (url: string, init: RequestInit) => Promise<Response> = (u, i) => fetch(u, i),
              private now: () => number = () => Date.now(),
              private api = 'https://rtc.live.cloudflare.com') {}

  get configured() { return !!(this.keyId && this.token); }

  async servers(): Promise<IceServer[]> {
    if (!this.keyId || !this.token) return STUN;
    const now = this.now();
    if (this.cache && this.cache.until > now) return this.cache.list;
    if (now - this.failedAt < RETRY_MS) return STUN;
    try {
      const r = await this.fetchFn(`${this.api}/v1/turn/keys/${encodeURIComponent(this.keyId)}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: TURN_TTL_S }),
      });
      const list = r.ok ? cleanIce(((await r.json()) as { iceServers?: unknown }).iceServers) : [];
      if (!hasRelay(list)) { this.failedAt = now; return STUN; }
      this.cache = { until: now + TURN_REUSE_MS, list };
      return list;
    } catch {
      this.failedAt = now;
      return STUN;
    }
  }
}
