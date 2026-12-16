/**
 * The island's real sand beaches (Andrea, 15 Dec 2026): where they are, how big
 * they are, and what walking on them feels like.
 *
 * Sources (open only, per AGENTS.md): Carloforte Turismo and SardegnaTurismo
 * beach pages, OSM `natural=beach` / named places as published in the game's
 * own places.json, and the terrain heights of the world data for the exact
 * shoreline in game coordinates. Lengths are the published ones (±20-30%:
 * no official survey is public). The rocky coves (Cala Fico, Cala Vinagra,
 * Nasca, La Conca, Cala Lunga, Tacche Bianche, La Punta, Le Colonne,
 * Capo Sandalo) are deliberately NOT here: they stay rock and pebbles.
 *
 * A beach is an asymmetric capsule: a centre on the pale strip the
 * orthophoto (the minimap) shows, a unit axis along the shore, the real
 * length, and two half-widths across it — `land` metres inland to the
 * backshore scrub, road or houses, `sea` metres out into the shallows.
 * The first version used one wide half-width both ways and painted sand
 * tens of metres inland over gardens and fields at the Giunco, where the
 * satellite strip is only about ten metres wide (Andrea spotted it on the
 * minimap, 15 Dec 2026); every centre and width below was re-measured on
 * the orthophoto tiles, beach by beach. Inside the strip the photo is
 * replaced outright by clean procedural sand: gating the paint by the
 * photo per pixel left the 2022 beach umbrellas, towels and shadows
 * showing through as dark blobs and pale halos (Andrea, issue #319).
 * Only the paint's edge still reads the photo, and a copy blurred past
 * any umbrella, so scrub, rock and roofs at the backshore keep their
 * colour while nothing recognisable survives on the sand itself. The
 * same capsule, with the ground height, decides the slower footing, the
 * footprints and the kicked grains (sandfx.ts). One definition, so what
 * you see is what you stand on.
 */
export interface Beach {
  id: string;
  name: string;
  /** centre on the shoreline, local metres */
  x: number; z: number;
  /** unit vector along the shore */
  ax: number; az: number;
  /** real length along the shore, metres */
  len: number;
  /** half-width inland from the axis, to the backshore edge of the pale strip */
  land: number;
  /** half-width seaward from the axis, into the shallows */
  sea: number;
  /** sign of the across coordinate (-dx*az + dz*ax) that points out to sea */
  seaSign: 1 | -1;
  /** dry sand albedo, linear RGB */
  rgb: [number, number, number];
  /** how to reach it, for the report to Andrea */
  reach: string;
}

const WHITE: [number, number, number] = [0.66, 0.58, 0.42];
export const BEACHES: Beach[] = [
  { id: 'giunco', name: 'Spiaggia del Giunco', x: 3500, z: 1960, ax: -0.05, az: 1, len: 760, land: 8, sea: 16, seaSign: -1,
    rgb: [0.58, 0.46, 0.27], reach: 'SP103 sud, dietro le Saline' },
  { id: 'girin', name: 'Spiaggia Girin', x: 3535, z: 2662, ax: -0.25, az: 0.97, len: 140, land: 9, sea: 14, seaSign: -1,
    rgb: WHITE, reach: 'SP103 sud-est, dopo il Giunco' },
  { id: 'puntanera', name: 'Spiaggia Punta Nera', x: 3358, z: 3624, ax: -0.75, az: 0.66, len: 70, land: 5, sea: 12, seaSign: -1,
    rgb: WHITE, reach: 'SP103, divisa dal pontile in pietra' },
  { id: 'guidi', name: 'Spiaggia Guidi', x: 2591, z: 4316, ax: -0.72, az: 0.70, len: 170, land: 10, sea: 16, seaSign: -1,
    rgb: [0.70, 0.63, 0.47], reach: 'SP103 sud, dove stanno i SUP' },
  { id: 'bobba', name: 'Spiaggia La Bobba', x: 2303, z: 4805, ax: 0.92, az: 0.39, len: 110, land: 8, sea: 14, seaSign: 1,
    rgb: [0.72, 0.66, 0.50], reach: 'SP103 sud, sotto Le Colonne' },
  { id: 'lucchese', name: 'Spiaggia del Lucchese', x: 1442, z: 4721, ax: 0.95, az: -0.30, len: 55, land: 9, sea: 12, seaSign: 1,
    rgb: WHITE, reach: 'SP103 sud, nucleo sabbioso tra le rocce' },
  { id: 'genio', name: 'Caletta di Geniò', x: 1268, z: 4778, ax: 0.98, az: -0.20, len: 45, land: 4, sea: 10, seaSign: 1,
    rgb: [0.60, 0.45, 0.26], reach: 'SP103 sud, davanti all’isolotto del Geniò' },
  { id: 'chinolle', name: 'Spiaggia Le Chinolle', x: 897, z: 4910, ax: 0.57, az: -0.82, len: 110, land: 12, sea: 14, seaSign: 1,
    rgb: [0.70, 0.57, 0.44], reach: 'costa sud, prima spiaggia da ovest' },
  { id: 'caletta', name: 'Spiaggia La Caletta', x: -1020, z: 2620, ax: -0.53, az: 0.85, len: 260, land: 22, sea: 14, seaSign: 1,
    rgb: [0.68, 0.60, 0.44], reach: 'SP102 ovest, Cala Spalmatore' },
  { id: 'forni', name: 'Spiaggia Dietro ai Forni', x: 3910, z: 185, ax: 0.30, az: -0.95, len: 160, land: 4, sea: 10, seaSign: 1,
    rgb: [0.55, 0.50, 0.40], reach: 'subito a sud del porto, striscia urbana' },
  { id: 'canalfondo', name: 'Canalfondo', x: 3382, z: -1952, ax: 0.34, az: 0.94, len: 320, land: 6, sea: 10, seaSign: -1,
    rgb: [0.42, 0.40, 0.36], reach: 'costa est a nord del paese, tra le case' },
  { id: 'cantagallina', name: 'Spiaggia di Cantagallina', x: 3526, z: -2960, ax: 0.10, az: 1, len: 90, land: 4, sea: 12, seaSign: -1,
    rgb: [0.70, 0.63, 0.47], reach: 'SP101 nord-est, nascosta dagli alberi' },
  { id: 'taccarossa', name: 'Spiaggia di Tacca Rossa', x: 3464, z: -3650, ax: 0.12, az: 0.99, len: 240, land: 7, sea: 12, seaSign: -1,
    rgb: [0.52, 0.49, 0.42], reach: 'SP101 nord-est, di fronte a Isola Piana' },
];

/** smooth 0..1 ramp */
export const sstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface SandSample {
  /** 0 = not sand, 1 = full sand */
  w: number;
  /** 1 inside the true strip, where the photo is replaced outright (#319) */
  core: number;
  beach: Beach | null;
  /** 0 = dry loose sand, 1 = wet compact sand at the waterline */
  wet: number;
}

/**
 * Sand at (x, z) with the ground at height y (metres above the sea).
 * The capsule gives the extent; the height band keeps sand off cliffs,
 * dunes' backs and raised ground, and lets it run under the shallows so
 * the seabed in front of a beach is the same sand.
 */
export function sandAt(x: number, z: number, y: number): SandSample {
  let best = 0;
  let core = 0;
  let beach: Beach | null = null;
  for (const b of BEACHES) {
    const dx = x - b.x, dz = z - b.z;
    if (dx * dx + dz * dz > (b.len / 2 + Math.max(b.land, b.sea) + 12) ** 2) continue;
    const along = dx * b.ax + dz * b.az;
    const across = -dx * b.az + dz * b.ax;
    const over = Math.max(Math.abs(along) - b.len / 2, 0);
    const d = Math.hypot(over, across);
    // the falloff width is the side you are on (narrow inland, wider into
    // the shallows), tapering to a 12 m cap past the ends of the strip
    const side = across * b.seaSign > 0 ? b.sea : b.land;
    const t = Math.abs(across) / (Math.abs(across) + over + 1e-6);
    const hw = 12 + (side - 12) * t;
    const w = 1 - sstep(hw * 0.7, hw + 2.5, d);
    // the core of the strip: full replacement of the photo up to a metre
    // inside the measured backshore edge, gone a metre past it
    core = Math.max(core, 1 - sstep(hw - 1.2, hw + 0.8, d));
    if (w > best) { best = w; beach = b; }
  }
  if (!beach || best <= 0) return { w: 0, core: 0, beach: null, wet: 0 };
  // full sand from the shallows up to the dry beach; gone on high ground
  const band = sstep(-4.5, -2.0, y) * (1 - sstep(1.7, 3.4, y));
  const wet = 1 - sstep(0.12, 0.85, y);
  return { w: best * band, core: core * band, beach, wet };
}

/**
 * How much of the photo the clean sand paint replaces on dry land.
 * `photo` is the orthophoto blurred past any umbrella (the shader reads
 * it at +3.5 mip levels, about 5 m a pixel): a 2022 umbrella, towel or
 * shadow dilutes into the pale sand around it, while a real patch of
 * scrub or rock is dark and green even blurred and keeps its colour.
 * Inside the core that is the only question the gate asks, so the
 * replacement is complete — no blob, halo or pixelated artefact of the
 * satellite shot survives on the sand (issue #319); at the strip's edge
 * the stricter gate and the capsule falloff make the transition.
 * The GLSL in terrain.ts is this same formula.
 */
export function sandPaintWeight(w: number, core: number, photo: [number, number, number]): number {
  const [r, g, b] = photo;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const pale = sstep(0.09, 0.26, lum) * (1 - sstep(0.008, 0.05, g - r));
  const warm = sstep(0.01, 0.05, r - b);
  // at the edge, warm pale = sand and grey pale = concrete. Inside the
  // strip the gate only asks "is this a real patch of scrub or rock":
  // dark and green even blurred. A dense row of umbrellas blurred into
  // the sand is neither, however dark or blue the cluster, so the clean
  // paint replaces it completely instead of leaving a tinted blob.
  const gate = pale * (0.3 + 0.7 * warm);
  const gateCore = sstep(0.02, 0.07, lum) * (1 - sstep(0.005, 0.035, g - r));
  return Math.max(w * gate, core * gateCore);
}

/**
 * Footing factor on sand: dry loose sand is slow (the foot sinks and slips),
 * the wet compact strip at the waterline is almost as firm as a path.
 * Running suffers more than walking. Off sand, exactly 1.
 */
export function sandSpeedFactor(x: number, z: number, y: number, running: boolean): number {
  const s = sandAt(x, z, y);
  if (s.w <= 0 || y < -0.05) return 1;
  const dry = running ? 0.74 : 0.84;
  const firm = 0.97;
  const f = dry + (firm - dry) * s.wet;
  return 1 + (f - 1) * s.w;
}

/** how deep the feet sink, metres (visual only, applied to the character) */
export function sandSink(x: number, z: number, y: number): number {
  const s = sandAt(x, z, y);
  return s.w * (1 - s.wet) * 0.035;
}

/** footprint life, seconds: dry sand keeps the print, the swash erases it */
export const footprintLife = (wet: number) => 40 - 32 * wet;

/** GLSL: the same capsules, for the terrain shader (terrain.ts) */
export function sandGLSL(beaches: Beach[] = BEACHES): string {
  const rows = beaches.map((b) => {
    const l = Math.hypot(b.ax, b.az);
    return `  sandCapsule(p, vec2(${b.x.toFixed(1)}, ${b.z.toFixed(1)}), vec2(${(b.ax / l).toFixed(3)}, ${(b.az / l).toFixed(3)}), ${(b.len / 2).toFixed(1)}, ${b.land.toFixed(1)}, ${b.sea.toFixed(1)}, ${b.seaSign.toFixed(1)}, vec3(${b.rgb.join(', ')}), w, core, col);`;
  }).join('\n');
  return /* glsl */ `
void sandCapsule(vec2 p, vec2 c, vec2 ax, float halfLen, float land, float sea, float seaSign, vec3 rgb, inout float w, inout float core, inout vec3 col) {
  vec2 d = p - c;
  float reach = halfLen + max(land, sea) + 12.0;
  if (dot(d, d) > reach * reach) return;
  float along = dot(d, ax);
  float across = dot(d, vec2(-ax.y, ax.x));
  float over = max(abs(along) - halfLen, 0.0);
  float dist = length(vec2(over, across));
  float side = across * seaSign > 0.0 ? sea : land;
  float t = abs(across) / (abs(across) + over + 1e-6);
  float hw = 12.0 + (side - 12.0) * t;
  float cw = 1.0 - smoothstep(hw * 0.7, hw + 2.5, dist);
  core = max(core, 1.0 - smoothstep(hw - 1.2, hw + 0.8, dist));
  if (cw > w) { w = cw; col = rgb; }
}
/** sand weight, strip core and dry albedo at p (metres): the 13 real beaches, sand.ts */
float sandZone(vec2 p, out vec3 col, out float core) {
  float w = 0.0; core = 0.0; col = vec3(0.66, 0.58, 0.42);
${rows}
  return w;
}
/** clean-sand paint over the photo: sandPaintWeight in sand.ts. The photo
 * passed in is blurred past any umbrella, so the gate reads what the
 * ground is (sand, scrub, rock, concrete), never what stood on it in 2022 */
float sandPaint(float w, float core, vec3 photo) {
  float lum = dot(photo, vec3(0.2126, 0.7152, 0.0722));
  float pale = smoothstep(0.09, 0.26, lum) * (1.0 - smoothstep(0.008, 0.05, photo.g - photo.r));
  float warm = smoothstep(0.01, 0.05, photo.r - photo.b);
  float gate = pale * mix(0.3, 1.0, warm);
  float gateCore = smoothstep(0.02, 0.07, lum) * (1.0 - smoothstep(0.005, 0.035, photo.g - photo.r));
  return max(w * gate, core * gateCore);
}`;
}
