import * as THREE from 'three';

/**
 * Finger bones for rigs that have none. The characters' rig stops at the wrist (24 bones, characters.ts): the
 * fingers are modelled but skinned to the hand bone, so they cannot close on anything. This adds three bones to
 * each finger and to the thumb of both hands when a model is loaded, found from the shape of the hand (its mesh is
 * simplified: fingers that touch share triangles, so the shape is read in space, not along the surface):
 *
 * 1. the hand's direction (wrist to finger tips), the line across the palm (the hand is flattest across it), the
 *    thumb's end of it, then the palm's side for a right or a left hand;
 * 2. seen from the palm, the finger tips make bumps along the top of the hand: the four most prominent are the
 *    index, middle, ring and little finger (a short little finger may make none: it goes next to the ring finger),
 *    the dips between them part them; what sticks out past the index on the thumb's side is the thumb;
 * 3. along each finger a centre line through the middle of its sections places the knuckle (inside the palm, at a
 *    share of the hand's length below the tip, nearer the back of the hand) and the two finger joints; every vertex
 *    goes to the finger whose centre line is nearest (fingers splay), skinned to the bones on either side of its
 *    nearest joint, blended across it. The thumb turns from deep in the palm (its metacarpal), then at its two joints.
 *
 * The bones are children of the hand, named like Mixamo's (RightHandIndex1..3), turned like the hand at rest, and
 * added to the model's skeletons. If a hand does not look like a hand (too few vertices), it is left as it was.
 */
export const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const;
export type Finger = typeof FINGERS[number];
export type Side = 'Left' | 'Right';

export interface FingerRig {
  /** the three bones, from the hand outwards */
  bones: THREE.Bone[];
  /** joint positions and the tip, in the hand bone's frame at rest (the bone's units: centimetres here) */
  joints: THREE.Vector3[];
  tip: THREE.Vector3;
  /** from the first joint towards the tip */
  dir: THREE.Vector3;
  /** bending axis (hand frame): a positive turn about it curls the finger into the palm */
  flex: THREE.Vector3;
  /** from the first joint to the tip, and the finger's thickness (radius) */
  length: number;
  radius: number;
}
export interface HandRig {
  side: Side;
  hand: THREE.Bone;
  fingers: Record<Finger, FingerRig>;
  /** in the hand's frame: wrist to finger tips, out of the palm, towards the thumb */
  axis: THREE.Vector3;
  palm: THREE.Vector3;
  thumbSide: THREE.Vector3;
  /** the middle of the palm's surface (hand frame) */
  palmCenter: THREE.Vector3;
  /** wrist to the farthest finger tip along the axis */
  size: number;
  /** points of the palm's surface between the wrist and the knuckles (hand frame) */
  palmPts: THREE.Vector3[];
}

interface Pt { p: THREE.Vector3; mi: number; i: number; w: number; h: number; t: number; n: number }

/** add finger bones to both hands of a model; returns the hands it rigged */
export function rigFingers(model: THREE.Object3D): Partial<Record<Side, HandRig>> {
  const meshes: THREE.SkinnedMesh[] = [];
  model.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); });
  const out: Partial<Record<Side, HandRig>> = {};
  for (const side of ['Right', 'Left'] as Side[]) {
    const hand = model.getObjectByName(`${side}Hand`) as THREE.Bone | undefined;
    if (!hand || model.getObjectByName(`${side}HandIndex1`)) continue;
    const r = rigHand(meshes, hand, side);
    if (r) out[side] = r;
  }
  return out;
}

const sm = (x: number, a: number, b: number) => THREE.MathUtils.smoothstep(x, a, b);
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
function quantile(xs: number[], q: number) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
}

/** this hand cannot be rigged (why: for debugging) */
const fail = (why: string): null => (void why, null);

function rigHand(meshes: THREE.SkinnedMesh[], hand: THREE.Bone, side: Side): HandRig | null {
  // ---- the hand's vertices (mostly skinned to it), in the hand's frame at rest
  const pts: Pt[] = [];
  meshes.forEach((m, mi) => {
    const h = m.skeleton.bones.indexOf(hand);
    if (h < 0) return;
    const toHand = new THREE.Matrix4().multiplyMatrices(m.skeleton.boneInverses[h], m.bindMatrix);
    const g = m.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    for (let i = 0; i < pos.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === h) w += sw.getComponent(i, k);
      if (w >= 0.5) pts.push({ p: new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(toHand), mi, i, w, h: 0, t: 0, n: 0 });
    }
  });
  if (pts.length < 60) return fail('few vertices');

  // ---- 1. directions: along the hand, out of the palm, towards the thumb
  const far = Math.max(...pts.map((q) => q.p.length()));
  const axis = new THREE.Vector3();
  for (const q of pts) if (q.p.length() > far * 0.85) axis.add(q.p);
  axis.normalize();
  for (const q of pts) q.h = q.p.dot(axis);
  const size = quantile(pts.map((q) => q.h), 0.995);
  // across the palm the hand is wide and thin: the thin way is the palm's normal (up to its sign)
  const e1 = new THREE.Vector3(1, 0, 0).cross(axis);
  if (e1.lengthSq() < 0.1) e1.set(0, 1, 0).cross(axis);
  e1.normalize();
  const e2 = axis.clone().cross(e1).normalize();
  const band = pts.filter((q) => q.h > 0.25 * size && q.h < 0.5 * size);
  const a1 = band.map((q) => q.p.dot(e1)), a2 = band.map((q) => q.p.dot(e2)), m1 = mean(a1), m2 = mean(a2);
  let c11 = 0, c12 = 0, c22 = 0;
  for (let k = 0; k < band.length; k++) { const x = a1[k] - m1, y = a2[k] - m2; c11 += x * x; c12 += x * y; c22 += y * y; }
  const ang = 0.5 * Math.atan2(2 * c12, c11 - c22);           // direction of the largest spread (across the palm)
  const across = e1.clone().multiplyScalar(Math.cos(ang)).addScaledVector(e2, Math.sin(ang));
  // which end of `across` the thumb is at: the thumb is a branch of the surface on its own (it does not touch the
  // fingers, which may touch each other); if the surface does not show it, the side where the hand sticks out
  // farthest past the row of finger tips
  for (const q of pts) q.t = q.p.dot(across);
  const found = surfaceThumb(meshes, pts, size);
  let sign = found?.side ?? 0;
  if (!sign) {
    const tipsT = pts.filter((q) => q.h > 0.8 * size).map((q) => q.t), midT = pts.filter((q) => q.h > 0.3 * size && q.h < 0.8 * size).map((q) => q.t);
    sign = Math.max(...midT) - quantile(tipsT, 0.99) > quantile(tipsT, 0.01) - Math.min(...midT) ? 1 : -1;
  }
  const thumbSide = across.clone().multiplyScalar(sign);
  // the palm's side follows for a right or a left hand (a right hand flat on a table, fingers forward: thumb on the
  // left, so thumb side = axis x palm; mirrored for the left one)
  const palm = side === 'Right' ? thumbSide.clone().cross(axis) : axis.clone().cross(thumbSide);
  palm.normalize();
  const nOf = (q: Pt) => q.p.dot(palm);
  for (const q of pts) { q.t = q.p.dot(thumbSide); q.n = q.p.dot(palm); }

  // ---- 2. the fingers seen from the palm: their row, the dips between the tips, the thumb past the index
  const topo = found?.pts;
  const tips = pts.filter((q) => q.h > 0.8 * size && !topo?.has(q)).map((q) => q.t);
  const tLo = quantile(tips, 0.01), tHi = quantile(tips, 0.99);
  if (!(tHi - tLo > 0.15 * size)) return fail('narrow ' + (tHi - tLo) + ' ' + size);
  const tCut = tHi + 0.04 * size;
  const thumbness = topo ? (q: Pt) => (topo.has(q) ? 1 : 0)
    : (q: Pt) => (q.h > 0.12 * size && q.h < 0.86 * size ? sm(q.t, tCut, tCut + 0.08 * size) : 0);
  // the hand's top edge across the fingers (the highest point in each slice of t): a bump at each finger's tip
  const row = pts.filter((q) => q.h > 0.55 * size && !topo?.has(q) && q.t <= tCut).map((q) => q.t);
  const r0 = quantile(row, 0.005), r1 = Math.max(tHi, quantile(row, 0.995)), rw = r1 - r0;
  const NB = 64, top = new Array(NB).fill(-Infinity);
  const bin = (t: number) => Math.min(NB - 1, Math.max(0, Math.floor(((t - r0) / rw) * NB)));
  const tOf = (b: number) => r0 + ((b + 0.5) / NB) * rw;
  for (const q of pts) if (!topo?.has(q) && q.t >= r0 && q.t <= r1) top[bin(q.t)] = Math.max(top[bin(q.t)], q.h);
  for (let b = 0; b < NB; b++) if (!Number.isFinite(top[b])) top[b] = b ? top[b - 1] : 0;
  const smooth = top.map((v, b) => (top[Math.max(0, b - 1)] + 2 * v + top[Math.min(NB - 1, b + 1)]) / 4);
  // the four tips: the four most prominent bumps (prominence: how far one must go down from it to reach a higher one)
  const peaks: { b: number; prom: number }[] = [];
  for (let b = Math.round(0.07 * NB); b < Math.round(0.93 * NB); b++) {     // a tip is not at the very edge
    if ((b > 0 && smooth[b - 1] > smooth[b]) || (b < NB - 1 && smooth[b + 1] >= smooth[b])) continue;
    let lowL = smooth[b], lowR = smooth[b];
    let k = b - 1; for (; k >= 0 && smooth[k] <= smooth[b]; k--) lowL = Math.min(lowL, smooth[k]);
    if (k < 0) lowL = -Infinity;
    k = b + 1; for (; k < NB && smooth[k] <= smooth[b]; k++) lowR = Math.min(lowR, smooth[k]);
    if (k >= NB) lowR = -Infinity;
    const prom = smooth[b] - Math.max(lowL, lowR);
    peaks.push({ b, prom: Number.isFinite(prom) ? prom : smooth[b] });
  }
  peaks.sort((x, y) => y.prom - x.prom);
  // the most prominent first, each at least most of a finger's width from those already taken
  let ctr: number[] = [];
  for (const p of peaks) {
    const t = tOf(p.b);
    if (ctr.length < 4 && p.prom > 0.004 * size && ctr.every((c) => Math.abs(c - t) > 0.6 * (rw / 4))) ctr.push(t);
  }
  ctr.sort((x, y) => x - y);
  let added = -1;
  if (ctr.length === 3) {
    // a short little finger next to the ring finger often makes no bump of its own: one more on the roomier side
    const gap = (ctr[2] - ctr[0]) / 2;
    if (ctr[0] - r0 > r1 - ctr[2]) { ctr.unshift(ctr[0] - 0.85 * gap); added = 0; } else { ctr.push(ctr[2] + 0.85 * gap); added = 2; }
  }
  if (ctr.length !== 4) {
    // no clear bumps: four groups of the tips' positions (k-means)
    const tipT = pts.filter((q) => q.h > 0.72 * size && !topo?.has(q) && q.t >= r0 && q.t <= r1).map((q) => q.t);
    ctr = [0.125, 0.375, 0.625, 0.875].map((f) => r0 + f * rw);
    for (let it = 0; it < 20; it++) {
      const sum = [0, 0, 0, 0], cnt = [0, 0, 0, 0];
      for (const t of tipT) { let k = 0; for (let j2 = 1; j2 < 4; j2++) if (Math.abs(t - ctr[j2]) < Math.abs(t - ctr[k])) k = j2; sum[k] += t; cnt[k]++; }
      for (let j2 = 0; j2 < 4; j2++) if (cnt[j2]) ctr[j2] = sum[j2] / cnt[j2];
    }
  }
  // between two tips, the lowest point of the edge
  const bounds = [0, 1, 2].map((j) => {
    if (j === added) return (ctr[j] + ctr[j + 1]) / 2;       // no dip there to look for
    let best = bin((ctr[j] + ctr[j + 1]) / 2);
    for (let k = bin(ctr[j]) + 1; k < bin(ctr[j + 1]); k++) if (smooth[k] < smooth[best]) best = k;
    return tOf(best);
  });
  const soft = 0.012 * rw;
  // the index's column ends a finger's width past its tip (beyond: the web of the thumb, which stays with the hand)
  const spacing = (ctr[3] - ctr[0]) / 3, indexEnd = ctr[3] + 0.8 * spacing;
  /** share of a point in each finger's column (strips of t): little, ring, middle, index; their cores make the
   * fingers' centre lines */
  const columns = (t: number) => {
    const s = bounds.map((b) => sm(t, b - soft, b + soft));
    return [1 - s[0], s[0] - s[1], s[1] - s[2], s[2] * (1 - sm(t, indexEnd - 0.1 * spacing, indexEnd + 0.1 * spacing))];
  };

  // ---- 3. joints, bones, weights
  const fingers = {} as Record<Finger, FingerRig>;
  const share = new Map<Pt, [number, number][]>();         // point -> [bone slot (finger * 3 + k), weight]
  const add = (q: Pt, slot: number, w: number) => { if (w > 1e-3) { let l = share.get(q); if (!l) share.set(q, (l = [])); l.push([slot, w]); } };
  const LEN: Record<string, number> = { Index: 0.43, Middle: 0.46, Ring: 0.44, Pinky: 0.36 };
  const order: Finger[] = ['Pinky', 'Ring', 'Middle', 'Index'];
  const lines = new Map<Finger, { line: Line; at: number[] }>();
  for (const [ci, f] of order.entries()) {
    const core = pts.filter((q) => columns(q.t)[ci] > 0.9 && thumbness(q) < 0.1);
    if (core.length < 8) return fail('column ' + f + ' ' + core.length);
    // its tip: the highest point in the middle of the column (at its edges, a longer neighbour's tip may stand higher)
    const lo = ci ? bounds[ci - 1] : r0, hi = ci < 3 ? bounds[ci] : r1, mid = (lo + hi) / 2;
    const central = core.filter((q) => Math.abs(q.t - mid) < 0.3 * (hi - lo));
    const tip = (central.length ? central : core).reduce((a, b) => (b.h > a.h ? b : a));
    const hm = tip.h - LEN[f] * size;
    const N = 9, sums = Array.from({ length: N }, () => ({ p: new THREE.Vector3(), n: 0 }));
    for (const q of core) {
      const k = Math.floor(((q.h - (hm - 0.04 * size)) / (tip.h - hm + 0.04 * size)) * N);
      if (k >= 0 && k < N) { sums[k].p.add(q.p); sums[k].n++; }
    }
    const c = sums.filter((s) => s.n).map((s) => s.p.multiplyScalar(1 / s.n));
    c.push(tip.p.clone());
    if (c.length < 3) return fail('line ' + f);
    // the knuckle: inside the palm at that height, halfway between the back of the hand and the palm (a little
    // nearer the back, as the bones are); the middle of the column across
    const near = core.filter((q) => Math.abs(q.h - hm) < 0.03 * size && Math.abs(q.t - ctr[ci]) < 0.6 * spacing);
    const mcp = c[0].clone().addScaledVector(axis, hm - c[0].dot(axis));
    if (near.length >= 4) {
      const ns = near.map(nOf), lo = Math.min(...ns), hi = Math.max(...ns);
      mcp.addScaledVector(palm, lo + 0.45 * (hi - lo) - mcp.dot(palm)).addScaledVector(thumbSide, mean(near.map((q) => q.t)) - mcp.dot(thumbSide));
    }
    const line = polyline([mcp, ...c.filter((p) => p.dot(axis) > hm + 0.01 * size)]);
    const L = line.length;
    lines.set(f, { line, at: [0, 0.44 * L, 0.72 * L] });
  }
  // the thumb: what sticks out past the index on the thumb's side, from deep in the palm to its tip
  const thumbPts = pts.filter((q) => thumbness(q) > 0.5);
  if (thumbPts.length < 8) return fail('thumb ' + thumbPts.length);
  const cmc = new THREE.Vector3().addScaledVector(axis, 0.12 * size).addScaledVector(thumbSide, tHi - 0.1 * (tHi - tLo))
    .addScaledVector(palm, mean(band.map(nOf)));
  const tTip = thumbPts.reduce((a, b) => (b.p.distanceToSquared(cmc) > a.p.distanceToSquared(cmc) ? b : a));
  const tDir = tTip.p.clone().sub(cmc).normalize(), tLen = tTip.p.distanceTo(cmc);
  {
    const N = 8, sums = Array.from({ length: N }, () => ({ p: new THREE.Vector3(), n: 0 }));
    for (const q of thumbPts) {
      const k = Math.floor((q.p.clone().sub(cmc).dot(tDir) / tLen) * N);
      if (k >= 2 && k < N) { sums[k].p.add(q.p); sums[k].n++; }
    }
    const line = polyline([cmc, ...sums.filter((s) => s.n).map((s) => s.p.multiplyScalar(1 / s.n)), tTip.p.clone()]);
    lines.set('Thumb', { line, at: [0, 0.47 * line.length, 0.74 * line.length] });
  }

  // each point's share of the four fingers: by its distance to their middle lines (fingers splay, so a strip of t
  // would cut across them near the tips); points around a knuckle go to the nearest knuckle
  const lines4 = order.map((f) => lines.get(f)!.line);
  const tau = 0.15 * spacing;
  const near4 = new Map<Pt, number[]>();
  const assign = () => {
    for (const q of pts) {
      if (q.h < 0.3 * size) continue;
      const d = lines4.map((l) => q.p.distanceTo(l.at(Math.min(l.length, Math.max(0, l.project(q.p))))));
      const dm = Math.min(...d), e = d.map((x) => Math.exp(-(x - dm) / tau)), sum = e.reduce((a, b) => a + b, 0);
      near4.set(q, e.map((x) => x / sum));
    }
  };
  assign();
  const share4 = (q: Pt, ci: number) => near4.get(q)?.[ci] ?? 0;

  const name = (f: Finger, k: number) => `${side}Hand${f}${k + 1}`;
  FINGERS.forEach((f, fi) => {
    const { line, at } = lines.get(f)!;
    const joints = at.map((s) => line.at(s));
    const bones = joints.map((j, k) => {
      const b = new THREE.Bone();
      b.name = name(f, k);
      b.position.copy(k ? j.clone().sub(joints[k - 1]) : j);
      return b;
    });
    bones.forEach((b, k) => (k ? bones[k - 1] : hand).add(b));
    const dir = joints[1].clone().sub(joints[0]).normalize();
    const flex = dir.clone().cross(palm).normalize();
    // its thickness: around its middle bone (the thumb's last one: its first is inside the palm)
    let radius = 0, rn = 0;
    const at1 = f === 'Thumb' ? 0.84 * line.length : at[1];
    for (const q of pts) {
      const s = line.project(q.p);
      if (Math.abs(s - at1) < 0.06 * line.length && (f === 'Thumb' ? thumbness(q) > 0.9 : share4(q, order.indexOf(f)) > 0.9 && thumbness(q) < 0.1)) {
        radius += q.p.distanceTo(line.at(s)); rn++;
      }
    }
    radius = rn >= 5 ? THREE.MathUtils.clamp(radius / rn, 0.025 * size, 0.08 * size) : 0.045 * size;
    fingers[f] = { bones, joints, tip: line.at(line.length), dir, flex, length: line.length, radius };
    // weights along the finger
    const w = 0.07 * line.length;
    for (const q of pts) {
      const own = f === 'Thumb' ? thumbness(q) : share4(q, order.indexOf(f)) * (1 - thumbness(q)) * (f === 'Index' ? 1 - sm(q.t, indexEnd - 0.1 * spacing, indexEnd + 0.1 * spacing) : 1);
      if (own < 1e-3 || (f !== 'Thumb' && q.h < 0.3 * size)) continue;
      const s = line.project(q.p);
      const k0 = f === 'Thumb' ? 1 : sm(s, -0.08 * line.length, 0.04 * line.length);
      const k1 = sm(s, at[1] - w, at[1] + w), k2 = sm(s, at[2] - w, at[2] + w);
      add(q, fi * 3, own * k0 * (1 - k1));
      add(q, fi * 3 + 1, own * k1 * (1 - k2));
      add(q, fi * 3 + 2, own * k2);
    }
  });

  // ---- the bones into the skeletons, the weights into the meshes
  const allBones = FINGERS.flatMap((f) => fingers[f].bones);
  const jointsAll = FINGERS.flatMap((f) => fingers[f].joints);
  const base = new Map<THREE.Skeleton, number>();
  for (const m of meshes) {
    const sk = m.skeleton, h = sk.bones.indexOf(hand);
    if (h < 0 || base.has(sk)) continue;
    base.set(sk, sk.bones.length);
    allBones.forEach((b, k) => {
      sk.bones.push(b);
      sk.boneInverses.push(new THREE.Matrix4().makeTranslation(-jointsAll[k].x, -jointsAll[k].y, -jointsAll[k].z).multiply(sk.boneInverses[h]));
    });
    sk.init();
    sk.boneTexture?.dispose();
    sk.boneTexture = null;
  }
  for (const q of pts) {
    const sh = share.get(q);
    if (!sh) continue;
    const m = meshes[q.mi], sk = m.skeleton, h = sk.bones.indexOf(hand), b0 = base.get(sk)!;
    const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
    const infl: [number, number][] = [];
    for (let k = 0; k < 4; k++) {
      const b = si.getComponent(q.i, k), ww = sw.getComponent(q.i, k);
      if (ww > 0 && b !== h) infl.push([b, ww]);
    }
    let left = 1;
    for (const [slot, ww] of sh) { infl.push([b0 + slot, q.w * ww]); left -= ww; }
    if (left > 1e-3) infl.push([h, q.w * left]);
    infl.sort((a, b) => b[1] - a[1]);
    const top4 = infl.slice(0, 4), sum = top4.reduce((s, x) => s + x[1], 0);
    for (let k = 0; k < 4; k++) {
      si.setComponent(q.i, k, top4[k]?.[0] ?? 0);
      sw.setComponent(q.i, k, top4[k] ? top4[k][1] / sum : 0);
    }
  }
  for (const m of meshes) { m.geometry.attributes.skinIndex.needsUpdate = true; m.geometry.attributes.skinWeight.needsUpdate = true; }

  // the middle of the palm's surface: below the knuckles, on the palm's side
  const mid = pts.filter((q) => q.h > 0.3 * size && q.h < 0.5 * size && thumbness(q) < 0.1);
  const pc = new THREE.Vector3();
  for (const q of mid) pc.add(q.p);
  pc.multiplyScalar(1 / Math.max(1, mid.length));
  let surf = -Infinity;
  for (const q of mid) {
    const off = q.p.clone().sub(pc);
    if (off.clone().addScaledVector(palm, -off.dot(palm)).length() < 0.06 * size) surf = Math.max(surf, off.dot(palm));
  }
  const palmCenter = pc.addScaledVector(palm, Number.isFinite(surf) ? surf : 0);
  // the palm's surface: the point farthest out on the palm's side in each cell of a grid seen from the palm
  const cells = new Map<string, Pt>(), cell = 0.04 * size;
  for (const q of pts) {
    if (thumbness(q) > 0.2 || q.h < 0.2 * size || q.h > 0.62 * size) continue;
    const k = `${Math.floor(q.h / cell)},${Math.floor(q.t / cell)}`, c = cells.get(k);
    if (!c || q.n > c.n) cells.set(k, q);
  }
  const palmPts = [...cells.values()].map((q) => q.p.clone());
  return { side, hand, fingers, axis, palm, thumbSide, palmCenter, size, palmPts };
}

/**
 * The thumb's vertices, along the surface: the distance on the surface from the wrist grows along each finger to its
 * tip; swept from the tips down, the branches that join the rest at their base are the fingers (a merge tree; a
 * branch counts when longer than a tenth of the hand). Fingers that touch come out as one branch, the thumb does
 * not: it is the branch that joins nearest the wrist, on one side of the others (side: +1 on the side of `t`, -1 on
 * the other one). null if there is no such branch.
 */
function surfaceThumb(meshes: THREE.SkinnedMesh[], pts: Pt[], size: number): { pts: Set<Pt>; side: number } | null {
  // welded graph of the points
  const id = new Map<string, number>(), node: number[] = [], P: THREE.Vector3[] = [];
  const of = meshes.map(() => new Map<number, number>());
  pts.forEach((q, k) => {
    const key = `${Math.round(q.p.x * 5000)},${Math.round(q.p.y * 5000)},${Math.round(q.p.z * 5000)}`;
    let n = id.get(key);
    if (n === undefined) { n = P.length; id.set(key, n); P.push(q.p); }
    node[k] = n; of[q.mi].set(q.i, n);
  });
  const nb: Set<number>[] = P.map(() => new Set());
  meshes.forEach((m, mi) => {
    const idx = m.geometry.index, cnt = idx ? idx.count : m.geometry.attributes.position.count;
    const e = (a: number, b: number) => { const x = of[mi].get(a), y = of[mi].get(b); if (x !== undefined && y !== undefined && x !== y) { nb[x].add(y); nb[y].add(x); } };
    for (let t = 0; t + 2 < cnt; t += 3) {
      const a = idx ? idx.getX(t) : t, b = idx ? idx.getX(t + 1) : t + 1, c = idx ? idx.getX(t + 2) : t + 2;
      e(a, b); e(b, c); e(c, a);
    }
  });
  const hOf = new Float64Array(P.length);
  pts.forEach((q, k) => { hOf[node[k]] = q.h; });
  // distance from the wrist (Dijkstra)
  const d = new Float64Array(P.length).fill(Infinity), heap = new Heap();
  for (let n = 0; n < P.length; n++) if (hOf[n] < 0.08 * size) { d[n] = 0; heap.push(n, 0); }
  while (heap.size) {
    const [a, da] = heap.pop();
    if (da > d[a]) continue;
    for (const b of nb[a]) { const db = da + P[a].distanceTo(P[b]); if (db < d[b]) { d[b] = db; heap.push(b, db); } }
  }
  const order = [...d.keys()].filter((n) => Number.isFinite(d[n])).sort((a, b) => d[b] - d[a]);
  const parent = new Int32Array(P.length).fill(-1), top = new Float64Array(P.length), done = new Uint8Array(P.length);
  const members: (number[] | null)[] = new Array(P.length).fill(null);
  const find = (a: number): number => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  const branches: { nodes: number[]; base: number }[] = [];
  const PERS = 0.1 * size;
  for (const a of order) {
    parent[a] = a; top[a] = d[a]; members[a] = [a];
    for (const b of nb[a]) {
      if (parent[b] < 0) continue;
      let ra = find(a), rb = find(b);
      if (ra === rb) continue;
      const young = top[ra] < top[rb] ? ra : rb;
      if (top[young] - d[a] > PERS) {
        for (const r of [ra, rb]) if (!done[r]) { branches.push({ nodes: members[r]!, base: d[a] }); done[r] = 1; members[r] = null; }
      }
      if (top[ra] < top[rb]) [ra, rb] = [rb, ra];
      parent[rb] = ra;
      if (done[ra] || done[rb]) { done[ra] = 1; members[ra] = null; } else members[ra]!.push(...members[rb]!);
      members[rb] = null;
    }
  }
  if (branches.length < 2) return null;
  // the one joining nearest the wrist, if it is on the thumb's side of the others and long enough
  const lowH = (b: { nodes: number[] }) => Math.min(...b.nodes.map((n) => hOf[n]));
  const tOf = new Float64Array(P.length);
  pts.forEach((q, k) => { tOf[node[k]] = q.t; });
  const meanT = (b: { nodes: number[] }) => mean(b.nodes.map((n) => tOf[n]));
  const th = branches.reduce((x, y) => (lowH(y) < lowH(x) ? y : x));
  const rest = branches.filter((b) => b !== th);
  const side = rest.every((b) => meanT(b) < meanT(th)) ? 1 : rest.every((b) => meanT(b) > meanT(th)) ? -1 : 0;
  if (!side || th.nodes.length < 8 || rest.length < 2) return null;
  const set = new Set(th.nodes), out = new Set<Pt>();
  pts.forEach((q, k) => { if (set.has(node[k])) out.add(q); });
  return { pts: out, side };
}

/** a binary min-heap of (node, distance) */
class Heap {
  private n: number[] = [];
  private k: number[] = [];
  get size() { return this.n.length; }
  push(n: number, k: number) {
    this.n.push(n); this.k.push(k);
    let i = this.n.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.k[p] <= this.k[i]) break;
      this.swap(i, p); i = p;
    }
  }
  pop(): [number, number] {
    const top: [number, number] = [this.n[0], this.k[0]];
    const ln = this.n.pop()!, lk = this.k.pop()!;
    if (this.n.length) {
      this.n[0] = ln; this.k[0] = lk;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < this.n.length && this.k[l] < this.k[m]) m = l;
        if (r < this.n.length && this.k[r] < this.k[m]) m = r;
        if (m === i) break;
        this.swap(i, m); i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number) {
    [this.n[a], this.n[b]] = [this.n[b], this.n[a]];
    [this.k[a], this.k[b]] = [this.k[b], this.k[a]];
  }
}

interface Line { pts: THREE.Vector3[]; length: number; at(s: number): THREE.Vector3; project(p: THREE.Vector3): number }
/** a polyline with its arc length: the point at a length, the length of the nearest point (before 0 and past the end
 * it goes on straight) */
function polyline(c: THREE.Vector3[]): Line {
  const seg: number[] = [0];
  for (let i = 1; i < c.length; i++) seg.push(seg[i - 1] + c[i].distanceTo(c[i - 1]));
  const length = seg[seg.length - 1];
  return {
    pts: c, length,
    at(s: number) {
      if (s <= 0) return c[0].clone().addScaledVector(c[1].clone().sub(c[0]).normalize(), s);
      for (let i = 1; i < c.length; i++) if (s <= seg[i]) return c[i - 1].clone().lerp(c[i], (s - seg[i - 1]) / Math.max(1e-9, seg[i] - seg[i - 1]));
      const n = c.length;
      return c[n - 1].clone().addScaledVector(c[n - 1].clone().sub(c[n - 2]).normalize(), s - length);
    },
    project(p: THREE.Vector3) {
      let bestD = Infinity, bestS = 0;
      for (let i = 1; i < c.length; i++) {
        const a = c[i - 1], ab = c[i].clone().sub(a), l2 = ab.lengthSq();
        let t = l2 > 0 ? p.clone().sub(a).dot(ab) / l2 : 0;
        if (i > 1) t = Math.max(0, t);
        if (i < c.length - 1) t = Math.min(1, t);
        const q = a.clone().addScaledVector(ab, t), dd = q.distanceToSquared(p);
        if (dd < bestD) { bestD = dd; bestS = seg[i - 1] + t * Math.sqrt(l2); }
      }
      return bestS;
    },
  };
}
