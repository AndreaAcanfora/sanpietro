import { cleanDamage, encodeDamage, freshDamage, type CarDamage } from './damage';

/**
 * Broken abandoned cars (#339): the pure decisions, shared by the host controller in main.ts
 * and the tests. A car counts as broken when it is a burnt wreck or so damaged the engine
 * barely pulls (hp at or below BROKEN_HP: power factor 0.5 and heavy smoke); a burning car
 * is left to explode first — nobody hammers a car that is on fire. In town an existing
 * companion walks to it, hammers it back to new over REPAIR_SECONDS, then drives it home;
 * outside town it quietly returns new to its parking place once nobody is near enough to
 * see either end of the move.
 */
export const REPAIR_SECONDS = 60;
export const BROKEN_HP = 20;
/** nobody this close (m) to the wreck or to its home may see the outside-town reset */
export const UNSEEN_M = 120;

export function isBrokenDamage(dm: number | undefined): boolean {
  const d = cleanDamage(dm);
  return !!d && d.stage !== 1 && (d.stage === 2 || d.hp <= BROKEN_HP);
}

/**
 * Carloforte inhabited: an ellipse over the built-up town. Centre on the old town between
 * the lungomare (x≈3400) and the western streets (x≈2950), from Piazza Pegli (z≈-340) in
 * the north to the Carabinieri and the walls (z≈-1090) in the south. Giunco, Guidi, the
 * dam, the heliport and the coast roads fall outside, so a wreck there resets unseen.
 */
export const TOWN = { x: 3300, z: -700, rx: 380, rz: 520 };
export function inTown(x: number, z: number): boolean {
  const dx = (x - TOWN.x) / TOWN.rx, dz = (z - TOWN.z) / TOWN.rz;
  return dx * dx + dz * dz <= 1;
}

/** the damage part-way through the hammering: dents, health and burnt stage all ease back
 *  to new with `p` (0..1), so the car visibly straightens and stops smoking as she works */
export function repairDamageAt(startDm: number | undefined, p: number): CarDamage {
  const d = cleanDamage(startDm) ?? freshDamage();
  const k = Math.max(0, Math.min(1, p));
  const out = freshDamage();
  out.hp = Math.round(d.hp + (100 - d.hp) * k);
  for (const z of Object.keys(out.zones) as (keyof CarDamage['zones'])[])
    out.zones[z] = d.zones[z] * (1 - k);
  // the burnt shell clears in the last stretch, not at the first hammer blow
  out.stage = d.stage === 2 && k < 0.75 ? 2 : 0;
  if (out.stage === 2) out.hp = Math.min(out.hp, 40);
  return out;
}
export const repairCodeAt = (startDm: number | undefined, p: number): number =>
  p >= 1 ? encodeDamage(freshDamage()) : encodeDamage(repairDamageAt(startDm, p));

/** broken panes come back one by one over the minute (lowest bits first) */
export function repairGlassAt(startGlass: number, p: number): number {
  const bits = [1, 2, 4, 8, 16, 32].filter((b) => startGlass & b);
  const fixed = Math.floor(Math.max(0, Math.min(1, p)) * (bits.length + 1));
  let g = startGlass;
  for (let i = 0; i < fixed && i < bits.length; i++) g &= ~bits[i];
  return p >= 1 ? 0 : g;
}

export interface BrokenCar { id: string; x: number; z: number; dm?: number; glass: number }
export interface PlayerAt { x: number; z: number }

/** an outside-town wreck may vanish only when no player is near it or near its home */
export function unseenReset(car: BrokenCar, home: { x: number; z: number }, players: PlayerAt[]): boolean {
  if (inTown(car.x, car.z)) return false;
  return players.every((p) =>
    Math.hypot(p.x - car.x, p.z - car.z) > UNSEEN_M &&
    Math.hypot(p.x - home.x, p.z - home.z) > UNSEEN_M);
}

/**
 * The town queue: broken cars in town, oldest first, one job at a time (a single companion
 * leaves her routine; the others keep living). A car already being recovered, taken by a
 * player, or cooling down after an aborted job is not handed out again.
 */
export class RecoveryQueue {
  private order: string[] = [];
  private seen = new Map<string, BrokenCar>();
  private cooldown = new Map<string, number>();
  /** note the broken cars standing in town now (called on every scan) */
  observe(cars: BrokenCar[], taken: Set<string>, now: number) {
    const live = new Set<string>();
    for (const c of cars) {
      if (!inTown(c.x, c.z) || taken.has(c.id)) continue;
      live.add(c.id);
      if (!this.seen.has(c.id)) this.order.push(c.id);
      this.seen.set(c.id, c);
    }
    this.order = this.order.filter((id) => live.has(id));
    for (const id of [...this.seen.keys()]) if (!live.has(id)) this.seen.delete(id);
    for (const [id, until] of [...this.cooldown]) if (until <= now) this.cooldown.delete(id);
  }
  /** the next car to recover, or undefined while the one job is busy / all cool down */
  next(activeId: string | undefined, now: number): BrokenCar | undefined {
    if (activeId) return undefined;
    for (const id of this.order) {
      if ((this.cooldown.get(id) ?? 0) > now) continue;
      return this.seen.get(id);
    }
    return undefined;
  }
  /** a job was abandoned (player took/damaged the car, route blocked): retry later, once */
  cool(id: string, now: number, seconds = 30) { this.cooldown.set(id, now + seconds); }
  get size() { return this.order.length; }
}

/** do two oriented car rectangles overlap (home parking place occupied)? SAT on both frames */
export function carsOverlap(
  a: { x: number; z: number; yaw: number; W: number; L: number },
  b: { x: number; z: number; yaw: number; W: number; L: number },
  pad = 0,
): boolean {
  const axes = [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2];
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const t of axes) {
    // axis in world: car frame u=(cos,-sin), w=(sin,cos) for yaw t (fleet carToWorld)
    const ax = Math.cos(t), az = -Math.sin(t);
    const ra = (a.W / 2 + pad) * Math.abs(Math.cos(t - a.yaw)) + (a.L / 2 + pad) * Math.abs(Math.sin(t - a.yaw));
    const rb = (b.W / 2 + pad) * Math.abs(Math.cos(t - b.yaw)) + (b.L / 2 + pad) * Math.abs(Math.sin(t - b.yaw));
    if (Math.abs(dx * ax + dz * az) > ra + rb) return false;
  }
  return true;
}
