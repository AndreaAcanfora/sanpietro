import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { Animator } from './anims';
import { characterById, characterUrl, loadTemplate } from './characters';
import { QUAY_TOP, type Ferry } from './ferry';
import { HL, RAMP } from './ferry/ship';
import { Mode } from './player';
import { bubbleSprite, drawHealthBar, fitBubble, healthBarSprite, nameSprite } from './players';

/** how far a person of the town is drawn (m): beyond it, a few pixels for a full skinned body */
const NPC_VIEW = 220;
import { bubbleScale, bubbleSeconds } from './chat';
import { dressOfficer } from './uniform';

/**
 * Non-player characters: people who stand in the world for everybody, the same on every client (no server
 * state), each with the name over their head like the other players (players.ts). Paolino waits in front of
 * the ferry, on the quay beside the bow ramp: he will give a mission later, so for now he only stands there
 * (the definition below is where the mission hook will hang: id, name, character, place).
 *
 * The place is given in the ferry's own frame (ferry/index.ts: x across, +x = port, z along, +z = bow), so
 * Paolino stays in front of the ramp wherever the berth is measured to: beside the ramp's path (clear of the
 * cars and people coming down it), a little beyond its tip, facing the people getting off.
 */
export interface NpcDef {
  id: string;
  name: string;
  /** a character of characters.ts */
  character: string;
  /** a colour multiplied into the model, to tell two of the same character apart */
  tint?: number;
  /** where they stand, in the ferry's frame (m) — or, with `fixed`, in the world */
  shipX: number;
  shipZ: number;
  /** the point of the ferry's frame they look towards */
  lookX: number;
  lookZ: number;
  /** a fixed world place and heading instead of the ferry's frame (Tore at the saline) */
  fixed?: { x: number; z: number; heading: number };
}

export const PAOLINO: NpcDef = {
  id: 'paolino',
  name: 'Paolino',
  character: 'pescatore',                    // the fisherman: at home on the quay by the ferry
  shipX: RAMP.half + 2.4,                   // beside the ramp, clear of its path
  shipZ: HL + RAMP.len + 2.5,               // just beyond the ramp's tip, on the quay
  lookX: 0,                                 // towards the middle of the ramp, at the people getting off
  lookZ: HL + RAMP.len - 1,
};

export const NPCS: NpcDef[] = [PAOLINO, {
  // Tore the salt worker (#247): on the stone sidewalk in front of the canal
  // (canale-saline.ts, 6.5 m town-side of the centreline), the water right behind
  // him, facing the road; flamingo.ts TORE is the same place for the mission
  id: 'tore', name: 'Tore', character: 'pescatore', tint: 0xd8e6c3,
  shipX: 0, shipZ: 0, lookX: 0, lookZ: 0,
  fixed: { x: 3452.4, z: -200.8, heading: -0.78 },
}];

/** where an NPC stands in the world, and the heading they face (the players' heading: forward is
 * (-sin h, -cos h), character.ts) */
export function npcSpot(def: NpcDef, ferry: Ferry): { x: number; y: number; z: number; heading: number } {
  if (def.fixed) return { x: def.fixed.x, y: 1, z: def.fixed.z, heading: def.fixed.heading };
  const [x, z] = ferry.homeWorld(def.shipX, def.shipZ);
  const [lx, lz] = ferry.homeWorld(def.lookX, def.lookZ);
  return { x, y: QUAY_TOP, z, heading: Math.atan2(-(lx - x), -(lz - z)) };
}

class Npc {
  readonly root = new THREE.Group();
  private anim?: Animator;
  private readonly at: { x: number; y: number; z: number; heading: number };

  constructor(def: NpcDef, ferry: Ferry, groundAt: (x: number, z: number) => number) {
    this.at = npcSpot(def, ferry);
    const y = Math.max(this.at.y, groundAt(this.at.x, this.at.z));
    this.root.position.set(this.at.x, y, this.at.z);
    this.root.name = `npc:${def.id}`;
    const label = nameSprite(def.name);
    label.position.y = 2.05;                  // the other players' name height (players.ts)
    this.root.add(label);
    const c = characterById(def.character);
    loadTemplate(characterUrl(c.lite)).then((t) => {
      const model = cloneSkinned(t.scene);
      if (def.tint !== undefined) model.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          const tint = (mm: THREE.Material) => {
            const c2 = mm.clone() as THREE.MeshStandardMaterial;
            c2.color?.multiply(new THREE.Color(def.tint)); return c2;
          };
          m.material = Array.isArray(m.material) ? m.material.map(tint) : tint(m.material);
        }
      });
      model.rotation.y = this.at.heading + Math.PI;   // glTF models face +z (character.ts)
      this.root.add(model);
      this.anim = new Animator(new THREE.AnimationMixer(model), t);
    }).catch((e) => console.warn('npc', def.id, e));
  }

  get spot() { return this.at; }

  update(dt: number, px: number, pz: number) {
    const d = Math.hypot(this.at.x - px, this.at.z - pz);
    this.root.visible = d < NPC_VIEW;
    if (this.root.visible && d < 160) this.anim?.update(dt, 0, Mode.Ground, 0);   // standing idle
  }
}

/** every NPC in the world (npc.ts): added to the scene once, updated every frame with the player's place */
export class Npcs {
  readonly group = new THREE.Group();
  private readonly list: Npc[];

  constructor(ferry: Ferry, groundAt: (x: number, z: number) => number) {
    this.list = NPCS.map((def) => new Npc(def, ferry, groundAt));
    for (const n of this.list) this.group.add(n.root);
  }

  /** where each NPC stands (for their colliders in main.ts) */
  spots() { return this.list.map((n) => n.spot); }

  update(dt: number, px: number, pz: number) {
    for (const n of this.list) n.update(dt, px, pz);
  }
}

import { EMOTES } from './anims';
import { BAR_OUTING_EVERY_S, MuseBrain, NPC_BARS, NPC_PERSONAS, barAt, barPairForTurn, barTableCount, barTurnSeed, barVenueForTurn, npcSkidK, type MuseCommand, type NpcImpact, type NpcPeer, type NpcPersona, type NpcTrafficWorld, type NpcVehicle } from './musenpc';
import { CarFx } from './car/effects';
import { carClass, makeModel, STILL, type VehicleModel } from './car/model';
import { seatRoot } from './car/steal';
import type { CarSpec } from './car/physics';
import { Gozzo } from './boat';
import { heliBodyQuat, heliSeatRoot, loadTourHelicopter } from './helicopter';
import { MUZZLE, pistol, Smg, SMG_MUZZLE } from './weapon';
import { NavGraph, type NavData } from './nav';
import { loadJSON } from './world';
import { carShot, type CarShot } from './car/glass';
import { crashDamage, shotDamage, zoneAt } from './car/damage';

/** the foot road graph, loaded once for every companion's pathfinding (nav.ts) */
let navGraph: NavGraph | null = null, navLoading = false;
function routeFoot(x: number, z: number, tx: number, tz: number) {
  if (!navGraph) {
    if (!navLoading) { navLoading = true; loadJSON<NavData>('nav.json').then((d) => { navGraph = new NavGraph(d); }).catch(() => { navLoading = false; }); }
    return undefined;
  }
  const r = navGraph.route(x, z, tx, tz, 'foot');
  return r ? r.points : null;
}
/** scooter/car rides: only car roads (one-ways included), never pavement or water */
/** for the NPC monitor: fast-forwarding before the foot graph arrives would
 * record minutes of companions waiting for it, not their behaviour */
export function npcNavReady(): boolean { return navGraph !== null; }
function routeCar(x: number, z: number, tx: number, tz: number) {
  if (!navGraph) { routeFoot(x, z, tx, tz); return undefined; }
  const r = navGraph.route(x, z, tx, tz, 'car');
  return r ? r.points : null;
}

/** the driver's hip point of the NPC's own rides (assets/cars/cars.json: utilitaria, scooter),
 * used until the model (and its spec) has loaded */
export const NPC_SEAT: Record<'car' | 'scooter', [number, number, number]> = {
  car: [-0.3753, 0.57, -0.05], scooter: [0, 0.92, 0.2],
};
/**
 * Where the NPC driver's body root sits in the vehicle's frame: the same seatRoot the
 * players use (car/steal.ts), so her hips land on the seat's hip point inside the cabin /
 * on the saddle. (Before, the hip point itself was used as the root, which put the whole
 * body a hips-height too high: sitting on the car's roof, floating over the scooter.)
 */
export function npcSeatRoot(vehicle: 'car' | 'scooter', spec: CarSpec | undefined,
  hips: [number, number, number]): [number, number, number] {
  return seatRoot(spec ?? ({ seat: NPC_SEAT[vehicle] } as CarSpec), hips);
}

/**
 * Where her ride's model stands under her root, and which way it faces. Her root is not
 * rotated (only her body model is, by her heading), so the vehicle's yaw is its world
 * heading itself — every vehicle model faces its nose along (-sin yaw, -cos yaw) at
 * rotation.y = yaw (car/model.ts, boat.ts, helicopter.ts). Passing the heading relative
 * to her body instead left the model facing north the whole ride (seated, body and
 * vehicle headings coincide, so the relative yaw was 0) while she faced the way she
 * travelled: the scooter's front pointed backwards under her, and the car, boat and
 * helicopter only looked right while travelling north.
 */
export function npcRidePose(b: { x: number; z: number; vehicleX: number; vehicleZ: number; vehicleHeading: number }):
  { dx: number; dz: number; yaw: number } {
  return { dx: b.vehicleX - b.x, dz: b.vehicleZ - b.z, yaw: b.vehicleHeading };
}

/** how far the wheels roll in dt at this speed, as a player's do (players.ts spinF):
 * the rolling angle is the distance over the tyre radius, forwards positive */
export function npcWheelSpin(speed: number, dt: number, wheelRadius: number): number {
  return speed * dt / Math.max(0.2, wheelRadius);
}

/**
 * Muse, the free mixed NPC (musenpc.ts): a scripted body that strolls the lungomare while
 * somebody is online and obeys Italian chat commands at once; messages it cannot parse go
 * to the server inbox, where Andrea's own Muse reads and answers them (no paid API).
 * Every client runs the same brain from the same chat lines, so everybody sees him move.
 */
export class MuseNpc {
  readonly root = new THREE.Group();
  readonly brain: MuseBrain;
  private anim?: Animator;
  private model?: THREE.Object3D;
  private bar: THREE.Sprite;
  private label: THREE.Sprite;
  private barDrawn = -1;
  /** her ride (musenpc.ts trips): a real scooter/car model or a gozzo, loaded on first use */
  private rides = new Map<NpcVehicle, { root: THREE.Object3D; model?: VehicleModel; boat?: Gozzo; rotor?: THREE.Group }>();
  private spin = 0;
  /** skid marks / tyre smoke, the player's own system (car/effects.ts); its group lives
   * in the scene (world marks), not under her moving root */
  private fx = new CarFx();
  /** her hips in the model standing (characters.ts), for seating her in/on a vehicle */
  private hips: [number, number, number] = [0, 0.95, 0];
  private gun = pistol();
  /** her hammer (#339): out only while she is mending a broken car */
  private hammer = (() => {
    const g = new THREE.Group(); g.name = 'hammer';
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.34, 8),
      new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.8 }));
    handle.position.y = 0.1;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.045, 0.045),
      new THREE.MeshStandardMaterial({ color: 0x565d63, roughness: 0.35, metalness: 0.85 }));
    head.position.y = 0.28;
    g.add(handle, head);
    return g;
  })();
  /** the real fleet car she is driving home (#339, set by main.ts): drawn by the
   * fleet, not by her generic ride; her seat and hands follow its spec */
  recoveryModel?: VehicleModel;
  /** her mitra (aggro.ts): the submachine gun, out only while retaliating on a shooter */
  private smg = new Smg();
  private wasMitra = false;
  private recoilT = 0;
  constructor(private groundAt: (x: number, z: number) => number, readonly persona: NpcPersona = NPC_PERSONAS[0],
    private collide?: (x: number, z: number, px: number, pz: number) => [number, number],
    /** the Carabinieri patrol (#349): no name/health over his head, liveried car */
    private patrolLook = false) {
    this.brain = new MuseBrain(persona.route, persona.start, Math.max(0, NPC_PERSONAS.indexOf(persona)));
    this.root.name = `npc:${persona.id}`;
    for (const o of [...this.root.children]) if (o.name === 'npc-label') this.root.remove(o);
    this.label = nameSprite(persona.name);
    this.label.name = 'npc-label';
    this.label.position.y = 2.05;
    this.root.add(this.label);
    this.bar = healthBarSprite();
    this.root.add(this.bar);
    const c = characterById(persona.character);
    loadTemplate(characterUrl(c.lite)).then((t) => {
      if (this.model) return;   // one body, one label, however often this resolves
      this.hips = t.hips;
      this.model = cloneSkinned(t.scene);
      if (persona.tint !== 0xffffff) this.model.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const tint = (m: THREE.Material) => { const c2 = m.clone() as THREE.MeshStandardMaterial; c2.color?.multiply(new THREE.Color(persona.tint)); return c2; };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(tint) : tint(mesh.material);
      });
      if (persona.id === 'carabiniere') dressOfficer(this.model);   // uniform on her bones (uniform.ts)
      this.root.add(this.model);
      this.anim = new Animator(new THREE.AnimationMixer(this.model), t);
      // her pistol, in the right hand like the other players' (players.ts): out only while hunting
      const hand = this.model.getObjectByName('RightHand');
      if (hand && t.grip) {
        this.gun.matrixAutoUpdate = false; this.gun.matrix.copy(t.grip); hand.add(this.gun);
        this.smg.group.matrixAutoUpdate = false; this.smg.group.matrix.copy(t.grip); hand.add(this.smg.group);
        this.hammer.matrixAutoUpdate = false; this.hammer.matrix.copy(t.grip); hand.add(this.hammer);
      }
      this.gun.visible = false;
      this.smg.group.visible = false;
      this.hammer.visible = false;
    }).catch((e) => console.warn('npc', persona.id, e));
    this.place();
  }
  private bubble?: { sprite: THREE.Sprite; until: number };
  /** she wrote/said something: a speech bubble over her head, facing whoever looks
   * (a sprite, like the name and the players' bubbles in players.ts) */
  say(text: string) {
    if (!text.trim()) return;
    if (this.bubble) { this.root.remove(this.bubble.sprite); this.bubble.sprite.material.map?.dispose(); this.bubble.sprite.material.dispose(); }
    const sprite = bubbleSprite(text);
    sprite.position.y = 2.05 + 0.30 + fitBubble(sprite, 4) / 2;   // refit every frame in update()
    this.root.add(sprite);
    this.bubble = { sprite, until: performance.now() + bubbleSeconds(text) * 1000 };
  }
  get spot() {
    const y = this.brain.seated && this.brain.vehicle === 'boat' ? 1.02
      : this.groundAt(this.brain.x, this.brain.z) + this.brain.alt + this.brain.hop;
    return { x: this.brain.x, y, z: this.brain.z, heading: this.brain.heading };
  }
  command(cmd: MuseCommand, me: { x: number; z: number }) { this.brain.command(cmd, me); this.place(); }
  /** where a shot can hit her: seated in her car at the driver's seat, else where she stands */
  targetPos(): { x: number; y: number; z: number } {
    const b = this.brain, s = this.spot;
    if (b.seated && (b.vehicle === 'car' || b.vehicle === 'scooter')) {
      const seat = this.rides.get(b.vehicle)?.model?.spec.seat ?? NPC_SEAT[b.vehicle];
      const fx = -Math.sin(b.vehicleHeading), fz = -Math.cos(b.vehicleHeading);
      const rx = Math.cos(b.vehicleHeading), rz = -Math.sin(b.vehicleHeading);
      // feet-equivalent (combat.ts): the seated head lands at about the eye height
      return { x: b.vehicleX + rx * seat[0] - fx * seat[2], y: this.groundAt(b.vehicleX, b.vehicleZ) + (b.vehicle === 'car' ? -0.45 : -0.1), z: b.vehicleZ + rz * seat[0] - fz * seat[2] };
    }
    return { x: s.x, y: b.seated ? s.y - 0.45 : s.y, z: s.z };
  }
  /** her car exploded (main.ts: the blast, and she was in it or near it) */
  onExplode?: (at: { x: number; y: number; z: number }, inside: boolean) => void;
  /** she crashed into something (#324): main.ts bends the other car too, as a
   * player's crash does (fleet.hurtNear); her own car is bent here */
  onImpact?: (impact: NpcImpact) => void;
  /** a shot at her car while she drives it: glass breaks, the body bends and loses health */
  shootCar(o: readonly number[], d: readonly number[], maxT: number): (CarShot & { breakIt(remote?: boolean, weapon?: string): void }) | null {
    const b = this.brain, m = this.rides.get('car')?.model;
    if (!b.vehicle || b.vehicle !== 'car' || !m || b.recoveryCar) return null;
    const hit = carShot(m.spec, { x: b.vehicleX, y: this.groundAt(b.vehicleX, b.vehicleZ), z: b.vehicleZ, yaw: b.vehicleHeading }, o, d, maxT, m.glassMask);
    if (!hit) return null;
    const pane = hit.pane, local = hit.local;
    return { ...hit, breakIt: (_remote = false, weapon = 'pistol') => {
      if (pane) m.breakGlass(pane, local);
      else m.hurt(zoneAt(local, m.spec), shotDamage(zoneAt(local, m.spec), weapon));
    } };
  }
  /** she fires: recoil, and where the muzzle is (the flash/tracer start there, main.ts);
   * with the mitra out, its muzzle, and the arms kick as the Animator's do */
  muzzle(): THREE.Vector3 {
    this.recoilT = this.brain.mitra ? 0.1 : 0.18;
    this.anim?.fire();
    this.root.updateMatrixWorld(true);
    return this.brain.mitra
      ? SMG_MUZZLE.clone().applyMatrix4(this.smg.group.matrixWorld)
      : MUZZLE.clone().applyMatrix4(this.gun.matrixWorld);
  }
  get armed() { return this.brain.mode === 'hunt' && !this.brain.dead; }
  /** back to a whole car (patrol restore after destruction, #349) */
  resetRideDamage() { this.rides.get('car')?.model?.setDamage(undefined); }
  private lightBar?: { red: THREE.MeshStandardMaterial; blue: THREE.MeshStandardMaterial };
  /** Carabinieri livery on the utilitaria: dark blue body (persona colour), white
   * side stripe with CARABINIERI lettering, red/blue light bar on the roof.
   * Drawn geometry only, no image assets. Car frame: nose -z, sides ±x. */
  private dressPatrolCar(root: THREE.Object3D, spec: CarSpec) {
    const g = new THREE.Group(); g.name = 'carabinieri-livery';
    const white = new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.5 });
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#f2f4f6'; ctx.fillRect(0, 0, 512, 64);
    ctx.fillStyle = '#10243e'; ctx.font = 'bold 40px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('CARABINIERI', 256, 34);
    const tex = new THREE.CanvasTexture(canvas);
    const lettered = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 });
    for (const side of [-1, 1]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.34, spec.L * 0.82), lettered);
      stripe.position.set(side * (spec.W / 2 + 0.012), 0.78, 0.1);
      if (side < 0) stripe.rotation.y = Math.PI;
      g.add(stripe);
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, spec.L * 0.9), white);
      band.position.set(side * (spec.W / 2 + 0.012), 0.52, 0.05);
      g.add(band);
    }
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.07, 0.34),
      new THREE.MeshStandardMaterial({ color: 0x14181d, roughness: 0.6 }));
    barBase.position.set(0, spec.H + 0.05, -0.1); g.add(barBase);
    const mk = (color: number, x: number) => {
      const m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.4, roughness: 0.3 });
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.13, 0.3), m);
      lamp.position.set(x, spec.H + 0.15, -0.1); g.add(lamp); return m;
    };
    this.lightBar = { blue: mk(0x1c4fd8, -0.27), red: mk(0xd81c1c, 0.27) };
    root.add(g);
  }
  private ride(kind: NpcVehicle) {
    let r = this.rides.get(kind);
    if (r) return r;
    r = { root: new THREE.Group() };
    this.rides.set(kind, r);
    this.root.add(r.root);
    if (kind === 'helicopter') {
      loadTourHelicopter().then((tour) => { r!.rotor = tour.rotor; r!.root.add(tour.group); })
        .catch((e) => console.warn('npc helicopter', e));
    } else if (kind === 'boat') {
      r.boat = new Gozzo({ x: 0, z: 0, yaw: 0 }, 1.45, `npc-boat:${this.persona.id}`);
      r.root.add(r.boat.group);
    } else {
      carClass(kind === 'scooter' ? 'scooter' : 'utilitaria')
        .then((cls) => { r!.model = makeModel(cls, this.persona.colour, { value: 0 }); r!.root.add(r!.model.root);
          if (this.patrolLook && kind === 'car') this.dressPatrolCar(r!.model.root, r!.model.spec); })
        .catch((e) => console.warn('npc ride', kind, e));
    }
    return r;
  }
  private place(dt = 0) {
    const s = this.spot, b = this.brain;
    // mission 2 passenger: the root is the seat's hip point in the world (mission2.ts)
    if (b.rideSeat) this.root.position.set(b.rideSeat.x, b.rideSeat.y, b.rideSeat.z);
    else this.root.position.set(s.x, s.y + (b.knock.active ? b.knock.h : 0), s.z);
    if (this.model) {
      // in the player's helicopter the root is already her seat's hip point (main.ts): the body
      // hangs from it by her hips and banks/pitches with the helicopter, not just its heading
      if (b.rideSeat) {
        // glued to the player's vehicle seat: full attitude, so she leans into scooter
        // turns with it (Andrea's photo: she stayed upright beside the leaning scooter)
        const att = new THREE.Euler(b.rideSeat.pitch, b.rideSeat.heading, b.rideSeat.roll, 'YXZ');
        this.model.quaternion.setFromEuler(att)
          .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
        this.model.position.copy(new THREE.Vector3(this.hips[0], -this.hips[1], this.hips[2]).applyEuler(att));
      } else if (b.heliSeat && b.mode === 'passenger') {
        // root is her seat's hip point: the body root hangs from it along the helicopter's own
        // down (not the world's), turned with its full attitude (helicopter.ts heliBodyQuat)
        const att = { yaw: b.heading, pitch: b.heliSeat.pitch, roll: b.heliSeat.roll };
        this.model.quaternion.copy(heliBodyQuat(att));
        this.model.position.copy(new THREE.Vector3(this.hips[0], -this.hips[1], this.hips[2])
          .applyEuler(new THREE.Euler(att.pitch, att.yaw, att.roll, 'YXZ')));
      } else {
      this.model.rotation.set(0, b.heading + Math.PI, b.knock.active && !b.dead ? b.knock.roll : 0, 'YXZ');
      // seated: on the scooter saddle / car seat / at the gozzo helm, not standing through it;
      // in her own helicopter the root is the vehicle's centre, so the seat root point of
      // helicopter.ts (hips on the seat, not a hips-height above it)
      const seat: [number, number, number] = !b.seated ? [0, 0, 0]
        : b.vehicle === 'boat' ? [0.75, 0.35, 0.55]
        : b.vehicle === 'helicopter' ? heliSeatRoot(0, this.hips)
        : npcSeatRoot(b.vehicle as 'car' | 'scooter', (b.recoveryCar ? this.recoveryModel?.spec : undefined) ?? this.rides.get(b.vehicle!)?.model?.spec, this.hips);
      const fx = -Math.sin(b.heading), fz = -Math.cos(b.heading), rx = Math.cos(b.heading), rz = -Math.sin(b.heading);
      this.model.position.set(rx * seat[0] - fx * seat[2], seat[1], rz * seat[0] - fz * seat[2]);
      }
    }
    for (const [kind, r] of this.rides) r.root.visible = b.vehicle === kind;
    // driving a recovered car home (#339): the fleet draws the real car, so her
    // generic utilitaria must not appear inside it
    if (b.recoveryCar && b.vehicle === 'car') { const r = this.rides.get('car'); if (r) r.root.visible = false; }
    if (b.vehicle && !(b.recoveryCar && b.vehicle === 'car')) {
      const r = this.ride(b.vehicle);
      r.root.visible = true;
      const { dx, dz, yaw } = npcRidePose(b);
      if (b.vehicle === 'helicopter') {
        r.root.position.set(dx, this.groundAt(b.vehicleX, b.vehicleZ) + b.vehicleAlt - s.y, dz);
        r.root.rotation.y = yaw;
        if (r.rotor) r.rotor.rotation.y -= 0.9 * Math.max(0.15, b.rotor);
      } else if (r.boat) {
        r.boat.group.position.set(dx, -s.y, dz);
        r.boat.group.rotation.y = yaw;
        if (r.boat.wake) (r.boat.wake.material as THREE.MeshBasicMaterial).opacity = Math.min(0.5, b.speed * 0.12);
        if (r.boat.wheel) r.boat.wheel.rotation.z += b.speed * 0.01;
      } else if (r.model) {
        // wheels rolling at the road speed and steering with her input, brake lights
        // under braking: exactly as a player's car is drawn (car/drive.ts)
        this.spin += npcWheelSpin(b.speed, dt, r.model.spec.wheel_radius);
        r.model.place(dx, this.groundAt(b.vehicleX, b.vehicleZ) - s.y, dz, yaw);
        const steer = b.seated ? b.vehicleSteer : 0;
        r.model.look({ ...STILL, brake: b.seated && b.vehicleBrake > 0.08, spinF: this.spin, spinR: this.spin, steer, wheel: steer * 2.4, stand: b.seated ? 0 : 1, lean: b.seated ? 0 : 1 });
        this.skidMarks(r.model.spec);
      }
    }
  }
  /** hard braking leaves rubber on the road, as a player's does (car/drive.ts effects):
   * a mark under each tyre while she slams the brakes, none for gentle slowing */
  private skidMarks(spec: CarSpec) {
    const b = this.brain;
    if (this.root.parent && this.fx.group.parent !== this.root.parent) this.root.parent.add(this.fx.group);
    const k = b.seated ? npcSkidK(b.vehicleDecel, b.speed) : 0;
    if (k <= 0) { for (let i = 0; i < 4; i++) this.fx.lift(i); return; }
    const yaw = b.vehicleHeading;
    const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));   // the vehicle's right
    const frontZ = -(spec.L / 2 - spec.front_overhang), rearZ = frontZ + spec.wheelbase;
    const wheels: [number, number][] = spec.bike
      ? [[0, frontZ], [0, rearZ]]
      : [[-spec.track / 2, frontZ], [spec.track / 2, frontZ], [-spec.track / 2, rearZ], [spec.track / 2, rearZ]];
    wheels.forEach(([lx, lz], i) => {
      const x = b.vehicleX + Math.cos(yaw) * lx + Math.sin(yaw) * lz;
      const z = b.vehicleZ - Math.sin(yaw) * lx + Math.cos(yaw) * lz;
      // a hand above the terrain height: hero paving/decks sit a little over it, and a
      // mark under the slab would never be seen (the player's marks use the deck top)
      const y = this.groundAt(x, z) + 0.1;
      this.fx.mark(i, new THREE.Vector3(x, y, z), side, k);
      if (i >= wheels.length - 2 && Math.random() < 0.5)   // a wisp off the rear tyres
        this.fx.puff(new THREE.Vector3(x, y + 0.2, z), new THREE.Vector3(0, 0.4, 0), 0.55, 2.4, 0xdedede, 0.22 * k);
    });
  }
  update(dt: number, px: number, pz: number, active: boolean, prey: { x: number; z: number } | null = null, peers: readonly NpcPeer[] = [], traffic?: NpcTrafficWorld, simulate = true) {
    this.root.visible = active;
    if (!active) return;
    // beyond NPC_VIEW she is a few pixels: her skinned body (some 30,000 triangles) is not drawn; she still lives
    // and moves (below), and shows again on the way back
    this.root.visible = Math.hypot(this.brain.x - px, this.brain.z - pz) < NPC_VIEW;
    // shared NPCs (#338): only the room's host steps the brain; everybody else
    // renders the host's state (npcnet.ts NpcReplica) and never simulates
    if (simulate) this.brain.step(Math.min(dt, 0.1), { x: px, z: pz }, prey, this.collide, routeFoot, routeCar, peers, traffic);
    // crashes (#324): a hard hit bends her car where it struck, smoke and fire
    // included (damage.ts), exactly as a player's crash; parking taps do nothing
    for (const impact of this.brain.impacts.splice(0)) {
      const ride = !this.brain.recoveryCar && (this.brain.vehicle === 'car' || this.brain.vehicle === 'scooter')
        ? this.rides.get(this.brain.vehicle)?.model : undefined;
      ride?.hurt(impact.zone, crashDamage(impact.speed));
      this.onImpact?.(impact);
    }
    // mounted beside/behind the player her name and health bar loom over the chase camera
    // and cover the objective pill: she is right there, they say nothing (bubble stays)
    const mounted = !!this.brain.rideSeat;
    this.label.visible = !mounted && !this.patrolLook; this.bar.visible = !mounted && !this.patrolLook;
    const lk = bubbleScale(Math.hypot(this.brain.x - px, this.brain.z - pz));
    this.label.scale.set(1.05 * lk, 0.26 * lk, 1);
    this.bar.scale.set(0.55 * lk, 0.055 * lk, 1);
    if (this.bubble) {
      const left = this.bubble.until - performance.now();
      if (left <= 0) { this.root.remove(this.bubble.sprite); this.bubble.sprite.material.map?.dispose(); this.bubble.sprite.material.dispose(); this.bubble = undefined; }
      else { const bd = Math.hypot(this.brain.x - px, this.brain.z - pz);
        this.bubble.sprite.visible = bd < 60;
        this.bubble.sprite.position.y = 2.05 + 0.30 + fitBubble(this.bubble.sprite, bd) / 2;
        this.bubble.sprite.material.opacity = Math.min(1, left / 600); }
    }
    const carModel = this.rides.get('car')?.model;
    if (simulate && carModel && carModel.tickDamage(dt) === 'explode')
      this.onExplode?.({ x: this.brain.vehicleX, y: this.groundAt(this.brain.vehicleX, this.brain.vehicleZ), z: this.brain.vehicleZ },
        this.brain.seated && this.brain.vehicle === 'car');
    this.place(Math.min(dt, 0.1));
    this.fx.update(dt);
    if (this.lightBar) {   // patrol light bar: blue/red alternating, brighter in a chase
      const t = performance.now() / 1000, chase = this.brain.mode === 'hunt' || this.brain.mode === 'goto';
      const ph = Math.sin(t * (chase ? 14 : 5)) > 0;
      this.lightBar.blue.emissiveIntensity = ph ? 2.2 : 0.25;
      this.lightBar.red.emissiveIntensity = ph ? 0.25 : 2.2;
    }
    if (Math.round(this.barDrawn) !== Math.round(this.brain.hp)) { drawHealthBar(this.bar, this.brain.hp); this.barDrawn = this.brain.hp; }
    const d = Math.hypot(this.brain.x - px, this.brain.z - pz);
    if (d < 220 && this.anim) {
      this.anim.setEmote(this.brain.sitting ? EMOTES.sit : this.brain.emote ? EMOTES[this.brain.emote === 'sit' ? 'sitGround' : this.brain.emote] : null, this.brain.sitting ? 10000 + this.brain.barSeq * 2 + (this.brain.barPhase === 'sit' ? 1 : 0) : this.brain.emoteSeq);
      this.recoilT = Math.max(0, this.recoilT - dt);
      const mitra = this.armed && this.brain.mitra;
      if (mitra && !this.wasMitra) this.smg.equip();   // drawn: the stock slides out
      this.wasMitra = mitra;
      this.gun.visible = this.armed && !mitra;
      this.smg.group.visible = mitra;
      this.hammer.visible = this.brain.emote === 'hammer' && !this.brain.dead;
      this.smg.update(dt);
      Object.assign(this.anim.combat, { gun: this.armed, aim: this.armed ? 1 : 0, pitch: this.recoilT > 0 ? (mitra ? 0.06 : 0.12) : 0, dead: this.brain.dead });
      this.anim.knock = this.brain.dead ? 0 : this.brain.knock.pose;
      this.anim.car = this.brain.rideSeat ? { clip: this.brain.rideSeat.clip, t: this.brain.speed > 0.5 ? 1 : 0.15 } : this.brain.scooterPassenger ? { clip: 'scooter_passenger', t: 0 } : (this.brain.mode === 'passenger' && (this.brain.heliSeat || this.brain.speed < 0.5)) ? { clip: 'car_sit', t: 0.15 } : this.brain.seated && this.brain.vehicle !== 'boat'
        ? { clip: this.brain.vehicle === 'scooter' ? 'scooter_ride' : 'car_sit', t: this.brain.speed > 0.5 ? 1 : 0.15 } : null;
      // hands on the steering wheel / handlebar grips, as the players' (players.ts)
      const rideModel = this.brain.seated && this.brain.vehicle !== 'boat' && this.brain.vehicle !== 'helicopter'
        ? (this.brain.recoveryCar ? this.recoveryModel : this.rides.get(this.brain.vehicle!)?.model) : undefined;
      if (rideModel) {
        this.root.updateMatrixWorld(true);   // the ride hangs under her root: hands need world places
        rideModel.root.updateWorldMatrix(true, false);
        const wheel = this.brain.vehicleSteer * 2.4;
        this.anim.hands = { left: rideModel.hold('wheel', 'l', wheel), right: rideModel.hold('wheel', 'r', wheel), wl: 1, wr: 1 };
        this.anim.grip = { l: 1, r: 1 };
      } else if (mitra) {
        // two hands on the mitra: the right on the grip (the aim pose), the left under
        // the fore-end, palm up to it, thumb along the barrel (the reach in anims.ts)
        this.root.updateMatrixWorld(true);
        const m = this.smg.group.matrixWorld;
        const at = new THREE.Vector3(0, -0.015, 0.235).applyMatrix4(m);
        const palm = new THREE.Vector3(0, 1, 0).transformDirection(m);
        const thumb = new THREE.Vector3(0, 0, 1).transformDirection(m);
        this.anim.hands = { left: { wrist: at, bar: { at, palm, thumb, radius: 0.028 }, pole: new THREE.Vector3(0, -1, 0) }, wl: 1, wr: 0 };
        this.anim.grip = { l: 1, r: 0 };
      } else { this.anim.hands = null; this.anim.grip = { l: 0, r: 0 }; }
      this.anim.update(dt, this.brain.seated || this.brain.sitting || this.brain.rideSeat ? 0 : this.brain.speed, this.brain.alt > 0.5 || this.brain.hop > 0.05 ? Mode.Air : Mode.Ground, this.brain.fly ? 1 : 0);
    }
  }
}

/** bar outings in pairs: now and then two companions who are just strolling go and
 * sit at one venue's fixed table (NPC_BARS), then stroll again. One outing at a
 * time, venues and pairs in turn, so the fixed chairs are never double-booked.
 * The turn is seeded from the wall clock and persisted (musenpc.ts
 * barTurnSeed): a fresh session no longer always starts at Cipollina with the
 * same pair, as the online tracks showed it doing. */
const BAR_TURN_KEY = 'sanpietro-bar-turn';
function initialBarTurn(): number {
  const seed = barTurnSeed(Date.now());
  try {
    const saved = JSON.parse(localStorage.getItem(BAR_TURN_KEY) ?? 'null') as { turn?: number; at?: number } | null;
    // a recent saved turn wins over the clock seed, so a reload minutes later
    // continues the rota instead of repeating the outing just seen
    if (saved && typeof saved.turn === 'number' && typeof saved.at === 'number'
      && Date.now() - saved.at < 6 * 3600_000) return Math.max(seed, saved.turn);
  } catch { /* private mode: the clock seed alone still varies the rota */ }
  return seed;
}
let barTimer = 75, barTurn = initialBarTurn();
export function updateBarOutings(companions: MuseNpc[], dt: number, active: boolean) {
  if (!active) return;
  if (companions.some((c) => c.brain.mode === 'bar')) return;
  barTimer -= dt;
  if (barTimer > 0) return;
  barTimer = BAR_OUTING_EVERY_S;
  const free = companions.filter((c) => !c.brain.dead && c.brain.mode === 'wander' && !c.brain.vehicle);
  const pair = barPairForTurn(barTurn, free.map((c) => c.persona.id));
  if (!pair) return;
  // a venue whose fixed chairs were removed/moved in the editor is skipped (#310);
  // a multi-table venue (La Fontana) is only skipped when every table is gone/occupied
  let venue = barVenueForTurn(barTurn);
  for (let k = 0; k < NPC_BARS.length && free[0].brain.seatAvailable
    && ![...Array(barTableCount(venue)).keys()].some((i) => free[0].brain.seatAvailable!(barAt(venue, i))); k++)
    venue = barVenueForTurn(barTurn + k + 1);
  const turn = barTurn++;
  try { localStorage.setItem(BAR_TURN_KEY, JSON.stringify({ turn: barTurn, at: Date.now() })); } catch { /* private mode */ }
  // rotate through the venue's tables too, so La Fontana outings use every umbrella
  startBarPair(free.find((c) => c.persona.id === pair[0])!, free.find((c) => c.persona.id === pair[1])!, venue,
    Math.floor(turn / NPC_BARS.length));
}
/** send these two to sit opposite each other at the venue's fixed table. Who takes
 * which chair follows where they are: whoever is already on chair 1's side of the
 * table takes chair 1, so neither has to fight round the table and its planters
 * to reach the far seat. */
export function startBarPair(a: MuseNpc, b: MuseNpc, venue = NPC_BARS[0], tableIndex = 0): boolean {
  // the first table from tableIndex whose chairs are still there and free (#310/#356):
  // a removed or occupied table never seats the pair in the void or on a player
  let chosen = -1;
  for (let k = 0; k < barTableCount(venue); k++) {
    const i = tableIndex + k;
    if (!a.brain.seatAvailable || a.brain.seatAvailable(barAt(venue, i))) { chosen = i; break; }
  }
  if (chosen < 0) return false;
  const at = barAt(venue, chosen);
  const ax = at.chairs[1][0] - at.chairs[0][0], az = at.chairs[1][1] - at.chairs[0][1];
  const side = (c: MuseNpc) => (c.brain.x - at.table[0]) * ax + (c.brain.z - at.table[1]) * az;
  const aSeat = side(a) > side(b) ? 1 : 0;
  return a.brain.startBar(venue, aSeat, b.persona.id, 55, chosen)
    && b.brain.startBar(venue, 1 - aSeat, a.persona.id, 55, chosen);
}
