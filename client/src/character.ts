import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Ground, Player } from './player';

const EYE = 1.7;

/**
 * Third-person character, as in GTA: the camera orbits behind the character (mouse / right thumb), the joystick
 * moves relative to the camera and the character turns towards where it walks; walk and run blend by speed,
 * an idle pose (walk clip with the feet together) when standing. Key V (or the 👁 button) toggles first person.
 * Model: client/public/characters/player.glb (rigged, clips "walk" and "run"); without it the game stays first-person.
 */
export class Character {
  root = new THREE.Group();
  enabled = false;
  thirdPerson = true;
  private mixer?: THREE.AnimationMixer;
  /** for the other players (players.ts): the loaded model, its clips and their ground speeds */
  template?: { scene: THREE.Object3D; idle?: THREE.AnimationClip; walk?: THREE.AnimationClip; run?: THREE.AnimationClip; walkSpeed: number; runSpeed: number };
  /** current horizontal speed (m/s), sent to the others */
  get moveSpeed() { return this.speed; }
  private idle?: THREE.AnimationAction;
  private walk?: THREE.AnimationAction;
  private run?: THREE.AnimationAction;
  private walkSpeed = 1.4;   // ground speed of the clips (m/s), measured at load
  private runSpeed = 4.5;
  heading = 0;
  private last = new THREE.Vector3();
  private speed = 0;
  private camDist = 3.4;

  constructor(private player: Player, private camera: THREE.PerspectiveCamera, private ground: Ground) {
    addEventListener('keydown', (e) => { if (e.code === 'KeyV' && !(e.target instanceof HTMLInputElement)) this.toggleView(); });
  }

  toggleView() { this.thirdPerson = !this.thirdPerson; }

  async load(url: string): Promise<boolean> {
    try {
      const g = await new GLTFLoader().loadAsync(url);
      const model = g.scene;
      model.traverse((o) => {
        const m = o as THREE.SkinnedMesh;
        if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; }
      });
      this.root.add(model);
      this.mixer = new THREE.AnimationMixer(model);
      const clip = (n: string) => g.animations.find((a) => a.name.toLowerCase().includes(n));
      const walk = clip('walk'), run = clip('run');
      if (walk) {
        this.walkSpeed = groundSpeed(model, walk, this.mixer) || this.walkSpeed;
        this.walk = this.mixer.clipAction(walk);
        this.idle = this.mixer.clipAction(idleClip(model, walk, this.mixer));
      }
      if (run) { this.runSpeed = groundSpeed(model, run, this.mixer) || this.runSpeed; this.run = this.mixer.clipAction(run); }
      this.template = { scene: model, idle: this.idle?.getClip(), walk, run, walkSpeed: this.walkSpeed, runSpeed: this.runSpeed };
      for (const a of [this.idle, this.walk, this.run]) if (a) { a.play(); a.setEffectiveWeight(0); }
      this.idle?.setEffectiveWeight(1);
      this.enabled = true;
      this.heading = this.player.yaw;
      this.last.copy(this.player.pos);
      return true;
    } catch (e) {
      console.warn('character', e);
      return false;
    }
  }

  /** after player.update: animate, place the model and the camera */
  update(dt: number) {
    const p = this.player;
    const show = this.enabled && this.thirdPerson && !p.fly;
    this.root.visible = show;
    if (!this.enabled) return;
    // horizontal speed, smoothed
    const dx = p.pos.x - this.last.x, dz = p.pos.z - this.last.z;
    this.last.copy(p.pos);
    const v = dt > 0 ? Math.hypot(dx, dz) / dt : 0;
    this.speed += (Math.min(v, 12) - this.speed) * Math.min(1, dt * 8);
    if (v > 0.3) {                                   // turn towards the direction of travel
      const target = Math.atan2(-dx, -dz);
      let d = target - this.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.heading += d * Math.min(1, dt * 10);
    }
    // blend idle / walk / run, play the clips at the speed of the feet
    const s = this.speed;
    const wRun = THREE.MathUtils.smoothstep(s, this.walkSpeed * 1.3, this.runSpeed * 0.9);
    const wMove = THREE.MathUtils.smoothstep(s, 0.15, Math.min(0.9, this.walkSpeed * 0.6));
    this.idle?.setEffectiveWeight(1 - wMove);
    this.walk?.setEffectiveWeight(wMove * (1 - wRun));
    this.run?.setEffectiveWeight(wMove * wRun);
    if (this.walk) this.walk.timeScale = THREE.MathUtils.clamp(s / this.walkSpeed, 0.6, 2.2);
    if (this.run) this.run.timeScale = THREE.MathUtils.clamp(s / this.runSpeed, 0.7, 1.6);
    this.mixer?.update(dt);

    const feet = p.pos.y - EYE;
    this.root.position.set(p.pos.x, feet, p.pos.z);
    this.root.rotation.y = this.heading + Math.PI;   // glTF models face +z

    if (!show) return;
    // camera: orbit behind the shoulders, a little to the right, never under the ground
    const pitch = THREE.MathUtils.clamp(p.pitch, -1.1, 0.55);
    const yaw = p.yaw;
    const tgt = new THREE.Vector3(p.pos.x, feet + 1.55, p.pos.z);
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const back = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const cam = tgt.clone().addScaledVector(back, this.camDist).addScaledVector(right, 0.45);
    // a wall between the head and the camera: the camera comes forward, 30 cm short of it
    if (this.ground.ray) {
      const t = this.ground.ray(tgt.x, tgt.z, tgt.y, cam.x, cam.z, cam.y);
      if (t < 1) {
        const len = tgt.distanceTo(cam);
        const keep = Math.max(0.05, t - 0.3 / Math.max(len, 0.01));
        cam.lerpVectors(tgt, cam, keep);
      }
    }
    const gmin = this.ground.heightAt(cam.x, cam.z) + 0.35;
    if (cam.y < gmin) cam.y = gmin;
    this.camera.position.copy(cam);
    this.camera.lookAt(tgt.clone().addScaledVector(right, 0.45));
  }
}

/** ground speed of an in-place locomotion clip: how fast a planted foot slides back (m/s) */
function groundSpeed(model: THREE.Object3D, clip: THREE.AnimationClip, mixer: THREE.AnimationMixer): number {
  const foot = model.getObjectByName('LeftFoot') ?? model.getObjectByName('mixamorigLeftFoot');
  if (!foot) return 0;
  const a = mixer.clipAction(clip); a.play();
  const zs: number[] = [], ys: number[] = [];
  const n = 40, w = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    mixer.setTime((clip.duration * i) / n);
    model.updateMatrixWorld(true);
    foot.getWorldPosition(w); zs.push(w.z); ys.push(w.y);
  }
  a.stop(); mixer.setTime(0);
  const minY = Math.min(...ys);
  let best = 0;                                      // fastest backward motion while the foot is near the ground
  for (let i = 1; i <= n; i++) {
    if (ys[i] - minY < 0.04) best = Math.max(best, Math.abs(zs[i] - zs[i - 1]) / (clip.duration / n));
  }
  return best;
}

/** one-frame clip from the walk cycle where the feet are closest: a natural standing pose */
function idleClip(model: THREE.Object3D, walk: THREE.AnimationClip, mixer: THREE.AnimationMixer): THREE.AnimationClip {
  const l = model.getObjectByName('LeftFoot'), r = model.getObjectByName('RightFoot');
  let bestT = 0;
  if (l && r) {
    const a = mixer.clipAction(walk); a.play();
    let best = Infinity; const pl = new THREE.Vector3(), pr = new THREE.Vector3();
    for (let i = 0; i < 40; i++) {
      const t = (walk.duration * i) / 40;
      mixer.setTime(t); model.updateMatrixWorld(true);
      l.getWorldPosition(pl); r.getWorldPosition(pr);
      const d = Math.abs(pl.z - pr.z);
      if (d < best) { best = d; bestT = t; }
    }
    a.stop(); mixer.setTime(0);
  }
  const tracks = walk.tracks.map((tr) => {
    const v = (tr as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant();
    const val = Array.from(v.evaluate(bestT) as ArrayLike<number>);
    const T = tr.constructor as new (n: string, t: number[], v: number[]) => THREE.KeyframeTrack;
    return new T(tr.name, [0], val);
  });
  return new THREE.AnimationClip('idle', -1, tracks);
}
