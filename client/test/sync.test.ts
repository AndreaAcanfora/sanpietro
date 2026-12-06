import { describe, expect, it } from 'vitest';
import { adminKeyFor, esc } from '../src/sync';

const OFFICIAL = 'wss://sync.example/ws';

describe('admin key', () => {
  it('is sent only to the server it was stored for', () => {
    const stored = JSON.stringify({ [OFFICIAL]: 'k1', 'ws://localhost:8788/ws': 'k2' });
    expect(adminKeyFor(stored, OFFICIAL, OFFICIAL)).toBe('k1');
    expect(adminKeyFor(stored, 'ws://localhost:8788/ws', OFFICIAL)).toBe('k2');
    expect(adminKeyFor(stored, 'wss://elsewhere.example/ws', OFFICIAL)).toBeUndefined();
  });
  it('treats a bare key from older versions as the official server key', () => {
    expect(adminKeyFor('k1', OFFICIAL, OFFICIAL)).toBe('k1');
    expect(adminKeyFor('k1', 'wss://elsewhere.example/ws', OFFICIAL)).toBeUndefined();
    expect(adminKeyFor('k1', 'wss://elsewhere.example/ws', undefined)).toBeUndefined();
  });
  it('ignores empty or broken storage', () => {
    expect(adminKeyFor(null, OFFICIAL, OFFICIAL)).toBeUndefined();
    expect(adminKeyFor(JSON.stringify({ [OFFICIAL]: 5 }), OFFICIAL, OFFICIAL)).toBeUndefined();
  });
});

describe('esc', () => {
  it('turns markup from the network into text', () => {
    expect(esc('<img src=x onerror=alert(1)>')).toBe('&#60;img src=x onerror=alert(1)&#62;');
    expect(esc(`a & "b" 'c'`)).toBe('a &#38; &#34;b&#34; &#39;c&#39;');
    expect(esc(undefined)).toBe('');
  });
});
