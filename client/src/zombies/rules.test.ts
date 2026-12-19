import { describe, expect, it } from 'vitest';
import { flyRefusedText } from './rules';

describe('free-fly refused text', () => {
  it('blames the zombies only during the horde, the mission during mission 2', () => {
    expect(flyRefusedText({ zombies: true, mission2: false, flamingo: false })).toMatch(/zombie/);
    const m2 = flyRefusedText({ zombies: false, mission2: true, flamingo: false });
    expect(m2).toMatch(/missione/);
    expect(m2).not.toMatch(/zombie/);
    expect(flyRefusedText({ zombies: false, mission2: false, flamingo: true })).toMatch(/fenicottero/);
  });
});
