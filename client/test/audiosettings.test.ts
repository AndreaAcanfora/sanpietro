import { describe, expect, it } from 'vitest';
import {
  AudioSettingsStore, categoryFactor, cleanAudioSettings, defaultAudioSettings,
  loadAudioSettings, playerVoiceFactor, storeAudioSettings,
} from '../src/audiosettings';

function stubStore() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
  };
}

describe('audio settings (issue #361)', () => {
  it('defaults to 100% everywhere, nothing muted: current behaviour unchanged', () => {
    const s = defaultAudioSettings();
    for (const cat of ['voices', 'vehicles', 'effects', 'ambience'] as const) {
      expect(categoryFactor(s, cat)).toBe(1);
    }
    expect(playerVoiceFactor(s, 'Chiunque')).toBe(1);
  });

  it('master and category compose; a mute or 0% silences the category completely', () => {
    const s = defaultAudioSettings();
    s.vol.master = 0.5; s.vol.vehicles = 0.4;
    expect(categoryFactor(s, 'vehicles')).toBeCloseTo(0.2);
    expect(categoryFactor(s, 'effects')).toBeCloseTo(0.5);
    s.muted.vehicles = true;
    expect(categoryFactor(s, 'vehicles')).toBe(0);
    s.muted.vehicles = false; s.vol.vehicles = 0;
    expect(categoryFactor(s, 'vehicles')).toBe(0);
    s.vol.vehicles = 1; s.muted.master = true;
    expect(categoryFactor(s, 'vehicles')).toBe(0);
    expect(categoryFactor(s, 'voices')).toBe(0);
  });

  it('muting one player silences only them, by name, case aside', () => {
    const s = defaultAudioSettings();
    s.mutedPlayers = ['mario'];
    expect(playerVoiceFactor(s, 'Mario')).toBe(0);
    expect(playerVoiceFactor(s, 'Luigi')).toBe(1);
    s.vol.voices = 0.3;
    expect(playerVoiceFactor(s, 'Luigi')).toBeCloseTo(0.3);
  });

  it('broken stored values fall back to safe defaults', () => {
    const s = cleanAudioSettings({ vol: { master: 7, voices: -2, vehicles: 'x' }, muted: { effects: 'yes' }, mutedPlayers: [' A ', 'a', 3, ''] });
    expect(s.vol.master).toBe(1);
    expect(s.vol.voices).toBe(0);
    expect(s.vol.vehicles).toBe(1);
    expect(s.muted.effects).toBe(false);
    expect(s.mutedPlayers).toEqual(['a']);
    expect(cleanAudioSettings(null)).toEqual(defaultAudioSettings());
    expect(cleanAudioSettings('junk')).toEqual(defaultAudioSettings());
  });

  it('settings persist on the device and come back as left', () => {
    const store = stubStore();
    const a = new AudioSettingsStore(store);
    a.setVolume('voices', 0.25);
    a.setMuted('effects', true);
    a.togglePlayerMuted('Mario');
    const b = new AudioSettingsStore(store);
    expect(b.factor('voices')).toBeCloseTo(0.25);
    expect(b.factor('effects')).toBe(0);
    expect(b.isPlayerMuted('mario')).toBe(true);
    expect(loadAudioSettings(store).vol.voices).toBeCloseTo(0.25);
    storeAudioSettings(defaultAudioSettings(), store);
    expect(loadAudioSettings(store)).toEqual(defaultAudioSettings());
  });

  it('dragging a slider up unmutes; changes notify listeners at once', () => {
    const store = new AudioSettingsStore(stubStore());
    let heard = 0;
    store.onChange(() => heard++);
    store.setMuted('vehicles', true);
    expect(store.factor('vehicles')).toBe(0);
    store.setVolume('vehicles', 0.6);
    expect(store.settings.muted.vehicles).toBe(false);
    expect(store.factor('vehicles')).toBeCloseTo(0.6);
    expect(heard).toBe(2);
  });

  it('category output gains follow the panel live, per context', () => {
    const store = new AudioSettingsStore(stubStore());
    const gains: { gain: { value: number; setTargetAtTime: (v: number) => void }; connect: () => void }[] = [];
    const ctx = {
      state: 'running', currentTime: 0, destination: {},
      createGain: () => {
        const g = { gain: { value: 0, setTargetAtTime(v: number) { this.value = v; } }, connect: () => {} };
        gains.push(g); return g;
      },
    } as unknown as AudioContext;
    const vehicles = store.out(ctx, 'vehicles');
    expect(store.out(ctx, 'vehicles')).toBe(vehicles);   // one gain per context+category
    expect(vehicles.gain.value).toBe(1);
    store.setVolume('vehicles', 0.2);
    expect(vehicles.gain.value).toBeCloseTo(0.2);        // a running engine follows at once
    store.setMuted('master', true);
    expect(vehicles.gain.value).toBe(0);
    store.setMuted('master', false);
    store.setVolume('master', 0.5);
    expect(vehicles.gain.value).toBeCloseTo(0.1);
  });
});
