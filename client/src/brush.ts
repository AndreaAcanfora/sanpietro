import * as THREE from 'three';
import { PAINT_MATERIALS, type PaintMaterial, type Stroke } from './paint';
import type { TerrainPaint } from './terrainpaint';

/**
 * The editor's terrain brush (issue #337): pick a material, aim the ring at
 * the ground (the middle of the screen), hold to paint while walking or
 * flying. A drag is committed in segments of a couple of seconds, so the
 * other players see it appear as it goes and each segment is one undoable
 * editor operation; between segments the ground shows a live preview.
 */

export const MATERIAL_LABELS: Record<PaintMaterial, string> = {
  sand: '🏖 Sabbia', grass: '🌿 Erba', earth: '🟤 Terra', stones: '🪨 Sassi', rock: '⛰ Roccia', erase: '🧽 Gomma',
};
const RING_COLORS: Record<PaintMaterial, number> = {
  sand: 0xe8d29a, grass: 0x7dc95e, earth: 0xb07a4a, stones: 0xb8b2a8, rock: 0xd8d8dc, erase: 0xff8a7a,
};
const SEGMENT_MS = 2400;               // commit a segment this often while dragging
const MAX_SEGMENT_POINTS = 110;

export class TerrainBrush {
  active = false;
  mat: PaintMaterial = 'sand';
  radius = 6;                          // metres
  strength = 0.75;                     // 0..1
  stoneSize = 0.5;
  stoneDens = 0.55;
  /** a finished segment: the editor commits it as an operation for everybody */
  onStroke?: (s: Stroke) => void;
  /** where the brush points: ground point under the screen centre, set by main.ts */
  aim: () => { x: number; z: number } | null = () => null;
  private ring: THREE.LineLoop;
  private disc: THREE.Mesh;
  private painting = false;
  private pts: number[] = [];
  private segmentAt = 0;
  private seq = 0;
  readonly ui: HTMLDivElement;
  private touchHold = false;

  constructor(scene: THREE.Scene, private paint: TerrainPaint,
    private groundY: (x: number, z: number) => number, private touch = false) {
    const circle = new THREE.BufferGeometry().setFromPoints(
      Array.from({ length: 64 }, (_, i) => new THREE.Vector3(Math.cos(i / 64 * Math.PI * 2), 0, Math.sin(i / 64 * Math.PI * 2))));
    this.ring = new THREE.LineLoop(circle, new THREE.LineBasicMaterial({ color: 0xe8d29a, depthTest: false, transparent: true, opacity: 0.95 }));
    this.ring.renderOrder = 30;
    this.ring.visible = false;
    this.ring.frustumCulled = false;
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48),
      new THREE.MeshBasicMaterial({ color: 0xe8d29a, transparent: true, opacity: 0.14, depthWrite: false, depthTest: false }));
    this.disc.rotation.x = -Math.PI / 2;
    this.disc.renderOrder = 29;
    this.disc.visible = false;
    scene.add(this.ring, this.disc);
    this.ui = document.createElement('div');
    this.ui.id = 'brush';
    this.ui.hidden = true;
    document.body.appendChild(this.ui);
    this.renderUi();
  }

  setActive(on: boolean): void {
    if (this.active === on) return;
    this.active = on;
    this.ui.hidden = !on;
    this.ring.visible = this.disc.visible = on;
    if (!on) this.stopPainting();
    this.renderUi();
  }

  private strokeId(): string {
    return `paint:${Date.now().toString(36)}-${(this.seq++).toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  }

  private currentStroke(pts: number[]): Stroke {
    const s: Stroke = { id: this.strokeId(), mat: this.mat, r: this.radius, f: this.strength, pts: [...pts] };
    if (this.mat === 'stones') { s.size = this.stoneSize; s.dens = this.stoneDens; }
    return s;
  }

  /** mouse/touch held: start or continue a drag at the aim point */
  setPainting(on: boolean): void {
    if (!this.active) return;
    if (on && !this.painting) {
      const a = this.aim();
      if (!a) return;
      this.painting = true;
      this.pts = [a.x, a.z];
      this.segmentAt = performance.now();
      this.paint.beginPreview();
      this.paint.preview(this.currentStroke(this.pts));
    } else if (!on && this.painting) {
      this.stopPainting();
    }
  }

  private stopPainting(): void {
    if (!this.painting) return;
    this.painting = false;
    this.paint.endPreview();
    if (this.pts.length >= 2) this.onStroke?.(this.currentStroke(this.pts));
    this.pts = [];
  }

  /** called every frame while the editor is open: move the ring, grow the drag */
  update(): void {
    if (!this.active) return;
    const a = this.aim();
    this.ring.visible = this.disc.visible = !!a;
    if (!a) return;
    // drape the ring on the ground so its size on the terrain is honest
    const pos = this.ring.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = a.x + pos.getX(i) * this.radius, z = a.z + pos.getZ(i) * this.radius;
      pos.setY(i, this.groundY(x, z) - this.groundY(a.x, a.z) + 0.12);
    }
    pos.needsUpdate = true;
    this.ring.position.set(a.x, this.groundY(a.x, a.z), a.z);
    this.disc.position.set(a.x, this.groundY(a.x, a.z) + 0.1, a.z);
    this.disc.scale.setScalar(this.radius);
    const col = RING_COLORS[this.mat];
    (this.ring.material as THREE.LineBasicMaterial).color.setHex(col);
    (this.disc.material as THREE.MeshBasicMaterial).color.setHex(col);

    if (!this.painting) return;
    const lx = this.pts[this.pts.length - 2], lz = this.pts[this.pts.length - 1];
    const d = Math.hypot(a.x - lx, a.z - lz);
    const minStep = Math.max(0.5, this.radius / 4);
    if (d >= minStep) {
      // interpolate a fast move so the stroke has no gaps
      const n = Math.min(24, Math.ceil(d / minStep));
      for (let i = 1; i <= n; i++) this.pts.push(lx + (a.x - lx) * i / n, lz + (a.z - lz) * i / n);
      this.paint.preview(this.currentStroke(this.pts));
    }
    if (performance.now() - this.segmentAt > SEGMENT_MS || this.pts.length > MAX_SEGMENT_POINTS * 2) {
      // commit this segment and keep dragging: others see it appear live,
      // and the operation rate stays inside the server's limits
      const pts = this.pts;
      this.paint.endPreview();
      this.onStroke?.(this.currentStroke(pts));
      this.pts = [pts[pts.length - 2], pts[pts.length - 1]];
      this.segmentAt = performance.now();
      this.paint.beginPreview();
    }
  }

  /** keys while the brush is on (editor.ts forwards them); true if consumed */
  key(code: string, shift: boolean): boolean {
    const mats = PAINT_MATERIALS;
    if (code.startsWith('Digit')) {
      const i = Number(code.slice(5)) - 1;
      if (i >= 0 && i < mats.length) { this.mat = mats[i]; this.renderUi(); return true; }
    }
    switch (code) {
      case 'BracketLeft': this.radius = Math.max(1, this.radius / 1.25); break;
      case 'BracketRight': this.radius = Math.min(30, this.radius * 1.25); break;
      case 'Minus': this.strength = Math.max(0.1, this.strength - 0.1); break;
      case 'Equal': this.strength = Math.min(1, this.strength + 0.1); break;
      case 'Comma': this.stoneSize = Math.max(0, this.stoneSize - 0.1); break;
      case 'Period': this.stoneSize = Math.min(1, this.stoneSize + 0.1); break;
      case 'Semicolon': this.stoneDens = Math.max(0, this.stoneDens - 0.1); break;
      case 'Quote': this.stoneDens = Math.min(1, this.stoneDens + 0.1); break;
      default: return false;
    }
    void shift;
    this.renderUi();
    return true;
  }

  wheel(deltaY: number, shift: boolean): void {
    if (shift) this.strength = Math.max(0.1, Math.min(1, this.strength - Math.sign(deltaY) * 0.08));
    else this.radius = Math.max(1, Math.min(30, this.radius * (deltaY < 0 ? 1.18 : 1 / 1.18)));
    this.renderUi();
  }

  private renderUi(): void {
    if (!this.active) return;
    const mats = PAINT_MATERIALS.map((m, i) =>
      `<button data-mat="${m}" class="${m === this.mat ? 'on' : ''}">${i + 1} ${MATERIAL_LABELS[m]}</button>`).join('');
    const stones = this.mat === 'stones' ? `
      <label>Dimensione sassi <input type="range" min="0" max="100" value="${Math.round(this.stoneSize * 100)}" data-k="size"></label>
      <label>Densità sassi <input type="range" min="0" max="100" value="${Math.round(this.stoneDens * 100)}" data-k="dens"></label>` : '';
    this.ui.innerHTML = `
      <div class="brush-mats">${mats}</div>
      <label>Raggio ${this.radius.toFixed(0)} m <input type="range" min="1" max="30" step="0.5" value="${this.radius}" data-k="radius"></label>
      <label>Intensità ${Math.round(this.strength * 100)}% <input type="range" min="10" max="100" value="${Math.round(this.strength * 100)}" data-k="strength"></label>
      ${stones}
      ${this.touch ? '<button data-a="paint" class="brush-paint">🖌 Tieni premuto per dipingere</button>'
        : '<div class="keys">Tieni premuto il mouse per dipingere · 1-6 materiale · rotella raggio · Maiusc+rotella intensità · [ ] raggio · Ctrl+Z annulla · P chiudi pennello</div>'}`;
    this.ui.querySelectorAll<HTMLButtonElement>('[data-mat]').forEach((b) => {
      const pick = (e: Event) => { e.preventDefault(); this.mat = b.dataset.mat as PaintMaterial; this.renderUi(); };
      b.addEventListener('click', pick);
      b.addEventListener('touchend', pick);
    });
    this.ui.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const v = Number(inp.value);
        if (inp.dataset.k === 'radius') this.radius = v;
        else if (inp.dataset.k === 'strength') this.strength = v / 100;
        else if (inp.dataset.k === 'size') this.stoneSize = v / 100;
        else if (inp.dataset.k === 'dens') this.stoneDens = v / 100;
        const label = inp.closest('label');
        if (label?.firstChild) label.firstChild.textContent =
          inp.dataset.k === 'radius' ? `Raggio ${this.radius.toFixed(0)} m ` :
          inp.dataset.k === 'strength' ? `Intensità ${Math.round(this.strength * 100)}% ` : label.firstChild.textContent;
      });
    });
    const hold = this.ui.querySelector<HTMLButtonElement>('[data-a="paint"]');
    if (hold) {
      hold.addEventListener('touchstart', (e) => { e.preventDefault(); this.touchHold = true; this.setPainting(true); }, { passive: false });
      const off = (e: Event) => { e.preventDefault(); if (this.touchHold) { this.touchHold = false; this.setPainting(false); } };
      hold.addEventListener('touchend', off);
      hold.addEventListener('touchcancel', off);
    }
  }
}
