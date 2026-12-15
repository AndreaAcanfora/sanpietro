/**
 * Mission companion reservations (#313), shared by the game and the server.
 *
 * A mission never spawns a copy of a companion: the real roaming NPC is reserved
 * for one player, walks over to them, and is released afterwards where she
 * stands. The server arbitrates with this book so the same companion cannot be
 * reserved by two players (or two missions) at once; every client is told, so
 * everybody sees her come and take part. A reservation is a lease: the owner
 * renews it while the mission runs, it ends on release, on disconnect, or when
 * it expires unrenewed. Pure, so it is unit-tested and imported by the server.
 */
export interface MissionNpcMsg { npc: string; act: 'reserve' | 'release'; mission: string }
export interface MissionReservation { npc: string; owner: string; mission: string; room: string | null }

const ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;
/** a client { t:'mission-npc', npc, act, mission }, checked field by field */
export function cleanMissionNpc(m: unknown): MissionNpcMsg | null {
  const r = m as { npc?: unknown; act?: unknown; mission?: unknown } | null;
  if (!r || typeof r.npc !== 'string' || !ID.test(r.npc)) return null;
  if (r.act !== 'reserve' && r.act !== 'release') return null;
  if (typeof r.mission !== 'string' || !ID.test(r.mission)) return null;
  return { npc: r.npc, act: r.act, mission: r.mission };
}

/** how long a reservation lasts without renewal (the owner renews every ~25 s) */
export const MISSION_LEASE_MS = 90_000;

export class MissionNpcBook {
  private held = new Map<string, MissionReservation & { until: number }>();
  private key(room: string | null, npc: string) { return `${room ?? ''}|${npc}`; }
  private live(now: number) {
    for (const [k, r] of this.held) if (r.until <= now) this.held.delete(k);
  }
  /** reserve (or renew, same owner): false when somebody else has her, or when the
   *  owner already holds a different companion (one mission companion per player) */
  reserve(room: string | null, npc: string, owner: string, mission: string, now = Date.now()): boolean {
    this.live(now);
    const cur = this.held.get(this.key(room, npc));
    if (cur && cur.owner !== owner) return false;
    for (const r of this.held.values())
      if (r.owner === owner && r.room === room && r.npc !== npc) return false;
    this.held.set(this.key(room, npc), { npc, owner, mission, room, until: now + MISSION_LEASE_MS });
    return true;
  }
  /** release by its owner: false when she is not theirs to release */
  release(room: string | null, npc: string, owner: string, now = Date.now()): boolean {
    this.live(now);
    const cur = this.held.get(this.key(room, npc));
    if (!cur || cur.owner !== owner) return false;
    this.held.delete(this.key(room, npc));
    return true;
  }
  /** the owner disconnected: everything they held is freed */
  leave(owner: string, now = Date.now()): MissionReservation[] {
    this.live(now);
    const out: MissionReservation[] = [];
    for (const [k, r] of this.held) if (r.owner === owner) { this.held.delete(k); out.push(r); }
    return out;
  }
  /** who is reserved in this room now (told to a player as they join) */
  list(room: string | null, now = Date.now()): MissionReservation[] {
    this.live(now);
    return [...this.held.values()].filter((r) => r.room === room)
      .map(({ npc, owner, mission, room: rm }) => ({ npc, owner, mission, room: rm }));
  }
}
