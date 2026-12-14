// Compress the published GLBs (community models, asset library, walls, hero areas, building chunks) with gltfpack:
// EXT_meshopt_compression for the geometry, positions and normals left as floats (no quantization: the game reads some
// geometry back, models.ts LODs), every vertex attribute kept (UVs of untextured materials too), named nodes, named
// materials and extras kept, because the game looks objects and materials up by name. With the native gltfpack
// (GLTFPACK=path, or gltfpack on the PATH: the CI installs the release binary, scripts/install_gltfpack.sh) the
// textures also become KTX2 with BasisU ETC1S (KHR_texture_basisu, read by src/gltf.ts): smaller files, and compressed
// in video memory too; the npm gltfpack has no BasisU encoder, so without the native one the textures stay as they are.
// Each result is checked with glTF-Transform against the original: the same named nodes, material names, vertex
// attributes, textured material slots and bounds, and no more triangles (gltfpack drops degenerate ones, zero-area
// leftovers of the generators, never more than half), and smaller (with KTX2: at most a little larger, see
// compressGlb). When the KTX2 result does not pass, the geometry-only one is tried; a file that passes neither is left
// as it was. The Vite build runs it over dist (vite.config.ts).
//
//   node scripts/compress_glb.mjs DIR...      compress every .glb under the directories, in place
import { execFile, execFileSync } from 'child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs';
import { availableParallelism, tmpdir } from 'os';
import { delimiter, join } from 'path';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';

const require = createRequire(new URL('../client/package.json', import.meta.url));
const load = (name) => import(pathToFileURL(require.resolve(name)).href);

const FLAGS = ['-noq', '-kn', '-km', '-ke', '-kv', '-cc'];
const KTX2 = ['-tc', '-tj', '1'];

/** the native gltfpack, when there is one (GLTFPACK, or on the PATH): not the npm one in node_modules/.bin, which npx
 * and npm scripts put first on the PATH and which cannot encode KTX2 */
export function nativeGltfpack() {
  const onPath = (process.env.PATH ?? '').split(delimiter).filter((d) => d && !d.includes('node_modules'))
    .map((d) => join(d, 'gltfpack')).filter((f) => existsSync(f));
  for (const bin of [process.env.GLTFPACK, ...onPath].filter(Boolean)) {
    try { if (/^gltfpack \d/.test(execFileSync(bin, ['-v'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))) return bin; }
    catch { /* not there */ }
  }
  return undefined;
}

let tools;
async function setup() {
  if (tools) return tools;
  const [{ pack }, { NodeIO, getBounds }, { ALL_EXTENSIONS }, { MeshoptDecoder }] = await Promise.all([
    load('gltfpack'), load('@gltf-transform/core'), load('@gltf-transform/extensions'), load('meshoptimizer')]);
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  tools = { pack, io, getBounds, native: nativeGltfpack() };
  return tools;
}

/** what the game relies on in a file: named nodes, material names, vertex attributes, bounds; and its triangles */
async function summary(io, bytes, getBounds) {
  const doc = await io.readBinary(new Uint8Array(bytes));
  const root = doc.getRoot();
  const nodes = root.listNodes().map((n) => n.getName()).filter(Boolean).sort();
  const materials = [...new Set(root.listMaterials().map((m) => m.getName()))].sort();
  const textured = [...new Set(root.listMaterials().flatMap((m) => ['BaseColor', 'Normal', 'MetallicRoughness', 'Emissive', 'Occlusion']
    .filter((slot) => m[`get${slot}Texture`]()).map((slot) => `${m.getName()}:${slot}`)))].sort();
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
  return { key: JSON.stringify({ nodes, materials, textured, attributes: [...attributes].sort(), min: mm(b.min), max: mm(b.max) }), triangles };
}

/** gltfpack over one file's bytes: the native binary (with KTX2 textures) or the npm one */
async function run(bytes, native) {
  const { pack } = await setup();
  if (native) {
    const dir = mkdtempSync(join(tmpdir(), 'glb-'));
    try {
      writeFileSync(join(dir, 'in.glb'), bytes);
      await new Promise((ok, fail) => execFile(native, ['-i', join(dir, 'in.glb'), '-o', join(dir, 'out.glb'), ...FLAGS, ...KTX2],
        { maxBuffer: 1 << 24 }, (e, _out, err) => (e ? fail(new Error(err || e.message)) : ok())));
      return readFileSync(join(dir, 'out.glb'));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  const files = new Map([['in.glb', bytes]]);
  await pack(['-i', 'in.glb', '-o', 'out.glb', ...FLAGS], {
    read: (p) => files.get(p),
    write: (p, d) => { files.set(p, Buffer.from(d)); },
  });
  return files.get('out.glb');
}

/** the compressed copy if it keeps what the game relies on and is no larger than `limit` bytes */
async function checked(bytes, out, limit = bytes.length - 1) {
  const { io, getBounds } = await setup();
  if (!out || out.length > limit) return undefined;
  const [a, b] = await Promise.all([summary(io, bytes, getBounds), summary(io, out, getBounds)]);
  return a.key === b.key && b.triangles <= a.triangles && b.triangles >= a.triangles / 2 ? out : undefined;
}

/** compress one GLB's bytes (KTX2 textures when the native gltfpack is there); undefined when every result would
 * lose something or not be smaller. `ktx2` tells which one it is. */
export async function compressGlb(bytes) {
  const { native } = await setup();
  if (native) {
    // KTX2 is kept even where a file grows a little (road signs with a few-kilobyte PNG: the KTX2 header and mipmaps
    // weigh more): in video memory the texture is 4-8 times smaller and it goes to the GPU without being decoded
    const packed = await run(bytes, native).catch(() => undefined), ktx2 = !!packed?.includes('KHR_texture_basisu');
    const out = await checked(bytes, packed, ktx2 ? bytes.length * 1.5 + 16384 : bytes.length - 1);
    if (out) return Object.assign(out, { ktx2 });
  }
  return checked(bytes, await run(bytes));
}

const glbs = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? glbs(p) : f.endsWith('.glb') ? [p] : [];
});

/** compress every .glb under the directories in place, a few at a time; returns the files compressed, those with
 * KTX2 textures, bytes before and after, and those kept as they were */
export async function compressDirs(dirs) {
  let n = 0, ktx2 = 0, before = 0, after = 0;
  const kept = [], list = [];
  for (const dir of dirs) { try { list.push(...glbs(dir)); } catch { /* no such directory */ } }
  await setup();
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const f = list[next++], bytes = readFileSync(f);
      before += bytes.length;
      let out;
      try { out = await compressGlb(bytes); } catch (e) { kept.push(`${f} (${e.message.split('\n')[0]})`); }
      if (out) { writeFileSync(f, out); after += out.length; n++; if (out.ktx2) ktx2++; }
      else { after += bytes.length; if (!kept.at(-1)?.startsWith(f)) kept.push(f); }
    }
  };
  // the native gltfpack runs in its own processes; the npm one, one file at a time as before
  await Promise.all(Array.from({ length: tools.native ? Math.max(1, Math.min(8, availableParallelism())) : 1 }, worker));
  return { n, ktx2, before, after, kept, native: tools.native };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await compressDirs(process.argv.slice(2));
  console.log(`compressed ${r.n} GLBs (${r.ktx2} with KTX2 textures${r.native ? '' : ': no native gltfpack'}): ` +
    `${(r.before / 1e6).toFixed(1)} MB -> ${(r.after / 1e6).toFixed(1)} MB`);
  if (r.kept.length) console.log(`left as they were (${r.kept.length}): ${r.kept.slice(0, 20).join(', ')}`);
}
