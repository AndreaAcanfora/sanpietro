/**
 * Positional noise from other users (issue #314): a noise another player (or a companion NPC) makes is
 * heard only within NOISE_RANGE_M metres, louder the nearer it is, panned to where it comes from, and
 * silent beyond the range — strict for everything, gunshots and explosions included (Andrea's call:
 * "rumori entro 50 m"; the voice chat is the one exception and stays global, voice.ts).
 *
 * One shared curve for every remote noise, so no sound has its own idea of how far it carries:
 * noiseGain is 1 at the source, falls smoothly and reaches exactly 0 at the range with a flat
 * derivative there, so crossing the boundary is never a cut. Sounds that already attenuate with
 * distance on their own curve (the horde's groans) multiply by noiseFade instead, which only
 * closes the last metres to silence at the same range.
 *
 * Direction is stereo pan plus a "behind" amount: a source behind the listener is a little quieter
 * and duller than the same source in front, which is how front and back are told apart when the pan
 * alone (centred for both) cannot say.
 */

import { audioOut } from './audiosettings';

export const NOISE_RANGE_M = 50;

/** volume multiplier for a remote noise `dist` metres away: 1 at the source, 0 at and beyond 50 m */
export function noiseGain(dist: number, exponent = 1.5): number {
  if (!(dist > 0)) return 1;
  if (dist >= NOISE_RANGE_M) return 0;
  return (1 - dist / NOISE_RANGE_M) ** exponent;
}

/** boundary fade for a sound that already attenuates by itself: ~1 nearby, exactly 0 at 50 m */
export function noiseFade(dist: number): number {
  if (!(dist > 0)) return 1;
  if (dist >= NOISE_RANGE_M) return 0;
  const k = dist / NOISE_RANGE_M;
  return 1 - k ** 4;
}

/**
 * Stereo pan (-1 left .. 1 right) of a source at offset (dx, dz) from a listener facing `yaw`
 * (0 = north, forward (-sin yaw, -cos yaw), so the right hand points (cos yaw, -sin yaw)).
 */
export function noisePan(yaw: number, dx: number, dz: number): number {
  const d = Math.hypot(dx, dz);
  if (d < 0.01) return 0;
  const pan = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d;
  return Math.max(-1, Math.min(1, pan));
}

/**
 * How far behind the listener a source is: 0 in front of or beside them, 1 straight behind.
 * Sounds use it to dull and quieten what comes from behind (see the header), so a centred sound
 * in front does not read the same as a centred sound at your back.
 */
export function noiseBehind(yaw: number, dx: number, dz: number): number {
  const d = Math.hypot(dx, dz);
  if (d < 0.01) return 0;
  const forward = (-dx * Math.sin(yaw) - dz * Math.cos(yaw)) / d;
  return Math.max(0, Math.min(1, -forward));
}

/** the volume a sound keeps when it is `behind` (0..1) the listener: a little less, never silent */
export function behindGain(behind: number): number {
  return 1 - 0.28 * Math.max(0, Math.min(1, behind));
}

export type EngineKind = 'car' | 'scooter' | 'boat' | 'helicopter';

/** a vehicle somebody else is driving, for its engine sound: where it is and how it is being driven */
export interface EngineSource {
  id: string; x: number; z: number; rpm: number; v: number;
  /** height of the source, when it is not on the listener's level (the helicopter) */
  y?: number;
  kind?: EngineKind;
  /** its alarm is sounding (a car being stolen: the hazard bit rides in the pose) */
  alarm?: boolean;
  /** the starter is turning (the crank step rides in the pose) */
  cranking?: boolean;
}

interface EngineVoice {
  id: string;
  osc: OscillatorNode; sub: OscillatorNode; lp: BiquadFilterNode;
  gain: GainNode; road: GainNode; pan: StereoPannerNode;
  noiseSrc: AudioBufferSourceNode;
  alarmOsc: OscillatorNode; alarmSweep: OscillatorNode; alarmGain: GainNode;
  /** last place seen, to know the speed of a source that does not report one (the NPCs) */
  px: number; pz: number; level: number;
}

const MAX_ENGINES = 4;   // the nearest few: a street of engines is a murmur, not forty oscillators (phones)

/**
 * The engines of vehicles other people drive (players and companion NPCs): until #314 they were
 * silent — only your own car made a sound. One shared context, a small pool of voices given to the
 * nearest running engines inside the 50 m range, each panned and attenuated by the shared curve and
 * updated as either side moves, so approaching a car swells and leaving it fades with no jumps.
 * The same voice carries a stolen car's alarm and the starter turning, which ride in the pose.
 */
export class RemoteEngines {
  private ctx?: AudioContext;
  private noise?: AudioBuffer;
  private voices: EngineVoice[] = [];
  private t = 0;
  /** scratch for the nearest few, reused so the frame loop allocates nothing */
  private near: EngineSource[] = [];
  private nearDist: number[] = [];
  /** the gains last set, by source id (tests and the in-game check measure these) */
  readonly levels = new Map<string, number>();

  /** after a click or a key (browsers start audio only then) */
  resume() {
    if (!this.ctx) {
      const AC = (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const n = this.ctx.sampleRate * 2, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      this.noise = b;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  private makeVoice(id: string, x: number, z: number): EngineVoice {
    const c = this.ctx!;
    const osc = c.createOscillator(); osc.type = 'sawtooth';
    const sub = c.createOscillator(); sub.type = 'triangle';
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500; lp.Q.value = 0.8;
    const gain = c.createGain(); gain.gain.value = 0;
    const pan = c.createStereoPanner();
    osc.connect(lp); sub.connect(lp); lp.connect(gain); gain.connect(pan); pan.connect(audioOut(c, 'vehicles'));
    // road and tyre noise under the engine note, louder with speed (rotor wash for the helicopter)
    const src = c.createBufferSource(); src.buffer = this.noise!; src.loop = true;
    const rf = c.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 400;
    const road = c.createGain(); road.gain.value = 0;
    src.connect(rf); rf.connect(road); road.connect(pan);
    // a stolen car's alarm: the same whoop as our own car (car/audio.ts), silent unless sounding
    const alarmOsc = c.createOscillator(); alarmOsc.type = 'square'; alarmOsc.frequency.value = 900;
    const alarmSweep = c.createOscillator(); alarmSweep.type = 'triangle'; alarmSweep.frequency.value = 2.2;
    const sg = c.createGain(); sg.gain.value = 380; alarmSweep.connect(sg); sg.connect(alarmOsc.frequency);
    const af = c.createBiquadFilter(); af.type = 'lowpass'; af.frequency.value = 2500;
    const alarmGain = c.createGain(); alarmGain.gain.value = 0;
    alarmOsc.connect(af); af.connect(alarmGain); alarmGain.connect(pan);
    osc.start(); sub.start(); src.start(); alarmOsc.start(); alarmSweep.start();
    return { id, osc, sub, lp, gain, road, pan, noiseSrc: src, alarmOsc, alarmSweep, alarmGain, px: x, pz: z, level: 0 };
  }

  /**
   * Every frame (throttled inside): `sources` are the vehicles others drive, the listener is at
   * (lx, lz) facing `yaw`, at height `ly` when given. Sources beyond the range, with the engine
   * off and no alarm, get no voice.
   */
  update(dt: number, sources: readonly EngineSource[], lx: number, lz: number, yaw: number, ly = 0) {
    if (!this.ctx || this.ctx.state !== 'running') { this.levels.clear(); return; }
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.1;
    // the nearest few inside the range, picked into scratch arrays (no allocation per update)
    let count = 0;
    for (const s of sources) {
      if (!(s.rpm > 350 || s.alarm || s.cranking)) continue;
      const dy = (s.y ?? ly) - ly;
      const d = Math.hypot(s.x - lx, dy, s.z - lz);
      if (!(d < NOISE_RANGE_M)) continue;
      let at = count;
      while (at > 0 && this.nearDist[at - 1] > d) at--;
      if (at >= MAX_ENGINES) continue;
      const top = Math.min(count, MAX_ENGINES - 1);
      for (let i = top; i > at; i--) { this.near[i] = this.near[i - 1]; this.nearDist[i] = this.nearDist[i - 1]; }
      this.near[at] = s; this.nearDist[at] = d;
      count = Math.min(count + 1, MAX_ENGINES);
    }
    this.levels.clear();
    const c = this.ctx, t = c.currentTime;
    // voices whose vehicle left the range (or stopped): fade out and free the slot
    for (let i = this.voices.length - 1; i >= 0; i--) {
      const v = this.voices[i];
      let wanted = false;
      for (let j = 0; j < count; j++) if (this.near[j].id === v.id) { wanted = true; break; }
      if (wanted) continue;
      v.gain.gain.setTargetAtTime(0, t, 0.08);
      v.road.gain.setTargetAtTime(0, t, 0.08);
      v.alarmGain.gain.setTargetAtTime(0, t, 0.08);
      const dead = v;
      setTimeout(() => {
        dead.osc.stop(); dead.sub.stop(); dead.noiseSrc.stop();
        dead.alarmOsc.stop(); dead.alarmSweep.stop(); dead.pan.disconnect();
      }, 600);
      this.voices.splice(i, 1);
    }
    for (let j = 0; j < count; j++) {
      const s = this.near[j], d = this.nearDist[j];
      let v = this.voices.find((x) => x.id === s.id);
      if (!v) { v = this.makeVoice(s.id, s.x, s.z); this.voices.push(v); }
      const speed = Math.abs(s.v) || Math.hypot(s.x - v.px, s.z - v.pz) / 0.1;
      v.px = s.x; v.pz = s.z;
      const behind = noiseBehind(yaw, s.x - lx, s.z - lz);
      const fade = noiseGain(d, 1.2) * behindGain(behind);
      const kind = s.kind ?? 'car';
      // the note: a car's firing frequency (car/audio.ts); a scooter buzzes higher, a boat
      // thuds lower, the helicopter's rotor beats over its wash
      const f = s.cranking ? 42
        : kind === 'helicopter' ? 55 + Math.min(1, s.rpm / 4200) * 75
        : kind === 'boat' ? Math.max(28, (s.rpm * 2) / 120)
        : kind === 'scooter' ? Math.max(30, (s.rpm * 2) / 120)
        : Math.max(20, (s.rpm * 4) / 120);
      v.osc.frequency.setTargetAtTime(f, t, 0.06);
      v.sub.frequency.setTargetAtTime(f / 2, t, 0.06);
      v.lp.frequency.setTargetAtTime((300 + f * 4) * (1 - 0.45 * behind), t, 0.08);
      const base = kind === 'helicopter' ? 0.11 : kind === 'boat' ? 0.1 : kind === 'scooter' ? 0.09 : 0.14;
      const level = s.rpm > 350 || s.cranking
        ? base * fade * (s.cranking ? 0.55 : 0.55 + 0.45 * Math.min(1, s.rpm / 5000))
        : 0;
      v.level = level;
      v.gain.gain.setTargetAtTime(level, t, 0.07);
      const wash = kind === 'helicopter'
        ? 0.09 * Math.min(1, s.rpm / 4200)
        : 0.05 * Math.min(1, speed / 18);
      v.road.gain.setTargetAtTime(wash * fade, t, 0.1);
      const alarmLevel = s.alarm ? 0.13 * fade : 0;
      v.alarmGain.gain.setTargetAtTime(alarmLevel, t, 0.05);
      v.pan.pan.setTargetAtTime(noisePan(yaw, s.x - lx, s.z - lz), t, 0.07);
      this.levels.set(s.id, Math.max(level, alarmLevel));
    }
  }
}
