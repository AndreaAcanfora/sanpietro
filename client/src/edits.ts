/**
 * Shared object edits: the state of the moved / removed / added objects of the island and the operations that
 * change it. The same code runs in the game and in the server (server/src/index.ts), so every client that applies
 * the same operations in the same order gets the same map.
 */
import { cleanStroke, invalidStroke, type Stroke } from './paint';
export type { Stroke };

export interface Pose { x: number; y: number; z: number; yaw: number }
/** a placed object; `src` is the key of the object it was duplicated from:
 * the copy is a clone of that object's own meshes (exact materials/colours),
 * not a fresh library copy of `asset` -- a model's white chair whose asset is
 * the black library chair duplicated black before this (owner 2026-12-14) */
export interface Added extends Pose { id: string; asset: string; src?: string }
export interface Edits { removed: string[]; moved: Record<string, Pose>; added: Added[]; paint: Stroke[] }

export type Op =
  | { k: 'move'; key: string; p: Pose }        // move an existing object (or an added one)
  | { k: 'unmove'; key: string }               // back to its original place
  | { k: 'remove'; key: string }               // delete an existing object (or an added one)
  | { k: 'restore'; key: string }              // undo a removal
  | { k: 'add'; a: Added }                     // place a new object
  | { k: 'paint'; s: Stroke }                  // one terrain-brush stroke (paint.ts, issue #337)
  | { k: 'unpaint'; id: string };              // take that stroke back out (undo)

/**
 * A lamp pole standing in the Corso Cavour carriageway / scooter bay in
 * front of Bar Napoleone-Partenope (owner photos 2026-12-13, cache cleared,
 * pole still there): every published source was audited clean -- model GLBs,
 * hero.json props, lamps.bin -- so a surviving pole can only arrive through
 * the shared editor state (an added/moved object, kept on the server and
 * immune to cache clearing) or an old hero release. Local frame of the
 * Partenope model (origin 3429.2,-721, yaw 1.23): lx along the frontage,
 * lz east from the facade; the kerb/scooter bay sits at lz ~13-19.
 */
/** the carriageway / scooter-bay rectangle itself, whatever stands in it */
export function napoleoneScooterBay(x: number, z: number): boolean {
  const dx = x - 3429.2, dz = z + 721.0;
  const lx = Math.cos(1.23) * dx - Math.sin(1.23) * dz;
  const lz = Math.sin(1.23) * dx + Math.cos(1.23) * dz;
  return lx > -48 && lx < 12 && lz > 11 && lz < 22;
}

export function napoleoneRoadLamp(asset: string, x: number, z: number): boolean {
  // 'lampione' is the island generated lamp's editor asset name; sign_* are
  // the other tall thin poles a shared-state edit can stand in the bay
  if (!asset.startsWith('lamp_') && asset !== 'lampione' && !asset.startsWith('sign_')) return false;
  return napoleoneScooterBay(x, z);
}

/**
 * The keep-right sign pole and the yellow-black striped kerb arc standing at
 * the OLD south nose of the Napoleone spartitraffico (owner photo 2026-12-18,
 * after the island was shortened to his red lines): both are shared-editor
 * additions at (3435.9, -670.2) / (3436.5, -671.4) -- five copies of the sign
 * stacked on the same spot -- so they stayed behind in the carriageway when
 * the island moved. The sign belongs on the new south (left) nose, just
 * inside its tip at (3438.6, -676.2) on the island top; the old striped arc
 * goes (the shortened island already carries its own striped nose), and so
 * do the stacked duplicate signs. Anything the owner later moves away from
 * the old nose is left alone.
 */
export function medianNoseAdded(added: Added[]): Added[] {
  const atOldNose = (a: Added) => Math.hypot(a.x - 3436.2, a.z + 670.8) < 3;
  let signPlaced = false;
  const out: Added[] = [];
  for (const a of added) {
    if (a.asset === 'kerb_nose_striped' && atOldNose(a)) continue;
    if (a.asset === 'sign_keep_right' && atOldNose(a)) {
      if (signPlaced) continue;
      signPlaced = true;
      out.push({ ...a, x: 3438.56, y: 1.03, z: -676.2 });
      continue;
    }
    out.push(a);
  }
  return out;
}

/**
 * The Stella Maris statue and the railings/bollards the owner placed along the
 * south side of her square and the north edge of the ferry apron (shared-editor
 * additions): on 2026-12-18 he moved that side, the statue and the whole ferry
 * walkway (passerella del traghetto) twice by 2 m to the left/north, like the
 * lungomare ramp before them, so these additions shift by twice the same vector
 * along the kerb (+1.64, -3.66) or they would stay behind on the old line. Anything later
 * moved away from its old spot is left alone.
 */
const STATUE_SIDE_OLD: [string, number, number][] = [
  ['madonna_stella_maris', 3443.556, -654.848],
  ['railing_segment', 3439.452, -652.588],
  ['railing_segment', 3441.641, -651.605],
  ['railing_segment', 3443.83, -650.622],
  ['bollard_ornate', 3446.023, -649.597],
  ['railing_segment', 3452.597, -646.708],
  ['bollard_ornate', 3454.741, -645.596],
];
export function statueSideAdded(added: Added[]): Added[] {
  return added.map((a) => STATUE_SIDE_OLD.some(([asset, x, z]) =>
    a.asset === asset && Math.hypot(a.x - x, a.z - z) < 1.5)
    ? { ...a, x: +(a.x + 1.64).toFixed(3), z: +(a.z - 3.66).toFixed(3) }
    : a);
}

export const emptyEdits = (): Edits => ({ removed: [], moved: {}, added: [], paint: [] });

const KEY = /^[\w:.,\-]{1,80}$/;
const ASSET = /^[a-z0-9_]{1,40}$/;
const num = (v: unknown, lim: number) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= lim;
const pose = (p: unknown): p is Pose => {
  const q = p as Pose;
  return !!q && num(q.x, 30000) && num(q.y, 2000) && num(q.z, 30000) && num(q.yaw, 1000);
};

/** null if the operation is well formed, else the reason (the server refuses it) */
export function invalid(op: unknown): string | null {
  const o = op as Op;
  if (!o || typeof o !== 'object') return 'not an object';
  switch (o.k) {
    case 'move': return KEY.test(o.key) && pose(o.p) ? null : 'bad move';
    case 'unmove': case 'remove': case 'restore': return KEY.test(o.key) ? null : 'bad key';
    case 'add': return o.a && KEY.test(o.a.id) && o.a.id.startsWith('new:') && ASSET.test(o.a.asset) && pose(o.a)
      && (o.a.src === undefined || KEY.test(o.a.src)) ? null : 'bad add';
    case 'paint': return invalidStroke(o.s);
    case 'unpaint': return /^paint:[\w-]{1,40}$/.test(o.id ?? '') ? null : 'bad unpaint';
    default: return 'unknown op';
  }
}

const clean = (p: Pose): Pose => ({ x: +p.x.toFixed(3), y: +p.y.toFixed(3), z: +p.z.toFixed(3), yaw: +p.yaw.toFixed(4) });

/** apply one operation (mutates and returns `e`) */
export function applyOp(e: Edits, op: Op): Edits {
  switch (op.k) {
    case 'move': {
      const a = e.added.find((x) => x.id === op.key);
      if (a) Object.assign(a, clean(op.p)); else e.moved[op.key] = clean(op.p);
      break;
    }
    case 'unmove': delete e.moved[op.key]; break;
    case 'remove':
      if (op.key.startsWith('new:')) e.added = e.added.filter((x) => x.id !== op.key);
      else if (!e.removed.includes(op.key)) e.removed.push(op.key);
      break;
    case 'restore': e.removed = e.removed.filter((k) => k !== op.key); break;
    case 'add':
      if (!e.added.some((x) => x.id === op.a.id)) e.added.push({ id: op.a.id, asset: op.a.asset, ...(op.a.src ? { src: op.a.src } : {}), ...clean(op.a) });
      break;
    case 'paint':
      e.paint ??= [];   // a state saved before the brush existed
      if (!e.paint.some((s) => s.id === op.s.id)) e.paint.push(cleanStroke(op.s));
      break;
    case 'unpaint':
      e.paint = (e.paint ?? []).filter((s) => s.id !== op.id);
      break;
  }
  return e;
}

/** the operation that undoes `op` on the state `before` it was applied */
export function inverse(before: Edits, op: Op): Op[] {
  switch (op.k) {
    case 'move': {
      const a = before.added.find((x) => x.id === op.key);
      if (a) return [{ k: 'move', key: op.key, p: { x: a.x, y: a.y, z: a.z, yaw: a.yaw } }];
      const m = before.moved[op.key];
      return [m ? { k: 'move', key: op.key, p: m } : { k: 'unmove', key: op.key }];
    }
    case 'unmove': { const m = before.moved[op.key]; return m ? [{ k: 'move', key: op.key, p: m }] : []; }
    case 'remove': {
      const a = before.added.find((x) => x.id === op.key);
      return a ? [{ k: 'add', a: { ...a } }] : [{ k: 'restore', key: op.key }];
    }
    case 'restore': return [{ k: 'remove', key: op.key }];
    case 'add': return [{ k: 'remove', key: op.a.id }];
    case 'paint': return [{ k: 'unpaint', id: op.s.id }];
    case 'unpaint': {
      const s = (before.paint ?? []).find((x) => x.id === op.id);
      return s ? [{ k: 'paint', s: { ...s, pts: [...s.pts] } }] : [];
    }
  }
}
