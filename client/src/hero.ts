import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BASE } from './world';

export interface HeroTree { x: number; z: number; y: number; r: number; h: number }
export interface Hero { id: string; name: string; x: number; z: number; exclude: number; glb: string; trees: HeroTree[] }
export interface Exclusion { x: number; z: number; r: number }

/** Deterministic random numbers. */
function rng(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

let leafTexture: THREE.Texture | undefined;
/** A card of overlapping evergreen leaves, drawn once on a canvas. */
function leaves(): THREE.Texture {
  if (leafTexture) return leafTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const r = rng(7);
  for (let i = 0; i < 70; i++) {
    const x = 20 + r() * 216, y = 20 + r() * 216, a = r() * Math.PI * 2, l = 20 + r() * 16;
    const k = 0.55 + r() * 0.45;
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.fillStyle = `rgb(${Math.round(70 * k)},${Math.round(110 * k)},${Math.round(48 * k)})`;
    g.beginPath();
    g.ellipse(0, 0, l, l * 0.42, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = `rgba(30,50,20,0.5)`;
    g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-l, 0); g.lineTo(l, 0); g.stroke();
    g.restore();
  }
  leafTexture = new THREE.CanvasTexture(c);
  leafTexture.colorSpace = THREE.SRGBColorSpace;
  leafTexture.anisotropy = 4;
  return leafTexture;
}

/**
 * A large evergreen tree (ficus-like): fluted trunk with a flared base, five main limbs,
 * secondary branches and a dense crown of leaf cards. Sizes from the measured crown radius
 * and height.
 */
export function detailedTree(t: HeroTree, seed: number): THREE.Group {
  const r = rng(seed);
  const group = new THREE.Group();
  const k = t.h / 11;
  const trunkTop = 2.6 * k;
  // trunk
  const trunk = new THREE.CylinderGeometry(0.42 * k, 0.6 * k, trunkTop, 28, 12);
  trunk.translate(0, trunkTop / 2, 0);
  const p = trunk.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const flare = 1 + 0.55 * Math.exp(-y / (0.35 * k));                // root flare
    const flute = 1 + 0.13 * Math.sin(7 * a + 1.3) * (1 - y / trunkTop); // buttress ridges
    p.setXYZ(i, x * flare * flute, y, z * flare * flute);
  }
  const wood: THREE.BufferGeometry[] = [trunk];
  // limbs and branches
  const crownBase = trunkTop + 0.8 * k;
  const crownH = t.h - crownBase;
  const tips: THREE.Vector3[] = [];
  const limbs = 5;
  for (let i = 0; i < limbs; i++) {
    const a = (i / limbs) * Math.PI * 2 + r() * 0.8;
    const reach = t.r * (0.45 + r() * 0.15);
    const end = new THREE.Vector3(Math.cos(a) * reach, crownBase + crownH * (0.35 + r() * 0.2), Math.sin(a) * reach);
    const mid = new THREE.Vector3(Math.cos(a) * reach * 0.35, trunkTop + 1.0 * k, Math.sin(a) * reach * 0.35);
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, trunkTop - 0.4 * k, 0), mid, end]);
    wood.push(new THREE.TubeGeometry(curve, 10, 0.24 * k, 8, false));
    for (let j = 0; j < 3; j++) {
      const b = a + (r() - 0.5) * 1.6;
      const len = t.r * (0.35 + r() * 0.3);
      const tip = end.clone().add(new THREE.Vector3(Math.cos(b) * len, crownH * (0.15 + r() * 0.3), Math.sin(b) * len));
      tips.push(tip);
      const c2 = new THREE.CatmullRomCurve3([end, end.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, 0.4, 0)), tip]);
      wood.push(new THREE.TubeGeometry(c2, 6, 0.09 * k, 5, false));
    }
  }
  const woodGeo = mergeGeometries(wood.map((g) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; }));
  woodGeo.computeVertexNormals();
  const bark = new THREE.MeshStandardMaterial({ color: 0x7b766a, roughness: 0.95 });
  bark.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vBP;
float bh(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float ang = atan(vBP.z, vBP.x);
float streak = sin(ang * 40.0 + vBP.y * 2.0) * 0.5 + 0.5;
diffuseColor.rgb *= 0.78 + 0.22 * streak + 0.1 * bh(floor(vBP * 6.0));`);
  };
  const woodMesh = new THREE.Mesh(woodGeo, bark);
  woodMesh.castShadow = woodMesh.receiveShadow = true;
  group.add(woodMesh);

  // crown: leaf cards in an ellipsoid shell, clustered around branch tips
  const centre = new THREE.Vector3(0, crownBase + crownH * 0.55, 0);
  const cards = 2200;
  const pos = new Float32Array(cards * 12), nrm = new Float32Array(cards * 12), uv = new Float32Array(cards * 8), col = new Float32Array(cards * 12);
  const idx: number[] = [];
  const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), o = new THREE.Vector3(), nn = new THREE.Vector3();
  const size = 1.1 * Math.max(k, 0.8);
  for (let i = 0; i < cards; i++) {
    if (i % 3 === 0 && tips.length) {
      const tip = tips[Math.floor(r() * tips.length)];
      o.set((r() - 0.5) * 2.4, (r() - 0.4) * 1.6, (r() - 0.5) * 2.4).add(tip);
    } else {
      const th = r() * Math.PI * 2, ph = Math.acos(1 - 2 * Math.pow(r(), 0.8)), rad = Math.pow(r(), 0.3);
      o.set(Math.sin(ph) * Math.cos(th) * t.r * rad, Math.cos(ph) * crownH * 0.55 * rad, Math.sin(ph) * Math.sin(th) * t.r * rad).add(centre);
    }
    nn.copy(o).sub(centre).normalize();
    e.set(r() * Math.PI, r() * Math.PI * 2, r() * Math.PI);
    q.setFromEuler(e);
    const shade = 0.55 + 0.45 * Math.min(1, o.distanceTo(centre) / t.r) * (0.85 + 0.3 * r());
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    corners.forEach(([cx, cy], j) => {
      v.set(cx * size * 0.5, cy * size * 0.5, 0).applyQuaternion(q).add(o);
      pos.set([v.x, v.y, v.z], (i * 4 + j) * 3);
      nrm.set([nn.x, nn.y + 0.3, nn.z], (i * 4 + j) * 3);
      uv.set([(cx + 1) / 2, (cy + 1) / 2], (i * 4 + j) * 2);
      col.set([shade * (0.95 + 0.1 * r()), shade, shade * (0.9 + 0.1 * r())], (i * 4 + j) * 3);
    });
    const b = i * 4;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const leafGeo = new THREE.BufferGeometry();
  leafGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  leafGeo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  leafGeo.normalizeNormals();
  leafGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  leafGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  leafGeo.setIndex(idx);
  const leafMat = new THREE.MeshStandardMaterial({ map: leaves(), alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true, roughness: 0.75 });
  const leafMesh = new THREE.Mesh(leafGeo, leafMat);
  leafMesh.castShadow = leafMesh.receiveShadow = true;
  group.add(leafMesh);
  group.position.set(t.x, t.y - 0.05, t.z);
  return group;
}

/** Cast-iron street lamp with two arms and lantern heads; heads glow with `night`. */
function ornateLamp(night: { value: number }): THREE.Group {
  const g = new THREE.Group();
  const iron = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.5, metalness: 0.6 });
  const base = new THREE.CylinderGeometry(0.16, 0.24, 1.0, 10); base.translate(0, 0.5, 0);
  const pole = new THREE.CylinderGeometry(0.07, 0.1, 3.4, 10); pole.translate(0, 2.6, 0);
  const ring = new THREE.TorusGeometry(0.1, 0.03, 6, 12); ring.rotateX(Math.PI / 2); ring.translate(0, 1.05, 0);
  const parts: THREE.BufferGeometry[] = [base, pole, ring];
  for (const s of [-1, 1]) {
    const arm = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 3.9, 0), new THREE.Vector3(s * 0.45, 4.5, 0),
      new THREE.Vector3(s * 0.75, 4.2, 0)), 10, 0.035, 6, false);
    parts.push(arm);
  }
  const metal = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p.index ? p.toNonIndexed() : p; }));
  metal.computeVertexNormals();
  g.add(new THREE.Mesh(metal, iron));
  const glass = new THREE.MeshStandardMaterial({ color: 0xd8d2c0, emissive: 0xffc27a, emissiveIntensity: 0, roughness: 0.2, transparent: true, opacity: 0.9 });
  glass.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = night;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vec3(1.0, 0.68, 0.36) * 1.6 * uNight;');
  };
  for (const s of [-1, 1]) {
    const lantern = new THREE.CylinderGeometry(0.2, 0.12, 0.45, 6);
    lantern.translate(s * 0.75, 3.95, 0);
    g.add(new THREE.Mesh(lantern, glass));
    const cap = new THREE.ConeGeometry(0.26, 0.2, 6);
    cap.translate(s * 0.75, 4.28, 0);
    g.add(new THREE.Mesh(cap, iron));
  }
  g.traverse((o) => { o.castShadow = true; });
  return g;
}

export async function loadHeroes(wallMat: THREE.Material, night: { value: number }, heightAt: (x: number, z: number) => number):
  Promise<{ group: THREE.Group; heroes: Hero[]; exclusions: Exclusion[] }> {
  const group = new THREE.Group();
  let heroes: Hero[] = [];
  try { heroes = await (await fetch(`${BASE}hero.json`)).json(); } catch { return { group, heroes, exclusions: [] }; }
  const loader = new GLTFLoader();
  for (const h of heroes) {
    const g = await loader.loadAsync(BASE + h.glb);
    g.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.material = wallMat; m.castShadow = m.receiveShadow = true; } });
    g.scene.position.set(h.x, 0, h.z);
    group.add(g.scene);
    h.trees.forEach((t, i) => group.add(detailedTree(t, 1000 + i * 77)));
    // two ornate lamps at the ends of the crossing (positions are illustrative)
    for (const [dx, dz] of [[-9, -1.5], [9, -1.5]]) {
      const lamp = ornateLamp(night);
      const x = h.x + dx, z = h.z + dz;
      lamp.position.set(x, heightAt(x, z) - 0.05, z);
      lamp.rotation.y = dx !== 0 ? Math.PI / 2 : 0;
      group.add(lamp);
    }
  }
  return { group, heroes, exclusions: heroes.map((h) => ({ x: h.x, z: h.z, r: h.exclude })) };
}
