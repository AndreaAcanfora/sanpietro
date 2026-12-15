import { BASE, worldUrl, type World } from './world';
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
    if (!im) { im = new Image(); im.src = worldUrl(`${BASE}ortho/${key}.jpg`); this.imgs.set(key, im); }
    return im.complete && im.naturalWidth ? im : null;
  }
  /** the whole island, low resolution */
  far(): HTMLImageElement | null {
    if (!this.farImg) { this.farImg = new Image(); this.farImg.src = worldUrl(`${BASE}far.jpg`); }
    return this.farImg.complete && this.farImg.naturalWidth ? this.farImg : null;
  }
  /** the far image's box in the game's x and z */
  get farBox() {
    const f = this.world.far;
    return { x0: f.minx, x1: f.minx + (f.w - 1) * f.step, z0: -(f.miny + (f.h - 1) * f.step), z1: -f.miny };
  }
}

/** Another player as the maps need them: a pose may not have arrived yet, and the dead are not shown.
 * `npc` marks a companion (Lisanna and the others): they live in the 3D world, never on player surfaces. */
export interface MapPlayer { id: string; name: string; x?: number; z?: number; h?: number; dead?: boolean; peace?: boolean; npc?: boolean }

/** An NPC companion, by kind not by name: the `npc` flag, or the `npc:<persona>` id the game gives them.
 * NPCs must not look like active players (#312): no map markers, no online list, no online count. */
export function isNpcEntry(p: { id: string; npc?: boolean }): boolean {
  return p.npc === true || p.id.startsWith('npc:');
}

/** The real players among `players`, NPC companions dropped: the one source for the online list and count. */
export function onlinePlayers<T extends { id: string; npc?: boolean }>(players: readonly T[]): T[] {
  return players.filter((p) => !isNpcEntry(p));
}

/** How many real players are online, ourselves included when connected: NPCs never count. */
export function onlinePlayerCount(players: readonly { id: string; npc?: boolean }[], selfConnected: boolean): number {
  return onlinePlayers(players).length + (selfConnected ? 1 : 0);
}

/** Every other real player the maps can show: alive, with a pose that has arrived, and not an NPC.
 * No cap: every real player online is on the maps. */
export function visibleMapPlayers(players: readonly MapPlayer[]): MapPlayer[] {
  return onlinePlayers(players).filter((p) => !p.dead && Number.isFinite(p.x) && Number.isFinite(p.z));
}

/** The name written next to a player's marker on the big map: the whole name (the server keeps it to 20 characters). */
export function playerLabel(name: string): string {
  const chars = [...name.trim().replace(/\s+/g, ' ')];
  if (!chars.length) return '?';
  return chars.length > 20 ? `${chars.slice(0, 20).join('')}…` : chars.join('');
}

/** Saturated enough to read over the orthophoto, dark enough for white initials. */
export const PLAYER_COLORS = ['#d32f2f', '#ef6c00', '#8e24aa', '#1565c0', '#00897b', '#2e7d32', '#c2185b', '#3949ab'] as const;

/** "Mario Rossi" → "MR", "Andrea" → "AN": two letters fit the marker and tell players apart at a glance. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).map((w) => [...w].find((ch) => /[\p{L}\p{N}]/u.test(ch))).filter(Boolean) as string[];
  if (!words.length) return '?';
  if (words.length > 1) return (words[0] + words[1]).toUpperCase();
  const letters = [...name.trim()].filter((ch) => /[\p{L}\p{N}]/u.test(ch));
  return letters.slice(0, 2).join('').toUpperCase();
}

/** The same player keeps the same colour on every map and every visit, without the server assigning one. */
export function playerColor(id: string): string {
  let hash = 2166136261;
  for (const ch of id) { hash ^= ch.codePointAt(0)!; hash = Math.imul(hash, 16777619); }
  return PLAYER_COLORS[(hash >>> 0) % PLAYER_COLORS.length];
}

/** A player's marker: coloured disc, white border and initials; the green ring says they are not fighting. */
export function drawPlayerMarker(c: CanvasRenderingContext2D, p: MapPlayer, px: number, py: number, r: number) {
  c.save();
  if (p.peace) {
    c.beginPath(); c.arc(px, py, r + 2.5, 0, Math.PI * 2);
    c.lineWidth = 2.5; c.strokeStyle = '#22c55e'; c.stroke();
  }
  c.beginPath(); c.arc(px, py, r, 0, Math.PI * 2);
  c.fillStyle = playerColor(p.id); c.fill();
  // a dark edge under the white one, so the dot stands out on pale roofs and sand as well as on the sea
  c.lineWidth = Math.max(2.5, r * 0.3); c.strokeStyle = 'rgba(0,0,0,.65)'; c.stroke();
  c.lineWidth = Math.max(1.5, r * 0.18); c.strokeStyle = '#fff'; c.stroke();
  c.fillStyle = '#fff'; c.font = `700 ${Math.max(7, r * 0.9)}px system-ui`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(initials(p.name), px, py + 0.5);
  c.restore();
}

/** Distances the way the Italian UI writes them: whole metres nearby, kilometres with a comma farther off. */
export function formatDistance(m: number): string {
  const metres = Math.max(0, Math.round(Number.isFinite(m) ? m : 0));
  return metres < 1000 ? `${metres} m` : `${(metres / 1000).toFixed(1).replace('.', ',')} km`;
}

/**
 * Round minimap, GTA-style: the map turns with the camera (straight ahead is up), the arrow is the player's heading,
 * N marks north on the rim, the points of interest (poi.ts) have their icons (on the rim when they are farther
 * away, in their direction). Top left, where a click (a tap on a phone) opens the big map (bigmap.ts): on a phone it
 * used to sit bottom left, under the thumb that walks and steers. Drawn from the orthophoto tiles, darkened and tinted.
 */
export class Minimap {
  readonly el = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private size: number;
  /** enemies to show as red dots (the zombie horde, zombies/mode.ts): calls `each` for every one, no array made */
  enemies: ((each: (x: number, z: number) => void) => void) | null = null;

  constructor(private tiles: OrthoTiles, touch: boolean, onOpen?: () => void) {
    this.size = touch ? 100 : 176;
    const dpr = Math.min(devicePixelRatio, 2);
    this.el.id = 'minimap';
    this.el.width = this.el.height = Math.round(this.size * dpr);
    this.el.style.width = this.el.style.height = `${this.size}px`;
    if (onOpen) {
      this.el.title = touch ? 'Mappa' : 'Mappa (M)';
      this.el.addEventListener('click', (e) => { e.stopPropagation(); onOpen(); });
    }
    document.body.appendChild(this.el);
    this.ctx = this.el.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
  }

  /** x, z: player; yaw: camera; heading: where the character faces; height above ground (zooms out) */
  draw(x: number, z: number, yaw: number, heading: number, height = 0, players: readonly MapPlayer[] = [], route?: { x: number; z: number }[] | null) {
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
    // the navigator route over the streets
    if (route && route.length > 1) {
      for (const [w, col] of [[5, 'rgba(255,255,255,.85)'], [3, '#1a7bff']] as const) {
        c.beginPath();
        route.forEach((p, i) => { const px = (p.x - x) * k, py = (p.z - z) * k; if (i) c.lineTo(px, py); else c.moveTo(px, py); });
        c.lineWidth = w; c.strokeStyle = col; c.lineJoin = 'round'; c.lineCap = 'round'; c.stroke();
      }
      const d = route[route.length - 1];
      c.beginPath(); c.arc((d.x - x) * k, (d.z - z) * k, 5, 0, Math.PI * 2);
      c.fillStyle = '#ff4b3e'; c.fill(); c.lineWidth = 1.5; c.strokeStyle = '#fff'; c.stroke();
    }
    // the enemies: one path of small dots, filled once (a hundred and fifty of them cost one fill)
    if (this.enemies) {
      const lim = R + 4, r = S < 140 ? 2 : 2.6;
      c.beginPath();
      this.enemies((ex, ez) => {
        const px = (ex - x) * k, py = (ez - z) * k;
        if (px * px + py * py > lim * lim) return;
        c.moveTo(px + r, py); c.arc(px, py, r, 0, Math.PI * 2);
      });
      c.fillStyle = '#ff2a1f'; c.fill();
      c.lineWidth = 0.8; c.strokeStyle = 'rgba(40,0,0,.8)'; c.stroke();
    }
    c.restore();
    // points of interest: where they are, or on the rim towards them; the icons stay upright
    for (const p of POIS) {
      const m = onMinimap(p.x - x, p.z - z, yaw, k, R - 13);
      drawPoi(c, p.icon, R + m.x, R + m.y, m.rim ? 6.5 : 9);
    }
    // every other player, as a dot where they are or on the rim towards them when farther than the map shows;
    // the farthest first, so the nearest stay on top where markers overlap
    const others = visibleMapPlayers(players)
      .map((p) => ({ p, d: Math.hypot(p.x! - x, p.z! - z) }))
      .sort((a, b) => b.d - a.d);
    for (const { p } of others) {
      const m = onMinimap(p.x! - x, p.z! - z, yaw, k, R - 13);
      drawPlayerMarker(c, p, R + m.x, R + m.y, m.rim ? 8.5 : 10.5);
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
