import * as THREE from 'three';
import type { GameRenderer } from './backend';
import { damageFor, Gun, hitPlayer, MAG, MAX_HP, pickSpawn, PROTECT, RANGE, REGEN_DELAY, REGEN_RATE, RESPAWN_DELAY, SPAWNS, type Part, type Target, type WeaponId } from './combat';
import { Mode, type Player } from './player';
import type { Character } from './character';
import { pistol, Smg, type GunAudio, type ShotFx } from './weapon';
import type { CarShot } from './car/glass';

/** what a shot can run into besides the players: walls, decks (terrain.ray) and the ground */
export interface ShotWorld {
  heightAt(x: number, z: number): number;
  ray?(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number): number;
  /** ray without the cars' walking boxes (terrain.rayShot): cars are shot in car/glass.ts */
  rayShot?(x0: number, z0: number, y0: number, x1: number, z1: number, y1: number): number;
}

/**
 * Where a shot from o along d (unit) stops in the world within maxT metres: a wall or a deck, the ground, or the
 * sea's surface. Returns the distance and what it is.
 */
export function worldHit(w: ShotWorld, o: THREE.Vector3, d: THREE.Vector3, maxT: number): { t: number; what: 'wall' | 'ground' | 'water' | null } {
  let t = maxT, what: 'wall' | 'ground' | 'water' | null = null;
  if (w.rayShot || w.ray) {
    const f = (w.rayShot ? w.rayShot(o.x, o.z, o.y, o.x + d.x * maxT, o.z + d.z * maxT, o.y + d.y * maxT)
      : w.ray!(o.x, o.z, o.y, o.x + d.x * maxT, o.z + d.z * maxT, o.y + d.y * maxT));
    if (f < 1) { t = f * maxT; what = 'wall'; }
  }
  // the ground (and the sea at 0): march in 0.5 m steps, then refine
  const above = (s: number) => o.y + d.y * s - Math.max(w.heightAt(o.x + d.x * s, o.z + d.z * s), 0);
  let prev = 0;
  for (let s = 0.5; s <= t; s += 0.5) {
    if (above(s) < 0) {
      let a = prev, b = s;
      for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (above(m) < 0) b = m; else a = m; }
      const x = o.x + d.x * b, z = o.z + d.z * b;
      return { t: b, what: w.heightAt(x, z) < 0 ? 'water' : 'ground' };
    }
    prev = s;
  }
  return { t, what };
}

/**
 * Which gun buttons a phone shows: aim and fire only with the pistol usable (never in peaceful mode, where
 * there is no pistol at all), reload only when the magazine is not full and a reload is not already running.
 */
export function gunButtons(o: { armed: boolean; peaceful: boolean; ammo: number; reloading: number; mag?: number }):
  { fire: boolean; aim: boolean; reload: boolean } {
  const usable = o.armed && !o.peaceful;
  return { fire: usable, aim: usable, reload: usable && o.ammo < (o.mag ?? MAG) && o.reloading === 0 };
}

export interface GunplayDeps {
  player: Player;
  character: Character;
  camera: THREE.PerspectiveCamera;
  world: ShotWorld;
  fx: ShotFx;
  audio: GunAudio;
  /** the other players (players.ts) */
  others: { targets(): (Target & { id: string })[]; name(id: string): string | undefined };
  /** the companion NPCs (npc.ts): shootable like players, health kept on this client;
   * hit() applies the damage and says whether she died */
  npcs?: { targets(): (Target & { id: string; name: string })[]; hit(id: string, dmg: number, part?: Part): boolean };
  /** cars a shot can meet (parked, other players', NPCs'): glass breaks, the body stops the
   * shot, an occupant behind the glass is hit through it */
  cars?: { shoot(o: readonly number[], d: readonly number[], maxT: number): (CarShot & { breakIt(remote?: boolean, weapon?: string): void }) | null };
  /** a pane just shattered at this point, the shot along dir: shards and the glass sound */
  onGlass?: (at: THREE.Vector3, dir: THREE.Vector3) => void;
  /** our shot, muzzle to where it stopped, and the companion it hit if any: a companion
   * shot at (hit, or missed by a whisker) retaliates with her mitra (aggro.ts, main.ts) */
  onShot?: (o: [number, number, number], e: [number, number, number], npcHitId?: string) => void;
  /** the server, when there is one */
  net?: {
    id: string;
    shot(o: [number, number, number], e: [number, number, number], hit: { id: string; part: string } | undefined, weapon: WeaponId, npcHit?: { id: string; dmg: number }): void;
    respawn(): void;
    reload(weapon: WeaponId): void;
    others(): { x: number; z: number }[];
  };
  /** the gun cannot be used now (object editor open, menu, carrying something) */
  busy: () => boolean;
  /** aiming, firing or reloading: cancels an emote in progress (main.ts) */
  onUse?: () => void;
  /** the shoot button taken by an indoor activity (interior.ts: squat rep / sofa view): no shot */
  onAction?: () => boolean;
  touch: boolean;
}

/**
 * Our side of the shoot-out: everybody is born with a pistol in the hand (12 rounds, R reloads) and 100 health.
 * On a desktop the mouse wheel swaps the pistol for the submachine gun (30 rounds, a burst while the button is
 * held) and back; a phone has the pistol only. Right button aims (the camera over the shoulder, slower walk, a
 * tighter shot), left button fires; on phones the buttons 🎯 ◎ ⟳. The shot goes where the crosshair is: the
 * first wall, ground or player on the camera's line; a
 * player hit is told to the server, which keeps the health (gunplay without a server: no one else to hit).
 * Dead: the fall, who did it, and after 4 s born again at one of the five spawn points (combat.ts SPAWNS), at random
 * among those with nobody near.
 */
export class Gunplay {
  hp = MAX_HP;
  dead = false;
  kills = 0;
  deaths = 0;
  gun = new Gun();
  /** peaceful (pause card): no pistol, and the server will not let anybody shoot us */
  peaceful = false;
  /** an emote is playing (main.ts): the pistol is put away until it ends or is cancelled */
  emoteActive = false;
  /** an indoor activity drives the shoot button (main.ts): ◎ stays up, the pistol stays away */
  actionMode = false;
  /** right button / 🎯 */
  aimHeld = false;
  /** LT on a gamepad (gamepad.ts), merged with the mouse button in update */
  aimPad = false;
  /** RT held on a gamepad: the submachine gun keeps firing while it is (set by main.ts every frame) */
  padHeld = false;
  private pull = false;
  /** the left button held down: the submachine gun's burst */
  private mouseHeld = false;
  /** wheel travel gathered towards a swap, and when the last swap was (one notch, one swap) */
  private wheelAcc = 0;
  private wheelAt = 0;
  private alert = 0;
  private deadT = 0;
  private askedT = 0;
  private bornT = 99;
  private ui: Record<string, HTMLElement> = {};
  private hitT = 0;
  private hurtT = 0;
  private wasReloading = false;
  /** seconds since the last hit taken (health regeneration waits REGEN_DELAY, combat.ts) */
  private sinceHurt = Infinity;
  private btns: Partial<Record<'fire' | 'aim' | 'reload', HTMLButtonElement>> = {};
  // first person: the pistol drawn over the view
  /** drawn over the view after the scene (drawViewModel); its shaders are compiled ahead too (warmup.ts) */
  readonly vmScene = new THREE.Scene();
  readonly vmCam = new THREE.PerspectiveCamera(60, 1, 0.01, 10);
  private vm = pistol();
  private vmSmg = new Smg(true);
  private vmLight = new THREE.HemisphereLight(0xffffff, 0x556677, 2.2);
  private vmKick = 0;

  constructor(private d: GunplayDeps) {
    this.vmScene.add(this.vmLight, this.vm, this.vmSmg.group);
    this.vmSmg.group.visible = false;
    const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(1, 2, 1); this.vmScene.add(sun);
    // materials of its own: the pistols in the other players' hands share pistol()'s, and the same material drawn
    // under two scenes' lights in one frame had its shader picked again twice a frame
    this.vm.traverse((o) => {
      o.castShadow = false;
      const m = o as THREE.Mesh;
      if (m.isMesh) m.material = (m.material as THREE.Material).clone();
    });
    this.makeUi();
    addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement | null)?.closest?.('#interior-prompt, #exercise-hud')) return;   // prompt press = interact, never a repetition
      // an indoor activity (squat/pull-up/bike/sofa) takes the shoot button even without
      // pointer lock, so the click that asks for a repetition is never swallowed by locking
      if (!document.pointerLockElement && !(this.actionMode && e.button === 0)) return;
      d.audio.resume();
      if (e.button === 0) { this.mouseHeld = true; this.trigger(); }
      if (e.button === 2) this.aimHeld = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseHeld = false;
      if (e.button === 2) this.aimHeld = false;
    });
    // the wheel swaps the guns, on a desktop in the game only: in the map it zooms (bigmap.ts), in the menus
    // and the chat the pointer is not locked, and a phone has no wheel and no submachine gun
    addEventListener('wheel', (e) => {
      if (this.d.touch || !document.pointerLockElement || !this.armed) return;
      e.preventDefault();
      const now = performance.now();
      if (now - this.wheelAt < 250) return;
      this.wheelAcc += e.deltaY * (e.deltaMode === 1 ? 33 : 1);
      if (Math.abs(this.wheelAcc) < 40) return;
      this.wheelAcc = 0;
      this.wheelAt = now;
      this.swap();
    }, { passive: false });
    addEventListener('contextmenu', (e) => { if (document.pointerLockElement) e.preventDefault(); });
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      d.audio.resume();
      if (e.code === 'KeyR') this.reload();
    });
    addEventListener('blur', () => { this.aimHeld = false; this.mouseHeld = false; });
  }

  /** the gun is out and usable: on our feet, not flying, not busy, alive */
  get armed(): boolean {
    const p = this.d.player;
    return !this.peaceful && !this.emoteActive && !this.dead && !p.fly && (p.mode === Mode.Ground || p.mode === Mode.Air) && !this.d.busy();
  }
  get protectedLeft(): number { return Math.max(0, PROTECT - this.bornT); }
  /** the gun up (aimed, or just fired): told to the others */
  get stance(): boolean { return this.armed && (this.aimHeld || this.aimPad || this.alert > 0); }

  /** which gun is out (the pose tells the others, main.ts) */
  get weapon(): WeaponId { return this.gun.weapon; }

  /** fire (left button, ◎, pad R2) — or the indoor activity's action, when one is running */
  trigger() { if (!this.d.onAction?.()) this.pull = true; }

  /** the wheel: pistol <-> submachine gun, a desktop only (combat.ts nextWeapon); the stock slides out */
  swap() {
    if (this.smgLocked && this.gun.weapon === 'pistol') return;
    if (!this.armed || !this.gun.swap(!this.d.touch)) return;
    this.d.character.weapon = this.gun.weapon;
    if (this.gun.weapon === 'smg') { this.d.character.smg.equip(); this.vmSmg.equip(); }
    this.d.audio.click('slide');
  }

  /** the zombie horde (zombies/mode.ts): the submachine gun is bought there, so until then the wheel keeps the pistol */
  smgLocked = false;
  /** the horde tightens the aim (zombies/mode.ts): 1 is the game's own spread, less is steadier */
  spreadScale = 1;
  /** the horde's Gatling in the submachine gun's place, with a full belt; off again when the horde is over */
  /** manning a Gatling post (zombies/posts.ts): the Gatling with a belt that never runs dry, the gun back as it was after */
  private mountedFrom: { weapon: WeaponId; gatling: boolean } | null = null;
  mount(on: boolean) {
    if (on === !!this.mountedFrom) return;
    if (on) {
      this.mountedFrom = { weapon: this.gun.weapon, gatling: this.gun.gatling };
      this.gun.gatling = true;
      this.give('smg');
      this.gun.ammo = this.gun.spec.mag;
    } else {
      const was = this.mountedFrom!; this.mountedFrom = null;
      this.gun.gatling = was.gatling;
      if (was.weapon !== this.gun.weapon) this.give(was.weapon);
      if (this.smgLocked && this.gun.weapon === 'smg') this.give('pistol');
      this.gun.ammo = Math.min(this.gun.ammo, this.gun.spec.mag);
    }
  }
  setGatling(on: boolean) {
    this.gun.gatling = on;
    if (on && this.gun.weapon === 'smg') this.gun.ammo = this.gun.spec.mag;
    else if (!on && this.gun.weapon === 'smg') this.gun.ammo = Math.min(this.gun.ammo, this.gun.spec.mag);
  }
  lockSmg(on: boolean) {
    this.smgLocked = on;
    if (on && this.gun.weapon === 'smg') this.give('pistol');
  }
  /** put this gun in the hand (a phone has no wheel: the horde's shop hands the submachine gun over this way) */
  give(w: WeaponId) {
    if (this.gun.weapon === w) return;
    this.gun.swap(true);
    this.d.character.weapon = this.gun.weapon;
    if (this.gun.weapon === 'smg') { this.d.character.smg.equip(); this.vmSmg.equip(); }
    this.d.audio.click('slide');
  }

  reload() {
    if (this.emoteActive) this.d.onUse?.();
    if (!this.armed || !this.gun.reload()) return;
    const dur = this.gun.spec.reload;
    this.d.character.animator?.reload(dur);
    if (this.gun.weapon === 'smg') { this.d.character.smg.reload(dur); this.vmSmg.reload(dur); }
    this.d.audio.click('out', 0.15); this.d.audio.click('in', dur * 0.66); this.d.audio.click('slide', dur * 0.84);
    this.d.net?.reload(this.gun.weapon);
  }

  update(dt: number) {
    const { player, character } = this.d;
    this.gun.update(dt);
    this.alert = Math.max(0, this.alert - dt);
    this.bornT += dt;
    // health comes back slowly once nobody has shot us for a while (the server keeps the real number and
    // applies the same rule; this keeps the bar moving smoothly between its messages)
    this.sinceHurt += dt;
    if (!this.dead && this.hp > 0 && this.hp < MAX_HP && this.sinceHurt > REGEN_DELAY)
      this.hp = Math.min(MAX_HP, this.hp + REGEN_RATE * dt);
    this.hitT = Math.max(0, this.hitT - dt);
    this.hurtT = Math.max(0, this.hurtT - dt);
    this.vmKick *= Math.exp(-dt * 14);
    if (this.emoteActive && (this.aimHeld || this.aimPad || this.pull)) this.d.onUse?.();
    const armed = this.armed;
    const aiming = armed && (this.aimHeld || this.aimPad);
    character.aiming = aiming;
    character.alert = this.alert;
    character.dead = this.dead;
    character.weapon = this.gun.weapon;
    this.vmSmg.update(dt);
    if (this.mountedFrom && this.gun.reloading === 0 && this.gun.ammo < this.gun.spec.mag) this.gun.ammo = this.gun.spec.mag;   // the post's belt never runs dry
    if (!document.pointerLockElement && !this.d.touch) this.mouseHeld = false;   // the menu took the pointer
    character.armed = !this.d.busy() && !this.peaceful && !this.emoteActive;
    player.aimSlow = aiming ? 0.5 : 1;
    if (this.pull) { this.pull = false; if (armed) this.fire(); }
    else if (armed && this.gun.spec.auto && (this.mouseHeld || this.padHeld)) this.fire();   // the burst, held
    if (this.wasReloading && this.gun.reloading === 0) this.wasReloading = false;
    if (this.dead) {
      this.deadT += dt;
      const left = Math.ceil(RESPAWN_DELAY - this.deadT);
      this.ui.deadT.textContent = left > 0 ? `Rinasci tra ${left}…` : 'Rinasci…';
      if (this.deadT >= RESPAWN_DELAY) {
        if (!this.d.net) this.bornAt(pickSpawn([]));
        else if (this.deadT - this.askedT >= 2 || this.askedT === 0) { this.askedT = this.deadT; this.d.net.respawn(); }
      }
    }
    this.hud();
  }

  private fire() {
    const { camera, character, audio, fx } = this.d;
    if (this.gun.ammo === 0 && this.gun.reloading === 0) { audio.click('empty'); this.reload(); return; }
    if (!this.gun.fire()) return;
    this.alert = 2.5;
    const smg = this.gun.weapon === 'smg';
    this.vmKick = smg ? 0.55 : 1;
    character.animator?.fire();
    audio.bang(0, 0, smg);
    // the line from the camera through the crosshair; a little spread from the hip and on the move
    const o = camera.getWorldPosition(new THREE.Vector3());
    const dir = camera.getWorldDirection(new THREE.Vector3());
    const moving = character.moveSpeed > 0.5 ? 1 : 0;
    const spread = ((((this.aimHeld || this.aimPad) ? 0.25 : 1.6) + moving * ((this.aimHeld || this.aimPad) ? 0.5 : 1.2)) * (smg ? 1.5 : 1) * this.spreadScale) * (Math.PI / 180);
    if (spread > 0) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
      const u = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize(), v = new THREE.Vector3().crossVectors(u, dir);
      dir.addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r).normalize();
    }
    // in third person nothing between the camera and the character counts (the camera is behind it)
    const p = this.d.player.pos;
    const skip = character.thirdPerson && character.enabled && !this.d.player.fly ? Math.max(0, new THREE.Vector3(p.x, p.y - 0.2, p.z).sub(o).dot(dir)) : 0;
    const start = o.clone().addScaledVector(dir, skip);
    const w = worldHit(this.d.world, start, dir, RANGE);
    let t = w.t, hit: { id: string; part: Part } | undefined;
    for (const tg of this.d.others.targets()) {
      const h = hitPlayer([start.x, start.y, start.z], [dir.x, dir.y, dir.z], t, tg);
      if (h && h.t <= t) { t = h.t; hit = { id: tg.id, part: h.part }; }
    }
    let npcHit: { id: string; name: string; part: Part } | undefined;
    for (const tg of this.d.npcs?.targets() ?? []) {
      const h = hitPlayer([start.x, start.y, start.z], [dir.x, dir.y, dir.z], t, tg);
      if (h && h.t <= t) { t = h.t; hit = undefined; npcHit = { id: tg.id, name: tg.name, part: h.part }; }
    }
    // cars: glass in front of the target breaks and the shot goes through to the occupant;
    // the body (door, wing, roof) in front stops it, so nobody is hit through sheet metal.
    // Peaceful occupants are never targets (players.ts), so their glass may break but they cannot.
    const car = this.d.cars?.shoot([start.x, start.y, start.z], [dir.x, dir.y, dir.z], w.t);
    let glassAt: THREE.Vector3 | undefined;
    if (car && car.t < t + (car.pane && (hit || npcHit) ? 0.35 : 0)) {
      if (car.pane) { car.breakIt(false, this.gun.weapon); glassAt = start.clone().addScaledVector(dir, car.t); }
      else { car.breakIt(false, this.gun.weapon); t = car.t; hit = undefined; npcHit = undefined; }   // the body bends there
    } else if (car && !hit && !npcHit && car.t <= t) {
      car.breakIt(false, this.gun.weapon); if (car.pane) glassAt = start.clone().addScaledVector(dir, car.t); t = car.t;
    }
    const end = start.clone().addScaledVector(dir, t);
    const muzzle = new THREE.Vector3();
    if (!character.muzzle(muzzle)) muzzle.copy(o).add(new THREE.Vector3(0.12, -0.12, 0).applyQuaternion(camera.quaternion)).addScaledVector(dir, 0.4);
    fx.shot(muzzle, end, hit || npcHit ? 'player' : w.what && w.what !== 'water' ? 'world' : null, true);
    if (glassAt) { fx.puff(glassAt, 0xcfe8ff, 0.55); this.d.onGlass?.(glassAt, dir); }   // shards falling, glass breaking
    if (w.what === 'water' && !hit) fx.puff(end, 0xe8f4ff, 0.6);
    const r3 = (v: THREE.Vector3): [number, number, number] => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
    this.d.net?.shot(r3(muzzle), r3(end), hit, this.gun.weapon,
      npcHit && !npcHit.id.startsWith('z:') ? { id: npcHit.id, dmg: damageFor(npcHit.part, t, this.gun.weapon) } : undefined);   // the NPC host applies it (#338)
    this.d.onShot?.(r3(muzzle), r3(end), npcHit?.id);
    if (hit) { this.hitT = 0.25; this.ui.hit.classList.toggle('head', hit.part === 'head'); audio.click('hit', Math.min(0.2, t / 343)); }
    if (npcHit && this.d.npcs) {
      this.hitT = 0.25; this.ui.hit.classList.toggle('head', npcHit.part === 'head'); audio.click('hit', Math.min(0.2, t / 343));
      if (this.d.npcs.hit(npcHit.id, damageFor(npcHit.part, t, this.gun.weapon), npcHit.part)) {
        this.kills++; this.hitT = 0.5; this.ui.hit.classList.add('kill');
        // (not a line for every zombie of a horde: zombies/mode.ts counts them)
        if (!npcHit.id.startsWith('z:')) this.feed(`Hai eliminato ${npcHit.name}${npcHit.part === 'head' ? ' · alla testa' : ''}`, true);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------- from the server
  /** someone's health changed (ours, or one we hit: the server confirms) */
  onHp(id: string, hp: number, by: string) {
    if (id !== this.d.net?.id) { if (by === this.d.net?.id) { this.hitT = 0.3; this.ui.hit.classList.add('ok'); } return; }
    if (hp < this.hp) { this.hurtT = 0.6; this.sinceHurt = 0; this.d.character.animator?.hit(); }
    this.hp = hp;
  }
  /** someone was shot dead: the line in the feed; if it is us, we fall */
  onKill(id: string, by: string, part: string) {
    const me = this.d.net?.id;
    const name = (x: string) => (x === me ? 'tu' : this.d.others.name(x) ?? '?');
    this.feed(part === 'car'
      ? `${by === me ? 'Hai' : name(by) + ' ha'} investito ${id === me ? 'te' : name(id)}`
      : `${by === me ? 'Hai' : name(by) + ' ha'} eliminato ${id === me ? 'te' : name(id)}${part === 'head' ? ' · alla testa' : ''}`, by === me || id === me);
    if (by === me) { this.kills++; this.hitT = 0.5; this.ui.hit.classList.add('kill'); }
    if (id === me) this.die(name(by), part === 'car');
  }
  onSpawn(id: string, i: number) { if (id === this.d.net?.id) this.bornAt(i); }
  /** Lisanna's shot at the player who told her "uccidimi": applied at once on this client
   * (25 body damage, as the server), so it works even before the server deploy that knows
   * npc-shot; the server's hp message then confirms the same number. Returns the new hp. */
  npcHit(dmg = 25, by = 'Lisanna'): number {
    if (this.dead || this.peaceful) return this.hp;
    this.hp = Math.max(0, this.hp - dmg);
    this.hurtT = 0.6; this.sinceHurt = 0; this.d.character.animator?.hit();
    if (this.hp <= 0) {
      this.die(by);
      // an old server never respawns us for a shot it does not know: born again locally
      setTimeout(() => { if (this.dead) this.bornAt(3); }, 6500);
    }
    return this.hp;
  }

  /** run over (runover.ts): the damage at once on this client, as npcHit; the server's hp/kill
   * messages confirm the same numbers. The fall itself is main.ts (the Knockdown). */
  runOverHit(dmg: number, by: string): number {
    if (this.dead || this.peaceful) return this.hp;
    this.hp = Math.max(0, this.hp - dmg);
    this.hurtT = 0.6; this.sinceHurt = 0; this.d.character.animator?.hit();
    if (this.hp <= 0) {
      this.die(by, true);
      setTimeout(() => { if (this.dead) this.bornAt(3); }, 6500);   // an old server never respawns us
    }
    return this.hp;
  }

  private die(by: string, runOver = false) {
    if (this.dead) return;
    this.dead = true; this.hp = 0; this.sinceHurt = Infinity; this.deadT = 0; this.askedT = 0; this.deaths++;
    this.aimHeld = false; this.mouseHeld = false;
    this.d.player.frozen = true;
    this.ui.dead.hidden = false;
    this.ui.deadBy.textContent = runOver ? `Ti ha investito ${by}` : `Ti ha colpito ${by}`;
    this.onDeath?.();   // every death, any cause, passes here once: a race on is cancelled (#331, main.ts)
  }
  /** a hook for the game: we just died (shots, run over, explosion, zombie…), once per death */
  onDeath?: () => void;

  /** born (again) at SPAWNS[i], a metre or two from the point so two players do not stand in each other */
  bornAt(i: number) {
    const s = SPAWNS[((i % SPAWNS.length) + SPAWNS.length) % SPAWNS.length];
    const a = Math.random() * Math.PI * 2, r = Math.random() * 1.5;
    this.d.player.place(s.x + Math.cos(a) * r, s.z + Math.sin(a) * r, s.yaw);
    this.d.player.pitch = 0;
    this.d.player.fly = false;
    this.d.player.frozen = false;
    this.dead = false; this.hp = MAX_HP; this.bornT = 0; this.sinceHurt = Infinity;
    this.gun.reset();                                // born again with the pistol
    this.d.character.weapon = 'pistol';
    this.mouseHeld = false;
    this.ui.dead.hidden = true;
    this.onBorn?.(s.name);
  }
  /** a hook for the game (stream the terrain there, say where) */
  onBorn?: (where: string) => void;

  // ---------------------------------------------------------------------------------------------- HUD
  private makeUi() {
    const el = (id: string, html = '', parent: HTMLElement = document.body) => {
      const e = document.createElement('div'); e.id = id; e.innerHTML = html; parent.appendChild(e); this.ui[id] = e; return e;
    };
    const hud = el('gun-hud');
    this.ui.cross = el('cross', '<i></i><i></i><i></i><i></i>', hud);
    this.ui.hit = el('hitmark', '<i></i><i></i><i></i><i></i>', hud);
    const bars = el('vitals', '', hud);
    this.ui.hpBox = el('hp', '<span>+</span><b><i></i></b><em></em>', bars);
    this.ui.ammo = el('ammo', '', bars);
    this.ui.hurt = el('hurt', '', hud);
    this.ui.shield = el('shield', 'Protetto', hud);
    this.ui.feed = el('feed', '', hud);
    this.ui.dead = el('dead', '<div class="card"><b>Sei stato eliminato</b><p id="dead-by"></p><p id="dead-t"></p></div>', hud);
    this.ui.dead.hidden = true;
    this.ui.deadBy = this.ui.dead.querySelector('#dead-by')!;
    this.ui.deadT = this.ui.dead.querySelector('#dead-t')!;
    if (this.d.touch) {
      const b = (id: string, label: string, on: () => void, off?: () => void) => {
        const x = document.createElement('button'); x.id = id; x.className = 'tb'; x.textContent = label;
        x.addEventListener('touchstart', (e) => { e.preventDefault(); this.d.audio.resume(); on(); x.classList.add('down'); }, { passive: false });
        x.addEventListener('touchend', (e) => { e.preventDefault(); off?.(); x.classList.remove('down'); });
        x.addEventListener('touchcancel', () => { off?.(); x.classList.remove('down'); });
        document.body.appendChild(x);
        return x;
      };
      // held, the submachine gun and the Gatling keep firing (the burst in update), as the mouse button does
      this.btns.fire = b('t-fire', '◎', () => { this.mouseHeld = true; this.trigger(); }, () => { this.mouseHeld = false; });
      const aim = this.btns.aim = b('t-aim', '🎯', () => { this.aimHeld = !this.aimHeld; aim.classList.toggle('active', this.aimHeld); });
      this.btns.reload = b('t-reload', '⟳', () => this.reload());
    }
  }

  private feedLines: { el: HTMLElement; t: number }[] = [];
  private feed(text: string, mine: boolean) {
    const line = document.createElement('div');
    line.textContent = text;
    if (mine) line.className = 'mine';
    this.ui.feed.prepend(line);
    this.feedLines.unshift({ el: line, t: performance.now() });
    for (const l of this.feedLines.splice(5)) l.el.remove();
  }

  private hud() {
    const u = this.ui, armed = this.armed;
    const show = gunButtons({ armed, peaceful: this.peaceful, ammo: this.gun.ammo, reloading: this.gun.reloading, mag: this.gun.spec.mag });
    if (this.btns.fire) this.btns.fire.hidden = !(show.fire || this.actionMode);
    if (this.btns.aim) { this.btns.aim.hidden = !show.aim; if (!show.aim && this.aimHeld) { this.aimHeld = false; this.btns.aim.classList.remove('active'); } }
    if (this.btns.reload) this.btns.reload.hidden = !show.reload;
    u.cross.hidden = !armed;
    u.cross.classList.toggle('aim', this.aimHeld || this.aimPad);
    u.hit.style.opacity = String(Math.min(1, this.hitT / 0.15));
    if (this.hitT === 0) u.hit.className = '';
    u.hurt.style.opacity = String(Math.min(1, this.hurtT / 0.3) * 0.9 + (this.hp < 35 && !this.dead ? 0.25 : 0));
    const f = this.hp / MAX_HP;
    const bar = u.hpBox.querySelector('i') as HTMLElement;
    bar.style.width = `${(f * 100).toFixed(1)}%`;
    bar.className = f > 0.6 ? '' : f > 0.3 ? 'mid' : 'low';
    u.hpBox.querySelector('em')!.textContent = String(Math.max(0, Math.round(this.hp)));
    const ammo = this.peaceful ? '🕊 Pacifico' : this.gun.reloading > 0 ? `<b>Ricarica…</b>` : `<b>${this.gun.ammo}</b> / ${this.gun.spec.mag}`;
    if (u.ammo.innerHTML !== ammo) u.ammo.innerHTML = ammo;
    u.ammo.classList.toggle('empty', this.gun.ammo === 0);
    u.shield.hidden = this.protectedLeft === 0 || this.dead;
    const now = performance.now();
    for (const l of this.feedLines) l.el.style.opacity = String(Math.max(0, Math.min(1, (9000 - (now - l.t)) / 1500)));
  }

  // ---------------------------------------------------------------------------------------------- first person
  /** draw the gun over the first-person view (after the scene) */
  drawViewModel(renderer: GameRenderer, daylight: number) {
    const { character, camera, player } = this.d;
    if (!this.armed || (character.enabled && character.thirdPerson && !player.fly)) return;
    const vc = this.vmCam;
    vc.fov = camera.fov; vc.aspect = camera.aspect; vc.updateProjectionMatrix();
    // the sights on the crosshair when aiming, low on the right from the hip; the kick, the reload's dip, the walk
    const aim = (this.aimHeld || this.aimPad) ? 1 : 0;
    const bob = Math.sin(performance.now() / 160) * Math.min(1, character.moveSpeed / 3) * 0.006;
    const rl = this.gun.reloading > 0 ? Math.sin((1 - this.gun.reloading / this.gun.spec.reload) * Math.PI) : 0;
    const smg = this.gun.weapon === 'smg';
    this.vm.visible = !smg;
    this.vmSmg.group.visible = smg;
    const vm = smg ? this.vmSmg.group : this.vm;
    if (smg) vm.position.set(0.17 * (1 - aim), -0.15 - 0.045 * (1 - aim) + bob - rl * 0.08, -0.52 - aim * 0.03 + this.vmKick * 0.025);
    else vm.position.set(0.16 * (1 - aim), -0.105 - 0.07 * (1 - aim) + bob - rl * 0.1, -0.46 - aim * 0.06 + this.vmKick * 0.04);
    vm.rotation.set(this.vmKick * (smg ? 0.1 : 0.18) - rl * 0.5, Math.PI + 0.05 * (1 - aim), -rl * 0.6);   // the barrel along -z, away from us
    this.vmSmg.group.scale.setScalar(this.gun.gatling ? 1.3 : 1);   // the horde's Gatling: the same frame, bigger
    this.vmLight.intensity = 0.4 + 1.8 * daylight;
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.vmScene, vc);
    renderer.autoClear = auto;
  }
}

