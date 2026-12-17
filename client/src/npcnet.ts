import { NPC_BARS, NPC_PERSONAS, barAt, type MuseBrain, type MuseMode, type NpcVehicle } from './musenpc';

/**
 * Shared NPCs (#338): one client per room is the NPC host — elected by the server
 * (the first player in the room, handover to the next when they leave) — and is the
 * only one that steps the eleven companion brains. The host broadcasts a compact
 * snapshot of every companion a few times a second; everybody else renders from
 * that state with interpolation and never simulates, so all players see the same
 * companions in the same places doing the same things. Interactions from a
 * non-host (chat commands, shots, run-overs, mission reservations) already reach
 * every client through the existing relays; only the host acts on them.
 *
 * Why not simulate on the server: the brain needs the world (colliders, road and
 * foot graphs, vehicle physics, terrain) which lives in the client; porting it to
 * the Durable Object would mean shipping the world data and a ticking alarm per
 * room. The host election reuses the room's existing connections: the server only
 * names the host, relays snapshots and keeps the last one for late joiners.
 *
 * Wire form: one array per companion, in NPC_PERSONAS order, numbers rounded.
 * Strings only where a state needs one (prey/owner/partner ids), absent = default.
 */
export type NpcWire = (number | string | null)[];
/** companions in every snapshot; the patrol (#349) is appended after them */
export const NPC_PERSONAS_COUNT = NPC_PERSONAS.length;

const MODES: MuseMode[] = ['wander', 'follow', 'goto', 'stop', 'emote', 'hunt', 'trip', 'passenger', 'manual', 'bar', 'mission'];
const VEHICLES: (NpcVehicle | null)[] = [null, 'scooter', 'car', 'boat', 'helicopter'];
const TRIP = [null, 'board', 'mount', 'ride', 'dismount'] as const;
const BARPHASE = [null, 'go', 'settle', 'sit', 'stand'] as const;
const EMOTE = [null, 'wave', 'dance', 'sit', 'hammer'] as const;

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** one companion's shared state, compact. Field order is the protocol: append only. */
export function encodeNpc(b: MuseBrain): NpcWire {
  const w: NpcWire = [
    r2(b.x), r2(b.z), r3(b.heading), r2(b.speed), MODES.indexOf(b.mode),
    Math.round(b.hp), b.dead ? 1 : 0, b.mitra ? 1 : 0, b.fly ? 1 : 0, r2(b.alt),
    EMOTE.indexOf(b.emote), b.emoteSeq,
    VEHICLES.indexOf(b.vehicle), r2(b.vehicleX), r2(b.vehicleZ), r3(b.vehicleHeading),
    r2(b.vehicleAlt), r3(b.vehicleSteer), r2(b.vehicleBrake), r2(b.vehicleDecel), r2(b.vehicleSpeed), r2(b.rotor),
    TRIP.indexOf(b.tripPhase),
    b.bar ? NPC_BARS.findIndex((v) => v.id === b.bar!.id) : -1, b.barSeat, BARPHASE.indexOf(b.barPhase), b.barSeq,
    r2(b.hop), b.knock.active ? 1 : 0, b.scooterPassenger ? 1 : 0, b.missionFailed ? 1 : 0,
    b.prey || null, b.missionOwner || null, b.barPartner || null,
    b.missionTarget ? r2(b.missionTarget.x) : null, b.missionTarget ? r2(b.missionTarget.z) : null,
    b.rideSeat ? r2(b.rideSeat.x) : null, b.rideSeat ? r2(b.rideSeat.y) : null, b.rideSeat ? r2(b.rideSeat.z) : null,
    b.rideSeat ? r3(b.rideSeat.heading) : null, b.rideSeat ? r3(b.rideSeat.pitch) : null,
    b.rideSeat ? r3(b.rideSeat.roll) : null, b.rideSeat ? b.rideSeat.clip : null,
    b.heliSeat ? r2(b.heliSeat.x) : null, b.heliSeat ? r2(b.heliSeat.z) : null,
    b.heliSeat ? r3(b.heliSeat.heading) : null, b.heliSeat ? r3(b.heliSeat.pitch) : null,
    b.heliSeat ? r3(b.heliSeat.roll) : null, b.heliSeat ? r2(b.heliSeat.alt) : null,
    b.barTable || null,   // appended (#356): which table of a multi-table venue
    // appended (#339): broken-car recovery — car id, phase, hammer progress,
    // and the damage/glass it started with, so guests repair the same car in step
    b.recoveryCar || null, b.recoveryPhase || null, b.recoveryCar ? r3(b.recoveryP) : null,
    b.recoveryCar ? b.recoveryDm : null, b.recoveryCar ? b.recoveryGlass : null,
  ];
  while (w.length && w[w.length - 1] === null) w.pop();   // trailing defaults ride free
  return w;
}

export interface NpcShared {
  x: number; z: number; heading: number; speed: number; mode: MuseMode;
  hp: number; dead: boolean; mitra: boolean; fly: boolean; alt: number;
  emote: 'wave' | 'dance' | 'sit' | 'hammer' | null; emoteSeq: number;
  vehicle: NpcVehicle | null; vehicleX: number; vehicleZ: number; vehicleHeading: number;
  vehicleAlt: number; vehicleSteer: number; vehicleBrake: number; vehicleDecel: number;
  vehicleSpeed: number; rotor: number; tripPhase: typeof TRIP[number];
  bar: string | null; barSeat: number; barTable: number; barPhase: typeof BARPHASE[number]; barSeq: number;
  hop: number; knock: boolean; scooterPassenger: boolean; missionFailed: boolean;
  prey: string; missionOwner: string; barPartner: string;
  missionTarget: { x: number; z: number } | null;
  rideSeat: MuseBrain['rideSeat']; heliSeat: MuseBrain['heliSeat'];
  recoveryCar: string; recoveryPhase: number; recoveryP: number; recoveryDm: number; recoveryGlass: number;
}

const num = (v: unknown, lim: number, dflt = 0): number =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim ? v : dflt;
const idx = <T,>(arr: readonly T[], v: unknown, dflt: T): T =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < arr.length ? arr[v as number] : dflt;
const str = (v: unknown): string => typeof v === 'string' && v.length <= 64 ? v : '';

/** a companion's shared state from the wire, checked field by field (never trust the host) */
export function decodeNpc(raw: unknown): NpcShared | null {
  if (!Array.isArray(raw) || raw.length < 5) return null;
  const w = raw as unknown[];
  const barI = Number.isInteger(w[23]) ? (w[23] as number) : -1;
  const mt = typeof w[34] === 'number' && typeof w[35] === 'number'
    ? { x: num(w[34], 30000), z: num(w[35], 30000) } : null;
  const rideSeat = typeof w[36] === 'number' && typeof w[37] === 'number' && typeof w[38] === 'number'
    ? { x: num(w[36], 30000), y: num(w[37], 2000), z: num(w[38], 30000), heading: num(w[39], 100),
        pitch: num(w[40], 3), roll: num(w[41], 3), clip: str(w[42]) || 'car_sit' } : null;
  const heliSeat = typeof w[43] === 'number' && typeof w[44] === 'number'
    ? { x: num(w[43], 30000), z: num(w[44], 30000), heading: num(w[45], 100),
        pitch: num(w[46], 3), roll: num(w[47], 3), alt: num(w[48], 2000) } : null;
  return {
    x: num(w[0], 30000), z: num(w[1], 30000), heading: num(w[2], 100), speed: num(w[3], 60),
    mode: idx(MODES, w[4], 'wander'), hp: Math.max(0, Math.min(100, num(w[5], 100, 100))),
    dead: w[6] === 1, mitra: w[7] === 1, fly: w[8] === 1, alt: num(w[9], 2000),
    emote: idx(EMOTE, w[10], null), emoteSeq: Math.max(0, Math.min(1_000_000, num(w[11], 1_000_000))),
    vehicle: idx(VEHICLES, w[12], null), vehicleX: num(w[13], 30000), vehicleZ: num(w[14], 30000),
    vehicleHeading: num(w[15], 100), vehicleAlt: num(w[16], 2000), vehicleSteer: num(w[17], 3),
    vehicleBrake: Math.max(0, Math.min(1, num(w[18], 1))), vehicleDecel: num(w[19], 60),
    vehicleSpeed: num(w[20], 60), rotor: Math.max(0, Math.min(2, num(w[21], 2))),
    tripPhase: idx(TRIP, w[22], null),
    bar: barI >= 0 && barI < NPC_BARS.length ? NPC_BARS[barI].id : null,
    barSeat: w[24] === 1 ? 1 : 0,
    barTable: Number.isInteger(w[49]) && (w[49] as number) >= 0 && (w[49] as number) < 16 ? w[49] as number : 0,
    barPhase: idx(BARPHASE, w[25], null),
    barSeq: Math.max(0, Math.min(1_000_000, num(w[26], 1_000_000))),
    hop: num(w[27], 5), knock: w[28] === 1, scooterPassenger: w[29] === 1, missionFailed: w[30] === 1,
    prey: str(w[31]), missionOwner: str(w[32]), barPartner: str(w[33]),
    missionTarget: mt, rideSeat, heliSeat,
    recoveryCar: str(w[50]), recoveryPhase: [0, 1, 2, 3].includes(w[51] as number) ? w[51] as number : 0,
    recoveryP: Math.max(0, Math.min(1, num(w[52], 1))),
    recoveryDm: Math.max(0, Math.min(100000, num(w[53], 100000))),
    recoveryGlass: Math.max(0, Math.min(63, num(w[54], 63))),
  };
}

/** a whole-room snapshot from the wire: one entry per companion, in persona order */
export function decodeNpcs(raw: unknown): (NpcShared | null)[] | null {
  if (!Array.isArray(raw)) return null;
  return NPC_PERSONAS.map((_, i) => decodeNpc(raw[i]));
}

const angLerp = (a: number, b: number, k: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
};

/**
 * Non-host rendering state: the latest snapshot is the target, the brain's public
 * fields ease towards it every frame (positions/heading/vehicle), discrete state
 * (mode, bar, vehicle, hp…) applies at once. A jump of more than `snap` metres
 * (teleport command, respawn, late join, handover) lands immediately instead of
 * gliding across town.
 */
export class NpcReplica {
  private target: NpcShared | null = null;
  private age = 0;   // seconds since the target snapshot, for dead reckoning
  constructor(private brain: MuseBrain) {}
  /** a fresh snapshot arrived; `snap` forces positions (first state, handover) */
  apply(s: NpcShared, snap = false) {
    const b = this.brain;
    const jump = snap || !this.target
      || Math.hypot(s.x - b.x, s.z - b.z) > 25
      || (s.vehicle && Math.hypot(s.vehicleX - b.vehicleX, s.vehicleZ - b.vehicleZ) > 25)
      || s.dead !== b.dead || !!s.rideSeat !== !!b.rideSeat || !!s.heliSeat !== !!b.heliSeat;
    this.target = s; this.age = 0;
    b.mode = s.mode; b.hp = s.hp; b.dead = s.dead; b.mitra = s.mitra; b.fly = s.fly;
    b.emote = s.emote; b.emoteSeq = s.emoteSeq; b.prey = s.prey;
    b.vehicle = s.vehicle; b.tripPhase = s.tripPhase;
    const venue = s.bar ? NPC_BARS.find((v) => v.id === s.bar) ?? null : null;
    b.bar = venue ? barAt(venue, s.barTable) : null;
    b.barSeat = s.barSeat; b.barTable = s.barTable; b.barPhase = s.barPhase; b.barSeq = s.barSeq; b.barPartner = s.barPartner;
    b.missionOwner = s.missionOwner; b.missionTarget = s.missionTarget; b.missionFailed = s.missionFailed;
    b.scooterPassenger = s.scooterPassenger; b.rideSeat = s.rideSeat; b.heliSeat = s.heliSeat;
    b.recoveryCar = s.recoveryCar; b.recoveryPhase = s.recoveryPhase; b.recoveryP = s.recoveryP;
    b.recoveryDm = s.recoveryDm; b.recoveryGlass = s.recoveryGlass;
    b.speed = s.speed; b.vehicleSpeed = s.vehicleSpeed; b.vehicleSteer = s.vehicleSteer;
    b.vehicleBrake = s.vehicleBrake; b.vehicleDecel = s.vehicleDecel; b.rotor = s.rotor;
    b.hop = s.hop;
    if (s.knock && !b.knock.active) b.knock.start(b.x, b.z, 0, 0);
    if (!s.knock && b.knock.active && !s.dead) b.knock.active = false;
    if (jump) {
      b.x = s.x; b.z = s.z; b.heading = s.heading; b.alt = s.alt;
      b.vehicleX = s.vehicleX; b.vehicleZ = s.vehicleZ; b.vehicleHeading = s.vehicleHeading; b.vehicleAlt = s.vehicleAlt;
    }
  }
  /** ease the drawn state towards the latest snapshot (called every frame) */
  frame(dt: number) {
    const s = this.target; if (!s) return;
    const b = this.brain;
    // dead-reckon a little along the reported speed, then ease: at 5 Hz snapshots a
    // walking companion would otherwise pulse; the ease rate keeps her within a
    // step of the host's truth without overshoot
    // dead-reckon the target along its reported speed (capped, so a lost
    // snapshot never walks her through a wall), then ease towards it
    if (this.age < 0.6 && !s.dead && s.barPhase !== 'sit') {
      const step = Math.min(dt, 0.6 - this.age);
      if (s.vehicle && s.tripPhase === 'ride') {
        s.vehicleX += -Math.sin(s.vehicleHeading) * s.vehicleSpeed * step;
        s.vehicleZ += -Math.cos(s.vehicleHeading) * s.vehicleSpeed * step;
        s.x = s.vehicleX; s.z = s.vehicleZ;
      } else if (!s.vehicle) {
        s.x += -Math.sin(s.heading) * s.speed * step;
        s.z += -Math.cos(s.heading) * s.speed * step;
      }
    }
    this.age += dt;
    const k = 1 - Math.exp(-dt * 7);
    b.x += (s.x - b.x) * k; b.z += (s.z - b.z) * k;
    b.heading = angLerp(b.heading, s.heading, k);
    b.alt += (s.alt - b.alt) * k;
    if (s.vehicle) {
      b.vehicleX += (s.vehicleX - b.vehicleX) * k;
      b.vehicleZ += (s.vehicleZ - b.vehicleZ) * k;
      b.vehicleHeading = angLerp(b.vehicleHeading, s.vehicleHeading, k);
      b.vehicleAlt += (s.vehicleAlt - b.vehicleAlt) * k;
    }
    if (b.knock.active) b.knock.step(dt);
  }
}

/**
 * How often the host broadcasts, by what the companions are doing and how close
 * the nearest player is: driving/combat near somebody wants a tight rate, a town
 * of strollers far away barely needs one. Seconds between snapshots.
 */
export function npcSnapshotEvery(states: readonly Pick<NpcShared, 'speed' | 'dead' | 'mode' | 'vehicle' | 'tripPhase'>[], nearestPlayerM: number): number {
  const busy = states.some((s) => !s.dead && (s.mode === 'hunt' || (s.vehicle && s.tripPhase === 'ride')));
  if (busy) return nearestPlayerM < 120 ? 0.12 : 0.25;
  const moving = states.some((s) => !s.dead && s.speed > 0.3);
  if (!moving) return 1;
  return nearestPlayerM < 80 ? 0.2 : nearestPlayerM < 250 ? 0.4 : 0.8;
}

/** the Carabinieri patrol (#349) rides the same snapshot, appended after the
 * eleven companions: an older server relays the list untouched (it validates
 * the companions it knows), so sharing needs no deploy. The arrest and speech
 * sequence numbers ride along: the arrested player's own client applies the
 * arrest when the sequence moves, and every client shows the line once. */
export interface PatrolShared {
  state: string; target: string; arrestSeq: number; arrestTarget: string;
  saySeq: number; sayText: string;
}
export function encodePatrol(b: MuseBrain, p: PatrolShared): NpcWire {
  const w = encodeNpc(b);
  while (w.length < 50) w.push(null);
  w.push(p.state, p.target || null, p.arrestSeq, p.arrestTarget || null, p.saySeq, p.sayText || null);
  return w;
}
export function decodePatrol(raw: unknown): { npc: NpcShared; patrol: PatrolShared } | null {
  const npc = decodeNpc(raw);
  if (!npc || !Array.isArray(raw)) return null;
  const w = raw as unknown[];
  return { npc, patrol: {
    state: typeof w[50] === 'string' ? w[50].slice(0, 16) : 'patrol',
    target: str(w[51]), arrestSeq: Math.max(0, Math.min(1_000_000, num(w[52], 1_000_000))),
    arrestTarget: str(w[53]), saySeq: Math.max(0, Math.min(1_000_000, num(w[54], 1_000_000))),
    sayText: typeof w[55] === 'string' ? w[55].slice(0, 200) : '',
  } };
}
