/**
 * The ghost of a race: your best run, driven again beside you by a see-through car (mission.ts), and the times you
 * passed each checkpoint in it (the splits shown against the clock).
 *
 * A run is recorded ten times a second (where the car's middle is, its height and heading) and kept in localStorage
 * per race with the splits; a 10 km race of eight minutes is about 80 kB. Pure apart from localStorage (tests stub it).
 */

export const GHOST_DT = 0.1;
/** at most this long a run (s): longer ones are not kept */
const MAX_S = 1800;

export interface GhostRun { dt: number; splits: number[]; time: number; data: Float32Array }
export interface GhostPose { x: number; y: number; z: number; yaw: number }

/** records a run while racing */
export class GhostRecorder {
  private buf: number[] = [];
  private t = 0;
  private next = 0;
  splits: number[] = [];

  /** the clock of the race (s) and where the car is; samples are taken every GHOST_DT */
  sample(t: number, p: GhostPose) {
    this.t = t;
    if (t + 1e-9 < this.next || t > MAX_S) return;
    this.buf.push(p.x, p.y, p.z, p.yaw);
    this.next = (Math.floor(t / GHOST_DT + 1e-6) + 1) * GHOST_DT;
  }
  split(t: number) { this.splits.push(t); }
  /** the run so far, as finished at time `time` */
  run(time = this.t): GhostRun { return { dt: GHOST_DT, splits: [...this.splits], time, data: Float32Array.from(this.buf) }; }
  get samples() { return this.buf.length / 4; }
}

/** where the ghost is at time t of its run (between samples, the heading the short way round); null past its end */
export function ghostAt(run: GhostRun, t: number, out: GhostPose = { x: 0, y: 0, z: 0, yaw: 0 }): GhostPose | null {
  const n = run.data.length / 4;
  if (n === 0 || t < 0 || t > run.time + 0.5) return null;
  const f = Math.min(n - 1, t / run.dt), i = Math.min(n - 1, Math.floor(f)), j = Math.min(n - 1, i + 1), u = f - i;
  const d = run.data, a = i * 4, b = j * 4;
  out.x = d[a] + (d[b] - d[a]) * u;
  out.y = d[a + 1] + (d[b + 1] - d[a + 1]) * u;
  out.z = d[a + 2] + (d[b + 2] - d[a + 2]) * u;
  out.yaw = d[a + 3] + Math.atan2(Math.sin(d[b + 3] - d[a + 3]), Math.cos(d[b + 3] - d[a + 3])) * u;
  return out;
}

/** the split against the best one at the same checkpoint: negative ahead (s), undefined without a best */
export function splitDelta(best: GhostRun | null, i: number, t: number): number | undefined {
  const b = best?.splits[i];
  return b === undefined ? undefined : t - b;
}
/** "+1.2" / "−0.8" (a real minus sign) */
export function formatDelta(d: number): string {
  return `${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(1)}`;
}

// ----------------------------------------------------------------------------------------------- storage
const KEY = (id: string) => `sanpietro-race-ghost-${id}`;

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(s: string): Uint8Array {
  const b = atob(s), out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

export function encodeRun(r: GhostRun): string {
  return JSON.stringify({ v: 1, dt: r.dt, time: r.time, splits: r.splits, data: toBase64(new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength)) });
}
export function decodeRun(s: string): GhostRun | null {
  try {
    const o = JSON.parse(s) as { v: number; dt: number; time: number; splits: number[]; data: string };
    if (o.v !== 1 || !(o.dt > 0) || !(o.time > 0) || !Array.isArray(o.splits)) return null;
    const bytes = fromBase64(o.data);
    if (bytes.length % 16) return null;
    const data = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
    if (!data.every(Number.isFinite)) return null;
    return { dt: o.dt, time: o.time, splits: o.splits.filter((x) => typeof x === 'number' && Number.isFinite(x)), data };
  } catch { return null; }
}

export function loadGhost(id: string): GhostRun | null {
  try { const s = localStorage.getItem(KEY(id)); return s ? decodeRun(s) : null; } catch { return null; }
}
export function saveGhost(id: string, r: GhostRun): void {
  try { localStorage.setItem(KEY(id), encodeRun(r)); } catch { /* private mode, or full: the time is kept anyway */ }
}
