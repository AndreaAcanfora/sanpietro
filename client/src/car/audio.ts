/**
 * The car's sounds, made with WebAudio (no recordings): the engine (its firing note from the rpm and the cylinders: a
 * car's four, a scooter's one, a motorcycle's two; and its half order,
 * intake roar with the throttle, a rough idle), the starter motor cranking, tyres squealing, wind and road noise
 * with speed, and the one-off ones: the window smashed, the door's latch and slam, a crash, sparks of the wires,
 * the horn, the alarm.
 *
 * The context starts on a click or a key (browsers start audio only then): resume().
 */
export class CarAudio {
  private ctx?: AudioContext;
  private noise?: AudioBuffer;
  private out?: GainNode;
  private engine?: EngineVoice;
  private loops?: { tyre: GainNode; tyreF: BiquadFilterNode; wind: GainNode; road: GainNode; horn: GainNode; starter: GainNode; alarm: GainNode };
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
      const comp = this.ctx.createDynamicsCompressor();
      this.out.connect(comp); comp.connect(this.ctx.destination);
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
    this.loops = { tyre, tyreF, wind, road, horn, starter, alarm };
  }

  /**
   * every frame while near the car: rpm, throttle 0..1, the engine running, cranking, speed (m/s), how hard the tyres
   * slide (0..1), the horn held, the distance from the listener (m; 0 inside)
   */
  update(dt: number, s: { rpm: number; throttle: number; running: boolean; cranking: boolean; speed: number; slide: number; horn: boolean; dist: number; inside: boolean }) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (!this.engine) this.start();
    const c = this.ctx, t = c.currentTime, L = this.loops!;
    const far = 1 / (1 + Math.max(0, s.dist - 2) / 6);
    this.engine!.set(t, s.rpm, s.throttle, s.running ? far * (s.inside ? 0.85 : 1) : 0, s.inside, this.cylinders);
    const v = Math.abs(s.speed);
    const set = (g: GainNode, x: number, k = 0.06) => g.gain.setTargetAtTime(x, t, k);
    set(L.tyre, Math.min(1, s.slide * 1.4) * Math.min(1, v / 5) * 0.32 * far);
    L.tyreF.frequency.setTargetAtTime(900 + 500 * s.slide + v * 6, t, 0.1);
    set(L.wind, Math.min(0.5, (v / 38) ** 2 * 0.45) * (s.inside ? 0.7 : 1) * far, 0.2);
    set(L.road, Math.min(0.25, v / 30 * 0.12) * far, 0.15);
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
    for (const g of [L.tyre, L.wind, L.road, L.horn, L.starter, L.alarm]) g.gain.setTargetAtTime(0, t, 0.05);
  }

  /** the alarm for s seconds */
  alarm(s = 8) { this.alarmT = s; }
  get alarming() { return this.alarmT > 0; }

  // ---------------------------------------------------------------------------------------------- one-off sounds
  private burst(at: number, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, q = 1) {
    const c = this.ctx!, src = this.noiseSrc(false);
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, at); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, at + dur);
    src.connect(f); f.connect(g); g.connect(this.out!);
    src.start(at, Math.random()); src.stop(at + dur + 0.05);
  }
  private tone(at: number, f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine') {
    const c = this.ctx!, o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), at + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0005, at + dur);
    o.connect(g); g.connect(this.out!); o.start(at); o.stop(at + dur + 0.02);
  }

  /** the side window smashed: the crack, the burst, the pieces tinkling down */
  glass(vol = 1) {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 180, 60, 0.08, 0.5 * vol);
    this.burst(t, 0.09, 0.9 * vol, 'highpass', 2500, 1800);
    this.burst(t + 0.01, 0.5, 0.45 * vol, 'bandpass', 5200, 3000, 2);
    for (let i = 0; i < 22; i++) {
      const at = t + 0.05 + Math.random() * 0.9 * Math.random() + i * 0.012;
      this.tone(at, 2600 + Math.random() * 4200, 2400 + Math.random() * 3000, 0.04 + Math.random() * 0.08, (0.05 + Math.random() * 0.08) * vol);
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

  set(t: number, rpm: number, throttle: number, vol: number, inside: boolean, cylinders = 4) {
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
    this.g.gain.setTargetAtTime(level, t, rpm < 300 ? 0.12 : 0.04);
  }
}

/** soft clipping */
function curve(k: number): Float32Array<ArrayBuffer> {
  const n = 1024, out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; out[i] = Math.tanh(k * x) / Math.tanh(k); }
  return out;
}
