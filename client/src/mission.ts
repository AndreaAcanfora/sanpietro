import * as THREE from 'three';
import { formatDelta, GhostRecorder, ghostAt, loadGhost, saveGhost, splitDelta, type GhostRun } from './ghost';

/**
 * Paolino's mission: the car race from the statue to La Caletta.
 *
 * Paolino (npc.ts, in front of the ferry) is the man for car runs. Talk to him (E, or tap the prompt)
 * and he offers the race and shows your best time; accept, take a car to the start by the statue of
 * Carlo Emanuele III, stop in the ring and the countdown runs 3, 2, 1, VIA. Then every checkpoint
 * ring on the beach road — Giunco, Guidi, La Bobba — then straight on to La Caletta,
 * in order, against the clock. The best time is kept in localStorage and Paolino shows it whenever
 * you talk to him.
 *
 * Racing against yourself (ghost.ts): your best run drives beside you as a see-through car, and every checkpoint shows
 * how far ahead or behind it you are. Off the road, in the sea or stuck: R (or ⟲) puts the car back on the last
 * checkpoint, facing the next; in the sea it goes back by itself. The countdown beeps.
 */

export interface Checkpoint { x: number; z: number; name?: string }

/** the start, on the road beside the statue (Piazza Carlo Emanuele III) */
export const RACE_START: Checkpoint = { x: 3429.2, z: -614.4, name: 'Statua di Carlo Emanuele III' };
/** the beach road (via delle spiagge): Giunco, Guidi, La Bobba, then straight on to La Caletta, about every 300 m, on the coastal road itself east of the salt pans */
export const RACE_CHECKPOINTS: Checkpoint[] = [
  { x: 3428.0, z: -307.2 }, { x: 3604.4, z: -50.0 }, { x: 3655.7, z: 231.0 }, { x: 3487.6, z: 498.1 },
  { x: 3445.2, z: 804.3 }, { x: 3308.3, z: 1077.6 }, { x: 3159.9, z: 1338.6 }, { x: 3140.2, z: 1658.4 },
  { x: 3113.3, z: 1985.3 }, { x: 3216.3, z: 2276.6 }, { x: 3334.9, z: 2575.7 }, { x: 3313.5, z: 2873.4 },
  { x: 3291.7, z: 3186.9 }, { x: 3186.6, z: 3463.8 }, { x: 2923.9, z: 3574.7 }, { x: 2634.6, z: 3717.1 },
  { x: 2453.9, z: 3979.5 }, { x: 2246.7, z: 4215.7 }, { x: 2092.4, z: 4503.0 }, { x: 1976.1, z: 4652.5 },
  { x: 1823.2, z: 4692.3 }, { x: 1543.8, z: 4566.9 }, { x: 1289.8, z: 4375.7 }, { x: 1014.9, z: 4219.6 },
  { x: 764.1, z: 4040.3 }, { x: 536.7, z: 3846.2 }, { x: 309.1, z: 3639.6 }, { x: 95.5, z: 3396.6 },
  { x: -152.6, z: 3204.5 }, { x: -356.8, z: 2956.7 }, { x: -535.4, z: 2708.5 }, { x: -708.8, z: 2474.3 },
];
export const RACE_FINISH: Checkpoint = { x: -772.9, z: 2407.3, name: 'La Caletta' };
export const RACE_ROUTE: Checkpoint[] = [...RACE_CHECKPOINTS, RACE_FINISH];

export interface Race { id: string; name: string; dest: string; km: string; route: Checkpoint[] }
const cps = (pts: [number, number][]): Checkpoint[] => pts.map(([x, z]) => ({ x, z }));
/** Paolino's races, all from the statue; routes computed on the car nav graph, checkpoints ~every 300 m */
export const RACES: Race[] = [
  { id: 'giunco', name: 'Statua → Giunco', dest: 'il Giunco', km: '3,2 km', route: [...cps([
    [3421.3,-324.9],[3583.7,-75.4],[3673.5,206.3],[3498.7,473.4],[3459.8,773],[3324.9,1049.1],
    [3159.9,1338.6],[3140.2,1658.4],[3203.2,1851.5]]), { x: 3523.7, z: 1757.7, name: 'Giunco' }] },
  { id: 'guidi', name: 'Statua → Guidi', dest: 'Guidi', km: '6,0 km', route: [...cps([
    [3421.3,-324.9],[3583.7,-75.4],[3673.5,206.3],[3498.7,473.4],[3459.8,773],[3324.9,1049.1],
    [3159.9,1338.6],[3140.2,1658.4],[3113.3,1985.3],[3216.3,2276.6],[3334.9,2575.7],[3313.5,2873.4],
    [3291.7,3186.9],[3186.6,3463.8],[2923.9,3574.7],[2634.6,3717.1],[2453.9,3979.5],[2282.4,4207.5]]),
    { x: 2480.9, z: 4373.1, name: 'Guidi' }] },
  { id: 'caletta', name: 'Statua → La Caletta', dest: 'La Caletta', km: '10,8 km', route: RACE_ROUTE },
  { id: 'faro', name: 'Statua → Faro', dest: 'il faro di Capo Sandalo', km: '11,0 km', route: [...cps([
    [3157.6,-609.8],[2985.5,-764.9],[2720,-810],[2523.5,-894.1],[2321,-957.6],[2167,-684.3],
    [2175.4,-418.9],[1919.6,-382.5],[1665.5,-382.3],[1497.2,-186.8],[1430.9,-294],[1262.2,-561.2],
    [955.8,-629.6],[646.6,-596],[332,-609],[21.1,-647.2],[-216.2,-843.3],[-416.3,-842.4],
    [-603.4,-583.2],[-804.2,-658.2],[-999.8,-887],[-1316,-785.6],[-1618.7,-762.1],[-1806.1,-991.1],
    [-2092.4,-1128.2],[-2383.5,-1245.3],[-2668.9,-1259.3],[-2925.8,-1236.8],[-3031.5,-1051.6],
    [-3212,-1278.6],[-3309.1,-1575.2],[-3462.2,-1516],[-3480.8,-1283.2],[-3601.1,-1075.1]]),
    { x: -3676.4, z: -901.7, name: 'Faro di Capo Sandalo' }] },
  { id: 'punta', name: 'Statua → La Punta', dest: 'La Punta', km: '5,3 km', route: [...cps([
    [3541.8,-907.4],[3420.4,-1164.6],[3295.1,-1420.8],[3218.4,-1724.2],[3178.7,-2036.5],
    [2992.1,-2260.1],[2945.8,-2471],[2814.8,-2723.7],[2730.6,-3012.8],[2804.4,-3298.3],
    [2877.9,-3617.8],[2947.2,-3928.2],[3065.8,-4211.1],[3191.3,-4507.4],[3320.9,-4777],
    [3354.9,-5076.8]]), { x: 3508.3, z: -5141.6, name: 'La Punta' }] },
];

/** where R puts the car back: on the last checkpoint passed (the start before the first), facing the next one */
export function respawnAt(route: Checkpoint[], next: number): { x: number; z: number; yaw: number } {
  const from = next > 0 ? route[next - 1] : RACE_START, to = route[Math.min(next, route.length - 1)];
  return { x: from.x, z: from.z, yaw: Math.atan2(-(to.x - from.x), -(to.z - from.z)) };
}
/** past the next checkpoint without going through it: the one after is nearer, and this one well behind (60 m) */
export function missedCheckpoint(at: { x: number; z: number }, route: Checkpoint[], next: number): boolean {
  const cp = route[next], after = route[next + 1];
  if (!cp || !after) return false;
  const d = Math.hypot(at.x - cp.x, at.z - cp.z);
  return d > 60 && Math.hypot(at.x - after.x, at.z - after.z) < d;
}

const BEST_KEY = 'sanpietro-race-paolino-best';
export function formatTime(s: number): string {
  const m = Math.floor(s / 60), sec = s - m * 60;
  return `${m}:${sec.toFixed(1).padStart(4, '0')}`;
}
const bestKey = (id: string) => id === 'caletta' ? BEST_KEY : `${BEST_KEY}-${id}`;
export function loadBest(id = 'caletta'): number | null {
  try { const v = Number(localStorage.getItem(bestKey(id))); return v > 0 ? v : null; } catch { return null; }
}
export function saveBest(s: number, id = 'caletta'): boolean {
  const best = loadBest(id);
  if (best !== null && best <= s) return false;
  try { localStorage.setItem(bestKey(id), String(s)); } catch { /* private mode */ }
  return true;
}

type Phase = 'idle' | 'toStart' | 'countdown' | 'racing' | 'done';

export interface MissionDeps {
  scene: THREE.Scene;
  /** where Paolino stands */
  npcSpot: () => { x: number; z: number };
  /** the player's place, and whether they are driving (with the car's centre and speed) */
  player: () => { x: number; z: number };
  car: () => { x: number; z: number; speed: number; y?: number; yaw?: number; sunk?: boolean } | null;
  /** a see-through copy of the car being driven, for the ghost (null on foot) */
  ghostModel?: () => THREE.Object3D | null;
  heightAt: (x: number, z: number) => number;
  /** put the driven car back at the start, facing the first checkpoint */
  restartCar: (x: number, z: number, yaw: number) => boolean;
  /** accepting the race puts you straight in a car at the start */
  startCar: (x: number, z: number, yaw: number) => boolean;
  /** ground navigator line to a point (autopilot blocked while racing), and off again */
  navTo: (x: number, z: number, name: string) => void;
  navOff: () => void;
}

export class RaceMission {
  private phase: Phase = 'idle';
  private next = 0;
  private time = 0;
  private count = 0;
  private nearNpc = false;
  private readonly ring: THREE.Mesh;
  private readonly beam: THREE.Mesh;
  private readonly prompt: HTMLButtonElement;
  private readonly panel: HTMLDivElement;
  private readonly hud: HTMLDivElement;
  private readonly big: HTMLDivElement;
  private readonly tools: HTMLDivElement;
  private readonly rings: THREE.Group;
  private prevCar: { x: number; z: number } | null = null;
  private race: Race = RACES[2];
  /** this run, and the best one to race against (ghost.ts) */
  private rec = new GhostRecorder();
  private best: GhostRun | null = null;
  private ghost: THREE.Object3D | null = null;
  private readonly split: HTMLDivElement;
  private splitT = 0;
  private wetT = 0;
  private beeps?: AudioContext;
  private beeped = 0;

  constructor(private d: MissionDeps) {
    const ringGeo = new THREE.TorusGeometry(9, 0.45, 10, 40);
    this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9 }));
    this.ring.rotation.x = Math.PI / 2;
    this.ring.visible = false;
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.6, 60, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
    this.beam.visible = false;
    d.scene.add(this.ring, this.beam);
    this.rings = new THREE.Group();
    this.rings.visible = false;
    d.scene.add(this.rings);

    const mk = (id: string) => { const el = document.createElement('div'); el.id = id; el.hidden = true; document.body.appendChild(el); return el; };
    this.prompt = document.createElement('button');
    this.prompt.id = 'npc-prompt'; this.prompt.hidden = true;
    this.prompt.textContent = matchMedia('(pointer: coarse)').matches ? '💬 Parla con Paolino' : '💬 Premi E per parlare con Paolino';
    this.prompt.onclick = () => this.talk();
    document.body.appendChild(this.prompt);
    this.panel = mk('npc-panel');
    this.hud = mk('race-hud');
    this.big = mk('race-big');
    this.tools = mk('race-tools');
    this.split = mk('race-split');
    this.tools.innerHTML = '<button id="race-respawn" title="Torna sull\'ultimo checkpoint (R)">⟲</button>' +
      '<button id="race-restart" title="Riavvia la gara">↻</button>' +
      '<button id="race-cancel" title="Annulla la gara">✕</button>';
    this.tools.querySelector('#race-respawn')!.addEventListener('click', () => this.respawn());
    this.tools.querySelector('#race-restart')!.addEventListener('click', () => this.restart());
    this.tools.querySelector('#race-cancel')!.addEventListener('click', () => this.cancel());
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyE' && this.nearNpc && this.panel.hidden) this.talk();
      else if (!this.panel.hidden && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        (this.panel.querySelector('[data-race="caletta"]') as HTMLButtonElement | null)?.click();
      }
      if (e.code === 'Escape') this.panel.hidden = true;
    });
  }

  private get route() { return this.race.route; }
  private buildRings() {
    this.rings.clear();
    const faint = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.35 });
    for (const cp of this.route) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(9, 0.35, 8, 36), faint);
      r.rotation.x = Math.PI / 2;
      r.position.set(cp.x, this.d.heightAt(cp.x, cp.z) + 1.2, cp.z);
      this.rings.add(r);
    }
  }
  private bestText() {
    const best = loadBest(this.race.id);
    return best === null ? 'Nessun tempo registrato: sii il primo a farlo.' : `🏆 Tempo migliore: <b>${formatTime(best)}</b>`;
  }

  private talk() {
    if (document.pointerLockElement) document.exitPointerLock();   // mouse back, to click a race (or Enter)
    const racing = this.phase === 'racing' || this.phase === 'countdown' || this.phase === 'toStart';
    const rows = RACES.map((r) => {
      const best = loadBest(r.id);
      return `<button class="race-pick" data-race="${r.id}">🏁 <b>${r.name}</b> · ${r.km}` +
        (best !== null ? ` · 🏆 ${formatTime(best)}` : '') + `</button>`;
    }).join('');
    this.panel.innerHTML =
      `<h3>Paolino</h3>` +
      `<p>«Oh, uno che sa guidare! Io mi occupo dei giri in macchina: scegli la <b>gara</b>. ` +
      `Parti dalla <b>statua</b> in piazza Carlo Emanuele, prendi tutti i <b>checkpoint</b> sulla strada ` +
      `e arrivi nel minor tempo possibile. Al via conto io: tre, due, uno…»</p>` +
      `<div class="races">${rows}</div>` +
      (racing ? `<p>Gara in corso: ${this.race.name}. ${this.bestText()}</p>` : '') +
      `<div class="row"><button id="npc-close">Chiudi</button></div>`;
    this.panel.hidden = false;
    this.panel.querySelector('#npc-close')!.addEventListener('click', () => { this.panel.hidden = true; });
    this.panel.querySelectorAll('.race-pick').forEach((b) => b.addEventListener('click', () => this.start((b as HTMLElement).dataset.race ?? 'caletta')));
  }

  /** a race picked: straight into a car at the start and the countdown, or told to take one there */
  start(id: string) {
    this.race = RACES.find((r) => r.id === id) ?? RACES[2];
    this.best = loadGhost(this.race.id);
    this.panel.hidden = true;
    this.next = 0; this.time = 0; this.beeped = 0;
    this.buildRings();
    this.showTarget(RACE_START);
    const cp = this.route[0];
    const yaw = Math.atan2(-(cp.x - RACE_START.x), -(cp.z - RACE_START.z));
    this.rings.visible = true;
    if (this.d.startCar(RACE_START.x, RACE_START.z, yaw)) {
      this.phase = 'countdown'; this.count = 2.999; this.navNext();
    } else {
      this.phase = 'toStart';
      this.say(`🏁 Gara ${this.race.name} accettata: prendi una macchina e fermati nel cerchio giallo alla statua`);
    }
  }

  private say(text: string) {
    this.hud.innerHTML = text;
    this.hud.hidden = false;
  }

  private showTarget(cp: Checkpoint) {
    const y = this.d.heightAt(cp.x, cp.z);
    this.ring.position.set(cp.x, y + 1.2, cp.z);
    this.beam.position.set(cp.x, y + 30, cp.z);
    this.ring.visible = this.beam.visible = true;
  }

  private hideTarget() { this.ring.visible = this.beam.visible = false; }
  private navNext() {
    const cp = this.route[this.next];
    if (cp) this.d.navTo(cp.x, cp.z, this.next >= this.route.length - 1 ? this.race.dest : `Checkpoint ${this.next + 1}`);
  }

  update(dt: number) {
    const p = this.d.player(), npc = this.d.npcSpot(), car = this.d.car();
    this.nearNpc = Math.hypot(p.x - npc.x, p.z - npc.z) < 5.5 && !car;
    this.prompt.hidden = !this.nearNpc || !this.panel.hidden;
    this.tools.hidden = this.phase === 'idle' || this.phase === 'done';
    if (this.ring.visible) this.ring.rotation.z += dt * 0.8;

    if (this.phase === 'toStart') {
      if (car && Math.hypot(car.x - RACE_START.x, car.z - RACE_START.z) < 16 && Math.abs(car.speed) < 2) {
        this.phase = 'countdown'; this.count = 2.999;
      } else {
        const dist = Math.round(Math.hypot(p.x - RACE_START.x, p.z - RACE_START.z));
        this.say(`🏁 Vai alla statua in macchina e fermati nel cerchio giallo · ${dist} m`);
      }
    } else if (this.phase === 'countdown') {
      if (!car || Math.hypot(car.x - RACE_START.x, car.z - RACE_START.z) >= 20) {
        this.phase = 'toStart'; this.big.hidden = true;
        this.say('🏁 Torna nel cerchio giallo alla statua e fermati');
        return;
      }
      this.count -= dt;
      const n = Math.ceil(this.count);
      this.big.hidden = false;
      this.big.textContent = this.count > 0 ? String(n) : 'VIA! 🏁';
      // a beep on 3, 2, 1, a higher one on VIA
      const say = this.count > 0 ? n : 0;
      if (say !== this.beeped && say <= 3) { this.beeped = say; this.beep(say > 0 ? 660 : 1320, say > 0 ? 0.12 : 0.35); }
      if (this.count <= -0.8) {
        this.big.hidden = true;
        this.phase = 'racing'; this.time = 0; this.next = 0; this.prevCar = null;
        this.rec = new GhostRecorder();
        this.showGhost();
        this.showTarget(this.route[0]); this.navNext();
      }
    } else if (this.phase === 'racing') {
      this.time += dt;
      if (car && car.y !== undefined && car.yaw !== undefined) this.rec.sample(this.time, { x: car.x, y: car.y, z: car.z, yaw: car.yaw });
      this.moveGhost();
      // in the sea: back on the route by itself after a moment
      this.wetT = car?.sunk ? this.wetT + dt : 0;
      if (this.wetT > 1.2) { this.wetT = 0; this.respawn(); }
      const cp = this.route[this.next];
      const at = car ?? p;
      const dist = Math.hypot(at.x - cp.x, at.z - cp.z);
      let passed = dist < 32;
      if (car && this.prevCar && !passed) {
        const ax = this.prevCar.x, az = this.prevCar.z, bx = car.x - ax, bz = car.z - az;
        const len2 = bx * bx + bz * bz;
        const s = len2 > 0 ? Math.max(0, Math.min(1, ((cp.x - ax) * bx + (cp.z - az) * bz) / len2)) : 0;
        passed = Math.hypot(cp.x - (ax + bx * s), cp.z - (az + bz * s)) < 32;
      }
      if (car) this.prevCar = { x: car.x, z: car.z };
      if (car && passed) {
        this.rec.split(this.time);
        this.showSplit(splitDelta(this.best, this.next, this.time));
        this.next++;
        if (this.next >= this.route.length) { this.finish(); return; }
        this.showTarget(this.route[this.next]); this.navNext();
      }
      const target = this.route[this.next];
      const d = Math.hypot(at.x - target.x, at.z - target.z);
      const missed = missedCheckpoint(at, this.route, this.next);
      this.say(`⏱️ <b>${formatTime(this.time)}</b> · checkpoint ${this.next}/${this.route.length} · ` +
        `${Math.round(d)} m` +
        (car ? (missed ? ' · ↩️ checkpoint mancato: torna indietro o premi <b>R</b>' : '') : ' · torna in macchina!'));
      if (this.splitT > 0 && (this.splitT -= dt) <= 0) this.split.hidden = true;
    }
  }

  /** ↻: back to the start with the car, countdown again; ✕: give up, the car stays where it is */
  private restart() {
    const cp = this.route[0];
    const yaw = Math.atan2(-(cp.x - RACE_START.x), -(cp.z - RACE_START.z));
    if (!this.d.restartCar(RACE_START.x, RACE_START.z, yaw)) {
      this.say('🏁 Prendi una macchina e fermati nel cerchio giallo alla statua');
      this.phase = 'toStart'; this.showTarget(RACE_START);
      return;
    }
    this.phase = 'countdown'; this.count = 2.999; this.next = 0; this.time = 0; this.prevCar = null; this.beeped = 0;
    this.hideGhost(); this.split.hidden = true;
    this.rings.visible = true;
    this.showTarget(RACE_START); this.navNext();
  }
  private cancel() {
    this.hideGhost(); this.split.hidden = true;
    this.phase = 'idle'; this.big.hidden = true; this.hud.hidden = true; this.hideTarget();
    this.rings.visible = false; this.d.navOff();
  }

  /**
   * R or ⟲: the car back on the route, stopped, on the last checkpoint passed (the start before the first), facing the
   * next one. The clock runs on: the time lost is the price.
   */
  respawn(): boolean {
    if (this.phase !== 'racing') return false;
    const p = respawnAt(this.route, this.next);
    if (!this.d.restartCar(p.x, p.z, p.yaw)) return false;
    this.prevCar = null;
    return true;
  }

  private beep(f: number, dur: number) {
    try {
      const AC = (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
      if (!AC) return;
      this.beeps ??= new AC();
      const c = this.beeps, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
      o.type = 'square'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch { /* no sound: the numbers are on screen */ }
  }

  /** ahead of (green) or behind (red) the best run at this checkpoint, for a few seconds */
  private showSplit(d: number | undefined) {
    if (d === undefined) return;
    this.split.textContent = formatDelta(d);
    this.split.className = d < 0 ? 'ahead' : 'behind';
    this.split.hidden = false;
    this.splitT = 2.5;
  }

  private showGhost() {
    this.hideGhost();
    if (!this.best || !this.d.ghostModel) return;
    this.ghost = this.d.ghostModel();
    if (this.ghost) { this.ghost.visible = false; this.d.scene.add(this.ghost); }
  }
  private moveGhost() {
    if (!this.ghost || !this.best) return;
    const p = ghostAt(this.best, this.time);
    this.ghost.visible = !!p;
    if (p) { this.ghost.position.set(p.x, p.y, p.z); this.ghost.rotation.set(0, p.yaw, 0); }
  }
  private hideGhost() {
    if (!this.ghost) return;
    this.d.scene.remove(this.ghost);
    this.ghost = null;
  }

  private finish() {
    this.phase = 'done';
    this.hideTarget(); this.rings.visible = false; this.d.navOff();
    this.hideGhost();
    const before = loadBest(this.race.id);
    const record = saveBest(this.time, this.race.id);
    if (record) saveGhost(this.race.id, this.rec.run(this.time));
    const best = loadBest(this.race.id);
    this.big.hidden = false;
    this.big.textContent = `🏁 ${formatTime(this.time)}`;
    setTimeout(() => { this.big.hidden = true; }, 4000);
    this.say(`🏁 Arrivato a ${this.race.dest} in <b>${formatTime(this.time)}</b>` +
      (record ? ` · 🏆 nuovo tempo migliore!${before !== null ? ` (${formatDelta(this.time - before)})` : ''}`
        : ` · tempo migliore ${best !== null ? formatTime(best) : ''} (${formatDelta(this.time - (best ?? this.time))})`) +
      ' · torna da Paolino al traghetto');
    setTimeout(() => { if (this.phase === 'done') { this.phase = 'idle'; this.hud.hidden = true; } }, 12000);
  }
}
