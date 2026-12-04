import { describe, expect, it } from 'vitest';
import { snapPose } from './snap';

describe('snapPose', () => {
  const a = { x: 0, z: 0, yaw: 0 };              // from (0,0) to (2.4,0)
  it('puts the post on the end of the other one, lined up', () => {
    const p = snapPose('railing_segment', { x: 2.7, z: 0.3, yaw: 0.1 }, [a]);
    expect(p.x).toBeCloseTo(2.4); expect(p.z).toBeCloseTo(0); expect(p.yaw).toBe(0);
  });
  it('keeps a corner a corner', () => {
    const p = snapPose('railing_segment', { x: 2.5, z: 0.2, yaw: -Math.PI / 2 }, [a]);
    expect(p.x).toBeCloseTo(2.4); expect(p.z).toBeCloseTo(0); expect(p.yaw).toBeCloseTo(-Math.PI / 2);
  });
  it('joins its end to the start of the other one', () => {
    const p = snapPose('railing_segment', { x: -2.6, z: 0.1, yaw: 0 }, [a]);
    expect(p.x).toBeCloseTo(-2.4); expect(p.z).toBeCloseTo(0);
  });
  it('leaves far ones and other objects alone', () => {
    expect(snapPose('railing_segment', { x: 5, z: 5, yaw: 0 }, [a]).x).toBe(5);
    expect(snapPose('bench', { x: 2.5, z: 0, yaw: 0 }, [a]).x).toBe(2.5);
  });
});
