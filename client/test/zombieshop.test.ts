import { describe, expect, it } from 'vitest';
import { ALLIES, ALLY } from '../src/zombies/roster';
import { itemName, priceOf, RECALL, refusal, SMG_PRICE, type ShopState } from '../src/zombies/shop';
import { flowField, Horde, makeGrid, Z, type HordeWorld } from '../src/zombies/sim';

const shop = (o: Partial<ShopState> = {}): ShopState => ({ points: 0, smg: false, allies: [], called: [], ...o });

describe('the horde shop', () => {
  it('sells the submachine gun first, then the allies', () => {
    expect(refusal('smg', shop({ points: SMG_PRICE }))).toBeNull();
    expect(refusal('smg', shop({ points: SMG_PRICE - 1 }))).toMatch(/Servono/);
    expect(refusal('police', shop({ points: 99999 }))).toBe('Prima il mitra');
    expect(refusal('smg', shop({ points: 99999, smg: true }))).toBe('Già tuo');
    expect(refusal('police', shop({ points: ALLY.police.price, smg: true }))).toBeNull();
  });

  it('the heroes cost the most, one at a time, and come back for less', () => {
    expect(ALLY.faris.price).toBeGreaterThan(ALLY.faris_adept.price);
    expect(ALLY.faris_adept.price).toBeGreaterThan(ALLY.police.price);
    const s = shop({ points: 99999, smg: true, allies: ['faris'], called: ['faris'] });
    expect(refusal('faris', s)).toBe('Già in campo');
    expect(refusal('faris_adept', s)).toBeNull();               // adepts are not unique
    expect(priceOf('faris', { called: [] })).toBe(ALLY.faris.price);
    expect(priceOf('faris', { called: ['faris'] })).toBe(RECALL);
    expect(refusal('faris', shop({ points: RECALL, smg: true, called: ['faris'] }))).toBeNull();
    expect(itemName('faris', { called: ['faris'], allies: [] })).toMatch(/^Richiama/);
    expect(itemName('faris', { called: ['faris'], allies: ['faris'] })).not.toMatch(/Richiama/);
  });

  it('a few allies at most', () => {
    const s = shop({ points: 99999, smg: true, allies: Array(ALLIES).fill('police') });
    expect(refusal('police', s)).toMatch(/Massimo/);
  });
});

describe('the horde and the allies', () => {
  it('a zombie bites the ally in its way, then goes on to the player when the ally is gone', () => {
    const g = makeGrid(0, 0, 40, 20, () => false);
    flowField(g, 35, 5);
    const h = new Horde(g, []);
    h.spawn(5, 5, 50, 1.5, 0, 0);
    const ally = { x: 15, z: 5, alive: true };
    let allyHurt = 0, playerHurt = 0;
    const w: HordeWorld = {
      player: { x: 35, z: 5, alive: true }, ground: () => 0, bite: (d) => { playerHurt += d; },
      others: [ally], biteOther: (k, d) => { expect(k).toBe(0); allyHurt += d; if (allyHurt >= 60) ally.alive = false; },
    };
    for (let i = 0; i < 60 * 60 && ally.alive; i++) h.update(1 / 60, w);
    expect(allyHurt).toBeGreaterThanOrEqual(60);
    expect(playerHurt).toBe(0);
    for (let i = 0; i < 60 * 60 && !playerHurt; i++) h.update(1 / 60, w);
    expect(playerHurt).toBeGreaterThan(0);
    expect(h.state[0]).toBe(Z.Bite);
  });
});
