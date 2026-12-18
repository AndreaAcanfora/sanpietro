import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { defineConfig, type Plugin } from 'vite';

// player_hd.glb in the repository is the original 300k-triangle download; the other desktop
// characters are published at 105k. Simplify it into dist at build time (the same ratio and
// error as scripts/optimize_glb.py's desktop command) so the served game gets the lighter
// character without committing a binary or touching the Pages workflow.
/** done when the characters in dist are final (fileHashes fingerprints the published bytes) */
let simplified: Promise<void> = Promise.resolve();
function desktopCharacter(): Plugin {
  let outDir = '';
  const simplify = async () => {
    const served = resolve(outDir, 'characters/player_hd.glb');
    if (existsSync(served)) {
      // @ts-expect-error plain .mjs helper at the repository root, no types
      const { simplifyGlb } = await import('../scripts/simplify_glb.mjs');
      writeFileSync(served, await simplifyGlb(served, 0.35, 0.005));
    }
    // then the characters' normal and metal/roughness maps as KTX2, their meshes and clips untouched
    // (scripts/ktx2_textures.mjs): a character's textures take about 8 MB of video memory instead of 17 (the
    // desktop one's, 2048 px, 34 instead of 67), for the same download. Without the native gltfpack they stay JPEG
    // @ts-expect-error plain .mjs helper at the repository root, no types
    const { ktx2Dirs } = await import('../scripts/ktx2_textures.mjs');
    const r = await ktx2Dirs([resolve(outDir, 'characters')]);
    if (r.n) console.log(`characters: KTX2 textures in ${r.n} GLBs, ${(r.before / 1e6).toFixed(1)} MB -> ${(r.after / 1e6).toFixed(1)} MB`);
  };
  return {
    name: 'desktop-character-105k',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    closeBundle() { simplified = simplify(); return simplified; },
  };
}

// The community models, the asset library, the dry-stone walls, the hero areas and the building chunks are published
// compressed, read by src/gltf.ts: meshopt geometry (EXT_meshopt_compression) and, where the native gltfpack is
// installed (the CI installs it), KTX2 textures (KHR_texture_basisu). scripts/compress_glb.mjs runs over them in dist,
// keeping names and materials, and leaves any file whose compressed copy would differ from the original in what the
// game relies on. The walls, hero areas and buildings are most of what a first visit downloads around the start
// (7.6, 8.1 and 3.6 MB at Piazza Pegli): about 2.5 times smaller, and read back the same (the walls' colliders, the
// cuts under the models and the paving's surfaces come out identical: test/compressed.test.ts).
/** done when the models in dist are compressed: the fingerprints (fileHashes below) are of the published bytes */
let compressed: Promise<void> = Promise.resolve();
function compressedModels(): Plugin {
  let outDir = '';
  const compress = async () => {
    // @ts-expect-error plain .mjs helper at the repository root, no types
    const { compressDirs } = await import('../scripts/compress_glb.mjs');
    const r = await compressDirs(['models', 'library', 'walls', 'hero', 'buildings'].map((d) => resolve(outDir, 'world', d)));
    if (r.n) console.log(`meshopt: ${r.n} GLBs (${r.ktx2} with KTX2 textures${r.native ? '' : ', no native gltfpack'}), ` +
      `${(r.before / 1e6).toFixed(1)} MB -> ${(r.after / 1e6).toFixed(1)} MB`);
    if (r.kept.length) console.log(`meshopt: left as they were: ${r.kept.join(', ')}`);
    // the island seen from afar (src/terrain.ts farPicture) and the two big paving photos (src/props.ts photoUniform)
    // also as KTX2: 3-6 MB each on the card instead of 22
    // @ts-expect-error plain .mjs helper at the repository root, no types
    const { ktx2Image } = await import('../scripts/ktx2_textures.mjs');
    for (const jpeg of ['world/far.jpg', 'textures/porfido.jpg', 'textures/graniglia.jpg']) {
      const from = resolve(outDir, jpeg);
      if (!existsSync(from)) continue;
      const k = await ktx2Image(readFileSync(from), 'image/jpeg').catch(() => undefined);
      if (k) { writeFileSync(from.replace(/\.jpg$/, '.ktx2'), k); console.log(`${jpeg.replace(/\.jpg$/, '.ktx2')}: ${(k.length / 1e6).toFixed(2)} MB`); }
    }
  };
  return {
    name: 'compressed-models',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    closeBundle() { compressed = compress(); return compressed; },
  };
}

// Loading posters 5-8 and the Cittadino character are committed base64-encoded (public/loading/*.jpg.b64,
// public/characters/cittadino*.b64, like the boats and the editor atlas) because the contributor tooling pushes
// text (the desktop model in three .b64.1/.2/.3 parts, each under its size limit); the game only ever asks for
// .jpg/.glb, so decode them into dist at build time (before the fingerprints below, which hash the published
// files, and before the characters' KTX2 pass) and serve them decoded in dev, where public/ would otherwise
// hand out the .b64 text.
let postersDecoded: Promise<void> = Promise.resolve();
function loadingPosters(): Plugin {
  let outDir = ''; let configRoot = '';
  const decode = (b64: string) => Buffer.from(b64.replace(/\s+/g, ''), 'base64');
  // one file's base64, in one piece or in numbered parts (.b64.1, .b64.2, ...)
  const encoded = (path: string) => existsSync(path) ? readFileSync(path, 'utf8')
    : [1, 2, 3, 4].filter((k) => existsSync(`${path}.${k}`)).map((k) => readFileSync(`${path}.${k}`, 'utf8')).join('');
  return {
    name: 'loading-posters',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); configRoot = config.root; },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = req.url?.match(/\/(loading\/sanpietro-\d+\.jpg|characters\/cittadino(?:_hd)?\.(?:glb|jpg))(?:\?.*)?$/);
        const b64 = m ? encoded(resolve(configRoot, 'public', `${m[1]}.b64`)) : '';
        if (!m || !b64) return next();
        res.setHeader('Content-Type', m[1].endsWith('.glb') ? 'model/gltf-binary' : 'image/jpeg');
        res.end(decode(b64));
      });
    },
    closeBundle() {
      postersDecoded = (async () => {
        for (const sub of ['loading', 'characters']) {
          const dir = resolve(outDir, sub);
          if (!existsSync(dir)) continue;
          const bases = new Set(readdirSync(dir).map((f) => f.match(/^(.*\.b64)(?:\.\d+)?$/)?.[1]).filter(Boolean) as string[]);
          for (const f of bases) {
            writeFileSync(resolve(dir, f.slice(0, -4)), decode(encoded(resolve(dir, f))));
            for (const part of readdirSync(dir).filter((x) => x === f || x.startsWith(`${f}.`))) rmSync(resolve(dir, part));
          }
        }
      })();
      return postersDecoded;
    },
  };
}

// The fingerprint of every published file of the world, the characters, the textures, the boats, the weapons and the
// loading screen, in dist/hashes.json (scripts/file_hashes.mjs): the game asks for each file by it (src/version.ts
// worldUrl) and its service worker (public/sw.js) keeps it, so after a deploy a returning player downloads only the
// files that changed. Written after the models and pictures are compressed and the characters made final: their
// published bytes (the KTX2 copies included).
function fileHashes(): Plugin {
  let outDir = '';
  return {
    name: 'file-hashes',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    async closeBundle() {
      await compressed;
      await postersDecoded;
      // @ts-expect-error plain .mjs helper at the repository root, no types
      const { fileHashes: hash } = await import('../scripts/file_hashes.mjs');
      await simplified;
      const h = hash(outDir, ['world', 'characters', 'textures', 'boats', 'weapons', 'loading']) as Record<string, string>;
      writeFileSync(resolve(outDir, 'hashes.json'), JSON.stringify(h));
      console.log(`hashes: ${Object.keys(h).length} published files fingerprinted`);
    },
  };
}

// The build id (the commit on GitHub Actions, the build time elsewhere) is embedded in the game
// and published as version.json, so a running copy can tell a newer deploy is live and reload
// onto it instead of staying in the browser's ten-minute cache (src/version.ts).
const BUILD_ID = process.env.GITHUB_SHA?.slice(0, 12) ?? `build-${Date.now().toString(36)}`;

// The manifest link stamped with the build id, like the world data (src/version.ts worldUrl):
// unstamped, a phone could fetch it from the previous deploy's cache, and during a deploy the
// empty body Pages sometimes answers with was a manifest syntax error in the console.
function stampedManifest(): Plugin {
  return {
    name: 'stamped-manifest',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('./manifest.webmanifest', `./manifest.webmanifest?v=${BUILD_ID}`),
  };
}

function versionFile(): Plugin {
  let outDir = ''; let configRoot = '';
  return {
    name: 'version-file',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); configRoot = config.root; },
    closeBundle() {
      let notes: string[] = [];
      try { notes = (JSON.parse(readFileSync(resolve(configRoot, 'whatsnew.json'), 'utf8')) as { notes?: string[] }).notes ?? []; } catch { /* no notes */ }
      writeFileSync(resolve(outDir, 'version.json'), JSON.stringify({ build: BUILD_ID, notes }) + '\n');
    },
  };
}

export default defineConfig({
  base: './',
  server: { host: true },
  define: { 'import.meta.env.VITE_BUILD_ID': JSON.stringify(BUILD_ID) },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  plugins: [loadingPosters(), desktopCharacter(), compressedModels(), fileHashes(), versionFile(), stampedManifest()],
});
