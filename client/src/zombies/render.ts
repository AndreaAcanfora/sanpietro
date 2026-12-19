import * as THREE from 'three';
import { hordeMaterial, type Baked, type ZClip } from './body';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DOG, Horde, RUN, WALK, Z } from './sim';

/**
 * A hellhound: a lean charred dog built of boxes (no skeleton: the gallop is the whole body pitching and bobbing),
 * facing +z like the characters, a hundred and fifty triangles. Its eyes are a second mesh that does not need light.
 */
export function dogGeometry(): { body: THREE.BufferGeometry; eyes: THREE.BufferGeometry } {
  const box = (w: number, h: number, l: number, x: number, y: number, z: number, c: [number, number, number], rx = 0) => {
    const g = new THREE.BoxGeometry(w, h, l);
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) { col[i] = c[0]; col[i + 1] = c[1]; col[i + 2] = c[2]; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g.toNonIndexed();
  };
  const hide: [number, number, number] = [0.2, 0.09, 0.07], dark: [number, number, number] = [0.1, 0.05, 0.045], raw: [number, number, number] = [0.42, 0.1, 0.08];
  const parts = [
    box(0.3, 0.3, 0.62, 0, 0.58, 0, hide),                   // the chest and flank
    box(0.22, 0.24, 0.3, 0, 0.55, -0.4, dark),                // the haunch
    box(0.2, 0.2, 0.3, 0, 0.7, 0.4, hide, -0.45),             // the neck, up
    box(0.2, 0.2, 0.22, 0, 0.84, 0.58, dark),                 // the head
    box(0.11, 0.1, 0.2, 0, 0.8, 0.74, raw),                   // the snout, raw
    box(0.05, 0.1, 0.05, -0.07, 0.97, 0.52, dark), box(0.05, 0.1, 0.05, 0.07, 0.97, 0.52, dark),   // ears
    box(0.05, 0.05, 0.4, 0, 0.7, -0.62, dark, 0.5),            // the tail, up and back
  ];
  for (const [x, z] of [[-0.11, 0.22], [0.11, 0.22], [-0.1, -0.4], [0.1, -0.4]]) parts.push(box(0.07, 0.42, 0.08, x, 0.21, z, dark));
  const body = mergeGeometries(parts)!;
  const eyes = mergeGeometries([box(0.035, 0.035, 0.02, -0.06, 0.87, 0.695, [1, 1, 1]), box(0.035, 0.035, 0.02, 0.06, 0.87, 0.695, [1, 1, 1])])!;
  return { body, eyes };
}

/** the horde drawn: one instanced mesh per kind of body (body.ts), each zombie's matrix, frame and tint every frame */
export class HordeView {
  readonly group = new THREE.Group();
  private meshes: { mesh: THREE.InstancedMesh; frame: THREE.InstancedBufferAttribute; tint: THREE.InstancedBufferAttribute; baked: Baked }[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);
  private dogs: THREE.InstancedMesh;
  private dogEyes: THREE.InstancedMesh;
  private roll = new THREE.Euler();

  constructor(bodies: Baked[], cap: number) {
    this.group.name = 'horde';
    const dg = dogGeometry();
    this.dogs = new THREE.InstancedMesh(dg.body, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), Math.min(cap, 40));
    this.dogEyes = new THREE.InstancedMesh(dg.eyes, new THREE.MeshBasicMaterial({ color: 0xff2a10 }), Math.min(cap, 40));
    for (const M of [this.dogs, this.dogEyes]) { M.count = 0; M.frustumCulled = false; M.castShadow = false; M.receiveShadow = true; M.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(M); }
    for (const b of bodies) {
      const geo = b.geometry.clone();
      const frame = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
      const tint = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
      frame.setUsage(THREE.DynamicDrawUsage); tint.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aFrame', frame);
      geo.setAttribute('aTint', tint);
      const mesh = new THREE.InstancedMesh(geo, hordeMaterial(b), cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      // the bounds are the zone's, not one body's: never culled as a whole (it is one draw call either way)
      mesh.frustumCulled = false;
      // no shadow: the shadow pass would draw the bodies in their rest pose (the depth material is not skinned)
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.meshes.push({ mesh, frame, tint, baked: b });
      this.group.add(mesh);
    }
  }

  /** the frame of a clip at time t (looped, or held on its last frame) */
  private row(b: Baked, c: ZClip, t: number): number {
    const r = b.clips[c];
    const f = Math.floor(t * r.fps);
    return r.start + (r.loop ? ((f % r.frames) + r.frames) % r.frames : Math.min(r.frames - 1, f));
  }

  update(h: Horde): void {
    const counts = this.meshes.map(() => 0);
    let dogs = 0;
    for (let i = 0; i < h.cap; i++) {
      const s = h.state[i];
      if (s === Z.Free) continue;
      if (h.variant[i] === DOG) {
        if (dogs >= this.dogs.instanceMatrix.count) continue;
        // the gallop: the body pitches and bobs with the stride; a dead one lies on its side and sinks
        const ph = h.t[i] * 11, down = s === Z.Dying;
        const lie = down ? Math.min(1, h.t[i] * 4) * Math.PI / 2 : 0;
        this.roll.set(down ? 0 : (s === Z.Walk ? 0.16 * Math.sin(ph) : 0.35 * Math.sin(h.t[i] * 14)), h.yaw[i] + Math.PI, lie, 'YXZ');
        this.q.setFromEuler(this.roll);
        const bob = s === Z.Walk ? 0.07 * Math.abs(Math.sin(ph)) : 0, sink = down ? Math.max(0, h.t[i] - (Horde.BODY - 1.2)) * 0.9 : 0;
        this.m.compose(this.p.set(h.x[i], h.y[i] + bob - sink + (down ? 0.12 : 0), h.z[i]), this.q, this.one);
        this.dogs.setMatrixAt(dogs, this.m); this.dogEyes.setMatrixAt(dogs, this.m);
        dogs++;
        continue;
      }
      const k = h.variant[i] % this.meshes.length;
      const M = this.meshes[k], b = M.baked;
      let row: number, sink = 0;
      if (s === Z.Walk) {
        const run = h.speed[i] > 1.55;                    // joggers and sprinters run, the others shamble
        row = this.row(b, run ? 'run' : 'shamble', h.t[i] * (run ? h.speed[i] / RUN : h.speed[i] / WALK));
      } else if (s === Z.Tear) row = this.row(b, 'tear', h.t[i]);
      else if (s === Z.Bite) row = this.row(b, 'bite', h.t[i]);
      else {
        row = this.row(b, 'die', h.t[i]);
        sink = Math.max(0, h.t[i] - (Horde.BODY - 1.2)) * 0.9;   // the body goes into the ground at the end
      }
      const n = counts[k]++;
      this.q.setFromAxisAngle(this.up, h.yaw[i] + Math.PI);   // glTF bodies face +z (character.ts)
      this.m.compose(this.p.set(h.x[i], h.y[i] - sink, h.z[i]), this.q, this.one);
      M.mesh.setMatrixAt(n, this.m);
      M.frame.setX(n, row);
      M.tint.setX(n, h.tint[i]);
    }
    this.dogs.count = dogs; this.dogEyes.count = dogs;
    this.dogs.visible = this.dogEyes.visible = dogs > 0;
    this.dogs.instanceMatrix.needsUpdate = this.dogEyes.instanceMatrix.needsUpdate = true;
    this.meshes.forEach((M, k) => {
      M.mesh.count = counts[k];
      M.mesh.visible = counts[k] > 0;
      M.mesh.instanceMatrix.needsUpdate = true;
      M.frame.needsUpdate = true; M.tint.needsUpdate = true;
    });
  }

  dispose(): void {
    for (const M of this.meshes) { M.mesh.geometry.dispose(); (M.mesh.material as THREE.Material).dispose(); M.mesh.removeFromParent(); }
    this.meshes = [];
  }
  get triangles(): number { return this.meshes.reduce((s, M) => s + M.mesh.count * M.baked.triangles, 0) + this.dogs.count * 160; }
}
