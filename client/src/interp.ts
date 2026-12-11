import type { PoseMsg } from './sync';

/**
 * Snapshot interpolation for the other players (players.ts). Their poses arrive 15-30 times a second, unevenly;
 * drawing them always a little in the past (DELAY) leaves two poses around the moment drawn almost every frame,
 * and the player moves between them at the speed they really had, without the lag and the wobble of chasing the
 * last pose. When the next pose is late they carry on with their last velocity for a while (EXTRA), then wait.
 *
 * Each pose carries the sender's clock (ts, ms); SenderClock maps it to ours, so the time between two poses is the
 * time between their sending, not between their arrival. Senders only send when something changed: a long gap
 * before a pose means they stood still meanwhile, and their last pose is held until just before the new one.
 *
 * The server sends the poses of far players less often (server/src/index.ts, interest management): each track
 * learns how often its poses come while the player moves, and draws them further in the past when that is seldom.
 */
export const DELAY = 100;          // ms in the past the others are drawn
export const EXTRA = 250;          // ms they are carried on past their last pose
const GAP = 200;                   // ms between two poses that means they stood still in between
const STEP = 50;                   // ms between two poses while moving (the senders' rate, at least)
const JUMP = 15;                   // m: a longer move between two poses is a teleport (born again, a long jump)
const KEEP = 1500;                 // ms of poses kept before the moment drawn (more when they come seldom)
const RUN = 60;                    // m/s: faster than this between two poses is a teleport too
const moving = (p: PoseMsg) => p.s > 0.1 || (!!p.car && Math.abs(p.car.v) > 0.1);

/** maps a sender's clock to ours: the lowest offset seen (the fastest delivery), creeping up slowly */
export class SenderClock {
  private off?: number;
  map(ts: number | undefined, arrival: number): number {
    if (typeof ts !== 'number' || !Number.isFinite(ts)) return arrival;     // an older client: when it arrived
    const o = arrival - ts;
    if (this.off === undefined || o < this.off || o - this.off > 1000) this.off = o;   // faster, or a new clock
    else this.off += Math.min(0.5, o - this.off);
    return ts + this.off;
  }
}

/** the continuous part of a car's pose */
export interface CarAt { x: number; y: number; z: number; yaw: number; pi: number; ro: number }
/** where a player is at a moment: position and heading, the car's place, and the pose in force then (the rest) */
export interface Sample { x: number; y: number; z: number; h: number; car?: CarAt; pose: PoseMsg }

interface Snap { t: number; p: PoseMsg }

const ang = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const carAt = (p: PoseMsg): CarAt | undefined => p.car && { x: p.car.x, y: p.car.y, z: p.car.z, yaw: p.car.yaw, pi: p.car.pi, ro: p.car.ro };
const sameCar = (a: PoseMsg, b: PoseMsg) => !!a.car && !!b.car && a.car.id === b.car.id;

export class Track {
  private snaps: Snap[] = [];
  private clock = new SenderClock();
  /** the last pose was a teleport (or came after reset()): drawn there at once, not slid to */
  jumped = false;
  private fresh = false;
  /** the usual time between their poses while they move (ms): STEP near us, more far away */
  iv = STEP;
  /** how far in the past they are drawn (ms): DELAY, more when their poses come seldom (adapt()) */
  delay = DELAY;
  /** the sender's clock on the newest pose: a pose that is not newer is a copy (voice.ts sends one straight) */
  private lastTs?: number;

  get empty() { return this.snaps.length === 0; }
  get last(): PoseMsg | undefined { return this.snaps[this.snaps.length - 1]?.p; }

  /** the next pose starts afresh (born again: no sliding from where they died) */
  reset() { this.fresh = true; }

  /** a gap between two poses longer than this means they stood still */
  private get gap() { return Math.max(GAP, this.iv * 2.5); }

  /** a pose arrived; false if it was a copy of one we have (its details, the server's, replace that one's) or older */
  push(p: PoseMsg, arrival: number): boolean {
    if (typeof p.ts === 'number' && this.lastTs !== undefined && p.ts <= this.lastTs && this.lastTs - p.ts < 60000) {
      const last = this.snaps[this.snaps.length - 1];
      if (last && last.p.ts === p.ts) last.p = p;
      return false;
    }
    if (typeof p.ts === 'number') this.lastTs = p.ts;
    let t = this.clock.map(p.ts, arrival);
    const prev = this.snaps[this.snaps.length - 1];
    if (prev) {
      if (t <= prev.t) t = prev.t + 1;
      const gap = t - prev.t, far = JUMP + RUN * gap / 1000;
      if (this.fresh || Math.hypot(p.x - prev.p.x, p.z - prev.p.z) > far || Math.abs(p.y - prev.p.y) > far) {
        this.snaps = [];
        this.jumped = true;
        this.fresh = false;
      } else {
        if (gap < 2000 && moving(prev.p)) this.iv += (Math.max(STEP / 2, gap) - this.iv) * (gap > this.iv ? 0.5 : 0.25);
        if (gap > this.gap && t - this.iv > prev.t) this.snaps.push({ t: t - this.iv, p: prev.p });   // still until just before
      }
    }
    this.snaps.push({ t, p });
    // the old ones: keep two before the moment drawn, at least
    const old = arrival - this.delay - KEEP;
    while (this.snaps.length > 2 && this.snaps[1].t < old) this.snaps.shift();
    return true;
  }

  /** move the delay towards what the poses' rate needs, slowly (time drawn runs at most 30% slower or faster) */
  adapt(dtMs: number) {
    const want = Math.max(DELAY, this.iv * 1.2 + 20), d = want - this.delay;
    this.delay += Math.sign(d) * Math.min(Math.abs(d), 0.3 * dtMs);
  }

  /** where they are drawn at time `rt` (ours, ms: now - delay) */
  sample(rt: number): Sample | undefined {
    const s = this.snaps;
    if (!s.length) return undefined;
    let i = s.length - 1;
    while (i > 0 && s[i].t > rt) i--;
    const a = s[i];
    if (rt <= a.t || i === s.length - 1) {
      // before the first pose, or past the last one: carried on with the last velocity for a while
      const out: Sample = { x: a.p.x, y: a.p.y, z: a.p.z, h: a.p.h, car: carAt(a.p), pose: a.p };
      const b = s[i - 1];
      if (rt > a.t && b && a.t - b.t <= this.gap && moving(a.p)) {
        const dt = Math.min(rt - a.t, Math.max(EXTRA, this.iv)) / (a.t - b.t);
        out.x += (a.p.x - b.p.x) * dt; out.y += (a.p.y - b.p.y) * dt; out.z += (a.p.z - b.p.z) * dt;
        out.h += Math.max(-0.5, Math.min(0.5, ang(b.p.h, a.p.h) * dt));
        if (out.car && sameCar(a.p, b.p)) {
          const ca = a.p.car!, cb = b.p.car!;
          out.car.x += (ca.x - cb.x) * dt; out.car.y += (ca.y - cb.y) * dt; out.car.z += (ca.z - cb.z) * dt;
          out.car.yaw += Math.max(-0.5, Math.min(0.5, ang(cb.yaw, ca.yaw) * dt));
        }
      }
      return out;
    }
    const b = s[i + 1], f = (rt - a.t) / (b.t - a.t);
    const out: Sample = {
      x: a.p.x + (b.p.x - a.p.x) * f, y: a.p.y + (b.p.y - a.p.y) * f, z: a.p.z + (b.p.z - a.p.z) * f,
      h: a.p.h + ang(a.p.h, b.p.h) * f, car: carAt(a.p), pose: a.p,
    };
    if (out.car && sameCar(a.p, b.p)) {
      const ca = a.p.car!, cb = b.p.car!;
      out.car = { x: ca.x + (cb.x - ca.x) * f, y: ca.y + (cb.y - ca.y) * f, z: ca.z + (cb.z - ca.z) * f,
        yaw: ca.yaw + ang(ca.yaw, cb.yaw) * f, pi: ca.pi + (cb.pi - ca.pi) * f, ro: ca.ro + (cb.ro - ca.ro) * f };
    }
    return out;
  }
}
