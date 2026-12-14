import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

// the boat files and the GLTF parser stand in: each parse gives a new scene, as GLTFLoader does
const fetched: string[] = [];
vi.mock('../src/world', () => ({
  fetchBuffer: async (url: string) => { fetched.push(url); return new TextEncoder().encode(btoa('glb')).buffer; },
  worldUrl: (url: string) => url,
}));
vi.mock('../src/gltf', () => ({
  gltfLoader: () => ({
    parseAsync: async () => {
      const scene = new THREE.Group();
      scene.add(new THREE.Mesh(new THREE.BoxGeometry(8, 2, 3), new THREE.MeshStandardMaterial({ map: new THREE.Texture() })));
      return { scene };
    },
  }),
}));
const { ExternalBoat } = await import('../src/boat');

const meshes = (b: InstanceType<typeof ExternalBoat>) => {
  const out: THREE.Mesh[] = [];
  b.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.name !== 'passerella') out.push(o as THREE.Mesh); });
  return out.filter((m) => (m.material as THREE.MeshStandardMaterial).map);
};
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('boats of a kind share one model', () => {
  it('loads a model once for all its boats, which draw the same geometry and pictures', async () => {
    const a = new ExternalBoat('vela-1', { x: 0, z: 0, yaw: 0 }, 'boats/sailboat.glb.b64', 8.45, 2.8, 1.1, 1.85);
    const b = new ExternalBoat('vela-2', { x: 20, z: 0, yaw: 1 }, 'boats/sailboat.glb.b64', 8.45, 2.8, 1.1, 1.85);
    const c = new ExternalBoat('motoscafo-1', { x: 40, z: 0, yaw: 0 }, 'boats/speedboat.glb.b64', 6.44, 2.3, 0.8, 0.55);
    await settle(); await settle();
    expect(fetched.filter((u) => u.endsWith('sailboat.glb.b64'))).toHaveLength(1);
    expect(fetched.filter((u) => u.endsWith('speedboat.glb.b64'))).toHaveLength(1);
    const [ma, mb, mc] = [meshes(a), meshes(b), meshes(c)];
    expect(ma.length).toBeGreaterThan(0);
    expect(mb.map((m) => m.geometry)).toEqual(ma.map((m) => m.geometry));
    expect(mb.map((m) => m.material)).toEqual(ma.map((m) => m.material));
    expect(mc[0].geometry).not.toBe(ma[0].geometry);
    // each boat its own copy of the model in its own group: moved and turned with its boat
    expect(ma[0]).not.toBe(mb[0]);
    expect(ma[0].parent).not.toBe(mb[0].parent);
  });
});
