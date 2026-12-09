/**
 * The player's own day/night choice, from the symbol beside the HUD clock (and the O key):
 * the shared cycle, fixed day, or fixed night, in that order. It is a local viewing
 * preference kept in localStorage: it never changes the shared time for other players
 * (the admin still sets that for everybody, Y / the phone ☀ button).
 */
export type TimePreference = 'auto' | 'day' | 'night';

const STORE = 'sanpietro-time-mode';

export const TIME_MODES: Record<TimePreference, { icon: string; label: string; hours: number | null }> = {
  auto: { icon: '🌓', label: 'Ciclo automatico', hours: null },
  day: { icon: '☀️', label: 'Giorno', hours: 11 },
  night: { icon: '🌙', label: 'Notte', hours: 22 },
};

export function loadTimePreference(s: Pick<Storage, 'getItem'> = localStorage): TimePreference {
  try {
    const v = s.getItem(STORE);
    return v === 'day' || v === 'night' ? v : 'auto';
  } catch { return 'auto'; }
}

export function storeTimePreference(mode: TimePreference, s: Pick<Storage, 'setItem'> = localStorage) {
  try { s.setItem(STORE, mode); } catch { /* private mode: the choice lasts for this session */ }
}

export function nextTimePreference(mode: TimePreference): TimePreference {
  return mode === 'auto' ? 'day' : mode === 'day' ? 'night' : 'auto';
}

/** the fixed hour a preference asks for, or null to follow the shared time */
export const preferenceHours = (mode: TimePreference): number | null => TIME_MODES[mode].hours;

/**
 * Move `current` hours toward `target` along the shorter way round the clock, easing out,
 * so switching day/night is a short sunset/dawn instead of a jump. Snaps when close.
 */
export function blendHours(current: number, target: number, dt: number): number {
  if (!Number.isFinite(current) || !Number.isFinite(target) || !Number.isFinite(dt) || dt <= 0) return current;
  const delta = ((target - current + 36) % 24) - 12;   // -12..12, the shorter way
  if (Math.abs(delta) < 0.01) return ((target % 24) + 24) % 24;
  const step = delta * (1 - Math.exp(-dt * 2.2));
  return (((current + step) % 24) + 24) % 24;
}
