import * as THREE from 'three';
import { gltfLoader } from './gltf';
import { extraClips, gripMatrix, restOf, type Moves } from './anims';
import { rigFingers, type HandRig } from './fingers';
import { holding, solveGrip } from './hold';

/**
 * The characters a player can be (client/public/characters, sources in SOURCES.md): chosen on the start screen
 * (start.ts, kept with the name in profile.ts), shown to the other players. Every model has the same 24-bone rig and the
 * clips "walk" and "run"; `lite` is the phone version (scripts/optimize_glb.py), `hd` the desktop one.
 */
export interface CharacterDef { id: string; name: string; lite: string; hd: string; source: string }
export const CHARACTERS: CharacterDef[] = [
  { id: 'bagnante', name: 'Bagnante', lite: 'player.glb', hd: 'player_hd.glb', source: 'Woman Base Mesh' },
  { id: 'pescatore', name: 'Pescatore', lite: 'pescatore.glb', hd: 'pescatore_hd.glb', source: 'Fisherman' },
  { id: 'ragazzo', name: 'Ragazzo', lite: 'ragazzo.glb', hd: 'ragazzo_hd.glb', source: 'Man in T-Shirt' },
  { id: 'manager', name: 'Manager', lite: 'manager.glb', hd: 'manager_hd.glb', source: 'Business Woman' },
  { id: 'escursionista', name: 'Escursionista', lite: 'escursionista.glb', hd: 'escursionista_hd.glb', source: 'Hiker' },
  { id: 'meccanica', name: 'Meccanica', lite: 'meccanica.glb', hd: 'meccanica_hd.glb', source: 'Female Mechanic' },
  { id: 'cittadino', name: 'Cittadino', lite: 'cittadino.glb', hd: 'cittadino_hd.glb', source: 'Andrea' },
];
export const DEFAULT_CHARACTER = CHARACTERS[0].id;

/** the character with this id; unknown ids (an old or tampered value, another player's newer client) get the default */
export function characterById(id: string | null | undefined): CharacterDef {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}
export const characterUrl = (file: string) => `${import.meta.env.BASE_URL}characters/${file}`;
export const characterThumb = (c: CharacterDef) => characterUrl(`${c.id}.jpg`);

/** a loaded character: the model (clone it to use it), its clips by name (walk and run of the model, idle from
 * the walk, the others made in anims.ts), the ground speed of walk and run (m/s), its rest pose and where the
 * pistol sits in its right hand */
export interface CharacterTemplate extends Moves {
  scene: THREE.Object3D; grip?: THREE.Matrix4; hands?: Partial<Record<'Left' | 'Right', HandRig>>;
  /** where the hips are standing at rest (m; x left, y up from the feet, z forward): seating the body in a car */
  hips: [number, number, number];
}
const cache = new Map<string, Promise<CharacterTemplate>>();
/** load a character model once (ours and the other players' share it) */
export function loadTemplate(url: string): Promise<CharacterTemplate> {
  let p = cache.get(url);
  if (!p) {
    p = gltfLoader().loadAsync(url).then((g) => {
      const model = g.scene;
      model.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; } });
      const clips: Record<string, THREE.AnimationClip> = {};
      const hands = rigFingers(model);                                // finger bones, from the shape of the hands
      model.updateMatrixWorld(true);
      const rh = model.getObjectByName('RightHand');
      const solved = hands.Right && rh ? solveGrip(hands.Right, hands.Left, 1 / rh.getWorldScale(new THREE.Vector3()).x) : undefined;
      const rest = restOf(model);                                     // before any clip plays
      const hp = model.getObjectByName('Hips')?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3(0, 0.95, 0);
      for (const c of extraClips(model)) clips[c.name] = c;
      const fixed = rh ? gripMatrix(model, rest) : undefined;          // the pistol fixed in the hand, as the arm poses aim it
      const hold = solved && fixed ? holding(hands, solved, fixed) : undefined;
      const grip = solved?.gun ?? fixed;
      const mixer = new THREE.AnimationMixer(model);
      const clip = (n: string) => g.animations.find((a) => a.name.toLowerCase().includes(n));
      const walk = clip('walk'), run = clip('run');
      const t: CharacterTemplate = { scene: model, clips, walkSpeed: 1.4, runSpeed: 4.5, rest, grip, hands, hold, hips: [hp.x, hp.y, hp.z] };
      if (walk) {
        const g = clipGait(model, walk, mixer);
        t.walkSpeed = g.speed || t.walkSpeed; t.walkPhase = g.phase; clips.walk = walk; clips.idle = idleClip(model, walk, mixer);
      }
      if (run) { const g = clipGait(model, run, mixer); t.runSpeed = g.speed || t.runSpeed; t.runPhase = g.phase; clips.run = run; }
      mixer.stopAllAction();
      return t;
    });
    p.catch(() => cache.delete(url));     // try again next time
    cache.set(url, p);
  }
  return p;
}

/**
 * An in-place locomotion clip's gait (the left foot sampled over one cycle): its ground speed, how fast the planted
 * foot moves back (m/s), and its phase, where in the cycle (0..1) that foot lands (furthest forward).
 */
export function clipGait(model: THREE.Object3D, clip: THREE.AnimationClip, mixer: THREE.AnimationMixer): { speed: number; phase: number } {
  const foot = model.getObjectByName('LeftFoot') ?? model.getObjectByName('mixamorigLeftFoot');
  if (!foot) return { speed: 0, phase: 0 };
  const a = mixer.clipAction(clip); a.play();
  const zs: number[] = [], ys: number[] = [];
  const n = 120, w = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    mixer.setTime((clip.duration * i) / n);
    model.updateMatrixWorld(true);
    foot.getWorldPosition(w); zs.push(w.z); ys.push(w.y);
  }
  a.stop(); mixer.setTime(0);
  return { speed: stanceSpeed(zs, ys, clip.duration / n), phase: zs.indexOf(Math.max(...zs)) / n };
}

/**
 * How fast a foot moves back while it is planted (within 1.5 cm of its lowest), from its positions over one cycle
 * (forward z, height y) every dt seconds: the median of those speeds. (The fastest, as it was, caught the foot
 * lifting off and set the walk at 3.1 m/s for steps that cover 1.4: the feet slid more than half the way.)
 */
export function stanceSpeed(zs: number[], ys: number[], dt: number): number {
  const n = zs.length, minY = Math.min(...ys), v: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;                          // the cycle wraps
    if (ys[i] - minY < 0.015 && ys[j] - minY < 0.015) v.push((zs[i] - zs[j]) / dt);
  }
  if (!v.length) return 0;
  v.sort((a, b) => a - b);
  return Math.max(0, v[v.length >> 1]);
}

/** one-frame clip from the walk cycle where the feet are closest: a natural standing pose */
function idleClip(model: THREE.Object3D, walk: THREE.AnimationClip, mixer: THREE.AnimationMixer): THREE.AnimationClip {
  const l = model.getObjectByName('LeftFoot'), r = model.getObjectByName('RightFoot');
  let bestT = 0;
  if (l && r) {
    const a = mixer.clipAction(walk); a.play();
    let best = Infinity; const pl = new THREE.Vector3(), pr = new THREE.Vector3();
    for (let i = 0; i < 40; i++) {
      const t = (walk.duration * i) / 40;
      mixer.setTime(t); model.updateMatrixWorld(true);
      l.getWorldPosition(pl); r.getWorldPosition(pr);
      const d = Math.abs(pl.z - pr.z);
      if (d < best) { best = d; bestT = t; }
    }
    a.stop(); mixer.setTime(0);
  }
  const tracks = walk.tracks.map((tr) => {
    const v = (tr as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant();
    const val = Array.from(v.evaluate(bestT) as ArrayLike<number>);
    const T = tr.constructor as new (n: string, t: number[], v: number[]) => THREE.KeyframeTrack;
    return new T(tr.name, [0], val);
  });
  return new THREE.AnimationClip('idle', -1, tracks);
}
