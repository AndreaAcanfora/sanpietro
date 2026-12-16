import * as THREE from 'three';
import { gltfLoader, useRenderer } from './gltf';
import { BASE } from './world';
import type { GameRenderer } from './backend';

/** ?asset=<name>[&yaw=deg&dist=m&h=m&night]: one library asset on a neutral ground, for checking models against photos. */
export async function previewAsset(canvas: HTMLCanvasElement, name: string, params: URLSearchParams, gpuRenderer?: GameRenderer) {
  const renderer: GameRenderer = gpuRenderer ?? new THREE.WebGLRenderer({ canvas, antialias: true });
  useRenderer(renderer);   // the published assets have KTX2 textures (gltf.ts)
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fb8cf);
  scene.add(new THREE.HemisphereLight(0xdfe9f5, 0x8a8070, 1.6));
  const sun = new THREE.DirectionalLight(0xfff2dd, 2.6);
  sun.position.set(6, 10, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8 });
  scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0xb9b2a6, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const gltf = await gltfLoader().loadAsync(`${BASE}library/${name}.glb`);
  const night = params.has('night');
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = m.receiveShadow = true;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (night && mat.name === 'lamp_light') { mat.emissive.set(0xffc27a); mat.emissiveIntensity = 3; }
  });
  scene.add(gltf.scene);
  const box = new THREE.Box3().setFromObject(gltf.scene);
  const size = box.getSize(new THREE.Vector3());
  const h = Number(params.get('h') ?? size.y * 0.55);
  const dist = Number(params.get('dist') ?? Math.max(size.y, size.x) * 1.35 + 1);
  const yaw = THREE.MathUtils.degToRad(Number(params.get('yaw') ?? 20));
  const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.05, 200);
  camera.position.set(Math.sin(yaw) * dist, h, Math.cos(yaw) * dist);
  camera.lookAt(0, Number(params.get('ty') ?? size.y * 0.5), 0);
  if (night) { scene.background = new THREE.Color(0x0b1020); sun.intensity = 0.2; }
  const loop = () => { renderer.render(scene, camera); requestAnimationFrame(loop); };
  loop();
  document.getElementById('start')?.setAttribute('hidden', '');
}
