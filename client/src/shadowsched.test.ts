import { describe, expect, it } from 'vitest';
import { cascadeForFrame } from './shadowsched';

describe('cascadeForFrame', () => {
  it('draws one cascade a frame: the near one every second frame, the others every fourth', () => {
    const seen = Array.from({ length: 16 }, (_, f) => cascadeForFrame(f));
    expect(seen.slice(0, 8)).toEqual([0, 1, 0, 2, 0, 1, 0, 2]);
    expect(seen.filter((c) => c === 0)).toHaveLength(8);
    expect(seen.filter((c) => c === 1)).toHaveLength(4);
    expect(seen.filter((c) => c === 2)).toHaveLength(4);
  });
});
