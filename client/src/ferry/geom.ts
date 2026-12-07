import * as THREE from 'three';

export type V3 = [number, number, number];
export type P2 = [number, number];

/**
 * Collects triangles per material key in the ship's frame and turns them into one mesh per material: a ship of a few
 * thousand boxes, quads and tubes drawn in a few dozen calls. UVs are in metres along each face, so tiled textures
 * (carpet, deck plating) keep their scale.
 */
export class Geom {
  private parts = new Map<string, { p: number[]; n: number[]; uv: number[] }>();

  private part(mat: string) {
    let g = this.parts.get(mat);
    if (!g) this.parts.set(mat, (g = { p: [], n: [], uv: [] }));
    return g;
  }

  tri(mat: string, a: V3, b: V3, c: V3, ua: P2 = [0, 0], ub: P2 = [1, 0], uc: P2 = [1, 1]): void {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const g = this.part(mat);
    g.p.push(...a, ...b, ...c);
    g.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    g.uv.push(...ua, ...ub, ...uc);
  }

  /** a quad a-b-c-d, counter-clockwise seen from the side it faces; uv in metres (u along a-b, v along a-d) */
  quad(mat: string, a: V3, b: V3, c: V3, d: V3, uv0: P2 = [0, 0]): void {
    const lu = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), lv = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const [u0, v0] = uv0;
    this.tri(mat, a, b, c, [u0, v0], [u0 + lu, v0], [u0 + lu, v0 + lv]);
    this.tri(mat, a, c, d, [u0, v0], [u0 + lu, v0 + lv], [u0, v0 + lv]);
  }

  /** a quad turned to face dir (whatever the order of its corners) */
  quadFacing(mat: string, a: V3, b: V3, c: V3, d: V3, dir: V3, uv0: P2 = [0, 0]): void {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2] >= 0) this.quad(mat, a, b, c, d, uv0);
    else this.quad(mat, a, d, c, b, uv0);
  }

  /** a vertical polygon in the plane z = z0 ((x, y) points, holes allowed), facing +z or -z */
  vpoly(mat: string, pts: P2[], z0: number, plusZ: boolean): void {
    const faces = THREE.ShapeUtils.triangulateShape(pts.map(([x, y]) => new THREE.Vector2(x, y)), []);
    for (const [i, j, k] of faces) {
      const a: V3 = [pts[i][0], pts[i][1], z0], b: V3 = [pts[j][0], pts[j][1], z0], c: V3 = [pts[k][0], pts[k][1], z0];
      const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const uv = (p: V3): P2 => [p[0], p[1]];
      if ((nz > 0) === plusZ) this.tri(mat, a, b, c, uv(a), uv(b), uv(c));
      else this.tri(mat, a, c, b, uv(a), uv(c), uv(b));
    }
  }

  /** an axis-aligned box; skip lists faces left out: 'x0' 'x1' 'y0' 'y1' 'z0' 'z1' */
  box(mat: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, skip = ''): void {
    if (x0 > x1) [x0, x1] = [x1, x0];
    if (y0 > y1) [y0, y1] = [y1, y0];
    if (z0 > z1) [z0, z1] = [z1, z0];
    if (!skip.includes('x1')) this.quad(mat, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [-z1, y0]);
    if (!skip.includes('x0')) this.quad(mat, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [z0, y0]);
    if (!skip.includes('y1')) this.quad(mat, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [x0, -z1]);
    if (!skip.includes('y0')) this.quad(mat, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, z0]);
    if (!skip.includes('z1')) this.quad(mat, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0]);
    if (!skip.includes('z0')) this.quad(mat, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [-x1, y0]);
  }

  /** a tube from a to b (posts, rails, masts, pipes) */
  tube(mat: string, a: V3, b: V3, r: number, sides = 6, caps = false): void {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    if (len < 1e-6) return;
    d.divideScalar(len);
    const ref = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(d, ref).normalize(), v = new THREE.Vector3().crossVectors(d, u);
    const ring = (c: V3) => Array.from({ length: sides }, (_, i) => {
      const t = (i / sides) * Math.PI * 2, cx = Math.cos(t) * r, sy = Math.sin(t) * r;
      return [c[0] + u.x * cx + v.x * sy, c[1] + u.y * cx + v.y * sy, c[2] + u.z * cx + v.z * sy] as V3;
    });
    const ra = ring(a), rb = ring(b);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides, s0 = (i / sides) * 2 * Math.PI * r, s1 = ((i + 1) / sides) * 2 * Math.PI * r;
      this.tri(mat, ra[i], ra[j], rb[j], [s0, 0], [s1, 0], [s1, len]);
      this.tri(mat, ra[i], rb[j], rb[i], [s0, 0], [s1, len], [s0, len]);
    }
    if (caps) for (let i = 1; i < sides - 1; i++) { this.tri(mat, ra[0], ra[i + 1], ra[i]); this.tri(mat, rb[0], rb[i], rb[i + 1]); }
  }

  /** a horizontal polygon (with holes) at height y, facing up (or down) */
  flat(mat: string, ring: P2[], y: number, up = true, holes: P2[][] = []): void {
    const contour = ring.map(([x, z]) => new THREE.Vector2(x, z));
    const hs = holes.map((h) => h.map(([x, z]) => new THREE.Vector2(x, z)));
    const faces = THREE.ShapeUtils.triangulateShape(contour, hs);
    const pts = [...ring, ...holes.flat()];
    for (const [i, j, k] of faces) {
      const a: V3 = [pts[i][0], y, pts[i][1]], b: V3 = [pts[j][0], y, pts[j][1]], c: V3 = [pts[k][0], y, pts[k][1]];
      // the triangle's winding seen from above: keep it facing the asked way
      const cross = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
      const ccwFromAbove = cross < 0;
      const uv = (p: V3): P2 => [p[0], -p[2]];
      if (ccwFromAbove === up) this.tri(mat, a, b, c, uv(a), uv(b), uv(c));
      else this.tri(mat, a, c, b, uv(a), uv(c), uv(b));
    }
  }

  /**
   * A vertical panel from (x0, z0) to (x1, z1), y0..y1, with rectangular openings (u along the panel from its start,
   * v the height), facing (dz, -dx) for a direction of travel (dx, dz): seen from above with x east and z south, the
   * left of the direction of travel.
   */
  panel(mat: string, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, holes: { u0: number; u1: number; v0: number; v1: number }[] = []): void {
    const L = Math.hypot(x1 - x0, z1 - z0);
    if (L < 1e-6) return;
    const dx = (x1 - x0) / L, dz = (z1 - z0) / L;
    // split the panel at every opening edge into a grid; keep the cells outside the openings
    const us = [...new Set([0, L, ...holes.flatMap((h) => [h.u0, h.u1])].map((u) => Math.min(L, Math.max(0, u))))].sort((a, b) => a - b);
    const vs = [...new Set([y0, y1, ...holes.flatMap((h) => [h.v0, h.v1])].map((v) => Math.min(y1, Math.max(y0, v))))].sort((a, b) => a - b);
    for (let i = 0; i < us.length - 1; i++) {
      // merge the cells of a column that are all wall into runs
      let runStart: number | null = null;
      for (let j = 0; j <= vs.length - 1; j++) {
        const inWall = j < vs.length - 1 && !holes.some((h) => (us[i] + us[i + 1]) / 2 > h.u0 && (us[i] + us[i + 1]) / 2 < h.u1 && (vs[j] + vs[j + 1]) / 2 > h.v0 && (vs[j] + vs[j + 1]) / 2 < h.v1);
        if (inWall && runStart === null) runStart = vs[j];
        if (!inWall && runStart !== null) {
          const va = runStart, vb = vs[j];
          const ua = us[i], ub = us[i + 1];
          this.quad(mat, [x0 + dx * ub, va, z0 + dz * ub], [x0 + dx * ua, va, z0 + dz * ua], [x0 + dx * ua, vb, z0 + dz * ua], [x0 + dx * ub, vb, z0 + dz * ub], [L - ub, va]);
          runStart = null;
        }
      }
    }
  }

  /** the meshes, one per material key; materials come from mats (a missing key is an error) */
  build(mats: Record<string, THREE.Material>, shadows: (key: string) => { cast: boolean; receive: boolean } = () => ({ cast: true, receive: true })): THREE.Group {
    const group = new THREE.Group();
    for (const [key, g] of this.parts) {
      const mat = mats[key];
      if (!mat) throw new Error(`ferry: no material ${key}`);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, mat);
      m.name = key;
      const s = shadows(key);
      m.castShadow = s.cast;
      m.receiveShadow = s.receive;
      group.add(m);
    }
    return group;
  }

  /** triangles per material (tests, stats) */
  get triangles(): Record<string, number> {
    return Object.fromEntries([...this.parts].map(([k, g]) => [k, g.p.length / 9]));
  }
}
