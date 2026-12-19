/**
 * Points of interest on the minimap and the big map, each with its icon. Positions in the game's metres (x east,
 * z south, from ORIGIN), from the project's own files (test/map.test.ts checks they still agree):
 * - Piazza Pegli: the monument in the square, assets/models/monumento_pegli/model.json;
 * - Piazza della Repubblica, "piazza dei 4 alberi": the centre of the square, pipeline/heroes/piazza_repubblica.json;
 * - the statue: the monument to Carlo Emanuele III in his square, pipeline/heroes/piazza_carlo_emanuele.json
 *   (prop monument_carlo_emanuele).
 */
export type PoiIcon = 'monumento' | 'alberi' | 'statua' | 'zombie';
export interface Poi { id: string; name: string; note: string; icon: PoiIcon; x: number; z: number }

export const POIS: Poi[] = [
  { id: 'piazza-pegli', name: 'Piazza Pegli', note: 'il monumento con l’aquila', icon: 'monumento', x: 3241.5, z: -342.5 },
  { id: 'piazza-4-alberi', name: 'Piazza dei 4 alberi', note: 'Piazza della Repubblica', icon: 'alberi', x: 3314.6, z: -648.8 },
  { id: 'statua', name: 'Statua di Carlo Emanuele III', note: 'Piazza Carlo Emanuele III', icon: 'statua', x: 3404.3, z: -631.5 },
  // Agente Sanna, who starts the zombie horde (zombies/zone.ts POLICE): the map shows where to go
  { id: 'zombie', name: 'Agente Sanna', note: 'qui parte la missione zombie', icon: 'zombie', x: 3434, z: -640 },
];

/** the colour of each icon's disc */
export const POI_COLOR: Record<PoiIcon, string> = { monumento: '#d0703f', alberi: '#3d9a4f', statua: '#b8912a', zombie: '#8f1d1d' };

/**
 * A point of interest's icon: a coloured disc with a white glyph (an arch with its eagle, four trees, a figure on a
 * pedestal), `r` its radius in pixels, centred on (x, y).
 */
export function drawPoi(c: CanvasRenderingContext2D, icon: PoiIcon, x: number, y: number, r: number) {
  c.save();
  c.translate(x, y);
  c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2);
  c.fillStyle = POI_COLOR[icon]; c.fill();
  c.lineWidth = Math.max(1.5, r * 0.16); c.strokeStyle = '#fff'; c.stroke();
  c.scale(r / 10, r / 10);                          // the glyphs are drawn in a 20 × 20 box
  c.fillStyle = '#fff';
  if (icon === 'monumento') {
    // a stepped base, two piers with the arch between them, the pediment, the ball and the eagle's wings
    c.fillRect(-6, 4, 12, 2);
    c.beginPath();
    c.moveTo(-5, 4); c.lineTo(-5, -2); c.lineTo(5, -2); c.lineTo(5, 4); c.lineTo(2, 4); c.lineTo(2, 1);
    c.arc(0, 1, 2, 0, Math.PI, true); c.lineTo(-2, 4); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(-5.5, -2); c.lineTo(0, -4.5); c.lineTo(5.5, -2); c.closePath(); c.fill();
    c.beginPath(); c.arc(0, -5.6, 1.2, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.moveTo(-3.5, -8.2); c.lineTo(0, -6.6); c.lineTo(3.5, -8.2); c.lineTo(0, -7.6); c.closePath(); c.fill();
  } else if (icon === 'alberi') {
    // four round trees in a square
    for (const [dx, dy] of [[-3.3, -3.3], [3.3, -3.3], [-3.3, 3.3], [3.3, 3.3]]) {
      c.beginPath(); c.arc(dx, dy - 0.6, 2.4, 0, Math.PI * 2); c.fill();
      c.fillRect(dx - 0.5, dy + 1, 1, 1.8);
    }
  } else if (icon === 'zombie') {
    // a head with two hollow eyes and a mouth, one arm stretched forward
    c.beginPath(); c.arc(-1, -2, 5.2, 0, Math.PI * 2); c.fill();
    c.fillStyle = POI_COLOR.zombie;
    c.beginPath(); c.arc(-2.9, -2.8, 1.1, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(0.9, -2.8, 1.1, 0, Math.PI * 2); c.fill();
    c.fillRect(-3, 0.2, 4, 1);
    c.fillStyle = '#fff';
    c.fillRect(3.6, -1.6, 5, 1.7);
    c.fillRect(-4, 3.6, 6, 3);
  } else {
    // a standing figure with a raised arm on a pedestal
    c.beginPath(); c.arc(0, -6, 1.6, 0, Math.PI * 2); c.fill();
    c.beginPath();
    c.moveTo(-1.8, -4.2); c.lineTo(1.8, -4.2); c.lineTo(2.2, 1.5); c.lineTo(-2.2, 1.5); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(1.4, -4); c.lineTo(4.6, -7.4); c.lineTo(5.4, -6.6); c.lineTo(2.2, -3); c.closePath(); c.fill();
    c.fillRect(-4, 2.5, 8, 2);
    c.fillRect(-5, 4.8, 10, 1.6);
  }
  c.restore();
}
