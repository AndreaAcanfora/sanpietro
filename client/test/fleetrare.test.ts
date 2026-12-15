import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { byRarity, Fleet } from '../src/car/fleet';

describe('the fleet loads the rare classes last', () => {
  it('splits the classes by how many are parked, most first', () => {
    const cars = [...Array(30).fill({ kind: 'tonda' }), ...Array(25).fill({ kind: 'crossover' }), { kind: 'rally' }, { kind: 'rally' }, { kind: 'supercar' }];
    expect(byRarity(cars, 20)).toEqual([['tonda', 'crossover'], ['rally', 'supercar']]);
    expect(byRarity([], 20)).toEqual([[], []]);
  });

  it('in the parking file: the rally hatch, the mid-engined car and the coupé are rare, the town\'s cars are not', () => {
    const doc = JSON.parse(readFileSync(new URL('../../pipeline/overrides/parking.json', import.meta.url), 'utf8')) as { cars: { kind: string }[] };
    const [common, rare] = byRarity(doc.cars, Fleet.RARE);
    expect(rare.sort()).toEqual(['rally', 'sportiva', 'supercar']);
    for (const k of ['tonda', 'squadrata', 'utilitaria', 'classica', 'fuoristrada', 'crossover', 'scooter']) expect(common).toContain(k);
  });
});
