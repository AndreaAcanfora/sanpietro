/**
 * Background streaming queue (#308): the game is entered with only what is
 * around the spawn loaded; everything else arrives through queues like this
 * one, nearest and most-in-view first, a few at a time, so entering is fast
 * and the rest never hitches a frame.
 *
 * A task is wanted while the player is near it: `want` (re)states the wanted
 * set with fresh priorities (call it whenever the player has moved), queued
 * tasks that are no longer wanted are cancelled before they start, and a
 * failed task is retried with backoff instead of hammering the network.
 * Starting work is budgeted: at most `startsPerPump` tasks and `budgetMs`
 * of synchronous starting work per pump (the frame loop pumps via update()).
 */

/** priority score: metres away, discounted when in front of the player.
 *  `view` is the unit facing (x, z); straight ahead counts as 45% nearer,
 *  straight behind 25% farther, so what you look at arrives first. */
export function streamScore(dx: number, dz: number, view?: { x: number; z: number }): number {
  const d = Math.hypot(dx, dz);
  if (!view || d < 1) return d;
  const dot = (dx * view.x + dz * view.z) / d;   // 1 ahead, -1 behind
  return d * (dot >= 0 ? 1 - 0.45 * dot : 1 - 0.25 * dot);
}

export interface StreamTask<T> {
  key: string;
  /** lower first; restated on every want() */
  score: number;
  run: () => Promise<T>;
}

interface Entry<T> {
  key: string;
  score: number;
  run: () => Promise<T>;
  state: 'queued' | 'running' | 'retry';
  attempts: number;
  retryAt: number;
  waiters: { resolve: (v: T | undefined) => void }[];
}

export class StreamQueue<T> {
  private entries = new Map<string, Entry<T>>();
  private running = 0;
  /** tasks finished (or given up on) since the queue was created */
  done = 0;
  constructor(
    private concurrency = 2,
    private startsPerPump = 2,
    private budgetMs = 4,
    private maxAttempts = 4,
    private now: () => number = () => performance.now(),
  ) {}

  /** how many tasks are queued, running or waiting to retry */
  get pending(): number { return this.entries.size; }
  has(key: string): boolean { return this.entries.has(key); }

  /**
   * State the wanted set. New keys are queued, known keys get their fresh
   * score, queued keys missing from the set are cancelled (their waiters
   * resolve undefined). Returns a promise per wanted key, resolving with the
   * task's result, or undefined if it was cancelled or gave up.
   */
  want(tasks: StreamTask<T>[]): Map<string, Promise<T | undefined>> {
    const wanted = new Set(tasks.map((t) => t.key));
    for (const [key, e] of this.entries) {
      if (!wanted.has(key) && e.state !== 'running') {
        this.entries.delete(key);
        for (const w of e.waiters) w.resolve(undefined);
      }
    }
    const out = new Map<string, Promise<T | undefined>>();
    for (const t of tasks) {
      let e = this.entries.get(t.key);
      if (!e) {
        e = { key: t.key, score: t.score, run: t.run, state: 'queued', attempts: 0, retryAt: 0, waiters: [] };
        this.entries.set(t.key, e);
      } else {
        e.score = t.score;
        if (e.state === 'queued') e.run = t.run;
      }
      out.set(t.key, new Promise((resolve) => e!.waiters.push({ resolve })));
    }
    this.pump();
    return out;
  }

  /** start what fits: concurrency, starts-per-pump and the frame budget */
  pump(): void {
    const t0 = this.now();
    let starts = 0;
    while (this.running < this.concurrency && starts < this.startsPerPump) {
      if (starts > 0 && this.now() - t0 > this.budgetMs) break;
      let best: Entry<T> | undefined;
      for (const e of this.entries.values()) {
        if (e.state === 'running') continue;
        if (e.state === 'retry' && this.now() < e.retryAt) continue;
        if (!best || e.score < best.score) best = e;
      }
      if (!best) break;
      starts++;
      this.start(best);
    }
  }

  private start(e: Entry<T>): void {
    e.state = 'running';
    e.attempts++;
    this.running++;
    let p: Promise<T>;
    try { p = e.run(); } catch (err) { p = Promise.reject(err); }
    p.then((v) => {
      this.running--;
      if (this.entries.get(e.key) === e) this.entries.delete(e.key);
      this.done++;
      for (const w of e.waiters) w.resolve(v);
      this.pump();
    }, () => {
      this.running--;
      if (e.attempts < this.maxAttempts && this.entries.get(e.key) === e) {
        e.state = 'retry';
        e.retryAt = this.now() + Math.min(8000, 500 * 2 ** (e.attempts - 1));
      } else {
        if (this.entries.get(e.key) === e) this.entries.delete(e.key);
        this.done++;
        for (const w of e.waiters) w.resolve(undefined);
      }
      this.pump();
    });
  }
}
