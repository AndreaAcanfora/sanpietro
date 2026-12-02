import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BASE } from './world';

export interface PlacedModel { slug: string; name: string; x: number; z: number; y: number; yaw: number; scale: number; author: string; license: string }

/** Community models (assets/models, published by pipeline/build_models.py), with their own materials.
 * models.json is read at start (credits); each model is loaded when the player comes within LOAD m. */
export class Models {
  group = new THREE.Group();
  models: PlacedModel[] = [];
  static LOAD = 500;
  private loader = new GLTFLoader();
  private loaded = new Map<string, Promise<THREE.Object3D | undefined>>();

  async init() {
    try {
      const r = await fetch(`${BASE}models.json`);
      if (r.ok) this.models = await r.json();
    } catch { /* no models yet */ }
  }

  update(x: number, z: number): Promise<unknown> {
    const waits: Promise<unknown>[] = [];
    for (const m of this.models) {
      if (this.loaded.has(m.slug) || Math.hypot(m.x - x, m.z - z) > Models.LOAD) continue;
      const p = this.loader.loadAsync(`${BASE}models/${m.slug}.glb`).then((g) => {
        g.scene.position.set(m.x, m.y, m.z);
        g.scene.rotation.y = m.yaw;
        g.scene.scale.setScalar(m.scale);
        g.scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; } });
        this.group.add(g.scene);
        return g.scene;
      }).catch((e) => { console.warn('model', m.slug, e); return undefined; });
      this.loaded.set(m.slug, p);
      waits.push(p);
    }
    return Promise.all(waits);
  }
}
