import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decodeRun, encodeRun, formatDelta, GHOST_DT, GhostRecorder, ghostAt, loadGhost, saveGhost, splitDelta } from '../src/ghost';

/** a run along +x at 10 m/s, turning through the wrap of the heading */
function drive(seconds: number, fps = 60) {
  const r = new GhostRecorder();
  for (let i = 0; i <= seconds * fps; i++) {
    const t = i / fps;
    r.sample(t, { x: 10 * t, y: 2, z: 0, yaw: Math.PI - 0.2 + 0.4 * (t / seconds) });
    if (i > 0 && i % (fps * 5) === 0) r.split(t);
  }
  return r;
}

describe('recording a run', () => {
  it('samples ten times a second whatever the frame rate', () => {
    expect(drive(20, 60).samples).toBe(201);
    expect(drive(20, 144).samples).toBe(201);
    expect(drive(20, 30).samples).toBe(201);
  });

  it('plays it back between samples, the heading the short way round', () => {
    const run = drive(20).run(20);
    const p = ghostAt(run, 7.25)!;
    expect(p.x).toBeCloseTo(72.5, 3);
    expect(p.y).toBe(2);
    // the heading crosses ±π; between two samples it never swings the long way round
    for (let t = 0; t < 20; t += 0.05) {
      const a = ghostAt(run, t)!.yaw, b = ghostAt(run, t + 0.05)!.yaw;
      expect(Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))).toBeLessThan(0.01);
    }
    expect(ghostAt(run, -1)).toBeNull();
    expect(ghostAt(run, 25)).toBeNull();                        // gone once its run is over
  });

  it('keeps the checkpoint times, and tells ahead from behind', () => {
    const run = drive(20).run(20);
    expect(run.splits).toEqual([5, 10, 15, 20]);
    expect(splitDelta(run, 1, 9.2)).toBeCloseTo(-0.8, 6);
    expect(splitDelta(run, 1, 11.3)).toBeCloseTo(1.3, 6);
    expect(splitDelta(run, 9, 11)).toBeUndefined();
    expect(splitDelta(null, 0, 11)).toBeUndefined();
    expect(formatDelta(-0.84)).toBe('−0.8');
    expect(formatDelta(1.26)).toBe('+1.3');
  });
});

describe('keeping the best run', () => {
  let store: Record<string, string>;
  beforeEach(() => {
    store = {};
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; },
    };
  });
  afterEach(() => { delete (globalThis as { localStorage?: unknown }).localStorage; });

  it('survives the trip through localStorage exactly', () => {
    const run = drive(30).run(30);
    saveGhost('giunco', run);
    const back = loadGhost('giunco')!;
    expect(back.time).toBe(30);
    expect(back.dt).toBe(GHOST_DT);
    expect(back.splits).toEqual(run.splits);
    expect(Array.from(back.data)).toEqual(Array.from(run.data));
    expect(loadGhost('faro')).toBeNull();
  });

  it('is small: a ten-minute run in about 100 kB', () => {
    expect(encodeRun(drive(600, 10).run(600)).length).toBeLessThan(140_000);
  });

  it('refuses what is not a run', () => {
    expect(decodeRun('nonsense')).toBeNull();
    expect(decodeRun(JSON.stringify({ v: 2, dt: 0.1, time: 3, splits: [], data: '' }))).toBeNull();
    expect(decodeRun(JSON.stringify({ v: 1, dt: 0.1, time: 3, splits: [], data: btoa('abc') }))).toBeNull();
  });
});
