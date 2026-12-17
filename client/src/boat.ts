import * as THREE from 'three';
import { propCull } from './instances';
import { farCopy, mergeByMaterial } from './merge';
import type { Circle, Segment } from './colliders';
import type { Pt, Surface } from './decks';
import { gltfLoader } from './gltf';
import { fetchBuffer, worldUrl } from './world';
import { audioOut } from './audiosettings';

/**
 * A Mediterranean gozzo (11.2 m x 3.7 m, the proportions of the classic Sorrento gozzo) moored on the
 * north side of the ferry pier, opposite the GB Conte. Built in code like the ferry: lofted hull with
 * a rising sheer, teak deck, wheelhouse, cockpit benches and table, rails, fenders and a gangway to
 * the quay. The deck is a walkable surface and the hull, cabin and furniture are solid, so you can
 * step aboard from the pier and walk around her.
 * Local frame: x across, z along (bow at -z), y up from the waterline.
 */
export const BOAT_AT = { x: 3492, z: -637, yaw: Math.atan2(-55, -12.2) };  // behind the ferry, on the far side of its pier
const DECK = 1.02, QUAY = 1.3;

// hull sections from stern (z=L/2) to bow (z=-L/2): half-beam at deck, sheer height, keel depth
const SEC: [number, number, number, number][] = [
  [5.6, 1.55, 1.02, -0.55], [4.5, 1.78, 1.0, -0.85], [2.5, 1.85, 1.02, -0.95], [0, 1.82, 1.08, -0.95],
  [-2.5, 1.68, 1.18, -0.8], [-4.2, 1.32, 1.34, -0.45], [-5.2, 0.72, 1.5, 0.05], [-5.6, 0.06, 1.58, 0.55],
];

function hullGeometry(): THREE.BufferGeometry {
  // loft: for each section, points from port deck edge down round the keel to starboard deck edge
  const ring = (s: [number, number, number, number]): [number, number, number][] => {
    const [z, hb, sheer, keel] = s, pts: [number, number, number][] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8, a = Math.PI * t;                       // 0 at port rail, pi at starboard
      const x = -Math.cos(a) * hb;
      const y = sheer - (sheer - keel) * Math.pow(Math.sin(a), 0.72);
      pts.push([x, y, z]);
    }
    return pts;
  };
  const rings = SEC.map(ring), pos: number[] = [], idx: number[] = [];
  rings.forEach((r) => r.forEach((p) => pos.push(...p)));
  for (let s = 0; s < rings.length - 1; s++) for (let i = 0; i < 8; i++) {
    const a = s * 9 + i, b = a + 9;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  // transom
  const base = pos.length / 3;
  rings[0].forEach((p) => pos.push(...p));
  for (let i = 1; i < 8; i++) idx.push(base, base + i + 1, base + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const mat = (c: number, r = 0.55, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
function box(g: THREE.Group, w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material, ry = 0, rx = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, 0);
  mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); return mesh;
}
function cyl(g: THREE.Group, r0: number, r1: number, h: number, x: number, y: number, z: number, material: THREE.Material, rz = 0, rx = 0) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, 12), material);
  mesh.position.set(x, y, z); mesh.rotation.set(rx, 0, rz);
  mesh.castShadow = true; g.add(mesh); return mesh;
}

export interface DrivableBoat { name:string; at:{x:number;z:number;yaw:number}; group:THREE.Group; floors:Surface[]; walls:Segment[]; circles:Circle[]; deckY:number; len:number; beam:number; helm:[number,number]; wheel?:THREE.Mesh; prop?:THREE.Mesh; wake?:THREE.Mesh; refresh():void;
  /** her berth (moorings.ts) and her passerella to the quay */
  home:{x:number;z:number;yaw:number}; passerella:Passerella; }

const PASS_W = 0.42;          // half the passerella's walkable width (a walker is 0.3 m round: 0.24 m to spare)

/**
 * The boarding plank at the stern, moored stern to the quay as boats are at Carloforte: 2.6 m (the side gangways were
 * 4.6 and 7), hinged on the stern, resting on the quay whenever she lies stopped with her stern to one (at her berth or
 * wherever she was left: GozzoDrive.quayAstern). It is raised when somebody aboard walks away from the stern, while she
 * is under way and when there is no quay astern; walking back to the stern lowers it again (GozzoDrive.update).
 */
export class Passerella {
  readonly group = new THREE.Group();
  /** 0 down on the quay .. 1 raised */
  up = 0;
  /** how far it reaches past the hinge, flat, when down */
  reach = 0;
  /** the height of the quay it rests on */
  quay = 0;
  private downAngle = 0;
  /** the quay at her berth (moorings.ts) */
  readonly berth: number;
  constructor(parent: THREE.Group, readonly hingeY: number, readonly hingeZ: number, quay: number, readonly len = 2.6) {
    this.berth = quay;
    this.setQuay(quay);
    this.group.position.set(0, hingeY, hingeZ);
    const teak = mat(0xb08954, 0.8), steel = mat(0xb9bec2, 0.35, 0.7);
    box(this.group, 0.55, 0.05, len, 0, 0, len / 2, teak);
    for (let i = 1; i < 6; i++) box(this.group, 0.55, 0.012, 0.03, 0, 0.03, (len * i) / 6, mat(0x8a6a3e, 0.85));   // treads
    for (const sx of [-0.27, 0.27]) {
      box(this.group, 0.025, 0.025, len, sx, 0.62, len / 2, steel);
      for (const t of [0.12, len / 2, len - 0.12]) cyl(this.group, 0.012, 0.012, 0.62, sx, 0.31, t, steel);
    }
    parent.add(this.group);
    mergeByMaterial(this.group, { dedupe: true });         // a few draw calls instead of eleven (merge.ts)
    this.pose();
  }
  get down() { return this.up < 0.02; }
  /** rest on a quay this high: the plank keeps its length, so it reaches as far as the drop allows */
  setQuay(quay: number) {
    if (quay === this.quay && this.reach) return;
    this.quay = quay;
    this.reach = Passerella.reachFor(this.len, this.hingeY, quay);
    this.downAngle = Math.atan2(quay - this.hingeY, this.reach);
    this.pose();
  }
  static reachFor(len: number, hingeY: number, quay: number) { return Math.sqrt(Math.max(0.25, len * len - (quay - hingeY) ** 2)); }
  /** pitch about the hinge: the far end lifts with a negative rotation about x */
  private pose() {
    const t = this.up * this.up * (3 - 2 * this.up), a = this.downAngle + (THREE.MathUtils.degToRad(78) - this.downAngle) * t;
    this.group.rotation.x = -a;
  }
  update(dt: number, raise: boolean) {
    const want = raise ? 1 : 0;
    if (this.up === want) return;
    this.up = Math.max(0, Math.min(1, this.up + Math.sign(want - this.up) * dt / 1.4));
    this.pose();
  }
  /** its walkable surface and side rails while down, in the boat's frame (w: to the world) */
  surfaces(w: (x: number, z: number) => Pt, floors: Surface[], walls: Segment[]) {
    if (!this.down) return;
    const z0 = this.hingeZ - 0.15, z1 = this.hingeZ + this.reach;
    floors.push({ ring: [w(-PASS_W, z0), w(PASS_W, z0), w(PASS_W, z1), w(-PASS_W, z1)],
      a: w(0, z0), b: w(0, z1), ya: this.hingeY, yb: this.quay, ceiling: false });
    const top = Math.max(this.hingeY, this.quay) + 1.0;
    for (const sx of [-PASS_W, PASS_W]) {
      const [ax, az] = w(sx, this.hingeZ), [bx, bz] = w(sx, z1 - 0.3);
      walls.push({ x0: ax, z0: az, x1: bx, z1: bz, top });
    }
  }
}
export class Gozzo implements DrivableBoat {
  deckY=DECK; len=11.2; beam=3.7; helm:[number,number]=[0.75,0.55];
  group = new THREE.Group();
  at = { ...BOAT_AT };
  home = { ...BOAT_AT };
  passerella: Passerella;
  wheel?: THREE.Mesh;
  prop?: THREE.Mesh;
  wake?: THREE.Mesh;
  floors: Surface[] = [];
  walls: Segment[] = [];
  circles: Circle[] = [];

  constructor(at?: { x: number; z: number; yaw: number }, quay = QUAY, public name = 'gozzo') {
    if (at) { this.at = { ...at }; this.home = { ...at }; }
    const g = this.group;
    g.position.set(this.at.x, 0, this.at.z); g.rotation.y = this.at.yaw; g.name = name;
    const white = mat(0xf4f1ea, 0.35), navy = mat(0x14406e, 0.4), teak = mat(0xb08954, 0.8),
      cream = mat(0xe8ddc8, 0.7), glass = mat(0x1c2e3a, 0.15, 0.4), steel = mat(0xb9bec2, 0.35, 0.7),
      dark = mat(0x2b2f33, 0.6);

    const hull = new THREE.Mesh(hullGeometry(), white);
    hull.castShadow = hull.receiveShadow = true; g.add(hull);
    // navy boot-top stripe and rubbing strake following the sheer
    for (const side of [-1, 1]) {
      const pts = SEC.map(([z, hb, sheer]) => new THREE.Vector3(side * (hb + 0.02), sheer - 0.34, z));
      const stripe = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.09, 6), navy);
      g.add(stripe);
      const railPts = SEC.map(([z, hb, sheer]) => new THREE.Vector3(side * hb, sheer + 0.02, z));
      g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 32, 0.045, 6), teak));
    }
    // deck (teak) inset inside the bulwark, and the bulwark cap
    const deckShape = new THREE.Shape();
    SEC.forEach(([z, hb], i) => { const x = -(hb - 0.16); i ? deckShape.lineTo(x, -z) : deckShape.moveTo(x, -z); });
    [...SEC].reverse().forEach(([z, hb]) => deckShape.lineTo(hb - 0.16, -z));
    const deck = new THREE.Mesh(new THREE.ShapeGeometry(deckShape), teak);
    deck.rotation.x = -Math.PI / 2; deck.position.y = DECK; deck.receiveShadow = true; g.add(deck);
    for (let i = 0; i < 9; i++) box(g, 3.1 - Math.abs(i - 4) * 0.12, 0.012, 0.03, 0, DECK + 0.006, -4.6 + i * 1.15, mat(0x8a6a3e, 0.85));

    // wheelhouse with windows all round and a white roof
    box(g, 2.3, 1.55, 2.6, 0, DECK + 0.78, -1.7, white);
    box(g, 2.34, 0.62, 2.64, 0, DECK + 1.22, -1.7, glass);
    box(g, 2.5, 0.09, 2.85, 0, DECK + 1.62, -1.7, white);
    box(g, 0.8, 1.3, 0.06, 0, DECK + 0.66, -0.38, dark);                    // aft door
    cyl(g, 0.03, 0.03, 1.1, 0.9, DECK + 2.2, -2.6, steel);                  // aerials
    cyl(g, 0.025, 0.025, 0.9, -0.9, DECK + 2.1, -2.6, steel);
    box(g, 0.5, 0.16, 0.34, 0, DECK + 1.78, -2.2, white);                   // radar
    // foredeck: hatch, anchor windlass, cleats
    box(g, 1.1, 0.14, 1.3, 0, 1.32, -4.1, cream);
    box(g, 0.55, 0.3, 0.45, 0, 1.5, -5.0, steel);
    cyl(g, 0.05, 0.05, 0.7, 0, 1.42, -5.45, steel, 0, Math.PI / 2.4);       // anchor roller
    // cockpit: U-shaped bench with cushions (open in the middle aft, the way to the passerella), table, helm seat
    for (const side of [-1, 1]) {
      box(g, 1.03, 0.45, 0.55, side * 0.935, DECK + 0.23, 4.95, white);
      box(g, 1.03, 0.16, 0.6, side * 0.935, DECK + 0.53, 4.95, navy);
    }
    // two teak steps up to the transom, where the passerella is hinged
    box(g, 0.8, 0.13, 0.3, 0, DECK + 0.13, 5.1, teak); box(g, 0.8, 0.26, 0.25, 0, DECK + 0.2, 5.38, teak);
    for (const side of [-1, 1]) {
      box(g, 0.55, 0.45, 3.4, side * 1.32, DECK + 0.23, 3.1, white);
      box(g, 0.6, 0.16, 3.4, side * 1.32, DECK + 0.53, 3.1, navy);
    }
    box(g, 1.5, 0.07, 0.9, 0, DECK + 0.72, 3.6, teak);
    cyl(g, 0.05, 0.07, 0.68, 0, DECK + 0.36, 3.6, steel);
    box(g, 0.62, 0.9, 0.55, 0.75, DECK + 0.45, 0.55, cream);                // helm seat
    this.wheel = cyl(g, 0.26, 0.26, 0.05, 0.75, DECK + 1.05, 0.05, dark, 0, Math.PI / 3); // wheel
    // stainless rails round the foredeck and cockpit, stanchions
    for (const side of [-1, 1]) {
      const pts = SEC.slice(2).map(([z, hb, sheer]) => new THREE.Vector3(side * (hb - 0.14), sheer + 0.52, z));
      g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.022, 6), steel));
      for (const [z, hb, sheer] of SEC.slice(2)) cyl(g, 0.018, 0.018, 0.52, side * (hb - 0.14), sheer + 0.26, z, steel);
    }
    // fenders on the pier side (starboard, +x faces the pier), mooring lines, ensign staff
    for (const z of [-3.4, -0.6, 2.4, 4.6]) cyl(g, 0.13, 0.13, 0.62, 1.92, 0.62, z, navy);
    cyl(g, 0.02, 0.03, 1.5, 0, 1.75, 5.55, teak, 0, -0.35);
    const flag = box(g, 0.02, 0.34, 0.55, 0, 2.28, 5.85, mat(0x1d7a4a, 0.8));
    flag.rotation.x = -0.2;
    // swim platform and ladder at the stern
    box(g, 2.6, 0.09, 0.7, 0, 0.32, 5.95, teak);
    for (const side of [-1, 1]) cyl(g, 0.02, 0.02, 0.75, 0.8 + side * 0.18, 0.0, 6.28, steel);
    this.prop = cyl(g, 0.34, 0.34, 0.05, 0, -0.62, 5.75, mat(0x8a6a2e, 0.4, 0.6), 0, Math.PI / 2);
    const wakeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
    this.wake = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 14), wakeMat);
    this.wake.rotation.x = -Math.PI / 2; this.wake.position.set(0, 0.06, 12.5); g.add(this.wake);
    // the passerella, hinged on the transom
    this.passerella = new Passerella(g, 1.42, 5.55, quay);
    // 78 boxes and tubes on 26 materials (many alike): a few draw calls (merge.ts); the wheel, the propeller, the wake
    // and the passerella move, and stay apart
    mergeByMaterial(g, { keep: [this.wheel, this.prop, this.wake, this.passerella.group], dedupe: true });

    // ---- walkable surfaces and collisions, in world coordinates
    this.refresh();
  }

  /** recompute walkable surfaces and collisions at the boat's current position */
  refresh() {
    this.floors = []; this.walls = []; this.circles = [];
    const w = (x: number, z: number): Pt => {
      const c = Math.cos(this.at.yaw), s = Math.sin(this.at.yaw);
      return [this.at.x + x * c + z * s, this.at.z - x * s + z * c];
    };
    const outline: Pt[] = [];
    SEC.forEach(([z, hb]) => outline.push(w(-(hb - 0.2), z)));
    [...SEC].reverse().forEach(([z, hb]) => outline.push(w(hb - 0.2, z)));
    this.floors.push({ ring: outline, y: DECK });
    this.floors.push({ ring: [w(-1.3, 5.6), w(1.3, 5.6), w(1.3, 6.3), w(-1.3, 6.3)], y: 0.36 });  // swim platform
    // the steps up to the transom, then the passerella when it is down
    this.floors.push({ ring: [w(-PASS_W, 4.85), w(PASS_W, 4.85), w(PASS_W, 5.5), w(-PASS_W, 5.5)],
      a: w(0, 4.85), b: w(0, 5.5), ya: DECK, yb: 1.42, ceiling: false });
    this.passerella.surfaces(w, this.floors, this.walls);
    // hull sides solid, transom (open at the passerella while it is down), cabin, benches, table
    const seg = (x0: number, z0: number, x1: number, z1: number, top = 2.2) => {
      const [ax, az] = w(x0, z0), [bx, bz] = w(x1, z1);
      this.walls.push({ x0: ax, z0: az, x1: bx, z1: bz, top });
    };
    for (let i = 0; i < SEC.length - 1; i++) {
      const [z0, hb0] = SEC[i], [z1, hb1] = SEC[i + 1];
      seg(-(hb0 - 0.18), z0, -(hb1 - 0.18), z1);                            // port
      seg(hb0 - 0.18, z0, hb1 - 0.18, z1);                                  // starboard
    }
    if (this.passerella.down) { seg(-1.37, 5.6, -PASS_W, 5.6); seg(PASS_W, 5.6, 1.37, 5.6); } else seg(-1.37, 5.6, 1.37, 5.6);
    seg(-1.15, -3.0, 1.15, -3.0, DECK + 1.7); seg(-1.15, -0.4, 1.15, -0.4, DECK + 1.7);
    seg(-1.15, -3.0, -1.15, -0.4, DECK + 1.7); seg(1.15, -3.0, 1.15, -0.4, DECK + 1.7);
    seg(-1.45, 4.68, -PASS_W, 4.68, DECK + 0.62); seg(PASS_W, 4.68, 1.45, 4.68, DECK + 0.62);   // aft bench, open aft
    seg(-1.05, 1.4, -1.05, 4.8, DECK + 0.62); seg(1.05, 1.4, 1.05, 4.8, DECK + 0.62);
    const circ = (x: number, z: number, r: number, top: number) => {
      const [cx, cz] = w(x, z); this.circles.push({ x: cx, z: cz, r, top });
    };
    circ(0, 3.6, 0.55, DECK + 0.76); circ(0.75, 0.55, 0.4, DECK + 0.92); circ(0, -4.1, 0.6, 1.4);
  }
}

/** External GLB boats (runtime-loaded; binary GLBs cannot go through the snapshot push).
 *  Fishing trawler, sailboat and speedboat by vinish.dev, CC BY 4.0 (https://vinish.dev/free-3d-models/);
 *  centre-console fishing boat CC0 via 3dassets.dev. Deck/colliders/gangway are ours, like the gozzo. */
/** a boat model from its .glb.b64, scaled to its length, centred, at its waterline and merged: loaded once per kind */
const boatModels = new Map<string, Promise<THREE.Object3D>>();
/** where a boat turns into its one-mesh copy (m), at the full detail of the graphics tier (quality.ts) */
const FAR_BOAT = 90;
/** the far level's distance follows the tier's detail: about 40 m on a phone's low tier, 90 m on a computer */
function adaptLod(lod: THREE.LOD): THREE.LOD {
  const update = lod.update.bind(lod);
  lod.update = (camera: THREE.Camera) => {
    if (lod.levels[1]) lod.levels[1].distance = Math.max(30, FAR_BOAT * Math.min(1, 0.25 + propCull.value));
    update(camera);
  };
  return lod;
}
function boatModel(url:string, len:number, waterline:number): Promise<THREE.Object3D> {
  const key=`${url}|${len}|${waterline}`;
  let p=boatModels.get(key);
  if(!p){
    p=fetchBuffer(worldUrl(import.meta.env.BASE_URL + url)).then(async(buf)=>{ const txt=new TextDecoder().decode(buf);
      const bin=atob(txt.trim()); const bytes=new Uint8Array(bin.length);
      for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
      const g=await gltfLoader().parseAsync(bytes.buffer,'');
      const inner=g.scene; const bb=new THREE.Box3().setFromObject(inner); const size=bb.getSize(new THREE.Vector3());
      const s=len/Math.max(size.x,size.z); inner.scale.setScalar(s);
      const bb2=new THREE.Box3().setFromObject(inner); const c=bb2.getCenter(new THREE.Vector3());
      inner.position.set(-c.x,-waterline,-c.z); inner.rotation.y=Math.PI; // bow (+z in the file) to -z
      inner.traverse((o)=>{ if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true;} });
      mergeByMaterial(inner, { dedupe: true });             // a draw call per material, not per part (merge.ts)
      // beyond a few dozen metres one mesh of the boat's colours (merge.ts farCopy): the moored boats of the port
      // were 280 of a phone's 600 draw calls there, each sailboat 21 of them
      const lod = new THREE.LOD();
      lod.addLevel(inner, 0);
      const holder = new THREE.Group(); holder.add(inner.clone());
      const far = farCopy(holder);
      if (far) lod.addLevel(far, FAR_BOAT);
      return lod;
    });
    p.catch(()=>boatModels.delete(key));                    // a failed load is tried again by the next boat
    boatModels.set(key,p);
  }
  return p;
}

export class ExternalBoat implements DrivableBoat {
  group=new THREE.Group(); floors:Surface[]=[]; walls:Segment[]=[]; circles:Circle[]=[];
  home:{x:number;z:number;yaw:number}; passerella:Passerella;
  constructor(public name:string, public at:{x:number;z:number;yaw:number}, url:string,
              public len:number, public beam:number, public deckY:number, waterline:number, quay = 1.45) {
    this.home={...at};
    this.group.position.set(at.x,0,at.z); this.group.rotation.y=at.yaw; this.group.name=name;
    // the passerella, hinged on the stern's edge
    this.passerella=new Passerella(this.group,deckY+0.03,len/2-0.3,quay);
    // the boats of a kind share one model: its geometry and pictures once in memory and on the card, however many lie
    // at the quays (two sailboats, two speedboats, two trawlers: each used to load and decode its own copy)
    boatModel(url,len,waterline).then((model)=>{ this.group.add(adaptLod(model.clone() as THREE.LOD)); })
      .catch(()=>{ /* offline: deck/colliders still work */ });
    this.refresh();
  }
  helm:[number,number]=[0.4,0.6];
  refresh(){
    this.floors=[];this.walls=[];this.circles=[];
    const w=(x:number,z:number):Pt=>{const c=Math.cos(this.at.yaw),s=Math.sin(this.at.yaw);
      return [this.at.x+x*c+z*s,this.at.z-x*s+z*c];};
    const hb=this.beam/2-0.15, hl=this.len/2-0.3;
    this.floors.push({ring:[w(-hb,-hl),w(hb,-hl),w(hb,hl),w(-hb,hl)],y:this.deckY});
    this.passerella.surfaces(w,this.floors,this.walls);
    const seg=(x0:number,z0:number,x1:number,z1:number,top=this.deckY+1.1)=>{const[ax,az]=w(x0,z0),[bx,bz]=w(x1,z1);
      this.walls.push({x0:ax,z0:az,x1:bx,z1:bz,top});};
    seg(-hb,-hl,-hb,hl); seg(-hb,-hl,hb,-hl); seg(hb,-hl,hb,hl);
    if(this.passerella.down){ seg(-hb,hl,-PASS_W,hl); seg(PASS_W,hl,hb,hl); } else seg(-hb,hl,hb,hl);   // stern, open at the passerella
  }
}

interface BoatDeps {
  player: { pos: THREE.Vector3; yaw: number; stick: { x: number; y: number } };
  heightAt: (x: number, z: number) => number;
  sync: (b: DrivableBoat) => void;          // publish decks + colliders at the new position
  camera: THREE.PerspectiveCamera;
  /** what you can stand on ashore at (x, z): the ground and the quay decks, not the boats (for the passerella) */
  quayAt?: (x: number, z: number) => number;
  /** a boat came to rest where her skipper left her: kept there for everybody (boatsave.ts) */
  left?: (b: DrivableBoat) => void;
  /** the passerellas lying on a quay changed: each from its hinge to its far end, to open the quay's edge there */
  openings?: (list: [number, number, number, number][]) => void;
}

/**
 * Driving the gozzo, modelled on the car logic: F (or the ⚓ button) at the helm to take her out,
 * W/S throttle ahead/astern, A/D rudder, F again to step off. She accelerates and coasts like a
 * boat, turns only with way on, lifts her bow, heels in a turn, bobs at rest, throws a wake, and
 * the wheel and propeller turn with the engine, which you can hear.
 */
export class GozzoDrive {
  driving = false;
  speed = 0;                          // m/s, + ahead
  private throttle = 0;
  private rudder = 0;
  private keys = new Set<string>();
  private t = 0;
  private prompt: HTMLButtonElement;
  private hud: HTMLDivElement;
  private pads: HTMLDivElement;
  private audio?: { ctx: AudioContext; osc: OscillatorNode; gain: GainNode };

  private boat: DrivableBoat;
  /** the boat her skipper stepped off, coasting until she stops (then she is saved where she lies) */
  private left?: DrivableBoat;
  /** each boat's quay astern, for the position it was found at (quayAstern) */
  private astern = new Map<DrivableBoat, { key: string; quay: number }>();
  private openKey = '';
  constructor(private boats: DrivableBoat[], private deps: BoatDeps) { this.boat=boats[0];
    const mk = (css: string) => { const el = document.createElement('div'); el.style.cssText = css; document.body.append(el); return el; };
    this.prompt = document.createElement('button');
    this.prompt.textContent = '⚓ Guida la barca (F)';
    this.prompt.id = 'boat-prompt';   // placed by style.css (on a phone by the right thumb, not mid-screen)
    this.prompt.style.cssText = 'z-index:30;display:none;' +
      'padding:10px 16px;border-radius:999px;border:0;background:rgba(10,40,70,.85);color:#fff;font-size:16px';
    this.prompt.onclick = () => { this.pick(); if (!this.driving && !this.nearHelm() && this.inWaterNearBoat()) this.climbAboard(); else this.toggle(); };
    document.body.append(this.prompt);
    this.hud = mk('position:fixed;left:50%;bottom:120px;transform:translateX(-50%);z-index:30;display:none;' +
      'padding:6px 14px;border-radius:999px;background:rgba(0,0,0,.55);color:#fff;font-size:15px');
    this.pads = mk('position:fixed;right:14px;bottom:150px;z-index:30;display:none');
    const exit = document.createElement('button');
    exit.textContent = '🚪';
    exit.style.cssText = 'width:52px;height:52px;border-radius:50%;border:0;background:rgba(10,40,70,.7);color:#fff;font-size:22px';
    exit.onclick = () => { if (this.driving) this.toggle(); };
    this.pads.append(exit);
    addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'KeyF' && this.driving) this.toggle();
      else if (e.code === 'KeyF') { this.pick();
        if (this.nearHelm()) this.toggle(); else if (this.inWaterNearBoat()) this.climbAboard(); }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    // closing the page at the helm, or while she still coasts: she stays where she is
    addEventListener('visibilitychange', () => {
      const b = this.driving ? this.boat : this.left;
      if (document.hidden && b) this.deps.left?.(b);
    });
  }

  private pick(){ if(this.driving) return; const p=this.deps.player.pos;
    this.boat=[...this.boats].sort((a,b)=>Math.hypot(p.x-a.at.x,p.z-a.at.z)-Math.hypot(p.x-b.at.x,p.z-b.at.z))[0]; }
  private helmWorld(): [number, number] {
    const { x, z, yaw } = this.boat.at, c = Math.cos(yaw), s = Math.sin(yaw), [hx,hz]=this.boat.helm;
    return [x + hx * c + hz * s, z - hx * s + hz * c];
  }
  /** swimming beside the hull: close enough to grab the rail and climb aboard */
  private inWaterNearBoat() {
    const p = this.deps.player.pos, b = this.boat.at;
    return p.y < 0.7 && Math.hypot(p.x - b.x, p.z - b.z) < this.boat.len/2 + 2.5;
  }
  private climbAboard() {
    const b = this.boat.at, c = Math.cos(b.yaw), s = Math.sin(b.yaw), p = this.deps.player;
    // onto the aft deck, by the swim platform ladder
    const az=this.boat.len/2-1.2; p.pos.x = b.x + 0.8 * c + az * s;
    p.pos.z = b.z - 0.8 * s + az * c;
    p.pos.y = this.boat.deckY + 1.8;
    p.yaw = b.yaw;
  }
  private nearHelm() {
    const [hx, hz] = this.helmWorld(), p = this.deps.player.pos;
    return Math.hypot(p.x - hx, p.z - hz) < 2.2;
  }
  private toggle() {
    this.driving = !this.driving;
    if (this.driving) {
      if (this.left && this.left !== this.boat) this.rest(this.left);   // the last one still coasting stops there
      this.left = undefined;
      this.engine(true);
    } else { this.throttle = 0; this.engine(false); this.left = this.boat; }
    this.pads.style.display = this.driving ? 'flex' : 'none';
    this.hud.style.display = this.driving ? 'block' : 'none';
  }
  /** she has come to rest: kept there */
  private rest(b: DrivableBoat) { this.speed = 0; this.left = undefined; this.deps.left?.(b); }
  /** she makes way along her heading, unless her bow or stern would run aground (the water must be deep enough) */
  private advance(b: DrivableBoat, dt: number) {
    const nx = b.at.x - Math.sin(b.at.yaw) * this.speed * dt, nz = b.at.z - Math.cos(b.at.yaw) * this.speed * dt;
    const hl = b.len / 2 - 0.5, sx = Math.sin(b.at.yaw) * hl, sz = Math.cos(b.at.yaw) * hl;
    if (this.deps.heightAt(nx - sx, nz - sz) < 0.1 && this.deps.heightAt(nx + sx, nz + sz) < 0.1) { b.at.x = nx; b.at.z = nz; }
    else this.speed *= 0.4;
  }
  /** where the others left the boats (all of them on connecting: the rest go back to their berths) */
  place(list: { id: string; x: number; z: number; yaw: number }[], full?: boolean) {
    const by = new Map(list.map((l) => [l.id, l]));
    for (const b of this.boats) {
      if ((this.driving && b === this.boat) || b === this.left) continue;   // ours, under way
      const l = by.get(b.name);
      if (l) Object.assign(b.at, { x: l.x, z: l.z, yaw: l.yaw });
      else if (full) Object.assign(b.at, b.home);
    }
  }
  /**
   * The height of the quay her stern lies against, for her passerella, or NaN when there is none within its reach.
   * At her berth it is the surveyed one (moorings.ts); anywhere else the ground astern is searched for an edge high
   * enough (0.45 m, the low quays) with level ground beyond it where the plank's end can rest.
   */
  quayAstern(b: DrivableBoat): number {
    const key = `${b.at.x.toFixed(2)},${b.at.z.toFixed(2)},${b.at.yaw.toFixed(3)}`, known = this.astern.get(b);
    if (known?.key === key) return known.quay;
    const dyaw = b.at.yaw - b.home.yaw;
    const quay = Math.hypot(b.at.x - b.home.x, b.at.z - b.home.z) < 0.8 && Math.abs(Math.atan2(Math.sin(dyaw), Math.cos(dyaw))) < 0.1
      ? b.passerella.berth : this.findQuay(b);
    this.astern.set(b, { key, quay });
    return quay;
  }
  private findQuay(b: DrivableBoat): number {
    const at = this.deps.quayAt, p = b.passerella;
    if (!at) return NaN;
    const s = Math.sin(b.at.yaw), c = Math.cos(b.at.yaw), hx = b.at.x + p.hingeZ * s, hz = b.at.z + p.hingeZ * c;
    const g = (t: number) => at(hx + s * t, hz + c * t);
    for (let t = 0.1; t < p.len; t += 0.1) {
      if (g(t) < 0.45) continue;                       // the quay's edge
      const q = g(t + 0.35);                           // just inside it
      if (q < 0.45 || Math.abs(q - g(t)) > 0.3) return NaN;
      const r = Passerella.reachFor(p.len, p.hingeY, q);
      if (r < t + 0.35) return NaN;                    // the plank would not reach past the edge
      return Math.abs(g(r) - q) < 0.3 ? Math.round(q * 100) / 100 : NaN;   // its end rests on level ground
    }
    return NaN;
  }
  private engine(on: boolean) {
    if (on && !this.audio) {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 55;
      const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 320;
      const gain = ctx.createGain(); gain.gain.value = 0;
      osc.connect(filter).connect(gain).connect(audioOut(ctx, 'vehicles')); osc.start();
      this.audio = { ctx, osc, gain };
    }
    if (this.audio) {
      void this.audio.ctx.resume();
      this.audio.gain.gain.linearRampToValueAtTime(on ? 0.05 : 0, this.audio.ctx.currentTime + 0.4);
    }
  }

  update(dt: number) {
    this.t += dt;
    if(!this.driving) this.pick();
    const b = this.boat;
    const board = !this.driving && !this.nearHelm() && this.inWaterNearBoat();
    this.prompt.textContent = board ? '🧗 Sali a bordo (F)' : '⚓ Guida la barca (F)';
    this.prompt.style.display = !this.driving && (this.nearHelm() || board) ? 'block' : 'none';
    if (this.driving) {
      // the same inputs as the car (car/drive.ts controls()): joystick up = throttle, down = brake
      // and astern, sideways = rudder, all analogue with the same dead zones
      const st = this.deps.player.stick;
      const accel = Math.max(this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0,
        st.y < -0.15 ? Math.min(1, (-st.y - 0.15) / 0.7) : 0);
      const brake = Math.max(this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0,
        st.y > 0.2 ? Math.min(1, (st.y - 0.2) / 0.6) : 0);
      this.throttle += ((accel - brake * 0.55) - this.throttle) * Math.min(1, dt * 2.4);
      if (Math.abs(st.x) > 0.08) this.rudder = -Math.sign(st.x) * Math.min(1, (Math.abs(st.x) - 0.08) / 0.8) ** 1.3;
      else {
        const want = (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0)
          - (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0);
        this.rudder += Math.max(-dt * (want === 0 ? 5 : 3.2), Math.min(dt * (want === 0 ? 5 : 3.2), want - this.rudder));
      }
      // thrust, hull drag, and a turn that needs way on (like the car, but on water)
      this.speed += (this.throttle * 4.2 - this.speed * 0.14 - Math.sign(this.speed) * this.speed * this.speed * 0.010) * dt;
      this.speed = Math.max(-2.2, Math.min(9.5, this.speed));
      const turn = this.rudder * Math.min(1, Math.abs(this.speed) / 2.2) * 0.55 * Math.sign(this.speed || 1);
      b.at.yaw += turn * dt;
      this.advance(b, dt);
      // the helmsman stands at the wheel and looks where she points
      const [hx, hz] = this.helmWorld(), p = this.deps.player;
      p.pos.x = hx; p.pos.z = hz; p.pos.y = b.deckY + 1.8; p.yaw = b.at.yaw;
      const knots = Math.abs(this.speed) * 1.944;
      this.hud.textContent = `⚓ ${knots.toFixed(1)} nodi · joystick: su gas, giù freno/retro, ai lati timone · 🚪 scendi`;
      if (this.audio) this.audio.osc.frequency.value = 55 + Math.abs(this.throttle) * 85 + Math.abs(this.speed) * 4;
    } else if (this.left) {
      // she coasts to a stop when you step off (aground she stops at once), and is kept where she comes to rest
      this.speed *= Math.max(0, 1 - dt * 0.25);
      if (Math.abs(this.speed) > 0.05) this.advance(this.left, dt); else this.rest(this.left);
    }
    // animation of the one under way (or the nearest): bobbing and rolling at rest, bow up and heel in a turn
    const a = this.driving ? b : this.left ?? b;
    const way = Math.min(1, Math.abs(this.speed) / 6);
    a.group.position.set(a.at.x, Math.sin(this.t * 0.9) * 0.05 * (1 - way * 0.6), a.at.z);
    a.group.rotation.set(
      Math.sin(this.t * 0.7) * 0.008 - way * 0.035,           // pitch: bow lifts with speed
      a.at.yaw,
      Math.sin(this.t * 0.55) * 0.012 + this.rudder * way * 0.06);  // roll: heel in the turn
    if (a.wheel) a.wheel.rotation.z = -this.rudder * 1.6;
    if (a.prop) a.prop.rotation.y += (this.driving ? this.throttle * 22 : this.speed * 3) * dt;
    if (a.wake) {
      const m = a.wake.material as THREE.MeshBasicMaterial;
      m.opacity = way * 0.4;
      a.wake.scale.set(1 + way, 0.4 + way * 1.6, 1);
    }
    if (this.driving) {
      // chase camera behind and above the boat, like the car: on a phone the helm view was unusable
      const back = Math.max(20,b.len*2.1), up = Math.max(11,b.len*1.15);
      const cx = b.at.x + Math.sin(b.at.yaw) * back, cz = b.at.z + Math.cos(b.at.yaw) * back;
      const cam = this.deps.camera;
      cam.position.set(cx, up, cz);
      cam.lookAt(b.at.x - Math.sin(b.at.yaw) * 4, 1.2, b.at.z - Math.cos(b.at.yaw) * 4);
    }
    // each passerella: down on the quay her stern lies against (at her berth or wherever she was left), raised under
    // way, with no quay astern, and when somebody aboard walks away from the stern (back at the stern it comes down)
    const pl = this.deps.player.pos, open: [number, number, number, number][] = [];
    for (const bb of this.boats) {
      const c = Math.cos(bb.at.yaw), s = Math.sin(bb.at.yaw), dx = pl.x - bb.at.x, dz = pl.z - bb.at.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const aboard = Math.abs(lx) < bb.beam / 2 && Math.abs(lz) < bb.len / 2 && pl.y - 1.7 > bb.deckY - 0.4;
      const byStern = lz > bb.len / 2 - 2.4 && Math.abs(lx) < 1.6;
      const moving = (this.driving && bb === b) || bb === this.left;
      const quay = moving ? NaN : this.quayAstern(bb);
      if (!Number.isNaN(quay)) bb.passerella.setQuay(quay);
      bb.passerella.update(dt, Number.isNaN(quay) || (aboard && !byStern));
      if (bb.passerella.down) {
        const p = bb.passerella, z1 = p.hingeZ + p.reach;
        open.push([bb.at.x + p.hingeZ * s, bb.at.z + p.hingeZ * c, bb.at.x + z1 * s, bb.at.z + z1 * c]);
      }
    }
    const key = open.map((o) => o.map((v) => v.toFixed(2)).join(',')).join(';');
    if (key !== this.openKey) { this.openKey = key; this.deps.openings?.(open); }
    for(const bb of this.boats){ if(bb!==a){bb.group.position.set(bb.at.x,0,bb.at.z);bb.group.rotation.y=bb.at.yaw;} bb.refresh(); this.deps.sync(bb); }
  }
}

/** the big pier's north strip as a solid quay deck at 1.45 m: the terrain under the port texture slopes there (it was
 *  the first gozzo's, now it is the quay's for everybody) */
export function pierQuay(): Surface[] {
  const q = (s: number, d: number): Pt => [3489.2 + 0.9763 * s - 0.2166 * d, -627.7 + 0.2166 * s + 0.9763 * d];
  return [{ ring: [q(-22, -0.6), q(48, -0.6), q(48, 14), q(-22, 14)], y: 1.45 }];
}

/**
 * The quay face in front of the gozzo, rebuilt as a proper vertical wall: the terrain under the
 * port texture slopes, so the waterline showed a ramp instead of a 90-degree quay wall.
 */
/** water-side ring along the quay wall, to carve protruding terrain/texture below water */
export function quayBasin(): Pt[] {
  const q=(s:number,d:number):Pt=>[3489.2+0.9763*s-0.2166*d,-627.7+0.2166*s+0.9763*d];
  return [q(-22,-0.35),q(48,-0.35),q(48,-20),q(-22,-20)];
}
export function quayWall(): THREE.Group {
  const g = new THREE.Group();
  const yaw = Math.atan2(-55, -12.2);
  g.position.set(3489.2, 0, -627.7); g.rotation.y = yaw; g.name = 'quay-wall';
  const concrete = mat(0xb9b3a8, 0.9), dark = mat(0x6e6a62, 0.95), coping = mat(0xcac3b6, 0.85);
  box(g, 0.6, 4.6, 70, 0, -0.95, -13, concrete);            // vertical face, from below water to the deck
  box(g, 0.66, 0.55, 70, 0, -0.18, -13, dark);              // waterline band
  box(g, 0.85, 0.22, 70, 0, 1.42, -13, coping);              // coping stones along the edge
  for (let i = -5; i <= 2; i++) box(g, 0.64, 4.6, 0.09, 0, -0.95, i * 8.7, dark);  // expansion joints
  return g;
}
