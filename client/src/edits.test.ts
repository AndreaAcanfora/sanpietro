import { describe, expect, it } from 'vitest';
import { applyOp, emptyEdits, invalid, inverse, type Op } from './edits';

describe('shared edits', () => {
  it('applies and undoes every operation', () => {
    const ops: Op[] = [
      { k: 'move', key: 'h:p1', p: { x: 1, y: 2, z: 3, yaw: 0.5 } },
      { k: 'remove', key: 'lamp:1.0,2.0' },
      { k: 'add', a: { id: 'new:a', asset: 'bin_cast_iron', x: 5, y: 1, z: 6, yaw: 0 } },
      { k: 'move', key: 'new:a', p: { x: 7, y: 1, z: 8, yaw: 1 } },
      { k: 'remove', key: 'new:a' },
    ];
    const e = emptyEdits();
    const undo: Op[][] = [];
    for (const op of ops) { undo.push(inverse(structuredClone(e), op)); applyOp(e, op); }
    expect(e.moved['h:p1']).toEqual({ x: 1, y: 2, z: 3, yaw: 0.5 });
    expect(e.removed).toEqual(['lamp:1.0,2.0']);
    expect(e.added).toEqual([]);
    for (const inv of undo.reverse()) for (const op of inv) applyOp(e, op);
    expect(e).toEqual(emptyEdits());
  });
  it('refuses malformed operations', () => {
    expect(invalid({ k: 'add', a: { id: 'x', asset: 'bin', x: 0, y: 0, z: 0, yaw: 0 } })).not.toBeNull();
    expect(invalid({ k: 'move', key: 'a', p: { x: NaN, y: 0, z: 0, yaw: 0 } })).not.toBeNull();
    expect(invalid({ k: 'drop' })).not.toBeNull();
    expect(invalid({ k: 'remove', key: 'piazza_repubblica:p7' })).toBeNull();
  });
});
