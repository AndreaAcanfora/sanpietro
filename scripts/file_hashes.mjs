// Content fingerprints of the published files (client/vite.config.ts writes them to dist/hashes.json): every file in
// the given folders of dist, by its path from dist ("world/terrain/12_3.bin"), mapped to the first 12 hex digits of
// its SHA-256. The game asks for each one with ?h=<fingerprint> (client/src/version.ts worldUrl) and its service worker
// (client/public/sw.js) keeps it: a new deploy changes the address only of the files that changed, so a returning
// player downloads those and nothing else.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** the first 12 hex digits of the SHA-256 of these bytes (the service worker checks the same) */
export function fingerprint(bytes) {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 12);
}

/** { "world/x/y.bin": fingerprint } for every file under root/dir for each of dirs, in path order */
export function fileHashes(root, dirs) {
  const out = {};
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) out[relative(root, p).split(sep).join('/')] = fingerprint(readFileSync(p));
    }
  };
  for (const dir of dirs) { try { walk(join(root, dir)); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
  return out;
}
