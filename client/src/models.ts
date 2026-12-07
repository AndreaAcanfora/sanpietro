import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BASE } from './world';
import type { Segment } from './colliders';
import type { Raise } from './hero';

/** walker collision in the model's frame (metres, y above the model's origin): obstacles and walkable platforms */
export type CollideShape =
  | { box: [number, number, number, number]; top: number }
  | { poly: [number, number][]; top: number }
  | { floor: [number, number, number, number]; h: number };
export interface PlacedModel {
  slug: string; name: string; x: number; z: number; y: number; yaw: number; scale: number; author: string; license: string;
  collide?: CollideShape[];
  /** radius (m) around the origin where the trees found in the LiDAR are not drawn */
  clear_trees?: number;
  /** lamps of the model: where their light is, [x, y, z] in the model's frame (glass of material `lamp_light`) */
  lights?: [number, number, number][];
  /** radius (m) around the origin where the generic street lamps are not drawn (the model has the real ones) */
  clear_lamps?: number;
}

/** The model's lamp lights in world coordinates (same transform as the collide shapes). */
export function modelLights(m: PlacedModel): THREE.Vector3[] {
  const c = Math.cos(m.yaw), s = Math.sin(m.yaw), k = m.scale || 1;
  return (m.lights ?? []).map(([x, y, z]) => new THREE.Vector3(m.x + k * (x * c + z * s), m.y + k * y, m.z + k * (-x * s + z * c)));
}

/** Lamp glass (material `lamp_light`) glows with the lamps uniform, as the library lamps do. */
export function glowLampGlass(root: THREE.Object3D, lamps: { value: number }) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const mat of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[]) {
      if (mat.name !== 'lamp_light') continue;
      mat.emissive = new THREE.Color(0xffc27a);
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uNight = lamps;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vec3(1.0, 0.72, 0.42) * 2.4 * uNight;');
      };
      mat.needsUpdate = true;
    }
  });
}

/** The model's collide shapes in world coordinates: wall segments (the outline of every box and polygon) and
 * flat platforms for the terrain (highest first: raiseAt takes the first ring that contains the point). */
export function modelShapes(m: PlacedModel): { segments: Segment[]; raises: Raise[] } {
  const c = Math.cos(m.yaw), s = Math.sin(m.yaw), k = m.scale || 1;
  // same as three.js rotation.y = yaw, then scale, then position
  const w = ([x, z]: [number, number]): [number, number] => [m.x + k * (x * c + z * s), m.z + k * (-x * s + z * c)];
  const rect = ([x0, z0, x1, z1]: number[]): [number, number][] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const segments: Segment[] = [], floors: { ring: [number, number][]; h: number }[] = [];
  for (const sh of m.collide ?? []) {
    if ('floor' in sh) { floors.push({ ring: rect(sh.floor).map(w), h: k * sh.h }); continue; }
    const ring = ('box' in sh ? rect(sh.box) : sh.poly).map(w), top = m.y + k * sh.top;
    ring.forEach(([x0, z0], i) => { const [x1, z1] = ring[(i + 1) % ring.length]; segments.push({ x0, z0, x1, z1, top }); });
  }
  const raises = floors.sort((a, b) => b.h - a.h).map(({ ring, h }): Raise => {
    // a and b before the ring along x: every point inside is past b, so the platform is flat at m.y + h
    const x = Math.min(...ring.map((p) => p[0])) - 1, z = ring[0][1];
    return { ring, a: [x - 1, z], b: [x, z], h, floor: m.y };
  });
  return { segments, raises };
}

/** Community models (assets/models, published by pipeline/build_models.py), with their own materials.
 * models.json is read at start (credits); each model is loaded when the player comes within LOAD m. */
export class Models {
  group = new THREE.Group();
  models: PlacedModel[] = [];
  static LOAD = 500;
  private loader = new GLTFLoader();
  private loaded = new Map<string, Promise<THREE.Object3D | undefined>>();
  /** world positions of the lamps of the models that are loaded */
  lights: THREE.Vector3[] = [];

  constructor(private lamps: { value: number } = { value: 0 }) {}

  async init() {
    try {
      const r = await fetch(`${BASE}models.json`);
      if (r.ok) this.models = await r.json();
    } catch { /* no models yet */ }
  }

  /** places where the generated trees must give way to a model */
  get treeExclusions(): { x: number; z: number; r: number }[] {
    return this.models.filter((m) => m.clear_trees).map((m) => ({ x: m.x, z: m.z, r: m.clear_trees as number }));
  }

  /** places where the generic street lamps must give way to a model's own */
  get lampExclusions(): { x: number; z: number; r: number }[] {
    return this.models.filter((m) => m.clear_lamps).map((m) => ({ x: m.x, z: m.z, r: m.clear_lamps as number }));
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
        glowLampGlass(g.scene, this.lamps);
        this.lights.push(...modelLights(m));
        this.group.add(g.scene);
        return g.scene;
      }).catch((e) => { console.warn('model', m.slug, e); return undefined; });
      this.loaded.set(m.slug, p);
      waits.push(p);
    }
    return Promise.all(waits);
  }
}
