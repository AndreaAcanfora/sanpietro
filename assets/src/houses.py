"""Street houses rebuilt from the owner's photo survey: one model per house, from a description in
assets/src/houses/<area>.json (see assets/src/houses/README.md for the fields and the method).

Each house gets:
- its footprint (local metres, traced on the 2022 10 cm orthophoto and the DBGT outlines), walls from 2 m below the
  street (the slope) up to the eave measured on the 2008 LiDAR, a flat roof with its parapet or a tiled gable roof;
- on every surveyed front, the photo rectified to a front view (four corners of a known rectangle, a homography) as
  the texture, with real depth: the openings are cut into the wall and the photo continues on their back, 20-30 cm
  in; balconies are slabs on corbels with iron railings, string courses and cornices stand out of the wall;
- the walls nobody photographed in their plaster colour, flagged "low confidence" in the inventory;
- walker collisions (its outline, up to the eave), carve strips in front of the photographed fronts, so the
  generated block around it keeps the rest at the next world build, and hide boxes over its footprint, so the
  generated building still in the published world does not cover the modelled facade meanwhile.

Run: .venv/bin/python assets/src/houses.py [area ...]  ->  assets/models/<slug>/model.{glb,json}
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageFilter, ImageOps
from shapely.geometry import LineString, Polygon, box as sbox
from shapely.ops import split as ssplit
from trimesh.visual.material import PBRMaterial

ROOT = Path(__file__).resolve().parent.parent.parent
SPECS = Path(__file__).resolve().parent / "houses"
MODELS = ROOT / "assets" / "models"
PHOTOS = ROOT / "reference" / "to-generate-3d-models"
sys.path.insert(0, str(ROOT / "pipeline"))

TEX_PX_PER_M = 110      # facade texture resolution (a 12 m front -> 1320 px)
MAX_TEX = 2048


def hexrgb(h: str) -> tuple[int, int, int]:
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def mat(name, rgb, rough=0.85, metal=0.0, tex=None, double=False):
    kw = dict(name=name, baseColorFactor=[*rgb, 255], metallicFactor=metal, roughnessFactor=rough, doubleSided=double)
    if tex is not None:
        kw["baseColorTexture"] = tex
        kw["baseColorFactor"] = [255, 255, 255, 255]
    return PBRMaterial(**kw)


# ----------------------------------------------------------------------------------------------- photo textures

def load_photo(rel: str) -> Image.Image:
    return ImageOps.exif_transpose(Image.open(PHOTOS / rel)).convert("RGB")


def homography(src, dst) -> np.ndarray:
    """3x3 H with H @ (x, y, 1) ~ dst for the four point pairs src -> dst"""
    A, b = [], []
    for (x, y), (u, v) in zip(src, dst):
        A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
        b += [u, v]
    return np.append(np.linalg.solve(np.array(A, float), np.array(b, float)), 1.0).reshape(3, 3)


def rectify(photo: Image.Image, quad, w_m: float, h_m: float, px_per_m=TEX_PX_PER_M, fill=(0, 0, 0),
            perspective=False) -> Image.Image:
    """The quadrilateral TL TR BR BL (photo pixels) of a w_m x h_m rectangle on a wall, as a front view; where the
    rectangle runs out of the photo, `fill` (the plaster colour). perspective: the true projective mapping of the
    plane (a wall seen at an angle: lines stay straight and the far half is not squeezed), else the older bilinear
    one, kept for the fronts traced with it."""
    w = int(min(MAX_TEX, round(w_m * px_per_m)))
    h = int(min(MAX_TEX, round(h_m * px_per_m)))
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = quad
    if perspective:
        H = homography([(0, 0), (w, 0), (w, h), (0, h)], quad)
        return photo.transform((w, h), Image.PERSPECTIVE, tuple((H / H[2, 2]).ravel()[:8]), Image.BICUBIC, fillcolor=fill)
    # PIL QUAD: upper-left, lower-left, lower-right, upper-right
    return photo.transform((w, h), Image.QUAD, (x0, y0, x3, y3, x2, y2, x1, y1), Image.BICUBIC, fillcolor=fill)


def mask(img: Image.Image, boxes, s0, s1, y0, y1) -> Image.Image:
    """Cover number plates, people and temporary objects: each box [s0, y0, s1, y1] (metres on the front) is filled
    with a strong blur of what is around it, or [s0, y0, s1, y1, band] with the band of wall above it, repeated."""
    if not boxes:
        return img
    W, H = img.size
    out = img.copy()
    for box in boxes:
        a, b, c, d = box[:4]
        L = int((a - s0) / (s1 - s0) * W); R = int((c - s0) / (s1 - s0) * W)
        T = int((1 - (d - y0) / (y1 - y0)) * H); B = int((1 - (b - y0) / (y1 - y0)) * H)
        L, R, T, B = max(0, L), min(W, R), max(0, T), min(H, B)
        if R <= L or B <= T:
            continue
        if len(box) > 5 and box[4] == "clone":
            # [s0, y0, s1, y1, "clone", ds, dy]: reconstruct from a clean patch of the same wall ds/dy metres
            # away (mirrored horizontally, feathered edges, grain) -- for objects on a textured ground floor
            # where row interpolation would smear the door frame across the wall.
            ds = int(round(box[5] / (s1 - s0) * W)); dy = int(round(box[6] / (y1 - y0) * H))
            arr = np.array(out).astype(float)
            src = arr[T - dy:B - dy, L + ds:R + ds][:, ::-1]
            rng = np.random.default_rng((L * 73856093) ^ (T * 19349663) ^ (R * 83492791))
            src = np.clip(src + rng.normal(0, 4, (B - T, R - L, 1)), 0, 255)
            fy = np.minimum(np.arange(B - T), np.arange(B - T)[::-1]) / 12
            fx = np.minimum(np.arange(R - L), np.arange(R - L)[::-1]) / 12
            k = np.clip(np.minimum(fy[:, None], fx[None, :]), 0, 1)[:, :, None]
            arr[T:B, L:R] = arr[T:B, L:R] * (1 - k) + src * k
            out = Image.fromarray(arr.astype("uint8"))
            continue
        if len(box) > 4 and box[4] == "rows":
            # [s0, y0, s1, y1, "rows"]: reconstruct the wall behind a removed object (chair, plant, signboard,
            # balcony railing) by interpolating each row between the wall just left and just right of the box,
            # so horizontal string courses and the stucco gradient continue across, plus grain. A plain-colour
            # fill leaves a visible rectangle ("buchi nella texture"); never use it for objects on a wall.
            arr = np.array(out).astype(float)
            def edge(c0, c1):   # median wall colour beside the box, smoothed down the rows (cables vanish)
                strip = np.median(arr[T:B, max(c0, 0):max(c1, 1)], axis=1)
                ker = np.ones(15) / 15
                return np.stack([np.convolve(np.pad(strip[:, i], 7, mode="edge"), ker, mode="valid")
                                 for i in range(3)], axis=1)[:, None, :]
            left, right = edge(L - 33, L - 3), edge(R + 3, R + 33)
            k = np.linspace(0, 1, R - L)[None, :, None]
            rng = np.random.default_rng((L * 73856093) ^ (T * 19349663) ^ (R * 83492791))
            fill = np.clip(left * (1 - k) + right * k + rng.normal(0, 8, (B - T, R - L, 1)), 0, 255)
            fy = np.minimum(np.arange(B - T), np.arange(B - T)[::-1]) / 8
            fx = np.minimum(np.arange(R - L), np.arange(R - L)[::-1]) / 8
            kk = np.clip(np.minimum(fy[:, None], fx[None, :]), 0, 1)[:, :, None]
            arr[T:B, L:R] = arr[T:B, L:R] * (1 - kk) + fill * kk
            out = Image.fromarray(arr.astype("uint8"))
            continue
        if len(box) > 4 and isinstance(box[4], str) and box[4].startswith("#"):
            # [s0, y0, s1, y1, "#rrggbb"]: cover with a plain colour (sky or street caught in the rectangle)
            rng = np.random.default_rng((L * 73856093) ^ (T * 19349663) ^ (R * 83492791))
            grain = np.clip(np.array(hexrgb(box[4])) + rng.normal(0, 8, (B - T, R - L, 1)), 0, 255).astype("uint8")
            out.paste(Image.fromarray(grain), (L, T))
            continue
        if len(box) > 4 and box[4] == "left":
            # [s0, y0, s1, y1, "left"]: cover with the stretch of wall just left of the box (a pole, a sign in front
            # of a plain wall)
            src = out.crop((max(0, 2 * L - R), T, L, B))
            for x in range(L, R, max(1, src.width)):
                out.paste(src.crop((0, 0, min(src.width, R - x), B - T)), (x, T))
            continue
        if len(box) > 4:
            # [s0, y0, s1, y1, band]: fill with the band of the wall just above the box (metres), repeated down,
            # for a car or a bin in front of a plain wall or a door
            bh = max(1, int(box[4] / (y1 - y0) * H))
            strip = out.crop((L, max(0, T - bh), R, T))
            for y in range(T, B, strip.height):
                out.paste(strip.crop((0, 0, R - L, min(strip.height, B - y))), (L, y))
            continue
        pad = max(8, (R - L) // 3)
        region = out.crop((max(0, L - pad), max(0, T - pad), min(W, R + pad), min(H, B + pad)))
        region = region.filter(ImageFilter.GaussianBlur(max(R - L, B - T) / 2))
        out.paste(region.crop((L - max(0, L - pad), T - max(0, T - pad), R - max(0, L - pad), B - max(0, T - pad))), (L, T))
    return out


def front_texture(f: dict, walls: str) -> Image.Image:
    """The front view of a surveyed front: one photo rectified over the whole rectangle (photo, quad), or a front
    pieced together from several photos (parts: each its own photo, quad and s0 s1 y0 y1 inside the front's
    rectangle, later parts on top), over a plaster ground (walls, or fills: [s0, y0, s1, y1, colour] boxes) where
    no photo shows the wall. A front whose texture a script has made (image: a PIL image of the whole rectangle)
    is used as it is."""
    if "image" in f:
        return f["image"]
    if "clean_texture" in f:
        # a rectified front whose wall has been reconstructed where objects stood in front of it (balconies,
        # chairs, plants, signboards removed and the wall inpainted, composited back over the rectified photo
        # so doors and windows stay exactly where the photo puts them), stored base64 JPEG beside the spec
        # because the model is rebuilt from code at publish time and binary files cannot be pushed from here
        import base64
        import io
        data = base64.b64decode((SPECS / f["clean_texture"]).read_text())
        img = Image.open(io.BytesIO(data)).convert("RGB")
        w, h = f["s1"] - f["s0"], f["y1"] - f["y0"]
        k = min(TEX_PX_PER_M, MAX_TEX / max(w, h))
        return img.resize((int(round(w * k)), int(round(h * k))), Image.BICUBIC)
    if "parts" not in f:
        return rectify(load_photo(f["photo"]), f["quad"], f["s1"] - f["s0"], f["y1"] - f["y0"], fill=hexrgb(walls),
                       perspective=f.get("perspective", False))
    w, h = f["s1"] - f["s0"], f["y1"] - f["y0"]
    k = min(TEX_PX_PER_M, MAX_TEX / max(w, h))
    img = Image.new("RGB", (int(round(w * k)), int(round(h * k))), hexrgb(walls))
    X = lambda s: int(round((s - f["s0"]) * k))      # noqa: E731
    Y = lambda y: int(round((f["y1"] - y) * k))      # noqa: E731
    for s0, y0, s1, y1, colour in f.get("fills", []):
        img.paste(Image.new("RGB", (X(s1) - X(s0), Y(y0) - Y(y1)), hexrgb(colour)), (X(s0), Y(y1)))
    for p in f["parts"]:
        # where a part runs out of its photo it is transparent: the parts below (or the plaster) show through
        part = rectify(load_photo(p["photo"]).convert("RGBA"), p["quad"], p["s1"] - p["s0"], p["y1"] - p["y0"], px_per_m=k,
                       fill=(0, 0, 0, 0), perspective=p.get("perspective", False))
        part = part.resize((X(p["s1"]) - X(p["s0"]), Y(p["y0"]) - Y(p["y1"])), Image.BICUBIC)
        img.paste(part.convert("RGB"), (X(p["s0"]), Y(p["y1"])), part.getchannel("A").point(lambda a: 255 if a > 250 else 0))
    return img


def as_jpeg(img: Image.Image, quality=84) -> Image.Image:
    import io
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "JPEG", quality=quality)
    buf.seek(0)
    out = Image.open(buf)
    out.load()
    return out


# ----------------------------------------------------------------------------------------------- geometry

class Builder:
    """Meshes grouped by material, in the model frame (x east, y up, z south, origin at the house's anchor).

    Furniture a player may move or delete in the game's object editor is built
    inside `with B.editable(key, asset, x, y, z):`: those meshes are saved as
    one named node (`edit__<asset>__<key>`) standing at that origin instead of
    being merged into the model's material meshes, and the client registers
    the node with the editor (shared moved/removed state, collider follows).
    Everything else (the building, paving, planted trees) stays merged.
    """

    def __init__(self):
        self.mats: dict[str, PBRMaterial] = {}
        self.parts: dict[str, list[trimesh.Trimesh]] = {}
        # key -> {asset, origin (x, y, z, yaw), parts by material}
        self.editables: dict[str, dict] = {}
        self._tag: str | None = None

    def material(self, name, m):
        self.mats.setdefault(name, m)
        return name

    def add(self, name, mesh):
        if self._tag is not None:
            self.editables[self._tag]["parts"].setdefault(name, []).append(mesh)
        else:
            self.parts.setdefault(name, []).append(mesh)

    def editable(self, key, asset, x, y, z, yaw=0.0):
        """Context manager: meshes added inside belong to one editable object
        whose origin (the point the editor carries it by) is (x, y, z)."""
        import contextlib

        assert key not in self.editables, f"duplicate editable {key}"
        self.editables[key] = {"asset": asset, "origin": [x, y, z, yaw], "parts": {}}

        @contextlib.contextmanager
        def tag():
            prev, self._tag = self._tag, key
            try:
                yield
            finally:
                self._tag = prev

        return tag()

    def transform_all(self, matrix, skip_mats=()):
        """Apply a 4x4 matrix to every mesh (merged and editable) and to the
        editable origins, for a generator that authors in one frame and maps
        onto another at the end (bar_sud's facade mapping)."""
        for name, meshes in self.parts.items():
            if name in skip_mats:
                continue
            for m in meshes:
                m.apply_transform(matrix)
        # the yaw a Y-rotation in the matrix adds to an editable's origin
        yaw_add = math.atan2(matrix[0][2], matrix[0][0])
        for e in self.editables.values():
            for meshes in e["parts"].values():
                for m in meshes:
                    m.apply_transform(matrix)
            o = matrix @ np.array([e["origin"][0], e["origin"][1], e["origin"][2], 1.0])
            e["origin"] = [o[0], o[1], o[2], e["origin"][3] + yaw_add]

    def quad(self, name, p0, p1, p2, p3, uv=None):
        """p0..p3 counter-clockwise seen from the side the face looks at"""
        me = trimesh.Trimesh(np.array([p0, p1, p2, p3], float), np.array([(0, 1, 2), (0, 2, 3)]), process=False)
        if uv is not None:
            me.visual = trimesh.visual.TextureVisuals(uv=np.array(uv, float))
        self.add(name, me)

    def box(self, name, center, size, u, n):
        """box: center (x, y, z), size (along u, up, along n), u and n unit vectors in the ground plane"""
        u = np.array([u[0], 0, u[1]]); n = np.array([n[0], 0, n[1]]); up = np.array([0, 1.0, 0])
        c = np.array(center, float)
        hx, hy, hz = np.array(size) / 2
        V = [c + sx * hx * u + sy * hy * up + sz * hz * n for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
        me = trimesh.convex.convex_hull(np.array(V))
        self.add(name, me)

    def _merged(self, scene, parts, parent=None):
        """One geometry per material (textured/plain apart), under `parent`."""
        tris = 0
        for name, meshes in parts.items():
            textured = [m for m in meshes if isinstance(m.visual, trimesh.visual.TextureVisuals) and m.visual.uv is not None]
            plain = [m for m in meshes if m not in textured]
            for group, label in ((textured, "t"), (plain, "p")):
                if not group:
                    continue
                me = trimesh.util.concatenate(group)
                if label == "p":
                    me.visual = trimesh.visual.TextureVisuals(uv=np.zeros((len(me.vertices), 2)))
                me.visual.material = self.mats[name]
                tris += len(me.faces)
                tag = f"{parent.rsplit('__', 1)[-1]}__{name}_{label}" if parent else f"{name}_{label}"
                scene.add_geometry(me, geom_name=tag, node_name=tag, parent_node_name=parent)
        return tris

    def save(self, path: Path) -> int:
        scene = trimesh.Scene()
        tris = self._merged(scene, self.parts)
        for key, e in self.editables.items():
            x, y, z, yaw = e["origin"]
            node = f"edit__{e['asset']}__{key}"
            # the node's own transform stands at the origin; its meshes are
            # authored in the model frame, so shift them into the node's
            # frame (inverse of translation * rotY(yaw))
            inv = np.linalg.inv(
                trimesh.transformations.translation_matrix((x, y, z))
                @ trimesh.transformations.rotation_matrix(yaw, [0, 1, 0]))
            local = {}
            for name, meshes in e["parts"].items():
                local[name] = []
                for m in meshes:
                    mm = m.copy()
                    uv = mm.visual.uv.copy() if isinstance(mm.visual, trimesh.visual.TextureVisuals) \
                        and mm.visual.uv is not None else None
                    mm.apply_transform(inv)
                    if uv is not None:
                        mm.visual = trimesh.visual.TextureVisuals(uv=uv)
                    local[name].append(mm)
            # an empty parent node carrying the transform, geometry under it
            scene.graph.update(frame_from=scene.graph.base_frame, frame_to=node,
                               matrix=trimesh.transformations.translation_matrix((x, y, z))
                               @ trimesh.transformations.rotation_matrix(yaw, [0, 1, 0]))
            tris += self._merged(scene, local, parent=node)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(scene.export(file_type="glb"))
        return tris


def outward(poly: Polygon, a, b):
    """unit vector along the edge a->b and the outward normal of that edge"""
    a, b = np.array(a, float), np.array(b, float)
    u = (b - a) / np.linalg.norm(b - a)
    n = np.array([u[1], -u[0]])
    mid = (a + b) / 2
    if poly.contains(Polygon([tuple(mid + n * 0.05 + u * 0.01), tuple(mid + n * 0.05 - u * 0.01), tuple(mid + n * 0.06)]).centroid):
        n = -n
    return u, n


def wall_strip(B: Builder, name, a, b, y0, y1, n):
    """a plain wall quad between ground-plane points a and b (model frame x, z), facing n"""
    p0 = (a[0], y0, a[1]); p1 = (b[0], y0, b[1]); p2 = (b[0], y1, b[1]); p3 = (a[0], y1, a[1])
    me = trimesh.Trimesh(np.array([p0, p1, p2, p3], float), np.array([(0, 1, 2), (0, 2, 3)]), process=False)
    if np.dot(me.face_normals[0], [n[0], 0, n[1]]) < 0:
        me.invert()
    B.add(name, me)


def front_frame(poly, a, b):
    """The front's corners and axes with s running from the left to the right of someone in the street
    looking at the front (as in the photo): the spec's edge a->b, swapped when it runs the other way
    (facing south at a north front, the right hand points west)."""
    u, n = outward(poly, a, b)
    if u[0] * n[1] - u[1] * n[0] < 0:
        a, b = b, a
        u, n = outward(poly, a, b)
    return a, b, u, n


def build_front(B: Builder, h: dict, f: dict, a, b, u, n, top_at, tex_name, plaster):
    """The surveyed front between footprint corners a and b: textured rectangle with openings cut in, the photo
    continuing on their backs, balconies, bands. Walls outside the photo's rectangle are plaster."""
    L = float(np.linalg.norm(np.array(b) - np.array(a)))
    s0, s1, y0, y1 = f["s0"], f["s1"], f["y0"], f["y1"]
    P = lambda s, y, d=0.0: (a[0] + u[0] * s + n[0] * d, y, a[1] + u[1] * s + n[1] * d)  # noqa: E731
    UV = lambda s, y: ((s - s0) / (s1 - s0), (y - y0) / (y1 - y0))                     # noqa: E731
    base = -2.0
    # plaster outside the photographed rectangle: below it (into the ground), left, right, above up to the roof
    if s0 > 0.01:
        wall_strip(B, plaster, a, P(s0, 0)[::2], base, max(top_at(0), top_at(s0)), n)
    if s1 < L - 0.01:
        wall_strip(B, plaster, P(s1, 0)[::2], b, base, max(top_at(s1), top_at(L)), n)
    wall_strip(B, plaster, P(s0, 0)[::2], P(s1, 0)[::2], base, y0, n)
    top = max(top_at(s0), top_at(s1))
    if top > y1 + 0.01:
        wall_strip(B, plaster, P(s0, 0)[::2], P(s1, 0)[::2], y1, top, n)
    # the textured rectangle with its openings as holes, triangulated in (s, y)
    holes = []
    for o in f.get("openings", []):
        hs0, hs1 = o["s"] - o["w"] / 2, o["s"] + o["w"] / 2
        hy0, hy1 = o["y"], o["y"] + o["h"]
        hs0, hs1, hy0, hy1 = max(hs0, s0 + 0.02), min(hs1, s1 - 0.02), max(hy0, y0 + 0.0), min(hy1, y1 - 0.02)
        if hs1 - hs0 > 0.1 and hy1 - hy0 > 0.1:
            holes.append((hs0, hy0, hs1, hy1, o.get("depth", 0.22)))
    outer = Polygon([(s0, y0), (s1, y0), (s1, y1), (s0, y1)])
    for hs0, hy0, hs1, hy1, _ in holes:
        outer = outer.difference(sbox(hs0, hy0 + (0.0001 if hy0 <= y0 else 0), hs1, hy1))
    for g in getattr(outer, "geoms", [outer]):
        if g.area < 1e-4:
            continue
        v2, faces = trimesh.creation.triangulate_polygon(g)
        V = np.array([P(s, y) for s, y in v2])
        me = trimesh.Trimesh(V, faces, process=False)
        if np.dot(me.face_normals[0], [n[0], 0, n[1]]) < 0:
            me.invert()
        me.visual = trimesh.visual.TextureVisuals(uv=np.array([UV(s, y) for s, y in v2]))
        B.add(tex_name, me)
    # openings: reveals in plaster, the back (door, glass, shutters as photographed) set in
    for hs0, hy0, hs1, hy1, d in holes:
        back = [P(hs0, hy0, -d), P(hs1, hy0, -d), P(hs1, hy1, -d), P(hs0, hy1, -d)]
        me = trimesh.Trimesh(np.array(back), np.array([(0, 1, 2), (0, 2, 3)]), process=False)
        if np.dot(me.face_normals[0], [n[0], 0, n[1]]) < 0:
            me.invert()
        me.visual = trimesh.visual.TextureVisuals(uv=np.array([UV(hs0, hy0), UV(hs1, hy0), UV(hs1, hy1), UV(hs0, hy1)]))
        B.add(tex_name, me)
        for (sa, ya), (sb, yb) in (((hs0, hy0), (hs0, hy1)), ((hs1, hy1), (hs1, hy0)), ((hs0, hy1), (hs1, hy1)), ((hs1, hy0), (hs0, hy0))):
            q = [P(sa, ya, 0), P(sb, yb, 0), P(sb, yb, -d), P(sa, ya, -d)]
            me = trimesh.Trimesh(np.array(q), np.array([(0, 1, 2), (0, 2, 3)]), process=False)
            # reveals face the opening's centre
            cs, cy = (hs0 + hs1) / 2, (hy0 + hy1) / 2
            c = np.array(P(cs, cy, -d / 2))
            if np.dot(me.face_normals[0], c - me.vertices.mean(0)) < 0:
                me.invert()
            B.add(plaster if hy0 > y0 + 0.01 or (sa != sb) else plaster, me)
    # bands: string courses, cornice, plinth (boxes standing out of the wall)
    for bnd in f.get("bands", []):
        bs0, bs1 = bnd.get("s0", 0.0), bnd.get("s1", L)
        name = B.material(f"band_{bnd['color']}", mat(f"band_{bnd['color'][1:]}", hexrgb(bnd["color"]), 0.8))
        d = bnd.get("d", 0.06)
        B.box(name, P((bs0 + bs1) / 2, bnd["y"] + bnd["h"] / 2, d / 2), (bs1 - bs0, bnd["h"], d), u, n)
    # balconies: slab, corbels, railing
    for bal in f.get("balconies", []):
        stone = B.material("balcony_" + bal.get("color", "#c8b89a"), mat("balcony", hexrgb(bal.get("color", "#c8b89a")), 0.85))
        iron = B.material("rail_" + bal.get("rail", "#e8e4dc"), mat("railing", hexrgb(bal.get("rail", "#e8e4dc")), 0.5, 0.3))
        bs0, bs1, by, dep = bal["s0"], bal["s1"], bal["y"], bal.get("depth", 0.6)
        th = bal.get("thick", 0.14)
        B.box(stone, P((bs0 + bs1) / 2, by - th / 2, dep / 2), (bs1 - bs0, th, dep), u, n)
        nc = bal.get("corbels", 0)
        for k in range(nc):
            cs = bs0 + 0.12 + k * ((bs1 - bs0 - 0.24) / max(nc - 1, 1))
            ch = bal.get("corbel_h", 0.38)
            B.box(stone, P(cs, by - th - ch / 2, dep * 0.4), (0.16, ch, dep * 0.8), u, n)
        rh = bal.get("rail_h", 1.0)
        bar = 0.022
        # top rail along the three sides, then the bars
        for (sa, da), (sb, db) in (((bs0, 0.02), (bs0, dep - 0.04)), ((bs0, dep - 0.04), (bs1, dep - 0.04)), ((bs1, dep - 0.04), (bs1, 0.02))):
            cs, cd = (sa + sb) / 2, (da + db) / 2
            ln = abs(sb - sa) + abs(db - da) + bar
            size = (ln, 0.035, 0.035) if sa != sb else (0.035, 0.035, ln)
            B.box(iron, P(cs, by + rh, cd), size, u, n)
            B.box(iron, P(cs, by + 0.06, cd), (size[0], 0.02, size[2]), u, n)
        step = bal.get("bar_step", 0.12)
        k = 0
        sides = [(bs0, d) for d in np.arange(0.06, dep - 0.04, step)] + [(s, dep - 0.04) for s in np.arange(bs0, bs1 + 1e-6, step)] + \
                [(bs1, d) for d in np.arange(0.06, dep - 0.04, step)]
        for s, d in sides:
            B.box(iron, P(s, by + rh / 2, d), (bar, rh, bar), u, n)
            k += 1


def hide_boxes(ring, max_boxes=16):
    """Axis-aligned boxes [x0, z0, x1, z1] (model frame) covering a footprint ring, sliced along its longer
    side: the client drops generated-building triangles whose centre lies in a box, so these hide the
    generated copy of the house (still in the published world until the next world release carves it away)
    without hiding the neighbours a single bounding box would catch."""
    poly = Polygon(ring).buffer(0)
    minx, minz, maxx, maxz = poly.bounds
    along_x = maxx - minx >= maxz - minz
    lo, hi = (minx, maxx) if along_x else (minz, maxz)
    n = min(max_boxes, max(1, math.ceil(hi - lo)))
    boxes = []
    for i in range(n):
        a, b = lo + (hi - lo) * i / n, lo + (hi - lo) * (i + 1) / n
        strip = sbox(a, minz - 1, b, maxz + 1) if along_x else sbox(minx - 1, a, maxx + 1, b)
        inter = poly.intersection(strip)
        if inter.is_empty:
            continue
        x0, z0, x1, z1 = inter.bounds
        boxes.append([math.floor((x0 - 0.05) * 100) / 100, math.floor((z0 - 0.05) * 100) / 100,
                      math.ceil((x1 + 0.05) * 100) / 100, math.ceil((z1 + 0.05) * 100) / 100])
    return boxes


def build_house(h: dict, out_dir: Path) -> dict:
    fp = [tuple(p) for p in h["footprint"]]
    poly = Polygon(fp).buffer(0)
    ox, oz = h.get("anchor") or (round(poly.centroid.x, 2), round(poly.centroid.y, 2))
    ring = [(x - ox, z - oz) for x, z in fp]
    rpoly = Polygon(ring)
    if not rpoly.exterior.is_ccw:
        ring = ring[::-1]
        rpoly = Polygon(ring)
    B = Builder()
    plaster_rgb = hexrgb(h["walls"])
    plaster = B.material("plaster", mat("plaster", plaster_rgb, 0.9))
    eave = h["eave"]
    roof = h.get("roof", {"type": "flat"})
    ridge = roof.get("ridge") if roof.get("type") == "gable" else None
    # roof height over the ground plane (model frame): flat, or a gable along the long side
    from build_buildings import roof_height_fn, ring_with_ridge
    fn, rdg = roof_height_fn(rpoly, eave, ridge)
    if ridge is not None and roof.get("axis"):
        # the ridge along a given direction (e.g. parallel to the street on a narrow, deep house), through the
        # middle of the footprint across that direction
        u = np.array(roof["axis"], float) / np.linalg.norm(roof["axis"])
        w = np.array([-u[1], u[0]])
        pts = np.array(rpoly.exterior.coords)
        dmin, dmax = (pts @ w).min(), (pts @ w).max()
        center = np.array(rpoly.centroid.coords[0])
        center = center + w * ((dmin + dmax) / 2 - center @ w)
        half = (dmax - dmin) / 2

        def fn(x, y, center=center, w=w, half=half):
            d = np.abs((np.asarray(x) - center[0]) * w[0] + (np.asarray(y) - center[1]) * w[1])
            return eave + (ridge - eave) * np.clip(1 - d / max(half, 0.5), 0, 1)
        rdg = (center, w, LineString([center - u * 1e4, center + u * 1e4]))
    top_xy = lambda x, z: float(fn(x, z))                                             # noqa: E731
    coords = list(rpoly.exterior.coords)
    if rdg is not None:
        coords = ring_with_ridge(coords, rdg)
    fronts = {tuple(f["edge"]): f for f in h.get("fronts", [])}
    # map original footprint vertex indices to the (possibly reversed) ring
    orig = [(x - ox, z - oz) for x, z in fp]
    idx = lambda p: min(range(len(orig)), key=lambda i: (orig[i][0] - p[0]) ** 2 + (orig[i][1] - p[1]) ** 2)  # noqa: E731
    textures = {}
    for i, (pa, pb) in enumerate(zip(coords[:-1], coords[1:])):
        if np.hypot(pb[0] - pa[0], pb[1] - pa[1]) < 0.05:
            continue
        u, n = outward(rpoly, pa, pb)
        key = None
        ia, ib = idx(pa), idx(pb)
        for k in ((ia, ib), (ib, ia)):
            if k in fronts and np.hypot(*(np.array(orig[k[0]]) - pa)) < 0.01 and np.hypot(*(np.array(orig[k[1]]) - pb)) < 0.01 or \
               k in fronts and np.hypot(*(np.array(orig[k[1]]) - pa)) < 0.01 and np.hypot(*(np.array(orig[k[0]]) - pb)) < 0.01:
                key = k
        if key is None:
            wall_strip(B, plaster, pa, pb, -2.0, max(top_xy(*pa), top_xy(*pb)), n)
            # gable end: the triangle up to the ridge is in the quad above only when the ridge point is a vertex
            continue
        f = fronts[key]
        a, b = (orig[key[0]], orig[key[1]])
        a, b, u, n = front_frame(rpoly, a, b)
        L = float(np.hypot(b[0] - a[0], b[1] - a[1]))
        tex_name = f"facade_{len(textures)}"
        img = front_texture(f, h["walls"])
        img = mask(img, f.get("mask"), f["s0"], f["s1"], f["y0"], f["y1"])
        if f.get("mirror"):
            # a symmetric front photographed by halves: the half seen, flipped about its left edge (the axis), gives
            # the other half (flagged as an assumption in the inventory)
            both = Image.new("RGB", (img.width * 2, img.height))
            both.paste(ImageOps.mirror(img), (0, 0))
            both.paste(img, (img.width, 0))
            img = both
            f = dict(f, s0=2 * f["s0"] - f["s1"])
        textures[tex_name] = img
        B.material(tex_name, mat(tex_name, (255, 255, 255), 0.85, tex=as_jpeg(img)))
        top_at = lambda s, a=a, u=u: top_xy(a[0] + u[0] * s, a[1] + u[1] * s)      # noqa: E731
        build_front(B, h, f, a, b, u, n, top_at, tex_name, plaster)
    # roof
    roof_rgb = hexrgb(roof.get("color", "#a85a3c" if ridge else "#b9b2a6"))
    rname = B.material("roof", mat("roof", roof_rgb, 0.9))
    pieces = [rpoly]
    if rdg is not None:
        try:
            pieces = list(ssplit(rpoly, rdg[2]).geoms)
        except Exception:  # noqa: BLE001
            pieces = [rpoly]
    for g in pieces:
        v2, faces = trimesh.creation.triangulate_polygon(g)
        V = np.array([(x, top_xy(x, z) + 0.01, z) for x, z in v2])
        me = trimesh.Trimesh(V, faces, process=False)
        if me.face_normals[:, 1].mean() < 0:
            me.invert()
        B.add(rname, me)
    if rdg is None and roof.get("parapet", 0.35) > 0:
        ph = roof.get("parapet", 0.35)
        cap = B.material("parapet", mat("parapet", plaster_rgb, 0.9))
        for pa, pb in zip(coords[:-1], coords[1:]):
            u, n = outward(rpoly, pa, pb)
            ln = float(np.hypot(pb[0] - pa[0], pb[1] - pa[1]))
            if ln < 0.2:
                continue
            c = ((pa[0] + pb[0]) / 2 - n[0] * 0.1, eave + ph / 2, (pa[1] + pb[1]) / 2 - n[1] * 0.1)
            B.box(cap, c, (ln, ph, 0.2), u, n)
    slug = h["slug"]
    tris = B.save(out_dir / slug / "model.glb")
    # carve: the outline, and a strip 1.8 m deep in front of each photographed front, where the open data's block
    # outline often runs a little into the street (the photos and the LiDAR place the front behind it)
    strips = []
    for f in h.get("fronts", []):
        a, b = orig[f["edge"][0]], orig[f["edge"][1]]
        _, n = outward(rpoly, a, b)
        strips.append([[round(p[0] + n[0] * d, 2), round(p[1] + n[1] * d, 2)] for p, d in ((a, 0), (b, 0), (b, 1.8), (a, 1.8))])
    meta = {
        "name": h["name"], "x": round(ox, 2), "z": round(oz, 2),
        "yaw": 0.0, "carve": strips or True, "hide": hide_boxes(ring),
        "collide": [{"poly": [[round(x, 2), round(z, 2)] for x, z in list(rpoly.exterior.coords)[:-1]], "top": round(eave, 2)}],
        "license": "CC BY-SA 4.0", "author": h.get("author", "Francesco"), "sources": h["sources"],
    }
    if h.get("y") is not None:
        meta["y"] = h["y"]
    (out_dir / slug / "model.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    for k, img in textures.items():   # a copy of each rectified front, for review (not loaded by the game)
        img.save(SPECS / "rectified" / f"{slug}_{k}.jpg", quality=80) if (SPECS / "rectified").exists() else None
    return {"slug": slug, "tris": tris}


def main(areas):
    files = [SPECS / f"{a}.json" for a in areas] if areas else sorted(SPECS.glob("*.json"))
    for p in files:
        spec = json.loads(p.read_text())
        for h in spec["houses"]:
            if h.get("skip"):
                continue
            r = build_house(h, MODELS)
            print(f"{p.stem}: {r['slug']} {r['tris']} triangles")


if __name__ == "__main__":
    main(sys.argv[1:])
