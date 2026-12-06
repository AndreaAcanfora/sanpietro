import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { loadTemplate, type CharacterTemplate } from './characters';
import type { Ground, Player } from './player';

const EYE = 1.7;

/**
 * Third-person character, as in GTA: the camera orbits behind the character (mouse / right thumb), the joystick
 * moves relative to the camera and the character turns towards where it walks; walk and run blend by speed,
 * an idle pose (walk clip with the feet together) when standing. Key V (or the 👁 button) toggles first person.
 * Models: client/public/characters (characters.ts; rigged, clips "walk" and "run"); without one the game stays
 * first-person. load() again swaps the model (the player picked another character).
 */
export class Character {
  root = new THREE.Group();
  enabled = false;
  thirdPerson = true;
  private mixer?: THREE.AnimationMixer;
  /** the model in use, its clips and their ground speeds */
  template?: CharacterTemplate;
  private model?: THREE.Object3D;
  private loading = 0;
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
    const n = ++this.loading;
    try {
      const t = await loadTemplate(url);
      if (n !== this.loading) return false;           // another character was picked meanwhile
      const model = cloneSkinned(t.scene);
      if (this.model) { this.root.remove(this.model); this.mixer?.stopAllAction(); }
      this.model = model;
      this.root.add(model);
      this.mixer = new THREE.AnimationMixer(model);
      this.walkSpeed = t.walkSpeed; this.runSpeed = t.runSpeed;
      this.idle = t.idle && this.mixer.clipAction(t.idle);
      this.walk = t.walk && this.mixer.clipAction(t.walk);
      this.run = t.run && this.mixer.clipAction(t.run);
      this.template = t;
      for (const a of [this.idle, this.walk, this.run]) if (a) { a.play(); a.setEffectiveWeight(0); }
      this.idle?.setEffectiveWeight(1);
      if (!this.enabled) { this.heading = this.player.yaw; this.last.copy(this.player.pos); }
      this.enabled = true;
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
