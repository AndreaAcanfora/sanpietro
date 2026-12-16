import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { geometryUploaded, releaseGeometry, releaseTextures, setReleaseRenderer } from '../src/release';

/** what WebGLAttributes does once a buffer is on the card */
const upload = (g: THREE.BufferGeometry) => {
  for (const k in g.attributes) {
    const a = g.attributes[k] as THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
    ((a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data : a as THREE.BufferAttribute).onUploadCallback();
  }
  g.index?.onUploadCallback();
};
const box = () => new THREE.BoxGeometry(2, 4, 6);

describe('static geometry gives up its copy once on the card', () => {
  it('keeps the arrays until the upload, then drops them; bounds and counts stay', () => {
    const g = box(), mesh = new THREE.Mesh(g);
    const n = g.getAttribute('position').count, idx = g.index!.count;
    releaseGeometry(mesh);
    expect(g.getAttribute('position').array.length).toBe(n * 3);        // not on the card yet: still there
    expect(g.boundingBox!.max.y).toBeCloseTo(2);
    upload(g);
    expect(g.getAttribute('position').array.length).toBe(0);
    expect(g.getAttribute('normal').array.length).toBe(0);
    expect(g.index!.array.length).toBe(0);
    expect(g.getAttribute('position').count).toBe(n);                  // three draws by count
    expect(g.index!.count).toBe(idx);
    expect(g.boundingSphere!.radius).toBeGreaterThan(3.7);
  });

  it('drops at once what is already on the card', () => {
    const g = box();
    upload(g);
    expect(g.getAttribute('uv').array.length).toBeGreaterThan(0);      // not given up: kept as three keeps it
    releaseGeometry(new THREE.Group().add(new THREE.Mesh(g)));
    expect(g.getAttribute('uv').array.length).toBe(0);
  });

  it('leaves alone what the game reads or changes again', () => {
    const skinned = new THREE.SkinnedMesh(box()), instanced = new THREE.InstancedMesh(box(), undefined, 3);
    const editable = new THREE.Mesh(box()); editable.userData.edit = { key: 'a:p1', asset: 'bench' };
    const kept = new THREE.Mesh(box()), dynamic = new THREE.Mesh(box());
    dynamic.geometry.getAttribute('position').setUsage(THREE.DynamicDrawUsage);
    const root = new THREE.Group().add(skinned, instanced, editable, kept, dynamic);
    releaseGeometry(root, [kept]);
    for (const m of [skinned, instanced, editable, kept, dynamic]) upload(m.geometry);
    for (const m of [skinned, instanced, editable, kept]) expect(m.geometry.getAttribute('position').array.length).toBeGreaterThan(0);
    expect(dynamic.geometry.getAttribute('position').array.length).toBeGreaterThan(0);
    expect(dynamic.geometry.getAttribute('normal').array.length).toBe(0);   // its static buffers still go
  });

  it('drops an interleaved buffer once', () => {
    const data = new THREE.InterleavedBuffer(new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0]), 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(data, 3, 0));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(data, 3, 3));
    releaseGeometry(new THREE.Mesh(g));
    upload(g);
    expect(data.array.length).toBe(0);
    expect(g.boundingBox!.max.z).toBe(1);
  });

  it('drops the copy when the warmup reports the upload (the node backend never calls onUploadCallback)', () => {
    const g = box(), mesh = new THREE.Mesh(g);
    releaseGeometry(mesh);
    expect(g.getAttribute('position').array.length).toBeGreaterThan(0);
    geometryUploaded(g);
    expect(g.getAttribute('position').array.length).toBe(0);
  });
});

describe('compressed textures give up their mipmaps once on the card', () => {
  /** a renderer that records uploads like three's properties (`__version`) */
  const versions = new Map<THREE.Texture, number>();
  setReleaseRenderer({ properties: { get: (t: THREE.Texture) => ({ __version: versions.get(t) }) } } as unknown as THREE.WebGLRenderer);
  const onCard = (t: THREE.Texture) => { versions.set(t, t.version); t.onUpdate?.(t); };
  const ktx = () => {
    const t = new THREE.CompressedTexture([{ data: new Uint8Array(64), width: 4, height: 4 }], 4, 4);
    t.needsUpdate = true;
    return t;
  };

  it('waits for every texture sharing the mipmaps (a clone with other wrapping), then drops them', () => {
    const a = ktx(), b = a.clone();
    b.wrapS = THREE.RepeatWrapping; b.needsUpdate = true;
    const root = new THREE.Group().add(new THREE.Mesh(box(), new THREE.MeshStandardMaterial({ map: a })),
      new THREE.Mesh(box(), new THREE.MeshStandardMaterial({ map: b })));
    releaseTextures(root);
    onCard(a);
    expect(b.mipmaps![0].data.byteLength).toBe(64);                    // b still has to be uploaded from them
    onCard(b);
    expect(a.mipmaps![0].data.byteLength).toBe(0);
    expect(b.mipmaps![0].data.byteLength).toBe(0);
    expect(a.onUpdate).toBeNull();                                      // the hook is taken away again
  });

  it('drops at once the mipmaps already on the card; leaves plain pictures alone', () => {
    const a = ktx();
    onCard(a);
    const plain = new THREE.DataTexture(new Uint8Array(16), 2, 2); plain.needsUpdate = true; onCard(plain);
    releaseTextures([new THREE.Mesh(box(), new THREE.MeshStandardMaterial({ map: a, roughnessMap: plain }))]);
    expect(a.mipmaps![0].data.byteLength).toBe(0);
    expect((plain.image.data as Uint8Array).length).toBe(16);
  });
});
