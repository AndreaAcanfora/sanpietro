/**
 * Private servers ("rooms"): everybody starts on the global server; from the bar at the top of the loading
 * screen, Nuovo server makes a private one with a code to share and Join enters a friend's by its code.
 * The code is the address and the key at once (8 letters from a 32-letter alphabet, no look-alikes), it
 * travels in the link (?room=XXXX-XXXX) and to the game server as ?room= on the WebSocket: each code is its
 * own island on the server (its own object edits, left cars and time of day), the global one is the original.
 */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // 31 letters, no I, L, O, 0, 1: read aloud without mistakes
export const ROOM_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;

/** a code as typed or pasted (spaces, dashes, lower case, a whole invite link) → the 8 letters, or null */
export function cleanRoomCode(text: string | null | undefined): string | null {
  if (!text) return null;
  const fromLink = text.match(/[?&]room=([A-Za-z0-9-]+)/)?.[1] ?? text;
  const code = fromLink.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ROOM_RE.test(code) ? code : null;
}

/** a new private server's code (crypto random: the code is also the key) */
export function newRoomCode(rand: () => number = () => crypto.getRandomValues(new Uint8Array(1))[0] / 256): string {
  let code = '';
  for (let i = 0; i < 8; i++) code += ALPHABET[Math.min(ALPHABET.length - 1, Math.floor(rand() * ALPHABET.length))];
  return code;
}

/** the code as shown to share: XXXX-XXXX */
export const showRoomCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

/** the room asked for in the address (?room=), or null for the global server */
export const roomFromSearch = (search: string) => cleanRoomCode(new URLSearchParams(search).get('room'));

/** the WebSocket address for a room (the global server when null) */
export function syncUrlForRoom(url: string, room: string | null): string {
  const u = new URL(url);
  if (room) u.searchParams.set('room', room); else u.searchParams.delete('room');
  return u.toString();
}

/** the link to invite friends into a private server (or back to the global one) */
export function inviteUrl(href: string, room: string | null): string {
  const u = new URL(href);
  if (room) u.searchParams.set('room', showRoomCode(room)); else u.searchParams.delete('room');
  u.searchParams.delete('admin');
  return u.toString();
}

export interface ServerBarDeps {
  /** the room we are in (null: global) */
  room: () => string | null;
  /** Nuovo server / Join / back to global: main decides (switch now, or reload into it) */
  onChoose: (room: string | null) => void;
  /** a line for the player (copied, wrong code…) */
  say: (msg: string) => void;
}

/**
 * The bar at the top of the loading screen: which server we are entering, Nuovo server and Join.
 * It stays over the start screen too and goes away once in the game (the pause card has the same controls).
 */
export class ServerBar {
  private el = document.createElement('div');
  private label = document.createElement('span');
  private joinBox = document.createElement('span');
  private input = document.createElement('input');

  constructor(private d: ServerBarDeps) {
    this.el.id = 'server-bar';
    const btn = (text: string, title: string, fn: () => void) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = text; b.title = title;
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      return b;
    };
    this.label.id = 'server-label';
    const copy = btn('Copia invito', 'Copia il link per far entrare gli amici in questo server', () => this.copyInvite());
    copy.id = 'server-copy';
    const global = btn('Globale', 'Torna al server globale, con tutti', () => this.d.onChoose(null));
    global.id = 'server-global';
    this.input.id = 'server-code';
    this.input.placeholder = 'Codice (es. ABCD-EFGH)';
    this.input.autocomplete = 'off';
    this.input.maxLength = 40;
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.join();
      if (e.key === 'Escape') this.joinBox.hidden = true;
    });
    const go = btn('Entra', 'Entra nel server privato con questo codice', () => this.join());
    this.joinBox.id = 'server-join';
    this.joinBox.hidden = true;
    this.joinBox.append(this.input, go);
    this.el.append(this.label,
      btn('Nuovo server', 'Crea un server privato tuo, con un codice da dare agli amici', () => this.d.onChoose(newRoomCode())),
      btn('Join', 'Entra nel server privato di un amico con il suo codice', () => {
        this.joinBox.hidden = !this.joinBox.hidden;
        if (!this.joinBox.hidden) this.input.focus();
      }),
      this.joinBox, copy, global);
    document.body.appendChild(this.el);
    this.refresh();
  }

  refresh() {
    const room = this.d.room();
    this.label.textContent = room ? `🔒 Privato ${showRoomCode(room)}` : '🌍 Server globale';
    (this.el.querySelector('#server-copy') as HTMLElement).hidden = !room;
    (this.el.querySelector('#server-global') as HTMLElement).hidden = !room;
    if (room) this.joinBox.hidden = true;
  }
  hide() { this.el.hidden = true; }
  show() { this.el.hidden = false; this.refresh(); }

  private join() {
    const code = cleanRoomCode(this.input.value);
    if (!code) { this.d.say('Codice non valido: sono 8 lettere, es. ABCD-EFGH'); this.input.focus(); return; }
    this.input.value = '';
    this.joinBox.hidden = true;
    this.d.onChoose(code);
  }
  private copyInvite() {
    const room = this.d.room();
    if (!room) return;
    const link = inviteUrl(location.href, room);
    const done = () => this.d.say(`Invito copiato: chi lo apre entra nel server ${showRoomCode(room)}`);
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(link).then(done, () => prompt('Link di invito', link));
    else prompt('Link di invito', link);
  }
}
