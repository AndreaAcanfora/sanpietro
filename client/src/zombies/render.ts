import * as THREE from 'three';
import { hordeMaterial, type Baked, type ZClip } from './body';
import { Horde, RUN, WALK, Z } from './sim';

/** the horde drawn: one instanced mesh per kind of body (body.ts), each zombie's matrix, frame and tint every frame */
export class HordeView {
  readonly group = new THREE.Group();
  private meshes: { mesh: THREE.InstancedMesh; frame: THREE.InstancedBufferAttribute; tint: THREE.InstancedBufferAttribute; baked: Baked }[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);

  constructor(bodies: Baked[], cap: number) {
    this.group.name = 'horde';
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
    for (let i = 0; i < h.cap; i++) {
      const s = h.state[i];
      if (s === Z.Free) continue;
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
  get triangles(): number { return this.meshes.reduce((s, M) => s + M.mesh.count * M.baked.triangles, 0); }
}
