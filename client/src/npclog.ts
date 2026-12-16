/**
 * NPC route/activity telemetry (scripts/npc_monitor.mjs): every client simulates
 * the eleven companions locally, so the game reports a sample of each of them to
 * the server every 2 seconds and the maintainer can analyse where they go and
 * what they do (bar outings that never seat, stuck approaches, idle time).
 * Only the companions are in a sample: no player name, position or chat, ever.
 * The server keeps one reporter per island (the first to report holds the
 * lease while it keeps reporting) and a capped table; the samples come back
 * out through the admin export, in the shape the monitor script analyses.
 * This module is shared: the game builds samples, the server cleans them with
 * the same rules (it never trusts a message).
 */

export const NPC_LOG_IDS = ['lisanna', 'valeria', 'elena', 'sara', 'rossana', 'carla', 'francesca', 'giada', 'daniela', 'giulia', 'carolina'] as const;
export type NpcLogId = typeof NPC_LOG_IDS[number];
export const NPC_LOG_NAMES: Record<NpcLogId, string> = {
  lisanna: 'Lisanna', valeria: 'Valeria', elena: 'Elena', sara: 'Sara',
  rossana: 'Rossana', carla: 'Carla', francesca: 'Francesca', giada: 'Giada',
  daniela: 'Daniela', giulia: 'Giulia', carolina: 'Carolina',
};
/** one companion at one tick; `t`/`iso`/`room` are stamped by the server on export */
export interface NpcSample {
  id: NpcLogId; name: string;
  x: number; y: number; z: number; heading: number; speed: number;
  activity: string; mode: string; objective: string;
  bar: string | null; barPhase: string | null; barSeat: number; barTable?: number; barPartner: string | null;
  vehicle: string | null; tripPhase: string | null; emote: string | null;
  hp: number; dead: boolean; alt: number;
  target: { x: number; z: number } | null; wp: number;
}

const MODES = ['wander', 'follow', 'goto', 'stop', 'emote', 'hunt', 'trip', 'passenger', 'manual', 'bar'];
const BAR_PHASES = ['go', 'settle', 'sit', 'stand'];
const TRIP_PHASES = ['board', 'mount', 'ride', 'dismount'];
const VEHICLES = ['scooter', 'car', 'boat', 'helicopter'];
const EMOTES = ['wave', 'dance', 'sit'];
const BARS = ['cipollina', 'napoleone', '1738', 'fontana', 'partenope'];

/** the raw brain fields a sample is built from (MuseBrain.monitorFields) */
export interface NpcBrainFields {
  x: number; z: number; heading: number; speed: number; mode: string;
  emote: string | null; hp: number; dead: boolean; knock: boolean; fly: boolean; alt: number;
  vehicle: string | null; tripPhase: string | null;
  bar: string | null; barPhase: string | null; barSeat: number; barTable?: number; barPartner: string | null;
  target: { x: number; z: number } | null; wp: number;
}

/**
 * One human activity label from a brain snapshot. Order matters: the most
 * specific state wins (dead > down > bar phase > vehicle phase > hunt > emote
 * > follow/goto > moving > idle). Mirrors scripts/npc_monitor_lib.mjs.
 */
export function npcActivityOf(s: NpcBrainFields): string {
  if (s.dead) return 'dead';
  if (s.knock) return 'down';
  if (s.mode === 'bar') return `bar-${s.barPhase ?? 'go'}`;
  if (s.mode === 'trip' || s.vehicle) {
    if (s.tripPhase === 'ride') return `drive-${s.vehicle ?? 'vehicle'}`;
    if (s.tripPhase === 'board') return `board-${s.vehicle ?? 'vehicle'}`;
    if (s.tripPhase) return `${s.tripPhase}-${s.vehicle ?? 'vehicle'}`;
  }
  if (s.mode === 'passenger') return 'passenger';
  if (s.mode === 'hunt') return 'hunt';
  if (s.emote) return `emote-${s.emote}`;
  if (s.fly || s.alt > 2) return 'fly';
  if (s.mode === 'follow') return 'follow';
  if (s.mode === 'goto') return 'goto';
  if (s.mode === 'manual' || s.mode === 'mission') return 'mission';
  if (s.speed > 3.2) return 'run';
  if (s.speed > 0.25) return s.mode === 'wander' ? 'stroll' : 'walk';
  if (s.mode === 'stop') return 'talk/idle';
  if (s.mode === 'wander') return 'pause';
  return s.mode;
}

/** what she is heading for, as a stable string (objective-change counting).
 * A hunt's prey is a player: it is never named here, only the activity. */
export function npcObjectiveOf(s: NpcBrainFields): string {
  if (s.mode === 'bar' && s.bar) return `bar:${s.bar}:${s.barPhase ?? 'go'}`;
  if (s.mode === 'trip' && s.vehicle) return `trip:${s.vehicle}:${s.tripPhase ?? ''}`;
  if (s.mode === 'hunt') return 'hunt';
  if (s.target) return `${s.mode}:${Math.round(s.target.x)},${Math.round(s.target.z)}`;
  if (s.mode === 'wander') return `wander:wp${s.wp}`;
  return s.mode;
}

const r2 = (v: number) => +v.toFixed(2);
/** a sample of one companion, from her brain fields and her drawn height */
export function npcSample(id: NpcLogId, y: number, s: NpcBrainFields): NpcSample {
  return {
    id, name: NPC_LOG_NAMES[id],
    x: r2(s.x), y: r2(y), z: r2(s.z), heading: +s.heading.toFixed(3), speed: r2(s.speed),
    activity: npcActivityOf(s), mode: s.mode, objective: npcObjectiveOf(s),
    bar: s.bar, barPhase: s.barPhase, barSeat: s.barSeat, barTable: s.barTable ?? 0, barPartner: s.barPartner,
    vehicle: s.vehicle, tripPhase: s.tripPhase, emote: s.emote,
    hp: Math.round(s.hp), dead: s.dead, alt: +s.alt.toFixed(1),
    target: s.target ? { x: +s.target.x.toFixed(1), z: +s.target.z.toFixed(1) } : null, wp: s.wp,
  };
}

const fin = (v: unknown, lim: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim;
const oneOf = (v: unknown, list: string[]): string | null =>
  typeof v === 'string' && list.includes(v) ? v : null;

/**
 * A batch of samples from a client, checked field by field: at most the eleven
 * companions, each once, known ids and enums, island-sized numbers, and the
 * activity/objective recomputed here so a client cannot invent labels (or
 * smuggle a player's name in through one). Anything else is dropped; a batch
 * with nothing valid left is refused whole.
 */
export function cleanNpcSamples(raw: unknown): NpcSample[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > NPC_LOG_IDS.length) return null;
  const seen = new Set<string>();
  const out: NpcSample[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const o = item as Record<string, unknown>;
    const id = oneOf(o.id, [...NPC_LOG_IDS]) as NpcLogId | null;
    if (!id || seen.has(id)) return null;
    seen.add(id);
    if (!fin(o.x, 30000) || !fin(o.y, 2000) || !fin(o.z, 30000) || !fin(o.heading, 1000)
      || !fin(o.speed, 100) || !fin(o.alt, 2000) || !fin(o.hp, 1000)) return null;
    const mode = oneOf(o.mode, MODES);
    if (!mode) return null;
    const t = o.target as Record<string, unknown> | null;
    const fields: NpcBrainFields = {
      x: o.x, z: o.z, heading: o.heading, speed: Math.max(0, o.speed), mode,
      emote: oneOf(o.emote, EMOTES), hp: Math.max(0, Math.min(100, o.hp)),
      dead: o.dead === true, knock: o.activity === 'down', fly: o.activity === 'fly',
      alt: Math.max(0, o.alt), vehicle: oneOf(o.vehicle, VEHICLES),
      tripPhase: oneOf(o.tripPhase, TRIP_PHASES), bar: oneOf(o.bar, BARS),
      barPhase: oneOf(o.barPhase, BAR_PHASES),
      barSeat: o.barSeat === 1 ? 1 : 0,
      barTable: Number.isInteger(o.barTable) && (o.barTable as number) >= 0 && (o.barTable as number) < 16 ? o.barTable as number : 0,
      barPartner: oneOf(o.barPartner, [...NPC_LOG_IDS]),
      target: t && fin(t.x, 30000) && fin(t.z, 30000) ? { x: t.x, z: t.z } : null,
      wp: Number.isInteger(o.wp) && (o.wp as number) >= 0 && (o.wp as number) < 10000 ? o.wp as number : 0,
    };
    out.push(npcSample(id, o.y, fields));
  }
  return out.length ? out : null;
}
