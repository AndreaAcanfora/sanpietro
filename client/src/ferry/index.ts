import * as THREE from 'three';
import type { Circle, Segment } from '../colliders';
import { inRing, type Pt, type Surface } from '../decks';
import { BASE, buildShip, CD, HB, HL, RAMP, type Ship } from './ship';
import type { V3 } from './geom';

/**
 * Where GB Conte lies at Carloforte: starboard side to the south face of the pier in front of Piazza Carlo Emanuele
 * III, the bow ramp down on the quay at the corner, as on the Commons photos of the ferry at Carloforte and the
 * orthophoto. The pier's face and the quay's edge were measured in the game (the DBGT port outlines): the pier's
 * south face runs from (3475.0, -598.0) to (3530.0, -585.8), the quay's east edge from (3449.6, -600) to
 * (3440.9, -560); they meet at a right angle in (3450.35, -603.47).
 */
const CORNER: Pt = [3450.35, -603.47];
const PIER: Pt = [55.0, 12.2];               // direction of the pier's face, west -> east
const GAP = 0.5;                             // fenders between the hull and the pier
export const BOW_OFF = 4.6;                  // the bow this far from the quay's edge: the 6.3 m ramp then lands
                                             // 1.7 m past the edge on the iron base, not 5.3 m into the quay (#340)
export const QUAY_TOP = 1.45;                // the quay apron's top where the ramp lands, measured in the game
                                             // (terrain 1.46-1.51 m there; at 1.3 the ramp's tip was buried, #340)

export interface Berth { x: number; z: number; yaw: number }
export function berth(): Berth {
  const l = Math.hypot(...PIER), u = [PIER[0] / l, PIER[1] / l], n = [-u[1], u[0]];
  const s = BOW_OFF + HL, off = HB + GAP;
  return { x: CORNER[0] + u[0] * s + n[0] * off, z: CORNER[1] + u[1] * s + n[1] * off, yaw: Math.atan2(-u[0], -u[1]) };
}

/** ramp pitch about its hinge: down onto the quay, up closing the bow like the stern ramp */
const RAMP_DOWN = Math.atan2(QUAY_TOP + 0.06 - CD, RAMP.len);
const RAMP_UP = 1.15;                        // ~66 degrees: the tip high over the bow opening
export const rampAngle = (up: number) => RAMP_DOWN + (RAMP_UP - RAMP_DOWN) * (up * up * (3 - 2 * up));

/** The ferry: the drawn ship, and its floors, walls and outline in the world's coordinates, wherever
 * she is in her loop (#363). The iron base stays ashore at the south berth. */
export class Ferry {
  readonly ship: Ship;
  at: Berth;
  /** 0 ramp down .. 1 ramp raised */
  rampUp = 0;
  floors: Surface[] = [];
  walls: Segment[] = [];
  circles: Circle[] = [];
  outline: Pt[] = [];
  /** the iron base at the south berth, static: floors and walls in world coordinates */
  readonly baseFloors: Surface[];
  readonly baseWalls: Segment[];
  group?: THREE.Group;
  rampGroup?: THREE.Group;
  baseGroup?: THREE.Group;
  private readonly home: Berth;

  constructor(visual = true, at: Berth = berth()) {
    this.at = { ...at };
    this.home = { ...at };
    this.ship = buildShip(visual, QUAY_TOP, HL + BOW_OFF);
    const w = (p: Pt): Pt => this.toWorld(p[0], p[1], this.home);
    this.baseFloors = this.ship.baseFloors.map((f) => ({ ...f, ring: f.ring.map(w) }));
    this.baseWalls = this.ship.baseWalls.map((s) => { const [x0, z0] = w([s.x0, s.z0]), [x1, z1] = w([s.x1, s.z1]); return { ...s, x0, z0, x1, z1 }; });
    this.refresh();
  }

  /** ship frame -> world (x, z), at the current pose (or a given one) */
  toWorld(x: number, z: number, at: Berth = this.at): Pt {
    const c = Math.cos(at.yaw), s = Math.sin(at.yaw);
    return [at.x + x * c + z * s, at.z - x * s + z * c];
  }
  /** world -> ship frame */
  toShip(x: number, z: number): Pt {
    const c = Math.cos(this.at.yaw), s = Math.sin(this.at.yaw), dx = x - this.at.x, dz = z - this.at.z;
    return [dx * c - dz * s, dx * s + dz * c];
  }
  /** ship frame -> world at the south berth, wherever she is now (Paolino, the place marker) */
  homeWorld(x: number, z: number): Pt { return this.toWorld(x, z, this.home); }
  homeSpot(name: string): V3 {
    const [x, y, z] = this.ship.spots[name];
    const [wx, wz] = this.homeWorld(x, z);
    return [wx, y, wz];
  }

  /** a named place on board, in the world */
  spot(name: string): V3 {
    const [x, y, z] = this.ship.spots[name];
    const [wx, wz] = this.toWorld(x, z);
    return [wx, y, wz];
  }

  /** is (x, z) on the ship or its lowered ramp, or within pad metres of them? */
  covers(x: number, z: number, pad = 0): boolean {
    const [sx, sz] = this.toShip(x, z);
    if (Math.abs(sz) <= HL && inRing(this.ship.outline, sx, sz)) return true;
    if (sz > HL && sz <= HL + BOW_OFF + BASE.front + pad && Math.abs(sx) <= BASE.half + pad) return true;   // ramp and iron base
    return pad > 0 && Math.abs(sx) <= HB + pad && sz >= -HL - pad && sz <= HL + pad;
  }

  /** move her: pose and ramp, drawn ship and every floor and wall follow */
  setPose(x: number, z: number, yaw: number, rampUp: number): void {
    this.at = { x, z, yaw };
    this.rampUp = rampUp;
    this.refresh();
    if (this.group) {
      this.group.position.set(x, 0, z);
      this.group.rotation.y = yaw;
    }
    if (this.rampGroup) this.rampGroup.rotation.x = -rampAngle(rampUp);
  }

  private refresh(): void {
    const w = (p: Pt): Pt => this.toWorld(p[0], p[1]);
    this.floors = this.ship.floors.map((f) => ({ ...f, ring: f.ring.map(w), holes: f.holes?.map((h) => h.map(w)), a: f.a && w(f.a), b: f.b && w(f.b) }));
    this.walls = this.ship.walls.map((s) => { const [x0, z0] = w([s.x0, s.z0]), [x1, z1] = w([s.x1, s.z1]); return { ...s, x0, z0, x1, z1 }; });
    this.circles = this.ship.circles.map((c) => { const [x, z] = w([c.x, c.z]); return { ...c, x, z }; });
    this.outline = this.ship.outline.map(w);
    // the bow ramp at its current angle: a walkable slope while it is near down, a closed bow when up
    const a = rampAngle(this.rampUp);
    const tipZ = HL + RAMP.len * Math.cos(a), tipY = CD + RAMP.len * Math.sin(a);
    if (this.rampUp < 0.85) {
      this.floors.push({ ring: [[-RAMP.half, HL - 0.05], [RAMP.half, HL - 0.05], [RAMP.half, tipZ], [-RAMP.half, tipZ]].map((p) => w(p as Pt)),
        a: w([0, HL]), b: w([0, tipZ]), ya: CD, yb: tipY });
      for (const s of [1, -1]) {
        const [x0, z0] = w([s * (RAMP.half - 0.06), HL]), [x1, z1] = w([s * (RAMP.half - 0.06), tipZ]);
        this.walls.push({ x0, z0, x1, z1, bottom: -5, top: Math.max(CD, tipY) + 0.35 });
      }
    }
    if (this.rampUp > 0.25) {
      // nobody walks off the car deck through the bow opening while the ramp is up or rising
      const [x0, z0] = w([-RAMP.half, HL]), [x1, z1] = w([RAMP.half, HL]);
      this.walls.push({ x0, z0, x1, z1, bottom: CD - 0.5, top: CD + 4.5 });
    }
  }

  /** the drawn ship (three.js), placed; the ramp pitches inside it, the base is a separate static group */
  mesh(make: (ship: Ship) => { ship: THREE.Group; ramp: THREE.Group; base: THREE.Group }): THREE.Group {
    const parts = make(this.ship);
    this.group = parts.ship;
    this.rampGroup = parts.ramp;
    this.rampGroup.position.set(0, CD, HL);
    this.rampGroup.rotation.x = -rampAngle(this.rampUp);
    this.group.add(this.rampGroup);
    this.group.position.set(this.at.x, 0, this.at.z);
    this.group.rotation.y = this.at.yaw;
    this.group.name = 'ferry';
    this.baseGroup = parts.base;
    this.baseGroup.position.set(this.home.x, 0, this.home.z);
    this.baseGroup.rotation.y = this.home.yaw;
    this.baseGroup.name = 'ferry-base';
    return this.group;
  }

  /** the berth dredged to 5.5 m (water that is open sea on the ship's three free sides, the quay and the pier left as
   * they are), in the world */
  basin(): Pt[] {
    return ([[-HB - GAP + 0.1, -HL - 8], [HB + 8, -HL - 8], [HB + 8, HL + BOW_OFF - 0.1], [-HB - GAP + 0.1, HL + BOW_OFF - 0.1]] as Pt[])
      .map((p) => this.toWorld(p[0], p[1], this.home));
  }
  /** the north berth dredged the same, so she does not ground on the harbour bed there either */
  basinAt(at: Berth): Pt[] {
    // mirrored: at the north berth the pier is on her port side, the open water to starboard
    return ([[HB + GAP - 0.1, -HL - 8], [-HB - 8, -HL - 8], [-HB - 8, HL + BOW_OFF - 0.1], [HB + GAP - 0.1, HL + BOW_OFF - 0.1]] as Pt[])
      .map((p) => this.toWorld(p[0], p[1], at));
  }
}
