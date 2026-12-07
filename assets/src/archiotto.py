"""The Archiotto: the arch over the stepped lane, the two flights of steps and the street furniture around them, from
the owner's photos IMG_4236-4247 (archiotto-via-portcile-via-garibaldi/, 7 December 2026), the DBGT pedestrian
area of the lanes (AC_PED_3448), the 2008 LiDAR ground (DTM 1 m) and the 2022 10 cm orthophoto.

The lane climbs north from Via Porcile: a flight of 9 wide steps between the striped corner house and the grey-green
house (IMG_4246), a paved landing with 3 low steps across it, the upper landing in front of the Enosim shop, then the
arch at the mouth of the upper lane and the long flight up to Localita' Desogus (IMG_4236, 4237). The flights are
walkable (one platform per tread). Heights: Via Porcile at the foot 5.1 m and the lane's ground along both axes
from the DTM; risers counted on the photos (9 + 3 below the arch, 7 + 31 above it).

Run: .venv/bin/python assets/src/archiotto.py -> assets/models/archiotto_{arco_scalinata,scalinata_bassa,arredi,
bandierine}/model.{glb,json}
"""
from __future__ import annotations

import json
import math
import random
import sys
from pathlib import Path

import numpy as np
import trimesh
from shapely.geometry import Point, Polygon

sys.path.insert(0, str(Path(__file__).resolve().parent))
from houses import ROOT, Builder, MODELS, hexrgb, mat  # noqa: E402

sys.path.insert(0, str(ROOT / "pipeline"))

SRC = "survey:photos by the repository owner, the Archiotto, 7 December 2026"
DTM = {"photo": "lidar:Regione Sardegna 2008, DSM and DTM 1 m", "note": "ground along the lanes (heights of the flights)"}
DBGT = {"photo": "dbgt:DBGT 10k Regione Sardegna, area di circolazione pedonale AC_PED_3448",
        "note": "edges of the lanes, the arch between the two corners"}
ORTHO = {"photo": "ortho:Regione Sardegna, volo costa 2022 (10 cm)", "note": "lanes and roofs"}

WHITE = "#ebe7de"       # limewashed risers, piers, cheeks
TREAD = "#615b55"       # grey stone treads
STONE = "#a08f72"       # the arch's tuff voussoirs
BLUE = "#6fa3d2"        # the lane's painted chairs and bench
TERRACOTTA = "#b5653f"
LEAF = "#3d6a2e"
IRON = "#26282a"


# ----------------------------------------------------------------------------------------------- frames

class Frame:
    """a model frame: origin (x, z) in local world metres, yaw as in the client (three.js rotation.y)"""

    def __init__(self, x, z, yaw):
        self.x, self.z, self.yaw = x, z, yaw
        self.c, self.s = math.cos(yaw), math.sin(yaw)

    def world(self, x, z):
        return self.x + x * self.c + z * self.s, self.z - x * self.s + z * self.c

    def local(self, X, Z):
        dx, dz = X - self.x, Z - self.z
        return dx * self.c - dz * self.s, dx * self.s + dz * self.c


def bearing_yaw(b_deg):
    """yaw that turns the model's -z (forward) to the compass bearing b"""
    return -math.radians(b_deg)


# the lower flight: foot on Via Porcile at the middle of the lane, up the lane (bearing 4.9 deg: the DBGT edges
# (3322.0, -714.0)-(3322.9, -723.4) and (3327.0, -714.5)-(3327.7, -723.6))
LOW = Frame(3324.5, -714.2, bearing_yaw(4.9))
LOW_Y = 5.10
LOW_W = 4.6
LOW_RISE, LOW_TREAD, LOW_N = 0.19, 0.34, 9
MID_Z0, MID_RISE, MID_TREAD, MID_N, MID_BASE = -8.6, 0.15, 0.40, 3, 7.60 - LOW_Y
# the arch and the upper flight: origin at the middle of the arch, -z up the upper lane (bearing 341: the lane's
# axis on the DBGT and on the LiDAR's zero heights), +x along the arch wall (bearing 71, the Enosim front)
UP = Frame(3325.1, -727.6, bearing_yaw(341.0))
UP_Y = 8.35
UP_W = 3.0
ARCH = {"half": 1.85, "thick": 0.6, "span": 2.8, "spring": 2.6, "ring": 0.36, "top": 4.35, "crest": 4.85}
UP_FIRST = 0.30                        # first riser: the arch's south face
UP_A = (7, 0.17, 0.40)                 # 7 steps under and just beyond the arch
UP_LANDING = 1.2
UP_B = (31, 0.165, 0.55)               # the long flight to the top


def low_steps():
    """(z_front, z_back, height) of every tread of the lower model, in its frame"""
    out = []
    for k in range(1, LOW_N + 1):
        z0 = -(k - 1) * LOW_TREAD
        z1 = z0 - (LOW_TREAD if k < LOW_N else 0.6)
        out.append((z0, z1, k * LOW_RISE))
    for k in range(1, MID_N + 1):
        z0 = MID_Z0 - (k - 1) * MID_TREAD
        z1 = z0 - (MID_TREAD if k < MID_N else 0.5)
        out.append((z0, z1, MID_BASE + k * MID_RISE))
    return out


def up_steps():
    out = []
    n, r, t = UP_A
    for k in range(1, n + 1):
        z0 = UP_FIRST - (k - 1) * t
        z1 = z0 - (t if k < n else t + UP_LANDING)
        out.append((z0, z1, k * r))
    base = n * r
    zb = UP_FIRST - (n - 1) * t - t - UP_LANDING
    n, r, t = UP_B
    for k in range(1, n + 1):
        z0 = zb - (k - 1) * t
        z1 = z0 - (t if k < n else 1.0)
        out.append((z0, z1, base + k * r))
    return out


def stair_height(X, Z):
    """height of the tread under a world point, or None outside the flights"""
    for fr, y, w, steps in ((LOW, LOW_Y, LOW_W, low_steps()), (UP, UP_Y, UP_W, up_steps())):
        x, z = fr.local(X, Z)
        if abs(x) > w / 2:
            continue
        for z0, z1, h in steps:
            if z1 <= z <= z0:
                return y + h
    return None


_ground = None


def ground(X, Z):
    """the game's ground under a world point: a tread of the flights, else the published terrain"""
    global _ground
    h = stair_height(X, Z)
    if h is not None:
        return h
    if _ground is None:
        from build_models import ground_from_tiles
        _ground = ground_from_tiles
    g = _ground(X, Z)
    return 8.0 if g is None else g


def write(slug, B, meta):
    tris = B.save(MODELS / slug / "model.glb")
    meta.update({"license": "CC BY-SA 4.0", "author": "Francesco"})
    (MODELS / slug / "model.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    print(slug, tris, "triangles")


def M(B, name, rgb, rough=0.85, metal=0.0):
    return B.material(name, mat(name, hexrgb(rgb), rough, metal))


def box(B, name, x0, y0, z0, x1, y1, z1):
    B.box(name, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), (1, 0), (0, 1))


def steps_mesh(B, steps, w, x_lo=None, nosing=0.025):
    """white bodies (risers) under grey stone treads; each body reaches 1.6 m down, into the slope"""
    white, tread = M(B, "limewash", WHITE, 0.9), M(B, "tread", TREAD, 0.8)
    rnd = random.Random(7)
    for i, (z0, z1, h) in enumerate(steps):
        xa = -w / 2 if x_lo is None else x_lo(i)
        box(B, white, xa, h - 1.6, z1, w / 2, h - 0.05, z0)
        tone = rnd.uniform(-0.06, 0.06)
        name = B.material(f"tread{i % 4}", mat(f"tread{i % 4}", tuple(int(c * (1 + tone)) for c in hexrgb(TREAD)), 0.8))
        box(B, name if i % 4 else tread, xa, h - 0.05, z1, w / 2, h, z0 + nosing)


def railing(B, name, pts, height=0.95, step=0.13, bar=0.02):
    """an iron railing along a polyline of (x, y_ground, z) points: top and bottom rails, posts and bars"""
    for (xa, ya, za), (xb, yb, zb) in zip(pts[:-1], pts[1:]):
        L = math.dist((xa, za), (xb, zb))
        u = ((xb - xa) / L, (zb - za) / L)
        for off, th in ((height, 0.04), (0.1, 0.025)):
            a = np.array([xa, ya + off, za]); b = np.array([xb, yb + off, zb])
            seg = trimesh.creation.box((np.linalg.norm(b - a), th, th))
            seg.apply_transform(trimesh.geometry.align_vectors((1, 0, 0), (b - a) / np.linalg.norm(b - a)))
            seg.apply_translation((a + b) / 2)
            B.add(name, seg)
        for t in np.arange(0, L + 1e-6, step):
            x, z = xa + u[0] * t, za + u[1] * t
            y = ya + (yb - ya) * t / L
            B.box(name, (x, y + height / 2 + 0.05, z), (bar, height - 0.1, bar), (1, 0), (0, 1))


# ----------------------------------------------------------------------------------------------- arch and flights

def arch_and_upper_flight():
    B = Builder()
    white, stone = M(B, "limewash", WHITE, 0.92), M(B, "tuff", STONE, 0.95)
    A = ARCH
    hw, t, r = A["half"], A["thick"], A["span"] / 2
    # the wall: outline with the shaped crest (a quarter-circle hollow on each side of a raised middle, IMG_4236),
    # minus the opening (straight piers to the springing, then the semicircle)
    top = []
    for x in np.linspace(-hw, hw, 49):
        ax = abs(x)
        if ax <= 0.8:
            y = A["crest"]
        elif ax <= 1.3:
            y = A["crest"] - math.sqrt(max(0.0, 0.25 - (ax - 1.3) ** 2))
        else:
            y = A["top"]
        top.append((x, y))
    outline = Polygon([(-hw, -1.2), (hw, -1.2)] + top[::-1])
    opening = Polygon([(-r, -1.3), (r, -1.3)] + [(r * math.cos(a), A["spring"] + r * math.sin(a)) for a in np.linspace(0, math.pi, 25)])
    wall = outline.difference(opening)
    me = trimesh.creation.extrude_polygon(wall, t)
    me.apply_translation((0, 0, -t / 2))
    B.add(white, me)
    # the voussoirs: 21 tuff blocks round the opening, 1 cm proud of the plaster on both faces and under the arch
    n = 21
    rnd = random.Random(3)
    for k in range(n):
        a0 = math.pi * k / n + 0.006
        a1 = math.pi * (k + 1) / n - 0.006
        ro = r + A["ring"] + rnd.uniform(-0.03, 0.04)
        arc_in = [((r - 0.01) * math.cos(a), A["spring"] + (r - 0.01) * math.sin(a)) for a in np.linspace(a0, a1, 4)]
        arc_out = [(ro * math.cos(a), A["spring"] + ro * math.sin(a)) for a in np.linspace(a1, a0, 4)]
        blk = trimesh.creation.extrude_polygon(Polygon(arc_in + arc_out), t + 0.02)
        blk.apply_translation((0, 0, -t / 2 - 0.01))
        tone = rnd.uniform(-0.08, 0.06)
        name = B.material(f"tuff{k % 3}", mat(f"tuff{k % 3}", tuple(int(c * (1 + tone)) for c in hexrgb(STONE)), 0.95))
        B.add(name, blk)
    # imposts: the stone band at the springing on both piers
    for xa, xb in ((-hw, -r), (r, hw)):
        box(B, stone, xa, A["spring"] - 0.12, -t / 2 - 0.01, xb, A["spring"], t / 2 + 0.01)
    # the flights: 7 steps through the arch to a short landing, then the long flight; on the left beyond the arch
    # the limewashed terrace of the house's door (IMG_4237), 1.1 m high, its cap in stone
    steps = up_steps()
    steps_mesh(B, steps[:UP_A[0]], A["span"], x_lo=lambda i: -A["span"] / 2)
    steps_mesh(B, steps[UP_A[0]:], UP_W)
    terr = (-UP_W / 2 - 0.1, -0.95, -3.7, -0.4)      # x0, x1, z0, z1
    box(B, white, terr[0], -0.5, terr[2], terr[1], 1.05, terr[3])
    box(B, M(B, "tread", TREAD, 0.8), terr[0] - 0.02, 1.05, terr[2] - 0.02, terr[1] + 0.03, 1.1, terr[3] + 0.03)
    collide = [{"floor": [round(-A["span"] / 2 if i < UP_A[0] else -UP_W / 2, 2), round(z1, 3), round(A["span"] / 2 if i < UP_A[0] else UP_W / 2, 2), round(z0, 3)],
                "h": round(h, 3)} for i, (z0, z1, h) in enumerate(steps)]
    collide += [{"box": [-hw, -t / 2, -r, t / 2], "top": A["top"]}, {"box": [r, -t / 2, hw, t / 2], "top": A["top"]},
                {"box": [terr[0], terr[2], terr[1], terr[3]], "top": 1.1}]
    x, z = UP.x, UP.z
    write("archiotto_arco_scalinata", B, {
        "name": "The Archiotto: the arch and the stepped lane up to Localita' Desogus",
        "x": x, "z": z, "y": UP_Y, "yaw": round(UP.yaw, 4), "collide": collide,
        "sources": [
            {"photo": SRC + " (IMG_4236, 4238, 4246)", "note": "arch: span 2.8 m, springing 2.6 m, crown 4.0 m, crest 4.85 m, "
             "measured on 4236 against the door of no. 18 (scale about 170 px/m at the arch); 21 tuff voussoirs as photographed"},
            {"photo": SRC + " (IMG_4237)", "note": "upper flight: limewashed risers, grey stone treads, the terrace on the left; "
             "7 steps through the arch, a short landing, 31 steps (counted on the photo)"},
            DTM, DBGT, ORTHO],
    })


def lower_flight():
    B = Builder()
    steps = low_steps()
    steps_mesh(B, steps[:LOW_N], LOW_W)
    steps_mesh(B, steps[LOW_N:], LOW_W)
    iron = M(B, "iron", IRON, 0.6, 0.4)
    # railings on both sides of the 9 steps (IMG_4246): along the nosings, 0.95 m high, bars every 13 cm; the left
    # one turns at the top towards the house front (IMG_4239)
    for sx in (-1, 1):
        x = sx * (LOW_W / 2 - 0.12)
        pts = [(x, 0.0, 0.35), (x, LOW_RISE, -0.05)] + [(x, k * LOW_RISE, -(k - 1) * LOW_TREAD - 0.05) for k in range(2, LOW_N + 1)]
        pts = [pts[0], pts[1], pts[-1], (x, LOW_N * LOW_RISE, -(LOW_N - 1) * LOW_TREAD - 0.5)]
        if sx < 0:
            pts.append((-LOW_W / 2 + 0.05, LOW_N * LOW_RISE, -(LOW_N - 1) * LOW_TREAD - 0.5))
        railing(B, iron, pts)
    collide = [{"floor": [-LOW_W / 2, round(z1, 3), LOW_W / 2, round(z0, 3)], "h": round(h, 3)} for z0, z1, h in steps]
    write("archiotto_scalinata_bassa", B, {
        "name": "The Archiotto: the steps up from Via Porcile",
        "x": LOW.x, "z": LOW.z, "y": LOW_Y, "yaw": round(LOW.yaw, 4), "collide": collide,
        "sources": [
            {"photo": SRC + " (IMG_4246, 4245, 4239)", "note": "9 steps between iron railings, then the landing and 3 low steps "
             "in front of no. 16; risers 19 and 15 cm from the DTM's rise over the counted steps"},
            DTM, DBGT],
    })


# ----------------------------------------------------------------------------------------------- furniture

def place(B, mesh, X, Z, F: Frame, y0, rot=0.0, lift=0.0):
    """put a mesh built at its own origin (y up from its foot) at world (X, Z) on the ground, turned by rot (radians,
    counter-clockwise seen from above) in the furniture model's frame F (origin height y0)"""
    x, z = F.local(X, Z)
    m = mesh.copy()
    m.apply_transform(trimesh.transformations.rotation_matrix(rot - F.yaw, (0, 1, 0)))
    m.apply_translation((x, ground(X, Z) - y0 + lift, z))
    return m


def blue_chair(B):
    """the lane's painted kitchen chairs: seat 42 x 40 cm at 45 cm, back to 90 cm with three slats; faces +z"""
    parts = []
    def bx(cx, cy, cz, sx, sy, sz):
        b = trimesh.creation.box((sx, sy, sz)); b.apply_translation((cx, cy, cz)); parts.append(b)
    for x in (-0.18, 0.18):
        for z in (-0.17, 0.17):
            bx(x, 0.22, z, 0.035, 0.44, 0.035)
        bx(x, 0.67, -0.18, 0.035, 0.45, 0.035)
    bx(0, 0.455, 0, 0.42, 0.03, 0.4)
    for y in (0.62, 0.74, 0.86):
        bx(0, y, -0.18, 0.36, 0.05, 0.02)
    for z in (-0.17, 0.17):
        bx(0, 0.12, z, 0.36, 0.02, 0.02)
    return trimesh.util.concatenate(parts)


def pot(top_d, h):
    """a terracotta pot: a frustum with a rim"""
    prof = [(0.0, 0.0), (top_d * 0.35, 0.0), (top_d * 0.5, h * 0.9), (top_d * 0.54, h * 0.9), (top_d * 0.54, h), (0.0, h)]
    return trimesh.creation.revolve(prof, sections=14).apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, (1, 0, 0)))


def revolve(prof, sections=16):
    m = trimesh.creation.revolve(prof, sections=sections)
    m.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, (1, 0, 0)))
    return m


def bush(r, h, seed):
    rnd = random.Random(seed)
    parts = []
    for _ in range(5):
        s = trimesh.creation.icosphere(subdivisions=1, radius=r * rnd.uniform(0.55, 0.8))
        s.apply_scale((1, h / r * 0.6, 1))
        s.apply_translation((rnd.uniform(-r, r) * 0.4, rnd.uniform(0.4, 0.75) * h, rnd.uniform(-r, r) * 0.4))
        parts.append(s)
    return trimesh.util.concatenate(parts)


def yucca_head(n, length, seed):
    """a rosette of long thin leaves, radiating up and out"""
    rnd = random.Random(seed)
    parts = []
    for i in range(n):
        az = 2 * math.pi * i / n + rnd.uniform(-0.2, 0.2)
        el = rnd.uniform(0.15, 1.35)
        L = length * rnd.uniform(0.75, 1.1)
        d = np.array([math.cos(el) * math.cos(az), math.sin(el), math.cos(el) * math.sin(az)])
        leaf = trimesh.creation.box((L, 0.012, 0.045))
        leaf.apply_translation((L / 2, 0, 0))
        leaf.apply_transform(trimesh.geometry.align_vectors((1, 0, 0), d))
        parts.append(leaf)
    return trimesh.util.concatenate(parts)


def furniture():
    """chairs, the fountain, planters, potted yuccas, wall lanterns, the railing in front of no. 16, the Enosim step
    and the parking signs at the corner of Via Porcile"""
    F = Frame(3325.0, -722.0, 0.0)
    y0 = round(ground(F.x, F.z), 2)
    B = Builder()
    blue, terra, leaf = M(B, "blue", BLUE, 0.6), M(B, "terracotta", TERRACOTTA, 0.9), M(B, "leaf", LEAF, 0.9)
    iron, white, grey = M(B, "iron", IRON, 0.6, 0.4), M(B, "limewash", WHITE, 0.9), M(B, "cast_iron", "#5b6064", 0.55, 0.5)
    trunk, glass = M(B, "trunk", "#6e5a43", 0.95), M(B, "lamp_glass", "#efe6c8", 0.3)
    tread = M(B, "tread", TREAD, 0.8)
    collide = []

    def solid(X, Z, r, top):
        x, z = F.local(X, Z)
        collide.append({"box": [round(x - r, 2), round(z - r, 2), round(x + r, 2), round(z + r, 2)], "top": round(top, 2)})

    # the Enosim front (south face of the palazzo, bearing 69 from the arch's east pier): a tiled step 20 cm high
    # along it, then on it a blue chair with a cactus, the cast-iron fountain and the white planter (IMG_4236, 4242)
    C = UP.world(ARCH["half"], 0.0)
    u = (math.sin(math.radians(69)), -math.cos(math.radians(69))); n = (-u[1], u[0])
    E = lambda s, d: (C[0] + u[0] * s + n[0] * d, C[1] + u[1] * s + n[1] * d)  # noqa: E731
    yE = ground(*E(1.5, 1.4))
    corners = [E(0, 0), E(4.6, 0), E(4.6, 0.95), E(0, 0.95)]
    loc = [F.local(*p) for p in corners]
    step_poly = Polygon(loc)
    me = trimesh.creation.extrude_polygon(step_poly, 0.6)
    me.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, (1, 0, 0)))
    me.apply_translation((0, yE - y0 + 0.2, 0))
    B.add(white, me)
    top = trimesh.creation.extrude_polygon(step_poly.buffer(0.02, join_style=2), 0.03)
    top.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, (1, 0, 0)))
    top.apply_translation((0, yE - y0 + 0.23, 0))
    B.add(tread, top)
    xs = [p[0] for p in loc]; zs = [p[1] for p in loc]
    rot_e = math.atan2(n[0], n[1])     # +z of the furniture faces out of the Enosim front
    B.add(blue, place(B, blue_chair(B), *E(0.75, 0.55), F, y0, rot_e, lift=0.2))
    fountain = revolve([(0, 0), (0.24, 0), (0.24, 0.06), (0.18, 0.08), (0.17, 0.16), (0.12, 0.2), (0.11, 0.85), (0.15, 0.88),
                        (0.15, 0.95), (0.09, 0.98), (0.07, 1.05), (0.085, 1.1), (0.07, 1.16), (0, 1.18)], 12)
    spout = trimesh.creation.cylinder(radius=0.015, height=0.12, sections=6)
    spout.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, (1, 0, 0)))
    spout.apply_translation((0, 0.62, 0.16))
    B.add(grey, place(B, trimesh.util.concatenate([fountain, spout]), *E(1.55, 0.45), F, y0, rot_e, lift=0.2))
    solid(*E(1.55, 0.45), 0.2, 1.2 + yE - y0)
    planter = revolve([(0, 0), (0.24, 0), (0.25, 0.92), (0.22, 0.92), (0.22, 0.85), (0, 0.85)], 16)
    B.add(white, place(B, planter, *E(2.2, 0.45), F, y0, lift=0.2))
    B.add(leaf, place(B, bush(0.22, 0.35, 1), *E(2.2, 0.45), F, y0, lift=1.05))
    solid(*E(2.2, 0.45), 0.25, 1.2 + yE - y0)
    B.add(leaf, place(B, bush(0.12, 0.2, 2), *E(0.75, 0.55), F, y0, lift=0.68))

    # blue chairs: two on the lower landing in front of nos. 12-14 (IMG_4239), one at the bottom of the upper flight
    # and two higher up it, by the potted yucca (IMG_4237)
    for X, Z, rot, plant in ((3322.8, -717.5, math.pi / 2, True), (3323.2, -721.35, math.pi / 2, True)):
        B.add(blue, place(B, blue_chair(B), X, Z, F, y0, rot))
        if plant:
            B.add(terra, place(B, pot(0.22, 0.18), X, Z, F, y0, lift=0.47))
            B.add(leaf, place(B, bush(0.14, 0.3, int(X)), X, Z, F, y0, lift=0.62))
    for x, z in ((1.12, -2.6), (1.15, -11.8), (1.05, -12.7)):
        X, Z = UP.world(x, z)
        B.add(blue, place(B, blue_chair(B), X, Z, F, y0, UP.yaw - math.pi / 2 + 0.3))
    # potted yucca on the landing of the upper flight, terracotta pots on the terrace and at the foot of the arch
    for (x, z), d, h, seed, crowns in (((1.15, -3.3), 0.62, 0.55, 11, [(1.5, 0.9), (2.1, 0.8)]),):
        X, Z = UP.world(x, z)
        B.add(terra, place(B, pot(d, h), X, Z, F, y0))
        for k, (ht, L) in enumerate(crowns):
            stem = trimesh.creation.cylinder(radius=0.05, height=ht, sections=6); stem.apply_translation((0.06 * k, ht / 2 + h * 0.8, 0))
            B.add(trunk, place(B, stem, X, Z, F, y0))
            B.add(leaf, place(B, yucca_head(34, L, seed + k).apply_translation((0.06 * k, ht + h * 0.8, 0)), X, Z, F, y0))
        solid(X, Z, 0.35, 1.0 + ground(X, Z) - y0)
    for (x, z), d, h, br in (((-1.3, -2.0), 0.42, 0.34, (0.3, 0.9)), ((-1.25, 0.75), 0.3, 0.22, (0.12, 0.15)), ((-1.2, 0.95), 0.24, 0.2, (0.1, 0.1))):
        X, Z = UP.world(x, z)
        lift = 1.1 if z < -0.4 else 0.0
        B.add(terra, place(B, pot(d, h), X, Z, F, y0, lift=lift))
        B.add(leaf, place(B, bush(br[0] * 1.2, br[1] * 1.5, int(z * 10) + 40), X, Z, F, y0, lift=lift + h * 0.7))

    # the north face of the grey-green house along Vico II Eleonora d'Arborea (from its corner (3327.7, -723.6),
    # bearing 63): the blue bench, its little table and chair, two tall yuccas and the pots (IMG_4241, 4243)
    P0 = (3327.7, -723.6); v = (math.sin(math.radians(63.2)), -math.cos(math.radians(63.2))); w = (v[1], -v[0])
    G = lambda s, d: (P0[0] + v[0] * s + w[0] * d, P0[1] + v[1] * s + w[1] * d)  # noqa: E731
    rot_g = math.atan2(w[0], w[1])
    bench = []
    for sx in (-0.55, 0.55):
        for dz in (-0.16, 0.16):
            b = trimesh.creation.box((0.04, 0.44, 0.04)); b.apply_translation((sx, 0.22, dz)); bench.append(b)
        b = trimesh.creation.box((0.04, 0.45, 0.04)); b.apply_translation((sx, 0.67, -0.17)); bench.append(b)
    for y, sz, dz in ((0.45, (1.2, 0.035, 0.38), 0.0), (0.7, (1.12, 0.06, 0.02), -0.17), (0.85, (1.12, 0.06, 0.02), -0.17)):
        b = trimesh.creation.box(sz); b.apply_translation((0, y, dz)); bench.append(b)
    B.add(blue, place(B, trimesh.util.concatenate(bench), *G(3.4, 0.35), F, y0, rot_g))
    table = [trimesh.creation.box((0.55, 0.03, 0.4)).apply_translation((0, 0.5, 0))]
    for sx in (-0.24, 0.24):
        for dz in (-0.17, 0.17):
            table.append(trimesh.creation.box((0.03, 0.5, 0.03)).apply_translation((sx, 0.25, dz)))
    B.add(blue, place(B, trimesh.util.concatenate(table), *G(4.4, 0.55), F, y0, rot_g))
    B.add(blue, place(B, blue_chair(B), *G(5.0, 0.45), F, y0, rot_g - 0.4))
    for s, d, seed in ((3.0, 0.25, 21), (3.8, 0.6, 22), (4.4, 0.55, 23), (4.9, 0.25, 24), (6.2, 0.3, 25), (7.1, 0.25, 26)):
        lift = 0.53 if seed == 23 else 0.0
        B.add(terra, place(B, pot(0.28, 0.22), *G(s, d), F, y0, lift=lift))
        B.add(leaf, place(B, bush(0.16, 0.35, seed), *G(s, d), F, y0, lift=lift + 0.16))
    for s, d, seed, crowns in ((5.5, 0.5, 31, [(2.6, 0.95), (3.3, 0.85)]), (6.7, 0.55, 32, [(1.9, 0.9), (2.8, 0.85), (3.4, 0.7)]),
                               (7.6, 0.6, 33, [(0.9, 0.7)])):
        X, Z = G(s, d)
        B.add(terra, place(B, pot(0.62, 0.55), X, Z, F, y0))
        for k, (ht, L) in enumerate(crowns):
            off = (0.08 * math.cos(k * 2.1), 0, 0.08 * math.sin(k * 2.1))
            lean = trimesh.transformations.rotation_matrix(0.12 * (k - 1), (0, 0, 1))
            stem = trimesh.creation.cylinder(radius=0.055, height=ht, sections=6)
            stem.apply_translation((0, ht / 2, 0)); stem.apply_transform(lean); stem.apply_translation((off[0], 0.45, off[2]))
            head = yucca_head(36, L, seed * 10 + k).apply_translation((0, ht, 0)).apply_transform(lean)
            head.apply_translation((off[0], 0.45, off[2]))
            B.add(trunk, place(B, stem, X, Z, F, y0))
            B.add(leaf, place(B, head, X, Z, F, y0))
        solid(X, Z, 0.35, 1.0 + ground(X, Z) - y0)

    # wall lanterns: black iron, on a scrolled arm 55 cm from the wall, at the grey-green house's corner (IMG_4240,
    # 4241) and on the east wall of the upper lane (IMG_4237)
    def lantern():
        parts = [trimesh.creation.box((0.03, 0.03, 0.6)).apply_translation((0, 0.0, 0.3)),
                 trimesh.creation.box((0.02, 0.02, 0.45)).apply_transform(trimesh.transformations.rotation_matrix(0.75, (1, 0, 0))).apply_translation((0, -0.17, 0.17)),
                 trimesh.creation.cylinder(radius=0.012, height=0.12, sections=5).apply_translation((0, -0.06, 0.55)),
                 trimesh.creation.cone(radius=0.17, height=0.14, sections=6).apply_translation((0, -0.14, 0.55)),
                 trimesh.creation.cylinder(radius=0.09, height=0.06, sections=6).apply_translation((0, -0.52, 0.55))]
        return trimesh.util.concatenate(parts), trimesh.creation.cylinder(radius=0.12, height=0.3, sections=6).apply_translation((0, -0.32, 0.55))
    for (X, Z), rot, hgt in ((G(0.35, 0.0), rot_g, 3.5), (UP.world(UP_W / 2 + 0.15, -3.0), UP.yaw - math.pi / 2, 3.9)):
        frame_m, glass_m = lantern()
        B.add(iron, place(B, frame_m, X, Z, F, y0, rot, lift=hgt))
        B.add(glass, place(B, glass_m, X, Z, F, y0, rot, lift=hgt))

    # the low white railing in front of the door of no. 16 (IMG_4238): 1.75 m along the front, 0.65 m out, 1 m high
    H1a, H1b = (3322.92, -723.4), (3323.3, -727.3)
    L1 = math.dist(H1a, H1b); hu = ((H1b[0] - H1a[0]) / L1, (H1b[1] - H1a[1]) / L1); hn = (-hu[1], hu[0])
    if hn[0] < 0:
        hn = (-hn[0], -hn[1])
    pts = [(H1a[0] + hu[0] * s + hn[0] * d, H1a[1] + hu[1] * s + hn[1] * d) for s, d in ((0.05, 0.0), (0.05, 0.65), (1.75, 0.65), (1.75, 0.0))]
    railing(B, white, [(*F.local(X, Z)[:1], ground(X, Z) - y0, F.local(X, Z)[1]) for X, Z in pts], height=1.0, step=0.12, bar=0.018)

    # signs at the corner of Via Porcile (IMG_4247): no parking "ambo i lati" and the brown "itinerario napoleonico"
    # sign, on a grey pole 30 cm out from the striped house's corner, facing south-east
    SX, SZ = 3322.35, -713.65
    rot_s = math.radians(45)
    sign = [trimesh.creation.cylinder(radius=0.03, height=3.0, sections=8).apply_translation((0, 1.5, 0))]
    disc = trimesh.creation.cylinder(radius=0.3, height=0.02, sections=24)
    disc.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, (1, 0, 0))); disc.apply_translation((0, 2.7, 0.05))
    B.add(grey, place(B, trimesh.util.concatenate(sign), SX, SZ, F, y0, rot_s))
    B.add(M(B, "sign_red", "#c8202a", 0.5), place(B, disc, SX, SZ, F, y0, rot_s))
    inner = trimesh.creation.cylinder(radius=0.24, height=0.022, sections=24)
    inner.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, (1, 0, 0))); inner.apply_translation((0, 2.7, 0.052))
    B.add(M(B, "sign_blue", "#1f4fa0", 0.5), place(B, inner, SX, SZ, F, y0, rot_s))
    bar = trimesh.creation.box((0.07, 0.48, 0.024)); bar.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 4, (0, 0, 1)))
    bar.apply_translation((0, 2.7, 0.064))
    B.add(M(B, "sign_red", "#c8202a", 0.5), place(B, bar, SX, SZ, F, y0, rot_s))
    plate = trimesh.creation.box((0.42, 0.2, 0.02)).apply_translation((0, 2.25, 0.05))
    B.add(white, place(B, plate, SX, SZ, F, y0, rot_s))
    brown = trimesh.creation.box((0.75, 0.26, 0.02)).apply_translation((0.1, 1.92, 0.05))
    B.add(M(B, "sign_brown", "#3b3a2e", 0.6), place(B, brown, SX, SZ, F, y0, rot_s))

    write("archiotto_arredi", B, {
        "name": "The Archiotto: chairs, fountain, planters, yuccas, lanterns and signs",
        "x": F.x, "z": F.z, "y": y0, "yaw": 0.0, "collide": collide,
        "sources": [
            {"photo": SRC + " (IMG_4236, 4237, 4239, 4241-4243, 4247)", "note": "objects as photographed; positions from the "
             "photos against the house fronts (medium, about 0.5 m); sizes estimated (chairs, pots, fountain about 1.2 m)"},
            DTM],
    })


def bunting():
    """strings of small cloth flags across Vico II Eleonora d'Arborea, the lane east of the landing (IMG_4241, 4244):
    a festive decoration that may change"""
    F = Frame(3336.0, -730.0, 0.0)
    y0 = round(ground(F.x, F.z), 2)
    B = Builder()
    cols = ["#2f6fc0", "#d23a2e", "#f2c230", "#f0efe8", "#e9852c", "#3a9a5a", "#e27fa6", "#7d4fb0"]
    mats = [B.material(f"flag{i}", mat(f"flag{i}", hexrgb(c), 0.9, double=True)) for i, c in enumerate(cols)]
    cord = M(B, "cord", "#d8d4c8", 0.9)
    rnd = random.Random(5)
    # the lane: south edge the grey-green house (3327.7, -723.6)-(3336.0, -727.8)-(3346.5, -733.7), north edge the
    # palazzo (3326.9, -727.9)-(3334.5, -731.3)-(3344.5, -737.2)
    south = [(3327.7, -723.6), (3336.0, -727.8), (3346.5, -733.7)]
    north = [(3326.9, -727.9), (3334.5, -731.3), (3344.5, -737.2)]

    def along(line, t):
        L = [math.dist(a, b) for a, b in zip(line[:-1], line[1:])]
        t *= sum(L)
        for (a, b), l in zip(zip(line[:-1], line[1:]), L):
            if t <= l:
                return (a[0] + (b[0] - a[0]) * t / l, a[1] + (b[1] - a[1]) * t / l)
            t -= l
        return line[-1]
    k = 0
    for i, t in enumerate(np.linspace(0.18, 0.95, 7)):
        a = along(south, t); b = along(north, min(1.0, t + (0.05 if i % 2 else -0.04)))
        ya, yb = ground(*a) + 4.6 - y0, ground(*b) + 4.8 - y0
        pa, pb = np.array([*F.local(*a)]), np.array([*F.local(*b)])
        L = float(np.linalg.norm(pb - pa)); dirv = (pb - pa) / L
        N = int(L / 0.42)
        pts = []
        for j in range(N + 1):
            s = j / N
            p = pa + (pb - pa) * s
            y = ya + (yb - ya) * s - 0.45 * 4 * s * (1 - s)
            pts.append((p[0], y, p[1]))
        for (xa, ya_, za), (xb, yb_, zb) in zip(pts[:-1], pts[1:]):
            seg = trimesh.creation.box((math.dist((xa, ya_, za), (xb, yb_, zb)), 0.008, 0.008))
            d = np.array([xb - xa, yb_ - ya_, zb - za]); seg.apply_transform(trimesh.geometry.align_vectors((1, 0, 0), d / np.linalg.norm(d)))
            seg.apply_translation(((xa + xb) / 2, (ya_ + yb_) / 2, (za + zb) / 2))
            B.add(cord, seg)
            # a flag hanging under the cord: 30 cm wide, 36 cm high, a little narrower at the bottom
            cx, cy, cz = (xa + xb) / 2, (ya_ + yb_) / 2, (za + zb) / 2
            hw = 0.15
            p0 = (cx - dirv[0] * hw, cy, cz - dirv[1] * hw); p1 = (cx + dirv[0] * hw, cy, cz + dirv[1] * hw)
            p2 = (cx + dirv[0] * hw * 0.8, cy - 0.36, cz + dirv[1] * hw * 0.8); p3 = (cx - dirv[0] * hw * 0.8, cy - 0.36, cz - dirv[1] * hw * 0.8)
            B.quad(mats[rnd.randrange(len(mats))], p3, p2, p1, p0)
            k += 1
    write("archiotto_bandierine", B, {
        "name": "Vico II Eleonora d'Arborea: strings of flags across the lane (decoration, may change)",
        "x": F.x, "z": F.z, "y": y0, "yaw": 0.0,
        "sources": [{"photo": SRC + " (IMG_4241, 4244)", "note": f"{k} flags on 7 strings at 4.5-5 m, colours as photographed; "
                     "a decoration that may be taken down (low confidence)"}],
    })


if __name__ == "__main__":
    arch_and_upper_flight()
    lower_flight()
    furniture()
    bunting()
