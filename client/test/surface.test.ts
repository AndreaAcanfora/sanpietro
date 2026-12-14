import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Car, NO_CONTROLS, type CarSpec, type CarWorld, type Controls } from '../src/car/physics';
import { classify, Patches, patternSurface, sampleSurface, surfaceGrid, SURFACES, type SurfaceKind } from '../src/car/surface';

const specs = JSON.parse(readFileSync(new URL('../../assets/cars/cars.json', import.meta.url), 'utf8')) as Record<string, CarSpec>;
const go = (c: Partial<Controls>): Controls => ({ ...NO_CONTROLS, ...c });
const kind = (i: number) => SURFACES[i].kind;
const on = (k: SurfaceKind): CarWorld => { const s = SURFACES.find((x) => x.kind === k)!; return { ground: () => 0, surface: () => s }; };

describe('the ground from the terrain mask', () => {
  it('reads asphalt, paving and the land cover as the shader does', () => {
    expect(kind(classify(255, 0, 0))).toBe('asphalt');
    expect(kind(classify(255, 255, 128))).toBe('asphalt');      // asphalt over anything
    expect(kind(classify(0, 255, 64))).toBe('paving');
    expect(kind(classify(0, 0, 0))).toBe('ground');
    expect(kind(classify(0, 0, 64))).toBe('grass');
    expect(kind(classify(0, 0, 128))).toBe('scrub');
    expect(kind(classify(0, 0, 191))).toBe('wood');
    expect(kind(classify(0, 0, 255))).toBe('dirt');
  });

  it('puts the north edge first, whichever way up the image was decoded', () => {
    // 1 x 2 pixels: asphalt on top (north), grass below
    const png = [255, 0, 0, 255, 0, 0, 64, 255];
    const flippedRows = [0, 0, 64, 255, 255, 0, 0, 255];
    for (const [px, flipped] of [[png, false], [flippedRows, true]] as const) {
      const g = surfaceGrid(px, 1, 2, flipped);
      expect(sampleSurface(g, 1, 2, 0.5, 0.1).kind).toBe('asphalt');
      expect(sampleSurface(g, 1, 2, 0.5, 0.9).kind).toBe('grass');
    }
    // outside the tile: the edge's
    expect(sampleSurface(surfaceGrid(png, 1, 2, false), 1, 2, 2, -1).kind).toBe('asphalt');
  });
});

describe('the car on each ground', () => {
  const car = (w: CarWorld) => { const c = new Car(specs.tonda); c.place(0, 0, 0, w); c.engine = 'on'; c.rpm = 850; return c; };
  const upTo = (c: Car, w: CarWorld, kmh: number) => { for (let i = 0; i < 3600 && c.kmh < kmh; i++) c.update(1 / 60, go({ accel: 1 }), w); };

  it('brakes in a longer distance on grass than on asphalt, and goes slower', () => {
    const stop = (k: SurfaceKind) => {
      const w = on(k), c = car(w);
      upTo(c, w, 90);
      const z0 = c.z;
      for (let i = 0; i < 1200 && c.kmh > 0.5; i++) c.update(1 / 60, go({ brake: 1 }), w);
      return Math.abs(c.z - z0);
    };
    expect(stop('grass')).toBeGreaterThan(stop('asphalt') * 1.3);
    const coast = (k: SurfaceKind) => { const w = on(k), c = car(w); upTo(c, w, 60); for (let i = 0; i < 300; i++) c.update(1 / 60, NO_CONTROLS, w); return c.kmh; };
    expect(coast('scrub')).toBeLessThan(coast('asphalt') - 5);
  });

  it('turns less hard off the road, drifts a little, and never spins', () => {
    const turn = (k: SurfaceKind) => {
      const w = on(k), c = car(w);
      upTo(c, w, 70);
      let s = 0, g = 0, slip = 0;
      for (let i = 0; i < 120; i++) {
        s = Math.min(1, s + 3.2 / 60);
        c.update(1 / 60, go({ accel: 0.5, steer: s }), w);
        g = Math.max(g, Math.abs(c.ay) / 9.81); slip = Math.max(slip, Math.abs(Math.atan2(c.vy, Math.max(0.1, c.vx))));
      }
      return { g, slip };
    };
    const tar = turn('asphalt'), dirt = turn('dirt'), grass = turn('grass');
    expect(dirt.g).toBeLessThan(tar.g * 0.8);
    expect(grass.g).toBeLessThan(dirt.g);
    expect(dirt.slip).toBeGreaterThan(tar.slip);               // the tail steps out a little on loose ground
    // never round (the GTA-style tyres slide wider before they let go: up to about 13 degrees on grass at 70 km/h)
    for (const t of [tar, dirt, grass]) expect(t.slip).toBeLessThan(0.3);
  });

  it('shakes on rough ground and not on asphalt', () => {
    const shake = (k: SurfaceKind) => {
      const w = on(k), c = car(w);
      upTo(c, w, 50);
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < 120; i++) { c.update(1 / 60, go({ accel: 0.4 }), w); lo = Math.min(lo, c.heave); hi = Math.max(hi, c.heave); }
      return hi - lo;
    };
    expect(shake('asphalt')).toBeLessThan(0.002);
    expect(shake('dirt')).toBeGreaterThan(0.01);
    expect(shake('scrub')).toBeGreaterThan(shake('dirt'));
  });

  it('knows what each axle is on', () => {
    // asphalt ahead of z = 0, grass behind: the car straddles the edge
    const w: CarWorld = { ground: () => 0, surface: (_x, z) => SURFACES[z < 0 ? 0 : 3] };
    const c = car(w);
    c.update(1 / 60, NO_CONTROLS, w);
    expect(c.surfF.kind).toBe('asphalt');
    expect(c.surfR.kind).toBe('grass');
  });
});

describe('the paving of the detailed areas', () => {
  it('reads the pattern codes as the paving shader does', () => {
    expect(kind(patternSurface(1.0))).toBe('paving');        // granite
    expect(kind(patternSurface(0.78))).toBe('paving');       // cubetti
    expect(kind(patternSurface(0.67))).toBe('dirt');         // gravel
    expect(kind(patternSurface(0.59))).toBe('asphalt');
    expect(kind(patternSurface(0.55))).toBe('asphalt');      // concrete
    expect(kind(patternSurface(0.39))).toBe('asphalt');      // zebra stripes
    expect(kind(patternSurface(0.31))).toBe('grass');
    expect(kind(patternSurface(0.2588))).toBe('paving');     // old-town pavement
    expect(kind(patternSurface(0.102))).toBe('paving');      // sanpietrini
  });

  it('fills the cells its triangles cover, and only those', () => {
    const p = new Patches();
    // a 10 x 4 m rectangle of asphalt (two triangles) at x 100..110, z -50..-46, and a grass triangle elsewhere
    p.add([100, 0, -50, 110, 0, -50, 110, 0, -46, 100, 0, -46], [0, 1, 2, 0, 2, 3], () => 0);
    p.add([-40, 0, 7, -30, 0, 7, -40, 0, 17], null, () => 3);
    expect(p.at(105, -48)).toBeUndefined();                  // drawn a little at a time, by pump()
    expect(p.pending).toBe(3);
    p.flush();
    expect(p.pending).toBe(0);
    expect(p.at(105, -48)?.kind).toBe('asphalt');
    expect(p.at(100.6, -49.4)?.kind).toBe('asphalt');
    expect(p.at(112, -48)).toBeUndefined();
    expect(p.at(105, -44)).toBeUndefined();
    expect(p.at(-38, 9)?.kind).toBe('grass');
    expect(p.at(-31, 16)).toBeUndefined();                    // the far side of the hypotenuse
    // a later surface wins where they overlap (a zebra over a road)
    p.add([104, 0, -50, 106, 0, -50, 106, 0, -46, 104, 0, -46], [0, 1, 2, 0, 2, 3], () => 1);
    p.flush();
    expect(p.at(105, -48)?.kind).toBe('paving');
    expect(p.at(102, -48)?.kind).toBe('asphalt');
  });

  it('draws a little at a time within its budget', () => {
    const p = new Patches();
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i < 5000; i++) { pos.push(i, 0, 0, i + 1, 0, 0, i, 0, 1); idx.push(i * 3, i * 3 + 1, i * 3 + 2); }
    p.add(pos, idx, () => 0);
    let clock = 0;
    p.pump(1, () => (clock += 0.6));                          // every look at the clock: 0.6 ms more
    expect(p.pending).toBeGreaterThan(0);
    expect(p.pending).toBeLessThan(5000);
    p.flush();
    expect(p.at(2500.2, 0.2)?.kind).toBe('asphalt');
  });
});
