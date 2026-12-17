import { behindGain, noiseGain } from '../positional';
import { audioOut } from '../audiosettings';
import { ASPHALT, type Surface } from './surface';

/**
 * The car's sounds, made with WebAudio (no recordings): the engine (its firing note from the rpm and the cylinders: a
 * car's four, a scooter's one, a motorcycle's two; and its half order,
 * intake roar with the throttle, a rough idle), the starter motor cranking, tyres squealing, wind and road noise
 * with speed, and the one-off ones: the window smashed, the door's latch and slam, a crash, sparks of the wires,
 * the horn, the alarm.
 *
 * What the tyres say depends on the ground (surface.ts, tyreMix): they squeal only on asphalt and paving; on a dirt
 * track and bare ground the gravel crunches under them, more when they slide; grass and macchia swish; the paving's
 * joints drum faster with speed. The engine bounces on the rev limiter, thumps through an upshift under load, and
 * crackles and pops on the overrun (Overrun) when the throttle is lifted at high rpm.
 *
 * The context starts on a click or a key (browsers start audio only then): resume().
 */

/** what the tyres sound like on what they roll on: loudness of each voice (0..1-ish) and the rates that move */
export interface TyreMix { squeal: number; squealHz: number; gravel: number; swish: number; rumble: number; rumbleHz: number; road: number }

/** the tyres' voices for a car at speed (m/s) sliding this much (0..1), its front and rear wheels on these grounds */
export function tyreMix(speed: number, slide: number, front: Surface, rear: Surface): TyreMix {
  const v = Math.abs(speed);
  const share = (f: (s: Surface) => boolean) => ((f(front) ? 1 : 0) + (f(rear) ? 1 : 0)) / 2;
  const paved = share((s) => s.kind === 'asphalt' || s.kind === 'paving');
  const loose = share((s) => s.kind === 'dirt' || s.kind === 'ground' || s.kind === 'wood');
  const soft = share((s) => s.kind === 'grass' || s.kind === 'scrub');
  const slabs = share((s) => s.kind === 'paving');
  const rough = Math.max(front.bump, rear.bump);
  const rolling = Math.min(1, v / 5);
  return {
    squeal: Math.min(1, slide * 1.4) * rolling * 0.32 * paved,
    squealHz: 900 + 500 * slide + v * 6,
    gravel: (Math.min(1, v / 14) * 0.16 + Math.min(1, slide * 1.2) * 0.34) * rolling * loose,
    swish: (Math.min(1, v / 12) * 0.14 + Math.min(1, slide) * 0.16) * rolling * soft,
    rumble: Math.min(1, v / 10) * 0.16 * slabs,
    rumbleHz: v / 0.6,                                    // a joint every 0.6 m
    road: Math.min(0.25, (v / 30) * 0.12) * (1 + rough * 25),
  };
}

/**
 * The overrun's crackle: lift off the throttle at high rpm and the exhaust pops and crackles for a moment (unburnt fuel
 * lighting in the exhaust), a few pops on an upshift under load. update() says how many pops this frame.
 */
export class Overrun {
  private left = 0;
  private wasOn = false;
  private acc = 0;
  constructor(private rnd: () => number = Math.random) {}
  update(dt: number, rpm: number, throttle: number, speed: number, upshift: boolean): number {
    const on = throttle > 0.5;
    if (this.wasOn && throttle < 0.1 && rpm > 3200 && Math.abs(speed) > 8) this.left = 0.5 + 0.5 * Math.min(1, (rpm - 3200) / 2500);
    if (upshift && throttle > 0.7 && rpm > 4000) this.left = Math.max(this.left, 0.12);
    this.wasOn = on;
    if (this.left <= 0) { this.acc = 0; return 0; }
    if (throttle > 0.3) { this.left = 0; return 0; }    // back on the throttle: the fuel burns in the engine again
    this.left -= dt;
    // most pops at first, thinning out; never a steady stream
    this.acc += dt * (6 + 16 * Math.min(1, this.left / 0.5)) * (0.4 + this.rnd() * 1.2);
    let n = 0;
    while (this.acc >= 1) { this.acc -= 1; n++; }
    return n;
  }
}
export class CarAudio {
  private ctx?: AudioContext;
  private noise?: AudioBuffer;
  private out?: GainNode;
  private panNode?: StereoPannerNode;
  private engine?: EngineVoice;
  private loops?: { tyre: GainNode; tyreF: BiquadFilterNode; wind: GainNode; road: GainNode; horn: GainNode; starter: GainNode; alarm: GainNode;
    gravel: GainNode; swish: GainNode; rumble: GainNode; rumbleLfo: OscillatorNode };
  private overrun = new Overrun();
  private gear = 0;
  private alarmT = 0;
  /** cylinders of the engine heard (spec.cylinders): its firing note */
  cylinders = 4;

  resume() {
    if (!this.ctx) {
      const AC = (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const n = this.ctx.sampleRate * 2, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      this.noise = b;
      this.out = this.ctx.createGain();
      this.out.gain.value = 0.8;
      this.panNode = this.ctx.createStereoPanner();
      const comp = this.ctx.createDynamicsCompressor();
      this.out.connect(this.panNode); this.panNode.connect(comp); comp.connect(audioOut(this.ctx, 'vehicles'));
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  private noiseSrc(loop = true): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise!; s.loop = loop;
    s.loopStart = Math.random(); s.loopEnd = s.loopStart + 0.9;
    return s;
  }

  /** the continuous sounds, made once */
  private start() {
    const c = this.ctx!, o = this.out!;
    this.engine = new EngineVoice(c, o, this.noiseSrc());
    const loop = (f: (src: AudioNode) => AudioNode): GainNode => {
      const g = c.createGain(); g.gain.value = 0;
      const n = this.noiseSrc(); f(n).connect(g); g.connect(o); n.start();
      return g;
    };
    // tyres: a squeal (narrow band of noise and a wavering whistle)
    const tyreF = c.createBiquadFilter(); tyreF.type = 'bandpass'; tyreF.frequency.value = 1100; tyreF.Q.value = 7;
    const tyre = loop((n) => { n.connect(tyreF); return tyreF; });
    const whistle = c.createOscillator(); whistle.frequency.value = 760;
    const wob = c.createOscillator(); wob.frequency.value = 7; const wg = c.createGain(); wg.gain.value = 30;
    wob.connect(wg); wg.connect(whistle.frequency);
    const whG = c.createGain(); whG.gain.value = 0.18; whistle.connect(whG); whG.connect(tyre);
    whistle.start(); wob.start();
    const wind = loop((n) => { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700; n.connect(f); return f; });
    const road = loop((n) => { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 140; n.connect(f); return f; });
    // horn: two notes a third apart, square, through a horn-like band
    const horn = c.createGain(); horn.gain.value = 0;
    const hb = c.createBiquadFilter(); hb.type = 'bandpass'; hb.frequency.value = 900; hb.Q.value = 1.2;
    for (const f of [415, 520]) { const h = c.createOscillator(); h.type = 'square'; h.frequency.value = f; h.connect(hb); h.start(); }
    hb.connect(horn); horn.connect(o);
    // starter motor: a whine and the engine's compressions, about 9 a second
    const starter = c.createGain(); starter.gain.value = 0;
    const whine = c.createOscillator(); whine.type = 'sawtooth'; whine.frequency.value = 150;
    const chug = c.createGain(); chug.gain.value = 0.5;
    const lfo = c.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 8.7;
    const lg = c.createGain(); lg.gain.value = 0.45; lfo.connect(lg); lg.connect(chug.gain);
    const sf = c.createBiquadFilter(); sf.type = 'lowpass'; sf.frequency.value = 900;
    whine.connect(sf); sf.connect(chug); const nn = this.noiseSrc(); const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 300; nf.Q.value = 1;
    const ng = c.createGain(); ng.gain.value = 0.6; nn.connect(nf); nf.connect(ng); ng.connect(chug);
    chug.connect(starter); starter.connect(o);
    whine.start(); lfo.start(); nn.start();
    // alarm: the Italian whoop, a square note sweeping up and down
    const alarm = c.createGain(); alarm.gain.value = 0;
    const ao = c.createOscillator(); ao.type = 'square'; ao.frequency.value = 900;
    const sweep = c.createOscillator(); sweep.type = 'triangle'; sweep.frequency.value = 2.2;
    const sg = c.createGain(); sg.gain.value = 380; sweep.connect(sg); sg.connect(ao.frequency);
    const af = c.createBiquadFilter(); af.type = 'lowpass'; af.frequency.value = 2500;
    ao.connect(af); af.connect(alarm); alarm.connect(o); ao.start(); sweep.start();
    // gravel: crunching grains (bright noise broken up by a fast, uneven flutter)
    const gravel = loop((n) => {
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 0.8;
      const grit = c.createGain(); grit.gain.value = 0.5;
      const fl = c.createOscillator(); fl.type = 'square'; fl.frequency.value = 37;
      const fl2 = c.createOscillator(); fl2.type = 'square'; fl2.frequency.value = 23.3;
      const flg = c.createGain(); flg.gain.value = 0.25; fl.connect(flg); fl2.connect(flg); flg.connect(grit.gain);
      fl.start(); fl2.start();
      n.connect(f); f.connect(grit);
      return grit;
    });
    // grass and macchia: a soft swish
    const swish = loop((n) => { const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 650; f.Q.value = 0.6; n.connect(f); return f; });
    // paving: the slabs' joints drumming, faster with speed
    const rumbleLfo = c.createOscillator(); rumbleLfo.type = 'square'; rumbleLfo.frequency.value = 10;
    const rumble = loop((n) => {
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220;
      const beat = c.createGain(); beat.gain.value = 0.5;
      const bg = c.createGain(); bg.gain.value = 0.5; rumbleLfo.connect(bg); bg.connect(beat.gain);
      n.connect(f); f.connect(beat);
      return beat;
    });
    rumbleLfo.start();
    this.loops = { tyre, tyreF, wind, road, horn, starter, alarm, gravel, swish, rumble, rumbleLfo };
  }

  /**
   * every frame while near the car: rpm, throttle 0..1, the engine running, cranking, speed (m/s), how hard the tyres
   * slide (0..1), the horn held, the distance from the listener (m; 0 inside)
   */
  update(dt: number, s: { rpm: number; throttle: number; running: boolean; cranking: boolean; speed: number; slide: number; horn: boolean; dist: number; inside: boolean;
    /** what the front and rear wheels roll on (asphalt when not given), the gear, the rev limiter cutting in */
    front?: Surface; rear?: Surface; gear?: number; limiter?: boolean; airborne?: boolean;
    /** stereo pan -1..1 of the car from the listener (positional.ts); 0 for our own car */
    pan?: number;
    /** how far behind the listener the car is, 0..1 (positional.ts); 0 for our own car */
    behind?: number }) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (!this.engine) this.start();
    const c = this.ctx, t = c.currentTime, L = this.loops!;
    // the shared 50 m curve (issue #314): our own car is at 0-1 m and stays full volume, a car
    // heard from across the street fades with distance and is silent beyond 50 m
    const far = noiseGain(s.dist, 1.2) * behindGain(s.behind ?? 0);
    this.panNode?.pan.setTargetAtTime(Math.max(-1, Math.min(1, s.pan ?? 0)), t, 0.07);
    // the rev limiter: the engine bounces, cutting in and out about 14 times a second
    const bounce = s.limiter && Math.floor(t * 14) % 2 === 0;
    this.engine!.set(t, s.rpm, bounce ? 0 : s.throttle, s.running ? far * (s.inside ? 0.85 : 1) * (bounce ? 0.55 : 1) : 0, s.inside, this.cylinders, bounce ? 0.012 : 0.04);
    const v = Math.abs(s.speed);
    const set = (g: GainNode, x: number, k = 0.06) => g.gain.setTargetAtTime(x, t, k);
    const mix = tyreMix(v, s.airborne ? 0 : s.slide, s.front ?? ASPHALT, s.rear ?? ASPHALT);
    const ground = s.airborne ? 0 : 1;
    set(L.tyre, mix.squeal * far);
    L.tyreF.frequency.setTargetAtTime(mix.squealHz, t, 0.1);
    set(L.gravel, mix.gravel * ground * far * (s.inside ? 0.7 : 1), 0.05);
    set(L.swish, mix.swish * ground * far, 0.08);
    set(L.rumble, mix.rumble * ground * far, 0.08);
    L.rumbleLfo.frequency.setTargetAtTime(Math.max(1, mix.rumbleHz), t, 0.1);
    set(L.wind, Math.min(0.5, (v / 38) ** 2 * 0.45) * (s.inside ? 0.7 : 1) * far, 0.2);
    set(L.road, mix.road * ground * far, 0.15);
    // an upshift under load thumps; the overrun crackles
    const gear = s.gear ?? 0, up = gear > this.gear && this.gear > 0;
    if (up && s.throttle > 0.6 && s.running) this.thump(far);
    this.gear = gear;
    const pops = s.running ? this.overrun.update(dt, s.rpm, s.throttle, v, up) : 0;
    for (let i = 0; i < pops; i++) this.pop(far * (s.inside ? 0.6 : 1), t + Math.random() * dt);
    this.popped += pops;
    set(L.horn, s.horn ? 0.22 * far : 0, 0.015);
    set(L.starter, s.cranking ? 0.3 * far : 0, 0.03);
    this.alarmT = Math.max(0, this.alarmT - dt);
    set(L.alarm, this.alarmT > 0 ? 0.16 * far : 0, 0.05);
  }

  /** everything quiet (we walked away, or the car is gone) */
  hush() {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime, L = this.loops!;
    this.engine.set(t, 0, 0, 0, false);
    for (const g of [L.tyre, L.wind, L.road, L.horn, L.starter, L.alarm, L.gravel, L.swish, L.rumble]) g.gain.setTargetAtTime(0, t, 0.05);
  }

  /** pops since last asked (the exhaust's flames: drive.ts) */
  private popped = 0;
  takePops(): number { const n = this.popped; this.popped = 0; return n; }

  /** a pop or crack of the exhaust on the overrun */
  private pop(vol: number, at: number) {
    const loud = 0.25 + Math.random() * 0.45;
    this.burst(at, 0.03 + Math.random() * 0.05, loud * vol, 'lowpass', 1800 + Math.random() * 1500, 180);
    if (Math.random() < 0.4) this.tone(at, 90 + Math.random() * 60, 40, 0.07, 0.35 * loud * vol);
  }
  /** the drivetrain's thump through an upshift under load */
  private thump(vol: number) {
    const t = this.ctx!.currentTime;
    this.tone(t, 70, 40, 0.12, 0.25 * vol);
    this.burst(t, 0.06, 0.12 * vol, 'lowpass', 600, 150);
  }

  /** the alarm for s seconds */
  alarm(s = 8) { this.alarmT = s; }
  get alarming() { return this.alarmT > 0; }

  // ---------------------------------------------------------------------------------------------- one-off sounds
  private burst(at: number, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, q = 1, pan?: number) {
    const c = this.ctx!, src = this.noiseSrc(false);
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, at); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, at + dur);
    src.connect(f); f.connect(g);
    if (pan === undefined) g.connect(this.out!);
    else {
      const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p); p.connect(this.out!);
      src.onended = () => p.disconnect();
    }
    src.start(at, Math.random()); src.stop(at + dur + 0.05);
  }
  private tone(at: number, f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine', pan?: number) {
    const c = this.ctx!, o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), at + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0005, at + dur);
    o.connect(g);
    if (pan === undefined) g.connect(this.out!);
    else {
      const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p); p.connect(this.out!);
      o.onended = () => p.disconnect();
    }
    o.start(at); o.stop(at + dur + 0.02);
  }

  /** the side window smashed: the crack, the burst, the pieces tinkling down */
  glass(vol = 1, pan?: number) {
    if (!this.ready || vol <= 0) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 180, 60, 0.08, 0.5 * vol, 'sine', pan);
    this.burst(t, 0.09, 0.9 * vol, 'highpass', 2500, 1800, 1, pan);
    this.burst(t + 0.01, 0.5, 0.45 * vol, 'bandpass', 5200, 3000, 2, pan);
    for (let i = 0; i < 22; i++) {
      const at = t + 0.05 + Math.random() * 0.9 * Math.random() + i * 0.012;
      this.tone(at, 2600 + Math.random() * 4200, 2400 + Math.random() * 3000, 0.04 + Math.random() * 0.08, (0.05 + Math.random() * 0.08) * vol, 'sine', pan);
    }
  }
  /** the door's latch clicking open */
  latch(vol = 1) {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.burst(t, 0.03, 0.35 * vol, 'bandpass', 2400, 1600, 3);
    this.burst(t + 0.05, 0.05, 0.25 * vol, 'bandpass', 1500, 900, 3);
  }
  /** the door slammed */
  slam(vol = 1) {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 95, 45, 0.22, 0.75 * vol);
    this.burst(t, 0.16, 0.5 * vol, 'lowpass', 1400, 200);
    this.burst(t + 0.01, 0.04, 0.25 * vol, 'bandpass', 2600, 2000, 4);
  }
  /** a crash into something at v m/s */
  crash(v: number) {
    if (!this.ready) return;
    const t = this.ctx!.currentTime, k = Math.min(1, v / 12);
    this.tone(t, 120, 35, 0.3, 0.9 * k);
    this.burst(t, 0.35 + 0.3 * k, 0.9 * k, 'lowpass', 2500, 300);
    this.burst(t + 0.02, 0.25, 0.4 * k, 'bandpass', 3800, 2000, 2);
    if (v > 7) for (let i = 0; i < 8; i++) this.tone(t + 0.05 + Math.random() * 0.4, 1800 + Math.random() * 3000, 1500, 0.06, 0.06 * k);
  }
  /** a spark of the wires */
  spark() {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.burst(t, 0.03 + Math.random() * 0.05, 0.3, 'highpass', 4000, 3000);
    this.tone(t, 120, 110, 0.05, 0.08, 'sawtooth');
  }
  /** the engine catching (a cough) and the gear lever / handbrake clicks */
  cough() {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.burst(t, 0.18, 0.5, 'lowpass', 600, 120);
  }
  click() {
    if (!this.ready) return;
    this.burst(this.ctx!.currentTime, 0.025, 0.2, 'bandpass', 3000, 2500, 4);
  }
}

/** a four-stroke engine: its firing note (half a pulse a turn per cylinder) with harmonics, the half order (the lumpy rumble), the
 * intake and exhaust roar (noise, louder with the throttle), all through a filter that opens with load and rpm */
class EngineVoice {
  private o1: OscillatorNode;
  private o2: OscillatorNode;
  private roarF: BiquadFilterNode;
  private roar: GainNode;
  private lp: BiquadFilterNode;
  private g: GainNode;
  private trem: GainNode;
  private lfo: OscillatorNode;
  private shaper: WaveShaperNode;

  constructor(c: AudioContext, out: AudioNode, noise: AudioBufferSourceNode) {
    const amps = [0, 1, 0.75, 0.5, 0.42, 0.3, 0.22, 0.18, 0.12, 0.1, 0.07, 0.06, 0.04];
    const real = new Float32Array(amps.length), imag = new Float32Array(amps.map((a, i) => a * (i % 2 ? 1 : 0.7)));
    const wave = c.createPeriodicWave(real, imag);
    this.o1 = c.createOscillator(); this.o1.setPeriodicWave(wave);
    this.o2 = c.createOscillator(); this.o2.type = 'triangle';
    const g1 = c.createGain(); g1.gain.value = 0.55;
    const g2 = c.createGain(); g2.gain.value = 0.35;
    this.shaper = c.createWaveShaper(); this.shaper.curve = curve(2); this.shaper.oversample = '2x';
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.Q.value = 0.9;
    this.roarF = c.createBiquadFilter(); this.roarF.type = 'bandpass'; this.roarF.Q.value = 1.4;
    this.roar = c.createGain(); this.roar.gain.value = 0;
    this.trem = c.createGain(); this.trem.gain.value = 1;
    this.lfo = c.createOscillator(); this.lfo.type = 'sine';
    const lfoG = c.createGain(); lfoG.gain.value = 0.18; this.lfo.connect(lfoG); lfoG.connect(this.trem.gain);
    this.g = c.createGain(); this.g.gain.value = 0;
    this.o1.connect(g1); this.o2.connect(g2); g1.connect(this.shaper); g2.connect(this.shaper);
    this.shaper.connect(this.lp);
    noise.connect(this.roarF); this.roarF.connect(this.roar); this.roar.connect(this.lp);
    this.lp.connect(this.trem); this.trem.connect(this.g); this.g.connect(out);
    this.o1.start(); this.o2.start(); this.lfo.start(); noise.start();
  }

  set(t: number, rpm: number, throttle: number, vol: number, inside: boolean, cylinders = 4, k = 0.04) {
    const f = Math.max(8, (rpm * cylinders) / 120);           // firing frequency: four cylinders, two pulses a turn
    this.o1.frequency.setTargetAtTime(f, t, 0.03);
    this.o2.frequency.setTargetAtTime(f / 2, t, 0.03);
    this.lfo.frequency.setTargetAtTime(f / 4, t, 0.05);
    const load = Math.min(1, throttle);
    this.lp.frequency.setTargetAtTime((inside ? 0.7 : 1) * (260 + f * 5 + 2200 * load), t, 0.05);
    this.roarF.frequency.setTargetAtTime(f * 3, t, 0.05);
    this.roar.gain.setTargetAtTime(0.05 + 0.55 * load, t, 0.05);
    const idle = rpm < 1200 ? 1 : 0;
    this.trem.gain.setTargetAtTime(1 - 0.12 * idle, t, 0.1);
    const level = rpm < 300 ? 0 : (0.22 + 0.3 * load + 0.12 * Math.min(1, rpm / 6000)) * vol;
    this.g.gain.setTargetAtTime(level, t, rpm < 300 ? 0.12 : k);
  }
}

/** soft clipping */
function curve(k: number): Float32Array<ArrayBuffer> {
  const n = 1024, out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; out[i] = Math.tanh(k * x) / Math.tanh(k); }
  return out;
}
