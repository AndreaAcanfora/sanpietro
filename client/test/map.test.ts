import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { POIS, POI_COLOR, drawPoi } from '../src/poi';
import { PLAYER_COLORS, drawPlayerMarker, formatDistance, initials, onMinimap, playerColor } from '../src/minimap';
import { zoomAround } from '../src/bigmap';

const json = (f: string) => JSON.parse(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'));
const poi = (id: string) => POIS.find((p) => p.id === id)!;
const near = (p: { x: number; z: number }, x: number, z: number, m = 1) => Math.hypot(p.x - x, p.z - z) < m;

describe('points of interest', () => {
  it('Piazza Pegli, the piazza of the 4 trees and the statue, where the project puts them', () => {
    expect(POIS.map((p) => p.name)).toEqual(['Piazza Pegli', 'Piazza dei 4 alberi', 'Statua di Carlo Emanuele III']);
    const pegli = json('assets/models/monumento_pegli/model.json');
    expect(near(poi('piazza-pegli'), pegli.x, pegli.z)).toBe(true);
    const rep = json('pipeline/heroes/piazza_repubblica.json');
    expect(rep.name).toContain('4 alberi');
    expect(near(poi('piazza-4-alberi'), rep.centre[0], rep.centre[1])).toBe(true);
    const ce = json('pipeline/heroes/piazza_carlo_emanuele.json');
    const statue = ce.props.find((p: { asset?: string }) => p.asset === 'monument_carlo_emanuele');
    expect(near(poi('statua'), statue.x, statue.z)).toBe(true);
  });

  it('each has its own icon and colour, and the icon draws', () => {
    expect(new Set(POIS.map((p) => p.icon)).size).toBe(POIS.length);
    expect(new Set(POIS.map((p) => POI_COLOR[p.icon])).size).toBe(POIS.length);
    // a canvas that only counts what is drawn
    let shapes = 0;
    const c = new Proxy({}, { get: (_, k) => (k === 'fill' || k === 'fillRect' ? () => { shapes++; } : () => undefined), set: () => true }) as CanvasRenderingContext2D;
    for (const p of POIS) { const before = shapes; drawPoi(c, p.icon, 10, 10, 12); expect(shapes - before).toBeGreaterThan(2); }
  });
});

describe('the minimap', () => {
  it('straight ahead of the camera is up, whatever the yaw; behind is down', () => {
    for (const yaw of [0, 0.7, 2, -2.5]) {
      const ahead = onMinimap(-Math.sin(yaw) * 50, -Math.cos(yaw) * 50, yaw, 1, 80);
      expect(ahead.x).toBeCloseTo(0, 6);
      expect(ahead.y).toBeCloseTo(-50, 6);
      expect(ahead.rim).toBe(false);
      const behind = onMinimap(Math.sin(yaw) * 30, Math.cos(yaw) * 30, yaw, 1, 80);
      expect(behind.y).toBeCloseTo(30, 6);
    }
    // facing north (yaw 0): east is to the right
    expect(onMinimap(40, 0, 0, 1, 80).x).toBeCloseTo(40, 6);
  });

  it('a point farther away sits on the rim, in its direction', () => {
    const m = onMinimap(0, -5000, 0, 0.5, 70);
    expect(m.rim).toBe(true);
    expect(Math.hypot(m.x, m.y)).toBeCloseTo(70, 6);
    expect(m.y).toBeLessThan(0);
  });
});

describe('player markers', () => {
  it('initials from one name, two names, or nothing', () => {
    expect(initials('Mario Rossi')).toBe('MR');
    expect(initials('Andrea')).toBe('AN');
    expect(initials('  giampi  floris ')).toBe('GF');
    expect(initials('A')).toBe('A');
    expect(initials('')).toBe('?');
    expect(initials('   ')).toBe('?');
  });

  it('a colour from the palette, the same every time for the same player', () => {
    expect(PLAYER_COLORS).toHaveLength(8);
    expect(new Set(PLAYER_COLORS).size).toBe(8);
    for (const id of ['a', 'player-1', 'giampi', '12345']) {
      expect(PLAYER_COLORS).toContain(playerColor(id));
      expect(playerColor(id)).toBe(playerColor(id));
    }
    // different players do not all land on one colour
    expect(new Set(Array.from({ length: 40 }, (_, i) => playerColor(`p${i}`))).size).toBeGreaterThan(3);
  });

  it('distances in metres, then kilometres with the Italian comma', () => {
    expect(formatDistance(0)).toBe('0 m');
    expect(formatDistance(850.4)).toBe('850 m');
    expect(formatDistance(999.4)).toBe('999 m');
    expect(formatDistance(1000)).toBe('1,0 km');
    expect(formatDistance(2400)).toBe('2,4 km');
    expect(formatDistance(12345)).toBe('12,3 km');
  });

  it('the marker draws its disc and initials, and peace adds the ring', () => {
    const drawn = (peace: boolean) => {
      let shapes = 0, strokes = 0;
      const texts: string[] = [];
      const c = new Proxy({}, {
        get: (_, k) => {
          if (k === 'fill' || k === 'fillRect') return () => { shapes++; };
          if (k === 'stroke') return () => { strokes++; };
          if (k === 'fillText') return (t: string) => { texts.push(t); };
          return () => undefined;
        },
        set: () => true,
      }) as CanvasRenderingContext2D;
      drawPlayerMarker(c, { id: 'mario', name: 'Mario Rossi', peace }, 20, 20, 10);
      return { shapes, strokes, texts };
    };
    const fighting = drawn(false), peaceful = drawn(true);
    expect(fighting.shapes).toBeGreaterThan(0);
    expect(fighting.texts).toEqual(['MR']);
    expect(peaceful.texts).toEqual(['MR']);
    expect(peaceful.strokes).toBe(fighting.strokes + 1);
  });
});

describe('the big map', () => {
  it('zooming keeps the place under the pointer where it is', () => {
    const v = { cx: 3300, cz: -640, k: 1 }, W = 1000, H = 700, px = 820, py = 150;
    const at = (w: typeof v) => [w.cx + (px - W / 2) / w.k, w.cz + (py - H / 2) / w.k];
    for (const f of [2, 0.5, 1.3]) {
      const z = zoomAround(v, f, px, py, W, H);
      expect(z.k).toBeCloseTo(v.k * f, 9);
      const [a, b] = [at(v), at(z)];
      expect(b[0]).toBeCloseTo(a[0], 6);
      expect(b[1]).toBeCloseTo(a[1], 6);
    }
  });

  it('the zoom stops at the whole island and at a few metres', () => {
    expect(zoomAround({ cx: 0, cz: 0, k: 1 }, 1e6, 0, 0, 100, 100).k).toBe(4);
    expect(zoomAround({ cx: 0, cz: 0, k: 1 }, 1e-6, 0, 0, 100, 100).k).toBe(0.04);
  });
});
