import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { swell } from '../src/water';
import { BONES, extraClips } from '../src/anims';
import type { Player as PlayerT } from '../src/player';

// Player listens to the keyboard and the pointer lock: a minimal window and document for node
const g = globalThis as Record<string, unknown>;
g.addEventListener ??= () => {};
g.document ??= { addEventListener: () => {}, pointerLockElement: null };
let Player: typeof PlayerT, Mode: typeof import('../src/player').Mode;
beforeAll(async () => ({ Player, Mode } = await import('../src/player')));

/** a beach: land west of x = 0 (1 m high), the sea floor going down 1 m every 5 m east of it, a 5 m cliff at x = -40 */
const ground = { heightAt: (x: number) => (x < -40 ? 5 : x < 0 ? 1 : -x / 5) };
const make = (x: number, y?: number) => {
  const p = new Player(new THREE.PerspectiveCamera(), ground, {} as HTMLElement);
  p.place(x, 0, Math.PI / 2, y);       // yaw pi/2: looking west, towards the beach
  return p;
};
const run = (p: PlayerT, s: number, keys: string[] = []) => {
  keys.forEach((k) => p.press(k, true));
  for (let i = 0; i < s * 30; i++) p.update(1 / 30);
  keys.forEach((k) => p.press(k, false));
};

describe('the sea', () => {
  it('the swell moves, the same for everybody, and is flat on the beach', () => {
    expect(swell(10, 20, 3, 20)).not.toBeCloseTo(swell(10, 20, 4, 20), 3);
    expect(swell(10, 20, 3, 20)).toBe(swell(10, 20, 3, 20));
    expect(swell(10, 20, 3, 0.1)).toBeCloseTo(0, 9);
    for (let t = 0; t < 20; t += 0.7) expect(Math.abs(swell(t * 13, t * 7, t, 20))).toBeLessThan(0.25);
  });
});

describe('swimming', () => {
  it('in deep water it floats at the surface, in shallow water it stands', () => {
    const deep = make(30);                          // 6 m deep
    expect(deep.mode).toBe(Mode.Swim);
    run(deep, 1);
    expect(deep.pos.y).toBeCloseTo(0.25, 1);
    const shallow = make(3);                        // 0.6 m deep
    run(shallow, 1);
    expect(shallow.mode).toBe(Mode.Ground);
    expect(shallow.pos.y).toBeCloseTo(-0.6 + 1.7, 1);
  });

  it('dives with C, stays above the sea floor and floats back up', () => {
    const p = make(30);
    run(p, 3, ['KeyC']);
    expect(p.mode).toBe(Mode.Dive);
    expect(p.pos.y).toBeLessThan(-3);
    expect(p.pos.y).toBeGreaterThanOrEqual(-6 + 0.45 - 1e-6);
    run(p, 20);
    expect(p.mode).toBe(Mode.Swim);
    expect(p.pos.y).toBeCloseTo(0.25, 1);
  });

  it('a jump from high up goes under the water first', () => {
    const p = make(30, 8);
    run(p, 0.5);
    expect(p.mode).toBe(Mode.Air);
    run(p, 1.2);
    expect(p.mode).toBe(Mode.Dive);
    expect(p.pos.y).toBeLessThan(-0.3);
  });

  it('swims to the beach and walks out; a cliff stops it', () => {
    const p = make(30);
    run(p, 25, ['KeyW']);                           // towards the beach, then on the sand
    expect(p.mode).toBe(Mode.Ground);
    expect(p.pos.x).toBeLessThan(0);
    const q = make(-30, 2.7);                       // on land, walking west to the 5 m cliff
    run(q, 20, ['KeyW']);
    expect(q.pos.x).toBeLessThan(-40);              // walkers climb terrain (it is a height field)...
    // ...but a swimmer at the foot of a quay more than 1.6 m high cannot climb it
    const high = { heightAt: (x: number) => (x < 10 ? 2.5 : -4) };
    const sw = new Player(new THREE.PerspectiveCamera(), high, {} as HTMLElement);
    sw.place(14, 0, Math.PI / 2);
    run(sw, 6, ['KeyW']);
    expect(sw.mode).toBe(Mode.Swim);
    expect(sw.pos.x).toBeGreaterThan(10);
  });
});

describe('animations made in code', () => {
  /** a rig with the bone names of the characters: standing, 1.7 m, arms hanging in an A-pose */
  function rig(): THREE.Object3D {
    const root = new THREE.Group();
    const at: Record<string, [string | null, number, number, number]> = {
      Hips: [null, 0, 0.95, 0], Spine02: ['Hips', 0, 0.1, 0], Spine01: ['Spine02', 0, 0.12, 0], Spine: ['Spine01', 0, 0.12, 0],
      neck: ['Spine', 0, 0.2, 0], Head: ['neck', 0, 0.1, 0],
      LeftShoulder: ['Spine', 0.05, 0.15, 0], LeftArm: ['LeftShoulder', 0.12, 0, 0], LeftForeArm: ['LeftArm', 0.18, -0.18, 0], LeftHand: ['LeftForeArm', 0.17, -0.17, 0],
      RightShoulder: ['Spine', -0.05, 0.15, 0], RightArm: ['RightShoulder', -0.12, 0, 0], RightForeArm: ['RightArm', -0.18, -0.18, 0], RightHand: ['RightForeArm', -0.17, -0.17, 0],
      LeftUpLeg: ['Hips', 0.09, -0.05, 0], LeftLeg: ['LeftUpLeg', 0, -0.43, 0], LeftFoot: ['LeftLeg', 0, -0.42, 0], LeftToeBase: ['LeftFoot', 0, -0.05, 0.12],
      RightUpLeg: ['Hips', -0.09, -0.05, 0], RightLeg: ['RightUpLeg', 0, -0.43, 0], RightFoot: ['RightLeg', 0, -0.42, 0], RightToeBase: ['RightFoot', 0, -0.05, 0.12],
    };
    const bones = new Map<string, THREE.Bone>();
    for (const [name, [parent, x, y, z]] of Object.entries(at)) {
      const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z);
      (parent ? bones.get(parent)! : root).add(b); bones.set(name, b);
    }
    return root;
  }
  const world = (o: THREE.Object3D, n: string) => new THREE.Vector3().setFromMatrixPosition(o.getObjectByName(n)!.matrixWorld);
  const pose = (name: string, t = 0) => {
    const m = rig(), clips = extraClips(m), mixer = new THREE.AnimationMixer(m);
    mixer.clipAction(clips.find((c) => c.name === name)!).play();
    mixer.setTime(t); m.updateMatrixWorld(true);
    return m;
  };

  it('every clip moves every bone, with finite values', () => {
    const clips = extraClips(rig());
    expect(clips.map((c) => c.name).sort()).toEqual(['dive', 'fall', 'land', 'rise', 'swim', 'tread']);
    for (const c of clips) {
      expect(c.tracks.filter((t) => t.name.endsWith('.quaternion'))).toHaveLength(BONES.length);
      for (const t of c.tracks) expect([...t.values].every(Number.isFinite)).toBe(true);
    }
  });

  it('swimming lies face down with the head forward; treading stays upright', () => {
    const s = pose('swim', 0.3);
    const hips = world(s, 'Hips'), head = world(s, 'Head');
    expect(head.z - hips.z).toBeGreaterThan(0.4);               // the head is ahead (+z), not above
    expect(Math.abs(head.y - hips.y)).toBeLessThan(0.25);
    const t = pose('tread', 0.3);
    expect(world(t, 'Head').y - world(t, 'Hips').y).toBeGreaterThan(0.4);
  });

  it('the jump lifts a knee forward; landing crouches', () => {
    const r = pose('rise', 0.1);
    expect(world(r, 'LeftLeg').z - world(r, 'LeftUpLeg').z).toBeGreaterThan(0.25);
    const l = pose('land', 0.1);
    expect(world(l, 'Hips').y).toBeLessThan(0.75);
  });
});
