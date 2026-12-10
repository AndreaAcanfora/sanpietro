import * as THREE from 'three';

/**
 * Paolino's mission: the car race from the statue to La Caletta.
 *
 * Paolino (npc.ts, in front of the ferry) is the man for car runs. Talk to him (E, or tap the prompt)
 * and he offers the race and shows your best time; accept, take a car to the start by the statue of
 * Carlo Emanuele III, stop in the ring and the countdown runs 3, 2, 1, VIA. Then every checkpoint
 * ring on the beach road — Giunco, Guidi, La Bobba — then straight on to La Caletta,
 * in order, against the clock. The best time is kept in localStorage and Paolino shows it whenever
 * you talk to him.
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

const BEST_KEY = 'sanpietro-race-paolino-best';
export function formatTime(s: number): string {
  const m = Math.floor(s / 60), sec = s - m * 60;
  return `${m}:${sec.toFixed(1).padStart(4, '0')}`;
}
export function loadBest(): number | null {
  try { const v = Number(localStorage.getItem(BEST_KEY)); return v > 0 ? v : null; } catch { return null; }
}
export function saveBest(s: number): boolean {
  const best = loadBest();
  if (best !== null && best <= s) return false;
  try { localStorage.setItem(BEST_KEY, String(s)); } catch { /* private mode */ }
  return true;
}

type Phase = 'idle' | 'toStart' | 'countdown' | 'racing' | 'done';

export interface MissionDeps {
  scene: THREE.Scene;
  /** where Paolino stands */
  npcSpot: () => { x: number; z: number };
  /** the player's place, and whether they are driving (with the car's centre and speed) */
  player: () => { x: number; z: number };
  car: () => { x: number; z: number; speed: number } | null;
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
    const faint = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.35 });
    for (const cp of RACE_ROUTE) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(9, 0.35, 8, 36), faint);
      r.rotation.x = Math.PI / 2;
      r.position.set(cp.x, d.heightAt(cp.x, cp.z) + 1.2, cp.z);
      this.rings.add(r);
    }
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
    this.tools.innerHTML = '<button id="race-restart" title="Riavvia la gara">↻</button>' +
      '<button id="race-cancel" title="Annulla la gara">✕</button>';
    this.tools.querySelector('#race-restart')!.addEventListener('click', () => this.restart());
    this.tools.querySelector('#race-cancel')!.addEventListener('click', () => this.cancel());
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyE' && this.nearNpc && this.panel.hidden) this.talk();
      else if (!this.panel.hidden && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        (this.panel.querySelector('#npc-accept') as HTMLButtonElement | null)?.click();
      }
      if (e.code === 'Escape') this.panel.hidden = true;
    });
  }

  private bestText() {
    const best = loadBest();
    return best === null ? 'Nessun tempo registrato: sii il primo a farlo.' : `🏆 Tempo migliore: <b>${formatTime(best)}</b>`;
  }

  private talk() {
    if (document.pointerLockElement) document.exitPointerLock();   // mouse back, to click Accetta (or Enter)
    const racing = this.phase === 'racing' || this.phase === 'countdown' || this.phase === 'toStart';
    this.panel.innerHTML =
      `<h3>Paolino</h3>` +
      `<p>«Oh, uno che sa guidare! Io mi occupo dei giri in macchina: ti va una <b>gara</b>? ` +
      `Parti dalla <b>statua</b> in piazza Carlo Emanuele, prendi tutti i <b>checkpoint</b> sulla strada ` +
      `e arrivi a <b>La Caletta</b> nel minor tempo possibile. Al via conto io: tre, due, uno…»</p>` +
      `<p>${this.bestText()}</p>` +
      `<div class="row"><button id="npc-accept">${racing ? 'Ricomincia la gara' : 'Accetta la gara 🏁'} (Invio)</button>` +
      `<button id="npc-close">Chiudi</button></div>`;
    this.panel.hidden = false;
    this.panel.querySelector('#npc-close')!.addEventListener('click', () => { this.panel.hidden = true; });
    this.panel.querySelector('#npc-accept')!.addEventListener('click', () => {
      this.panel.hidden = true;
      this.next = 0; this.time = 0;
      this.showTarget(RACE_START);
      const cp = RACE_ROUTE[0];
      const yaw = Math.atan2(-(cp.x - RACE_START.x), -(cp.z - RACE_START.z));
      this.rings.visible = true;
      if (this.d.startCar(RACE_START.x, RACE_START.z, yaw)) {
        this.phase = 'countdown'; this.count = 3.999; this.navNext();
      } else {
        this.phase = 'toStart';
        this.say('🏁 Gara accettata: prendi una macchina e fermati nel cerchio giallo alla statua');
      }
    });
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
    const cp = RACE_ROUTE[this.next];
    if (cp) this.d.navTo(cp.x, cp.z, this.next >= RACE_ROUTE.length - 1 ? 'La Caletta' : `Checkpoint ${this.next + 1}`);
  }

  update(dt: number) {
    const p = this.d.player(), npc = this.d.npcSpot(), car = this.d.car();
    this.nearNpc = Math.hypot(p.x - npc.x, p.z - npc.z) < 5.5 && !car;
    this.prompt.hidden = !this.nearNpc || !this.panel.hidden;
    this.tools.hidden = this.phase === 'idle' || this.phase === 'done';
    if (this.ring.visible) this.ring.rotation.z += dt * 0.8;

    if (this.phase === 'toStart') {
      if (car && Math.hypot(car.x - RACE_START.x, car.z - RACE_START.z) < 16 && Math.abs(car.speed) < 2) {
        this.phase = 'countdown'; this.count = 3.999;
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
      if (this.count <= -0.8) {
        this.big.hidden = true;
        this.phase = 'racing'; this.time = 0; this.next = 0; this.prevCar = null;
        this.showTarget(RACE_ROUTE[0]); this.navNext();
      }
    } else if (this.phase === 'racing') {
      this.time += dt;
      const cp = RACE_ROUTE[this.next];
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
        this.next++;
        if (this.next >= RACE_ROUTE.length) { this.finish(); return; }
        this.showTarget(RACE_ROUTE[this.next]); this.navNext();
      }
      const target = RACE_ROUTE[this.next];
      this.say(`⏱️ <b>${formatTime(this.time)}</b> · checkpoint ${this.next}/${RACE_ROUTE.length} · ` +
        `${Math.round(Math.hypot(at.x - target.x, at.z - target.z))} m` +
        (car ? '' : ' · torna in macchina!'));
    }
  }

  /** ↻: back to the start with the car, countdown again; ✕: give up, the car stays where it is */
  private restart() {
    const cp = RACE_ROUTE[0];
    const yaw = Math.atan2(-(cp.x - RACE_START.x), -(cp.z - RACE_START.z));
    if (!this.d.restartCar(RACE_START.x, RACE_START.z, yaw)) {
      this.say('🏁 Prendi una macchina e fermati nel cerchio giallo alla statua');
      this.phase = 'toStart'; this.showTarget(RACE_START);
      return;
    }
    this.phase = 'countdown'; this.count = 3.999; this.next = 0; this.time = 0; this.prevCar = null;
    this.rings.visible = true;
    this.showTarget(RACE_START); this.navNext();
  }
  private cancel() {
    this.phase = 'idle'; this.big.hidden = true; this.hud.hidden = true; this.hideTarget();
    this.rings.visible = false; this.d.navOff();
  }

  private finish() {
    this.phase = 'done';
    this.hideTarget(); this.rings.visible = false; this.d.navOff();
    const record = saveBest(this.time);
    const best = loadBest();
    this.big.hidden = false;
    this.big.textContent = `🏁 ${formatTime(this.time)}`;
    setTimeout(() => { this.big.hidden = true; }, 4000);
    this.say(`🏁 Arrivato a La Caletta in <b>${formatTime(this.time)}</b>` +
      (record ? ' · 🏆 nuovo tempo migliore!' : ` · tempo migliore ${best !== null ? formatTime(best) : ''}`) +
      ' · torna da Paolino al traghetto');
    setTimeout(() => { if (this.phase === 'done') { this.phase = 'idle'; this.hud.hidden = true; } }, 12000);
  }
}
