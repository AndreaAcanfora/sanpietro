/**
 * The player's own sound volumes (issue #361): one panel in the pause/settings card (Esc on
 * desktop, ⚙ on phones) with a 0-100% slider and a quick mute per category -- master, the
 * other players' voices, vehicles, effects, ambience/interface -- plus muting a single
 * player from the online list. Personal and persistent on this device (localStorage),
 * default 100% everywhere, so nothing changes for whoever never opens the panel.
 *
 * How it reaches the sounds: the game makes its sounds in several AudioContexts of its own
 * (voice, car, guns, remote engines...), so there is no single output to turn down. Instead
 * every sound routes its last node into audioOut(ctx, category), one gain per context and
 * category, and changing a slider moves those gains at once -- a running engine or a voice
 * mid-sentence follows immediately, without reloading. The existing rules compose with the
 * chosen volumes: the voice stays global at any distance (scaled by the voices volume),
 * other users' noises stay inside 50 m (scaled by their category, positional.ts).
 *
 * Listening is all this touches: muting the other voices never switches our microphone off
 * and never stops the others hearing us (voice.ts keeps the two apart).
 */

export type AudioCategory = 'voices' | 'vehicles' | 'effects' | 'ambience';
export type AudioRow = 'master' | AudioCategory;

export const AUDIO_ROWS: { id: AudioRow; label: string; hint: string }[] = [
  { id: 'master', label: 'Volume generale', hint: 'Tutto l’audio in uscita' },
  { id: 'voices', label: 'Voci degli altri giocatori', hint: 'Solo l’ascolto: il tuo microfono resta com’è' },
  { id: 'vehicles', label: 'Veicoli', hint: 'Motori di auto, scooter, barca ed elicottero, tuoi e altrui' },
  { id: 'effects', label: 'Effetti', hint: 'Spari, esplosioni, impatti e altri effetti di gioco' },
  { id: 'ambience', label: 'Ambiente e interfaccia', hint: 'Suoni ambientali e segnali delle missioni' },
];

export interface AudioSettings {
  /** 0..1 per row */
  vol: Record<AudioRow, number>;
  muted: Record<AudioRow, boolean>;
  /** names (lowercase) of players silenced one by one from the online list */
  mutedPlayers: string[];
}

const KEY = 'sanpietro-audio-v1';

export function defaultAudioSettings(): AudioSettings {
  return {
    vol: { master: 1, voices: 1, vehicles: 1, effects: 1, ambience: 1 },
    muted: { master: false, voices: false, vehicles: false, effects: false, ambience: false },
    mutedPlayers: [],
  };
}

const clamp01 = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;

/** whatever was stored, made safe: unknown or broken fields fall back to 100% / not muted */
export function cleanAudioSettings(raw: unknown): AudioSettings {
  const out = defaultAudioSettings();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as { vol?: Record<string, unknown>; muted?: Record<string, unknown>; mutedPlayers?: unknown };
  for (const { id } of AUDIO_ROWS) {
    out.vol[id] = clamp01(r.vol?.[id]);
    out.muted[id] = r.muted?.[id] === true;
  }
  if (Array.isArray(r.mutedPlayers)) {
    out.mutedPlayers = [...new Set(r.mutedPlayers
      .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
      .map((n) => n.trim().toLowerCase()))].slice(0, 200);
  }
  return out;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function loadAudioSettings(s: Store = localStorage): AudioSettings {
  try { return cleanAudioSettings(JSON.parse(s.getItem(KEY) ?? 'null')); }
  catch { return defaultAudioSettings(); }
}

export function storeAudioSettings(v: AudioSettings, s: Store = localStorage) {
  try { s.setItem(KEY, JSON.stringify(v)); } catch { /* private mode: it lasts the session */ }
}

/** the multiplier a category really plays at: master and the category, mutes included */
export function categoryFactor(s: AudioSettings, cat: AudioCategory): number {
  if (s.muted.master || s.muted[cat]) return 0;
  return s.vol.master * s.vol[cat];
}

/** the multiplier one player's voice plays at: the voices category, unless silenced alone */
export function playerVoiceFactor(s: AudioSettings, name: string): number {
  if (s.mutedPlayers.includes(name.trim().toLowerCase())) return 0;
  return categoryFactor(s, 'voices');
}

class AudioSettingsStore {
  private state: AudioSettings;
  private listeners = new Set<() => void>();
  /** one output gain per AudioContext and category, moved together on every change */
  private outs = new WeakMap<AudioContext, Map<AudioCategory, GainNode>>();
  private liveOuts: { ctx: AudioContext; cat: AudioCategory; gain: GainNode }[] = [];

  constructor(private storage?: Store) {
    this.state = storage ? loadAudioSettings(storage)
      : typeof localStorage !== 'undefined' ? loadAudioSettings() : defaultAudioSettings();
  }

  get settings(): AudioSettings { return this.state; }

  factor(cat: AudioCategory): number { return categoryFactor(this.state, cat); }
  voiceFactor(name: string): number { return playerVoiceFactor(this.state, name); }
  isPlayerMuted(name: string): boolean {
    return this.state.mutedPlayers.includes(name.trim().toLowerCase());
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed() {
    if (this.storage) storeAudioSettings(this.state, this.storage);
    else if (typeof localStorage !== 'undefined') storeAudioSettings(this.state);
    // every category gain already wired into a context follows at once, sounds included
    this.liveOuts = this.liveOuts.filter(({ ctx }) => ctx.state !== 'closed');
    for (const { ctx, cat, gain } of this.liveOuts) {
      gain.gain.setTargetAtTime(this.factor(cat), ctx.currentTime, 0.02);
    }
    for (const fn of this.listeners) fn();
  }

  setVolume(row: AudioRow, v: number) {
    this.state.vol[row] = clamp01(v);
    if (this.state.vol[row] > 0) this.state.muted[row] = false;   // dragging up unmutes
    this.changed();
  }

  setMuted(row: AudioRow, muted: boolean) {
    this.state.muted[row] = muted;
    this.changed();
  }

  togglePlayerMuted(name: string): boolean {
    const key = name.trim().toLowerCase();
    const i = this.state.mutedPlayers.indexOf(key);
    if (i >= 0) this.state.mutedPlayers.splice(i, 1);
    else this.state.mutedPlayers.push(key);
    this.changed();
    return i < 0;
  }

  /**
   * The output node for a category in one context: sounds connect here instead of straight
   * to ctx.destination, so the panel's volumes and mutes apply to them, live.
   */
  out(ctx: AudioContext, cat: AudioCategory): GainNode {
    let byCat = this.outs.get(ctx);
    if (!byCat) { byCat = new Map(); this.outs.set(ctx, byCat); }
    let gain = byCat.get(cat);
    if (!gain) {
      gain = ctx.createGain();
      gain.gain.value = this.factor(cat);
      gain.connect(ctx.destination);
      byCat.set(cat, gain);
      this.liveOuts.push({ ctx, cat, gain });
    }
    return gain;
  }
}

/** the one settings store the whole game reads (tests make their own with a stub storage) */
export const audioSettings = new AudioSettingsStore();
export { AudioSettingsStore };

/** where a sound of this category ends up in its context (see the header) */
export function audioOut(ctx: AudioContext, cat: AudioCategory): GainNode {
  return audioSettings.out(ctx, cat);
}

/**
 * The Audio panel inside the pause/settings card: a row per category, mute button, slider
 * and percentage, all big enough to tap on a phone. Changes apply and save at once.
 */
export function mountAudioSettings(el: HTMLElement) {
  el.innerHTML = '<h2>Audio</h2>' +
    '<p class="audio-note">Volumi personali, salvati su questo dispositivo. ' +
    'Silenziare le voci riguarda solo l’ascolto: il tuo microfono resta com’è. ' +
    'Un singolo giocatore si silenzia dalla lista dei giocatori online sulla mappa.</p>' +
    AUDIO_ROWS.map(({ id, label, hint }) =>
      `<div class="audio-row" data-audio-row="${id}">` +
      `<button type="button" class="audio-mute" data-audio-mute="${id}" aria-label="Silenzia ${label}">🔊</button>` +
      `<label class="audio-label" for="audio-vol-${id}">${label}<small>${hint}</small></label>` +
      `<input type="range" id="audio-vol-${id}" data-audio-vol="${id}" min="0" max="100" step="1" aria-label="${label}">` +
      `<span class="audio-pct" data-audio-pct="${id}">100%</span></div>`).join('');
  const refresh = () => {
    const s = audioSettings.settings;
    for (const { id } of AUDIO_ROWS) {
      const slider = el.querySelector<HTMLInputElement>(`[data-audio-vol="${id}"]`)!;
      const pct = el.querySelector<HTMLElement>(`[data-audio-pct="${id}"]`)!;
      const mute = el.querySelector<HTMLButtonElement>(`[data-audio-mute="${id}"]`)!;
      const value = Math.round(s.vol[id] * 100);
      if (document.activeElement !== slider) slider.value = String(value);
      pct.textContent = s.muted[id] ? 'muto' : `${value}%`;
      mute.textContent = s.muted[id] || value === 0 ? '🔇' : '🔊';
      mute.classList.toggle('on', s.muted[id]);
      mute.setAttribute('aria-pressed', String(s.muted[id]));
    }
  };
  el.addEventListener('input', (e) => {
    const slider = (e.target as HTMLElement).closest<HTMLInputElement>('[data-audio-vol]');
    if (slider) audioSettings.setVolume(slider.dataset.audioVol as AudioRow, Number(slider.value) / 100);
  });
  el.addEventListener('click', (e) => {
    const mute = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-audio-mute]');
    if (!mute) return;
    const row = mute.dataset.audioMute as AudioRow;
    audioSettings.setMuted(row, !audioSettings.settings.muted[row]);
  });
  audioSettings.onChange(refresh);
  refresh();
}
