import * as THREE from 'three';

/**
 * Shadows by distance: a small thing casts its shadow only near the camera, a big one as far as the shadow map goes.
 *
 * The shadow map covers a box 240 m wide around the player (three of them out to 400 m on the high tier), and every
 * shadow caster in it is drawn into it again, also the ones behind the camera and the ones so far and so small that
 * their shadow is a few blurred texels: measured on the lungomare, 1219 casters drawn into the shadow map every second
 * frame, 912 of them more than 80 m from the player, a third smaller than a metre across. The shadow pass made
 * more draw calls than the scene itself, and the frames that drew it took much longer than the ones that did not.
 *
 * Each mesh that casts a shadow (not the instanced ones, whose levels of detail decide it: instances.ts, the cars,
 * the trees; nor characters) casts it within reach(radius) of the camera: SHADOW_NEAR metres at least, SHADOW_PER_M
 * metres for each metre of its bounding radius. Turning castShadow on and off changes no shader. Code that sets
 * castShadow itself still decides: a mesh it turned off stays off.
 */
export const SHADOW_NEAR = 30, SHADOW_PER_M = 60;

/** how far from the camera a caster of this bounding radius casts its shadow (m) */
export const shadowReach = (radius: number) => Math.max(SHADOW_NEAR, radius * SHADOW_PER_M);

interface Caster { o: THREE.Mesh; scene: THREE.Object3D; wanted: boolean; set: boolean }

const _c = new THREE.Vector3();

export class ShadowReach {
  private known = new WeakSet<THREE.Object3D>();
  private casters: Caster[] = [];
  private scenes: THREE.Object3D[] = [];
  private scanT = Infinity;
  private t = Infinity;
  private last = new THREE.Vector3(Infinity, 0, 0);
  enabled = true;

  constructor(private scanEvery = 1, private every = 0.25) {}

  watch(scene: THREE.Object3D) { this.scenes.push(scene); this.scanT = Infinity; }

  /** casters looked after (tests) */
  get count() { return this.casters.length; }

  /** the meshes that arrived and cast shadows */
  private scan() {
    for (const scene of this.scenes) {
      scene.traverse((o) => {
        const m = o as THREE.Mesh & { isInstancedMesh?: boolean; isSkinnedMesh?: boolean };
        if (!m.isMesh || this.known.has(m)) return;
        this.known.add(m);
        if (m.isInstancedMesh || m.isSkinnedMesh || !m.castShadow || !m.geometry?.attributes?.position) return;
        this.casters.push({ o: m, scene, wanted: true, set: true });
      });
    }
    this.casters = this.casters.filter((c) => {
      let p: THREE.Object3D | null = c.o;
      while (p.parent) p = p.parent;
      if (p === c.scene) return true;
      // gone from the scene: as it was, should it come back
      c.o.castShadow = c.wanted;
      this.known.delete(c.o);
      return false;
    });
  }

  /** every frame, before rendering; cam: the camera's position */
  update(dt: number, cam: THREE.Vector3) {
    this.scanT += dt; this.t += dt;
    if (this.scanT >= this.scanEvery) { this.scanT = 0; this.scan(); }
    if (this.t < this.every && cam.distanceToSquared(this.last) < 4) return;
    this.t = 0; this.last.copy(cam);
    for (const c of this.casters) {
      const o = c.o;
      if (o.castShadow !== c.set) c.wanted = o.castShadow;   // set by its own code meanwhile: that is what it wants
      let on = c.wanted;
      if (on && this.enabled) {
        const g = o.geometry;
        if (!g.boundingSphere) g.computeBoundingSphere();
        const s = g.boundingSphere!;
        _c.copy(s.center).applyMatrix4(o.matrixWorld);
        const r = s.radius * o.matrixWorld.getMaxScaleOnAxis();
        on = _c.distanceTo(cam) - r < shadowReach(r);
      }
      o.castShadow = on;
      c.set = on;
    }
  }
}
