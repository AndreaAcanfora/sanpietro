import { describe, expect, it } from 'vitest';
import { StreamQueue, streamScore } from '../src/stream';

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('streamScore (#308)', () => {
  it('what is ahead counts nearer than what is behind, at the same distance', () => {
    const view = { x: 0, z: -1 };   // facing north
    expect(streamScore(0, -100, view)).toBeLessThan(100);
    expect(streamScore(0, 100, view)).toBeGreaterThan(100);
    expect(streamScore(100, 0, view)).toBe(100);
    expect(streamScore(30, 40)).toBe(50);
  });
});

describe('StreamQueue (#308)', () => {
  it('starts nearest first and caps concurrency', async () => {
    const q = new StreamQueue<string>(2, 2, 1000);
    const started: string[] = [];
    const gates = new Map<string, () => void>();
    const task = (key: string, score: number) => ({
      key, score,
      run: () => new Promise<string>((res) => { started.push(key); gates.set(key, () => res(key)); }),
    });
    const waits = q.want([task('far', 300), task('near', 10), task('mid', 100), task('last', 400)]);
    expect(started).toEqual(['near', 'mid']);
    gates.get('near')!();
    await tick();
    expect(started).toEqual(['near', 'mid', 'far']);
    gates.get('mid')!(); gates.get('far')!();
    await tick();
    expect(started).toEqual(['near', 'mid', 'far', 'last']);
    gates.get('last')!();
    await expect(waits.get('near')).resolves.toBe('near');
    expect(q.pending).toBe(0);
    expect(q.done).toBe(4);
  });

  it('reprioritises queued tasks when the player moves, and cancels unwanted ones', async () => {
    const q = new StreamQueue<string>(1, 1, 1000);
    const started: string[] = [];
    let release!: () => void;
    const task = (key: string, score: number) => ({
      key, score,
      run: () => new Promise<string>((res) => { started.push(key); if (key === 'a') release = () => res(key); else res(key); }),
    });
    q.want([task('a', 1), task('b', 50), task('c', 60)]);
    expect(started).toEqual(['a']);
    // the player turned: c is now nearest, b is no longer wanted at all
    const waits = q.want([task('a', 1), task('c', 5)]);
    release();
    await tick(); await tick();
    expect(started).toEqual(['a', 'c']);
    await expect(waits.get('c')).resolves.toBe('c');
  });

  it('retries a failure with backoff, then gives up without hanging the waiter', async () => {
    let now = 0;
    const q = new StreamQueue<string>(1, 1, 1000, 3, () => now);
    let tries = 0;
    const waits = q.want([{ key: 'x', score: 1, run: () => { tries++; return Promise.reject(new Error('net')); } }]);
    await tick();
    expect(tries).toBe(1);
    q.pump();                       // backoff not over: no hammering
    await tick();
    expect(tries).toBe(1);
    now = 600; q.pump();
    await tick();
    expect(tries).toBe(2);
    now = 2000; q.pump();
    await tick();
    expect(tries).toBe(3);
    await expect(waits.get('x')).resolves.toBeUndefined();
    expect(q.pending).toBe(0);
  });

  it('a task that succeeds on retry resolves its waiter', async () => {
    let now = 0;
    const q = new StreamQueue<string>(1, 1, 1000, 4, () => now);
    let tries = 0;
    const waits = q.want([{ key: 'x', score: 1, run: () => (++tries < 2 ? Promise.reject(new Error('net')) : Promise.resolve('ok')) }]);
    await tick();
    now = 600; q.pump();
    await expect(waits.get('x')).resolves.toBe('ok');
  });
});
