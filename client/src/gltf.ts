import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * A GLTFLoader that also reads meshopt-compressed files (EXT_meshopt_compression): the published community models
 * and asset library are compressed at build time (scripts/compress_glb.mjs), the files in the repository and on the
 * dev server are not. Every loader of the game comes from here.
 */
export function gltfLoader(): GLTFLoader {
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
}
