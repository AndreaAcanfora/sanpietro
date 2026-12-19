import { describe, expect, it } from 'vitest';
import { ROTONDA, ROTONDA_ARMS, ROTONDA_SIGNS, rotondaArmQuad, rotondaColliders, rotondaDecks, rotondaPlanes, rotondaRing } from './rotonda';
import { Colliders } from './colliders';
import { Decks, inRing } from './decks';

describe('roundabout at the harbour end of the channel', () => {
  it('OSM ring centreline radius 9.3 m, island inside it, 7 m circulating ring', () => {
    expect(ROTONDA.ringR).toBeCloseTo(9.3);
    expect(ROTONDA.islandR).toBeLessThan(ROTONDA.ringR);
    expect(ROTONDA.outerR - ROTONDA.islandR).toBeCloseTo(7);
    expect(ROTONDA.y).toBe(1);   // same deck as the channel road, 1 m over the water
  });

  it('four arms: SP103 in/out, Corso Battellieri, parking aisle', () => {
    expect(ROTONDA_ARMS.map((a) => a.name)).toEqual(
      ['viale-porto', 'viale-ovest', 'corso-battellieri', 'parcheggio']);
    for (const a of ROTONDA_ARMS) expect(Math.hypot(a.dx, a.dz)).toBeCloseTo(1);
  });

  it('deck is the ring and aprons at quay height, island cut out', () => {
    const decks = new Decks();
    decks.set('rotonda', rotondaDecks());
    const on = (r: number, a = 0.7) =>
      decks.floorAt(ROTONDA.cx + Math.cos(a) * r, ROTONDA.cz + Math.sin(a) * r, ROTONDA.y);
    expect(on(ROTONDA.ringR)).toBeCloseTo(ROTONDA.y);          // circulating ring
    expect(on(0)).toBe(-Infinity);                             // island centre: no deck
    for (const a of ROTONDA_ARMS) {                            // every arm apron
      const x = ROTONDA.cx + a.dx * 14, z = ROTONDA.cz + a.dz * 14;
      expect(decks.floorAt(x, z, ROTONDA.y)).toBeCloseTo(ROTONDA.y);
    }
  });

  it('planes cover ring and aprons so the orthophoto is lowered under the asphalt', () => {
    const planes = rotondaPlanes();
    expect(planes.length).toBeGreaterThan(1 + ROTONDA_ARMS.length + 2);   // + curved bridge approaches
    expect(inRing(planes[0].ring, ROTONDA.cx + ROTONDA.ringR, ROTONDA.cz)).toBe(true);
    for (const a of ROTONDA_ARMS)
      expect(planes.some((p) => inRing(p.ring, ROTONDA.cx + a.dx * 14, ROTONDA.cz + a.dz * 14))).toBe(true);
  });

  it('island collider is a closed ring nobody crosses, ring road stays open', () => {
    const colliders = new Colliders();
    colliders.set('rotonda', rotondaColliders());
    // standing just outside the kerb, the push is back out into the ring
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const x = ROTONDA.cx + Math.cos(a) * (ROTONDA.islandR + 0.3);
      const z = ROTONDA.cz + Math.sin(a) * (ROTONDA.islandR + 0.3);
      const push = colliders.push(x, z, ROTONDA.y, 0.35);
      expect(push).not.toBeNull();
      expect(Math.hypot(x + push![0] - ROTONDA.cx, z + push![1] - ROTONDA.cz))
        .toBeGreaterThan(ROTONDA.islandR + 0.3);
    }
    // going round the ring at centreline radius is never pushed
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const x = ROTONDA.cx + Math.cos(a) * ROTONDA.ringR;
      const z = ROTONDA.cz + Math.sin(a) * ROTONDA.ringR;
      expect(colliders.push(x, z, ROTONDA.y, 0.9)).toBeNull();   // car radius too
    }
  });

  it('signs: give-way pair at three entries, mandatory sign on the island', () => {
    expect(ROTONDA_SIGNS.filter((s) => s.kind === 'giveway')).toHaveLength(3);
    const mandatory = ROTONDA_SIGNS.filter((s) => s.kind === 'mandatory');
    expect(mandatory).toHaveLength(1);
    expect(Math.hypot(mandatory[0].x - ROTONDA.cx, mandatory[0].z - ROTONDA.cz))
      .toBeLessThan(ROTONDA.islandR);
  });

  it('arm aprons start inside the ring and reach past the zebra crossings', () => {
    for (const a of ROTONDA_ARMS) {
      const quad = rotondaArmQuad(a);
      const dists = quad.map(([x, z]) => Math.hypot(x - ROTONDA.cx, z - ROTONDA.cz));
      expect(Math.min(...dists)).toBeLessThan(ROTONDA.outerR);
      expect(Math.max(...dists)).toBeGreaterThan(15);
    }
    expect(rotondaRing(ROTONDA.islandR)).toHaveLength(48);
  });
});

import { PASSERELLA, PONTE, PONTE_APPROACH_FROM, PONTE_ASPHALT_LIFT, PONTE_AXIS, PONTE_DASH, PONTE_EDGE_OFFSET, PONTE_STRIPE_LIFT, PONTE_STRIPE_W, SLOPE, SLOPE_ROUTE, cancelloCentre, passerellaColliders, ponteColliders, ponteDecks, pontePlanes, ponteStripes, ponteY, slopeDecks, slopePavingCut, slopePlanes, slopePointAt } from './rotonda';
import { CANAL_FRAMES, fenceGap } from './canale-saline';

describe('bridge over the channel mouth and ramp to the cycle path', () => {
  it('deck curves through the OSM centreline nodes, tangent never kinks (#343)', () => {
    // the axis passes on the road nodes it joins, not metres east of them
    for (const node of [[3490.5, -180.4], [3506.1, -165.9], [3521.6, -151.3], [3542.3, -126]])
      expect(Math.min(...PONTE_AXIS.map((sm) => Math.hypot(sm.p[0] - node[0], sm.p[1] - node[1]))))
        .toBeLessThan(1.5);
    // direction turns gradually: no gomito between consecutive samples
    for (let i = 1; i < PONTE_AXIS.length; i++) {
      const a = PONTE_AXIS[i - 1].dir, b = PONTE_AXIS[i].dir;
      const turn = Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1]));
      expect(turn).toBeLessThan(0.09);   // < ~5 degrees per ~2 m
    }
    // and it really bends: harbour direction is well south of roundabout direction
    const first = PONTE_AXIS[0].dir, last = PONTE_AXIS[PONTE_AXIS.length - 1].dir;
    expect(Math.acos(first[0] * last[0] + first[1] * last[1])).toBeGreaterThan(0.12);
  });

  it('profile: flat span, gentle descent, level road after the bridge (#343)', () => {
    expect(ponteY(0)).toBeCloseTo(ROTONDA.y);
    expect(ponteY(20)).toBeCloseTo(PONTE.deckY);          // flat span
    expect(ponteY(40)).toBeCloseTo(PONTE.deckY);
    // level stretch after the bridge: exactly flat, no dosso
    for (let s = 70; s <= 82; s += 2) expect(ponteY(s)).toBeCloseTo(PONTE.flatY);
    // nowhere a step: max slope is the smoothstep rise, ends are tangent-flat
    for (let s = 0; s < 92; s += 0.5)
      expect(Math.abs(ponteY(s + 0.5) - ponteY(s))).toBeLessThan(0.05);
    expect(Math.abs(ponteY(0.5) - ponteY(0))).toBeLessThan(0.01);
    expect(Math.abs(ponteY(70) - ponteY(69.5))).toBeLessThan(0.01);
    // approach planes flatten the terrain under the level stretch too
    const planes = pontePlanes();
    const flat = PONTE_AXIS.find((sm) => sm.s >= 74)!;
    expect(planes.some((pl) => inRing(pl.ring, flat.p[0], flat.p[1]))).toBe(true);
    // but no plane under the span over the water
    const span = PONTE_AXIS.find((sm) => sm.s >= 30)!;
    expect(planes.some((pl) => inRing(pl.ring, span.p[0], span.p[1]))).toBe(false);
  });

  it('deck continuous roundabout to harbour, flat span with boat clearance', () => {
    const decks = new Decks();
    decks.set('ponte', ponteDecks());
    const at = (s: number) => PONTE_AXIS.reduce((best, sm) =>
      Math.abs(sm.s - s) < Math.abs(best.s - s) ? sm : best);
    for (const s of [2, 16, 30, 46, 58, 70, 76, 88]) {
      const sm = at(s);
      expect(decks.floorAt(sm.p[0], sm.p[1], sm.y + 0.4)).toBeCloseTo(sm.y, 1);
    }
    expect(PONTE.clearance).toBeGreaterThan(1.4);   // small boats pass underneath
    expect(PONTE.deckY - PONTE.clearance).toBeLessThan(0.5);
  });

  it('railings block the deck edge but not the underpass', () => {
    const colliders = new Colliders();
    colliders.set('ponte', ponteColliders());
    const mid = PONTE_AXIS.reduce((best, sm) =>
      Math.abs(sm.s - 30) < Math.abs(best.s - 30) ? sm : best);
    // swimmer under the span centre: no push at swimming feet
    expect(colliders.push(mid.p[0], mid.p[1], -1.45, 0.35)).toBeNull();
    // walker at the railing line on deck: pushed back
    const edge: [number, number] = [
      mid.p[0] + mid.n[0] * (PONTE.width / 2 - 0.3),
      mid.p[1] + mid.n[1] * (PONTE.width / 2 - 0.3)];
    expect(colliders.push(edge[0], edge[1], PONTE.deckY, 0.35)).not.toBeNull();
    // driving the centreline the whole curve: never pushed (car radius)
    for (const sm of PONTE_AXIS)
      expect(colliders.push(sm.p[0], sm.p[1], sm.y, 0.9)).toBeNull();
  });

  it('no gate pillars, fence continuous; broad graded slope in the red area to the cycle path', () => {
    expect(fenceGap(PONTE.gateFrame)).toBe(false);   // old gate segment fenced again, pillars gone
    const c = cancelloCentre();
    const colliders = new Colliders();
    colliders.set('ponte', ponteColliders());
    // where the two concrete pillars stood (±1.7 m along the fence): no push
    // from the bridge (the fence itself is canale-saline's, tested there)
    const f = CANAL_FRAMES[PONTE.gateFrame];
    for (const along of [-1.7, 1.7])
      expect(colliders.push(c[0] + f.dx * along, c[1] + f.dz * along, 0.9, 0.35)).toBeNull();

    // the red-marked apron south of the road descends slowly: centre route
    // flush with the sidewalk at the top, flush with the cycle path at the
    // foot, monotonic, never steep, walkable deck the whole way
    const decks = new Decks();
    decks.set('slope', slopeDecks());
    expect(SLOPE_ROUTE[0].y).toBeCloseTo(ponteY(53));
    expect(SLOPE_ROUTE[SLOPE_ROUTE.length - 1].y).toBeCloseTo(SLOPE.bottomY);
    for (let i = 1; i < SLOPE_ROUTE.length; i++) {
      const a = SLOPE_ROUTE[i - 1], b = SLOPE_ROUTE[i];
      expect(b.y).toBeLessThanOrEqual(a.y + 1e-9);
      const run = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]);
      expect((a.y - b.y) / run).toBeLessThan(0.08);   // gentle, "scendere lentamente"
      const mid: [number, number] = [(a.p[0] + b.p[0]) / 2, (a.p[1] + b.p[1]) / 2];
      expect(decks.floorAt(mid[0], mid[1], (a.y + b.y) / 2 + 0.1)).toBeCloseTo((a.y + b.y) / 2, 1);
    }
    // ground planes take the same heights, so terrain and walker agree
    expect(slopePlanes().length).toBe(slopeDecks().length);
    // foot of the slope is on the cycle-path verge at the bend, and the
    // fence opening (mouth segments) is aligned with the slope
    const foot = slopePointAt(SLOPE.s0, 1).p;
    const f3 = CANAL_FRAMES[3];
    expect(Math.hypot(foot[0] - f3.x, foot[1] - f3.z)).toBeLessThan(14);
    expect([1, 2, 3].every((i) => fenceGap(i))).toBe(true);

    // no part of the slope is over the carriageway: every grid point is at
    // or outside the deck edge (5.5 m from the axis), and cars pass both
    // lane centres the whole bridge with no collider push
    const distAxis = (p: [number, number]) => Math.min(...PONTE_AXIS.slice(1).map((sm, i) => {
      const a = PONTE_AXIS[i].p, b = sm.p;
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
    }));
    for (let s = SLOPE.s0; s <= SLOPE.s1; s += 2)
      for (let v = 0; v <= 1.001; v += 0.1)
        expect(distAxis(slopePointAt(s, Math.min(1, v)).p)).toBeGreaterThan(5.4);
    for (const sm of PONTE_AXIS)
      for (const o of [-1.75, 0, 1.75])
        expect(colliders.push(sm.p[0] + sm.n[0] * o, sm.p[1] + sm.n[1] * o, sm.y, 0.9)).toBeNull();
    // railing opening only over the slope centre: open at s=53, shut at s=40
    const at = (s: number) => {
      const q = slopePointAt(s, 0).p;
      return colliders.push(q[0], q[1], ponteY(s), 0.35);
    };
    expect(at(53)).toBeNull();
    expect(at(40)).not.toBeNull();

    // the south-west cube at the end of the span is gone, mesh and
    // colliders: standing where it stood (deck edge at s=46, 1.4 m out)
    // nothing pushes, and the passerella rails guard both sides of the
    // 3 m wooden walkway while its centre stays walkable top to foot
    const cubeTop = slopePointAt(46, 0);
    const out: [number, number] = [
      cubeTop.p[0] + (cubeTop.p[0] - PONTE_AXIS[23].p[0]) * 0.25,
      cubeTop.p[1] + (cubeTop.p[1] - PONTE_AXIS[23].p[1]) * 0.25];
    expect(colliders.push(out[0], out[1], cubeTop.y, 0.35)).toBeNull();
    const rails = new Colliders();
    rails.set('passerella', passerellaColliders());
    for (const pt of SLOPE_ROUTE.map((r) => slopePointAt(47.5, r.v))) {
      expect(rails.push(pt.p[0], pt.p[1], pt.y + PASSERELLA.lift, 0.35)).toBeNull();
      for (const s of [PASSERELLA.s0, PASSERELLA.s1]) {
        const edge = slopePointAt(s, Math.min(0.95, Math.max(0.05, pt.v)));
        expect(rails.push(edge.p[0] + (pt.p[0] - edge.p[0]) * 0.05, edge.p[1] + (pt.p[1] - edge.p[1]) * 0.05, edge.y + PASSERELLA.lift, 0.35)).not.toBeNull();
      }
    }
    const w0 = slopePointAt(PASSERELLA.s0, 0.5).p, w1 = slopePointAt(PASSERELLA.s1, 0.5).p;
    expect(Math.hypot(w1[0] - w0[0], w1[1] - w0[1])).toBeGreaterThan(2.5);
  });

  it('paving cut takes the sanpietrini off the bank, never the road or the cycle path', () => {
    // point-in-ring, the same test the paving shader runs (cuts.ts)
    const ring = slopePavingCut();
    const inside = (p: [number, number]) => {
      let hit = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if ((a[1] > p[1]) !== (b[1] > p[1]) &&
            p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
      }
      return hit;
    };
    // the whole bank, both sides of the passerella, is cut (grass shows)
    for (let s = SLOPE.s0 + 1; s < SLOPE.s1; s += 2)
      for (const v of [0.15, 0.5, 0.85])
        expect(inside(slopePointAt(s, v).p)).toBe(true);
    // the carriageway, the sidewalk and the cycle path are not: axis and
    // lane centres the whole bridge, and a point past the foot of the bank
    for (const sm of PONTE_AXIS)
      for (const o of [-4.5, -1.75, 0, 1.75, 4.5])
        expect(inside([sm.p[0] + sm.n[0] * o, sm.p[1] + sm.n[1] * o])).toBe(false);
    expect(inside(slopePointAt(47.5, 1.25).p)).toBe(false);
    // fits the shared cut uniforms next to the models' own cuts (cuts.ts)
    expect(ring.length).toBeLessThanOrEqual(40);
  });
});

describe('bridge stripes on the deck', () => {
  it('stripes sit a constant 2 cm over the asphalt, before, on and after the bridge', () => {
    // every deck sample: stripe height minus asphalt height, sampled along the curve
    for (const sm of PONTE_AXIS) {
      const stripe = sm.y + PONTE_STRIPE_LIFT, asphalt = sm.y + PONTE_ASPHALT_LIFT;
      expect(stripe - asphalt).toBeCloseTo(0.02, 6);
      expect(sm.y).toBeCloseTo(ponteY(sm.s), 6);
    }
    expect(PONTE_AXIS[0].y).toBeCloseTo(ROTONDA.y);        // approach at quay height
    expect(PONTE_AXIS[PONTE_AXIS.length - 1].y).toBeLessThan(PONTE.flatY);
  });

  it('centre dashes and edge lines run the whole way, on the asphalt', () => {
    const stripes = ponteStripes();
    const total = PONTE_AXIS[PONTE_AXIS.length - 1].s;
    const centre = stripes.filter((st) => st.kind === 'centre');
    const edge = stripes.filter((st) => st.kind === 'edge');
    // dashes on the approach arm before the bridge, before the span, on it,
    // and on the descent/level road after: no bare stretch of road
    for (const [lo, hi] of [[PONTE_APPROACH_FROM, 0], [0, 16], [16, 46], [46, total]])
      expect(centre.some((st) => st.s0 >= lo - 0.01 && st.s1 <= hi + 0.01)).toBe(true);
    expect(centre.filter((st) => st.s1 <= 0).length).toBeGreaterThanOrEqual(4);
    // dash rhythm as the pipeline's lines: 4.5 m painted every 12 m, the
    // phase continuing from the approach into the bridge unchanged
    for (const st of centre)
      expect(((st.s0 % 12) + 12) % 12).toBeLessThan(PONTE_DASH + 0.01);
    // edge lines from the ring, along the approach arm and over the bridge
    // to the road, both sides, interrupted only at the zebra crossing
    for (const side of [-1, 1]) {
      const line = edge.filter((st) => Math.sign(st.o0) === side)
        .sort((a, b) => a.s0 - b.s0);
      expect(line[0].s0).toBeCloseTo(PONTE_APPROACH_FROM);
      expect(PONTE_APPROACH_FROM).toBeLessThan(-33);   // the whole bare arm
      expect(line[line.length - 1].s1).toBeCloseTo(total);
      const gaps = line.slice(1).map((st, i) => st.s0 - line[i].s1).filter((g) => g > 0.01);
      expect(gaps).toHaveLength(1);                    // the zebra, nothing else
      expect(gaps[0]).toBeCloseTo(2.8, 1);
      for (const st of line)
        expect(Math.abs((st.o0 + st.o1) / 2)).toBeCloseTo(PONTE_EDGE_OFFSET);
    }
    // every stripe 15 cm wide, inside the 7 m asphalt (never on the
    // sidewalks), its corners 2 cm over the asphalt at that station
    for (const st of stripes) {
      expect(st.o1 - st.o0).toBeCloseTo(PONTE_STRIPE_W);
      expect(Math.max(Math.abs(st.o0), Math.abs(st.o1))).toBeLessThan(3.5);
      expect(st.ys[0] - (ponteY(st.s0) + PONTE_ASPHALT_LIFT)).toBeCloseTo(0.02, 6);
      expect(st.ys[2] - (ponteY(st.s1) + PONTE_ASPHALT_LIFT)).toBeCloseTo(0.02, 6);
    }
  });
});
