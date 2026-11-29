import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BASE } from './world';

export interface PlacedModel { slug: string; name: string; x: number; z: number; y: number; yaw: number; scale: number; author: string; license: string }

/** Community models (assets/models, published by pipeline/build_models.py), with their own materials. */
export async function loadModels(): Promise<{ group: THREE.Group; models: PlacedModel[] }> {
  const group = new THREE.Group();
  let models: PlacedModel[] = [];
  try {
    const r = await fetch(`${BASE}models.json`);
    if (r.ok) models = await r.json();
  } catch { /* no models yet */ }
  const loader = new GLTFLoader();
  await Promise.all(models.map(async (m) => {
    try {
      const g = await loader.loadAsync(`${BASE}models/${m.slug}.glb`);
      g.scene.position.set(m.x, m.y, m.z);
      g.scene.rotation.y = m.yaw;
      g.scene.scale.setScalar(m.scale);
      g.scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { mesh.castShadow = true; mesh.receiveShadow = true; } });
      group.add(g.scene);
    } catch (e) {
      console.warn('model', m.slug, e);
    }
  }));
  return { group, models };
}
