import { cellOf, INF, wayFrom, type Grid } from './sim';

/**
 * The escort (mode.ts): every ESCORT_EVERY waves, instead of the next one, a girl is waiting at the church of San
 * Carlo (zone.ts CHURCH) and has to reach the ferry (FERRY). She stays where she is until you come for her, then
 * follows you down the same field the horde walks (it leads to you, around the buildings), stopping close behind you,
 * and waits again if you go too far ahead. The dead keep coming meanwhile, and bite her as they bite the allies
 * (sim.ts HordeWorld.others): if her health runs out she is lost, the reward with her, and the waves go on.
 *
 * Plain logic, no page: tested in client/test/zombieescort.test.ts.
 */
export const ESCORT_EVERY = 5;
export const GIRL_HP = 320;
/** she follows within FOLLOW of you, stops at NEAR, and waits when you are further than LOST */
const FOLLOW = 7, NEAR = 2.2, LOST = 28;
const WALK = 1.9, RUN = 4.1;
/** saved within this of the ferry's gangway */
export const SAFE = 7;

export const escortAfter = (wave: number) => wave > 0 && wave % ESCORT_EVERY === 0;
/** the reward of the n-th escort (1, 2, 3...) */
export const escortReward = (n: number) => 1000 * n;
/** how many come while she walks: more each time */
export const escortHorde = (n: number) => 14 + 6 * n;

export type EscortState = 'wait' | 'follow' | 'saved' | 'lost';

/** the open, reachable cell nearest to (x, z): where she waits, in front of the church and not inside it */
export function openNear(g: Grid, x: number, z: number, most = 40): [number, number] | null {
  let best: [number, number] | null = null, bd = Infinity;
  for (let dz = -most; dz <= most; dz++) {
    for (let dx = -most; dx <= most; dx++) {
      const d = Math.hypot(dx, dz);
      if (d >= bd) continue;
      const c = cellOf(g, x + dx, z + dz);
      if (c < 0 || g.blocked[c] || g.dist[c] >= INF) continue;
      // with some open ground around it, not a gap between two walls
      let open = 0;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = cellOf(g, x + dx + a, z + dz + b); if (n >= 0 && !g.blocked[n]) open++; }
      if (open < 4) continue;
      bd = d; best = [g.x0 + Math.floor(x + dx - g.x0) + 0.5, g.z0 + Math.floor(z + dz - g.z0) + 0.5];
    }
  }
  return best;
}

export class Girl {
  state: EscortState = 'wait';
  hp = GIRL_HP;
  yaw = 0;
  speed = 0;
  private dir: [number, number] = [0, 0];
  constructor(public x: number, public z: number, private ferry: { x: number; z: number }) {}

  get alive(): boolean { return this.state === 'wait' || this.state === 'follow'; }
  /** how far she still is from the ferry */
  get toGo(): number { return Math.hypot(this.ferry.x - this.x, this.ferry.z - this.z); }

  bite(dmg: number) {
    if (!this.alive) return;
    this.hp -= dmg;
    if (this.hp <= 0) { this.hp = 0; this.state = 'lost'; }
  }

  /** a step: g.dist is the field to the player (mode.ts keeps it up to date) */
  update(dt: number, g: Grid, px: number, pz: number) {
    this.speed = 0;
    if (!this.alive) return;
    const d = Math.hypot(px - this.x, pz - this.z);
    if (this.state === 'wait') { if (d < 4) this.state = 'follow'; else return; }
    if (this.toGo < SAFE) { this.state = 'saved'; return; }
    if (d <= NEAR || d > LOST) return;                 // close enough, or you ran off: she waits there
    const speed = d > FOLLOW ? RUN : WALK;
    wayFrom(g, this.x, this.z, this.dir);
    let [mx, mz] = this.dir;
    // the last metres, or off the field: straight at you
    if ((mx === 0 && mz === 0) || d < 3) { mx = (px - this.x) / d; mz = (pz - this.z) / d; }
    const nx = this.x + mx * speed * dt, nz = this.z + mz * speed * dt;
    const c = cellOf(g, nx, nz);
    if (c >= 0 && !g.blocked[c]) { this.x = nx; this.z = nz; }
    this.yaw = Math.atan2(-mx, -mz);
    this.speed = speed;
    if (this.toGo < SAFE) this.state = 'saved';
  }
}
