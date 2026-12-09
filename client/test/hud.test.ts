import { describe, expect, it } from 'vitest';
import { MAG } from '../src/combat';
import { gunButtons } from '../src/gunplay';

describe('phone gun buttons', () => {
  it('reload shows only when the magazine is not full', () => {
    expect(gunButtons({ armed: true, peaceful: false, ammo: MAG, reloading: 0 }))
      .toEqual({ fire: true, aim: true, reload: false });
    expect(gunButtons({ armed: true, peaceful: false, ammo: MAG - 1, reloading: 0 }).reload).toBe(true);
    expect(gunButtons({ armed: true, peaceful: false, ammo: 0, reloading: 0 }).reload).toBe(true);
    expect(gunButtons({ armed: true, peaceful: false, ammo: 3, reloading: 1 }).reload).toBe(false);
  });

  it('peaceful mode hides aim, reload and fire; leaving it brings them back by the magazine rule', () => {
    expect(gunButtons({ armed: false, peaceful: true, ammo: 3, reloading: 0 }))
      .toEqual({ fire: false, aim: false, reload: false });
    expect(gunButtons({ armed: true, peaceful: false, ammo: 3, reloading: 0 }))
      .toEqual({ fire: true, aim: true, reload: true });
  });

  it('no gun buttons when the pistol is not usable (car, flying, swimming, dead, busy)', () => {
    expect(gunButtons({ armed: false, peaceful: false, ammo: 3, reloading: 0 }))
      .toEqual({ fire: false, aim: false, reload: false });
  });
});
