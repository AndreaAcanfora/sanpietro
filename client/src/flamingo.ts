import * as THREE from 'three';
import { arrowDeg } from './flymission';
import { objectiveLabel } from './mission2';

/**
 * Mission 3, "Il fenicottero delle saline" (#247). Tore the salt worker stands on the
 * canal bank by the Saline di Carloforte (npc.ts) and asks for a flamingo: the flock
 * (nine greater flamingos, Phoenicopterus roseus — pink body, black flight feathers,
 * modelled procedurally here, no external asset) feeds in the shallow pans at one of
 * three spots, north/centre/south, so it has to be searched for. Flamingos are shy:
 * come within ~26 m on foot (more in a vehicle, or fire a shot nearby) and the whole
 * flock takes off and is gone; it comes back after one in-game hour (the day/night
 * cycle clock, cycle.ts), at a different spot. So the hunt is a shot from a distance
 * (pistol or submachine gun, never in peaceful mode): kill one, pick the body up
 * (carried on the shoulder, hands full — no weapons while carrying, dropped where
 * you die), and bring it back to Tore. Personal like the other missions (the flock
 * is this client's; other players coming close or shooting still scare it here),
 * repeatable: Tore always has another cousin who wants one.
 */

export interface FlamingoSpot { x: number; z: number; zone: string; gate: { x: number; z: number } }
/** the three feeding spots, inside the Saline salt_pond polygon (water-zones.ts),
 *  in water shallow enough to wade to a body (bed -0.2..-0.5, swim depth is 1.35) */
export const FLAMINGO_SPOTS: FlamingoSpot[] = [
  { x: 3300, z: -240, zone: 'le saline del canale, a nord', gate: { x: 3467, z: -221 } },
  { x: 3150, z: 420, zone: 'le saline di mezzo', gate: { x: 3380, z: 420 } },
  { x: 3150, z: 900, zone: 'le saline del sud', gate: { x: 3400, z: 850 } },
];
/** where Tore stands: the canal bank at the north pans, on Giada's salt-works route */
export const TORE = { x: 3467, z: -221, heading: 0.9 };
export const FLOCK_SIZE = 9;
/** shy: inside this the flock is gone (metres from the flock centre) */
export const FLEE_ON_FOOT = 26;
export const FLEE_DRIVING = 42;
/** heads come up, feeding stops, inside this */
export const ALERT_RANGE = 48;
/** a shot fired this close to the flock, or passing this close, scares it off */
export const SHOT_SCARE_ORIGIN = 75;
export const SHOT_SCARE_PASS = 14;
/** the flock returns after this many in-game hours (cycle.ts clock) */
export const RETURN_GAME_HOURS = 1;

export function fleeRadius(driving: boolean, speed: number): number {
  return driving || Math.abs(speed) > 7 ? FLEE_DRIVING : FLEE_ON_FOOT;
}
export function shouldFlee(dist: number, driving: boolean, speed: number): boolean {
  return dist < fleeRadius(driving, speed);
}
/** the spot the flock starts at: the same for everybody entering at the same game
 *  hour (seeded by the day and the hour), so friends can tell each other where */
export function initialSpot(daySeed: number, gameHours: number): number {
  const n = Math.abs(Math.floor(daySeed) * 24 + Math.floor(gameHours));
  return n % FLAMINGO_SPOTS.length;
}
/** after a scare the flock returns somewhere else: the next spot along */
export function nextSpot(current: number): number {
  return (current + 1) % FLAMINGO_SPOTS.length;
}
/** game hours between two clock readings, across midnight (the cycle clock wraps) */
export function gameHoursDelta(prev: number, now: number): number {
  const d = now - prev;
  return d < -12 ? d + 24 : d > 12 ? d - 24 : d;
}
/** where segment o->e first meets the sphere (c, r), as a fraction of the segment,
 *  or null: a shot through a flamingo's body */
export function segmentSphere(o: readonly number[], e: readonly number[],
  c: readonly number[], r: number): number | null {
  const dx = e[0] - o[0], dy = e[1] - o[1], dz = e[2] - o[2];
  const fx = o[0] - c[0], fy = o[1] - c[1], fz = o[2] - c[2];
  const a = dx * dx + dy * dy + dz * dz;
  if (a === 0) return null;
  const b = 2 * (fx * dx + fy * dy + fz * dz);
  const cc = fx * fx + fy * fy + fz * fz - r * r;
  const disc = b * b - 4 * a * cc;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : null;
}
/** closest distance from point c to segment o->e */
export function segmentDistance(o: readonly number[], e: readonly number[], c: readonly number[]): number {
  const dx = e[0] - o[0], dy = e[1] - o[1], dz = e[2] - o[2];
  const a = dx * dx + dy * dy + dz * dz;
  const t = a === 0 ? 0 : Math.max(0, Math.min(1,
    ((c[0] - o[0]) * dx + (c[1] - o[1]) * dy + (c[2] - o[2]) * dz) / a));
  return Math.hypot(o[0] + dx * t - c[0], o[1] + dy * t - c[1], o[2] + dz * t - c[2]);
}

const DONE_KEY = 'sanpietro-flamingo-done';
const who = (n: string) => n.trim().toLowerCase() || 'ospite';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
export function flamingoCount(name: string, s: Store = localStorage): number {
  try { return Number(s.getItem(`${DONE_KEY}:${who(name)}`)) || 0; } catch { return 0; }
}
export function saveFlamingoCount(name: string, n: number, s: Store = localStorage) {
  try { s.setItem(`${DONE_KEY}:${who(name)}`, String(n)); } catch { /* private mode */ }
}

// ---------------------------------------------------------------- the bird
// One procedural greater flamingo, shared geometry/materials across the flock:
// long pink legs, oval body, S-neck that dips to feed and stretches in flight,
// bent beak (pale, black tip), wings with black flight feathers at the rear.
const MAT = {
  pink: new THREE.MeshStandardMaterial({ color: 0xf2a7bb, roughness: 0.85 }),
  deep: new THREE.MeshStandardMaterial({ color: 0xe56b8c, roughness: 0.85 }),
  black: new THREE.MeshStandardMaterial({ color: 0x1d1a1e, roughness: 0.9 }),
  leg: new THREE.MeshStandardMaterial({ color: 0xd94f6a, roughness: 0.8 }),
  beak: new THREE.MeshStandardMaterial({ color: 0xf6e3d8, roughness: 0.7 }),
};
const GEO = {
  body: new THREE.SphereGeometry(0.30, 18, 12),
  wing: new THREE.SphereGeometry(0.30, 14, 10),
  head: new THREE.SphereGeometry(0.085, 12, 10),
  leg: new THREE.CylinderGeometry(0.016, 0.013, 0.78, 6),
  foot: new THREE.ConeGeometry(0.055, 0.16, 8),
  beakBase: new THREE.ConeGeometry(0.045, 0.16, 8),
  beakTip: new THREE.ConeGeometry(0.032, 0.13, 8),
  tail: new THREE.ConeGeometry(0.11, 0.30, 8),
};
/** the S-neck as a tube, built once in the neck pivot's frame (base at the origin,
 *  head end up and forward); feeding/feeding poses rotate the pivot */
const neckGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
  new THREE.Vector3(0, 0, 0),
  new THREE.Vector3(0, 0.22, -0.10),
  new THREE.Vector3(0, 0.42, -0.02),
  new THREE.Vector3(0, 0.58, -0.16),
]), 12, 0.038, 7);

export interface FlamingoParts {
  root: THREE.Group; neck: THREE.Group; head: THREE.Group;
  wingL: THREE.Group; wingR: THREE.Group; legs: THREE.Group;
}
/** a standing flamingo, origin at the feet, facing -z (the game's forward) */
export function makeFlamingo(): FlamingoParts {
  const root = new THREE.Group(); root.name = 'flamingo';
  const legs = new THREE.Group(); root.add(legs);
  for (const sx of [-0.09, 0.09]) {
    const leg = new THREE.Mesh(GEO.leg, MAT.leg);
    leg.position.set(sx, 0.39, 0.02); legs.add(leg);
    const foot = new THREE.Mesh(GEO.foot, MAT.leg);
    foot.rotation.x = -Math.PI / 2; foot.scale.set(1, 1, 0.35);
    foot.position.set(sx, 0.015, -0.05); legs.add(foot);
  }
  const body = new THREE.Mesh(GEO.body, MAT.pink);
  body.scale.set(0.82, 0.78, 1.45); body.position.set(0, 0.92, 0.02);
  body.castShadow = true; root.add(body);
  const tail = new THREE.Mesh(GEO.tail, MAT.deep);
  tail.rotation.x = Math.PI / 2.4; tail.position.set(0, 0.98, 0.44); root.add(tail);
  const wings: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    wing.position.set(side * 0.20, 1.02, -0.05);
    const cover = new THREE.Mesh(GEO.wing, MAT.deep);
    cover.scale.set(0.28, 0.55, 1.35); cover.position.set(side * 0.05, -0.06, 0.10);
    cover.castShadow = true; wing.add(cover);
    const flight = new THREE.Mesh(GEO.wing, MAT.black);
    flight.scale.set(0.20, 0.38, 0.95); flight.position.set(side * 0.04, -0.10, 0.34);
    wing.add(flight);
    root.add(wing); wings.push(wing);
  }
  const neck = new THREE.Group();
  neck.position.set(0, 1.02, -0.34); root.add(neck);
  const neckMesh = new THREE.Mesh(neckGeo, MAT.pink);
  neckMesh.castShadow = true; neck.add(neckMesh);
  const head = new THREE.Group();
  head.position.set(0, 0.58, -0.16); neck.add(head);
  const skull = new THREE.Mesh(GEO.head, MAT.pink);
  skull.scale.set(0.85, 0.9, 1.25); head.add(skull);
  const beak = new THREE.Mesh(GEO.beakBase, MAT.beak);
  beak.rotation.x = -Math.PI / 2 - 0.5; beak.position.set(0, -0.03, -0.13); head.add(beak);
  const tip = new THREE.Mesh(GEO.beakTip, MAT.black);
  tip.rotation.x = Math.PI - 0.35; tip.position.set(0, -0.115, -0.185); head.add(tip);
  return { root, neck, head, wingL: wings[0], wingR: wings[1], legs };
}

export type BirdPose = 'feed' | 'alert' | 'fly' | 'dead';
/** pose a bird: feeding (neck dips to the water), alert (head high), flying (neck
 *  stretched forward, legs trailing, wings beating), dead (on its side, still) */
export function poseFlamingo(b: FlamingoParts, pose: BirdPose, t: number, phase: number) {
  if (pose === 'dead') {
    b.root.rotation.z = Math.PI / 2.15;
    b.neck.rotation.x = 0.9; b.head.rotation.x = 0.4;
    b.wingL.rotation.z = 0.5; b.wingR.rotation.z = -0.15;
    b.legs.rotation.x = 0.25;
    return;
  }
  b.root.rotation.z = 0;
  if (pose === 'fly') {
    const flap = Math.sin(t * 9 + phase) * 0.85;
    b.wingL.rotation.z = 0.25 + flap;
    b.wingR.rotation.z = -0.25 - flap;
    b.neck.rotation.x = -1.15;             // neck stretched out ahead
    b.head.rotation.x = 1.0;
    b.legs.rotation.x = -1.35;             // legs trail behind, past the tail
  } else if (pose === 'alert') {
    b.wingL.rotation.z = 0.06; b.wingR.rotation.z = -0.06;
    b.neck.rotation.x = 0.12 + Math.sin(t * 1.7 + phase) * 0.05;
    b.head.rotation.x = -0.1;
    b.legs.rotation.x = 0;
  } else {
    // feeding: the S-neck folds down to the water and sweeps, head upside down
    const dip = 0.5 + 0.5 * Math.sin(t * 0.55 + phase);
    b.wingL.rotation.z = 0.06; b.wingR.rotation.z = -0.06;
    b.neck.rotation.x = 0.25 + dip * 1.05;
    b.head.rotation.x = dip * 1.5;
    b.neck.rotation.y = Math.sin(t * 0.8 + phase * 2) * 0.35 * dip;
    b.legs.rotation.x = 0;
  }
  if (pose !== 'feed') b.neck.rotation.y = 0;
}

// ---------------------------------------------------------------- the mission
export type FlamingoPhase = 'idle' | 'hunt' | 'pickup' | 'carry';
type FlockState = 'present' | 'fleeing' | 'gone' | 'returning';

export interface FlamingoDeps {
  scene: THREE.Scene;
  heightAt: (x: number, z: number) => number;
  player: () => { x: number; y: number; z: number; yaw: number; fly: boolean; dead: boolean;
    driving: boolean; speed: number };
  /** the other players, for scaring the flock (it is this client's flock, but a
   *  friend walking into the pans should not leave it standing for us) */
  others: () => { x: number; z: number }[];
  /** the game's clock hour 0..24 (daynight.ts cycle): the flock's return timer */
  gameHours: () => number;
  /** seed for the starting spot (the day of the year, main.ts) */
  daySeed: () => number;
  peaceful: () => boolean;
  canTalk: () => boolean;
  profileName: () => string;
  say: (msg: string, npcName: string) => void;
  navigate: (x: number, z: number, name: string) => void;
  clearNav?: () => void;
  touch: boolean;
  force?: boolean;
  onDialogChange?: (open: boolean, backToGame?: boolean) => void;
}

interface Bird {
  parts: FlamingoParts;
  /** offset from the flock centre while feeding */
  ox: number; oz: number; heading: number; phase: number;
  dead: boolean;
  /** fleeing/returning flight: where it is now, and its slot in the V */
  x: number; y: number; z: number; vx: number; vz: number;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export class FlamingoMission {
  private phase: FlamingoPhase = 'idle';
  private flock: FlockState = 'present';
  private spot: number;
  private birds: Bird[] = [];
  private body: Bird | null = null;         // the dead one, on the ground or carried
  private goneGameHours = 0;
  private lastGameHours: number;
  private flightT = 0;
  private alert = false;
  private saidFled = false;
  private startedAt = 0;
  private readonly panel: HTMLDivElement;
  private readonly hud: HTMLDivElement;
  private readonly hudTextEl: HTMLSpanElement;
  private readonly hudArrow: HTMLSpanElement;
  private readonly hudDist: HTMLSpanElement;
  private readonly prompt: HTMLButtonElement;
  /** dev/screenshot time scale, as mission2 */
  timeScale = 1;

  constructor(private d: FlamingoDeps) {
    this.spot = initialSpot(d.daySeed(), d.gameHours());
    this.lastGameHours = d.gameHours();
    for (let i = 0; i < FLOCK_SIZE; i++) {
      const parts = makeFlamingo();
      d.scene.add(parts.root);
      // a loose feeding group, deterministic so every client sees the same shape
      const a = i * 2.39996, r = i === 0 ? 0 : 2.2 + (i % 4) * 1.7;
      this.birds.push({ parts, ox: Math.cos(a) * r, oz: Math.sin(a) * r * 0.7,
        heading: a + 1.2, phase: i * 1.37, dead: false, x: 0, y: 0, z: 0, vx: 0, vz: 0 });
    }
    this.placeFlock();
    this.panel = document.createElement('div');
    this.panel.id = 'flamingo-panel'; this.panel.className = 'fly-panel'; this.panel.hidden = true;
    document.body.appendChild(this.panel);
    this.hud = document.createElement('div');
    this.hud.id = 'flamingo-hud'; this.hud.className = 'fly-hud'; this.hud.hidden = true;
    document.body.appendChild(this.hud);
    this.hudTextEl = document.createElement('span');
    this.hudArrow = document.createElement('span');
    this.hudArrow.className = 'fly-arrow'; this.hudArrow.textContent = '➤';
    this.hudDist = document.createElement('span');
    this.hud.append(this.hudTextEl, this.hudArrow, this.hudDist);
    this.hud.addEventListener('click', () => this.interact());   // touch: tap the objective pill
    this.prompt = document.createElement('button');
    this.prompt.id = 'flamingo-prompt'; this.prompt.hidden = true;
    this.prompt.textContent = d.touch ? '💬 Parla con Tore' : '💬 Premi E per parlare con Tore';
    this.prompt.onclick = () => this.talk();
    document.body.appendChild(this.prompt);
    addEventListener('keydown', (e) => {
      if (e.code !== 'KeyE') return;
      if (this.nearTore() && this.panel.hidden && this.d.canTalk()) this.talk();
      else this.interact();
    });
    if (d.force) this.phase = 'hunt';   // ?missione3: straight to the hunt, for checks
  }

  get active() { return this.phase !== 'idle'; }
  get dialogOpen() { return !this.panel.hidden; }
  get carrying() { return this.phase === 'carry'; }
  /** E is the mission's right now (talk, pick up, deliver): the editor stands aside */
  get ownsE() {
    return this.nearTore() || this.phase === 'pickup'
      || (this.phase === 'carry' && this.distToTore() < 6);
  }
  get state() {
    const s = FLAMINGO_SPOTS[this.spot];
    return { phase: this.phase, flock: this.flock, spot: this.spot, zone: s.zone,
      flockAt: { x: s.x, z: s.z }, alert: this.alert,
      goneGameMinutes: Math.round(this.goneGameHours * 60),
      bodyAt: this.body ? { x: +this.body.x.toFixed(1), z: +this.body.z.toFixed(1) } : null,
      delivered: flamingoCount(this.d.profileName()) };
  }

  private centre() { return FLAMINGO_SPOTS[this.spot]; }
  private distToTore() {
    const p = this.d.player();
    return Math.hypot(p.x - TORE.x, p.z - TORE.z);
  }
  nearTore() { return this.distToTore() < 5.5 && !this.d.player().driving; }
  private flockDist() {
    const p = this.d.player(), c = this.centre();
    return Math.hypot(p.x - c.x, p.z - c.z);
  }
  private groundY(x: number, z: number) {
    // stand in the shallow pan water, feet on the bed, never sunk under the surface
    return Math.max(this.d.heightAt(x, z), -0.35);
  }
  private placeFlock() {
    const c = this.centre();
    for (const b of this.birds) {
      if (b.dead) continue;
      b.x = c.x + b.ox; b.z = c.z + b.oz; b.y = this.groundY(b.x, b.z);
      b.parts.root.position.set(b.x, b.y, b.z);
      b.parts.root.rotation.set(0, b.heading, 0);
      b.parts.root.visible = this.flock !== 'gone';
    }
  }

  // -------------------------------------------------------------- dialogue
  private showPanel(html: string) {
    this.panel.innerHTML = html;
    this.panel.hidden = false;
    this.d.onDialogChange?.(true);
    this.panel.querySelectorAll<HTMLButtonElement>('[data-fl]').forEach((btn) => {
      btn.onclick = () => this.panelAction(btn.dataset.fl ?? '');
    });
  }
  private closePanel(backToGame = true) {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    this.d.onDialogChange?.(false, backToGame);
  }
  talk() {
    if (!this.d.canTalk()) return;
    const name = esc(this.d.profileName() || 'amico');
    if (this.phase === 'carry') { this.deliver(); return; }
    if (this.phase === 'hunt' || this.phase === 'pickup') {
      const gone = this.flock === 'gone' || this.flock === 'fleeing';
      this.showPanel(`<h3>🦩 Tore</h3><p>${gone
        ? 'Volati via, eh? Non ti preoccupare: tra un’ora di gioco tornano alle saline, magari da un’altra parte. Aspetta e riprova, piano piano.'
        : `Lo stormo è verso <b>${this.centre().zone}</b>. Avvicinati piano e spara da lontano: se ti vedono da vicino, volano via tutti.`}</p>` +
        `<div class="row"><button data-fl="close">Va bene</button><button data-fl="cancel" class="later">Lascia perdere</button></div>`);
      return;
    }
    if (this.d.peaceful()) {
      this.showPanel(`<h3>🦩 Tore</h3><p>Ciao ${name}. Ti chiederei un fenicottero delle saline, ma sei in modalità pacifica: niente armi, niente caccia. Toglila dal menù e ne riparliamo.</p>` +
        `<div class="row"><button data-fl="close">Va bene</button></div>`);
      return;
    }
    const done = flamingoCount(this.d.profileName());
    this.showPanel(`<h3>🦩 Il fenicottero delle saline</h3>` +
      `<p>${done > 0 ? `Ciao ${name}, bentornato. Un altro fenicottero?` : `Ciao ${name}, sono Tore, lavoro qui alle saline.`} ` +
      `Mio cugino fa una cena e vuole un fenicottero vero, di quelli rosa che stanno nelle vasche. ` +
      `Lo stormo ora è verso <b>${this.centre().zone}</b>, ma cambia posto: dovrai cercarlo.</p>` +
      `<p>Sono timidi: <b>se ti avvicini troppo volano via</b> e tornano dopo un’ora di gioco, da un’altra parte. ` +
      `Quindi spara da lontano, poi raccogli il corpo e portamelo qui. In cambio: un sacchetto del nostro sale, quello buono.</p>` +
      `<div class="row"><button data-fl="start">🦩 Ci penso io</button><button data-fl="later" class="later">Più tardi</button></div>`);
  }
  private panelAction(act: string) {
    if (act === 'start') {
      this.phase = 'hunt'; this.startedAt = performance.now(); this.saidFled = false;
      this.closePanel();
      this.d.say(`Verso ${this.centre().zone}. Piano, eh: da lontano.`, 'Tore');
      this.d.navigate(this.centre().gate.x, this.centre().gate.z, 'Le saline');
    } else if (act === 'cancel') {
      if (this.body) { this.body.parts.root.visible = false; this.body = null; }
      this.phase = 'idle'; this.hud.hidden = true; this.d.clearNav?.();
      this.closePanel();
      this.d.say('Va bene, i fenicotteri ringraziano.', 'Tore');
    } else this.closePanel();
  }
  private deliver() {
    const n = flamingoCount(this.d.profileName()) + 1;
    saveFlamingoCount(this.d.profileName(), n);
    if (this.body) { this.body.parts.root.visible = false; this.body = null; }
    this.phase = 'idle'; this.hud.hidden = true; this.d.clearNav?.();
    const mins = Math.max(1, Math.round((performance.now() - this.startedAt) / 60000));
    this.showPanel(`<h3>🦩 Fenicottero consegnato</h3>` +
      `<p>«Eccolo qui, rosa come deve essere. Mio cugino sarà contento. Ecco il sale promesso, ${esc(this.d.profileName() || 'amico')}: quello di Carloforte, parola di Tore.»</p>` +
      `<p><b>Missione completata</b> in circa ${mins} min · fenicotteri portati a Tore: ${n}. ` +
      `Lo stormo torna alle saline tra un’ora di gioco, se vuoi riprovarci.</p>` +
      `<div class="row"><button data-fl="close">🧂 Grazie!</button></div>`);
  }

  /** E / tap the objective pill: pick the body up, or deliver it to Tore */
  interact(): boolean {
    const p = this.d.player();
    if (this.phase === 'pickup' && this.body && !p.driving
      && Math.hypot(p.x - this.body.x, p.z - this.body.z) < 3.5) {
      this.phase = 'carry';
      this.d.say('Preso. Ora portamelo qui, prima che si raffreddi.', 'Tore');
      this.d.navigate(TORE.x, TORE.z, 'Tore, alle saline');
      return true;
    }
    if (this.phase === 'carry' && this.nearTore()) { this.talk(); return true; }
    return false;
  }
  /** died carrying it: the body drops where you fell, go and get it back */
  onDeath() {
    if (this.phase !== 'carry' || !this.body) return;
    const p = this.d.player();
    this.body.x = p.x; this.body.z = p.z;
    this.body.y = this.groundY(p.x, p.z);
    this.body.parts.root.scale.setScalar(1);
    this.body.parts.root.position.set(p.x, this.body.y + 0.25, p.z);
    this.body.parts.root.rotation.set(0, p.yaw, 0);
    this.phase = 'pickup';
  }

  // -------------------------------------------------------------- the flock
  /** a shot was fired (ours, or another player's): hit a bird, or scare the flock */
  onShot(o: readonly number[], e: readonly number[], mine: boolean) {
    if (this.flock !== 'present' && this.flock !== 'fleeing') return;
    const c = this.centre();
    if (mine && !this.body) {
      for (const b of this.birds) {
        if (b.dead) continue;
        const centre = [b.x, b.y + 0.95, b.z];
        if (segmentSphere(o, e, centre, 0.55) !== null) { this.kill(b); return; }
      }
    }
    const nearPass = segmentDistance(o, e, [c.x, 1, c.z]) < SHOT_SCARE_PASS;
    const nearOrigin = Math.hypot(o[0] - c.x, o[2] - c.z) < SHOT_SCARE_ORIGIN;
    if (this.flock === 'present' && (nearPass || nearOrigin)) this.flee();
  }
  private kill(b: Bird) {
    b.dead = true;
    this.body = b;
    if (this.phase === 'idle') this.startedAt = performance.now();   // shot first, mission after: still counts
    this.phase = 'pickup';
    this.d.say('Preso! Ora raccoglilo e portamelo qui.', 'Tore');
    this.flee();   // the rest of the flock is gone in a flap of wings
  }
  private flee() {
    if (this.flock !== 'present') return;
    this.flock = 'fleeing'; this.flightT = 0; this.goneGameHours = 0;
    const c = this.centre();
    for (const b of this.birds) {
      if (b.dead) continue;
      // away from the player, fanning out into a loose V
      const p = this.d.player();
      let dx = b.x - p.x, dz = b.z - p.z;
      const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
      b.vx = dx * 11 + b.ox * 0.35; b.vz = dz * 11 + b.oz * 0.35;
      b.parts.root.visible = true;
      void c;
    }
    if (this.phase === 'hunt' && !this.saidFled) {
      this.saidFled = true;
      this.d.say('Volati via! Tornano tra un’ora di gioco, magari da un’altra parte delle saline.', 'Tore');
    }
  }
  /** dev/checks: scare them off, or bring them back now */
  gotoStage(stage: 'hunt' | 'flee' | 'return' | 'kill' | 'carry') {
    if (stage === 'hunt') { this.phase = 'hunt'; this.startedAt = performance.now(); }
    if (stage === 'flee') { this.phase = 'hunt'; this.flee(); }
    if (stage === 'return') { this.goneGameHours = RETURN_GAME_HOURS; }
    if (stage === 'kill') { const b = this.birds.find((x) => !x.dead); if (b) this.kill(b); }
    if (stage === 'carry') { this.gotoStage('kill'); this.phase = 'carry'; }
  }

  update(dt: number) {
    const total = dt * Math.max(1, Math.min(20, this.timeScale));
    const steps = Math.max(1, Math.ceil(total / 0.05));
    for (let i = 0; i < steps; i++) this.step(total / steps);
  }
  private step(dt: number) {
    const p = this.d.player();
    const now = performance.now() / 1000;
    // the return timer runs on the game clock, whatever the phase
    const hours = this.d.gameHours();
    if (this.flock === 'gone' || this.flock === 'fleeing')
      this.goneGameHours += Math.max(0, gameHoursDelta(this.lastGameHours, hours));
    this.lastGameHours = hours;

    this.prompt.hidden = !(this.nearTore() && this.panel.hidden && this.d.canTalk());

    if (this.flock === 'present') {
      const dist = this.flockDist();
      this.alert = dist < ALERT_RANGE;
      const othersClose = this.d.others().some((o) =>
        Math.hypot(o.x - this.centre().x, o.z - this.centre().z) < FLEE_ON_FOOT);
      if (!p.dead && (shouldFlee(dist, p.driving, p.speed) || othersClose)) this.flee();
      else for (const b of this.birds) {
        if (b.dead) continue;
        // slow drift while feeding, a step here and there
        b.heading += Math.sin(now * 0.11 + b.phase) * dt * 0.05;
        b.parts.root.rotation.y = b.heading;
        poseFlamingo(b.parts, this.alert ? 'alert' : 'feed', now, b.phase);
      }
    } else if (this.flock === 'fleeing') {
      this.flightT += dt;
      let allFar = true;
      for (const b of this.birds) {
        if (b.dead) continue;
        b.x += b.vx * dt; b.z += b.vz * dt;
        b.y += Math.min(6, this.flightT * 2.2) * dt;
        b.parts.root.position.set(b.x, b.y, b.z);
        b.parts.root.rotation.y = Math.atan2(-b.vx, -b.vz);
        poseFlamingo(b.parts, 'fly', now, b.phase);
        if (this.flightT < 14) allFar = false;
      }
      if (allFar) {
        this.flock = 'gone';
        for (const b of this.birds) if (!b.dead) b.parts.root.visible = false;
      }
    } else if (this.flock === 'gone') {
      if (this.goneGameHours >= RETURN_GAME_HOURS) {
        this.spot = nextSpot(this.spot);
        this.flock = 'returning'; this.flightT = 0; this.saidFled = false;
        const c = this.centre();
        for (const b of this.birds) {
          if (b.dead && this.body !== b) b.dead = false;   // a replacement joins; a pending body stays put
          if (b.dead) continue;
          b.x = c.x + b.ox * 6; b.z = c.z + b.oz * 6 - 160; b.y = 42;
          b.parts.root.visible = true;
        }
        if (this.phase === 'hunt')
          this.d.say(`Sono tornati, verso ${c.zone}. Piano stavolta.`, 'Tore');
      }
    } else if (this.flock === 'returning') {
      // glide in and land, unless the player is camping the spot: then they circle
      const camping = this.flockDist() < FLEE_DRIVING;
      this.flightT += dt * (camping ? 0.15 : 1);
      const t = Math.min(1, this.flightT / 13);
      const ease = t * t * (3 - 2 * t);
      const c = this.centre();
      for (const b of this.birds) {
        if (b.dead) continue;
        const tx = c.x + b.ox, tz = c.z + b.oz, ty = this.groundY(tx, tz);
        const sx = c.x + b.ox * 6, sz = c.z + b.oz * 6 - 160;
        const x = sx + (tx - sx) * ease, z = sz + (tz - sz) * ease;
        const y = 42 + (ty - 42) * ease + Math.sin(ease * Math.PI) * 4;
        b.x = x; b.y = y; b.z = z;
        b.parts.root.position.set(x, y, z);
        b.parts.root.rotation.y = Math.atan2(-(tx - sx), -(tz - sz)) + (camping ? now * 0.4 : 0);
        poseFlamingo(b.parts, t >= 1 ? 'feed' : 'fly', now, b.phase);
        if (t >= 1) { b.x = tx; b.z = tz; b.y = ty; }
      }
      if (t >= 1) { this.flock = 'present'; this.placeFlock(); }
    }

    // the dead bird: lying where it fell, or on the player's shoulder
    if (this.body) {
      const b = this.body;
      if (this.phase === 'carry') {
        // slung over one shoulder, body folded smaller than life so it reads as
        // carried, not as a pink sail hiding the player
        const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
        const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
        b.x = p.x; b.z = p.z;
        b.parts.root.scale.setScalar(0.62);
        b.parts.root.position.set(p.x + fx * 0.05 + rx * 0.42, p.y - 0.4, p.z + fz * 0.05 + rz * 0.42);
        b.parts.root.rotation.set(0.5, p.yaw + Math.PI / 2, 0);
        b.parts.root.visible = true;
      } else if (b.y > this.groundY(b.x, b.z) + 0.3) {
        b.parts.root.scale.setScalar(1);
        b.y = Math.max(this.groundY(b.x, b.z) + 0.25, b.y - dt * 7);   // fell out of the sky
        b.parts.root.position.set(b.x, b.y, b.z);
      }
      poseFlamingo(b.parts, 'dead', now, b.phase);
    }
    this.hudText();
  }

  private hudText() {
    if (this.phase === 'idle') { this.hud.hidden = true; return; }
    const p = this.d.player();
    let label: string, target: { x: number; z: number } | null = null;
    if (this.phase === 'hunt') {
      if (this.flock === 'gone' || this.flock === 'fleeing') {
        const left = Math.max(0, Math.ceil(RETURN_GAME_HOURS * 60 - this.goneGameHours * 60));
        label = `🦩 Volati via: tornano tra circa ${left} minuti di gioco`;
      } else if (this.alert) {
        label = '🦩 Stormo vicino: piano, spara da lontano';
      } else {
        label = `🦩 Cerca lo stormo verso ${this.centre().zone}`;
        target = this.centre();
      }
    } else if (this.phase === 'pickup' && this.body) {
      label = objectiveLabel('🦩 Raccogli il fenicottero (E)', this.d.touch);
      target = this.body;
    } else {
      label = objectiveLabel('🦩 Porta il fenicottero a Tore (E)', this.d.touch);
      target = TORE;
    }
    this.hud.hidden = false;
    this.hudTextEl.textContent = label;
    if (target && this.phase !== 'hunt') {
      const dist = Math.round(Math.hypot(p.x - target.x, p.z - target.z));
      const deg = Math.round(arrowDeg(p.yaw, p, target));
      this.hudArrow.style.display = ''; this.hudDist.style.display = '';
      this.hudArrow.style.transform = `rotate(${deg}deg)`;
      this.hudDist.textContent = ` ${dist} m`;
    } else { this.hudArrow.style.display = 'none'; this.hudDist.style.display = 'none'; }
  }
}
