import * as THREE from 'three';

/**
 * The Carabiniere officer's uniform (mission 2), dressed on the 'manager'
 * character model (1.70 m tall, faces +z in model space, trousers' outer
 * seam at |x| ~0.18, waist at y ~1.0, chest front at z ~0.12).
 *
 * Every piece is attached to the bone it belongs to (cap to Head, strap and
 * badge to Spine02, belt to Hips, trouser stripes to the leg bones), so the
 * uniform turns and walks with the body. The first version hung the pieces
 * on the NPC root, which never rotates: the model turned under them, so the
 * red trouser stripes stood in front of the legs like two sticks, the white
 * belt cylinder (closed caps, wider than the waist) read as a white ring
 * floating round her, and the cap sat at y 1.78, above the 1.70 m head
 * (owner photo, 19 Dec 2026).
 *
 * What she wears now is the real thing, drawn geometry only: dark peaked
 * cap with the red band sitting on the hair, white bandoliera across the
 * chest, thin dark belt with a silver buckle, silver chest badge, and the
 * red banda down the outer seam of each trouser leg.
 */
export const UNIFORM = {
  /** cap base height: on the hair of the 1.70 m model, not above it */
  capY: 1.645,
  /** outer trouser seam |x| the red banda sits on */
  stripeX: 0.184,
  /** waist height of the belt */
  beltY: 1.0,
} as const;

const navy = () => new THREE.MeshStandardMaterial({ color: 0x16283f, roughness: 0.8 });
const red = () => new THREE.MeshStandardMaterial({ color: 0xa51f2d, roughness: 0.65 });
const white = () => new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.55 });
const silver = () => new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.3, metalness: 0.8 });

/** put `piece` at a model-space place, then hand it to `bone` keeping that place */
function wear(model: THREE.Object3D, boneName: string, piece: THREE.Object3D,
  x: number, y: number, z: number) {
  piece.position.set(x, y, z);
  model.add(piece);
  model.updateMatrixWorld(true);
  const bone = model.getObjectByName(boneName);
  if (bone) bone.attach(piece);   // follows the bone from here, scale and all
  return piece;
}

/** dress the officer: call on the cloned model before its Animator starts */
export function dressOfficer(model: THREE.Object3D): void {

  // peaked cap on the hair: elliptical crown, red band round its base,
  // black peak over the forehead (+z is the model's front), silver badge
  const cap = new THREE.Group(); cap.name = 'uniform-cap';
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.07, 24), navy());
  crown.scale.z = 1.12; crown.position.y = 0.038; cap.add(crown);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.112, 0.028, 24, 1, true), red());
  band.scale.z = 1.12; band.position.y = 0.012; cap.add(band);
  const peak = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.012, 24, 1, false, -0.85, 1.7),
    new THREE.MeshStandardMaterial({ color: 0x0c0c10, roughness: 0.35 }));
  peak.scale.z = 1.35; peak.position.set(0, 0.002, 0.045); cap.add(peak);
  const capBadge = new THREE.Mesh(new THREE.CircleGeometry(0.02, 16), silver());
  capBadge.position.set(0, 0.04, 0.124); cap.add(capBadge);
  cap.traverse((o) => { (o as THREE.Mesh).castShadow = true; });
  wear(model, 'Head', cap, 0, UNIFORM.capY, 0.005);

  // white bandoliera diagonally across the chest (and continuing round the
  // back), flat against the jacket: a strap, not a ring round the waist
  for (const side of [1, -1]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.4, 0.012), white());
    strap.name = side > 0 ? 'uniform-bandoliera' : 'uniform-bandoliera-back';
    strap.rotation.z = side * 0.55;
    wear(model, 'Spine02', strap, 0, 1.19, side > 0 ? 0.135 : -0.12);
  }
  // silver badge on her left chest, facing forwards
  const badge = new THREE.Mesh(new THREE.CircleGeometry(0.018, 20),
    new THREE.MeshStandardMaterial({ color: 0xf3d27a, roughness: 0.3, metalness: 0.7, emissive: 0x332200 }));
  badge.name = 'uniform-badge';
  wear(model, 'Spine02', badge, 0.085, 1.34, 0.105);
  // thin dark belt, open-ended and elliptical to the waist, silver buckle:
  // nothing white and nothing wider than the body it belts
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.168, 0.172, 0.045, 28, 1, true), navy());
  belt.name = 'uniform-belt'; belt.scale.z = 0.74;
  wear(model, 'Hips', belt, 0, UNIFORM.beltY, 0.005);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.038, 0.012), silver());
  buckle.name = 'uniform-buckle';
  wear(model, 'Hips', buckle, 0, UNIFORM.beltY, 0.132);

  // the red banda down the OUTER seam of each trouser leg, in two pieces so
  // it bends at the knee with the leg instead of standing through it
  for (const side of [1, -1]) {
    const leg = side > 0 ? 'Left' : 'Right';
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.42, 0.02), red());
    thigh.name = 'uniform-stripe-thigh';
    wear(model, `${leg}UpLeg`, thigh, side * UNIFORM.stripeX, 0.72, -0.02);
    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.44, 0.02), red());
    shin.name = 'uniform-stripe-shin';
    wear(model, `${leg}Leg`, shin, side * UNIFORM.stripeX, 0.29, -0.02);
  }
}
