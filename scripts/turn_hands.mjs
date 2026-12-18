// Turn the hands of a skinned character GLB about the wrist, in the mesh itself (the skeleton untouched): the vertices
// of each hand turned round the forearm's axis at the wrist by DEG_RIGHT degrees (the left hand by DEG_LEFT), the
// forearm's own vertices by a share that grows from none at the elbow to most of the turn at the wrist, so the twist
// is spread along the arm as in a real one.
//
// Why: a character modelled with the palms forward (Cittadino) on the shared skeleton, whose poses expect them turned
// in towards the body, had to twist the wrist 82 degrees to hold the pistol (client/test/hands.test.ts allows 45).
// Turned by -78 / +78 its hands sit like the other characters' and the grip needs 30 degrees.
//
//   node scripts/turn_hands.mjs in.glb out.glb DEG_RIGHT DEG_LEFT
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
const require = createRequire(new URL('../client/package.json', import.meta.url));
const load = (m) => import(pathToFileURL(require.resolve(m)).href);
const { NodeIO } = await load('@gltf-transform/core');
const { ALL_EXTENSIONS } = await load('@gltf-transform/extensions');
const THREE = await import(pathToFileURL(require.resolve('three').replace(/three\.cjs$/, 'three.module.js')).href);
const [inp, out, degR, degL] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
const root = doc.getRoot();
for (const skin of root.listSkins()) {
  const joints = skin.listJoints();
  const ibm = skin.getInverseBindMatrices().getArray();
  const bindPos = (i) => { const m = new THREE.Matrix4().fromArray(ibm, i * 16).invert(); return new THREE.Vector3().setFromMatrixPosition(m); };
  const idx = (n) => joints.findIndex((j) => j.getName() === n);
  const sides = [];
  for (const [side, deg] of [['Right', +degR], ['Left', +degL]]) {
    const hand = idx(`${side}Hand`), fore = idx(`${side}ForeArm`);
    if (hand < 0 || fore < 0) continue;
    const below = new Set(); // the hand and everything under it
    const walk = (n) => { const k = joints.indexOf(n); if (k >= 0) below.add(k); for (const c of n.listChildren()) walk(c); };
    walk(joints[hand]);
    const wrist = bindPos(hand), elbow = bindPos(fore);
    const axis = wrist.clone().sub(elbow).normalize();
    sides.push({ deg, below, fore, wrist, elbow, axis, len: wrist.distanceTo(elbow) });
  }
  // every mesh using this skin
  for (const node of root.listNodes()) {
    if (node.getSkin() !== skin || !node.getMesh()) continue;
    for (const prim of node.getMesh().listPrimitives()) {
      const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
      const p = new THREE.Vector3(), nrm = new THREE.Vector3(), j = [0, 0, 0, 0], w = [0, 0, 0, 0];
      const q = new THREE.Quaternion();
      let moved = 0;
      for (let v = 0; v < P.getCount(); v++) {
        J.getElement(v, j); W.getElement(v, w);
        const pa = [0, 0, 0];
        P.getElement(v, pa);
        p.fromArray(pa);
        for (const s of sides) {
          let share = 0;
          for (let k = 0; k < 4; k++) {
            if (s.below.has(j[k])) share += w[k];
            else if (j[k] === s.fore) {
              // along the forearm: none at the elbow, most of the turn at the wrist
              const t = Math.min(1, Math.max(0, p.clone().sub(s.elbow).dot(s.axis) / s.len));
              share += w[k] * 0.85 * t * t;
            }
          }
          if (share < 1e-4) continue;
          q.setFromAxisAngle(s.axis, (s.deg * Math.PI / 180) * share);
          p.sub(s.wrist).applyQuaternion(q).add(s.wrist);
          P.setElement(v, p.toArray());
          if (N) { const na = [0, 0, 0]; N.getElement(v, na); nrm.fromArray(na).applyQuaternion(q).normalize(); N.setElement(v, nrm.toArray()); }
          moved++;
        }
      }
      console.log('moved', moved, 'of', P.getCount());
    }
  }
}
await io.write(out, doc);
