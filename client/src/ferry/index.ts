import * as THREE from 'three';
import type { Circle, Segment } from '../colliders';
import { inRing, type Pt, type Surface } from '../decks';
import { BASE, buildShip, HB, HL, type Ship } from './ship';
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

/** The ferry at its berth: the drawn ship, and its floors, walls and outline in the world's coordinates */
export class Ferry {
  readonly ship: Ship;
  readonly at: Berth;
  readonly floors: Surface[];
  readonly walls: Segment[];
  readonly circles: Circle[];
  readonly outline: Pt[];
  group?: THREE.Group;

  constructor(visual = true, at: Berth = berth()) {
    this.at = at;
    this.ship = buildShip(visual, QUAY_TOP, HL + BOW_OFF);
    const w = (p: Pt): Pt => this.toWorld(p[0], p[1]);
    this.floors = this.ship.floors.map((f) => ({ ...f, ring: f.ring.map(w), holes: f.holes?.map((h) => h.map(w)), a: f.a && w(f.a), b: f.b && w(f.b) }));
    this.walls = this.ship.walls.map((s) => { const [x0, z0] = w([s.x0, s.z0]), [x1, z1] = w([s.x1, s.z1]); return { ...s, x0, z0, x1, z1 }; });
    this.circles = this.ship.circles.map((c) => { const [x, z] = w([c.x, c.z]); return { ...c, x, z }; });
    this.outline = this.ship.outline.map(w);
  }

  /** ship frame -> world (x, z) */
  toWorld(x: number, z: number): Pt {
    const c = Math.cos(this.at.yaw), s = Math.sin(this.at.yaw);
    return [this.at.x + x * c + z * s, this.at.z - x * s + z * c];
  }
  /** world -> ship frame */
  toShip(x: number, z: number): Pt {
    const c = Math.cos(this.at.yaw), s = Math.sin(this.at.yaw), dx = x - this.at.x, dz = z - this.at.z;
    return [dx * c - dz * s, dx * s + dz * c];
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

  /** the drawn ship (three.js), placed */
  mesh(make: (ship: Ship) => THREE.Group): THREE.Group {
    this.group = make(this.ship);
    this.group.position.set(this.at.x, 0, this.at.z);
    this.group.rotation.y = this.at.yaw;
    this.group.name = 'ferry';
    return this.group;
  }

  /** the berth dredged to 5.5 m (water that is open sea on the ship's three free sides, the quay and the pier left as
   * they are), in the world */
  basin(): Pt[] {
    return ([[-HB - GAP + 0.1, -HL - 8], [HB + 8, -HL - 8], [HB + 8, HL + BOW_OFF - 0.1], [-HB - GAP + 0.1, HL + BOW_OFF - 0.1]] as Pt[]).map((p) => this.toWorld(p[0], p[1]));
  }
}
