import * as THREE from 'three';
import { FADE_FAR_M, FADE_NEAR_M, ferryPoseAt } from './loop';
import { HB, HL } from './ship';

/**
 * The ferry's wake and bow wave: one flat ribbon of foam on the sea, nothing simulated.
 *
 * The trail is rebuilt from the same wall-clock pose everybody else uses (#363), sampled over
 * the last WAKE_S seconds: the stern's past positions are the centre line, the ribbon widens
 * and fades with age, and a foam texture (streaks, denser in the middle and along the two
 * arms of the V) does the rest. Because it is a pure function of the clock, a late joiner
 * sees the same wake as everybody else, already trailing behind her. The bow wave is two
 * short foam ribbons diverging from the bow shoulders plus a collar of foam at the stem,
 * only while she has way on forwards.
 *
 * Cost: one draw call, ~240 vertices rewritten per frame, no particles, no extra texture
 * beyond one small canvas. Docked she leaves nothing; manoeuvring she leaves a whisper;
 * at sea speed the V spreads for about WAKE_S seconds behind her and dissolves.
 */

export const WAKE_S = 48;                 // how long the foam lasts astern (s)
const ROWS = 21;                          // samples along the trail, denser near the stern
const COLS = [-1, -0.78, -0.55, -0.3, 0, 0.3, 0.55, 0.78, 1];
/** age of each trail sample (s): quadratic, so the young, bright foam is finely drawn */
export const WAKE_AGES: number[] = Array.from({ length: ROWS }, (_, i) => WAKE_S * Math.pow(i / (ROWS - 1), 1.35));

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** how much wake a speed (m/s) makes: nothing tied up, a whisper manoeuvring, full at sea */
export function wakeStrength(speed: number): number {
  return smooth(0.7, 6.5, Math.abs(speed));
}
/** bow wave only with way on forwards (longitudinal speed, m/s): reversing out makes none */
export function bowWaveStrength(longitudinal: number): number {
  return smooth(1.4, 6, longitudinal);
}
/**
 * Foam opacity at a point of the trail: across = -1..1 across the ribbon, age seconds astern,
 * speed the ship's speed when that foam was made. The middle is the churned prop wash, the
 * two bright arms at |across| ~ 0.74 are the V; everything dissolves with age.
 */
export function wakeAlpha(across: number, age: number, speed: number): number {
  const a = Math.abs(across);
  const churn = Math.exp(-Math.pow(across / 0.4, 2)) * 0.8;
  const arm = Math.exp(-Math.pow((a - 0.74) / 0.17, 2));
  const profile = Math.max(churn, arm) * (1 - smooth(0.86, 1, a));
  const fade = Math.pow(clamp01(1 - age / WAKE_S), 1.35);
  return 0.85 * wakeStrength(speed) * fade * profile;
}

/** foam streaks on a small canvas: u across the ribbon, v along it (young at v=0) */
function foamTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 512;
  const c = cv.getContext('2d')!;
  c.clearRect(0, 0, 256, 512);
  const across = c.createLinearGradient(0, 0, 256, 0);
  for (const [at, a] of [[0, 0], [0.07, 0.16], [0.13, 0.5], [0.25, 0.16], [0.5, 0.58], [0.75, 0.16], [0.87, 0.5], [0.93, 0.16], [1, 0]] as const)
    across.addColorStop(at, `rgba(255,255,255,${a})`);
  c.fillStyle = across;
  c.fillRect(0, 0, 256, 512);
  c.globalCompositeOperation = 'destination-in';
  const along = c.createLinearGradient(0, 0, 0, 512);
  along.addColorStop(0, 'rgba(255,255,255,0.85)');
  along.addColorStop(0.45, 'rgba(255,255,255,0.42)');
  along.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = along;
  c.fillRect(0, 0, 256, 512);
  c.globalCompositeOperation = 'source-over';
  // deterministic pseudo-random, so every client draws the same foam
  let seed = 363;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 2600; i++) {
    // denser in the middle and along the arms, sparse at the edges
    const pick = rnd();
    const u = pick < 0.45 ? 0.5 + (rnd() - 0.5) * 0.34
      : pick < 0.85 ? (rnd() < 0.5 ? 0.13 : 0.87) + (rnd() - 0.5) * 0.14
      : rnd();
    const v = rnd();
    const len = 6 + rnd() * 30, w = 1 + rnd() * 3.2;
    const alpha = (0.12 + rnd() * 0.42) * (1 - v * 0.55);
    c.fillStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
    c.beginPath();
    c.ellipse(u * 256, v * 512, w, len, (rnd() - 0.5) * 0.35, 0, Math.PI * 2);
    c.fill();
  }
  // faint transverse wavelets, the crests astern catching the light
  for (let y = 8; y < 512; y += 22 + rnd() * 14) {
    c.strokeStyle = `rgba(255,255,255,${(0.1 * (1 - y / 512)).toFixed(3)})`;
    c.lineWidth = 1.6;
    c.beginPath();
    for (let x = 20; x <= 236; x += 12)
      c.lineTo(x, y + Math.sin(x / 34 + y) * 2.5 + Math.abs(x - 128) * 0.055);
    c.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** bow-wave centre lines in ship frame (x across, z along, bow +z): the two diverging arms
 *  from the shoulders, and the foam collar round the stem */
const BOW_ARMS: [number, number][][] = [1, -1].map((s) =>
  [[6.6, 36.8], [8.6, 33], [10.7, 27.5], [13.1, 19.5], [15.9, 10.5], [18.8, 0.5], [21.2, -10], [23.8, -24], [26.5, -40]]
    .map(([x, z]) => [s * x, z] as [number, number]));
const BOW_COLLAR: [number, number][] =
  [-7, -5, -2.5, 0, 2.5, 5, 7].map((x) => [x, HL + 0.7 - Math.pow(x / 7, 2) * 2.6] as [number, number]);

export class FerryWake {
  readonly mesh: THREE.Mesh;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly mat: THREE.MeshBasicMaterial;
  private lastKey = '';
  private lastTrail = -Infinity;
  private trailAlpha = 0;
  private lastPose: { epoch: number; x: number; z: number } | null = null;

  constructor() {
    const trailVerts = ROWS * COLS.length;
    const bowVerts = (BOW_ARMS[0].length * 2) * 2 + BOW_COLLAR.length * 2;
    const n = trailVerts + bowVerts;
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 4);
    const uv = new Float32Array(n * 2);
    const idx: number[] = [];
    const strip = (rows: number, cols: number, base: number) => {
      for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
        const a = base + r * cols + c;
        idx.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
      }
    };
    strip(ROWS, COLS.length, 0);
    let base = trailVerts;
    for (const arm of BOW_ARMS) { strip(arm.length, 2, base); base += arm.length * 2; }
    strip(BOW_COLLAR.length, 2, base);
    // uv is fixed: across the ribbon, and age along it
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS.length; c++) {
      const i = r * COLS.length + c;
      uv[i * 2] = (COLS[c] + 1) / 2;
      uv[i * 2 + 1] = 1 - WAKE_AGES[r] / WAKE_S;
    }
    for (let i = trailVerts; i < n; i++) { uv[i * 2] = i % 2; uv[i * 2 + 1] = 0.88; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.mat = new THREE.MeshBasicMaterial({
      map: foamTexture(), transparent: true, depthWrite: false,
      vertexColors: true, side: THREE.DoubleSide, fog: true,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.name = 'ferry-wake';
    this.mesh.frustumCulled = false;      // it trails far behind her; the bounds would lie
    this.mesh.renderOrder = 3;            // over the sea (renderOrder 2), under everything solid
  }

  /**
   * Redraw for wall-clock moment `epochS`, as seen from (viewerX, viewerZ) — the foam fades
   * into the haze with distance exactly like the ship — and `night` 0..1 dims it after dark.
   */
  update(epochS: number, viewerX: number, viewerZ: number, night = 0): void {
    const key = `${epochS.toFixed(3)}|${viewerX.toFixed(0)}|${viewerZ.toFixed(0)}|${night.toFixed(2)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    const tone = 1 - night * 0.72;
    this.mat.color.setScalar(tone);

    let maxAlpha = 0;
    // the trail is rebuilt at ~12 Hz (it changes slowly; the bow wave below follows every
    // frame), so the per-frame cost on a phone is a few dozen vertices, not the whole ribbon
    const redoTrail = Math.abs(epochS - this.lastTrail) >= 0.08;
    if (redoTrail) {
    this.lastTrail = epochS;
    this.trailAlpha = 0;
    // the trail: the stern's past positions, widening and dissolving with age
    const centres: { x: number; z: number; yaw: number }[] = [];
    for (const age of WAKE_AGES) {
      const p = ferryPoseAt(epochS - age);
      const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
      centres.push({ x: p.x - s * (HL - 2), z: p.z - c * (HL - 2), yaw: p.yaw });
    }
    for (let r = 0; r < ROWS; r++) {
      const age = WAKE_AGES[r], ctr = centres[r];
      // her speed when this foam was made, from the neighbouring samples
      const a = centres[Math.max(0, r - 1)], b = centres[Math.min(ROWS - 1, r + 1)];
      const dt = WAKE_AGES[Math.min(ROWS - 1, r + 1)] - WAKE_AGES[Math.max(0, r - 1)] || 1;
      const speed = Math.hypot(a.x - b.x, a.z - b.z) / dt;
      const half = HB + 0.4 + Math.min(17, age * (0.3 + 0.035 * speed));
      const sx = Math.cos(ctr.yaw), sz = -Math.sin(ctr.yaw);   // ship's side direction
      const dist = Math.hypot(viewerX - ctr.x, viewerZ - ctr.z);
      const haze = 1 - smooth(FADE_NEAR_M, FADE_FAR_M, dist);
      for (let c = 0; c < COLS.length; c++) {
        const u = COLS[c], i = r * COLS.length + c;
        // a whisper of height: low crests along the arms, so it reads as waves, not paint
        const crest = 0.035 * wakeStrength(speed) * Math.exp(-Math.pow((Math.abs(u) - 0.74) / 0.2, 2))
          * (0.5 + 0.5 * Math.sin(age * 2.1 - Math.abs(u) * 3)) * (1 - age / WAKE_S);
        this.pos[i * 3] = ctr.x + sx * u * half;
        this.pos[i * 3 + 1] = 0.09 + crest;
        this.pos[i * 3 + 2] = ctr.z + sz * u * half;
        this.col[i * 4] = this.col[i * 4 + 1] = this.col[i * 4 + 2] = 1;
        this.col[i * 4 + 3] = wakeAlpha(u, age, speed) * haze;
        if (this.col[i * 4 + 3] > this.trailAlpha) this.trailAlpha = this.col[i * 4 + 3];
      }
    }
    }
    maxAlpha = this.trailAlpha;

    // the bow wave, from her present pose and forward speed
    const now = ferryPoseAt(epochS);
    // forward speed from the previous frame's pose when there is one (no second pose call)
    const prev = this.lastPose, dtPose = prev ? epochS - prev.epoch : 0;
    const before = prev && dtPose > 0.001 && dtPose < 0.5 ? prev : ferryPoseAt(epochS - 1.5);
    const span = prev && dtPose > 0.001 && dtPose < 0.5 ? dtPose : 1.5;
    const vx = (now.x - before.x) / span, vz = (now.z - before.z) / span;
    this.lastPose = { epoch: epochS, x: now.x, z: now.z };
    const bowX = Math.sin(now.yaw), bowZ = Math.cos(now.yaw);
    const longitudinal = vx * bowX + vz * bowZ;
    const bowK = bowWaveStrength(longitudinal)
      * (1 - smooth(FADE_NEAR_M, FADE_FAR_M, Math.hypot(viewerX - now.x, viewerZ - now.z)));
    const sideX = Math.cos(now.yaw), sideZ = -Math.sin(now.yaw);
    let v = ROWS * COLS.length;
    const ribbon = (line: [number, number][], width: (t: number) => number, alpha: (t: number) => number) => {
      for (let r = 0; r < line.length; r++) {
        const t = r / (line.length - 1);
        const [lx, lz] = line[r];
        const [px, pz] = line[Math.max(0, r - 1)], [qx, qz] = line[Math.min(line.length - 1, r + 1)];
        let dx = qx - px, dz = qz - pz;
        const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        for (const s of [-1, 1]) {
          const ox = lx + -dz * s * width(t) / 2, oz = lz + dx * s * width(t) / 2;
          this.pos[v * 3] = now.x + ox * sideX + oz * bowX;
          this.pos[v * 3 + 1] = 0.1 + 0.05 * bowK * (1 - t);
          this.pos[v * 3 + 2] = now.z + ox * sideZ + oz * bowZ;
          this.col[v * 4] = this.col[v * 4 + 1] = this.col[v * 4 + 2] = 1;
          this.col[v * 4 + 3] = alpha(t) * bowK;
          if (this.col[v * 4 + 3] > maxAlpha) maxAlpha = this.col[v * 4 + 3];
          v++;
        }
      }
    };
    for (const arm of BOW_ARMS)
      ribbon(arm, (t) => 2.1 + t * 2.8, (t) => 0.8 * Math.pow(1 - t, 1.3) + 0.06);
    ribbon(BOW_COLLAR, () => 2.3, (t) => 0.75 * Math.sin(Math.PI * Math.min(1, Math.max(0, t))));

    const g = this.mesh.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    this.mesh.visible = maxAlpha > 0.004;   // docked and settled: no foam, no draw call
  }
}
