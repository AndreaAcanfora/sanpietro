import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Trees } from '../src/details';
import { applyOp, emptyEdits, invalid, inverse } from '../src/edits';
import { Editor, cloneObject, hasRealMeshes } from '../src/editor';
import { buildCatalog } from '../src/editor-catalog';

// Andrea, 2026-12-14: a duplicated white chair came out black, and a floating
// generated bush could not be removed. The duplicate clones the source object's
// own meshes; the bush is hidden by key, and stays out of the inventory.
describe('duplicate clone', () => {
  it('keeps the exact materials and colours of a white chair and a textured object', () => {
    const chair = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.6 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 0.5), white);
    mesh.userData.edit = { key: 'm:bar_sud:sedia_grigia_0', asset: 'chair_resin_black' };
    chair.add(mesh);
    const copy = cloneObject(chair);
    const copied = copy.children[0] as THREE.Mesh;
    expect((copied.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xf2f2ee);   // white stays white
    expect(copied.geometry).toBe(mesh.geometry);
    expect(copied.userData.edit).toBeUndefined();

    const tex = new THREE.Texture();
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.1),
      new THREE.MeshStandardMaterial({ color: 0xc0392b, map: tex }));
    const signCopy = cloneObject(sign) as THREE.Mesh;
    const m = signCopy.material as THREE.MeshStandardMaterial;
    expect(m.color.getHex()).toBe(0xc0392b);
    expect(m.map).toBe(tex);                                                                  // texture carried too
  });

  it('an instanced proxy has no meshes of its own to clone', () => {
    const proxy = new THREE.Group();
    const bounds = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ visible: false }));
    bounds.visible = false;
    proxy.add(bounds);
    expect(hasRealMeshes(proxy)).toBe(false);
    expect(hasRealMeshes(cloneObject(proxy))).toBe(false);
  });
});

describe('generated trees and shrubs in the editor', () => {
  const trees = () => {
    const t = new Trees({ chunk: 1000, walls: [], trees: [] });
    const chunk = {
      key: '3_0', n: 3,
      x: new Float32Array([3460.5, 3465, 3400]), z: new Float32Array([-680.5, -690, -600]),
      y: new Float32Array([1.3, 1, 1]), h: new Float32Array([2.9, 6, 2]), r: new Float32Array([1.5, 2.5, 1]),
      col: new Uint8Array(9), cls: new Uint8Array([1, 1, 0]), rgb: new Float32Array(9), seed: new Float32Array(3),
    };
    (t as unknown as { chunks: Map<string, unknown> }).chunks.set('3_0', chunk);
    return t;
  };

  it('finds the floating bush near the player, by stable key', () => {
    const near = trees().nearby(3458, -678, 12);
    expect(near.map((t) => t.key)).toContain('tree:3_0:0');
    expect(near.find((t) => t.key === 'tree:3_0:0')).toMatchObject({ cls: 1, x: 3460.5, z: -680.5 });
  });

  it('a removed instance is gone from nearby and comes back when restored', () => {
    const t = trees();
    t.setHidden(['tree:3_0:0']);
    expect(t.nearby(3458, -678, 12).map((x) => x.key)).not.toContain('tree:3_0:0');
    t.setHidden([]);
    expect(t.nearby(3458, -678, 12).map((x) => x.key)).toContain('tree:3_0:0');
    t.setHidden(['not-a-tree', 'tree:bad']);   // junk keys are ignored, not fatal
  });

  it('a moved instance is found, drawn and solid at its new pose (#310)', () => {
    const t = trees();
    const colliders = { set: (_k: string, shapes: unknown[]) => { (t as unknown as { shapes: unknown[] }).shapes = shapes; }, remove: () => {} };
    (t as unknown as { colliders: unknown }).colliders = colliders;
    t.setMoved(new Map([['tree:3_0:1', { x: 3500, y: 2, z: -700, yaw: 0.5 }]]));
    expect(t.nearby(3500, -700, 5).map((x) => x.key)).toContain('tree:3_0:1');
    expect(t.nearby(3465, -690, 3).map((x) => x.key)).not.toContain('tree:3_0:1');
    const shapes = (t as unknown as { shapes: { x: number; z: number }[] }).shapes;
    expect(shapes.some((sh) => sh.x === 3500 && sh.z === -700)).toBe(true);   // trunk collider followed
    t.setMoved(new Map());
    expect(t.nearby(3465, -690, 3).map((x) => x.key)).toContain('tree:3_0:1');
  });

  it('the generated bush is not in the placeable inventory', () => {
    const catalog = buildCatalog([{ name: 'cafe_chair' }, { name: 'pot_topiary' }]);
    expect(catalog.map((e) => e.name)).not.toContain('cespuglio');
    expect(catalog.map((e) => e.name)).not.toContain('albero');
  });
});

// #310 audit: every category's key must round-trip through the shared edits
// (remove -> undo restore, move -> undo unmove) and pass server validation,
// so deletion persists and syncs in multiplayer for all of them.
describe('editor categories round-trip (#310)', () => {
  const keys = [
    'm:bar_napoleone_palazzo:sedia_0_0_0',      // Napoleone chair (model edit__)
    'm:bar_napoleone_palazzo:catena_3',         // Napoleone chain span
    'piazza_carlo_emanuele:chain12',            // hero chain between bollards
    'piazza_carlo_emanuele:p42',                // hero library prop (instanced)
    'piazza_repubblica:tree3',                  // hero detailed tree
    'piazza_repubblica:ring3',                  // ring bench
    'lungomare:bed1',                           // flower bed
    'lamp:3430.0,-700.0',                       // island lamp instance
    'tree:3_0:480',                             // generated tree/shrub instance
    'm:fontana_piazza:sedia_0_0_0',             // fountain cafe chair
    'm:via_porcile_arredi:sedia_blu',           // Porcile blue chair
  ];
  it('remove/move + undo for every category, all server-valid', () => {
    for (const key of keys) {
      const e = emptyEdits();
      for (const op of [{ k: 'remove', key } as const, { k: 'move', key, p: { x: 1, y: 2, z: 3, yaw: 0 } } as const]) {
        expect(invalid(op), key).toBeNull();
        const inv = inverse(structuredClone(e), op);
        applyOp(e, op);
        for (const o of inv) { expect(invalid(o), key).toBeNull(); applyOp(e, o); }
      }
      expect(e, key).toEqual(emptyEdits());
    }
  });
});

// The whole editor cycle in Node (#310): a Napoleone chair and a chain are
// picked, deleted (collider gone, NPC seat vetoed), undone and redone; a
// structural wall explains itself instead of silently doing nothing.
describe('editor cycle: chair, chain, fixed wall (#310)', () => {
  const make = () => {
    const el = (): Record<string, unknown> => ({ style: {}, hidden: false, innerHTML: '', textContent: '',
      appendChild() {}, addEventListener() {}, querySelector: () => el(), querySelectorAll: () => [] });
    Object.assign(globalThis, {
      document: { createElement: el, body: { appendChild() {} }, exitPointerLock() {} },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      addEventListener: () => {},
      fetch: () => Promise.reject(new Error('offline test')),
    });
    const scene = new THREE.Scene();
    const ground = { heightAt: () => 1 } as never;
    const ed = new Editor(scene, ground, { value: 0 });
    const shapes = new Map<string, unknown[]>();
    ed.setColliders({ set: (k: string, v: unknown[]) => shapes.set(k, v), remove: (k: string) => shapes.delete(k) } as never);
    const root = new THREE.Group();
    const chair = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 0.5), new THREE.MeshStandardMaterial());
    chair.position.set(3425.2, 1, -699.02);
    chair.userData.edit = { key: 'm:bar_napoleone_palazzo:sedia_0_0_0', asset: 'sedia_napoleone' };
    const chain = new THREE.Group();
    chain.add(new THREE.Mesh(new THREE.BoxGeometry(3, 0.05, 0.05), new THREE.MeshStandardMaterial()));
    chain.position.set(3430, 1, -695); chain.userData.chainLen = 3;
    chain.userData.edit = { key: 'piazza:chain0', asset: 'catena' };
    const wall = new THREE.Mesh(new THREE.BoxGeometry(8, 1, 0.4), new THREE.MeshStandardMaterial());
    wall.position.set(3425, 1, -690);
    wall.userData.fixed = { key: 'piazza:wall0', asset: 'muro_contenimento', reason: 'muro strutturale, non si modifica' };
    root.add(chair, chain, wall);
    scene.add(root);
    ed.register(root);
    return { ed, chair, chain, shapes };
  };

  it('chair: picked, deleted with its collider, seat vetoed, undo/redo', () => {
    const { ed, chair, shapes } = make();
    ed.anchor = () => ({ x: 3425.2, y: 1, z: -697.55, heading: 0 });
    ed.toggle(true); ed.update();
    expect((ed as unknown as { target?: { asset: string } }).target?.asset).toBe('sedia_napoleone');
    expect(ed.objectIntactAt(3425.2, -699.02)).toBe(true);
    expect(shapes.has('o:m:bar_napoleone_palazzo:sedia_0_0_0')).toBe(true);
    ed.remove();
    expect(chair.visible).toBe(false);
    expect(shapes.has('o:m:bar_napoleone_palazzo:sedia_0_0_0')).toBe(false);
    expect(ed.objectIntactAt(3425.2, -699.02)).toBe(false);   // NPCs must not sit in the void
    ed.undoLast();
    expect(chair.visible).toBe(true);
    expect(ed.objectIntactAt(3425.2, -699.02)).toBe(true);
    ed.redoLast();
    expect(chair.visible).toBe(false);
    ed.undoLast();
    expect(chair.visible).toBe(true);
  });

  it('chain: thin object is pickable and deletable; wall explains itself', () => {
    const { ed, chain } = make();
    ed.anchor = () => ({ x: 3430, y: 1, z: -693.6, heading: 0 });
    ed.toggle(true); ed.update();
    expect((ed as unknown as { target?: { asset: string } }).target?.asset).toBe('catena');
    ed.remove();
    expect(chain.visible).toBe(false);
    ed.undoLast();
    expect(chain.visible).toBe(true);
    // stand in front of the structural wall: it is the target, X explains why
    ed.anchor = () => ({ x: 3425, y: 1, z: -688.6, heading: 0 });
    ed.update();
    const t = (ed as unknown as { target?: { asset: string; fixed?: string } }).target;
    expect(t?.asset).toBe('muro_contenimento');
    ed.remove();
    expect((ed as unknown as { status: string }).status).toContain('muro strutturale');
    expect((ed as unknown as { edits: { removed: string[] } }).edits.removed).toEqual([]);
  });
});
