import { describe, expect, it } from 'vitest';
import { ZombieRules } from '../src/zombies/rules';
import { ITEMS } from '../src/zombies/shop';

describe('the zombie house rules', () => {
  it('entering forces peaceful off and landing, leaving restores the preference', () => {
    const r = new ZombieRules();
    expect(r.canFly()).toBe(true);
    expect(r.canPeaceful(true)).toBe(true);
    expect(r.enter(true)).toEqual({ peaceful: false, land: true });
    expect(r.active).toBe(true);
    expect(r.exit()).toEqual({ peaceful: true });
    expect(r.active).toBe(false);
  });

  it('a player who was not peaceful stays not peaceful afterwards', () => {
    const r = new ZombieRules();
    r.enter(false);
    expect(r.exit()).toEqual({ peaceful: false });
  });

  it('during the mission fly and peaceful cannot be switched on, only off', () => {
    const r = new ZombieRules();
    r.enter(true);
    expect(r.canFly()).toBe(false);
    expect(r.canPeaceful(true)).toBe(false);
    expect(r.canPeaceful(false)).toBe(true);
  });

  it('double enter/exit do not lose the saved preference', () => {
    const r = new ZombieRules();
    expect(r.exit()).toBeNull();
    r.enter(true);
    expect(r.enter(false)).toBeNull();          // already in: the saved true survives
    expect(r.exit()).toEqual({ peaceful: true });
    expect(r.exit()).toBeNull();
    // and a second mission starts clean
    r.enter(false);
    expect(r.exit()).toEqual({ peaceful: false });
  });

  it('the shop sells the guns, the allies, the motorbike and the post', () => {
    expect(ITEMS[0]).toBe('smg');
    for (const k of ['gatling', 'police', 'faris_adept', 'danilo_adept', 'faris', 'danilo', 'moto', 'post']) expect(ITEMS).toContain(k);
  });
});
