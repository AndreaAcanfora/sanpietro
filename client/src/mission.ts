import * as THREE from 'three';
import { formatDelta, GhostRecorder, ghostAt, loadGhost, saveGhost, splitDelta, type GhostRun } from './ghost';
import { RACE_CARS, RACE_START, RACES, type Checkpoint, type Race, type RaceCar } from './races';
import { cleanRallyView, gridSpot, standings, type Boards, type RallyMember, type RallyView } from './racenet';
import { audioOut } from './audiosettings';
export { RACE_CARS, RACE_CHECKPOINTS, RACE_FINISH, RACE_ROUTE, RACE_START, RACES, type Checkpoint, type Race, type RaceCar } from './races';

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
 *
 * With the others (racenet.ts, through the server): every finished race goes on the shared leaderboard, whose top
 * three Paolino shows under each race; a new first place is told to everybody. A group race is opened at Paolino (👥),
 * the others join it from his panel or from the invitation shown to everybody, its host starts it, and everybody is put
 * on the grid at the statue with the same countdown; the race line shows your place, and the arrivals are listed.
 */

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

/** a player's name in HTML */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const raceName = (id: string) => RACES.find((r) => r.id === id)?.name ?? id;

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

/** the car picked in Paolino's panel for the races (RACE_CARS), kept between sessions; the coupé when none was */
const CAR_KEY = 'sanpietro-race-car';
export function loadRaceCar(): RaceCar {
  let kind: string | null = null;
  try { kind = localStorage.getItem(CAR_KEY); } catch { /* private mode */ }
  return RACE_CARS.find((c) => c.kind === kind) ?? RACE_CARS[0];
}
export function saveRaceCar(kind: string) {
  if (!RACE_CARS.some((c) => c.kind === kind)) return;
  try { localStorage.setItem(CAR_KEY, kind); } catch { /* private mode */ }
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
  restartCar: (x: number, z: number, yaw: number, fresh?: boolean) => boolean;
  /** accepting the race puts you straight in a car at the start: Paolino's of the class picked (RACE_CARS) */
  startCar: (x: number, z: number, yaw: number, kind: string) => boolean;
  /** a race car picked in the panel: its model loaded now, so it is ready at the start */
  preloadCar?: (kind: string) => void;
  /** ground navigator line to a point (autopilot blocked while racing), and off again */
  navTo: (x: number, z: number, name: string) => void;
  navOff: () => void;
  /** the server (sync.ts), when connected: our id, the leaderboard, the group races */
  net?: { id: () => string; online: () => boolean; lap: (race: string, time: number) => void; askBoards: () => void; rally: (m: Record<string, unknown>) => void };
  /** main.ts: the pause card stays away while Paolino's panel is open (it releases the pointer
   *  to click a race, and that release would otherwise look like Escape), the editor turns off,
   *  and closing back into the game locks the pointer again. Announced before the release. */
  onPanelChange?: (open: boolean, backToGame?: boolean) => void;
  /** main.ts: no talking while the pause card, the map or the chat owns the keyboard */
  canTalk?: () => boolean;
  /** touch controls: the ⟲ ↻ ✕ icons are tappable there; on desktop the pointer is locked
   *  in the game, so the icons could never be clicked and the pause menu's Gara tab has them */
  touch?: boolean;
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
  private bigT = 0;
  private beeped = 0;
  /** the shared leaderboards, the open group races, ours, and its field while racing */
  private boardsSeen: Boards = {};
  private open: RallyView[] = [];
  private group: RallyView | null = null;
  private field: RallyMember[] = [];
  /** racing in a group: the grid is wider than the start's ring */
  private grouped = false;
  private readonly lobby: HTMLDivElement;
  private readonly news: HTMLDivElement;
  private readonly results: HTMLDivElement;
  private newsT = 0;
  private invited = new Set<string>();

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
    this.lobby = mk('race-lobby');
    this.news = mk('race-news');
    this.results = mk('race-results');
    this.tools.innerHTML = '<button id="race-respawn" title="Torna sull\'ultimo checkpoint (R)">⟲</button>' +
      '<button id="race-restart" title="Riavvia la gara">↻</button>' +
      '<button id="race-cancel" title="Annulla la gara">✕</button>';
    this.tools.querySelector('#race-respawn')!.addEventListener('click', () => this.respawn());
    this.tools.querySelector('#race-restart')!.addEventListener('click', () => this.restart());
    this.tools.querySelector('#race-cancel')!.addEventListener('click', () => this.cancel());
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyE' && this.nearNpc && this.panel.hidden && this.d.canTalk?.() !== false) this.talk();
      else if (!this.panel.hidden && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        (this.panel.querySelector('[data-race="caletta"]') as HTMLButtonElement | null)?.click();
      }
      // Escape in the panel closes the panel (and main.ts locks the pointer again): it is
      // not the pause card, which only Escape from the game itself opens
      if (e.code === 'Escape') this.closePanel();
    });
  }

  /** Paolino's race panel is up: the races are clickable, the pause card and the editor stay away */
  get panelOpen() { return !this.panel.hidden; }
  /** a dialog that owns the mouse is up (the race panel, or a group race's lobby) */
  get dialogOpen() { return !this.panel.hidden || !this.lobby.hidden; }
  /** close enough to talk: here E is Paolino's, not the object editor's */
  get nearPaolino() { return this.nearNpc; }
  /** a race is on (going to the start, countdown or racing): the pause menu shows its Gara tab */
  get active() { return this.phase === 'toStart' || this.phase === 'countdown' || this.phase === 'racing'; }
  /** the 3, 2, 1 before VIA: main.ts holds the car on the grid (car/physics.ts heldOnGrid), alone or in a group */
  get countdown() { return this.phase === 'countdown'; }
  /** what the pause menu's Gara tab says about the race on, or null when there is none */
  get raceInfo(): { name: string; phase: Phase; grouped: boolean } | null {
    return this.active ? { name: this.race.name, phase: this.phase, grouped: this.grouped } : null;
  }
  /** close the panel; back into the game unless another dialog (the group lobby) takes the mouse */
  closePanel(backToGame = true) {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    this.d.onPanelChange?.(false, backToGame);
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

  private talk(ask = true) {
    // Announce the panel before releasing the pointer: the release makes main.ts show the
    // pause card (as Escape does), which would cover the races and make them unclickable.
    if (this.panel.hidden) this.d.onPanelChange?.(true);
    if (document.pointerLockElement) document.exitPointerLock();   // mouse back, to click a race (or Enter)
    const racing = this.phase === 'racing' || this.phase === 'countdown' || this.phase === 'toStart';
    const net = this.d.net?.online() ? this.d.net : undefined;
    if (ask) net?.askBoards();
    const medals = ['🥇', '🥈', '🥉'];
    const rows = RACES.map((r) => {
      const best = loadBest(r.id), top = (this.boardsSeen[r.id] ?? []).slice(0, 3);
      return `<div class="race-row"><button class="race-pick" data-race="${r.id}">🏁 <b>${r.name}</b> · ${r.km}` +
        (best !== null ? ` · 🏆 ${formatTime(best)}` : '') +
        (top.length ? `<small class="board">${top.map((t, i) => `${medals[i]} ${esc(t.name)} ${formatTime(t.time)}`).join(' · ')}</small>` : '') +
        `</button>` + (net ? `<button class="race-group" data-race="${r.id}" title="Gara di gruppo con gli altri giocatori">👥</button>` : '') + `</div>`;
    }).join('');
    const groups = net ? this.open.filter((g) => g.id !== this.group?.id).map((g) =>
      `<div class="race-row"><span>👥 <b>${esc(g.hostName)}</b>: ${raceName(g.race)} (${g.members.length}/8)</span>` +
      `<button class="race-join" data-id="${esc(g.id)}">Unisciti</button></div>`).join('') : '';
    const car = loadRaceCar();
    const cars = RACE_CARS.map((c) => `<button class="race-car${c.kind === car.kind ? ' on' : ''}" data-car="${c.kind}" ` +
      `aria-pressed="${c.kind === car.kind}">${c.icon} ${c.name}</button>`).join('');
    this.panel.innerHTML =
      `<h3>Paolino</h3>` +
      `<p>«Oh, uno che sa guidare! Io mi occupo dei giri in macchina: scegli la <b>gara</b>. ` +
      `Parti dalla <b>statua</b> in piazza Carlo Emanuele, prendi tutti i <b>checkpoint</b> sulla strada ` +
      `e arrivi nel minor tempo possibile. Al via conto io: tre, due, uno…»</p>` +
      `<p>La macchina te la presto io:</p><div class="race-cars">${cars}</div>` +
      `<div class="races">${rows}</div>` +
      (groups ? `<p><b>Gare di gruppo aperte</b></p><div class="races">${groups}</div>` : '') +
      (racing ? `<p>Gara in corso: ${this.race.name}. ${this.bestText()}</p>` : '') +
      `<div class="row"><button id="npc-close">Chiudi</button></div>`;
    this.panel.hidden = false;
    this.panel.querySelector('#npc-close')!.addEventListener('click', () => this.closePanel());
    this.panel.querySelectorAll('.race-car').forEach((b) => b.addEventListener('click', () => {
      const kind = (b as HTMLElement).dataset.car ?? '';
      saveRaceCar(kind);
      this.d.preloadCar?.(kind);
      this.talk(false);
    }));
    this.panel.querySelectorAll('.race-pick').forEach((b) => b.addEventListener('click', () => this.start((b as HTMLElement).dataset.race ?? 'caletta')));
    this.panel.querySelectorAll('.race-group').forEach((b) => b.addEventListener('click', () => {
      this.d.net?.rally({ op: 'open', race: (b as HTMLElement).dataset.race });
      this.closePanel(false);   // the group lobby takes the mouse next: do not lock it away
    }));
    this.panel.querySelectorAll('.race-join').forEach((b) => b.addEventListener('click', () => {
      this.d.net?.rally({ op: 'join', id: (b as HTMLElement).dataset.id });
      this.closePanel(false);
    }));
  }

  // ---------------------------------------------------------------------------------------------- with the others
  /** the leaderboards from the server */
  boards(b: Boards) {
    this.boardsSeen = b;
    if (!this.panel.hidden && this.panel.querySelector('.race-pick')) this.talk(false);
  }
  /** somebody took the first place of a race */
  record(race: string, name: string, time: number) {
    this.tell(`🏆 <b>${esc(name)}</b> ha il nuovo record di ${raceName(race)}: <b>${formatTime(time)}</b>`, 7);
  }
  private tell(html: string, seconds: number) {
    this.news.innerHTML = html;
    this.news.hidden = false;
    this.newsT = seconds;
  }
  /** a group race message from the server (racenet.ts) */
  onRally(m: Record<string, unknown>) {
    const me = this.d.net?.id() ?? '';
    switch (m.op) {
      case 'list': {
        this.open = (Array.isArray(m.list) ? m.list : []).map(cleanRallyView).filter((v): v is RallyView => !!v);
        // an invitation to everybody else, once per group
        for (const g of this.open) {
          if (this.invited.has(g.id) || g.members.some((x) => x.id === me)) continue;
          this.invited.add(g.id);
          this.tell(`👥 <b>${esc(g.hostName)}</b> organizza una gara: ${raceName(g.race)} ` +
            `<button class="race-join" data-id="${esc(g.id)}">Unisciti</button>`, 20);
          this.news.querySelector('.race-join')?.addEventListener('click', () => { this.d.net?.rally({ op: 'join', id: g.id }); this.news.hidden = true; });
        }
        if (!this.panel.hidden && this.panel.querySelector('.race-pick')) this.talk(false);
        break;
      }
      case 'group': {
        this.group = cleanRallyView(m.rally);
        // somebody left the started race (died, #331, or gave up): the server has taken them out of
        // the group, so here they are ritirato/DNF and the rest of us race on
        if (this.grouped && this.group) {
          let retired = false;
          for (const f of this.field)
            if (f.done === undefined && !f.dnf && !this.group.members.some((x) => x.id === f.id)) {
              f.dnf = true; retired = true;
              this.tell(`🏁 <b>${esc(f.name)}</b> si è ritirato dalla gara (DNF)`, 6);
            }
          if (retired && !this.results.hidden) this.showResults();
        }
        this.showLobby();
        break;
      }
      case 'start': {
        const race = RACES.find((r) => r.id === m.race), at = m.at as number, now = m.now as number, grid = m.grid as number;
        if (!race || ![at, now, grid].every(Number.isFinite)) break;
        this.startGroup(race, (at - now) / 1000, Math.max(0, Math.min(7, Math.round(grid))));
        break;
      }
      case 'cp': case 'done': {
        const who = typeof m.who === 'string' ? m.who : '';
        const f = this.field.find((x) => x.id === who);
        if (!f || who === me) break;
        if (m.op === 'cp' && Number.isInteger(m.n) && (m.n as number) > f.cp && Number.isFinite(m.at)) { f.cp = m.n as number; f.t = m.at as number; }
        if (m.op === 'done' && Number.isFinite(m.time)) { f.done = m.time as number; this.showResults(); }
        break;
      }
      case 'refused': {
        const why: Record<string, string> = { gone: 'la gara non c\'è più', full: 'il gruppo è pieno', started: 'la gara è già partita',
          host: 'solo chi l\'ha aperta può dare il via', race: 'gara sconosciuta', busy: 'sei già in un gruppo' };
        this.tell(`👥 Non si può: ${why[m.why as string] ?? 'riprova'}`, 4);
        break;
      }
    }
  }
  /** our group before the start: who is in, the host's VIA, leaving */
  private showLobby() {
    const g = this.group, me = this.d.net?.id() ?? '';
    if (!g || g.started) { this.lobby.hidden = true; return; }
    const host = g.host === me;
    this.lobby.innerHTML = `<b>👥 ${raceName(g.race)}</b><div>${g.members.map((x) => esc(x.name) + (x.id === g.host ? ' 👑' : '')).join(', ')}</div>` +
      `<div class="row">${host ? '<button id="race-go">Via! 🏁</button>' : '<span>Aspetta il via di ' + esc(g.hostName) + '</span>'}` +
      `<button id="race-leave">Esci</button></div>`;
    this.lobby.hidden = false;
    this.lobby.querySelector('#race-go')?.addEventListener('click', () => this.d.net?.rally({ op: 'go' }));
    this.lobby.querySelector('#race-leave')!.addEventListener('click', () => { this.d.net?.rally({ op: 'leave' }); });
  }
  /** the server started our group: on the grid, the countdown to its start */
  private startGroup(race: Race, inSeconds: number, grid: number) {
    this.hideGhost(); this.split.hidden = true; this.results.hidden = true; this.hud.hidden = true;
    this.race = race;
    this.best = loadGhost(race.id);
    const wasDialog = this.dialogOpen;
    this.panel.hidden = true; this.lobby.hidden = true;
    if (wasDialog) this.d.onPanelChange?.(false, true);   // back in the car: main.ts locks the pointer again
    this.next = 0; this.time = 0; this.beeped = 0; this.prevCar = null;
    this.field = (this.group?.members ?? []).map((x) => ({ id: x.id, name: x.name, cp: 0, t: 0 }));
    this.grouped = true;
    this.buildRings();
    this.showTarget(RACE_START);
    const cp = this.route[0];
    const yaw = Math.atan2(-(cp.x - RACE_START.x), -(cp.z - RACE_START.z));
    const spot = gridSpot(grid, yaw);
    this.rings.visible = true;
    this.d.startCar(spot.x, spot.z, yaw, loadRaceCar().kind);
    this.phase = 'countdown'; this.count = Math.max(0.5, inSeconds); this.navNext();
  }
  /** the group's arrivals so far */
  private showResults() {
    if (!this.field.length) return;
    const me = this.d.net?.id() ?? '';
    const list = standings(this.field);
    this.results.innerHTML = `<b>🏁 ${raceName(this.race.id)}</b><ol>` + list.map((x) =>
      `<li${x.id === me ? ' class="me"' : ''}>${esc(x.name)} · ${x.done !== undefined ? formatTime(x.done) : x.dnf ? 'ritirato (DNF)' : `checkpoint ${x.cp}`}</li>`).join('') +
      `</ol><button id="race-results-close">Chiudi</button>`;
    this.results.hidden = false;
    this.results.querySelector('#race-results-close')!.addEventListener('click', () => { this.results.hidden = true; });
  }
  /** our place in the group (1-based) while racing */
  private place(): string {
    if (!this.grouped || this.field.length < 2) return '';
    const me = this.d.net?.id() ?? '';
    const still = standings(this.field).filter((x) => !x.dnf);   // the retired are out of the order (#331)
    return `🏎️ <b>${still.findIndex((x) => x.id === me) + 1}°</b>/${still.length} · `;
  }

  /** a race picked: straight into a car at the start and the countdown, or told to take one there */
  start(id: string) {
    this.hud.hidden = true;   // no leftover message (a cancelled race, #331) over the countdown
    this.race = RACES.find((r) => r.id === id) ?? RACES[2];
    this.best = loadGhost(this.race.id);
    this.closePanel();   // straight into the car, mouse locked again for driving
    this.next = 0; this.time = 0; this.beeped = 0;
    this.buildRings();
    this.showTarget(RACE_START);
    const cp = this.route[0];
    const yaw = Math.atan2(-(cp.x - RACE_START.x), -(cp.z - RACE_START.z));
    this.rings.visible = true;
    if (this.d.startCar(RACE_START.x, RACE_START.z, yaw, loadRaceCar().kind)) {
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
    this.tools.hidden = !this.d.touch || !this.active;   // desktop: unclickable under the pointer lock, the Gara tab has them
    if (this.ring.visible) this.ring.rotation.z += dt * 0.8;
    if (this.newsT > 0 && (this.newsT -= dt) <= 0) this.news.hidden = true;

    if (this.phase === 'toStart') {
      if (car && Math.hypot(car.x - RACE_START.x, car.z - RACE_START.z) < 16 && Math.abs(car.speed) < 2) {
        this.phase = 'countdown'; this.count = 2.999;
      } else {
        const dist = Math.round(Math.hypot(p.x - RACE_START.x, p.z - RACE_START.z));
        this.say(`🏁 Vai alla statua in macchina e fermati nel cerchio giallo · ${dist} m`);
      }
    } else if (this.phase === 'countdown') {
      // alone: off the start, the countdown waits; in a group the others start anyway, so the clock runs regardless
      if (!this.grouped && (!car || Math.hypot(car.x - RACE_START.x, car.z - RACE_START.z) >= 20)) {
        this.phase = 'toStart'; this.big.hidden = true;
        this.say('🏁 Torna nel cerchio giallo alla statua e fermati');
        return;
      }
      this.count -= dt;
      const n = Math.ceil(this.count);
      this.big.hidden = false;
      this.big.className = '';
      this.big.textContent = this.count > 0 ? String(n) : 'VIA! 🏁';
      // a beep on 3, 2, 1, a higher one on VIA
      const say = this.count > 0 ? n : 0;
      if (say !== this.beeped && say <= 3) { this.beeped = say; this.beep(say > 0 ? 660 : 1320, say > 0 ? 0.12 : 0.35); }
      if (this.count <= 0) {
        // the clock runs from VIA (shown a moment longer); in a group from the same instant for everybody
        this.phase = 'racing'; this.time = -this.count; this.next = 0; this.prevCar = null;
        this.bigT = 0.8;
        this.rec = new GhostRecorder();
        this.showGhost();
        this.showTarget(this.route[0]); this.navNext();
      }
    } else if (this.phase === 'racing') {
      this.time += dt;
      if (this.bigT > 0 && (this.bigT -= dt) <= 0) this.big.hidden = true;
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
        if (this.grouped) {
          const mine = this.field.find((x) => x.id === this.d.net?.id());
          if (mine) { mine.cp = this.next; mine.t = this.time; }
          if (this.next < this.route.length) this.d.net?.rally({ op: 'cp', n: this.next, at: Math.round(this.time * 10) / 10 });
        }
        if (this.next >= this.route.length) { this.finish(); return; }
        this.showTarget(this.route[this.next]); this.navNext();
      }
      const target = this.route[this.next];
      const d = Math.hypot(at.x - target.x, at.z - target.z);
      const missed = missedCheckpoint(at, this.route, this.next);
      this.say(`${this.place()}⏱️ <b>${formatTime(this.time)}</b> · checkpoint ${this.next}/${this.route.length} · ` +
        `${Math.round(d)} m` +
        (car ? (missed ? ' · ↩️ checkpoint mancato: torna indietro o premi <b>R</b>' : '') : ' · torna in macchina!'));
      if (this.splitT > 0 && (this.splitT -= dt) <= 0) this.split.hidden = true;
    }
  }

  /** ↻: back to the start with the car, countdown again; ✕: give up, the car stays where it is */
  restart() {
    if (this.grouped) { this.respawn(); return; }       // a group race does not start over: back on the route
    const cp = this.route[0];
    const yaw = Math.atan2(-(cp.x - RACE_START.x), -(cp.z - RACE_START.z));
    if (!this.d.restartCar(RACE_START.x, RACE_START.z, yaw, true)) {   // restart: the car back to new
      this.say('🏁 Prendi una macchina e fermati nel cerchio giallo alla statua');
      this.phase = 'toStart'; this.showTarget(RACE_START);
      return;
    }
    this.phase = 'countdown'; this.count = 2.999; this.next = 0; this.time = 0; this.prevCar = null; this.beeped = 0;
    this.hideGhost(); this.split.hidden = true;
    this.rings.visible = true;
    this.showTarget(RACE_START); this.navNext();
  }
  cancel() {
    this.hideGhost(); this.split.hidden = true;
    if (this.grouped) { this.d.net?.rally({ op: 'leave' }); this.grouped = false; this.field = []; }
    this.phase = 'idle'; this.big.hidden = true; this.hud.hidden = true; this.hideTarget();
    this.rings.visible = false; this.d.navOff();
  }

  /**
   * The player died (#331): a race on is cancelled for them, at once and whatever the cause —
   * going to the start, countdown or racing, alone or in a group (there they leave: ritirato/DNF
   * for the others, who race on). Checkpoints, route, timer and standings are cleared and nothing
   * is recorded: no time, no ghost, no leaderboard lap, so the run cannot be resumed after the
   * free-play respawn, only started again from Paolino. A race already finished keeps its result.
   * Returns whether a race was cancelled.
   */
  onDeath(): boolean {
    const inLobby = !this.grouped && !!this.group && !this.group.started;
    if (!this.active && !inLobby) return false;   // idle, or already arrived: nothing to cancel
    const wasGrouped = this.grouped;
    this.hideGhost(); this.split.hidden = true; this.results.hidden = true;
    this.panel.hidden = true; this.lobby.hidden = true;
    if (wasGrouped || inLobby) this.d.net?.rally({ op: 'leave' });
    this.grouped = false; this.group = null; this.field = [];
    this.phase = 'idle'; this.next = 0; this.time = 0; this.count = 0;
    this.prevCar = null; this.wetT = 0; this.splitT = 0; this.bigT = 0;
    this.rec = new GhostRecorder();   // the interrupted run is thrown away, never saved
    this.hideTarget(); this.rings.visible = false; this.d.navOff();
    this.big.hidden = false;
    this.big.textContent = 'Gara annullata';
    this.big.className = 'cancelled';   // smaller and higher: clear of the death card in the middle
    setTimeout(() => { if (this.phase === 'idle') this.big.hidden = true; }, 4000);
    this.say(wasGrouped
      ? '💀 <b>Gara annullata</b>: sei morto in corsa, ritirato (DNF) per gli altri'
      : '💀 <b>Gara annullata</b>: sei morto in corsa. Rinasci in gioco libero');
    setTimeout(() => { if (this.phase === 'idle') this.hud.hidden = true; }, 12000);
    return true;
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
      o.connect(g); g.connect(audioOut(c, 'ambience')); o.start(t); o.stop(t + dur + 0.02);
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
    this.d.net?.lap(this.race.id, Math.round(this.time * 10) / 10);
    if (this.grouped) {
      this.d.net?.rally({ op: 'done', time: Math.round(this.time * 10) / 10 });
      const mine = this.field.find((x) => x.id === this.d.net?.id());
      if (mine) mine.done = Math.round(this.time * 10) / 10;
      this.showResults();
      this.grouped = false;
    }
    if (record) saveGhost(this.race.id, this.rec.run(this.time));
    const best = loadBest(this.race.id);
    this.big.hidden = false;
    this.big.className = '';
    this.big.textContent = `🏁 ${formatTime(this.time)}`;
    setTimeout(() => { this.big.hidden = true; }, 4000);
    this.say(`🏁 Arrivato a ${this.race.dest} in <b>${formatTime(this.time)}</b>` +
      (record ? ` · 🏆 nuovo tempo migliore!${before !== null ? ` (${formatDelta(this.time - before)})` : ''}`
        : ` · tempo migliore ${best !== null ? formatTime(best) : ''} (${formatDelta(this.time - (best ?? this.time))})`) +
      ' · torna da Paolino al traghetto');
    setTimeout(() => { if (this.phase === 'done') { this.phase = 'idle'; this.hud.hidden = true; } }, 12000);
  }
}
