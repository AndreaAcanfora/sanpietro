import * as THREE from 'three';
import type { Player } from './player';
import type { Character } from './character';
import type { CarHands, HandTarget } from './anims';

/**
 * SUP activity at Spiaggia Guidi (Danilo, 14 Dec 2026).
 *
 * Five colourful boards with a paddle each wait on the shore where the beach path
 * comes down. F (tap the prompt on a phone, X on a pad) takes one: the character
 * stands centred on the board, feet on the deck and both hands on the paddle, and
 * the board is launched into the shallows. There is no motor and no automatic
 * paddling: every press of the dedicated right-hand stroke button (also Space/X,
 * pad RT/RB) is one paddle stroke, alternating sides, and the board coasts and
 * slows between strokes. The turn buttons (A/D or Q/E, pad stick/d-pad) steer.
 * F again gets off in the shallows or on the sand; getting off in deep water
 * leaves the swimmer in the sea and the board returns to the beach rack.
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
export function strokeSup(s: SupState): boolean {
  if (s.phase < 0.55) return false;
  s.phase = 0;
  s.side = (s.side === 1 ? -1 : 1) as 1 | -1;
  s.strokes += 1;
  s.speed = Math.min(MAX_SPEED, s.speed + 1.05);
  s.grounded = false;
  return true;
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
export function paddlePose(side: 1 | -1, phase: number) {
  const u = Math.max(0, Math.min(1, phase));
  const pull = Math.sin(Math.min(1, u / 0.78) * Math.PI / 2);       // plant -> pull -> exit
  const lift = u > 0.78 ? (u - 0.78) / 0.22 : 0;                    // blade out, swinging forward
  const blade = new THREE.Vector3(
    side * 0.54,
    -0.10 + lift * 0.42 + (u === 0 ? 0.30 : 0),
    -0.78 + pull * 1.42 - lift * 0.55,
  );
  const top = new THREE.Vector3(side * 0.16, DECK_Y + 1.34, blade.z * 0.32 - 0.08);
  const shaft = top.clone().sub(blade).normalize();
  const lower = blade.clone().addScaledVector(shaft, 1.02);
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

export interface SupDeps {
  player: Player; character: Character; camera: THREE.PerspectiveCamera; scene: THREE.Scene;
  heightAt(x: number, z: number): number;
  seaAt(x: number, z: number): number;
  touch: boolean;
  blocked: () => boolean;
}

interface Board {
  group: THREE.Group; paddle: THREE.Group;
  home: { x: number; z: number }; state: SupState; active: boolean;
}

const COLOURS: [number, number][] = [
  [0xffcf3f, 0x0e6e8c], [0x19b5a6, 0xff6b4a], [0xff6b4a, 0x1450a0],
  [0x3f8cff, 0xffcf3f], [0xf2f0e6, 0xe23b6e],
];

export class SupGuidi {
  active: Board | null = null;
  private boards: Board[] = [];
  private sign = makeSign();
  private keys = new Set<string>();
  private turnButtons = { left: false, right: false };
  private padStrokeWas = false;
  private prompt: HTMLButtonElement;
  private hud: HTMLDivElement;
  private info: HTMLDivElement;
  private camPos = new THREE.Vector3();
  private time = 0;
  private refreshT = 0;

  constructor(private d: SupDeps) {
    COLOURS.forEach(([c, a], i) => {
      const { group, paddle } = makeSupBoard(c, a);
      const off = (i - 2) * 2.6;
      const base = { x: GUIDI.x + SHORE_TANGENT.x * off, z: GUIDI.z + SHORE_TANGENT.z * off };
      const home = this.shoreSpot(base.x, base.z);
      const b: Board = { group, paddle, home, state: supStart(home.x, home.z), active: false };
      this.boards.push(b);
      d.scene.add(group);
      this.restBoard(b);
    });
    const signSpot = this.shoreSpot(GUIDI.x - SHORE_TANGENT.x * 8.5, GUIDI.z - SHORE_TANGENT.z * 8.5);
    this.sign.position.set(signSpot.x, Math.max(0, d.heightAt(signSpot.x, signSpot.z)), signSpot.z);
    this.sign.rotation.y = SUP_YAW + Math.PI;
    d.scene.add(this.sign);

    this.prompt = document.createElement('button');
    this.prompt.style.cssText = 'position:fixed;left:50%;bottom:18%;transform:translateX(-50%);background:rgba(8,42,56,.85);color:#fff;border:2px solid rgba(255,255,255,.55);padding:11px 18px;border-radius:999px;font:600 15px system-ui;z-index:40;display:none;touch-action:none';
    this.prompt.onclick = () => this.interact();
    document.body.appendChild(this.prompt);

    this.hud = document.createElement('div');
    this.hud.style.cssText = 'position:fixed;right:14px;top:50%;transform:translateY(-50%);display:none;flex-direction:column;gap:10px;z-index:41;align-items:center';
    const btn = (label: string, title: string, down: () => void, up?: () => void) => {
      const b = document.createElement('button'); b.textContent = label; b.title = title;
      b.style.cssText = 'width:64px;height:64px;border-radius:50%;border:2px solid rgba(255,255,255,.7);background:rgba(8,42,56,.68);color:#fff;font-size:26px;touch-action:none';
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); down(); });
      if (up) { b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up); b.addEventListener('pointercancel', up); }
      this.hud.appendChild(b); return b;
    };
    btn('🏄', 'Remata (Spazio)', () => this.stroke());
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px';
    this.hud.appendChild(row);
    const turnBtn = (label: string, title: string, side: 'left' | 'right') => {
      const b = document.createElement('button'); b.textContent = label; b.title = title;
      b.style.cssText = 'width:56px;height:56px;border-radius:50%;border:2px solid rgba(255,255,255,.7);background:rgba(8,42,56,.68);color:#fff;font-size:24px;touch-action:none';
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.turnButtons[side] = true; });
      const off = () => { this.turnButtons[side] = false; };
      b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
      row.appendChild(b);
    };
    turnBtn('↩', 'Gira a sinistra (A)', 'left');
    turnBtn('↪', 'Gira a destra (D)', 'right');
    btn('🚪', 'Scendi dal SUP (F)', () => this.interact());
    this.info = document.createElement('div');
    this.info.style.cssText = 'color:#fff;background:rgba(8,42,56,.68);border-radius:10px;padding:5px 9px;font:600 13px system-ui;text-align:center;white-space:pre-line';
    this.hud.appendChild(this.info);
    document.body.appendChild(this.hud);

    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'KeyF' && (this.active || this.nearest())) {
        e.stopImmediatePropagation();               // F here is the SUP, not free-fly
        if (!e.repeat) this.interact();
        return;
      }
      if (!this.active) return;
      if (['Space', 'KeyX', 'KeyA', 'KeyD', 'KeyQ', 'KeyE', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.stopImmediatePropagation();
        this.keys.add(e.code);
        if (!e.repeat && (e.code === 'Space' || e.code === 'KeyX')) this.stroke();
      }
    }, true);
    addEventListener('keyup', (e) => this.keys.delete(e.code), true);
    addEventListener('blur', () => { this.keys.clear(); this.turnButtons.left = this.turnButtons.right = false; });
  }

  get busy() { return this.active !== null; }

  /** a dry resting spot near (x, z): walk inland until the sand is above the waterline */
  private shoreSpot(x: number, z: number): { x: number; z: number } {
    for (let d = -6; d <= 34; d += 1) {
      const px = x - SEA_DIR.x * d, pz = z - SEA_DIR.z * d;
      const h = this.d.heightAt(px, pz);
      if (h > 0.22 && h < 3.2) return { x: px, z: pz };
    }
    return { x, z };
  }

  /** where the board floats when launched: seaward until the water is deep enough */
  private launchSpot(b: Board): { x: number; z: number } {
    for (let d = 0; d <= 48; d += 1) {
      const px = b.home.x + SEA_DIR.x * d, pz = b.home.z + SEA_DIR.z * d;
      if (this.d.seaAt(px, pz) - this.d.heightAt(px, pz) >= 0.38) return { x: px, z: pz };
    }
    return { x: b.home.x + SEA_DIR.x * 14, z: b.home.z + SEA_DIR.z * 14 };
  }

  private nearest(): Board | null {
    if (this.active || this.d.blocked()) return null;
    const p = this.d.player.pos;
    let best: Board | null = null, bd = 4.6;
    for (const b of this.boards) {
      const dist = Math.hypot(p.x - b.home.x, p.z - b.home.z);
      if (dist < bd) { bd = dist; best = b; }
    }
    return best;
  }

  /** board resting on the sand, paddle lying beside it */
  private restBoard(b: Board) {
    const y = Math.max(0.02, this.d.heightAt(b.home.x, b.home.z));
    b.group.position.set(b.home.x, y + 0.03, b.home.z);
    b.group.rotation.set(0, SUP_YAW, 0);
    b.paddle.position.set(0.62, DECK_Y + 0.05, 0.25);
    b.paddle.rotation.set(Math.PI / 2, 0, 0.12);
    b.state = supStart(b.home.x, b.home.z);
  }

  interact(): boolean {
    if (this.active) { this.dismount(); return true; }
    if (this.d.blocked()) return false;
    const b = this.nearest();
    if (!b) return false;
    const at = this.launchSpot(b);
    b.active = true;
    b.state = supStart(at.x, at.z);
    this.active = b;
    this.camPos.set(0, 0, 0);
    this.d.player.riding = true;
    this.d.player.fly = false;
    this.d.player.yaw = b.state.yaw;
    this.d.player.pitch = -0.18;
    this.syncActive(0);
    return true;
  }

  private dismount() {
    const b = this.active;
    if (!b) return;
    const s = b.state;
    const sideX = Math.cos(s.yaw), sideZ = -Math.sin(s.yaw);
    const px = s.x + sideX * 1.15, pz = s.z + sideZ * 1.15;
    this.active = null;
    b.active = false;
    this.d.character.ride = null;
    this.d.player.riding = false;
    this.d.player.place(px, pz, s.yaw);
    this.restBoard(b);                    // the board goes back to the beach rack
  }

  /** one press of the stroke button = one stroke */
  stroke(): boolean {
    if (!this.active) return false;
    return strokeSup(this.active.state);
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
      const strokePad = !!(pad.buttons[7]?.pressed || pad.buttons[5]?.pressed);
      if (strokePad && !this.padStrokeWas) this.stroke();
      this.padStrokeWas = strokePad;
    }
    return Math.max(-1, Math.min(1, turn));
  }

  /** place the active board, the standing character, the paddle and the camera */
  private syncActive(dt: number) {
    const b = this.active;
    if (!b) return;
    const s = b.state;
    const sea = this.d.seaAt(s.x, s.z);
    const bowSea = this.d.seaAt(s.x - Math.sin(s.yaw) * 1.4, s.z - Math.cos(s.yaw) * 1.4);
    const sternSea = this.d.seaAt(s.x + Math.sin(s.yaw) * 1.4, s.z + Math.cos(s.yaw) * 1.4);
    const leftSea = this.d.seaAt(s.x - Math.cos(s.yaw) * 0.5, s.z + Math.sin(s.yaw) * 0.5);
    const rightSea = this.d.seaAt(s.x + Math.cos(s.yaw) * 0.5, s.z - Math.sin(s.yaw) * 0.5);
    const strokeRoll = s.phase < 1 ? Math.sin(s.phase * Math.PI) * 0.045 * s.side : 0;
    const pitch = Math.atan2(sternSea - bowSea, 2.8) + Math.sin(this.time * 1.7) * 0.012;
    const roll = Math.atan2(rightSea - leftSea, 1.0) * 0.7 + strokeRoll;
    const y = sea + 0.035 + Math.sin(this.time * 2.1 + s.x * 0.05) * 0.018;
    b.group.position.set(s.x, y, s.z);
    b.group.rotation.set(pitch, s.yaw, roll, 'YXZ');
    b.group.updateMatrixWorld(true);

    // paddle in the hands, blade pulling on the current side
    const pose = paddlePose(s.side, s.phase);
    b.paddle.position.copy(pose.blade);
    b.paddle.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pose.shaft);
    b.paddle.updateMatrixWorld(true);

    // character standing centred on the deck, feet on the pad, hands on the paddle
    const deck = new THREE.Vector3(0, DECK_Y, 0.05).applyMatrix4(b.group.matrixWorld);
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, s.yaw + Math.PI, roll, 'YXZ'));
    const toWorld = (v: THREE.Vector3) => v.clone().applyMatrix4(b.group.matrixWorld);
    const shaftWorld = pose.shaft.clone().transformDirection(b.group.matrixWorld);
    const palmWorld = new THREE.Vector3(-s.side, 0, 0).transformDirection(b.group.matrixWorld);
    const hand = (at: THREE.Vector3): HandTarget => ({
      wrist: toWorld(at),
      bar: { at: toWorld(at), palm: palmWorld, thumb: shaftWorld, radius: 0.024 },
      pole: new THREE.Vector3(0, -1, 0.25).transformDirection(b.group.matrixWorld),
    });
    const topHand = hand(pose.top), lowerHand = hand(pose.lower);
    const hands: CarHands = s.side === 1
      ? { left: topHand, right: lowerHand, wl: 1, wr: 1 }     // paddling right: left hand on top
      : { left: lowerHand, right: topHand, wl: 1, wr: 1 };
    this.d.character.ride = {
      matrix: new THREE.Matrix4().compose(deck, quat, new THREE.Vector3(1, 1, 1)),
      clip: 'sup_stand', t: s.phase, hands, grip: { l: 1, r: 1 },
    };
    this.d.character.heading = s.yaw;
    this.d.player.pos.set(deck.x, deck.y + 1.7, deck.z);

    // chase/orbit camera: behind the board, whole character and board in frame;
    // mouse / right thumb / touch drag orbit it (player yaw/pitch)
    const p = this.d.player;
    const pitchCam = Math.max(-0.12, Math.min(0.62, -p.pitch));
    const dist = 7.8;
    const back = new THREE.Vector3(
      Math.sin(p.yaw) * Math.cos(pitchCam), Math.sin(pitchCam) + 0.34, Math.cos(p.yaw) * Math.cos(pitchCam),
    ).multiplyScalar(dist).add(new THREE.Vector3(s.x, y + 1.1, s.z));
    if (this.camPos.lengthSq() === 0) this.camPos.copy(back);
    else this.camPos.lerp(back, Math.min(1, dt * 4.5));
    const floor = Math.max(this.d.heightAt(this.camPos.x, this.camPos.z), this.d.seaAt(this.camPos.x, this.camPos.z)) + 0.45;
    if (this.camPos.y < floor) this.camPos.y = floor;
    this.d.camera.position.copy(this.camPos);
    this.d.camera.lookAt(s.x, y + 1.25, s.z);
  }

  update(dt: number) {
    this.time += dt;
    const near = this.nearest();
    this.prompt.style.display = near ? 'block' : 'none';
    if (near) this.prompt.textContent = this.d.touch ? '🏄 Tocca per prendere il SUP' : 'F — Prendi il SUP · Spiaggia Guidi';
    this.hud.style.display = this.active ? 'flex' : 'none';

    // idle boards settle on the detailed terrain once its tile has streamed in
    this.refreshT -= dt;
    if (!this.active && this.refreshT <= 0) {
      this.refreshT = 0.6;
      const p = this.d.player.pos;
      if (Math.hypot(p.x - GUIDI.x, p.z - GUIDI.z) < 500) {
        for (const b of this.boards) {
          const off = this.boards.indexOf(b) - 2;
          b.home = this.shoreSpot(GUIDI.x + SHORE_TANGENT.x * off * 2.6, GUIDI.z + SHORE_TANGENT.z * off * 2.6);
          this.restBoard(b);
        }
        const ss = this.shoreSpot(GUIDI.x - SHORE_TANGENT.x * 8.5, GUIDI.z - SHORE_TANGENT.z * 8.5);
        this.sign.position.set(ss.x, Math.max(0, this.d.heightAt(ss.x, ss.z)), ss.z);
      }
    }

    const b = this.active;
    if (!b) return;
    b.state = stepSup(b.state, dt, this.turnInput(),
      (x, z) => this.d.heightAt(x, z), (x, z) => this.d.seaAt(x, z));
    this.syncActive(dt);
    const s = b.state;
    this.info.textContent = `🏄 ${(s.speed * 3.6).toFixed(1)} km/h\nremate ${s.strokes}${s.grounded ? '\n⚠ acqua bassa' : ''}`;
  }
}
