import type { CarPose } from './car/steal';
import type { SupPoseInfo } from './supsave';

/**
 * Poses in binary (the game and the server, server/src/index.ts): a pose is sent 15 times a second by every
 * player and relayed to every other one, so it is the bulk of the traffic. As JSON it takes 130-400 bytes, here
 * 30-110. Only the shape changes: what comes out is checked by the same rules as a JSON pose.
 *
 * Little endian: u8 kind (POSE), the player's id (server to game only), u32 ts + 1 (0: none), f32 x y z,
 * heading (angle), u16 speed (cm/s), u16 flags, then the optional parts the flags announce, in the flags' order.
 * Strings: u8 length, UTF-8 bytes. Angles: i16, 1/10000 rad, wrapped to ±π.
 */
export const POSE = 1;

/** what a pose carries (sync.ts PoseMsg; spelled out here so the server needs nothing of the game's network code) */
export interface WirePose {
  x: number; y: number; z: number; h: number; s: number; fly?: boolean; v?: boolean; c?: string; m?: number; a?: number; p?: number;
  carry?: { key?: string; asset?: string; x: number; y: number; z: number; yaw: number } | null; heli?: boolean;
  car?: CarPose; ride?: { id: string; seat: number }; e?: number; q?: number; peace?: boolean; ts?: number;
  /** the submachine gun out instead of the pistol (combat.ts) */
  w?: string;
  /** on a SUP board at Guidi (sup.ts): board, slot, pose, stroke phase/side */
  sup?: SupPoseInfo;
}

const F = { fly: 1, v: 2, a: 4, peace: 8, m: 16, p: 32, e: 64, c: 128, carry: 256, car: 512, ride: 1024, w: 2048, heli: 4096, br: 8192, sup: 16384, dm: 32768 } as const;

const enc = new TextEncoder(), dec = new TextDecoder();
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clampI16 = (v: number) => Math.max(-32768, Math.min(32767, Math.round(v)));
const clampU16 = (v: number) => Math.max(0, Math.min(65535, Math.round(v)));

class Writer {
  private buf = new ArrayBuffer(128);
  private dv = new DataView(this.buf);
  n = 0;
  private room(k: number) {
    if (this.n + k <= this.buf.byteLength) return;
    const b = new ArrayBuffer(Math.max(this.buf.byteLength * 2, this.n + k));
    new Uint8Array(b).set(new Uint8Array(this.buf));
    this.buf = b; this.dv = new DataView(b);
  }
  u8(v: number) { this.room(1); this.dv.setUint8(this.n, v); this.n += 1; }
  u16(v: number) { this.room(2); this.dv.setUint16(this.n, clampU16(v), true); this.n += 2; }
  i16(v: number) { this.room(2); this.dv.setInt16(this.n, clampI16(v), true); this.n += 2; }
  u32(v: number) { this.room(4); this.dv.setUint32(this.n, v >>> 0, true); this.n += 4; }
  f32(v: number) { this.room(4); this.dv.setFloat32(this.n, v, true); this.n += 4; }
  ang(v: number) { this.i16(wrap(v) * 10000); }
  str(s: string) { const b = enc.encode(s).subarray(0, 255); this.u8(b.length); this.room(b.length); new Uint8Array(this.buf, this.n, b.length).set(b); this.n += b.length; }
  done() { return this.buf.slice(0, this.n); }
}

class Reader {
  private dv: DataView;
  n = 0;
  constructor(private buf: ArrayBuffer) { this.dv = new DataView(buf); }
  u8() { return this.dv.getUint8(this.n++); }
  u16() { const v = this.dv.getUint16(this.n, true); this.n += 2; return v; }
  i16() { const v = this.dv.getInt16(this.n, true); this.n += 2; return v; }
  u32() { const v = this.dv.getUint32(this.n, true); this.n += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.n, true); this.n += 4; return v; }
  ang() { return this.i16() / 10000; }
  str() {
    const k = this.u8();
    if (this.n + k > this.buf.byteLength) throw new RangeError('short');
    const s = dec.decode(new Uint8Array(this.buf, this.n, k)); this.n += k; return s;
  }
}

/** a pose as bytes; with `id` (the server relaying it) the player it is of */
export function encodePose(p: WirePose, id?: string): ArrayBuffer {
  const w = new Writer();
  w.u8(POSE);
  if (id !== undefined) w.str(id);
  w.u32(typeof p.ts === 'number' && p.ts >= 0 && p.ts < 2 ** 31 ? Math.round(p.ts) + 1 : 0);
  w.f32(p.x); w.f32(p.y); w.f32(p.z); w.ang(p.h); w.u16(p.s * 100);
  const has = (v: unknown) => v !== undefined && v !== null;
  const flags = (p.fly ? F.fly : 0) | (p.v ? F.v : 0) | (p.a === 1 ? F.a : 0) | (p.peace ? F.peace : 0) | (has(p.m) ? F.m : 0)
    | (has(p.p) ? F.p : 0) | (has(p.e) ? F.e : 0) | (p.c ? F.c : 0) | (p.carry ? F.carry : 0) | (p.car ? F.car : 0) | (p.ride ? F.ride : 0)
    | (p.w === 'smg' ? F.w : 0) | (p.heli ? F.heli : 0) | (p.car && (p.car.br & ~3) ? F.br : 0) | (p.sup ? F.sup : 0) | (p.car?.dm ? F.dm : 0);   // broken panes past the front side windows; the car's damage
  w.u16(flags);
  if (flags & F.m) w.u8(p.m!);
  if (flags & F.p) w.i16(p.p! * 10000);
  if (flags & F.e) { w.u8(p.e!); w.u32(p.q ?? 0); }
  if (flags & F.c) w.str(p.c!);
  if (p.carry) {
    const c = p.carry;
    w.f32(c.x); w.f32(c.y); w.f32(c.z); w.ang(c.yaw);
    w.u8((c.key ? 1 : 0) | (c.asset ? 2 : 0));
    if (c.key) w.str(c.key);
    if (c.asset) w.str(c.asset);
  }
  if (p.car) {
    const c = p.car;
    w.str(c.id); w.str(c.k);
    const rgb = parseInt(c.col.slice(1), 16) || 0;
    w.u8(rgb >> 16); w.u8((rgb >> 8) & 255); w.u8(rgb & 255);
    w.f32(c.x); w.f32(c.y); w.f32(c.z); w.ang(c.yaw); w.ang(c.pi); w.ang(c.ro);
    w.u8(c.st); w.u16(c.t * 100); w.i16(c.w * 1000); w.i16(c.sw * 10000); w.i16(c.v * 100); w.u16(c.rpm);
    w.u8((c.l & 15) | ((c.br & 3) << 4) | ((c.sd & 1) << 6)); w.u8(c.sg * 200);
  }
  if (p.ride) { w.str(p.ride.id); w.u8(p.ride.seat); }
  if (flags & F.br) w.u8(p.car!.br & 63);   // last, so an older game reading the pose just ignores it
  if (p.sup) { w.u8(p.sup.b); w.u8(p.sup.slot); w.u8(p.sup.pose); w.u8(p.sup.phase * 100); w.u8(p.sup.side === 1 ? 1 : 0); }
  if (flags & F.dm) w.u32(p.car!.dm!);   // last of all, so an older game reading the pose just ignores it
  return w.done();
}

/** bytes back to a pose (and the id, when there is one); undefined if they are not a whole pose */
export function decodePose(buf: ArrayBuffer, withId: boolean): (Record<string, unknown> & { id?: string }) | undefined {
  try {
    const r = new Reader(buf);
    if (r.u8() !== POSE) return undefined;
    const out: Record<string, unknown> & { id?: string } = {};
    if (withId) out.id = r.str();
    const ts = r.u32();
    if (ts) out.ts = ts - 1;
    out.x = r.f32(); out.y = r.f32(); out.z = r.f32(); out.h = r.ang(); out.s = r.u16() / 100;
    const flags = r.u16();
    out.fly = !!(flags & F.fly); out.v = !!(flags & F.v); out.peace = !!(flags & F.peace);
    if (flags & F.w) out.w = 'smg';
    if (flags & F.heli) out.heli = true;
    if (flags & F.a) out.a = 1;
    if (flags & F.m) out.m = r.u8();
    if (flags & F.p) out.p = r.i16() / 10000;
    if (flags & F.e) { out.e = r.u8(); out.q = r.u32(); }
    if (flags & F.c) out.c = r.str();
    out.carry = null;
    if (flags & F.carry) {
      const c: Record<string, unknown> = { x: r.f32(), y: r.f32(), z: r.f32(), yaw: r.ang() };
      const k = r.u8();
      if (k & 1) c.key = r.str();
      if (k & 2) c.asset = r.str();
      out.carry = c;
    }
    if (flags & F.car) {
      const id = r.str(), k = r.str();
      const col = '#' + [r.u8(), r.u8(), r.u8()].map((v) => v.toString(16).padStart(2, '0')).join('');
      const car: CarPose = { id, k, col, x: r.f32(), y: r.f32(), z: r.f32(), yaw: r.ang(), pi: r.ang(), ro: r.ang(),
        st: r.u8(), t: r.u16() / 100, w: r.i16() / 1000, sw: r.i16() / 10000, v: r.i16() / 100, rpm: r.u16(), l: 0, br: 0, sd: 0, sg: 0 };
      const bits = r.u8();
      car.l = bits & 15; car.br = (bits >> 4) & 3; car.sd = (bits >> 6) & 1; car.sg = r.u8() / 200;
      out.car = car;
    }
    if (flags & F.ride) out.ride = { id: r.str(), seat: r.u8() };
    if ((flags & F.br) && out.car) (out.car as CarPose).br = r.u8() & 63;
  if (flags & F.sup) { const b = r.u8(), slot = r.u8(), pose = r.u8(), phase = r.u8(), side = r.u8();
    out.sup = { b, slot, pose, phase: phase / 100, side: side ? 1 : -1 }; }
  if ((flags & F.dm) && out.car) (out.car as CarPose).dm = r.u32();
    return out;
  } catch {
    return undefined;
  }
}
