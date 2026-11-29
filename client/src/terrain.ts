import * as THREE from 'three';
import { BASE, loadHeights, sampleGrid, type TileInfo, type World } from './world';

const SKIRT = 6;

/** Grid mesh from a height array (row 0 = north), with skirts against cracks between LODs. */
export function gridGeometry(h: Float32Array, n: number, rowsN: number, step: number, stride: number): THREE.BufferGeometry {
  const w = Math.floor((n - 1) / stride) + 1;
  const hh = Math.floor((rowsN - 1) / stride) + 1;
  const vcount = w * hh + 2 * (w + hh) * 1;
  const pos = new Float32Array(vcount * 3);
  const nrm = new Float32Array(vcount * 3);
  const uv = new Float32Array(vcount * 2);
  const at = (c: number, r: number) => h[Math.min(r, rowsN - 1) * n + Math.min(c, n - 1)];
  let v = 0;
  for (let r = 0; r < hh; r++) {
    for (let c = 0; c < w; c++) {
      const sc = c * stride, sr = r * stride;
      pos.set([sc * step, at(sc, sr), sr * step], v * 3);
      const dx = (at(Math.min(sc + 1, n - 1), sr) - at(Math.max(sc - 1, 0), sr)) / (2 * step);
      const dz = (at(sc, Math.min(sr + 1, rowsN - 1)) - at(sc, Math.max(sr - 1, 0))) / (2 * step);
      const l = Math.hypot(dx, 1, dz);
      nrm.set([-dx / l, 1 / l, -dz / l], v * 3);
      uv.set([sc / (n - 1), 1 - sr / (rowsN - 1)], v * 2);
      v++;
    }
  }
  const idx: number[] = [];
  for (let r = 0; r < hh - 1; r++) {
    for (let c = 0; c < w - 1; c++) {
      const a = r * w + c, b = a + 1, d = a + w, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  // skirts: copy each edge vertex SKIRT metres lower and stitch a vertical strip
  const edge = (cells: number[]) => {
    const start = v;
    for (const i of cells) {
      pos.set([pos[i * 3], pos[i * 3 + 1] - SKIRT, pos[i * 3 + 2]], v * 3);
      nrm.set([nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]], v * 3);
      uv.set([uv[i * 2], uv[i * 2 + 1]], v * 2);
      v++;
    }
    for (let k = 0; k < cells.length - 1; k++) {
      const a = cells[k], b = cells[k + 1], a2 = start + k, b2 = start + k + 1;
      idx.push(a, a2, b, b, a2, b2, a, b, a2, b, b2, a2); // both sides: no culling worries
    }
  };
  const north = [...Array(w).keys()];
  const south = north.map((c) => (hh - 1) * w + c);
  const west = [...Array(hh).keys()].map((r) => r * w);
  const east = west.map((i) => i + w - 1);
  edge(north); edge(south); edge(west); edge(east);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, v * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm.subarray(0, v * 3), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv.subarray(0, v * 2), 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

interface Loaded {
  info: TileInfo;
  heights: Float32Array;
  mesh?: THREE.Mesh;
  stride: number;
  tex?: THREE.Texture;
  state: 'loading' | 'ready';
}

/** Detailed terrain tiles streamed around the camera, plus the always-on far terrain. */
export class Terrain {
  readonly group = new THREE.Group();
  far!: THREE.Mesh;
  private farHeights!: Float32Array;
  private tiles = new Map<string, Loaded>();
  private infos = new Map<string, TileInfo>();
  private mask: THREE.DataTexture;
  private maskOrigin: [number, number];
  private maskSize: [number, number];
  private texLoader = new THREE.TextureLoader();
  private inflight = 0;
  private anisotropy: number;
  near = 380;       // full detail within this distance (m)
  radius = 1100;    // tiles loaded within this distance (m)

  constructor(private world: World, renderer: THREE.WebGLRenderer) {
    this.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    for (const t of world.tiles) this.infos.set(`${t.x}_${t.y}`, t);
    const xs = world.tiles.map((t) => t.x), ys = world.tiles.map((t) => t.y);
    this.maskOrigin = [Math.min(...xs), Math.min(...ys)];
    this.maskSize = [Math.max(...xs) - this.maskOrigin[0] + 1, Math.max(...ys) - this.maskOrigin[1] + 1];
    this.mask = new THREE.DataTexture(new Uint8Array(this.maskSize[0] * this.maskSize[1]), this.maskSize[0], this.maskSize[1],
      THREE.RedFormat, THREE.UnsignedByteType);
    this.mask.magFilter = this.mask.minFilter = THREE.NearestFilter;
    this.mask.needsUpdate = true;
  }

  async init(): Promise<void> {
    const f = this.world.far;
    this.farHeights = await loadHeights('far.bin');
    const geo = gridGeometry(this.farHeights, f.w, f.h, f.step, 1);
    const tex = await this.texLoader.loadAsync(BASE + 'far.jpg');
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.anisotropy;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 });
    const tileSize = this.world.tile;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uMask = { value: this.mask };
      sh.uniforms.uMaskOrigin = { value: new THREE.Vector2(...this.maskOrigin) };
      sh.uniforms.uMaskSize = { value: new THREE.Vector2(...this.maskSize) };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vWPos;
uniform sampler2D uMask; uniform vec2 uMaskOrigin; uniform vec2 uMaskSize;`)
        .replace('void main() {', `void main() {
  vec2 ti = floor(vec2(vWPos.x, -vWPos.z) / ${tileSize.toFixed(1)}) - uMaskOrigin;
  if (all(greaterThanEqual(ti, vec2(0.0))) && all(lessThan(ti, uMaskSize))) {
    if (texture2D(uMask, (ti + 0.5) / uMaskSize).r > 0.5) discard;
  }`);
    };
    this.far = new THREE.Mesh(geo, mat);
    this.far.position.set(f.minx, 0, -(f.miny + (f.h - 1) * f.step));
    this.far.receiveShadow = true;
    this.group.add(this.far);
  }

  private setMask(t: TileInfo, on: boolean) {
    const i = (t.y - this.maskOrigin[1]) * this.maskSize[0] + (t.x - this.maskOrigin[0]);
    (this.mask.image.data as Uint8Array)[i] = on ? 255 : 0;
    this.mask.needsUpdate = true;
  }

  /** Ground height at local (x, z): detailed tile when loaded, far grid otherwise. */
  heightAt(x: number, z: number): number {
    const T = this.world.tile;
    const ix = Math.floor(x / T), iy = Math.floor(-z / T);
    const t = this.tiles.get(`${ix}_${iy}`);
    if (t && t.state === 'ready') {
      const n = this.world.n;
      const step = T / (n - 1);
      return sampleGrid(t.heights, n, n, (x - ix * T) / step, ((-(iy + 1) * T) - z) / -step);
    }
    const f = this.world.far;
    const north = f.miny + (f.h - 1) * f.step;
    return sampleGrid(this.farHeights, f.w, f.h, (x - f.minx) / f.step, (north + z) / f.step);
  }

  /** Stream tiles around (x, z). Call a few times per second. */
  update(x: number, z: number): void {
    const T = this.world.tile;
    const want: { key: string; d: number }[] = [];
    for (const [key, t] of this.infos) {
      const d = Math.hypot((t.x + 0.5) * T - x, -(t.y + 0.5) * T - z);
      if (d < this.radius) want.push({ key, d });
    }
    want.sort((a, b) => a.d - b.d);
    const wanted = new Set(want.map((w) => w.key));
    for (const [key, t] of this.tiles) {
      if (!wanted.has(key) && t.state === 'ready') this.drop(key, t);
    }
    for (const { key, d } of want) {
      const stride = d < this.near ? 1 : 4;
      const t = this.tiles.get(key);
      if (!t) {
        if (this.inflight < 6) this.load(key, stride);
      } else if (t.state === 'ready' && t.stride !== stride) {
        this.rebuild(t, stride);
      }
    }
  }

  private async load(key: string, stride: number) {
    const info = this.infos.get(key)!;
    const entry: Loaded = { info, heights: new Float32Array(0), stride, state: 'loading' };
    this.tiles.set(key, entry);
    this.inflight++;
    try {
      const [h, tex] = await Promise.all([loadHeights(`terrain/${key}.bin`), this.texLoader.loadAsync(`${BASE}ortho/${key}.jpg`)]);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.anisotropy;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      entry.heights = h;
      entry.tex = tex;
      if (this.tiles.get(key) !== entry) { tex.dispose(); return; }
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 });
      entry.mesh = new THREE.Mesh(gridGeometry(h, this.world.n, this.world.n, this.world.tile / (this.world.n - 1), stride), mat);
      entry.mesh.position.set(info.x * this.world.tile, 0, -(info.y + 1) * this.world.tile);
      entry.mesh.receiveShadow = true;
      this.group.add(entry.mesh);
      entry.state = 'ready';
      this.setMask(info, true);
    } catch (e) {
      console.warn('tile', key, e);
      this.tiles.delete(key);
    } finally {
      this.inflight--;
    }
  }

  private rebuild(t: Loaded, stride: number) {
    if (!t.mesh) return;
    t.mesh.geometry.dispose();
    t.mesh.geometry = gridGeometry(t.heights, this.world.n, this.world.n, this.world.tile / (this.world.n - 1), stride);
    t.stride = stride;
  }

  private drop(key: string, t: Loaded) {
    if (t.mesh) {
      this.group.remove(t.mesh);
      t.mesh.geometry.dispose();
      (t.mesh.material as THREE.Material).dispose();
    }
    t.tex?.dispose();
    this.setMask(t.info, false);
    this.tiles.delete(key);
  }

  get loadedCount(): number { return [...this.tiles.values()].filter((t) => t.state === 'ready').length; }
  get pending(): number { return this.inflight; }
}
