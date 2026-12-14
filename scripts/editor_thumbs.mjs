// Pre-render the edit-mode inventory previews into one atlas image, so opening the
// inventory shows every object's picture at once instead of rendering 81 models one
// by one in the game (slow, and tiles look blank until their turn comes).
//
// Usage: node scripts/editor_thumbs.mjs
// Reads assets/library/index.json + the `_lo` copy of each asset, writes
// client/public/editor-thumbs.b64 (the WebP atlas, base64 text like weapons/smg.gltf)
// and client/public/editor-thumbs.json (the cell map).
// Re-run it when the library gains an asset; the client test checks the map is complete,
// and an asset missing from the atlas still gets a runtime-rendered preview in game.
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { launch } from './browser.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const CELL = 160;                       // px per preview in the atlas (shown at 76 CSS px)
const index = JSON.parse(await readFile(join(ROOT, 'assets/library/index.json'), 'utf8'));
const names = index.map((a) => a.name).filter((n) => !n.endsWith('_lo')).sort();
const cols = Math.ceil(Math.sqrt(names.length));
const rows = Math.ceil(names.length / cols);
console.log(`${names.length} assets, atlas ${cols}x${rows} cells of ${CELL}px`);

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.html': 'text/html' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try {
    const body = await readFile(join(ROOT, path));
    res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const page_html = `<!doctype html><script type="importmap">{"imports":{
  "three":"/client/node_modules/three/build/three.module.js",
  "three/addons/":"/client/node_modules/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// same framing and lights as the runtime fallback in client/src/editor-thumbs.ts
window.renderThumb = async (name, size) => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync('/assets/library/' + name + '_lo.glb')
    .catch(() => loader.loadAsync('/assets/library/' + name + '.glb'));
  const obj = gltf.scene;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xeaf2ff, 0x8a7a66, 1.5));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.6); sun.position.set(4, 7, 5); scene.add(sun);
  const fill = new THREE.DirectionalLight(0xdfeaff, 0.7); fill.position.set(-5, 3, -4); scene.add(fill);
  obj.traverse((o) => {
    const mat = o.isMesh && o.material;
    if (mat && mat.name === 'lamp_light') { mat.emissive?.set(0xffc27a); mat.emissiveIntensity = 1.6; }
  });
  scene.add(obj);
  const box = new THREE.Box3().setFromObject(obj);
  const sz = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
  const radius = Math.max(sz.x, sz.y, sz.z) / 2 || 0.5;
  const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 200);
  const dist = radius / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.18;
  const yaw = THREE.MathUtils.degToRad(35);
  // signs and chairs face -z: photograph them from the front, not the grey back
  const front = /^(sign_(?!cipollina)|chair_|cafe_chair|menu_board)/.test(name) ? -1 : 1;
  camera.position.set(centre.x + Math.sin(yaw) * dist * 0.82, centre.y + dist * 0.52, centre.z + front * Math.cos(yaw) * dist * 0.82);
  camera.lookAt(centre.x, centre.y, centre.z);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(size, size); renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  renderer.dispose(); renderer.forceContextLoss();
  return url;
};
window.ready = true;
</script>`;

const browser = await launch();
// a few pages in parallel: each renders its slice, swiftshader is the bottleneck
const PAGES = 4;
const slices = Array.from({ length: PAGES }, (_, i) => names.filter((_, j) => j % PAGES === i));
const rendered = new Map();
await Promise.all(slices.map(async (slice) => {
  const page = await browser.newPage();
  await page.route('**/thumbs.html', (r) => r.fulfill({ contentType: 'text/html', body: page_html }));
  await page.goto(`${base}/thumbs.html`);
  await page.waitForFunction(() => window.ready);
  for (const name of slice) {
    rendered.set(name, await page.evaluate(([n, s]) => window.renderThumb(n, s), [name, CELL]));
    process.stdout.write(`\r${rendered.size}/${names.length} ${name}          `);
  }
  await page.close();
}));

// stitch the cells into one atlas in the browser (canvas), export webp + png sizes
const page = await browser.newPage();
const atlas = await page.evaluate(async ({ names, cols, rows, cell, thumbs }) => {
  const canvas = document.createElement('canvas');
  canvas.width = cols * cell; canvas.height = rows * cell;
  const ctx = canvas.getContext('2d');
  for (let i = 0; i < names.length; i++) {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = thumbs[names[i]]; });
    ctx.drawImage(img, (i % cols) * cell, Math.floor(i / cols) * cell, cell, cell);
  }
  return { webp: canvas.toDataURL('image/webp', 0.88), png: canvas.toDataURL('image/png') };
}, { names, cols, rows, cell: CELL, thumbs: Object.fromEntries(rendered) });
await browser.close();
server.close();

const webp = Buffer.from(atlas.webp.split(',')[1], 'base64');
const png = Buffer.from(atlas.png.split(',')[1], 'base64');
console.log(`\natlas ${cols * CELL}x${rows * CELL}: webp ${(webp.length / 1024).toFixed(0)} KiB, png ${(png.length / 1024).toFixed(0)} KiB`);
const b64 = webp.toString('base64').replace(/(.{100})/g, '$1\n');
await writeFile(join(ROOT, 'client/public/editor-thumbs.b64'), b64.endsWith('\n') ? b64 : b64 + '\n');
await writeFile(join(ROOT, 'client/public/editor-thumbs.json'),
  JSON.stringify({ cell: CELL, cols, rows, names }, null, 1) + '\n');
console.log('wrote client/public/editor-thumbs.b64 + .json');
