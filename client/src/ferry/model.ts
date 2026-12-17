import * as THREE from 'three';
import type { Ship } from './ship';

/** Materials of the ferry: Delcomar's white and blue outside; red carpet, checked armchairs, blue steel stairs inside */
function materials(): Record<string, THREE.Material> {
  const std = (color: number, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...o });
  // inside, out of the sun, the lounges are lit by their own lamps: a little of their colour as emission
  const lit = (color: number, k = 0.22, o: THREE.MeshStandardMaterialParameters = {}) => std(color, { emissive: color, emissiveIntensity: k, ...o });
  const tex = (draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number, repeat: [number, number], srgb = true) => {
    if (typeof document === 'undefined') return null;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    draw(cv.getContext('2d')!, w, h);
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  // red carpet with small gold dots (St Helen's lounge), 1 m a tile
  const carpet = tex((c, w, h) => {
    c.fillStyle = '#7a1b1d'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { c.fillStyle = `rgba(${90 + Math.random() * 40},20,24,0.5)`; c.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    c.fillStyle = '#c99a3a';
    for (let y = 8; y < h; y += 21) for (let x = (y / 21) % 2 ? 4 : 14; x < w; x += 21) c.fillRect(x, y, 2.5, 2.5);
  }, 128, 128, [1, 1]);
  // checked fabric of the armchairs, a 0.5 m tile
  const check = tex((c, w, h) => {
    c.fillStyle = '#8a6a55'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 8) { c.fillStyle = i % 16 ? 'rgba(40,30,40,0.35)' : 'rgba(230,200,170,0.35)'; c.fillRect(i, 0, 4, h); c.fillRect(0, i, w, 4); }
  }, 64, 64, [2, 2]);
  // white ceiling slats
  const slats = tex((c, w, h) => {
    c.fillStyle = '#f1f0ea'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#c9c8c0'; for (let y = 0; y < h; y += 16) c.fillRect(0, y, w, 1.5);
  }, 64, 64, [0.25, 0.25]);
  // painted steel: grey-green on the sun deck, blue on the car deck, both with plate seams
  const plate = (base: string, seam: string) => tex((c, w, h) => {
    c.fillStyle = base; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 400; i++) { c.fillStyle = `rgba(0,0,0,${Math.random() * 0.06})`; c.fillRect(Math.random() * w, Math.random() * h, 6, 6); }
    c.fillStyle = seam; c.fillRect(0, 0, w, 2); c.fillRect(0, 0, 2, h);
  }, 128, 128, [1 / 3, 1 / 3]);

  const m: Record<string, THREE.Material> = {
    antifoul: std(0x7a2c24, { roughness: 0.8 }),
    hullBlue: std(0x1d3f95, { roughness: 0.45 }),
    funnelBlue: std(0x1d3f95, { roughness: 0.45 }),
    white: std(0xf2f2ee, { roughness: 0.5 }),
    rail: std(0xf2f2ee, { roughness: 0.4 }),
    carWall: lit(0xe6e6e0, 0.12, { roughness: 0.7 }),
    carDeck: std(0x2f5590, { roughness: 0.75, map: plate('#2f5590', '#24467a') }),
    yellow: std(0xe2b21c, { roughness: 0.6 }),
    deckhead: lit(0x9aa0a4, 0.12, { roughness: 0.8 }),
    beam: lit(0x8f959a, 0.1, { roughness: 0.8 }),
    pipe: std(0x9e9e9a, { roughness: 0.6 }),
    lamp: std(0xffffff, { emissive: 0xf4f6ff, emissiveIntensity: 1.6 }),
    light: std(0xffffff, { emissive: 0xfff6e2, emissiveIntensity: 1.4 }),
    lampWhite: std(0xffffff, { emissive: 0xffffee, emissiveIntensity: 0.8 }),
    lampGreen: std(0x22aa44, { emissive: 0x22cc44, emissiveIntensity: 1.2 }),
    carpet: lit(0xffffff, 0.2, { map: carpet, roughness: 0.95, color: carpet ? 0xffffff : 0x7a1b1d, emissiveMap: carpet }),
    carpet2: lit(0xffffff, 0.2, { map: carpet, roughness: 0.95, color: carpet ? 0xe8e0e0 : 0x7a1b1d, emissiveMap: carpet }),
    ceiling: lit(0xf1f0ea, 0.3, { map: slats, roughness: 0.8 }),
    interior: lit(0xe9e4da, 0.22, { roughness: 0.8 }),
    stairWall: lit(0xeeeee8, 0.2, { roughness: 0.8 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x24323f, roughness: 0.05, metalness: 0.7, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }),
    frame: std(0x55585c, { roughness: 0.5, metalness: 0.3 }),
    stairs: lit(0x2c58b5, 0.15, { roughness: 0.5 }),
    tread: lit(0x355fb0, 0.15, { roughness: 0.8 }),
    handrail: lit(0x2c58b5, 0.15, { roughness: 0.35 }),
    balustrade: lit(0xf4f4f0, 0.2, { roughness: 0.4 }),
    sunDeck: std(0x7d8a82, { roughness: 0.85, map: plate('#7d8a82', '#6a766f') }),
    wood: lit(0x8a5a2e, 0.15, { roughness: 0.6 }),
    seatBack: lit(0xffffff, 0.15, { map: check, roughness: 0.9, color: check ? 0xffffff : 0x8a6a55 }),
    seatBack2: lit(0xffffff, 0.15, { map: check, roughness: 0.9, color: check ? 0xc9b0a0 : 0x8a6a55 }),
    seatBase: lit(0x2e3c66, 0.15, { roughness: 0.9 }),
    tableTop: lit(0x2a2622, 0.12, { roughness: 0.3 }),
    chrome: std(0xb8bcc0, { roughness: 0.25, metalness: 0.9 }),
    bar: lit(0xd9772a, 0.25, { roughness: 0.6 }),
    shelf: lit(0x6a4a32, 0.2, { roughness: 0.6 }),
    screen: std(0x10203a, { emissive: 0x3a6ab0, emissiveIntensity: 0.9, roughness: 0.2 }),
    console: lit(0x6f747a, 0.12, { roughness: 0.6 }),
    consoleTop: lit(0x3b3f45, 0.12, { roughness: 0.5 }),
    chartTable: lit(0xd8cfb8, 0.2, { roughness: 0.7 }),
    bridgeFloor: lit(0x5d6066, 0.12, { roughness: 0.9 }),
    black: std(0x1b1d22, { roughness: 0.6 }),
    door: lit(0xcfc8b8, 0.2, { roughness: 0.6 }),
    signBlue: std(0x1d3f95, { emissive: 0x1d3f95, emissiveIntensity: 0.4 }),
    signGreen: std(0x1f8a4c, { emissive: 0x1f8a4c, emissiveIntensity: 0.6 }),
    red: std(0xc02020, { roughness: 0.5 }),
    orange: std(0xef6a1e, { roughness: 0.5 }),
    liferaft: std(0xf0f0ea, { roughness: 0.5 }),
    radar: std(0x2a2c30, { roughness: 0.5 }),
    iron: std(0x4a4f55, { roughness: 0.55, metalness: 0.55 }),
    ironDark: std(0x33373c, { roughness: 0.65, metalness: 0.5 }),
    ironRail: std(0x8b9299, { roughness: 0.4, metalness: 0.7 }),
    ramp: std(0x2a52a8, { roughness: 0.6 }),
    rampBar: std(0x23468f, { roughness: 0.7 }),
    rampStripe: std(0xe2b21c, { roughness: 0.6 }),
    flagG: std(0x169b46), flagW: std(0xf4f4f4), flagR: std(0xcd212a),
  };
  return m;
}

/** a transparent texture with lettering (canvas, only in the browser) */
function lettering(key: string): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const spec: Record<string, { w: number; h: number; draw: (c: CanvasRenderingContext2D, w: number, h: number) => void }> = {
    // the company's name in its blue italic script, as on the ship's sides
    delcomar: { w: 2048, h: 496, draw: (c, w, h) => {
      c.fillStyle = '#1d3f95'; c.textBaseline = 'alphabetic';
      c.font = `italic 700 ${h * 0.92}px Georgia, 'Times New Roman', serif`;
      c.textAlign = 'center';
      c.fillText('Delcomar', w / 2, h * 0.8, w * 0.98);
    } },
    // the D on the funnel
    logo: { w: 512, h: 245, draw: (c, w, h) => {
      c.fillStyle = '#1d3f95'; c.font = `italic 700 ${h * 1.05}px Georgia, serif`; c.textAlign = 'center';
      c.fillText('D', w / 2, h * 0.88);
    } },
    name: { w: 1024, h: 190, draw: (c, w, h) => {
      c.fillStyle = '#1c2340'; c.font = `600 ${h * 0.8}px 'Arial Narrow', Arial, sans-serif`; c.textAlign = 'center';
      c.fillText('GB CONTE', w / 2, h * 0.82, w * 0.96);
    } },
    stern: { w: 1024, h: 270, draw: (c, w, h) => {
      c.fillStyle = '#1c2340'; c.textAlign = 'center';
      c.font = `600 ${h * 0.46}px 'Arial Narrow', Arial, sans-serif`; c.fillText('GB CONTE', w / 2, h * 0.45, w * 0.95);
      c.font = `600 ${h * 0.34}px 'Arial Narrow', Arial, sans-serif`; c.fillText('CAGLIARI', w / 2, h * 0.92, w * 0.95);
    } },
    bar: { w: 512, h: 66, draw: (c, w, h) => {
      c.fillStyle = '#1d3f95'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#ffffff'; c.font = `700 ${h * 0.7}px Arial, sans-serif`; c.textAlign = 'center';
      c.fillText('BAR  ·  CAFFETTERIA', w / 2, h * 0.76, w * 0.95);
    } },
  };
  const s = spec[key];
  if (!s) return null;
  const cv = document.createElement('canvas');
  cv.width = s.w; cv.height = s.h;
  s.draw(cv.getContext('2d')!, s.w, s.h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** inside materials do not cast shadows (the sun never reaches them): fewer objects in the shadow pass */
const OUTSIDE = new Set(['antifoul', 'hullBlue', 'funnelBlue', 'white', 'rail', 'ramp', 'radar', 'liferaft', 'orange', 'black', 'chrome', 'iron', 'ironDark', 'ironRail', 'yellow']);

export function shipMesh(ship: Ship): { ship: THREE.Group; ramp: THREE.Group; base: THREE.Group } {
  const mats = materials();
  const group = ship.geom!.build(mats, (k) => ({ cast: OUTSIDE.has(k), receive: true }));
  // one picture per kind of decal, shared by its copies (the name on both sides, the logo on both funnel faces):
  // the 2048 px Delcomar script alone is 5 MB on the card for each copy
  const maps = new Map<string, THREE.Texture | null>();
  for (const d of ship.decals) {
    if (!maps.has(d.key)) maps.set(d.key, lettering(d.key));
    const map = maps.get(d.key)!;
    if (!map) continue;
    const [a, b, c, e] = d.corners;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...e], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
    if (d.key === 'bar') { mat.emissive = new THREE.Color(0xffffff); mat.emissiveMap = map; mat.emissiveIntensity = 0.5; }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `decal:${d.key}`;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const ramp = ship.rampGeom!.build(mats, (k) => ({ cast: OUTSIDE.has(k), receive: true }));
  ramp.name = 'ferry-ramp';
  const base = ship.baseGeom!.build(mats, (k) => ({ cast: OUTSIDE.has(k), receive: true }));
  base.name = 'ferry-base';
  return { ship: group, ramp, base };
}
