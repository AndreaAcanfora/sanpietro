import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { swell } from '../src/water';
import { BONES, extraClips } from '../src/anims';
import { rig } from './rig';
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
  const world = (o: THREE.Object3D, n: string) => new THREE.Vector3().setFromMatrixPosition(o.getObjectByName(n)!.matrixWorld);
  const pose = (name: string, t = 0) => {
    const m = rig(), clips = extraClips(m), mixer = new THREE.AnimationMixer(m);
    mixer.clipAction(clips.find((c) => c.name === name)!).play();
    mixer.setTime(t); m.updateMatrixWorld(true);
    return m;
  };

  it('every clip moves every bone, with finite values', () => {
    const clips = extraClips(rig());
    expect(clips.map((c) => c.name).sort()).toEqual(['bike_unstand', 'car_close', 'car_close_r', 'car_enter', 'car_enter_r', 'car_hotwire', 'car_open',
      'car_open_r', 'car_sit', 'car_sit_r', 'car_slide', 'car_smash', 'car_smash_r', 'die', 'dive', 'emote_bench', 'emote_bench_hold', 'emote_dance', 'emote_hammer', 'emote_hang', 'emote_pedal', 'emote_point', 'emote_pullup', 'emote_sit', 'emote_sit_ground', 'emote_squat', 'emote_unrack', 'emote_wave', 'fall', 'knock', 'land', 'moto_key', 'moto_mount', 'moto_passenger', 'moto_ride', 'rise',
      'scooter_key', 'scooter_mount', 'scooter_passenger', 'scooter_ride', 'sup_lie', 'sup_sit', 'sup_stand', 'swim', 'tread']);
    for (const c of clips) {
      expect(c.tracks.filter((t) => t.name.endsWith('.quaternion'))).toHaveLength(BONES.length);
      for (const t of c.tracks) expect([...t.values].every(Number.isFinite)).toBe(true);
    }
  });

  it('at the wheel the knees are ahead of the hips and up near their height; hot-wiring bends down to the column', () => {
    const s = pose('car_sit', 0.5);
    const hips = world(s, 'Hips'), knee = world(s, 'LeftLeg'), foot = world(s, 'LeftFoot');
    expect(knee.z - hips.z).toBeGreaterThan(0.3);
    expect(Math.abs(knee.y - hips.y)).toBeLessThan(0.2);
    expect(foot.y).toBeLessThan(knee.y - 0.25);
    const h = pose('car_hotwire', 1.2);
    expect(world(h, 'Head').z - world(h, 'Hips').z).toBeGreaterThan(world(s, 'Head').z - world(s, 'Hips').z + 0.1);
  });

  it("the passenger's side clips are the mirror images: the left hand where the right one was, x reversed", () => {
    for (const [name, t] of [['car_open', 0.6], ['car_smash', 0.45], ['car_close', 0.3], ['car_enter', 0.85]] as const) {
      const a = pose(name, t), b = pose(`${name}_r`, t);
      for (const [x, y] of [['RightHand', 'LeftHand'], ['LeftHand', 'RightHand'], ['Head', 'Head'], ['LeftFoot', 'RightFoot']]) {
        const p = world(a, x), q = world(b, y);
        expect(Math.hypot(p.x + q.x, p.y - q.y, p.z - q.z)).toBeLessThan(0.03);
      }
    }
  });

  it("sliding over to the driver's seat leans left and draws the knees up", () => {
    const s = pose('car_sit', 0.5), o = pose('car_slide', 0.75);
    expect(world(o, 'LeftLeg').y - world(o, 'Hips').y).toBeGreaterThan(world(s, 'LeftLeg').y - world(s, 'Hips').y + 0.05);
    expect(world(o, 'Head').x - world(o, 'Hips').x).toBeGreaterThan(world(s, 'Head').x - world(s, 'Hips').x + 0.03);
  });

  it('swimming lies face down with the head forward; treading stays upright', () => {
    const s = pose('swim', 0.3);
    const hips = world(s, 'Hips'), head = world(s, 'Head');
    expect(head.z - hips.z).toBeGreaterThan(0.4);               // the head is ahead (+z), not above
    expect(Math.abs(head.y - hips.y)).toBeLessThan(0.25);
    const t = pose('tread', 0.3);
    expect(world(t, 'Head').y - world(t, 'Hips').y).toBeGreaterThan(0.4);
  });

  it('the emotes: a hand up waving, an arm ahead pointing, hips down sitting, the dance moving', () => {
    const w = pose('emote_wave', 0.8);
    expect(world(w, 'LeftHand').y).toBeGreaterThan(world(w, 'Head').y);          // the waving hand above the head
    expect(world(w, 'RightHand').y).toBeLessThan(world(w, 'Hips').y);            // the other arm hangs
    const w2 = pose('emote_wave', 1.05);
    expect(Math.abs(world(w2, 'LeftHand').x - world(w, 'LeftHand').x)).toBeGreaterThan(0.05);   // and it swings
    const pt = pose('emote_point', 0.9);
    expect(world(pt, 'LeftHand').z - world(pt, 'LeftArm').z).toBeGreaterThan(0.3);   // ahead of the shoulder...
    expect(Math.abs(world(pt, 'LeftHand').y - world(pt, 'LeftArm').y)).toBeLessThan(0.12);   // ...at its height
    const bench = pose('emote_sit', 0.79), floor = pose('emote_sit_ground', 0.79);   // the Animator clamps the last key
    expect(world(bench, 'Hips').y).toBeCloseTo(0.95 - 0.42, 1);
    expect(world(bench, 'LeftLeg').z - world(bench, 'Hips').z).toBeGreaterThan(0.3);   // knees ahead, as on a bench
    expect(world(floor, 'Hips').y).toBeCloseTo(0.95 - 0.72, 1);
    expect(Math.abs(world(floor, 'LeftFoot').x)).toBeLessThan(0.35);             // the crossed feet stay near the middle
    const d0 = pose('emote_dance', 0.3), d1 = pose('emote_dance', 1.5);
    expect(world(d1, 'LeftHand').y - world(d0, 'LeftHand').y).toBeGreaterThan(0.2);   // the arms alternate
    expect(world(d0, 'RightHand').y - world(d1, 'RightHand').y).toBeGreaterThan(0.2);
    // bench press: supine (head behind the hips, chest up), hands above the chest at the top
    // and lower, elbows out, at the bottom of the repetition
    const bpTop = pose('emote_bench', 0.01), bpBot = pose('emote_bench', 1.0);
    expect(world(bpTop, 'Head').z).toBeLessThan(world(bpTop, 'Hips').z - 0.4);   // lying back
    expect(Math.abs(world(bpTop, 'Head').y - world(bpTop, 'Hips').y)).toBeLessThan(0.25);
    expect(world(bpTop, 'LeftHand').y).toBeGreaterThan(world(bpTop, 'Hips').y + 0.35);   // bar up
    expect(world(bpBot, 'LeftHand').y).toBeLessThan(world(bpTop, 'LeftHand').y - 0.15);   // bar to chest
    expect(Math.abs(world(bpBot, 'LeftForeArm').x)).toBeGreaterThan(Math.abs(world(bpBot, 'LeftArm').x));   // elbows out
    // body static through the rep, only the arms move (Danilo): head/hips/feet identical
    // top and bottom, back flat (head level with hips), elbows descend downwards to the ribs
    for (const bone of ['Hips', 'Head', 'LeftFoot', 'RightFoot']) {
      const a = world(bpTop, bone), b = world(bpBot, bone);
      expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.01);
    }
    expect(world(bpBot, 'LeftForeArm').y).toBeLessThan(world(bpTop, 'LeftForeArm').y - 0.25);   // elbows down
    expect(world(bpBot, 'LeftForeArm').y).toBeLessThan(world(bpBot, 'LeftArm').y);              // below the shoulder
    expect(world(bpTop, 'LeftForeArm').y).toBeGreaterThan(world(bpTop, 'LeftArm').y + 0.15);    // extended up at the top
    // pull-up: elbows travel down towards the ribs, not flaring out sideways (Danilo)
    const hang = pose('emote_hang', 0.44), top = pose('emote_pullup', 0.9);
    expect(world(top, 'LeftForeArm').y).toBeLessThan(world(hang, 'LeftForeArm').y);
    expect(Math.abs(world(top, 'LeftForeArm').x - world(top, 'LeftArm').x)).toBeLessThan(0.3);
  });

  it('the jump lifts a knee forward; landing crouches', () => {
    const r = pose('rise', 0.1);
    expect(world(r, 'LeftLeg').z - world(r, 'LeftUpLeg').z).toBeGreaterThan(0.25);
    const l = pose('land', 0.1);
    expect(world(l, 'Hips').y).toBeLessThan(0.75);
  });
});
