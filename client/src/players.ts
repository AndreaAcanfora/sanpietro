import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Animator, legTurn, type EmoteId } from './anims';
import { Mode } from './player';
import { MAX_HP, REGEN_DELAY, REGEN_RATE, WEAPONS, cleanWeapon, type Target, type WeaponId } from './combat';
import { MUZZLE, pistol, Smg, SMG_MUZZLE } from './weapon';
import { characterById, characterUrl, loadTemplate, type CharacterTemplate } from './characters';
import type { PlayerInfo, PoseMsg } from './sync';
import { carClass, makeModel, type VehicleModel } from './car/model';
import { rider, STEP, type CarPose, type Step } from './car/steal';
import { passengerClip, passengerRoot, type RidePose } from './car/seats';
import type { Fleet } from './car/fleet';
import { Track, type CarAt } from './interp';
import { bubbleLines, bubbleScale, bubbleSeconds } from './chat';
import { carShot, type CarShot } from './car/glass';
import { cleanDamage, mergeDamage, shotDamage, zoneAt, FRESH_DAMAGE_CODE } from './car/damage';
import { Knockdown } from './runover';
import { heliBodyQuat, heliSeatRoot, heliToWorld } from './helicopter';
import { RemoteEngines, type EngineSource } from './positional';

/** another player's car while they steal it, drive it or get out: its model, where their poses put it (interp.ts) */
interface RemoteCar {
  id: string; kind: string; model?: VehicleModel; loading?: boolean;
  cur: { x: number; y: number; z: number; yaw: number };
  /** the step's time, run on between poses */
  t: number; last: CarPose; spinF: number; spinR: number;
  /** the damage code last applied from their pose (damage.ts), so the fire clock is not reset */
  dm?: number;
}

interface Remote {
  id: string; name: string;
  root: THREE.Group; label: THREE.Sprite;
  /** the character they picked (characters.ts), its model and template */
  c?: string; model?: THREE.Object3D; t?: CharacterTemplate;
  anim?: Animator;
  cur: { x: number; y: number; z: number; h: number; s: number };
  /** vertical speed, from the drawn height (jumps, dives) */
  vy: number;
  /** the pose in force at the moment drawn (a little in the past: Track.delay) */
  target?: PoseMsg;
  /** their poses, drawn a little in the past between two of them (interp.ts) */
  track: Track;
  /** what a late pose moved them by, faded out instead of a jump: the body and their car */
  err: { x: number; y: number; z: number }; carErr: { x: number; y: number; z: number };
  /** the guns in their hand (the pose says which is out), health (and its bar over the name), dead */
  gun: THREE.Group;
  smg: Smg;
  weapon: WeaponId;
  hp: number; dead: boolean;
  /** what they just said in chat, over their head for a few seconds (say()) */
  bubble?: { sprite: THREE.Sprite; until: number; h: number };
  /** seconds since they were last hit (health regeneration, combat.ts) */
  sinceHurt?: number;
  bar: THREE.Sprite; barDrawn: number;
  car?: RemoteCar;
  /** where their body is drawn seated in a car (feet-equivalent for shots), and glass we broke on their car */
  seatPos?: { x: number; y: number; z: number };
  /** run over (runover.ts): the fall, while it lasts; their poses carry where the body lands */
  knock: Knockdown;
  shotGlass: number;
  /** their vehicle as a positional sound source, reused every frame (positional.ts) */
  engineSource: EngineSource;
}

/** The other players: the character each one picked (the light model), name and health above the head, the
 * pistol in the hand (aimed or low, as they hold it), smoothed towards their last pose; they are the targets of our
 * shots (targets()). */
export class RemotePlayers {
  group = new THREE.Group();
  /** the shared helicopter as drawn here (main.ts, every frame): a remote pilot is seated in it
   * through its full attitude, so he banks with the cabin instead of staying upright beside it */
  heliPose: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number } | null = null;
  private list = new Map<string, Remote>();
  /** the parked cars (one taken by a player is hidden there, given back where they leave it) and the night */
  private fleet?: Fleet;
  /** another player's car exploded here (its fire burnt out, or their pose turned burnt) */
  onExplode?: (id: string, at: { x: number; y: number; z: number }) => void;
  private lamps = { value: 0 };
  useCars(fleet: Fleet, lamps: { value: number }) { this.fleet = fleet; this.lamps = lamps; }
  /** the engines of the cars other people drive, positional within 50 m (issue #314) */
  readonly engines = new RemoteEngines();
  private engineSources: EngineSource[] = [];

  get count() { return this.list.size; }
  /** world position of a player's head (voice chat) */
  head(id: string): THREE.Vector3 | undefined {
    const r = this.list.get(id);
    return r?.target ? new THREE.Vector3(r.cur.x, r.cur.y + 1.6, r.cur.z) : undefined;
  }
  names() { return [...this.list.values()].map((r) => r.name); }
  /** they were run over (runover.ts): the body falls here; their own game moves them, poses follow */
  knock(id: string, vx: number, vz: number) {
    const r = this.list.get(id);
    if (r && !r.dead) r.knock.start(r.cur.x, r.cur.z, vx, vz);
  }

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
    bar.scale.set(0.55, 0.055, 1);
    bar.position.y = 1.83;
    root.add(bar);
    root.visible = false;            // until the first pose arrives
    const gun = pistol();
    gun.matrixAutoUpdate = false;
    const smg = new Smg();
    smg.group.matrixAutoUpdate = false;
    smg.group.visible = false;
    const pi = p as PlayerInfo & { hp?: number; dead?: boolean };
    const r: Remote = { id: p.id, name: p.name, root, label, cur: { x: 0, y: 0, z: 0, h: 0, s: 0 }, vy: 0, gun, smg, weapon: 'pistol',
      track: new Track(), err: { x: 0, y: 0, z: 0 }, carErr: { x: 0, y: 0, z: 0 },
      hp: pi.hp ?? MAX_HP, dead: !!pi.dead, bar, barDrawn: -1, shotGlass: 0, knock: new Knockdown(),
      engineSource: { id: `player:${p.id}`, x: 0, z: 0, rpm: 0, v: 0 } };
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
    if (hand && t.grip) { r.gun.matrix.copy(t.grip); hand.add(r.gun); r.smg.group.matrix.copy(t.grip); hand.add(r.smg.group); }
  }
  remove(id: string) {
    const r = this.list.get(id);
    if (!r) return;
    if (r.car) this.park(r);
    this.clearBubble(r);
    this.group.remove(r.root);
    r.label.material.map?.dispose(); r.label.material.dispose();
    r.bar.material.map?.dispose(); r.bar.material.dispose();
    this.list.delete(id);
  }
  pose(id: string, p: PoseMsg) {
    const r = this.list.get(id);
    if (!r) return;
    const now = performance.now();
    const before = r.track.sample(now - r.track.delay);
    if (!r.track.push(p, now)) { this.dress(r, p.c); return; }      // a copy: the one straight from them came first
    if (!r.target) { r.target = p; r.cur = { x: p.x, y: p.y, z: p.z, h: p.h, s: p.s }; r.root.visible = true; }
    // a pose that came late changes where they are drawn now (they were carried on past their last one): the
    // difference fades out in update() instead of a jump
    const after = r.track.sample(now - r.track.delay);
    if (before && after && !r.track.jumped) {
      r.err.x += before.x - after.x; r.err.y += before.y - after.y; r.err.z += before.z - after.z;
      if (before.car && after.car) { r.carErr.x += before.car.x - after.car.x; r.carErr.y += before.car.y - after.car.y; r.carErr.z += before.car.z - after.car.z; }
    }
    this.dress(r, p.c);
  }

  // ---------------------------------------------------------------------------------------------- cars
  /**
   * They are at or in a car: the parked one hidden, theirs drawn where they say (smoothed), the door, the steering
   * wheel, the wheels and the lights as they are, the body in the seat with its hands on the controls. False while the
   * car's model is loading (the body is drawn as usual meanwhile).
   */
  private drive(r: Remote, cp: CarPose, at: CarAt, dt: number): boolean {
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
        c.model = makeModel(cls, cp.col, this.lamps);
        this.group.add(c.model.root);
      }).catch((e) => console.warn('car', cp.k, e));
    }
    if (c.last !== cp) { c.last = cp; c.t = cp.t; } else c.t += dt;
    c.cur = { x: at.x + r.carErr.x, y: at.y + r.carErr.y, z: at.z + r.carErr.z, yaw: at.yaw };
    fleet.obstacle(`rcar:${r.id}`, c.cur, c.kind);
    // their engine, heard positionally within 50 m (issue #314): the pose carries rpm and speed,
    // the hazard bit says a stolen car's alarm is sounding, the crank step the starter turning
    if (cp.rpm > 350 || (cp.l & 8) || cp.st === STEP.crank) {
      const src = r.engineSource;
      src.x = c.cur.x; src.y = c.cur.y; src.z = c.cur.z; src.rpm = cp.rpm; src.v = cp.v;
      src.kind = fleet.classOf(cp.k)?.spec.bike ? 'scooter' : 'car';
      src.alarm = !!(cp.l & 8); src.cranking = cp.st === STEP.crank;
      this.engineSources.push(src);
    }
    const m = c.model;
    if (!m) return false;
    const s = m.spec;
    c.spinF += (cp.v / s.wheel_radius) * dt; c.spinR += (cp.v / s.wheel_radius) * dt;
    m.place(c.cur.x, c.cur.y, c.cur.z, c.cur.yaw, at.pi, at.ro);
    if (cp.dm === FRESH_DAMAGE_CODE && c.dm !== FRESH_DAMAGE_CODE) {   // race restart: their car back to new
      c.dm = cp.dm; r.shotGlass = 0; m.repair();
    }
    m.smashed = cp.br | r.shotGlass;
    if (cp.dm !== c.dm) {   // their damage, never less than what our shots already did here
      c.dm = cp.dm;
      const dm = mergeDamage(cleanDamage(cp.dm), m.damage.hp < 100 || m.damage.stage ? m.damage : undefined);
      if (dm && m.setDamage(dm) === 'explode') this.onExplode?.(c.id, { ...c.cur });
    }
    if (m.tickDamage(dt) === 'explode') this.onExplode?.(c.id, { ...c.cur });
    const step = cp.st as Step;
    const hips = r.t?.hips ?? [0, 0.95, 0];
    // where they stand by the door: closer to it than the class's stand point between cars side by side (drive.ts)
    const near = cp.sg < 0.55 ? { ...s, stand: [s.stand[0] + 0.55 - cp.sg, s.stand[1], s.stand[2]] as [number, number, number] } : s;
    const rr = rider(near, hips, step, step === STEP.drive || step === STEP.crank ? Math.min(c.t, 2) : c.t, cp.sd === 1 ? 'r' : 'l', cp.v);
    const wheel = cp.sw * 2.1;
    m.look({ lights: !!(cp.l & 1), brake: !!(cp.l & 2), reverse: !!(cp.l & 4), hazard: !!(cp.l & 8) && blink(),
      door: rr.side === 'l' ? rr.door : 0, doorR: rr.side === 'r' ? rr.door : 0,
      steer: cp.w, spinF: c.spinF, spinR: c.spinR, wheel, stand: rr.stand, lean: rr.lean });
    m.root.updateMatrixWorld(true);
    if (!r.model || !r.anim) return true;
    const mat = new THREE.Matrix4().compose(new THREE.Vector3(...rr.pos), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rr.yaw),
      new THREE.Vector3(1, 1, 1)).premultiply(m.inner.matrixWorld);
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    mat.decompose(pos, q, sc);
    r.root.position.copy(pos);
    r.seatPos = { x: pos.x, y: pos.y - 0.55, z: pos.z };
    r.model.position.set(0, 0, 0);
    r.model.quaternion.copy(q);
    r.root.updateMatrixWorld(true);
    r.anim.setEmote(null);
    r.anim.combat.gun = false;
    r.gun.visible = false;
    r.smg.group.visible = false;
    r.anim.car = { clip: rr.clip, t: rr.t };
    r.anim.hands = { left: rr.left ? m.hold(rr.left, 'l', wheel, rr.side) : undefined, right: rr.right ? m.hold(rr.right, 'r', wheel, rr.side) : undefined,
      wl: rr.wl, wr: rr.wr };
    r.anim.grip = { l: Math.min(1, rr.wl * 1.4), r: Math.min(1, rr.wr * 1.4) };
    r.anim.update(dt, 0, Mode.Ground, 0);
    return true;
  }

  /**
   * They ride as a passenger in somebody else's car (or two-up on a two-wheeler, car/seats.ts): the body on their seat,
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
    r.seatPos = { x: pos.x, y: pos.y - 0.55, z: pos.z };
    r.model.position.set(0, 0, 0);
    r.model.quaternion.copy(q);
    r.root.updateMatrixWorld(true);
    r.anim.setEmote(null);
    r.anim.combat.gun = false;
    r.gun.visible = false;
    r.smg.group.visible = false;
    r.anim.car = { clip: passengerClip(ride.seat, spec), t: 0 };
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
    this.fleet?.leave(c.id, { ...c.cur, broken: true, hot: true, glass: c.last.br || 1, dm: c.model?.damageCode ?? c.last.dm }, c.model);
    if (r.anim) { r.anim.car = null; r.anim.hands = null; }
    r.model?.position.set(0, 0, 0);
  }

  // ---------------------------------------------------------------------------------------------- shoot-out
  /** the players that can be hit, where they are drawn (feet), with what they are doing */
  targets(): (Target & { id: string })[] {
    const out: (Target & { id: string })[] = [];
    for (const r of this.list.values()) {
      if (!r.target || r.dead || r.target.peace || !r.root.visible || r.target.fly) continue;
      // in a car (driver or passenger) they can still be shot, through the glass: where the
      // body is drawn seated; peaceful occupants stay protected (excluded above)
      if (r.target.car || r.target.ride) {
        if (r.seatPos) out.push({ id: r.id, ...r.seatPos, m: r.target.m });
        continue;
      }
      out.push({ id: r.id, x: r.cur.x, y: r.cur.y, z: r.cur.z, m: r.target.m });
    }
    return out;
  }
  name(id: string) { return this.list.get(id)?.name; }
  /** a shot among the other players' cars: nearest glass/body, breaking the pane it lands on */
  shootCar(o: readonly number[], d: readonly number[], maxT: number): (CarShot & { breakIt(remote?: boolean, weapon?: string): void }) | null {
    let best: (CarShot & { breakIt(remote?: boolean, weapon?: string): void }) | null = null;
    for (const r of this.list.values()) {
      const c = r.car, m = c?.model;
      if (!c || !m || m.spec.bike) continue;
      const hit = carShot(m.spec, c.cur, o, d, Math.min(maxT, best?.t ?? maxT), c.last.br | r.shotGlass);
      if (!hit) continue;
      const pane = hit.pane, local = hit.local;
      best = { ...hit, breakIt: (_remote = false, weapon = 'pistol') => {
        if (pane) { m.breakGlass(pane, local); r.shotGlass = m.glassMask; }
        else m.hurt(zoneAt(local, m.spec), shotDamage(zoneAt(local, m.spec), weapon));   // their pose carries it back (dm)
      } };
    }
    return best;
  }
  /** they wrote in chat: a speech bubble over their head, facing whoever looks (a sprite, like
   *  the name), for as long as it takes to read; a new message replaces the old one. Only the
   *  others are in this list, so the sender never sees their own bubble. */
  say(id: string, text: string) {
    const r = this.list.get(id);
    if (!r || !text.trim()) return;
    this.clearBubble(r);
    const sprite = bubbleSprite(text);
    const h = sprite.scale.y;
    sprite.position.y = r.label.position.y + 0.30 + h / 2;
    r.root.add(sprite);
    r.bubble = { sprite, until: performance.now() + bubbleSeconds(text) * 1000, h };
  }
  private clearBubble(r: Remote) {
    if (!r.bubble) return;
    r.root.remove(r.bubble.sprite);
    r.bubble.sprite.material.map?.dispose();
    r.bubble.sprite.material.dispose();
    r.bubble = undefined;
  }
  /** they fired: recoil; returns where their muzzle is (for the flash and the tracer) */
  fired(id: string): THREE.Vector3 | undefined {
    const r = this.list.get(id);
    if (!r?.target) return undefined;
    r.anim?.fire();
    const g = r.weapon === 'smg' ? r.smg.group : r.gun;
    if (!g.parent) return new THREE.Vector3(r.cur.x, r.cur.y + 1.45, r.cur.z);
    r.root.updateMatrixWorld(true);
    return (r.weapon === 'smg' ? SMG_MUZZLE : MUZZLE).clone().applyMatrix4(g.matrixWorld);
  }
  reloading(id: string, weapon: WeaponId = 'pistol') {
    const r = this.list.get(id);
    if (!r) return;
    r.anim?.reload(WEAPONS[weapon].reload);
    if (weapon === 'smg') r.smg.reload(WEAPONS.smg.reload);
  }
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
    if (!dead) { r.hp = MAX_HP; r.track.reset(); }
  }

  private animT = 0;
  /** dt, and where the local player is: far players animate at 10 Hz, near ones every frame */
  update(dt: number, px = 0, pz = 0, pyaw = 0, extraEngines: readonly EngineSource[] = [], py = 0) {
    this.animT += dt;
    this.engineSources.length = 0;
    const k = 1 - Math.exp(-dt * 14);   // frame-rate independent smoothing of the speed (animation)
    const fade = Math.exp(-dt * 10);    // a late pose's correction, gone in a few tenths of a second
    const now = performance.now();
    for (const r of this.list.values()) {
      r.track.adapt(dt * 1000);
      const at = r.track.sample(now - r.track.delay);
      if (!at) continue;
      const p = at.pose;
      r.target = p;
      // born again somewhere else, or a long jump (teleport): there at once, not sliding across the island
      if (r.track.jumped) {
        r.track.jumped = false;
        r.err = { x: 0, y: 0, z: 0 }; r.carErr = { x: 0, y: 0, z: 0 };
        r.cur = { x: at.x, y: at.y, z: at.z, h: at.h, s: 0 }; r.vy = 0;
      }
      for (const e of [r.err, r.carErr]) {
        if (Math.hypot(e.x, e.y, e.z) > 3) { e.x = e.y = e.z = 0; } else { e.x *= fade; e.y *= fade; e.z *= fade; }
      }
      const x0 = r.cur.x, z0 = r.cur.z;
      const y0 = r.cur.y;
      r.cur.x = at.x + r.err.x; r.cur.y = at.y + r.err.y; r.cur.z = at.z + r.err.z; r.cur.h = at.h;
      if (dt > 0) r.vy += ((r.cur.y - y0) / dt - r.vy) * Math.min(1, dt * 6);
      r.cur.s += (p.s - r.cur.s) * k;
      // their health comes back slowly after a while without hits (the server's number, same rule)
      r.sinceHurt = (r.sinceHurt ?? Infinity) + dt;
      if (!r.dead && r.hp > 0 && r.hp < MAX_HP && r.sinceHurt > REGEN_DELAY)
        r.hp = Math.min(MAX_HP, r.hp + REGEN_RATE * dt);
      if (Math.round(r.barDrawn) !== Math.round(r.hp)) { drawBar(r.bar, r.hp); r.barDrawn = r.hp; }
      // in a car: the car drawn where it is, the body in it (car/steal.ts)
      if (p.car && at.car && this.fleet) { if (this.drive(r, p.car, at.car, dt)) continue; } else if (r.car) this.park(r);
      // a passenger in somebody else's car: seated in it, following it (car/seats.ts)
      if (p.ride && this.fleet) { if (this.ride(r, p.ride)) continue; }
      if (p.heli) { // pilot seated in the shared helicopter (helicopter.ts), visible to everybody:
        // seated through the helicopter's yaw/pitch/roll as drawn here, so in a turn he stays
        // inside the cabin and banks with it (before: heading only, upright beside the fuselage)
        const hp = this.heliPose;
        if (hp && Math.hypot(hp.x - r.cur.x, hp.z - r.cur.z) < 30) {
          r.root.position.copy(heliToWorld(hp, heliSeatRoot(0, r.t?.hips ?? [0, 0.95, 0.03])));
          if (r.model) { r.model.position.set(0, 0, 0); r.model.quaternion.copy(heliBodyQuat(hp)); }
        } else {
          const fx=-Math.sin(r.cur.h), fz=-Math.cos(r.cur.h), rx=Math.cos(r.cur.h), rz=-Math.sin(r.cur.h);
          const root = heliSeatRoot(0, r.t?.hips ?? [0, 0.95, 0.03]);
          r.root.position.set(r.cur.x + rx*root[0] - fx*root[2], r.cur.y - 1.7 + root[1], r.cur.z + rz*root[0] - fz*root[2]);
          if (r.model) { r.model.position.set(0, 0, 0); r.model.rotation.set(0, r.cur.h + Math.PI, 0, 'YXZ'); }
        }
        r.label.position.y=2.05; r.bar.position.y=1.83; r.bar.visible=!r.dead && !p.peace;
        if (r.anim) { r.anim.setEmote(null); r.anim.combat.gun=false; r.anim.car={clip:'car_sit',t:0.15}; r.anim.hands=null; r.anim.update(dt,0,Mode.Ground,0); }
        r.gun.visible=false; r.smg.group.visible=false; continue;
      }
      if (p.sup) { // on a SUP board at Guidi (sup.ts): body on the deck at their slot, pose from the pose
        r.root.position.set(r.cur.x, r.cur.y, r.cur.z);
        if (r.model) r.model.rotation.set(0, r.cur.h + Math.PI, 0, 'YXZ');
        const labelY = p.sup.pose === 2 ? 0.85 : p.sup.pose === 1 ? 1.45 : 2.05;
        r.label.position.y = labelY; r.bar.position.y = labelY - 0.22; r.bar.visible = !r.dead && !p.peace;
        if (r.anim) { r.anim.setEmote(null); r.anim.combat.gun = false;
          r.anim.car = { clip: p.sup.pose === 2 ? 'sup_lie' : p.sup.pose === 1 ? 'sup_sit' : 'sup_stand', t: p.sup.phase };
          r.anim.hands = null; r.anim.update(dt, 0, Mode.Ground, 0); }
        r.gun.visible = false; r.smg.group.visible = false; continue;
      }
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
      const lk = bubbleScale(Math.hypot(r.cur.x - px, r.cur.z - pz));   // capped up close, like the bubble
      r.label.scale.set(1.05 * lk, 0.26 * lk, 1);
      r.bar.scale.set(0.55 * lk, 0.055 * lk, 1);
      if (r.bubble) {
        const left = r.bubble.until - now;
        if (left <= 0) this.clearBubble(r);
        else {
          // over the name, following them; gone from far away (it would be unreadable anyway)
          const bd = Math.hypot(r.cur.x - px, r.cur.z - pz);
          r.bubble.sprite.position.y = r.label.position.y + 0.30 + fitBubble(r.bubble.sprite, bd) / 2;
          r.bubble.sprite.visible = !r.dead && bd < 60;
          r.bubble.sprite.material.opacity = Math.min(1, left / 600);
        }
      }
      r.bar.visible = !r.dead && !p.peace;
      if (r.anim) {
        // the pistol: in the hand on their feet, aimed when they aim (a = 1), up and down with their look (pitch p);
        // put away while emoting or peaceful
        const armed = !p.fly && (mode === Mode.Ground || mode === Mode.Air) && !p.carry && !emote && !p.peace;
        const stance = armed && !r.dead && p.a === 1;
        // their legs walk where they go under the shoulders they send (h: locomotion.ts), backwards past 105 degrees
        const dx = r.cur.x - x0, dz = r.cur.z - z0;
        const onFeet = !p.fly && (mode === Mode.Ground || mode === Mode.Air) && !emote && !r.dead;
        const turn = onFeet && dt > 0 && Math.hypot(dx, dz) / dt > 0.3 ? legTurn(r.cur.h, Math.atan2(-dx, -dz)) : { legYaw: 0, back: false };
        Object.assign(r.anim.combat, { gun: armed, aim: stance ? 1 : 0, pitch: p.p ?? 0, dead: r.dead, ...turn });
        if (r.knock.active) r.knock.step(dt);
        r.anim.knock = r.dead ? 0 : r.knock.pose;
        // their head up and down with their look (they send the pitch, not where they look sideways)
        Object.assign(r.anim.look, { yaw: 0, pitch: (p.p ?? 0) * 0.6, w: onFeet ? 1 : 0 });
        const w = cleanWeapon(p.w);
        if (w !== r.weapon) { r.weapon = w; if (w === 'smg') r.smg.equip(); }
        r.gun.visible = (armed || r.dead) && r.weapon === 'pistol';
        r.smg.group.visible = (armed || r.dead) && r.weapon === 'smg';
      }
      r.smg.update(dt);
      const far = Math.hypot(r.cur.x - px, r.cur.z - pz) > 160;
      if (!far || this.animT > 0.1) r.anim?.update(far ? this.animT : dt, r.cur.s, mode, r.vy);
      r.root.position.set(r.cur.x, r.cur.y + (r.anim?.lift ?? 0), r.cur.z);
      if (r.model) r.model.rotation.set(r.anim?.pitch ?? 0, r.cur.h + Math.PI, r.knock.active && !r.dead ? r.knock.roll : 0, 'YXZ');
    }
    if (this.animT > 0.1) this.animT = 0;
    // engines of vehicles others drive (players above, companion NPCs and the helicopter from
    // main.ts), 50 m positional
    for (const src of extraEngines) this.engineSources.push(src);
    this.engines.update(dt, this.engineSources, px, pz, pyaw, py);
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
  s.scale.set(1.05, 0.26, 1);   // capped: at 1.4 m wide close labels overlapped each other
  return s;
}

export function healthBarSprite(): THREE.Sprite {
  const bar = new THREE.Sprite(new THREE.SpriteMaterial({ map: barTexture(), depthWrite: false }));
  bar.scale.set(0.9, 0.09, 1); bar.position.y = 1.83; drawBar(bar, MAX_HP); return bar;
}
/** the speech bubble over a head: what they just wrote, white on dark, a little tail pointing
 *  down at them; sized to the text, at most four lines (the rest is in the chat history) */
export function bubbleSprite(text: string): THREE.Sprite {
  const font = '600 40px system-ui, sans-serif', pad = 24, lineH = 50, tail = 18;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const lines = bubbleLines(text, 400, (s) => probe.measureText(s).width);
  const w = Math.ceil(Math.max(...lines.map((l) => probe.measureText(l).width))) + pad * 2;
  const h = lines.length * lineH + pad + tail;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.font = font;
  g.fillStyle = 'rgba(250,252,255,.95)';
  g.beginPath();
  g.roundRect(1, 1, w - 2, h - tail - 1, 18);
  g.moveTo(w / 2 - 13, h - tail - 2);
  g.lineTo(w / 2, h - 1);
  g.lineTo(w / 2 + 13, h - tail - 2);
  g.closePath();
  g.fill();
  g.fillStyle = '#12222f'; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((l, i) => g.fillText(l, w / 2, pad / 2 + lineH * (i + 0.5)));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  // about 1.9 m wide at most, the height in proportion: readable across a street, not a billboard.
  // fitBubble then caps the apparent size when the speaker is close to whoever looks.
  const scale = 1.9 / 448;
  s.scale.set(w * scale, h * scale, 1);
  s.userData.base = { w: s.scale.x, h: s.scale.y };
  return s;
}

/** cap a bubble's apparent size for the viewer's distance; returns its height now,
 *  so the caller can keep its tail just above the name label instead of over it */
export function fitBubble(s: THREE.Sprite, dist: number): number {
  const base = s.userData.base as { w: number; h: number } | undefined;
  if (!base) return s.scale.y;
  const k = bubbleScale(dist);
  s.scale.set(base.w * k, base.h * k, 1);
  return s.scale.y;
}

function barTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 12;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** the health bar over the name: green, yellow, red */
export function drawHealthBar(s: THREE.Sprite, hp: number) { drawBar(s, hp); }
function drawBar(s: THREE.Sprite, hp: number) {
  const t = s.material.map as THREE.CanvasTexture, c = t.image as HTMLCanvasElement, g = c.getContext('2d')!;
  const f = Math.max(0, Math.min(1, hp / MAX_HP));
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgba(10,25,40,.75)'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = f > 0.6 ? '#4cd964' : f > 0.3 ? '#ffcc00' : '#ff3b30';
  g.fillRect(2, 2, (c.width - 4) * f, c.height - 4);
  t.needsUpdate = true;
}
