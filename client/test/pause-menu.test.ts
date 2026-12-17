import { describe, expect, it } from 'vitest';
import { isPauseTab, nextPauseTab, PAUSE_TABS } from '../src/pause-menu';

describe('pause menu tabs', () => {
  it('keeps the topics in the order the tab row shows them, Gara after Partita', () => {
    expect(PAUSE_TABS).toEqual(['game', 'race', 'keys', 'pad', 'audio', 'graphics', 'server', 'updates']);
  });

  it('recognises only the real tabs', () => {
    expect(isPauseTab('keys')).toBe(true);
    expect(isPauseTab('map')).toBe(false);
    expect(isPauseTab(null)).toBe(false);
    expect(isPauseTab(undefined)).toBe(false);
  });

  it('walks the row with the arrow keys and wraps at both ends', () => {
    expect(nextPauseTab('game', 1)).toBe('race');
    expect(nextPauseTab('server', 1)).toBe('updates');
    expect(nextPauseTab('updates', 1)).toBe('game');
    expect(nextPauseTab('game', -1)).toBe('updates');
    expect(nextPauseTab('pad', -1)).toBe('keys');
  });

  it('skips a hidden tab (Gara with no race on) when walking the row', () => {
    const visible = PAUSE_TABS.filter((t) => t !== 'race');
    expect(nextPauseTab('game', 1, visible)).toBe('keys');
    expect(nextPauseTab('keys', -1, visible)).toBe('game');
    expect(nextPauseTab('server', 1, visible)).toBe('updates');
  });

  it('skips Aggiornamenti on touch, where the tab does not exist', () => {
    const visible = PAUSE_TABS.filter((t) => t !== 'race' && t !== 'updates');
    expect(nextPauseTab('server', 1, visible)).toBe('game');
    expect(nextPauseTab('game', -1, visible)).toBe('server');
  });
});
