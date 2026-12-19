/**
 * The rules of the shoot-out, shared by the game and the server (server/src/index.ts imports this file, like
 * edits.ts): health, the two guns, damage, where players are born and how a shot finds a player.
 *
 * Everybody is born with the pistol; on a desktop the mouse wheel swaps it for the submachine gun (and back).
 * The shooter's game finds what its shot hits (it sees the others where they are drawn) and tells the server,
 * with the gun it fired; the server keeps everybody's health, checks that the shot is possible (the shooter
 * alive and not shooting faster than that gun can, the target alive, in range, not just born), applies that
 * gun's damage and tells everybody. No three.js here.
 */

export const MAX_HP = 100;

/** the two guns: the pistol everybody is born with, and the submachine gun a desktop swaps to with the wheel */
export type WeaponId = 'pistol' | 'smg';
export interface WeaponSpec {
  /** rounds in the magazine */
  mag: number;
  /** seconds between two shots */
  gap: number;
  /** the server accepts shots this close together (ms): a bit less than gap, for network jitter */
  serverGap: number;
  /** seconds to change the magazine */
  reload: number;
  /** fires on while the trigger is held (the pistol is one shot per pull) */
  auto: boolean;
  damage: Record<Part, number>;
}
export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  pistol: { mag: 12, gap: 0.2, serverGap: 140, reload: 1.7, auto: false, damage: { head: 50, body: 25, legs: 18 } },
  smg: { mag: 30, gap: 0.1, serverGap: 70, reload: 2.2, auto: true, damage: { head: 34, body: 17, legs: 12 } },
};
/**
 * The Gatling of the zombie horde's shop (zombies/shop.ts): the submachine gun's slot, upgraded: a long belt, a
 * rate of fire half as slow again, a bit more punch. Not a weapon of its own on the wire (the network and the server
 * still see the submachine gun), so it needs no server change.
 */
export const GATLING: WeaponSpec = { mag: 150, gap: 0.062, serverGap: 50, reload: 3.6, auto: true, damage: { head: 38, body: 20, legs: 14 } };
/** a weapon name off the network: anything but 'smg' is the pistol (older games send nothing) */
export const cleanWeapon = (v: unknown): WeaponId => (v === 'smg' ? 'smg' : 'pistol');
/** the other gun, where swapping is allowed at all: a desktop only, never on a phone */
export const nextWeapon = (w: WeaponId, desktop: boolean): WeaponId => (desktop ? (w === 'smg' ? 'pistol' : 'smg') : w);

/** rounds in the pistol's magazine */
export const MAG = WEAPONS.pistol.mag;
/** seconds between two pistol shots (semi-automatic) */
export const FIRE_GAP = WEAPONS.pistol.gap;
/** the server accepts pistol shots this close together (ms) */
export const SERVER_FIRE_GAP = WEAPONS.pistol.serverGap;
/** seconds to change the pistol's magazine */
export const RELOAD = WEAPONS.pistol.reload;
/** metres a shot carries */
export const RANGE = 120;
/** seconds dead before being born again */
export const RESPAWN_DELAY = 4;
/** seconds a player just born cannot be hit */
export const PROTECT = 2;
/** seconds after the last hit before health starts coming back, and how fast it comes back (hp per second):
 * a body hit (25) is healed about 11 s after it landed, a near-death in about 30 s */
export const REGEN_DELAY = 5;
export const REGEN_RATE = 4;

export type Part = 'head' | 'body' | 'legs';
export const PARTS: Part[] = ['head', 'body', 'legs'];

/** damage of a hit on that part at that distance: full up to 40 m, then down to 60% at the end of the range */
export function damageFor(part: Part, dist: number, weapon: WeaponId = 'pistol'): number {
  const fall = dist <= 40 ? 1 : 1 - 0.4 * Math.min(1, (dist - 40) / (RANGE - 40));
  return Math.round(WEAPONS[weapon].damage[part] * fall);
}

/**
 * Where players are born, at the start and after dying: five open places in Carloforte, a few hundred metres
 * apart, each looking into its square or street (yaw 0 = north).
 */
export interface Spawn { name: string; x: number; z: number; yaw: number }
export const SPAWNS: Spawn[] = [
  { name: 'Piazza San Carlo', x: 3263.0, z: -658.0, yaw: -1.75 },
  { name: 'Piazza della Repubblica', x: 3314.0, z: -646.0, yaw: -1.6 },
  { name: 'Piazza Pegli', x: 3241.5, z: -332.0, yaw: 0 },              // in front of the monument (was Via Vittorio Emanuele, inside a building)
  { name: 'Piazza Carlo Emanuele III', x: 3411.0, z: -622.0, yaw: 1.6 },
  { name: 'Lungomare', x: 3497.0, z: -748.0, yaw: 0.4 },
];

/**
 * A spawn point for a player being born: at random among those with nobody alive within `clear` metres (a fair
 * start: not in front of a gun), else the one farthest from everybody.
 */
export function pickSpawn(others: { x: number; z: number }[], rnd: () => number = Math.random, clear = 25): number {
  const far = SPAWNS.map((s) => Math.min(Infinity, ...others.map((o) => Math.hypot(o.x - s.x, o.z - s.z))));
  const free = far.map((d, i) => (d >= clear ? i : -1)).filter((i) => i >= 0);
  if (free.length) return free[Math.min(free.length - 1, Math.floor(rnd() * free.length))];
  return far.indexOf(Math.max(...far));
}

/** a player as a target: feet position and what it is doing (player.ts Mode: 0 ground, 1 air, 2 swim, 3 dive) */
export interface Target { x: number; y: number; z: number; m?: number }
export interface Hit { t: number; part: Part }

/**
 * Where the ray o + t*d (d of unit length, t in metres) first meets the player: head (a sphere), body and legs
 * (upright cylinders); a swimmer is one sphere at the surface. null if it misses within maxT.
 */
export function hitPlayer(o: number[], d: number[], maxT: number, p: Target): Hit | null {
  let best: Hit | null = null;
  const take = (t: number | null, part: Part) => { if (t !== null && t >= 0 && t <= maxT && (!best || t < best.t)) best = { t, part }; };
  if (p.m === 2 || p.m === 3) {
    take(sphere(o, d, [p.x, p.y + 1.35, p.z], 0.42), 'body');
    return best;
  }
  take(sphere(o, d, [p.x, p.y + 1.6, p.z], 0.14), 'head');
  take(cylinder(o, d, p.x, p.z, 0.26, p.y + 0.86, p.y + 1.47), 'body');
  take(cylinder(o, d, p.x, p.z, 0.2, p.y, p.y + 0.86), 'legs');
  return best;
}

function sphere(o: number[], d: number[], c: number[], r: number): number | null {
  const ox = o[0] - c[0], oy = o[1] - c[1], oz = o[2] - c[2];
  const b = ox * d[0] + oy * d[1] + oz * d[2], cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return null;
  const s = Math.sqrt(disc), t0 = -b - s;
  return t0 >= 0 ? t0 : -b + s >= 0 ? 0 : null;
}

/** an upright cylinder (axis through (cx, cz), radius r, from y0 to y1), its sides and its two ends */
function cylinder(o: number[], d: number[], cx: number, cz: number, r: number, y0: number, y1: number): number | null {
  let best: number | null = null;
  const ox = o[0] - cx, oz = o[2] - cz;
  const a = d[0] * d[0] + d[2] * d[2];
  if (a > 1e-12) {
    const b = ox * d[0] + oz * d[2], c = ox * ox + oz * oz - r * r, disc = b * b - a * c;
    if (disc >= 0) {
      for (const t of [(-b - Math.sqrt(disc)) / a, (-b + Math.sqrt(disc)) / a]) {
        const y = o[1] + d[1] * t;
        if (t >= 0 && y >= y0 && y <= y1) { best = t; break; }
      }
    }
  }
  if (Math.abs(d[1]) > 1e-9) {
    for (const y of [y0, y1]) {
      const t = (y - o[1]) / d[1];
      if (t < 0) continue;
      const x = ox + d[0] * t, z = oz + d[2] * t;
      if (x * x + z * z <= r * r && (best === null || t < best)) best = t;
    }
  }
  return best;
}

/**
 * The gun in the hand: which one it is, its magazine, rate of fire and reload. Both guns keep their own
 * rounds while the other is out; swapping mid-reload leaves the magazine as it was. A new life starts with
 * the pistol, both magazines full.
 */
export class Gun {
  weapon: WeaponId = 'pistol';
  private ammoBy: Record<WeaponId, number> = { pistol: WEAPONS.pistol.mag, smg: WEAPONS.smg.mag };
  /** seconds left of a reload (0: not reloading) */
  reloading = 0;
  private cool = 0;

  /** the horde's Gatling is in the submachine gun's place (see GATLING) */
  gatling = false;
  get spec(): WeaponSpec { return this.gatling && this.weapon === 'smg' ? GATLING : WEAPONS[this.weapon]; }
  get ammo(): number { return this.ammoBy[this.weapon]; }
  set ammo(n: number) { this.ammoBy[this.weapon] = n; }

  update(dt: number) {
    this.cool = Math.max(0, this.cool - dt);
    if (this.reloading > 0) {
      this.reloading = Math.max(0, this.reloading - dt);
      if (this.reloading === 0) this.ammo = this.spec.mag;
    }
  }
  get ready() { return this.ammo > 0 && this.cool === 0 && this.reloading === 0; }
  /** pull the trigger: true if a round is fired */
  fire(): boolean {
    if (!this.ready) return false;
    this.ammo--;
    this.cool = this.spec.gap;
    return true;
  }
  /** start changing the magazine: true if it started (not already full or reloading) */
  reload(): boolean {
    if (this.reloading > 0 || this.ammo === this.spec.mag) return false;
    this.reloading = this.spec.reload;
    return true;
  }
  /** swap guns: true if the gun changed (a desktop only; the reload in progress is left unfinished) */
  swap(desktop: boolean): boolean {
    const w = nextWeapon(this.weapon, desktop);
    if (w === this.weapon) return false;
    this.weapon = w;
    this.reloading = 0;
    this.cool = Math.max(this.cool, 0.25);   // the swap itself takes a moment: no instant shot with the new gun
    return true;
  }
  /** a new life: the pistol, both magazines full */
  reset() {
    this.weapon = 'pistol';
    this.gatling = false;
    this.ammoBy = { pistol: WEAPONS.pistol.mag, smg: WEAPONS.smg.mag };
    this.reloading = 0; this.cool = 0;
  }
}
/** the gun as it was when there was only the pistol */
export class Pistol extends Gun {}

/** what the server keeps of each player for the shoot-out */
export interface Fighter {
  hp: number;
  /** ms: when it was born, when it died (0: alive), its last shot */
  bornAt: number; deadAt: number; lastShot: number;
  /** ms: when it was last hurt (0: never), and when regeneration was last applied */
  hurtAt?: number; regenAt?: number;
  kills: number; deaths: number;
  pose?: { x: number; y: number; z: number };
}
export const newFighter = (now: number): Fighter => ({ hp: MAX_HP, bornAt: now, deadAt: 0, lastShot: 0, kills: 0, deaths: 0, hurtAt: 0, regenAt: 0 });

/**
 * Health coming back on its own: REGEN_DELAY after the last hit it rises at REGEN_RATE hp/s up to full.
 * The server applies this (it keeps the health); the clients run the same numbers locally so the bar and the
 * overhead bars move smoothly between the server's messages. Returns the health now; a new hit resets the
 * wait (applyHit stamps hurtAt), the dead do not regenerate.
 */
export function regen(f: Fighter, now: number): number {
  if (f.deadAt || f.hp <= 0 || f.hp >= MAX_HP || !f.hurtAt) return f.hp;
  const from = Math.max(f.hurtAt + REGEN_DELAY * 1000, f.regenAt ?? 0);
  if (now <= from) return f.hp;
  f.hp = Math.min(MAX_HP, f.hp + REGEN_RATE * (now - from) / 1000);
  f.regenAt = now;
  if (f.hp >= MAX_HP) { f.hurtAt = 0; f.regenAt = 0; }
  return f.hp;
}

/** may this player fire now? (alive and not faster than that gun can); records the shot */
export function canShoot(f: Fighter, now: number, weapon: WeaponId = 'pistol'): boolean {
  if (f.deadAt || f.hp <= 0 || now - f.lastShot < WEAPONS[weapon].serverGap) return false;
  f.lastShot = now;
  return true;
}

/**
 * A hit the shooter's game reports on target: the damage it does, or why it is refused. Applies it (health,
 * death, kills and deaths); `killed` when it was the last one.
 */
export function applyHit(shooter: Fighter, target: Fighter, part: unknown, now: number, weapon: WeaponId = 'pistol'): { dmg: number; killed: boolean } | { refused: string } {
  if (!PARTS.includes(part as Part)) return { refused: 'part' };
  if (shooter === target) return { refused: 'self' };
  if (shooter.deadAt || shooter.hp <= 0) return { refused: 'shooter dead' };
  if (target.deadAt || target.hp <= 0) return { refused: 'target dead' };
  if (now - target.bornAt < PROTECT * 1000) return { refused: 'protected' };
  if (!shooter.pose || !target.pose) return { refused: 'no pose' };
  const dist = Math.hypot(shooter.pose.x - target.pose.x, shooter.pose.y - target.pose.y, shooter.pose.z - target.pose.z);
  if (dist > RANGE + 15) return { refused: 'range' };
  regen(target, now);                              // healed first, then hurt: the wait starts again from this hit
  const dmg = damageFor(part as Part, dist, weapon);
  target.hp = Math.max(0, target.hp - dmg);
  target.hurtAt = now; target.regenAt = now;
  if (target.hp > 0) return { dmg, killed: false };
  target.deadAt = now;
  target.deaths++;
  shooter.kills++;
  return { dmg, killed: true };
}

/** may this dead player be born again now? */
export const canRespawn = (f: Fighter, now: number): boolean => f.deadAt > 0 && now - f.deadAt >= RESPAWN_DELAY * 1000 - 300;
/** born again: full health, protected for a while */
export function respawn(f: Fighter, now: number): void { f.hp = MAX_HP; f.deadAt = 0; f.bornAt = now; f.hurtAt = 0; f.regenAt = 0; }
