// Compress the published GLBs (community models, asset library) with meshopt: gltfpack's EXT_meshopt_compression,
// positions and normals left as floats (no quantization: the game reads some geometry back, models.ts LODs), every
// vertex attribute kept (UVs of untextured materials too), named
// nodes, named materials and extras kept, because the game looks objects and materials up by name. Each result is
// checked with glTF-Transform against the original: the same named nodes, material names, vertex attributes and
// bounds, and no more triangles (gltfpack drops degenerate ones, zero-area leftovers of the generators, never more
// than half). A file that does not pass is left as it was. The Vite build runs it over dist (vite.config.ts).
//
//   node scripts/compress_glb.mjs DIR...      compress every .glb under the directories, in place
import { readdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { join } from 'path';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';

const require = createRequire(new URL('../client/package.json', import.meta.url));
const load = (name) => import(pathToFileURL(require.resolve(name)).href);

const FLAGS = ['-noq', '-kn', '-km', '-ke', '-kv', '-cc'];

let tools;
async function setup() {
  if (tools) return tools;
  const [{ pack }, { NodeIO, getBounds }, { ALL_EXTENSIONS }, { MeshoptDecoder }] = await Promise.all([
    load('gltfpack'), load('@gltf-transform/core'), load('@gltf-transform/extensions'), load('meshoptimizer')]);
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  tools = { pack, io, getBounds };
  return tools;
}

/** what the game relies on in a file: named nodes, material names, vertex attributes, bounds; and its triangles */
async function summary(io, bytes, getBounds) {
  const doc = await io.readBinary(new Uint8Array(bytes));
  const root = doc.getRoot();
  const nodes = root.listNodes().map((n) => n.getName()).filter(Boolean).sort();
  const materials = [...new Set(root.listMaterials().map((m) => m.getName()))].sort();
  let triangles = 0;
  const attributes = new Set();
  for (const mesh of root.listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      const idx = p.getIndices(), pos = p.getAttribute('POSITION');
      if (p.getMode() === 4) triangles += (idx ? idx.getCount() : pos?.getCount() ?? 0) / 3;
      for (const s of p.listSemantics()) attributes.add(s);
    }
  }
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  const b = scene ? getBounds(scene) : { min: [0, 0, 0], max: [0, 0, 0] };
  const mm = (v) => v.map((x) => Math.round(x * 1000) / 1000);
  return { key: JSON.stringify({ nodes, materials, attributes: [...attributes].sort(), min: mm(b.min), max: mm(b.max) }), triangles };
}

/** compress one GLB's bytes; undefined when the result would lose something or not be smaller */
export async function compressGlb(bytes) {
  const { pack, io, getBounds } = await setup();
  const files = new Map([['in.glb', bytes]]);
  await pack(['-i', 'in.glb', '-o', 'out.glb', ...FLAGS], {
    read: (p) => files.get(p),
    write: (p, d) => { files.set(p, Buffer.from(d)); },
  });
  const out = files.get('out.glb');
  if (!out || out.length >= bytes.length) return undefined;
  const [a, b] = await Promise.all([summary(io, bytes, getBounds), summary(io, out, getBounds)]);
  return a.key === b.key && b.triangles <= a.triangles && b.triangles >= a.triangles / 2 ? out : undefined;
}

const glbs = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? glbs(p) : f.endsWith('.glb') ? [p] : [];
});

/** compress every .glb under the directories in place; returns [files, bytes before, bytes after, kept as they were] */
export async function compressDirs(dirs) {
  let n = 0, before = 0, after = 0;
  const kept = [];
  for (const dir of dirs) {
    let list;
    try { list = glbs(dir); } catch { continue; }
    for (const f of list) {
      const bytes = readFileSync(f);
      before += bytes.length;
      let out;
      try { out = await compressGlb(bytes); } catch (e) { out = undefined; kept.push(`${f} (${e.message.split('\n')[0]})`); }
      if (out) { writeFileSync(f, out); after += out.length; n++; } else { after += bytes.length; if (!kept.at(-1)?.startsWith(f)) kept.push(f); }
    }
  }
  return { n, before, after, kept };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await compressDirs(process.argv.slice(2));
  console.log(`compressed ${r.n} GLBs: ${(r.before / 1e6).toFixed(1)} MB -> ${(r.after / 1e6).toFixed(1)} MB`);
  if (r.kept.length) console.log(`left as they were (${r.kept.length}): ${r.kept.slice(0, 20).join(', ')}`);
}
