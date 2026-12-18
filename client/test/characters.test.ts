import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import { CHARACTERS, DEFAULT_CHARACTER, characterById } from '../src/characters';

const DIR = new URL('../public/characters/', import.meta.url);
/** a character file as published: Cittadino is committed base64-encoded (vite.config.ts decodes it) */
const bytes = (f: string) => existsSync(new URL(f, DIR)) ? readFileSync(new URL(f, DIR))
  : Buffer.from([1, 2, 3, 4].map((k) => existsSync(new URL(`${f}.b64.${k}`, DIR))
      ? readFileSync(new URL(`${f}.b64.${k}`, DIR), 'utf8') : '').join('')
    || readFileSync(new URL(`${f}.b64`, DIR), 'utf8'), 'base64');
/** the JSON chunk of a GLB */
const gltf = (f: string) => { const b = bytes(f); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()); };

describe('characters', () => {
  it('unknown or missing ids get the default', () => {
    expect(characterById(undefined).id).toBe(DEFAULT_CHARACTER);
    expect(characterById('<img onerror=x>').id).toBe(DEFAULT_CHARACTER);
    expect(characterById('pescatore').name).toBe('Pescatore');
    expect(characterById('cittadino').name).toBe('Cittadino');
  });

  it('ids are unique and safe in HTML and URLs', () => {
    expect(new Set(CHARACTERS.map((c) => c.id)).size).toBe(CHARACTERS.length);
    for (const c of CHARACTERS) expect(c.id).toMatch(/^[a-z]{1,24}$/);
  });

  it.each(CHARACTERS.map((c) => [c.id, c]))('%s: models, picture, rig and clips', (_, c) => {
    expect(bytes(`${c.id}.jpg`).length).toBeGreaterThan(0);
    for (const f of [c.lite, c.hd]) {
      const g = gltf(f);
      expect(g.animations.map((a: { name: string }) => a.name).sort()).toEqual(['run', 'walk']);
      const names = g.nodes.map((n: { name?: string }) => n.name);
      for (const bone of ['Hips', 'LeftFoot', 'RightFoot', 'Head']) expect(names).toContain(bone);
    }
  });
});
