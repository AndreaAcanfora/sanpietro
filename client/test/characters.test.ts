import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import { CHARACTERS, DEFAULT_CHARACTER, characterById, storeCharacter, storedCharacter } from '../src/characters';

const DIR = new URL('../public/characters/', import.meta.url);
const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
/** the JSON chunk of a GLB */
const gltf = (f: string) => { const b = readFileSync(new URL(f, DIR)); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()); };

describe('characters', () => {
  it('unknown or missing ids get the default', () => {
    expect(characterById(undefined).id).toBe(DEFAULT_CHARACTER);
    expect(characterById('<img onerror=x>').id).toBe(DEFAULT_CHARACTER);
    expect(characterById('pescatore').name).toBe('Pescatore');
  });

  it('the choice is remembered; nothing chosen yet reads as null', () => {
    const s = memory();
    expect(storedCharacter(s)).toBeNull();
    storeCharacter('escursionista', s);
    expect(storedCharacter(s)).toBe('escursionista');
    s.setItem('sanpietro-character', 'removed-one');
    expect(storedCharacter(s)).toBeNull();
  });

  it('ids are unique and safe in HTML and URLs', () => {
    expect(new Set(CHARACTERS.map((c) => c.id)).size).toBe(CHARACTERS.length);
    for (const c of CHARACTERS) expect(c.id).toMatch(/^[a-z]{1,24}$/);
  });

  it.each(CHARACTERS.map((c) => [c.id, c]))('%s: models, picture, rig and clips', (_, c) => {
    expect(existsSync(new URL(`${c.id}.jpg`, DIR))).toBe(true);
    for (const f of [c.lite, c.hd]) {
      const g = gltf(f);
      expect(g.animations.map((a: { name: string }) => a.name).sort()).toEqual(['run', 'walk']);
      const names = g.nodes.map((n: { name?: string }) => n.name);
      for (const bone of ['Hips', 'LeftFoot', 'RightFoot', 'Head']) expect(names).toContain(bone);
    }
  });
});
