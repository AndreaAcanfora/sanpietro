import { describe, expect, it } from 'vitest';
import { isNewerBuild, reloadUrl, worldUrl } from '../src/version';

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
