import type { Colliders, Segment } from './colliders';
import * as THREE from 'three';
import { gltfLoader } from './gltf';
import { BASE, fetchJSON, worldUrl, type BuildingIndex } from './world';
import { relief, RELIEF_GLSL } from './relief';
import { releaseGeometry } from './release';
import { StreamQueue, streamScore } from './stream';
import { nodeMaterial } from './backend';

/**
 * One shared material for every building. Windows, shutters and doors are drawn in the
 * fragment shader from the wall UVs (metres along the wall, metres above ground), so the
 * geometry stays a few triangles per wall.
 *   color.a: the wall's side, classified at publish by pipeline/build_facades.py:
 *     255/255 street front (full windows, one ground-floor door), 221/255 commercial front
 *     (shopfront and sign band below, windows above), 187/255 back or courtyard (sparse smaller
 *     windows, no door), 128/255 blind or plain wall (no openings), 0 roof. Ashlar stone is
 *     the same code minus 25/255 (230 was already ashlar with windows).
 *   uv  = (metres along this wall edge, metres above ground)
 *   uv1 = (wall edge length, eave height above ground)
 */
let plasterTex: THREE.Texture | undefined;
/** Pebble-dash plaster (owner's photo IMG_4160), greyscale, 0.6 m tile: half of the buildings use it. */
function plaster(): THREE.Texture {
  if (!plasterTex) {
    plasterTex = new THREE.TextureLoader().load(worldUrl(`${import.meta.env.BASE_URL}textures/intonaco.jpg`));
    plasterTex.wrapS = plasterTex.wrapT = THREE.RepeatWrapping;
    plasterTex.colorSpace = THREE.NoColorSpace;
    plasterTex.anisotropy = 8;
  }
  return plasterTex;
}

export function buildingMaterial(night: { value: number } = { value: 0 }): THREE.MeshStandardMaterial {
  const node = nodeMaterial('buildings', { night, plaster, relief });
  if (node) return node as THREE.MeshStandardMaterial;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = night;
    sh.uniforms.uPlaster = { value: plaster() };
    sh.uniforms.uRelief = relief;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
#ifndef USE_UV1
attribute vec2 uv1;
#endif
varying vec2 vWall; varying vec2 vEdge; varying float vKind; varying vec3 vWPos2;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vWall = uv; vEdge = uv1; vKind = color.a;
vWPos2 = (modelMatrix * vec4(position, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vWall; varying vec2 vEdge; varying float vKind; varying vec3 vWPos2;
uniform float uNight; uniform sampler2D uPlaster;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
// relief (relief.ts): the height of the ashlar's joints or the plaster's pebbles, and how strong near the camera
float bH = 0.0, bK = 0.0;
${RELIEF_GLSL}`)
      .replace('#include <color_fragment>', `// vertex colours are stored as sRGB bytes: convert to linear here
diffuseColor.rgb *= pow(vColor.rgb, vec3(2.2));
diffuseColor.a = 1.0;
float wallRough = 0.0;
float kindCode = vKind * 255.0;
bool ashlar = abs(kindCode - 230.0) < 3.0 || abs(kindCode - 196.0) < 3.0
  || abs(kindCode - 162.0) < 3.0 || abs(kindCode - 103.0) < 3.0;
float baseCode = ashlar ? kindCode + 25.0 : kindCode;
bool commercial = abs(baseCode - 221.0) < 3.0;
bool backSide = abs(baseCode - 187.0) < 3.0;
bool frontSide = baseCode > 240.0 || commercial;
if (ashlar) {
  // exposed squared stone (trachyte): courses of blocks of varying length, recessed joints
  float course = floor(vWall.y / 0.42);
  float along = vWall.x + hash12(vec2(course, 3.0)) * 1.3;
  float blockLen = 0.75 + 0.45 * hash12(vec2(course, 7.0));
  float bi = floor(along / blockLen);
  float fx = fract(along / blockLen), fy = fract(vWall.y / 0.42);
  float joint = smoothstep(0.0, 0.035, min(fx, 1.0 - fx) * blockLen) * smoothstep(0.0, 0.05, min(fy, 1.0 - fy) * 0.42);
  float tone = 0.82 + 0.3 * hash12(vec2(bi, course)) + 0.06 * hash12(floor(vWall * 23.0));
  diffuseColor.rgb *= tone * mix(0.55, 1.0, joint);
  bH = joint * 0.8; bK = 2.0 * (1.0 - smoothstep(30.0, 90.0, length(vWPos2 - cameraPosition)));
}
if (vKind > 0.25 && !ashlar && hash12(vec2(vEdge.y * 13.1, 0.7)) < 0.5) {
  // rough pebble-dash plaster on half of the buildings (chosen by eave height: the same for every wall of a
  // building); the relief fades out with distance, where it would only shimmer
  float relief = clamp(1.0 + (texture2D(uPlaster, vWall / 0.6).r - 0.87) * 3.2, 0.55, 1.25);
  float far = smoothstep(40.0, 110.0, length(vWPos2 - cameraPosition));
  diffuseColor.rgb *= mix(relief, 1.0, far);
  bH = relief * 0.5; bK = 1.0 - smoothstep(20.0, 60.0, length(vWPos2 - cameraPosition));
}
if (vKind > 0.25) {
  // weathering: darker plinth, faint vertical streaks
  float h = vWall.y;
  diffuseColor.rgb *= mix(0.78, 1.0, smoothstep(0.0, 0.9, h));
  diffuseColor.rgb *= 0.96 + 0.04 * hash12(floor(vec2(vWall.x * 2.0, 0.0) + vWPos2.xz));
}
if (frontSide || backSide) {
  float L = vEdge.x, eave = vEdge.y;
  float cellW = 3.1, floorH = 3.0;
  float n = floor(L / cellW);
  if (n >= 1.0) {
    float off = (L - n * cellW) * 0.5;
    float u = vWall.x - off;
    float v = vWall.y;
    if (u > 0.0 && u < n * cellW && v > 0.0 && v < eave - 0.5) {
      float cellI = floor(u / cellW);
      float cx = fract(u / cellW);
      float fl = floor(v / floorH);
      float fy = fract(v / floorH);
      vec2 cellId = vec2(cellI, fl) + floor(vWPos2.xz * 0.05);
      float rnd = hash12(cellId + vEdge * 7.0);
      bool ground = fl < 0.5;
      // building-wide shutter colour: Carloforte green, sometimes brown or blue-grey
      float bh = hash12(floor(vWPos2.xz / 9.0) + vec2(eave));
      vec3 shutter = bh < 0.62 ? vec3(0.16, 0.33, 0.22) : (bh < 0.82 ? vec3(0.33, 0.22, 0.14) : vec3(0.28, 0.36, 0.42));
      bool doorCell = ground && frontSide && !commercial && cellI == floor(n * 0.5);
      if (commercial && ground) {
        // shopfront: wide glass with mullions under a plain sign band (no invented lettering;
        // named signs belong to hero models). The middle cell is the shop door.
        vec3 band = bh < 0.3 ? vec3(0.45, 0.16, 0.13) : (bh < 0.55 ? vec3(0.13, 0.32, 0.30)
          : (bh < 0.8 ? vec3(0.85, 0.78, 0.62) : vec3(0.16, 0.30, 0.20)));
        if (fy > 0.64 && fy < 0.88 && cx > 0.04 && cx < 0.96) {
          diffuseColor.rgb = band * (0.92 + 0.08 * step(0.5, fract(fy * 9.0)));
        } else if (fy > 0.02 && fy < 0.60 && cx > 0.07 && cx < 0.93) {
          bool mullion = min(min(abs(cx - 0.07), abs(cx - 0.93)), min(abs(cx - 0.36), abs(cx - 0.64))) < 0.016
            || fy < 0.05 || fy > 0.57;
          bool shopDoor = cellI == floor(n * 0.5) && cx > 0.36 && cx < 0.64;
          diffuseColor.rgb = mullion ? vec3(0.10, 0.11, 0.11)
            : mix(vec3(0.07, 0.10, 0.12), vec3(0.24, 0.30, 0.34), fy) * (shopDoor ? 0.75 : 1.0);
          wallRough = -0.6;
          totalEmissiveRadiance += vec3(1.0, 0.74, 0.45) * 0.35 * uNight * step(0.016, min(abs(cx - 0.36), abs(cx - 0.64)));
        } else if (fy >= 0.60 && fy <= 0.64 && cx > 0.04 && cx < 0.96) {
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.91, 0.86), 0.7);
        }
      } else if (doorCell) {
        // the one street door of this side; the other ground cells are windows with a sill
        if (cx > 0.36 && cx < 0.64 && fy > 0.01 && fy < 0.80) {
          float plank = step(0.5, fract(cx * 9.0));
          diffuseColor.rgb = shutter * (0.72 + 0.10 * plank);
          if (fy > 0.70) diffuseColor.rgb *= 0.8;   // transom shadow line
        } else if (cx > 0.325 && cx < 0.675 && fy > 0.0 && fy < 0.84) {
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.91, 0.86), 0.85);
        }
      } else if (!backSide || mod(cellI, 2.0) < 0.5) {
        // windows: full on a front, smaller and every other cell on a back, where the ground
        // floor gets a small high window and never a door
        float x0 = backSide ? 0.40 : 0.34, x1 = backSide ? 0.60 : 0.66;
        float y0 = ground ? (backSide ? 0.42 : 0.28) : 0.30, y1 = ground ? (backSide ? 0.75 : 0.80) : 0.82;
        bool inWin = cx > x0 && cx < x1 && fy > y0 && fy < y1;
        bool frame = cx > x0 - 0.035 && cx < x1 + 0.035 && fy > y0 - 0.04 && fy < y1 + 0.04;
        bool shutL = cx > x0 - 0.16 && cx <= x0 - 0.035 && fy > y0 && fy < y1;
        bool shutR = cx >= x1 + 0.035 && cx < x1 + 0.16 && fy > y0 && fy < y1;
        bool closed = rnd < (backSide ? 0.5 : 0.35);
        if (inWin) {
          if (closed) {
            float slat = step(0.5, fract(fy * 22.0));
            diffuseColor.rgb = shutter * (0.85 + 0.15 * slat);
          } else {
            diffuseColor.rgb = mix(vec3(0.05, 0.07, 0.09), vec3(0.18, 0.22, 0.26), fy);
            wallRough = -0.6;
            // at night some windows are lit: warm, a few cooler (TV), more on the ground floor
            float on = hash12(cellId * 1.7 + 3.1);
            if (on < (ground ? 0.55 : 0.38)) {
              vec3 lamp = hash12(cellId + 9.2) < 0.85 ? vec3(1.0, 0.72, 0.42) : vec3(0.7, 0.8, 1.0);
              totalEmissiveRadiance += lamp * lamp * (0.6 + 0.5 * fy) * 0.55 * uNight;
            }
          }
        } else if (frame) {
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.91, 0.86), 0.85);
        } else if ((shutL || shutR) && !closed && !backSide) {
          diffuseColor.rgb = shutter * (0.85 + 0.15 * step(0.5, fract(fy * 22.0)));
        }
      }
      // string course between floors
      if (!ground && fy < 0.06) diffuseColor.rgb *= 0.92;
    }
  }
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + wallRough, 0.15, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = reliefNormal(-vViewPosition, normal, bH, bK, faceDirection);   // outside any branch: it takes derivatives`);
  };
  return mat;
}

/** A ring in world x/z where generated buildings are hidden (models.ts modelHideBoxes): the building a
 * community model replaces, still in the published world until the next world release rebuilds it away. */
export type HideRing = [number, number][];

export function inHideRing(x: number, z: number, ring: HideRing): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

const inHide = (x: number, z: number, boxes: HideRing[]) => boxes.some((b) => inHideRing(x, z, b));

/** Drop the triangles whose centre lies in a hide ring (positions are chunk-local; offset is the chunk's
 * place in the world). Returns how many triangles were dropped. */
export function hideTriangles(geometry: THREE.BufferGeometry, offsetX: number, offsetZ: number, boxes: HideRing[]): number {
  const pos = geometry.getAttribute('position');
  if (!pos || !boxes.length) return 0;
  // indexed (building chunks) or plain triangle soup (hero facade meshes): a
  // replaced building lives in both, and hiding only the chunk left the hero
  // facade-detail mesh standing over the model (Bar Napoleone, 2026-12-12)
  const index = geometry.getIndex();
  const count = index ? index.count : pos.count;
  const at = (t: number) => (index ? index.getX(t) : t);
  const kept: number[] = [];
  let dropped = 0;
  for (let t = 0; t + 2 < count; t += 3) {
    const pts: [number, number][] = [];
    let cx = 0, cz = 0;
    for (let k = 0; k < 3; k++) {
      const i = at(t + k);
      const x = pos.getX(i) + offsetX, z = pos.getZ(i) + offsetZ;
      pts.push([x, z]); cx += x; cz += z;
    }
    // centroid inside, or most of the triangle's ground area inside: a long
    // triangle of the replaced building can cross the ring with its centroid
    // outside. Any-vertex/edge tests are too greedy: the attached neighbour
    // south of the Via Garibaldi bar shares the party wall, so its roof and
    // wall triangles touch the ring and the whole body vanished, leaving
    // floating balconies (owner photo 2026-12-14). Touching is not replaced.
    // But a triangle with every vertex inside the rings is wholly the
    // replaced building, even when its centroid falls in the diagonal gap
    // between the tiled hide boxes: the bar's north wall is one long
    // generated triangle whose ends sit in different boxes, and it stayed
    // as a beige diagonal strip across the salmon wall (owner photo
    // 2026-12-14). A neighbour only ever has some vertices inside.
    const hit = inHide(cx / 3, cz / 3, boxes) || hideAreaFraction(pts, boxes) > 0.5
      || pts.every(([x, z]) => inHide(x, z, boxes));
    if (hit) dropped++;
    else kept.push(at(t), at(t + 1), at(t + 2));
  }
  if (dropped) geometry.setIndex(kept);
  return dropped;
}

/** Fraction of a triangle's ground (x/z) area inside the hide rings. Rings are
 * rotated rectangles (convex), so Sutherland-Hodgman clipping is exact.
 * Vertical walls have no ground area and report 0: their centroid decides. */
export function hideAreaFraction(pts: [number, number][], boxes: HideRing[]): number {
  const area = (p: [number, number][]) => Math.abs(p.reduce((a, [x, z], i) => {
    const [nx, nz] = p[(i + 1) % p.length]; return a + x * nz - nx * z;
  }, 0)) / 2;
  const total = area(pts);
  if (total < 1e-6) return 0;
  let inside = 0;
  for (const ring of boxes) {
    const signed = ring.reduce((a, [x, z], i) => {
      const [nx, nz] = ring[(i + 1) % ring.length]; return a + x * nz - nx * z;
    }, 0);
    const sign = signed >= 0 ? 1 : -1;
    let poly = pts;
    for (let i = 0; i < ring.length && poly.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
      const cross = ([x, z]: [number, number]) => sign * ((bx - ax) * (z - az) - (bz - az) * (x - ax));
      const input = poly; poly = [];
      for (let j = 0; j < input.length; j++) {
        const cur = input[j], prv = input[j - 1 < 0 ? input.length - 1 : j - 1];
        const cc = cross(cur), pc = cross(prv);
        if (cc >= -1e-9) {
          if (pc < -1e-9) { const t = pc / (pc - cc); poly.push([prv[0] + t * (cur[0] - prv[0]), prv[1] + t * (cur[1] - prv[1])]); }
          poly.push(cur);
        } else if (pc >= -1e-9) {
          const t = pc / (pc - cc); poly.push([prv[0] + t * (cur[0] - prv[0]), prv[1] + t * (cur[1] - prv[1])]);
        }
      }
    }
    inside += area(poly);
  }
  return Math.min(1, inside / total);
}

/** Drop collision outline segments whose middle lies in a hide ring (the replaced building's outline). */
export function hideSegments(segs: Segment[], boxes: HideRing[]): Segment[] {
  if (!boxes.length) return segs;
  return segs.filter((s) => !inHide((s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2, boxes));
}

/**
 * Building chunks (1 km) streamed around the player: loaded within RADIUS m of the chunk centre (more when
 * flying high), unloaded and freed beyond RADIUS + 900 m.
 */
export class Buildings {
  group = new THREE.Group();
  static RADIUS = 1700;   // chunk centres: the town chunk and its neighbours, not half the island
  private loader = gltfLoader();
  private chunks = new Map<string, THREE.Object3D | 'loading'>();
  constructor(private index: BuildingIndex, private mat: THREE.Material) {}
  /** when set, each chunk's building outlines (collide/<chunk>.json) are solid while the chunk is loaded */
  colliders?: Colliders;
  /** where generated buildings give way to a community model (set from models.json before streaming) */
  hideBoxes: HideRing[] = [];
  private solid(key: string, on: boolean) {
    const c = this.colliders;
    if (!c) return;
    if (!on) { c.remove(`b:${key}`); return; }
    fetchJSON<{ p: number[]; t: number }[]>(worldUrl(`${BASE}collide/${key}.json`)).then((list) => {
      const segs: Segment[] = [];
      for (const b of list) {
        const n = b.p.length / 2;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          segs.push({ x0: b.p[i * 2] / 10, z0: b.p[i * 2 + 1] / 10, x1: b.p[j * 2] / 10, z1: b.p[j * 2 + 1] / 10, top: b.t });
        }
      }
      if (this.chunks.has(key)) c.set(`b:${key}`, hideSegments(segs, this.hideBoxes));
    }).catch(() => { /* no outlines for this chunk */ });
  }

  /** chunks arrive through the streaming queue (#308): nearest/in-view first, two at a time */
  readonly queue = new StreamQueue<THREE.Object3D>(2, 1, 4);

  /**
   * Stream the chunks around (x, z). `reach` caps the chunk-centre distance
   * asked for (the start asks only for the spawn's own chunk and its near
   * neighbours, so the game opens at once; the frame loop asks for the full
   * radius and the rest arrives in the background). Resolves when the chunks
   * within `reach` are in — the queue may still be fetching farther ones.
   */
  update(x: number, z: number, height = 0, view?: { x: number; z: number }, reach?: number): Promise<unknown> {
    const C = this.index.chunk, R = Math.min(reach ?? Infinity, Buildings.RADIUS + 3 * Math.max(height, 0));
    const tasks = [];
    const waits: Promise<unknown>[] = [];
    for (const c of this.index.chunks) {
      const key = `${c.x}_${c.y}`;
      const dx = (c.x + 0.5) * C - x, dz = -(c.y + 0.5) * C - z;
      const d = Math.hypot(dx, dz);
      const have = this.chunks.get(key);
      // the chunk the player stands in is always wanted, however far its centre
      const inside = x >= c.x * C && x < (c.x + 1) * C && z <= -c.y * C && z > -(c.y + 1) * C;
      if ((d < R || inside) && !have) {
        tasks.push({ key, score: streamScore(dx, dz, view), run: () => this.loadChunk(key, c) });
      } else if (d > Buildings.RADIUS + 3 * Math.max(height, 0) + 900 && have && have !== 'loading') {
        this.group.remove(have);
        have.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        this.chunks.delete(key);
        this.solid(key, false);
      }
    }
    const wanted = this.queue.want(tasks);
    for (const p of wanted.values()) waits.push(p);
    return Promise.all(waits);
  }

  private loadChunk(key: string, c: { x: number; y: number }): Promise<THREE.Object3D> {
    const C = this.index.chunk;
    this.chunks.set(key, 'loading');
    return this.loader.loadAsync(`${BASE}buildings/${key}.glb`).then((gltf) => {
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.material = this.mat; m.castShadow = true; m.receiveShadow = true;
          if (this.hideBoxes.length) hideTriangles(m.geometry, c.x * C, -c.y * C, this.hideBoxes);
        }
      });
      gltf.scene.position.set(c.x * C, 0, -c.y * C);
      gltf.scene.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });   // static: no per-frame matrix work
      this.chunks.set(key, gltf.scene);
      this.group.add(gltf.scene);
      this.solid(key, true);
      releaseGeometry(gltf.scene);   // cut where models stand: the copies go once on the card (release.ts)
      return gltf.scene;
    }).catch((e) => { this.chunks.delete(key); throw e; });
  }
}
