import { describe, expect, it } from 'vitest';
import { waterTints, zoneWeight, SALT_ZONE } from '../src/water';

describe('water tints by place', () => {
  it('the two harbour basins are harbour water', () => {
    expect(waterTints(3680, -920)[0]).toBe(1);   // ferry port, north basin
    expect(waterTints(3670, -350)[0]).toBe(1);   // marina, south basin
  });

  it('the salt pans are salt water, not harbour water', () => {
    const [harbour, salt] = waterTints(3260, 450);
    expect(salt).toBe(1);
    expect(harbour).toBe(0);
  });

  it('the open sea is neither', () => {
    expect(waterTints(4200, 1600)).toEqual([0, 0]);   // off Giunco beach
    expect(waterTints(4200, -920)).toEqual([0, 0]);   // outside the ferry port breakwater
    expect(waterTints(-3000, 0)).toEqual([0, 0]);     // west coast
  });

  it('the colour fades at a zone edge instead of ending on a line', () => {
    const edge = zoneWeight(SALT_ZONE, SALT_ZONE.cx + SALT_ZONE.rx * 0.9, SALT_ZONE.cz);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(1);
  });
});
