"""Cut the published building chunks and their collision outlines by what the models carve.

build_buildings.py cuts the footprints by carved_area() (a house modelled by hand inside a block mapped as one
building takes its place), but only when the world is built again, and the game is published on a world release
(.github/workflows/pages.yml): a model added since that release stands inside the old block. The client's hide boxes
drop the triangles whose centroid is inside them, which leaves the rest of a triangle that spans the model and the
house next door, and an open side where that house was cut. This step, run at publish by build_models.py (before the
lamps and the facades, which read the outlines and the walls), makes the world build's cut in the published files:

- a wall is shortened along its length, and stays one quad (build_facades.wall_units relies on that);
- a roof is clipped in plan and triangulated again, its attributes interpolated;
- where a roof was cut, a plain wall closes the house, from a metre under the ground up to the roof;
- the collision outlines (collide/<chunk>.json) lose the carved area.

The cut reaches MARGIN past the models' outlines, as in apply_carves. Geometry that reaches less than INSIDE into it
is left as it is, and what this step leaves behind stops at its edge, so a second run, or a release that was built
with the carve, changes nothing."""
from __future__ import annotations

import json
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import linemerge, unary_union

from build_facades import accessor, read_glb
from common import OUT, write_json
from glb import write_glb

CHUNK = 1000.0      # building chunks, as build_buildings.py
MARGIN = 0.05       # the cut reaches 5 cm past the models' outlines (build_buildings.apply_carves)
INSIDE = 0.01       # what reaches less than this into the cut is not touched: the edges this step leaves behind
PLAIN = 128         # wall code of a wall without windows (build_buildings.build_one)
CLOSE_RGB = (200, 190, 175)   # a closing wall's colour when the house's own walls are not found


def cut_area(models: list[dict] | None = None):
    """The area the models cut out of the generated buildings (local x/z), MARGIN wider, or None. Mitred, so that
    the closing walls do not follow rounded corners in centimetre steps."""
    from overrides import carved_area
    area = carved_area(models)
    if area is None or area.is_empty:
        return None
    return area.buffer(MARGIN, join_style=2)


def _polygons(g):
    return [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and not p.is_empty]


def _lines(g):
    out = []
    for p in getattr(g, "geoms", [g]):
        if p.geom_type == "LineString" and not p.is_empty:
            out.append(p)
        elif p.geom_type == "MultiLineString":
            out.extend(_lines(p))
    return out


def _components(tris: np.ndarray, n: int) -> np.ndarray:
    """Connected component of each vertex (vertices joined by triangles): a wall quad has four vertices of its own,
    a roof piece shares its vertices (build_buildings.build_one)."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    a = np.concatenate([tris[:, 0], tris[:, 1]])
    b = np.concatenate([tris[:, 1], tris[:, 2]])
    graph = coo_matrix((np.ones(len(a), np.int8), (a, b)), shape=(n, n))
    return connected_components(graph, directed=False)[1]


def _cross2(u: np.ndarray, v: np.ndarray):
    return u[..., 0] * v[..., 1] - u[..., 1] * v[..., 0]


def _barycentric(pts: np.ndarray, tri: np.ndarray) -> np.ndarray:
    """Weights of the points (m, 2) in the triangle (3, 2), in plan."""
    a, b, c = tri
    m = np.array([[b[0] - a[0], c[0] - a[0]], [b[1] - a[1], c[1] - a[1]]])
    if abs(np.linalg.det(m)) < 1e-12:
        return np.tile([1.0, 0.0, 0.0], (len(pts), 1))
    uv = np.linalg.solve(m, (pts - a).T).T
    return np.column_stack([1 - uv[:, 0] - uv[:, 1], uv[:, 0], uv[:, 1]])


class _Mesh:
    """The chunk's vertex attributes, the vertices added to them and the triangles kept and added."""

    def __init__(self, attrs: dict[str, np.ndarray]):
        self.attrs = attrs
        self.n0 = len(attrs["POSITION"])
        self.added = {k: [] for k in attrs}
        self.n = self.n0
        self.tris: list[np.ndarray] = []

    def mix(self, ids, weights) -> dict[str, np.ndarray]:
        """Vertices interpolated from the chunk's vertices: ids (m, k), weights (m, k). Integer attributes (the
        colour, whose alpha is the wall code) come from the vertex that weighs most."""
        ids, w = np.asarray(ids), np.asarray(weights, float)
        top = ids[np.arange(len(ids)), np.argmax(w, axis=1)]
        out = {}
        for k, a in self.attrs.items():
            if a.dtype.kind == "f":
                v = np.einsum("mk,mkc->mc", w, a[ids].astype(float))
                if k == "NORMAL":
                    v /= np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)
                out[k] = v.astype(a.dtype)
            else:
                out[k] = a[top].copy()
        return out

    def add(self, verts: dict[str, np.ndarray], tris) -> None:
        m = len(verts["POSITION"])
        for k in self.attrs:
            self.added[k].append(verts[k] if k in verts else np.zeros((m, self.attrs[k].shape[1]), self.attrs[k].dtype))
        self.tris.append(np.asarray(tris, np.int64).reshape(-1, 3) + self.n)
        self.n += m

    def arrays(self, kept: np.ndarray):
        """(attributes, indices) with the vertices no triangle uses left out."""
        attrs = {k: np.concatenate([a] + self.added[k]) for k, a in self.attrs.items()}
        tris = np.concatenate([kept] + self.tris) if self.tris else kept
        used, idx = np.unique(tris.ravel(), return_inverse=True)
        return {k: a[used] for k, a in attrs.items()}, idx.astype(np.uint32)


def _wound(pos: np.ndarray, normal) -> list[list[int]]:
    """The two triangles of a quad [a bottom, b bottom, b top, a top], turned to face `normal`."""
    face = np.cross(pos[1] - pos[0], pos[2] - pos[0])
    if float(np.dot(face, normal)) >= 0:
        return [[0, 1, 2], [0, 2, 3]]
    return [[0, 2, 1], [0, 3, 2]]


def cut_chunk(path: Path, cx: int, cy: int, area, ground=None) -> int | None:
    """Cut one building chunk (buildings/<cx>_<cy>.glb) by `area` (local x/z) and write it again.
    Returns its new triangle count, or None when nothing reaches into the area (the file is not touched).
    ground(x, z): the ground height, for the foot of the closing walls (None: the house's own ground)."""
    core = area.buffer(-INSIDE, join_style=2)
    data, gltf, off = read_glb(path)
    names = list(gltf["meshes"][0]["primitives"][0]["attributes"])
    attrs = {k: accessor(gltf, data, off, k)[0].copy() for k in names}
    tris = accessor(gltf, data, off, "indices")[0].reshape(-1, 3).astype(np.int64)
    pos, nrm = attrs["POSITION"], attrs["NORMAL"]
    plan = np.column_stack([pos[:, 0] + cx * CHUNK, pos[:, 2] - cy * CHUNK]).astype(float)
    lo, hi = plan[tris].min(axis=1), plan[tris].max(axis=1)
    x0, z0, x1, z1 = area.bounds
    near = (hi[:, 0] >= x0) & (lo[:, 0] <= x1) & (hi[:, 1] >= z0) & (lo[:, 1] <= z1)
    if not near.any():
        return None
    label = _components(tris, len(pos))[tris[:, 0]]
    is_wall = np.abs(nrm[tris[:, 0], 1]) <= 0.5
    mesh = _Mesh(attrs)
    drop = np.zeros(len(tris), bool)

    def wall_ends(T):
        """(low bottom, low top, high bottom, high top) vertices of a wall quad along its direction, the
        direction, or None when the triangles are not one quad."""
        V = np.unique(tris[T].ravel())
        n = nrm[V[0]]
        d = np.array([-n[2], n[0]], float)
        if len(V) != 4 or np.hypot(*d) < 0.5:
            return None
        d /= np.hypot(*d)
        V = V[np.argsort(plan[V] @ d, kind="stable")]
        lo2, hi2 = V[:2][np.argsort(pos[V[:2], 1])], V[2:][np.argsort(pos[V[2:], 1])]
        if np.hypot(*(plan[lo2[0]] - plan[lo2[1]])) > 1e-3 or np.hypot(*(plan[hi2[0]] - plan[hi2[1]])) > 1e-3:
            return None
        return lo2[0], lo2[1], hi2[0], hi2[1], d

    # walls: each quad shortened to what is left outside the area
    for c in np.unique(label[near & is_wall]):
        T = np.flatnonzero(label == c)
        ends = wall_ends(T)
        if ends is None:   # not a quad: kept, or dropped when it stands in the area
            if all(core.contains(Point(p)) for p in plan[np.unique(tris[T].ravel())]):
                drop[T] = True
            continue
        lb, lt, hb, ht, d = ends
        seg = LineString([plan[lb], plan[hb]])
        if seg.length < 1e-3 or seg.intersection(core).length < 1e-3:
            continue
        drop[T] = True
        s_lo, s_hi = plan[lb] @ d, plan[hb] @ d
        for piece in _lines(seg.difference(area)):
            if piece.length < 0.05:
                continue
            sa, sb = sorted(np.asarray(piece.coords) @ d)
            fa, fb = (sa - s_lo) / (s_hi - s_lo), (sb - s_lo) / (s_hi - s_lo)
            verts = mesh.mix([[lb, hb], [lb, hb], [lt, ht], [lt, ht]],
                             [[1 - fa, fa], [1 - fb, fb], [1 - fb, fb], [1 - fa, fa]])
            mesh.add(verts, _wound(verts["POSITION"].astype(float), nrm[lb]))

    # every wall quad near the area, for the colour of the walls that close a cut house
    walls = []
    for c in np.unique(label[is_wall & (hi[:, 0] >= x0 - 60) & (lo[:, 0] <= x1 + 60)
                             & (hi[:, 1] >= z0 - 60) & (lo[:, 1] <= z1 + 60)]):
        T = np.flatnonzero(label == c)
        ends = wall_ends(T)
        if ends is not None:
            lb, _, hb, _, d = ends
            walls.append((plan[lb], plan[hb], np.array([d[1], -d[0]]), lb))

    def wall_colour(old) -> tuple[int, ...]:
        """The rgb of the house's own longest wall along the roof's outline (its outward side out of the roof)."""
        best, rgb = 0.0, CLOSE_RGB
        edge = old.boundary
        for a, b, n, v in walls:
            m = (a + b) / 2
            L = float(np.hypot(*(b - a)))
            if L <= best or edge.distance(Point(m)) > 0.1:
                continue
            if old.contains(Point(m + 0.2 * n)) or not old.contains(Point(m - 0.2 * n)):
                continue
            best, rgb = L, tuple(int(x) for x in attrs["COLOR_0"][v, :3])
        return rgb

    # roofs: clipped in plan, and closed by a plain wall where they were cut
    for c in np.unique(label[near & ~is_wall]):
        T = np.flatnonzero(label == c)
        polys = [Polygon(plan[t]) for t in tris[T]]
        if not any(p.is_valid and p.area > 0 and p.intersection(core).area > 1e-4 for p in polys):
            continue
        old = unary_union([p for p in polys if p.is_valid and p.area > 0])
        for t, p in zip(T, polys):
            if not p.is_valid or p.area <= 0 or not p.intersects(area):
                continue
            rest = p.difference(area)
            if p.area - rest.area < 1e-6:
                continue
            drop[t] = True
            corner = plan[tris[t]]
            sign = np.sign(_cross2(corner[1] - corner[0], corner[2] - corner[0]))
            for g in _polygons(rest):
                if g.area < 1e-4:
                    continue
                rings = [np.asarray(g.exterior.coords)[:-1]] + [np.asarray(r.coords)[:-1] for r in g.interiors]
                pts = np.concatenate(rings)
                ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
                sub = earcut.triangulate_float64(pts, ends).reshape(-1, 3).astype(np.int64)
                if not len(sub):
                    continue
                flip = np.sign(_cross2(pts[sub[:, 1]] - pts[sub[:, 0]], pts[sub[:, 2]] - pts[sub[:, 0]])) != sign
                sub[flip] = sub[flip][:, ::-1]
                verts = mesh.mix(np.tile(tris[t], (len(pts), 1)), _barycentric(pts, corner))
                mesh.add(verts, sub)
        kept = old.difference(area)
        if kept.is_empty:
            continue
        eave = float(attrs["TEXCOORD_1"][tris[T[0], 0], 1])
        floor = float(pos[tris[T].ravel(), 1].min()) - eave       # the house's ground: its lowest roof edge is the eave

        def roof_y(q: np.ndarray) -> float:
            k = int(np.argmin([p.distance(Point(q)) for p in polys]))
            return float(_barycentric(q[None], plan[tris[T[k]]])[0] @ pos[tris[T[k]], 1])

        rgb = wall_colour(old)
        cuts = []
        for g in _polygons(kept):
            for ring in [g.exterior] + list(g.interiors):
                xy = np.asarray(ring.coords)
                for a, b in zip(xy[:-1], xy[1:]):
                    if np.hypot(*(b - a)) > 1e-4 and old.boundary.distance(Point((a + b) / 2)) > 1e-3:
                        cuts.append(LineString([a, b]))
        for run in _lines(linemerge(cuts)) if cuts else []:
            # straight stretches, then the points where the roof under them bends
            xy = [np.asarray(run.coords[0])]
            for q, r in zip(run.coords[1:-1], run.coords[2:]):
                u, w = np.asarray(q) - xy[-1], np.asarray(r) - np.asarray(q)
                if abs(u[0] * w[1] - u[1] * w[0]) > 1e-3 * np.hypot(*u) * np.hypot(*w):
                    xy.append(np.asarray(q))
            xy.append(np.asarray(run.coords[-1]))
            for a, b in zip(xy[:-1], xy[1:]):
                L = float(np.hypot(*(b - a)))
                if L < 0.05:
                    continue
                seg = LineString([a, b])
                cross = [0.0, 1.0] + [float(np.dot(q - a, b - a) / L ** 2) for p in polys
                                      for q in shapely.get_coordinates(seg.intersection(p.boundary))]
                ts = sorted({round(min(max(t, 0.0), 1.0), 6) for t in cross})
                ys = [roof_y(a + t * (b - a)) for t in ts]
                keep = [0]
                for i in range(1, len(ts) - 1):   # a point where the roof does not bend is not needed
                    t0, t1 = ts[keep[-1]], ts[i + 1]
                    y_line = ys[keep[-1]] + (ys[i + 1] - ys[keep[-1]]) * (ts[i] - t0) / (t1 - t0)
                    if abs(y_line - ys[i]) > 0.01:
                        keep.append(i)
                keep.append(len(ts) - 1)
                n = np.array([b[1] - a[1], -(b[0] - a[0])]) / L
                if not area.contains(Point((a + b) / 2 + 0.02 * n)):
                    n = -n
                normal = np.array([n[0], 0.0, n[1]])
                for i, j in zip(keep[:-1], keep[1:]):
                    p, q = a + ts[i] * (b - a), a + ts[j] * (b - a)
                    foot = []
                    for e in (p, q):
                        h = ground(float(e[0]), float(e[1])) if ground else None
                        foot.append(min(floor, h) - 1.0 if h is not None else floor - 1.0)
                    P = np.array([[p[0] - cx * CHUNK, foot[0], p[1] + cy * CHUNK],
                                  [q[0] - cx * CHUNK, foot[1], q[1] + cy * CHUNK],
                                  [q[0] - cx * CHUNK, ys[j], q[1] + cy * CHUNK],
                                  [p[0] - cx * CHUNK, ys[i], p[1] + cy * CHUNK]])
                    sa, sb = ts[i] * L, ts[j] * L
                    verts = {
                        "POSITION": P.astype(np.float32),
                        "NORMAL": np.tile(normal, (4, 1)).astype(np.float32),
                        "COLOR_0": np.tile(list(rgb) + [PLAIN], (4, 1)).astype(np.uint8),
                        "TEXCOORD_0": np.array([[sa, P[0, 1] - floor], [sb, P[1, 1] - floor],
                                                [sb, P[2, 1] - floor], [sa, P[3, 1] - floor]], np.float32),
                        "TEXCOORD_1": np.tile([L, eave], (4, 1)).astype(np.float32),
                    }
                    mesh.add(verts, _wound(P, normal))
    if not drop.any() and not mesh.tris:
        return None
    out, idx = mesh.arrays(tris[~drop])
    write_glb(path, out, idx, normalized=("COLOR_0",))
    return len(idx) // 3


def cut_outlines(items: list[dict], area) -> list[dict] | None:
    """The collision outlines of a chunk ({"p": [x, z, ...] in decimetres, "t": top}) minus the area, or None
    when none reaches into it. Pieces under 2 m2 go, as in build_collision.py."""
    core = area.buffer(-0.15, join_style=2)   # decimetres: the edge left behind can sit a few centimetres inside
    out, changed = [], False
    for it in items:
        p = it["p"]
        poly = Polygon([(p[i] / 10, p[i + 1] / 10) for i in range(0, len(p), 2)]).buffer(0)
        if poly.is_empty or poly.intersection(core).area < 0.05:
            out.append(it)
            continue
        changed = True
        for g in _polygons(poly.difference(area).simplify(0.02)):
            if g.area < 2:
                continue
            pts = [v for x, z in g.exterior.coords for v in (round(x * 10), round(z * 10))]
            out.append({**it, "p": pts})
    return out if changed else None


def main(root: Path = OUT, models: list[dict] | None = None, ground=None) -> tuple[int, int]:
    """Cut every published chunk and collision outline by the carving models; returns (chunks, outline files)
    changed. Nothing published (a models-only checkout): nothing to do."""
    area = cut_area(models)
    if area is None:
        return 0, 0
    chunks = 0
    index_path = root / "buildings.json"
    index = json.loads(index_path.read_text()) if index_path.exists() else None
    for path in sorted((root / "buildings").glob("*.glb")) if (root / "buildings").exists() else []:
        cx, cy = (int(v) for v in path.stem.split("_"))
        n = cut_chunk(path, cx, cy, area, ground)
        if n is None:
            continue
        chunks += 1
        for c in index["chunks"] if index else []:
            if (c["x"], c["y"]) == (cx, cy):
                c["tris"] = n
    if chunks and index:
        write_json(index_path, index)
    outlines = 0
    for path in sorted((root / "collide").glob("*.json")) if (root / "collide").exists() else []:
        cut = cut_outlines(json.loads(path.read_text()), area)
        if cut is not None:
            path.write_text(json.dumps(cut, separators=(",", ":")))
            outlines += 1
    print(f"carved at publish: {chunks} building chunks, {outlines} collision files")
    return chunks, outlines


if __name__ == "__main__":
    main()
