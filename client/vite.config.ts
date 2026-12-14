import { existsSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { defineConfig, type Plugin } from 'vite';

// player_hd.glb in the repository is the original 300k-triangle download; the other desktop
// characters are published at 105k. Simplify it into dist at build time (the same ratio and
// error as scripts/optimize_glb.py's desktop command) so the served game gets the lighter
// character without committing a binary or touching the Pages workflow.
function desktopCharacter(): Plugin {
  let outDir = '';
  return {
    name: 'desktop-character-105k',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    async closeBundle() {
      const served = resolve(outDir, 'characters/player_hd.glb');
      if (!existsSync(served)) return;
      // @ts-expect-error plain .mjs helper at the repository root, no types
      const { simplifyGlb } = await import('../scripts/simplify_glb.mjs');
      writeFileSync(served, await simplifyGlb(served, 0.35, 0.005));
    },
  };
}

// The community models, the asset library, the dry-stone walls, the hero areas and the building chunks are published
// compressed, read by src/gltf.ts: meshopt geometry (EXT_meshopt_compression) and, where the native gltfpack is
// installed (the CI installs it), KTX2 textures (KHR_texture_basisu). scripts/compress_glb.mjs runs over them in dist,
// keeping names and materials, and leaves any file whose compressed copy would differ from the original in what the
// game relies on. The walls, hero areas and buildings are most of what a first visit downloads around the start
// (7.6, 8.1 and 3.6 MB at Piazza Pegli): about 2.5 times smaller, and read back the same (the walls' colliders, the
// cuts under the models and the paving's surfaces come out identical: test/compressed.test.ts).
function compressedModels(): Plugin {
  let outDir = '';
  return {
    name: 'compressed-models',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    async closeBundle() {
      // @ts-expect-error plain .mjs helper at the repository root, no types
      const { compressDirs } = await import('../scripts/compress_glb.mjs');
      const r = await compressDirs(['models', 'library', 'walls', 'hero', 'buildings'].map((d) => resolve(outDir, 'world', d)));
      if (r.n) console.log(`meshopt: ${r.n} GLBs (${r.ktx2} with KTX2 textures${r.native ? '' : ', no native gltfpack'}), ` +
        `${(r.before / 1e6).toFixed(1)} MB -> ${(r.after / 1e6).toFixed(1)} MB`);
      if (r.kept.length) console.log(`meshopt: left as they were: ${r.kept.join(', ')}`);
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
  plugins: [desktopCharacter(), compressedModels(), versionFile(), stampedManifest()],
});
