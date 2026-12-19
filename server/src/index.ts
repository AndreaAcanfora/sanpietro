/**
 * San Pietro 1:1 shared world server (Cloudflare Worker + one Durable Object).
 *
 * GET  /ws                       WebSocket, the global island. GET /ws?room=CODE: a private server (rooms.ts):
 *                                its own island (edits, left cars, time of day) for whoever has the code, and
 *                                there anybody may set the time. Accounts stay on the global island.
 *                                Client: { t:'hello', name, dev, peace }, { t:'op', op }, { t:'pose', … }, { t:'chat', text },
 *                                { t:'peace', on } (peaceful: cannot shoot or be shot). A pose may carry an emote
 *                                (e 1..5, q its sequence) and peace. A game that says bin: 1 on hello sends and receives
 *                                poses in binary (client/src/posewire.ts) instead; JSON poses still work for older games.
 *                                Server: { t:'welcome', id }, { t:'state', edits }, { t:'op', op, by }, { t:'online', n },
 *                                { t:'players', list }, { t:'join'|'leave', id, name }, { t:'pose', id, … }, { t:'chat', name, text },
 *                                { t:'time', mode, hours }, { t:'admin', ok }, { t:'rtc', from, data }, { t:'error', msg }
 *                                Client also: { t:'time', mode, hours } (admin only), { t:'rtc', to, data } (voice signalling).
 *                                Shoot-out (client/src/combat.ts): client { t:'shot', o, e, hit?, part?, w? }, { t:'respawn' },
 *                                { t:'reload', w? } (w: the gun, 'smg' or absent for the pistol; a pose carries it too);
 *                                server { t:'shot', id, o, e, hit, w }, { t:'hp', id, hp, by, part }, { t:'kill', id, by, part },
 *                                { t:'spawn', id, i } (born again at SPAWNS[i]), { t:'reload', id, w }. The server keeps
 *                                everybody's health and checks each shot against its gun's rate and damage.
 *                                A companion shooting the sender (a commanded hunt, or her mitra
 *                                retaliation, client/src/aggro.ts): client { t:'npc-shot', npc, o, e, w? },
 *                                applied to the sender only, one burst tick twice a second at most.
 *                                Cars (client/src/car/steal.ts): a pose carries `car` while its player steals, drives or leaves one;
 *                                client { t:'car', id, x, y, z, yaw, g?, s?, dm? } (a car left there, g the glass panes broken
 *                                (glass.ts PANE_BIT), s: 1 only shot at where it stands, dm its damage
 *                                (car/damage.ts encodeDamage)), server { t:'car', ... } and on
 *                                connecting { t:'cars', list }. The server keeps where the cars were left (kv 'cars'),
 *                                merging the broken panes and the damage of every report of the same car.
 *                                A driven car's pose carries dm too. Client { t:'boom', id, x, y, z }: that car
 *                                exploded there; server { t:'boom', id, x, y, z } to the others, and the blast
 *                                hurts everybody in it (kills) or near it by distance, peaceful protected,
 *                                once per car (a burnt wreck left in kv 'cars' never blasts again).
 *                                Run over (client/src/runover.ts): client { t:'runover', hit, vx, vz } (the driver's game
 *                                saw its car hit that player, or npc:<persona>, at this relative velocity);
 *                                server { t:'runover', id, by, vx, vz } to everybody (the body is thrown), and for a
 *                                player the damage of that speed on their health (hp/kill with part 'car'), peaceful
 *                                protected, the victim on foot and near the car, at most one report a moment.
 *                                Boats (client/src/boatsave.ts): the same for a boat moved and left: client { t:'boat', id, x, z,
 *                                yaw }, server { t:'boat', … } to the others and { t:'boats', list } on connecting (kv 'boats').
 *                                Passengers (client/src/car/seats.ts): at most four people in a car, two on a scooter or motorcycle
                                (the passenger on the back of the saddle). Client { t:'seat', car }
 *                                asks for a passenger seat in a car somebody drives (stopped, beside it), { t:'seat', car:null }
 *                                gives it up; server { t:'seat', ok, car, seat?, why? } answers and { t:'seats', car, list }
 *                                tells everybody who the passengers are. A passenger's pose carries `ride` { id, seat }, put
 *                                there by the server (the seat it assigned), never taken from the client.
 *                                Races (client/src/racenet.ts): client { t:'lap', race, time } (a race finished: kept if it is the
 *                                player's best, by device; refused if faster than the route allows), { t:'boards' } (asked at
 *                                Paolino's); server { t:'boards', boards } (the top BOARD_TOP of each race) to whoever sent either,
 *                                { t:'record', race, name, time } to everybody when the first place changes (table race_times).
 *                                Group races: client { t:'rally', op:'open', race } | { op:'join', id } | { op:'leave' } |
 *                                { op:'go' } (the host) | { op:'cp', n, at } | { op:'done', time }; server { t:'rally', op:'list',
 *                                list } (the open groups, to everybody, and on connecting), { op:'group', rally } (its members,
 *                                to them), { op:'start', id, race, at, now, grid } (to each member: when, by the server's clock,
 *                                and its place on the grid), { op:'cp' | 'done', id, who, name, n?, at?, time? } (to the members),
 *                                { op:'refused', why }. Groups are kept in kv 'rallies' (RallyBook): they end with the connections.
 *                                SUP boards at Spiaggia Guidi (client/src/sup.ts, supsave.ts): two people a board.
 *                                Client { t:'sup', a:'join'|'leave'|'state'|'stroke'|'turn'|'pose', board, … }; the
 *                                server arbitrates the two slots (SupBook, in memory: a slot ends with the
 *                                connection), answers { a:'joined', ok, board, slot, shared }, broadcasts
 *                                { a:'crew'|'state', shared } and relays strokes/steering to the crew. A pose
 *                                carries `sup` { b, slot, pose, phase, side } while aboard.
 *                                Mission companions (#313, client/src/missionnpc.ts): a mission never spawns a copy of
 *                                Lisanna/Valeria/Elena/Sara — the real roaming companion is reserved for one player and
 *                                walks over to them. Client { t:'mission-npc', npc, act:'reserve'|'release', mission };
 *                                the server arbitrates (one owner per companion per room, one companion per player, a
 *                                lease renewed by the owner), answers the asker { t:'mission-npc', npc, act:'granted'|
 *                                'denied', mission, owner, room } and broadcasts grants/releases to everybody so all
 *                                clients see her come and take part; on hello it sends the current reservations
 *                                { t:'mission-npc', act:'list', list, room }. A reservation ends on release, expiry or
 *                                disconnect.
 *                                Zombie co-op (client/src/zombies/coop.ts): one player of the room hosts the horde and runs its
 *                                simulation; the others only see it. Client { t:'horde', k:'host' } (claim it: refused while
 *                                another player holds it), { k:'end' } (the host is done); the host also sends { k:'snap', … }
 *                                (the horde, ten times a second), { k:'bite'|'kill'|'over'|…, to? }; a guest sends { k:'hit'|
 *                                'plank'|'down'|'join', … } to the host. Server { t:'horde', k:'host', host, name? } to everybody
 *                                (and on connecting), and every other message { t:'horde', from, … } to its recipient (`to`) or to
 *                                the others. Only the host may send host messages and only guests guest messages; at most
 *                                HORDE_RATE a second per connection; the host role ends with its connection.
 *                                Helicopter (client/src/helicopter.ts, helisave.ts): client { t:'heli', x, y, z, yaw, pitch,
 *                                roll, rotor, landed, pilot } while flying or parking it; server { t:'heli', … } to the
 *                                others and on connecting (kv 'heli'). The pilot named is the connection that sent it.
 *                                Breakable street furniture (#342, client/src/breakable.ts): client { t:'fallen', key, kind,
                                x, z, dx, dz } knocked a sign / black lamp post / small tree over; server stamps the time,
                                keeps it (kv 'fallen', at most FALLEN_MAX, the oldest restored) and tells the others
                                { t:'fallen', … } and on connecting { t:'fallen-list', list }, so a late joiner finds it down.
                                Client { t:'restored', key } puts one back: accepted only once it has lain there
                                RESTORE_MS, and broadcast, so the world does not stay bare for ever.
                                If the pilot disconnects mid-flight the helicopter goes back to the dam helipad
 *                                (landed, it stays where it was parked); an orphaned airborne state found on a new
 *                                connection is reset the same way, so it never hangs in the sky without a pilot.
 *                                Terrain brush (issue #337, client/src/paint.ts): editor operations
 *                                { k:'paint', s } / { k:'unpaint', id } like the object edits above — a stroke
 *                                (material, radius, strength, ground polyline) stored in the ops log, folded
 *                                into edits.paint, broadcast to everybody and sent in the state to late
 *                                joiners; at most MAX_STROKES strokes, each validated field by field.
 *                                Presence (players, poses with the character picked `c`, carried objects) and chat are relayed, not stored.
 * GET  /state                    current edits (JSON)
 * GET  /ice                      the public STUN servers of the voice chat (voice.ts). The TURN relay (two phones on
 *                                mobile data often cannot connect directly) is not here: a player connected to the
 *                                island asks { t:'ice' } over the WebSocket and gets { t:'ice', iceServers } with
 *                                short-lived credentials minted from TURN_KEY_ID/TURN_API_TOKEN (client/src/ice.ts,
 *                                README.md), at most once every ICE_MS per connection and ICE_IP_HOUR per address.
 * POST /muse-inbox               { name, text, x, z }: a chat message for the Muse NPC the script
 *                                cannot parse (client/src/musenpc.ts), stored in table muse_inbox.
 * GET  /muse-inbox/latest        { latest, unreplied, online }: counts only, no text, so a lightweight
 *                                watcher can poll every few seconds and wake Andrea's Muse only
 *                                when a new non-automatic message is waiting (no paid API).
 *                                GET /admin/muse-inbox?since=&unreplied=1 lists it and
 *                                POST /admin/muse-reply { id?, text, cmd?, place?, npc? } answers in
 *                                game chat; POST /admin/muse-command { cmd?, place?, text?, npc? }
 *                                commands Lisanna/Valeria/Elena/Sara directly (admin token, MCP).
 *                                Shared NPCs (#338, client/src/npcnet.ts): one client per room is the NPC host —
 *                                the first joined game that says npc:1 on hello — and is the only one that
 *                                simulates the eleven companions; the server names it { t:'npc-host', host },
 *                                relays its compact snapshots { t:'npcs', list } (validated, rate-limited,
 *                                last one kept for late joiners) and its companion chat lines
 *                                { t:'npc-say', npc, text }, and hands over to the next capable player when
 *                                the host leaves, resigns from a background tab { t:'npc-resign' }, or goes silent
 *                                (guests heartbeat { t:'npc-cap' }; a host silent 6 s is replaced). A shot may carry npc/nd (the companion hit and its damage):
 *                                relayed so the host applies it. Older games (no npc:1) are never elected
 *                                and keep simulating locally.
 *                                NPC telemetry (client/src/npclog.ts): client { t:'npc-log', samples } every 2 s, a
 *                                route/activity sample of the eleven companions only (no player data). Every client
 *                                simulates them locally, so one reporter per island holds a lease (renewed by
 *                                reporting, lost after NPC_LOG_LEASE_MS silent) and the others' samples are dropped:
 *                                one clean stream, not N diverging copies. Kept in table npc_samples, one row per
 *                                batch, capped at NPC_LOG_KEEP batches (the oldest go). GET /admin/npc-samples
 *                                ?since=<batch id>&limit= exports them as JSONL, one sample per line, for
 *                                scripts/npc_monitor.mjs fetch/analyze (admin token).
 * POST /bug-report               { text, x, z, yaw, hours, name, ua, screen, shot } (roadmap 13): stored in
 *                                table bug_reports; GET /admin/bug-reports lists them (admin token), and
 *                                scripts/fetch_bug_reports.mjs downloads them into a bug-reports/ folder.
 * POST /auth/google              { credential } (a Google ID token, client/src/account.ts) → { token, profile }: a session
 *                                for this device and the account's profile (null if it has none yet). Needs GOOGLE_CLIENT_ID.
 * GET  /profile, PUT /profile    { name, character } of the signed-in account (header Authorization: Bearer <token>)
 * POST /auth/logout              ends the session
 * GET  /admin/log?limit=          last operations with who and when
 * POST /admin/revert?name=X | ?since=<op id>   drop those operations and rebuild the map for everybody
 *                                Admin routes need the header Authorization: Bearer <ADMIN_TOKEN> (not in the URL, which
 *                                ends up in logs and browser history).
 *
 * Every operation is stored (table ops) with the player's name: the map is the fold of the log, so vandalism
 * can be reverted by name, by device, by network address (hashed) or from a point in time. Limits: per connection
 * and per network address (operations, removals, additions, connections), pose rate and size, message size; at most
 * MAX_ADDED new objects. POST /admin/compact?days=N folds the operations older than N days into a base snapshot.
 */
import { DurableObject } from 'cloudflare:workers';
import { applyOp, emptyEdits, invalid, type Edits, type Op } from '../../client/src/edits';
import { MAX_STROKES } from '../../client/src/paint';
import { applyHit, canRespawn, canShoot, cleanWeapon, newFighter, pickSpawn, regen, respawn, type Fighter } from '../../client/src/combat';
import { cleanCar, cleanLeft, type CarPose, type LeftCar } from '../../client/src/car/steal';
import { blastDamage, cleanDamage, encodeDamage, mergeDamage, FRESH_DAMAGE_CODE } from '../../client/src/car/damage';
import { applyRunOver, cleanRunOver } from '../../client/src/runover';
import { cleanNpcSamples, NPC_LOG_IDS } from '../../client/src/npclog';
import { decodeNpcs } from '../../client/src/npcnet';
import { CHAT_MAX, cleanChatText } from '../../client/src/chattext';
import { boardRefusal, SeatBook, type RidePose } from '../../client/src/car/seats';
import { decodePose, encodePose, POSE, type WirePose } from '../../client/src/posewire';
import { cleanBoat, type LeftBoat } from '../../client/src/boatsave';
import { cleanHeli, heliOrphaned, heliWhenPilotLeaves, type HeliShared } from '../../client/src/helisave';
import { cleanBoard, cleanSupPose, cleanSupPoseKind, cleanSupState, SupBook } from '../../client/src/supsave';
import { cleanMissionNpc, MissionNpcBook } from '../../client/src/missionnpc';
import { cleanFallen, FALLEN_MAX, RESTORE_MS, type FallenState } from '../../client/src/breakable';
import { STUN, TurnMinter } from '../../client/src/ice';
import { BOARD_TOP, cleanLap, RallyBook, view, type Boards, type Rally } from '../../client/src/racenet';
import { cleanProfile, GOOGLE_CERTS, googleKeys, newSession, sessionHash, verifyIdToken, type KeyLookup, type Profile } from './google';

/** GOOGLE_CLIENT_ID: the OAuth client id of the game (the same as the game's VITE_GOOGLE_CLIENT_ID; several, comma
 * separated, are accepted). GOOGLE_CERTS_URL: where Google's keys are, for local tests only. */
export interface Env { ISLAND: DurableObjectNamespace<Island>; ADMIN_TOKEN?: string; IP_SALT?: string; GOOGLE_CLIENT_ID?: string; GOOGLE_CERTS_URL?: string;
  /** Cloudflare Realtime TURN key id and its API token (wrangler secret put …), for the voice chat's relay
   * ({ t:'ice' }); TURN_API_URL: another Cloudflare API address, for local tests only */
  TURN_KEY_ID?: string; TURN_API_TOKEN?: string; TURN_API_URL?: string }

const RATE = 40;          // operations per minute per connection
const IP_RATE = 60;       // operations per minute per network address (all its connections together)
const IP_REMOVES = 40;    // removals of island objects per hour per network address
const IP_ADDS = 120;      // new objects per hour per network address
const IP_CONNS = 6;       // open connections per network address
const POSE_MS = 45;       // at most ~22 poses a second per connection (the game sends 20); extra ones are dropped
// interest management: a pose goes every time to the players within NEAR m, at most every MID_MS to those within
// MID m, every FAR_MS to the rest (the minimap); a pose at rest always goes (it may be their last for a while)
const NEAR = 250, MID = 800, MID_MS = 250, FAR_MS = 1000;
const HORDE_HOST_KINDS = new Set(['snap', 'bite', 'kill', 'over', 'pts']);   // only the host sends these
const HORDE_GUEST_KINDS = new Set(['hit', 'plank', 'down', 'join']);          // guests only, and only to the host
const HORDE_RATE = 60;    // horde messages a second per connection
const MAX_MSG = 32_000;   // bytes; larger messages are ignored
const MAX_ADDED = 5000;
const MAX_CARS = 400;     // cars left by the players that are remembered (the oldest is forgotten: back where it was parked)
const CAR_MS = 1500;      // a car left at most this often per connection
const GLASS_MS = 120;     // a shot pane reported (car s: 1) at most this often: a burst breaks several
const BOAT_MS = 1500;     // a boat left at most this often per connection
const ICE_MS = 10_000;    // the voice chat's relay credentials at most this often per connection
const ICE_IP_HOUR = 60;   // and this many times an hour per network address
const MAX_BOATS = 40;     // there are 17 boats; room for more
const SIGN_INS = 20;      // Google sign-ins per hour per network address
const PROFILE_SAVES = 60; // profile changes per hour per account
const SESSION_DAYS = 180; // a session not used for this long ends
const SESSIONS = 20;      // devices signed in at once per account (the oldest session ends)
const LAP_MS = 15_000;    // a race time at most this often per connection
const BOARDS_MS = 3000;   // the leaderboards asked at most this often per connection
const RALLY_MS = 400;     // group race messages at most this often per connection
const NPCS_MS = 90;       // an NPC snapshot at most this often from the host (the game sends at most ~8/s)
const NPC_LOG_MS = 1500;  // an NPC telemetry batch at most this often per connection (the game sends every 2 s)
const NPC_LOG_LEASE_MS = 10_000; // the island's one NPC reporter keeps the lease by reporting; silent this long, another takes it
const NPC_LOG_KEEP = 80_000;     // batches kept (one row = the eleven companions): ~2 days of one stream, then the oldest go
/** the eleven companions (#311), from the shared roster: admin replies/commands, npc-shot
 * and run-over relays accept exactly these ids, nobody can invent a twelfth */
const NPC_IDS: readonly string[] = [...NPC_LOG_IDS, 'carabinieri'];   // + the patrol (#349): shot/run-over relays name him too
const cleanNpcId = (raw: unknown): string => typeof raw === 'string' && NPC_IDS.includes(raw.toLowerCase()) ? raw.toLowerCase() : 'lisanna';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type' };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });

const ROOM_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;
/** the private server asked for (?room=CODE), or null for the global island */
export const roomOf = (url: URL) => {
  const room = url.searchParams.get('room')?.toUpperCase().replace(/-/g, '') ?? '';
  return ROOM_RE.test(room) ? room : null;
};

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const url = new URL(req.url);
    // public: STUN only. The TURN relay goes to connected players over the WebSocket ({ t:'ice' })
    if (url.pathname === '/ice' && req.method === 'GET') return reply({ iceServers: STUN });
    // accounts and profiles live on the global island, whichever server the player is in
    const room = url.pathname.startsWith('/auth/') || url.pathname === '/profile' ? null : roomOf(url);
    const stub = env.ISLAND.get(env.ISLAND.idFromName(room ? `room:${room}` : 'island'));
    return stub.fetch(req);
  },
};

interface Att {
  id: string; name: string; dev: string; times: number[]; chat: number[]; joined: boolean; admin?: boolean; pose?: Pose;
  /** the private server's code (absent on the global island); peace: cannot shoot or be shot */
  room?: string; peace?: boolean;
  /** hash of the network address (never stored in clear) */
  ip: string; poseAt?: number; carAt?: number; glassAt?: number; boatAt?: number; heliAt?: number; supAt?: number; iceAt?: number; lapAt?: number; boardsAt?: number; rallyAt?: number; fallenAt?: number;
  /** the health last told to everybody (regeneration is told when its whole number changes) */
  hpSent?: number; npcShotAt?: number; boomAt?: number; runOverAt?: number; npcLogAt?: number;
  /** the game reads poses in binary (client/src/posewire.ts); older games only JSON */
  bin?: boolean;
  /** this game can be the NPC host (#338: npc:1 on hello); npcsAt: its last snapshot */
  npcCapable?: boolean; npcsAt?: number; joinedAt?: number; npcHidden?: boolean;
  /** the shoot-out: health, deaths, birth (client/src/combat.ts) */
  f: Fighter;
}
/** time of day for everybody: 'real' is the game's cycle of day and night (client/src/cycle.ts, from the clock), or a
 * fixed hour set by the admin */
interface TimeState { mode: 'real' | 'fixed'; hours?: number }
interface Pose { x: number; y: number; z: number; h: number; s: number; fly?: boolean; carry?: unknown; v?: boolean; c?: string; m?: number; a?: number; p?: number; car?: CarPose; ride?: RidePose;
  e?: number; q?: number; peace?: boolean; ts?: number; w?: string; heli?: boolean; sup?: ReturnType<typeof cleanSupPose> }
/** constant-time comparison with the admin token (no early exit that would leak how much of a guess is right) */
function isAdmin(given: unknown, token: string | undefined): boolean {
  if (!token || typeof given !== 'string' || !given) return false;
  const a = new TextEncoder().encode(given), b = new TextEncoder().encode(token);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i];
  return diff === 0;
}
/** a short, salted hash of the client address: enough to group and revert one source, not to recover it */
async function ipHash(req: Request, salt: string): Promise<string> {
  const ip = req.headers.get('CF-Connecting-IP') ?? 'local';
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${ip}`));
  return [...new Uint8Array(d).slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const fin = (v: unknown, lim: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim;
const KEYISH = /^[\w:.,\-]{1,80}$/;
/** the object a player carries, as other players draw it: only known fields, checked */
function cleanCarry(c: unknown): Pose['carry'] {
  if (!c || typeof c !== 'object') return null;
  const o = c as Record<string, unknown>;
  if (![o.x, o.y, o.z].every((v) => fin(v, 30000)) || !fin(o.yaw, 1000)) return null;
  const out: Record<string, unknown> = { x: o.x, y: o.y, z: o.z, yaw: o.yaw };
  if (typeof o.key === 'string' && KEYISH.test(o.key)) out.key = o.key;
  if (typeof o.asset === 'string' && /^[a-z0-9_]{1,40}$/.test(o.asset)) out.asset = o.asset;
  return out;
}
/** keep the timestamps of the last `ms` and tell whether one more fits under `max` (and record it if so) */
function take(list: Map<string, number[]>, key: string, ms: number, max: number, now: number): boolean {
  const t = (list.get(key) ?? []).filter((x) => now - x < ms);
  if (t.length >= max) { list.set(key, t); return false; }
  t.push(now); list.set(key, t);
  return true;
}
const bearer = (req: Request) => req.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/)?.[1];
/** the JSON body of a small request (null if it is not JSON or too long) */
async function body(req: Request): Promise<unknown> {
  const t = await req.text().catch(() => '');
  if (t.length > 8000) return null;
  try { return JSON.parse(t); } catch { return null; }
}
const isV3 = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e5);
const clip = (v: unknown, n: number) => (typeof v === 'string' ? v : '').replace(/[^\p{L}\p{N} _.,:;!?'"()@#&+\-]/gu, '').trim().slice(0, n);

export class Island extends DurableObject<Env> {
  private edits: Edits = emptyEdits();
  private time: TimeState = { mode: 'real' };
  /** cars left by the players, by id, oldest first */
  private cars = new Map<string, LeftCar>();
  /** cars already exploded here: the blast is told once per car, never replayed */
  private exploded = new Set<string>();
  private boats = new Map<string, LeftBoat>();
  /** signs / lamp posts / small trees knocked over (#342), by key, oldest first (kv 'fallen') */
  private fallen = new Map<string, FallenState>();
  private heli?: HeliShared;
  /** who the passengers of each car are (in memory only: a seat ends with the connection) */
  private seats = new SeatBook();
  /** who is on which SUP board at Guidi (supsave.ts, in memory: a slot ends with the connection) */
  private sups = new SupBook();
  /** who has reserved which companion for a mission (#313, in memory: a lease ends with the connection) */
  private missionNpcs = new MissionNpcBook();
  /** shared NPCs (#338): the host connection id and its last snapshot (in memory:
   * a hibernated object re-elects on the next hello and the host re-sends) */
  private npcHostId: string | null = null;
  private npcSnap: { host: string; list: unknown; at: number } | null = null;
  /** who hosts the zombie horde (client/src/zombies/coop.ts), in memory: a snapshot from the host re-claims it after a sleep */
  private hordeHost: string | null = null;
  private hordeRate = new Map<string, { at: number; n: number }>();
  /** group races (racenet.ts), kept in kv 'rallies': an idle object is put to sleep and loses its memory */
  private rallies = new RallyBook();
  private saveRallies() { this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO kv (k, v) VALUES ('rallies', ?)`, this.rallies.save()); }
  // per network address, in memory (reset when the object is evicted: these are rate limits, not records)
  private ipOps = new Map<string, number[]>();
  private ipRemoves = new Map<string, number[]>();
  private ipAdds = new Map<string, number[]>();
  private ipSignIns = new Map<string, number[]>();
  private profileSaves = new Map<string, number[]>();
  private ipBugs = new Map<string, number[]>();
  private ipMuse = new Map<string, number[]>();
  private ipIce = new Map<string, number[]>();
  /** the voice chat's TURN credentials, minted from the key and shared while they last (client/src/ice.ts) */
  private turn?: TurnMinter;
  private keys?: KeyLookup;
  /** the connection whose NPC telemetry is kept (npclog.ts), and when it last reported */
  private npcReporter?: { id: string; at: number };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS ops (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, name TEXT, op TEXT)`);
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)`);
      // Google accounts: the stable account id (g:<sub>) with the player's name and character, nothing else;
      // sessions by the hash of their token (a copy of the database cannot be used to sign in)
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS accounts (uid TEXT PRIMARY KEY, name TEXT, character TEXT, updated INTEGER)`);
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, uid TEXT, created INTEGER, seen INTEGER)`);
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS bug_reports (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, ip TEXT, report TEXT)`);
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS muse_inbox (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, ip TEXT, name TEXT, text TEXT, x REAL, z REAL, replied INTEGER DEFAULT 0)`);
      // each player's best time of each race (who: the device, or the connection for a game without one)
      // NPC route/activity telemetry (npclog.ts): one row per 2 s batch of the eleven companions, nothing about players
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS npc_samples (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, room TEXT, samples TEXT)`);
      ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS race_times (race TEXT, who TEXT, name TEXT, time REAL, ts INTEGER, PRIMARY KEY (race, who))`);
      const cols = [...ctx.storage.sql.exec<{ name: string }>(`PRAGMA table_info(ops)`)].map((c) => c.name);
      if (!cols.includes('ip')) ctx.storage.sql.exec(`ALTER TABLE ops ADD COLUMN ip TEXT`);
      for (const r of ctx.storage.sql.exec<{ v: string }>(`SELECT v FROM kv WHERE k = 'time'`)) this.time = JSON.parse(r.v);
      for (const r of ctx.storage.sql.exec<{ v: string }>(`SELECT v FROM kv WHERE k = 'cars'`)) {
        for (const c of JSON.parse(r.v) as unknown[]) { const k = cleanLeft(c); if (k) this.cars.set(k.id, k); }
      }
      const alive = new Set(ctx.getWebSockets().map((w) => (w.deserializeAttachment() as Att | null)?.id).filter((x): x is string => !!x));
      for (const r of ctx.storage.sql.exec<{ v: string }>(`SELECT v FROM kv WHERE k = 'rallies'`)) this.rallies.load(r.v, alive);
      for (const r of ctx.storage.sql.exec<{ v: string }>(`SELECT v FROM kv WHERE k = 'boats'`)) {
        for (const b of JSON.parse(r.v) as unknown[]) { const k = cleanBoat(b); if (k) this.boats.set(k.id, k); }
      }
      for (const r of ctx.storage.sql.exec<{ v: string }>(`SELECT v FROM kv WHERE k = 'heli'`)) { try { this.heli = cleanHeli(JSON.parse(r.v)); } catch { /* old */ } }
      for (const r of ctx.storage.sql.exec<{ v: string }>(`SELECT v FROM kv WHERE k = 'fallen'`)) {
        try { for (const f of JSON.parse(r.v) as unknown[]) { const k = cleanFallen(f); if (k) this.fallen.set(k.key, k); } } catch { /* old */ }
      }
      this.rebuild();
    });
  }

  private rebuild() {
    let e = emptyEdits();
    for (const r of this.ctx.storage.sql.exec<{ v: string }>(`SELECT v FROM kv WHERE k = 'base'`)) e = { ...e, ...JSON.parse(r.v) };
    for (const r of this.ctx.storage.sql.exec<{ op: string }>('SELECT op FROM ops ORDER BY id')) applyOp(e, JSON.parse(r.op));
    this.edits = e;
  }

  private broadcast(msg: unknown, except?: WebSocket) {
    const s = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) if (ws !== except) { try { ws.send(s); } catch { /* closed */ } }
  }
  /** keep the helicopter state (kv 'heli') and tell everybody else where it is */
  private saveHeli(except?: WebSocket) {
    if (!this.heli) return;
    this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO kv (k, v) VALUES ('heli', ?)`, JSON.stringify(this.heli));
    this.broadcast({ t: 'heli', ...this.heli }, except);
  }
  /** who reads poses in binary, remembered in memory (asked to the connection once after waking up) */
  private bins = new WeakMap<WebSocket, boolean>();
  private wantsBin(ws: WebSocket) {
    let b = this.bins.get(ws);
    if (b === undefined) { b = !!(ws.deserializeAttachment() as Att | null)?.bin; this.bins.set(ws, b); }
    return b;
  }
  /** where each player is (their last pose), kept in memory; read from the connection once after waking up */
  private where = new WeakMap<WebSocket, { x: number; z: number } | null>();
  private whereOf(ws: WebSocket) {
    let p = this.where.get(ws);
    if (p === undefined) { const a = ws.deserializeAttachment() as Att | null; p = a?.pose ? { x: a.pose.x, z: a.pose.z } : null; this.where.set(ws, p); }
    return p;
  }
  /** when each player was last sent each far player's pose (interest management) */
  private sentAt = new WeakMap<WebSocket, Map<string, number>>();
  /** how often (ms) a pose at x, z goes to the player of `ws`: 0 every time */
  private every(ws: WebSocket, x: number, z: number) {
    const at = this.whereOf(ws);
    if (!at) return 0;                              // not in the game yet: everything
    const d = Math.hypot(x - at.x, z - at.z);
    return d < NEAR ? 0 : d < MID ? MID_MS : FAR_MS;
  }
  /** a player's pose to everybody else: in binary to the games that read it, as JSON to the older ones; to the
   * far ones only now and then, unless it is a pose at rest or `all` */
  /** elect the NPC host (#338): the first joined, capable, open connection; tell
   * everybody when it changes. `except` is a connection on its way out. */
  private electNpcHost(except?: WebSocket) {
    const capable = this.ctx.getWebSockets().filter((w) => w !== except && w.readyState === WebSocket.OPEN)
      .map((w) => w.deserializeAttachment() as Att | null).filter((a): a is Att => !!a?.joined && !!a.npcCapable && !a.npcHidden)
      .sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0));
    // a sitting host keeps the job (getWebSockets order is not join order, and
    // re-electing on every join would reset everybody's companions each time)
    const host = capable.some((a) => a.id === this.npcHostId) ? this.npcHostId : capable[0]?.id ?? null;
    if (host === this.npcHostId) return;
    this.npcHostId = host;
    if (this.npcSnap && this.npcSnap.host !== host) this.npcSnap = null;
    this.broadcast({ t: 'npc-host', host }, except);
  }
  private broadcastPose(att: Att, except?: WebSocket, all = false) {
    const pose = att.pose!, now = Date.now();
    const rest = all || (pose.s < 0.05 && (!pose.car || Math.abs(pose.car.v) < 0.05));
    let json: string | undefined, bin: ArrayBuffer | undefined;
    for (const ws of this.ctx.getWebSockets()) if (ws !== except) {
      const every = rest ? 0 : this.every(ws, pose.x, pose.z);
      if (every) {
        let sent = this.sentAt.get(ws);
        if (!sent) this.sentAt.set(ws, sent = new Map());
        if (now - (sent.get(att.id) ?? 0) < every) continue;
        sent.set(att.id, now);
      }
      try {
        if (this.wantsBin(ws)) ws.send(bin ??= encodePose(pose as WirePose, att.id));
        else ws.send(json ??= JSON.stringify({ t: 'pose', id: att.id, ...pose }));
      } catch { /* closed */ }
    }
  }
  private online() { this.broadcast({ t: 'online', n: this.ctx.getWebSockets().filter((w) => w.readyState === WebSocket.OPEN).length }); }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
      const ip = await ipHash(req, this.env.IP_SALT ?? 'sanpietro');
      const same = this.ctx.getWebSockets().filter((w) => (w.deserializeAttachment() as Att | null)?.ip === ip).length;
      if (same >= IP_CONNS) return new Response('too many connections', { status: 429 });
      // an orphaned helicopter (airborne, pilot no longer connected — hibernated sockets still count
      // as connected) goes back to the helipad instead of hanging in the sky for everybody
      const joinedIds = new Set(this.ctx.getWebSockets()
        .map((w) => w.deserializeAttachment() as Att | null).filter((a) => a?.joined).map((a) => a!.id));
      const orphan = heliOrphaned(this.heli, joinedIds);
      if (orphan) { this.heli = orphan; this.saveHeli(); }
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      const id = crypto.randomUUID().slice(0, 8);
      const room = roomOf(url) ?? undefined;
      server.serializeAttachment({ id, name: 'ospite', dev: '', times: [], chat: [], joined: false, ip, room, f: newFighter(Date.now()) } satisfies Att);
      server.send(JSON.stringify({ t: 'welcome', id, room: room ?? null }));
      server.send(JSON.stringify({ t: 'state', edits: this.edits }));
      server.send(JSON.stringify({ t: 'time', ...this.time }));
      const list = this.ctx.getWebSockets().map((w) => w.deserializeAttachment() as Att).filter((a) => a.joined && a.id !== id && a.f)
        .map((a) => ({ id: a.id, name: a.name, ...a.pose, peace: !!a.peace, hp: regen(a.f, Date.now()), dead: a.f.deadAt > 0 }));
      server.send(JSON.stringify({ t: 'players', list }));
      server.send(JSON.stringify({ t: 'cars', list: [...this.cars.values()] }));
      server.send(JSON.stringify({ t: 'boats', list: [...this.boats.values()] }));
      server.send(JSON.stringify({ t: 'fallen-list', list: [...this.fallen.values()] }));
      if (this.heli) server.send(JSON.stringify({ t: 'heli', ...this.heli }));
      for (const shared of this.sups.occupied()) server.send(JSON.stringify({ t: 'sup', a: 'crew', shared }));
      for (const car of this.seats.occupied()) server.send(JSON.stringify({ t: 'seats', car, list: this.seats.list(car) }));
      server.send(JSON.stringify({ t: 'rally', op: 'list', list: this.rallies.list() }));
      this.online();
      return new Response(null, { status: 101, webSocket: client });
    }
    if (url.pathname === '/state') return Response.json(this.edits, { headers: cors });
    if (url.pathname === '/bug-report' && req.method === 'POST') {
      const ip = await ipHash(req, this.env.IP_SALT ?? 'sanpietro');
      if (!take(this.ipBugs, ip, 3600000, 10, Date.now())) return reply({ error: 'rate' }, 429);
      const raw = await req.text().catch(() => '');
      if (raw.length > 700_000) return reply({ error: 'too large' }, 413);
      let r: Record<string, unknown>;
      try { r = JSON.parse(raw) as Record<string, unknown>; } catch { return reply({ error: 'json' }, 400); }
      const clean = {
        text: clip(r.text, 1000), x: fin(r.x, 30000) ? r.x : null, z: fin(r.z, 30000) ? r.z : null,
        yaw: fin(r.yaw, 100) ? r.yaw : null, hours: fin(r.hours, 24) ? r.hours : null,
        name: clip(r.name, 40), ua: clip(r.ua, 200), screen: clip(r.screen, 20),
        shot: typeof r.shot === 'string' && r.shot.startsWith('data:image/jpeg;base64,') ? r.shot : '',
      };
      this.ctx.storage.sql.exec('INSERT INTO bug_reports (ts, ip, report) VALUES (?, ?, ?)', Date.now(), ip, JSON.stringify(clean));
      return reply({ ok: true });
    }
    if (url.pathname === '/muse-inbox' && req.method === 'POST') {
      const ip = await ipHash(req, this.env.IP_SALT ?? 'sanpietro');
      if (!take(this.ipMuse, ip, 3600000, 30, Date.now())) return reply({ error: 'rate' }, 429);
      const r = await body(req) as Record<string, unknown> | null;
      const text = clip(r?.text, CHAT_MAX + 40);
      if (!text) return reply({ error: 'text' }, 400);
      this.ctx.storage.sql.exec('INSERT INTO muse_inbox (ts, ip, name, text, x, z) VALUES (?, ?, ?, ?, ?, ?)',
        Date.now(), ip, clip(r?.name, 40), text, fin(r?.x, 30000) ? r.x : null, fin(r?.z, 30000) ? r.z : null);
      return reply({ ok: true });
    }
    if (url.pathname === '/muse-inbox/latest' && req.method === 'GET') {
      const row = [...this.ctx.storage.sql.exec<{ latest: number | null; unreplied: number }>(
        'SELECT MAX(id) AS latest, SUM(CASE WHEN replied = 0 THEN 1 ELSE 0 END) AS unreplied FROM muse_inbox')][0];
      return reply({ latest: row?.latest ?? 0, unreplied: row?.unreplied ?? 0, online: this.ctx.getWebSockets().filter((w) => w.readyState === WebSocket.OPEN).length });
    }
    if (url.pathname === '/auth/google' && req.method === 'POST') return this.signIn(req);
    if (url.pathname === '/auth/logout' && req.method === 'POST') {
      const s = await this.session(req);
      if (s) this.ctx.storage.sql.exec('DELETE FROM sessions WHERE hash = ?', s.hash);
      return reply({ ok: true });
    }
    if (url.pathname === '/profile' && (req.method === 'GET' || req.method === 'PUT')) {
      const s = await this.session(req);
      if (!s) return reply({ error: 'session' }, 401);
      if (req.method === 'GET') return reply({ profile: this.profileOf(s.uid) });
      const p = cleanProfile(await body(req));
      if (!p) return reply({ error: 'profile' }, 400);
      if (!take(this.profileSaves, s.uid, 3600000, PROFILE_SAVES, Date.now())) return reply({ error: 'rate' }, 429);
      this.ctx.storage.sql.exec('INSERT OR REPLACE INTO accounts (uid, name, character, updated) VALUES (?, ?, ?, ?)', s.uid, p.name, p.character, Date.now());
      return reply({ profile: p });
    }
    if (url.pathname.startsWith('/admin/')) {
      if (!isAdmin(bearer(req), this.env.ADMIN_TOKEN)) return new Response('forbidden', { status: 403, headers: cors });
      if (url.pathname === '/admin/bug-reports') {
        const limit = Math.min(Number(url.searchParams.get('limit') ?? 200), 1000);
        const rows = [...this.ctx.storage.sql.exec<{ id: number; ts: number; report: string }>(
          'SELECT id, ts, report FROM bug_reports ORDER BY id DESC LIMIT ?', limit)]
          .map((r) => ({ id: r.id, ts: r.ts, ...JSON.parse(r.report) }));
        return Response.json(rows, { headers: cors });
      }
      if (url.pathname === '/admin/muse-inbox') {
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 100) || 100, 1), 500);
        const since = Math.max(Number(url.searchParams.get('since') ?? 0) || 0, 0);
        const unreplied = url.searchParams.get('unreplied') === '1';
        const rows = [...this.ctx.storage.sql.exec(
          `SELECT id, ts, name, text, x, z, replied FROM muse_inbox WHERE id > ?${unreplied ? ' AND replied = 0' : ''} ORDER BY id ASC LIMIT ?`,
          since, limit)];
        return Response.json(rows, { headers: cors });
      }
      if ((url.pathname === '/admin/muse-reply' || url.pathname === '/admin/muse-command') && req.method === 'POST') {
        const r = await body(req) as Record<string, unknown> | null;
        const text = cleanChatText(r?.text);
        const npc = cleanNpcId(r?.npc);
        if (!text && typeof r?.cmd !== 'string' && typeof r?.place !== 'string') return reply({ error: 'text' }, 400);
        if (r && Number.isInteger(r.id)) this.ctx.storage.sql.exec('UPDATE muse_inbox SET replied = 1 WHERE id = ?', r.id);
        this.broadcast({ t: 'muse', npc, text, cmd: typeof r?.cmd === 'string' ? clip(r.cmd, 120) : undefined,
          place: typeof r?.place === 'string' ? clip(r.place, 40) : undefined });
        return reply({ ok: true, npc, online: this.ctx.getWebSockets().filter((w) => w.readyState === WebSocket.OPEN).length });
      }
      if (url.pathname === '/admin/npc-samples') {
        // the NPC telemetry as JSONL, one sample per line in the monitor script's shape:
        // t in seconds from the first batch exported, iso its wall time, batch its row id
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 5000) || 5000, 1), 20000);
        const since = Math.max(Number(url.searchParams.get('since') ?? 0) || 0, 0);
        const rows = [...this.ctx.storage.sql.exec<{ id: number; ts: number; room: string | null; samples: string }>(
          'SELECT id, ts, room, samples FROM npc_samples WHERE id > ? ORDER BY id ASC LIMIT ?', since, limit)];
        const t0 = rows[0]?.ts ?? 0;
        const lines: string[] = [];
        for (const r of rows)
          for (const sample of JSON.parse(r.samples) as Record<string, unknown>[])
            lines.push(JSON.stringify({ t: +((r.ts - t0) / 1000).toFixed(1), iso: new Date(r.ts).toISOString(),
              batch: r.id, room: r.room ?? undefined, ...sample }));
        return new Response(lines.length ? lines.join('\n') + '\n' : '',
          { headers: { ...cors, 'Content-Type': 'application/x-ndjson' } });
      }
      if (url.pathname === '/admin/log') {
        const limit = Math.min(Number(url.searchParams.get('limit') ?? 200), 5000);
        const rows = [...this.ctx.storage.sql.exec('SELECT id, ts, name, ip, op FROM ops ORDER BY id DESC LIMIT ?', limit)];
        return Response.json(rows, { headers: cors });
      }
      if (url.pathname === '/admin/revert' && req.method === 'POST') {
        const name = url.searchParams.get('name'), since = url.searchParams.get('since');
        const dev = url.searchParams.get('dev'), ip = url.searchParams.get('ip');
        if (name) this.ctx.storage.sql.exec('DELETE FROM ops WHERE name = ?', name);
        else if (dev) this.ctx.storage.sql.exec('DELETE FROM ops WHERE substr(name, -length(?) - 2) = ?', dev, `(${dev})`);
        else if (ip) this.ctx.storage.sql.exec('DELETE FROM ops WHERE ip = ?', ip);
        else if (since) this.ctx.storage.sql.exec('DELETE FROM ops WHERE id >= ?', Number(since));
        else return new Response('name, dev, ip or since required', { status: 400, headers: cors });
      this.rebuild();
        this.broadcast({ t: 'state', edits: this.edits });
        return Response.json({ ok: true, added: this.edits.added.length, moved: Object.keys(this.edits.moved).length, removed: this.edits.removed.length }, { headers: cors });
      }
      if (url.pathname === '/admin/compact' && req.method === 'POST') {
        // fold the operations older than N days into the base snapshot: the log stays short, but those operations
        // can no longer be reverted one by one
        const days = Number(url.searchParams.get('days'));
        if (!Number.isFinite(days) || days < 1) return new Response('days >= 1 required', { status: 400, headers: cors });
        const cut = Date.now() - days * 86400000;
        let base = emptyEdits();
        for (const r of this.ctx.storage.sql.exec<{ v: string }>(`SELECT v FROM kv WHERE k = 'base'`)) base = { ...base, ...JSON.parse(r.v) };
        let n = 0;
        for (const r of this.ctx.storage.sql.exec<{ op: string }>('SELECT op FROM ops WHERE ts < ? ORDER BY id', cut)) { applyOp(base, JSON.parse(r.op)); n++; }
        this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO kv (k, v) VALUES ('base', ?)`, JSON.stringify(base));
        this.ctx.storage.sql.exec('DELETE FROM ops WHERE ts < ?', cut);
      this.rebuild();
        return Response.json({ ok: true, folded: n }, { headers: cors });
      }
    }
    return new Response('San Pietro 1:1 server', { headers: cors });
  }

  /** POST /auth/google: a Google ID token in, a session for this device and the account's profile out */
  private async signIn(req: Request): Promise<Response> {
    const ids = (this.env.GOOGLE_CLIENT_ID ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!ids.length) return reply({ error: 'not configured' }, 501);
    const now = Date.now();
    if (!take(this.ipSignIns, await ipHash(req, this.env.IP_SALT ?? 'sanpietro'), 3600000, SIGN_INS, now)) return reply({ error: 'rate' }, 429);
    this.keys ??= googleKeys(this.env.GOOGLE_CERTS_URL || GOOGLE_CERTS);
    const r = await verifyIdToken((await body(req) as { credential?: unknown } | null)?.credential, ids, this.keys);
    if (!r.ok) return reply({ error: r.why }, 401);
    const uid = `g:${r.claims.sub}`;
    const sql = this.ctx.storage.sql;
    sql.exec('DELETE FROM sessions WHERE seen < ?', now - SESSION_DAYS * 86400000);
    sql.exec('DELETE FROM sessions WHERE uid = ? AND hash NOT IN (SELECT hash FROM sessions WHERE uid = ? ORDER BY seen DESC LIMIT ?)', uid, uid, SESSIONS - 1);
    const { token, hash } = await newSession();
    sql.exec('INSERT INTO sessions (hash, uid, created, seen) VALUES (?, ?, ?, ?)', hash, uid, now, now);
    return reply({ token, profile: this.profileOf(uid) });
  }
  /** the account of the request's session (header Authorization: Bearer <token>), marked as just used */
  private async session(req: Request): Promise<{ uid: string; hash: string } | undefined> {
    const token = bearer(req);
    if (!token || !/^[0-9a-f]{64}$/.test(token)) return undefined;
    const hash = await sessionHash(token), now = Date.now();
    const row = [...this.ctx.storage.sql.exec<{ uid: string; seen: number }>('SELECT uid, seen FROM sessions WHERE hash = ?', hash)][0];
    if (!row || row.seen < now - SESSION_DAYS * 86400000) return undefined;
    if (now - row.seen > 3600000) this.ctx.storage.sql.exec('UPDATE sessions SET seen = ? WHERE hash = ?', now, hash);
    return { uid: row.uid, hash };
  }
  private profileOf(uid: string): Profile | null {
    const row = [...this.ctx.storage.sql.exec<{ name: string; character: string }>('SELECT name, character FROM accounts WHERE uid = ?', uid)][0];
    return row ? { name: row.name, character: row.character } : null;
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if ((typeof data === 'string' ? data.length : data.byteLength) > MAX_MSG) return;
    let msg: { t?: string; name?: string; op?: Op };
    const pose = typeof data !== 'string' && new Uint8Array(data)[0] === POSE ? decodePose(data, false) : undefined;
    if (pose) msg = { t: 'pose', ...pose };
    else try { msg = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data)); } catch { return; }
    const att = ws.deserializeAttachment() as Att;
    att.f ??= newFighter(Date.now());               // a connection from before the shoot-out
    if (msg.t === 'hello') {
      const m = msg as { name?: string; dev?: string; admin?: string; peace?: boolean; bin?: number; npc?: number };
      att.peace = !!m.peace;
      att.bin = m.bin === 1;
      this.bins.set(ws, att.bin);
      if (isAdmin(m.admin, this.env.ADMIN_TOKEN)) { att.admin = true; ws.send(JSON.stringify({ t: 'admin', ok: true })); }
      const first = !att.joined;
      att.name = clip(m.name, 20) || 'ospite';
      att.dev = clip(m.dev, 20);
      att.joined = true;
      if (!att.joinedAt) att.joinedAt = Date.now();
      ws.serializeAttachment(att);
      if (first) { att.f = newFighter(Date.now()); ws.serializeAttachment(att); this.broadcast({ t: 'join', id: att.id, name: att.name, peace: !!att.peace, hp: att.f.hp }, ws); }
      ws.send(JSON.stringify({ t: 'mission-npc', act: 'list', room: att.room ?? null,
        list: this.missionNpcs.list(att.room ?? null) }));
      if (m.npc === 1) { att.npcCapable = true; att.npcHidden = false; }
      ws.serializeAttachment(att);
      this.electNpcHost();
      ws.send(JSON.stringify({ t: 'npc-host', host: this.npcHostId }));
      ws.send(JSON.stringify({ t: 'horde', k: 'host', host: this.hordeHost, name: this.hordeHost ? this.nameOf(this.hordeHost) : undefined }));
      if (this.npcSnap && Date.now() - this.npcSnap.at < 10_000)
        ws.send(JSON.stringify({ t: 'npcs', host: this.npcSnap.host, list: this.npcSnap.list }));
      return;
    }
    if (msg.t === 'pose') {
      const p = msg as unknown as Pose;
      if (!fin(p.x, 30000) || !fin(p.y, 2000) || !fin(p.z, 30000) || !fin(p.h, 1000) || !fin(p.s, 1000)) return;
      const now = Date.now();
      if (att.poseAt && now - att.poseAt < POSE_MS) return;   // too fast: the next one will do
      att.poseAt = now;
      att.pose = { x: p.x, y: p.y, z: p.z, h: p.h, s: p.s, fly: !!p.fly, carry: cleanCarry(p.carry), v: !!p.v,
        c: clip(p.c, 24) || undefined, m: Number.isInteger(p.m) && p.m! >= 0 && p.m! <= 3 ? p.m : undefined,
        a: p.a === 1 ? 1 : undefined, p: typeof p.p === 'number' && Number.isFinite(p.p) ? Math.max(-1.6, Math.min(1.6, p.p)) : undefined,
        car: cleanCar(p.car), heli: !!p.heli, sup: cleanSupPose(p.sup), peace: !!att.peace, w: cleanWeapon(p.w) === 'smg' ? 'smg' : undefined,
        ts: typeof p.ts === 'number' && Number.isFinite(p.ts) && p.ts >= 0 && p.ts < 2 ** 31 ? Math.round(p.ts) : undefined };
      // an emote (anims.ts) only on foot, still, not carrying, not aiming, alive: anything else drops it
      const emoteOk = Number.isInteger(p.e) && p.e! >= 1 && p.e! <= 5 && !att.pose.car && !p.fly && (p.m === undefined || p.m === 0)
        && !att.pose.carry && p.a !== 1 && p.s <= 1.2 && !att.f.deadAt;
      if (emoteOk) { att.pose.e = p.e; att.pose.q = Number.isInteger(p.q) && p.q! >= 0 && p.q! <= 1_000_000 ? p.q : 0; }
      // a passenger's seat is the server's to say (car/seats.ts); driving a car oneself gives the seat up
      if (att.pose.car) this.freeSeat(ws, att);
      const held = this.seats.seatOf(att.id);
      if (held) { att.pose.ride = { id: held.car, seat: held.seat }; delete att.pose.e; delete att.pose.q; }
      // on a SUP board only as the server's book says (supsave.ts)
      const supHeld = this.sups.slotOf(att.id);
      if (!supHeld || att.pose.sup?.b !== supHeld.board || att.pose.sup?.slot !== supHeld.slot) delete att.pose.sup;
      else this.sups.setPose(att.id, att.pose.sup.pose);
      att.f.pose = { x: p.x, y: p.y, z: p.z };
      this.where.set(ws, { x: p.x, z: p.z });
      // health comes back on its own a while after the last hit (combat.ts regen): applied here, on the
      // poses that arrive anyway, and told to everybody when the whole number changes
      const hpNow = Math.round(regen(att.f, now));
      const hpChanged = att.joined && hpNow !== (att.hpSent ?? hpNow);
      if (hpChanged) att.hpSent = hpNow;
      ws.serializeAttachment(att);
      if (att.joined) this.broadcastPose(att, ws);
      if (hpChanged) this.broadcast({ t: 'hp', id: att.id, hp: att.f.hp, by: '' });
      return;
    }
    if (msg.t === 'peace') {                        // peaceful: cannot shoot or be shot (checked on every shot)
      att.peace = !!(msg as { on?: boolean }).on;
      if (att.pose) att.pose.peace = att.peace;
      ws.serializeAttachment(att);
      if (att.joined && att.pose) this.broadcastPose(att, ws, true);
      return;
    }
    if (msg.t === 'time') {                         // the admin sets the time of day; in a private server, anybody
      if (!att.admin && !att.room) return;
      const m = msg as { mode?: string; hours?: number };
      this.time = m.mode === 'fixed' && typeof m.hours === 'number' && m.hours >= 0 && m.hours < 24 ? { mode: 'fixed', hours: m.hours } : { mode: 'real' };
      this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO kv (k, v) VALUES ('time', ?)`, JSON.stringify(this.time));
      this.broadcast({ t: 'time', ...this.time });
      return;
    }
    if (msg.t === 'horde') {                        // the zombie co-op (coop.ts): host arbitration and relay
      if (!att.joined) return;
      const m = msg as { k?: unknown; to?: unknown };
      const k = typeof m.k === 'string' ? m.k : '';
      const now = Date.now();
      const r = this.hordeRate.get(att.id);
      if (!r || now - r.at >= 1000) this.hordeRate.set(att.id, { at: now, n: 1 });
      else if (++r.n > HORDE_RATE) return;
      if (k === 'host') {
        const cur = this.hordeHost && this.hordeHost !== att.id && this.socketOf(this.hordeHost) ? this.hordeHost : null;
        if (cur) { ws.send(JSON.stringify({ t: 'horde', k: 'host', host: cur, name: this.nameOf(cur) })); return; }
        this.hordeHost = att.id;
        this.broadcast({ t: 'horde', k: 'host', host: att.id, name: att.name });
        return;
      }
      if (k === 'end') {
        if (att.id !== this.hordeHost) return;
        this.hordeHost = null;
        this.broadcast({ t: 'horde', k: 'host', host: null });
        return;
      }
      const hostKind = HORDE_HOST_KINDS.has(k), guestKind = HORDE_GUEST_KINDS.has(k);
      if (!hostKind && !guestKind) return;
      if (hostKind && !this.hordeHost && k === 'snap') { this.hordeHost = att.id; this.broadcast({ t: 'horde', k: 'host', host: att.id, name: att.name }); }
      if (hostKind !== (att.id === this.hordeHost)) return;
      const out = JSON.stringify({ ...(msg as object), t: 'horde', from: att.id, to: undefined });
      if (out.length > 12_000) return;
      const to = guestKind ? this.hordeHost : typeof m.to === 'string' ? m.to : null;
      if (to) { const w = this.socketOf(to); if (w && w !== ws) { try { w.send(out); } catch { /* gone */ } } return; }
      for (const w of this.ctx.getWebSockets()) if (w !== ws) { try { w.send(out); } catch { /* gone */ } }
      return;
    }
    if (msg.t === 'rtc') {                          // voice chat signalling (WebRTC offer / answer / ICE), relayed to one player
      const m = msg as { to?: string; data?: unknown };
      if (!att.joined || typeof m.to !== 'string' || JSON.stringify(m.data ?? null).length > 20000) return;
      for (const w of this.ctx.getWebSockets()) {
        if ((w.deserializeAttachment() as Att).id === m.to) { try { w.send(JSON.stringify({ t: 'rtc', from: att.id, data: m.data })); } catch { /* gone */ } break; }
      }
      return;
    }
    if (msg.t === 'shot') {                         // a shot: relayed to the others; a hit costs the target health
      const m = msg as { o?: unknown; e?: unknown; hit?: unknown; part?: unknown; w?: unknown; npc?: unknown; nd?: unknown };
      const now = Date.now();
      const weapon = cleanWeapon(m.w);
      if (!att.joined || att.peace || !isV3(m.o) || !isV3(m.e) || !canShoot(att.f, now, weapon)) return;
      ws.serializeAttachment(att);
      const target = typeof m.hit === 'string' ? this.socketOf(m.hit) : undefined;
      const npcHit = typeof m.npc === 'string' && NPC_IDS.includes(m.npc) && fin(m.nd, 200) && (m.nd as number) > 0
        ? { npc: m.npc, nd: Math.round(m.nd as number) } : {};
      this.broadcast({ t: 'shot', id: att.id, o: m.o, e: m.e, hit: !!target, w: weapon, ...npcHit }, ws);
      if (!target) return;
      const ta = target.deserializeAttachment() as Att;
      if (!ta.f || ta.peace) return;               // peaceful players cannot be shot
      const r = applyHit(att.f, ta.f, m.part, now, weapon);
      if ('refused' in r) return;
      ws.serializeAttachment(att);
      target.serializeAttachment(ta);
      ta.hpSent = Math.round(ta.f.hp); target.serializeAttachment(ta);
      this.broadcast({ t: 'hp', id: ta.id, hp: ta.f.hp, by: att.id, part: m.part });
      if (r.killed) { this.freeSeat(target, ta); this.broadcast({ t: 'kill', id: ta.id, by: att.id, part: m.part }); }
      return;
    }
    if (msg.t === 'npc-shot') {                    // a companion shoots the sender: the commander who told
      // her "uccidimi", or the shooter she retaliates on with her mitra (client/src/aggro.ts).
      // Only ever at the sender themselves, so nobody can use her against others this way.
      // The damage is one burst tick (the pistol's body damage, twice a second at most,
      // whatever the weapon): the mitra's rounds are the client's to show and hear.
      const m = msg as { o?: unknown; e?: unknown; part?: unknown; npc?: unknown; w?: unknown };
      const npcId = cleanNpcId(m.npc);
      const now = Date.now();
      if (!att.joined || att.peace || !isV3(m.o) || !isV3(m.e) || now - (att.npcShotAt ?? 0) < 500) return;
      att.npcShotAt = now;
      const shooter = newFighter(now);
      shooter.pose = { x: m.o[0], y: m.o[1], z: m.o[2] } as Fighter['pose'];
      const r = applyHit(shooter, att.f, m.part ?? 'body', now, 'pistol');
      if ('refused' in r) { ws.serializeAttachment(att); return; }
      att.hpSent = Math.round(att.f.hp); ws.serializeAttachment(att);
      this.broadcast({ t: 'shot', id: npcId, o: m.o, e: m.e, hit: true, w: cleanWeapon(m.w) }, ws);
      this.broadcast({ t: 'hp', id: att.id, hp: att.f.hp, by: npcId, part: m.part ?? 'body' });
      if (r.killed) { this.freeSeat(ws, att); this.broadcast({ t: 'kill', id: att.id, by: npcId, part: m.part ?? 'body' }); }
      return;
    }
    if (msg.t === 'npc-resign') {                    // the host's tab went to background: hand over at once (#338)
      att.npcHidden = true; ws.serializeAttachment(att);
      if (att.id === this.npcHostId) this.electNpcHost();
      return;
    }
    if (msg.t === 'npc-cap') {                       // a visible capable guest's heartbeat: a silent host is replaced
      if (!att.joined || !att.npcCapable) return;
      att.npcHidden = false; ws.serializeAttachment(att);
      const hostWs = this.npcHostId && this.npcHostId !== att.id ? this.socketOf(this.npcHostId) : undefined;
      const hostAtt = hostWs?.deserializeAttachment() as Att | undefined;
      if (this.npcHostId && (!hostAtt || Date.now() - (hostAtt.npcsAt ?? hostAtt.joinedAt ?? 0) > 6000)) {
        if (hostWs && hostAtt) { hostAtt.npcHidden = true; hostWs.serializeAttachment(hostAtt); }
        this.electNpcHost();
      } else if (!this.npcHostId) this.electNpcHost();
      return;
    }
    if (msg.t === 'npcs') {                         // the NPC host's companion snapshot (#338): validated, relayed
      const now = Date.now();
      if (!att.joined || att.id !== this.npcHostId || now - (att.npcsAt ?? 0) < NPCS_MS) return;
      const list = (msg as { list?: unknown }).list;
      if (!decodeNpcs(list)?.every(Boolean)) return;
      att.npcsAt = now; ws.serializeAttachment(att);
      this.npcSnap = { host: att.id, list, at: now };
      this.broadcast({ t: 'npcs', host: att.id, list }, ws);
      return;
    }
    if (msg.t === 'npc-say') {                      // a companion line only the host generates (a command reply)
      const m = msg as { npc?: unknown; text?: unknown };
      if (!att.joined || att.id !== this.npcHostId) return;
      const text = cleanChatText(m.text);
      if (text) this.broadcast({ t: 'npc-say', npc: cleanNpcId(m.npc), text }, ws);
      return;
    }
    if (msg.t === 'npc-log') {                    // NPC route/activity telemetry (npclog.ts): the eleven
      // companions only, cleaned field by field; one reporter per island (see the header)
      const now = Date.now();
      if (!att.joined || now - (att.npcLogAt ?? 0) < NPC_LOG_MS) return;
      att.npcLogAt = now; ws.serializeAttachment(att);
      if (this.npcReporter && this.npcReporter.id !== att.id && now - this.npcReporter.at < NPC_LOG_LEASE_MS) return;
      const samples = cleanNpcSamples((msg as { samples?: unknown }).samples);
      if (!samples) return;
      this.npcReporter = { id: att.id, at: now };
      const sql = this.ctx.storage.sql;
      sql.exec('INSERT INTO npc_samples (ts, room, samples) VALUES (?, ?, ?)', now, att.room ?? null, JSON.stringify(samples));
      // retention: prune in chunks now and then, not on every batch
      if (Math.random() < 0.01)
        sql.exec('DELETE FROM npc_samples WHERE id <= (SELECT MAX(id) FROM npc_samples) - ?', NPC_LOG_KEEP);
      return;
    }
    if (msg.t === 'respawn') {                      // dead long enough: born again where nobody is waiting
      const now = Date.now();
      if (!canRespawn(att.f, now)) return;
      const others = this.ctx.getWebSockets().filter((w) => w !== ws).map((w) => (w.deserializeAttachment() as Att | null)?.f)
        .filter((f): f is Fighter => !!f?.pose && !f.deadAt).map((f) => f.pose!);
      const i = pickSpawn(others);
      respawn(att.f, now); att.hpSent = Math.round(att.f.hp);
      ws.serializeAttachment(att);
      this.broadcast({ t: 'spawn', id: att.id, i });
      return;
    }
    if (msg.t === 'mission-npc') {                  // reserve a companion for a mission (#313, missionnpc.ts)
      const m = cleanMissionNpc(msg);
      if (!att.joined || !m) return;
      const room = att.room ?? null;
      if (m.act === 'reserve') {
        const ok = this.missionNpcs.reserve(room, m.npc, att.id, m.mission);
        const out = { t: 'mission-npc', npc: m.npc, act: ok ? 'granted' : 'denied', mission: m.mission, owner: att.id, room };
        if (ok) this.broadcast(out); else ws.send(JSON.stringify(out));
      } else if (this.missionNpcs.release(room, m.npc, att.id)) {
        this.broadcast({ t: 'mission-npc', npc: m.npc, act: 'released', mission: m.mission, owner: att.id, room });
      }
      return;
    }
    if (msg.t === 'seat') {                         // a passenger seat in a car (or on a two-wheeler) somebody drives (car/seats.ts)
      const car = (msg as { car?: unknown }).car;
      if (car === null) { this.freeSeat(ws, att); ws.send(JSON.stringify({ t: 'seat', ok: true, car: '' })); return; }
      if (!att.joined || typeof car !== 'string' || !/^[0-9a-z_]{1,16}$/.test(car)) return;
      const driver = this.ctx.getWebSockets().map((w) => w.deserializeAttachment() as Att | null)
        .find((a) => a && a.id !== att.id && a.pose?.car?.id === car);
      const dc = driver?.pose?.car;
      const why = boardRefusal({
        driverStep: dc?.st, speed: dc?.v ?? 0, kind: dc?.k ?? '',
        dist: att.pose && dc ? Math.hypot(att.pose.x - dc.x, att.pose.z - dc.z) : Infinity,
        passengers: this.seats.passengers(car), seated: !!this.seats.seatOf(att.id),
        driving: !!att.pose?.car, dead: att.f.deadAt > 0,
      });
      const seat = why ? undefined : this.seats.take(att.id, car, dc!.k);
      if (seat === undefined) { ws.send(JSON.stringify({ t: 'seat', ok: false, car, why: why ?? 'full' })); return; }
      if (att.pose) att.pose.ride = { id: car, seat };
      ws.serializeAttachment(att);
      ws.send(JSON.stringify({ t: 'seat', ok: true, car, seat }));
      this.broadcast({ t: 'seats', car, list: this.seats.list(car) });
      return;
    }
    if (msg.t === 'car') {                          // a car left somewhere (or only shot at: s): kept for everybody
      const now = Date.now();
      const c = cleanLeft(msg);
      if (!att.joined || !c) return;
      if (c.s) { if (att.glassAt && now - att.glassAt < GLASS_MS) return; att.glassAt = now; }
      else { if (att.carAt && now - att.carAt < CAR_MS) return; att.carAt = now; }
      ws.serializeAttachment(att);
      this.leaveCar(c, ws);
      return;
    }
    if (msg.t === 'boom') {                         // a car exploded there (car/damage.ts): the blast, once per car
      const m = msg as { id?: unknown; x?: unknown; y?: unknown; z?: unknown };
      const now = Date.now();
      if (!att.joined || typeof m.id !== 'string' || !/^[0-9a-z_]{1,16}$/.test(m.id)
        || ![m.x, m.y, m.z].every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 30000)) return;
      if (this.exploded.has(m.id) || cleanDamage(this.cars.get(m.id)?.dm)?.stage === 2) return;   // already went up
      if (att.boomAt && now - att.boomAt < 1000) return;
      att.boomAt = now; ws.serializeAttachment(att);
      this.exploded.add(m.id);
      const at = { x: m.x as number, y: m.y as number, z: m.z as number };
      this.broadcast({ t: 'boom', id: m.id, ...at }, ws);
      for (const w of this.ctx.getWebSockets()) {
        const a = w.deserializeAttachment() as Att | null;
        if (!a?.joined || !a.f || a.f.deadAt || !a.pose) continue;
        const inside = a.pose.car?.id === m.id || this.seats.seatOf(a.id)?.car === m.id;
        // peaceful protected, as from bullets — but a peaceful passenger is still put
        // out of the wreck: the seat is freed, nobody stays seated in it (#317)
        if (a.peace) { if (inside) this.freeSeat(w, a); continue; }
        const dmg = blastDamage(Math.hypot(a.pose.x - at.x, a.pose.z - at.z), inside, false);
        if (!dmg) continue;
        regen(a.f, now);
        a.f.hp = Math.max(0, a.f.hp - dmg);
        a.f.hurtAt = now; a.f.regenAt = now;
        a.hpSent = Math.round(a.f.hp);
        const killed = a.f.hp <= 0;
        if (killed) { a.f.deadAt = now; a.f.deaths++; }
        w.serializeAttachment(a);
        this.broadcast({ t: 'hp', id: a.id, hp: a.f.hp, by: 'boom', part: 'body' });
        if (killed) { this.freeSeat(w, a); this.broadcast({ t: 'kill', id: a.id, by: 'boom', part: 'body' }); }
      }
      return;
    }
    if (msg.t === 'runover') {                     // a car hit a person (runover.ts): thrown, hurt by the speed
      const r = cleanRunOver(msg);
      const now = Date.now();
      if (!att.joined || !r || !att.pose?.car || (att.runOverAt && now - att.runOverAt < 600)) return;
      att.runOverAt = now; ws.serializeAttachment(att);
      const speed = Math.hypot(r.vx, r.vz);
      if (r.hit.startsWith('npc:')) {              // a companion: no server health, relayed so she falls for everybody
        if (!NPC_IDS.includes(r.hit.slice(4))) return;
        this.broadcast({ t: 'runover', id: r.hit, by: att.id, vx: r.vx, vz: r.vz }, ws);
        return;
      }
      const target = this.socketOf(r.hit);
      if (!target || target === ws) return;
      const ta = target.deserializeAttachment() as Att;
      // peaceful protected, as from bullets; in a car, on a seat or flying, a car does not run you over
      if (!ta.f || ta.peace || ta.pose?.car || ta.pose?.ride || ta.pose?.fly) return;
      const res = applyRunOver(att.f, ta.f, speed, now);
      if ('refused' in res) return;
      ws.serializeAttachment(att);
      ta.hpSent = Math.round(ta.f.hp); target.serializeAttachment(ta);
      this.broadcast({ t: 'runover', id: ta.id, by: att.id, vx: r.vx, vz: r.vz });
      this.broadcast({ t: 'hp', id: ta.id, hp: ta.f.hp, by: att.id, part: 'car' });
      if (res.killed) { this.freeSeat(target, ta); this.broadcast({ t: 'kill', id: ta.id, by: att.id, part: 'car' }); }
      return;
    }
    if (msg.t === 'ice') {                          // the voice chat's ICE servers, the TURN relay only for players here
      const now = Date.now();
      const ok = att.joined && !(att.iceAt && now - att.iceAt < ICE_MS) && take(this.ipIce, att.ip, 3600_000, ICE_IP_HOUR, now);
      if (ok) { att.iceAt = now; ws.serializeAttachment(att); }
      this.turn ??= new TurnMinter(this.env.TURN_KEY_ID, this.env.TURN_API_TOKEN, undefined, undefined, this.env.TURN_API_URL);
      ws.send(JSON.stringify({ t: 'ice', iceServers: ok ? await this.turn.servers() : STUN }));
      return;
    }
    if (msg.t === 'boat') {                         // a boat moved and left somewhere: kept there for everybody
      const now = Date.now();
      const b = cleanBoat(msg);
      if (!att.joined || !b || (att.boatAt && now - att.boatAt < BOAT_MS)) return;
      att.boatAt = now; ws.serializeAttachment(att);
      this.boats.delete(b.id);
      this.boats.set(b.id, b);
      while (this.boats.size > MAX_BOATS) this.boats.delete(this.boats.keys().next().value!);
      this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO kv (k, v) VALUES ('boats', ?)`, JSON.stringify([...this.boats.values()]));
      this.broadcast({ t: 'boat', ...b }, ws);
      return;
    }
    if (msg.t === 'heli') { // shared helicopter: live state + where it stays parked (kv 'heli')
      const now = Date.now(); const h = cleanHeli(msg);
      if (!att.joined || !h || (att.heliAt && now - att.heliAt < 80)) return;
      att.heliAt = now; ws.serializeAttachment(att);
      this.heli = { ...h, pilot: h.pilot ? att.id : null };
      this.saveHeli(ws);
      return;
    }
    if (msg.t === 'fallen') { // a sign / black lamp post / small tree knocked over (#342): down for everybody
      const now = Date.now();
      const f = cleanFallen(msg);
      if (!att.joined || !f || (att.fallenAt && now - att.fallenAt < 250)) return;
      att.fallenAt = now; ws.serializeAttachment(att);
      const state = { ...f, at: now };   // the server's clock, for the restore
      this.fallen.delete(state.key);
      this.fallen.set(state.key, state);
      while (this.fallen.size > FALLEN_MAX) {
        const oldest = this.fallen.keys().next().value!;
        this.fallen.delete(oldest);
        this.broadcast({ t: 'restored', key: oldest });
      }
      this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO kv (k, v) VALUES ('fallen', ?)`, JSON.stringify([...this.fallen.values()]));
      this.broadcast({ t: 'fallen', ...state }, ws);
      return;
    }
    if (msg.t === 'restored') { // put back up, once it has lain there long enough (#342)
      const key = (msg as Record<string, unknown>).key;
      if (!att.joined || typeof key !== 'string') return;
      const f = this.fallen.get(key);
      if (!f || Date.now() - f.at < RESTORE_MS) return;
      this.fallen.delete(key);
      this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO kv (k, v) VALUES ('fallen', ?)`, JSON.stringify([...this.fallen.values()]));
      this.broadcast({ t: 'restored', key }, ws);
      return;
    }
    if (msg.t === 'sup') { // SUP boards at Guidi: two slots a board, strokes/steering relayed (supsave.ts)
      if (!att.joined) return;
      const m = msg as Record<string, unknown>;
      const board = cleanBoard(m.board);
      if (board === undefined) return;
      if (m.a === 'join') {
        const slot = this.sups.join(att.id, board);
        ws.send(JSON.stringify({ t: 'sup', a: 'joined', ok: slot !== undefined, board, slot, shared: this.sups.shared(board) }));
        const shared = this.sups.shared(board);
        if (shared) this.broadcast({ t: 'sup', a: 'crew', shared }, ws);
        return;
      }
      if (m.a === 'leave') {
        const left = this.sups.leave(att.id);
        if (left !== undefined) {
          const shared = this.sups.shared(left);
          this.broadcast({ t: 'sup', a: 'crew', shared: shared ?? { board: left, x: 0, z: 0, yaw: 0, speed: 0, slots: [null, null], poses: [0, 0] } }, ws);
        }
        return;
      }
      const held = this.sups.slotOf(att.id);
      if (!held || held.board !== board) return;
      if (m.a === 'pose') {
        this.sups.setPose(att.id, cleanSupPoseKind(m.pose));
        const shared = this.sups.shared(board);
        if (shared) this.broadcast({ t: 'sup', a: 'crew', shared }, ws);
        return;
      }
      if (m.a === 'state') {
        const now = Date.now();
        if (att.supAt && now - att.supAt < 80) return;
        const st = cleanSupState(m);
        if (!st || !this.sups.setState(att.id, st)) return;
        att.supAt = now; ws.serializeAttachment(att);
        const shared = this.sups.shared(board);
        if (shared) this.broadcast({ t: 'sup', a: 'state', shared }, ws);
        return;
      }
      if (m.a === 'stroke') {
        if (this.sups.poseOf(att.id) === 2) return;   // lying down: no paddling
        this.broadcast({ t: 'sup', a: 'stroke', board, slot: held.slot }, ws);
        return;
      }
      if (m.a === 'turn' && typeof m.turn === 'number' && Number.isFinite(m.turn)) {
        this.broadcast({ t: 'sup', a: 'turn', board, slot: held.slot, turn: Math.max(-1, Math.min(1, m.turn)) }, ws);
        return;
      }
      return;
    }
    if (msg.t === 'lap' || msg.t === 'boards') { this.lap(ws, att, msg); return; }
    if (msg.t === 'rally') { this.rally(ws, att, msg as Record<string, unknown>); return; }
    if (msg.t === 'reload') {
      if (att.joined && !att.f.deadAt) this.broadcast({ t: 'reload', id: att.id, w: cleanWeapon((msg as { w?: unknown }).w) }, ws);
      return;
    }
    if (msg.t === 'chat') {
      const text = cleanChatText((msg as { text?: string }).text);
      const now = Date.now();
      att.chat = att.chat.filter((t) => now - t < 10000);
      if (!text || !att.joined) return;
      if (att.chat.length >= 5) { ws.send(JSON.stringify({ t: 'error', msg: 'Troppi messaggi: aspetta qualche secondo' })); return; }
      att.chat.push(now); ws.serializeAttachment(att);
      this.broadcast({ t: 'chat', id: att.id, name: att.name, text });
      return;
    }
    if (msg.t !== 'op') return;
    const bad = invalid(msg.op);
    if (bad) { ws.send(JSON.stringify({ t: 'error', msg: bad })); return; }
    const now = Date.now();
    att.times = att.times.filter((t) => now - t < 60000);
    if (att.times.length >= RATE) { ws.send(JSON.stringify({ t: 'error', msg: 'Troppe modifiche: aspetta un minuto' })); ws.send(JSON.stringify({ t: 'state', edits: this.edits })); return; }
    if (msg.op!.k === 'add' && this.edits.added.length >= MAX_ADDED) { ws.send(JSON.stringify({ t: 'error', msg: 'Troppi oggetti sulla mappa' })); return; }
    if (msg.op!.k === 'paint' && (this.edits.paint?.length ?? 0) >= MAX_STROKES) { ws.send(JSON.stringify({ t: 'error', msg: 'Troppo terreno dipinto sulla mappa' })); ws.send(JSON.stringify({ t: 'state', edits: this.edits })); return; }
    const refuse = (text: string) => { ws.send(JSON.stringify({ t: 'error', msg: text })); ws.send(JSON.stringify({ t: 'state', edits: this.edits })); };
    if (!att.admin) {
      const ip = att.ip ?? att.id;
      if (!take(this.ipOps, ip, 60000, IP_RATE, now)) { refuse('Troppe modifiche da questa rete: aspetta un minuto'); return; }
      const op = msg.op!;
      if (op.k === 'remove' && !op.key.startsWith('new:') && !take(this.ipRemoves, ip, 3600000, IP_REMOVES, now)) {
        refuse('Hai eliminato molti oggetti dell’isola: riprova più tardi'); return;
      }
      if (op.k === 'add' && !take(this.ipAdds, ip, 3600000, IP_ADDS, now)) { refuse('Hai aggiunto molti oggetti: riprova più tardi'); return; }
    }
    att.times.push(now);
    ws.serializeAttachment(att);
    this.ctx.storage.sql.exec('INSERT INTO ops (ts, name, ip, op) VALUES (?, ?, ?, ?)', now, `${att.name} (${att.dev || att.id})`, att.ip ?? null,
      JSON.stringify(msg.op));
    applyOp(this.edits, msg.op!);
    this.broadcast({ t: 'op', op: msg.op, by: att.name, id: att.id }, ws);
  }

  private nameOf(id: string): string | undefined {
    return (this.socketOf(id)?.deserializeAttachment() as Att | null)?.name;
  }
  private socketOf(id: string): WebSocket | undefined {
    return this.ctx.getWebSockets().find((w) => (w.deserializeAttachment() as Att | null)?.id === id);
  }

  /** give up the passenger seat a player holds (got out, died, left, drives now) and tell everybody */
  private freeSeat(ws: WebSocket, att: Att) {
    const held = this.seats.release(att.id);
    if (!held) return;
    if (att.pose) delete att.pose.ride;
    try { ws.serializeAttachment(att); } catch { /* already closed */ }
    this.broadcast({ t: 'seats', car: held.car, list: this.seats.list(held.car) });
  }
  // ---------------------------------------------------------------------------------------------- races
  /** the top of each race's leaderboard */
  private boards(): Boards {
    const out: Boards = {};
    for (const r of this.ctx.storage.sql.exec<{ race: string; name: string; time: number }>(
      `SELECT race, name, time FROM (SELECT race, name, time, ROW_NUMBER() OVER (PARTITION BY race ORDER BY time, ts) AS n FROM race_times) WHERE n <= ?`, BOARD_TOP)) {
      (out[r.race] ??= []).push({ name: r.name, time: r.time });
    }
    return out;
  }
  /** { t:'lap' }: a race finished (kept if it is the player's best); { t:'boards' }: the leaderboards */
  private lap(ws: WebSocket, att: Att, msg: unknown) {
    if (!att.joined) return;
    const now = Date.now();
    if ((msg as { t: string }).t === 'lap') {
      const l = cleanLap(msg);
      if (!l || (att.lapAt && now - att.lapAt < LAP_MS)) return;
      att.lapAt = now; ws.serializeAttachment(att);
      const who = att.dev || `c:${att.id}`, sql = this.ctx.storage.sql;
      const first = [...sql.exec<{ time: number }>('SELECT time FROM race_times WHERE race = ? ORDER BY time, ts LIMIT 1', l.race)][0]?.time;
      const mine = [...sql.exec<{ time: number }>('SELECT time FROM race_times WHERE race = ? AND who = ?', l.race, who)][0]?.time;
      if (mine === undefined || l.time < mine) {
        sql.exec('INSERT OR REPLACE INTO race_times (race, who, name, time, ts) VALUES (?, ?, ?, ?, ?)', l.race, who, att.name, l.time, now);
        if (first === undefined || l.time < first) this.broadcast({ t: 'record', race: l.race, name: att.name, time: l.time });
      }
    } else {
      if (att.boardsAt && now - att.boardsAt < BOARDS_MS) return;
      att.boardsAt = now; ws.serializeAttachment(att);
    }
    ws.send(JSON.stringify({ t: 'boards', boards: this.boards() }));
  }

  /** to every member of a group */
  private toRally(r: Rally, msg: unknown) {
    const s = JSON.stringify(msg);
    for (const m of r.members) { try { this.socketOf(m.id)?.send(s); } catch { /* closed */ } }
  }
  private rallyList() { this.broadcast({ t: 'rally', op: 'list', list: this.rallies.list() }); }
  /** { t:'rally', op }: open, join, leave and start group races, and pass on their checkpoints and finishes */
  private rally(ws: WebSocket, att: Att, m: Record<string, unknown>) {
    const now = Date.now();
    if (!att.joined || (att.rallyAt && now - att.rallyAt < RALLY_MS)) return;
    att.rallyAt = now; ws.serializeAttachment(att);
    const expired = this.rallies.expire(now).length > 0;
    const refuse = (why: string) => ws.send(JSON.stringify({ t: 'rally', op: 'refused', why }));
    try { this.rallyOp(ws, att, m, now, refuse); } finally { this.saveRallies(); }
    if (expired) this.rallyList();
  }
  private rallyOp(ws: WebSocket, att: Att, m: Record<string, unknown>, now: number, refuse: (why: string) => void) {
    switch (m.op) {
      case 'open': case 'join': {
        const before = this.rallies.rallyOf(att.id);
        const r = m.op === 'open' ? this.rallies.open(att.id, att.name, typeof m.race === 'string' ? m.race : '', now)
          : this.rallies.join(typeof m.id === 'string' ? m.id : '', att.id, att.name);
        if (typeof r === 'string') { refuse(r); break; }
        if (before && before.id !== r.id && this.rallies.get(before.id)) this.toRally(before, { t: 'rally', op: 'group', rally: view(before) });
        this.toRally(r, { t: 'rally', op: 'group', rally: view(r) });
        this.rallyList();
        return;
      }
      case 'leave': {
        const was = this.rallies.leave(att.id);
        if (was) {
          if (was.closed) this.toRally(was.rally, { t: 'rally', op: 'group', rally: null });
          else this.toRally(was.rally, { t: 'rally', op: 'group', rally: view(was.rally) });
          ws.send(JSON.stringify({ t: 'rally', op: 'group', rally: null }));
          this.rallyList();
        }
        return;
      }
      case 'go': {
        const mine = this.rallies.rallyOf(att.id);
        const r = mine ? this.rallies.go(mine.id, att.id, now) : 'gone';
        if (typeof r === 'string') { refuse(r); break; }
        r.members.forEach((mem, grid) => { try { this.socketOf(mem.id)?.send(JSON.stringify({ t: 'rally', op: 'start', id: r.id, race: r.race, at: r.at, now, grid })); } catch { /* closed */ } });
        this.rallyList();
        return;
      }
      case 'cp': {
        const r = this.rallies.cp(att.id, m.n as number, m.at as number, now);
        if (r) this.toRally(r, { t: 'rally', op: 'cp', id: r.id, who: att.id, name: att.name, n: m.n, at: m.at });
        break;
      }
      case 'done': {
        const r = this.rallies.done(att.id, m.time as number, now);
        if (r) this.toRally(r, { t: 'rally', op: 'done', id: r.id, who: att.id, name: att.name, time: r.members.find((x) => x.id === att.id)!.done });
        break;
      }
    }
  }

  private left(ws: WebSocket) {
    const att = ws.deserializeAttachment() as Att | null;
    if (att) this.freeSeat(ws, att);
    if (att) this.hordeRate.delete(att.id);
    if (att && att.id === this.hordeHost) { this.hordeHost = null; this.broadcast({ t: 'horde', k: 'host', host: null }, ws); }   // the horde ends with its host
    if (att) { const leftBoard = this.sups.leave(att.id);
      if (leftBoard !== undefined) { const shared = this.sups.shared(leftBoard);
        this.broadcast({ t: 'sup', a: 'crew', shared: shared ?? { board: leftBoard, x: 0, z: 0, yaw: 0, speed: 0, slots: [null, null], poses: [0, 0] } }, ws); } }
    if (att) for (const r of this.missionNpcs.leave(att.id))
      this.broadcast({ t: 'mission-npc', npc: r.npc, act: 'released', mission: r.mission, owner: att.id, room: r.room }, ws);
    const was = att ? this.rallies.leave(att.id) : undefined;     // out of a group race
    if (was) {
      this.saveRallies();
      this.toRally(was.rally, { t: 'rally', op: 'group', rally: was.closed ? null : view(was.rally) });
      this.rallyList();
    }                // a passenger who leaves frees the seat; the driver leaving leaves the passengers seated
    if (att?.joined) this.broadcast({ t: 'leave', id: att.id, name: att.name }, ws);
    if (att && att.id === this.npcHostId) this.electNpcHost(ws);   // NPC handover (#338)
    // gone at the helicopter's controls: airborne it goes back to the helipad (clients apply the
    // shared state with no gravity, so it would hang in the sky forever), landed it stays parked there
    if (att) { const h = heliWhenPilotLeaves(this.heli, att.id); if (h) { this.heli = h; this.saveHeli(ws); } }
    // gone in a car: it stays where it was
    const c = att?.pose?.car;
    if (att?.joined && c) this.leaveCar({ id: c.id, x: c.x, y: c.y, z: c.z, yaw: c.yaw, ...(c.br ? { g: c.br } : {}), ...(c.dm ? { dm: c.dm } : {}) }, ws);
  }
  /** remember where a car was left (the oldest forgotten past MAX_CARS) and tell the others.
   * Broken panes only ever accumulate: a shot report (s) never moves a car somebody left, nor
   * un-steals it, and leaving a car keeps the panes shot in it earlier. */
  private leaveCar(c: LeftCar, from?: WebSocket) {
    if (c.dm === FRESH_DAMAGE_CODE) {   // race restart: the car back to new, old damage/glass/explosion forgotten
      this.exploded.delete(c.id);
      c = { id: c.id, x: c.x, y: c.y, z: c.z, yaw: c.yaw };
      this.cars.delete(c.id); this.cars.set(c.id, c);
      this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO kv (k, v) VALUES ('cars', ?)`, JSON.stringify([...this.cars.values()]));
      this.broadcast({ t: 'car', ...c, dm: FRESH_DAMAGE_CODE }, from);
      return;
    }
    const old = this.cars.get(c.id);
    if (old) {
      const g = (old.g ?? 0) | (c.g ?? 0);
      const dm = mergeDamage(cleanDamage(old.dm), cleanDamage(c.dm));   // damage only accumulates, a wreck stays burnt
      c = c.s && !old.s ? { ...old, ...(g ? { g } : {}) } : { ...c, ...(g ? { g } : {}) };
      if (!g) delete c.g;
      if (dm) c.dm = encodeDamage(dm); else delete c.dm;
    }
    this.cars.delete(c.id);
    this.cars.set(c.id, c);
    while (this.cars.size > MAX_CARS) this.cars.delete(this.cars.keys().next().value!);
    this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO kv (k, v) VALUES ('cars', ?)`, JSON.stringify([...this.cars.values()]));
    this.broadcast({ t: 'car', ...c }, from);
  }
  async webSocketClose(ws: WebSocket) { this.left(ws); try { ws.close(); } catch { /* already closed */ } this.online(); }
  async webSocketError(ws: WebSocket) { this.left(ws); this.online(); }
}
