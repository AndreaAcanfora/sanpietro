import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { armAngle, buildClip, restOf, type Pose } from '../anims';
import { characterById, characterUrl, loadTemplate, type CharacterTemplate } from '../characters';
import { nameSprite } from '../players';
import { Horde, Z } from './sim';

/**
 * The allies the horde's points buy (mode.ts shop): a policeman who shoots, the adepts of Faris who punch and the
 * adepts of Danilo who kick (big lads from the gym), and, at last, the heroes themselves. Faris is the adepts' bigger,
 * stronger version, huge above the waist, and his punches knock over two or three at once; Danilo the same with
 * legs to match, and his kicks. Heroes do not die: when their health is gone a banner says they went home ("Faris è
 * tornato a Cagliari", "Danilo è tornato in palestra"), and with the points they can be called back.
 *
 * A few at most (ALLIES), each a skinned character of its own: they cost what a player costs, not what a horde does.
 * Their bodies are the game's characters with bones scaled for the muscles (the chest and arms, or the thighs and
 * calves), the punch, the kick and the aim made on the shared rig (anims.ts poses).
 */
export { ALLIES, ALLY, ALLY_ORDER, type AllyKind, type AllySpec } from './roster';
import { ALLY, type AllyKind, type AllySpec } from './roster';

/**
 * The bones scaled for the muscles: the chest (the neck and shoulders put back to size, so the head and the arms'
 * length stay as they are), the arms thicker, the thighs and calves for the legs. Given back as a list to set after every animation step: the
 * characters' own clips carry scale tracks that would put the bones back to size.
 */
function muscles(root: THREE.Object3D, chest: number, legs: number): [THREE.Object3D, THREE.Vector3][] {
  const out: [THREE.Object3D, THREE.Vector3][] = [];
  const bone = (n: string, x: number, y: number, z: number) => { const o = root.getObjectByName(n); if (o && (x !== 1 || y !== 1 || z !== 1)) out.push([o, new THREE.Vector3(x, y, z)]); };
  // Spine is the top of the chest (Hips > Spine02 > Spine01 > Spine > neck, shoulders): wide and deep, a little
  // taller; the waist below it a little wider; the shoulders and neck put back to size, the arms thickened
  const cy = 1 + (chest - 1) * 0.3, cz = 1 + (chest - 1) * 0.8;
  bone('Spine01', 1 + (chest - 1) * 0.45, 1, 1 + (chest - 1) * 0.35);
  bone('Spine', chest, cy, cz);
  bone('neck', 1 / chest, 1 / cy, 1 / cz);
  for (const s of ['Left', 'Right']) {
    bone(`${s}Shoulder`, 1 / chest, 1 / cy, 1 / cz);
    bone(`${s}Arm`, 1 + (chest - 1) * 1.1, 1, 1 + (chest - 1) * 1.1);
    // thicker, not longer: longer bones would sink the feet into the ground
    bone(`${s}UpLeg`, legs, 1, legs);
    bone(`${s}Leg`, 1 + (legs - 1) * 0.85, 1, 1 + (legs - 1) * 0.85);
  }
  return out;
}

function fightClips(model: THREE.Object3D) {
  const rest = restOf(model), A = armAngle(model);
  const guard = { LeftArm: [['z', -A + 35], ['x', -55]], RightArm: [['z', A - 35], ['x', -55]], LeftForeArm: [['x', -110]], RightForeArm: [['x', -110]] } satisfies Pose;
  const g = (): Pose => structuredClone(guard);
  const punch = buildClip(rest, 'punch', [
    { t: 0, pose: { ...g() } },
    { t: 0.18, pose: { ...g(), Spine02: [['y', -25]], RightArm: [['z', A - 20], ['x', -95]], RightForeArm: [['x', -10]] } },
    { t: 0.34, pose: { ...g(), Spine02: [['y', -10]] } },
    { t: 0.5, pose: { ...g(), Spine02: [['y', 25]], LeftArm: [['z', -A + 20], ['x', -95]], LeftForeArm: [['x', -10]] } },
    { t: 0.7, pose: { ...g() } },
  ], 0.7);
  const kick = buildClip(rest, 'kick', [
    { t: 0, pose: { ...g() } },
    { t: 0.22, pose: { ...g(), RightUpLeg: [['x', -55]], RightLeg: [['x', 90]] } },
    { t: 0.38, pose: { ...g(), Spine02: [['x', -12]], RightUpLeg: [['x', -95]], RightLeg: [['x', 5]] }, hips: [0, -0.04, -0.08] },
    { t: 0.6, pose: { ...g(), RightUpLeg: [['x', -40]], RightLeg: [['x', 70]] } },
    { t: 0.85, pose: { ...g() } },
  ], 0.85);
  const aim = buildClip(rest, 'aim', [{ t: 0, pose: { RightArm: [['z', A - 15], ['x', -88]], LeftArm: [['z', -A + 35], ['x', -80]], LeftForeArm: [['x', -30]], RightForeArm: [['x', -4]] } }, { t: 1, pose: { RightArm: [['z', A - 15], ['x', -88]], LeftArm: [['z', -A + 35], ['x', -80]], LeftForeArm: [['x', -30]], RightForeArm: [['x', -4]] } }], 1);
  return { punch, kick, aim };
}

export interface Ally {
  kind: AllyKind; spec: AllySpec; hp: number; x: number; z: number; yaw: number; alive: boolean;
  root: THREE.Group; mixer: THREE.AnimationMixer; acts: Record<string, THREE.AnimationAction>; now: string;
  cool: number; bar: THREE.Sprite;
  muscle: [THREE.Object3D, THREE.Vector3][];
}

export interface AllyWorld {
  horde: Horde;
  heightAt(x: number, z: number): number;
  blocked(x: number, z: number): boolean;
  player: { x: number; z: number };
  /** a blow or a shot fell zombie i: points for the player */
  felled(i: number): void;
  shot?(from: THREE.Vector3, to: THREE.Vector3): void;
  /** a punch or a kick landed there (the sound) */
  blow?(x: number, z: number, heavy: boolean): void;
  gone(text: string): void;
}

const templates = new Map<string, Promise<CharacterTemplate>>();
const tpl = (id: string) => { let p = templates.get(id); if (!p) { p = loadTemplate(characterUrl(characterById(id).lite)); templates.set(id, p); } return p; };

export class Allies {
  readonly group = new THREE.Group();
  list: Ally[] = [];
  constructor(private w: AllyWorld) { this.group.name = 'allies'; }

  has(kind: AllyKind): boolean { return this.list.some((a) => a.kind === kind && a.alive); }
  get count(): number { return this.list.filter((a) => a.alive).length; }

  async add(kind: AllyKind, x: number, z: number): Promise<void> {
    const spec = ALLY[kind];
    const t = await tpl(spec.body);
    const model = cloneSkinned(t.scene) as THREE.Group;
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { const mat = (m.material as THREE.MeshStandardMaterial).clone(); mat.color = new THREE.Color(spec.tint).lerp(new THREE.Color(1, 1, 1), 0.35); m.material = mat; }
    });
    model.rotation.y = Math.PI;
    const root = new THREE.Group();
    root.add(model);
    root.scale.setScalar(spec.scale);
    const label = nameSprite(spec.label);
    label.position.y = 2.1 / spec.scale + 0.05;
    root.add(label);
    const bar = nameSprite('❤️ ' + spec.hp);
    bar.position.y = 2.38 / spec.scale + 0.05;
    bar.scale.multiplyScalar(0.7);
    root.add(bar);
    const mixer = new THREE.AnimationMixer(model);
    const f = fightClips(model);
    const acts: Record<string, THREE.AnimationAction> = {};
    for (const [n, c] of Object.entries({ idle: t.clips.idle, walk: t.clips.walk, run: t.clips.run, ...f })) {
      if (!c) continue;
      const a = mixer.clipAction(c); a.play(); a.setEffectiveWeight(n === 'idle' ? 1 : 0); acts[n] = a;
    }
    const ally: Ally = { kind, spec, hp: spec.hp, x, z, yaw: 0, alive: true, root, mixer, acts, now: 'idle', cool: 0, bar, muscle: muscles(model, spec.chest, spec.legs) };
    this.group.add(root);
    this.list.push(ally);
  }

  private play(a: Ally, n: string) {
    if (a.now === n || !a.acts[n]) return;
    a.acts[a.now]?.fadeOut(0.18);
    a.acts[n].reset().setEffectiveWeight(1).fadeIn(0.18).play();
    a.now = n;
  }

  /** hurt an ally (bitten); a hero goes home, the others fall */
  bite(k: number, dmg: number) {
    const a = this.list[k];
    if (!a || !a.alive) return;
    a.hp -= dmg;
    (a.bar.material as THREE.SpriteMaterial).opacity = 1;
    if (a.hp <= 0) { a.alive = false; this.w.gone(a.spec.gone); this.group.remove(a.root); }
  }

  /** where they stand, for the horde (sim.ts HordeWorld.others) */
  others(): { x: number; z: number; alive: boolean }[] { return this.list; }

  update(dt: number) {
    const { horde: h } = this.w;
    for (const a of this.list) {
      if (!a.alive) continue;
      a.cool -= dt;
      // the nearest zombie on its feet, within 30 m
      let best = -1, bd = 30;
      for (let i = 0; i < h.cap; i++) {
        const s = h.state[i];
        if (s < Z.Walk || s > Z.Bite) continue;
        const d = Math.hypot(h.x[i] - a.x, h.z[i] - a.z);
        if (d < bd) { bd = d; best = i; }
      }
      let tx: number, tz: number, want: number, speed = 0;
      if (best >= 0) {
        tx = h.x[best]; tz = h.z[best];
        want = a.spec.move === 'shoot' ? a.spec.reach * 0.8 : a.spec.reach * 0.75;
      } else { tx = this.w.player.x; tz = this.w.player.z; want = 3.5; }
      const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz);
      if (d > 1e-3) a.yaw = Math.atan2(-dx, -dz);
      if (d > want) {
        speed = d > want + 6 ? 4.2 : 2.2;
        const nx = a.x + (dx / d) * speed * dt, nz = a.z + (dz / d) * speed * dt;
        if (!this.w.blocked(nx, nz)) { a.x = nx; a.z = nz; }
        else if (!this.w.blocked(nx, a.z)) a.x = nx;
        else if (!this.w.blocked(a.x, nz)) a.z = nz;
        this.play(a, speed > 3 ? 'run' : 'walk');
      } else if (best >= 0 && d <= a.spec.reach) {
        this.play(a, a.spec.move === 'shoot' ? 'aim' : a.spec.move);
        if (a.cool <= 0) { a.cool = a.spec.gap; this.strike(a, best); }
      } else this.play(a, best >= 0 && a.spec.move === 'shoot' ? 'aim' : 'idle');
      a.root.position.set(a.x, this.w.heightAt(a.x, a.z), a.z);
      a.root.rotation.y = a.yaw;
      a.mixer.update(dt);
      for (const [b, v] of a.muscle) b.scale.copy(v);
      const hp = Math.max(0, Math.round(a.hp));
      if (a.bar.userData.hp !== hp) { a.bar.userData.hp = hp; const s = nameSprite('❤️ ' + hp); (a.bar.material as THREE.SpriteMaterial).map?.dispose(); a.bar.material = s.material; }
    }
  }

  /** a blow (on up to `cleave` zombies in front, within reach) or a shot (the target) */
  private strike(a: Ally, target: number) {
    const h = this.w.horde;
    if (a.spec.move === 'shoot') {
      const y = this.w.heightAt(a.x, a.z) + 1.45;
      this.w.shot?.(new THREE.Vector3(a.x, y, a.z), new THREE.Vector3(h.x[target], h.y[target] + 1.2, h.z[target]));
      if (h.hurt(target, a.spec.dmg)) this.w.felled(target);
      return;
    }
    const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw);
    const hits: [number, number][] = [];
    for (let i = 0; i < h.cap; i++) {
      const s = h.state[i];
      if (s < Z.Walk || s > Z.Bite) continue;
      const dx = h.x[i] - a.x, dz = h.z[i] - a.z, d = Math.hypot(dx, dz);
      if (d > a.spec.reach + 0.3 || (dx * fx + dz * fz) < -0.2) continue;
      hits.push([d, i]);
    }
    hits.sort((p, q) => p[0] - q[0]);
    if (hits.length) this.w.blow?.(a.x, a.z, !!a.spec.unique);
    for (const [, i] of hits.slice(0, a.spec.cleave)) {
      if (h.hurt(i, a.spec.dmg)) this.w.felled(i);
      else h.push(i, fx * 0.5, fz * 0.5);                // knocked back
    }
  }

  clear() { for (const a of this.list) this.group.remove(a.root); this.list = []; }
}
