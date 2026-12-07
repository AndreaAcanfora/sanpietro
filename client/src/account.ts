import { asProfile, type Profile } from './profile';

/**
 * Google sign-in (Google Identity Services, https://developers.google.com/identity/gsi/web): the player's name and
 * character are kept in their account on the game server, and come back on every device they sign in from.
 *
 * Google's button gives an ID token; the server checks it (server/src/google.ts) and answers with a session token for
 * this device, kept in the browser (per server). Then GET / PUT /profile read and save the profile. The game never
 * keeps the e-mail; the first name from the token is shown only here, next to "Esci".
 *
 * Needs the OAuth client id at build time (VITE_GOOGLE_CLIENT_ID, the same as the server's GOOGLE_CLIENT_ID) and a
 * game server: without either there is no button and the profile stays on the device.
 */
const STORE = 'sanpietro-session';
const GSI = 'https://accounts.google.com/gsi/client';

interface Session { token: string; who: string }
interface Gsi {
  initialize(o: { client_id: string; callback: (r: { credential?: string }) => void }): void;
  renderButton(el: HTMLElement, o: Record<string, unknown>): void;
  disableAutoSelect(): void;
}
const gsi = () => (window as unknown as { google?: { accounts?: { id?: Gsi } } }).google?.accounts?.id;

/** the first name in a Google ID token (read here only to say who is signed in; the server checks the token) */
export function firstName(credential: string): string {
  try {
    const b = atob(credential.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
    const p = JSON.parse(new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0))));
    return String(p.given_name ?? p.name ?? '').slice(0, 40);
  } catch { return ''; }
}

export class Account {
  /** sign-in possible here (a client id and a server) */
  readonly available: boolean;
  /** called when the account's profile arrives (sign-in, or the start of the game while signed in); null: none yet */
  onProfile?: (p: Profile | null) => void;
  /** signed in, signed out, or an error to show */
  onChange?: (message?: string) => void;
  private session?: Session;
  private script?: Promise<Gsi | undefined>;

  constructor(private base: string | undefined, private clientId: string | undefined, private storage: Storage = localStorage) {
    this.available = !!base && !!clientId;
    if (this.available) this.session = this.sessions()[base!];
  }

  get signedIn() { return !!this.session; }
  get who() { return this.session?.who ?? ''; }

  /** at the start: the profile of the account signed in on this device (and whether the session still holds) */
  async refresh(): Promise<void> {
    if (!this.session) return;
    const r = await this.call('GET', '/profile');
    if (r.status === 401) { this.forget(); this.onChange?.(); return; }
    if (r.ok) this.onProfile?.(asProfile(r.body.profile));
  }

  /** Google's button in `el` (loads Google's script the first time) */
  async button(el: HTMLElement, width = 240) {
    if (!this.available) return;
    const id = await this.load();
    if (!id) { el.textContent = 'Accesso con Google non raggiungibile'; return; }
    el.replaceChildren();
    id.renderButton(el, { type: 'standard', theme: 'filled_blue', size: 'large', shape: 'pill', text: 'signin_with', locale: 'it', width });
  }

  /** save the profile in the account (nothing if not signed in) */
  async save(p: Profile): Promise<boolean> {
    if (!this.session) return false;
    const r = await this.call('PUT', '/profile', p);
    if (r.status === 401) { this.forget(); this.onChange?.('Sessione scaduta: accedi di nuovo'); }
    return r.ok;
  }

  async signOut() {
    if (!this.session) return;
    await this.call('POST', '/auth/logout').catch(() => undefined);
    this.forget();
    gsi()?.disableAutoSelect();
    this.onChange?.();
  }

  private load(): Promise<Gsi | undefined> {
    this.script ??= new Promise((resolve) => {
      const done = () => {
        const id = gsi();
        id?.initialize({ client_id: this.clientId!, callback: (r) => { if (r.credential) void this.signIn(r.credential); } });
        resolve(id);
      };
      if (gsi()) { done(); return; }
      const s = document.createElement('script');
      s.src = GSI; s.async = true;
      s.onload = done;
      s.onerror = () => { this.script = undefined; resolve(undefined); };
      document.head.appendChild(s);
    });
    return this.script;
  }

  private async signIn(credential: string) {
    const r = await this.call('POST', '/auth/google', { credential }, false);
    if (!r.ok || typeof r.body.token !== 'string') {
      this.onChange?.(r.status === 501 ? 'Accesso con Google non attivo sul server' : 'Accesso non riuscito, riprova');
      return;
    }
    this.session = { token: r.body.token, who: firstName(credential) };
    const all = this.sessions(); all[this.base!] = this.session;
    this.storage.setItem(STORE, JSON.stringify(all));
    this.onChange?.();
    this.onProfile?.(asProfile(r.body.profile));
  }

  private forget() {
    this.session = undefined;
    const all = this.sessions(); delete all[this.base!];
    this.storage.setItem(STORE, JSON.stringify(all));
  }

  private sessions(): Record<string, Session> {
    try {
      const v = JSON.parse(this.storage.getItem(STORE) ?? '{}');
      return v && typeof v === 'object' ? v : {};
    } catch { return {}; }
  }

  private async call(method: string, path: string, data?: unknown, auth = true): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
    try {
      const headers: Record<string, string> = {};
      if (data !== undefined) headers['Content-Type'] = 'application/json';
      if (auth && this.session) headers.Authorization = `Bearer ${this.session.token}`;
      const r = await fetch(this.base + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) });
      const body = await r.json().catch(() => ({}));
      return { ok: r.ok, status: r.status, body: body && typeof body === 'object' ? body : {} };
    } catch {
      return { ok: false, status: 0, body: {} };
    }
  }
}
