import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCatalog, categoryOf, duplicatePose, filterCatalog, labelOf } from '../src/editor-catalog';

// the real library index: every placeable asset must be in the inventory, named and grouped
const index = JSON.parse(readFileSync(new URL('../../assets/library/index.json', import.meta.url), 'utf8')) as
  { name: string; size_m?: [number, number, number] }[];
const catalog = buildCatalog(index);

describe('editor catalogue', () => {
  it('contains every library asset, once, with an Italian name and a section', () => {
    expect(catalog.length).toBe(index.filter((a) => !a.name.endsWith('_lo')).length);
    expect(new Set(catalog.map((e) => e.name)).size).toBe(catalog.length);
    for (const e of catalog) {
      expect(e.label.length, e.name).toBeGreaterThan(2);
      expect(e.label, e.name).not.toContain('_');       // no raw technical ids as names
      expect(e.category, e.name).not.toBe('altro');      // every current asset has a real section
    }
  });

  it('has a pre-rendered preview in the atlas for every asset (scripts/editor_thumbs.mjs)', () => {
    // one small saved picture per object, shipped as a single atlas: no tile waits for a
    // runtime render, so none of them can sit blank in the inventory
    const atlas = JSON.parse(readFileSync(new URL('../public/editor-thumbs.json', import.meta.url), 'utf8')) as
      { cell: number; cols: number; rows: number; names: string[] };
    expect(new Set(atlas.names)).toEqual(new Set(catalog.map((e) => e.name)));
    expect(atlas.cols * atlas.rows).toBeGreaterThanOrEqual(atlas.names.length);
    expect(atlas.cell).toBeGreaterThanOrEqual(128);
    const b64 = readFileSync(new URL('../public/editor-thumbs.b64', import.meta.url), 'utf8');
    const webp = Buffer.from(b64, 'base64');
    expect(webp.subarray(0, 4).toString()).toBe('RIFF');   // a real WebP picture
    expect(webp.subarray(8, 12).toString()).toBe('WEBP');
    expect(webp.length).toBeGreaterThan(10_000);  // not an empty file
    expect(webp.length).toBeLessThan(400_000);    // and still one small download
    expect(statSync(new URL('../public/editor-thumbs.b64', import.meta.url)).size)
      .toBeLessThan(600_000);                     // base64 text stays small too
  });

  it('has the dehors chairs and tables Andrea could not find, in their sections', () => {
    const byName = new Map(catalog.map((e) => [e.name, e]));
    for (const name of ['cafe_chair', 'cafe_chair_rattan', 'cafe_chair_wood', 'chair_resin_beige', 'chair_resin_black', 'chair_textilene_grey'])
      expect(byName.get(name)?.category, name).toBe('sedie');
    for (const name of ['cafe_table', 'cafe_table_round', 'table_black', 'table_mosaic', 'table_round_beige'])
      expect(byName.get(name)?.category, name).toBe('tavoli');
    expect(byName.get('cafe_chair')?.label).toContain('Sedia');
    expect(byName.get('cafe_table')?.label).toContain('Tavolo');
  });

  it('groups benches, plants, lamps and signs', () => {
    expect(categoryOf('bench_lungomare')).toBe('panchine');
    expect(categoryOf('planter_box_hedge')).toBe('piante');
    expect(categoryOf('pot_topiary')).toBe('piante');
    expect(categoryOf('lamp_piazza_four')).toBe('lampioni');
    expect(categoryOf('sign_stop')).toBe('segnali');
    expect(categoryOf('cafe_umbrella')).toBe('ombrelloni');
    expect(categoryOf('gazebo')).toBe('strutture');
    expect(labelOf('something_new')).toBe('Something new');   // unknown assets still show, readably
  });

  it('searches by Italian name, section and id, word by word', () => {
    const names = (q: string, cat: Parameters<typeof filterCatalog>[1] = 'tutte') =>
      filterCatalog(catalog, cat, q).map((e) => e.name);
    expect(names('sedia bianca')).toContain('cafe_chair');
    expect(names('SEDIA')).toEqual(expect.arrayContaining(['cafe_chair', 'chair_resin_black']));
    expect(names('tavolo')).toEqual(expect.arrayContaining(['cafe_table', 'table_black']));
    expect(names('siepe')).toContain('planter_box_hedge');
    expect(names('cafe_chair')).toContain('cafe_chair');
    expect(names('panchine')).toEqual(expect.arrayContaining(['bench_lungomare', 'bench_black_metal']));
    expect(names('sedia', 'tavoli')).toEqual([]);            // section and search both apply
    expect(names('xyzzy')).toEqual([]);
    expect(filterCatalog(catalog, 'sedie', '').every((e) => e.category === 'sedie')).toBe(true);
  });

  it('duplicates beside the original, to the player\'s right, same yaw', () => {
    const pose = { x: 10, y: 3, z: 20, yaw: 0.7 };
    // heading 0 = facing north (-z): right is east (+x)
    expect(duplicatePose(pose, 0)).toEqual({ x: 11.2, y: 3, z: 20, yaw: 0.7 });
    // heading -pi/2 = facing east (+x): right is south (+z)
    const east = duplicatePose(pose, -Math.PI / 2);
    expect(east.x).toBeCloseTo(10);
    expect(east.z).toBeCloseTo(21.2);
    expect(east.yaw).toBe(0.7);
    // repeatable: duplicating the copy keeps stepping the same way, a row grows
    expect(duplicatePose(duplicatePose(pose, 0), 0).x).toBeCloseTo(12.4);
  });
});
