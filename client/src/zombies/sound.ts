/**
 * The horde's sounds, made on the fly with Web Audio (no files to load or license): the dead groaning around you
 * (nearer ones louder, panned to where they are), the siren that starts a wave and the toll that ends it, a plank
 * torn off, the hammer putting it back, the allies' blows, and a low wind under it all while the horde is on.
 *
 * One AudioContext of its own, made on the click that starts the horde (browsers start audio only on a gesture).
 * Every sound is a few nodes that stop by themselves; the groans are capped so a hundred and fifty zombies make a
 * crowd, not a wall of noise. Positional ones follow the shared 50 m rule (positional.ts, issue #314):
 * their own distance curve, closed to silence at 50 m by noiseFade.
 */
import { behindGain, noiseFade } from '../positional';
import { audioOut } from '../audiosettings';
export class HordeAudio {
  private ctx?: AudioContext;
  private out?: GainNode;
  private noise?: AudioBuffer;
  private wind?: { src: AudioBufferSourceNode; gain: GainNode };
  private groanT = 0;

  resume() {
    if (!this.ctx) {
      const AC = (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.out = this.ctx.createGain();
      this.out.gain.value = 0.8;
      this.out.connect(audioOut(this.ctx, 'effects'));
      const n = this.ctx.sampleRate * 2, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      this.noise = b;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  private get ready(): boolean { return !!this.ctx && this.ctx.state === 'running'; }

  /** a gain, panned, into the output; it goes when `end` passes */
  private chain(at: number, pan: number): { g: GainNode; p: StereoPannerNode } {
    const c = this.ctx!, g = c.createGain(), p = c.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p); p.connect(this.out!);
    g.gain.setValueAtTime(0, at);
    return { g, p };
  }
  private noiseSrc(at: number, dur: number): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise!; s.loop = true;
    s.start(at, Math.random() * 1.5); s.stop(at + dur + 0.05);
    return s;
  }

  /** the wind of an empty town, under everything while the horde is on */
  ambience(on: boolean) {
    if (!this.ready) return;
    const c = this.ctx!, t = c.currentTime;
    if (on && !this.wind) {
      const src = c.createBufferSource(); src.buffer = this.noise!; src.loop = true;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380; lp.Q.value = 0.7;
      const gain = c.createGain(); gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(0.09, t + 3);
      // the gusts: the filter breathing slowly
      const lfo = c.createOscillator(), depth = c.createGain();
      lfo.frequency.value = 0.09; depth.gain.value = 220;
      lfo.connect(depth); depth.connect(lp.frequency); lfo.start();
      src.connect(lp); lp.connect(gain); gain.connect(audioOut(c, 'ambience'));
      src.start();
      this.wind = { src, gain };
    } else if (!on && this.wind) {
      const w = this.wind; this.wind = undefined;
      w.gain.gain.cancelScheduledValues(t);
      w.gain.gain.setValueAtTime(w.gain.gain.value, t);
      w.gain.gain.linearRampToValueAtTime(0, t + 2);
      w.src.stop(t + 2.1);
    }
  }

  /**
   * Every frame: now and then one of the nearest zombies groans. `nearest` gives the distance (m) and pan of a random
   * one within reach, or null.
   */
  update(dt: number, alive: number, nearest: () => { d: number; pan: number; behind?: number } | null) {
    if (!this.ready || alive === 0) return;
    this.groanT -= dt;
    if (this.groanT > 0) return;
    // more of them, more often: one every 2.5 s for a few, every 0.35 s for a crowd
    this.groanT = Math.max(0.35, 2.5 / Math.sqrt(alive)) * (0.6 + Math.random() * 0.8);
    const z = nearest();
    if (z) this.groan(z.d, z.pan, z.behind);
  }

  groan(dist: number, pan: number, behind = 0) {
    if (!this.ready) return;
    const c = this.ctx!, t = c.currentTime, dur = 0.9 + Math.random() * 1.1;
    const vol = (0.32 / (1 + dist * dist / 60)) * noiseFade(dist) * behindGain(behind);
    if (vol < 0.01) return;
    const { g } = this.chain(t, pan);
    // a throat: a low buzz (sawtooth, wobbling) through two vowel-like bands, with breath noise
    const o = c.createOscillator(); o.type = 'sawtooth';
    const f0 = 70 + Math.random() * 60;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f0 * (0.7 + Math.random() * 0.25), t + dur);
    const wob = c.createOscillator(), wd = c.createGain();
    wob.frequency.value = 5 + Math.random() * 4; wd.gain.value = f0 * 0.06;
    wob.connect(wd); wd.connect(o.frequency);
    const f1 = c.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 6;
    f1.frequency.setValueAtTime(420 + Math.random() * 200, t); f1.frequency.linearRampToValueAtTime(300, t + dur);
    const f2 = c.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 8; f2.frequency.value = 900 + Math.random() * 300;
    o.connect(f1); o.connect(f2); f1.connect(g); f2.connect(g);
    const breath = this.noiseSrc(t, dur), bf = c.createBiquadFilter(), bg = c.createGain();
    bf.type = 'bandpass'; bf.frequency.value = 700; bf.Q.value = 1.2; bg.gain.value = 0.35;
    breath.connect(bf); bf.connect(bg); bg.connect(g);
    g.gain.linearRampToValueAtTime(vol, t + 0.15);
    g.gain.setValueAtTime(vol, t + dur * 0.6);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.start(t); wob.start(t); o.stop(t + dur + 0.05); wob.stop(t + dur + 0.05);
  }

  /** a wave begins: an air-raid siren rising and falling twice */
  siren() {
    if (!this.ready) return;
    const c = this.ctx!, t = c.currentTime, dur = 3.6;
    const { g } = this.chain(t, 0);
    const o = c.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(260, t);
    o.frequency.linearRampToValueAtTime(620, t + 1.2); o.frequency.linearRampToValueAtTime(380, t + 1.8);
    o.frequency.linearRampToValueAtTime(640, t + 2.9); o.frequency.linearRampToValueAtTime(240, t + dur);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500;
    o.connect(lp); lp.connect(g);
    g.gain.linearRampToValueAtTime(0.1, t + 0.5); g.gain.setValueAtTime(0.1, t + dur - 0.8); g.gain.linearRampToValueAtTime(0, t + dur);
    o.start(t); o.stop(t + dur + 0.05);
  }

  /** a wave is over: a church bell's toll, low and long */
  toll() {
    if (!this.ready) return;
    const c = this.ctx!, t = c.currentTime;
    for (const [f, v] of [[110, 0.16], [220, 0.08], [264, 0.05], [330, 0.04]] as const) {
      const { g } = this.chain(t, 0);
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      o.connect(g);
      g.gain.linearRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + 4);
      o.start(t); o.stop(t + 4.1);
    }
  }

  /** a plank torn off: a crack and splinters */
  /** a hellhound's snarl and bark: a sawtooth dropping fast under a growl of filtered noise, two barks close together */
  bark(dist: number, pan: number, behind = 0) {
    if (!this.ready) return;
    const c = this.ctx!, t = c.currentTime, vol = (0.55 / (1 + dist * dist / 160)) * noiseFade(dist) * behindGain(behind);
    if (vol < 0.01) return;
    for (const dt of [0, 0.22]) {
      const { g } = this.chain(t + dt, pan);
      const o = c.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(420, t + dt); o.frequency.exponentialRampToValueAtTime(130, t + dt + 0.16);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 1.2;
      o.connect(bp); bp.connect(g);
      const n = this.noiseSrc(t + dt, 0.2), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
      n.connect(lp); lp.connect(g);
      g.gain.setValueAtTime(0.0001, t + dt); g.gain.linearRampToValueAtTime(vol, t + dt + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.2);
      o.start(t + dt); o.stop(t + dt + 0.22);
    }
  }
  tear(dist: number, pan: number, behind = 0) {
    if (!this.ready) return;
    const c = this.ctx!, t = c.currentTime, vol = (0.5 / (1 + dist * dist / 80)) * noiseFade(dist) * behindGain(behind);
    if (vol < 0.01) return;
    const { g } = this.chain(t, pan);
    const n = this.noiseSrc(t, 0.35), hp = c.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 1800; hp.Q.value = 0.8;
    n.connect(hp); hp.connect(g);
    g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    const o = c.createOscillator(), og = c.createGain(); o.type = 'square';
    o.frequency.setValueAtTime(240, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.12);
    og.gain.setValueAtTime(vol * 0.5, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    o.connect(og); og.connect(g);
    o.start(t); o.stop(t + 0.16);
  }

  /** the hammer on a plank being put back: two knocks */
  hammer() {
    if (!this.ready) return;
    const c = this.ctx!;
    for (const dt of [0, 0.22]) {
      const t = c.currentTime + dt;
      const { g } = this.chain(t, 0);
      const o = c.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(180, t + 0.06);
      o.connect(g);
      const n = this.noiseSrc(t, 0.05), hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
      n.connect(hp); hp.connect(g);
      g.gain.linearRampToValueAtTime(0.3, t + 0.002); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      o.start(t); o.stop(t + 0.14);
    }
  }

  /** a punch or a kick landing (heavier for the heroes) */
  blow(dist: number, pan: number, heavy: boolean, behind = 0) {
    if (!this.ready) return;
    const c = this.ctx!, t = c.currentTime, vol = ((heavy ? 0.55 : 0.35) / (1 + dist * dist / 60)) * noiseFade(dist) * behindGain(behind);
    if (vol < 0.01) return;
    const { g } = this.chain(t, pan);
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(heavy ? 120 : 160, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
    o.connect(g);
    const n = this.noiseSrc(t, 0.08), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1200;
    n.connect(lp); lp.connect(g);
    g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.start(t); o.stop(t + 0.22);
  }

  /** Giulia saved (a bright chord) or lost (a low, sour one) */
  sting(good: boolean) {
    if (!this.ready) return;
    const c = this.ctx!, t = c.currentTime;
    const notes = good ? [392, 494, 587, 784] : [98, 116.5, 138.6];
    notes.forEach((f, k) => {
      const { g } = this.chain(t + k * (good ? 0.09 : 0), 0);
      const o = c.createOscillator(); o.type = good ? 'triangle' : 'sawtooth'; o.frequency.value = f;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = good ? 3000 : 600;
      o.connect(lp); lp.connect(g);
      const s = t + k * (good ? 0.09 : 0);
      g.gain.linearRampToValueAtTime(good ? 0.07 : 0.06, s + 0.03); g.gain.exponentialRampToValueAtTime(0.0008, s + 2.2);
      o.start(s); o.stop(s + 2.3);
    });
  }
}
