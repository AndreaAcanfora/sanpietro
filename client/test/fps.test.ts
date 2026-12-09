import { describe, expect, it } from 'vitest';
import { FpsCounter, FpsMeter, fpsEnabled, storeFpsEnabled } from '../src/fps';

const feed = (m: FpsMeter, dt: number, n: number) => {
  let updated = false;
  for (let i = 0; i < n; i++) updated = m.sample(dt) || updated;
  return updated;
};
const fakeStore = (init: Record<string, string> = {}) => {
  const data = { ...init };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
};

describe('FpsMeter', () => {
  it('reads about 60 fps from a half second of 60 Hz frames, updating only at the window end', () => {
    const m = new FpsMeter();
    expect(feed(m, 1 / 60, 29)).toBe(false);          // not yet half a second
    expect(m.sample(1 / 60)).toBe(true);
    expect(m.fps).toBeCloseTo(60, 0);
    expect(m.ms).toBeCloseTo(1000 / 60, 1);
  });

  it('averages uneven frames over the window', () => {
    const m = new FpsMeter();
    // 10 frames of 10 ms + 10 frames of 40 ms = 20 frames in 0.5 s = 40 fps
    feed(m, 0.01, 10);
    expect(feed(m, 0.04, 10)).toBe(true);
    expect(m.fps).toBeCloseTo(40, 0);
  });

  it('a long gap (background tab) restarts the window instead of tanking the reading', () => {
    const m = new FpsMeter();
    feed(m, 1 / 60, 15);
    expect(m.sample(30)).toBe(false);                 // half a minute away
    expect(feed(m, 1 / 60, 30)).toBe(true);
    expect(m.fps).toBeCloseTo(60, 0);                 // only the frames after the gap count
  });

  it('ignores zero, negative and non-finite deltas', () => {
    const m = new FpsMeter();
    for (const dt of [0, -1 / 60, NaN, Infinity]) expect(m.sample(dt)).toBe(false);
    expect(feed(m, 1 / 30, 15)).toBe(true);
    expect(m.fps).toBeCloseTo(30, 0);
  });
});

describe('fps on/off choice', () => {
  it('is on by default, and only an explicit off turns it off', () => {
    expect(fpsEnabled(fakeStore())).toBe(true);
    expect(fpsEnabled(fakeStore({ 'sanpietro-fps': '1' }))).toBe(true);
    expect(fpsEnabled(fakeStore({ 'sanpietro-fps': '0' }))).toBe(false);
    expect(fpsEnabled(fakeStore({ 'sanpietro-fps': 'junk' }))).toBe(true);
  });

  it('persists the choice', () => {
    const s = fakeStore();
    storeFpsEnabled(false, s);
    expect(fpsEnabled(s)).toBe(false);
    storeFpsEnabled(true, s);
    expect(fpsEnabled(s)).toBe(true);
  });

  it('the counter shows, hides and remembers; while off it does no work', () => {
    const s = fakeStore();
    const el = { hidden: false, textContent: '' } as HTMLElement;
    const c = new FpsCounter(el, s);
    expect(c.enabled).toBe(true);
    expect(el.hidden).toBe(false);
    for (let i = 0; i < 30; i++) c.frame(1 / 60);
    expect(el.textContent).toMatch(/^60 FPS · 16\.7 ms$/);

    expect(c.toggle()).toBe(false);
    expect(el.hidden).toBe(true);
    expect(fpsEnabled(s)).toBe(false);                // remembered for the next session
    const shown = el.textContent;
    for (let i = 0; i < 60; i++) c.frame(1 / 30);     // off: nothing is measured or drawn
    expect(el.textContent).toBe(shown);
    expect(c.fps).toBe(0);

    expect(c.toggle()).toBe(true);
    expect(el.hidden).toBe(false);
    expect(el.textContent).toBe('— FPS');             // fresh window, no stale number
  });

  it('starts hidden when the player turned it off last time', () => {
    const el = { hidden: false, textContent: '' } as HTMLElement;
    const c = new FpsCounter(el, fakeStore({ 'sanpietro-fps': '0' }));
    expect(c.enabled).toBe(false);
    expect(el.hidden).toBe(true);
  });
});
