import { existsSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { defineConfig, type Plugin } from 'vite';

// player_hd.glb in the repository is the original 300k-triangle download; the other desktop
// characters are published at 105k. Simplify it into dist at build time (the same ratio and
// error as scripts/optimize_glb.py's desktop command) so the served game gets the lighter
// character without committing a binary or touching the Pages workflow.
/** done when the desktop character in dist is simplified (fileHashes fingerprints the published bytes) */
let simplified: Promise<void> = Promise.resolve();
function desktopCharacter(): Plugin {
  let outDir = '';
  const simplify = async () => {
    const served = resolve(outDir, 'characters/player_hd.glb');
    if (!existsSync(served)) return;
    // @ts-expect-error plain .mjs helper at the repository root, no types
    const { simplifyGlb } = await import('../scripts/simplify_glb.mjs');
    writeFileSync(served, await simplifyGlb(served, 0.35, 0.005));
  };
  return {
    name: 'desktop-character-105k',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    closeBundle() { simplified = simplify(); return simplified; },
  };
}

// The community models and the asset library are published compressed, read by src/gltf.ts: meshopt geometry
// (EXT_meshopt_compression) and, where the native gltfpack is installed (the CI installs it), KTX2 textures
// (KHR_texture_basisu). scripts/compress_glb.mjs runs over them in dist, keeping names and materials, and leaves any
// file whose compressed copy would differ from the original in what the game relies on.
/** done when the models in dist are compressed: the fingerprints (fileHashes below) are of the published bytes */
let compressed: Promise<void> = Promise.resolve();
function compressedModels(): Plugin {
  let outDir = '';
  const compress = async () => {
    // @ts-expect-error plain .mjs helper at the repository root, no types
    const { compressDirs } = await import('../scripts/compress_glb.mjs');
    const r = await compressDirs([resolve(outDir, 'world/models'), resolve(outDir, 'world/library')]);
    if (r.n) console.log(`meshopt: ${r.n} GLBs (${r.ktx2} with KTX2 textures${r.native ? '' : ', no native gltfpack'}), ` +
      `${(r.before / 1e6).toFixed(1)} MB -> ${(r.after / 1e6).toFixed(1)} MB`);
    if (r.kept.length) console.log(`meshopt: left as they were: ${r.kept.join(', ')}`);
  };
  return {
    name: 'compressed-models',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    closeBundle() { compressed = compress(); return compressed; },
  };
}

// The fingerprint of every published file of the world, the characters, the textures, the boats, the weapons and the
// loading screen, in dist/hashes.json (scripts/file_hashes.mjs): the game asks for each file by it (src/version.ts
// worldUrl) and its service worker (public/sw.js) keeps it, so after a deploy a returning player downloads only the
// files that changed. Written after the models are compressed and the character simplified: their published bytes.
function fileHashes(): Plugin {
  let outDir = '';
  return {
    name: 'file-hashes',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    async closeBundle() {
      await compressed;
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
  let outDir = '';
  return {
    name: 'version-file',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    closeBundle() {
      writeFileSync(resolve(outDir, 'version.json'), JSON.stringify({ build: BUILD_ID }) + '\n');
    },
  };
}

export default defineConfig({
  base: './',
  server: { host: true },
  define: { 'import.meta.env.VITE_BUILD_ID': JSON.stringify(BUILD_ID) },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  plugins: [desktopCharacter(), compressedModels(), fileHashes(), versionFile(), stampedManifest()],
});
