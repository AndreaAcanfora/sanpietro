import * as THREE from 'three';
import { LINKS, snapPose } from './snap';
import { boxSegments, type Circle, type Colliders, type Segment } from './colliders';
import { libraryAsset } from './props';
import { BASE, fetchJSON, worldUrl } from './world';
import { lampLight, type IslandLamps } from './daynight';
import type { Ground } from './player';
import { applyOp, emptyEdits, inverse, medianNoseAdded, napoleoneRoadLamp, napoleoneScooterBay, statueSideAdded, type Edits, type Op, type Pose } from './edits';
import { esc, type Carry, type Sync } from './sync';
import { buildCatalog, CATEGORIES, duplicatePose, filterCatalog, labelOf, type CatalogEntry, type CategoryId } from './editor-catalog';
import { assetThumb } from './editor-thumbs';
import type { TreeInstance, Trees } from './details';
import { BREAKABLES, type BreakableKind } from './breakable';
import type { TerrainBrush } from './brush';
import type { Stroke } from './paint';

/** One movable thing: a library asset (Object3D) or an island street lamp (instance of the lamp InstancedMesh). */
/** the posts ([u, w]) and walls ([u0, w0, u1, w1]) of open structures, in the model's frame */
const STRUCTURES: Record<string, { posts: [number, number][]; walls: [number, number, number, number][] }> = {
  // Bar Cipollina: posts at 0, 6, 9.2, 12.4 m, on the wall and at the front; glass on the two narrow bays and the end
  canopy_cipollina: {
    posts: [0, 6, 9.2, 12.4].flatMap((u) => [[u, 0.12], [u, 4.3]] as [number, number][]),
    walls: [[6, 4.3, 12.4, 4.3], [12.4, 0.2, 12.4, 4.3]],
  },
};

/** where a player sits on a bench or chair (emote): the seat's place, the way they face, where they stand up */
export interface SeatAnchor { x: number; y: number; z: number; heading: number; exitX: number; exitZ: number }
/** library seats: which way the sitter faces in the model's frame (+1: +z, -1: -z) and the places along it (u, metres) */
const SEAT_ASSETS: Record<string, { facing: 1 | -1; slots: number[] }> = {
  chair_resin_black: { facing: 1, slots: [0] },
  chair_resin_beige: { facing: 1, slots: [0] },
  bench_black_metal: { facing: 1, slots: [-0.45, 0.45] },
  cafe_chair: { facing: -1, slots: [0] },
  cafe_chair_rattan: { facing: -1, slots: [0] },
  cafe_chair_wood: { facing: -1, slots: [0] },
  bench_lungomare: { facing: -1, slots: [-0.5, 0, 0.5] },
  sedia_napoleone: { facing: -1, slots: [0] },
};

interface Item {
  key: string;
  asset: string;
  obj?: THREE.Object3D;
  lamp?: number;                       // instance index in IslandLamps
  tree?: TreeInstance;                 // a generated tree/shrub instance (instanced; pose in the shared edits)
  fixed?: string;                      // deliberately not editable: the reason shown instead of silence (#310)
  local?: THREE.Box3;                  // the object's bounds in its own frame (for its collider)
  orig: { x: number; y: number; z: number; yaw: number };
  added?: boolean;
  /** knocked over by a car (#342): fall direction and tilt from upright */
  tilt?: { dx: number; dz: number; angle: number };
}

/** one breakable thing near a car (#342), as breakables.ts sees it */
export interface BreakableItem {
  key: string; kind: BreakableKind; asset: string;
  x: number; y: number; z: number; yaw: number;
  height: number; radius: number;
}

/** which editor assets fall when a car hits them (#342): road signs, lamp
 * posts (not wall lanterns or hanging lamps) and small trees. The island's
 * generated black poles are 'lampione'. Height is judged on the object. */
export function breakableKind(asset: string): BreakableKind | undefined {
  if (asset.startsWith('sign_') && asset !== 'sign_cipollina') return 'sign';
  if (asset === 'lampione' || asset === 'lamp_lungomare_double' || asset === 'lamp_lungomare_swan'
    || asset === 'lamp_piazza_four' || asset === 'lamp_quay_lantern' || asset === 'lamp_double_bell_grey'
    || asset === 'lamp_three_lanterns') return 'lamp';
  if (asset === 'albero_eroe' || asset === 'olivo_lungomare' || asset === 'ficus_lungomare') return 'tree';
  return undefined;
}
const STORE = 'sanpietro-edits-v1';
const NAME = 'sanpietro-name';
const DEV = 'sanpietro-device';
const empty = emptyEdits;

/**
 * Object editor: in edit mode (E, or ✎ on phones) the nearest object in front of the player is highlighted; it can be picked up
 * and put down elsewhere (click / ✋), turned (Q R / ⟲ ⟳), deleted (X / 🗑), duplicated beside itself
 * (⧉ / Ctrl+D), and new objects of every library asset can be placed from a Minecraft-style inventory
 * (N or ＋: preview picture, sections, search; the mouse wheel still changes type while placing). Ctrl+Z undoes. Edits are kept in the browser
 * (localStorage) and can be exported as JSON. Objects are picked by walking up to them, carried in front of the player. Lamps keep working after being moved or added.
 */
export class Editor {
  group = new THREE.Group();          // added objects
  active = false;
  /** main.ts: E is not the editor's while talking to Paolino (E opens his race panel there) */
  canToggle?: () => boolean;
  /** main.ts: the inventory frees the pointer to click a tile; that is not a pause, and
   * closing it back into the game locks the pointer again (like Paolino's panel) */
  onInventoryChange?: (open: boolean) => void;
  inventoryOpen = false;
  private items = new Map<string, Item>();
  private edits: Edits = empty();
  private undo: Op[][] = [];
  private redo: Op[][] = [];
  /** main.ts: edits changed (NPC bar seats must not use a removed/moved chair) */
  onEditsChanged?: () => void;
  /** the terrain brush (brush.ts, issue #337), attached by main.ts */
  brush?: TerrainBrush;
  /** main.ts: the painted ground changed (state, own or remote op) */
  onPaint?: (strokes: Stroke[], op?: Op) => void;
  /** shared map: when set, every change goes to the server and the others' changes arrive here */
  private sync?: Sync;
  private status = '';
  private catalog: CatalogEntry[] = [];
  private invCategory: CategoryId | 'tutte' = 'tutte';
  private invQuery = '';
  private invEl?: HTMLDivElement;
  private target?: Item;
  private carried?: Item;
  private placing?: { asset: string; obj?: THREE.Object3D; loading?: boolean };
  private box = new THREE.Box3Helper(new THREE.Box3(), 0xffd34d);
  private ui: HTMLDivElement;

  private carryYaw = 0;                // yaw of the carried object relative to the character's heading
  /** where the player stands and faces (character heading in third person, camera yaw in first person) */
  anchor: () => { x: number; y: number; z: number; heading: number } = () => ({ x: 0, y: 0, z: 0, heading: 0 });

  constructor(private scene: THREE.Scene, private ground: Ground,
    private lampUniform: { value: number }, private lamps?: IslandLamps, private touch = false,
    private trees?: Trees) {
    scene.add(this.group, this.box);
    this.box.visible = false;
    try { this.edits = { ...empty(), ...JSON.parse(localStorage.getItem(STORE) ?? '{}') }; } catch { this.edits = empty(); }
    this.ui = document.createElement('div');
    this.ui.id = 'editor';
    this.ui.hidden = true;
    document.body.appendChild(this.ui);
    fetchJSON<{ name: string; size_m?: [number, number, number] }[]>(worldUrl(`${BASE}library/index.json`)).then((ix) => {
      this.catalog = buildCatalog(ix);
      if (this.inventoryOpen) this.renderInventory();
    }).catch(() => { /* no library */ });
    if (lamps) {
      for (let i = 0; i < lamps.pos.length / 3; i++) {
        const x = lamps.pos[i * 3], z = lamps.pos[i * 3 + 1], y = lamps.pos[i * 3 + 2];
        const key = `lamp:${x.toFixed(1)},${z.toFixed(1)}`;
        this.items.set(key, { key, asset: 'lampione', lamp: i, orig: { x, y, z, yaw: lamps.yaw[i] } });
      }
    }
    this.applyAll();
    this.bindKeys();
    if (touch) this.touchButton();
    this.render();
  }

  // ------------------------------------------------------------------ registry and state
  /** objects of a hero area (userData.edit = { key, asset }) */
  register(root: THREE.Object3D) {
    root.traverse((o) => {
      const f = o.userData.fixed as { key: string; asset: string; reason: string } | undefined;
      if (f && !this.items.has(f.key)) {
        this.items.set(f.key, { key: f.key, asset: f.asset, obj: o, fixed: f.reason,
          orig: { x: o.position.x, y: o.position.y, z: o.position.z, yaw: o.rotation.y } });
      }
      const e = o.userData.edit as { key: string; asset: string } | undefined;
      if (!e || this.items.has(e.key)) return;
      const it: Item = { key: e.key, asset: e.asset, obj: o, orig: { x: o.position.x, y: o.position.y, z: o.position.z, yaw: o.rotation.y } };
      this.items.set(e.key, it);
      this.applyItem(it);
    });
    this.applyAll();                       // duplicates cloned from these objects can appear now
  }

  /**
   * Editable furniture of a community model (models.ts extractEditables):
   * nodes named `edit__<asset>__<key>` with their world pose baked in. They
   * join the same shared moved/removed state as hero props, under
   * `m:<slug>:<key>`, so a chair a player moved stays moved for everybody
   * and after a reload; their collider is the editor's and follows them.
   */
  registerModel(slug: string, objs: THREE.Object3D[]) {
    for (const o of objs) {
      const [, asset, name] = o.name.split('__');
      const key = `m:${slug}:${name}`;
      if (this.items.has(key)) continue;
      this.scene.add(o);
      const it: Item = { key, asset, obj: o, orig: { x: o.position.x, y: o.position.y, z: o.position.z, yaw: o.rotation.y } };
      this.items.set(key, it);
      this.applyItem(it);
    }
    this.applyAll();                       // duplicates cloned from this model's furniture can appear now
  }

  /** the model unloaded (player far away): its furniture goes with it, the
   * shared edits stay and are reapplied when it loads again */
  unregisterModel(slug: string) {
    for (const it of [...this.items.values()]) {
      if (!it.key.startsWith(`m:${slug}:`)) continue;
      if (it === this.carried) this.carried = undefined;
      if (it === this.target) this.target = undefined;
      this.colliders?.remove(`o:${it.key}`);
      if (it.obj) this.scene.remove(it.obj);
      this.items.delete(it.key);
      this.shown.delete(it.key);
    }
  }

  private save() { if (!this.sync) localStorage.setItem(STORE, JSON.stringify(this.edits)); }

  /** one change: applied here at once, remembered for undo, sent to everybody */
  private commit(op: Op, undoable = true) {
    if (undoable) { this.undo.push(inverse(structuredClone(this.edits), op)); if (this.undo.length > 100) this.undo.shift(); this.redo = []; }
    applyOp(this.edits, op);
    this.sync?.send(op);
    if (op.k === 'paint' || op.k === 'unpaint') this.onPaint?.(this.edits.paint ?? [], op);
    this.applyAll(); this.save(); this.render(); this.onEditsChanged?.();
  }

  /** attach the terrain brush: its segments commit like any other edit */
  attachBrush(brush: TerrainBrush) {
    this.brush = brush;
    brush.onStroke = (s) => this.commit({ k: 'paint', s });
    this.onPaint?.(this.edits.paint ?? []);
    this.render();
  }
  toggleBrush() {
    if (!this.brush) return;
    this.brush.setActive(!this.brush.active);
    if (this.brush.active) { this.closeInventory(false); this.stopPlacing(); }
    this.render();
  }

  /** switch to the shared map (server state replaces the local edits) */
  connect(sync: Sync) {
    this.sync = sync;
    sync.onState = (e) => { this.edits = { ...empty(), ...e }; this.undo = []; this.redo = []; this.onPaint?.(this.edits.paint ?? []); this.applyAll(); this.render(); this.onEditsChanged?.(); };
    sync.onOp = (op, by) => { applyOp(this.edits, op); if (op.k === 'paint' || op.k === 'unpaint') this.onPaint?.(this.edits.paint ?? [], op); this.applyAll(); this.status = `${by || 'qualcuno'} ${opLabel(op)}`; this.render(); this.onEditsChanged?.(); };
    sync.onStatus = () => this.render();
    sync.onError = (m) => { this.status = `⚠ ${m}`; this.render(); };
  }
  /** the player's name (asked at the first start, main.ts) */
  static playerName = () => localStorage.getItem(NAME) || 'ospite';
  /** an anonymous random code per device: the owner can revert one device's edits */
  static deviceId = () => {
    let id = localStorage.getItem(DEV);
    if (!id) {
      const old = localStorage.getItem(NAME);                 // first version stored the code as the name
      id = old?.startsWith('anon-') ? old : `anon-${Math.random().toString(36).slice(2, 10)}`;
      if (old?.startsWith('anon-')) localStorage.removeItem(NAME);
      localStorage.setItem(DEV, id);
    }
    return id;
  };

  /** what the player is carrying or placing, for the others (sent with the pose) */
  carryInfo(): Carry | null {
    if (this.carried) return { key: this.carried.key, ...this.pose(this.carried) };
    const o = this.placing?.obj;
    if (o) return { asset: this.placing!.asset, x: o.position.x, y: o.position.y, z: o.position.z, yaw: o.rotation.y };
    return null;
  }
  /**
   * The nearest free seat of a bench or chair (library objects, hero props and ones players placed or moved:
   * the current pose is what counts) within reach of (x, z), not approached from behind the backrest and not
   * already sat on (occupied: where seated players are). Undefined: sit on the ground instead.
   */
  nearestSeat(x: number, z: number, occupied: { x: number; z: number }[] = []): SeatAnchor | undefined {
    let best: SeatAnchor | undefined, bd = 1.8;
    for (const it of this.items.values()) {
      const seat = SEAT_ASSETS[it.asset];
      if (!seat || it === this.carried || (this.edits.removed.includes(it.key) && !it.added)) continue;
      const p = this.pose(it);
      // the sitter's facing in the world: local +z is (sin yaw, cos yaw), a player's forward is (-sin h, -cos h)
      const fx = seat.facing * Math.sin(p.yaw), fz = seat.facing * Math.cos(p.yaw);
      const heading = Math.atan2(-fx, -fz);
      for (const u of seat.slots) {
        const w = -0.02 * seat.facing;
        const sx = p.x + u * Math.cos(p.yaw) + w * Math.sin(p.yaw);
        const sz = p.z - u * Math.sin(p.yaw) + w * Math.cos(p.yaw);
        const d = Math.hypot(sx - x, sz - z);
        if (d >= bd) continue;
        if ((x - sx) * fx + (z - sz) * fz < -0.25) continue;      // behind the backrest
        if (occupied.some((o) => Math.hypot(o.x - sx, o.z - sz) < 0.5)) continue;
        bd = d;
        best = { x: sx, y: p.y, z: sz, heading, exitX: sx + fx * 0.8, exitZ: sz + fz * 0.8 };
      }
    }
    return best;
  }
  /**
   * Is the furniture at (x, z) still where the world put it? NPC bar seats are
   * fixed coordinates: if that chair/table was removed or moved in the editor
   * (by anybody, shared state included) the seat must not be used -- nobody
   * sits in the void (#310). Unknown (model not loaded) counts as intact.
   */
  objectIntactAt(x: number, z: number, asset?: string): boolean {
    // the NEAREST object to the point, not the first within reach: at a cafe table
    // the chairs stand 0.62 m from the table, inside each other's radius (#356)
    let best: Item | undefined, bd = 0.65;
    for (const it of this.items.values()) {
      if (it.added || it.fixed || (asset && it.asset !== asset)) continue;
      const d = Math.hypot(it.orig.x - x, it.orig.z - z);
      if (d < bd) { bd = d; best = it; }
    }
    if (best) {
      if (this.edits.removed.includes(best.key)) return false;
      const p = this.pose(best);
      return Math.hypot(p.x - best.orig.x, p.z - best.orig.z) <= 0.35;
    }
    // removed before its model ever loaded here: the shared removed list
    // alone cannot say where it stood, so only a loaded item can veto
    return true;
  }
  private remote = new Map<string, { key?: string; ghost?: THREE.Object3D; asset?: string }>();
  /** show what another player is carrying (moved live) or placing (a ghost), until they put it down */
  remoteCarry(player: string, c: Carry | null | undefined) {
    const was = this.remote.get(player);
    if (was?.key && was.key !== c?.key) { const it = this.items.get(was.key); if (it && it !== this.carried) this.applyItem(it); }
    if (was?.ghost && (!c || c.asset !== was.asset)) { this.scene.remove(was.ghost); was.ghost = undefined; }
    if (!c) { this.remote.delete(player); return; }
    const r = { key: c.key, asset: c.asset, ghost: was?.asset === c.asset ? was?.ghost : undefined };
    this.remote.set(player, r);
    if (c.key) {
      const it = this.items.get(c.key);
      if (it && it !== this.carried) this.setPose(it, c, true);
    } else if (c.asset) {
      if (r.ghost) { r.ghost.position.set(c.x, c.y, c.z); r.ghost.rotation.y = c.yaw; }
      else libraryAsset(c.asset, this.lampUniform).then((o) => {
        const now = this.remote.get(player);
        if (now !== r || r.ghost) return;
        r.ghost = o; o.position.set(c.x, c.y, c.z); o.rotation.y = c.yaw; this.scene.add(o);
      });
    }
  }

  /** forget what other players were carrying (switching server before entering) */
  clearRemoteCarry() {
    for (const id of [...this.remote.keys()]) this.remoteCarry(id, null);
  }
  private pose(it: Item): Pose {
    if (it.tree) return this.edits.moved[it.key] ?? it.orig;
    if (it.obj) return { x: it.obj.position.x, y: it.obj.position.y, z: it.obj.position.z, yaw: it.obj.rotation.y };
    const l = this.lamps!, i = it.lamp!;
    return { x: l.pos[i * 3], y: l.pos[i * 3 + 2], z: l.pos[i * 3 + 1], yaw: l.yaw[i] };
  }
  private setPose(it: Item, p: Pose, visible = true) {
    this.shown.delete(it.key);                       // moved by hand: applyItem must redo it next time
    // a tall thin object in the Napoleone scooter bay is a pole in the road
    // whatever its asset is called (owner photo 2026-12-13)
    if (visible && it.obj && napoleoneScooterBay(p.x, p.z)) {
      if (!it.local) {
        const o = it.obj, pos = o.position.clone(), yaw = o.rotation.y;
        o.position.set(0, 0, 0); o.rotation.y = 0; o.updateMatrixWorld(true);
        it.local = new THREE.Box3().setFromObject(o);
        o.position.copy(pos); o.rotation.y = yaw; o.updateMatrixWorld(true);
      }
      const s = it.local.getSize(new THREE.Vector3());
      if (s.y > 2.2 && s.x < 3.5 && s.z < 3.5) visible = false;
    }
    if (it.tree) { if (visible) this.treePreview.set(it.key, p); else this.treePreview.delete(it.key); this.trees?.setMoved(this.movedTrees()); }
    else if (it.obj) { it.obj.position.set(p.x, p.y, p.z);
      if (it.tilt) this.applyTilt(it); else it.obj.rotation.set(0, p.yaw, 0);
      it.obj.visible = visible; it.obj.userData.editorHidden = !visible; }
    else this.lamps!.set(it.lamp!, p.x, p.y, p.z, p.yaw, visible);
    this.collide(it, p, visible);
  }

  /** every object is solid (not the one in hand): its bounds as a box, small ones as a post */
  colliders?: Colliders;
  setColliders(c: Colliders) { this.colliders = c; this.shown.clear(); this.applyAll(); }
  private collide(it: Item, p: Pose, visible: boolean) {
    const c = this.colliders;
    if (!c) return;
    const key = `o:${it.key}`;
    if (it.fixed || it.tree) { c.remove(key); return; }   // fixed: its own collider; tree: details.ts trunk follows the pose
    if (!visible || it === this.carried || (this.edits.removed.includes(it.key) && !it.added)) { c.remove(key); return; }
    if (it.tilt && it.tilt.angle > 0.3) {
      // fallen (#342): a low obstacle along where it lies — a walker steps
      // over / jumps it, a car bumps over it, no invisible wall where it stood
      const kind = breakableKind(it.asset) ?? 'sign';
      const len = this.breakableHeight(it) * 0.85;
      c.set(key, [{ x0: p.x, z0: p.z, x1: p.x + it.tilt.dx * len, z1: p.z + it.tilt.dz * len,
        top: p.y + (kind === 'tree' ? 0.38 : 0.3) }]);
      return;
    }
    if (it.asset === 'catena') {                          // thin chain between bollards: one segment, not its box
      if (!it.local && it.obj) { const o = it.obj, pos = o.position.clone(), yaw = o.rotation.y;
        o.position.set(0, 0, 0); o.rotation.y = 0; o.updateMatrixWorld(true);
        it.local = new THREE.Box3().setFromObject(o); o.position.copy(pos); o.rotation.y = yaw; o.updateMatrixWorld(true); }
      const len = (it.obj?.userData.chainLen as number | undefined) ?? (it.local ? it.local.max.x - it.local.min.x : undefined);
      if (len) { const a = { x: p.x - Math.cos(p.yaw) * len / 2, z: p.z + Math.sin(p.yaw) * len / 2 };
        const b = { x: p.x + Math.cos(p.yaw) * len / 2, z: p.z - Math.sin(p.yaw) * len / 2 };
        c.set(key, [{ x0: a.x, z0: a.z, x1: b.x, z1: b.z, top: p.y + 0.8 }]); return; }
    }
    if (it.asset === 'albero_eroe') { c.set(key, [{ x: p.x, z: p.z, r: 0.3, top: p.y + 6 }]); return; }
    if (it.asset === 'panchina_anello') { c.set(key, [{ x: p.x, z: p.z, r: (it.obj?.userData.ringR as number ?? 3.3) + 0.25, top: p.y + 0.52 }]); return; }
    if (it.asset === 'aiuola') {
      const rx = it.obj?.userData.rx as number ?? 4, rz = it.obj?.userData.rz as number ?? 3, shapes: Segment[] = [];
      for (let k = 0; k < 20; k++) { const a0 = k / 20 * Math.PI * 2, a1 = (k + 1) / 20 * Math.PI * 2;
        const pt = (a: number) => ({ x: p.x + (rx * Math.cos(a)) * Math.cos(p.yaw) + (rz * Math.sin(a)) * Math.sin(p.yaw),
          z: p.z - (rx * Math.cos(a)) * Math.sin(p.yaw) + (rz * Math.sin(a)) * Math.cos(p.yaw) });
        const A = pt(a0), B = pt(a1); shapes.push({ x0: A.x, z0: A.z, x1: B.x, z1: B.z, top: p.y + 0.45 }); }
      c.set(key, shapes); return;
    }
    if (!it.obj) {                                   // island street lamp: its pole (a lantern is up on a wall)
      if (this.lamps!.wall[it.lamp!]) c.remove(key); else c.set(key, [{ x: p.x, z: p.z, r: 0.2, top: p.y + 4 }]);
      return;
    }
    if (!it.local) {
      const o = it.obj, pos = o.position.clone(), yaw = o.rotation.y;
      o.position.set(0, 0, 0); o.rotation.y = 0; o.updateMatrixWorld(true);
      it.local = new THREE.Box3().setFromObject(o);
      o.position.copy(pos); o.rotation.y = yaw; o.updateMatrixWorld(true);
      if (it.local.isEmpty()) return;
    }
    const b = it.local, top = p.y + b.max.y;
    if (p.y + b.min.y - this.ground.heightAt(p.x, p.z) > 1.5) { c.remove(key); return; }   // on a wall, on a cable
    const shapes: (Segment | Circle)[] = [];
    const local = (u: number, w: number) => ({ x: p.x + u * Math.cos(p.yaw) + w * Math.sin(p.yaw), z: p.z - u * Math.sin(p.yaw) + w * Math.cos(p.yaw) });
    const st = STRUCTURES[it.asset];
    if (st) {                                        // open structures: their posts and walls, the inside is free
      for (const [u, w] of st.posts) shapes.push({ ...local(u, w), r: 0.08, top });
      for (const [u0, w0, u1, w1] of st.walls) { const a = local(u0, w0), b = local(u1, w1); shapes.push({ x0: a.x, z0: a.z, x1: b.x, z1: b.z, top }); }
    } else if (it.asset.startsWith('pot_')) {
      shapes.push({ ...local(0, 0), r: 0.36, top });
    } else if (it.asset === 'crane_molo') {                  // the old crane: its round stone pedestal
      shapes.push({ ...local(0, 0), r: 1.45, top: p.y + 1.3 });
    } else if (it.asset === 'cabin_ormeggiatori') {          // the cabin's walls (the flag pole makes it tall)
      shapes.push(...boxSegments(p.x, p.z, p.yaw, [-3.2, -1.35], [3.2, 1.35], p.y + 2.8));
      shapes.push({ ...local(-3.45, -1.6), r: 0.06, top: p.y + 7.5 });
    } else if (it.asset === 'palma_partenope') {             // the raised planter and the trunk, not the fronds
      shapes.push(...boxSegments(p.x, p.z, p.yaw, [-1.85, -1.3], [1.85, 1.3], p.y + 0.47));
      shapes.push({ x: p.x, z: p.z, r: 0.32, top });
    } else if (it.asset === 'planter_round_palm') {          // the pot, not the fronds above it
      shapes.push({ ...local(0, 0), r: 0.5, top: p.y + 0.6 });
    } else if (it.asset === 'monument_carlo_emanuele') {    // the basin ring and the pedestal, not the statue
      shapes.push({ ...local(0, 0), r: 3.3, top: p.y + 0.47 });
      shapes.push(...boxSegments(p.x, p.z, p.yaw, [-1.4, -1.4], [1.4, 1.4], p.y + 3.7));
    } else if (it.asset === 'gazebo') {                     // only its four posts
      for (const [u, w] of [[b.min.x, b.min.z], [b.max.x, b.min.z], [b.max.x, b.max.z], [b.min.x, b.max.z]]) {
        const cu = u * 0.97, cw = w * 0.97;
        shapes.push({ x: p.x + cu * Math.cos(p.yaw) + cw * Math.sin(p.yaw), z: p.z - cu * Math.sin(p.yaw) + cw * Math.cos(p.yaw), r: 0.08, top });
      }
    } else if (b.max.y - b.min.y > 2.5) {          // lamps and poles: the arms are overhead, only the post at the base
      shapes.push({ x: p.x, z: p.z, r: 0.22, top });
    } else if (b.max.x - b.min.x < 0.7 && b.max.z - b.min.z < 0.7) {
      const cu = (b.min.x + b.max.x) / 2, cw = (b.min.z + b.max.z) / 2;
      shapes.push({ x: p.x + cu * Math.cos(p.yaw) + cw * Math.sin(p.yaw), z: p.z - cu * Math.sin(p.yaw) + cw * Math.cos(p.yaw),
        r: Math.max(0.08, Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2), top });
    } else {
      shapes.push(...boxSegments(p.x, p.z, p.yaw, [b.min.x, b.min.z], [b.max.x, b.max.z], top));
    }
    c.set(key, shapes);
  }
  private treePreview = new Map<string, Pose>();
  private shown = new Map<string, string>();          // what was last applied to each item: only changes are redone
  private applyItem(it: Item, removed?: Set<string>) {
    if (it.added) return;
    const p = this.edits.moved[it.key] ?? it.orig;
    const vis = (removed ? !removed.has(it.key) : !this.edits.removed.includes(it.key))
      && !napoleoneRoadLamp(it.asset, p.x, p.z);
    const sig = `${p.x},${p.y},${p.z},${p.yaw},${vis}`;
    if (this.shown.get(it.key) === sig) return;
    this.setPose(it, p, vis);
    this.shown.set(it.key, sig);
  }
  /** make the scene match `edits` (start, undo, reset) */
  private movedTrees(): Map<string, Pose> {
    const m = new Map<string, Pose>();
    for (const [k, p] of Object.entries(this.edits.moved)) if (k.startsWith('tree:')) m.set(k, p);
    for (const [k, p] of this.treePreview) m.set(k, p);
    return m;
  }
  private applyAll() {
    this.trees?.setHidden(this.edits.removed.filter((k) => k.startsWith('tree:')));
    this.trees?.setMoved(this.movedTrees());
    const removed = new Set(this.edits.removed);
    for (const it of this.items.values()) this.applyItem(it, removed);
    const added = statueSideAdded(medianNoseAdded(this.edits.added)).filter((a) => !napoleoneRoadLamp(a.asset, a.x, a.z));
    const want = new Set(added.map((a) => a.id));
    for (const it of [...this.items.values()]) {
      if (it.added && !want.has(it.key)) { this.group.remove(it.obj!); this.items.delete(it.key); this.shown.delete(it.key);
        this.colliders?.remove(`o:${it.key}`); }   // #341: the object goes, its collider must go too — else an invisible wall stays where it stood
    }
    for (const a of added) {
      const it = this.items.get(a.id);
      if (it?.obj) { this.setPose(it, a); continue; }
      if (it && !a.src) continue;                      // library copy still loading
      // a duplicate clones its source object's own meshes, materials and all:
      // the library copy of its asset can be another colour entirely (a model's
      // white chair declared as the black library chair duplicated black)
      const src = a.src ? this.items.get(a.src) : undefined;
      if (a.src && src?.obj && hasRealMeshes(src.obj)) {
        const o = cloneObject(src.obj);
        const item: Item = it ?? { key: a.id, asset: a.asset, added: true, orig: a };
        item.obj = o;
        this.items.set(a.id, item);
        this.group.add(o);
        this.setPose(item, a);
        continue;
      }
      if (it) continue;                                // clone waiting for its source model to load
      const placeholder: Item = { key: a.id, asset: a.asset, added: true, orig: a };
      this.items.set(a.id, placeholder);
      if (a.src) continue;                             // appears when the source registers (applyAll above)
      libraryAsset(a.asset, this.lampUniform).then((o) => {
        if (this.items.get(a.id) !== placeholder) return;
        placeholder.obj = o; this.group.add(o);
        const now = this.edits.added.find((b) => b.id === a.id);
        if (now) { this.setPose(placeholder, now); this.applyAll(); }
        else { this.group.remove(o); this.items.delete(a.id); this.shown.delete(a.id); this.colliders?.remove(`o:${a.id}`); }
      });
    }
  }

  // ------------------------------------------------------------------ lights: every lamp, island or library
  /** world positions of the lit lamps near (x, z), nearest first */
  lampLights(x: number, z: number, maxDist: number, out: THREE.Vector3[], extra: THREE.Vector3[] = []): number {
    const cand: [number, THREE.Vector3][] = [];
    for (const v of extra) {                       // lamps of the community models (fixed)
      const d = Math.hypot(v.x - x, v.z - z);
      if (d <= maxDist) cand.push([d, v]);
    }
    for (const it of this.items.values()) {
      const p = this.pose(it);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > maxDist) continue;
      if (it.lamp !== undefined) {
        if (this.edits.removed.includes(it.key) || (it.tilt && it.tilt.angle > 0.25)) continue;   // knocked over: dark (#342)
        cand.push([d, lampLight(this.lamps!, it.lamp, new THREE.Vector3())]);
      } else if (it.obj && it.obj.visible && lightHeights[it.asset] !== undefined && !(it.tilt && it.tilt.angle > 0.25)) {
        cand.push([d, new THREE.Vector3(p.x, p.y + lightHeights[it.asset], p.z)]);
      }
    }
    cand.sort((a, b) => a[0] - b[0]);
    let n = 0;
    for (const [, v] of cand) { if (n >= out.length) break; out[n++].copy(v); }
    return n;
  }

  // ------------------------------------------------------------------ breakable (#342)
  /** the object's height for a fall: its own bounds when it has a mesh */
  private breakableHeight(it: Item): number {
    const kind = breakableKind(it.asset);
    if (it.lamp !== undefined) return BREAKABLES.lamp.height;
    if (it.obj) {
      if (!it.local) {
        const o = it.obj, pos = o.position.clone(), q = o.quaternion.clone();
        o.position.set(0, 0, 0); o.quaternion.identity(); o.updateMatrixWorld(true);
        it.local = new THREE.Box3().setFromObject(o);
        o.position.copy(pos); o.quaternion.copy(q); o.updateMatrixWorld(true);
      }
      if (!it.local.isEmpty()) return Math.max(0.5, it.local.max.y - Math.min(0, it.local.min.y));
    }
    return kind ? BREAKABLES[kind].height : 2.6;
  }

  /** breakable signs / lamp posts / small trees near (x, z), standing, as a
   * car sees them: hero props, model furniture, editor-placed ones and the
   * island's black poles alike */
  breakablesNear(x: number, z: number, rad: number): BreakableItem[] {
    const out: BreakableItem[] = [];
    for (const it of this.items.values()) {
      const kind = breakableKind(it.asset);
      if (!kind || it.fixed || it === this.carried || it.tilt) continue;
      if (this.edits.removed.includes(it.key) && !it.added) continue;
      if (it.lamp !== undefined && this.lamps!.wall[it.lamp]) continue;   // a lantern on a wall
      if (it.obj && !it.obj.visible) continue;
      // quick reject without allocating a pose for every lamp on the island
      const qx = it.obj ? it.obj.position.x : it.lamp !== undefined ? this.lamps!.pos[it.lamp * 3] : it.orig.x;
      const qz = it.obj ? it.obj.position.z : it.lamp !== undefined ? this.lamps!.pos[it.lamp * 3 + 1] : it.orig.z;
      if (Math.abs(qx - x) > rad || Math.abs(qz - z) > rad) continue;
      const p = this.pose(it);
      const height = this.breakableHeight(it);
      if (kind === 'tree' && height > 6.5) continue;    // only small trees fall
      out.push({ key: it.key, kind, asset: it.asset, x: p.x, y: p.y, z: p.z, yaw: p.yaw,
        height, radius: BREAKABLES[kind].radius });
    }
    return out;
  }

  /** where a breakable stands now (undefined: gone, removed or carried) */
  breakablePose(key: string): BreakableItem | undefined {
    const it = this.items.get(key);
    if (!it) return undefined;
    const kind = breakableKind(it.asset);
    if (!kind || (this.edits.removed.includes(key) && !it.added)) return undefined;
    const p = this.pose(it);
    return { key, kind, asset: it.asset, x: p.x, y: p.y, z: p.z, yaw: p.yaw,
      height: this.breakableHeight(it), radius: BREAKABLES[kind].radius };
  }

  private applyTilt(it: Item) {
    const p = this.pose(it), t = it.tilt!;
    if (it.obj) {
      const q = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(t.dz, 0, -t.dx).normalize(), t.angle);
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw));
      it.obj.quaternion.copy(q);
      it.obj.updateMatrixWorld(true);
    } else if (it.lamp !== undefined) this.lamps!.setTilt(it.lamp, t.dx, t.dz, t.angle);
  }

  isTilted(key: string): boolean { return !!this.items.get(key)?.tilt; }

  /** knock one over / bend it (angle > 0 towards dx, dz) or stand it back up
   * (angle 0). The standing collider goes at once, so the car passes; the
   * fallen one's low collider takes over as it lands. */
  setTilt(key: string, dx: number, dz: number, angle: number) {
    const it = this.items.get(key);
    if (!it) return;
    if (angle <= 0.001) {
      if (!it.tilt) return;
      it.tilt = undefined;
      const p = this.pose(it);
      if (it.obj) it.obj.rotation.set(0, p.yaw, 0);
      else if (it.lamp !== undefined) this.lamps!.setTilt(it.lamp, dx, dz, 0);
      this.collide(it, p, true);
      return;
    }
    it.tilt = { dx, dz, angle };
    this.applyTilt(it);
    this.collide(it, this.pose(it), true);
  }

  // ------------------------------------------------------------------ interaction
  toggle(on = !this.active) {
    this.active = on;
    this.ui.hidden = !on;
    if (!on) { this.closeInventory(false); this.drop(); this.stopPlacing(); this.box.visible = false; this.brush?.setActive(false); }
    this.render();
  }

  /** point on the ground `d` metres in front of the player */
  private front(d: number): THREE.Vector3 {
    const a = this.anchor();
    const x = a.x - Math.sin(a.heading) * d, z = a.z - Math.cos(a.heading) * d;
    return new THREE.Vector3(x, this.ground.heightAt(x, z), z);
  }
  private boxOf(it: Item, b: THREE.Box3): THREE.Box3 {
    if (it.tree) { const t = it.tree, p = this.pose(it); b.set(new THREE.Vector3(p.x - t.r, p.y, p.z - t.r), new THREE.Vector3(p.x + t.r, p.y + t.h, p.z + t.r)); }
    else if (it.obj) b.setFromObject(it.obj);
    else { const p = this.pose(it); b.set(new THREE.Vector3(p.x - 0.35, p.y, p.z - 0.35), new THREE.Vector3(p.x + 0.35, p.y + 5.2, p.z + 0.35)); }
    return b.expandByScalar(0.15);
  }
  /** the nearest object within reach in front of the player (GTA-style: walk up to it) */
  private pick(): Item | undefined {
    const f = this.front(1.0), b = new THREE.Box3();
    let best: Item | undefined, bd = 2.2;
    for (const it of this.items.values()) {
      if (this.edits.removed.includes(it.key) || it === this.carried) continue;
      if (it.obj && !it.obj.visible) continue;
      const p = this.pose(it);
      if (Math.hypot(p.x - f.x, p.z - f.z) > 12) continue;
      this.boxOf(it, b);
      // horizontal distance from the point in front of the player to the object's footprint
      const dx = Math.max(b.min.x - f.x, 0, f.x - b.max.x), dz = Math.max(b.min.z - f.z, 0, f.z - b.max.z);
      // thin/small things (a chain, a bollard) get a picking tolerance, or
      // they can never be the nearest thing in front of the player (#310)
      const thin = Math.min(b.max.x - b.min.x, b.max.z - b.min.z) < 0.45;
      const d = Math.max(0, Math.hypot(dx, dz) - (thin ? 0.45 : 0.12)) + (it.fixed ? 1.0 : 0);
      if (d < bd) { bd = d; best = it; }
    }
    // generated trees and shrubs (details.ts): instanced, so they are not items,
    // but one in front of the player can be picked out and removed (X) -- a
    // floating bush over the water was the owner's case. Not movable, not in
    // the inventory: removal only, through the same shared removed list.
    // a generated tree can stand over water or behind a railing, out of arm's
    // reach: it is pickable from further than a chair, when nothing nearer is
    let treeBd = best ? bd : 7;
    for (const t of this.trees?.nearby(f.x, f.z, 14) ?? []) {
      if (this.edits.removed.includes(t.key)) continue;
      const dx = Math.max(t.x - t.r - f.x, 0, f.x - t.x - t.r), dz = Math.max(t.z - t.r - f.z, 0, f.z - t.z - t.r);
      const d = Math.hypot(dx, dz);
      if (d < treeBd) { treeBd = d;
        bd = d;
        best = { key: t.key, asset: t.cls === 0 ? 'cespuglio' : t.cls === 2 ? 'pino' : 'albero', tree: t,
          orig: { x: t.x, y: t.y, z: t.z, yaw: 0 } };
      }
    }
    return best;
  }

  /** a railing carried or placed near another one joins it (end to end, lined up when almost straight) */
  private snap(asset: string, p: { x: number; y: number; z: number; yaw: number }, except?: Item) {
    if (!LINKS[asset]) return p;
    const others = [...this.items.values()]
      .filter((it) => it !== except && it.asset === asset && !this.edits.removed.includes(it.key))
      .map((it) => this.pose(it))
      .filter((o) => Math.hypot(o.x - p.x, o.z - p.z) < 8);
    const q = snapPose(asset, p, others);
    if (q === p) return p;
    return { x: q.x, z: q.z, yaw: q.yaw, y: this.ground.heightAt(q.x, q.z) + (p.y - this.ground.heightAt(p.x, p.z)) };
  }

  /** every frame */
  update() {
    if (!this.active) return;
    if (this.brush?.active) { this.brush.update(); this.box.visible = false; return; }
    if (this.carried) {
      const g = this.front(1.6), p = this.pose(this.carried);
      const lift = this.carried.asset === 'lamp_wall_bracket' || this.carried.asset === 'lamp_hanging' ? p.y - this.ground.heightAt(p.x, p.z) : 0;
      this.setPose(this.carried, this.snap(this.carried.asset, { x: g.x, y: g.y + lift, z: g.z, yaw: this.anchor().heading + this.carryYaw }, this.carried));
      this.highlight(this.carried, 0x6fe36f);
      return;
    }
    if (this.placing?.obj) {
      const g = this.front(1.8);
      const q = this.snap(this.placing.asset, { x: g.x, y: g.y, z: g.z, yaw: this.anchor().heading + this.carryYaw });
      this.placing.obj.position.set(q.x, q.y, q.z);
      this.placing.obj.rotation.y = q.yaw;
      this.highlight(undefined, 0x6fe36f, this.placing.obj);
      return;
    }
    const t = this.pick();
    if (t !== this.target) { this.target = t; this.render(); }
    this.highlight(this.target, this.target?.fixed ? 0xff6b5e : 0xffd34d);
  }
  private highlight(it: Item | undefined, color: number, obj?: THREE.Object3D) {
    if (!it && !obj) { this.box.visible = false; return; }
    const b = this.box.box;
    if (obj) b.setFromObject(obj); else this.boxOf(it!, b);
    (this.box.material as THREE.LineBasicMaterial).color.setHex(color);
    this.box.visible = true;
  }

  /** pick up the target, or put down what is carried / place a new object */
  primary() {
    if (!this.active) return;
    if (this.placing) { this.placeNew(); return; }
    if (this.carried) { this.drop(); return; }
    this.target = this.pick();
    if (this.target?.fixed) { this.status = `${labelOf(this.target.asset)}: ${this.target.fixed}`; this.render(); return; }
    if (this.target) { this.carried = this.target; this.carryYaw = this.pose(this.target).yaw - this.anchor().heading; }
    this.render();
  }
  private drop() {
    if (!this.carried) return;
    const it = this.carried;
    this.carried = undefined;
    this.treePreview.delete(it.key);
    const g = this.front(1.6), p = this.pose(it);
    const lift = it.asset === 'lamp_wall_bracket' || it.asset === 'lamp_hanging' ? p.y - this.ground.heightAt(p.x, p.z) : 0;
    this.commit({ k: 'move', key: it.key, p: this.snap(it.asset, { x: g.x, y: g.y + lift, z: g.z, yaw: this.anchor().heading + this.carryYaw }, it) });
  }
  remove() {
    if (this.placing) this.stopPlacing();
    const it = this.carried ?? this.pick();
    if (!this.active || !it) { if (this.active) { this.status = 'Nessun oggetto vicino da eliminare'; this.render(); } return; }
    if (it.fixed) { this.status = `${labelOf(it.asset)}: ${it.fixed}`; this.render(); return; }
    this.carried = undefined;
    this.treePreview.delete(it.key);
    this.status = `Eliminato: ${labelOf(it.asset)} (Ctrl+Z per annullare)`;
    this.commit({ k: 'remove', key: it.key });
  }
  rotate(dir: number) {
    const it = this.carried ?? this.target;
    if (it?.fixed) { this.status = `${labelOf(it.asset)}: ${it.fixed}`; this.render(); return; }
    if (this.placing || this.carried) { this.carryYaw += dir * Math.PI / 12; return; }
    if (!this.active || !it) return;
    const p = this.pose(it); p.yaw += dir * Math.PI / 12;
    this.commit({ k: 'move', key: it.key, p });
  }
  /** the assets the wheel cycles through while placing: the inventory section last shown */
  private cycleAssets(): string[] {
    const shown = filterCatalog(this.catalog, this.invCategory, this.invQuery).map((e) => e.name);
    return shown.length ? shown : this.catalog.map((e) => e.name);
  }
  /** start placing a chosen asset (an inventory tile), or change type while placing (wheel / ◀ ▶) */
  add(step = 0) {
    if (!this.active || !this.catalog.length) return;
    if (step === 0) { this.openInventory(); return; }
    const list = this.cycleAssets();
    const at = this.placing ? list.indexOf(this.placing.asset) : -1;
    this.placeAsset(list[(at + step + list.length) % list.length]);
  }
  /** put the ghost of one asset in front of the player, ready to place (again and again) */
  placeAsset(asset: string) {
    if (!this.active) return;
    this.drop();
    this.stopPlacing();
    this.carryYaw = 0;
    const pl: { asset: string; obj?: THREE.Object3D } = { asset };
    this.placing = pl;
    libraryAsset(asset, this.lampUniform).then((o) => {
      if (this.placing !== pl) return;
      pl.obj = o; o.position.copy(this.front(1.8)); o.rotation.y = this.anchor().heading + this.carryYaw; this.scene.add(o);
    });
    this.render();
  }
  /**
   * Duplicate the selected object (the one in hand, the nearest, or the one being placed):
   * a copy of the same asset lands beside it, so a row of chairs or tables needs no new
   * search. While placing, it places one and keeps the ghost up for the next.
   */
  duplicate() {
    if (!this.active) return;
    if (this.placing) { this.placeNew(); return; }
    const it = this.carried ?? this.target ?? this.pick();
    if (!it) { this.status = 'Avvicinati a un oggetto da duplicare'; this.render(); return; }
    if (it.tree || it.fixed) { this.status = it.fixed ? `${labelOf(it.asset)}: ${it.fixed}` : `${labelOf(it.asset)} generato: non si duplica, si sposta o si elimina (X)`; this.render(); return; }
    // an object with meshes of its own is cloned exactly (materials, colours,
    // textures); only a thing without (an island lamp instance) needs a
    // library copy, and then only if the catalog has one
    const clone = !!(it.obj && hasRealMeshes(it.obj));
    if (!clone && !this.catalog.some((e) => e.name === it.asset)) {
      this.status = `${labelOf(it.asset)}: non è nel catalogo, non si può duplicare`;
      this.render();
      return;
    }
    const p = this.pose(it);
    const q = duplicatePose(p, this.anchor().heading);
    q.y = this.ground.heightAt(q.x, q.z) + (p.y - this.ground.heightAt(p.x, p.z));
    const id = `new:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    this.status = `Duplicato: ${labelOf(it.asset)}`;
    this.commit({ k: 'add', a: { id, asset: it.asset, ...(clone ? { src: it.key } : {}), ...this.snap(it.asset, q, it) } });
  }

  // ------------------------------------------------------------------ the inventory (Minecraft-style)
  openInventory() {
    if (!this.active || this.inventoryOpen) return;
    this.inventoryOpen = true;
    this.onInventoryChange?.(true);          // announced before the pointer is freed: no pause over it
    if (!this.touch) document.exitPointerLock();
    this.renderInventory();
    this.invEl?.querySelector<HTMLInputElement>('.inv-search')?.focus();
  }
  /** close the inventory; `backToGame` locks the pointer again (not when the editor itself closes) */
  closeInventory(backToGame = true) {
    if (!this.inventoryOpen) return;
    this.inventoryOpen = false;
    if (this.invEl) this.invEl.hidden = true;
    if (backToGame) this.onInventoryChange?.(false);
  }
  private renderInventory() {
    if (!this.invEl) {
      this.invEl = document.createElement('div');
      this.invEl.id = 'editor-inventory';
      document.body.appendChild(this.invEl);
    }
    const el = this.invEl;
    el.hidden = !this.inventoryOpen;
    if (!this.inventoryOpen) return;
    const shown = filterCatalog(this.catalog, this.invCategory, this.invQuery);
    const counts = new Map<string, number>();
    for (const e of this.catalog) counts.set(e.category, (counts.get(e.category) ?? 0) + 1);
    const tabs = CATEGORIES
      .filter((c) => c.id === 'tutte' || counts.get(c.id))
      .map((c) => `<button type="button" class="inv-tab${this.invCategory === c.id ? ' on' : ''}" data-cat="${c.id}">${c.label} <small>${c.id === 'tutte' ? this.catalog.length : counts.get(c.id)}</small></button>`)
      .join('');
    const tiles = shown.map((e) => {
      const size = e.size ? ` · ${e.size[0].toFixed(1)}×${e.size[2].toFixed(1)} m, alto ${e.size[1].toFixed(1)} m` : '';
      const on = this.placing?.asset === e.name ? ' on' : '';
      return `<button type="button" class="inv-tile${on}" data-asset="${esc(e.name)}" title="${esc(e.label)}${size}">
        <img alt="" data-thumb="${esc(e.name)}"><span>${esc(e.label)}</span></button>`;
    }).join('');
    el.innerHTML = `<div class="inv-head"><b>Oggetti</b>
        <input class="inv-search" type="search" placeholder="Cerca: sedia, tavolo, siepe…" autocomplete="off" value="${esc(this.invQuery)}">
        <button type="button" class="inv-close" aria-label="Chiudi">✕</button></div>
      <div class="inv-tabs">${tabs}</div>
      <div class="inv-grid">${tiles || '<div class="inv-none">Nessun oggetto trovato</div>'}</div>
      <div class="inv-foot">${shown.length} oggetti · tocca un oggetto per metterlo · ⧉ o Ctrl+D duplica quello vicino</div>`;
    const search = el.querySelector<HTMLInputElement>('.inv-search')!;
    search.addEventListener('input', () => {
      this.invQuery = search.value;
      const at = search.selectionStart;
      this.renderInventory();
      const again = el.querySelector<HTMLInputElement>('.inv-search')!;
      again.focus();
      again.setSelectionRange(at, at);
    });
    search.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') { e.stopPropagation(); this.closeInventory(); }
      if (e.code === 'Enter') {
        const first = filterCatalog(this.catalog, this.invCategory, this.invQuery)[0];
        if (first) { this.closeInventory(); this.placeAsset(first.name); }
      }
    });
    el.querySelector('.inv-close')!.addEventListener('click', () => this.closeInventory());
    el.querySelectorAll<HTMLButtonElement>('.inv-tab').forEach((b) => b.addEventListener('click', () => {
      this.invCategory = b.dataset.cat as CategoryId | 'tutte';
      this.renderInventory();
    }));
    el.querySelectorAll<HTMLButtonElement>('.inv-tile').forEach((b) => b.addEventListener('click', () => {
      this.closeInventory();
      this.placeAsset(b.dataset.asset!);
    }));
    // every preview at once, below the fold included: they are cropped from one small
    // pre-rendered atlas (editor-thumbs.ts), so no tile ever waits its turn to be drawn
    el.querySelectorAll<HTMLImageElement>('img[data-thumb]').forEach((img) => {
      assetThumb(img.dataset.thumb!).then((url) => { img.src = url; }).catch(() => { img.remove(); });
    });
  }
  private stopPlacing() {
    if (this.placing?.obj) this.scene.remove(this.placing.obj);
    this.placing = undefined;
  }
  private placeNew() {
    const o = this.placing?.obj;
    if (!o) return;
    const id = `new:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const g = this.front(1.8);
    const q = this.snap(this.placing!.asset, { x: g.x, y: g.y, z: g.z, yaw: this.anchor().heading + this.carryYaw });
    this.commit({ k: 'add', a: { id, asset: this.placing!.asset, ...q } });
  }
  /** place a library object at a world point (the Muse NPC's "metti una panchina qui") */
  placeAt(asset: string, x: number, z: number, yaw: number) {
    const id = `new:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    this.commit({ k: 'add', a: { id, asset, x, y: this.ground.heightAt(x, z), z, yaw } });
  }
  /** remove the nearest editable object to a point (Muse, admin only in main.ts); its label, or null */
  removeNearest(x: number, z: number, r = 4): string | null {
    let best: Item | undefined, bd = r;
    for (const it of this.items.values()) {
      if (this.edits.removed.includes(it.key) && !it.added) continue;
      const p = this.pose(it), d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) { bd = d; best = it; }
    }
    if (!best) return null;
    this.commit({ k: 'remove', key: best.key });
    return labelOf(best.asset);
  }
  undoLast() {
    this.brush?.setPainting(false);   // finish the drag first: undo then takes that segment back
    const ops = this.undo.pop();
    if (!ops) { this.status = 'Niente da annullare'; this.render(); return; }
    this.carried = undefined; this.treePreview.clear();
    // the inverse of the inverse, on the state before undoing, is the redo
    let before = structuredClone(this.edits); const redo: Op[] = [];
    for (const op of ops) { redo.push(...inverse(structuredClone(before), op)); applyOp(before, op); }
    this.redo.push(redo.reverse());
    for (const op of ops) this.commit(op, false);
    this.status = 'Annullato (Ctrl+Y per rifare)'; this.render();
  }
  redoLast() {
    this.brush?.setPainting(false);
    const ops = this.redo.pop();
    if (!ops) { this.status = 'Niente da rifare'; this.render(); return; }
    this.carried = undefined; this.treePreview.clear();
    let before = structuredClone(this.edits); const undo: Op[] = [];
    for (const op of ops) { undo.push(...inverse(structuredClone(before), op)); applyOp(before, op); }
    this.undo.push(undo.reverse());
    for (const op of ops) this.commit(op, false);
    this.status = 'Rifatto'; this.render();
  }
  /** local map only: forget every change (the shared map is reverted by the owner, server /admin/revert) */
  reset() {
    if (this.sync || !confirm('Annullare tutte le modifiche agli oggetti?')) return;
    this.undo = []; this.redo = []; this.edits = empty(); this.onPaint?.([]); this.applyAll(); this.save(); this.render();
  }
  exportJSON() {
    const blob = new Blob([JSON.stringify(this.edits, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'sanpietro-oggetti.json'; a.click();
  }

  // ------------------------------------------------------------------ input and panel
  private bindKeys() {
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (this.inventoryOpen) { if (e.code === 'Escape' || e.code === 'KeyN') this.closeInventory(); return; }
      if (e.code === 'KeyE') { if (this.canToggle?.() !== false) this.toggle(); return; }
      if (!this.active) return;
      if (e.code === 'KeyP') { this.toggleBrush(); return; }
      if (this.brush?.active && (e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && e.shiftKey) { this.redoLast(); return; }
      if (this.brush?.active && this.brush.key(e.code, e.shiftKey)) return;
      if (e.code === 'KeyD' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.duplicate(); }
      if (e.code === 'KeyX' || e.code === 'Delete' || e.code === 'Backspace') this.remove();
      else if (e.code === 'KeyQ') this.rotate(1);
      else if (e.code === 'KeyR') this.rotate(-1);
      else if (e.code === 'KeyN') this.add();
      else if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey) && e.shiftKey) this.redoLast();
      else if (e.code === 'KeyZ' && (e.ctrlKey || e.metaKey)) this.undoLast();
      else if (e.code === 'KeyY' && (e.ctrlKey || e.metaKey)) this.redoLast();
      else if (e.code === 'KeyG') this.primary();
      else if (e.code === 'Escape') { this.drop(); this.stopPlacing(); this.render(); }
    });
    addEventListener('mousedown', (e) => {
      if (!this.active || !document.pointerLockElement || e.button !== 0) return;
      if (this.brush?.active) this.brush.setPainting(true); else this.primary();
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.brush?.setPainting(false); });
    addEventListener('wheel', (e) => {
      if (!this.active) return;
      if (this.brush?.active) this.brush.wheel(e.deltaY, e.shiftKey);
      else if (this.placing) this.add(Math.sign(e.deltaY));
    }, { passive: true });
  }
  private touchButton() {
    const b = document.createElement('button');
    b.id = 't-edit'; b.className = 'tb'; b.textContent = '✎';
    b.addEventListener('touchend', (e) => { e.preventDefault(); this.toggle(); b.classList.toggle('active', this.active); });
    document.body.appendChild(b);
  }
  private render() {
    if (!this.active) return;
    // asset names and the status (who changed what, server errors) come from the network: escaped
    const name = this.placing ? `Nuovo: <b>${esc(labelOf(this.placing.asset))}</b>` : this.carried ? `In mano: <b>${esc(labelOf(this.carried.asset))}</b>`
      : this.target ? `Vicino: <b>${esc(labelOf(this.target.asset))}</b>${this.target.fixed ? ' · 🔒 ' + esc(this.target.fixed) : ''}` : 'Avvicinati a un oggetto';
    const n = this.edits.added.length, m = Object.keys(this.edits.moved).length, r = this.edits.removed.length;
    const net = this.sync ? (this.sync.connected ? `🟢 mappa condivisa · ${this.sync.online} online` : '🟠 riconnessione…') : '⚪ solo su questo dispositivo';
    const st = `<div class="net">${net}${this.status ? ' · ' + esc(this.status) : ''}</div>`;
    if (this.touch) {
      this.ui.innerHTML = `${st}<div class="state">${name}</div>
        <button data-a="primary">${this.placing ? '＋ Metti' : this.carried ? '✋ Posa' : '✋ Prendi'}</button>
        <button data-a="remove">🗑</button><button data-a="rl">⟲</button><button data-a="rr">⟳</button>
        <button data-a="add">＋ Oggetti</button>${this.placing ? '<button data-a="prev">◀</button><button data-a="next">▶</button><button data-a="stop">✕ Fine</button>' : ''}
        <button data-a="dup" title="Duplica">⧉</button>
        <button data-a="brush" class="${this.brush?.active ? 'on' : ''}">🖌 Terreno</button>
        <button data-a="undo">↶</button><button data-a="redo">↷</button><button data-a="more">⋯</button>`;
      this.ui.querySelectorAll<HTMLButtonElement>('button').forEach((bt) => bt.addEventListener('touchend', (e) => {
        e.preventDefault();
        const a = bt.dataset.a;
        if (a === 'primary') this.primary(); else if (a === 'remove') this.remove(); else if (a === 'rl') this.rotate(1);
        else if (a === 'rr') this.rotate(-1); else if (a === 'add') this.add(); else if (a === 'prev') this.add(-1);
        else if (a === 'next') this.add(1); else if (a === 'dup') this.duplicate();
        else if (a === 'stop') { this.stopPlacing(); this.render(); } else if (a === 'undo') this.undoLast(); else if (a === 'redo') this.redoLast();
        else if (a === 'brush') this.toggleBrush();
        else if (a === 'more') { if (confirm('Esportare le modifiche in un file?')) this.exportJSON(); else if (!this.sync) this.reset(); }
      }));
    } else {
      this.ui.innerHTML = `${st}<div class="state">${name} · sulla mappa: ${n} aggiunti, ${m} spostati, ${r} eliminati</div>
        <div class="keys">G o clic prendi / posa · <a href="#" data-a="add">N oggetti</a> · <a href="#" data-a="dup">⧉ duplica (Ctrl+D)</a>
        · X elimina · Q R ruota · rotella: tipo · <a href="#" data-a="brush">P pennello terreno</a> · Ctrl+Z annulla · Ctrl+Y rifai · E esci
        · <a href="#" data-a="export">esporta</a>${this.sync ? '' : ' · <a href="#" data-a="reset">azzera</a>'}</div>`;
      this.ui.querySelector('[data-a="export"]')!.addEventListener('click', (e) => { e.preventDefault(); this.exportJSON(); });
      this.ui.querySelector('[data-a="add"]')!.addEventListener('click', (e) => { e.preventDefault(); this.openInventory(); });
      this.ui.querySelector('[data-a="dup"]')!.addEventListener('click', (e) => { e.preventDefault(); this.duplicate(); });
      this.ui.querySelector('[data-a="brush"]')!.addEventListener('click', (e) => { e.preventDefault(); this.toggleBrush(); });
      this.ui.querySelector('[data-a="reset"]')?.addEventListener('click', (e) => { e.preventDefault(); this.reset(); });
    }
  }
}

/** a real object (meshes of its own), not an instanced proxy whose meshes are drawn elsewhere */
export function hasRealMeshes(o: THREE.Object3D): boolean {
  let real = false;
  o.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh && m.visible) real = true; });
  return real;
}

/** an exact copy of an object: same geometry, materials, colours and textures
 * (shared, not reloaded), standing at its own origin like the source */
export function cloneObject(o: THREE.Object3D): THREE.Object3D {
  const c = o.clone(true);
  c.traverse((n) => { delete n.userData.edit; });   // child visibility as the source (LOD levels included)
  c.visible = true;
  return c;
}

const opLabel = (op: Op) => ({ move: 'ha spostato un oggetto', unmove: 'ha rimesso a posto un oggetto', remove: 'ha eliminato un oggetto',
  restore: 'ha ripristinato un oggetto', add: 'ha aggiunto un oggetto', paint: 'ha dipinto il terreno',
  unpaint: 'ha annullato una pennellata' })[op.k];

/** height of the lamp glass above the object's origin, per library asset (for the light) */
const lightHeights: Record<string, number> = {
  lamp_lungomare_double: 4.6, lamp_lungomare_swan: 4.9, lamp_piazza_four: 4.0, lamp_quay_lantern: 3.6,
  lamp_wall_bracket: -0.3, lamp_hanging: -0.8,
};

/**
 * A fixed pool of warm point lights placed on the nearest lit lamps (fixed count: no shader recompiles).
 *
 * The number of visible lights is part of every lit material's shader: the pool is hidden by day as a whole and
 * shown at dusk as a whole (warmup.ts compiles the night's shaders ahead, `alternates`), and at night a light with no
 * lamp near enough stays visible at zero strength: hiding it changed the count, and walking out of town at night
 * compiled every material again each time one more lamp fell out of reach.
 */
export class LampLights {
  group = new THREE.Group();
  private lights: THREE.PointLight[] = [];
  private pts: THREE.Vector3[];
  private t = 0;
  /** lamps found near the player: the first `used` lights stand on them */
  private used = 0;
  constructor(count: number, private lamps: { value: number }) {
    for (let i = 0; i < count; i++) {
      const l = new THREE.PointLight(0xffb066, 0, 22, 1.6);
      this.lights.push(l); this.group.add(l);
    }
    this.pts = this.lights.map(() => new THREE.Vector3());
  }
  /** the lights of the pool (warmup.ts compiles the night's shaders with them) */
  get all(): readonly THREE.PointLight[] { return this.lights; }
  update(dt: number, editor: Editor, x: number, z: number, extra: THREE.Vector3[] = []) {
    const on = this.lamps.value;
    // hidden by day, not just dimmed: a visible point light is paid for by every fragment of
    // every standard material, even at intensity 0
    this.group.visible = on > 0.02;
    if (!this.group.visible) return;
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.3;
      this.used = editor.lampLights(x, z, 90, this.pts, extra);
      for (let i = 0; i < this.used; i++) this.lights[i].position.copy(this.pts[i]);
    }
    this.lights.forEach((l, i) => { l.intensity = i < this.used ? 38 * on : 0; });
  }
}
