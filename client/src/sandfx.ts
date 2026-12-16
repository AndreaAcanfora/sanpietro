import * as THREE from 'three';
import { footprintLife, sandAt } from './sand';
import { nodeMaterial } from './backend';

/**
 * Footprints and kicked grains on the sand beaches (sand.ts).
 *
 * Both effects are one draw call each and allocate nothing per frame:
 * footprints are an instanced ring buffer (512 prints, 256 on low quality)
 * whose shader fades each print over its life — 40 s on dry sand, ~8 s in
 * the swash — and the grains are a fixed pool of points with gravity.
 * Walkers are fed in by main.ts: the player and Lisanna, Valeria, Elena and
 * Sara, so everybody leaves a trail on the beach, like real players.
 */
export interface SandWalker {
  id: string;
  x: number; z: number;
  /** heading, 0 = north, forward = (-sin h, -cos h) */
  heading: number;
  speed: number;
  grounded: boolean;
}

interface WalkerState { x: number; z: number; acc: number; side: number; grounded: boolean }

export class SandFx {
  readonly group = new THREE.Group();
  private prints: THREE.InstancedMesh;
  private printBirth: THREE.InstancedBufferAttribute;
  private printLife: THREE.InstancedBufferAttribute;
  private printAt = 0;
  private printMat: THREE.Material & { uniforms: { uT: { value: number } } };
  private grains: THREE.Points;
  private grainPos: THREE.BufferAttribute;
  private grainBirth: THREE.BufferAttribute;
  private grainLife: THREE.BufferAttribute;
  private grainVel: Float32Array;
  private grainAt = 0;
  private grainMat: THREE.Material & { uniforms: { uT: { value: number } } };
  private walkers = new Map<string, WalkerState>();
  private t = 0;
  /** prints spawned since start (for checks) */
  spawned = 0;
  private dummy = new THREE.Object3D();

  constructor(private heightAt: (x: number, z: number) => number, low = false) {
    const printN = low ? 256 : 512;
    const geo = new THREE.PlaneGeometry(0.13, 0.30);
    geo.rotateX(-Math.PI / 2);   // toe towards -z (north, heading 0)
    this.printBirth = new THREE.InstancedBufferAttribute(new Float32Array(printN).fill(-1e3), 1);
    this.printLife = new THREE.InstancedBufferAttribute(new Float32Array(printN).fill(1), 1);
    geo.setAttribute('aBirth', this.printBirth);
    geo.setAttribute('aLife', this.printLife);
    this.printMat = (nodeMaterial('sand-prints') ?? new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2,
      vertexShader: /* glsl */ `
        attribute float aBirth; attribute float aLife;
        uniform float uT;
        varying vec2 vUv; varying float vA;
        void main() {
          vUv = uv;
          float age = uT - aBirth;
          vA = age < 0.0 || age > aLife ? 0.0 : 1.0 - smoothstep(aLife * 0.55, aLife, age);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying float vA;
        float ellipse(vec2 p, vec2 c, vec2 r) {
          vec2 d = (p - c) / r;
          return 1.0 - smoothstep(0.72, 1.0, dot(d, d));
        }
        void main() {
          if (vA <= 0.0) discard;
          // sole and heel, toe at v=1; a darker hollow with a pale rim on the sun side
          float sole = ellipse(vUv, vec2(0.5, 0.68), vec2(0.34, 0.30));
          float heel = ellipse(vUv, vec2(0.5, 0.16), vec2(0.28, 0.15));
          float print = max(sole, heel);
          float rim = max(ellipse(vUv, vec2(0.56, 0.70), vec2(0.40, 0.35)),
                          ellipse(vUv, vec2(0.56, 0.18), vec2(0.34, 0.19))) * (1.0 - print);
          vec3 col = mix(vec3(0.30, 0.25, 0.18), vec3(0.85, 0.78, 0.62), rim);
          float a = vA * max(print * 0.42, rim * 0.30);
          if (a < 0.01) discard;
          gl_FragColor = vec4(col, a);
        }`,
      uniforms: { uT: { value: 0 } },
    })) as typeof this.printMat;
    this.prints = new THREE.InstancedMesh(geo, this.printMat, printN);
    this.prints.frustumCulled = false;
    this.prints.renderOrder = 2;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < printN; i++) this.prints.setMatrixAt(i, zero);
    this.group.add(this.prints);

    const grainN = low ? 256 : 512;
    const gGeo = new THREE.BufferGeometry();
    this.grainPos = new THREE.BufferAttribute(new Float32Array(grainN * 3), 3);
    this.grainBirth = new THREE.BufferAttribute(new Float32Array(grainN).fill(-1e3), 1);
    this.grainLife = new THREE.BufferAttribute(new Float32Array(grainN).fill(1), 1);
    this.grainVel = new Float32Array(grainN * 3);
    gGeo.setAttribute('position', this.grainPos);
    gGeo.setAttribute('aBirth', this.grainBirth);
    gGeo.setAttribute('aLife', this.grainLife);
    this.grainMat = (nodeMaterial('sand-grains') ?? new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float aBirth; attribute float aLife;
        uniform float uT;
        varying float vA;
        void main() {
          float age = uT - aBirth;
          vA = age < 0.0 || age > aLife ? 0.0 : 1.0 - age / aLife;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = vA <= 0.0 ? 0.0 : clamp(90.0 / -mv.z, 1.0, 5.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vA;
        void main() {
          if (vA <= 0.0) discard;
          vec2 d = gl_PointCoord - 0.5;
          float a = (1.0 - smoothstep(0.25, 0.5, length(d))) * vA * 0.85;
          if (a < 0.02) discard;
          gl_FragColor = vec4(vec3(0.78, 0.68, 0.50), a);
        }`,
      uniforms: { uT: { value: 0 } },
    })) as typeof this.grainMat;
    this.grains = new THREE.Points(gGeo, this.grainMat);
    this.grains.frustumCulled = false;
    this.grains.renderOrder = 3;
    this.group.add(this.grains);
  }

  private spawnPrint(x: number, z: number, heading: number, wet: number) {
    const i = this.printAt;
    this.printAt = (this.printAt + 1) % this.prints.count;
    this.dummy.position.set(x, this.heightAt(x, z) + 0.03, z);
    this.dummy.rotation.set(0, heading, 0);
    this.dummy.scale.setScalar(1);
    this.dummy.updateMatrix();
    this.prints.setMatrixAt(i, this.dummy.matrix);
    this.prints.instanceMatrix.needsUpdate = true;
    this.printBirth.setX(i, this.t);
    this.printBirth.needsUpdate = true;
    this.printLife.setX(i, footprintLife(wet));
    this.printLife.needsUpdate = true;
    this.spawned++;
  }

  private kick(x: number, y: number, z: number, heading: number, n: number, power: number) {
    const fx = -Math.sin(heading), fz = -Math.cos(heading);
    for (let k = 0; k < n; k++) {
      const i = this.grainAt;
      this.grainAt = (this.grainAt + 1) % this.grainLife.count;
      this.grainPos.setXYZ(i, x + (Math.random() - 0.5) * 0.16, y + 0.04, z + (Math.random() - 0.5) * 0.16);
      // grains spray backwards off the toe, up and out
      this.grainVel[i * 3] = -fx * power * (0.4 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.7;
      this.grainVel[i * 3 + 1] = 0.7 + Math.random() * 1.3 * power;
      this.grainVel[i * 3 + 2] = -fz * power * (0.4 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.7;
      this.grainBirth.setX(i, this.t);
      this.grainLife.setX(i, 0.45 + Math.random() * 0.4);
    }
    this.grainPos.needsUpdate = true;
    this.grainBirth.needsUpdate = true;
    this.grainLife.needsUpdate = true;
  }

  update(dt: number, walkers: SandWalker[]) {
    this.t += dt;
    this.printMat.uniforms.uT.value = this.t;
    this.grainMat.uniforms.uT.value = this.t;
    // grains fall
    const pos = this.grainPos.array as Float32Array;
    let any = false;
    for (let i = 0; i < this.grainLife.count; i++) {
      if (this.t - this.grainBirth.getX(i) > this.grainLife.getX(i)) continue;
      any = true;
      this.grainVel[i * 3 + 1] -= 9.81 * dt;
      pos[i * 3] += this.grainVel[i * 3] * dt;
      pos[i * 3 + 1] += this.grainVel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += this.grainVel[i * 3 + 2] * dt;
    }
    if (any) this.grainPos.needsUpdate = true;

    for (const w of walkers) {
      let st = this.walkers.get(w.id);
      if (!st) { st = { x: w.x, z: w.z, acc: 0, side: 1, grounded: w.grounded }; this.walkers.set(w.id, st); }
      const moved = Math.hypot(w.x - st.x, w.z - st.z);
      const y = this.heightAt(w.x, w.z);
      const s = sandAt(w.x, w.z, y);
      const onSand = s.w > 0.35 && y > -0.05 && y < 2.2;
      // landing on sand: a burst of grains
      if (onSand && w.grounded && !st.grounded) this.kick(w.x, y, w.z, w.heading, 22, 1.1);
      st.grounded = w.grounded;
      if (!onSand || !w.grounded || w.speed < 0.5 || moved > 3) { st.x = w.x; st.z = w.z; st.acc = 0; continue; }
      st.acc += moved;
      const stride = w.speed > 5 ? 0.95 : 0.68;
      if (st.acc >= stride) {
        st.acc = 0;
        st.side = -st.side;
        const rx = Math.cos(w.heading), rz = -Math.sin(w.heading);
        const fx = w.x + rx * 0.11 * st.side, fz = w.z + rz * 0.11 * st.side;
        this.spawnPrint(fx, fz, w.heading, s.wet);
        this.kick(fx, y, fz, w.heading, w.speed > 5 ? 14 : 7, w.speed > 5 ? 1 : 0.55);
      }
      st.x = w.x; st.z = w.z;
    }
  }
}
