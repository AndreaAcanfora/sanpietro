import { describe, expect, it } from 'vitest';
import { applyOp, emptyEdits, invalid, inverse, medianNoseAdded, type Added, type Op } from './edits';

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

describe('duplicating an object keeps its exact appearance', () => {
  it('carries the source key through apply, undo and validation', () => {
    const e = emptyEdits();
    const op: Op = { k: 'add', a: { id: 'new:abc123', asset: 'chair_resin_black', src: 'm:bar_sud:sedia_grigia_0', x: 1, y: 2, z: 3, yaw: 0 } };
    expect(invalid(op)).toBeNull();
    const inv = inverse(e, op);
    applyOp(e, op);
    expect(e.added[0].src).toBe('m:bar_sud:sedia_grigia_0');   // clone of the white/grey chair, not the black library one
    for (const o of inv) applyOp(e, o);
    expect(e.added).toEqual([]);
    expect(invalid({ k: 'add', a: { id: 'new:x', asset: 'cafe_table', src: 'bad key!', x: 0, y: 0, z: 0, yaw: 0 } })).toBe('bad add');
  });

  it('moves the old median-nose sign to the new nose and drops the old striped arc', () => {
    const sign = (id: string): Added => ({ id, asset: 'sign_keep_right', x: 3435.909, y: 1.021, z: -670.179, yaw: 33.8999 });
    const added: Added[] = [sign('new:a'), sign('new:b'), sign('new:c'),
      { id: 'new:d', asset: 'kerb_nose_striped', x: 3436.466, y: 1.022, z: -671.4, yaw: 8.9091 },
      { id: 'new:e', asset: 'sign_keep_right', x: 3400, y: 1, z: -600, yaw: 0 },
      { id: 'new:f', asset: 'kerb_nose_striped', x: 3439.05, y: 1, z: -677.3, yaw: 2.726 }];
    const out = medianNoseAdded(added);
    expect(out.map((a) => a.id)).toEqual(['new:a', 'new:e', 'new:f']);
    expect(out[0]).toMatchObject({ x: 3438.56, y: 1.03, z: -676.2, yaw: 33.8999 });
  });

  it('a removed generated bush is a plain removed key, restorable by undo', () => {
    const e = emptyEdits();
    const op: Op = { k: 'remove', key: 'tree:3_0:480' };
    expect(invalid(op)).toBeNull();
    const inv = inverse(e, op);
    applyOp(e, op);
    expect(e.removed).toEqual(['tree:3_0:480']);
    for (const o of inv) applyOp(e, o);
    expect(e.removed).toEqual([]);
  });
});
