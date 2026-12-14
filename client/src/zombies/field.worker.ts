// The horde's way to the player (sim.ts flowField), worked out off the main thread: a field over the zone's grid
// takes several milliseconds (more on a phone), a hitch a few times a second if done between two frames.
import { flowField, type Grid } from './sim';

let grid: Grid | null = null;
(self as unknown as { onmessage: (e: MessageEvent) => void }).onmessage = (e: MessageEvent) => {
  const m = e.data as { grid?: { x0: number; z0: number; w: number; h: number; blocked: Uint8Array }; x?: number; z?: number; dist?: Int32Array };
  if (m.grid) { grid = { ...m.grid, dist: new Int32Array(m.grid.w * m.grid.h) }; return; }
  if (!grid || m.x === undefined || m.z === undefined) return;
  if (m.dist) grid.dist = m.dist;                      // the buffer handed back, to fill again
  flowField(grid, m.x, m.z);
  const out = grid.dist;
  (self as unknown as Worker).postMessage({ dist: out, x: m.x, z: m.z }, [out.buffer]);
  grid.dist = new Int32Array(0);
};
