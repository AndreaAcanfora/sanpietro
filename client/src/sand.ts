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
 * A beach is a capsule: a centre on the shoreline, a unit axis along the
 * shore, the real length, and a half-width across it. The shader
 * (terrain.ts) paints sand inside the capsule only where the ground is low
 * and fairly flat, so cliffs, roads (the asphalt mask wins) and the salt
 * pans behind the Giunco are never painted over; the same capsule, with the
 * ground height, decides the slower footing, the footprints and the kicked
 * grains (sandfx.ts). One definition, so what you see is what you stand on.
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
  /** half-width across the shore (inland and into the shallows), metres */
  hw: number;
  /** dry sand albedo, linear RGB */
  rgb: [number, number, number];
  /** how to reach it, for the report to Andrea */
  reach: string;
}

const WHITE: [number, number, number] = [0.66, 0.58, 0.42];
export const BEACHES: Beach[] = [
  { id: 'giunco', name: 'Spiaggia del Giunco', x: 3500, z: 1960, ax: -0.05, az: 1, len: 760, hw: 30,
    rgb: [0.58, 0.46, 0.27], reach: 'SP103 sud, dietro le Saline' },
  { id: 'girin', name: 'Spiaggia Girin', x: 3545, z: 2665, ax: -0.25, az: 0.97, len: 140, hw: 20,
    rgb: WHITE, reach: 'SP103 sud-est, dopo il Giunco' },
  { id: 'puntanera', name: 'Spiaggia Punta Nera', x: 3340, z: 3590, ax: -0.75, az: 0.66, len: 90, hw: 18,
    rgb: WHITE, reach: 'SP103, divisa dal pontile in pietra' },
  { id: 'guidi', name: 'Spiaggia Guidi', x: 2595, z: 4320, ax: -0.72, az: 0.70, len: 170, hw: 22,
    rgb: [0.70, 0.63, 0.47], reach: 'SP103 sud, dove stanno i SUP' },
  { id: 'bobba', name: 'Spiaggia La Bobba', x: 2330, z: 4845, ax: 0.92, az: 0.39, len: 135, hw: 20,
    rgb: [0.72, 0.66, 0.50], reach: 'SP103 sud, sotto Le Colonne' },
  { id: 'lucchese', name: 'Spiaggia del Lucchese', x: 1450, z: 4745, ax: 0.95, az: -0.30, len: 60, hw: 16,
    rgb: WHITE, reach: 'SP103 sud, nucleo sabbioso tra le rocce' },
  { id: 'genio', name: 'Caletta di Geniò', x: 1245, z: 4790, ax: 0.98, az: -0.20, len: 65, hw: 15,
    rgb: [0.60, 0.45, 0.26], reach: 'SP103 sud, davanti all’isolotto del Geniò' },
  { id: 'chinolle', name: 'Spiaggia Le Chinolle', x: 885, z: 4945, ax: 0.57, az: -0.82, len: 125, hw: 18,
    rgb: [0.70, 0.57, 0.44], reach: 'costa sud, prima spiaggia da ovest' },
  { id: 'caletta', name: 'Spiaggia La Caletta', x: -1050, z: 2600, ax: -0.53, az: 0.85, len: 280, hw: 26,
    rgb: [0.68, 0.60, 0.44], reach: 'SP102 ovest, Cala Spalmatore' },
  { id: 'forni', name: 'Spiaggia Dietro ai Forni', x: 3910, z: 185, ax: 0.30, az: -0.95, len: 160, hw: 9,
    rgb: [0.55, 0.50, 0.40], reach: 'subito a sud del porto, striscia urbana' },
  { id: 'canalfondo', name: 'Canalfondo', x: 3395, z: -1955, ax: 0.34, az: 0.94, len: 320, hw: 11,
    rgb: [0.42, 0.40, 0.36], reach: 'costa est a nord del paese, tra le case' },
  { id: 'cantagallina', name: 'Spiaggia di Cantagallina', x: 3512, z: -2960, ax: 0.10, az: 1, len: 90, hw: 16,
    rgb: [0.70, 0.63, 0.47], reach: 'SP101 nord-est, nascosta dagli alberi' },
  { id: 'taccarossa', name: 'Spiaggia di Tacca Rossa', x: 3475, z: -3650, ax: 0.12, az: 0.99, len: 240, hw: 22,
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
  let beach: Beach | null = null;
  for (const b of BEACHES) {
    const dx = x - b.x, dz = z - b.z;
    if (dx * dx + dz * dz > (b.len / 2 + b.hw + 12) ** 2) continue;
    const along = dx * b.ax + dz * b.az;
    const across = -dx * b.az + dz * b.ax;
    const over = Math.max(Math.abs(along) - b.len / 2, 0);
    const d = Math.hypot(over, across);
    const w = 1 - sstep(b.hw * 0.55, b.hw + 6, d);
    if (w > best) { best = w; beach = b; }
  }
  if (!beach || best <= 0) return { w: 0, beach: null, wet: 0 };
  // full sand from the shallows up to the dry beach; gone on high ground
  const band = sstep(-4.5, -2.0, y) * (1 - sstep(1.7, 3.4, y));
  const wet = 1 - sstep(0.12, 0.85, y);
  return { w: best * band, beach, wet };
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
    return `  sandCapsule(p, vec2(${b.x.toFixed(1)}, ${b.z.toFixed(1)}), vec2(${(b.ax / l).toFixed(3)}, ${(b.az / l).toFixed(3)}), ${(b.len / 2).toFixed(1)}, ${b.hw.toFixed(1)}, vec3(${b.rgb.join(', ')}), w, col);`;
  }).join('\n');
  return /* glsl */ `
void sandCapsule(vec2 p, vec2 c, vec2 ax, float halfLen, float hw, vec3 rgb, inout float w, inout vec3 col) {
  vec2 d = p - c;
  if (dot(d, d) > (halfLen + hw + 12.0) * (halfLen + hw + 12.0)) return;
  float along = dot(d, ax);
  float across = dot(d, vec2(-ax.y, ax.x));
  float over = max(abs(along) - halfLen, 0.0);
  float dist = length(vec2(over, across));
  float cw = 1.0 - smoothstep(hw * 0.55, hw + 6.0, dist);
  if (cw > w) { w = cw; col = rgb; }
}
/** sand weight and dry albedo at p (metres): the 13 real beaches, sand.ts */
float sandZone(vec2 p, out vec3 col) {
  float w = 0.0; col = vec3(0.66, 0.58, 0.42);
${rows}
  return w;
}`;
}
