import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Animator, type CarHands } from './anims';
import { carry, Lean, legYawFrom } from './locomotion';
import { MUZZLE, pistol, Smg, SMG_MUZZLE } from './weapon';
import type { WeaponId } from './combat';
import { Mode } from './player';
import { loadTemplate, type CharacterTemplate } from './characters';
import type { Ground, Player } from './player';
import { camDistFor, capreraCamPose, type CapreraCam } from './interior';

const EYE = 1.7;

/**
 * Third-person character, as in GTA: the camera orbits behind the character (mouse / right thumb), the joystick
 * moves relative to the camera and the character turns towards where it walks; its clips (walk, run, jump, swim,
 * anims.ts) blend by what the player does. Key V (or the 👁 button) toggles first person.
 * Models: client/public/characters (characters.ts; rigged, clips "walk" and "run"); without one the game stays
 * first-person. load() again swaps the model (the player picked another character).
 */
export class Character {
  root = new THREE.Group();
  enabled = false;
  thirdPerson = true;
  private anim?: Animator;
  /** the model in use, its clips and their ground speeds */
  template?: CharacterTemplate;
  private model?: THREE.Object3D;
  private loading = 0;
  /** current horizontal speed (m/s), sent to the others */
  get moveSpeed() { return this.speed; }
  heading = 0;
  /** inside a building: the camera comes closer (interior.ts sets this) */
  indoor = false;
  indoorCeilingY = Infinity;
  /** automatic first person in tight indoor zones (stanzino/bathroom, interior.ts sets this):
   *  the model hides and the camera stays at the eyes, whatever thirdPerson says */
  firstPersonAuto = false;
  /** an indoor activity camera (interior.ts): bench/sofa framed whole from in front-side,
   *  sofaFirst = the seated character's eyes; activityHeading is where he faces meanwhile */
  activityCam: CapreraCam = null;
  activityHeading = 0;
  private last = new THREE.Vector3();
  private speed = 0;
  /** walking backwards (locomotion.ts: the way back to forwards is a lower angle) */
  private back = false;
  /** the body's lean as it gets going, stops and turns (locomotion.ts): the controls stay instant */
  private lean = new Lean();
  private camDist = 3.4;
  /** smoothed activity-camera position, kept here: player.update puts the camera at the eyes
   *  every frame, so easing from camera.position would restart inside the character each frame
   *  and the activity view would never pull back (Danilo's screenshot: torso filling the shot) */
  private activityPos: THREE.Vector3 | null = null;
  private lastActivityCam: CapreraCam = null;   // mode change: snap framed, never lerp through a wall
  private shoulder = 0.45;
  private baseFov: number;
  /** the pistol in the right hand, and the submachine gun (weapon.ts) in the same grip when it is the one out */
  gun = pistol();
  smg = new Smg();
  /** which gun is out (gunplay.ts sets it; the pistol unless the wheel swapped it) */
  weapon: WeaponId = 'pistol';
  /** set by gunplay.ts every frame: aimed (the camera over the shoulder), seconds left of facing the aim after a
   * shot (shooting from the hip turns the body too), dead, the gun out (not carrying an object) */
  aiming = false;
  alert = 0;
  dead = false;
  /** run over (runover.ts, main.ts sets it): the fall's pose 0..1 and the body's roll while it tumbles */
  knockPose = 0;
  knockRoll = 0;
  armed = true;
  /** at or in a car (car/drive.ts): where the model is (its root's world matrix), the car clip and its time, the hands
   * on the controls; the camera is the car's. head: false hides the head (the view from the driver's eyes) */
  ride: { matrix: THREE.Matrix4; clip: string; t: number; hands?: CarHands; grip?: { l: number; r: number }; head?: boolean } | null = null;
  private headBone?: THREE.Object3D;
  /** the animator (gunplay.ts: recoil, reload, hit) */
  get animator(): Animator | undefined { return this.anim; }

  constructor(private player: Player, private camera: THREE.PerspectiveCamera, private ground: Ground) {
    this.baseFov = camera.fov;
    this.gun.matrixAutoUpdate = false;
    this.smg.group.matrixAutoUpdate = false;
    this.smg.group.visible = false;
    addEventListener('keydown', (e) => { if (e.code === 'KeyV' && !(e.target instanceof HTMLInputElement)) this.toggleView(); });
  }

  toggleView() { this.thirdPerson = !this.thirdPerson; }

  async load(url: string): Promise<boolean> {
    const n = ++this.loading;
    try {
      const t = await loadTemplate(url);
      if (n !== this.loading) return false;           // another character was picked meanwhile
      const model = cloneSkinned(t.scene);
      if (this.model) { this.root.remove(this.model); this.anim?.mixer.stopAllAction(); }
      this.model = model;
      this.root.add(model);
      const hand = model.getObjectByName('RightHand');
      if (hand && t.grip) { this.gun.matrix.copy(t.grip); hand.add(this.gun); this.smg.group.matrix.copy(t.grip); hand.add(this.smg.group); }
      this.anim = new Animator(new THREE.AnimationMixer(model), t);
      this.headBone = model.getObjectByName('Head') ?? undefined;
      this.template = t;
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
    if (this.ride) { this.riding(dt); return; }
    if (this.anim?.car) { this.anim.car = null; this.anim.hands = null; }
    this.headBone?.scale.setScalar(1);
    const show = this.enabled && (this.thirdPerson || (this.activityCam !== null && this.activityCam !== 'sofaFirst'))
      && !this.firstPersonAuto && !p.fly;
    this.root.visible = show;
    if (!this.enabled) return;
    // horizontal speed, smoothed
    const dx = p.pos.x - this.last.x, dz = p.pos.z - this.last.z;
    this.last.copy(p.pos);
    const v = dt > 0 ? Math.hypot(dx, dz) / dt : 0;
    this.speed += (Math.min(v, 12) - this.speed) * Math.min(1, dt * 8);
    const onFeet = !p.fly && (p.mode === Mode.Ground || p.mode === Mode.Air);
    const emoting = !!this.anim?.emote;
    const armed = this.armed && onFeet && !emoting;   // no pistol in hand while waving, sitting, dancing
    // with the gun up (aimed, or just fired) the body faces the aim and the legs walk any way under it
    const stance = armed && !this.dead && (this.aiming || this.alert > 0);
    let turn = { legYaw: 0, back: false };
    const moving = v > 0.3 && !this.dead && !emoting;   // (not while emoting: the pose faces where it started)
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    if (onFeet && (moving || stance)) {
      // on its feet (locomotion.ts): the shoulders towards the view, part of the way to where it goes (the aim, exactly,
      // with the gun up; the whole way at a sprint), the legs walking where it goes under them, backwards beyond
      const way = Math.atan2(-dx, -dz);
      const c = moving ? carry(p.yaw, way, this.speed, stance, this.back) : { face: p.yaw, legs: p.yaw, back: false };
      this.heading += wrap(c.face - this.heading) * Math.min(1, dt * (stance ? 16 : 9));
      this.back = c.back;
      if (moving) turn = { legYaw: legYawFrom(this.heading, c, stance), back: c.back };
    } else if (moving) {
      // swimming: the body lies along where it goes
      this.heading += wrap(Math.atan2(-dx, -dz) - this.heading) * Math.min(1, dt * 10);
      this.back = false;
    } else if (v <= 0.3) this.back = false;
    // the body's weight: it leans into getting going, stopping and turning (a jump to a new place does not count)
    const vx = dt > 0 ? dx / dt : 0, vz = dt > 0 ? dz / dt : 0;
    if (Math.hypot(vx, vz) > 15) this.lean.reset();
    else this.lean.update(dt, vx, vz, this.heading, onFeet && p.mode === Mode.Ground && !this.dead && !emoting);
    // walk, run, jump, swim...: blended by what the player does (anims.ts), the pistol over it
    const a = this.anim!;
    a.knock = this.dead ? 0 : this.knockPose;
    Object.assign(a.combat, { gun: armed, aim: stance ? 1 : 0, pitch: p.pitch, dead: this.dead, ...turn });
    // the head towards the view, seen from behind (in first person the head is the camera)
    a.look.yaw = Math.atan2(Math.sin(p.yaw - this.heading), Math.cos(p.yaw - this.heading));
    a.look.pitch = p.pitch * 0.6;
    a.look.w = this.thirdPerson && !this.dead && !emoting && onFeet ? 1 : 0;
    this.gun.visible = (armed || this.dead) && this.weapon === 'pistol';
    this.smg.group.visible = (armed || this.dead) && this.weapon === 'smg';
    this.smg.update(dt);
    if (show) a.update(dt, emoting ? 0 : this.speed, p.mode, p.vy);   // hidden model: no mixer, no finger IK; an emote pose is not blended with the run cycle

    const feet = p.pos.y - EYE;
    this.root.position.set(p.pos.x, feet + a.lift, p.pos.z);
    // glTF models face +z; tilted when diving, leaning with the body's weight (forwards: about +x; to its left, +x: -z)
    this.root.rotation.set(a.pitch + this.lean.pitch, this.heading + Math.PI, -this.lean.roll + this.knockRoll, 'YXZ');

    // aimed: the camera comes in over the right shoulder and zooms (in first person too); dead: it backs off
    const aimed = stance && this.aiming;
    const kz = Math.min(1, dt * 10);
    const fov = aimed ? this.baseFov * 0.72 : this.indoor ? this.baseFov * 1.06 : this.baseFov;
    if (Math.abs(this.camera.fov - fov) > 0.01) { this.camera.fov += (fov - this.camera.fov) * kz; this.camera.updateProjectionMatrix(); }
    if (this.activityCam === 'sofaFirst') {
      this.lastActivityCam = 'sofaFirst'; this.activityPos = null;
      // his seated eyes towards the TV; mouse/arrows still look around from there
      const pose = capreraCamPose('sofaFirst', p.pos, this.activityHeading);
      this.camera.position.set(...pose.cam);
      this.camera.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
      return;
    }
    if (!show) return;
    if (this.activityCam) {
      // whole character in shot from in front-side inside the room (Danilo), easing into the
      // frame from the stored position (see activityPos), never from the eyes player.update set
      if (this.lastActivityCam !== this.activityCam) { this.activityPos = null; this.lastActivityCam = this.activityCam; }
      const pose = capreraCamPose(this.activityCam, p.pos, this.activityHeading,
        { yaw: p.yaw, pitch: p.pitch });   // movable view seated/mounted (Danilo), sector-clamped in interior.ts
      const cam = new THREE.Vector3(...pose.cam);
      if (this.indoor) cam.y = Math.min(cam.y, this.indoorCeilingY - 0.25);
      if (!this.activityPos) this.activityPos = cam.clone();   // first frame: already framed whole
      else this.activityPos.lerp(cam, Math.min(1, dt * 5));
      this.camera.position.copy(this.activityPos);
      this.camera.lookAt(new THREE.Vector3(...pose.target));
      return;
    }
    this.activityPos = null; this.lastActivityCam = null;
    this.camDist += (camDistFor(this.indoor, aimed, this.dead) - this.camDist) * kz;
    this.shoulder += ((aimed ? 0.72 : this.indoor ? 0.32 : 0.45) - this.shoulder) * kz;
    // camera: orbit behind the shoulders, a little to the right, never under the ground
    const pitch = THREE.MathUtils.clamp(p.pitch, this.indoor ? -0.7 : -1.1, aimed ? 0.9 : this.indoor ? 0.4 : 0.55);
    const yaw = p.yaw;
    const seated = this.anim?.emote?.id === 3 || this.anim?.emote?.id === 5;
    const tgt = new THREE.Vector3(p.pos.x, feet + (this.dead || this.knockPose > 0.5 ? 0.5 : seated ? 1.15 : 1.55), p.pos.z);
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const back = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const cam = tgt.clone().addScaledVector(back, this.camDist).addScaledVector(right, this.shoulder);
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
    if (this.indoor) cam.y = Math.min(cam.y, this.indoorCeilingY - 0.25);   // never through the ceiling
    this.camera.position.copy(cam);
    this.camera.lookAt(tgt.clone().addScaledVector(right, this.shoulder));
  }

  /** at or in a car: the model where the car puts it, the car's clip, no gun; the camera is left to the car */
  private riding(dt: number) {
    const r = this.ride!, p = this.player;
    this.root.visible = this.enabled;
    if (!this.enabled || !this.anim) return;
    r.matrix.decompose(this.root.position, this.root.quaternion, this.root.scale);
    this.root.updateMatrixWorld(true);
    this.speed = 0;
    this.last.copy(p.pos);
    const a = this.anim;
    a.setEmote(null);
    Object.assign(a.combat, { gun: false, aim: 0, pitch: 0, dead: this.dead, legYaw: 0, back: false });
    this.gun.visible = false;
    this.smg.group.visible = false;
    a.car = { clip: r.clip, t: r.t };
    a.hands = r.hands ?? null;
    a.grip = r.grip ?? { l: 0, r: 0 };
    a.update(dt, 0, Mode.Ground, 0);
    this.headBone?.scale.setScalar(r.head === false ? 0.001 : 1);
    // the heading the walk starts from when getting out: where the model faces
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(this.root.quaternion);
    this.heading = Math.atan2(-f.x, -f.z);
  }

  /** where the gun's muzzle is in the world now (false if the character is not shown) */
  muzzle(out: THREE.Vector3): boolean {
    const g = this.weapon === 'smg' ? this.smg.group : this.gun;
    if (!this.enabled || !this.root.visible || !g.parent) return false;
    this.root.updateMatrixWorld(true);
    out.copy(this.weapon === 'smg' ? SMG_MUZZLE : MUZZLE).applyMatrix4(g.matrixWorld);
    return true;
  }
}
