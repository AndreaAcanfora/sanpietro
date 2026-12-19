import type { Edits, Op } from './edits';
import { cleanCar, cleanLeft, type CarPose, type LeftCar } from './car/steal';
import { cleanBoat, type LeftBoat } from './boatsave';
import { cleanIce, STUN, type IceServer } from './ice';
import { cleanRide, type BoardRefusal, type RidePose, type Seat } from './car/seats';
import { decodePose, encodePose } from './posewire';
import { cleanWeapon, type WeaponId } from './combat';
import { cleanBoards, type Boards } from './racenet';
import { cleanHeli, type HeliShared } from './helisave';
import { cleanSupPose, type SupPoseInfo } from './supsave';
import { cleanRunOver } from './runover';
import type { NpcSample } from './npclog';
import { cleanFallen, type FallenState } from './breakable';
import { decodeNpcs, decodePatrol, NPC_PERSONAS_COUNT, type NpcShared, type NpcWire, type PatrolShared } from './npcnet';

/** what a player shows to the others: feet position, heading, speed (animation), flying, carried object, voice on,
 * character picked (c), what they are doing (m: 0 ground, 1 air, 2 swimming, 3 under water), the pistol aimed
 * (a: 1) and the aim's pitch (p, radians) */
export interface Carry { key?: string; asset?: string; x: number; y: number; z: number; yaw: number }
export interface PoseMsg { x: number; y: number; z: number; h: number; s: number; fly?: boolean; carry?: Carry | null; v?: boolean; c?: string; m?: number; a?: number; p?: number; car?: CarPose; ride?: RidePose;
  /** emote (anims.ts EMOTES) and its sequence, so the same one twice in a row restarts; peace: cannot shoot or be shot */
  e?: number; q?: number; peace?: boolean; heli?: boolean; sup?: SupPoseInfo;
  /** the gun out: 'smg' for the submachine gun, absent for the pistol (older games send nothing) */
  w?: WeaponId;
  /** the sender's clock when sent (ms): the others time the pose by it (interp.ts) */
  ts?: number }

/** an emote from the network, checked: id 1..5 with its sequence, or nothing (q alone means nothing) */
export function cleanEmote(e: unknown, q: unknown): { e?: number; q?: number } {
  if (!Number.isInteger(e) || (e as number) < 1 || (e as number) > 5) return {};
  return { e: e as number, q: Number.isInteger(q) && (q as number) >= 0 && (q as number) <= 1_000_000 ? q as number : 0 };
}
export interface PlayerInfo extends Partial<PoseMsg> { id: string; name: string; hp?: number; dead?: boolean }

const finite = (v: unknown, lim: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim;
/**
 * A pose straight from another player (the voice link's data channel, voice.ts), checked as the server checks
 * one; what only the server decides (the passenger seat, peaceful) comes from the server's last word on that
 * player. Without the sender's clock it could not be matched with the server's copy: dropped.
 */
export function peerPose(raw: Record<string, unknown>, known: PlayerInfo | undefined): PoseMsg | undefined {
  if (!known || !finite(raw.ts, 2 ** 31) || !finite(raw.x, 30000) || !finite(raw.y, 2000) || !finite(raw.z, 30000)
    || !finite(raw.h, 1000) || !finite(raw.s, 1000)) return undefined;
  const c = raw.carry as Record<string, unknown> | null | undefined;
  const carry = c && [c.x, c.y, c.z, c.yaw].every((v) => finite(v, 30000))
    ? { x: c.x as number, y: c.y as number, z: c.z as number, yaw: c.yaw as number,
      key: typeof c.key === 'string' && c.key.length <= 80 ? c.key : undefined,
      asset: typeof c.asset === 'string' && /^[a-z0-9_]{1,40}$/.test(c.asset) ? c.asset : undefined }
    : null;
  return {
    x: raw.x, y: raw.y, z: raw.z, h: raw.h, s: raw.s, fly: !!raw.fly, v: !!raw.v, carry,
    c: typeof raw.c === 'string' ? raw.c.slice(0, 24) : undefined,
    m: Number.isInteger(raw.m) && (raw.m as number) >= 0 && (raw.m as number) <= 3 ? raw.m as number : undefined,
    a: raw.a === 1 ? 1 : undefined, p: finite(raw.p, 1.6) ? raw.p : undefined, car: cleanCar(raw.car),
    ...cleanEmote(raw.e, raw.q), heli: !!raw.heli, sup: cleanSupPose(raw.sup), ride: known.ride, peace: !!known.peace, w: cleanWeapon(raw.w), ts: Math.round(raw.ts),
  };
}
type V3 = [number, number, number];

const ADMIN_STORE = 'sanpietro-admin';

/** escape text that came from the network before it goes into HTML */
export const esc = (t: unknown) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * The admin key of the server at `url`. Keys are kept per server ({ [url]: key }), so a link that points the game
 * to another server (?sync=…) never receives the key of the official one. A key stored by an older version
 * (a bare string) belongs to the official server, the one the game was built for.
 */
export function adminKeyFor(stored: string | null, url: string, official: string | undefined): string | undefined {
  if (!stored) return undefined;
  let keys: Record<string, string>;
  try {
    const v = JSON.parse(stored);
    keys = v && typeof v === 'object' ? v : official ? { [official]: String(v) } : {};
  } catch {
    keys = official ? { [official]: stored } : {};
  }
  // a private server (?room=) is the same server: the admin key of its global address counts there too
  let base = url;
  try { const u = new URL(url); u.searchParams.delete('room'); base = u.toString(); } catch { /* not a URL */ }
  const k = keys[url] ?? keys[base];
  return typeof k === 'string' && k ? k : undefined;
}

/** remember `key` as the admin key of the server at `url` (the other servers keep theirs) */
export function storeAdminKey(url: string, key: string, official: string | undefined) {
  const old = localStorage.getItem(ADMIN_STORE);
  const keys: Record<string, string> = {};
  if (official) { const k = adminKeyFor(old, official, official); if (k) keys[official] = k; }
  try { const v = JSON.parse(old ?? ''); if (v && typeof v === 'object') Object.assign(keys, v); } catch { /* bare key */ }
  keys[url] = key;
  localStorage.setItem(ADMIN_STORE, JSON.stringify(keys));
}

/**
 * Connection to the shared world server (server/, Cloudflare): object edits, other players' positions and the
 * chat. Reconnects with backoff; on every (re)connection the server sends the full map and the players online.
 */
export class Sync {
  id = '';
  /** players online (kept here: the game wires its handlers after the connection may already be open) */
  players = new Map<string, PlayerInfo>();
  /** time of day set on the server (admin) */
  time: { mode: 'real' | 'fixed'; hours?: number } = { mode: 'real' };
  online = 0;
  connected = false;
  onState?: (e: Edits) => void;
  onOp?: (op: Op, by: string) => void;
  onStatus?: () => void;
  onError?: (msg: string) => void;
  onPlayers?: (list: PlayerInfo[]) => void;
  onJoin?: (p: PlayerInfo) => void;
  onLeave?: (p: PlayerInfo) => void;
  onPose?: (id: string, p: PoseMsg) => void;
  onChat?: (name: string, text: string, id: string) => void;
  /** an action for the Muse NPC from the server (an admin reply, musenpc.ts) */
  onMuse?: (m: Record<string, unknown>) => void;
  /** a companion reserved/released for a mission (#313, missionnpc.ts): the server's word */
  onMissionNpc?: (m: Record<string, unknown>) => void;
  /** shared NPCs (#338): who simulates the companions in this room (null: nobody
   * capable yet, simulate locally as before), and the host's snapshots */
  npcHost: string | null = null;
  /** the server speaks shared NPCs (#338): once true, no host means freeze, not simulate */
  npcShared = false;
  onNpcHost?: (host: string | null) => void;
  /** the zombie co-op (zombies/coop.ts): who hosts the horde in this room now, and every horde message of the others */
  hordeHost: { id: string; name: string } | null = null;
  onHorde?: (m: Record<string, unknown>) => void;
  onNpcs?: (list: (NpcShared | null)[], host: string, patrol?: { npc: NpcShared; patrol: PatrolShared } | null) => void;
  /** the host companion said a line (command replies): shown in everybody's chat */
  onNpcSay?: (npc: string, text: string) => void;
  onTime?: (mode: 'real' | 'fixed', hours?: number) => void;
  onAdmin?: () => void;
  onRtc?: (from: string, data: unknown) => void;
  // the shoot-out (combat.ts): a shot fired (o muzzle, e where it ended), health, deaths, births, reloads
  onShot?: (id: string, o: V3, e: V3, hit: boolean, weapon: WeaponId, npcHit?: string, npcDmg?: number) => void;
  onHp?: (id: string, hp: number, by: string, part: string) => void;
  onKill?: (id: string, by: string, part: string) => void;
  onSpawn?: (id: string, spawn: number) => void;
  onReload?: (id: string, weapon: WeaponId) => void;
  /** a car exploded there (the server's word, once per car) */
  onBoom?: (id: string, at: { x: number; y: number; z: number }) => void;
  /** somebody was run over (runover.ts): the victim (a player id, or npc:<persona>) and the
   * relative velocity that threw them; the server has already applied the damage */
  onRunOver?: (id: string, by: string, vx: number, vz: number) => void;
  /** cars left by the players where they are now: all of them on connecting, then one at a time */
  onCars?: (list: LeftCar[], full?: boolean) => void;
  /** breakable signs/lamps/trees knocked over (#342): all of them on connecting, then one at a time */
  onFallen?: (list: FallenState[], full?: boolean) => void;
  /** one was put back (restored in time, breakable.ts) */
  onRestored?: (key: string) => void;
  /** the fallen list as the server last said (it can arrive before the game listens) */
  fallen: FallenState[] = [];
  /** boats left by the players where they are now (boatsave.ts): all of them on connecting, then one at a time */
  onBoats?: (list: LeftBoat[], full?: boolean) => void;
  onHeli?: (h: HeliShared) => void;
  /** SUP boards at Guidi (sup.ts/supsave.ts): crew, state, strokes, steering */
  onSup?: (m: Record<string, unknown>) => void;
  heliState?: HeliShared;
  /** the boats left where they are, as the server last said (the list can come before the game is listening) */
  boats = new Map<string, LeftBoat>();
  /** answers awaited to { t:'ice' } (iceServers) */
  private icePending: ((list: IceServer[]) => void)[] = [];
  /** the server answered our request for a passenger seat (car/seats.ts): the seat, or why not */
  onSeat?: (ok: boolean, car: string, seat?: Seat, why?: BoardRefusal) => void;
  /** who the passengers of a car are now (the server assigns the seats) */
  onSeats?: (car: string, list: { seat: Seat; id: string }[]) => void;
  /** passengers by car, as the server last said (for the x/4 in the prompts) */
  seats = new Map<string, { seat: Seat; id: string }[]>();
  admin = false;
  /** the private server we are in, as the server confirmed it on welcome (null: the global one) */
  room: string | null = null;
  /** our peaceful choice, sent on hello so a reconnect keeps it */
  peaceful = false;
  onWelcome?: (room: string | null) => void;
  /** the races' leaderboards (racenet.ts), a new first place, and the group races' messages (checked by mission.ts) */
  onBoards?: (b: Boards) => void;
  onRecord?: (race: string, name: string, time: number) => void;
  onRally?: (m: Record<string, unknown>) => void;
  /** the open group races as the server last listed them (the list can come before the game is listening) */
  rallies?: Record<string, unknown>;
  private ws?: WebSocket;
  private retry = 1000;
  private queue: string[] = [];
  private generation = 0;

  constructor(private url: string, private name: () => string, private dev: () => string, private official?: string) { this.connect(); }

  /**
   * Move to another server (a private one, or back to the global) without reloading the game: the old
   * connection is dropped, everybody and everything of the old island is forgotten, and the new server
   * sends its state, players and left cars as on a first connection. Used before entering the game;
   * changing server mid-game reloads instead (main.ts), for a clean slate.
   */
  reconnect(url: string) {
    this.generation++;
    this.url = url;
    this.connected = false;
    this.id = '';
    this.room = null;
    this.admin = false;
    this.online = 0;
    this.players.clear();
    this.seats.clear();
    this.npcHost = null;
    this.queue = [];
    this.retry = 1000;
    const old = this.ws;
    this.ws = undefined;
    if (old) { old.onopen = old.onmessage = old.onclose = null; try { old.close(); } catch { /* already closed */ } }
    this.onPlayers?.([]);
    this.onStatus?.();
    this.connect();
  }

  private connect() {
    const gen = this.generation;
    const ws = new WebSocket(this.url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      if (gen !== this.generation) return;
      this.connected = true; this.retry = 1000;
      this.hello();
      for (const m of this.queue.splice(0)) ws.send(m);
      this.onStatus?.();
    };
    ws.onmessage = (ev) => {
      if (gen !== this.generation) return;
      let m: Record<string, unknown> & { t: string };
      if (typeof ev.data !== 'string') {                 // a pose in binary (posewire.ts)
        const p = decodePose(ev.data as ArrayBuffer, true);
        if (!p?.id) return;
        m = { t: 'pose', ...p };
      } else try { m = JSON.parse(ev.data); } catch { return; }
      switch (m.t) {
        case 'welcome':
          this.id = m.id as string;
          this.room = typeof m.room === 'string' && m.room ? m.room : null;
          this.onWelcome?.(this.room);
          break;
        case 'state': this.onState?.(m.edits as Edits); break;
        case 'op': this.onOp?.(m.op as Op, (m.by as string) ?? ''); break;
        case 'online': this.online = (m.n as number) ?? 0; this.onStatus?.(); break;
        case 'error': this.onError?.((m.msg as string) ?? ''); break;
        case 'players':
          for (const p of m.list as PlayerInfo[]) Object.assign(p, { e: undefined, q: undefined }, cleanEmote(p.e, p.q), { peace: !!p.peace });
          this.players = new Map((m.list as PlayerInfo[]).map((p) => [p.id, p]));
          this.onPlayers?.(m.list as PlayerInfo[]); break;
        case 'join': Object.assign(m, { e: undefined, q: undefined }, cleanEmote(m.e, m.q), { peace: !!m.peace });
          this.players.set(m.id as string, m as unknown as PlayerInfo); this.onJoin?.(m as unknown as PlayerInfo); break;
        case 'leave': this.players.delete(m.id as string); this.onLeave?.(m as unknown as PlayerInfo); break;
        case 'pose': {
          const p = this.players.get(m.id as string);
          (m as { ride?: unknown }).ride = cleanRide(m.ride);
          (m as { sup?: unknown }).sup = cleanSupPose(m.sup);
          Object.assign(m, { e: undefined, q: undefined }, cleanEmote(m.e, m.q), { peace: !!m.peace });
          if (p) Object.assign(p, m);
          this.onPose?.(m.id as string, m as unknown as PoseMsg); break;
        }
        case 'chat': this.onChat?.(m.name as string, m.text as string, m.id as string); break;
        case 'muse': this.onMuse?.(m); break;
        case 'time': this.time = { mode: m.mode as 'real' | 'fixed', hours: m.hours as number | undefined }; this.onTime?.(this.time.mode, this.time.hours); break;
        case 'admin': this.admin = true; this.onAdmin?.(); break;
        case 'rtc': this.onRtc?.(m.from as string, m.data); break;
        case 'shot': this.onShot?.(m.id as string, m.o as V3, m.e as V3, !!m.hit, cleanWeapon(m.w), typeof m.npc === 'string' ? m.npc : undefined, typeof m.nd === 'number' ? m.nd : undefined); break;
        case 'hp': {
          const p = this.players.get(m.id as string);
          if (p) p.hp = m.hp as number;
          this.onHp?.(m.id as string, m.hp as number, (m.by as string) ?? '', (m.part as string) ?? ''); break;
        }
        case 'boom': {
          if (typeof m.id === 'string' && [m.x, m.y, m.z].every((v) => typeof v === 'number' && Number.isFinite(v)))
            this.onBoom?.(m.id, { x: m.x as number, y: m.y as number, z: m.z as number });
          break;
        }
        case 'runover': {
          const r = cleanRunOver({ hit: m.id, vx: m.vx, vz: m.vz });
          if (r) this.onRunOver?.(r.hit, (m.by as string) ?? '', r.vx, r.vz);
          break;
        }
        case 'kill': {
          const p = this.players.get(m.id as string);
          if (p) { p.dead = true; p.hp = 0; }
          this.onKill?.(m.id as string, (m.by as string) ?? '', (m.part as string) ?? ''); break;
        }
        case 'spawn': {
          const p = this.players.get(m.id as string);
          if (p) { p.dead = false; p.hp = 100; }
          this.onSpawn?.(m.id as string, m.i as number); break;
        }
        case 'reload': this.onReload?.(m.id as string, cleanWeapon(m.w)); break;
        case 'cars': this.onCars?.((Array.isArray(m.list) ? m.list : []).map(cleanLeft).filter((c): c is LeftCar => !!c), true); break;
        case 'car': { const c = cleanLeft(m); if (c) this.onCars?.([c]); break; }
        case 'boats': {
          const list = (Array.isArray(m.list) ? m.list : []).map(cleanBoat).filter((b): b is LeftBoat => !!b);
          this.boats = new Map(list.map((b) => [b.id, b]));
          this.onBoats?.(list, true); break;
        }
        case 'boat': { const b = cleanBoat(m); if (b) { this.boats.set(b.id, b); this.onBoats?.([b]); } break; }
        case 'heli': { const h=cleanHeli(m); if(h){this.heliState=h; this.onHeli?.(h);} break; }
        case 'fallen-list': {
          this.fallen = (Array.isArray(m.list) ? m.list : []).map(cleanFallen).filter((f): f is FallenState => !!f);
          this.onFallen?.(this.fallen, true); break;
        }
        case 'fallen': { const f = cleanFallen(m); if (f) { this.fallen = [...this.fallen.filter((x) => x.key !== f.key), f]; this.onFallen?.([f]); } break; }
        case 'restored': if (typeof m.key === 'string') { this.fallen = this.fallen.filter((x) => x.key !== m.key); this.onRestored?.(m.key); } break;
        case 'sup': this.onSup?.(m); break;
        case 'mission-npc': this.onMissionNpc?.(m); break;
        case 'horde':
          if (m.k === 'host') this.hordeHost = typeof m.host === 'string' ? { id: m.host, name: typeof m.name === 'string' ? m.name : '' } : null;
          this.onHorde?.(m);
          break;
        case 'npc-host': this.npcShared = true; this.npcHost = typeof m.host === 'string' ? m.host : null; this.onNpcHost?.(this.npcHost); break;
        case 'npcs': { const list = decodeNpcs(m.list); if (list) this.onNpcs?.(list, typeof m.host === 'string' ? m.host : '',
          Array.isArray(m.list) ? decodePatrol(m.list[NPC_PERSONAS_COUNT]) : null); break; }
        case 'npc-say': if (typeof m.npc === 'string' && typeof m.text === 'string') this.onNpcSay?.(m.npc, m.text.slice(0, 300)); break;
        case 'ice': { const list = cleanIce(m.iceServers); for (const f of this.icePending.splice(0)) f(list); break; }
        case 'boards': this.onBoards?.(cleanBoards(m.boards)); break;
        case 'record': if (typeof m.race === 'string' && typeof m.name === 'string' && typeof m.time === 'number') this.onRecord?.(m.race, m.name, m.time); break;
        case 'rally': if (m.op === 'list') this.rallies = m; this.onRally?.(m); break;
        case 'seat': this.onSeat?.(!!m.ok, (m.car as string) ?? '', m.seat as Seat | undefined, m.why as BoardRefusal | undefined); break;
        case 'seats': {
          const list = (Array.isArray(m.list) ? m.list : [])
            .map((e) => { const r = cleanRide({ id: (m.car as string) ?? '', seat: (e as { seat?: unknown })?.seat });
              const id = (e as { id?: unknown })?.id; return r && typeof id === 'string' ? { seat: r.seat, id } : undefined; })
            .filter((e): e is { seat: Seat; id: string } => !!e);
          if (typeof m.car === 'string') { if (list.length) this.seats.set(m.car, list); else this.seats.delete(m.car); this.onSeats?.(m.car, list); }
          break;
        }
      }
    };
    ws.onclose = () => {
      if (gen !== this.generation) return;
      this.connected = false; this.onStatus?.();
      this.players.clear(); this.seats.clear(); this.npcHost = null; this.onNpcHost?.(null);
      if (this.hordeHost) { this.hordeHost = null; this.onHorde?.({ t: 'horde', k: 'host', host: null }); }
      this.onPlayers?.([]);
      setTimeout(() => this.connect(), this.retry);
      this.retry = Math.min(this.retry * 2, 30000);
    };
  }

  /** join under the player's name (not before it is known: the others would see a guest come in) */
  hello() {
    if (!this.connected || !this.name()) return;
    const admin = adminKeyFor(localStorage.getItem(ADMIN_STORE), this.url, this.official);
    this.ws!.send(JSON.stringify({ t: 'hello', name: this.name(), dev: this.dev(), admin, peace: this.peaceful, bin: 1, npc: 1 }));
  }

  send(op: Op) {
    const m = JSON.stringify({ t: 'op', op });
    if (this.connected) this.ws!.send(m); else this.queue.push(m);
  }
  /** our pose, in binary (posewire.ts): a quarter to a third of the JSON */
  pose(p: PoseMsg) { if (this.connected) this.ws!.send(encodePose(p)); }
  /** the admin, or anybody in a private server (the server ignores everybody else) */
  setTime(mode: 'real' | 'fixed', hours?: number) { if (this.connected) this.ws!.send(JSON.stringify({ t: 'time', mode, hours })); }
  /** peaceful: the server will not let us shoot or be shot */
  setPeaceful(on: boolean) { this.peaceful = on; if (this.connected) this.ws!.send(JSON.stringify({ t: 'peace', on })); }
  /** a zombie co-op message (the server relays it, server/src/index.ts): not queued, a stale one is worthless */
  horde(m: Record<string, unknown>) { if (this.connected) this.ws!.send(JSON.stringify({ t: 'horde', ...m })); }
  rtc(to: string, data: unknown) { if (this.connected) this.ws!.send(JSON.stringify({ t: 'rtc', to, data })); }
  /**
   * The ICE servers for voice chat, asked over this connection ({ t:'ice' }): STUN always, plus the TURN relay with
   * short-lived credentials when the server has a key (client/src/ice.ts). The server gives the relay only to
   * players connected to it, never through a public URL. Without the relay, two phones on mobile data often cannot
   * connect directly at all (voice.ts). Not connected, an older server that does not answer, or anything malformed:
   * the plain STUN pair.
   */
  iceServers(timeoutMs = 5000): Promise<RTCIceServer[]> {
    if (!this.connected) return Promise.resolve(STUN as RTCIceServer[]);
    return new Promise((done) => {
      const got = (list: IceServer[]) => { clearTimeout(timer); done((list.length ? list : STUN) as RTCIceServer[]); };
      const timer = setTimeout(() => { this.icePending = this.icePending.filter((f) => f !== got); done(STUN as RTCIceServer[]); }, timeoutMs);
      this.icePending.push(got);
      this.ws!.send(JSON.stringify({ t: 'ice' }));
    });
  }
  chat(text: string) { if (this.connected) this.ws!.send(JSON.stringify({ t: 'chat', text })); }
  /** a shot from o to e; hit: the player it hit and where */
  shot(o: V3, e: V3, hit: { id: string; part: string } | undefined, weapon: WeaponId, npcHit?: { id: string; dmg: number }) {
    if (this.connected) this.ws!.send(JSON.stringify({ t: 'shot', o, e, w: weapon, ...(hit ? { hit: hit.id, part: hit.part } : {}),
      ...(npcHit ? { npc: npcHit.id, nd: npcHit.dmg } : {}) }));
  }
  /** we are the NPC host (#338): the companions' shared state, a few times a second */
  npcs(list: NpcWire[]) { if (this.connected) this.ws!.send(JSON.stringify({ t: 'npcs', list })); }
  /** a companion line only the host generates (a command reply), for everybody's chat */
  npcSay(npc: string, text: string) { if (this.connected) this.ws!.send(JSON.stringify({ t: 'npc-say', npc, text })); }
  npcResign() { if (this.connected) this.ws!.send(JSON.stringify({ t: 'npc-resign' })); }
  npcCap() { if (this.connected) this.ws!.send(JSON.stringify({ t: 'npc-cap' })); }
  /** a companion shoots us: the commander who asked her to, or the shooter she is
   * retaliating on with her mitra (aggro.ts); the server applies the hit to us, and
   * relays the shot with its weapon so the others hear the mitra, not a pistol */
  npcShot(o: V3, e: V3, npc = 'lisanna', weapon: WeaponId = 'pistol') {
    if (this.connected) this.ws!.send(JSON.stringify({ t: 'npc-shot', npc, o, e, part: 'body', w: weapon }));
  }
  /** a route/activity sample of the eleven companions (npclog.ts), every 2 s: the
   * server keeps one reporter's stream per island, so most of these are dropped
   * there; nothing about the player is in them */
  npcLog(samples: NpcSample[]) {
    if (this.connected) this.ws!.send(JSON.stringify({ t: 'npc-log', samples }));
  }
  /** dead long enough: be born again (the server picks where) */
  respawn() { if (this.connected) this.ws!.send(JSON.stringify({ t: 'respawn' })); }
  reload(weapon: WeaponId) { if (this.connected) this.ws!.send(JSON.stringify({ t: 'reload', w: weapon })); }
  /** we left a car here (the server keeps it there for everybody) */
  leftCar(c: LeftCar) { if (this.connected) this.ws!.send(JSON.stringify({ t: 'car', ...c })); }
  /** we knocked a sign/lamp/small tree over (#342): everybody sees it fall and stay down */
  knocked(f: FallenState) { if (this.connected) this.ws!.send(JSON.stringify({ t: 'fallen', ...f })); }
  /** a fallen one was put back (nobody watching, breakable.ts restoreDue) */
  restored(key: string) { if (this.connected) this.ws!.send(JSON.stringify({ t: 'restored', key })); }
  /** a car exploded here: the server hurts whoever is in/near it, once per car */
  /** we ran somebody over (runover.ts): the victim and the relative velocity; the server checks
   * and applies the damage. An NPC victim is relayed so everybody sees her fall. */
  runOver(hit: string, vx: number, vz: number) {
    if (this.connected) this.ws!.send(JSON.stringify({ t: 'runover', hit, vx: +vx.toFixed(2), vz: +vz.toFixed(2) }));
  }
  boom(id: string, at: { x: number; y: number; z: number }) {
    if (this.connected) this.ws!.send(JSON.stringify({ t: 'boom', id, x: +at.x.toFixed(2), y: +at.y.toFixed(2), z: +at.z.toFixed(2) }));
  }
  /** we left a boat here (the server keeps it there for everybody) */
  leftBoat(b: LeftBoat) { if (this.connected) this.ws!.send(JSON.stringify({ t: 'boat', ...b })); }
  heli(h: HeliShared) { this.heliState=h; if (this.connected) this.ws!.send(JSON.stringify({ t: 'heli', ...h })); }
  /** reserve/release a companion for a mission (#313): the server arbitrates and tells everybody */
  missionNpc(npc: string, act: 'reserve' | 'release', mission: string) {
    if (this.connected) this.ws!.send(JSON.stringify({ t: 'mission-npc', npc, act, mission }));
  }
  /** a SUP board message (join/leave/state/stroke/turn/pose, supsave.ts) */
  sup(m: Record<string, unknown>) { if (this.connected) this.ws!.send(JSON.stringify(m)); }
  /** ask the server for a passenger seat in that car (it decides: car/seats.ts), or give ours up (null) */
  seatRequest(car: string | null) { if (this.connected) this.ws!.send(JSON.stringify({ t: 'seat', car })); }
  /** a race finished in `time` (the server keeps our best: racenet.ts) */
  lap(race: string, time: number) { if (this.connected) this.ws!.send(JSON.stringify({ t: 'lap', race, time })); }
  /** the leaderboards, please */
  askBoards() { if (this.connected) this.ws!.send(JSON.stringify({ t: 'boards' })); }
  /** a group race message (open, join, leave, go, cp, done) */
  rally(m: Record<string, unknown>) { if (this.connected) this.ws!.send(JSON.stringify({ ...m, t: 'rally' })); }
}
