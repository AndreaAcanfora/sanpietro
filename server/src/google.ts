/**
 * Google sign-in, the server's side: the game gets an ID token from Google Identity Services (a JWT signed by
 * Google, RS256) and sends it to POST /auth/google. Here it is checked against Google's public keys
 * (https://www.googleapis.com/oauth2/v3/certs): signature, audience (our OAuth client id, GOOGLE_CLIENT_ID), issuer,
 * expiry. Only the account's stable id (`sub`) is kept, never the e-mail or the real name.
 * No Cloudflare imports: the game's tests run this too.
 */

export const GOOGLE_CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const LEEWAY = 300;   // seconds of clock difference accepted on iat / exp

export interface IdClaims { sub: string; aud: string; iss: string; exp: number; iat?: number; name?: string; given_name?: string }
type Jwk = JsonWebKey & { kid?: string };
/** the public key with this id, or undefined */
export type KeyLookup = (kid: string) => Promise<Jwk | undefined>;

const b64url = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};
const json = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)));

/**
 * The claims of a valid Google ID token for one of `audiences`, or the reason it is refused. `now` in seconds.
 */
export async function verifyIdToken(token: unknown, audiences: string[], keys: KeyLookup, now = Date.now() / 1000):
  Promise<{ ok: true; claims: IdClaims } | { ok: false; why: string }> {
  if (typeof token !== 'string' || token.length > 4096) return { ok: false, why: 'malformed' };
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => !/^[\w-]+$/.test(p))) return { ok: false, why: 'malformed' };
  let header: { alg?: string; kid?: string }, claims: IdClaims;
  try { header = json(parts[0]); claims = json(parts[1]); } catch { return { ok: false, why: 'malformed' }; }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return { ok: false, why: 'algorithm' };
  const jwk = await keys(header.kid);
  if (!jwk) return { ok: false, why: 'unknown key' };
  let good = false;
  try {
    const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    good = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  } catch { good = false; }
  if (!good) return { ok: false, why: 'signature' };
  if (!audiences.includes(claims.aud)) return { ok: false, why: 'audience' };
  if (!ISSUERS.includes(claims.iss)) return { ok: false, why: 'issuer' };
  if (typeof claims.exp !== 'number' || claims.exp < now - LEEWAY) return { ok: false, why: 'expired' };
  if (typeof claims.iat === 'number' && claims.iat > now + LEEWAY) return { ok: false, why: 'not yet valid' };
  if (typeof claims.sub !== 'string' || !/^[\w-]{1,64}$/.test(claims.sub)) return { ok: false, why: 'subject' };
  return { ok: true, claims };
}

/** Google's keys, fetched when needed and kept as long as Google's Cache-Control says (at least a minute) */
export function googleKeys(url = GOOGLE_CERTS, get: typeof fetch = fetch): KeyLookup {
  let cache: { keys: Jwk[]; until: number } | undefined;
  return async (kid) => {
    const find = () => cache?.keys.find((k) => k.kid === kid);
    if (cache && Date.now() < cache.until && find()) return find();
    const r = await get(url);
    if (!r.ok) return cache ? find() : undefined;
    const age = Number(r.headers.get('Cache-Control')?.match(/max-age=(\d+)/)?.[1] ?? 3600);
    const body = await r.json() as { keys?: Jwk[] };
    cache = { keys: Array.isArray(body.keys) ? body.keys : [], until: Date.now() + Math.max(60, age) * 1000 };
    return find();
  };
}

/** a player's profile as the account keeps it: the name shown in the game and the character */
export interface Profile { name: string; character: string }
/** the same characters the game's names allow (server/src/index.ts `clip`); 20 at most */
export const cleanName = (v: unknown) => (typeof v === 'string' ? v : '').replace(/[^\p{L}\p{N} _.,:;!?'"()@#&+\-]/gu, '')
  .replace(/\s+/g, ' ').trim().slice(0, 20);
/** a profile from the network, or null if it is not one (no name, a character id that cannot be one) */
export function cleanProfile(v: unknown): Profile | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const name = cleanName(o.name);
  const character = typeof o.character === 'string' && /^[a-z]{1,24}$/.test(o.character) ? o.character : '';
  return name && character ? { name, character } : null;
}

/** a new session token (sent to the game once) and the hash the server keeps of it */
export async function newSession(): Promise<{ token: string; hash: string }> {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { token, hash: await sessionHash(token) };
}
export async function sessionHash(token: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
