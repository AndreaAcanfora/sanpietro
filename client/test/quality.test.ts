import { describe, expect, it } from 'vitest';
import { detectTier, TierGuard, tierSpec } from '../src/quality';

describe('detectTier', () => {
  it('software rendering and tiny devices are low', () => {
    expect(detectTier({ gpu: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', coarse: false }).tier).toBe('low');
    expect(detectTier({ gpu: 'llvmpipe (LLVM 15.0.7, 256 bits)', coarse: false }).tier).toBe('low');
    expect(detectTier({ gpu: 'ANGLE (NVIDIA GeForce RTX 3060)', coarse: false, memory: 2 }).tier).toBe('low');
  });
  it('dedicated cards are high, integrated ones medium', () => {
    expect(detectTier({ gpu: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)', coarse: false }).tier).toBe('high');
    expect(detectTier({ gpu: 'ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)', coarse: false }).tier).toBe('high');
    expect(detectTier({ gpu: 'Apple M2', coarse: false }).tier).toBe('high');
    expect(detectTier({ gpu: 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', coarse: false }).tier).toBe('medium');
    expect(detectTier({ gpu: 'Apple M1', coarse: false }).tier).toBe('medium');
  });
  it('recent phones keep the usual look, the others save battery', () => {
    expect(detectTier({ gpu: 'Apple GPU', coarse: true, memory: 6 }).tier).toBe('medium');
    expect(detectTier({ gpu: 'Adreno (TM) 740', coarse: true, memory: 8 }).tier).toBe('medium');
    expect(detectTier({ gpu: 'Mali-G52 MC2', coarse: true, memory: 4 }).tier).toBe('low');
  });
});

describe('tierSpec', () => {
  it('medium is the game as it was, with the relief of pavements and walls', () => {
    expect(tierSpec('medium', false)).toEqual({ shadowMap: 1536, pixelCap: 1.75, post: false, ibl: false, cascades: false, relief: true, detail: 1 });
    expect(tierSpec('medium', true)).toEqual({ shadowMap: 1024, pixelCap: 1.5, post: false, ibl: false, cascades: false, relief: true, detail: 0.45 });
    expect(tierSpec('low', false).relief).toBe(false);
    expect(tierSpec('high', false)).toMatchObject({ post: true, ibl: true, cascades: true });
    expect(tierSpec('high', true).cascades).toBe(false);
  });
  it('draws fewer far props on phones, and fewest on the low tier', () => {
    expect(tierSpec('high', false).detail).toBe(1);
    expect(tierSpec('low', true).detail).toBeLessThan(tierSpec('medium', true).detail);
    expect(tierSpec('medium', true).detail).toBeLessThan(tierSpec('high', true).detail);
    expect(tierSpec('high', true).detail).toBeLessThan(1);
  });
});

describe('TierGuard', () => {
  it('drops the tier only after a while at the lowest render scale', () => {
    const g = new TierGuard(8);
    for (let i = 0; i < 7 * 60; i++) expect(g.frame(1 / 60, true)).toBe(false);
    expect(g.frame(1 / 60, false)).toBe(false);                   // recovered: starts again
    let dropped = false;
    for (let i = 0; i < 9 * 60 && !dropped; i++) dropped = g.frame(1 / 60, true);
    expect(dropped).toBe(true);
  });
});
