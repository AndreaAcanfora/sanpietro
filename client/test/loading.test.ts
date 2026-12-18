import { existsSync, readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { IMAGES } from '../src/loading';

// The loading rotation (src/loading.ts) and the first image picked inline in index.html must name
// the same posters, and every poster must be in the repository: 1-4 as .jpg, 5-8 base64-encoded
// (.jpg.b64, decoded to .jpg by the loading-posters plugin in vite.config.ts).
describe('loading screen posters', () => {
  it('rotates eight posters, the same list index.html picks the first one from', () => {
    expect(IMAGES).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `loading/sanpietro-${n}.jpg`));
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const inline = html.match(/var l = \[([^\]]+)\]/)?.[1].match(/'([^']+)'/g)?.map((s) => s.slice(1, -1));
    expect(inline).toEqual(IMAGES.map((x) => x.replace('loading/', '').replace('.jpg', '')));
  });

  it('every poster is committed, the encoded ones decoding to a JPEG', () => {
    for (const image of IMAGES) {
      const jpg = new URL(`../public/${image}`, import.meta.url);
      const b64 = new URL(`../public/${image}.b64`, import.meta.url);
      expect(existsSync(jpg) || existsSync(b64), image).toBe(true);
      if (existsSync(b64)) {
        const bytes = Buffer.from(readFileSync(b64, 'utf8').replace(/\s+/g, ''), 'base64');
        expect(bytes.subarray(0, 2), image).toEqual(Buffer.from([0xff, 0xd8]));   // JPEG start of image
        expect(bytes.length, image).toBeGreaterThan(100_000);
        expect(bytes.length, image).toBeLessThan(500_000);   // no slower to open than posters 1-4
      }
    }
  });
});
