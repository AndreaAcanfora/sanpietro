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
    expect(planes.length).toBe(1 + ROTONDA_ARMS.length + 2);   // + bridge approaches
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

import { PONTE, cancelloCentre, ponteColliders, ponteDecks } from './rotonda';
import { CANAL_FRAMES, canalPoint, fenceGap } from './canale-saline';

describe('bridge over the channel mouth and open cycle gate', () => {
  it('deck continuous roundabout to harbour, flat span with boat clearance', () => {
    const decks = new Decks();
    decks.set('ponte', ponteDecks());
    expect(decks.floorAt(PONTE.a[0] + 2, PONTE.a[1] + 2, 1.1)).toBeCloseTo(1.12, 1);
    const mid: [number, number] = [(PONTE.p1[0] + PONTE.p2[0]) / 2, (PONTE.p1[1] + PONTE.p2[1]) / 2];
    expect(decks.floorAt(mid[0], mid[1], PONTE.deckY)).toBeCloseTo(PONTE.deckY);
    expect(decks.floorAt(PONTE.b[0] - 2, PONTE.b[1] - 2, 1.2)).toBeCloseTo(1.23, 1);
    expect(PONTE.clearance).toBeGreaterThan(1.4);   // small boats pass underneath
    expect(PONTE.deckY - PONTE.clearance).toBeLessThan(0.5);
  });

  it('railings block the deck edge but not the underpass', () => {
    const colliders = new Colliders();
    colliders.set('ponte', ponteColliders());
    const mid: [number, number] = [(PONTE.p1[0] + PONTE.p2[0]) / 2, (PONTE.p1[1] + PONTE.p2[1]) / 2];
    // swimmer under the span centre: no push at swimming feet
    expect(colliders.push(mid[0], mid[1], -1.45, 0.35)).toBeNull();
    // walker at the railing line on deck: pushed back
    const edge: [number, number] = [mid[0] + 3.4, mid[1] - 3.9];
    expect(colliders.push(edge[0], edge[1], PONTE.deckY, 0.35)).not.toBeNull();
  });

  it('gate stands open in a fence gap at the cycle path start', () => {
    expect(fenceGap(PONTE.gateFrame)).toBe(true);
    const c = cancelloCentre();
    const cycle = canalPoint(CANAL_FRAMES[PONTE.gateFrame], -8.85);
    const colliders = new Colliders();
    colliders.set('ponte', ponteColliders());
    // walking through the gate centre and onto the cycle path: no push
    expect(colliders.push(c[0], c[1], 0.9, 0.35)).toBeNull();
    expect(colliders.push(cycle[0], cycle[1], 0.9, 0.35)).toBeNull();
  });
});
