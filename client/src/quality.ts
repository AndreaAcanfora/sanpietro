/**
 * Graphics quality tiers, picked automatically from the device (and lowered at run time when even the lowest
 * render scale cannot hold the frame rate), or chosen in the pause menu, or forced with ?quality=low|medium|high.
 *
 * medium is the game as it always was; low saves the phone's battery and the old laptop's frame rate; high adds
 * what a strong graphics card affords: cascaded shadow maps (cascades.ts; a sharper single map on tablets), the
 * post-processing (bloom on lamps, windows and the sun's glints, colour grading: post.ts) and the sky's reflections
 * in glass and metal (skyenv.ts).
 */
export type Tier = 'low' | 'medium' | 'high';
export type Choice = Tier | 'auto';
export const TIERS: Tier[] = ['low', 'medium', 'high'];
export const TIER_NAMES: Record<Choice, string> = { auto: 'Automatica', low: 'Bassa', medium: 'Media', high: 'Alta' };

export interface TierSpec {
  /** shadow map size (px) */
  shadowMap: number;
  /** the highest pixel ratio drawn (the screen's own, at most this) */
  pixelCap: number;
  /** bloom and colour grading (post.ts) */
  post: boolean;
  /** the sky's reflections in glass and metal (skyenv.ts) */
  ibl: boolean;
  /** three shadow maps over the view instead of one around the player (cascades.ts) */
  cascades: boolean;
  /** the relief of pavements and walls (relief.ts) */
  relief: boolean;
  /**
   * How far the small things of the detailed areas are drawn, as a share of their usual distance (instances.ts
   * cullR: benches, lamps, bins, tables, signs; hero.ts: the detailed trees and beds get half of the cut). On a phone
   * the squares by the port drew 700 instanced draws of props a few pixels wide; the screen could not keep up and the
   * dynamic resolution fell to 55%, the town looked blurred. Fewer far props keep the resolution up.
   */
  detail: number;
}

export function tierSpec(t: Tier, coarse: boolean): TierSpec {
  switch (t) {
    case 'low': return { shadowMap: 1024, pixelCap: 1.25, post: false, ibl: false, cascades: false, relief: false, detail: coarse ? 0.3 : 0.5 };
    case 'medium': return { shadowMap: coarse ? 1024 : 1536, pixelCap: coarse ? 1.5 : 1.75, post: false, ibl: false, cascades: false, relief: true, detail: coarse ? 0.45 : 1 };
    case 'high': return { shadowMap: coarse ? 1536 : 2048, pixelCap: coarse ? 1.5 : 1.75, post: true, ibl: true, cascades: !coarse, relief: true, detail: coarse ? 0.6 : 1 };
  }
}

export interface Device { gpu: string; coarse: boolean; memory?: number; cores?: number }

/** the tier a device starts with, and why (shown in the technical panel) */
export function detectTier(d: Device): { tier: Tier; why: string } {
  const gpu = d.gpu.toLowerCase();
  if (/swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/.test(gpu)) return { tier: 'low', why: 'grafica software' };
  if ((d.memory ?? 8) <= 2 || (d.cores ?? 8) <= 2) return { tier: 'low', why: 'poca memoria' };
  if (d.coarse) {
    // phones and tablets: recent Apple, Adreno 7xx/8xx, Mali G7x/G9x/G7xx, Xclipse keep the usual look
    const strong = /apple|adreno \(tm\) [78]\d\d|adreno [78]\d\d|mali-g(7[1-9]|[7-9]\d\d|9\d)|xclipse|immortalis/.test(gpu);
    return strong && (d.memory ?? 4) >= 4 ? { tier: 'medium', why: 'telefono recente' } : { tier: 'low', why: 'telefono' };
  }
  // WebGPU adapter info (webgpu.ts) names the vendor/architecture, not the card: nvidia and intel
  // arc are discrete there too; a masked adapter ('') and apple/amd/intel integrated stay medium
  if (/nvidia|geforce|quadro|rtx|gtx|radeon (rx|pro)|radeon\(tm\) rx|amd radeon rx|intel.*\barc\b|apple m\d (pro|max|ultra)|apple m[2-9]/.test(gpu)) {
    return { tier: 'high', why: 'scheda grafica dedicata' };
  }
  return { tier: 'medium', why: 'grafica integrata' };
}

const STORE = 'sanpietro-quality';
/** the player's choice (pause menu), or ?quality= */
export function storedChoice(param: string | null): Choice {
  const p = param as Choice | null;
  if (p && (p === 'auto' || TIERS.includes(p as Tier))) return p;
  const s = localStorage.getItem(STORE) as Choice | null;
  return s && (s === 'auto' || TIERS.includes(s as Tier)) ? s : 'auto';
}
export function storeChoice(c: Choice) { localStorage.setItem(STORE, c); }

/** the graphics card's name, where the browser tells it */
export function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
}

/**
 * Lowers the automatic tier when the dynamic resolution (perf.ts) has sat at its lowest scale for `patience`
 * seconds: the frames are still too long, the effects have to go. Never raises it again (no back and forth).
 */
export class TierGuard {
  private atMin = 0;
  constructor(private patience = 8) {}
  /** a frame: its length (s) and whether the render scale is at its minimum; true when the tier should drop */
  frame(dt: number, scaleAtMin: boolean): boolean {
    this.atMin = scaleAtMin ? this.atMin + dt : 0;
    if (this.atMin < this.patience) return false;
    this.atMin = 0;
    return true;
  }
}
