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

export default defineConfig({
  base: './',
  server: { host: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  plugins: [desktopCharacter()],
});
