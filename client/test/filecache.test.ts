import { createHash, webcrypto } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs helper at the repository root, no types
import { fileHashes, fingerprint } from '../../scripts/file_hashes.mjs';

describe('the fingerprints written at build', () => {
  it('cover every file of the folders, by path from the root, as the first 12 hex digits of SHA-256', () => {
    const root = mkdtempSync(join(tmpdir(), 'hashes-'));
    mkdirSync(join(root, 'world/terrain'), { recursive: true });
    writeFileSync(join(root, 'world/terrain/1_2.bin'), 'abc');
    writeFileSync(join(root, 'world/hero.json'), '[]');
    writeFileSync(join(root, 'index.html'), '<html>');
    const h = fileHashes(root, ['world', 'missing']);
    expect(Object.keys(h).sort()).toEqual(['world/hero.json', 'world/terrain/1_2.bin']);
    expect(h['world/terrain/1_2.bin']).toBe(createHash('sha256').update('abc').digest('hex').slice(0, 12));
    expect(fingerprint(Buffer.from('abc'))).toMatch(/^[0-9a-f]{12}$/);
  });
});

/** public/sw.js run in a sandbox: its events, a cache in a Map, the network a function */
function worker(net: (url: string) => { status: number; body: string }) {
  const listeners: Record<string, (e: unknown) => void> = {};
  const store = new Map<string, Response>();
  const calls: string[] = [];
  const cache = {
    match: async (k: string) => store.get(k)?.clone(),
    put: async (k: string, r: Response) => { store.set(k, r); },
    keys: async () => [...store.keys()].map((k) => new Request(k)),
    delete: async (r: Request) => store.delete(r.url),
  };
  const self = {
    location: { origin: 'https://x.github.io' },
    addEventListener: (t: string, f: (e: unknown) => void) => { listeners[t] = f; },
    skipWaiting: () => {}, clients: { claim: async () => {} },
  };
  const fetchFn = async (r: Request | string) => {
    const url = typeof r === 'string' ? r : r.url;
    calls.push(url);
    const { status, body } = net(url);
    return new Response(status === 200 ? body : null, { status });
  };
  runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'),
    { self, caches: { open: async () => cache }, fetch: fetchFn, crypto: webcrypto, URL, Request, Response, Headers, Uint8Array, Set, Array });
  /** a page request: the response, or undefined when the worker leaves it to the network */
  const get = async (url: string) => {
    let out: Promise<Response> | undefined;
    const later: Promise<unknown>[] = [];
    listeners.fetch({ request: new Request(url), respondWith: (p: Promise<Response>) => { out = p; },
      waitUntil: (p: Promise<unknown>) => { later.push(p); } });
    const text = out ? await (await out).text() : undefined;
    await Promise.all(later);                  // the copy is kept after the answer
    return text;
  };
  const message = async (data: unknown) => {
    let w: Promise<unknown> | undefined;
    listeners.message({ data, waitUntil: (p: Promise<unknown>) => { w = p; } });
    await w;
  };
  return { get, calls, store, message };
}
const fp = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 12);

describe('the service worker', () => {
  const A = 'https://x.github.io/sanpietro/world/terrain/1_2.bin';
  it('keeps a fingerprinted world file and serves it again without the network', async () => {
    const w = worker(() => ({ status: 200, body: 'tile' }));
    expect(await w.get(`${A}?h=${fp('tile')}`)).toBe('tile');
    expect(await w.get(`${A}?h=${fp('tile')}&retry=1`)).toBe('tile');     // a retry stamp: the same file
    expect(w.calls.length).toBe(1);
    // the characters, textures, boats... are kept the same way
    expect(await w.get(`https://x.github.io/sanpietro/characters/p.glb?h=${fp('tile')}`)).toBe('tile');
    expect(w.store.size).toBe(2);
  });

  it('does not keep what does not match its fingerprint: an empty deploy-window body, an older file', async () => {
    let body = '';
    const w = worker(() => ({ status: 200, body }));
    expect(await w.get(`${A}?h=${fp('tile')}`)).toBe('');
    body = 'old tile';
    await w.get(`${A}?h=${fp('tile')}`);
    expect(w.store.size).toBe(0);
    body = 'tile';
    expect(await w.get(`${A}?h=${fp('tile')}`)).toBe('tile');
    expect(w.store.size).toBe(1);
    const n = w.calls.length;
    await w.get(`${A}?h=${fp('tile')}`);
    expect(w.calls.length).toBe(n);
  });

  it('leaves everything else to the network: the page, the code, unfingerprinted or foreign files', async () => {
    const w = worker(() => ({ status: 200, body: 'x' }));
    for (const u of ['https://x.github.io/sanpietro/', 'https://x.github.io/sanpietro/assets/index-1.js',
      `${A}?v=abc123`, `https://other.example/world/a.bin?h=${fp('x')}`, `https://x.github.io/sanpietro/assets/a.glb?h=${fp('x')}`]) {
      expect(await w.get(u)).toBeUndefined();
    }
  });

  it('forgets the files of older builds when the page says which it uses', async () => {
    const w = worker((url) => ({ status: 200, body: url.includes('1_2') ? 'a' : 'b' }));
    await w.get(`${A}?h=${fp('a')}`);
    await w.get(`https://x.github.io/sanpietro/world/terrain/3_4.bin?h=${fp('b')}`);
    expect(w.store.size).toBe(2);
    await w.message({ keep: [fp('b')] });
    expect([...w.store.keys()]).toEqual([`https://x.github.io/sanpietro/world/terrain/3_4.bin?h=${fp('b')}`]);
  });
});
