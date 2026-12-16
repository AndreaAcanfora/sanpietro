import { describe, expect, it } from 'vitest';
import { adapterGpuName, webgpuMode } from './webgpu';
import { detectTier } from './quality';

const p = (q: string) => new URLSearchParams(q);

describe('webgpuMode (#194 phase 1 fallback)', () => {
  it('uses WebGPU when the browser offers an adapter', () => {
    expect(webgpuMode(p('webgpu'), true, true)).toBe('webgpu');
  });
  it('is unavailable, never a silent WebGL swap, without navigator.gpu', () => {
    expect(webgpuMode(p('webgpu'), false, false)).toBe('unavailable');
  });
  it('is unavailable when no adapter answers', () => {
    expect(webgpuMode(p('webgpu'), true, false)).toBe('unavailable');
  });
  it('?webgpu=gl forces the WebGL 2 backend on purpose', () => {
    expect(webgpuMode(p('webgpu=gl'), false, false)).toBe('webgl2');
    expect(webgpuMode(p('webgpu=gl'), true, true)).toBe('webgl2');
  });
});

describe('adapterGpuName (#194 quality detection)', () => {
  it('joins what the browser unmasks, and a masked adapter is empty', () => {
    expect(adapterGpuName({ vendor: 'nvidia', architecture: 'ampere', device: '', description: '' })).toBe('nvidia ampere');
    expect(adapterGpuName({ vendor: '', architecture: '', device: '', description: '' })).toBe('');
    expect(adapterGpuName(undefined)).toBe('');
    expect(adapterGpuName(null)).toBe('');
  });
  it('feeds detectTier: discrete vendors high, masked/integrated medium, software low', () => {
    const tier = (info: Parameters<typeof adapterGpuName>[0]) => detectTier({ gpu: adapterGpuName(info), coarse: false }).tier;
    expect(tier({ vendor: 'nvidia', architecture: 'ampere' })).toBe('high');
    expect(tier({ vendor: 'intel', description: 'Intel Arc A770' })).toBe('high');
    expect(tier({ vendor: 'apple', architecture: 'metal-3' })).toBe('medium');
    expect(tier({ vendor: 'amd', architecture: 'rdna-3' })).toBe('medium');
    expect(tier({})).toBe('medium');
    expect(tier({ vendor: 'google', architecture: 'swiftshader' })).toBe('low');
  });
});
