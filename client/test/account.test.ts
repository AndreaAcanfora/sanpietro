import { describe, expect, it } from 'vitest';
import { askStartScreen, asProfile, cleanName, goStraightIn, httpBase, storedDraft, storedProfile, storeProfile, takeStartRequest } from '../src/profile';
import { firstName } from '../src/account';
import { cleanProfile, googleKeys, newSession, sessionHash, verifyIdToken, type KeyLookup } from '../../server/src/google';

const memory = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};

describe('the profile on this device', () => {
  it('names: trimmed, single spaces, no markup, 20 at most', () => {
    expect(cleanName('  Anna   B ')).toBe('Anna B');
    expect(cleanName('<b>Anna</b>')).toBe('bAnnab');
    expect(cleanName('Zoë Àlvarez-Núñez')).toBe('Zoë Àlvarez-Núñez');
    expect(cleanName('x'.repeat(40))).toHaveLength(20);
    expect(cleanName(42)).toBe('');
  });

  it('a returning player goes straight into the game; Esci dalla partita brings the start screen back once', () => {
    const anna = { name: 'Anna', character: 'pescatore' };
    expect(goStraightIn(anna, false, false)).toBe(true);
    expect(goStraightIn(null, false, false)).toBe(false);          // the first time: the start screen
    expect(goStraightIn(anna, true, false)).toBe(false);           // asked from the pause card
    expect(goStraightIn(anna, false, true)).toBe(false);           // ?nointro skips the start screen its own way
    const tab = memory();
    expect(takeStartRequest(tab)).toBe(false);
    askStartScreen(tab);
    expect(takeStartRequest(tab)).toBe(true);
    expect(takeStartRequest(tab)).toBe(false);                     // used up: the next reload goes straight in again
  });

  it('a profile needs a name and a known character', () => {
    expect(asProfile({ name: 'Anna', character: 'pescatore' })).toEqual({ name: 'Anna', character: 'pescatore' });
    expect(asProfile({ name: ' ', character: 'pescatore' })).toBeNull();
    expect(asProfile({ name: 'Anna', character: 'drago' })).toBeNull();
    expect(asProfile(null)).toBeNull();
  });

  it('nothing chosen: no profile; confirmed: remembered; a player from before the start screen keeps theirs', () => {
    const s = memory();
    expect(storedProfile(s)).toBeNull();
    storeProfile({ name: 'Anna', character: 'manager' }, s);
    expect(storedProfile(s)).toEqual({ name: 'Anna', character: 'manager' });
    expect(s.m.get('sanpietro-confirmed')).toBe('1');
    // name and character chosen with the old intro (no confirmation flag): confirmed already
    expect(storedProfile(memory({ 'sanpietro-name': 'Bruno', 'sanpietro-character': 'ragazzo' }))).toEqual({ name: 'Bruno', character: 'ragazzo' });
    // a character that is no longer in the game: chosen again
    expect(storedProfile(memory({ 'sanpietro-name': 'Bruno', 'sanpietro-character': 'removed-one' }))).toBeNull();
    // only a name from an older version: not a profile, but the form starts with it
    const old = memory({ 'sanpietro-name': 'Carla' });
    expect(storedProfile(old)).toBeNull();
    expect(storedDraft(old)).toEqual({ name: 'Carla' });
  });

  it('the server address from the WebSocket one', () => {
    expect(httpBase('wss://sanpietro.example.workers.dev/ws')).toBe('https://sanpietro.example.workers.dev');
    expect(httpBase('ws://localhost:8788/ws')).toBe('http://localhost:8788');
    expect(httpBase('wss://example.org/')).toBe('https://example.org');
  });
});

// ---- Google ID tokens, checked as the server checks them (server/src/google.ts) ----
const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
async function keyPair(kid: string) {
  const k = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', k.publicKey)), kid, alg: 'RS256', use: 'sig' };
  const sign = async (claims: Record<string, unknown>, header: Record<string, unknown> = { alg: 'RS256', kid, typ: 'JWT' }) => {
    const data = `${enc(header)}.${enc(claims)}`;
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k.privateKey, new TextEncoder().encode(data));
    return `${data}.${Buffer.from(sig).toString('base64url')}`;
  };
  return { jwk, sign };
}
const AUD = '1234-test.apps.googleusercontent.com';
const NOW = 1_800_000_000;
const good = { iss: 'https://accounts.google.com', aud: AUD, sub: '110169484474386276334', iat: NOW - 10, exp: NOW + 3590, given_name: 'Anna', email: 'anna@example.com' };

describe('Google sign-in on the server', async () => {
  const google = await keyPair('k1'), other = await keyPair('k2');
  const keys: KeyLookup = async (kid) => (kid === 'k1' ? google.jwk : undefined);
  const check = (t: unknown) => verifyIdToken(t, [AUD], keys, NOW);

  it('a token signed by Google for this game is accepted; only the account id is needed', async () => {
    const r = await check(await google.sign(good));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.claims.sub).toBe(good.sub);
    expect((await check(await google.sign({ ...good, iss: 'accounts.google.com' }))).ok).toBe(true);
  });

  it.each([
    ['another app', { ...good, aud: 'someone-else.apps.googleusercontent.com' }, 'audience'],
    ['another issuer', { ...good, iss: 'https://evil.example' }, 'issuer'],
    ['expired', { ...good, exp: NOW - 3600 }, 'expired'],
    ['issued in the future', { ...good, iat: NOW + 3600 }, 'not yet valid'],
    ['no account id', { ...good, sub: undefined }, 'subject'],
  ])('refused: %s', async (_, claims, why) => {
    expect(await check(await google.sign(claims))).toEqual({ ok: false, why });
  });

  it('refused: forged or broken tokens', async () => {
    // signed by another key under Google's key id
    const forged = (await other.sign(good, { alg: 'RS256', kid: 'k1' }));
    expect(await check(forged)).toEqual({ ok: false, why: 'signature' });
    // the claims changed after signing
    const t = (await google.sign(good)).split('.');
    expect(await check(`${t[0]}.${enc({ ...good, sub: '1' })}.${t[2]}`)).toEqual({ ok: false, why: 'signature' });
    expect(await check(await other.sign(good))).toEqual({ ok: false, why: 'unknown key' });
    expect(await check(`${enc({ alg: 'none', kid: 'k1' })}.${enc(good)}.`)).toEqual({ ok: false, why: 'malformed' });
    expect(await check(`${enc({ alg: 'HS256', kid: 'k1' })}.${enc(good)}.${enc('x')}`)).toEqual({ ok: false, why: 'algorithm' });
    for (const bad of [undefined, 42, '', 'a.b', 'a.b.c.d', 'x'.repeat(5000)]) expect((await check(bad)).ok).toBe(false);
  });

  it("Google's keys are fetched once and kept as Cache-Control says", async () => {
    let calls = 0;
    const get = (async () => { calls++; return new Response(JSON.stringify({ keys: [google.jwk] }), { headers: { 'Cache-Control': 'public, max-age=20000' } }); }) as typeof fetch;
    const lookup = googleKeys('https://keys.test/certs', get);
    expect((await lookup('k1'))?.n).toBe(google.jwk.n);
    expect(await lookup('k1')).toBeDefined();
    expect(calls).toBe(1);
    expect(await lookup('rotated')).toBeUndefined();     // an unknown id: looked up again (Google rotates keys)
    expect(calls).toBe(2);
  });

  it('profiles from the network are checked; sessions are random and kept as a hash', async () => {
    expect(cleanProfile({ name: ' Anna ', character: 'pescatore', extra: 1 })).toEqual({ name: 'Anna', character: 'pescatore' });
    expect(cleanProfile({ name: 'Anna', character: '../x' })).toBeNull();
    expect(cleanProfile({ name: '', character: 'pescatore' })).toBeNull();
    const a = await newSession(), b = await newSession();
    expect(a.token).toMatch(/^[0-9a-f]{64}$/);
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toBe(await sessionHash(a.token));
    expect(a.hash).not.toContain(a.token);
  });

  it('the game reads only the first name from the token, to say who is signed in', async () => {
    expect(firstName(await google.sign(good))).toBe('Anna');
    expect(firstName('nonsense')).toBe('');
  });
});
