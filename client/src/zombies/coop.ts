/**
 * Zombie co-op, the wire (server/src/index.ts documents the messages): one player of the room hosts the horde and
 * runs its simulation (sim.ts); the others get a snapshot of it eight times a second and draw it. This file holds
 * what both sides must agree on and nothing else, so a test can check it without a page: the snapshot's binary
 * layout, and who the horde should chase.
 *
 * One zombie is 10 bytes: slot, x and z (decimetres from ORIGIN_X / ORIGIN_Z, signed 16 bit), yaw (256 steps),
 * state and body (state in the low three bits, the body above), speed (1/40 m/s), tint (1/255), lift (1/200 m).
 * The slots are the host's own, so a guest keeps a Horde of the same size and overwrites it.
 */
import { MAX_ALIVE, Z, type Horde } from './sim';

export const SNAP_HZ = 8;
/** the zone's south-west corner is near here: positions are stored relative to it, in decimetres */
const BASE_X = 3200, BASE_Z = -900;
export const RECORD = 10;

export interface SnapHead {
  wave: number;
  /** 0 break, 1 wave */
  phase: 0 | 1;
  /** zombies and hounds still to put down (to come out, plus those on their feet) */
  left: number;
  /** seconds to the next wave, while it is a break */
  breakT: number;
  /** the planks of every barricade, in the order of `bars` */
  planks: number[];
}

const b64 = (u: Uint8Array): string => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string): Uint8Array => { const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };

/** the horde as a base64 string (only the zombies on their feet and the ones lying down) */
export function encodeHorde(h: Horde): string {
  const buf = new Uint8Array(h.cap * RECORD);
  const dv = new DataView(buf.buffer);
  let n = 0;
  for (let i = 0; i < h.cap; i++) {
    const st = h.state[i];
    if (st === Z.Free) continue;
    const o = n++ * RECORD;
    dv.setUint8(o, i);
    dv.setInt16(o + 1, clamp16(Math.round((h.x[i] - BASE_X) * 10)), true);
    dv.setInt16(o + 3, clamp16(Math.round((h.z[i] - BASE_Z) * 10)), true);
    const yaw = ((h.yaw[i] % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    dv.setUint8(o + 5, Math.round(yaw / (2 * Math.PI) * 255));
    dv.setUint8(o + 6, st | (h.variant[i] & 3) << 3);
    dv.setUint8(o + 7, Math.min(255, Math.round(h.speed[i] * 40)));
    dv.setUint8(o + 8, Math.round(Math.min(1, Math.max(0, h.tint[i])) * 255));
    dv.setUint8(o + 9, Math.min(255, Math.round(Math.max(0, h.lift[i]) * 200)));
  }
  return b64(buf.subarray(0, n * RECORD));
}

const clamp16 = (v: number) => Math.max(-32768, Math.min(32767, v));

export interface Mirror {
  /** where each slot is going (the guest eases towards it) */
  tx: Float32Array; tz: Float32Array; tyaw: Float32Array;
  /** the previous state, to restart the animation clock on a change */
  prev: Uint8Array;
}
export function makeMirror(cap: number): Mirror {
  return { tx: new Float32Array(cap), tz: new Float32Array(cap), tyaw: new Float32Array(cap), prev: new Uint8Array(cap) };
}

/**
 * Lay a snapshot over the guest's horde. Slots the snapshot does not list are freed; a slot that is new or has
 * changed state restarts its animation clock; a new one starts where it is (no flight from the origin).
 */
export function applyHorde(h: Horde, m: Mirror, data: string): void {
  let u: Uint8Array;
  try { u = unb64(data); } catch { return; }
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  const seen = new Uint8Array(h.cap);
  for (let o = 0; o + RECORD <= u.length; o += RECORD) {
    const i = dv.getUint8(o);
    if (i >= h.cap) continue;
    seen[i] = 1;
    const x = dv.getInt16(o + 1, true) / 10 + BASE_X, z = dv.getInt16(o + 3, true) / 10 + BASE_Z;
    const sv = dv.getUint8(o + 6), st = sv & 7;
    const fresh = h.state[i] === Z.Free;
    m.tx[i] = x; m.tz[i] = z;
    m.tyaw[i] = dv.getUint8(o + 5) / 255 * 2 * Math.PI;
    if (fresh) { h.x[i] = x; h.z[i] = z; h.yaw[i] = m.tyaw[i]; h.t[i] = 0; }
    if (st !== m.prev[i] || fresh) h.t[i] = 0;
    m.prev[i] = st;
    h.state[i] = st;
    h.variant[i] = sv >> 3 & 3;
    h.speed[i] = dv.getUint8(o + 7) / 40;
    h.tint[i] = dv.getUint8(o + 8) / 255;
    h.lift[i] = dv.getUint8(o + 9) / 200;
  }
  for (let i = 0; i < h.cap; i++) if (!seen[i] && h.state[i] !== Z.Free) { h.state[i] = Z.Free; m.prev[i] = 0; }
}

/** one frame of a guest: the animation clocks run, the bodies ease to where the host last said (about a tenth of a second) */
export function easeHorde(h: Horde, m: Mirror, dt: number, ground: (x: number, z: number) => number): void {
  const k = Math.min(1, dt * 14);
  for (let i = 0; i < h.cap; i++) {
    if (h.state[i] === Z.Free) continue;
    h.t[i] += dt;
    h.x[i] += (m.tx[i] - h.x[i]) * k;
    h.z[i] += (m.tz[i] - h.z[i]) * k;
    let d = m.tyaw[i] - h.yaw[i];
    d = ((d + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    h.yaw[i] += d * k;
    h.y[i] = ground(h.x[i], h.z[i]) + h.lift[i];
  }
}

export interface Who { id: string; x: number; z: number }
/**
 * The player the flow field leads to: the one nearest to where the horde is (its mean), and the one it already
 * follows unless another is a third nearer, so two players do not make it flip every moment.
 */
export function chaseTarget(players: Who[], horde: { x: number; z: number } | null, current?: string): Who | undefined {
  if (!players.length) return undefined;
  if (players.length === 1 || !horde) return players.find((p) => p.id === current) ?? players[0];
  const d = (p: Who) => Math.hypot(p.x - horde.x, p.z - horde.z);
  let best = players[0];
  for (const p of players) if (d(p) < d(best)) best = p;
  const cur = players.find((p) => p.id === current);
  return cur && d(cur) <= d(best) * 1.33 + 2 ? cur : best;
}

/** where the zombies on their feet are, on average (the point the horde is coming from), or null with none */
export function hordeCentre(h: Horde): { x: number; z: number } | null {
  let sx = 0, sz = 0, n = 0;
  for (let i = 0; i < h.cap; i++) if (h.state[i] >= Z.Walk && h.state[i] <= Z.Bite) { sx += h.x[i]; sz += h.z[i]; n++; }
  return n ? { x: sx / n, z: sz / n } : null;
}

export { MAX_ALIVE };
