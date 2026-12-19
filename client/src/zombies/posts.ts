import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { nameSprite } from '../players';

/**
 * The Gatling post the horde's shop sells (shop.ts): a ring of sandbags with a belt-fed Gatling on a tripod. Walk up
 * and press E to man it (mode.ts): the belt never runs dry while you stay at it. The dead bite it like anybody else
 * (sim.ts `others`) and a post that takes enough is torn apart, so it has to be held, and rebought.
 */
export const POST_HP = 700;
/** how close to the post's centre one can man it (m), and how far from it the gunner can stand */
export const MOUNT_REACH = 2.6;
export const STAND = 1.1;

export interface Post {
  x: number; z: number; yaw: number; hp: number; alive: boolean;
  group: THREE.Group; gun: THREE.Group; label: THREE.Sprite; shown: number;
}

const colour = (g: THREE.BufferGeometry, r: number, gr: number, b: number): THREE.BufferGeometry => {
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = r; c[i * 3 + 1] = gr; c[i * 3 + 2] = b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g.index ? g.toNonIndexed() : g;
};
const box = (w: number, h: number, l: number, x: number, y: number, z: number, c: [number, number, number], ry = 0) => {
  const g = new THREE.BoxGeometry(w, h, l).rotateY(ry).translate(x, y, z);
  return colour(g, ...c);
};

let shared: { ring: THREE.BufferGeometry; gun: THREE.BufferGeometry; mat: THREE.Material } | undefined;
function parts() {
  if (shared) return shared;
  // the ring: two courses of sandbags round, open towards +z (the front, where the gun looks first)
  const bags: THREE.BufferGeometry[] = [];
  for (let lv = 0; lv < 2; lv++) for (let i = 0; i < 11; i++) {
    const a = ((i + (lv ? 0.5 : 0)) / 11) * Math.PI * 2 * 0.86 + Math.PI * 0.14 + Math.PI / 2;
    const g = 0.4 + ((i * 7 + lv * 3) % 5) * 0.015;
    bags.push(box(0.5, 0.26, 0.34, Math.cos(a) * 1.25, 0.14 + lv * 0.26, Math.sin(a) * 1.25, [g, g * 0.94, g * 0.78], -a + Math.PI / 2));
  }
  bags.push(box(0.5, 0.5, 0.4, 0.6, 0.25, -0.5, [0.2, 0.22, 0.15]));          // the ammunition boxes
  bags.push(box(0.4, 0.3, 0.5, -0.6, 0.15, -0.55, [0.2, 0.22, 0.15]));
  // the gun on its tripod: legs, the body, the cluster of six barrels (a hexagon of thin boxes) and the crank
  const gun: THREE.BufferGeometry[] = [];
  for (const [x, z] of [[-0.3, -0.25], [0.3, -0.25], [0, 0.3]]) gun.push(box(0.05, 0.95, 0.05, x * 0.5, 0.48, z * 0.5, [0.1, 0.1, 0.1]));
  gun.push(box(0.26, 0.2, 0.5, 0, 1.0, -0.05, [0.16, 0.17, 0.18]));
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    gun.push(box(0.035, 0.035, 0.95, Math.cos(a) * 0.075, 1.0 + Math.sin(a) * 0.075, 0.7, [0.32, 0.33, 0.35]));
  }
  gun.push(box(0.2, 0.2, 0.05, 0, 1.0, 1.15, [0.2, 0.2, 0.22]));
  gun.push(box(0.14, 0.18, 0.24, 0.2, 0.9, -0.2, [0.22, 0.24, 0.16]));        // the belt's box
  gun.push(box(0.04, 0.2, 0.04, -0.18, 1.1, -0.15, [0.5, 0.5, 0.5]));          // the crank
  shared = { ring: mergeGeometries(bags)!, gun: mergeGeometries(gun)!, mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }) };
  return shared;
}

export class Posts {
  readonly group = new THREE.Group();
  readonly list: Post[] = [];
  constructor(private d: { heightAt(x: number, z: number): number; gone(text: string): void }) { this.group.name = 'posts'; }

  add(x: number, z: number, yaw: number): Post {
    const P = parts();
    const group = new THREE.Group(), gun = new THREE.Group();
    group.position.set(x, this.d.heightAt(x, z), z);
    const ring = new THREE.Mesh(P.ring, P.mat), body = new THREE.Mesh(P.gun, P.mat);
    ring.castShadow = body.castShadow = true; ring.receiveShadow = body.receiveShadow = true;
    ring.rotation.y = yaw;
    gun.add(body);
    gun.rotation.y = yaw;
    group.add(ring, gun);
    const label = nameSprite(`🛡️ ${POST_HP}`);
    label.position.y = 2.1;
    group.add(label);
    const post: Post = { x, z, yaw, hp: POST_HP, alive: true, group, gun, label, shown: POST_HP };
    this.list.push(post);
    this.group.add(group);
    return post;
  }

  /** the gun turned to where the gunner looks (yaw as the game's: 0 north, forward (-sin, -cos)) */
  aim(p: Post, yaw: number) { p.gun.rotation.y = yaw + Math.PI; }

  bite(k: number, dmg: number): void {
    const p = this.list[k];
    if (!p || !p.alive) return;
    p.hp -= dmg;
    if (p.hp <= 0) { p.hp = 0; p.alive = false; this.d.gone('🛡️ Una postazione Gatling è saltata'); }
  }

  /** the label follows the health, in steps of ten; a wrecked post is a heap of sandbags, its gun and label gone */
  update(): void {
    for (const p of this.list) {
      const hp = Math.ceil(p.hp / 10) * 10;
      if (hp !== p.shown) {
        p.shown = hp;
        if (p.alive) { const s = nameSprite(`🛡️ ${Math.ceil(p.hp)}`); (p.label.material as THREE.SpriteMaterial).map?.dispose(); p.label.material = s.material; }
      }
      p.gun.visible = p.alive; p.label.visible = p.alive;
      if (!p.alive) p.group.scale.y = 0.55;
    }
  }

  nearest(x: number, z: number, r = MOUNT_REACH): Post | undefined {
    let best: Post | undefined, bd = r;
    for (const p of this.list) { if (!p.alive) continue; const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
    return best;
  }

  clear(): void {
    for (const p of this.list) { (p.label.material as THREE.SpriteMaterial).map?.dispose(); p.group.removeFromParent(); }
    this.list.length = 0;
  }
}

/** keeps the gunner at the post: inside STAND metres of its centre */
export function clampToPost(px: number, pz: number, post: { x: number; z: number }): [number, number] {
  const dx = px - post.x, dz = pz - post.z, d = Math.hypot(dx, dz);
  return d <= STAND ? [px, pz] : [post.x + (dx / d) * STAND, post.z + (dz / d) * STAND];
}
