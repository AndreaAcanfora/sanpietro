import { describe, expect, it } from 'vitest';
import { BEACHES, footprintLife, sandAt, sandGLSL, sandSink, sandSpeedFactor } from './sand';

describe('the real sand beaches', () => {
  it('are the thirteen documented ones, with their real lengths', () => {
    expect(BEACHES).toHaveLength(13);
    const byId = Object.fromEntries(BEACHES.map((b) => [b.id, b]));
    expect(byId.giunco.len).toBe(760);
    expect(byId.guidi.len).toBeGreaterThanOrEqual(120);
    expect(byId.caletta.len).toBeGreaterThanOrEqual(180);
    expect(byId.forni.land).toBeLessThan(6);         // a 3 m urban strip
    expect(byId.giunco.land).toBeLessThan(12);       // narrow strip, scrub behind
    // rocky coves are not sand
    for (const rocky of ['calafico', 'vinagra', 'nasca', 'conca', 'lapunta', 'colonne', 'sandalo'])
      expect(byId[rocky]).toBeUndefined();
  });

  it('sand at each beach centre, none in town or on the cliffs', () => {
    for (const b of BEACHES) expect(sandAt(b.x, b.z, 0.6).w, b.id).toBeGreaterThan(0.8);
    expect(sandAt(3404, -631, 2).w).toBe(0);          // the statue
    expect(sandAt(-3837, -925, 5).w).toBe(0);         // Capo Sandalo
    expect(sandAt(2610, 4305, 12).w).toBe(0);         // high ground over Guidi
    expect(sandAt(2610, 4305, -8).w).toBe(0);         // deep water
  });

  it('the Giunco capsule ends where the beach ends', () => {
    const g = BEACHES[0];
    expect(sandAt(g.x + g.ax * 370, g.z + g.az * 370, 0.6).w).toBeGreaterThan(0.5);
    expect(sandAt(g.x + g.ax * 460, g.z + g.az * 460, 0.6).w).toBe(0);
    expect(sandAt(g.x - 90, g.z, 0.6).w).toBe(0);    // inland, towards the salt pans
    // the minimap strip is ~10 m wide: 25 m inland, by the houses and the
    // fence of Andrea's photo, there is no sand any more
    expect(sandAt(g.x - 25, g.z, 0.6).w).toBe(0);
    expect(sandAt(g.x - 4, g.z, 0.6).w).toBeGreaterThan(0.5);   // on the strip
  });

  it('no beach reaches inland past its backshore edge', () => {
    for (const b of BEACHES) {
      const l = Math.hypot(b.ax, b.az), nx = -b.az / l, nz = b.ax / l;
      const ix = -b.seaSign * nx, iz = -b.seaSign * nz;   // inland unit vector
      const past = sandAt(b.x + ix * (b.land + 9), b.z + iz * (b.land + 9), 0.6).w;
      expect(past, `${b.id} inland`).toBe(0);
      const onStrip = sandAt(b.x + ix * b.land * 0.4, b.z + iz * b.land * 0.4, 0.6).w;
      expect(onStrip, `${b.id} strip`).toBeGreaterThan(0.5);
      // and the shallows in front are still sand under the water
      const shallow = sandAt(b.x - ix * b.sea * 0.5, b.z - iz * b.sea * 0.5, -1).w;
      expect(shallow, `${b.id} shallows`).toBeGreaterThan(0.3);
    }
  });

  it('dry sand slows a run more than a walk, wet sand is almost firm', () => {
    const dryRun = sandSpeedFactor(3500, 1960, 1.4, true);
    const dryWalk = sandSpeedFactor(3500, 1960, 1.4, false);
    const wetRun = sandSpeedFactor(3500, 1960, 0.1, true);
    expect(dryRun).toBeGreaterThan(0.68);
    expect(dryRun).toBeLessThan(0.82);
    expect(dryWalk).toBeGreaterThan(dryRun);
    expect(wetRun).toBeGreaterThan(0.93);
    expect(sandSpeedFactor(3404, -631, 2, true)).toBe(1);   // town: untouched
  });

  it('feet sink on dry sand only, prints last longer dry than wet', () => {
    expect(sandSink(3500, 1960, 1.4)).toBeGreaterThan(0.02);
    expect(sandSink(3500, 1960, 0.1)).toBeLessThan(0.005);
    expect(footprintLife(0)).toBeGreaterThan(30);
    expect(footprintLife(1)).toBeLessThan(12);
  });

  it('the shader capsules match the gameplay ones', () => {
    const glsl = sandGLSL();
    expect(glsl.match(/sandCapsule\(p,/g)).toHaveLength(13);
    expect(glsl).toContain('vec2(3500.0, 1960.0)');
    expect(glsl).toContain('vec2(2591.0, 4316.0)');
    expect(glsl).toContain('380.0, 8.0, 16.0, -1.0');   // Giunco: 8 m inland, 16 to sea
  });
});
