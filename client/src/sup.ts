import * as THREE from 'three';
import type { Player } from './player';
import type { Character } from './character';
import type { CarHands, HandTarget } from './anims';
import { cleanSupShared, type SupPoseInfo, type SupPoseKind, type SupShared } from './supsave';
import { KeyHint, controlsMode } from './keyhint';

/**
 * SUP activity at Spiaggia Guidi (Danilo, 14 Dec 2026).
 *
 * Five colourful boards with a paddle each wait on the shore where the beach path
 * comes down. F (tap the prompt on a phone, X on a pad) takes one: the character
 * stands centred on the board, feet on the deck and both hands on the paddle, and
 * the board is launched into the shallows. There is no motor and no automatic
 * paddling: every press of the dedicated right-hand stroke button (also Space/X,
 * pad RT/RB) is one paddle stroke, alternating sides, and the board coasts and
 * slows between strokes. The turn arrows are on the LEFT of the screen (A/D or
 * Q/E, pad stick/d-pad); on the right, under the big stroke button, two smaller
 * buttons sit down (C, paddling seated works) and lie down (B, no paddling
 * lying: the stroke button is disabled until standing or sitting again).
 * Two people fit on a board: a second player interacts with an occupied board
 * and joins the free slot with their own paddle and pose; both strokes push
 * the board (the server arbitrates the slots, supsave.ts, and relays the
 * second rider's strokes/steering to the rider simulating the board).
 * F again gets off in the shallows or on the sand; getting off in deep water
 * leaves the swimmer in the sea and the board returns to the beach rack when
 * the last rider leaves it.
 *
 * Position: the game's published places index puts "Spiagga Guidi" at
 * (2610.5, 4305.8) in local metres (OSM-derived world data). The coast there
 * runs north-west/south-east (Giunco -> Punta Nera -> Guidi -> La Bobba), so the
 * boards line up along that tangent with their noses to the south-east sea.
 * Exact resting/launch spots are searched on the real terrain heights at
 * runtime, so the boards sit on sand above the waterline and launch where the
 * water is deep enough to float, whatever the detailed tile says.
 */

export const GUIDI = { x: 2610.5, z: 4305.8 };
/** along the shore (north-west -> south-east) and out to sea (south-east) */
export const SHORE_TANGENT = { x: -0.72, z: 0.70 };
export const SEA_DIR = { x: 0.70, z: 0.72 };
/** board heading when launched: nose (-z local) pointing out to sea */
export const SUP_YAW = Math.atan2(-SEA_DIR.x, -SEA_DIR.z);
export const BOARD_LENGTH = 3.2;
export const BOARD_WIDTH = 0.82;
export const DECK_Y = 0.16;          // deck top above the board group's origin
const STROKE_TIME = 0.72;            // one paddle stroke, seconds
const MAX_SPEED = 3.4;               // m/s, a brisk SUP pace

export type SupPose = 'stand' | 'sit' | 'lie';
export const poseKind = (p: SupPose): SupPoseKind => (p === 'sit' ? 1 : p === 'lie' ? 2 : 0);
export const poseOfKind = (k: SupPoseKind): SupPose => (k === 1 ? 'sit' : k === 2 ? 'lie' : 'stand');
/** lying down you cannot paddle: the stroke button is disabled until up again */
export const canPaddle = (p: SupPose): boolean => p !== 'lie';
/** where a rider stands/sits/lies on the deck (board-local z, nose -z): alone
 * centred, two aboard front and rear with room for both paddles */
export const slotZ = (slot: number, crew: number): number =>
  crew <= 1 ? 0.05 : slot === 0 ? -0.62 : 0.72;
/** HUD layout (Danilo): stroke big on the right, turn arrows on the left,
 * sit/lie on the right and slightly smaller than the stroke button */
export const SUP_HUD = {
  paddle: { side: 'right', size: 76 },
  turn: { side: 'left', size: 60 },
  sit: { side: 'right', size: 52 },
  lie: { side: 'right', size: 52 },
  exit: { side: 'right', size: 52 },
} as const;

/** Which controls the SUP shows: touch buttons only on a coarse pointer
 * (phone/tablet, touch.ts isTouch), key hints on desktop. A touchscreen
 * laptop has a fine primary pointer, so it gets the keys, not the buttons. */
export const supHudMode = controlsMode;

/** Every desktop key that works on the board, as shown in the HUD. Kept next
 * to the key handler below so the two cannot drift apart unnoticed. */
export const SUP_DESKTOP_KEYS =
  '<kbd>Spazio</kbd>/<kbd>X</kbd>/<kbd>W</kbd> remata · <kbd>A</kbd><kbd>D</kbd> gira (anche Q/E, ←/→) · ' +
  '<kbd>C</kbd> siediti/alzati · <kbd>B</kbd> sdraiati/alzati · <kbd>F</kbd> scendi';

export interface SupState {
  x: number; z: number; yaw: number; speed: number;
  strokes: number; side: 1 | -1; phase: number; grounded: boolean;
}

export const supStart = (x: number, z: number, yaw = SUP_YAW): SupState =>
  ({ x, z, yaw, speed: 0, strokes: 0, side: 1, phase: 1, grounded: false });

/**
 * One press = one stroke: an impulse along the nose, the paddle swaps side for
 * the next stroke. Returns false when a stroke is already under way (the press
 * is not queued and never becomes an automatic second stroke).
 */
export function strokeSup(s: SupState, impulse = 1.05): boolean {
  if (s.phase < 0.55) return false;
  s.phase = 0;
  s.side = (s.side === 1 ? -1 : 1) as 1 | -1;
  s.strokes += 1;
  s.speed = Math.min(MAX_SPEED, s.speed + impulse);
  s.grounded = false;
  return true;
}

/** a rider's stroke applied to the board: standing pulls harder than seated,
 * lying cannot paddle. Callers must not zero s.phase first — strokeSup's gate
 * would refuse every stroke and the board would never leave the shore. */
export function strokeBoard(s: SupState, pose: SupPose): boolean {
  if (!canPaddle(pose)) return false;
  return strokeSup(s, pose === 'sit' ? 0.8 : 1.05);
}

const SEA_U = (() => { const l = Math.hypot(SEA_DIR.x, SEA_DIR.z); return { x: SEA_DIR.x / l, z: SEA_DIR.z / l }; })();
/** board's right-hand side on the sand (local +x after the resting yaw) */
const RIGHT_U = { x: Math.cos(SUP_YAW), z: -Math.sin(SUP_YAW) };

/** terrain heights under the resting board's footprint (nose towards the sea) */
function footprint(heightAt: (x: number, z: number) => number, cx: number, cz: number) {
  const pts: { u: number; v: number; h: number }[] = [];
  for (const u of [-1.45, -0.72, 0, 0.72, 1.45]) {
    for (const v of [-0.34, 0, 0.34]) {
      pts.push({ u, v, h: heightAt(cx + SEA_U.x * u + RIGHT_U.x * v, cz + SEA_U.z * u + RIGHT_U.z * v) });
    }
  }
  return pts;
}

/**
 * How a board rests on the sand at (x, z): pitched and rolled with the beach
 * slope fitted under its footprint, hull bottom just on the surface. Flat on
 * Guidi's steep shore the uphill half of the board was buried in the sand and
 * the nose hung over the water.
 */
export function restPose(heightAt: (x: number, z: number) => number, x: number, z: number):
  { y: number; pitch: number; roll: number; minH: number } {
  const pts = footprint(heightAt, x, z);
  const mean = (f: (p: typeof pts[number]) => boolean) => {
    const sel = pts.filter(f);
    return sel.reduce((s, p) => s + p.h, 0) / sel.length;
  };
  const c = mean(() => true);
  const a = (mean((p) => p.u === 1.45) - mean((p) => p.u === -1.45)) / 2.9;   // slope towards the sea
  const b = (mean((p) => p.v === 0.34) - mean((p) => p.v === -0.34)) / 0.68; // slope to the right
  const maxResidual = Math.max(...pts.map((p) => p.h - (c + a * p.u + b * p.v)));
  const lift = Math.max(0, Math.min(0.1, maxResidual - 0.015));
  return {
    // hull bottom sits ~0.025 under the group origin; a centimetre of sand
    // contact, plus lift so a bump under one corner does not bury it
    y: c + 0.035 + lift,
    pitch: Math.atan(a),
    roll: Math.atan(b),
    minH: Math.min(...pts.map((p) => p.h)),
  };
}

/** a dry resting spot near (x, z): walk inland until the whole board footprint
 * is on dry sand (nose included), not just its centre above the waterline */
export function findShoreSpot(heightAt: (x: number, z: number) => number, x: number, z: number):
  { x: number; z: number } {
  for (let d = -8; d <= 40; d += 0.5) {
    const px = x - SEA_U.x * d, pz = z - SEA_U.z * d;
    const pose = restPose(heightAt, px, pz);
    if (pose.minH > 0.04 && heightAt(px, pz) < 2.8 && Math.abs(pose.pitch) < 0.38) return { x: px, z: pz };
  }
  return { x, z };
}

/** where the board floats when launched: seaward until the whole board —
 * tail and fin included — is in water deep enough to paddle away */
export function findLaunchSpot(home: { x: number; z: number },
  heightAt: (x: number, z: number) => number, seaAt: (x: number, z: number) => number):
  { x: number; z: number } {
  const depth = (x: number, z: number) => seaAt(x, z) - heightAt(x, z);
  for (let d = 0; d <= 64; d += 1) {
    const px = home.x + SEA_U.x * d, pz = home.z + SEA_U.z * d;
    if (depth(px, pz) >= 0.42
      && depth(px - SEA_U.x * 1.45, pz - SEA_U.z * 1.45) >= 0.22
      && depth(px + SEA_U.x * 1.45, pz + SEA_U.z * 1.45) >= 0.22) return { x: px, z: pz };
  }
  return { x: home.x + SEA_U.x * 18, z: home.z + SEA_U.z * 18 };
}

/**
 * Physics step. turn: -1 right, +1 left (yaw grows to the left, as elsewhere).
 * groundAt/seaAt give the sea floor and surface; the board stops where the
 * floor rises to within a fin's depth of the surface (sand, rocks, shore).
 */
export function stepSup(s: SupState, dt: number, turn: number,
  groundAt: (x: number, z: number) => number, seaAt: (x: number, z: number) => number): SupState {
  const o = { ...s };
  o.phase = Math.min(1, o.phase + dt / STROKE_TIME);
  const steer = Math.max(-1, Math.min(1, turn));
  o.yaw += steer * dt * (0.55 + Math.min(0.5, Math.abs(o.speed) * 0.16));
  o.speed *= Math.exp(-dt * 0.42);                       // hull drag: it coasts, then stops
  if (Math.abs(o.speed) < 0.01) o.speed = 0;
  const fx = -Math.sin(o.yaw), fz = -Math.cos(o.yaw);
  const nx = o.x + fx * o.speed * dt, nz = o.z + fz * o.speed * dt;
  const noseX = nx + fx * (BOARD_LENGTH / 2), noseZ = nz + fz * (BOARD_LENGTH / 2);
  const blocked = groundAt(nx, nz) > seaAt(nx, nz) - 0.16
    || groundAt(noseX, noseZ) > seaAt(noseX, noseZ) - 0.16;
  if (blocked && o.speed > 0) { o.speed = 0; o.grounded = true; }
  else {
    o.x = nx; o.z = nz;
    // stopped a fin's length short of the sand still counts as grounded
    const aheadX = noseX + fx * 0.3, aheadZ = noseZ + fz * 0.3;
    o.grounded = blocked || (s.grounded && o.speed === 0
      && groundAt(aheadX, aheadZ) > seaAt(aheadX, aheadZ) - 0.16);
  }
  return o;
}

/**
 * Where the paddle is during a stroke, in board-local metres (nose -z, deck at
 * DECK_Y, feet at the origin): the blade plants ahead on `side`, pulls back
 * through the water and lifts out; the top grip stays in front of the chest.
 * Hands: the hand opposite the blade holds the top grip, the blade-side hand
 * holds the shaft lower down (real SUP technique, swapping every stroke).
 */
export function paddlePose(side: 1 | -1, phase: number, pose: SupPose = 'stand', zOff = 0) {
  const u = Math.max(0, Math.min(1, phase));
  const pull = Math.sin(Math.min(1, u / 0.78) * Math.PI / 2);       // plant -> pull -> exit
  const lift = u > 0.78 ? (u - 0.78) / 0.22 : 0;                    // blade out, swinging forward
  const seated = pose === 'sit';
  const blade = new THREE.Vector3(
    side * (seated ? 0.50 : 0.54),
    -0.10 + lift * 0.42 + (u === 0 ? 0.30 : 0),
    zOff + (seated ? -0.62 : -0.78) + pull * (seated ? 1.18 : 1.42) - lift * 0.55,
  );
  const top = new THREE.Vector3(side * 0.16, DECK_Y + (seated ? 0.86 : 1.34), zOff + (blade.z - zOff) * 0.32 - 0.08);
  const shaft = top.clone().sub(blade).normalize();
  const lower = blade.clone().addScaledVector(shaft, seated ? 0.88 : 1.02);
  return { blade, top, lower, shaft, inWater: u > 0.02 && u < 0.78 };
}

const mat = (c: number, r = 0.55) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: 0.04 });

/** one SUP board (nose -z) with deck pad, stripes, fin, leash and its paddle */
export function makeSupBoard(colour: number, accent: number): { group: THREE.Group; paddle: THREE.Group } {
  const g = new THREE.Group(); g.name = 'sup-guidi';
  const L = BOARD_LENGTH / 2, W = BOARD_WIDTH / 2;
  const shape = new THREE.Shape();
  shape.moveTo(0, L);
  shape.bezierCurveTo(W * 0.92, L * 0.72, W, L * 0.18, W, -L * 0.42);
  shape.bezierCurveTo(W, -L * 0.86, W * 0.62, -L, 0, -L);
  shape.bezierCurveTo(-W * 0.62, -L, -W, -L * 0.86, -W, -L * 0.42);
  shape.bezierCurveTo(-W, L * 0.18, -W * 0.92, L * 0.72, 0, L);
  const hullGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.13, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.03, bevelSegments: 2, curveSegments: 20 });
  hullGeo.rotateX(-Math.PI / 2);                    // shape +y (nose) -> -z, thickness -> +y
  const hull = new THREE.Mesh(hullGeo, mat(colour, 0.38));
  hull.name = 'sup-hull'; hull.castShadow = true; hull.receiveShadow = true; g.add(hull);
  const padGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.018, bevelEnabled: false, curveSegments: 20 });
  padGeo.rotateX(-Math.PI / 2); padGeo.scale(0.82, 1, 0.86);
  const pad = new THREE.Mesh(padGeo, mat(0x27313a, 0.95));
  pad.name = 'sup-deck-pad'; pad.position.y = DECK_Y - 0.018; pad.receiveShadow = true; g.add(pad);
  for (const sx of [-0.24, 0.24]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.012, 2.35), mat(accent, 0.45));
    stripe.name = 'sup-stripe'; stripe.position.set(sx, DECK_Y + 0.004, -0.12); g.add(stripe);
  }
  const noseStripe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.012, 0.5), mat(0xf6f2e8, 0.5));
  noseStripe.position.set(0, DECK_Y + 0.004, -1.22); noseStripe.rotation.y = 0.0; g.add(noseStripe);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.24, 0.34), mat(0x1c242c, 0.6));
  fin.name = 'sup-fin'; fin.position.set(0, -0.10, 1.28); fin.rotation.x = 0.18; g.add(fin);
  const leash = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 8, 24), mat(accent, 0.7));
  leash.name = 'sup-leash'; leash.position.set(0.18, DECK_Y + 0.03, 1.18); leash.rotation.x = Math.PI / 2; g.add(leash);
  // the paddle: blade at the group origin, shaft up +y to the T-grip
  const paddle = new THREE.Group(); paddle.name = 'sup-paddle';
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 1.72, 10), mat(0x2b333b, 0.45));
  shaft.name = 'paddle-shaft'; shaft.position.y = 1.02; shaft.castShadow = true; paddle.add(shaft);
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0, 0.52);
  bladeShape.bezierCurveTo(0.13, 0.42, 0.15, 0.16, 0.09, 0.0);
  bladeShape.quadraticCurveTo(0, -0.05, -0.09, 0.0);
  bladeShape.bezierCurveTo(-0.15, 0.16, -0.13, 0.42, 0, 0.52);
  const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(bladeShape, { depth: 0.025, bevelEnabled: false, curveSegments: 14 }), mat(accent, 0.42));
  blade.name = 'paddle-blade'; blade.position.z = -0.012; blade.castShadow = true; paddle.add(blade);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.24, 10), mat(0x141a20, 0.65));
  grip.name = 'paddle-grip'; grip.rotation.z = Math.PI / 2; grip.position.y = 1.90; paddle.add(grip);
  g.add(paddle);
  return { group: g, paddle };
}

/** the little beach sign by the boards */
function makeSign(): THREE.Group {
  const g = new THREE.Group(); g.name = 'sup-guidi-sign';
  for (const sx of [-0.55, 0.55]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.25, 8), mat(0x7a5c3e, 0.9));
    post.position.set(sx, 0.62, 0); post.castShadow = true; g.add(post);
  }
  const cv = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (cv) { cv.width = 512; cv.height = 192; }
  const ctx = cv?.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0e6e8c'; ctx.fillRect(0, 0, 512, 192);
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center';
    ctx.font = 'bold 72px system-ui'; ctx.fillText('SUP', 256, 82);
    ctx.font = '600 40px system-ui'; ctx.fillText('Spiaggia Guidi', 256, 142);
  }
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.56, 0.05),
    new THREE.MeshStandardMaterial({ map: cv ? new THREE.CanvasTexture(cv) : undefined, color: 0x0e6e8c, roughness: 0.7 }));
  board.position.y = 1.18; board.castShadow = true; g.add(board);
  return g;
}

export interface SupNet {
  id(): string | undefined;
  connected(): boolean;
  send(m: Record<string, unknown>): void;
}

export interface SupDeps {
  player: Player; character: Character; camera: THREE.PerspectiveCamera; scene: THREE.Scene;
  heightAt(x: number, z: number): number;
  seaAt(x: number, z: number): number;
  touch: boolean;
  blocked: () => boolean;
  net?: SupNet;
}

interface RiderAnim { pose: SupPose; phase: number; side: 1 | -1 }

interface Board {
  idx: number;
  group: THREE.Group; paddles: THREE.Group[];
  home: { x: number; z: number }; state: SupState;
  /** who is aboard by slot (player ids; 'local' offline), and their pose/paddle */
  slots: (string | null)[]; riders: RiderAnim[];
  /** shared state target while somebody else simulates this board */
  remote?: { x: number; z: number; yaw: number; speed: number };
}

const COLOURS: [number, number][] = [
  [0xffcf3f, 0x0e6e8c], [0x19b5a6, 0xff6b4a], [0xff6b4a, 0x1450a0],
  [0x3f8cff, 0xffcf3f], [0xf2f0e6, 0xe23b6e],
];

const freshRider = (): RiderAnim => ({ pose: 'stand', phase: 1, side: 1 });

/** how far an idle board is drawn (m) */
const SUP_VIEW = 180;

export class SupGuidi {
  /** the board the local player is on, and their slot on it */
  active: Board | null = null;
  slot = 0;
  pose: SupPose = 'stand';
  private boards: Board[] = [];
  private sign = makeSign();
  private keys = new Set<string>();
  private turnButtons = { left: false, right: false };
  private padWas = { stroke: false, sit: false, lie: false, exit: false };
  private prompt: HTMLButtonElement;
  private hudRight: HTMLDivElement;
  private hudLeft: HTMLDivElement;
  private paddleBtn: HTMLButtonElement;
  private sitBtn: HTMLButtonElement;
  private lieBtn: HTMLButtonElement;
  private info: HTMLDivElement;
  private keysHint: KeyHint;
  private camPos = new THREE.Vector3();
  private time = 0;
  private refreshT = 0;
  private poseBlend = 1;
  private remoteTurn = 0;
  private remoteTurnAt = -9;
  private sentTurn = 0;
  private stateT = 0;
  private notice = '';
  private noticeT = 0;

  constructor(private d: SupDeps) {
    COLOURS.forEach(([c, a], i) => {
      const { group, paddle } = makeSupBoard(c, a);
      const second = makeSupBoard(c, a).paddle;   // the second rider's own paddle
      second.name = 'sup-paddle-2';
      group.add(second);
      const off = (i - 2) * 2.6;
      const base = { x: GUIDI.x + SHORE_TANGENT.x * off, z: GUIDI.z + SHORE_TANGENT.z * off };
      const home = this.shoreSpot(base.x, base.z);
      const b: Board = {
        idx: i, group, paddles: [paddle, second], home, state: supStart(home.x, home.z),
        slots: [null, null], riders: [freshRider(), freshRider()],
      };
      this.boards.push(b);
      d.scene.add(group);
      this.restBoard(b);
    });
    const signSpot = this.shoreSpot(GUIDI.x - SHORE_TANGENT.x * 8.5, GUIDI.z - SHORE_TANGENT.z * 8.5);
    this.sign.position.set(signSpot.x, Math.max(0, d.heightAt(signSpot.x, signSpot.z)), signSpot.z);
    this.sign.rotation.y = SUP_YAW + Math.PI;
    d.scene.add(this.sign);

    this.prompt = document.createElement('button');
    this.prompt.id = 'sup-prompt';
    // on desktop this is a key prompt, not a button: it must not take the
    // mouse (or the focus, which would eat the Space strokes)
    this.prompt.style.cssText = `position:fixed;left:50%;bottom:18%;transform:translateX(-50%);background:rgba(8,42,56,.85);color:#fff;border:2px solid rgba(255,255,255,.55);padding:11px 18px;border-radius:999px;font:600 15px system-ui;z-index:40;display:none;touch-action:none;pointer-events:${d.touch ? 'auto' : 'none'}`;
    this.prompt.onclick = () => this.interact();
    document.body.appendChild(this.prompt);

    const mkBtn = (parent: HTMLElement, label: string, title: string, size: number,
      down: () => void, up?: () => void) => {
      const b = document.createElement('button'); b.textContent = label; b.title = title;
      b.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;border:2px solid rgba(255,255,255,.7);background:rgba(8,42,56,.68);color:#fff;font-size:${Math.round(size * 0.42)}px;touch-action:none`;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); down(); });
      if (up) { b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); b.addEventListener('pointercancel', up); }
      parent.appendChild(b); return b;
    };
    // right: the big stroke button, sit/lie a little smaller under it, exit, info
    this.hudRight = document.createElement('div'); this.hudRight.id = 'sup-hud-right';
    this.hudRight.style.cssText = 'position:fixed;right:14px;top:50%;transform:translateY(-50%);display:none;flex-direction:column;gap:10px;z-index:41;align-items:center';
    this.paddleBtn = mkBtn(this.hudRight, '🏄', 'Remata (Spazio)', SUP_HUD.paddle.size, () => this.stroke());
    const poseRow = document.createElement('div');
    poseRow.style.cssText = 'display:flex;gap:10px';
    this.hudRight.appendChild(poseRow);
    this.sitBtn = mkBtn(poseRow, '🪑', 'Siediti / alzati (C) — da seduto si rema', SUP_HUD.sit.size, () => this.setPose(this.pose === 'sit' ? 'stand' : 'sit'));
    this.lieBtn = mkBtn(poseRow, '🛌', 'Sdraiati / alzati (B) — da sdraiato non si rema', SUP_HUD.lie.size, () => this.setPose(this.pose === 'lie' ? 'stand' : 'lie'));
    mkBtn(this.hudRight, '🚪', 'Scendi dal SUP (F)', SUP_HUD.exit.size, () => this.interact());
    this.info = document.createElement('div');
    this.info.id = 'sup-info';
    this.info.style.cssText = 'color:#fff;background:rgba(8,42,56,.68);border-radius:10px;padding:5px 9px;font:600 13px system-ui;text-align:center;white-space:pre-line';
    if (d.touch) this.hudRight.appendChild(this.info);
    else {
      this.info.style.cssText += ';position:fixed;right:14px;top:50%;transform:translateY(-50%);z-index:41;display:none;pointer-events:none';
      document.body.appendChild(this.info);
    }
    this.keysHint = new KeyHint('sup-keys');
    document.body.appendChild(this.hudRight);
    // left: the turn arrows
    this.hudLeft = document.createElement('div'); this.hudLeft.id = 'sup-hud-left';
    this.hudLeft.style.cssText = 'position:fixed;left:14px;top:50%;transform:translateY(-50%);display:none;flex-direction:row;gap:10px;z-index:41;align-items:center';
    const turnBtn = (label: string, title: string, side: 'left' | 'right') =>
      mkBtn(this.hudLeft, label, title, SUP_HUD.turn.size,
        () => { this.turnButtons[side] = true; }, () => { this.turnButtons[side] = false; });
    turnBtn('↩', 'Gira a sinistra (A)', 'left');
    turnBtn('↪', 'Gira a destra (D)', 'right');
    document.body.appendChild(this.hudLeft);

    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'KeyF' && (this.active || this.nearest())) {
        e.stopImmediatePropagation();               // F here is the SUP, not free-fly
        if (!e.repeat) this.interact();
        return;
      }
      if (!this.active) return;
      if (['Space', 'KeyX', 'KeyW', 'KeyA', 'KeyD', 'KeyQ', 'KeyE', 'ArrowLeft', 'ArrowRight', 'KeyC', 'KeyB'].includes(e.code)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.keys.add(e.code);
        if (!e.repeat && (e.code === 'Space' || e.code === 'KeyX' || e.code === 'KeyW')) this.stroke();  // W too: desktop hands expect it to go forward
        if (!e.repeat && e.code === 'KeyC') this.setPose(this.pose === 'sit' ? 'stand' : 'sit');
        if (!e.repeat && e.code === 'KeyB') this.setPose(this.pose === 'lie' ? 'stand' : 'lie');
      }
    }, true);
    addEventListener('keyup', (e) => this.keys.delete(e.code), true);
    addEventListener('blur', () => { this.keys.clear(); this.turnButtons.left = this.turnButtons.right = false; });
  }

  get busy() { return this.active !== null; }
  private get myId() { return this.d.net?.id() ?? 'local'; }
  private crew(b: Board) { return b.slots.filter(Boolean).length; }
  /** the local player simulates the board when in slot 0, or alone in slot 1 */
  private get owner() {
    if (!this.active) return false;
    return this.slot === 0 || !this.active.slots[0];
  }

  /** sit / lie / stand; lying disables paddling until up again */
  setPose(p: SupPose): boolean {
    if (!this.active || p === this.pose) return false;
    this.pose = p;
    this.poseBlend = 0;
    this.active.riders[this.slot].pose = p;
    this.d.net?.send({ t: 'sup', a: 'pose', board: this.active.idx, pose: poseKind(p) });
    this.refreshHud();
    return true;
  }

  private refreshHud() {
    const lying = !canPaddle(this.pose);
    this.paddleBtn.disabled = lying;
    this.paddleBtn.style.opacity = lying ? '0.35' : '1';
    this.paddleBtn.title = lying ? 'Da sdraiato non si rema: alzati o siediti' : 'Remata (Spazio)';
    this.sitBtn.textContent = this.pose === 'sit' ? '🧍' : '🪑';
    this.lieBtn.textContent = this.pose === 'lie' ? '🧍' : '🛌';
    this.sitBtn.style.background = this.pose === 'sit' ? 'rgba(14,110,140,.9)' : 'rgba(8,42,56,.68)';
    this.lieBtn.style.background = this.pose === 'lie' ? 'rgba(14,110,140,.9)' : 'rgba(8,42,56,.68)';
  }

  private shoreSpot(x: number, z: number): { x: number; z: number } {
    return findShoreSpot((px, pz) => this.d.heightAt(px, pz), x, z);
  }

  private launchSpot(b: Board): { x: number; z: number } {
    return findLaunchSpot(b.home, (px, pz) => this.d.heightAt(px, pz), (px, pz) => this.d.seaAt(px, pz));
  }

  /** the nearest board to take or join (occupied boards are where they float) */
  private nearest(): Board | null {
    if (this.active || this.d.blocked()) return null;
    const p = this.d.player.pos;
    let best: Board | null = null, bd = 4.6;
    for (const b of this.boards) {
      const at = this.crew(b) ? b.state : b.home;
      const dist = Math.hypot(p.x - at.x, p.z - at.z);
      if (dist < bd) { bd = dist; best = b; }
    }
    return best;
  }

  /** board resting on the sand, pitched/rolled with the beach slope under it,
   * both paddles lying beside it */
  private restBoard(b: Board) {
    const pose = restPose((px, pz) => this.d.heightAt(px, pz), b.home.x, b.home.z);
    b.group.position.set(b.home.x, pose.y, b.home.z);
    b.group.rotation.set(pose.pitch, SUP_YAW, pose.roll, 'YXZ');
    b.paddles[0].position.set(0.62, DECK_Y + 0.05, 0.25);
    b.paddles[0].rotation.set(Math.PI / 2, 0, 0.12);
    b.paddles[1].position.set(-0.62, DECK_Y + 0.05, 0.25);
    b.paddles[1].rotation.set(Math.PI / 2, 0, -0.12);
    b.state = supStart(b.home.x, b.home.z);
    b.remote = undefined;
  }

  interact(): boolean {
    if (this.active) { this.dismount(); return true; }
    if (this.d.blocked()) return false;
    const b = this.nearest();
    if (!b) return false;
    if (this.crew(b) >= 2) { this.say('SUP pieno: già in 2'); return false; }
    const joining = this.crew(b) === 1;
    this.slot = joining ? (b.slots[0] ? 1 : 0) : 0;
    if (!joining) {
      const at = this.launchSpot(b);
      b.state = supStart(at.x, at.z);
    }
    b.slots[this.slot] = this.myId;
    b.riders[this.slot] = freshRider();
    this.active = b;
    this.pose = 'stand';
    this.poseBlend = 1;
    this.camPos.set(0, 0, 0);
    this.d.player.riding = true;
    this.d.player.fly = false;
    this.d.player.yaw = b.state.yaw;
    this.d.player.pitch = -0.18;
    this.d.net?.send({ t: 'sup', a: 'join', board: b.idx });
    if (supHudMode(this.d.touch) === 'keys') this.keysHint.show(SUP_DESKTOP_KEYS);
    this.refreshHud();
    this.syncBoard(b, 0);
    if (this.owner) this.sendState();
    return true;
  }

  private dismount() {
    const b = this.active;
    if (!b) return;
    const s = b.state;
    const sideX = Math.cos(s.yaw), sideZ = -Math.sin(s.yaw);
    const px = s.x + sideX * 1.15, pz = s.z + sideZ * 1.15;
    this.d.net?.send({ t: 'sup', a: 'leave', board: b.idx });
    b.slots[this.slot] = null;
    this.active = null;
    this.keysHint.hide();
    this.d.character.ride = null;
    this.d.player.riding = false;
    this.d.player.place(px, pz, s.yaw);
    if (!this.crew(b)) this.restBoard(b);   // last rider off: back to the beach rack
  }

  /** one press of the stroke button = one stroke (never lying down) */
  stroke(): boolean {
    const b = this.active;
    if (!b || !canPaddle(this.pose)) return false;
    const me = b.riders[this.slot];
    if (me.phase < 0.55) return false;
    me.phase = 0;
    me.side = (me.side === 1 ? -1 : 1) as 1 | -1;
    if (this.owner) {
      strokeBoard(b.state, this.pose);
      this.sendState();
    } else {
      // the simulating rider applies the impulse when the stroke reaches them
      this.d.net?.send({ t: 'sup', a: 'stroke', board: b.idx, pose: poseKind(this.pose) });
    }
    return true;
  }

  private say(msg: string) { this.notice = msg; this.noticeT = 2.5; }

  private sendState() {
    const b = this.active;
    if (!b || !this.d.net) return;
    this.d.net.send({
      t: 'sup', a: 'state', board: b.idx,
      x: +b.state.x.toFixed(2), z: +b.state.z.toFixed(2),
      yaw: +b.state.yaw.toFixed(3), speed: +b.state.speed.toFixed(2),
    });
  }

  /** shared-board messages from the server (sync.ts onSup) */
  netMsg(m: Record<string, unknown>) {
    if (m.a === 'joined') {
      const b = this.boards[m.board as number];
      if (!b || this.active !== b) return;
      if (m.ok === false) { this.say('SUP pieno: già in 2'); this.dismount(); return; }
      const slot = m.slot === 1 ? 1 : 0;
      if (slot !== this.slot) {             // somebody took the free slot first: move over
        b.slots[this.slot] = null;
        this.slot = slot;
        b.slots[slot] = this.myId;
        b.riders[slot] = { pose: this.pose, phase: 1, side: 1 };
      }
      const shared = cleanSupShared(m.shared);
      if (shared && !this.owner) this.applyShared(b, shared);
      return;
    }
    if (m.a === 'crew' || m.a === 'state') {
      const shared = cleanSupShared(m.shared ?? m);
      if (!shared) return;
      const b = this.boards[shared.board];
      if (b) this.applyShared(b, shared);
      return;
    }
    if (m.a === 'stroke') {
      const b = this.boards[m.board as number];
      const slot = m.slot === 1 ? 1 : 0;
      if (!b || slot === this.slot && this.active === b) return;
      const rider = b.riders[slot];
      rider.phase = 0;
      rider.side = (rider.side === 1 ? -1 : 1) as 1 | -1;
      if (this.active === b && this.owner && canPaddle(rider.pose)) {
        strokeBoard(b.state, rider.pose);
        this.sendState();
      }
      return;
    }
    if (m.a === 'turn') {
      if (this.active && this.owner && m.board === this.active.idx && typeof m.turn === 'number') {
        this.remoteTurn = Math.max(-1, Math.min(1, m.turn));
        this.remoteTurnAt = this.time;
      }
    }
  }

  private applyShared(b: Board, shared: SupShared) {
    const mine = this.active === b;
    b.slots = shared.slots.map((id) => (mine && id === this.myId ? id : id));
    if (mine) b.slots[this.slot] = this.myId;
    shared.poses.forEach((k, i) => { if (!(mine && i === this.slot)) b.riders[i].pose = poseOfKind(k); });
    if (!(mine && this.owner)) {
      b.remote = { x: shared.x, z: shared.z, yaw: shared.yaw, speed: shared.speed };
      if (!this.crew(b)) this.restBoard(b);
    }
  }

  /** what the pose message carries while aboard (main.ts), so others draw us on the board */
  poseInfo(): SupPoseInfo | undefined {
    if (!this.active) return undefined;
    const me = this.active.riders[this.slot];
    return { b: this.active.idx, slot: this.slot, pose: poseKind(this.pose), phase: +me.phase.toFixed(2), side: me.side };
  }

  private turnInput(): number {
    let turn = 0;
    if (this.keys.has('KeyA') || this.keys.has('KeyQ') || this.keys.has('ArrowLeft') || this.turnButtons.left) turn += 1;
    if (this.keys.has('KeyD') || this.keys.has('KeyE') || this.keys.has('ArrowRight') || this.turnButtons.right) turn -= 1;
    const stick = this.d.player.stick;
    if (Math.abs(stick.x) > 0.18) turn -= stick.x;
    const pad = navigator.getGamepads?.().find((p) => p?.connected);
    if (pad) {
      if (Math.abs(pad.axes[0] ?? 0) > 0.18) turn -= pad.axes[0] ?? 0;
      if (pad.buttons[14]?.pressed) turn += 1;
      if (pad.buttons[15]?.pressed) turn -= 1;
      const edge = (name: keyof typeof this.padWas, pressed: boolean, fn: () => void) => {
        if (pressed && !this.padWas[name]) fn();
        this.padWas[name] = pressed;
      };
      edge('stroke', !!(pad.buttons[7]?.pressed || pad.buttons[5]?.pressed), () => this.stroke());
      edge('sit', !!pad.buttons[4]?.pressed, () => this.setPose(this.pose === 'sit' ? 'stand' : 'sit'));   // LB
      edge('lie', !!pad.buttons[3]?.pressed, () => this.setPose(this.pose === 'lie' ? 'stand' : 'lie'));   // Y
      edge('exit', !!pad.buttons[2]?.pressed, () => this.interact());                                       // X
    }
    return Math.max(-1, Math.min(1, turn));
  }

  /** place a floating board, its paddles and (for the local board) the character + camera */
  private syncBoard(b: Board, dt: number) {
    const s = b.state;
    const sea = this.d.seaAt(s.x, s.z);
    const bowSea = this.d.seaAt(s.x - Math.sin(s.yaw) * 1.4, s.z - Math.cos(s.yaw) * 1.4);
    const sternSea = this.d.seaAt(s.x + Math.sin(s.yaw) * 1.4, s.z + Math.cos(s.yaw) * 1.4);
    const leftSea = this.d.seaAt(s.x - Math.cos(s.yaw) * 0.5, s.z + Math.sin(s.yaw) * 0.5);
    const rightSea = this.d.seaAt(s.x + Math.cos(s.yaw) * 0.5, s.z - Math.sin(s.yaw) * 0.5);
    const crew = this.crew(b);
    const strokeRoll = b.riders.reduce((sum, r, i) =>
      sum + (b.slots[i] && r.phase < 1 && canPaddle(r.pose) ? Math.sin(r.phase * Math.PI) * 0.04 * r.side : 0), 0);
    const pitch = Math.atan2(sternSea - bowSea, 2.8) + Math.sin(this.time * 1.7) * 0.012;
    const roll = Math.atan2(rightSea - leftSea, 1.0) * 0.7 + strokeRoll;
    const y = sea + 0.035 + Math.sin(this.time * 2.1 + s.x * 0.05) * 0.018;
    b.group.position.set(s.x, y, s.z);
    b.group.rotation.set(pitch, s.yaw, roll, 'YXZ');
    b.group.updateMatrixWorld(true);

    // each rider's paddle: in their hands standing/seated, resting on the deck lying
    b.riders.forEach((r, i) => {
      const paddle = b.paddles[i];
      if (!b.slots[i]) { paddle.visible = crew === 0; return; }
      paddle.visible = true;
      const zOff = slotZ(i, crew);
      if (r.pose === 'lie') {
        paddle.position.set(i === 0 ? 0.34 : -0.34, DECK_Y + 0.04, zOff - 0.1);
        paddle.rotation.set(Math.PI / 2, 0, i === 0 ? 0.1 : -0.1);
        paddle.quaternion.setFromEuler(new THREE.Euler(Math.PI / 2, 0, i === 0 ? 0.1 : -0.1));
        return;
      }
      const pose = paddlePose(r.side, r.phase, r.pose, zOff);
      paddle.position.copy(pose.blade);
      paddle.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pose.shaft);
    });
    b.group.updateMatrixWorld(true);
    if (this.active !== b) return;

    // the local character on the deck at their slot, hands on their paddle
    const me = b.riders[this.slot];
    const zOff = slotZ(this.slot, crew);
    const deck = new THREE.Vector3(0, DECK_Y, zOff).applyMatrix4(b.group.matrixWorld);
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, s.yaw + Math.PI, roll, 'YXZ'));
    const toWorld = (v: THREE.Vector3) => v.clone().applyMatrix4(b.group.matrixWorld);
    let hands: CarHands | undefined;
    if (canPaddle(this.pose)) {
      const pose = paddlePose(me.side, me.phase, this.pose, zOff);
      const shaftWorld = pose.shaft.clone().transformDirection(b.group.matrixWorld);
      const palmWorld = new THREE.Vector3(-me.side, 0, 0).transformDirection(b.group.matrixWorld);
      const hand = (at: THREE.Vector3): HandTarget => ({
        wrist: toWorld(at),
        bar: { at: toWorld(at), palm: palmWorld, thumb: shaftWorld, radius: 0.024 },
        pole: new THREE.Vector3(0, -1, 0.25).transformDirection(b.group.matrixWorld),
      });
      const topHand = hand(pose.top), lowerHand = hand(pose.lower);
      hands = me.side === 1
        ? { left: topHand, right: lowerHand, wl: 1, wr: 1 }
        : { left: lowerHand, right: topHand, wl: 1, wr: 1 };
    }
    const clip = this.pose === 'sit' ? 'sup_sit' : this.pose === 'lie' ? 'sup_lie' : 'sup_stand';
    this.d.character.ride = {
      matrix: new THREE.Matrix4().compose(deck, quat, new THREE.Vector3(1, 1, 1)),
      clip, t: me.phase, hands, grip: hands ? { l: 1, r: 1 } : { l: 0, r: 0 },
    };
    this.d.character.heading = s.yaw;
    this.d.player.pos.set(deck.x, deck.y + 1.7, deck.z);

    // chase/orbit camera behind the board, whole crew and board in frame
    const p = this.d.player;
    const pitchCam = Math.max(-0.12, Math.min(0.62, -p.pitch));
    const dist = crew > 1 ? 9.4 : 7.8;
    const back = new THREE.Vector3(
      Math.sin(p.yaw) * Math.cos(pitchCam), Math.sin(pitchCam) + 0.34, Math.cos(p.yaw) * Math.cos(pitchCam),
    ).multiplyScalar(dist).add(new THREE.Vector3(s.x, y + 1.1, s.z));
    if (this.camPos.lengthSq() === 0) this.camPos.copy(back);
    else this.camPos.lerp(back, Math.min(1, dt * 4.5));
    const floor = Math.max(this.d.heightAt(this.camPos.x, this.camPos.z), this.d.seaAt(this.camPos.x, this.camPos.z)) + 0.45;
    if (this.camPos.y < floor) this.camPos.y = floor;
    this.d.camera.position.copy(this.camPos);
    this.d.camera.lookAt(s.x, y + 1.05, s.z);
  }

  update(dt: number) {
    this.time += dt;
    this.noticeT = Math.max(0, this.noticeT - dt);
    const near = this.nearest();
    this.prompt.style.display = near || this.noticeT > 0 ? 'block' : 'none';
    if (this.noticeT > 0) this.prompt.textContent = this.notice;
    else if (near) {
      const crew = this.crew(near);
      this.prompt.textContent = crew >= 2 ? '🏄 SUP pieno (2/2)'
        : crew === 1 ? (this.d.touch ? '🏄 Tocca per salire in due (1/2)' : 'F — Sali sul SUP in due (1/2)')
        : (this.d.touch ? '🏄 Tocca per prendere il SUP (0/2)' : 'F — Prendi il SUP · Spiaggia Guidi (0/2)');
    }
    const show = this.active && supHudMode(this.d.touch) === 'touch' ? 'flex' : 'none';
    this.hudRight.style.display = show;
    this.hudLeft.style.display = show;
    if (!this.d.touch) this.info.style.display = this.active ? 'block' : 'none';
    this.keysHint.update(dt);
    this.poseBlend = Math.min(1, this.poseBlend + dt / 0.45);
    // a board of a dozen parts beyond SUP_VIEW is a stroke of colour: not drawn unless someone is on it
    const pp = this.d.player.pos;
    for (const b of this.boards) {
      b.group.visible = b === this.active || this.crew(b) > 0
        || Math.hypot(b.group.position.x - pp.x, b.group.position.z - pp.z) < SUP_VIEW;
    }

    // idle boards settle on the detailed terrain once its tile has streamed in
    this.refreshT -= dt;
    if (this.refreshT <= 0) {
      this.refreshT = 0.6;
      const p = this.d.player.pos;
      if (Math.hypot(p.x - GUIDI.x, p.z - GUIDI.z) < 500) {
        for (const b of this.boards) {
          if (this.crew(b)) continue;
          const off = b.idx - 2;
          b.home = this.shoreSpot(GUIDI.x + SHORE_TANGENT.x * off * 2.6, GUIDI.z + SHORE_TANGENT.z * off * 2.6);
          this.restBoard(b);
        }
        const ss = this.shoreSpot(GUIDI.x - SHORE_TANGENT.x * 8.5, GUIDI.z - SHORE_TANGENT.z * 8.5);
        this.sign.position.set(ss.x, Math.max(0, this.d.heightAt(ss.x, ss.z)), ss.z);
      }
    }

    for (const b of this.boards) {
      for (const r of b.riders) r.phase = Math.min(1, r.phase + dt / STROKE_TIME);
      if (!this.crew(b)) continue;
      if (this.active === b && this.owner) {
        const mine = this.turnInput();
        const theirs = this.time - this.remoteTurnAt < 0.7 ? this.remoteTurn : 0;
        b.state = stepSup(b.state, dt, Math.max(-1, Math.min(1, mine + theirs)),
          (x, z) => this.d.heightAt(x, z), (x, z) => this.d.seaAt(x, z));
        this.stateT -= dt;
        if (this.stateT <= 0) { this.stateT = 0.12; this.sendState(); }
      } else if (b.remote) {
        // somebody else simulates it: glide to their state, keep paddling locally
        const k = Math.min(1, dt * 6);
        const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
        b.state.x += (b.remote.x - b.state.x) * k;
        b.state.z += (b.remote.z - b.state.z) * k;
        b.state.yaw += wrap(b.remote.yaw - b.state.yaw) * k;
        b.state.speed = b.remote.speed;
        if (this.active === b) {
          const turn = this.turnInput();
          if (Math.abs(turn - this.sentTurn) > 0.05 || (turn !== 0 && this.stateT <= 0)) {
            this.sentTurn = turn;
            this.stateT = 0.4;
            this.d.net?.send({ t: 'sup', a: 'turn', board: b.idx, turn: +turn.toFixed(2) });
          }
          this.stateT -= dt;
        }
      }
      this.syncBoard(b, dt);
    }

    const b = this.active;
    if (!b) return;
    const s = b.state;
    const poseWord = this.pose === 'sit' ? 'seduto' : this.pose === 'lie' ? 'sdraiato · niente remate' : 'in piedi';
    this.info.textContent = `🏄 ${(s.speed * 3.6).toFixed(1)} km/h · ${this.crew(b)}/2\n${poseWord} · remate ${s.strokes}${s.grounded ? '\n⚠ acqua bassa' : ''}`;
  }
}
