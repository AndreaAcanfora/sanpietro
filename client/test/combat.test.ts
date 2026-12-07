import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  applyHit, canRespawn, canShoot, damageFor, FIRE_GAP, hitPlayer, MAG, MAX_HP, newFighter, pickSpawn, Pistol, PROTECT,
  RANGE, RELOAD, RESPAWN_DELAY, respawn, SPAWNS,
} from '../src/combat';
import { Animator, extraClips, gripMatrix, legTurn, restOf } from '../src/anims';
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
