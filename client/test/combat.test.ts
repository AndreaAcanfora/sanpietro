import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  applyHit, canRespawn, canShoot, cleanWeapon, damageFor, FIRE_GAP, Gun, hitPlayer, MAG, MAX_HP, newFighter, nextWeapon,
  pickSpawn, Pistol, PROTECT, regen, REGEN_DELAY, REGEN_RATE, RANGE, RELOAD, RESPAWN_DELAY, respawn, SPAWNS, WEAPONS,
} from '../src/combat';
import { Animator, EMOTE_DURATIONS, EMOTES, extraClips, gripMatrix, legTurn, restOf } from '../src/anims';
import { worldHit } from '../src/gunplay';
import { Mode } from '../src/player';
import { rig } from './rig';

const DEG = Math.PI / 180;

describe('damage and hits', () => {
  it('head hurts most; damage falls off past 40 m', () => {
    expect(damageFor('head', 10)).toBe(50);
    expect(damageFor('body', 10)).toBe(25);
    expect(damageFor('legs', 10)).toBe(18);
    expect(damageFor('body', 40)).toBe(25);
    expect(damageFor('body', RANGE)).toBe(15);
    expect(damageFor('head', 80)).toBeLessThan(50);
  });

  it('a shot finds the head, the body, the legs, or misses', () => {
    const p = { x: 0, y: 0, z: 0 };
    const from = (y: number) => hitPlayer([0, y, 10], [0, 0, -1], 50, p);
    expect(from(1.6)?.part).toBe('head');
    expect(from(1.6)!.t).toBeCloseTo(10 - 0.14, 3);
    expect(from(1.2)?.part).toBe('body');
    expect(from(0.4)?.part).toBe('legs');
    expect(from(2.0)).toBeNull();
    expect(hitPlayer([0.5, 1.2, 10], [0, 0, -1], 50, p)).toBeNull();          // beside him
    expect(hitPlayer([0, 1.2, 10], [0, 0, -1], 5, p)).toBeNull();            // out of reach
    expect(hitPlayer([0, 1.2, 10], [0, 0, 1], 50, p)).toBeNull();            // shooting away
    // from above, straight down on the head
    expect(hitPlayer([0, 5, 0], [0, -1, 0], 50, p)?.part).toBe('head');
  });

  it('a swimmer is one target at the surface', () => {
    const s = { x: 0, y: -1.35, z: 0, m: Mode.Swim };
    const h = hitPlayer([0, 0, 10], [0, 0, -1], 50, s);
    expect(h?.part).toBe('body');
    expect(h!.t).toBeCloseTo(10 - 0.42, 3);
  });
});

describe('the pistol', () => {
  it('fires no faster than its rate, empties, reloads', () => {
    const g = new Pistol();
    expect(g.fire()).toBe(true);
    expect(g.fire()).toBe(false);                        // still cycling
    g.update(FIRE_GAP);
    expect(g.fire()).toBe(true);
    let shots = 2;
    for (let i = 0; i < 40; i++) { g.update(FIRE_GAP); if (g.fire()) shots++; }
    expect(shots).toBe(MAG);
    expect(g.ammo).toBe(0);
    expect(g.reload()).toBe(true);
    expect(g.reload()).toBe(false);                      // already at it
    g.update(RELOAD / 2);
    expect(g.fire()).toBe(false);
    g.update(RELOAD / 2 + 0.01);
    expect(g.ammo).toBe(MAG);
    expect(g.fire()).toBe(true);
    expect(new Pistol().reload()).toBe(false);           // nothing to do with a full magazine
  });
});

describe('the submachine gun', () => {
  it('is swapped to with the wheel on a desktop only; the pistol is the default', () => {
    const g = new Gun();
    expect(g.weapon).toBe('pistol');
    expect(nextWeapon('pistol', false)).toBe('pistol');       // a phone never gets it
    expect(g.swap(false)).toBe(false);
    expect(g.weapon).toBe('pistol');
    expect(g.swap(true)).toBe(true);
    expect(g.weapon).toBe('smg');
    expect(g.swap(true)).toBe(true);
    expect(g.weapon).toBe('pistol');
    g.swap(true);
    g.reset();                                                // born again with the pistol
    expect(g.weapon).toBe('pistol');
    expect(cleanWeapon('smg')).toBe('smg');
    expect(cleanWeapon(undefined)).toBe('pistol');            // older games send nothing
    expect(cleanWeapon('bazooka')).toBe('pistol');
  });

  it('fires a burst while held: 30 rounds at 600 a minute, then a 2.2 s reload', () => {
    const g = new Gun();
    g.swap(true);
    g.update(1);                                              // the swap itself takes a moment
    expect(g.ammo).toBe(30);
    let shots = 0, held = 0;
    for (; held < 4 && g.ammo > 0; held += 0.005) { g.update(0.005); if (g.fire()) shots++; }
    expect(shots).toBe(30);
    expect(held).toBeGreaterThan(2.8);                        // 29 gaps of 0.1 s between 30 rounds
    expect(held).toBeLessThan(3.1);
    expect(WEAPONS.smg.gap).toBe(0.1);                        // 600 a minute
    expect(g.reload()).toBe(true);
    g.update(2.1);
    expect(g.fire()).toBe(false);
    g.update(0.2);
    expect(g.ammo).toBe(30);
  });

  it('keeps each magazine while the other gun is out', () => {
    const g = new Gun();
    g.fire(); g.update(1);
    g.swap(true); g.update(1);
    g.fire(); g.update(0.1); g.fire(); g.update(1);
    g.swap(true);
    expect(g.ammo).toBe(MAG - 1);
    g.swap(true);
    expect(g.ammo).toBe(28);
  });

  it('hurts less per hit than the pistol, with the same fall-off', () => {
    expect(damageFor('head', 10, 'smg')).toBe(34);
    expect(damageFor('body', 10, 'smg')).toBe(17);
    expect(damageFor('legs', 10, 'smg')).toBe(12);
    expect(damageFor('body', RANGE, 'smg')).toBe(10);
    const a = newFighter(0), b = newFighter(0);
    a.pose = { x: 0, y: 0, z: 0 }; b.pose = { x: 10, y: 0, z: 0 };
    expect(applyHit(a, b, 'body', 10_000, 'smg')).toEqual({ dmg: 17, killed: false });
  });

  it('the server lets it fire at its own rate, no faster', () => {
    const f = newFighter(0);
    expect(canShoot(f, 1000, 'smg')).toBe(true);
    expect(canShoot(f, 1050, 'smg')).toBe(false);             // inside the server gap
    expect(canShoot(f, 1100, 'smg')).toBe(true);              // 100 ms on: the next round of the burst
    const p = newFighter(0);
    expect(canShoot(p, 1000)).toBe(true);
    expect(canShoot(p, 1100)).toBe(false);                    // the pistol is slower
  });
});

describe('spawn points', () => {
  it('four or five places, well apart', () => {
    expect(SPAWNS.length).toBeGreaterThanOrEqual(4);
    expect(SPAWNS.length).toBeLessThanOrEqual(5);
    for (const [i, a] of SPAWNS.entries()) for (const b of SPAWNS.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(30);
  });

  it('at random among the free ones, never next to somebody', () => {
    const seen = new Set<number>();
    for (let k = 0; k < 50; k++) seen.add(pickSpawn([], () => k / 50));
    expect(seen.size).toBe(SPAWNS.length);
    const near = [{ x: SPAWNS[1].x + 3, z: SPAWNS[1].z }];
    for (let k = 0; k < 50; k++) expect(pickSpawn(near, () => k / 50)).not.toBe(1);
  });

  it('the farthest one when every place is taken', () => {
    const all = SPAWNS.map((s) => ({ x: s.x, z: s.z + 1 }));
    all[3].z += 20;                                        // the one at index 3 is the least crowded
    expect(pickSpawn(all)).toBe(3);
  });
});

describe('the server rules', () => {
  const pair = () => {
    const a = newFighter(0), b = newFighter(0);
    a.pose = { x: 0, y: 0, z: 0 }; b.pose = { x: 10, y: 0, z: 0 };
    return { a, b, now: PROTECT * 1000 + 1 };
  };

  it('hits take health; the last one kills and counts', () => {
    const { a, b, now } = pair();
    expect(applyHit(a, b, 'body', now)).toEqual({ dmg: 25, killed: false });
    expect(b.hp).toBe(MAX_HP - 25);
    applyHit(a, b, 'head', now);
    const last = applyHit(a, b, 'body', now);
    expect(last).toEqual({ dmg: 25, killed: true });
    expect(b.hp).toBe(0);
    expect(b.deadAt).toBe(now);
    expect([a.kills, b.deaths]).toEqual([1, 1]);
  });

  it('refuses what cannot happen', () => {
    const { a, b, now } = pair();
    expect(applyHit(a, b, 'foot', now)).toEqual({ refused: 'part' });
    expect(applyHit(a, a, 'body', now)).toEqual({ refused: 'self' });
    expect(applyHit(a, b, 'body', 500)).toEqual({ refused: 'protected' });
    b.pose = { x: RANGE + 20, y: 0, z: 0 };
    expect(applyHit(a, b, 'body', now)).toEqual({ refused: 'range' });
    b.pose = { x: 10, y: 0, z: 0 };
    a.deadAt = 1; a.hp = 0;
    expect(applyHit(a, b, 'body', now)).toEqual({ refused: 'shooter dead' });
    expect(b.hp).toBe(MAX_HP);
  });

  it('no faster than the pistol; dead players do not shoot', () => {
    const f = newFighter(0);
    expect(canShoot(f, 1000)).toBe(true);
    expect(canShoot(f, 1050)).toBe(false);
    expect(canShoot(f, 1000 + FIRE_GAP * 1000)).toBe(true);
    f.deadAt = 2000; f.hp = 0;
    expect(canShoot(f, 5000)).toBe(false);
  });

  it('born again after the delay, full and protected', () => {
    const { a, b } = pair();
    b.hp = 0; b.deadAt = 10_000;
    expect(canRespawn(b, 11_000)).toBe(false);
    expect(canRespawn(b, 10_000 + RESPAWN_DELAY * 1000)).toBe(true);
    expect(canRespawn(a, 99_000)).toBe(false);           // not dead
    respawn(b, 14_000);
    expect([b.hp, b.deadAt, b.bornAt]).toEqual([MAX_HP, 0, 14_000]);
    expect(applyHit(a, b, 'body', 14_500)).toEqual({ refused: 'protected' });
  });
});

describe('shots in the world', () => {
  const o = new THREE.Vector3(0, 1.5, 0);
  it('stop on the ground, on the sea, or on a wall', () => {
    const down = new THREE.Vector3(0, -1, 4).normalize();
    const g = worldHit({ heightAt: () => 0.2 }, o, down, 100);
    expect(g.what).toBe('ground');
    expect(o.y + down.y * g.t).toBeCloseTo(0.2, 2);
    const s = worldHit({ heightAt: () => -3 }, o, down, 100);
    expect(s.what).toBe('water');
    expect(o.y + down.y * s.t).toBeCloseTo(0, 2);
    const ahead = new THREE.Vector3(0, 0, 1);
    expect(worldHit({ heightAt: () => 0 }, o, ahead, 50)).toEqual({ t: 50, what: null });
    const w = worldHit({ heightAt: () => 0, ray: () => 0.25 }, o, ahead, 40);
    expect(w).toEqual({ t: 10, what: 'wall' });
  });
});

describe('aiming and shooting animations', () => {
  /** the synthetic rig, holding the pistol as the game does; a still idle (the clip the mixer never rewrites) */
  function armed() {
    const m = rig(), rest = restOf(m);
    const clips: Record<string, THREE.AnimationClip> = { idle: new THREE.AnimationClip('idle', 1, []) };
    for (const c of extraClips(m)) clips[c.name] = c;
    const grip = gripMatrix(m, rest);
    const gun = new THREE.Object3D(); gun.matrixAutoUpdate = false; gun.matrix.copy(grip);
    m.getObjectByName('RightHand')!.add(gun);
    const a = new Animator(new THREE.AnimationMixer(m), { clips, walkSpeed: 1.4, runSpeed: 4, rest });
    a.combat.gun = true;
    const run = (s: number, speed = 0) => { for (let i = 0; i < s * 60; i++) a.update(1 / 60, speed, Mode.Ground, 0); m.updateMatrixWorld(true); };
    const dir = () => new THREE.Vector3(0, 0, 1).applyQuaternion(gun.getWorldQuaternion(new THREE.Quaternion()));
    const at = (n: string) => new THREE.Vector3().setFromMatrixPosition(m.getObjectByName(n)!.matrixWorld);
    return { m, a, run, dir, at };
  }
  const elev = (d: THREE.Vector3) => Math.asin(d.y) / DEG;

  it('aimed, the gun points ahead at eye height and follows the aim up and down', () => {
    const { a, run, dir, at } = armed();
    a.combat.aim = 1; run(1);
    const d = dir();
    expect(d.z).toBeGreaterThan(0.95);                   // ahead (+z is where the character faces)
    expect(Math.abs(elev(d))).toBeLessThan(6);
    expect(at('RightHand').y).toBeGreaterThan(at('Spine').y);
    for (const p of [35, -30]) {
      a.combat.pitch = p * DEG; run(1);
      expect(elev(dir())).toBeGreaterThan(p - 8);
      expect(elev(dir())).toBeLessThan(p + 8);
    }
  });

  it('a still pose does not add up frame after frame', () => {
    const { a, run, dir } = armed();
    a.combat.aim = 1; a.combat.pitch = 30 * DEG; run(1);
    const first = dir();
    run(5);
    expect(dir().angleTo(first)).toBeLessThan(0.01);
    a.combat.aim = 0; a.combat.pitch = 0; run(2);          // back to ready: the gun low, pointing ahead and down
    expect(elev(dir())).toBeLessThan(-10);
    expect(dir().z).toBeGreaterThan(0.5);
  });

  it('a shot kicks the gun up, then it settles', () => {
    const { a, run, dir } = armed();
    a.combat.aim = 1; run(1);
    const still = elev(dir());
    a.fire(); run(1 / 30);
    expect(elev(dir())).toBeGreaterThan(still + 2);
    run(1);
    expect(Math.abs(elev(dir()) - still)).toBeLessThan(0.5);
  });

  it('shot dead, the body falls to the ground', () => {
    const { a, run, at } = armed();
    a.combat.dead = true; run(1.5);
    expect(at('Head').y).toBeLessThan(0.5);
  });

  it('the legs walk sideways, and backwards, while the body faces the aim', () => {
    expect(legTurn(0, 0)).toEqual({ legYaw: 0, back: false });
    expect(legTurn(0, 60 * DEG).legYaw).toBeCloseTo(60 * DEG);
    expect(legTurn(0, 95 * DEG)).toEqual({ legYaw: 75 * DEG, back: false });
    const b = legTurn(0, Math.PI);
    expect(b.back).toBe(true);
    expect(Math.abs(b.legYaw)).toBeLessThan(1e-9);
    expect(legTurn(0, -150 * DEG).legYaw).toBeCloseTo(30 * DEG);
  });
});

describe('emotes', () => {
  /** the synthetic rig and its animator, as above; run() also re-strikes the emote every frame, as the pose does */
  function emoter() {
    const m = rig(), rest = restOf(m);
    const clips: Record<string, THREE.AnimationClip> = { idle: new THREE.AnimationClip('idle', 1, []) };
    for (const c of extraClips(m)) clips[c.name] = c;
    const a = new Animator(new THREE.AnimationMixer(m), { clips, walkSpeed: 1.4, runSpeed: 4, rest });
    const run = (s: number, mode: Mode = Mode.Ground, speed = 0) => {
      for (let i = 0; i < Math.max(1, s * 60); i++) a.update(1 / 60, speed, mode, 0);
      m.updateMatrixWorld(true);
    };
    const at = (n: string) => { m.updateMatrixWorld(true); return new THREE.Vector3().setFromMatrixPosition(m.getObjectByName(n)!.matrixWorld); };
    return { m, a, run, at };
  }

  it('the one-shots have their lengths; the holds and the dance run on', () => {
    expect(EMOTE_DURATIONS).toEqual({ [EMOTES.wave]: 2.0, [EMOTES.point]: 1.9 });
    const { a, run, at } = emoter();
    a.setEmote(EMOTES.sit, 1); run(3);
    expect(a.emote).toEqual({ id: EMOTES.sit, seq: 1 });                 // still sitting after 3 s
    expect(at('Hips').y).toBeLessThan(0.95 - 0.35);
    a.setEmote(EMOTES.dance, 2); run(5);
    expect(a.emote).toEqual({ id: EMOTES.dance, seq: 2 });               // and still dancing
  });

  it('set every frame it does not restart; expired it does not restart either, until a new seq or a null', () => {
    const { a, run, at } = emoter();
    for (let i = 0; i < 60; i++) { a.setEmote(EMOTES.wave, 7); a.update(1 / 60, 0, Mode.Ground, 0); }
    expect(a.emote).toEqual({ id: EMOTES.wave, seq: 7 });
    expect(at('LeftHand').y).toBeGreaterThan(at('Head').y);              // a second in, the hand is up (not rewound)
    for (let i = 0; i < 90; i++) { a.setEmote(EMOTES.wave, 7); a.update(1 / 60, 0, Mode.Ground, 0); }
    expect(a.emote).toBeNull();                                          // 2.5 s in: over, and the pose does not re-strike it
    run(1);
    expect(at('LeftHand').y).toBeLessThan(at('Head').y - 0.3);           // back to rest
    a.setEmote(EMOTES.wave, 8); run(0.6);                                 // a new seq strikes it again
    expect(a.emote).toEqual({ id: EMOTES.wave, seq: 8 });
    expect(at('LeftHand').y).toBeGreaterThan(at('Head').y);
    a.setEmote(null); expect(a.emote).toBeNull();
    a.setEmote(EMOTES.wave, 8);                                           // a null in between forgets the finished seq
    expect(a.emote).toEqual({ id: EMOTES.wave, seq: 8 });
  });

  it('at: a model loaded mid-emote joins in step, and past the end it never starts', () => {
    const { a, run, at } = emoter();
    a.setEmote(EMOTES.wave, 3, 1.0); run(0.1);
    expect(at('LeftHand').y).toBeGreaterThan(at('Head').y);              // already up, no wind-up from rest
    run(1.0);
    expect(a.emote).toBeNull();                                          // and it ends 2.0 s after it began, not after loading
    a.setEmote(EMOTES.point, 4, 5);
    expect(a.emote).toBeNull();
    a.setEmote(EMOTES.sitGround, 5, 30); run(0.5);                        // a hold loaded late is simply held
    expect(a.emote).toEqual({ id: EMOTES.sitGround, seq: 5 });
    expect(at('Hips').y).toBeLessThan(0.95 - 0.6);
  });

  it('the water, the air, a car and death cut it short, and it does not resume on the ground', () => {
    for (const cut of ['swim', 'air', 'car', 'dead'] as const) {
      const { a, run } = emoter();
      a.setEmote(EMOTES.dance, 1); run(0.5);
      expect(a.emote).not.toBeNull();
      if (cut === 'car') a.car = { clip: 'car_sit', t: 0.5 };
      if (cut === 'dead') a.combat.dead = true;
      run(0.2, cut === 'swim' ? Mode.Swim : cut === 'air' ? Mode.Air : Mode.Ground);
      expect(a.emote, cut).toBeNull();
      a.car = null; a.combat.dead = false;
      a.setEmote(EMOTES.dance, 1); run(0.5);                              // the pose still carries it: no resume
      expect(a.emote, cut).toBeNull();
      a.setEmote(EMOTES.dance, 2);                                        // struck afresh, it dances
      expect(a.emote).toEqual({ id: EMOTES.dance, seq: 2 });
    }
  });

  it('it wins over idle standing still, and walking takes the body back', () => {
    const { a, run, at } = emoter();
    run(0.5);
    const rest = at('LeftHand').y;
    a.setEmote(EMOTES.wave, 1); run(0.6);
    expect(at('LeftHand').y).toBeGreaterThan(rest + 0.5);
    const { a: b, run: runB, at: atB } = emoter();
    b.setEmote(EMOTES.sit, 1); runB(1, Mode.Ground, 2);                   // too fast for an emote: no sitting mid-stride
    expect(atB('Hips').y).toBeGreaterThan(0.85);
  });

  it('the pistol layer is put away during an emote, but a hit still jolts', () => {
    const { a, run, at } = emoter();
    a.combat.gun = true; a.combat.aim = 1; run(1);
    const aimed = at('RightHand').y;
    expect(aimed).toBeGreaterThan(at('Spine').y);                        // aimed, the hand at eye height
    a.setEmote(EMOTES.sit, 1); run(1.5);
    expect(at('RightHand').y).toBeLessThan(aimed - 0.3);                 // sitting, the hand on the thigh, aim or not
    const head = at('Head').clone();
    a.hit(); run(1 / 30);
    expect(at('Head').distanceTo(head)).toBeGreaterThan(0.01);           // the flinch still lands
    run(1);
    a.setEmote(null); run(1);
    expect(at('RightHand').y).toBeGreaterThan(at('Spine').y);           // emote over: the aim is back
  });

  it('pointing bends with emotePitch', () => {
    const flat = emoter(); flat.a.setEmote(EMOTES.point, 1); flat.run(0.8);
    const up = emoter(); up.a.emotePitch = 0.6; up.a.setEmote(EMOTES.point, 1); up.run(0.8);
    expect(up.at('LeftHand').y).toBeGreaterThan(flat.at('LeftHand').y + 0.15);
    const down = emoter(); down.a.emotePitch = -0.6; down.a.setEmote(EMOTES.point, 1); down.run(0.8);
    expect(down.at('LeftHand').y).toBeLessThan(flat.at('LeftHand').y - 0.15);
  });
});

describe('health regeneration', () => {
  it('waits after the last hit, then heals slowly up to full', () => {
    const f = newFighter(0);
    const shooter = newFighter(0);
    shooter.pose = { x: 0, y: 0, z: 10 }; f.pose = { x: 0, y: 0, z: 0 };
    const r = applyHit(shooter, f, 'body', 10_000);
    expect('dmg' in r && f.hp).toBe(75);
    expect(regen(f, 10_000 + REGEN_DELAY * 1000 - 1)).toBe(75);          // still waiting
    expect(regen(f, 10_000 + (REGEN_DELAY + 1) * 1000)).toBe(75 + REGEN_RATE);
    expect(regen(f, 10_000 + (REGEN_DELAY + 3) * 1000)).toBe(75 + 3 * REGEN_RATE);
    expect(regen(f, 10_000 + 600_000)).toBe(MAX_HP);                     // capped at full
    expect(regen(f, 10_000 + 900_000)).toBe(MAX_HP);
  });

  it('a new hit restarts the wait, and the dead do not regenerate', () => {
    const f = newFighter(0);
    const shooter = newFighter(0);
    shooter.pose = { x: 0, y: 0, z: 10 }; f.pose = { x: 0, y: 0, z: 0 };
    applyHit(shooter, f, 'body', 0);
    expect(regen(f, (REGEN_DELAY + 2) * 1000)).toBeGreaterThan(75);       // healing
    applyHit(shooter, f, 'legs', (REGEN_DELAY + 2) * 1000);              // hit again mid-heal
    const hp = f.hp;
    expect(regen(f, (REGEN_DELAY + 2) * 1000 + REGEN_DELAY * 1000 - 1)).toBe(hp);
    f.hp = 0; f.deadAt = 50_000;
    expect(regen(f, 500_000)).toBe(0);
  });
});
