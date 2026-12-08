import { CHARACTERS } from './characters';

/**
 * The player's profile: the name shown above the character and in the chat, and the character. Chosen on the start
 * screen (start.ts) and confirmed there, kept in the browser and, when signed in with Google, in the account on
 * the server (account.ts), so it follows the player to other devices. It does not change during a game.
 */
export interface Profile { name: string; character: string }

type Get = Pick<Storage, 'getItem'>;
type Set = Pick<Storage, 'setItem'>;
const NAME = 'sanpietro-name';             // the same keys as before the start screen: a returning player keeps both
const CHARACTER = 'sanpietro-character';
const CONFIRMED = 'sanpietro-confirmed';

/** a name as the game shows it: letters, digits, a little punctuation, single spaces, 20 at most (as the server) */
export const cleanName = (v: unknown) => (typeof v === 'string' ? v : '').replace(/[^\p{L}\p{N} _.,:;!?'"()@#&+\-]/gu, '')
  .replace(/\s+/g, ' ').trim().slice(0, 20);
export const isCharacter = (id: unknown): id is string => CHARACTERS.some((c) => c.id === id);
/** a whole profile (a name and a known character), or null */
export function asProfile(v: unknown): Profile | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const name = cleanName(o.name);
  return name && isCharacter(o.character) ? { name, character: o.character } : null;
}

/** what this browser remembers: the name and character typed or picked (maybe not confirmed yet) */
export function storedDraft(s: Get = localStorage): Partial<Profile> {
  const name = cleanName(s.getItem(NAME)), character = s.getItem(CHARACTER);
  return { ...(name ? { name } : {}), ...(isCharacter(character) ? { character } : {}) };
}
/**
 * The profile confirmed on this device, or null: a player from before the start screen, with a name and a character
 * already chosen, counts as confirmed.
 */
export function storedProfile(s: Get = localStorage): Profile | null {
  const p = asProfile(storedDraft(s));
  return p && (s.getItem(CONFIRMED) === '1' || s.getItem(CONFIRMED) === null) ? p : null;
}
export function storeProfile(p: Profile, s: Set = localStorage) {
  s.setItem(NAME, p.name);
  s.setItem(CHARACTER, p.character);
  s.setItem(CONFIRMED, '1');
}

/**
 * A returning player (a profile confirmed on this device) goes straight into the game, with no start screen.
 * "Esci dalla partita" on the pause card asks for the start screen once, to change name or character there:
 * the request lives in sessionStorage (this tab) and is used up by the next load.
 */
const SHOW_START = 'sanpietro-show-start';
export function askStartScreen(s: Set = sessionStorage) { s.setItem(SHOW_START, '1'); }
export function takeStartRequest(s: Pick<Storage, 'getItem' | 'removeItem'> = sessionStorage): boolean {
  const asked = s.getItem(SHOW_START) === '1';
  s.removeItem(SHOW_START);
  return asked;
}
/** straight into the game: a confirmed profile, no request for the start screen, not ?nointro (which skips it anyway) */
export const goStraightIn = (profile: Profile | null, startAsked: boolean, nointro: boolean) => !!profile && !startAsked && !nointro;

/** the HTTP address of the game server from its WebSocket one (wss://host/ws → https://host) */
export function httpBase(ws: string): string {
  return ws.replace(/^ws(s?):\/\//, 'http$1://').replace(/\/ws\/?$/, '').replace(/\/$/, '');
}
