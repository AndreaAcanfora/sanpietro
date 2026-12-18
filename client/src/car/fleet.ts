import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { boxSegments, type Colliders } from '../colliders';
import { carEnvironment } from '../models';
import { carClass, makeModel, STILL, type CarClass, type VehicleModel } from './model';
import type { LeftCar, Side } from './steal';
import { fetchJSON, worldUrl } from '../world';
import { carShot, PANE_BIT, type CarShot } from './glass';
import { cleanDamage, encodeDamage, mergeDamage, shotDamage, zoneAt, FRESH_DAMAGE_CODE } from './damage';
import { carsOverlap, isBrokenDamage, type BrokenCar } from './recovery';

/** a parked car (world/cars/parked.json: pipeline/survey_parking.py and the photographed ones) */
export interface Parked { id: string; kind: string; colour: string; x: number; y: number; z: number; yaw: number }
/** a car moved from where it was parked: its place now, broken into (glass: the panes broken, glass.ts PANE_BIT; none: the driver's front side window),
 * the wires joined (starts without a key) */
/** dm: the damage on it (damage.ts encodeDamage), absent for a whole car */
export interface Moved { x: number; y: number; z: number; yaw: number; broken: boolean; hot: boolean; glass?: number; dm?: number }

/** materials left out of the instanced cars: the cabin cannot be seen through their dark glass, nor the underbody */
const HIDDEN = new Set(['car_interior', 'car_seat', 'car_dash', 'car_gauges', 'car_steer', 'car_seal', 'car_underbody']);
type Part = 'paint' | 'glass' | 'rest';
const PARTS: Part[] = ['paint', 'glass', 'rest'];

/** point (u, w) of a car's frame at (x, z, yaw) in the world (three.js turn about +y) */
export function carToWorld(x: number, z: number, yaw: number, u: number, w: number): [number, number] {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [x + u * c + w * s, z - u * s + w * c];
}

/**
 * The town's parked cars, many hundreds, and a few dozen two-wheelers (spec.bike: leaning on their side stands, taken
 * by the left only): drawn instanced per class (paint with each car's colour, dark glass, the
 * rest with its colours in the vertices), in full near the player and as a coarse copy (vertex clustering) further
 * out, nothing past `far`. Each is an obstacle (a box, colliders `car:<id>`).
 *
 * A car that has been taken (stolen: drive.ts; or by another player) is no longer drawn here; once left somewhere it
 * comes back as a full model (CarModel) where it was left, with its window broken, until too many are about and the
 * oldest goes back to the instanced ones (at its new place).
 */
export class Fleet {
  group = new THREE.Group();
  cars: Parked[] = [];
  private byId = new Map<string, Parked>();
  private cls = new Map<string, CarClass>();
  private inst = new Map<string, Record<'near' | 'far', Record<Part, THREE.InstancedMesh>>>();
  /** taken: drawn by whoever drives it */
  private taken = new Set<string>();
  /** where each car was parked originally (#339): never mutated, however far it travels */
  private home = new Map<string, Parked>();
  /** a car away from home (or damaged at home): its state even when drawn instanced again,
   *  so its place and damage survive the loose-model cap */
  private state = new Map<string, Moved>();
  /** a car a companion is driving home (#339): nobody else gets in */
  private reserved = new Set<string>();
  /** left somewhere: a full model */
  private loose = new Map<string, { model: VehicleModel; moved: Moved; at: number }>();
  private lastX = Infinity; private lastZ = Infinity; private lastY = 0; private dirty = true; private t = 0;
  /** draw radius in full and coarse (m) */
  near = 60; far = 260;
  ready = false;
  /** ground under a point (the slope under a car near the player) */
  ground?: (x: number, z: number, y: number) => number;
  static LOOSE = 12;
  /** a class parked fewer times than this is loaded after the others (init) */
  static RARE = 20;

  constructor(private colliders: Colliders, private lamps: { value: number }, coarse = false) {
    if (coarse) { this.near = 35; this.far = 140; }
    this.group.name = 'cars';
  }

  async init(): Promise<void> {
    try { this.cars = await fetchJSON<Parked[]>(worldUrl(`${import.meta.env.BASE_URL}world/cars/parked.json`)); }
    catch { return; }   // no parked cars this session rather than a half-loaded fleet
    // the Napoleone two-wheelers (the mission scooter among them) are parked nose-out
    // towards the sea in parked.json: a tablet player whose first input is the gas
    // went straight across the lungomare, hit the wall and ended in the water, every
    // time. Park them along the lungomare instead, facing north up the road.
    for (const c of this.cars) if (c.id.startsWith('napoleone')) c.yaw = 0.12;
    for (const c of this.cars) { this.byId.set(c.id, c); this.home.set(c.id, { ...c }); }
    const load = async (k: string) => {
      try { const c = await carClass(k); this.cls.set(k, c); if (!this.inst.has(k)) this.build(k, c); } catch (e) { console.warn('car class', k, e); }
    };
    const [common, rare] = byRarity(this.cars, Fleet.RARE);
    await Promise.all(common.map(load));
    for (const c of this.cars) this.collide(c.id, c);
    this.ready = true; this.dirty = true;
    this.placeLeft(this.pending.splice(0));
    // the classes parked only a handful of times (the rally hatch, the mid-engined car, the coupé) after the town's others, so
    // they do not hold those up: their cars appear when they come
    for (const k of rare) {
      load(k).then(() => {
        for (const c of this.cars) if (c.kind === k && !this.taken.has(c.id) && !this.loose.has(c.id)) this.collide(c.id, c);
        this.dirty = true;
        this.placeLeft(this.waiting.splice(0));
      });
    }
  }

  get(id: string): Parked | undefined { return this.byId.get(id); }

  /** a class loaded in the background (Paolino's race car picked last, lent at a race's start) */
  preload(kind: string) {
    if (this.cls.has(kind) || this.loading.has(kind)) return;
    this.loading.add(kind);
    carClass(kind).then((c) => { this.cls.set(kind, c); }).catch((e) => console.warn('car class', kind, e)).finally(() => this.loading.delete(kind));
  }
  private loading = new Set<string>();
  /** the cars put down by spawn: never drawn by the instanced copies (a class of them may also be parked in town,
   * and its instances are only as many as those) */
  private nowhere = new Set<string>();
  /**
   * A car that is parked nowhere (Paolino lends his for the races): put where `p` says and drawn in full there, as a
   * car left by a player is. Undefined while its class is still loading (preload).
   */
  spawn(p: Parked): Parked | undefined {
    const have = this.byId.get(p.id);
    if (have) return have;
    if (!this.ready || !this.cls.has(p.kind)) { this.preload(p.kind); return undefined; }
    this.cars.push(p);
    this.byId.set(p.id, p);
    this.nowhere.add(p.id);
    this.leave(p.id, { x: p.x, y: p.y, z: p.z, yaw: p.yaw, broken: false, hot: true });
    return p;
  }
  classOf(kind: string): CarClass | undefined { return this.cls.get(kind); }

  /** a shot among the parked and left cars: the nearest glass pane (or body) it meets, and
   * breaking that pane (a parked car becomes a full model there, its window gone or cracked) */
  /** our own shot broke a parked/left car's pane: tell the server, so it stays broken for
   * everybody (a left car with s: 1, steal.ts). Another player's shot is re-derived here from
   * their tracer (main.ts) and must not echo back. */
  onShotGlass?: (c: LeftCar) => void;
  /** a left/parked car burnt through and exploded here: hurt whoever is near, tell the server */
  onExplode?: (id: string, at: { x: number; y: number; z: number }) => void;
  shoot(o: readonly number[], d: readonly number[], maxT: number): (CarShot & { breakIt(remote?: boolean, weapon?: string): void }) | null {
    let best: (CarShot & { breakIt(remote?: boolean, weapon?: string): void }) | null = null;
    for (const c of this.cars) {
      if (this.taken.has(c.id)) continue;
      const at = this.where(c.id)!;
      if (Math.hypot(at.x - o[0], at.z - o[2]) > maxT + 4) continue;
      const cls = this.cls.get(c.kind);
      if (!cls || cls.spec.bike) continue;
      const loose = this.loose.get(c.id);
      const broken = loose?.model.glassMask ?? (loose?.moved.glass ?? 0);
      const hit = carShot(cls.spec, at, o, d, Math.min(maxT, best?.t ?? maxT), broken);
      if (!hit) continue;
      const pane = hit.pane, local = hit.local;
      best = { ...hit, breakIt: (remote = false, weapon = 'pistol') => {
        // a body panel: the part bends and the car loses health there (damage.ts); a pane:
        // the glass breaks as before. Either way a parked car becomes a full model here.
        const open = pane === 'l' || pane === 'r';
        let l = this.loose.get(c.id);
        if (!l) {
          this.leave(c.id, { x: at.x, y: at.y, z: at.z, yaw: at.yaw, broken: open, hot: false,
            glass: pane ? PANE_BIT[pane] : 0 });
          l = this.loose.get(c.id);
        }
        if (!l) return;
        if (pane) {
          l.model.breakGlass(pane, local);
          if (open) l.moved.broken = true;
          l.moved.glass = l.model.glassMask;
        } else {
          l.model.hurt(zoneAt(local, cls.spec), shotDamage(zoneAt(local, cls.spec), weapon));
          l.moved.dm = l.model.damageCode;
        }
        this.state.set(c.id, { ...l.moved });
        if (!remote) this.onShotGlass?.({ id: c.id, x: +l.moved.x.toFixed(2), y: +l.moved.y.toFixed(2),
          z: +l.moved.z.toFixed(2), yaw: +l.moved.yaw.toFixed(4), g: l.model.glassMask, s: 1,
          ...(l.model.damageCode ? { dm: l.model.damageCode } : {}) });
      } };
    }
    return best;
  }
  /** a crash into a left car at (x, z): the part facing the hit bends too (car-car impacts
   * damage both cars). Parked instanced cars are promoted when shot; a crash promotes too. */
  hurtNear(x: number, z: number, amount: number, exceptId?: string): boolean {
    let best: { id: string; at: Moved; d: number } | undefined;
    for (const c of this.cars) {
      if (c.id === exceptId || this.taken.has(c.id)) continue;
      const at = this.where(c.id)!;
      const d = Math.hypot(at.x - x, at.z - z);
      if (d < 3.2 && (!best || d < best.d)) best = { id: c.id, at, d };
    }
    if (!best) return false;
    const c = this.byId.get(best.id)!, cls = this.cls.get(c.kind);
    if (!cls || cls.spec.bike) return false;
    let l = this.loose.get(best.id);
    if (!l) { this.leave(best.id, { ...best.at }); l = this.loose.get(best.id); }
    if (!l) return false;
    const dx = x - best.at.x, dz = z - best.at.z, co = Math.cos(best.at.yaw), sn = Math.sin(best.at.yaw);
    const local: [number, number, number] = [dx * co - dz * sn, cls.spec.H * 0.45, dx * sn + dz * co];
    l.model.hurt(zoneAt(local, cls.spec), amount);
    l.moved.dm = l.model.damageCode;
    this.state.set(best.id, { ...l.moved });
    this.onShotGlass?.({ id: best.id, x: +l.moved.x.toFixed(2), y: +l.moved.y.toFixed(2), z: +l.moved.z.toFixed(2),
      yaw: +l.moved.yaw.toFixed(4), g: l.model.glassMask, s: 1, ...(l.model.damageCode ? { dm: l.model.damageCode } : {}) });
    return true;
  }
  /** bend one named car (a companion crashed the car she is driving home, #339) */
  hurtCar(id: string, zone: Parameters<VehicleModel['hurt']>[0], amount: number) {
    if (!this.ensureLoose(id)) return;
    const l = this.loose.get(id)!;
    l.model.hurt(zone, amount);
    l.moved.dm = l.model.damageCode;
    this.state.set(id, { ...l.moved });
  }
  /** draw a left car's explosion (the server told us it went up) */
  burstVisual(id: string) { this.loose.get(id)?.model.burstVisual(); }
  /** where a car is now (moved, or parked) */
  where(id: string): Moved | undefined {
    const l = this.loose.get(id);
    if (l) return l.moved;
    const st = this.state.get(id);
    if (st) return { ...st };
    const p = this.byId.get(id);
    return p && { x: p.x, y: p.y, z: p.z, yaw: p.yaw, broken: false, hot: false };
  }
  /** the original parking place (#339), undefined for a car parked nowhere (race cars) */
  homeOf(id: string): Parked | undefined { return this.home.get(id); }
  isTaken(id: string) { return this.taken.has(id); }
  isReserved(id: string) { return this.reserved.has(id); }
  reserve(id: string, on: boolean) { if (on) this.reserved.add(id); else this.reserved.delete(id); }
  /** broken abandoned cars (#339): not taken, not a race car, not a two-wheeler */
  brokenCars(): BrokenCar[] {
    const out: BrokenCar[] = [];
    for (const c of this.cars) {
      if (this.taken.has(c.id) || this.nowhere.has(c.id) || !this.home.has(c.id)) continue;
      if (this.cls.get(c.kind)?.spec.bike) continue;
      const at = this.where(c.id);
      if (at && isBrokenDamage(at.dm))
        out.push({ id: c.id, x: at.x, z: at.z, dm: at.dm, glass: at.glass ?? (at.broken ? 1 : 0) });
    }
    return out;
  }
  /** the full model of a loose car, if it is drawn in full */
  modelOf(id: string) { return this.loose.get(id)?.model; }
  /** make sure a car is drawn in full (the recovery moves/repairs the real model) */
  ensureLoose(id: string): boolean {
    if (this.loose.has(id)) return true;
    const at = this.where(id);
    if (!at || this.taken.has(id)) return false;
    this.leave(id, { ...at });
    return this.loose.has(id);
  }
  /** move a loose car (a companion driving it home, #339): model, collider and state follow */
  moveLoose(id: string, at: { x: number; y: number; z: number; yaw: number }, look?: Parameters<VehicleModel['look']>[0]) {
    if (!this.ensureLoose(id)) return;
    const l = this.loose.get(id)!;
    Object.assign(l.moved, at);
    this.placeLoose(l.model, l.moved);
    if (look) l.model.look(look);
    this.collide(id, l.moved);
    this.state.set(id, { ...l.moved });
  }
  /** set a loose car's damage and glass exactly (the hammering repair, #339: damage goes
   *  down here, which leave()'s merge would refuse) */
  setRepair(id: string, dm: number | undefined, glass: number) {
    if (!this.ensureLoose(id)) return;
    const l = this.loose.get(id)!;
    if (dm === undefined) l.model.repair(); else l.model.setDamage(dm);
    l.model.smashed = glass;
    l.moved.dm = dm; l.moved.glass = glass; l.moved.broken = !!(glass & 3);
    this.state.set(id, { ...l.moved });
  }
  /** back new to the original parking place (#339): instanced again, damage and glass gone */
  restoreHome(id: string) {
    const home = this.home.get(id);
    if (!home) return;
    const l = this.loose.get(id);
    if (l) { this.loose.delete(id); l.model.dispose(); }
    this.state.delete(id); this.reserved.delete(id); this.taken.delete(id);
    const p = this.byId.get(id);
    if (p) Object.assign(p, { x: home.x, y: home.y, z: home.z, yaw: home.yaw });
    this.collide(id, home);
    this.dirty = true;
  }
  /** is another car standing in this car's home bay? */
  homeOccupied(id: string): boolean {
    const home = this.home.get(id);
    if (!home) return false;
    const hs = this.cls.get(home.kind)?.spec;
    const a = { x: home.x, z: home.z, yaw: home.yaw, W: hs?.W ?? 1.8, L: hs?.L ?? 4.2 };
    for (const c of this.cars) {
      if (c.id === id || this.taken.has(c.id)) continue;
      const at = this.where(c.id);
      if (!at || Math.hypot(at.x - home.x, at.z - home.z) > 8) continue;
      const s = this.cls.get(c.kind)?.spec;
      if (carsOverlap(a, { x: at.x, z: at.z, yaw: at.yaw, W: s?.W ?? 1.8, L: s?.L ?? 4.2 })) return true;
    }
    return false;
  }

  /** the car to steal or get into: the nearest with a front door (where one stands to open it: the driver's on the
   * left, the passenger's its mirror image) within r of (x, z), not taken, that `ok` allows (room to stand there);
   * and the side of that door */
  nearest(x: number, z: number, r: number, ok?: (car: Parked, at: Moved, side: Side) => boolean): { car: Parked; at: Moved; side: Side } | undefined {
    let best: { car: Parked; at: Moved; side: Side } | undefined, bd = r;
    for (const c of this.cars) {
      if (this.taken.has(c.id) || this.reserved.has(c.id)) continue;
      const at = this.where(c.id)!;
      if (cleanDamage(at.dm)?.stage === 2) continue;    // a burnt wreck cannot be driven
      if (Math.abs(at.x - x) > r + 4 || Math.abs(at.z - z) > r + 4) continue;
      const s = this.cls.get(c.kind)?.spec;
      if (!s) continue;
      for (const side of s.bike ? ['l'] as const : ['l', 'r'] as const) {
        const [sx, sz] = carToWorld(at.x, at.z, at.yaw, side === 'l' ? s.stand[0] : -s.stand[0], s.stand[2]);
        const d = Math.hypot(sx - x, sz - z);
        if (d < bd && (!ok || ok(c, at, side))) { bd = d; best = { car: c, at, side }; }
      }
    }
    return best;
  }

  /** a car is taken (by us or another player): not drawn here, no obstacle; its full model if it was loose */
  take(id: string): VehicleModel | undefined {
    this.taken.add(id);
    this.state.delete(id); this.reserved.delete(id);
    this.colliders.remove(`car:${id}`);
    const l = this.loose.get(id);
    this.loose.delete(id);
    this.dirty = true;
    if (l) { l.model.root.removeFromParent(); return l.model; }
    return undefined;
  }

  /** a car left at m (by us: give its model; by another player: one is made). It stays drawn in full there */
  leave(id: string, m: Moved, model?: VehicleModel) {
    const c = this.byId.get(id);
    this.taken.delete(id);
    if (!c) { model?.dispose(); return; }
    // a fresh car put back exactly in its own bay (#339, and any reset that lands there):
    // it is simply a parked car again, instanced, not a loose model standing at home
    const home = this.home.get(id);
    if (m.dm === FRESH_DAMAGE_CODE && home && !this.nowhere.has(id) &&
        Math.hypot(m.x - home.x, m.z - home.z) < 0.6) {
      model?.dispose();
      this.restoreHome(id);
      return;
    }
    const old = this.loose.get(id);
    if (old && model && old.model !== model) old.model.dispose();
    const cls = this.cls.get(c.kind);
    const mdl = model ?? old?.model ?? (cls ? makeModel(cls, c.colour, this.lamps) : undefined);
    if (!mdl) return;
    if (m.dm === FRESH_DAMAGE_CODE) { mdl.repair(); m = { ...m, dm: undefined, glass: 0, broken: false }; }
    mdl.smashed = m.glass ?? (m.broken ? 1 : 0);   // shot panes stay broken even on a car never broken into
    // the damage left on it, never less than the model already carries (damage only accumulates)
    const dm = m.dm === FRESH_DAMAGE_CODE ? undefined : mergeDamage(cleanDamage(m.dm), mdl.damage.hp < 100 || mdl.damage.stage ? mdl.damage : undefined);
    if (dm) { mdl.setDamage(dm); m = { ...m, dm: encodeDamage(dm) }; }
    mdl.look({ ...STILL });
    this.placeLoose(mdl, m);
    this.group.add(mdl.root);
    this.loose.set(id, { model: mdl, moved: { ...m }, at: performance.now() });
    this.state.set(id, { ...m });
    this.collide(id, m, c.kind);
    // too many full models about: the oldest goes back to the instanced ones, where it was left
    if (this.loose.size > Fleet.LOOSE) {
      // (not a car parked nowhere, such as Paolino's race cars: it has no instanced copy to go back to)
      const [oid, o] = [...this.loose].filter(([i]) => !this.nowhere.has(i) && !this.reserved.has(i) && this.inst.has(this.byId.get(i)?.kind ?? ''))
        .sort((a, b) => (((a[1].model.glassMask || a[1].moved.dm) ? 1 : 0) - ((b[1].model.glassMask || b[1].moved.dm) ? 1 : 0)) || a[1].at - b[1].at)[0] ?? [];
      if (!oid || !o) { this.dirty = true; return; }
      this.loose.delete(oid);
      o.model.dispose();
      // its place and damage stay in `state` (the parked record keeps the home bay, #339)
      this.state.set(oid, { ...o.moved });
      this.collide(oid, o.moved);
    }
    this.dirty = true;
  }

  /** cars left by the players (from the server): each where it was left, its windows broken, started without a key.
   * Before the fleet is ready they wait */
  placeLeft(list: LeftCar[]) {
    if (!this.ready) { this.pending.push(...list); return; }
    for (const c of list) {
      const p = this.byId.get(c.id);
      if (!p || this.taken.has(c.id)) continue;
      if (!this.cls.has(p.kind)) { this.waiting.push(c); continue; }       // a rare class still loading (init)
      this.leave(c.id, { x: c.x, y: c.y, z: c.z, yaw: c.yaw, broken: !c.s || !!((c.g ?? 0) & 3), hot: !c.s, glass: c.g ?? (c.s ? 0 : 1), dm: c.dm });   // s: only shot at, never stolen
    }
  }
  /** the whole list from a (new) server: cars left on the old island go back to where they were parked */
  resetLeft(list: LeftCar[]) {
    if (!this.ready) { this.pending = [...list]; return; }
    const keep = new Set(list.map((c) => c.id));
    for (const [id, l] of [...this.loose]) {
      if (keep.has(id) || this.taken.has(id)) continue;
      this.loose.delete(id);
      l.model.dispose();
    }
    for (const id of [...this.state.keys()]) {
      if (keep.has(id) || this.taken.has(id)) continue;
      this.state.delete(id);
      const home = this.home.get(id), p = this.byId.get(id);
      if (home && p) { Object.assign(p, { x: home.x, y: home.y, z: home.z, yaw: home.yaw }); this.collide(id, home); }
    }
    this.dirty = true;
    this.placeLeft(list);
  }
  private pending: LeftCar[] = [];
  private waiting: LeftCar[] = [];

  /** an obstacle that moves (another player's car): its box where it is now, or none */
  obstacle(key: string, at: { x: number; y: number; z: number; yaw: number } | null, kind?: string) {
    if (!at) { this.colliders.remove(key); return; }
    const s = this.cls.get(kind ?? '')?.spec;
    if (s) this.colliders.set(key, boxSegments(at.x, at.z, at.yaw, [-s.W / 2 + 0.04, -s.L / 2 + 0.06], [s.W / 2 - 0.04, s.L / 2 - 0.06], at.y + s.H - 0.1));
  }

  /** a taken car given back where it was (another player left the game in it) */
  release(id: string) {
    if (!this.taken.delete(id)) return;
    const at = this.where(id);
    if (at) this.collide(id, at);
    this.dirty = true;
  }

  private placeLoose(mdl: VehicleModel, m: Moved) {
    const s = mdl.spec;
    const [pitch, roll] = this.slopeAt(m.x, m.z, m.yaw, s.wheelbase, s.track, s.L / 2 - s.front_overhang, m.y);
    mdl.place(m.x, m.y, m.z, m.yaw, pitch, s.bike ? 0 : roll);     // a two-wheeler leans on its stand (look)
  }

  private collide(id: string, at: { x: number; y: number; z: number; yaw: number }, kind?: string) {
    const s = this.cls.get(kind ?? this.byId.get(id)?.kind ?? '')?.spec;
    if (!s) return;
    this.colliders.set(`car:${id}`, boxSegments(at.x, at.z, at.yaw, [-s.W / 2 + 0.04, -s.L / 2 + 0.06], [s.W / 2 - 0.04, s.L / 2 - 0.06], at.y + s.H - 0.1));
  }

  /** the slope under a car (rad: nose up, left side up) from the ground under its wheels */
  private slopeAt(x: number, z: number, yaw: number, wb: number, track: number, front: number, y: number): [number, number] {
    if (!this.ground) return [0, 0];
    const h = (u: number, w: number) => { const [px, pz] = carToWorld(x, z, yaw, u, w); return this.ground!(px, pz, y + 0.6); };
    const fl = h(-track / 2, -front), fr = h(track / 2, -front), rl = h(-track / 2, wb - front), rr = h(track / 2, wb - front);
    return [Math.atan2((fl + fr) / 2 - (rl + rr) / 2, wb), Math.atan2((fl + rl) / 2 - (fr + rr) / 2, track)];
  }

  // ---------------------------------------------------------------------------------------------- instancing
  private build(kind: string, cls: CarClass) {
    const n = this.cars.filter((c) => c.kind === kind).length;
    const geos = mergedParts(cls.scene);
    const env = carEnvironment();
    const night = this.lamps;
    const reflect = (m: THREE.MeshStandardMaterial, k: number) => {
      m.envMap = env;
      Object.defineProperty(m, 'envMapIntensity', { get: () => k * (1 - 0.85 * night.value), set: () => {}, configurable: true });
      return m;
    };
    const mats: Record<Part, THREE.Material> = {
      paint: reflect(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.05, clearcoat: 0.7, clearcoatRoughness: 0.08 }), 0.4),
      glass: reflect(new THREE.MeshStandardMaterial({ color: 0x1a2026, roughness: 0.06, metalness: 0.2 }), 0.8),
      rest: reflect(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1 }), 0.25),
    };
    const out = { near: {} as Record<Part, THREE.InstancedMesh>, far: {} as Record<Part, THREE.InstancedMesh> };
    for (const lod of ['near', 'far'] as const) {
      for (const part of PARTS) {
        // the light copy, drawn from 60 m (35 on phones): its vertices clustered in cells of 20-25 cm. At that
        // distance a car is a few dozen pixels; the finer cells it had (11-16 cm) kept 1,500-2,500 triangles a car,
        // and with some 500 parked cars in reach that was half a million triangles every frame
        const g = lod === 'near' ? geos[part] : cluster(geos[part], part === 'rest' ? 0.2 : 0.25);
        const m = new THREE.InstancedMesh(g, mats[part], Math.max(1, n));
        m.count = 0;
        m.frustumCulled = false;
        m.castShadow = lod === 'near' && part !== 'glass';
        m.receiveShadow = lod === 'near';
        m.name = `cars_${kind}_${lod}_${part}`;
        if (part === 'paint') m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 3), 3);
        this.group.add(m);
        out[lod][part] = m;
      }
    }
    this.inst.set(kind, out);
  }

  /** every frame: the cars around (x, z), the eye at height y (refilled when it has moved a few metres). The distance
   * is the eye's: flying over the town, the cars below are drawn in their light copy, not in full (they were measured
   * on the ground alone, so from 80 m up every car within 60 m across was drawn in full and into the shadow map) */
  update(dt: number, x: number, z: number, y?: number) {
    if (!this.ready) return;
    // smoke, flames and the explosion of left cars run every frame, before the instancing throttle
    for (const [id, l] of this.loose) {
      if (l.model.tickDamage(dt) === 'explode') {
        l.moved.dm = l.model.damageCode;
        this.state.set(id, { ...l.moved });
        this.onExplode?.(id, { x: l.moved.x, y: l.moved.y, z: l.moved.z });
      }
    }
    this.t += dt;
    const dy = y === undefined ? 0 : y - this.lastY;
    if (!this.dirty && this.t < 0.5 && Math.hypot(x - this.lastX, z - this.lastZ, dy) < 4) return;
    this.t = 0; this.dirty = false; this.lastX = x; this.lastZ = z; this.lastY = y ?? 0;
    const counts = new Map<string, { near: number; far: number }>();
    for (const k of this.inst.keys()) counts.set(k, { near: 0, far: 0 });
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const col = new THREE.Color();
    for (const c of this.cars) {
      if (this.taken.has(c.id) || this.loose.has(c.id) || this.nowhere.has(c.id)) continue;
      const set = this.inst.get(c.kind), n = counts.get(c.kind);
      if (!set || !n) continue;
      const at = this.state.get(c.id) ?? c;
      const d = Math.hypot(at.x - x, at.z - z, y === undefined ? 0 : y - at.y);
      const s = this.cls.get(c.kind)!.spec;
      // a scooter or a motorcycle is a few pixels long well before a car is: not drawn beyond half the distance
      if (d > (s.bike ? this.far * BIKE_FAR : this.far)) continue;
      const lod = d < this.near ? 'near' : 'far';
      let pitch = 0, roll = 0;
      if (lod === 'near') [pitch, roll] = this.slopeAt(at.x, at.z, at.yaw, s.wheelbase, s.track, s.L / 2 - s.front_overhang, at.y);
      // a two-wheeler leans to its left on the side stand (the model is built upright with the stand down)
      if (s.bike) roll = -(s.lean ?? 0);
      m4.compose(p.set(at.x, at.y, at.z), q.setFromEuler(e.set(pitch, at.yaw, -roll, 'YXZ')), one);
      const i = n[lod]++;
      for (const part of PARTS) set[lod][part].setMatrixAt(i, m4);
      set[lod].paint.setColorAt(i, col.set(c.colour));
    }
    for (const [k, set] of this.inst) {
      const n = counts.get(k)!;
      for (const lod of ['near', 'far'] as const) for (const part of PARTS) {
        const m = set[lod][part];
        m.count = n[lod];
        m.visible = n[lod] > 0;            // a class with none about costs nothing (no draw, no shadow pass)
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
  }
}

/** the classes of the parked cars, [those parked at least `rare` times, the others], each by how many, most first */
export function byRarity(cars: { kind: string }[], rare: number): [string[], string[]] {
  const n = new Map<string, number>();
  for (const c of cars) n.set(c.kind, (n.get(c.kind) ?? 0) + 1);
  const kinds = [...n.keys()].sort((a, b) => n.get(b)! - n.get(a)! || (a < b ? -1 : 1));
  return [kinds.filter((k) => n.get(k)! >= rare), kinds.filter((k) => n.get(k)! < rare)];
}

/** a class's model merged into three geometries (paint, glass, the rest with its colours in the vertices), without
 * the cabin's materials */
function mergedParts(scene: THREE.Object3D): Record<Part, THREE.BufferGeometry> {
  scene.updateMatrixWorld(true);
  const lists: Record<Part, THREE.BufferGeometry[]> = { paint: [], glass: [], rest: [] };
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (HIDDEN.has(mat.name)) return;
    const part: Part = mat.name === 'car_paint' ? 'paint' : mat.name === 'car_glass' ? 'glass' : 'rest';
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', mesh.geometry.attributes.position.clone());
    g.setAttribute('normal', mesh.geometry.attributes.normal.clone());
    if (mesh.geometry.index) g.setIndex(mesh.geometry.index.clone());
    g.applyMatrix4(mesh.matrixWorld);
    if (part === 'rest') {
      const n = g.attributes.position.count, c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { c[i * 3] = mat.color.r; c[i * 3 + 1] = mat.color.g; c[i * 3 + 2] = mat.color.b; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    lists[part].push(g);
  });
  const out = {} as Record<Part, THREE.BufferGeometry>;
  for (const p of PARTS) out[p] = lists[p].length ? mergeGeometries(lists[p]) : new THREE.BufferGeometry();
  return out;
}

/**
 * A coarse copy of a mesh for far away: its vertices merged within cells of `cell` metres (vertex clustering),
 * triangles that collapse dropped, colours averaged, normals made again.
 */
/** the share of the cars' drawing distance the two-wheelers are drawn to (update) */
const BIKE_FAR = 0.5;

export function cluster(g: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  const pos = g.attributes.position, col = g.attributes.color;
  if (!pos) return new THREE.BufferGeometry();
  const ids = new Map<string, number>(), rep = new Int32Array(pos.count);
  const sum: number[] = [], csum: number[] = [], cnt: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    let id = ids.get(k);
    if (id === undefined) { id = cnt.length; ids.set(k, id); sum.push(0, 0, 0); csum.push(0, 0, 0); cnt.push(0); }
    rep[i] = id;
    sum[id * 3] += x; sum[id * 3 + 1] += y; sum[id * 3 + 2] += z; cnt[id]++;
    if (col) { csum[id * 3] += col.getX(i); csum[id * 3 + 1] += col.getY(i); csum[id * 3 + 2] += col.getZ(i); }
  }
  const index = g.index ? Array.from(g.index.array) : [...Array(pos.count).keys()];
  const tris: number[] = [], seen = new Set<string>();
  for (let t = 0; t + 2 < index.length; t += 3) {
    const a = rep[index[t]], b = rep[index[t + 1]], c = rep[index[t + 2]];
    if (a === b || b === c || a === c) continue;
    const k = [a, b, c].sort((u, v) => u - v).join(',') + (a < b ? '+' : '-');
    if (seen.has(k)) continue;
    seen.add(k);
    tris.push(a, b, c);
  }
  const out = new THREE.BufferGeometry();
  const p = new Float32Array(cnt.length * 3), cc = new Float32Array(cnt.length * 3);
  for (let i = 0; i < cnt.length; i++) for (let j = 0; j < 3; j++) { p[i * 3 + j] = sum[i * 3 + j] / cnt[i]; cc[i * 3 + j] = csum[i * 3 + j] / cnt[i]; }
  out.setAttribute('position', new THREE.BufferAttribute(p, 3));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  out.setIndex(tris);
  out.computeVertexNormals();
  return out;
}
