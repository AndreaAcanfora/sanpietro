import * as THREE from 'three';
import { nodeMaterial, type GameRenderer } from './backend';
/** The GLSL Sky and the node SkyMesh adapter share this uniform shape (webgpu.ts). */
export type SkyLike = THREE.Mesh & { material: THREE.Material & { uniforms: Record<string, { value: any }> } };
import { cycleAt, EL_DAY, EL_NIGHT, sunMarks, type Phase, type SunMarks } from './cycle';
import { gameSun, romeNow } from './sun';
import { gltfLoader } from './gltf';
import { BASE, countedRecords, fetchJSON, fetchParsed, worldUrl } from './world';

const LAT = 39.14; // Carloforte

/** Value at sun elevation `el` (degrees) from keyframes [elevation, value]. */
function keyed<T>(el: number, keys: [number, T][], mix: (a: T, b: T, t: number) => T): T {
  if (el <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (el <= keys[i][0]) {
      const t = (el - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]);
      return mix(keys[i - 1][1], keys[i][1], t);
    }
  }
  return keys[keys.length - 1][1];
}
const mixColor = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, t);
const MOON_DIR = new THREE.Vector3(0.45, 0.62, 0.64).normalize();
const SUN_LOW = new THREE.Color(0xff9550), SUN_HIGH = new THREE.Color(0xfff1dc);
const HEMI_GROUND_NIGHT = new THREE.Color(0x1b1a22), HEMI_GROUND_DAY = new THREE.Color(0x9a8a6f);
const smooth = (a: number, b: number, x: number) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const C = (h: number) => new THREE.Color(h);

const HORIZON: [number, THREE.Color][] = [[-14, C(0x070b16)], [-7, C(0x1d2740)], [-2, C(0x7a5e62)], [2, C(0xe0a27c)], [8, C(0xe3c3a4)], [18, C(0xb7cad8)]];
const HEMI_SKY: [number, THREE.Color][] = [[-12, C(0x30406a)], [-3, C(0x5a5f86)], [4, C(0xf0c4a0)], [15, C(0xcfe3f5)]];

export interface Clock { year: number; month: number; day: number; hours: number }

/**
 * Time of day: the game's cycle (cycle.ts: an hour of day, ten minutes of sunset, an hour of night, ten minutes of
 * dawn, the same for everybody) or a fixed hour; the game's sun at that hour (sun.ts, gameSun: the equinox's, up due
 * east and down due west), sky, fog, sun/moon light, stars, exposure, and a
 * shared `night` uniform (0 day .. 1 night) that switches on windows, street lamps and the
 * lighthouse.
 */
export class DayNight {
  clock: Clock;
  /** the hour follows the game's cycle (cycle.ts); when off, it is fixed or runs at `speed` */
  cycle = true;
  speed = 1;               // game seconds per real second, with the cycle off
  /** the clock the cycle follows (tests replace it) */
  now = () => Date.now();
  /** where the cycle is (with the cycle off: from the sun) */
  phase: Phase = 'day';
  private marks: SunMarks = sunMarks();
  readonly night = { value: 0 };
  /** street lights: switch on when the sun goes LAMPS_ON degrees below the horizon (dusk), off at dawn, with a
   * short warm-up; separate from `night` (which follows the sky) so lamps are either on or off */
  readonly lamps = { value: 0 };
  static LAMPS_ON = -1.5;
  readonly sunDir = new THREE.Vector3();
  readonly lightDir = new THREE.Vector3();
  readonly horizon = new THREE.Color();
  elevation = 0;
  /** 0 .. 1 with the sun on the horizon: the sunset's and the dawn's colours */
  glow = 0;
  private stars: THREE.Points;
  private lighthouse?: { sprite: THREE.Sprite; mat: THREE.SpriteMaterial };

  constructor(private scene: THREE.Scene, private sky: SkyLike, private sun: THREE.DirectionalLight, private hemi: THREE.HemisphereLight,
    private renderer: GameRenderer, private fog: THREE.FogExp2, start?: Partial<Clock>) {
    this.clock = { ...romeNow(), ...start };
    if (start?.hours !== undefined) this.cycle = false;
    // stars: fixed random points on a big sphere that follows the camera
    const n = 2600, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    let s = 12345;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      pos.set([r * Math.cos(a) * 12000, Math.abs(u) * 12000 - 600, r * Math.sin(a) * 12000], i * 3);
      const b = 0.35 + 0.65 * Math.pow(rnd(), 3);
      col.set([b, b, b * (0.9 + 0.2 * rnd())], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true,
      depthWrite: false, fog: false, opacity: 0 }));
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -1;
    scene.add(this.stars);
  }

  /** Flashing light on top of the Capo Sandalo lighthouse (pattern is illustrative, not the official one). */
  addLighthouse(x: number, y: number, z: number) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,240,1)');
    grd.addColorStop(0.25, 'rgba(255,240,200,0.6)');
    grd.addColorStop(1, 'rgba(255,230,180,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 64, 64);
    const mat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false,
      sizeAttenuation: false, fog: false, transparent: true });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.setScalar(0.06);
    sprite.position.set(x, y, z);
    this.scene.add(sprite);
    this.lighthouse = { sprite, mat };
  }

  get label(): string {
    const h = Math.floor(this.clock.hours), m = Math.floor((this.clock.hours - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  setHours(h: number) { this.clock.hours = ((h % 24) + 24) % 24; }

  /** the hour of the cycle now */
  private followCycle() {
    const c = cycleAt(this.now(), this.marks);
    this.clock.hours = c.hours;
    this.phase = c.phase;
  }

  update(dt: number, t: number, camera: THREE.Camera) {
    if (this.cycle) this.followCycle();
    else this.setHours(this.clock.hours + (dt * this.speed) / 3600);
    const hours = this.clock.hours;
    const { elevation, azimuth } = gameSun(hours, LAT);
    const el = (elevation * 180) / Math.PI;
    this.elevation = el;
    if (!this.cycle) this.phase = el >= EL_DAY ? 'day' : el <= EL_NIGHT ? 'night' : hours < 12 ? 'dawn' : 'dusk';
    this.sunDir.set(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation));

    const light = smooth(-4, 6, el);
    const night = 1 - smooth(-7, 1, el);
    this.night.value = night;
    const want = el < DayNight.LAMPS_ON ? 1 : 0;
    this.lamps.value += THREE.MathUtils.clamp(want - this.lamps.value, -dt * 0.8, dt * 0.8);

    // sky shader: it goes black once its sun is 2.3 degrees down, where the real sky still glows and then turns deep
    // blue for half an hour: below 1 degree it gets a sun that sinks a quarter as fast, down 2.4 degrees at -11
    const u = this.sky.material.uniforms;
    const skyEl = (Math.PI / 180) * (el >= 1 ? el : 1 + (el - 1) * (3.4 / 12));
    u.sunPosition.value.set(Math.sin(azimuth) * Math.cos(skyEl), Math.sin(skyEl), -Math.cos(azimuth) * Math.cos(skyEl));
    // with the sun on the horizon (sunset, dawn) the air scatters more and the sky turns orange and red about it
    const glow = 1 - smooth(0, 7, Math.abs(el - 0.5));
    this.glow = glow;
    u.rayleigh.value = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.6, 1.4, light), 2.6, glow);
    u.turbidity.value = THREE.MathUtils.lerp(THREE.MathUtils.lerp(2, 4, light), 9, glow);
    u.mieCoefficient.value = THREE.MathUtils.lerp(0.004, 0.009, glow);
    u.mieDirectionalG.value = THREE.MathUtils.lerp(0.82, 0.9, glow);
    this.horizon.copy(keyed(el, HORIZON, mixColor));
    this.fog.color.copy(this.horizon);
    this.fog.density = THREE.MathUtils.lerp(0.00011, 0.000085, light);

    // the directional light is the sun by day, the moon (cool, dim, from the south-east) by night
    const sunI = 2.4 * smooth(-1, 8, el);
    const moonI = 0.32 * night;
    if (sunI >= moonI) {
      this.lightDir.copy(this.sunDir);
      this.sun.color.copy(SUN_LOW).lerp(SUN_HIGH, smooth(0, 25, el));
      this.sun.intensity = sunI;
    } else {
      this.lightDir.copy(MOON_DIR);
      this.sun.color.set(0x9fb4e8);
      this.sun.intensity = moonI;
    }
    // shadows fade out with the light that casts them (a dim sun at dusk, a faint moon): their strength, not
    // castShadow. Turning castShadow off and on changed the shader of every lit material in the scene: at each dusk
    // and dawn all of them were compiled again in one frame (57 programs, measured), the game stopped for a moment
    this.sun.shadow.intensity = smooth(0.18, 0.32, this.sun.intensity);
    this.hemi.color.copy(keyed(el, HEMI_SKY, mixColor));
    this.hemi.groundColor.copy(HEMI_GROUND_NIGHT).lerp(HEMI_GROUND_DAY, light);
    this.hemi.intensity = THREE.MathUtils.lerp(0.28, 2.1, smooth(-8, 12, el));
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(1.0, 1.7, night);

    // stars follow the camera and fade in after dusk
    this.stars.position.copy(camera.position);
    const starOpacity = smooth(4, 11, -el) * 0.95;
    (this.stars.material as THREE.PointsMaterial).opacity = starOpacity;
    this.stars.visible = starOpacity > 0.01;
    this.sky.visible = true;

    if (this.lighthouse) {
      // group of 2 flashes every 10 s
      const p = t % 10;
      const flash = Math.max(Math.exp(-((p - 0.4) ** 2) / 0.02), Math.exp(-((p - 1.6) ** 2) / 0.02));
      this.lighthouse.mat.opacity = night * (0.15 + 0.85 * flash);
      this.lighthouse.sprite.scale.setScalar(0.03 + 0.05 * flash);
    }
  }
}

/** Generic (generated) lamp poles that stood in the Corso Cavour carriageway /
 * scooter parking along the Bar Napoleone-Pizzeria Partenope frontage and the
 * Via Garibaldi / Via Porcile mouths (owner screenshots 2026-12-12: "il palo in
 * mezzo alla strada continua a esserci... forse viene generato"). Audited
 * 2026-12-12 against every lamp source: hero props and the palazzo/partenope
 * model lamps all stand on the sidewalk, but lamps.bin poles 1244
 * (3454.97, -735.56) and 1245 (3464.71, -756.28) survived just past the slanted
 * kerb north of Partenope, in the parking/carriageway. Circles along the
 * carriageway (kerb + 6 m in the Partenope frame, local x -50..40) plus the
 * two exact poles keep any regenerated pole out of the road, the parking bay
 * and the zebra mouths, without touching the sidewalk-corner model lamps. */
export const NAPOLEONE_LAMP_EXCLUSIONS: { x: number; z: number; r: number }[] = [
  { x: 3454.97, z: -735.56, r: 3 }, { x: 3464.71, z: -756.28, r: 3 },
  // generated poles standing in the side streets themselves (scene audit 2026-12-12):
  // 235 in Via Garibaldi's sanpietrini, 281 at Via Porcile's mouth edge
  { x: 3420.48, z: -680.09, r: 3 }, { x: 3435.3, z: -710.28, r: 3 },
  { x: 3434.97, z: -666.57, r: 3 },  // pole 1491, carriageway south of Garibaldi mouth (audit 2026-12-13)
  { x: 3431.2, z: -667.2, r: 7 }, { x: 3435.2, z: -676.4, r: 7 },
  { x: 3439.3, z: -685.6, r: 7 }, { x: 3443.3, z: -694.8, r: 7 },
  { x: 3447.3, z: -704.0, r: 7 }, { x: 3451.4, z: -713.2, r: 7 },
  { x: 3455.4, z: -722.4, r: 7 }, { x: 3459.5, z: -731.6, r: 7 },
  { x: 3463.5, z: -740.7, r: 7 }, { x: 3467.5, z: -749.9, r: 7 },
];

export interface IslandLamps {
  group: THREE.Group;
  /** x, z, y (ground) per lamp, in the order of the instances */
  pos: Float32Array;
  pole: THREE.InstancedMesh;
  head: THREE.InstancedMesh;
  yaw: Float32Array;
  /** 1: a lantern on a facade (lamp_walls.json), its place the bracket's plate on the wall; 0: a pole */
  wall: Uint8Array;
  /** the lanterns' bar above the street, and the arm from the wall to the lantern (m) */
  lantern: { height: number; arm: number };
  set(i: number, x: number, y: number, z: number, yaw: number, visible: boolean): void;
  /** knocked over by a car (#342): tilt towards (dx, dz) by angle, head dark; angle 0 stands it back up */
  setTilt(i: number, dx: number, dz: number, angle: number): void;
  /** the lamps drawn around the camera, each in the detail its distance calls for (pickLamps): every frame, it
   * does the work only when the camera has moved a few metres or a lamp was moved */
  update(x: number, y: number, z: number): void;
}

/** a wall lantern's full model within this distance of the camera (m), its light copy up to LANTERN_FAR, nothing
 * farther (a lantern half a metre tall is a pixel or two at 400 m); poles and their heads up to POLE_FAR */
export const LANTERN_NEAR = 50, LANTERN_FAR = 400, POLE_FAR = 1200;

/**
 * Which lamps to draw from (x, y, z), and how: `poles` (a pole and its head), `near` (a wall lantern's full model),
 * `far` (its light copy). Hidden lamps and the ones too far are left out. `walls`: the lanterns are there (without
 * them every lamp is a pole).
 */
export function pickLamps(pos: Float32Array, wall: Uint8Array, shown: Uint8Array, walls: boolean, x: number, y: number, z: number,
  out: { poles: number[]; near: number[]; far: number[] } = { poles: [], near: [], far: [] }) {
  out.poles.length = 0; out.near.length = 0; out.far.length = 0;
  const n = pos.length / 3;
  for (let i = 0; i < n; i++) {
    if (!shown[i]) continue;
    const d = Math.hypot(pos[i * 3] - x, pos[i * 3 + 2] - y, pos[i * 3 + 1] - z);
    if (walls && wall[i]) {
      if (d < LANTERN_NEAR) out.near.push(i);
      else if (d < LANTERN_FAR) out.far.push(i);
    } else if (d < POLE_FAR) out.poles.push(i);
  }
  return out;
}

/** where a lamp's light is: on top of its pole, or in its lantern on the wall */
export function lampLight(l: IslandLamps, i: number, out: THREE.Vector3): THREE.Vector3 {
  const x = l.pos[i * 3], z = l.pos[i * 3 + 1], y = l.pos[i * 3 + 2], a = l.yaw[i];
  if (l.wall[i]) return out.set(x - l.lantern.arm * Math.sin(a), y + l.lantern.height + 0.3, z - l.lantern.arm * Math.cos(a));
  return out.set(x + 0.25 * Math.cos(a), y + 4.85, z - 0.25 * Math.sin(a));
}

/** the instanced parts of a library asset (one per material), lamp glass glowing with `night` */
async function instancedAsset(name: string, n: number, night: { value: number }): Promise<THREE.InstancedMesh[]> {
  const gltf = await gltfLoader().loadAsync(`${BASE}library/${name}.glb`);
  gltf.scene.updateMatrixWorld(true);
  const out: THREE.InstancedMesh[] = [];
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const base = m.material as THREE.MeshStandardMaterial;
    let mat: THREE.Material = base;
    if (base.name === 'lamp_light') {
      base.emissive = new THREE.Color(0xffc27a);
      mat = nodeMaterial('lamp-glass', { base, night, gain: 4.0, tint: [1.0, 0.76, 0.48] }) ?? base;
      if (mat === base) base.onBeforeCompile = (sh) => {
        sh.uniforms.uNight = night;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vec3(1.0, 0.76, 0.48) * 4.0 * uNight;');
      };
    }
    const mesh = new THREE.InstancedMesh(m.geometry.clone().applyMatrix4(m.matrixWorld), mat, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    out.push(mesh);
  });
  return out;
}

/** Street lamps: instanced poles and heads; the heads glow with the `lamps` uniform. In the old town and the
 * narrow streets (lamp_walls.json) they are lanterns on brackets on the facades (library lamp_wall_lantern).
 * Each one can be moved or hidden by the editor (set).
 *
 * Drawn by distance from the camera (update, pickLamps): the lanterns' full model near, their light copy
 * (lamp_wall_lantern_lo) farther, none beyond; poles up to 1.2 km. Each mesh holds only the lamps it draws. Before, every
 * mesh held all 2338 lamps island-wide, the ones of the other kind shrunk to nothing: the 161 lanterns' full model
 * was drawn 2338 times, 4.25 million triangles every frame wherever the camera was, about two thirds of all the
 * triangles the game drew. */
export async function loadLamps(lamps: { value: number }, exclusions: { x: number; z: number; r: number }[] = []): Promise<IslandLamps> {
  const group = new THREE.Group();
  // countedRecords inside the parse: a truncated lamps.bin is retried by fetchBuffer, and a
  // body that never arrives whole throws here instead of a DataView RangeError (deploy window)
  const all = await fetchParsed(worldUrl(`${BASE}lamps.bin`),
    (buf) => new Float32Array(buf, 4, countedRecords(buf, 12, 'lamps.bin') * 3), {}, { minBytes: 4 });
  const walls = await fetchJSON(worldUrl(`${BASE}lamp_walls.json`)).catch(() => null) as
    { height: number; arm: number; asset: string; lamps: [number, number][];
      heads?: [number, number][]; hidden?: number[] } | null;
  const wallYaw = new Map<number, number>(walls?.lamps ?? []);
  const headYaw = new Map<number, number>(walls?.heads ?? []);   // heads turned to the road (build_lamps.py)
  const suppressed = new Set(walls?.hidden ?? []);               // generic poles duplicating a hero lamp
  const keep: number[] = [], keptWall: number[] = [], keptYaw: number[] = [];
  for (let i = 0; i < all.length; i += 3) {
    if (suppressed.has(i / 3)) continue;
    if (exclusions.some((e) => Math.hypot(all[i] - e.x, all[i + 1] - e.z) < e.r)) continue;
    keep.push(all[i], all[i + 1], all[i + 2]);
    const wy = wallYaw.get(i / 3);
    keptWall.push(wy === undefined ? 0 : 1);
    keptYaw.push(wy ?? headYaw.get(i / 3) ?? (all[i] * 0.37 + all[i + 1] * 0.11) % 6.283);
  }
  const f = new Float32Array(keep);
  const n = f.length / 3;
  const wall = new Uint8Array(keptWall);
  const lantern = { height: walls?.height ?? 3.7, arm: walls?.arm ?? 0.7 };
  const nWall = wall.reduce((a, w) => a + w, 0);
  const lanterns = nWall ? await instancedAsset(walls!.asset, nWall, lamps).catch(() => []) : [];
  // the light copy for the lanterns farther away; the full model again if there is none
  const lanternsFar = lanterns.length ? await instancedAsset(`${walls!.asset}_lo`, nWall, lamps).catch(() => []) : [];
  const far = lanternsFar.length ? lanternsFar : lanterns.map((l) => new THREE.InstancedMesh(l.geometry, l.material, nWall));
  const poleGeo = new THREE.CylinderGeometry(0.06, 0.09, 5, 6);
  poleGeo.translate(0, 2.5, 0);
  const headGeo = new THREE.BoxGeometry(0.5, 0.16, 0.28);
  headGeo.translate(0.25, 5.05, 0);
  const pole = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x3b3d40, roughness: 0.6, metalness: 0.5 }), n);
  const headBase = new THREE.MeshStandardMaterial({ color: 0x2c2c2c, emissive: 0xffc27a, emissiveIntensity: 0 });
  const headMat = nodeMaterial('lamp-head', { base: headBase, night: lamps }) ?? headBase;
  if (headMat === headBase) headBase.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = lamps;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      // a knocked-over lamp's head is dark: its instance colour is black (#342)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vec3(1.0, 0.76, 0.48) * 6.0 * uNight'
        + ' * vColor.rgb;');   // vColor is the instance colour (set below, before first draw)
  };
  const head = new THREE.InstancedMesh(headGeo, headMat, n);
  head.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
  const yaw = new Float32Array(keptYaw);
  const shown = new Uint8Array(n).fill(1);
  const hasWalls = lanterns.length > 0;
  // without the lanterns every lamp is a pole
  const wallOut = hasWalls ? wall : new Uint8Array(n);
  let dirty = true, lastX = Infinity, lastY = Infinity, lastZ = Infinity;
  const set = (i: number, x: number, y: number, z: number, a: number, visible: boolean) => {
    f[i * 3] = x; f[i * 3 + 1] = z; f[i * 3 + 2] = y; yaw[i] = a;
    shown[i] = visible ? 1 : 0;
    dirty = true;
  };
  const tilts = new Map<number, { dx: number; dz: number; angle: number }>();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), qt = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const axis = new THREE.Vector3();
  const at = new THREE.Vector3();
  const picked = { poles: [] as number[], near: [] as number[], far: [] as number[] };
  // the lamps of a list into the first instances of these meshes, dy above the ground
  const place = (meshes: THREE.InstancedMesh[], list: number[], dy: number) => {
    for (let j = 0; j < list.length; j++) {
      const i = list[j];
      q.setFromAxisAngle(up, yaw[i]);
      const tilt = dy === -0.1 ? tilts.get(i) : undefined;   // poles only, not wall lanterns
      if (tilt && tilt.angle > 0.001) {
        // pivot at the base, top falling towards (dx, dz)
        qt.setFromAxisAngle(axis.set(tilt.dz, 0, -tilt.dx).normalize(), tilt.angle);
        q.premultiply(qt);
      }
      m.compose(at.set(f[i * 3], f[i * 3 + 2] + dy, f[i * 3 + 1]), q, one);
      for (const mesh of meshes) mesh.setMatrixAt(j, m);
      if (meshes.includes(head)) {
        const dark = tilt && tilt.angle > 0.25 ? 0.02 : 1;
        head.instanceColor!.setXYZ(j, dark, dark, dark);
      }
    }
    if (meshes.includes(head) && head.instanceColor) head.instanceColor.needsUpdate = true;
    for (const mesh of meshes) { mesh.count = list.length; mesh.instanceMatrix.needsUpdate = true; }
  };
  const update = (x: number, y: number, z: number) => {
    if (!dirty && Math.hypot(x - lastX, y - lastY, z - lastZ) < 8) return;
    dirty = false; lastX = x; lastY = y; lastZ = z;
    pickLamps(f, wallOut, shown, hasWalls, x, y, z, picked);
    place([pole, head], picked.poles, -0.1);
    if (hasWalls) { place(lanterns, picked.near, lantern.height); place(far, picked.far, lantern.height); }
  };
  for (const mesh of [pole, head]) mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pole.count = head.count = 0;
  // the lamps cover the whole island and move with the editor: no per-mesh culling (recomputing the bounding
  // sphere of 2300 instances on every move made each edit take seconds); the distance does the culling (update)
  // thin poles: no shadow (the whole island's lamps would be drawn into every shadow map)
  for (const mesh of [pole, head, ...lanterns, ...far]) { mesh.castShadow = false; mesh.frustumCulled = false; group.add(mesh); }
  const setTilt = (i: number, dx: number, dz: number, angle: number) => {
    if (angle <= 0.001) tilts.delete(i); else tilts.set(i, { dx, dz, angle });
    dirty = true;
  };
  return { group, pos: f, pole, head, yaw, wall: wallOut, lantern, set, setTilt, update };
}
