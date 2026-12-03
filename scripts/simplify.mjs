// stdin-free helper for optimize_glb.py: simplify(indices.u32, positions.f32, ratio, error) -> out.u32
import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
const require = createRequire(new URL('../client/package.json', import.meta.url));
const { MeshoptSimplifier } = require('meshoptimizer');
const [, , idxPath, posPath, outPath, ratio, err] = process.argv;
await MeshoptSimplifier.ready;
const idx = new Uint32Array(readFileSync(idxPath).buffer.slice(0));
const pos = new Float32Array(readFileSync(posPath).buffer.slice(0));
const target = Math.floor((idx.length * Number(ratio)) / 3) * 3;
const [out, e] = MeshoptSimplifier.simplify(idx, pos, 3, target, Number(err), ['LockBorder']);
writeFileSync(outPath, Buffer.from(out.buffer, out.byteOffset, out.byteLength));
console.log(`triangles ${idx.length / 3} -> ${out.length / 3}, error ${e.toFixed(4)}`);
