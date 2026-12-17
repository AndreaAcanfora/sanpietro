import type { MuseBrain, NpcPersona } from './musenpc';

/**
 * The Carabinieri patrol (#349): one officer, no name over his head, driving a
 * liveried car round Carloforte for ever in one continuous giro — across the
 * parking by the walls (Piazzale Giuseppe Vallebona, the wide U-turn), past
 * the barracks (Via Salvo D'Acquisto), out Via Sandro Pertini and down the
 * lungomare (Corso Cavour, Corso Battellieri) to Piazza Pegli, back up the
 * lungomare, in through Porta Leone and past the barracks again. The legs are
 * planned on the car road graph like every companion ride (musenpc.ts
 * planRide, one-ways included, traffic sense #324).
 *
 * The giro is a cycle, not a ping-pong: the old anchor list reversed at Porta
 * Leone, where the only road back is the narrow street he came down, so he
 * crawled round the hairpin for minutes and in practice looped between the
 * barracks and the walls without ever reaching the lungomare. Every leg here
 * flows forwards on real streets; the only U-turn is across the piazzale.
 *
 * If he sees a player with a weapon in hand (not peaceful) inside his field of
 * view and line of sight, he stops, gets out and runs at them ordering them to
 * stop. Put the weapon away (peaceful mode) and stand still and he desists;
 * let him reach you and you are arrested: respawn in front of the barracks in
 * peaceful mode. Run and he chases on foot until he loses you. Shoot at him or
 * his car and he answers with the mitra exactly like a companion (aggro.ts).
 * Killed or his car destroyed, the patrol is restored at the barracks after a
 * while, once nobody is watching.
 *
 * Only the room's NPC host runs this controller (#338); everybody else renders
 * the snapshot (npcnet.ts encodePatrol), arrest included: the arrest sequence
 * number rides the snapshot and the arrested player's own client applies it.
 */
export const PATROL_ID = 'carabinieri';
export const PATROL_PERSONA: NpcPersona = {
  id: PATROL_ID, name: 'Carabiniere', character: 'ragazzo', tint: 0x33477a,
  colour: '#10243e', route: [[3318, -955]], start: 0,
  trait: 'pattuglia Carloforte', hello: '', lines: [],
};
/** On Viale Salvo D'Acquisto in front of the barracks, where the patrol is
 * restored. The station's own coordinates (3313.9, -1087.4, mission2.ts
 * M2.carabinieri) fall inside the building outline (its east wall reaches
 * x≈3314.8), so nobody may be placed there: the road centreline runs about
 * 9 m farther east, clear of the fence and the building. */
export const BARRACKS = { x: 3323.8, z: -1087.4, yaw: 0 };
/** where an arrested player respawns: the same stretch of street in front of
 * the barracks, facing the station (west), free to walk away */
export const ARREST_RESPAWN = { x: BARRACKS.x, z: BARRACKS.z, yaw: Math.PI / 2 };
/**
 * The giro, in driving order, as anchors on car roads (the router joins them
 * on real streets). Places appear twice where the cycle passes them twice —
 * the piazzale crossed both ways is the walls U-turn, the lungomare and the
 * barracks are passed going and returning.
 */
export const PATROL_ANCHORS: { name: string; at: [number, number] }[] = [
  { name: 'parcheggio davanti alle mura, lato est', at: [3344, -972] },
  { name: 'parcheggio davanti alle mura, inversione', at: [3311, -950] },
  { name: 'parcheggio davanti alle mura, lato est', at: [3344, -972] },
  { name: 'Carabinieri, Via Salvo D’Acquisto', at: [3324, -1092] },
  { name: 'lungomare, Corso Cavour', at: [3423, -636] },
  { name: 'lungomare sud, Corso Battellieri', at: [3407, -576] },
  { name: 'Piazza Pegli', at: [3219, -357] },
  { name: 'lungomare sud, Corso Battellieri', at: [3407, -576] },
  { name: 'lungomare, Corso Cavour', at: [3423, -636] },
  { name: 'Porta Leone', at: [3370, -875] },
  { name: 'Carabinieri, Via Salvo D’Acquisto', at: [3324, -1092] },
];
/** the full cycle of anchor points, in driving order */
export function patrolLoop(): [number, number][] {
  return PATROL_ANCHORS.map((a) => a.at);
}
export const PATROL_PACE = 7.5;          // m/s cruising, a patrol not a race
export const PATROL_SEE_M = 42;          // sees an armed player this far…
export const PATROL_FOV = 1.25;          // …inside this half-angle of his nose/gaze
export const PATROL_ARREST_M = 1.7;      // contact: arrested
export const PATROL_LOSE_M = 85;         // chase given up beyond this / no sight
export const PATROL_RESTORE_S = 45;      // dead/destroyed this long, unwatched

export interface PatrolPlayer {
  id: string; name: string; x: number; y: number; z: number;
  /** weapon in hand (not peaceful, on foot or in a vehicle) */
  armed: boolean; peace: boolean; dead: boolean;
  /** in a vehicle, and how fast it is moving (arrest only once it is stopped) */
  inVehicle: boolean; vehicleSpeed: number; speed: number;
}
export type PatrolState = 'patrol' | 'stop' | 'chase' | 'return' | 'fight' | 'down';

export class Patrol {
  state: PatrolState = 'patrol';
  /** who he is after (player id), '' nobody */
  target = '';
  /** bumped on every arrest; rides the snapshot so the target's client applies it */
  arrestSeq = 0;
  arrestTarget = '';
  /** bumped on every spoken line, with the line, for the bubble on every client */
  saySeq = 0; sayText = '';
  private sayT = 0;
  private loseT = 0;
  private downT = 0;
  private turnT = 0;
  private started = false;
  /** index into PATROL_ANCHORS of the next anchor he is heading for */
  private nextAnchor = 4;
  /** the car was destroyed: restore the whole patrol, not just the officer */
  carDestroyed = false;
  onSay?: (text: string) => void;
  onArrest?: (playerId: string) => void;
  onRestore?: () => void;

  constructor(readonly brain: MuseBrain) {
    brain.keepParked = true;
    brain.restoreAt(BARRACKS.x, BARRACKS.z, BARRACKS.yaw);
  }

  private say(text: string) {
    this.sayText = text; this.saySeq++;
    this.onSay?.(text);
  }
  /** can he see this player armed, from where he is (driving: along the nose) */
  sees(p: PatrolPlayer, los: (x: number, z: number) => boolean): boolean {
    const b = this.brain;
    if (!p.armed || p.peace || p.dead || b.dead) return false;
    const ox = b.seated ? b.vehicleX : b.x, oz = b.seated ? b.vehicleZ : b.z;
    const h = b.seated ? b.vehicleHeading : b.heading;
    const dx = p.x - ox, dz = p.z - oz, d = Math.hypot(dx, dz);
    if (d > PATROL_SEE_M || d < 0.01) return d <= PATROL_SEE_M;
    const dot = (dx * -Math.sin(h) + dz * -Math.cos(h)) / d;
    if (dot < Math.cos(PATROL_FOV)) return false;
    return los(p.x, p.z);
  }
  /**
   * Start (or resume) the giro from where the car stands. With `rejoin` the
   * next anchor is worked out from the car's place and heading (after an
   * arrest, a fight, a restore); a plain restart after a completed cycle
   * keeps the stored next anchor, so he drives straight on round instead of
   * pausing and re-deciding — the old nearest-anchor resume kept sending him
   * back between the barracks and the walls.
   */
  private drive(rejoin = false) {
    const b = this.brain;
    const cycle = patrolLoop();
    if (rejoin) {
      const fx = -Math.sin(b.vehicleHeading), fz = -Math.cos(b.vehicleHeading);
      let best = 0, bestScore = Infinity;
      cycle.forEach(([x, z], i) => {
        const dx = x - b.vehicleX, dz = z - b.vehicleZ, d = Math.hypot(dx, dz);
        const ahead = d < 1 || (dx * fx + dz * fz) / d > -0.2;
        const score = d + (ahead ? 0 : 80);
        if (score < bestScore) { bestScore = score; best = i; }
      });
      this.nextAnchor = (best + 1) % cycle.length;
    }
    const i = this.nextAnchor;
    const rest = [...cycle.slice(i), ...cycle.slice(0, i)];
    b.startCustomTrip({
      vehicle: 'car', label: 'la pattuglia', pace: PATROL_PACE, returnToBoard: false,
      board: [b.vehicleX, b.vehicleZ], loop: rest,
    });
    this.state = 'patrol'; this.target = ''; this.loseT = 0;
  }
  /** shot at: the mitra answer, exactly like a companion (main.ts aggro loop) */
  shotAt(shooterId: string, at: { x: number; z: number }): boolean {
    if (this.brain.dead || this.state === 'down') return false;
    if (!this.brain.retaliate(`self:${shooterId}`, at)) return false;
    this.state = 'fight'; this.target = shooterId;
    this.say('Fermo! Carabinieri! Giù l’arma!');
    return true;
  }
  /** his car exploded (main.ts): the patrol is down until restored */
  carExploded() {
    this.carDestroyed = true;
    if (this.state !== 'down') { this.state = 'down'; this.downT = 0; }
  }

  /**
   * One host frame. `players` is everybody online (local included), `los` says
   * whether the officer can see a point (no seeing through walls), `watched`
   * whether any player is near enough to see a restore happen.
   */
  update(dt: number, players: readonly PatrolPlayer[],
    los: (x: number, z: number) => boolean, watched: boolean) {
    const b = this.brain;
    this.sayT = Math.max(0, this.sayT - dt);
    if (b.dead || this.carDestroyed) {
      if (this.state !== 'down') { this.state = 'down'; this.downT = 0; }
      b.holdDead();
      this.downT += dt;
      if (this.downT >= PATROL_RESTORE_S && !watched) {
        this.carDestroyed = false; this.downT = 0;
        b.restoreAt(BARRACKS.x, BARRACKS.z, BARRACKS.yaw);
        this.onRestore?.();
        this.drive(true);
      }
      return;
    }
    if (!this.started) { this.started = true; this.drive(true); return; }
    const target = players.find((p) => p.id === this.target);

    if (this.state === 'fight') {
      // the mitra hunt runs in the brain + main.ts; when it calms (shooter dead,
      // peaceful, gone, escaped) he walks back to the car and resumes the giro
      if (b.mode !== 'hunt') { this.state = 'return'; this.target = ''; }
      return;
    }
    if (this.state === 'patrol') {
      // track the giro: passing an anchor advances to the next one, so an
      // interruption rejoins where he actually is in the cycle
      const [ax, az] = PATROL_ANCHORS[this.nextAnchor].at;
      if (Math.hypot(b.vehicleX - ax, b.vehicleZ - az) < 15)
        this.nextAnchor = (this.nextAnchor + 1) % PATROL_ANCHORS.length;
      // the cycle finished: drive straight on round, no pause. A trip that
      // ended early (blocked, watchdog) rejoins from where the car stands,
      // never leaving him on foot for ever.
      if (b.mode !== 'trip') {
        this.turnT += dt;
        if (this.turnT > 0.6) { const stuck = this.turnT > 30; this.turnT = 0; this.drive(stuck); }
      } else this.turnT = 0;
      const seen = players.filter((p) => this.sees(p, los))
        .sort((a, c) => Math.hypot(a.x - b.x, a.z - b.z) - Math.hypot(c.x - b.x, c.z - b.z))[0];
      if (seen) {
        this.target = seen.id; this.state = 'stop'; this.loseT = 0;
        this.say('Fermo! Carabinieri! Giù l’arma!');
        b.stopRideAndExit();
      }
      return;
    }
    if (this.state === 'stop') {
      // braking to a halt and getting out; then the chase on foot
      if (!b.seated) { this.state = 'chase'; this.sayT = 0; }
      else if (Math.abs(b.vehicleSpeed) < 0.5) b.stopRideAndExit();
      return;
    }
    if (this.state === 'chase') {
      if (!target || target.dead) { this.state = 'return'; this.target = ''; return; }
      const d = Math.hypot(target.x - b.x, target.z - b.z);
      // weapon put away and standing still: he desists and goes back to the car
      if ((target.peace || !target.armed) && target.speed < 0.6 && !target.inVehicle) {
        this.say('Bene così. Circolare.');
        this.state = 'return'; this.target = ''; return;
      }
      const seenNow = d < PATROL_SEE_M && los(target.x, target.z);
      this.loseT = seenNow ? 0 : this.loseT + dt;
      if (d > PATROL_LOSE_M || this.loseT > 8) {
        this.say('L’ho perso… ma ti tengo d’occhio.');
        this.state = 'return'; this.target = ''; return;
      }
      if (this.sayT <= 0 && d > PATROL_ARREST_M) { this.say('Fermo! Carabinieri!'); this.sayT = 4; }
      b.goTo(target.x, target.z, 7.2);   // runs him down, like a player sprinting
      // contact: arrested — on foot, or in a vehicle that has stopped
      if (d <= PATROL_ARREST_M && (!target.inVehicle || Math.abs(target.vehicleSpeed) < 1)) {
        this.arrestSeq++; this.arrestTarget = target.id;
        this.say('Sei in arresto!');
        this.onArrest?.(target.id);
        this.state = 'return'; this.target = '';
      }
      return;
    }
    if (this.state === 'return') {
      const d = Math.hypot(b.vehicleX - b.x, b.vehicleZ - b.z);
      if (d < 2.2) { this.drive(true); return; }
      b.goTo(b.vehicleX, b.vehicleZ, 4.5);
    }
  }
}
