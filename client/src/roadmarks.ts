import * as THREE from 'three';
import { BASE, worldUrl } from './world';

/**
 * What pipeline/build_roadways.py adds to the island's roads, by terrain tile: the provincial roads' painted lines
 * (white edge lines and a dashed centre line, 2.5 cm over the levelled ground) and the town's kerbs (granite, 12 cm,
 * where the asphalt meets a pavement). A small mesh of each per tile that has them, loaded and dropped with the tile
 * (terrain.ts) and drawn only while the tile is at its finer levels of detail (the coarser ground lies under them).
 * One material each, no texture: at most two draw calls a tile.
 */
const KINDS = ['marks', 'kerbs'] as const;
type Kind = typeof KINDS[number];

export class RoadMarks {
  private tiles: Record<Kind, Set<string>> = { marks: new Set(), kerbs: new Set() };
  readonly materials: Record<Kind, THREE.Material> = {
    marks: new THREE.MeshStandardMaterial({
      color: 0xe9e8e2, roughness: 0.75, metalness: 0,
      // over the ground they lie on, whatever the depth buffer's precision at a distance
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }),
    kerbs: new THREE.MeshStandardMaterial({ color: 0x9c9890, roughness: 0.9, metalness: 0 }),
  };

  async init(): Promise<void> {
    await Promise.all(KINDS.map(async (k) => {
      try {
        const r = await fetch(worldUrl(`${BASE}${k}.json`), { cache: 'no-cache' });
        if (r.ok) this.tiles[k] = new Set(((await r.json()) as { tiles: string[] }).tiles);
      } catch { /* none: fine */ }
    }));
  }

  has(key: string): boolean { return KINDS.some((k) => this.tiles[k].has(key)); }

  /** a tile's lines and kerbs (absolute local coordinates); none when it has none or they cannot be read */
  async load(key: string): Promise<THREE.Mesh[]> {
    const out = await Promise.all(KINDS.filter((k) => this.tiles[k].has(key)).map(async (k) => {
      try {
        const r = await fetch(worldUrl(`${BASE}${k}/${key}.bin`));
        return r.ok ? trianglesMesh(new Float32Array(await r.arrayBuffer()), this.materials[k], k) : undefined;
      } catch { return undefined; }
    }));
    return out.filter((m): m is THREE.Mesh => !!m);
  }
}

/** triangles (x, y, z per vertex) as a mesh: the lines face up, the kerbs' faces get their own normals */
export function trianglesMesh(pos: Float32Array, material: THREE.Material, kind: Kind = 'marks'): THREE.Mesh | undefined {
  const n = Math.floor(pos.length / 9) * 3;
  if (!n) return undefined;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, n * 3), 3));
  if (kind === 'marks') {
    const up = new Float32Array(n * 3);
    for (let i = 1; i < up.length; i += 3) up[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(up, 3));
  } else g.computeVertexNormals();
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, material);
  m.name = `road-${kind}`;
  m.receiveShadow = true;
  m.castShadow = kind === 'kerbs';
  m.matrixAutoUpdate = false;
  return m;
}
