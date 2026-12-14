// KTX2 textures for GLBs whose geometry and animations must stay exactly as they are (the characters: skinned meshes,
// clips the game measures, src/characters.ts clipGait). gltfpack would also rewrite those (constant tracks dropped,
// clips resampled at 30 Hz), so it is run only to encode the pictures: each texture of the original file is replaced by
// the KTX2 image gltfpack made for the same material slot (KHR_texture_basisu, read by src/gltf.ts), and everything else
// is written back untouched. Only the normal and metal/roughness maps (ETC1S, the normal maps at the highest quality):
// they look the same as the JPEGs and take about 1.4 MB of video memory instead of 5.6 at 1024 px, for the same
// download. The colour pictures stay JPEG: in ETC1S the skin and the clothes came out with reddish speckles and
// streaks, plain to see on the player's own character up close, and in UASTC each one is a file 4-5 times larger
// (0.9 MB instead of 0.2 at 1024 px). Needs the native gltfpack (GLTFPACK, or on the PATH; the CI installs it): without it, files are left
// as they are. A file whose slots cannot all be matched is left as it was. The Vite build runs it over dist/characters
// (vite.config.ts).
//
//   node scripts/ktx2_textures.mjs DIR...      every .glb in the directories, in place
import { execFile } from 'child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
import { nativeGltfpack } from './compress_glb.mjs';

const require = createRequire(new URL('../client/package.json', import.meta.url));
const load = (name) => import(pathToFileURL(require.resolve(name)).href);
const SLOTS = ['BaseColor', 'Normal', 'MetallicRoughness', 'Emissive', 'Occlusion'];
const FLAGS = ['-noq', '-kn', '-km', '-ke', '-kv', '-tc', 'normal,attrib', '-tq', 'normal', '10', '-tj', '1'];

let tools;
async function setup() {
  if (tools) return tools;
  const [{ NodeIO, Document }, ext, { MeshoptDecoder }] = await Promise.all([
    load('@gltf-transform/core'), load('@gltf-transform/extensions'), load('meshoptimizer')]);
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ext.ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  tools = { io, Document, KHRTextureBasisu: ext.KHRTextureBasisu, native: nativeGltfpack() };
  return tools;
}

function gltfpack(native, bytes, flags = FLAGS) {
  const dir = mkdtempSync(join(tmpdir(), 'ktx2-'));
  writeFileSync(join(dir, 'in.glb'), bytes);
  return new Promise((ok, fail) => execFile(native, ['-i', join(dir, 'in.glb'), '-o', join(dir, 'out.glb'), ...flags],
    { maxBuffer: 1 << 24 }, (e, _out, err) => (e ? fail(new Error(err || e.message)) : ok(readFileSync(join(dir, 'out.glb'))))))
    .finally(() => rmSync(dir, { recursive: true, force: true }));
}

/** the KTX2 image gltfpack made for the textures of `doc` it encoded, by material name and slot (the others keep
 * their picture); null if a slot cannot be matched */
function matchImages(doc, packed) {
  const byName = new Map();
  for (const m of packed.getRoot().listMaterials()) {
    if (byName.has(m.getName())) return null;                 // two materials of one name: no sure match
    byName.set(m.getName(), m);
  }
  const images = new Map();
  for (const m of doc.getRoot().listMaterials()) {
    for (const slot of SLOTS) {
      const t = m[`get${slot}Texture`]();
      if (!t) continue;
      const p = byName.get(m.getName())?.[`get${slot}Texture`]();
      if (!p) return null;
      const img = p.getMimeType() === 'image/ktx2' ? p.getImage() : null;
      if (images.has(t) && images.get(t) !== img) return null; // one texture, two encodings: keep the original
      images.set(t, img);
    }
  }
  for (const [t, img] of images) if (!img) images.delete(t);  // left as it was (a colour picture)
  return images.size ? images : null;
}

/** a GLB's bytes with KTX2 textures and the rest as it was; undefined when there is nothing to do or no sure match */
export async function ktx2Textures(bytes, flags = FLAGS) {
  const { io, KHRTextureBasisu, native } = await setup();
  if (!native) return undefined;
  const doc = await io.readBinary(new Uint8Array(bytes));
  const textures = doc.getRoot().listTextures();
  if (!textures.length || textures.every((t) => t.getMimeType() === 'image/ktx2')) return undefined;
  const packed = await io.readBinary(new Uint8Array(await gltfpack(native, bytes, flags)));
  const images = matchImages(doc, packed);
  if (!images) return undefined;
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  for (const [t, img] of images) t.setImage(img).setMimeType('image/ktx2');
  return Buffer.from(await io.writeBinary(doc));
}

/**
 * A picture the game draws as a plain texture (world/far.jpg, the island seen from afar) as a KTX2 file of the same
 * size, ETC1S, its rows flipped as three's TextureLoader flips a JPEG (flipY), so the same uvs read it the same way;
 * undefined without the native gltfpack. gltfpack encodes it as the colour texture of a one-triangle model.
 */
export async function ktx2Image(bytes, mimeType) {
  const { io, Document, native } = await setup();
  if (!native) return undefined;
  const doc = new Document(), buf = doc.createBuffer();
  const tex = doc.createTexture('picture').setImage(new Uint8Array(bytes)).setMimeType(mimeType);
  const acc = (type, a) => doc.createAccessor().setType(type).setArray(new Float32Array(a)).setBuffer(buf);
  const prim = doc.createPrimitive().setAttribute('POSITION', acc('VEC3', [0, 0, 0, 1, 0, 0, 0, 1, 0]))
    .setAttribute('TEXCOORD_0', acc('VEC2', [0, 0, 1, 0, 0, 1])).setMaterial(doc.createMaterial('picture').setBaseColorTexture(tex));
  doc.createScene().addChild(doc.createNode().setMesh(doc.createMesh().addPrimitive(prim)));
  const packed = await io.readBinary(new Uint8Array(await gltfpack(native, await io.writeBinary(doc), ['-noq', '-tc', '-tfy', '-tj', '2'])));
  const out = packed.getRoot().listTextures()[0];
  return out?.getMimeType() === 'image/ktx2' ? Buffer.from(out.getImage()) : undefined;
}

/** every .glb in the directories in place; returns the files changed, bytes before and after */
export async function ktx2Dirs(dirs) {
  const { native } = await setup();
  let n = 0, before = 0, after = 0;
  if (!native) return { n, before, after, native };
  for (const dir of dirs) {
    let files = [];
    try { files = readdirSync(dir).filter((f) => f.endsWith('.glb')).map((f) => join(dir, f)); } catch { /* none */ }
    for (const f of files) {
      const bytes = readFileSync(f), out = await ktx2Textures(bytes).catch(() => undefined);
      before += bytes.length; after += (out ?? bytes).length;
      if (out) { writeFileSync(f, out); n++; }
    }
  }
  return { n, before, after, native };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = await ktx2Dirs(process.argv.slice(2));
  console.log(r.native ? `KTX2 textures in ${r.n} GLBs: ${(r.before / 1e6).toFixed(1)} MB -> ${(r.after / 1e6).toFixed(1)} MB`
    : 'no native gltfpack: textures left as they were');
}
