import * as THREE from 'three';
import type { Route } from './nav';

/**
 * The route on the ground, driving-simulator style: a glowing blue ribbon hugging the terrain
 * with white chevrons flowing towards the destination, and a bobbing pin where it ends. One
 * merged geometry, rebuilt only when the route changes (or when the player has moved far enough
 * that the terrain heights under it have streamed in at a better detail).
 */
/** the destination pin shrinks as you arrive, so at the goal it stops hiding the place itself */
export function pinScale(dist: number): number {
  return Math.max(0.16, Math.min(1, (dist - 2) / 14));
}

export class NavView {
  readonly group = new THREE.Group();
  private ribbon?: THREE.Mesh;
  private pin = new THREE.Group();
  private tex: THREE.CanvasTexture;
  private route: Route | null = null;
  private builtAt = { x: 1e9, z: 1e9 };

  constructor(private heightAt: (x: number, z: number) => number) {
    const cv = document.createElement('canvas');
    cv.width = 128; cv.height = 128;
    const c = cv.getContext('2d')!;
    c.fillStyle = 'rgba(20,110,255,0.88)';
    c.fillRect(0, 0, 128, 128);
    c.fillStyle = 'rgba(140,210,255,0.95)';
    c.fillRect(0, 0, 7, 128); c.fillRect(121, 0, 7, 128);
    // a chevron pointing up the texture (v grows towards the destination)
    c.strokeStyle = '#ffffff';
    c.lineWidth = 17;
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(26, 96); c.lineTo(64, 40); c.lineTo(102, 96); c.stroke();
    this.tex = new THREE.CanvasTexture(cv);
    this.tex.wrapS = this.tex.wrapT = THREE.RepeatWrapping;
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;

    const pinMat = new THREE.MeshBasicMaterial({ color: 0xff4b3e, depthTest: false, transparent: true, opacity: 0.95 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.85, 20, 14), pinMat);
    head.position.y = 3.4;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.2, 16), pinMat);
    tip.rotation.x = Math.PI;
    tip.position.y = 1.7;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 2.1, 40),
      new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.15;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 0.35, 26, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xff6b5e, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.y = 13;
    this.pin.add(head, tip, ring, beam);
    this.pin.renderOrder = 20;
    this.pin.visible = false;
    this.group.add(this.pin);
    this.group.visible = false;
  }

  set(route: Route | null, x = 0, z = 0) {
    this.route = route;
    this.group.visible = !!route;
    this.pin.visible = !!route;
    if (!route) return;
    const g = route.goal;
    this.pin.position.set(g.x, Math.max(this.heightAt(g.x, g.z), 0), g.z);
    this.build(x, z);
  }

  /** every frame: flow the chevrons, bob the pin, refresh heights when the player has moved on */
  update(t: number, x: number, z: number) {
    if (!this.route) return;
    this.tex.offset.y = -(t * 0.55 % 1);
    const dist = Math.hypot(x - this.pin.position.x, z - this.pin.position.z);
    const k = pinScale(dist);
    const head = this.pin.children[0], tip = this.pin.children[1], beam = this.pin.children[3];
    head.scale.setScalar(k); tip.scale.setScalar(k);
    head.position.y = (3.4 + Math.sin(t * 2.6) * 0.35) * k;
    tip.position.y = (1.7 + Math.sin(t * 2.6) * 0.35) * k;
    beam.visible = dist > 16;   // the light column is for finding it from afar, not for standing in it
    const ring = this.pin.children[2];
    const s = (1 + Math.sin(t * 3.2) * 0.12) * Math.max(0.45, k);
    ring.scale.set(s, s, 1);
    if (Math.hypot(x - this.builtAt.x, z - this.builtAt.z) > 180) this.build(x, z);
  }

  private build(px: number, pz: number) {
    const route = this.route!;
    this.builtAt = { x: px, z: pz };
    if (this.ribbon) {
      this.group.remove(this.ribbon);
      this.ribbon.geometry.dispose();
      (this.ribbon.material as THREE.Material).dispose();
      this.ribbon = undefined;
    }
    // resample every ~3 m so the ribbon follows the ground and the bends
    const pts: { x: number; z: number }[] = [];
    const src = route.points;
    for (let i = 0; i < src.length; i++) {
      if (i === 0) { pts.push(src[0]); continue; }
      const a = src[i - 1], b = src[i];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.ceil(len / 3));
      for (let s = 1; s <= steps; s++) pts.push({ x: a.x + (b.x - a.x) * s / steps, z: a.z + (b.z - a.z) * s / steps });
      if (pts.length > 6000) break;
    }
    if (pts.length < 2) return;
    const half = route.mode === 'car' ? 0.8 : 0.55;
    const pos = new Float32Array(pts.length * 2 * 3);
    const uv = new Float32Array(pts.length * 2 * 2);
    const idx: number[] = [];
    let along = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
      let dx = q.x - o.x, dz = q.z - o.z;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l; dz /= l;
      if (i > 0) along += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
      // left of travel in x/z (z south): (-dz, dx) rotated... perpendicular either way, the ribbon is symmetric
      const nx = -dz, nz = dx;
      const lx = p.x + nx * half, lz = p.z + nz * half, rx = p.x - nx * half, rz = p.z - nz * half;
      const ly = Math.max(this.heightAt(lx, lz), 0.02) + 0.14;
      const ry = Math.max(this.heightAt(rx, rz), 0.02) + 0.14;
      pos.set([lx, ly, lz, rx, ry, rz], i * 6);
      uv.set([0, along / 5.5, 1, along / 5.5], i * 4);
      if (i > 0) {
        const a = (i - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({
      map: this.tex, transparent: true, opacity: 0.88, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide,
    });
    this.ribbon = new THREE.Mesh(geo, mat);
    this.ribbon.renderOrder = 5;
    this.ribbon.frustumCulled = false;
    this.group.add(this.ribbon);
  }
}
