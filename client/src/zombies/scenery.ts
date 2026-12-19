import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'meshoptimizer';
import { gltfLoader } from '../gltf';
import { partsOf } from '../instances';
import { libraryAsset } from '../props';
import { cellOf, INF, type Barricade, type Grid } from './sim';
import { nodeMaterial } from '../backend';
import { inside } from './zone';

/**
 * The town after the end of the world, put down in the horde's zone when it starts and taken away when it ends
 * (mode.ts): burnt-out cars in the squares, barrels burning with smoke rising, chairs, bins and barriers knocked over
 * along the walls, rubble and planks on the ground, blood, scorch marks and papers blown about the paving.
 *
 * Built to cost little, on phones too: everything of a kind is one instanced mesh (a wreck is a car of the game
 * merged into one charred mesh and simplified to a few thousand triangles), the flames and the smoke are quads
 * turned to the camera, and no light is added (a new light would make every material of the scene compile again:
 * the hitch the cars' fires had). Placed with a fixed random seed, so the same town comes back every game.
 */
export interface SceneryDeps {
  grid: Grid;
  zone: [number, number][];
  bars: Barricade[];
  heightAt(x: number, z: number): number;
  lite: boolean;
  /** a solid for the player (the wrecks), or its removal (r 0) */
  solid?(key: string, x: number, z: number, r: number, top: number): void;
}

const night = { value: 0 };

/** a steady random sequence, so the same wreck stands in the same place every game */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export class Scenery {
  readonly group = new THREE.Group();
  private flames?: THREE.InstancedMesh;
  private smoke?: THREE.InstancedMesh;
  private fires: { x: number; y: number; z: number; ph: number }[] = [];
  private built = false;
  private t = 0;
  private m = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(private d: SceneryDeps) { this.group.name = 'zombie-scenery'; this.group.visible = false; }

  /** once: chooses the places and makes the meshes; `step` tells the loading screen what it is on */
  async build(step?: (what: string) => void) {
    if (this.built) return;
    this.built = true;
    const r = rng(1738);
    const { wall, open } = this.places();
    const take = (pool: [number, number][], n: number, apart: number) => {
      const out: [number, number][] = [];
      for (let tries = 0; out.length < n && tries < n * 30 && pool.length; tries++) {
        const p = pool[(r() * pool.length) | 0];
        if (out.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > apart)) out.push(p);
      }
      return out;
    };
    const lite = this.d.lite;
    step?.('Strade devastate');
    this.decals(take([...wall, ...open], lite ? 90 : 170, 1.6), r);
    this.rubble(take(wall, lite ? 50 : 90, 1.2), r);
    step?.('Fuochi');
    this.barrels(take(wall, lite ? 7 : 12, 11), r);
    step?.('Oggetti abbandonati');
    this.supplies(take(wall, lite ? 22 : 40, 3.2), r);
    await this.knocked(take(wall, lite ? 40 : 70, 2.2), r);
    step?.('Auto bruciate');
    await this.wreckCars(take(open, lite ? 3 : 6, 14), r);
  }

  /**
   * The grid's open cells inside the zone, reachable (the field from the square, mode.ts build), away from the
   * barricades: along a wall (a blocked cell next to it: knocked-over things, barrels) or in the open (wrecks).
   */
  private places(): { wall: [number, number][]; open: [number, number][] } {
    const g = this.d.grid, wall: [number, number][] = [], open: [number, number][] = [];
    const free = (x: number, z: number) => { const c = cellOf(g, x, z); return c >= 0 && !g.blocked[c]; };
    for (let j = 0; j < g.h; j += 1) {
      for (let i = 0; i < g.w; i += 1) {
        const c = j * g.w + i;
        if (g.blocked[c] || g.dist[c] >= INF) continue;
        const x = g.x0 + i + 0.5, z = g.z0 + j + 0.5;
        if (!inside(this.d.zone, x, z)) continue;
        if (this.d.bars.some((b) => Math.hypot((b.ax + b.bx) / 2 - x, (b.az + b.bz) / 2 - z) < 4)) continue;
        let near = false, clear = true;
        for (let dz = -3; dz <= 3 && clear; dz++) for (let dx = -3; dx <= 3; dx++) {
          if (free(x + dx, z + dz)) continue;
          if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) near = true;
          clear = false;
        }
        if (near) wall.push([x, z]);
        else if (clear) open.push([x, z]);
      }
    }
    return { wall, open };
  }

  // ---------------------------------------------------------------------------------------------- on the ground
  private decals(at: [number, number][], r: () => number) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    // the atlas: four kinds in the quarters of one texture; each instance shows one through its uv offset
    const offs = new Float32Array(at.length * 2);
    const base = new THREE.MeshStandardMaterial({ map: decalAtlas(), transparent: true, depthWrite: false, roughness: 0.95,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mat = nodeMaterial('zombie-decal', { base }) ?? base;
    if (mat === base) {
      base.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aTile;')
          .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vMapUv * 0.5 + aTile;');
      };
      base.customProgramCacheKey = () => 'zombie-decal';
    }
    const M = new THREE.InstancedMesh(geo, mat, Math.max(1, at.length));
    const q = new THREE.Quaternion(), e = new THREE.Euler();
    at.forEach(([x, z], k) => {
      const kind = r() < 0.45 ? 0 : r() < 0.5 ? 1 : r() < 0.6 ? 2 : 3;     // blood, scorch, papers, stain
      offs[k * 2] = kind % 2 * 0.5; offs[k * 2 + 1] = kind < 2 ? 0.5 : 0;
      const size = kind === 1 ? 2 + r() * 2.5 : kind === 2 ? 1.2 + r() * 1.2 : 0.9 + r() * 1.8;
      this.m.compose(this.v.set(x + (r() - 0.5), this.d.heightAt(x, z) + 0.03, z + (r() - 0.5)), q.setFromEuler(e.set(0, r() * Math.PI * 2, 0)), this.s.set(size, 1, size * (0.7 + r() * 0.5)));
      M.setMatrixAt(k, this.m);
    });
    geo.setAttribute('aTile', new THREE.InstancedBufferAttribute(offs, 2));
    M.count = at.length;
    M.receiveShadow = true;
    M.renderOrder = 1;
    this.group.add(M);
  }

  /** rubble and broken planks against the walls */
  private rubble(at: [number, number][], r: () => number) {
    const n = at.length * 3;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    const M = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, Math.max(1, n));
    const q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    let k = 0;
    for (const [x, z] of at) {
      for (let i = 0; i < 3; i++) {
        const plank = r() < 0.4;
        const sx = plank ? 1 + r() * 1.4 : 0.15 + r() * 0.45, sy = plank ? 0.04 : 0.1 + r() * 0.3, sz = plank ? 0.16 + r() * 0.08 : 0.15 + r() * 0.45;
        const px = x + (r() - 0.5) * 1.6, pz = z + (r() - 0.5) * 1.6;
        this.m.compose(this.v.set(px, this.d.heightAt(px, pz) + sy * 0.4, pz), q.setFromEuler(e.set((r() - 0.5) * 0.5, r() * Math.PI, (r() - 0.5) * 0.5)), this.s.set(sx, sy, sz));
        M.setMatrixAt(k, this.m);
        const g = plank ? 0.3 + r() * 0.12 : 0.2 + r() * 0.18;     // dark, dirty: not new stone
        M.setColorAt(k++, plank ? c.setRGB(g * 1.2, g, g * 0.8) : c.setRGB(g, g * 0.97, g * 0.93));
      }
    }
    M.count = k;
    M.castShadow = !this.d.lite; M.receiveShadow = true;
    this.group.add(M);
  }

  /**
   * What the survivors left along the walls: stacks of crates, rows of sandbags and sheets of tarpaulin thrown over
   * something, three instanced meshes of plain boxes (a hundred triangles each, no new material per piece).
   */
  private supplies(at: [number, number][], r: () => number) {
    const crates: THREE.Matrix4[] = [], bags: THREE.Matrix4[] = [], tarps: THREE.Matrix4[] = [];
    const colour = { crates: [] as THREE.Color[], bags: [] as THREE.Color[], tarps: [] as THREE.Color[] };
    const q = new THREE.Quaternion(), e = new THREE.Euler();
    const put = (list: THREE.Matrix4[], cols: THREE.Color[], x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number, c: THREE.Color, tilt = 0) => {
      list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.clone().setFromEuler(e.set(tilt, yaw, 0)), new THREE.Vector3(sx, sy, sz)));
      cols.push(c);
    };
    for (const [x, z] of at) {
      const y0 = this.d.heightAt(x, z), yaw = r() * Math.PI, kind = r();
      const cx = Math.cos(yaw), cz = -Math.sin(yaw);
      if (kind < 0.4) {
        // a stack of crates: two below, one on top, a little askew
        for (const [dx, lv] of [[-0.4, 0], [0.4, 0], [0.0, 1]] as const) {
          const g = 0.28 + r() * 0.12;
          put(crates, colour.crates, x + cx * dx, y0 + 0.3 + lv * 0.6, z + cz * dx, yaw + (r() - 0.5) * 0.3, 0.75, 0.6, 0.75, new THREE.Color(g * 1.25, g, g * 0.7));
        }
      } else if (kind < 0.75) {
        // a low wall of sandbags, two courses of five
        for (let lv = 0; lv < 2; lv++) for (let i = 0; i < 5; i++) {
          const off = (i - 2) * 0.55 + (lv ? 0.27 : 0), g = 0.42 + r() * 0.1;
          put(bags, colour.bags, x + cx * off, y0 + 0.14 + lv * 0.26, z + cz * off, yaw + (r() - 0.5) * 0.12, 0.54, 0.26, 0.34, new THREE.Color(g, g * 0.94, g * 0.78));
        }
      } else {
        // a tarpaulin thrown over a crate, in a dull blue, green or grey
        const pick = r(), c = pick < 0.33 ? new THREE.Color(0.1, 0.17, 0.3) : pick < 0.66 ? new THREE.Color(0.14, 0.22, 0.12) : new THREE.Color(0.25, 0.25, 0.26);
        const g = 0.3 + r() * 0.08;
        put(crates, colour.crates, x, y0 + 0.28, z, yaw, 0.8, 0.56, 0.7, new THREE.Color(g * 1.25, g, g * 0.7));
        put(tarps, colour.tarps, x + cx * 0.1, y0 + 0.6, z + cz * 0.1, yaw, 1.5, 0.07, 1.2, c, 0.1);
      }
    }
    for (const [list, cols, color] of [[crates, colour.crates, 0xffffff], [bags, colour.bags, 0xffffff], [tarps, colour.tarps, 0xffffff]] as const) {
      if (!list.length) continue;
      const M = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color, roughness: 1 }), list.length);
      list.forEach((m, k) => { M.setMatrixAt(k, m); M.setColorAt(k, cols[k]); });
      M.castShadow = !this.d.lite; M.receiveShadow = true;
      this.group.add(M);
    }
  }

  // ---------------------------------------------------------------------------------------------- fires
  private barrels(at: [number, number][], r: () => number) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x5a3a28, roughness: 0.85, metalness: 0.3 });
    const B = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.28, 0.9, 12), mat, Math.max(1, at.length));
    const q = new THREE.Quaternion();
    at.forEach(([x, z], k) => {
      const y = this.d.heightAt(x, z);
      this.m.compose(this.v.set(x, y + 0.45, z), q.identity(), this.s.set(1, 1, 1));
      B.setMatrixAt(k, this.m);
      this.fires.push({ x, y: y + 0.9, z, ph: r() * 10 });
    });
    B.count = at.length;
    B.castShadow = !this.d.lite;
    this.group.add(B);
    const quad = new THREE.PlaneGeometry(1, 1);
    this.flames = new THREE.InstancedMesh(quad, new THREE.MeshBasicMaterial({ map: flameTexture(), transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, color: 0xffffff, fog: true }), Math.max(1, at.length * 3));
    this.smoke = new THREE.InstancedMesh(quad, new THREE.MeshBasicMaterial({ map: smokeTexture(), transparent: true, depthWrite: false,
      color: 0x6b6460, opacity: 0.55, fog: true }), Math.max(1, at.length * 5));
    for (const M of [this.flames, this.smoke]) { M.frustumCulled = false; M.renderOrder = 7; this.group.add(M); }
  }

  /** every frame: the flames flicker and the smoke rises, all turned to the camera */
  update(dt: number, camera: THREE.Camera) {
    if (!this.group.visible || !this.flames || !this.smoke) return;
    this.t += dt;
    const q = camera.quaternion;
    let f = 0, s = 0;
    for (const fire of this.fires) {
      if (Math.hypot(fire.x - camera.position.x, fire.z - camera.position.z) > 160) continue;
      for (let i = 0; i < 3; i++) {
        const w = this.t * (7 + i * 2.3) + fire.ph + i;
        const h = 0.9 + 0.35 * Math.sin(w) + 0.15 * Math.sin(w * 2.7);
        this.m.compose(this.v.set(fire.x + Math.sin(w * 0.7) * 0.08, fire.y + h * 0.42, fire.z), q, this.s.set(0.7 - i * 0.12, h, 1));
        this.flames.setMatrixAt(f++, this.m);
      }
      for (let i = 0; i < 5; i++) {
        const life = ((this.t * 0.22 + fire.ph + i / 5) % 1);                // each puff from the barrel up, again
        const size = 0.8 + life * 3.2;
        this.m.compose(this.v.set(fire.x + life * 1.6 + Math.sin(life * 6 + fire.ph) * 0.4, fire.y + 0.8 + life * 7, fire.z + life * 0.6), q, this.s.set(size, size, 1));
        this.smoke.setMatrixAt(s++, this.m);
      }
    }
    this.flames.count = f; this.smoke.count = s;
    this.flames.instanceMatrix.needsUpdate = true; this.smoke.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------------------------- objects
  /** chairs, tables, bins and barriers along the walls, most of them knocked over */
  private async knocked(at: [number, number][], r: () => number) {
    const names = ['cafe_chair', 'chair_resin_black', 'cafe_table_round', 'bins_recycling', 'bin_cast_iron', 'barrier_yellow',
      'cafe_umbrella', 'parasol_large', 'bench_black_metal', 'planter_terracotta', 'menu_board_black', 'table_black', 'sign_stop', 'sign_no_entry', 'railing_segment'];
    const placed = new Map<string, { x: number; z: number; yaw: number; lying: boolean }[]>();
    for (const [x, z] of at) {
      const name = names[(r() * names.length) | 0];
      (placed.get(name) ?? placed.set(name, []).get(name)!).push({ x, z, yaw: r() * Math.PI * 2, lying: r() < 0.7 });
    }
    await Promise.all([...placed].map(async ([name, list]) => {
      let lod: THREE.Object3D;
      try { lod = await libraryAsset(name, night); } catch { return; }
      const levels = (lod as unknown as THREE.LOD).levels ?? [];
      const obj = levels.length > 1 ? levels[1].object : levels[0]?.object ?? lod;
      const box = new THREE.Box3().setFromObject(obj);
      const parts = partsOf(obj, false);
      // lying on its side: turned a quarter about x, then lifted by what was its depth (now its height)
      const tip = new THREE.Matrix4().makeRotationX(Math.PI / 2), place = new THREE.Matrix4(), turn = new THREE.Matrix4();
      for (const p of parts) {
        const M = new THREE.InstancedMesh(p.geometry, p.material, list.length);
        list.forEach((o, k) => {
          place.makeTranslation(o.x, this.d.heightAt(o.x, o.z) + (o.lying ? box.max.z : 0), o.z).multiply(turn.makeRotationY(o.yaw));
          if (o.lying) place.multiply(tip);
          M.setMatrixAt(k, place.multiply(p.matrix));
        });
        M.castShadow = false; M.receiveShadow = true;
        this.group.add(M);
      }
    }));
  }

  /** burnt-out cars: two of the game's cars merged into one black, rusted mesh each, simplified, put down askew */
  private async wreckCars(at: [number, number][], r: () => number) {
    if (!at.length) return;
    const kinds = ['classica', 'micro'];
    const geos = await Promise.all(kinds.map((k) => wreckGeometry(`${import.meta.env.BASE_URL}world/cars/car_${k}.glb`, this.d.lite ? 1600 : 3200).catch(() => null)));
    const mat = new THREE.MeshStandardMaterial({ color: 0x8a7a6c, roughness: 0.95, metalness: 0.2, map: rustTexture() });
    for (const [gi, geo] of geos.entries()) {
      if (!geo) continue;
      const mine = at.filter((_, k) => k % kinds.length === gi);
      if (!mine.length) continue;
      const M = new THREE.InstancedMesh(geo, mat, mine.length);
      const q = new THREE.Quaternion(), e = new THREE.Euler();
      mine.forEach(([x, z], k) => {
        const yaw = r() * Math.PI * 2;
        // sunk on burst tyres, a little tilted
        this.m.compose(this.v.set(x, this.d.heightAt(x, z) - 0.12, z), q.setFromEuler(e.set((r() - 0.5) * 0.08, yaw, (r() - 0.5) * 0.12)), this.s.set(1, 1, 1));
        M.setMatrixAt(k, this.m);
        this.solids.push([`zombie-wreck-${gi}-${k}`, x, z, 1.7, this.d.heightAt(x, z) + 1.4]);
        // the horde walks round them too
        const g = this.d.grid;
        for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
          if (dx * dx + dz * dz > 5) continue;
          const c = cellOf(g, x + dx, z + dz); if (c >= 0) g.blocked[c] = 1;
        }
      });
      M.castShadow = !this.d.lite; M.receiveShadow = true;
      this.group.add(M);
    }
  }

  /** on while the horde runs: the scenery shown and the wrecks solid; off: gone, and the street free again */
  show(on: boolean) {
    this.group.visible = on;
    for (const [key, x, z, r, top] of this.solids) this.d.solid?.(key, x, z, on ? r : 0, top);
  }
  private solids: [string, number, number, number, number][] = [];
}

/** a car model as one geometry (positions and normals only), merged and simplified to about `tris` triangles */
async function wreckGeometry(url: string, tris: number): Promise<THREE.BufferGeometry> {
  const gltf = await gltfLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const name = ((m.material as THREE.Material).name ?? '').toLowerCase();
    if (/glass|light|lamp|interior|seat/.test(name)) return;          // the glass burst, the lights and the seats burnt
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', (m.geometry.getAttribute('position') as THREE.BufferAttribute).clone());
    if (m.geometry.index) g.setIndex(m.geometry.index.clone());
    g.applyMatrix4(m.matrixWorld);
    parts.push(g.index ? g.toNonIndexed() : g);
  });
  let merged = mergeVertices(mergeGeometries(parts, false)!, 1e-3);
  await MeshoptSimplifier.ready;
  const I = new Uint32Array(merged.index!.array), P = new Float32Array((merged.getAttribute('position') as THREE.BufferAttribute).array);
  const [small] = MeshoptSimplifier.simplify(I, P, 3, Math.min(I.length, tris * 3), 0.03, ['LockBorder']);
  merged.setIndex(new THREE.BufferAttribute(small, 1));
  merged = merged.toNonIndexed();
  // a uv from the position (box mapping on x and z): enough for the rust's streaks
  const pos = merged.getAttribute('position') as THREE.BufferAttribute, uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { uv[i * 2] = (pos.getX(i) + pos.getZ(i)) * 0.4; uv[i * 2 + 1] = pos.getY(i) * 0.4; }
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.computeVertexNormals();
  return merged;
}

// ---------------------------------------------------------------------------------------------- textures, drawn once
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  return [cv, cv.getContext('2d')!];
}
function tex(cv: HTMLCanvasElement): THREE.Texture {
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
let atlasT: THREE.Texture | undefined, flameT: THREE.Texture | undefined, smokeT: THREE.Texture | undefined, rustT: THREE.Texture | undefined;
const blank = () => new THREE.Texture();

/** blood (top left), scorch (top right), papers (bottom left), a dark stain (bottom right) */
function decalAtlas(): THREE.Texture {
  if (atlasT) return atlasT;
  if (typeof document === 'undefined') return atlasT = blank();
  const S = 512, H = S / 2, [cv, g] = canvas(S, S);
  const blob = (cx: number, cy: number, r: number, col: string) => {
    g.fillStyle = col; g.beginPath();
    for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.3) { const rr = r * (0.7 + Math.random() * 0.5); g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
    g.fill();
  };
  // blood: a pool and drops, dark red going brown (canvas y down: top half is v 0.5..1 in the texture)
  for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28, d = Math.random() * H * 0.36; blob(H / 2 + Math.cos(a) * d, H / 2 + Math.sin(a) * d, (i < 4 ? 34 : 4 + Math.random() * 12), `rgba(${90 + Math.random() * 40},${8 + Math.random() * 10},${8},${0.75 + Math.random() * 0.2})`); }
  // scorch: soft black, darker in the middle
  const sc = g.createRadialGradient(H * 1.5, H / 2, 4, H * 1.5, H / 2, H * 0.48);
  sc.addColorStop(0, 'rgba(10,8,6,.9)'); sc.addColorStop(0.55, 'rgba(25,20,16,.6)'); sc.addColorStop(1, 'rgba(30,25,20,0)');
  g.fillStyle = sc; g.fillRect(H, 0, H, H);
  // papers and rubbish: small pale sheets, a can
  for (let i = 0; i < 14; i++) {
    g.save(); g.translate(30 + Math.random() * (H - 60), H + 30 + Math.random() * (H - 60)); g.rotate(Math.random() * 6.28);
    const l = 150 + Math.random() * 80; g.fillStyle = `rgba(${l},${l},${l - 15},.9)`; g.fillRect(-14, -10, 22 + Math.random() * 14, 16 + Math.random() * 10);
    g.restore();
  }
  // stain: oil or old blood, brown-black
  for (let i = 0; i < 8; i++) blob(H * 1.5 + (Math.random() - 0.5) * 60, H * 1.5 + (Math.random() - 0.5) * 60, 20 + Math.random() * 30, 'rgba(35,22,15,.45)');
  return atlasT = tex(cv);
}
function flameTexture(): THREE.Texture {
  if (flameT) return flameT;
  if (typeof document === 'undefined') return flameT = blank();
  const [cv, g] = canvas(64, 128);
  const gr = g.createRadialGradient(32, 100, 2, 32, 80, 60);
  gr.addColorStop(0, 'rgba(255,240,180,1)'); gr.addColorStop(0.3, 'rgba(255,150,40,.9)'); gr.addColorStop(0.7, 'rgba(200,50,10,.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.beginPath(); g.ellipse(32, 76, 26, 52, 0, 0, Math.PI * 2); g.fill();
  return flameT = tex(cv);
}
function smokeTexture(): THREE.Texture {
  if (smokeT) return smokeT;
  if (typeof document === 'undefined') return smokeT = blank();
  const [cv, g] = canvas(64, 64);
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(255,255,255,.8)'); gr.addColorStop(0.6, 'rgba(255,255,255,.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return smokeT = tex(cv);
}
function rustTexture(): THREE.Texture {
  if (rustT) return rustT;
  if (typeof document === 'undefined') return rustT = blank();
  const [cv, g] = canvas(128, 128);
  g.fillStyle = '#5a5550'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 260; i++) {
    const c = Math.random() < 0.5 ? `rgba(${110 + Math.random() * 60},${50 + Math.random() * 30},20,.5)` : `rgba(15,12,10,.6)`;
    g.fillStyle = c; g.fillRect(Math.random() * 128, Math.random() * 128, 2 + Math.random() * 10, 2 + Math.random() * 6);
  }
  const t = tex(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return rustT = t;
}
