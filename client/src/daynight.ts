import * as THREE from 'three';
import type { Sky } from 'three/addons/objects/Sky.js';
import { cycleAt, EL_DAY, EL_NIGHT, sunMarks, type Phase, type SunMarks } from './cycle';
import { romeNow, romeToUTC, sunPosition } from './sun';
import { BASE } from './world';

const LAT = 39.14, LON = 8.31; // Carloforte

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
 * dawn, the same for everybody) or a fixed hour; the real sun for Carloforte at that hour, sky, fog, sun/moon light, stars, exposure, and a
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
  private marks?: { date: string; at: SunMarks };
  private dateAt = -1e15;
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

  constructor(private scene: THREE.Scene, private sky: Sky, private sun: THREE.DirectionalLight, private hemi: THREE.HemisphereLight,
    private renderer: THREE.WebGLRenderer, private fog: THREE.FogExp2, start?: Partial<Clock>) {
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

  /** the hour of the cycle now, on today's date (the sun's marks are worked out once a day) */
  private followCycle() {
    const now = this.now();
    if (Math.abs(now - this.dateAt) > 60000) {
      const d = romeNow(now);
      Object.assign(this.clock, { year: d.year, month: d.month, day: d.day });
      this.dateAt = now;
    }
    const { year, month, day } = this.clock, date = `${year}-${month}-${day}`;
    if (this.marks?.date !== date) this.marks = { date, at: sunMarks(year, month, day) };
    const c = cycleAt(now, this.marks.at);
    this.clock.hours = c.hours;
    this.phase = c.phase;
  }

  update(dt: number, t: number, camera: THREE.Camera) {
    if (this.cycle) this.followCycle();
    else this.setHours(this.clock.hours + (dt * this.speed) / 3600);
    const { year, month, day, hours } = this.clock;
    const { elevation, azimuth } = sunPosition(romeToUTC(year, month, day, hours), LAT, LON);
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
    this.sun.castShadow = this.sun.intensity > 0.25;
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

export interface IslandLamps {
  group: THREE.Group;
  /** x, z, y (ground) per lamp, in the order of the instances */
  pos: Float32Array;
  pole: THREE.InstancedMesh;
  head: THREE.InstancedMesh;
  yaw: Float32Array;
  set(i: number, x: number, y: number, z: number, yaw: number, visible: boolean): void;
}

/** Street lamps: instanced poles and heads; the heads glow with the `lamps` uniform. Each one can be moved or
 * hidden by the editor (set). */
export async function loadLamps(lamps: { value: number }, exclusions: { x: number; z: number; r: number }[] = []): Promise<IslandLamps> {
  const group = new THREE.Group();
  const buf = await (await fetch(`${BASE}lamps.bin`)).arrayBuffer();
  const all = new Float32Array(buf, 4, new DataView(buf).getUint32(0, true) * 3);
  const keep: number[] = [];
  for (let i = 0; i < all.length; i += 3) {
    if (!exclusions.some((e) => Math.hypot(all[i] - e.x, all[i + 1] - e.z) < e.r)) keep.push(all[i], all[i + 1], all[i + 2]);
  }
  const f = new Float32Array(keep);
  const n = f.length / 3;
  const poleGeo = new THREE.CylinderGeometry(0.06, 0.09, 5, 6);
  poleGeo.translate(0, 2.5, 0);
  const headGeo = new THREE.BoxGeometry(0.5, 0.16, 0.28);
  headGeo.translate(0.25, 5.05, 0);
  const pole = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x3b3d40, roughness: 0.6, metalness: 0.5 }), n);
  const headMat = new THREE.MeshStandardMaterial({ color: 0x2c2c2c, emissive: 0xffc27a, emissiveIntensity: 0 });
  headMat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = lamps;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = vec3(1.0, 0.76, 0.48) * 6.0 * uNight;');
  };
  const head = new THREE.InstancedMesh(headGeo, headMat, n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const zero = new THREE.Vector3(0, 0, 0);
  const yaw = new Float32Array(n);
  const set = (i: number, x: number, y: number, z: number, a: number, visible: boolean) => {
    f[i * 3] = x; f[i * 3 + 1] = z; f[i * 3 + 2] = y; yaw[i] = a;
    q.setFromAxisAngle(up, a);
    m.compose(new THREE.Vector3(x, y - 0.1, z), q, visible ? one : zero);
    pole.setMatrixAt(i, m); head.setMatrixAt(i, m);
    pole.instanceMatrix.needsUpdate = head.instanceMatrix.needsUpdate = true;
  };
  for (let i = 0; i < n; i++) set(i, f[i * 3], f[i * 3 + 2], f[i * 3 + 1], (f[i * 3] * 0.37 + f[i * 3 + 1] * 0.11) % 6.283, true);
  // the lamps cover the whole island and move with the editor: no per-mesh culling (recomputing the bounding
  // sphere of 2300 instances on every move made each edit take seconds)
  // thin poles: no shadow (the whole island's lamps would be drawn into every shadow map)
  for (const mesh of [pole, head]) { mesh.castShadow = false; mesh.frustumCulled = false; group.add(mesh); }
  return { group, pos: f, pole, head, yaw, set };
}
