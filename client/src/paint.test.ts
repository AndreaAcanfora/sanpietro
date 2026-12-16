import { describe, expect, it } from 'vitest';
import { falloff, invalidStroke, PaintField, ROCK_MAX, type Stroke } from './paint';
import { applyOp, emptyEdits, invalid, inverse } from './edits';

const stroke = (id: string, mat: Stroke['mat'], pts: number[], r = 6, f = 0.9): Stroke =>
  ({ id: `paint:${id}`, mat, r, f, pts });

describe('terrain paint field', () => {
  it('falloff is soft: full at the centre, zero at and past the rim', () => {
    expect(falloff(0, 6)).toBe(1);
    expect(falloff(3, 6)).toBeGreaterThan(0.4);
    expect(falloff(3, 6)).toBeLessThan(0.7);
    expect(falloff(6, 6)).toBe(0);
    expect(falloff(9, 6)).toBe(0);
  });

  it('painting covers fully at the centre and blends at the edge', () => {
    const f = new PaintField();
    f.apply(stroke('a', 'sand', [100, 200]));
    f.apply(stroke('b', 'sand', [100, 200]));
    expect(f.weightsAt(100, 200)[0]).toBeGreaterThan(0.95);
    const edge = f.weightsAt(105.5, 200)[0];
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(0.5);
    expect(f.coverAt(130, 200)).toBe(0);
  });

  it('the newest material wins over the old one', () => {
    const f = new PaintField();
    f.apply(stroke('a', 'grass', [0, 0]));
    f.apply(stroke('b', 'earth', [0, 0]));
    f.apply(stroke('c', 'earth', [0, 0]));
    const w = f.weightsAt(0, 0);
    expect(w[2]).toBeGreaterThan(0.9);
    expect(w[1]).toBeLessThan(0.15);
  });

  it('a dragged stroke leaves no gaps along its path', () => {
    const f = new PaintField();
    f.apply(stroke('a', 'sand', [0, 0, 60, 0], 4));
    for (let x = 0; x <= 60; x += 3) expect(f.weightsAt(x, 0)[0]).toBeGreaterThan(0.5);
  });

  it('rock rises with every pass and stops at the cap', () => {
    const f = new PaintField();
    f.apply(stroke('a', 'rock', [10, 10], 5, 1));
    const h1 = f.heightAt(10, 10);
    expect(h1).toBeGreaterThan(0.2);
    expect(h1).toBeLessThan(1);
    for (let i = 0; i < 30; i++) f.apply(stroke(`r${i}`, 'rock', [10, 10], 5, 1));
    expect(f.heightAt(10, 10)).toBeLessThanOrEqual(ROCK_MAX + 0.001);   // Float32 storage
    expect(f.heightAt(10, 10)).toBeGreaterThan(ROCK_MAX - 0.2);
    // the skirt is smooth: halfway to the rim it is lower, outside it is zero
    expect(f.heightAt(13.5, 10)).toBeLessThan(f.heightAt(10, 10));
    expect(f.heightAt(20, 10)).toBe(0);
  });

  it('the eraser restores the original ground, rock included', () => {
    const f = new PaintField();
    f.apply(stroke('a', 'rock', [0, 0], 6, 1));
    f.apply(stroke('b', 'rock', [0, 0], 6, 1));
    expect(f.heightAt(0, 0)).toBeGreaterThan(0.5);
    for (let i = 0; i < 4; i++) f.apply(stroke(`e${i}`, 'erase', [0, 0], 6, 1));
    expect(f.coverAt(0, 0)).toBeLessThan(0.05);
    expect(f.heightAt(0, 0)).toBeLessThan(0.05);
  });

  it('removing a stroke re-folds the rest in order (undo)', () => {
    const f = new PaintField();
    f.setStrokes([stroke('a', 'sand', [0, 0]), stroke('b', 'grass', [0, 0])]);
    expect(f.weightsAt(0, 0)[1]).toBeGreaterThan(f.weightsAt(0, 0)[0]);
    expect(f.removeStroke('paint:b')).toBe(true);
    expect(f.weightsAt(0, 0)[0]).toBeGreaterThan(0.8);
    expect(f.removeStroke('paint:nope')).toBe(false);
  });

  it('two editors painting the same ground merge without corruption', () => {
    const a = new PaintField(), b = new PaintField();
    const s1 = stroke('one', 'sand', [0, 0, 20, 0]);
    const s2 = stroke('two', 'grass', [10, -5, 10, 15]);
    a.setStrokes([s1, s2]);
    b.setStrokes([s1, s2]);           // same server order on both clients
    expect([...a.weightsAt(10, 0)]).toEqual([...b.weightsAt(10, 0)]);
    expect(a.coverAt(10, 0)).toBeGreaterThan(0.5);
  });

  it('strokes survive a JSON round trip unchanged (server storage)', () => {
    const s = stroke('a', 'stones', [1.234, -5.678, 30, 40], 7.5, 0.6);
    s.size = 0.8; s.dens = 0.3;
    const back = JSON.parse(JSON.stringify(s)) as Stroke;
    const f1 = new PaintField(), f2 = new PaintField();
    f1.apply(s); f2.apply(back);
    expect(f2.weightsAt(15, 17)).toEqual(f1.weightsAt(15, 17));
  });

  it('refuses malformed strokes', () => {
    expect(invalidStroke(stroke('a', 'sand', [0, 0]))).toBeNull();
    expect(invalidStroke({ ...stroke('a', 'sand', [0, 0]), mat: 'lava' })).not.toBeNull();
    expect(invalidStroke({ ...stroke('a', 'sand', [0, 0]), r: 500 })).not.toBeNull();
    expect(invalidStroke({ ...stroke('a', 'sand', [0, 0]), pts: [0] })).not.toBeNull();
    expect(invalidStroke({ ...stroke('a', 'sand', [0, 0]), pts: [0, NaN] })).not.toBeNull();
    expect(invalidStroke(null)).not.toBeNull();
  });
});

describe('paint operations in the shared edits', () => {
  it('apply, undo and redo a stroke through ops', () => {
    const e = emptyEdits();
    const op = { k: 'paint', s: stroke('a', 'sand', [0, 0]) } as const;
    const undo = inverse(structuredClone(e), op);
    applyOp(e, op);
    expect(e.paint).toHaveLength(1);
    applyOp(e, op);                       // a duplicate delivery is a no-op
    expect(e.paint).toHaveLength(1);
    const redo = inverse(structuredClone(e), undo[0]);   // captured before undoing, as the editor does
    for (const u of undo) applyOp(e, u);
    expect(e.paint).toHaveLength(0);
    for (const r of redo) applyOp(e, r);
    expect(e.paint).toHaveLength(1);
    expect(invalid(op)).toBeNull();
    expect(invalid({ k: 'paint', s: { id: 'x' } })).not.toBeNull();
    expect(invalid({ k: 'unpaint', id: 'paint:a' })).toBeNull();
  });
});
