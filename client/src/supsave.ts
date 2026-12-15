/**
 * Shared SUP state (Spiaggia Guidi, sup.ts): the five boards, two people each.
 * The server (server/src/index.ts) arbitrates the two slots of every board —
 * a slot ends with the connection — and relays the board state, the strokes
 * and the steering between the crew. The slot-0 rider (or slot 1 alone)
 * simulates the board and broadcasts its state; the other rider's strokes
 * are relayed to them and applied as impulses, so both really paddle.
 * Shared by the game and the server, like helisave.ts.
 */

export const SUP_BOARDS = 5;
export const SUP_SLOTS = 2;
/** 0 standing, 1 seated, 2 lying (lying cannot paddle) */
export type SupPoseKind = 0 | 1 | 2;

export interface SupShared {
  board: number;
  x: number; z: number; yaw: number; speed: number;
  /** who is aboard, by slot (player ids, null = free) */
  slots: (string | null)[];
  /** each rider's pose kind, by slot */
  poses: SupPoseKind[];
}

export interface SupPoseInfo { b: number; slot: number; pose: SupPoseKind; phase: number; side: 1 | -1 }

const fin = (v: unknown, lim: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim;
export const cleanBoard = (v: unknown): number | undefined =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < SUP_BOARDS ? (v as number) : undefined;
export const cleanSupPoseKind = (v: unknown): SupPoseKind =>
  v === 1 || v === 2 ? v : 0;

/** the sup part of a player's pose (board, slot, pose, stroke phase/side), checked */
export function cleanSupPose(v: unknown): SupPoseInfo | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const b = cleanBoard(o.b);
  if (b === undefined || (o.slot !== 0 && o.slot !== 1)) return undefined;
  return {
    b, slot: o.slot, pose: cleanSupPoseKind(o.pose),
    phase: fin(o.phase, 1) ? Math.max(0, Math.min(1, o.phase)) : 1,
    side: o.side === -1 ? -1 : 1,
  };
}

/** a board state from the simulating rider, checked (slots/poses are the server's) */
export function cleanSupState(v: unknown): { board: number; x: number; z: number; yaw: number; speed: number } | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const board = cleanBoard(o.board);
  if (board === undefined || !fin(o.x, 30000) || !fin(o.z, 30000) || !fin(o.yaw, 1000) || !fin(o.speed, 20)) return undefined;
  return { board, x: o.x, z: o.z, yaw: o.yaw, speed: Math.max(0, o.speed) };
}

export function cleanSupShared(v: unknown): SupShared | undefined {
  const s = cleanSupState(v);
  if (!s || !v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const slots = Array.isArray(o.slots) ? o.slots : [];
  const poses = Array.isArray(o.poses) ? o.poses : [];
  return {
    ...s,
    slots: [0, 1].map((i) => (typeof slots[i] === 'string' ? (slots[i] as string).slice(0, 32) : null)),
    poses: [0, 1].map((i) => cleanSupPoseKind(poses[i])),
  };
}

/**
 * The server's book of who is on which board: two slots a board, a player on
 * one board at a time, slots freed on leave/disconnect. Pure logic, tested.
 */
export class SupBook {
  private boards = new Map<number, { slots: (string | null)[]; poses: SupPoseKind[]; x: number; z: number; yaw: number; speed: number }>();

  private entry(board: number) {
    let e = this.boards.get(board);
    if (!e) { e = { slots: [null, null], poses: [0, 0], x: 0, z: 0, yaw: 0, speed: 0 }; this.boards.set(board, e); }
    return e;
  }

  /** take a free slot; the slot number, or undefined when the board is full (2) */
  join(id: string, board: number): number | undefined {
    const held = this.slotOf(id);
    if (held && held.board === board) return held.slot;
    if (held) this.leave(id);
    const e = this.entry(board);
    const slot = e.slots.indexOf(null);
    if (slot < 0) return undefined;
    e.slots[slot] = id; e.poses[slot] = 0;
    return slot;
  }

  /** give up the slot held; the board left, if any (the board resets when empty) */
  leave(id: string): number | undefined {
    const held = this.slotOf(id);
    if (!held) return undefined;
    const e = this.entry(held.board);
    e.slots[held.slot] = null; e.poses[held.slot] = 0;
    if (e.slots.every((s) => s === null)) this.boards.delete(held.board);
    return held.board;
  }

  slotOf(id: string): { board: number; slot: number } | undefined {
    for (const [board, e] of this.boards) {
      const slot = e.slots.indexOf(id);
      if (slot >= 0) return { board, slot };
    }
    return undefined;
  }

  /** the rider who simulates the board: slot 0, or slot 1 when alone */
  driver(board: number): string | null {
    const e = this.boards.get(board);
    return e ? (e.slots[0] ?? e.slots[1]) : null;
  }

  setPose(id: string, pose: SupPoseKind): boolean {
    const held = this.slotOf(id);
    if (!held) return false;
    this.entry(held.board).poses[held.slot] = pose;
    return true;
  }

  poseOf(id: string): SupPoseKind | undefined {
    const held = this.slotOf(id);
    return held ? this.entry(held.board).poses[held.slot] : undefined;
  }

  /** the simulating rider's board state; false from anybody else */
  setState(id: string, s: { board: number; x: number; z: number; yaw: number; speed: number }): boolean {
    if (this.driver(s.board) !== id) return false;
    Object.assign(this.entry(s.board), { x: s.x, z: s.z, yaw: s.yaw, speed: s.speed });
    return true;
  }

  shared(board: number): SupShared | undefined {
    const e = this.boards.get(board);
    if (!e || e.slots.every((s) => s === null)) return undefined;
    return { board, x: e.x, z: e.z, yaw: e.yaw, speed: e.speed, slots: [...e.slots], poses: [...e.poses] };
  }

  occupied(): SupShared[] {
    return [...this.boards.keys()].map((b) => this.shared(b)).filter((s): s is SupShared => !!s);
  }
}
