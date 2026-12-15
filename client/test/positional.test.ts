import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOISE_RANGE_M, RemoteEngines, behindGain, noiseBehind, noiseFade, noiseGain, noisePan } from '../src/positional';

// Issue #314: another user's noises are heard only within 50 m, louder the nearer, silent beyond.
// The voice chat is the one exception (global, voice.ts) and is not on this curve.
describe('noiseGain (issue #314)', () => {
  it('is full at the source and exactly zero at and beyond 50 m', () => {
    expect(noiseGain(0)).toBe(1);
    expect(noiseGain(-3)).toBe(1);
    expect(noiseGain(NOISE_RANGE_M)).toBe(0);
    expect(noiseGain(51)).toBe(0);
    expect(noiseGain(400)).toBe(0);
  });

  it('falls monotonically from near to far', () => {
    let prev = Infinity;
    for (let d = 0; d <= 60; d += 0.5) {
      const g = noiseGain(d);
      expect(g).toBeLessThanOrEqual(prev);
      prev = g;
    }
  });

  it('is loud nearby, quiet far away, and nearly silent just inside the boundary (no cut)', () => {
    expect(noiseGain(5)).toBeGreaterThan(0.8);
    expect(noiseGain(25)).toBeGreaterThan(0.25);
    expect(noiseGain(25)).toBeLessThan(0.45);
    expect(noiseGain(49)).toBeLessThan(0.01);
    // the last metre changes almost nothing: leaving the range is a fade, not a switch
    expect(noiseGain(49) - noiseGain(50)).toBeLessThan(0.01);
    expect(noiseGain(45) - noiseGain(46)).toBeLessThan(0.02);
  });

  it('a gentler exponent (engines) carries a little further but still ends at 50 m', () => {
    expect(noiseGain(25, 1.2)).toBeGreaterThan(noiseGain(25));
    expect(noiseGain(50, 1.2)).toBe(0);
  });
});

describe('noiseFade (sounds that already attenuate by themselves)', () => {
  it('keeps the near field and closes to zero at 50 m', () => {
    expect(noiseFade(0)).toBe(1);
    expect(noiseFade(10)).toBeGreaterThan(0.99);
    expect(noiseFade(40)).toBeGreaterThan(0.4);
    expect(noiseFade(40)).toBeLessThan(0.7);
    expect(noiseFade(49)).toBeLessThan(0.1);
    expect(noiseFade(50)).toBe(0);
    expect(noiseFade(120)).toBe(0);
  });
});

describe('noisePan', () => {
  it('pans right for a source to the right, left for one to the left', () => {
    // facing north (yaw 0): east is right, west is left, north/south are centred
    expect(noisePan(0, 10, 0)).toBeCloseTo(1);
    expect(noisePan(0, -10, 0)).toBeCloseTo(-1);
    expect(noisePan(0, 0, -10)).toBeCloseTo(0);
    expect(noisePan(0, 0, 10)).toBeCloseTo(0);
    // facing east (yaw -pi/2): south is right, north is left
    expect(noisePan(-Math.PI / 2, 0, 10)).toBeCloseTo(1);
    expect(noisePan(-Math.PI / 2, 0, -10)).toBeCloseTo(-1);
  });

  it('is centred at the source and always within -1..1', () => {
    expect(noisePan(1.3, 0, 0)).toBe(0);
    for (const yaw of [0, 0.7, -2.1, 3.1]) for (const [dx, dz] of [[5, 5], [-3, 9], [12, -4]])
      expect(Math.abs(noisePan(yaw, dx, dz))).toBeLessThanOrEqual(1);
  });
});

describe('noiseBehind (front and back)', () => {
  it('is 0 in front and beside, 1 straight behind', () => {
    // facing north (yaw 0): north is in front, south behind, east/west beside
    expect(noiseBehind(0, 0, -10)).toBeCloseTo(0);
    expect(noiseBehind(0, 0, 10)).toBeCloseTo(1);
    expect(noiseBehind(0, 10, 0)).toBeCloseTo(0);
    expect(noiseBehind(0, -10, 0)).toBeCloseTo(0);
    expect(noiseBehind(0, 0, 0)).toBe(0);
    // facing east (yaw -pi/2): west is behind
    expect(noiseBehind(-Math.PI / 2, -10, 0)).toBeCloseTo(1);
    expect(noiseBehind(-Math.PI / 2, 10, 0)).toBeCloseTo(0);
  });

  it('a sound behind keeps most of its volume, but measurably less than in front', () => {
    expect(behindGain(0)).toBe(1);
    expect(behindGain(1)).toBeLessThan(0.8);
    expect(behindGain(1)).toBeGreaterThan(0.5);
  });
});

// A WebAudio stub just deep enough for RemoteEngines: nodes that record their gain targets.
class FakeParam { value = 0; setTargetAtTime(v: number) { this.value = v; } }
class FakeNode {
  gain = new FakeParam(); pan = new FakeParam(); frequency = new FakeParam(); Q = new FakeParam();
  type = ''; buffer: unknown; loop = false;
  connect() { return this; } disconnect() {} start() {} stop() {}
}
class FakeContext {
  state = 'running'; currentTime = 0; sampleRate = 8000; destination = new FakeNode();
  createBuffer(_ch: number, n: number) { return { getChannelData: () => new Float32Array(n) }; }
  createOscillator() { return new FakeNode(); }
  createBiquadFilter() { return new FakeNode(); }
  createGain() { return new FakeNode(); }
  createStereoPanner() { return new FakeNode(); }
  createBufferSource() { return new FakeNode(); }
  resume() { return Promise.resolve(); }
}

describe('RemoteEngines (continuous positional sound)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  const engines = () => {
    vi.stubGlobal('AudioContext', FakeContext);
    const e = new RemoteEngines();
    e.resume();
    return e;
  };
  const at = (d: number) => [{ id: 'car', x: d, z: 0, rpm: 3000, v: 10 }];

  it('measures 5 / 25 / 49 m falling and silence beyond 50 m', () => {
    const e = engines();
    const levels = [5, 25, 49, 50, 55, 120].map((d) => {
      e.update(0.2, at(d), 0, 0, 0);
      return e.levels.get('car') ?? 0;
    });
    expect(levels[0]).toBeGreaterThan(0.09);
    expect(levels[1]).toBeGreaterThan(0.03);
    expect(levels[1]).toBeLessThan(levels[0] / 1.5);
    expect(levels[2]).toBeGreaterThan(0);
    expect(levels[2]).toBeLessThan(0.002);
    expect(levels.slice(3)).toEqual([0, 0, 0]);
  });

  it('approaching and leaving follow the distance with no jumps', () => {
    const e = engines();
    const approach = [60, 50, 45, 35, 25, 15, 5].map((d) => {
      e.update(0.2, at(d), 0, 0, 0);
      return e.levels.get('car') ?? 0;
    });
    for (let i = 1; i < approach.length; i++) expect(approach[i]).toBeGreaterThanOrEqual(approach[i - 1]);
    expect(approach[0]).toBe(0);
    expect(approach[1]).toBe(0);
    expect(approach[2]).toBeLessThan(0.01);   // just inside the range: a fade-in, not a switch
    const leave = [5, 15, 25, 35, 45, 50, 60].map((d) => {
      e.update(0.2, at(d), 0, 0, 0);
      return e.levels.get('car') ?? 0;
    });
    for (let i = 1; i < leave.length; i++) expect(leave[i]).toBeLessThanOrEqual(leave[i - 1]);
    expect(leave[leave.length - 1]).toBe(0);
  });

  it('keeps the last levels between throttled updates', () => {
    const e = engines();
    e.update(0.2, at(10), 0, 0, 0);
    const level = e.levels.get('car');
    e.update(0.01, at(10), 0, 0, 0);   // inside the 0.1 s throttle: no recompute, no clearing
    expect(e.levels.get('car')).toBe(level);
  });

  it('a helicopter overhead beyond 50 m of height is silent, one nearby is heard', () => {
    const e = engines();
    e.update(0.2, [{ id: 'heli', x: 0, y: 60, z: 0, rpm: 4200, v: 0, kind: 'helicopter' }], 0, 0, 0, 0);
    expect(e.levels.get('heli') ?? 0).toBe(0);
    e.update(0.2, [{ id: 'heli', x: 0, y: 20, z: 0, rpm: 4200, v: 0, kind: 'helicopter' }], 0, 0, 0, 0);
    expect(e.levels.get('heli')).toBeGreaterThan(0.02);
  });

  it('an alarm sounds with the engine off, and only the nearest four get a voice', () => {
    const e = engines();
    e.update(0.2, [{ id: 'alarm', x: 8, z: 0, rpm: 0, v: 0, alarm: true }], 0, 0, 0);
    expect(e.levels.get('alarm')).toBeGreaterThan(0.05);
    const many = [5, 10, 15, 20, 25, 30].map((d, i) => ({ id: `car${i}`, x: d, z: 0, rpm: 3000, v: 5 }));
    e.update(0.2, many, 0, 0, 0);
    expect(e.levels.size).toBe(4);
    expect(e.levels.has('car0')).toBe(true);
    expect(e.levels.has('car5')).toBe(false);
  });
});
