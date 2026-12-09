import * as THREE from 'three';

/**
 * Paolino's mission: the car race from the statue to La Caletta.
 *
 * Paolino (npc.ts, in front of the ferry) is the man for car runs. Talk to him (E, or tap the prompt)
 * and he offers the race and shows your best time; accept, take a car to the start by the statue of
 * Carlo Emanuele III, stop in the ring and the countdown runs 3, 2, 1, VIA. Then every checkpoint
 * ring on the road to La Caletta (SP103, then SP102, the route the navigator itself would take),
 * in order, against the clock. The best time is kept in localStorage and Paolino shows it whenever
 * you talk to him.
 */

export interface Checkpoint { x: number; z: number; name: string }

/** the start, on the road beside the statue (Piazza Carlo Emanuele III) */
export const RACE_START: Checkpoint = { x: 3429.2, z: -614.4, name: 'Statua di Carlo Emanuele III' };
/** on the road to La Caletta, about every 650 m (nav.json route: Via Roma, Berlinguer, SP103, SP102) */
export const RACE_CHECKPOINTS: Checkpoint[] = [
  { x: 3108.8, z: -182.4, name: 'Via Enrico Berlinguer' },
  { x: 2845.4, z: 433.8, name: 'SP103' },
  { x: 2705.9, z: 1076.7, name: 'SP103' },
  { x: 2408.8, z: 1587.3, name: 'SP102' },
  { x: 1835.5, z: 1887.2, name: 'SP102' },
  { x: 1356.7, z: 2220.3, name: 'SP102' },
  { x: 776.6, z: 2329.8, name: 'SP102' },
  { x: 160.9, z: 2193.6, name: 'SP102' },
  { x: -169.0, z: 2505.5, name: 'SP102' },
  { x: -510.8, z: 2769.1, name: 'SP102' },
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

    const mk = (id: string) => { const el = document.createElement('div'); el.id = id; el.hidden = true; document.body.appendChild(el); return el; };
    this.prompt = document.createElement('button');
    this.prompt.id = 'npc-prompt'; this.prompt.hidden = true;
    this.prompt.textContent = '💬 Parla con Paolino';
    this.prompt.onclick = () => this.talk();
    document.body.appendChild(this.prompt);
    this.panel = mk('npc-panel');
    this.hud = mk('race-hud');
    this.big = mk('race-big');
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyE' && this.nearNpc && this.panel.hidden) this.talk();
      if (e.code === 'Escape') this.panel.hidden = true;
    });
  }

  private bestText() {
    const best = loadBest();
    return best === null ? 'Nessun tempo registrato: sii il primo a farlo.' : `🏆 Tempo migliore: <b>${formatTime(best)}</b>`;
  }

  private talk() {
    const racing = this.phase === 'racing' || this.phase === 'countdown' || this.phase === 'toStart';
    this.panel.innerHTML =
      `<h3>Paolino</h3>` +
      `<p>«Oh, uno che sa guidare! Io mi occupo dei giri in macchina: ti va una <b>gara</b>? ` +
      `Parti dalla <b>statua</b> in piazza Carlo Emanuele, prendi tutti i <b>checkpoint</b> sulla strada ` +
      `e arrivi a <b>La Caletta</b> nel minor tempo possibile. Al via conto io: tre, due, uno…»</p>` +
      `<p>${this.bestText()}</p>` +
      `<div class="row"><button id="npc-accept">${racing ? 'Ricomincia la gara' : 'Accetta la gara 🏁'}</button>` +
      `<button id="npc-close">Chiudi</button></div>`;
    this.panel.hidden = false;
    this.panel.querySelector('#npc-close')!.addEventListener('click', () => { this.panel.hidden = true; });
    this.panel.querySelector('#npc-accept')!.addEventListener('click', () => {
      this.panel.hidden = true;
      this.phase = 'toStart'; this.next = 0; this.time = 0;
      this.showTarget(RACE_START);
      this.say('🏁 Gara accettata: prendi una macchina e fermati nel cerchio giallo alla statua');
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

  update(dt: number) {
    const p = this.d.player(), npc = this.d.npcSpot(), car = this.d.car();
    this.nearNpc = Math.hypot(p.x - npc.x, p.z - npc.z) < 3.5 && !car;
    this.prompt.hidden = !this.nearNpc || !this.panel.hidden;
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
        this.phase = 'racing'; this.time = 0; this.next = 0;
        this.showTarget(RACE_ROUTE[0]);
      }
    } else if (this.phase === 'racing') {
      this.time += dt;
      const cp = RACE_ROUTE[this.next];
      const at = car ?? p;
      const dist = Math.hypot(at.x - cp.x, at.z - cp.z);
      if (car && dist < 24) {
        this.next++;
        if (this.next >= RACE_ROUTE.length) { this.finish(); return; }
        this.showTarget(RACE_ROUTE[this.next]);
      }
      const target = RACE_ROUTE[this.next];
      this.say(`⏱️ <b>${formatTime(this.time)}</b> · checkpoint ${this.next}/${RACE_ROUTE.length} · ` +
        `${target.name} ${Math.round(Math.hypot(at.x - target.x, at.z - target.z))} m` +
        (car ? '' : ' · torna in macchina!'));
    }
  }

  private finish() {
    this.phase = 'done';
    this.hideTarget();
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
