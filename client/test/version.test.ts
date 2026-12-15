import { describe, expect, it } from 'vitest';
import { bannerLines, cleanNotes, isNewerBuild, reloadUrl, worldKey, worldUrl } from '../src/version';

describe('isNewerBuild', () => {
  it('a different published build is newer', () => {
    expect(isNewerBuild('abc123', 'def456')).toBe(true);
  });

  it('the same build is not newer', () => {
    expect(isNewerBuild('abc123', 'abc123')).toBe(false);
  });

  it('a dev build never updates, and junk from the network is ignored', () => {
    expect(isNewerBuild('dev', 'def456')).toBe(false);
    expect(isNewerBuild('abc123', undefined)).toBe(false);
    expect(isNewerBuild('abc123', '')).toBe(false);
    expect(isNewerBuild('abc123', 42)).toBe(false);
  });
});

describe('reloadUrl', () => {
  it('sets the version parameter and keeps the private-server invite', () => {
    expect(reloadUrl('https://example.github.io/sanpietro/?room=ABCD-EFGH', 'def456'))
      .toBe('https://example.github.io/sanpietro/?room=ABCD-EFGH&v=def456');
  });

  it('replaces an older version parameter instead of stacking them', () => {
    expect(reloadUrl('https://example.github.io/sanpietro/?v=abc123', 'def456'))
      .toBe('https://example.github.io/sanpietro/?v=def456');
  });
});

describe('worldUrl', () => {
  it('pins a same-named world asset to the running build', () => {
    expect(worldUrl('./world/models/bar_napoleone_palazzo.glb', 'abc123'))
      .toBe('./world/models/bar_napoleone_palazzo.glb?v=abc123');
  });
  it('dev builds keep the plain address', () => {
    expect(worldUrl('./world/hero.json', 'dev')).toBe('./world/hero.json');
  });
});

describe('world files by their fingerprint', () => {
  const table = { 'world/models/bar.glb': 'a1b2c3d4e5f6', 'world/terrain/12_3.bin': '0123456789ab' };
  it('asks for a listed file by its content, whatever form the address takes', () => {
    expect(worldUrl('./world/models/bar.glb', 'abc123', table)).toBe('./world/models/bar.glb?h=a1b2c3d4e5f6');
    expect(worldUrl('https://x.github.io/sanpietro/world/terrain/12_3.bin', 'abc123', table))
      .toBe('https://x.github.io/sanpietro/world/terrain/12_3.bin?h=0123456789ab');
    expect(worldUrl('world/models/bar.glb?x=1', 'abc123', table)).toBe('world/models/bar.glb?x=1&h=a1b2c3d4e5f6');
  });
  it('stamps a file missing from the list with the build, and never stamps twice', () => {
    expect(worldUrl('./world/hero.json', 'abc123', table)).toBe('./world/hero.json?v=abc123');
    expect(worldUrl('./world/models/bar.glb?h=a1b2c3d4e5f6', 'abc123', table)).toBe('./world/models/bar.glb?h=a1b2c3d4e5f6');
    expect(worldUrl('./world/hero.json?v=abc123', 'abc123', table)).toBe('./world/hero.json?v=abc123');
    expect(worldUrl('./world/models/bar.glb', 'dev', table)).toBe('./world/models/bar.glb');
    expect(worldUrl('./assets/index-1.js', 'abc123', table)).toBe('./assets/index-1.js');
    // the other published folders too: the characters, the textures, the boats...
    expect(worldUrl('./characters/pescatore.glb', 'abc123', { 'characters/pescatore.glb': 'ffffffffffff' })).toBe('./characters/pescatore.glb?h=ffffffffffff');
    expect(worldUrl('/sanpietro/textures/porfido.jpg', 'abc123', table)).toBe('/sanpietro/textures/porfido.jpg?v=abc123');
    expect(worldKey('https://x.github.io/sanpietro/world/a/b.bin?h=1#z')).toBe('world/a/b.bin');
  });
});

describe('whats new notes', () => {
  it('cleans notes from the network', () => {
    expect(cleanNotes([' Elicottero ', '', 42, null])).toEqual(['Elicottero']);
    expect(cleanNotes('nope')).toEqual([]);
    expect(cleanNotes(Array(9).fill('x'))).toHaveLength(5);
  });
  it('banner shows the news', () => {
    expect(bannerLines(['Elicottero in prima persona'])).toEqual(
      ['✨ Nuovo aggiornamento', '• Elicottero in prima persona', 'Tocca per aggiornare']);
  });
});
