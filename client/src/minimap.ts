import { BASE, type World } from './world';
import { drawPoi, POIS } from './poi';

/**
 * The orthophoto as the maps draw it: the 250 m tiles of the terrain (the same files, cached by the browser) and,
 * for the whole island at once, the far image (far.jpg, about 7 m a pixel).
 */
export class OrthoTiles {
  private imgs = new Map<string, HTMLImageElement>();
  private keys: Set<string>;
  private farImg?: HTMLImageElement;
  constructor(readonly world: World) { this.keys = new Set(world.tiles.map((t) => `${t.x}_${t.y}`)); }

  /** the tile (east index ix, north index iy) once loaded; asked for the first time, it starts loading */
  tile(ix: number, iy: number): HTMLImageElement | null {
    const key = `${ix}_${iy}`;
    if (!this.keys.has(key)) return null;
    let im = this.imgs.get(key);
    if (!im) { im = new Image(); im.src = `${BASE}ortho/${key}.jpg`; this.imgs.set(key, im); }
    return im.complete && im.naturalWidth ? im : null;
  }
  /** the whole island, low resolution */
  far(): HTMLImageElement | null {
    if (!this.farImg) { this.farImg = new Image(); this.farImg.src = `${BASE}far.jpg`; }
    return this.farImg.complete && this.farImg.naturalWidth ? this.farImg : null;
  }
  /** the far image's box in the game's x and z */
  get farBox() {
    const f = this.world.far;
    return { x0: f.minx, x1: f.minx + (f.w - 1) * f.step, z0: -(f.miny + (f.h - 1) * f.step), z1: -f.miny };
  }
}

/**
 * Round minimap, GTA-style: the map turns with the camera (straight ahead is up), the arrow is the player's heading,
 * N marks north on the rim, the points of interest (poi.ts) have their icons (on the rim when they are farther
 * away, in their direction). Top left on a computer, where a click opens the big map (bigmap.ts); bottom left on
 * phones (the 🗺 button opens it there). Drawn from the orthophoto tiles, darkened and tinted.
 */
export class Minimap {
  readonly el = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private size: number;

  constructor(private tiles: OrthoTiles, touch: boolean, onOpen?: () => void) {
    this.size = touch ? 128 : 176;
    const dpr = Math.min(devicePixelRatio, 2);
    this.el.id = 'minimap';
    this.el.width = this.el.height = Math.round(this.size * dpr);
    this.el.style.width = this.el.style.height = `${this.size}px`;
    if (!touch && onOpen) {
      this.el.title = 'Mappa (M)';
      this.el.addEventListener('click', (e) => { e.stopPropagation(); onOpen(); });
    }
    document.body.appendChild(this.el);
    this.ctx = this.el.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
  }

  /** x, z: player; yaw: camera; heading: where the character faces; height above ground (zooms out) */
  draw(x: number, z: number, yaw: number, heading: number, height = 0) {
    const c = this.ctx, S = this.size, R = S / 2;
    const metres = 110 + Math.min(height, 2000) * 0.6;       // radius shown
    const k = R / metres;                                    // px per metre
    const T = this.tiles.world.tile;
    c.save();
    c.clearRect(0, 0, S, S);
    c.beginPath(); c.arc(R, R, R - 3, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#123'; c.fillRect(0, 0, S, S);           // sea / unloaded
    c.translate(R, R);
    c.rotate(yaw);
    // (no canvas filter here: it is one of the slowest 2D operations on phones; a tint does it)
    const span = metres * 1.5;
    for (let ix = Math.floor((x - span) / T); ix <= Math.floor((x + span) / T); ix++) {
      for (let iy = Math.floor(-(z + span) / T); iy <= Math.floor(-(z - span) / T); iy++) {
        const im = this.tiles.tile(ix, iy);
        if (!im) continue;
        c.drawImage(im, (ix * T - x) * k, (-(iy + 1) * T - z) * k, T * k + 0.5, T * k + 0.5);
      }
    }
    c.fillStyle = 'rgba(18,28,38,0.28)';
    c.fillRect(-R, -R, S, S);
    c.restore();
    // points of interest: where they are, or on the rim towards them; the icons stay upright
    for (const p of POIS) {
      const m = onMinimap(p.x - x, p.z - z, yaw, k, R - 13);
      drawPoi(c, p.icon, R + m.x, R + m.y, m.rim ? 6.5 : 9);
    }
    // rim, north marker, player arrow
    c.save();
    c.lineWidth = 4; c.strokeStyle = 'rgba(15,20,25,.85)';
    c.beginPath(); c.arc(R, R, R - 2.5, 0, Math.PI * 2); c.stroke();
    const nx = R + (R - 3) * Math.sin(yaw), ny = R - (R - 3) * Math.cos(yaw);
    c.fillStyle = '#111'; c.beginPath(); c.arc(nx, ny, 9, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff'; c.font = '600 11px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('N', nx, ny + 0.5);
    c.translate(R, R);
    c.rotate(yaw - heading);
    playerArrow(c, 1);
    c.restore();
  }
}

/**
 * Where a point (dx, dz metres from the player) is on the minimap turned by the camera's yaw, k pixels a metre, in
 * pixels from the centre (straight ahead is up); beyond `max` pixels, on the rim in its direction.
 */
export function onMinimap(dx: number, dz: number, yaw: number, k: number, max: number) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  let x = (dx * cos - dz * sin) * k, y = (dx * sin + dz * cos) * k;
  const d = Math.hypot(x, y), rim = d > max;
  if (rim) { x *= max / d; y *= max / d; }
  return { x, y, rim };
}

/** the player's arrow, pointing up, at the origin */
export function playerArrow(c: CanvasRenderingContext2D, s: number, fill = '#fff') {
  c.beginPath(); c.moveTo(0, -9 * s); c.lineTo(6.5 * s, 7 * s); c.lineTo(0, 3.5 * s); c.lineTo(-6.5 * s, 7 * s); c.closePath();
  c.fillStyle = fill; c.strokeStyle = '#000'; c.lineWidth = 1.5; c.fill(); c.stroke();
}
