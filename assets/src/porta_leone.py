"""Carloforte town walls (mura di cinta) and Porta Leone, west curtain by the schools.

Where it is (open sources only): OpenStreetMap barrier=city_wall ways 322505317
(school -> Porta del Leone node 3292761096 -> Forte Santa Teresa), 322505319
(school -> south-west) and 322505318 (southern continuation); Scuola Primaria
way 1527614444 interrupts the curtain, as the photos show. Ground heights are
sampled from the published game terrain (Regione Sardegna LiDAR 2008) beside
each OSM vertex. The look comes from Danilo's eight photos (2026-12-14, visual
reference; some are web images, so no photo texture is committed): battered
rubble-stone outer face with slit openings and an oleander path, inner face
with arched recesses between buttresses, an external stair to the wall walk,
and by Porta Leone a terrace with iron railing over lower arched gated
openings. Textures are procedural stone/plaster drawn from that observation.

Three models (one per OSM way, so each loads near the player), generated at
publish time like the Istituto Nautico: assets/models/mura_porta_leone*/
model.{glb,json}. Frame per model: x along the wall towards the north-east,
y up, z towards the town (south-east); yaw 0.778 for all three.
Run: .venv/bin/python assets/src/porta_leone.py
"""
from __future__ import annotations

import io
import json
import math
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFilter
from trimesh.visual.material import PBRMaterial

ROOT = Path(__file__).resolve().parent.parent.parent
YAW = 0.7783                      # wall runs SW->NE; local +z faces the town
U = (math.cos(YAW), -math.sin(YAW))   # local +x in world (x east, z south)
V = (math.sin(YAW), math.cos(YAW))    # local +z in world

# OSM city_wall ways: (lat, lon, ground m beside the wall from the game terrain)
SEGMENTS = [
    ("mura_porta_leone", "Mura di cinta e Porta Leone (scuole elementari - Forte Santa Teresa)", [
        (39.147996, 8.306409, 24.3), (39.148095, 8.306603, 23.3),
        (39.1482512, 8.3068996, 21.6),          # Porta del Leone, OSM node 3292761096
        (39.148718, 8.307797, 21.4)]),
    ("mura_porta_leone_sudovest", "Mura di cinta (scuole elementari - sud-ovest)", [
        (39.147568, 8.305607, 24.6), (39.147425, 8.305450, 25.9),
        (39.147081, 8.305083, 28.3), (39.146971, 8.304962, 28.6),
        (39.146818, 8.304793, 29.3), (39.146501, 8.304440, 29.6),
        (39.146383, 8.304323, 30.0)]),
    ("mura_porta_leone_sud", "Mura di cinta (tratto sud)", [
        (39.146200, 8.304181, 29.5), (39.146180, 8.304174, 29.5),
        (39.145805, 8.304047, 15.0)]),
]
PORTA = (39.1482512, 8.3068996)
WALL_H = 7.6          # curtain above the ground beside it (photos: ~2.5 storeys)
THICK = 2.4


def utm(lat: float, lon: float) -> tuple[float, float]:
    """WGS84 -> local world metres (x east, z south), UTM 32N minus the origin."""
    a, f, k0 = 6378137.0, 1 / 298.257223563, 0.9996
    e2 = f * (2 - f)
    ep2 = e2 / (1 - e2)
    phi, lam = math.radians(lat), math.radians(lon - 9)
    n = a / math.sqrt(1 - e2 * math.sin(phi) ** 2)
    t, c, A = math.tan(phi) ** 2, ep2 * math.cos(phi) ** 2, math.cos(phi) * lam
    m = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
             - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * phi)
             + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * phi)
             - (35 * e2 ** 3 / 3072) * math.sin(6 * phi))
    x = k0 * n * (A + (1 - t + c) * A ** 3 / 6 + (5 - 18 * t + t * t + 72 * c - 58 * ep2) * A ** 5 / 120) + 500000
    y = k0 * (m + n * math.tan(phi) * (A * A / 2 + (5 - t + 9 * c + 4 * c * c) * A ** 4 / 24
                                       + (61 - 58 * t + t * t + 600 * c - 330 * ep2) * A ** 6 / 720))
    return x - 436750.0, -(y - 4332500.0)


# ---------------------------------------------------------------------------------- textures
def _jpeg(img: Image.Image) -> Image.Image:
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "JPEG", quality=86)
    buf.seek(0)
    out = Image.open(buf)
    out.load()
    return out


def tex_stone(n=512, seed=7, base=(176, 164, 148)) -> Image.Image:
    """Rubble stone in pale mortar, weathered patches (photos 1, 7, 8). 4 m square."""
    rng = np.random.default_rng(seed)
    img = Image.new("RGB", (n, n), (196, 188, 172))
    d = ImageDraw.Draw(img)
    y = 0
    while y < n:
        h = int(rng.integers(26, 48))
        x = -int(rng.integers(0, 40))
        while x < n:
            w = int(rng.integers(42, 96))
            tone = rng.uniform(0.72, 1.12)
            col = tuple(int(min(255, c * tone * rng.uniform(0.9, 1.05))) for c in base)
            d.rounded_rectangle([x + 3, y + 3, x + w - 3, y + h - 3], 9, fill=col)
            x += w
        y += h
    arr = np.asarray(img).astype(float)
    blotch = np.asarray(Image.fromarray(
        (rng.random((32, 32)) * 255).astype(np.uint8)).resize((n, n)).filter(ImageFilter.GaussianBlur(18)), float)
    arr *= (0.82 + 0.36 * blotch[..., None] / 255)
    return _jpeg(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)))


def tex_plaster(n=512, seed=13) -> Image.Image:
    """Pale ochre plaster of the inner face and buttresses (photos 2-6). 4 m square."""
    rng = np.random.default_rng(seed)
    base = np.array([216, 199, 168], float)
    blotch = np.asarray(Image.fromarray(
        (rng.random((24, 24)) * 255).astype(np.uint8)).resize((n, n)).filter(ImageFilter.GaussianBlur(22)), float)
    grain = rng.normal(0, 5, (n, n))
    img = base[None, None, :] * (0.86 + 0.28 * blotch[..., None] / 255) + grain[..., None]
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def tex_cobble(n=512, seed=19) -> Image.Image:
    """Cobbled ramp/street at the foot of the wall (photos 1, 2, 5). 4 m square."""
    return tex_stone(n, seed, base=(150, 142, 132))


def materials() -> dict:
    def m(name, rgb=None, rough=0.95, tex=None):
        kw = {"name": name, "roughnessFactor": rough, "metallicFactor": 0.0}
        if tex is not None:
            kw["baseColorTexture"] = tex
        else:
            kw["baseColorFactor"] = [c / 255 for c in rgb] + [1.0]
        return PBRMaterial(**kw)
    return {
        "stone": m("stone", tex=tex_stone()),
        "plaster": m("plaster", tex=tex_plaster()),
        "cobble": m("cobble", tex=tex_cobble()),
        "dark": m("dark", (38, 36, 34), 0.9),
        "iron": m("iron", (52, 54, 56), 0.55),
        "green": m("green", (74, 104, 58), 1.0),
        "oleander": m("oleander", (196, 92, 110), 1.0),
        "lion": m("lion", (188, 172, 150), 0.9),
    }


TILE = {"stone": 4.0, "plaster": 4.0, "cobble": 4.0}


def planar_uv(mm: trimesh.Trimesh, name: str):
    if "uv" in mm.metadata:
        return np.asarray(mm.vertices), np.asarray(mm.faces), np.asarray(mm.metadata["uv"], float)
    c = mm.copy()
    c.unmerge_vertices()
    v, f = np.asarray(c.vertices), np.asarray(c.faces)
    uv = np.zeros((len(v), 2))
    for k, nrm in enumerate(c.face_normals):
        i, p = f[k], v[f[k]]
        ax = int(np.argmax(np.abs(nrm)))
        if ax == 1:
            uv[i] = p[:, [0, 2]]
        elif ax == 0:
            uv[i] = np.stack([p[:, 2] * -np.sign(nrm[0]), p[:, 1]], 1)
        else:
            uv[i] = np.stack([p[:, 0] * np.sign(nrm[2]), p[:, 1]], 1)
    return v, f, uv / TILE.get(name, 1.0)


class B:
    def __init__(self):
        self.parts: dict[str, list[trimesh.Trimesh]] = {}

    def add(self, mat, *meshes):
        for mm in meshes:
            if mm is not None and len(mm.faces):
                self.parts.setdefault(mat, []).append(mm)

    def box(self, mat, cx, cy, cz, sx, sy, sz, ry=0.0):
        if min(sx, sy, sz) < 1e-4:
            return
        b = trimesh.creation.box((sx, sy, sz))
        if ry:
            b.apply_transform(trimesh.transformations.rotation_matrix(ry, (0, 1, 0)))
        b.apply_translation((cx, cy, cz))
        self.add(mat, b)

    def prism(self, mat, pts, y0, y1):
        """Vertical prism over a footprint polygon [(x, z), ...] between heights y0..y1
        (either may be a per-vertex list, for the battered skirt following the ground)."""
        n = len(pts)
        lo = y0 if isinstance(y0, (list, tuple)) else [y0] * n
        hi = y1 if isinstance(y1, (list, tuple)) else [y1] * n
        v = [(x, lo[i], z) for i, (x, z) in enumerate(pts)] + [(x, hi[i], z) for i, (x, z) in enumerate(pts)]
        f = []
        for i in range(n):
            j = (i + 1) % n
            f += [[i, j, n + j], [i, n + j, n + i]]
        for i in range(1, n - 1):
            f += [[0, i + 1, i], [n, n + i, n + i + 1]]
        self.add(mat, trimesh.Trimesh(np.array(v, float), np.array(f), process=False))

    def arch_panel(self, mat, cx, cy, cz, w, h, depth, ry):
        """Flat arched recess/gate panel: rectangle with a semicircular head, extruded."""
        r, straight = w / 2, h - w / 2
        pts = [(-r, 0), (r, 0), (r, straight)]
        pts += [(r * math.cos(a), straight + r * math.sin(a)) for a in np.linspace(0, math.pi, 9)[1:]]
        pts.append((-r, straight))
        n = len(pts)
        v = [(x, y, -depth / 2) for x, y in pts] + [(x, y, depth / 2) for x, y in pts]
        f = []
        for i in range(n):
            j = (i + 1) % n
            f += [[i, j, n + j], [i, n + j, n + i]]
        for i in range(1, n - 1):
            f += [[0, i, i + 1], [n, n + i + 1, n + i]]
        mm = trimesh.Trimesh(np.array(v, float), np.array(f), process=False)
        mm.apply_transform(trimesh.transformations.rotation_matrix(ry, (0, 1, 0)))
        mm.apply_translation((cx, cy, cz))
        self.add(mat, mm)

    def sphere(self, mat, cx, cy, cz, r, sy=0.75):
        s = trimesh.creation.icosphere(subdivisions=1, radius=r)
        s.apply_scale((1, sy, 1))
        s.apply_translation((cx, cy, cz))
        self.add(mat, s)

    def save(self, path: Path, mats: dict) -> int:
        scene, tris = trimesh.Scene(), 0
        for name, meshes in sorted(self.parts.items()):
            mat = mats[name]
            if getattr(mat, "baseColorTexture", None) is not None:
                vs, fs, uvs, off = [], [], [], 0
                for mm in meshes:
                    v, f, uv = planar_uv(mm, name)
                    vs.append(v); fs.append(f + off); uvs.append(uv); off += len(v)
                m = trimesh.Trimesh(np.vstack(vs), np.vstack(fs), process=False)
                m.visual = trimesh.visual.TextureVisuals(uv=np.vstack(uvs), material=mat)
            else:
                m = trimesh.util.concatenate(meshes)
                m.visual = trimesh.visual.TextureVisuals(uv=np.zeros((len(m.vertices), 2)), material=mat)
            scene.add_geometry(m, node_name=f"mura_{name}", geom_name=f"mura_{name}")
            tris += len(m.faces)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(scene.export(file_type="glb"))
        return tris


def local_pts(seg, origin):
    """OSM vertices -> model frame [(x, z, ground)], origin at the segment middle."""
    out = []
    for lat, lon, g in seg:
        wx, wz = utm(lat, lon)
        dx, dz = wx - origin[0], wz - origin[1]
        out.append((dx * U[0] + dz * U[1], dx * V[0] + dz * V[1], g))
    return out


def subdivided(pts, step=4.0):
    """Polyline points every ~step metres, ground interpolated: [(x, z, ground, s)]."""
    out, s = [], 0.0
    for (x0, z0, g0), (x1, z1, g1) in zip(pts, pts[1:]):
        ln = math.hypot(x1 - x0, z1 - z0)
        n = max(1, round(ln / step))
        for i in range(n):
            t = i / n
            out.append((x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, g0 + (g1 - g0) * t, s + ln * t))
        s += ln
    out.append((*pts[-1], s))
    return out, s


def build_segment(slug, name, seg, mats):
    world = [utm(lat, lon) for lat, lon, _ in seg]
    origin = ((world[0][0] + world[-1][0]) / 2, (world[0][1] + world[-1][1]) / 2)
    pts = local_pts(seg, origin)
    y0 = float(np.interp(0.5, [0, 1], [seg[0][2], seg[-1][2]]))
    line, total = subdivided(pts)
    porta_s = None
    if slug == "mura_porta_leone":
        px, pz = utm(*PORTA)
        dx, dz = px - origin[0], pz - origin[1]
        pl = (dx * U[0] + dz * U[1], dx * V[0] + dz * V[1])
        porta_s = min(line, key=lambda p: (p[0] - pl[0]) ** 2 + (p[1] - pl[1]) ** 2)[3]

    b, collide, hide = B(), [], []

    def frame(p, q):
        """Midpoint, direction angle and length of a bay p->q."""
        mx, mz = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
        ang = math.atan2(-(q[1] - p[1]), q[0] - p[0])   # rotation.y taking +x onto p->q
        return mx, mz, ang, math.hypot(q[0] - p[0], q[1] - p[1])

    def off(p, ang, along, across):
        """Point offset from p: along the bay, across it (+ = town side)."""
        ca, sa = math.cos(ang), -math.sin(ang)          # bay direction in (x, z)
        return p[0] + ca * along - sa * across, p[1] + sa * along + ca * across

    for p, q in zip(line, line[1:]):
        if q[0] < p[0]:
            p, q = q, p      # always SW->NE, so +across is the town side on every segment
        mx, mz, ang, ln = frame(p, q)
        ground = (p[2] + q[2]) / 2 - y0
        base, top = ground - 1.6, ground + WALL_H
        s_mid = (p[3] + q[3]) / 2
        at_porta = porta_s is not None and abs(s_mid - porta_s) < 3.2
        if at_porta:
            # Porta Leone: piers either side, arch and curtain carried over the opening
            for side in (-1, 1):
                cx, cz = off((mx, mz), ang, side * 3.1, 0)
                b.box("stone", cx, (base + top) / 2, cz, 1.6, top - base, THICK + 0.7, ang)
            b.box("stone", mx, top - 1.5, mz, ln + 1.5, 3.0, THICK + 0.7, ang)
            if abs(s_mid - porta_s) < 1.0:      # once, on the bay centred on the gate
                # arched band over the opening, town side; the passage stays open below it
                ax_, az_ = off((mx, mz), ang, 0, (THICK + 0.7) / 2 + 0.06)
                b.arch_panel("plaster", ax_, ground + 4.4, az_, 5.4, 1.7, 0.18, ang)
                # lion-head medallion over the arch (Portone del Leone)
                lx, lz = off((mx, mz), ang, 0, (THICK + 0.7) / 2 + 0.22)
                b.sphere("lion", lx, ground + 6.3, lz, 0.5, sy=1.0)
        else:
            b.box("stone", mx, (base + top) / 2, mz, ln + 0.25, top - base, THICK, ang)
            collide.append({"poly": [list(off(p, ang, 0, -THICK / 2)), list(off(q, ang, 0, -THICK / 2)),
                                     list(off(q, ang, 0, THICK / 2)), list(off(p, ang, 0, THICK / 2))],
                            "top": round(top, 2), "bottom": round(base, 2)})
        # battered outer skirt (photos 1, 8) and parapet + wall walk
        skirt = [off(p, ang, 0, -THICK / 2 - 1.1), off(q, ang, 0, -THICK / 2 - 1.1),
                 off(q, ang, 0, -THICK / 2 + 0.2), off(p, ang, 0, -THICK / 2 + 0.2)]
        b.prism("stone", skirt, [p[2] - y0 - 1.6, q[2] - y0 - 1.6, q[2] - y0 - 1.6, p[2] - y0 - 1.6],
                [p[2] - y0 + 2.6, q[2] - y0 + 2.6, q[2] - y0 + 2.6, p[2] - y0 + 2.6])
        px_, pz_ = off((mx, mz), ang, 0, -THICK / 2 + 0.28)
        b.box("plaster", px_, top + 0.5, pz_, ln + 0.25, 1.0, 0.55, ang)
        b.box("cobble", mx, top + 0.06, mz, ln + 0.25, 0.12, THICK - 0.4, ang)
        if not at_porta:
            collide.append({"deck": [round(mx - ln / 2, 2), round(mz - 0.9, 2),
                                     round(mx + ln / 2, 2), round(mz + 0.9, 2)],
                            "y": round(top + 0.12, 2)})
        # slit openings on the outer face (photos 1, 8)
        if int(s_mid // 8) != int((s_mid - ln) // 8) and not at_porta:
            sx, sz = off((mx, mz), ang, 0, -THICK / 2 - 0.35)
            b.box("dark", sx, ground + 5.6, sz, 0.28, 1.1, 0.5, ang)
        # oleander path outside the south-west curtain (photo 8)
        if slug != "mura_porta_leone" and int(s_mid // 11) != int((s_mid - ln) // 11):
            ox, oz = off((mx, mz), ang, 0, -THICK / 2 - 3.4)
            b.sphere("green", ox, ground + 0.9, oz, 1.5)
            b.sphere("oleander", ox + 0.7, ground + 1.5, oz + 0.4, 0.55)
        # terrace with railing and lower gated arches by Porta Leone (photos 1, 6)
        if slug == "mura_porta_leone" and not at_porta:
            tx, tz = off((mx, mz), ang, 0, THICK / 2 + 1.15)
            b.box("plaster", tx, ground + 3.1, tz, ln + 0.2, 0.35, 2.3, ang)
            rx, rz = off((mx, mz), ang, 0, THICK / 2 + 2.2)
            b.box("iron", rx, ground + 4.35, rz, ln + 0.2, 0.07, 0.07, ang)
            b.box("iron", rx, ground + 3.45, rz, ln + 0.2, 0.06, 0.06, ang)
            for k in range(int(ln // 0.55) + 1):
                bx, bz = off(p, ang, k * 0.55, THICK / 2 + 2.2)
                b.box("iron", bx, ground + 3.85, bz, 0.045, 1.05, 0.045, ang)
            if int(s_mid // 9) != int((s_mid - ln) // 9):
                gx, gz = off((mx, mz), ang, 0, THICK / 2 + 2.05)
                b.arch_panel("dark", gx, ground - 0.4, gz, 3.4, 3.6, 0.25, ang)
                for k in range(-2, 3):
                    bx, bz = off((mx, mz), ang, k * 0.55, THICK / 2 + 2.22)
                    b.box("iron", bx, ground + 1.1, bz, 0.05, 3.0, 0.05, ang)

    # inner buttresses with arched recesses (photos 2-5), every ~9 m
    for p, q in zip(line, line[1:]):
        if q[0] < p[0]:
            p, q = q, p
        mx, mz, ang, ln = frame(p, q)
        s_mid = (p[3] + q[3]) / 2
        if int(s_mid // 9) == int((s_mid - ln) // 9):
            continue
        if porta_s is not None and abs(s_mid - porta_s) < 6:
            continue
        ground = (p[2] + q[2]) / 2 - y0
        bx, bz = off((mx, mz), ang, 0, THICK / 2 + 0.85)
        b.box("plaster", bx, ground + WALL_H / 2 - 0.4, bz, 1.5, WALL_H + 0.8, 1.7, ang)
        ax, az = off((mx, mz), ang, 4.5, THICK / 2 + 0.1)
        b.arch_panel("dark", ax, ground - 0.3, az, 3.2, 5.6, 0.22, ang)
        b.arch_panel("plaster", ax, ground + 5.05, az, 3.7, 0.9, 0.26, ang)

    # external stair to the wall walk, inner side at the school end of each curtain (photo 5)
    p, q = (line[2], line[5]) if slug != "mura_porta_leone" else (line[-6], line[-3])
    mx, mz, ang, ln = frame(p, q)
    ground = (p[2] + q[2]) / 2 - y0
    steps = 16
    for i in range(steps):
        t = i / steps
        sx, sz = off(p, ang, ln * t, THICK / 2 + 1.0)
        b.box("plaster", sx, ground + (WALL_H * t) / 2, sz, ln / steps + 0.1, WALL_H * t + 0.3, 1.9, ang)
    collide.append({"deck": [round(min(p[0], q[0]), 2), round(min(p[1], q[1]) + THICK / 2, 2),
                             round(max(p[0], q[0]), 2), round(max(p[1], q[1]) + THICK / 2 + 1.9, 2)],
                    "y": [round(ground, 2), round(ground + WALL_H, 2)], "along": "x"})

    # hide the generated walls/fences along the curtain, in chunks (max 16 boxes)
    chunk = max(1, len(line) // 12)
    for i in range(0, len(line) - 1, chunk):
        xs = [pt[0] for pt in line[i:i + chunk + 1]]
        zs = [pt[1] for pt in line[i:i + chunk + 1]]
        hide.append([round(min(xs) - 2.2, 1), round(min(zs) - 2.2, 1),
                     round(max(xs) + 2.2, 1), round(max(zs) + 2.2, 1)])

    out = ROOT / "assets" / "models" / slug
    tris = b.save(out / "model.glb", mats)
    meta = {
        "name": name,
        "x": round(origin[0], 2), "z": round(origin[1], 2), "y": round(y0, 2), "yaw": YAW,
        "hide": hide[:16], "collide": collide, "clear_trees": 6,
        "license": "CC BY-SA 4.0", "author": "Danilo (photos), Muse (model)",
        "sources": [
            {"photo": "osm:way/322505317, osm:way/322505319, osm:way/322505318 (barrier=city_wall), "
                      "osm:node/3292761096 Porta del Leone, osm:way/1527614444 Scuola Primaria",
             "note": "OpenStreetMap (ODbL): the surviving west curtain, interrupted by the elementary "
                     "school; Porta Leone where Via Santa Teresa crosses it"},
            {"photo": "survey:Danilo, 2026-12-14 (8 photos)",
             "note": "battered rubble outer face with slits and oleander path; inner arched recesses "
                     "between buttresses; external stair to the wall walk; terrace railing and lower "
                     "arched gated openings by Porta Leone; procedural stone/plaster textures, no "
                     "photo texture committed"},
            {"photo": "lidar:Regione Sardegna 2008 (published game terrain)",
             "note": "ground height beside each OSM vertex; curtain about 7.6 m over it"},
        ],
    }
    (out / "model.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False) + "\n")
    print(f"{slug}: {total:.0f} m of wall, {tris} triangles, "
          f"{(out / 'model.glb').stat().st_size / 1e6:.2f} MB, origin {origin[0]:.1f},{origin[1]:.1f} y{y0:.1f}")
    return meta


def build_glbs():
    mats = materials()
    return [build_segment(slug, name, seg, mats) for slug, name, seg in SEGMENTS]


if __name__ == "__main__":
    build_glbs()
