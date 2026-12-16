/**
 * A car's damage, shared by the game and the server (like steal.ts): health, how bent each
 * part of the body is (the mesh really crumples there, car/model.ts), smoke, fire and the
 * explosion. A car shot in the body or crashed hard loses health where it was hit; at no
 * health left it catches fire first — visible flames for FIRE_SECONDS, time to get out and
 * run — and only then explodes, leaving a burnt wreck nobody can drive. Continued damage
 * while it burns shortens the fire, but never below FIRE_MIN_LEFT: no instant explosion,
 * however massive the crash or the burst that finished it.
 *
 * The state travels as one integer (encodeDamage): in a driven car's pose (steal.ts dm,
 * posewire.ts) and in a left car (dm), so other and late-joining players see the same bent,
 * smoking or burnt car. A burnt car stays burnt in that state; the explosion itself is an
 * event told once (server 'boom'), never replayed for somebody who joins later.
 */

export type Zone = 'front' | 'rear' | 'left' | 'right' | 'roof';
export const ZONES: Zone[] = ['front', 'rear', 'left', 'right', 'roof'];

/** 0 whole (however dented), 1 burning (flames, the clock running), 2 burnt wreck */
export type CarStage = 0 | 1 | 2;

export interface CarDamage {
  /** health left, 100 whole .. 0 (then it burns) */
  hp: number;
  /** how bent each part is, 0 straight .. 1 folded */
  zones: Record<Zone, number>;
  stage: CarStage;
  /** seconds of fire left before it explodes (stage 1 only; not on the wire: a car learnt
   * burning gets the whole fire again, which only ever gives its occupants more time) */
  fireLeft: number;
}

/** seconds a car burns, flames up, before it explodes */
export const FIRE_SECONDS = 5;
/** continued damage while burning can shorten the fire to this, never less */
export const FIRE_MIN_LEFT = 2;
/** health at or below which the engine smokes, then smokes hard and loses power */
export const SMOKE_HP = 65;
export const HEAVY_SMOKE_HP = 35;
/** a crash into something at this speed into it (m/s, ~13 km/h) or slower only taps: no dent */
export const CRASH_MIN = 3.5;
/** the blast reaches this far (m); inside the car it kills outright (blastDamage) */
export const BLAST_RADIUS = 12;

export const FRESH_DAMAGE_CODE = 100;   // encodeDamage(freshDamage()): explicit reset on the wire (race restart)
export const freshDamage = (): CarDamage => ({
  hp: 100, zones: { front: 0, rear: 0, left: 0, right: 0, roof: 0 }, stage: 0, fireLeft: 0,
});
export const isDamaged = (d: CarDamage) => d.hp < 100 || d.stage > 0;
export const isBurnt = (d: CarDamage) => d.stage === 2;

/** which part of the body a point in the car's frame (x right, y up, z back) belongs to */
export function zoneAt(local: readonly number[], s: { L: number; W: number; H: number }): Zone {
  const [x, y, z] = local;
  if (y > s.H - 0.22 && z > -s.L * 0.22 && z < s.L * 0.30) return 'roof';
  if (z < -s.L * 0.26) return 'front';
  if (z > s.L * 0.30) return 'rear';
  return x < 0 ? 'left' : 'right';
}

/** health one bullet in the body takes: the engine and the tank hurt most */
export function shotDamage(zone: Zone, weapon: string = 'pistol'): number {
  const base: Record<Zone, number> = { front: 9, rear: 6, left: 5, right: 5, roof: 4 };
  return weapon === 'smg' ? base[zone] * 0.65 : base[zone];
}

/**
 * Health a crash takes, by the speed into the obstacle (physics.ts impact, m/s): parking
 * taps under CRASH_MIN do nothing, a wall at 30 km/h dents and smokes a little, at
 * 50 km/h it folds the front and loses about a quarter of the car, at 70 km/h nearly half.
 */
export function crashDamage(speedInto: number): number {
  if (!(speedInto > CRASH_MIN)) return 0;
  return Math.min(55, (speedInto - CRASH_MIN) ** 1.35 * 1.15);
}

/**
 * Damage landed on a zone: the part bends, the health goes; at none left the car catches
 * fire (returned 'fire', once). While burning, more damage only hurries the explosion,
 * down to FIRE_MIN_LEFT. A burnt wreck takes nothing more.
 */
export function applyDamage(d: CarDamage, zone: Zone, amount: number): 'fire' | 'none' {
  if (d.stage === 2 || !(amount > 0)) return 'none';
  d.zones[zone] = Math.min(1, d.zones[zone] + amount / 48);
  if (d.stage === 1) {
    d.fireLeft = Math.max(FIRE_MIN_LEFT, d.fireLeft - amount * 0.05);
    return 'none';
  }
  d.hp = Math.max(0, d.hp - amount);
  if (d.hp > 0) return 'none';
  d.stage = 1;
  d.fireLeft = FIRE_SECONDS;
  return 'fire';
}

/** time passes: a burning car's clock runs out and it explodes (returned once) */
export function tickDamage(d: CarDamage, dt: number): 'explode' | 'none' {
  if (d.stage !== 1) return 'none';
  d.fireLeft -= dt;
  if (d.fireLeft > 0) return 'none';
  d.fireLeft = 0;
  d.stage = 2;
  d.hp = 0;
  for (const z of ZONES) d.zones[z] = Math.min(1, d.zones[z] + 0.35);
  return 'explode';
}

/** how much it smokes, 0 none .. 1 a thick column (the fire smokes most of all) */
export function smokeLevel(d: CarDamage): number {
  if (d.stage === 1) return 1;
  if (d.stage === 2) return 0.25;
  return d.hp > SMOKE_HP ? 0 : d.hp > HEAVY_SMOKE_HP ? 0.45 : 1;
}

/**
 * How the damage smoke is drawn (car/model.ts CarFireFx), by phase. Issue #318: the old
 * plume was a wall in front of the windscreen — dozens of huge, nearly opaque sprites
 * drifting back over the cabin (z+), growing without a cap. Now the smoke leaves from the
 * sides of the bonnet and drifts outwards (side, m/s) and up, so the middle of the
 * windscreen stays clear in first and third person while the two plumes beside the
 * A-pillars still read clearly from outside. Counts stay small: life/interval is the
 * steady number alive (light ~6, dense ~14, burning ~18 smoke + ~12 flames), opacity is
 * capped, and no puff grows past maxSize however long it lives.
 */
export interface SmokeFx {
  /** seconds between two puffs */ interval: number;
  /** seconds a puff lives */ life: number;
  /** sprite size at birth, m */ size: number;
  /** sprite size cap, m */ maxSize: number;
  /** peak opacity, 0..1 */ opacity: number;
  /** exponential growth rate, 1/s */ grow: number;
  /** upward speed at birth, m/s */ rise: number;
  /** outward speed away from the centreline, m/s */ side: number;
  /** drift towards the rear along the flanks, m/s (never over the windscreen centre) */ back: number;
}
export function smokeFx(level: number, burning: boolean): SmokeFx {
  if (burning) return { interval: 0.10, life: 1.8, size: 0.68, maxSize: 2.0, opacity: 0.48, grow: 0.55, rise: 2.2, side: 1.05, back: 0.5 };
  if (level >= 0.9) return { interval: 0.12, life: 1.65, size: 0.58, maxSize: 1.8, opacity: 0.40, grow: 0.55, rise: 1.9, side: 1.0, back: 0.45 };
  return { interval: 0.24, life: 1.35, size: 0.42, maxSize: 1.4, opacity: 0.26, grow: 0.5, rise: 1.5, side: 0.85, back: 0.35 };
}
/** the flames of the fire phase: fewer, smaller and less opaque than before, out at the
 *  flanks of the bonnet and cabin so the occupants can still see where to escape */
export const FLAME_FX = { perTick: 2, life: 0.58, size: 0.85, maxSize: 1.8, opacity: 0.78, grow: 0.8, rise: 2.4, side: 0.55, back: 0.35 };
/** sprites one car's fire effect may hold at once (the explosion burst is 47 of them) */
export const FIRE_POOL = 56;

/** the engine's strength left, 1 whole .. 0 a wreck: it fades as the car is hurt */
export function powerFactor(d: CarDamage): number {
  if (d.stage === 2) return 0;
  if (d.stage === 1) return 0.35;
  return d.hp > 50 ? 1 : d.hp > 25 ? 0.75 : 0.5;
}

/**
 * What an explosion does to somebody: inside the car (driver or passenger) it kills
 * outright; nearby it hurts by distance, hard up close and nothing past BLAST_RADIUS;
 * peaceful mode protects completely, as it does from bullets.
 */
export function blastDamage(dist: number, inside: boolean, peaceful: boolean): number {
  if (peaceful) return 0;
  if (inside) return 100;
  if (!(dist < BLAST_RADIUS)) return 0;
  if (dist <= 3) return 80;
  return Math.round(80 * (1 - (dist - 3) / (BLAST_RADIUS - 3)));
}

/** the state as one integer for the wire: hp 7 bits, each zone 4, the stage 2 */
export function encodeDamage(d: CarDamage): number {
  let v = Math.round(Math.max(0, Math.min(100, d.hp)));
  ZONES.forEach((z, i) => { v |= Math.round(Math.max(0, Math.min(1, d.zones[z])) * 15) << (7 + i * 4); });
  return v | (d.stage << 27);
}

/** a damage state off the network, checked; undefined when it is not one (or a whole car) */
export function cleanDamage(v: unknown): CarDamage | undefined {
  if (!Number.isInteger(v) || (v as number) < 0 || (v as number) >= 2 ** 29) return undefined;
  const n = v as number, hp = n & 127, stage = (n >> 27) & 3;
  if (hp > 100 || stage > 2) return undefined;
  const d = freshDamage();
  d.hp = stage > 0 ? 0 : hp;
  d.stage = stage as CarStage;
  d.fireLeft = stage === 1 ? FIRE_SECONDS : 0;
  ZONES.forEach((z, i) => { d.zones[z] = ((n >> (7 + i * 4)) & 15) / 15; });
  return isDamaged(d) ? d : undefined;
}

/** the worse of two reports of the same car (damage only ever accumulates, like the glass) */
export function mergeDamage(a: CarDamage | undefined, b: CarDamage | undefined): CarDamage | undefined {
  if (!a) return b;
  if (!b) return a;
  const d = freshDamage();
  d.hp = Math.min(a.hp, b.hp);
  d.stage = Math.max(a.stage, b.stage) as CarStage;
  if (d.stage > 0) d.hp = 0;
  d.fireLeft = d.stage === 1 ? Math.min(a.stage === 1 ? a.fireLeft : FIRE_SECONDS, b.stage === 1 ? b.fireLeft : FIRE_SECONDS) : 0;
  for (const z of ZONES) d.zones[z] = Math.max(a.zones[z], b.zones[z]);
  return d;
}

/**
 * Where a body vertex (car frame: x right, y up, z back, origin on the ground) ends up
 * with the zones bent as they are: a frontal hit folds the nose back and drops the bonnet,
 * a side hit pushes the door in, a rear hit shortens the boot, a roof hit presses it down.
 * The cabin middle barely moves, so seats, glass and wheels stay where they belong.
 */
export function deformVertex(x: number, y: number, z: number,
  s: { L: number; W: number; H: number }, zones: Record<Zone, number>): [number, number, number] {
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const smooth = (v: number) => { const u = clamp01(v); return u * u * (3 - 2 * u); };
  let px = x, py = y, pz = z;
  const f = zones.front;
  if (f > 0) {
    const w = smooth((-s.L * 0.14 - z) / (s.L * 0.36));        // 1 at the nose, 0 by the windscreen
    pz += f * 0.37 * w ** 1.4;                                  // the nose folds back
    py += f * 0.09 * w * clamp01((y - 0.55) / Math.max(0.2, s.H - 0.55));   // the bonnet buckles up
    px *= 1 - 0.10 * f * w;                                     // and pinches in
  }
  const r = zones.rear;
  if (r > 0) {
    const w = smooth((z - s.L * 0.10) / (s.L * 0.40));         // 1 at the tail
    pz -= r * 0.40 * w ** 1.4;                                  // the boot shortens
    py -= r * 0.14 * w * clamp01((y - 0.35) / Math.max(0.2, s.H - 0.35));
    px *= 1 - 0.12 * r * w;
  }
  for (const [zone, sg] of [['left', -1], ['right', 1]] as const) {
    const d = zones[zone];
    if (d <= 0) continue;
    const side = smooth((sg * x - s.W * 0.10) / (s.W * 0.40)); // 1 at that flank
    const along = smooth(1 - Math.abs(z - s.L * 0.02) / (s.L * 0.42));   // the door, not the wings
    const up = clamp01(1 - Math.abs(y - s.H * 0.45) / (s.H * 0.55));
    px -= sg * d * 0.32 * side * along * (0.35 + 0.65 * up);    // the door pushes in
  }
  const roof = zones.roof;
  if (roof > 0) {
    const w = smooth((y - s.H * 0.62) / (s.H * 0.38)) * smooth(1 - Math.abs(z - s.L * 0.04) / (s.L * 0.34));
    py -= roof * 0.30 * w;                                      // the roof presses down
  }
  return [px, Math.max(0.02, py), pz];
}
