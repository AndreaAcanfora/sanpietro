import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { extraClips, gripMatrix, restOf, type Moves } from './anims';
import { rigFingers, type HandRig } from './fingers';
import { holding, solveGrip } from './hold';

/**
 * The characters a player can be (client/public/characters, sources in SOURCES.md): chosen at the first start,
 * kept in the browser (localStorage), shown to the other players. Every model has the same 24-bone rig and the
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
];
export const DEFAULT_CHARACTER = CHARACTERS[0].id;
const KEY = 'sanpietro-character';

/** the character with this id; unknown ids (an old or tampered value, another player's newer client) get the default */
export function characterById(id: string | null | undefined): CharacterDef {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}
/** the id chosen on this device, or null if the player has not chosen yet */
export function storedCharacter(storage: Pick<Storage, 'getItem'> = localStorage): string | null {
  const id = storage.getItem(KEY);
  return CHARACTERS.some((c) => c.id === id) ? id : null;
}
export function storeCharacter(id: string, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(KEY, characterById(id).id);
}
export const characterUrl = (file: string) => `${import.meta.env.BASE_URL}characters/${file}`;
export const characterThumb = (c: CharacterDef) => characterUrl(`${c.id}.jpg`);

/** a loaded character: the model (clone it to use it), its clips by name (walk and run of the model, idle from
 * the walk, the others made in anims.ts), the ground speed of walk and run (m/s), its rest pose and where the
 * pistol sits in its right hand */
export interface CharacterTemplate extends Moves { scene: THREE.Object3D; grip?: THREE.Matrix4; hands?: Partial<Record<'Left' | 'Right', HandRig>> }
const cache = new Map<string, Promise<CharacterTemplate>>();
/** load a character model once (ours and the other players' share it) */
export function loadTemplate(url: string): Promise<CharacterTemplate> {
  let p = cache.get(url);
  if (!p) {
    p = new GLTFLoader().loadAsync(url).then((g) => {
      const model = g.scene;
      model.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; } });
      const clips: Record<string, THREE.AnimationClip> = {};
      const hands = rigFingers(model);                                // finger bones, from the shape of the hands
      model.updateMatrixWorld(true);
      const rh = model.getObjectByName('RightHand');
      const solved = hands.Right && rh ? solveGrip(hands.Right, hands.Left, 1 / rh.getWorldScale(new THREE.Vector3()).x) : undefined;
      const rest = restOf(model);                                     // before any clip plays
      for (const c of extraClips(model)) clips[c.name] = c;
      const fixed = rh ? gripMatrix(model, rest) : undefined;          // the pistol fixed in the hand, as the arm poses aim it
      const hold = solved && fixed ? holding(hands, solved, fixed) : undefined;
      const grip = solved?.gun ?? fixed;
      const mixer = new THREE.AnimationMixer(model);
      const clip = (n: string) => g.animations.find((a) => a.name.toLowerCase().includes(n));
      const walk = clip('walk'), run = clip('run');
      const t: CharacterTemplate = { scene: model, clips, walkSpeed: 1.4, runSpeed: 4.5, rest, grip, hands, hold };
      if (walk) { t.walkSpeed = groundSpeed(model, walk, mixer) || t.walkSpeed; clips.walk = walk; clips.idle = idleClip(model, walk, mixer); }
      if (run) { t.runSpeed = groundSpeed(model, run, mixer) || t.runSpeed; clips.run = run; }
      mixer.stopAllAction();
      return t;
    });
    p.catch(() => cache.delete(url));     // try again next time
    cache.set(url, p);
  }
  return p;
}

/** ground speed of an in-place locomotion clip: how fast a planted foot slides back (m/s) */
function groundSpeed(model: THREE.Object3D, clip: THREE.AnimationClip, mixer: THREE.AnimationMixer): number {
  const foot = model.getObjectByName('LeftFoot') ?? model.getObjectByName('mixamorigLeftFoot');
  if (!foot) return 0;
  const a = mixer.clipAction(clip); a.play();
  const zs: number[] = [], ys: number[] = [];
  const n = 40, w = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    mixer.setTime((clip.duration * i) / n);
    model.updateMatrixWorld(true);
    foot.getWorldPosition(w); zs.push(w.z); ys.push(w.y);
  }
  a.stop(); mixer.setTime(0);
  const minY = Math.min(...ys);
  let best = 0;                                      // fastest backward motion while the foot is near the ground
  for (let i = 1; i <= n; i++) {
    if (ys[i] - minY < 0.04) best = Math.max(best, Math.abs(zs[i] - zs[i - 1]) / (clip.duration / n));
  }
  return best;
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
