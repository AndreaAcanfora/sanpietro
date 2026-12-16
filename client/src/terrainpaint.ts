import * as THREE from 'three';
import { CELL, CELLS, CHUNK, PaintField, PAINT_SLOTS, ROCK_MAX, type PaintChunk, type Stroke } from './paint';
import type { Circle, Segment } from './colliders';
import type { Terrain } from './terrain';
import { nodeMaterial } from './backend';

/**
 * The painted ground in the scene (issue #337): one draped overlay mesh per
 * painted 64 m chunk, scattered stones and grass tufts instanced from the
 * same cells, and the colliders a painted rock needs. The data is paint.ts;
 * this file only draws it and keeps it light:
 * - a chunk mesh is 33x33 vertices (2 m) with the material weights in a
 *   128x128 texture (0.5 m), so brush edges are fine where the mesh is not;
 * - chunks are built/shown within 700 m of the player, scatter within 200 m,
 *   at most two rebuilds a frame;
 * - materials are procedural in the shader (shared noise, no downloads),
 *   the same trick as the sand beaches and the asphalt in terrain.ts.
 */

const SHOW_R = 700;
const SCATTER_R = 210;
const VSTEP = 2;                       // overlay vertex spacing, metres
const VN = CHUNK / VSTEP + 1;          // 33

const NOISE = /* glsl */ `
float phash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float pnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(phash(i), phash(i + vec2(1, 0)), f.x),
             mix(phash(i + vec2(0, 1)), phash(i + vec2(1, 1)), f.x), f.y);
}
float pfbm(vec2 p) { return pnoise(p) * 0.55 + pnoise(p * 2.13) * 0.3 + pnoise(p * 4.7) * 0.15; }
`;

/** what each painted material looks like, procedural and light */
const PAINT_GLSL = /* glsl */ `
vec3 paintSand(vec2 p) {
  vec3 c = vec3(0.78, 0.69, 0.52);
  c *= 0.92 + 0.16 * pfbm(p * 0.35);                       // broad tone patches
  c *= 0.96 + 0.08 * sin(p.x * 2.1 + p.y * 1.3 + pnoise(p * 0.8) * 6.0);   // wind ripples
  c *= 0.94 + 0.12 * phash(floor(p * 22.0));               // grain
  return c;
}
vec3 paintGrass(vec2 p, float dist) {
  vec3 dry = vec3(0.42, 0.44, 0.20), lush = vec3(0.16, 0.34, 0.12);
  vec3 c = mix(dry, lush, pfbm(p * 0.22));
  float blades = pnoise(vec2(p.x * 14.0, p.y * 3.0)) * pnoise(vec2(p.x * 3.0, p.y * 14.0));
  c *= 0.82 + 0.5 * blades * exp(-dist * 0.02);            // blade speckle near, calm far
  c *= 0.9 + 0.2 * pnoise(p * 1.7);
  return c;
}
vec3 paintEarth(vec2 p) {
  vec3 c = mix(vec3(0.36, 0.26, 0.17), vec3(0.5, 0.39, 0.27), pfbm(p * 0.5));
  c *= 0.85 + 0.3 * pnoise(p * 3.1);                       // clods
  c *= 0.92 + 0.16 * phash(floor(p * 16.0));
  return c;
}
vec3 paintStones(vec2 p) {
  // a bed of pebbles: jittered cells, each stone shaded from its centre out
  vec2 g = p * 2.6, id = floor(g), f = fract(g) - 0.5;
  vec2 jitter = vec2(phash(id), phash(id + 7.0)) - 0.5;
  float d = length(f - jitter * 0.45);
  float tone = 0.75 + 0.5 * phash(id + 3.0);
  vec3 c = mix(vec3(0.52, 0.49, 0.45), vec3(0.62, 0.56, 0.47), phash(id + 5.0)) * tone;
  c *= 1.08 - 0.55 * smoothstep(0.1, 0.5, d);              // rounded shading
  c = mix(vec3(0.4, 0.35, 0.28), c, smoothstep(0.52, 0.4, d));   // earth between stones
  return c;
}
vec3 paintRock(vec2 p, float slope) {
  vec3 c = mix(vec3(0.45, 0.43, 0.41), vec3(0.6, 0.57, 0.52), pfbm(p * 0.6));
  c *= 0.82 + 0.36 * pnoise(p * 2.4);                      // crags
  c *= 0.9 + 0.2 * sin(p.y * 3.0 + pfbm(p) * 9.0);         // strata
  float crack = smoothstep(0.46, 0.5, abs(pnoise(p * 1.3) - 0.5));
  c *= 0.75 + 0.25 * crack;
  c *= mix(1.0, 0.72, slope);                              // steep faces darker
  return c;
}
`;

interface ChunkView {
  mesh?: THREE.Mesh;
  tex?: THREE.DataTexture;
  rockTex?: THREE.DataTexture;
  stones?: THREE.InstancedMesh;
  tufts?: THREE.InstancedMesh;
  rev: number;
  scatterRev: number;
  cx: number; cz: number;
}

/** deterministic hash for scatter placement: same stones on every client */
function hash2(x: number, z: number, salt = 0): number {
  let h = Math.sin(x * 127.1 + z * 311.7 + salt * 74.7) * 43758.5453;
  return h - Math.floor(h);
}

let stoneGeo: THREE.BufferGeometry | undefined;
let tuftGeo: THREE.BufferGeometry | undefined;
let stoneMat: THREE.Material | undefined;
let tuftMat: THREE.Material | undefined;

function sharedScatter(): void {
  if (stoneGeo) return;
  // a craggy pebble: icosahedron with hash-displaced vertices, flat shaded
  const g = new THREE.IcosahedronGeometry(0.5, 1);
  const pos = g.attributes.position;
  const seen = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    if (!seen.has(k)) seen.set(k, 0.72 + hash2(x * 9, z * 9 + y * 7) * 0.55);
    const s = seen.get(k)!;
    pos.setXYZ(i, x * s, y * s * 0.78, z * s);
  }
  stoneGeo = g;
  stoneGeo.computeVertexNormals();       // flat facets (already non-indexed)
  stoneMat = new THREE.MeshStandardMaterial({ color: 0x9a938a, roughness: 0.95, flatShading: true });
  // a grass tuft: three crossed tapered blades, vertex-coloured dark to light
  const verts: number[] = [], cols: number[] = [];
  const dark = new THREE.Color(0x2c521f), light = new THREE.Color(0x6d9440);
  for (let b = 0; b < 3; b++) {
    const a = b * Math.PI / 3, dx = Math.cos(a), dz = Math.sin(a);
    const w = 0.16, h = 0.42;
    // two triangles: a quad tapering to a point, leaning a little
    const lean = 0.08;
    const quad: [number, number, number][] = [
      [-w * dx, 0, -w * dz], [w * dx, 0, w * dz], [lean * dz, h, -lean * dx],
    ];
    for (const [x, y, z] of quad) { verts.push(x, y, z); const c = y > 0 ? light : dark; cols.push(c.r, c.g, c.b); }
    for (const [x, y, z] of [quad[0], quad[2], quad[1]]) { verts.push(x, y, z); const c = y > 0 ? light : dark; cols.push(c.r, c.g, c.b); }
  }
  tuftGeo = new THREE.BufferGeometry();
  tuftGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  tuftGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  tuftGeo.computeVertexNormals();
  tuftMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
}

export class TerrainPaint {
  readonly field = new PaintField();
  group = new THREE.Group();
  private views = new Map<string, ChunkView>();
  private dirty = new Set<string>();
  private colliderQueue = new Set<string>();
  private px = Infinity;
  private pz = Infinity;
  /** preview snapshot: chunk data as it was before the current drag segment */
  private snapshot: Map<string, { data: Float32Array; stone: Float32Array }> | null = null;
  private previewing = false;

  constructor(scene: THREE.Scene, private terrain: Terrain) {
    scene.add(this.group);
    terrain.paint = this.field;
  }

  /** the whole painting from the server state (join, reconnect, undo far back) */
  setStrokes(strokes: Stroke[]): void {
    this.dropPreview();
    this.field.setStrokes(strokes);
    for (const [k, v] of this.views) {
      if (!this.field.chunks.has(k)) { this.dropView(v); this.views.delete(k); this.terrain.colliders.remove(`paint:${k}`); }
    }
    for (const k of this.field.chunks.keys()) this.dirty.add(k);
    this.refresh(true);
  }

  /** one committed stroke, ours or another player's */
  applyStroke(s: Stroke): void {
    this.dropPreview();   // a remote stroke mid-drag: preview re-snapshots next frame
    for (const c of this.field.apply(s)) this.dirty.add(`${c.cx},${c.cz}`);
    this.refresh(true);
  }

  removeStroke(id: string): void {
    this.dropPreview();
    if (!this.field.removeStroke(id)) return;
    for (const [k, v] of this.views) {
      if (!this.field.chunks.has(k)) { this.dropView(v); this.views.delete(k); this.terrain.colliders.remove(`paint:${k}`); }
    }
    for (const k of this.field.chunks.keys()) this.dirty.add(k);
    this.refresh(true);
  }

  // ---- live preview while dragging: snapshot the touched ground, paint the
  // segment over it, and on commit restore + apply the final segment, so the
  // preview never piles up and what is sent is exactly what was shown
  beginPreview(): void {
    this.snapshot = new Map();
  }
  preview(s: Stroke): void {
    if (!this.snapshot) this.beginPreview();
    this.restoreSnapshot();
    // remember every chunk this segment can touch before painting it
    const r = s.r + 1;
    for (let i = 0; i < s.pts.length; i += 2) {
      const cx0 = Math.floor((s.pts[i] - r) / CHUNK), cx1 = Math.floor((s.pts[i] + r) / CHUNK);
      const cz0 = Math.floor((s.pts[i + 1] - r) / CHUNK), cz1 = Math.floor((s.pts[i + 1] + r) / CHUNK);
      for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
        const k = `${cx},${cz}`;
        if (this.snapshot!.has(k)) continue;
        const c = this.field.chunks.get(k);
        this.snapshot!.set(k, c
          ? { data: c.data.slice(), stone: c.stone.slice() }
          : { data: new Float32Array(0), stone: new Float32Array(0) });
      }
    }
    for (const c of this.field.apply(s)) this.dirty.add(`${c.cx},${c.cz}`);
    this.field.strokes.pop();            // preview only: not a committed stroke yet
    this.previewing = true;
    this.refresh(true);
    this.previewing = false;
  }
  private restoreSnapshot(): void {
    if (!this.snapshot) return;
    for (const [k, snap] of this.snapshot) {
      const c = this.field.chunks.get(k);
      if (!snap.data.length) {
        if (c) { this.field.chunks.delete(k); const v = this.views.get(k); if (v) { this.dropView(v); this.views.delete(k); } this.terrain.colliders.remove(`paint:${k}`); }
        continue;
      }
      if (c) { c.data.set(snap.data); c.stone.set(snap.stone); c.rev++; this.dirty.add(k); }
    }
  }
  /** a committed change arrived while previewing: drop the preview rather
   * than let its snapshot overwrite the other player's paint on restore */
  private dropPreview(): void {
    if (!this.snapshot) return;
    this.restoreSnapshot();
    this.snapshot = null;
  }
  /** end the preview: back to the snapshot, then the caller commits for real */
  endPreview(): void {
    this.restoreSnapshot();
    this.snapshot = null;
    this.refresh(true);
  }

  /** per frame (throttled by the caller): build/show what is near, hide the rest */
  update(x: number, z: number): void {
    // collider rebuilds (rock contours, big stones) are queued off the
    // commit path: at most two a frame, a frame late is invisible
    let n = 2;
    for (const k of this.colliderQueue) {
      if (n-- <= 0) break;
      this.colliderQueue.delete(k);
      const c = this.field.chunks.get(k);
      if (c) this.buildColliders(c); else this.terrain.colliders.remove(`paint:${k}`);
    }
    if (Math.hypot(x - this.px, z - this.pz) < 24 && !this.dirty.size) return;
    this.px = x; this.pz = z;
    this.refresh(false);
  }

  private refresh(now: boolean): void {
    let builds = now ? 6 : 2;   // the rest follow in update(), two a frame
    for (const [k, c] of this.field.chunks) {
      const dx = (c.cx + 0.5) * CHUNK - this.px, dz = (c.cz + 0.5) * CHUNK - this.pz;
      const d = Math.hypot(dx, dz);
      let v = this.views.get(k);
      if (d > SHOW_R + CHUNK) {
        if (v?.mesh) v.mesh.visible = false;
        if (v?.stones) v.stones.visible = false;
        if (v?.tufts) v.tufts.visible = false;
        continue;
      }
      if (!v) { v = { rev: -1, scatterRev: -1, cx: c.cx, cz: c.cz }; this.views.set(k, v); }
      if ((this.dirty.has(k) || v.rev !== c.rev || !v.mesh) && builds > 0) {
        builds--;
        this.buildChunk(v, c, this.previewing);
        this.dirty.delete(k);
      }
      if (v.mesh) v.mesh.visible = true;
      const scatter = d < SCATTER_R;
      if (scatter && v.scatterRev !== c.rev && builds > 0) { builds--; this.buildScatter(v, c); }
      if (v.stones) v.stones.visible = scatter;
      if (v.tufts) v.tufts.visible = scatter;
    }
    // chunks that vanished (eraser/undo) lose their view and colliders
    for (const [k, v] of this.views) if (!this.field.chunks.has(k)) {
      this.dropView(v); this.views.delete(k); this.terrain.colliders.remove(`paint:${k}`); this.dirty.delete(k);
    }
  }

  private dropView(v: ChunkView): void {
    for (const m of [v.mesh, v.stones, v.tufts]) if (m) { this.group.remove(m); m.geometry.dispose(); }
    (v.mesh?.material as THREE.Material | undefined)?.dispose();
    v.tex?.dispose(); v.rockTex?.dispose();
    v.mesh = v.stones = v.tufts = undefined;
  }

  private buildChunk(v: ChunkView, c: PaintChunk, light = false): void {
    v.rev = c.rev;
    // weight textures: RGBA = sand/grass/earth/stones, RG = rock weight/height
    const wdata = new Uint8Array(CELLS * CELLS * 4);
    const rdata = new Uint8Array(CELLS * CELLS * 2);
    for (let i = 0; i < CELLS * CELLS; i++) {
      const o = i * (PAINT_SLOTS + 1);
      for (let k = 0; k < 4; k++) wdata[i * 4 + k] = Math.min(255, c.data[o + k] * 255);
      rdata[i * 2] = Math.min(255, c.data[o + 4] * 255);
      rdata[i * 2 + 1] = Math.min(255, c.data[o + 5] / ROCK_MAX * 255);
    }
    if (!v.tex) {
      v.tex = new THREE.DataTexture(wdata, CELLS, CELLS);
      v.rockTex = new THREE.DataTexture(rdata, CELLS, CELLS, THREE.RGFormat);
      for (const t of [v.tex, v.rockTex]) {
        t.magFilter = t.minFilter = THREE.LinearFilter;
        t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
        t.unpackAlignment = 1;
      }
    } else {
      (v.tex.image.data as Uint8Array).set(wdata);
      (v.rockTex!.image.data as Uint8Array).set(rdata);
    }
    v.tex.needsUpdate = true;
    v.rockTex!.needsUpdate = true;

    // draped grid: base ground + painted rock, a hand's breadth above the
    // photo terrain so the two never fight, polygon offset for the slopes
    const x0 = c.cx * CHUNK, z0 = c.cz * CHUNK;
    const pos = new Float32Array(VN * VN * 3);
    const uv = new Float32Array(VN * VN * 2);
    for (let j = 0; j < VN; j++) for (let i = 0; i < VN; i++) {
      const x = x0 + i * VSTEP, z = z0 + j * VSTEP, o = (j * VN + i);
      pos[o * 3] = x;
      pos[o * 3 + 1] = this.terrain.baseHeightAt(x, z) + this.field.heightAt(x, z) + 0.05;
      pos[o * 3 + 2] = z;
      uv[o * 2] = i / (VN - 1); uv[o * 2 + 1] = j / (VN - 1);   // texture row 0 is the chunk's north edge
    }
    if (v.mesh && light) {
      // preview: same geometry, new heights and weights only — colliders and
      // scatter wait for the commit, so dragging stays smooth
      const attr = v.mesh.geometry.attributes.position as THREE.BufferAttribute;
      (attr.array as Float32Array).set(pos);
      attr.needsUpdate = true;
      v.mesh.geometry.computeVertexNormals();
      return;
    }
    const idx: number[] = [];
    for (let j = 0; j < VN - 1; j++) for (let i = 0; i < VN - 1; i++) {
      const a = j * VN + i, b = a + 1, d = a + VN, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();

    if (!v.mesh) {
      const node = nodeMaterial('terrain-paint', { weights: v.tex, rock: v.rockTex });
      const mat = (node ?? new THREE.MeshStandardMaterial({
        roughness: 1, metalness: 0, transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      })) as THREE.MeshStandardMaterial;
      if (!node) mat.onBeforeCompile = (sh) => {
        sh.uniforms.uPaintW = { value: v.tex };
        sh.uniforms.uPaintR = { value: v.rockTex };
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vPW; varying vec2 vPUv; varying vec3 vPN;')
          .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvPW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvPUv = uv;\nvPN = normalize(mat3(modelMatrix) * normal);');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>
varying vec3 vPW; varying vec2 vPUv; varying vec3 vPN;
uniform sampler2D uPaintW; uniform sampler2D uPaintR;
${NOISE}
${PAINT_GLSL}`)
          .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec4 w = texture2D(uPaintW, vPUv);
  vec2 rk = texture2D(uPaintR, vPUv).rg;
  float total = w.r + w.g + w.b + w.a + rk.r;
  if (total < 0.02) discard;
  float dist = length(vPW - cameraPosition);
  float slope = 1.0 - clamp(vPN.y, 0.0, 1.0);
  vec3 col = vec3(0.0);
  col += paintSand(vPW.xz) * w.r;
  col += paintGrass(vPW.xz, dist) * w.g;
  col += paintEarth(vPW.xz) * w.b;
  col += paintStones(vPW.xz) * w.a;
  col += paintRock(vPW.xz, slope) * rk.r;
  diffuseColor.rgb = col / max(total, 0.001);
  diffuseColor.a = clamp(total, 0.0, 1.0);
}`);
      };
      v.mesh = new THREE.Mesh(geo, mat);
      v.mesh.receiveShadow = true;
      v.mesh.renderOrder = 2;
      v.mesh.matrixAutoUpdate = false;
      this.group.add(v.mesh);
    } else {
      v.mesh.geometry.dispose();
      v.mesh.geometry = geo;
    }
    this.colliderQueue.add(`${c.cx},${c.cz}`);
  }

  /** steep rock faces and big stones block like the walls they look like;
   * gentle slopes stay walkable/driving ground through heightAt alone */
  private buildColliders(c: PaintChunk): void {
    const shapes: (Segment | Circle)[] = [];
    const at = (gx: number, gz: number) => {
      const lx = gx - c.cx * CELLS, lz = gz - c.cz * CELLS;
      if (lx < 0 || lz < 0 || lx >= CELLS || lz >= CELLS) return this.field.heightAt((gx + 0.5) * CELL, (gz + 0.5) * CELL);
      return c.data[(lz * CELLS + lx) * (PAINT_SLOTS + 1) + PAINT_SLOTS];
    };
    // contour segments on cell edges where the rock jumps more than a step
    for (let lz = 0; lz < CELLS; lz++) for (let lx = 0; lx < CELLS; lx++) {
      const gx = c.cx * CELLS + lx, gz = c.cz * CELLS + lz;
      const h = at(gx, gz);
      if (h < 0.45) continue;
      for (const [dx, dz] of [[1, 0], [0, 1]] as const) {
        const hn = at(gx + dx, gz + dz);
        if (h - hn < 0.55) continue;
        const ex = (gx + (dx ? 1 : 0)) * CELL, ez = (gz + (dz ? 1 : 0)) * CELL;
        const mx = dx ? ex : ex + CELL / 2, mz = dz ? ez : ez + CELL / 2;
        shapes.push({
          x0: dx ? ex : gx * CELL, z0: dz ? ez : gz * CELL,
          x1: dx ? ex : (gx + 1) * CELL, z1: dz ? ez : (gz + 1) * CELL,
          top: this.terrain.baseHeightAt(mx, mz) + h,
        });
      }
    }
    // big scattered stones: the same deterministic scatter as the mesh
    for (const s of this.scatterStones(c)) {
      if (s.size < 0.55) continue;                    // small stones are walked over
      shapes.push({ x: s.x, z: s.z, r: s.size * 0.42, top: this.terrain.baseHeightAt(s.x, s.z) + s.size * 0.8 });
    }
    this.terrain.colliders.set(`paint:${c.cx},${c.cz}`, shapes);
  }

  /** where the stones of a chunk stand: seeded by cell, so every client
   * scatters the same stones and the colliders match the picture */
  private scatterStones(c: PaintChunk): { x: number; z: number; size: number; yaw: number }[] {
    const out: { x: number; z: number; size: number; yaw: number }[] = [];
    const step = 2;                                    // candidate every 2 m
    for (let gz = c.cz * CELLS; gz < (c.cz + 1) * CELLS; gz += step / CELL)
      for (let gx = c.cx * CELLS; gx < (c.cx + 1) * CELLS; gx += step / CELL) {
        const lx = gx - c.cx * CELLS, lz = gz - c.cz * CELLS;
        const i = (lz * CELLS + lx) * (PAINT_SLOTS + 1);
        const w = c.data[i + 3];
        if (w < 0.35) continue;
        const size01 = c.stone[(lz * CELLS + lx) * 2];
        const dens = c.stone[(lz * CELLS + lx) * 2 + 1];
        if (hash2(gx, gz, 1) > dens * w * 1.15) continue;
        const x = (gx + hash2(gx, gz, 2) * 3) * CELL;
        const z = (gz + hash2(gx, gz, 3) * 3) * CELL;
        out.push({ x, z, size: 0.18 + size01 * 1.5 * (0.55 + hash2(gx, gz, 4) * 0.9), yaw: hash2(gx, gz, 5) * Math.PI * 2 });
        if (out.length >= 700) return out;
      }
    return out;
  }

  private buildScatter(v: ChunkView, c: PaintChunk): void {
    v.scatterRev = c.rev;
    sharedScatter();
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pv = new THREE.Vector3();
    // stones
    const stones = this.scatterStones(c);
    if (v.stones) { this.group.remove(v.stones); v.stones.dispose(); v.stones = undefined; }
    if (stones.length) {
      const im = new THREE.InstancedMesh(stoneGeo!, stoneMat!, stones.length);
      stones.forEach((s, i) => {
        const y = this.terrain.baseHeightAt(s.x, s.z) + this.field.heightAt(s.x, s.z) + s.size * 0.22;
        e.set(0, s.yaw, 0); q.setFromEuler(e);
        sc.set(s.size, s.size * 0.8, s.size);
        m.compose(pv.set(s.x, y, s.z), q, sc);
        im.setMatrixAt(i, m);
      });
      im.castShadow = true; im.receiveShadow = true;
      im.instanceMatrix.needsUpdate = true;
      v.stones = im;
      this.group.add(im);
    }
    // grass tufts, denser where the grass weight is full, capped per chunk
    if (v.tufts) { this.group.remove(v.tufts); v.tufts.dispose(); v.tufts = undefined; }
    const tufts: [number, number, number][] = [];
    for (let gz = c.cz * CELLS; gz < (c.cz + 1) * CELLS && tufts.length < 1600; gz += 2)
      for (let gx = c.cx * CELLS; gx < (c.cx + 1) * CELLS && tufts.length < 1600; gx += 2) {
        const lx = gx - c.cx * CELLS, lz = gz - c.cz * CELLS;
        const w = c.data[(lz * CELLS + lx) * (PAINT_SLOTS + 1) + 1];
        if (w < 0.4 || hash2(gx, gz, 11) > w) continue;
        tufts.push([(gx + hash2(gx, gz, 12) * 2) * CELL, (gz + hash2(gx, gz, 13) * 2) * CELL, 0.7 + hash2(gx, gz, 14) * 0.9]);
      }
    if (tufts.length) {
      const im = new THREE.InstancedMesh(tuftGeo!, tuftMat!, tufts.length);
      tufts.forEach(([x, z, s], i) => {
        const y = this.terrain.baseHeightAt(x, z) + this.field.heightAt(x, z) + 0.02;
        e.set(0, hash2(x, z, 15) * Math.PI, 0); q.setFromEuler(e);
        m.compose(pv.set(x, y, z), q, sc.set(s, s, s));
        im.setMatrixAt(i, m);
      });
      im.receiveShadow = true;
      im.instanceMatrix.needsUpdate = true;
      v.tufts = im;
      this.group.add(im);
    }
  }
}
