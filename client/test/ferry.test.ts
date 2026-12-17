import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Colliders } from '../src/colliders';
import { Decks, surfaceY, onSurface } from '../src/decks';
import { Ferry, berth, BOW_OFF, QUAY_TOP } from '../src/ferry';
import { CD, DA, DB, SUN, BR, HL, HB, L, RAMP, BASE } from '../src/ferry/ship';
import type { Player as PlayerT } from '../src/player';

const g = globalThis as Record<string, unknown>;
g.addEventListener ??= () => {};
g.document ??= { addEventListener: () => {}, pointerLockElement: null };
let Player: typeof PlayerT;
beforeAll(async () => ({ Player } = await import('../src/player')));

const SEA_FLOOR = -5.5;
const EYE = 1.7;

/** the ferry in its own frame (no berth rotation), on a sea 5.5 m deep, with a quay QUAY_TOP high beyond the bow ramp */
function world(at = { x: 0, z: 0, yaw: 0 }) {
  const ferry = new Ferry(false, at);
  const decks = new Decks();
  decks.set('ferry', ferry.floors);
  decks.set('ferry-base', ferry.baseFloors);
  const colliders = new Colliders();
  colliders.set('ferry', [...ferry.walls, ...ferry.circles]);
  colliders.set('ferry-base', ferry.baseWalls);
  const quayFrom = HL + BOW_OFF;                  // the quay's edge, BOW_OFF beyond the bow
  const heightAt = (x: number, z: number) => {
    const [, sz] = ferry.toShip(x, z);
    return sz > quayFrom ? QUAY_TOP : SEA_FLOOR;
  };
  const ground = {
    heightAt,
    floorAt: (x: number, z: number, feet: number) => Math.max(heightAt(x, z), decks.floorAt(x, z, feet)),
    topAt: (x: number, z: number) => Math.max(heightAt(x, z), decks.topAt(x, z)),
    collide: (x: number, z: number, feet: number, px: number, pz: number) => colliders.resolve(x, z, feet, 0.3, px, pz),
  };
  return { ferry, decks, colliders, ground };
}

function walker(w: ReturnType<typeof world>, x: number, z: number, y?: number) {
  const p = new Player(new THREE.PerspectiveCamera(), w.ground, {} as HTMLElement);
  p.place(x, z, 0, y === undefined ? undefined : y + EYE);
  return p;
}

/** walk to (x, z) holding W, turned towards it; returns where it got */
function walkTo(p: PlayerT, x: number, z: number, maxS = 30): { x: number; z: number; feet: number; stuck: boolean } {
  p.press('KeyW', true);
  let last = Infinity, still = 0;
  for (let i = 0; i < maxS * 30; i++) {
    const dx = x - p.pos.x, dz = z - p.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.12) break;
    p.yaw = Math.atan2(-dx, -dz);
    p.update(1 / 30);
    if (last - d < 0.004) { if (++still > 45) break; } else still = 0;
    last = d;
  }
  p.press('KeyW', false);
  for (let i = 0; i < 10; i++) p.update(1 / 30);     // settle
  return { x: p.pos.x, z: p.pos.z, feet: p.pos.y - EYE, stuck: Math.hypot(x - p.pos.x, z - p.pos.z) > 0.25 };
}

describe('the ferry GB Conte', () => {
  it('has the real ship\'s size: 77 m by 17.2 m, two lounges over the car deck, the bridge on top', () => {
    const { ferry } = world();
    const xs = ferry.ship.outline.map((p) => p[0]), zs = ferry.ship.outline.map((p) => p[1]);
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(L, 1);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(2 * HB - 0.2);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(2 * HB);
    const levels = [...new Set(ferry.ship.floors.filter((f) => f.y !== undefined).map((f) => f.y!))].sort((a, b) => a - b);
    for (const y of [CD, DA, DB, SUN, BR]) expect(levels).toContain(y);
    expect(DA - CD).toBeGreaterThan(3.6);              // headroom for vans and lorries
    expect(DB - DA).toBeGreaterThan(2.6);
  });

  it('every stair flight starts and ends on a floor of its own height', () => {
    const { ferry } = world();
    const flats = ferry.ship.floors.filter((f) => f.a === undefined);
    const ramps = ferry.ship.floors.filter((f) => f.a !== undefined);
    expect(ramps.length).toBeGreaterThan(20);
    for (const r of ramps) {
      const [ax, az] = r.a!, [bx, bz] = r.b!, len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
      // just before the bottom and just after the top: a flat floor (or the quay, for the bow ramp) at the same height
      for (const [px, pz, y] of [[ax - ux * 0.15, az - uz * 0.15, r.ya!], [bx + ux * 0.15, bz + uz * 0.15, r.yb!]]) {
        const onFlat = flats.some((f) => onSurface(f, px, pz) && Math.abs(surfaceY(f, px, pz) - y) < 0.06);
        const onQuay = pz > HL + BOW_OFF && Math.abs(y - (QUAY_TOP + 0.06)) < 0.1;
        if (!onFlat && !onQuay) throw new Error(`flight ${JSON.stringify(r.a)}->${JSON.stringify(r.b)} ends in the air at (${px.toFixed(2)}, ${pz.toFixed(2)}, ${y})`);
      }
    }
  });

  it('can be walked from the quay up the ramp, through the car deck, up the stairs to both lounges, the sun deck and the bridge', () => {
    const w = world();
    const p = walker(w, 1.45, HL + RAMP.len + 3);
    expect(p.pos.y - EYE).toBeCloseTo(QUAY_TOP, 1);
    const route: [string, number, number, number][] = [
      ['up the bow ramp', 1.45, HL - 2, CD],
      ['along the free lane', 1.45, 8.5, CD],
      ['to the stair casing door', 5.5, 8.5, CD],
      ['into the stairwell', 6.7, 8.5, CD],
      ['first flight', 6.65, 12.4, (CD + DA) / 2],
      ['half landing', 7.9, 12.4, (CD + DA) / 2],
      ['deck A', 7.9, 8.5, DA],
      ['round the stairwell on deck A', 6.65, 8.5, DA],
      ['flight to deck B', 6.65, 12.4, (DA + DB) / 2],
      ['half landing', 7.9, 12.4, (DA + DB) / 2],
      ['deck B', 7.9, 8.5, DB],
      ['out of the stairwell', 6.0, 8.5, DB],
      ['aft along the lounge', 6.0, -21.5, DB],
      ['aft stairwell', 6.65, -21.5, DB],
      ['flight to the sun deck', 6.65, -25.4, (DB + SUN) / 2],
      ['half landing', 7.9, -25.4, (DB + SUN) / 2],
      ['companionway', 7.9, -21.6, SUN],
      ['out on the sun deck', 7.2, -20.0, SUN],
      ['forward along the side', 6.6, 1.9, SUN],
      ['past the funnel', 1.5, 2.4, SUN],
      ['foot of the bridge stair', 0, 6.8, SUN],
      ['up to the bridge door', 0, 13.2, BR],
      ['on the bridge', 0, 15.0, BR],
    ];
    for (const [what, x, z, y] of route) {
      const r = walkTo(p, x, z);
      if (r.stuck || Math.abs(r.feet - y) > 0.12) throw new Error(`${what}: stopped at (${r.x.toFixed(2)}, ${r.z.toFixed(2)}) feet ${r.feet.toFixed(2)}, wanted (${x}, ${z}) at ${y}`);
    }
  });

  it('the hull and the walls keep walkers in and swimmers out; upper walls do not block the car deck', () => {
    const w = world();
    // across the car deck to the side: stopped by the bulwark
    const a = walker(w, 0, 20, CD);
    expect(walkTo(a, HB + 3, 20, 6).x).toBeLessThan(HB - 0.2);
    // along the car deck under the superstructure's front and its upper walls: no obstacle
    const b = walker(w, 1.45, 24, CD);
    const rb = walkTo(b, 1.45, -6, 20);
    expect(rb.stuck).toBe(false);
    expect(rb.feet).toBeCloseTo(CD, 2);
    // in the lounge on deck A: the side wall stops it
    const c = walker(w, 4, -5, DA);
    expect(walkTo(c, HB + 3, -5, 6).x).toBeLessThan(HB - 0.2);
    // a swimmer alongside cannot get into the hull
    const s = walker(w, HB + 4, 0);
    expect(s.pos.y).toBeLessThan(1);                 // in the water
    expect(walkTo(s, 0, 0, 10).x).toBeGreaterThan(HB);
  });

  it('a walker going down the stairs stays on the steps (no hops) and arrives on the floor below', () => {
    const w = world();
    const p = walker(w, 7.9, 8.5, DA);
    let maxGap = 0;
    p.press('KeyW', true);
    const target = [[7.9, 12.4], [6.65, 12.4], [6.65, 8.6]];
    for (const [x, z] of target) {
      for (let i = 0; i < 300; i++) {
        const dx = x - p.pos.x, dz = z - p.pos.z;
        if (Math.hypot(dx, dz) < 0.12) break;
        p.yaw = Math.atan2(-dx, -dz);
        p.update(1 / 30);
        maxGap = Math.max(maxGap, p.pos.y - EYE - w.ground.floorAt(p.pos.x, p.pos.z, p.pos.y - EYE));
      }
    }
    expect(maxGap).toBeLessThan(0.02);
    expect(p.pos.y - EYE).toBeCloseTo(CD, 1);
  });

  it('the decks stop the camera: from the car deck it cannot look through the lounge floor', () => {
    const w = world();
    expect(w.decks.ray(0, 0, CD + 1.6, 0, 3, SUN + 4)).toBeLessThan(1);
    expect(w.decks.ray(0, 30, CD + 1.6, 0, 26, CD + 3)).toBe(1);     // in the open bow, nothing overhead
  });

  it('the ramp clears the quay wall and rests on the iron base (#340)', () => {
    // the bow stands off the quay's edge and the ramp's tip lands just past it, on the base, not metres into the quay
    expect(BOW_OFF).toBeGreaterThan(3);
    const tipPastEdge = RAMP.len - BOW_OFF;
    expect(tipPastEdge).toBeGreaterThan(0.5);
    expect(tipPastEdge).toBeLessThan(2.5);
    expect(Math.abs((QUAY_TOP + 0.06 - CD) / RAMP.len)).toBeLessThan(0.08);   // a gentle slope, not a wall
    const w = world();
    // the base is a walkable floor straddling the edge, its top just under the ramp's tip
    const edge = HL + BOW_OFF;
    for (const z of [edge - BASE.back + 0.3, edge, edge + BASE.front - 0.3])
      expect(w.decks.floorAt(0, z, QUAY_TOP)).toBeCloseTo(QUAY_TOP + BASE.lift, 2);
    // on foot: quay -> iron base -> ramp -> car deck, and back, without a jump or a block
    const p = walker(w, 0, edge + BASE.front + 3);
    expect(p.pos.y - EYE).toBeCloseTo(QUAY_TOP, 1);
    let r = walkTo(p, 0, HL - 2);
    expect(r.stuck).toBe(false); expect(r.feet).toBeCloseTo(CD, 1);
    r = walkTo(p, 0, edge + BASE.front + 3);
    expect(r.stuck).toBe(false); expect(r.feet).toBeCloseTo(QUAY_TOP, 1);
    // the base's side railings stop a walker stepping off its edge into the water
    const q = walker(w, 0, edge + 1, QUAY_TOP + BASE.lift);
    expect(Math.abs(walkTo(q, BASE.half + 3, edge + 1, 6).x)).toBeLessThan(BASE.half);
  });

  it('lies at its berth at Carloforte: starboard to the pier, the ramp on the quay', () => {
    const at = berth();
    const f = new Ferry(false, at);
    // the bow towards the west quay, the ship along the pier's face (about 12.5 degrees south of east)
    const [bx, bz] = f.toWorld(0, HL), [sx, sz] = f.toWorld(0, -HL);
    expect(bx).toBeLessThan(sx);
    expect(Math.atan2(sz - bz, sx - bx) * 180 / Math.PI).toBeCloseTo(12.5, 0);
    // the pier's face, 0.5 m off the starboard side
    const [px, pz] = f.toWorld(-HB - 0.5, 0);
    const t = ((px - 3475) * 55 + (pz + 598) * 12.2) / (55 ** 2 + 12.2 ** 2);
    expect(Math.hypot(px - (3475 + 55 * t), pz - (-598 + 12.2 * t))).toBeLessThan(0.05);
    // round trip of the frames
    const [wx, wz] = f.toWorld(3, 7), [lx, lz] = f.toShip(wx, wz);
    expect(lx).toBeCloseTo(3, 9); expect(lz).toBeCloseTo(7, 9);
    // boats are kept off the hull and the ramp, not off the open water around
    expect(f.covers(...f.toWorld(0, 0))).toBe(true);
    expect(f.covers(...f.toWorld(0, HL + 3))).toBe(true);
    expect(f.covers(...f.toWorld(HB + 3, 0))).toBe(false);
    expect(f.covers(...f.toWorld(HB + 3, 0), 4)).toBe(true);
  });
});
