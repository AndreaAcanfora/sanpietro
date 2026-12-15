import { describe, expect, it } from 'vitest';
import {
  allEntries, formatDateIt, groupUpdates, latestNote, loginNews, markAllSeen, noteKey, unseenEntries,
} from '../src/updates';
import { bannerLines } from '../src/version';

const HISTORY = [
  { date: '2026-12-15', note: 'Elicottero: gira con lui' },
  { date: '2026-12-15', note: 'NPC: corsie personali' },
  { date: '2026-12-14', note: 'Banner aggiornamento con le novità' },
];

describe('update history', () => {
  it('puts current notes the history lacks on top, undated, and deduplicates', () => {
    const entries = allEntries(['Nuova sezione Aggiornamenti', 'Elicottero: gira con lui'], HISTORY);
    expect(entries.map((e) => e.note)).toEqual([
      'Nuova sezione Aggiornamenti', 'Elicottero: gira con lui', 'NPC: corsie personali',
      'Banner aggiornamento con le novità',
    ]);
    expect(entries[0].date).toBeNull();
  });

  it('groups by day, newest first, with Italian dates', () => {
    const groups = groupUpdates(allEntries(['Nuova sezione Aggiornamenti'], HISTORY));
    expect(groups.map((g) => g.label)).toEqual(['Ultimo aggiornamento', '15 dicembre 2026', '14 dicembre 2026']);
    expect(groups[1].notes).toHaveLength(2);
    expect(formatDateIt('2026-11-29')).toBe('29 novembre 2026');
    expect(formatDateIt('junk')).toBe('junk');
  });

  it('the shipped history is dated, deduplicated and newest first', () => {
    const entries = allEntries();
    expect(entries.length).toBeGreaterThan(20);
    const keys = entries.map((e) => noteKey(e.note));
    expect(new Set(keys).size).toBe(keys.length);
    const dates = entries.map((e) => e.date).filter(Boolean) as string[];
    expect(dates).toEqual([...dates].sort().reverse());
  });
});

describe('online banner and login news', () => {
  it('online, the banner shows only the latest change', () => {
    expect(latestNote(['Ultima modifica', 'Quella prima'])).toBe('Ultima modifica');
    expect(bannerLines(['Ultima modifica', 'Quella prima', 'Ancora prima'])).toEqual(
      ['✨ Nuovo aggiornamento', '• Ultima modifica', 'Tocca per aggiornare']);
  });

  it('at login, every note since the last login, newest first', () => {
    const entries = allEntries(['Nuova sezione Aggiornamenti'], HISTORY);
    const seen = markAllSeen(HISTORY.slice(2));
    const { show, first } = loginNews(entries, seen, false);
    expect(first).toBe(false);
    expect(show.map((e) => e.note)).toEqual(
      ['Nuova sezione Aggiornamenti', 'Elicottero: gira con lui', 'NPC: corsie personali']);
  });

  it('at login with nothing new, nothing is shown', () => {
    const entries = allEntries([], HISTORY);
    expect(loginNews(entries, markAllSeen(entries), false).show).toEqual([]);
    expect(unseenEntries(entries, markAllSeen(entries))).toEqual([]);
  });

  it('a first login ever shows only the latest note, not the whole history', () => {
    const entries = allEntries(['Nuova sezione Aggiornamenti'], HISTORY);
    const { show, first } = loginNews(entries, null, false);
    expect(first).toBe(true);
    expect(show.map((e) => e.note)).toEqual(['Nuova sezione Aggiornamenti']);
  });

  it('a player from before the marker is not flooded with the history', () => {
    const entries = allEntries([], HISTORY);
    expect(loginNews(entries, null, true).show).toEqual([]);
  });

  it('the note marked seen by the online banner is not new again at login', () => {
    const entries = allEntries(['Nuova sezione Aggiornamenti'], HISTORY);
    const seen = [noteKey(latestNote(['Nuova sezione Aggiornamenti', 'Elicottero: gira con lui'])!)];
    expect(loginNews(entries, seen, false).show.map((e) => e.note))
      .not.toContain('Nuova sezione Aggiornamenti');
  });

  it('a truncated banner copy in the marker still matches the full note', () => {
    const long = `Elicottero: ${'molto lungo '.repeat(20)}fine`;
    const entries = [{ date: '2026-12-15', note: long }];
    expect(unseenEntries(entries, [noteKey(long.slice(0, 120))])).toEqual([]);
  });
});
