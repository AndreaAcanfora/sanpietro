import { CHARACTERS, characterById, characterThumb } from './characters';
import type { Account } from './account';
import { cleanName, storedDraft, storedProfile, storeProfile, type Profile } from './profile';

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * The start screen, shown from the first moment while the island loads behind it (index.html #start):
 * - the first time, the player types a name, picks a character and presses Conferma; nothing is preselected and
 *   nobody enters without both;
 * - then (and on later visits) their name and character with ⚙ Impostazioni to change them, and Entra, which
 *   lights up when the island and the character are loaded;
 * - Accedi con Google keeps name and character in the account (account.ts) and brings them to other devices.
 * Once in the game, name and character stay as they are: the pause card only shows them.
 */
export class StartScreen {
  /** the profile confirmed (null until the player confirms one) */
  profile: Profile | null;
  /** a profile confirmed or changed: wear the character */
  onProfile?: (p: Profile) => void;
  /** a character picked in the form, not confirmed yet: worth loading already */
  onPick?: (id: string) => void;
  /** Entra pressed, with the island ready (a click: the pointer can be locked here) */
  onEnter?: () => void;
  private el = document.getElementById('start')!;
  private form = this.q('#s-form');
  private ready = this.q('#s-ready');
  private nameIn = this.q<HTMLInputElement>('#name');
  private chars = this.q('#chars');
  private play = this.q<HTMLButtonElement>('#s-play');
  private picked: string | null = null;
  private loading = 'Caricamento…';
  private entered = false;

  constructor(private account?: Account, storage: Storage = localStorage) {
    this.profile = storedProfile(storage);
    const draft = storedDraft(storage);
    this.chars.innerHTML = CHARACTERS.map((c) => `<button type="button" data-id="${c.id}" title="${esc(c.name)}"><img src="${characterThumb(c)}" alt=""><span>${esc(c.name)}</span></button>`).join('');
    this.chars.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b?.dataset.id) return;
      this.picked = b.dataset.id;
      this.chars.classList.remove('need');
      this.showPick();
      this.onPick?.(this.picked);
    });
    this.nameIn.addEventListener('input', () => this.nameIn.classList.remove('need'));
    this.nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.confirm(); });
    this.el.addEventListener('keydown', (e) => e.stopPropagation());   // typing here is not playing
    this.q('#s-ok').addEventListener('click', () => this.confirm());
    this.q('#s-cancel').addEventListener('click', () => this.show('ready'));
    this.q('#s-settings').addEventListener('click', () => this.edit());
    this.play.addEventListener('click', () => { if (!this.play.disabled && this.profile) this.onEnter?.(); });
    // the keys, the same table as the pause card's
    const keys = document.getElementById('keys') as HTMLTemplateElement | null;
    if (keys) this.q('#s-keys').appendChild(keys.content.cloneNode(true));
    if (this.profile) this.show('ready');
    else { this.fill(draft); this.show('form'); }
    if (account?.available) {
      account.onChange = (msg) => this.showAccount(msg);
      account.onProfile = (p) => this.fromAccount(p);
      this.showAccount();
      void account.refresh();
    }
  }

  /** the island is loading (text) or ready (null): Entra waits for it */
  setLoading(text: string | null) {
    this.loading = text ?? '';
    this.updatePlay();
  }
  /** an error while loading: shown under Entra */
  status(text: string) { this.q('#status').textContent = text; }

  /** Entra from elsewhere (the controller's ✕): same conditions as the button */
  tryEnter() { if (!this.play.disabled && this.profile) this.onEnter?.(); }

  /** into the game: the start screen goes; the profile cannot change any more */
  enter() {
    this.entered = true;
    this.el.hidden = true;
  }
  get visible() { return !this.el.hidden; }
  contains(t: EventTarget | null) { return t instanceof Node && this.el.contains(t); }
  hide() { this.el.hidden = true; }

  private q<T extends HTMLElement = HTMLElement>(sel: string) { return this.el.querySelector(sel) as T; }

  private fill(p: Partial<Profile>) {
    this.nameIn.value = p.name ?? '';
    this.picked = p.character ?? null;
    this.showPick();
  }
  private showPick() {
    this.chars.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.classList.toggle('on', b.dataset.id === this.picked));
  }
  private edit() {
    if (this.entered) return;
    this.fill(this.profile ?? {});
    this.show('form');
  }
  private show(view: 'form' | 'ready') {
    this.form.hidden = view !== 'form';
    this.ready.hidden = view !== 'ready';
    this.q('#s-cancel').hidden = !this.profile;
    this.q('.hint').textContent = this.profile ? 'Impostazioni: cambia nome o personaggio.' : 'Scegli come ti vedranno gli altri giocatori.';
    if (view === 'ready' && this.profile) {
      const c = characterById(this.profile.character);
      this.q<HTMLImageElement>('#s-thumb').src = characterThumb(c);
      this.q('#s-name').textContent = this.profile.name;
      this.q('#s-char').textContent = c.name;
    }
    if (view === 'form' && !this.nameIn.value) setTimeout(() => this.nameIn.focus(), 0);
    this.updatePlay();
  }
  private updatePlay() {
    const ready = !this.loading;
    this.play.disabled = !ready || !this.profile;
    this.play.textContent = ready ? 'Entra' : this.loading;
    this.play.classList.toggle('wait', !ready);
  }

  /** Conferma: both chosen, or the missing one is pointed out */
  private confirm() {
    const name = cleanName(this.nameIn.value);
    this.nameIn.value = name;
    if (!name) { this.nameIn.classList.add('need'); this.nameIn.focus(); return; }
    if (!this.picked) { this.chars.classList.add('need'); return; }
    this.set({ name, character: this.picked }, true);
    this.show('ready');
  }
  private set(p: Profile, save: boolean) {
    if (this.entered) return;
    const changed = p.name !== this.profile?.name || p.character !== this.profile?.character;
    this.profile = p;
    storeProfile(p);
    if (save) void this.account?.save(p);
    if (changed) this.onProfile?.(p);
  }

  /** the account's profile: it wins over this device's; an account without one takes this device's */
  private fromAccount(p: Profile | null) {
    if (this.entered) return;
    if (p) { this.set(p, false); this.show('ready'); this.message('Nome e personaggio presi dal tuo account'); }
    else if (this.profile) void this.account?.save(this.profile);
  }

  private showAccount(msg?: string) {
    const a = this.account!;
    const box = this.q('#s-account');
    box.hidden = false;
    const who = this.q('#s-who'), google = this.q('#s-google');
    if (a.signedIn) {
      who.innerHTML = `Accesso con Google${a.who ? `: <b>${esc(a.who)}</b>` : ''} · nome e personaggio sono salvati nel tuo account `;
      const out = document.createElement('button');
      out.type = 'button'; out.className = 'link'; out.textContent = 'Esci';
      out.addEventListener('click', () => void a.signOut());
      who.appendChild(out);
      google.replaceChildren();
    } else {
      who.textContent = 'Accedi per ritrovare nome e personaggio su ogni dispositivo';
      void a.button(google);
    }
    if (msg) this.message(msg);
  }
  private message(text: string) {
    const m = this.q('#s-msg');
    m.textContent = text;
    m.hidden = false;
    clearTimeout((m as unknown as { t?: number }).t);
    (m as unknown as { t?: number }).t = window.setTimeout(() => { m.hidden = true; }, 5000);
  }
}
