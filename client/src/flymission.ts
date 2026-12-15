import * as THREE from 'three';
import { NPC_PERSONAS, type MuseCommand, type NpcBar, type NpcPersona } from './musenpc';

/**
 * The first onboarding mission (#270): a guided first flight.
 *
 * The nearest available companion comes to stand in front of a player who has never
 * finished it — only while they are free (no race, chat, menu, vehicle…) — explains
 * the real fly command for their platform and offers Avvia / Più tardi. The route is
 * a panoramic loop statue → Piazza Pegli → the elementary school and the old walls →
 * the lungomare → statue (lengthened at the owner's request, 2026-12-15), one generous ring
 * at a time, 40 seconds from the first ring crossed (not from Avvia; owner, 2026-12-15), an arrow+distance indicator, a chime and a green flash per
 * ring. Timeout, cancel, death, teleport or leaving never mark it done and never
 * punish: it is simply offered again later, without spam (a stored cooldown).
 *
 * It is personal: the rings, the timer and the approaching companion exist only on
 * this client. The companion is a local copy (made by main.ts), never the shared
 * one the other players see, so nobody else's Lisanna is taken away and nobody can
 * steal the rings. Completion is kept in localStorage under the profile name (the
 * account profile on the server holds only name+character, so local storage is the
 * fallback the issue allows).
 */

export interface FlyRing { x: number; z: number; alt: number; name: string }
/**
 * statue → Piazza Pegli → the elementary school and the walls → the lungomare → statue;
 * alt = metres above the ground (clear of the roofs). The school ring sits over the
 * Scuola Primaria in Salita Santa Cristina, along the Castello walls (osm: the large
 * school footprint at x 3237–3315, z −963…−881); the walls rings follow the Castello
 * edge west and north to Porta Leone, then the lungomare rings run south down Corso
 * Cavour back to the statue. About 1.43 km: at the normal fly speed (40 m/s, player.ts)
 * that is ~36 s of straight flight, so the 40 seconds from the first ring (owner,
 * 2026-12-15) are a real little challenge: full speed, clean lines, no dawdling.
 */
export const FLY_RINGS: FlyRing[] = [
  { x: 3404.3, z: -631.5, alt: 38, name: 'la statua' },
  { x: 3348, z: -612, alt: 40, name: 'Piazza della Repubblica' },
  { x: 3296, z: -556, alt: 42, name: 'il centro storico' },
  { x: 3262, z: -468, alt: 44, name: 'verso Piazza Pegli' },
  { x: 3241.5, z: -342.5, alt: 44, name: 'Piazza Pegli' },
  { x: 3212, z: -478, alt: 46, name: 'verso le scuole elementari' },
  { x: 3172, z: -612, alt: 48, name: 'lungo le mura' },
  { x: 3188, z: -748, alt: 48, name: 'le mura' },
  { x: 3228, z: -845, alt: 48, name: 'verso le scuole elementari' },
  { x: 3274, z: -907, alt: 46, name: 'le scuole elementari' },
  { x: 3382, z: -880, alt: 44, name: 'le mura (Porta Leone)' },
  { x: 3505, z: -845, alt: 42, name: 'il lungomare' },
  { x: 3460, z: -730, alt: 40, name: 'il lungomare' },
  { x: 3404.3, z: -631.5, alt: 38, name: 'la statua' },
];
export const FLY_TIME = 40;           // seconds from the first ring (owner, 2026-12-15): a challenge, full speed
export const RING_RADIUS = 14;        // generous, for a first mission
export const LATER_MS = 10 * 60_000;  // "Più tardi": not offered again for ten minutes, across sessions

/** the real fly command for this platform (player.ts KeyF, touch.ts #t-fly, gamepad.ts R3) */
export function flyCommand(touch: boolean, pad: boolean): string {
  if (touch) return 'il pulsante ✈ Volo nelle impostazioni (⚙)';
  return pad ? 'F sulla tastiera (o R3 sul controller)' : 'F sulla tastiera';
}
export function flyControls(touch: boolean, pad: boolean): string {
  if (touch) return 'poi muoviti col joystick, sali con ⬆ e scendi con ⤓';
  return pad
    ? 'poi W/A/S/D o lo stick sinistro, Spazio per salire, C per scendere (controller: A sale, B scende)'
    : 'poi W/A/S/D per muoverti, Spazio per salire, C per scendere, Maiusc per andare più veloce';
}

const DONE_KEY = 'sanpietro-first-flight-done';
const NEXT_KEY = 'sanpietro-first-flight-next';
const who = (name: string) => name.trim().toLowerCase() || 'ospite';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
export function flightDone(name: string, s: Store = localStorage): boolean {
  try { return !!s.getItem(`${DONE_KEY}:${who(name)}`); } catch { return false; }
}
export function saveFlightDone(name: string, seconds: number, s: Store = localStorage) {
  try { s.setItem(`${DONE_KEY}:${who(name)}`, JSON.stringify({ at: Date.now(), seconds: Math.round(seconds) })); } catch { /* private mode */ }
}
export function flightNextAsk(name: string, s: Store = localStorage): number {
  try { return Number(s.getItem(`${NEXT_KEY}:${who(name)}`)) || 0; } catch { return 0; }
}
export function saveFlightNextAsk(name: string, at: number, s: Store = localStorage) {
  try { s.setItem(`${NEXT_KEY}:${who(name)}`, String(Math.round(at))); } catch { /* private mode */ }
}

export interface Vec3 { x: number; y: number; z: number }
/** the flown segment a→b passes through the ring (a sphere of RING_RADIUS): fast flight cannot jump over it */
export function segmentHitsRing(a: Vec3, b: Vec3, c: Vec3, r = RING_RADIUS): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l2 = dx * dx + dy * dy + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy + (c.z - a.z) * dz) / l2)) : 0;
  return Math.hypot(c.x - (a.x + dx * t), c.y - (a.y + dy * t), c.z - (a.z + dz * t)) < r;
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** CSS rotation (deg, clockwise) for the HUD arrow: 0 = the ring is straight ahead of yaw */
export function arrowDeg(yaw: number, from: { x: number; z: number }, to: { x: number; z: number }): number {
  const targetYaw = Math.atan2(-(to.x - from.x), -(to.z - from.z));
  return -wrap(targetYaw - yaw) * 180 / Math.PI;
}

/** the nearest companion who can come (any of the four, not necessarily Lisanna): alive,
 *  on foot, not busy, and not already standing by this player (the local copy must not
 *  double the shared one in view — that one is skipped for the next nearest) */
export interface CompanionState { id: string; x: number; z: number; dead: boolean; mode: string; vehicle: string | null }
export function pickCompanion(states: CompanionState[], p: { x: number; z: number }): NpcPersona | null {
  const available = states
    .filter((s) => !s.dead && !s.vehicle && ['wander', 'stop', 'emote'].includes(s.mode))
    .map((s) => ({ s, d: Math.hypot(s.x - p.x, s.z - p.z) }))
    .filter(({ d }) => d >= 28)
    .sort((a, b) => a.d - b.d);
  return available.length ? NPC_PERSONAS.find((n) => n.id === available[0].s.id) ?? null : null;
}
/** a safe spot in front of the player, a little to the side so she never blocks the way;
 *  tries around the player when the front is a wall or the sea */
export function frontSpot(p: { x: number; z: number; yaw: number },
  safe: (x: number, z: number) => { x: number; z: number } | null): { x: number; z: number } | null {
  for (const turn of [0, 0.55, -0.55, 1.1, -1.1, 1.7, -1.7, Math.PI]) {
    const yaw = p.yaw + turn;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const at = safe(p.x + fx * 3.6 + rx * 0.9, p.z + fz * 3.6 + rz * 0.9);
    if (at) return at;
  }
  return null;
}

/** the local companion copy (npc.ts MuseNpc, structurally: no import cycle, testable) */
export interface LocalNpc {
  persona: NpcPersona;
  root: THREE.Object3D;
  brain: { x: number; z: number; heading: number; mode: string; emote: string | null; emoteSeq: number; speed: number;
    scooterPassenger: boolean; readonly sitting: boolean; barPhase: string | null; startBar(bar: NpcBar, seat: number, partner?: string, sitFor?: number): void };
  command(cmd: MuseCommand, me: { x: number; z: number }): void;
  update(dt: number, px: number, pz: number, active: boolean): void;
}
export interface FlyDeps {
  scene: THREE.Scene;
  heightAt: (x: number, z: number) => number;
  /** a place she can stand (not in a wall, not in the sea), or null */
  safeSpot: (x: number, z: number) => { x: number; z: number } | null;
  /** slide a walking point around walls (terrain.collide), for her short approach walk */
  collide?: (x: number, z: number, px: number, pz: number) => [number, number];
  player: () => { x: number; y: number; z: number; yaw: number; fly: boolean };
  /** free to be approached: entered, on foot, no race/mission/chat/menu/vehicle */
  free: () => boolean;
  /** the timer holds while a menu/chat/map is open */
  paused: () => boolean;
  /** dead or in a vehicle: the mission is interrupted, never completed */
  interrupted: () => boolean;
  companions: () => CompanionState[];
  makeNpc: (persona: NpcPersona) => LocalNpc;
  touch: boolean;
  padConnected: () => boolean;
  profileName: () => string;
  say: (msg: string, npcName: string) => void;
  /** the dialog owns the mouse, like Paolino's panel (main.ts releases/locks the pointer) */
  onDialogChange?: (open: boolean, backToGame?: boolean) => void;
  /** ?volo: propose at once (tests, screenshots), ignoring the done flag and the cooldown */
  force?: boolean;
}

type Phase = 'idle' | 'approach' | 'dialog' | 'flying' | 'timeout' | 'done';

export class FlyMission {
  private phase: Phase = 'idle';
  private waitT = 0;
  private replayArmed = false;    // Andrea/admin asked to redo it to check it: bypasses done+cooldown once
  private cooldownUntil = 0;      // in-memory: a busy companion, an aborted approach…
  private npc: LocalNpc | null = null;
  private spot: { x: number; z: number } | null = null;
  private approachT = 0;
  private approachRetries = 0;
  private leaveTarget: { x: number; z: number } | null = null;
  private hideT = 0;
  private waveT = 0;
  private next = 0;
  private timeLeft = FLY_TIME;
  private prev: Vec3 | null = null;
  private flashT = 0;
  private readonly ring: THREE.Mesh;
  private readonly beam: THREE.Mesh;
  private readonly flash: THREE.Mesh;
  private readonly panel: HTMLDivElement;
  private readonly hud: HTMLDivElement;
  private audio?: AudioContext;

  constructor(private d: FlyDeps) {
    const mkRing = (color: number, opacity: number) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(RING_RADIUS, 0.55, 10, 48),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
      m.visible = false;
      d.scene.add(m);
      return m;
    };
    this.ring = mkRing(0x37d5ff, 0.95);
    this.flash = mkRing(0x5ce17a, 0.9);
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 160, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x37d5ff, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
    this.beam.visible = false;
    d.scene.add(this.beam);

    this.panel = document.createElement('div');
    this.panel.id = 'fly-panel'; this.panel.hidden = true;
    document.body.appendChild(this.panel);
    this.hud = document.createElement('div');
    this.hud.id = 'fly-hud'; this.hud.hidden = true;
    document.body.appendChild(this.hud);
    addEventListener('keydown', (e) => {
      if (this.panel.hidden) return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        (this.panel.querySelector('[data-fly="start"]') as HTMLButtonElement | null)?.click();
      } else if (e.code === 'Escape') {
        (this.panel.querySelector('[data-fly="later"]') as HTMLButtonElement | null)?.click();
      }
    });
  }

  get active() { return this.phase === 'flying' || this.phase === 'timeout'; }
  get dialogOpen() { return !this.panel.hidden; }
  get state() { return { phase: this.phase, next: this.next, rings: FLY_RINGS.length, timeLeft: Math.round(this.timeLeft),
    npc: this.npc?.persona.name ?? null, done: flightDone(this.d.profileName()), replayArmed: this.replayArmed,
    timerStarted: this.next > 0, ring: this.phase === 'flying' ? this.ringAt(this.next) : null }; }

  private ringAt(i: number): Vec3 {
    const r = FLY_RINGS[i];
    return { x: r.x, y: this.d.heightAt(r.x, r.z) + r.alt, z: r.z };
  }
  private showRing() {
    const c = this.ringAt(this.next);
    const look = this.ringAt(Math.min(this.next + 1, FLY_RINGS.length - 1));
    this.ring.position.set(c.x, c.y, c.z);
    this.ring.lookAt(look.x, c.y, look.z);
    this.ring.visible = true;
    this.beam.position.set(c.x, c.y, c.z);
    this.beam.visible = true;
  }
  private hideRing() { this.ring.visible = this.beam.visible = false; }

  private chime(notes: number[]) {
    try {
      const AC = (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
      if (!AC) return;
      this.audio ??= new AC();
      void this.audio.resume();
      notes.forEach((f, i) => {
        const c = this.audio!, t = c.currentTime + i * 0.13;
        const o = c.createOscillator(), g = c.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
        o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.45);
      });
    } catch { /* no sound: the colour and the HUD still say it */ }
  }

  /** she walks in from in front-side, to the safe spot, and looks at the player */
  private approach(): boolean {
    const p = this.d.player();
    const persona = pickCompanion(this.d.companions(), p);
    const spot = persona ? frontSpot(p, this.d.safeSpot) : null;
    if (!persona || !spot) { this.cooldownUntil = Date.now() + 60_000; return false; }
    this.npc ??= this.d.makeNpc(persona);
    if (this.npc.persona.id !== persona.id) { this.d.scene.remove(this.npc.root); this.npc = this.d.makeNpc(persona); }
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
    const from = this.d.safeSpot(spot.x + fx * 9 + rx * 4, spot.z + fz * 9 + rz * 4)
      ?? this.d.safeSpot(spot.x + fx * 7, spot.z + fz * 7) ?? spot;
    this.npc.brain.x = from.x; this.npc.brain.z = from.z;
    this.npc.root.visible = true;
    this.spot = spot;
    this.leaveTarget = null;
    this.npc.brain.mode = 'manual';
    this.npc.brain.heading = Math.atan2(-(spot.x - from.x), -(spot.z - from.z));
    this.phase = 'approach';
    this.approachT = 0;
    this.approachRetries = 0;
    this.hideT = 0;
    return true;
  }

  /** Andrea/admin only (main.ts checks): redo the mission to verify it, even though it is
   *  already completed. The done flag is NOT cleared, so cancelling or saying "Più tardi"
   *  never makes it come back on its own, and normal players are never re-offered it. */
  replay(): boolean {
    if (this.phase === 'flying') { this.start(); return true; }   // already at it: restart the rings
    if (this.phase === 'approach') return true;                   // she is already coming to propose it
    this.closePanel(false);
    this.hideRing();
    this.hud.hidden = true;
    this.phase = 'idle';
    this.waitT = 0;
    this.replayArmed = true;   // the nearest companion approaches as soon as the player is free
    return true;
  }

  private openPanel(html: string) {
    this.panel.innerHTML = html;
    if (this.panel.hidden) this.d.onDialogChange?.(true);
    this.panel.hidden = false;
    this.panel.querySelector('[data-fly="start"]')?.addEventListener('click', () => this.start());
    this.panel.querySelector('[data-fly="later"]')?.addEventListener('click', () => this.later());
    this.panel.querySelector('[data-fly="close"]')?.addEventListener('click', () => this.closePanel());
  }
  private closePanel(backToGame = true) {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    this.d.onDialogChange?.(false, backToGame);
  }

  private propose() {
    const name = this.npc!.persona.name;
    const cmd = flyCommand(this.d.touch, this.d.padConnected());
    const again = flightDone(this.d.profileName());   // only reachable via replay() (admin check)
    this.phase = 'dialog';
    this.openPanel(
      `<h3>${name}</h3>` +
      (again
        ? `<p>«Vuoi <b>rifare la prima missione</b> per controllare che sia tutto a posto? Volentieri!»</p>`
        : `<p>«Sei pronto a fare la tua <b>prima missione</b>? Vediamo se sai volare!»</p>`) +
      `<p>«Prova la modalità volo: premi <b>${cmd}</b>, ${flyControls(this.d.touch, this.d.padConnected())}. ` +
      `Poi passa dentro i <b>cerchi nel cielo</b>, uno alla volta: dalla statua a Piazza Pegli, poi sopra le scuole elementari e le mura, lungo il lungomare e ritorno alla statua. ` +
      `Hai <b>40 secondi</b> dal primo cerchio attraversato, quindi vai veloce: la freccia in alto ti dice dov'è il prossimo cerchio.»</p>` +
      `<div class="row"><button data-fly="start">✈ Avvia</button>` +
      `<button data-fly="later" class="later">Più tardi</button></div>`);
    this.d.say(again ? 'Rifacciamo la prima missione? Vediamo se sai ancora volare!' : 'Sei pronto a fare la tua prima missione? Vediamo se sai volare!', name);
  }

  /** Avvia / Riprova: the rings appear and the countdown runs */
  start() {
    this.closePanel();
    this.phase = 'flying';
    this.next = 0;
    this.timeLeft = FLY_TIME;
    this.prev = null;
    this.showRing();
    this.hud.hidden = false;
    this.wave();
    this.hideT = 6;   // she waves from where she stands, then slips away
    const name = this.npc?.persona.name ?? 'Lisanna';
    this.d.say(`Via! Attiva il volo con ${flyCommand(this.d.touch, this.d.padConnected())} e segui la freccia verso il primo cerchio, sopra la statua: il timer parte quando lo attraversi.`, name);
    this.chime([660, 880]);
  }

  /** Più tardi: she leaves without insisting, and it is offered again after the cooldown */
  later() {
    this.closePanel();
    saveFlightNextAsk(this.d.profileName(), Date.now() + LATER_MS);
    this.phase = 'idle';
    this.waitT = 0;
    this.leave();
  }

  /** cancel from the pause menu (or the HUD ✕ on touch): no penalty, offered again later */
  cancel() {
    if (!this.active && this.phase !== 'dialog' && this.phase !== 'approach') return;
    this.closePanel(false);
    this.hideRing();
    this.hud.hidden = true;
    saveFlightNextAsk(this.d.profileName(), Date.now() + LATER_MS);
    this.phase = 'idle';
    this.waitT = 0;
    this.leave();
  }

  /** death, teleport, a vehicle, leaving: interrupted, never completed, offered again later */
  private abort(why: string) {
    this.closePanel(false);
    this.hideRing();
    this.hud.hidden = true;
    this.phase = 'idle';
    this.waitT = 0;
    this.cooldownUntil = Date.now() + 3 * 60_000;
    this.leave();
    if (why) this.d.say(why, this.npc?.persona.name ?? 'Lisanna');
  }

  private leave() {
    if (!this.npc || !this.npc.root.visible) return;
    const p = this.d.player(), b = this.npc.brain;
    const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz) || 1;
    const away = this.d.safeSpot(b.x + dx / d * 14, b.z + dz / d * 14) ?? { x: b.x + dx / d * 14, z: b.z + dz / d * 14 };
    this.leaveTarget = away;
    this.npc.brain.mode = 'manual';
    this.hideT = 7;
  }

  private wave() {
    if (!this.npc) return;
    this.npc.brain.emote = 'wave';
    this.npc.brain.emoteSeq++;
    this.waveT = 4;
  }

  private timeout() {
    this.phase = 'timeout';
    this.hideRing();
    this.hud.hidden = true;
    this.chime([440, 349]);
    const name = this.npc?.persona.name ?? 'Lisanna';
    this.openPanel(
      `<h3>${name}</h3>` +
      `<p>«Tempo scaduto, ma <b>nessun problema</b>: era la prima volta! I cerchi restano lì ad aspettarti.»</p>` +
      `<p>«Vuoi riprovare subito? Ricorda: volo con <b>${flyCommand(this.d.touch, this.d.padConnected())}</b>, ` +
      `e segui la freccia. Stavolta ce la fai.»</p>` +
      `<div class="row"><button data-fly="start">↻ Riprova</button>` +
      `<button data-fly="later" class="later">Più tardi</button></div>`);
    this.d.say('Tempo scaduto, nessun problema: riproviamo quando vuoi!', name);
  }

  private complete() {
    const used = FLY_TIME - this.timeLeft;
    saveFlightDone(this.d.profileName(), used);
    this.phase = 'done';
    this.hideRing();
    this.hud.hidden = true;
    this.chime([660, 880, 1100, 1320]);
    const name = this.npc?.persona.name ?? 'Lisanna';
    const mins = Math.floor(used / 60), secs = Math.round(used % 60);
    this.openPanel(
      `<h3>${name}</h3>` +
      `<p>«<b>Complimenti!</b> 🎉 Hai completato la tua prima missione in ${mins}:${String(secs).padStart(2, '0')}: ` +
      `statua, Piazza Pegli, scuole elementari, mura, lungomare e ritorno. Ora sai volare davvero!»</p>` +
      `<p>«Non te la ripropongo più. Buon volo su Carloforte!»</p>` +
      `<div class="row"><button data-fly="close">Grazie!</button></div>`);
    this.panel.querySelector('[data-fly="close"]')?.addEventListener('click', () => { this.phase = 'idle'; this.leave(); });
    this.d.say('Complimenti! Prima missione completata: ora sai volare davvero! 🎉', name);
    if (this.npc) {   // she is there to congratulate, in front of the player again if the spot is safe
      const p = this.d.player();
      const spot = frontSpot(p, this.d.safeSpot);
      if (spot && !p.fly) {
        this.npc.brain.x = spot.x; this.npc.brain.z = spot.z;
        this.npc.root.visible = true;
        this.hideT = 0;
        this.wave();
      }
    }
  }

  private hudText() {
    const p = this.d.player(), c = this.ringAt(this.next);
    const dist = Math.round(Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z));
    const t = Math.max(0, Math.ceil(this.timeLeft));
    const vert = c.y - p.y > 9 ? ' ↑' : c.y - p.y < -9 ? ' ↓' : '';
    const deg = Math.round(arrowDeg(p.yaw, p, c));
    this.hud.innerHTML =
      `✈ ⏱️ <b>${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}</b>${this.next === 0 ? ' (parte al 1° cerchio)' : ''} · cerchio <b>${this.next + 1}/${FLY_RINGS.length}</b> (${FLY_RINGS[this.next].name}) · ` +
      `<span class="fly-arrow" style="transform:rotate(${deg - 90}deg)">➤</span> ${dist} m${vert}` +
      (p.fly ? '' : ` · attiva il volo: <b>${flyCommand(this.d.touch, this.d.padConnected())}</b>`) +
      (this.d.touch ? ' <button id="fly-cancel" title="Annulla la missione">✕</button>' : '');
    this.hud.querySelector('#fly-cancel')?.addEventListener('click', () => this.cancel());
    this.hud.classList.toggle('low', this.timeLeft < 20);
  }

  /** her short approach/leave walk: straight, sliding round walls, at a brisk pace */
  private walkTo(target: { x: number; z: number }, dt: number): boolean {
    const b = this.npc!.brain;
    const dx = target.x - b.x, dz = target.z - b.z, d = Math.hypot(dx, dz);
    if (d < 0.35) { b.speed = 0; return true; }
    b.mode = 'manual';
    b.heading = Math.atan2(-dx, -dz);
    b.speed = 3.4;
    const step = Math.min(d, 3.4 * dt), px = b.x, pz = b.z;
    let nx = b.x + dx / d * step, nz = b.z + dz / d * step;
    if (this.d.collide) [nx, nz] = this.d.collide(nx, nz, px, pz);
    b.x = nx; b.z = nz;
    return Math.hypot(target.x - b.x, target.z - b.z) < 0.35;
  }

  update(dt: number) {
    const p = this.d.player();
    if (this.npc?.root.visible && this.phase === 'approach' && this.spot) this.walkTo(this.spot, dt);
    else if (this.npc?.root.visible && this.leaveTarget && this.phase !== 'dialog') this.walkTo(this.leaveTarget, dt);
    // the local companion: while she talks she stands and faces the player, never wandering off
    if (this.npc?.root.visible) {
      if (this.phase === 'dialog' || this.phase === 'timeout' || this.phase === 'done') {
        this.npc.brain.mode = 'stop';
        this.npc.brain.heading = Math.atan2(-(p.x - this.npc.brain.x), -(p.z - this.npc.brain.z));
        this.waveT -= dt;
        if (this.waveT <= 0) this.wave();
      }
      this.npc.update(dt, p.x, p.z, true);
      if (this.hideT > 0 && (this.hideT -= dt) <= 0) this.npc.root.visible = false;
    }
    if (this.flashT > 0 && (this.flashT -= dt) <= 0) this.flash.visible = false;

    if (this.phase === 'idle') {
      const armed = this.replayArmed;   // admin replay: done flag and cooldown do not apply, once
      if (!this.d.force && !armed && flightDone(this.d.profileName())) return;
      const now = Date.now();
      if (!this.d.force && !armed && (now < this.cooldownUntil || now < flightNextAsk(this.d.profileName()))) return;
      if (!this.d.free()) { this.waitT = 0; return; }
      this.waitT += dt;
      if (this.waitT >= (this.d.force || armed ? 1.5 : 12)) {
        this.waitT = 0;
        if (this.approach()) this.replayArmed = false;   // no companion free yet: stay armed, retry shortly
      }
      return;
    }

    if (this.phase === 'approach') {
      this.approachT += dt;
      const b = this.npc!.brain;
      const far = Math.hypot(p.x - b.x, p.z - b.z);
      if (this.approachT > 12 && this.spot && Math.hypot(b.x - this.spot.x, b.z - this.spot.z) > 2) {
        // stuck on the way (a wall, a crowd): she comes round the last corner instead of
        // grinding there for ever; twice, then she is simply at the spot
        this.approachRetries++;
        this.approachT = 0;
        const dx = this.spot.x - p.x, dz = this.spot.z - p.z, d = Math.hypot(dx, dz) || 1;
        const near = this.approachRetries >= 2 ? this.spot
          : this.d.safeSpot(this.spot.x + dx / d * 4, this.spot.z + dz / d * 4) ?? this.spot;
        b.x = near.x; b.z = near.z; b.mode = 'manual';
        return;
      }
      if (!this.d.free() || far > 34 || this.approachT > 30) {   // busy now, or walked away: no insistence
        this.phase = 'idle';
        this.cooldownUntil = Date.now() + 3 * 60_000;
        this.leave();
        return;
      }
      if (this.spot && Math.hypot(b.x - this.spot.x, b.z - this.spot.z) < 0.9) {
        b.mode = 'stop';
        this.wave();
        this.propose();
      }
      return;
    }

    if (this.phase !== 'flying') return;
    if (this.d.interrupted()) { this.abort('Missione interrotta: la riproviamo più tardi, senza fretta.'); return; }
    const at: Vec3 = { x: p.x, y: p.y, z: p.z };
    if (this.prev && Math.hypot(at.x - this.prev.x, at.y - this.prev.y, at.z - this.prev.z) > 70 + dt * 200) {
      this.abort('Ti sei teletrasportato: missione interrotta, la riproviamo più tardi.');
      return;
    }
    if (!this.d.paused() && this.next > 0) this.timeLeft -= dt;   // the 40 seconds start at the first ring, not at Avvia
    this.ring.rotation.z += dt * 0.6;
    const s = 1 + Math.sin(performance.now() / 300) * 0.03;
    this.ring.scale.setScalar(s);
    if (p.fly && this.prev && segmentHitsRing(this.prev, at, this.ringAt(this.next))) {
      const c = this.ringAt(this.next);
      this.flash.position.set(c.x, c.y, c.z);
      this.flash.quaternion.copy(this.ring.quaternion);
      this.flash.visible = true;
      this.flashT = 0.9;
      this.chime([880, 1320]);
      this.next++;
      if (this.next >= FLY_RINGS.length) { this.complete(); return; }
      this.showRing();
    }
    this.prev = at;
    if (this.timeLeft <= 0) { this.timeout(); return; }
    this.hudText();
  }
}
