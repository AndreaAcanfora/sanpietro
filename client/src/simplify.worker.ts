// Simplifies one mesh for the distant copy of a community model (models.ts), off the main thread.
import { BufferAttribute, BufferGeometry } from 'three';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';

interface Job { id: number; position: Float32Array; normal?: Float32Array; uv?: Float32Array; index?: Uint32Array | Uint16Array; keep: number }

(self as unknown as { onmessage: (e: MessageEvent<Job>) => void }).onmessage = async (e: MessageEvent<Job>) => {
  const { id, position, normal, uv, index, keep } = e.data;
  try {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(position, 3));
    if (normal) g.setAttribute('normal', new BufferAttribute(normal, 3));
    if (uv) g.setAttribute('uv', new BufferAttribute(uv, 2));
    if (index) g.setIndex(new BufferAttribute(index, 1));
    const n = position.length / 3;
    const out = await new SimplifyModifier().modify(g, Math.floor(n * (1 - keep)));
    const arr = (name: string) => out.getAttribute(name)?.array as Float32Array | undefined;
    const idx = out.getIndex()?.array as Uint32Array | Uint16Array | undefined;
    const res = { id, position: arr('position'), normal: arr('normal'), uv: arr('uv'), index: idx };
    (self as unknown as Worker).postMessage(res);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
