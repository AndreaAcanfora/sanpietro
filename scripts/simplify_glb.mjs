// Simplify a (skinned) GLB's triangle meshes with meshoptimizer, keeping every vertex
// attribute so skin weights survive: the JavaScript twin of scripts/optimize_glb.py
// (without its texture shrinking), so the Vite build can publish player_hd.glb at the
// desktop 105k triangles instead of the 300k original download in the repository.
//
//   node scripts/simplify_glb.mjs IN.glb OUT.glb [ratio] [error]
import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';

const require = createRequire(new URL('../client/package.json', import.meta.url));
const { MeshoptSimplifier } = require('meshoptimizer');

const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export async function simplifyGlb(src, ratio = 0.35, error = 0.005) {
  await MeshoptSimplifier.ready;
  const d = readFileSync(src);
  const jl = d.readUInt32LE(12);
  const g = JSON.parse(d.subarray(20, 20 + jl).toString());
  const binoff = 20 + jl + 8;
  const blob = d.subarray(binoff, binoff + d.readUInt32LE(20 + jl));

  const read = (ai) => {
    const a = g.accessors[ai], bv = g.bufferViews[a.bufferView];
    const Arr = CT[a.componentType], n = NC[a.type];
    const start = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const stride = bv.byteStride ?? Arr.BYTES_PER_ELEMENT * n;
    const out = new Arr(a.count * n);
    const row = new Uint8Array(out.buffer);
    for (let i = 0; i < a.count; i++) {
      row.set(blob.subarray(start + i * stride, start + i * stride + Arr.BYTES_PER_ELEMENT * n),
        i * Arr.BYTES_PER_ELEMENT * n);
    }
    return out;
  };

  const views = [];   // [Buffer, target?]
  const addView = (data, target) => views.push([data, target]) - 1;
  const old = g.bufferViews.map((bv) => blob.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength));
  const vmap = old.map((b, i) => addView(Buffer.from(b), g.bufferViews[i].target));
  const strides = {};
  g.bufferViews.forEach((bv, i) => { if (bv.byteStride) strides[vmap[i]] = bv.byteStride; });
  for (const a of g.accessors) if ('bufferView' in a) a.bufferView = vmap[a.bufferView];

  for (const m of g.meshes) {
    for (const p of m.primitives) {
      if ((p.mode ?? 4) !== 4 || !('indices' in p) || p.targets) continue;
      const idx = Uint32Array.from(read(p.indices));
      const pos = Float32Array.from(read(p.attributes.POSITION));
      const target = Math.floor((idx.length * ratio) / 3) * 3;
      const [simplified] = MeshoptSimplifier.simplify(idx, pos, 3, target, error, ['LockBorder']);
      const used = [...new Set(simplified)].sort((a, b) => a - b);
      const remap = new Uint32Array(pos.length / 3);
      used.forEach((v, i) => { remap[v] = i; });
      for (const [k, ai] of Object.entries(p.attributes)) {
        const arr = read(ai), n = NC[g.accessors[ai].type];
        const kept = new arr.constructor(used.length * n);
        used.forEach((v, i) => kept.set(arr.subarray(v * n, v * n + n), i * n));
        const a = { ...g.accessors[ai] };
        delete a.byteOffset; delete a.sparse;
        a.bufferView = addView(Buffer.from(kept.buffer, kept.byteOffset, kept.byteLength), 34962);
        a.count = used.length;
        if (k === 'POSITION' && 'min' in a) {
          a.min = [0, 1, 2].map((c) => Math.min(...used.map((v) => pos[v * 3 + c])));
          a.max = [0, 1, 2].map((c) => Math.max(...used.map((v) => pos[v * 3 + c])));
        }
        g.accessors.push(a);
        p.attributes[k] = g.accessors.length - 1;
      }
      const ni = used.length < 65536
        ? Uint16Array.from(simplified, (v) => remap[v])
        : Uint32Array.from(simplified, (v) => remap[v]);
      g.accessors.push({
        bufferView: addView(Buffer.from(ni.buffer, ni.byteOffset, ni.byteLength), 34963),
        componentType: used.length < 65536 ? 5123 : 5125, count: ni.length, type: 'SCALAR',
      });
      p.indices = g.accessors.length - 1;
      console.log(`${m.name ?? 'mesh'}: triangles ${idx.length / 3} -> ${simplified.length / 3}`);
    }
  }

  const usedAcc = new Set();
  const walk = (o) => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === 'object') {
      for (const [k, v] of Object.entries(o)) {
        if (['indices', 'inverseBindMatrices', 'input', 'output'].includes(k) && Number.isInteger(v)) usedAcc.add(v);
        else if (k === 'attributes') Object.values(v).forEach((x) => usedAcc.add(x));
        else walk(v);
      }
    }
  };
  walk(Object.fromEntries(Object.entries(g).filter(([k]) => k !== 'accessors')));
  g.accessors.forEach((a, i) => {
    if (!usedAcc.has(i) && 'bufferView' in a) { delete a.bufferView; delete a.min; delete a.max; a.count = 1; }
  });
  const ref = new Set([
    ...[...usedAcc].filter((i) => 'bufferView' in g.accessors[i]).map((i) => g.accessors[i].bufferView),
    ...(g.images ?? []).filter((im) => 'bufferView' in im).map((im) => im.bufferView),
  ]);
  const chunks = [], bvs = [], newid = {};
  let length = 0;
  views.forEach(([data, target], i) => {
    if (!ref.has(i)) return;
    const pad = (4 - length % 4) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); length += pad; }
    const bv = { buffer: 0, byteOffset: length, byteLength: data.length };
    if (target) bv.target = target;
    if (i in strides) bv.byteStride = strides[i];
    newid[i] = bvs.length; bvs.push(bv);
    chunks.push(data); length += data.length;
  });
  for (const a of g.accessors) if ('bufferView' in a) a.bufferView = newid[a.bufferView];
  for (const im of g.images ?? []) if ('bufferView' in im) im.bufferView = newid[im.bufferView];
  g.bufferViews = bvs;
  g.buffers = [{ byteLength: length }];
  let js = Buffer.from(JSON.stringify(g));
  js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
  const bin = Buffer.concat([...chunks, Buffer.alloc((4 - length % 4) % 4)]);
  const head = Buffer.alloc(12 + 8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
  head.writeUInt32LE(js.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(bin.length, 0); binHead.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, js, binHead, bin]);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const [, , src, dst, ratio, error] = process.argv;
  const out = await simplifyGlb(src, ratio ? Number(ratio) : 0.35, error ? Number(error) : 0.005);
  writeFileSync(dst, out);
  console.log(`${(readFileSync(src).length / 1e6).toFixed(1)} MB -> ${(out.length / 1e6).toFixed(1)} MB`);
}
