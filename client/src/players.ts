import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Animator, legTurn, type EmoteId } from './anims';
import { Mode } from './player';
import { MAX_HP, REGEN_DELAY, REGEN_RATE, RELOAD, type Target } from './combat';
import { MUZZLE, pistol } from './weapon';
import { characterById, characterUrl, loadTemplate, type CharacterTemplate } from './characters';
import type { PlayerInfo, PoseMsg } from './sync';
import { carClass, CarModel } from './car/model';
import { rider, STEP, type CarPose, type Step } from './car/steal';
import { passengerClip, passengerRoot, type RidePose } from './car/seats';
import type { Fleet } from './car/fleet';

/** another player's car while they steal it, drive it or get out: its model, smoothed towards the last pose */
interface RemoteCar {
  id: string; kind: string; model?: CarModel; loading?: boolean;
  cur: { x: number; y: number; z: number; yaw: number };
  /** the step's time, run on between poses */
  t: number; last: CarPose; spinF: number; spinR: number;
}

interface Remote {
  id: string; name: string;
  root: THREE.Group; label: THREE.Sprite;
  /** the character they picked (characters.ts), its model and template */
  c?: string; model?: THREE.Object3D; t?: CharacterTemplate;
  anim?: Animator;
  cur: { x: number; y: number; z: number; h: number; s: number };
  /** vertical speed, from the smoothed height (jumps, dives) */
  vy: number;
  target?: PoseMsg;
  /** jump to the next pose instead of gliding to it (born again) */
  snap?: boolean;
  /** the pistol in their hand, health (and its bar over the name), dead */
  gun: THREE.Group;
  hp: number; dead: boolean;
  /** seconds since they were last hit (health regeneration, combat.ts) */
  sinceHurt?: number;
  bar: THREE.Sprite; barDrawn: number;
  car?: RemoteCar;
}

/** The other players: the character each one picked (the light model), name and health above the head, the
 * pistol in the hand (aimed or low, as they hold it), smoothed towards their last pose; they are the targets of our
 * shots (targets()). */
export class RemotePlayers {
  group = new THREE.Group();
  private list = new Map<string, Remote>();
  /** the parked cars (one taken by a player is hidden there, given back where they leave it) and the night */
  private fleet?: Fleet;
  private lamps = { value: 0 };
  useCars(fleet: Fleet, lamps: { value: number }) { this.fleet = fleet; this.lamps = lamps; }

  get count() { return this.list.size; }
  /** world position of a player's head (voice chat) */
  head(id: string): THREE.Vector3 | undefined {
    const r = this.list.get(id);
    return r?.target ? new THREE.Vector3(r.cur.x, r.cur.y + 1.6, r.cur.z) : undefined;
  }
  names() { return [...this.list.values()].map((r) => r.name); }

  set(players: PlayerInfo[]) {
    for (const id of [...this.list.keys()]) if (!players.some((p) => p.id === id)) this.remove(id);
    for (const p of players) {
      this.add(p);
      const r = this.list.get(p.id)!;
      if (p.hp !== undefined) { r.hp = p.hp; r.dead = !!p.dead; }
      if (p.x !== undefined) this.pose(p.id, p as PoseMsg);
    }
  }
  add(p: PlayerInfo) {
    if (this.list.has(p.id)) return;
    const root = new THREE.Group();
    const label = nameSprite(p.name);
    label.position.y = 2.05;
    root.add(label);
    const bar = new THREE.Sprite(new THREE.SpriteMaterial({ map: barTexture(), depthWrite: false }));
    bar.scale.set(0.9, 0.09, 1);
    bar.position.y = 1.83;
    root.add(bar);
    root.visible = false;            // until the first pose arrives
    const gun = pistol();
    gun.matrixAutoUpdate = false;
    const pi = p as PlayerInfo & { hp?: number; dead?: boolean };
    const r: Remote = { id: p.id, name: p.name, root, label, cur: { x: 0, y: 0, z: 0, h: 0, s: 0 }, vy: 0, gun,
      hp: pi.hp ?? MAX_HP, dead: !!pi.dead, bar, barDrawn: -1 };
    this.list.set(p.id, r);
    this.group.add(root);
    this.dress(r, p.c);
  }
  /** put on the character they picked (again when they change it); players of older clients get the default */
  private dress(r: Remote, c: string | undefined) {
    const id = characterById(c).id;
    if (r.c === id) return;
    r.c = id;
    loadTemplate(characterUrl(characterById(id).lite)).then((t) => {
      if (this.list.get(r.id) !== r || r.c !== id) return;          // left, or changed again meanwhile
      this.wear(r, t);
    }).catch((e) => { console.warn('character', id, e); if (r.c === id) r.c = undefined; });
  }
  private wear(r: Remote, t: CharacterTemplate) {
    if (r.model) { r.root.remove(r.model); r.anim?.mixer.stopAllAction(); }
    const model = cloneSkinned(t.scene);
    model.rotation.set(0, 0, 0); model.position.set(0, 0, 0);
    model.rotation.y = r.cur.h + Math.PI;
    r.root.add(model);
    r.model = model; r.t = t;
    r.anim = new Animator(new THREE.AnimationMixer(model), t);
    const hand = model.getObjectByName('RightHand');
    if (hand && t.grip) { r.gun.matrix.copy(t.grip); hand.add(r.gun); }
  }
  remove(id: string) {
    const r = this.list.get(id);
    if (!r) return;
    if (r.car) this.park(r);
    this.group.remove(r.root);
    r.label.material.map?.dispose(); r.label.material.dispose();
    r.bar.material.map?.dispose(); r.bar.material.dispose();
    this.list.delete(id);
  }
  pose(id: string, p: PoseMsg) {
    const r = this.list.get(id);
    if (!r) return;
    if (!r.target) { r.cur = { x: p.x, y: p.y, z: p.z, h: p.h, s: p.s }; r.root.visible = true; }
    r.target = p;
    this.dress(r, p.c);
  }

  // ---------------------------------------------------------------------------------------------- cars
  /**
   * They are at or in a car: the parked one hidden, theirs drawn where they say (smoothed), the door, the steering
   * wheel, the wheels and the lights as they are, the body in the seat with its hands on the controls. False while the
   * car's model is loading (the body is drawn as usual meanwhile).
   */
  private drive(r: Remote, cp: CarPose, dt: number): boolean {
    const fleet = this.fleet!;
    if (r.car && r.car.id !== cp.id) this.park(r);
    if (!r.car) {
      const own = fleet.take(cp.id);
      r.car = { id: cp.id, kind: cp.k, model: own, cur: { x: cp.x, y: cp.y, z: cp.z, yaw: cp.yaw }, t: cp.t, last: cp, spinF: 0, spinR: 0 };
      if (own) this.group.add(own.root);
    }
    const c = r.car;
    if (!c.model && !c.loading) {
      c.loading = true;
      carClass(cp.k).then((cls) => {
        if (r.car !== c || this.list.get(r.id) !== r) return;
        c.model = new CarModel(cls, cp.col, this.lamps);
        this.group.add(c.model.root);
      }).catch((e) => console.warn('car', cp.k, e));
    }
    if (c.last !== cp) { c.last = cp; c.t = cp.t; } else c.t += dt;
    const k = Math.min(1, dt * 10);
    const big = Math.hypot(cp.x - c.cur.x, cp.z - c.cur.z) > 15;
    c.cur.x += (cp.x - c.cur.x) * (big ? 1 : k); c.cur.y += (cp.y - c.cur.y) * (big ? 1 : k); c.cur.z += (cp.z - c.cur.z) * (big ? 1 : k);
    c.cur.yaw += Math.atan2(Math.sin(cp.yaw - c.cur.yaw), Math.cos(cp.yaw - c.cur.yaw)) * (big ? 1 : k);
    fleet.obstacle(`rcar:${r.id}`, c.cur, c.kind);
    const m = c.model;
    if (!m) return false;
    const s = m.spec;
    c.spinF += (cp.v / s.wheel_radius) * dt; c.spinR += (cp.v / s.wheel_radius) * dt;
    m.place(c.cur.x, c.cur.y, c.cur.z, c.cur.yaw, cp.pi, cp.ro);
    m.smashed = cp.br;
    const step = cp.st as Step;
    const hips = r.t?.hips ?? [0, 0.95, 0];
    // where they stand by the door: closer to it than the class's stand point between cars side by side (drive.ts)
    const near = cp.sg < 0.55 ? { ...s, stand: [s.stand[0] + 0.55 - cp.sg, s.stand[1], s.stand[2]] as [number, number, number] } : s;
    const rr = rider(near, hips, step, step === STEP.drive || step === STEP.crank ? Math.min(c.t, 2) : c.t, cp.sd === 1 ? 'r' : 'l');
    const wheel = cp.sw * 2.1;
    m.look({ lights: !!(cp.l & 1), brake: !!(cp.l & 2), reverse: !!(cp.l & 4), hazard: !!(cp.l & 8) && blink(),
      door: rr.side === 'l' ? rr.door : 0, doorR: rr.side === 'r' ? rr.door : 0,
      steer: cp.w, spinF: c.spinF, spinR: c.spinR, wheel });
    m.root.updateMatrixWorld(true);
    if (!r.model || !r.anim) return true;
    const mat = new THREE.Matrix4().compose(new THREE.Vector3(...rr.pos), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rr.yaw),
      new THREE.Vector3(1, 1, 1)).premultiply(m.inner.matrixWorld);
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    mat.decompose(pos, q, sc);
    r.root.position.copy(pos);
    r.model.position.set(0, 0, 0);
    r.model.quaternion.copy(q);
    r.root.updateMatrixWorld(true);
    r.anim.setEmote(null);
    r.anim.combat.gun = false;
    r.gun.visible = false;
    r.anim.car = { clip: rr.clip, t: rr.t };
    r.anim.hands = { left: rr.left ? m.hold(rr.left, 'l', wheel, rr.side) : undefined, right: rr.right ? m.hold(rr.right, 'r', wheel, rr.side) : undefined,
      wl: rr.wl, wr: rr.wr };
    r.anim.grip = { l: Math.min(1, rr.wl * 1.4), r: Math.min(1, rr.wr * 1.4) };
    r.anim.update(dt, 0, Mode.Ground, 0);
    return true;
  }

  /**
   * They ride as a passenger in somebody else's car (car/seats.ts): the body on their seat of that car,
   * following it. The car is the driver's to draw; with no driver in it (they got out, the passengers stay
   * seated) it is the parked one where it was left. False while the car's class is not known here.
   */
  private ride(r: Remote, ride: RidePose): boolean {
    const fleet = this.fleet!;
    const driver = [...this.list.values()].find((o) => o.target?.car?.id === ride.id);
    const kind = driver?.target?.car?.k ?? fleet.get(ride.id)?.kind;
    const spec = kind ? fleet.classOf(kind)?.spec : undefined;
    if (!spec) return false;
    let rootM: THREE.Matrix4;
    if (driver?.car?.model) {
      driver.car.model.root.updateMatrixWorld(true);
      rootM = driver.car.model.inner.matrixWorld.clone();
    } else {
      const at = driver?.target?.car ?? fleet.where(ride.id);
      if (!at) return false;
      // no driver and the parked place not here yet (it is still where the car was first parked): wait seated
      if (!driver && Math.hypot(at.x - r.cur.x, at.z - r.cur.z) > 15) return true;
      const pi = 'pi' in at ? at.pi : 0, ro = 'ro' in at ? at.ro : 0;
      rootM = new THREE.Matrix4().compose(new THREE.Vector3(at.x, at.y, at.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(pi, at.yaw, -ro, 'YXZ')), new THREE.Vector3(1, 1, 1));
    }
    if (!r.model || !r.anim) return true;
    const hips = r.t?.hips ?? [0, 0.95, 0];
    const mat = new THREE.Matrix4().compose(new THREE.Vector3(...passengerRoot(spec, hips, ride.seat)),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), new THREE.Vector3(1, 1, 1)).premultiply(rootM);
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    mat.decompose(pos, q, sc);
    r.root.position.copy(pos);
    r.model.position.set(0, 0, 0);
    r.model.quaternion.copy(q);
    r.root.updateMatrixWorld(true);
    r.anim.setEmote(null);
    r.anim.combat.gun = false;
    r.gun.visible = false;
    r.anim.car = { clip: passengerClip(ride.seat), t: 0 };
    r.anim.hands = null;
    r.anim.grip = { l: 0, r: 0 };
    r.anim.update(0, 0, Mode.Ground, 0);
    return true;
  }

  /** they left their car (or the game): it stays where it is, given back to the parked ones */
  private park(r: Remote) {
    const c = r.car!;
    r.car = undefined;
    this.fleet?.obstacle(`rcar:${r.id}`, null);
    c.model?.root.removeFromParent();
    this.fleet?.leave(c.id, { ...c.cur, broken: true, hot: true, glass: c.last.br || 1 }, c.model);
    if (r.anim) { r.anim.car = null; r.anim.hands = null; }
    r.model?.position.set(0, 0, 0);
  }

  // ---------------------------------------------------------------------------------------------- shoot-out
  /** the players that can be hit, where they are drawn (feet), with what they are doing */
  targets(): (Target & { id: string })[] {
    const out: (Target & { id: string })[] = [];
    for (const r of this.list.values()) {
      if (!r.target || r.dead || r.target.peace || !r.root.visible || r.target.fly || r.target.car || r.target.ride) continue;
      out.push({ id: r.id, x: r.cur.x, y: r.cur.y, z: r.cur.z, m: r.target.m });
    }
    return out;
  }
  name(id: string) { return this.list.get(id)?.name; }
  /** they fired: recoil; returns where their muzzle is (for the flash and the tracer) */
  fired(id: string): THREE.Vector3 | undefined {
    const r = this.list.get(id);
    if (!r?.target) return undefined;
    r.anim?.fire();
    if (!r.gun.parent) return new THREE.Vector3(r.cur.x, r.cur.y + 1.45, r.cur.z);
    r.root.updateMatrixWorld(true);
    return MUZZLE.clone().applyMatrix4(r.gun.matrixWorld);
  }
  reloading(id: string) { this.list.get(id)?.anim?.reload(RELOAD); }
  /** their health changed (hit: jolt) */
  setHp(id: string, hp: number) {
    const r = this.list.get(id);
    if (!r) return;
    if (hp < r.hp) { r.anim?.hit(); r.sinceHurt = 0; }
    r.hp = hp;
  }
  /** shot dead / born again */
  setDead(id: string, dead: boolean) {
    const r = this.list.get(id);
    if (!r) return;
    r.dead = dead;
    if (!dead) { r.hp = MAX_HP; r.snap = true; }
  }

  private animT = 0;
  /** dt, and where the local player is: far players animate at 10 Hz, near ones every frame */
  update(dt: number, px = 0, pz = 0) {
    this.animT += dt;
    const k = 1 - Math.exp(-dt * 14);   // frame-rate independent smoothing towards the last pose
    for (const r of this.list.values()) {
      const p = r.target;
      if (!p) continue;
      // born again somewhere else, or a long jump (teleport): there at once, not sliding across the island
      if (r.snap || Math.hypot(p.x - r.cur.x, p.z - r.cur.z) > 15) { r.cur = { x: p.x, y: p.y, z: p.z, h: p.h, s: 0 }; r.snap = false; }
      const x0 = r.cur.x, z0 = r.cur.z;
      const y0 = r.cur.y;
      r.cur.x += (p.x - r.cur.x) * k; r.cur.y += (p.y - r.cur.y) * k; r.cur.z += (p.z - r.cur.z) * k;
      if (dt > 0) r.vy += ((r.cur.y - y0) / dt - r.vy) * Math.min(1, dt * 6);
      const dh = Math.atan2(Math.sin(p.h - r.cur.h), Math.cos(p.h - r.cur.h));
      r.cur.h += dh * k; r.cur.s += (p.s - r.cur.s) * k;
      // their health comes back slowly after a while without hits (the server's number, same rule)
      r.sinceHurt = (r.sinceHurt ?? Infinity) + dt;
      if (!r.dead && r.hp > 0 && r.hp < MAX_HP && r.sinceHurt > REGEN_DELAY)
        r.hp = Math.min(MAX_HP, r.hp + REGEN_RATE * dt);
      if (Math.round(r.barDrawn) !== Math.round(r.hp)) { drawBar(r.bar, r.hp); r.barDrawn = r.hp; }
      // in a car: the car drawn where it is, the body in it (car/steal.ts)
      if (p.car && this.fleet) { if (this.drive(r, p.car, dt)) continue; } else if (r.car) this.park(r);
      // a passenger in somebody else's car: seated in it, following it (car/seats.ts)
      if (p.ride && this.fleet) { if (this.ride(r, p.ride)) continue; }
      if (r.model && r.model.position.lengthSq() > 0) r.model.position.set(0, 0, 0);
      if (r.anim?.car) { r.anim.car = null; r.anim.hands = null; }
      // older clients send no mode: on the ground, or in the air when flying
      const mode = (p.m ?? (p.fly ? Mode.Air : Mode.Ground)) as Mode;
      // their emote (wave, point, sit, dance), only where it makes sense; the server already strips the rest
      const emote = !r.dead && !p.car && !p.ride && !p.fly && mode === Mode.Ground && !p.carry && p.a !== 1 && p.s <= 1.2
        && p.e !== undefined ? { id: p.e as EmoteId, seq: p.q ?? 0 } : null;
      r.anim?.setEmote(emote?.id ?? null, emote?.seq ?? 0);
      if (r.anim && 'emotePitch' in r.anim) r.anim.emotePitch = p.p ?? 0;
      const seated = emote?.id === 3 || emote?.id === 5;
      r.label.position.y = seated ? 1.55 : 2.05;
      r.bar.position.y = seated ? 1.35 : 1.83;
      r.bar.visible = !r.dead && !p.peace;
      if (r.anim) {
        // the pistol: in the hand on their feet, aimed when they aim (a = 1), up and down with their look (pitch p);
        // put away while emoting or peaceful
        const armed = !p.fly && (mode === Mode.Ground || mode === Mode.Air) && !p.carry && !emote && !p.peace;
        const stance = armed && !r.dead && p.a === 1;
        const dx = r.cur.x - x0, dz = r.cur.z - z0;
        const turn = stance && dt > 0 && Math.hypot(dx, dz) / dt > 0.3 ? legTurn(r.cur.h, Math.atan2(-dx, -dz)) : { legYaw: 0, back: false };
        Object.assign(r.anim.combat, { gun: armed, aim: stance ? 1 : 0, pitch: p.p ?? 0, dead: r.dead, ...turn });
        r.gun.visible = armed || r.dead;
      }
      const far = Math.hypot(r.cur.x - px, r.cur.z - pz) > 160;
      if (!far || this.animT > 0.1) r.anim?.update(far ? this.animT : dt, r.cur.s, mode, r.vy);
      r.root.position.set(r.cur.x, r.cur.y + (r.anim?.lift ?? 0), r.cur.z);
      if (r.model) r.model.rotation.set(r.anim?.pitch ?? 0, r.cur.h + Math.PI, 0, 'YXZ');
    }
    if (this.animT > 0.1) this.animT = 0;
  }
}

/** a remote player's car (see RemotePlayers.drive) */
function blink() { return Math.floor(performance.now() / 420) % 2 === 0; }

/** the name over a head: the other players', and the NPCs' (npc.ts) */
export function nameSprite(name: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.font = '600 30px system-ui, sans-serif';
  const w = Math.min(250, g.measureText(name).width + 28);
  g.fillStyle = 'rgba(10,25,40,.72)';
  g.beginPath(); g.roundRect((256 - w) / 2, 10, w, 44, 22); g.fill();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(name, 128, 33, 230);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  s.scale.set(1.4, 0.35, 1);
  return s;
}

function barTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 12;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** the health bar over the name: green, yellow, red */
function drawBar(s: THREE.Sprite, hp: number) {
  const t = s.material.map as THREE.CanvasTexture, c = t.image as HTMLCanvasElement, g = c.getContext('2d')!;
  const f = Math.max(0, Math.min(1, hp / MAX_HP));
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgba(10,25,40,.75)'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = f > 0.6 ? '#4cd964' : f > 0.3 ? '#ffcc00' : '#ff3b30';
  g.fillRect(2, 2, (c.width - 4) * f, c.height - 4);
  t.needsUpdate = true;
}
