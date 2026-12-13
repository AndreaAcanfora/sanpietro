import { describe, expect, it } from 'vitest';
import { mapNavCancelLabel, navButtonText } from '../src/nav-hud';

describe('navigator desktop controls', () => {
  it('panel buttons carry their keyboard shortcut, since the pointer is locked on desktop', () => {
    expect(navButtonText('🚶 Cammina per me', 'J')).toBe('🚶 Cammina per me · J');
    expect(navButtonText('🤖 Autopilot ON', 'J')).toBe('🤖 Autopilot ON · J');
    expect(navButtonText('✕ Annulla', 'K')).toBe('✕ Annulla · K');
  });

  it('the map offers a clickable cancel only while a destination is active', () => {
    expect(mapNavCancelLabel({ name: 'Lungomare' })).toBe('✕ Annulla destinazione: Lungomare');
    expect(mapNavCancelLabel(null)).toBeNull();
    expect(mapNavCancelLabel(undefined)).toBeNull();
  });
});
