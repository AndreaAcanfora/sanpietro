import * as THREE from 'three';

/**
 * A look at every material just before it is drawn in the scene (its first draw included: Mesh.onBeforeRender
 * runs before three picks the material's program), for what has to adjust materials made anywhere in the game:
 * the cascaded shadows (cascades.ts) and the sky's reflections (skyenv.ts). Each watcher keeps track of what it
 * has seen; the ones already in the scene are shown to it at once.
 */
type Watch = (m: THREE.Material) => void;
const watches = new Set<Watch>();
let watched: THREE.Scene | undefined;
const plain = THREE.Object3D.prototype.onBeforeRender;

/** show a material to the watchers before it is drawn, as its first draw would (warmup.ts compiles ahead of it) */
export function see(m: THREE.Material) {
  for (const w of watches) w(m);
}

export function onDraw(scene: THREE.Scene, fn: Watch): () => void {
  watched = scene;
  watches.add(fn);
  scene.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) (Array.isArray(m) ? m : [m]).forEach(fn); });
  THREE.Mesh.prototype.onBeforeRender = function (_r, sc, _c, _g, material) { if (sc === watched) for (const w of watches) w(material); };
  return () => { watches.delete(fn); if (!watches.size) THREE.Mesh.prototype.onBeforeRender = plain; };
}
