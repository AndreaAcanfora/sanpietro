import { describe, expect, it } from 'vitest';
import { pinScale } from '../src/nav-view';

describe('navigator destination pin', () => {
  it('is full size from afar and shrinks on arrival so it stops hiding the goal', () => {
    expect(pinScale(120)).toBe(1);
    expect(pinScale(16)).toBe(1);
    expect(pinScale(8)).toBeLessThan(0.5);
    expect(pinScale(0)).toBe(0.16);
  });
});
