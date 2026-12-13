import { describe, expect, it } from 'vitest';
import { isPauseTab, nextPauseTab, PAUSE_TABS } from '../src/pause-menu';

describe('pause menu tabs', () => {
  it('keeps the five topics in the order the tab row shows them', () => {
    expect(PAUSE_TABS).toEqual(['game', 'keys', 'pad', 'graphics', 'server']);
  });

  it('recognises only the real tabs', () => {
    expect(isPauseTab('keys')).toBe(true);
    expect(isPauseTab('map')).toBe(false);
    expect(isPauseTab(null)).toBe(false);
    expect(isPauseTab(undefined)).toBe(false);
  });

  it('walks the row with the arrow keys and wraps at both ends', () => {
    expect(nextPauseTab('game', 1)).toBe('keys');
    expect(nextPauseTab('server', 1)).toBe('game');
    expect(nextPauseTab('game', -1)).toBe('server');
    expect(nextPauseTab('pad', -1)).toBe('keys');
  });
});
