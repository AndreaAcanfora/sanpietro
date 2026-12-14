import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
// @ts-expect-error plain .mjs helpers at the repository root, no types
import { ktx2Image, ktx2Textures } from '../../scripts/ktx2_textures.mjs';
// @ts-expect-error plain .mjs helper at the repository root, no types
import { nativeGltfpack } from '../../scripts/compress_glb.mjs';

// the encoding needs the native gltfpack (the CI's e2e job and the Pages build install it)
const native = !!nativeGltfpack();
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

describe.skipIf(!native)('KTX2 textures for the characters (scripts/ktx2_textures.mjs)', () => {
  it('turns the normal and metal/roughness maps into KTX2, keeps the colour picture, and the skin, clips and meshes', async () => {
    const before = readFileSync(new URL('../public/characters/player.glb', import.meta.url));
    const after = await ktx2Textures(before);
    const [a, b] = await Promise.all([io.readBinary(new Uint8Array(before)), io.readBinary(new Uint8Array(after))]);
    const mime = (d: typeof a) => d.getRoot().listMaterials().flatMap((m) =>
      [m.getBaseColorTexture(), m.getNormalTexture(), m.getMetallicRoughnessTexture()].map((t) => t?.getMimeType()));
    expect(mime(b)).toEqual(mime(a).map((m, i) => (i % 3 === 0 ? m : 'image/ktx2')));
    expect(b.getRoot().listMaterials()[0].getBaseColorTexture()!.getImage()).toEqual(a.getRoot().listMaterials()[0].getBaseColorTexture()!.getImage());
    expect(b.getRoot().listTextures().map((t) => t.getSize())).toEqual(a.getRoot().listTextures().map((t) => t.getSize()));
    const data = (d: typeof a) => ({
      skins: d.getRoot().listSkins().map((s) => s.listJoints().map((j) => j.getName())),
      clips: d.getRoot().listAnimations().map((an) => [an.getName(), an.listChannels().map((c) => [c.getTargetNode()?.getName(), c.getTargetPath(),
        Array.from(c.getSampler()!.getInput()!.getArray()!), Array.from(c.getSampler()!.getOutput()!.getArray()!)])]),
      meshes: d.getRoot().listMeshes().map((m) => m.listPrimitives().map((p) => p.listSemantics().map((s) => [s, Array.from(p.getAttribute(s)!.getArray()!)]))),
      materials: d.getRoot().listMaterials().map((m) => m.getName()),
    });
    expect(data(b)).toEqual(data(a));
  }, 120_000);

  it('makes a KTX2 copy of a plain picture, with its mipmaps', async () => {
    const jpeg = readFileSync(new URL('../public/loading/sanpietro-1.jpg', import.meta.url));
    const k: Buffer = await ktx2Image(jpeg, 'image/jpeg');
    expect(k.subarray(1, 7).toString()).toBe('KTX 20');
    expect(k.readUInt32LE(40)).toBeGreaterThan(1);                     // levelCount
  }, 120_000);
});
