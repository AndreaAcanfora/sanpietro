import { describe, expect, it } from 'vitest';
import { SmgMotion } from '../src/weapon';

// The model's stock overlaps the receiver by 4.5 cm at rest and its magazine top sits 5.9 cm inside the
// receiver; the offsets must never take either part out of that overlap at rest (the detached pieces Andrea
// photographed), and the magazine must end a reload exactly seated, not blended halfway out.
describe('SmgMotion', () => {
  it('slides the stock out within its overlap with the receiver', () => {
    const m = new SmgMotion();
    m.equip();
    for (let t = 0; t < 1; t += 1 / 60) m.update(1 / 60);
    expect(m.stock).toBeLessThan(0);
    expect(m.stock).toBeGreaterThan(-0.045);
    expect(m.magazine).toBe(0);
  });

  it('takes the magazine out and seats it exactly back at rest', () => {
    const m = new SmgMotion();
    m.equip();
    m.reload(2.2);
    let lowest = 0;
    for (let t = 0; t < 2.2; t += 1 / 60) { m.update(1 / 60); lowest = Math.min(lowest, m.magazine); }
    expect(lowest).toBeLessThan(-0.16);
    m.update(1 / 60);
    expect(m.magazine).toBe(0);
  });

  it('seats the magazine again when drawn mid-reload', () => {
    const m = new SmgMotion();
    m.reload(2.2);
    m.update(0.9);
    expect(m.magazine).toBeLessThan(-0.1);
    m.equip();
    expect(m.magazine).toBe(0);
  });
});
