import { BASE, type World } from './world';

/**
 * Round minimap in the bottom-left corner, GTA-style: the map turns with the camera (straight ahead is up),
 * the arrow is the player's heading, N marks north on the rim. Drawn from the orthophoto tiles (cached by the
 * browser, they are the same files as the terrain's), darkened and tinted.
 */
export class Minimap {
  private cv = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private imgs = new Map<string, HTMLImageElement | null>();
  private tiles: Set<string>;
  private size: number;

  constructor(private world: World, touch: boolean) {
    this.size = touch ? 128 : 190;
    const dpr = Math.min(devicePixelRatio, 2);
    this.cv.id = 'minimap';
    this.cv.width = this.cv.height = Math.round(this.size * dpr);
    this.cv.style.width = this.cv.style.height = `${this.size}px`;
    document.body.appendChild(this.cv);
    this.ctx = this.cv.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
    this.tiles = new Set(world.tiles.map((t) => `${t.x}_${t.y}`));
  }

  private tile(key: string): HTMLImageElement | null {
    if (!this.tiles.has(key)) return null;
    let im = this.imgs.get(key);
    if (im === undefined) {
      im = new Image();
      im.src = `${BASE}ortho/${key}.jpg`;
      this.imgs.set(key, im);
    }
    return im && im.complete && im.naturalWidth ? im : null;
  }

  /** x, z: player; yaw: camera; heading: where the character faces; height above ground (zooms out) */
  draw(x: number, z: number, yaw: number, heading: number, height = 0) {
    const c = this.ctx, S = this.size, R = S / 2;
    const metres = 110 + Math.min(height, 2000) * 0.6;       // radius shown
    const k = R / metres;                                    // px per metre
    const T = this.world.tile;
    c.save();
    c.clearRect(0, 0, S, S);
    c.beginPath(); c.arc(R, R, R - 3, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#123'; c.fillRect(0, 0, S, S);           // sea / unloaded
    c.translate(R, R);
    c.rotate(yaw);
    c.filter = 'saturate(0.75) brightness(0.8) contrast(1.1)';
    const span = metres * 1.5;
    for (let ix = Math.floor((x - span) / T); ix <= Math.floor((x + span) / T); ix++) {
      for (let iy = Math.floor(-(z + span) / T); iy <= Math.floor(-(z - span) / T); iy++) {
        const im = this.tile(`${ix}_${iy}`);
        if (!im) continue;
        c.drawImage(im, (ix * T - x) * k, (-(iy + 1) * T - z) * k, T * k + 0.5, T * k + 0.5);
      }
    }
    c.filter = 'none';
    c.restore();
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
    c.beginPath(); c.moveTo(0, -9); c.lineTo(6.5, 7); c.lineTo(0, 3.5); c.lineTo(-6.5, 7); c.closePath();
    c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 1.5; c.fill(); c.stroke();
    c.restore();
  }
}
