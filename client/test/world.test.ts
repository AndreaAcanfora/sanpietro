import { describe, expect, it } from 'vitest';
import { gridGeometry } from '../src/terrain';
import { sampleGrid } from '../src/world';

describe('sampleGrid', () => {
  const g = new Float32Array([0, 10, 20, 30]); // 2 x 2, row 0 = north
  it('returns corner values', () => {
    expect(sampleGrid(g, 2, 2, 0, 0)).toBeCloseTo(0);
    expect(sampleGrid(g, 2, 2, 1, 1)).toBeCloseTo(30, 2);
  });
  it('interpolates bilinearly', () => {
    expect(sampleGrid(g, 2, 2, 0.5, 0.5)).toBeCloseTo(15);
  });
  it('clamps outside the grid', () => {
    expect(sampleGrid(g, 2, 2, -5, -5)).toBeCloseTo(0);
  });
});

describe('gridGeometry', () => {
  const n = 5;
  const flat = new Float32Array(n * n).fill(3);
  it('builds n x n vertices plus skirts, normals up on flat ground', () => {
    const geo = gridGeometry(flat, n, n, 2, 1);
    const pos = geo.getAttribute('position');
    expect(pos.count).toBe(n * n + 4 * n);
    const nrm = geo.getAttribute('normal');
    expect(nrm.getY(0)).toBeCloseTo(1);
    expect(pos.getY(n * n)).toBeCloseTo(3 - 6);
  });
  it('subsamples with a stride', () => {
    const geo = gridGeometry(flat, n, n, 2, 4);
    expect(geo.getAttribute('position').count).toBe(4 + 4 * 2);
  });
  it('faces up', () => {
    const geo = gridGeometry(flat, n, n, 2, 1);
    const idx = geo.getIndex()!;
    const p = geo.getAttribute('position');
    const [a, b, c] = [idx.getX(0), idx.getX(1), idx.getX(2)];
    const ux = p.getX(b) - p.getX(a), uz = p.getZ(b) - p.getZ(a);
    const vx = p.getX(c) - p.getX(a), vz = p.getZ(c) - p.getZ(a);
    expect(uz * vx - ux * vz).toBeGreaterThan(0); // y of (u x v)
  });
});

import { countedRecords, fetchJSON, fetchParsed } from '../src/world';
import { retryUrl } from '../src/version';

describe('deploy-window fetches (empty bodies while a build goes live)', () => {
  const noSleep = async () => {};
  const reply = (body: BodyInit | null, status = 200) => new Response(body, { status });
  const counted = (n: number, recordBytes: number, whole = true) => {
    const buf = new ArrayBuffer(whole ? 4 + n * recordBytes : 4 + n * recordBytes - 1);
    new DataView(buf).setUint32(0, n, true);
    return buf;
  };

  it('retries an empty body with a cache-busting stamp, then succeeds', async () => {
    const urls: string[] = [];
    const bodies = [reply(''), reply(new Uint8Array(counted(2, 12)))];
    const fetchFn = (async (url: string) => { urls.push(url); return bodies.shift()!; }) as typeof fetch;
    const n = await fetchParsed('./world/lamps.bin?v=abc',
      (buf) => countedRecords(buf, 12, 'lamps.bin'), {}, { minBytes: 4, fetchFn, sleep: noSleep });
    expect(n).toBe(2);
    expect(urls).toEqual(['./world/lamps.bin?v=abc', './world/lamps.bin?v=abc&retry=1']);
  });

  it('retries a truncated counted file and a non-OK answer', async () => {
    const bodies = [reply(new Uint8Array(counted(3, 14, false))), reply('nope', 503),
      reply(new Uint8Array(counted(3, 14)))];
    const fetchFn = (async () => bodies.shift()!) as typeof fetch;
    // the parse the trees loader runs: truncated throws inside fetchParsed, so it is retried
    const n = await fetchParsed('./world/trees/1_2.bin', (b) => countedRecords(b, 14, 'trees'),
      {}, { fetchFn, sleep: noSleep });
    expect(n).toBe(3);
  });

  it('an empty JSON body is retried, not a syntax error; a lasting failure still throws', async () => {
    const bodies = [reply(''), reply('{"build":"x"}')];
    await expect(fetchJSON('./world/models.json', {},
      { fetchFn: (async () => bodies.shift()!) as typeof fetch, sleep: noSleep })).resolves.toEqual({ build: 'x' });
    await expect(fetchJSON('./world/models.json', {},
      { fetchFn: (async () => reply('')) as typeof fetch, sleep: noSleep })).rejects.toThrow(/0 bytes/);
  });

  it('countedRecords rejects empty and truncated buffers without a RangeError', () => {
    expect(() => countedRecords(new ArrayBuffer(0), 12, 'lamps.bin')).toThrow(/no record count/);
    expect(() => countedRecords(counted(2, 12, false), 12, 'lamps.bin')).toThrow(/expected 28/);
    expect(countedRecords(counted(0, 12), 12, 'lamps.bin')).toBe(0);
  });

  it('retryUrl stamps with ? or & as needed', () => {
    expect(retryUrl('./world/lamps.bin', 1)).toBe('./world/lamps.bin?retry=1');
    expect(retryUrl('./world/lamps.bin?v=abc', 2)).toBe('./world/lamps.bin?v=abc&retry=2');
  });

  it('gridGeometry from missing heights has a finite bounding sphere', () => {
    const geo = gridGeometry(new Float32Array(0), 5, 5, 2, 1);
    expect(Number.isFinite(geo.boundingSphere!.radius)).toBe(true);
    const nan = gridGeometry(new Float32Array(25).fill(NaN), 5, 5, 2, 1);
    expect(Number.isFinite(nan.boundingSphere!.radius)).toBe(true);
  });
});
