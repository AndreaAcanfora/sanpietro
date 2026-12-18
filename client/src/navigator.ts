import * as THREE from 'three';
import {
  Autopilot, NavGraph, fmtDist, fmtTime, pointAhead, routeProgress, wrapAngle,
  type AutoControls, type NavData, type NavMode, type NavObstacle, type Route,
} from './nav';
import { NavHud } from './nav-hud';
import { NavView } from './nav-view';
import { loadJSON } from './world';

/** where the player is, each frame, as main.ts sees it */
export interface NavContext {
  x: number; z: number; yaw: number;
  /** driving our own car (autopilot may drive), riding as a passenger, on foot, or neither (flying, swimming, stealing…) */
  seat: 'driver' | 'passenger' | 'foot' | 'none';
  /** car forward speed m/s when driving */
  speed: number;
  /** the driver is touching a driving control, or the walker a movement control */
  manual: boolean;
  /** a fresh hard impact (m/s into something), 0 when none */
  impact: number;
}

export interface NavigatorDeps {
  scene: THREE.Scene;
  heightAt(x: number, z: number): number;
  context(): NavContext;
  /** people and cars near the route that must not be run over (parked ones may be squeezed past) */
  obstacles(): NavObstacle[];
  /** walk automatically towards this yaw (null: stop); main.ts feeds it to the player */
  walk(yaw: number | null): void;
  say(msg: string): void;
  /** hide only the panel card (route, pin and minimap stay): mission 2 while driving */
  panelHidden?(): boolean;
}

/**
 * The navigator: a destination (picked on the big map or from the places list), the route over
 * the OpenStreetMap road graph (nav.ts), the ribbon of chevrons on the ground (nav-view.ts), the
 * panel with the next turn (nav-hud.ts) and the autopilot — in the car it feeds the ordinary
 * driving controls through driveControls(), on foot it walks the player along the line. Any
 * manual driving/walking input hands control straight back.
 */
export class Navigator {
  private graph: NavGraph | null = null;
  private graphPromise: Promise<NavGraph | null> | null = null;
  private view: NavView;
  private hud = new NavHud();
  private autopilot = new Autopilot();
  private dest: { x: number; z: number; name: string } | null = null;
  private route: Route | null = null;
  private note = '';
  private noteT = 0;
  private arrived = false;
  private recalcT = 0;
  private offT = 0;
  private engageGrace = 0;
  private obstacleT = 0;
  private autoNote = '';
  private engagedSeat: NavContext['seat'] | null = null;
  private lastWalk = { x: 0, z: 0, t: 0 };
  /** the route line, for the big map and minimap to draw */
  get routePoints() { return this.route?.points ?? null; }
  get destination() { return this.dest; }
  get autopilotOn() { return this.autopilot.active; }
  private autopilotBlocked = false;
  /** Paolino's race: the ground line stays, the autopilot must not drive */
  setAutopilotBlocked(v: boolean) {
    this.autopilotBlocked = v;
    if (v && this.autopilot.active) { this.autopilot.disengage(); this.d.walk(null); this.say('🤖 Autopilot disabilitato durante la gara'); }
  }
  get hasRoute() { return !!this.route; }

  constructor(private d: NavigatorDeps) {
    this.view = new NavView(d.heightAt);
    d.scene.add(this.view.group);
    this.hud.onCancel = () => this.cancel();
    this.hud.onAutopilot = () => this.toggleAutopilot();
  }

  private loadGraph(): Promise<NavGraph | null> {
    if (this.graph) return Promise.resolve(this.graph);
    this.graphPromise ??= loadJSON<NavData>('nav.json')
      .then((data) => (this.graph = new NavGraph(data)))
      .catch(() => null);
    return this.graphPromise;
  }

  /** set (or change) the destination; the route is computed from where we are now */
  async setDestination(x: number, z: number, name: string) {
    this.dest = { x, z, name };
    this.arrived = false;
    this.autopilot.disengage();
    this.d.walk(null);
    const graph = await this.loadGraph();
    if (!graph) {
      this.note = 'Grafo stradale non disponibile (nav.json mancante)';
      this.route = null;
      this.view.set(null);
      return;
    }
    if (this.dest?.x !== x || this.dest?.z !== z) return;   // changed again while loading
    this.compute();
    if (this.route) {
      const snap = this.route.goalSnap;
      this.say(snap > 25
        ? `📍 Destinazione: ${name} — agganciata alla strada più vicina (${fmtDist(snap)})`
        : `📍 Destinazione: ${name} · ${fmtDist(this.route.distance)} · ${fmtTime(this.route.duration)}`);
    }
  }

  cancel() {
    if (!this.dest) return;
    this.dest = null;
    this.route = null;
    this.arrived = false;
    this.autopilot.disengage();
    this.d.walk(null);
    this.view.set(null);
    this.hud.show(null);
    this.say('Navigatore annullato');
  }

  toggleAutopilot() {
    if (this.autopilotBlocked) { this.say('🤖 Autopilot disabilitato durante la gara: guidi tu'); return; }
    if (this.autopilot.active) {
      this.autopilot.disengage();
      this.d.walk(null);
      this.say('Autopilot spento: guidi tu');
      return;
    }
    if (!this.route || !this.dest) {
      this.say('Imposta prima una destinazione: apri la mappa (M) e tocca un punto o un luogo');
      return;
    }
    const ctx = this.d.context();
    if (ctx.seat !== 'driver' && ctx.seat !== 'foot') {
      this.say(ctx.seat === 'passenger'
        ? 'Autopilot: solo chi guida può attivarlo'
        : 'Autopilot: disponibile al volante o a piedi');
      return;
    }
    this.autopilot.engage();
    this.engagedSeat = ctx.seat;
    this.engageGrace = 0.7;
    this.lastWalk = { x: ctx.x, z: ctx.z, t: 0 };
    this.say(ctx.seat === 'driver' ? '🤖 Autopilot attivo: tocca un comando per riprendere il controllo' : '🚶 Camminata automatica attiva: muoviti per fermarla');
  }

  private say(msg: string) { if (this.autopilotBlocked) return; this.note = msg; this.noteT = 6; this.d.say(msg); }   // race: no chat messages, no panel

  private modeFor(seat: NavContext['seat']): NavMode {
    return seat === 'driver' || seat === 'passenger' ? 'car' : 'foot';
  }

  private compute() {
    if (!this.graph || !this.dest) return;
    const ctx = this.d.context();
    const mode = this.modeFor(ctx.seat);
    const route = this.graph.route(ctx.x, ctx.z, this.dest.x, this.dest.z, mode);
    if (!route) {
      this.route = null;
      this.view.set(null);
      this.note = mode === 'car'
        ? 'Nessun percorso in auto fino a lì (strada non raggiungibile)'
        : 'Nessun percorso a piedi fino a lì';
      this.noteT = 8;
      return;
    }
    this.route = route;
    this.offT = 0;
    this.view.set(route, ctx.x, ctx.z);
  }

  /**
   * Called by car/drive.ts every frame while driving, with the driver's own controls: returns
   * the autopilot's controls while it is engaged, null to drive manually.
   */
  driveControls(manual: AutoControls, dt: number): AutoControls | null {
    if (this.autopilotBlocked || !this.autopilot.active || !this.route) return null;
    const ctx = this.d.context();
    // engaged on foot ("Cammina per me"), it must never start driving the vehicle the player
    // just boarded (#374): only an autopilot engaged at the wheel drives, anything else ends here
    if (ctx.seat !== 'driver' || this.engagedSeat !== 'driver') {
      this.autopilot.disengage(); this.engagedSeat = null; this.d.walk(null); return null;
    }
    this.engageGrace = Math.max(0, this.engageGrace - dt);
    const touched = manual.handbrake || manual.brake > 0.18 || manual.accel > 0.18 || Math.abs(manual.steer) > 0.24;
    const isManual = touched && (this.engageGrace === 0 || manual.handbrake || manual.brake > 0.4);
    const out = this.autopilot.step(this.route, {
      x: ctx.x, z: ctx.z, yaw: ctx.yaw, speed: ctx.speed, dt,
      manual: isManual, obstacles: this.d.obstacles(),
    });
    this.autoNote = out.avoiding ? '↔ Aggiro le auto parcheggiate'
      : out.waiting && Math.abs(ctx.speed) < 1.2 ? '⏸ In attesa: passaggio occupato' : '';
    // truly blocked (no gap past the parked cars, a person who will not move): after a
    // patient wait, give up and hand back. Squeezing past parked cars never counts here.
    if (out.waiting && Math.abs(ctx.speed) < 1.2) {
      this.obstacleT += dt;
      if (this.obstacleT > 9 && this.autopilot.active) {
        this.autopilot.disengage('blocked');
        this.say('🤖 Autopilot fermo: ostacolo davanti (riprendi tu il controllo)');
        return { accel: 0, brake: 0, steer: 0, handbrake: true };
      }
    } else this.obstacleT = 0;
    if (ctx.impact > 3 && this.autopilot.active) {
      this.autopilot.disengage('blocked');
      this.say('🤖 Autopilot spento: urto');
      return { accel: 0, brake: 0, steer: 0, handbrake: true };
    }
    if (out.status === 'manual') this.say('Autopilot spento: guidi tu');
    else if (out.status === 'blocked') this.say('🤖 Autopilot fermo: ostacolo (riprendi tu il controllo)');
    else if (out.status === 'arrived') { this.arrived = true; this.say(`🏁 Sei arrivato: ${this.dest?.name ?? ''}`); }
    else if (out.status === 'offroute') {
      this.compute();
      if (this.route) { this.autopilot.engage(); this.engagedSeat = 'driver'; this.say('↻ Percorso ricalcolato'); }
      else this.say('🤖 Autopilot spento: percorso perso');
    }
    return out.controls;
  }

  /** every frame: re-route when lost or the seat changed, walk on foot, refresh the panel */
  update(dt: number, t: number) {
    const ctx = this.d.context();
    this.noteT = Math.max(0, this.noteT - dt);
    if (this.dest && this.graph) {
      this.recalcT -= dt;
      const mode = this.modeFor(ctx.seat);
      if (!this.route && this.recalcT <= 0) { this.recalcT = 2; this.compute(); }
      else if (this.route && this.route.mode !== mode && ctx.seat !== 'none') {
        // got in/out of a car: the roads (and one-ways) differ
        const wasAuto = this.autopilot.active;
        this.compute();
        if (wasAuto && ctx.seat === 'passenger') { this.autopilot.disengage(); this.d.walk(null); }
      } else if (this.route && !this.arrived) {
        const prog = routeProgress(this.route.points, ctx.x, ctx.z);
        if (prog.cross > 30) {
          this.offT += dt;
          if (this.offT > 1.5 && this.recalcT <= 0) {
            this.recalcT = 2;
            this.compute();
            if (this.route) this.say('↻ Percorso ricalcolato');
          }
        } else this.offT = 0;
        if (!this.autopilot.active && (prog.remaining < 8 || Math.hypot(this.route.goal.x - ctx.x, this.route.goal.z - ctx.z) < 8) && !this.arrived) {
          this.arrived = true;
          this.say(`🏁 Sei arrivato: ${this.dest.name}`);
        }
      }
    }

    // leaving the seat it was engaged in (out of the car, into a car, map open, dead…) ends it:
    // it must never start walking/driving in a context the player did not ask for
    if (this.autopilot.active && this.engagedSeat && ctx.seat !== this.engagedSeat) {
      this.autopilot.disengage();
      this.engagedSeat = null;
      this.d.walk(null);
      this.say('Autopilot spento');
    }
    // on foot, the autopilot walks the line; any movement input stops it
    if (this.autopilot.active && ctx.seat === 'foot' && this.route && !this.arrived) {
      this.engageGrace = Math.max(0, this.engageGrace - dt);
      if (ctx.manual && this.engageGrace === 0) {
        this.autopilot.disengage('manual');
        this.d.walk(null);
        this.say('Camminata automatica spenta');
      } else {
        const prog = routeProgress(this.route.points, ctx.x, ctx.z);
        const target = pointAhead(this.route.points, prog.along, 6);
        const yaw = Math.atan2(-(target.x - ctx.x), -(target.z - ctx.z));
        this.d.walk(yaw);
        // stuck against a wall/fence the graph does not know
        this.lastWalk.t += dt;
        if (this.lastWalk.t > 2.5) {
          const moved = Math.hypot(ctx.x - this.lastWalk.x, ctx.z - this.lastWalk.z);
          this.lastWalk = { x: ctx.x, z: ctx.z, t: 0 };
          if (moved < 0.6) {
            this.autopilot.disengage('blocked');
            this.d.walk(null);
            this.say('🚶 Camminata automatica ferma: ostacolo');
          }
        }
      }
    } else if (this.autopilot.active && ctx.seat !== 'driver') {
      this.autopilot.disengage();
      this.d.walk(null);
    }

    this.view.update(t, ctx.x, ctx.z);
    this.refreshHud(ctx);
  }

  private refreshHud(ctx: NavContext) {
    if (!this.dest || this.autopilotBlocked || this.d.panelHidden?.()) { this.hud.show(null); return; }
    if (!this.route) {
      this.hud.show({
        dest: this.dest.name, instruction: '🧭 Nessun percorso', summary: '',
        note: this.noteT > 0 ? this.note : 'Tocca un altro punto sulla mappa (M)',
        autopilot: null, autopilotLabel: '',
      });
      return;
    }
    const prog = routeProgress(this.route.points, ctx.x, ctx.z);
    const remaining = this.arrived ? 0 : prog.remaining;
    const duration = this.route.distance > 0 ? this.route.duration * remaining / this.route.distance : 0;
    let instruction: string;
    if (this.arrived) instruction = '🏁 Sei arrivato';
    else if (prog.turn && prog.turn.dist < 400)
      instruction = `${prog.turn.dir === 'left' ? '↰' : '↱'} ${fmtDist(prog.turn.dist)}${prog.turn.name ? ` · ${prog.turn.name}` : ''}`;
    else instruction = `⬆ ${fmtDist(remaining)}${prog.road ? ` · ${prog.road}` : ''}`;
    const modeLabel = this.route.mode === 'car' ? 'in auto' : 'a piedi';
    const snapNote = this.route.goalSnap > 25 && !this.arrived
      ? `Destinazione agganciata alla strada più vicina (${fmtDist(this.route.goalSnap)})` : '';
    const canAuto = ctx.seat === 'driver' || ctx.seat === 'foot';
    this.hud.show({
      dest: this.dest.name,
      instruction,
      summary: this.arrived ? '' : `${fmtDist(remaining)} · ${fmtTime(duration)} · ${modeLabel}`,
      note: this.noteT > 0 ? this.note : this.autopilot.active && this.autoNote ? this.autoNote : snapNote,
      autopilot: canAuto || this.autopilot.active ? this.autopilot.active : null,
      autopilotLabel: this.autopilot.active
        ? '🤖 Autopilot ON'
        : ctx.seat === 'foot' ? '🚶 Cammina per me' : '🤖 Autopilot',
    });
  }
}

export { wrapAngle };
