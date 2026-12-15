/**
 * The update notes, all of them: the desktop pause menu's Aggiornamenti tab shows the
 * whole history (updates-history.ts, generated from git by scripts/updates_history.py),
 * the in-game banner for a deploy that lands while playing shows only the latest note,
 * and at login the player sees every note that appeared since their last login
 * (version.ts keeps the seen marker in localStorage).
 *
 * client/whatsnew.json holds only the latest notes, for the banner; a note added there
 * shows here at once under "Ultimo aggiornamento", and gets its date in the history the
 * next time scripts/updates_history.py runs after the commit that added it.
 */
import whatsnew from '../whatsnew.json';
import { UPDATES_HISTORY, type UpdateEntry } from './updates-history';

export type { UpdateEntry };
/** A history entry, or a current note the dated history does not have yet (date null). */
export type MaybeDatedEntry = { date: string | null; note: string };

/** A note's identity: its text, whitespace and case folded, so rewording the spacing
 *  in whatsnew.json does not make an old note look new again. */
export function noteKey(note: string): string {
  return note.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** The notes of the running build, newest first, as whatsnew.json lists them. */
export const CURRENT_NOTES: string[] = (whatsnew.notes ?? []).filter((n) => typeof n === 'string' && n.trim());

/**
 * Every known note, newest first: the running build's notes that the dated history does
 * not have yet (date null, they are the latest update), then the history itself.
 * Duplicates by noteKey keep their first, newest, occurrence.
 */
export function allEntries(current: readonly string[] = CURRENT_NOTES,
  history: readonly UpdateEntry[] = UPDATES_HISTORY): MaybeDatedEntry[] {
  const dated = new Set(history.map((e) => noteKey(e.note)));
  const fresh = current.filter((n) => n.trim() && !dated.has(noteKey(n)))
    .map((note) => ({ date: null, note: note.trim() }));
  const seen = new Set<string>();
  return [...fresh, ...history].filter((e) => {
    const k = noteKey(e.note);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno',
  'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

/** '2026-12-15' -> '15 dicembre 2026', parsed by hand so no timezone shifts the day. */
export function formatDateIt(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

export interface UpdateGroup { date: string | null; label: string; notes: string[] }

/** Entries grouped by their day, newest day first, order inside a day kept. */
export function groupUpdates(entries: readonly MaybeDatedEntry[]): UpdateGroup[] {
  const groups: UpdateGroup[] = [];
  for (const e of entries) {
    const last = groups[groups.length - 1];
    if (last && last.date === e.date) last.notes.push(e.note);
    else groups.push({ date: e.date, label: e.date ? formatDateIt(e.date) : 'Ultimo aggiornamento', notes: [e.note] });
  }
  return groups;
}

/** Was this note already seen? The seen keys may hold the banner's truncated copy of a
 *  note (cleanNotes caps at 120 chars), which is a prefix of the full text. */
export function noteSeen(note: string, seen: ReadonlySet<string>): boolean {
  const k = noteKey(note);
  if (seen.has(k)) return true;
  for (const s of seen) if (s.length >= 40 && k.startsWith(s)) return true;
  return false;
}

/** The entries the player has not seen yet, newest first. */
export function unseenEntries<T extends { note: string }>(entries: readonly T[], seen: readonly string[]): T[] {
  const set = new Set(seen);
  return entries.filter((e) => !noteSeen(e.note, set));
}

/**
 * What to show at login. `seen` is the marker from the last login (null: never logged
 * in on this device); `legacy` means the old whats-new panel was shown before this
 * marker existed, so the player is not new and must not be flooded with the whole
 * history: nothing now, everything counts as seen. A first login ever shows only the
 * latest note, for the same reason.
 */
export function loginNews<T extends { note: string }>(entries: readonly T[],
  seen: readonly string[] | null, legacy: boolean): { show: T[]; first: boolean } {
  if (seen === null && !legacy) return { show: entries.slice(0, 1), first: true };
  if (seen === null) return { show: [], first: false };
  return { show: unseenEntries(entries, seen), first: false };
}

/** The marker after showing: every known note counts as seen, older keys kept (a note
 *  dropped from whatsnew.json must not come back as new), capped so it cannot grow forever. */
export function markAllSeen(entries: readonly { note: string }[], seen: readonly string[] = []): string[] {
  return [...new Set([...entries.map((e) => noteKey(e.note)), ...seen])].slice(0, 1000);
}

/** The one note the online banner shows: the newest of the incoming build. */
export function latestNote(notes: readonly string[]): string | undefined {
  return notes.find((n) => typeof n === 'string' && n.trim())?.trim();
}

/** Fill the Aggiornamenti tab: the whole history, grouped by day, with the total count. */
export function renderUpdates(el: HTMLElement, current: readonly string[] = CURRENT_NOTES): number {
  const entries = allEntries(current);
  const groups = groupUpdates(entries);
  el.replaceChildren();
  const head = document.createElement('div');
  head.className = 'upd-head';
  const title = document.createElement('h2');
  title.textContent = 'Aggiornamenti';
  const count = document.createElement('p');
  count.className = 'upd-count';
  const days = groups.filter((g) => g.date).length;
  count.textContent = `${entries.length} modifiche${days ? `, dal ${formatDateIt(groups[groups.length - 1].date!)} a oggi` : ''}. Scorri per vederle tutte, dalle più recenti alle più vecchie.`;
  head.append(title, count);
  el.appendChild(head);
  for (const g of groups) {
    const section = document.createElement('section');
    section.className = 'upd-day';
    const h = document.createElement('h3');
    h.textContent = g.label;
    const ul = document.createElement('ul');
    for (const note of g.notes) {
      const li = document.createElement('li');
      li.textContent = note;
      ul.appendChild(li);
    }
    section.append(h, ul);
    el.appendChild(section);
  }
  return entries.length;
}
