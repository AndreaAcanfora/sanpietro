import * as THREE from 'three';

/** a rig with the bone names of the characters: standing, 1.7 m, arms hanging in an A-pose */
export function rig(): THREE.Object3D {
  const root = new THREE.Group();
  const at: Record<string, [string | null, number, number, number]> = {
    Hips: [null, 0, 0.95, 0], Spine02: ['Hips', 0, 0.1, 0], Spine01: ['Spine02', 0, 0.12, 0], Spine: ['Spine01', 0, 0.12, 0],
    neck: ['Spine', 0, 0.2, 0], Head: ['neck', 0, 0.1, 0],
    LeftShoulder: ['Spine', 0.05, 0.15, 0], LeftArm: ['LeftShoulder', 0.12, 0, 0], LeftForeArm: ['LeftArm', 0.18, -0.18, 0], LeftHand: ['LeftForeArm', 0.17, -0.17, 0],
    RightShoulder: ['Spine', -0.05, 0.15, 0], RightArm: ['RightShoulder', -0.12, 0, 0], RightForeArm: ['RightArm', -0.18, -0.18, 0], RightHand: ['RightForeArm', -0.17, -0.17, 0],
    LeftUpLeg: ['Hips', 0.09, -0.05, 0], LeftLeg: ['LeftUpLeg', 0, -0.43, 0], LeftFoot: ['LeftLeg', 0, -0.42, 0], LeftToeBase: ['LeftFoot', 0, -0.05, 0.12],
    RightUpLeg: ['Hips', -0.09, -0.05, 0], RightLeg: ['RightUpLeg', 0, -0.43, 0], RightFoot: ['RightLeg', 0, -0.42, 0], RightToeBase: ['RightFoot', 0, -0.05, 0.12],
  };
  const bones = new Map<string, THREE.Bone>();
  for (const [name, [parent, x, y, z]] of Object.entries(at)) {
    const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z);
    (parent ? bones.get(parent)! : root).add(b); bones.set(name, b);
  }
  return root;
}
