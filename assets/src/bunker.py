"""The Bunker brewpub building, Piazza della Repubblica 21-24, Carloforte, with its dehors.

Reference: the owner's photos IMG_4160-4169 (December 2026): two-storey row house in rough pebble-dash
plaster (close-up IMG_4160 used as texture), whiter ground floor with a thin salmon line at the plinth,
ochre string course and cornice, four French windows with moulded ochre surrounds and pierced terracotta
balustrades; n. 24 wrought-iron gate, n. 23 weathered plank door in a salmon frame, notice case, downpipe,
n. 22 green double door with diamond lights; on Via Don Nicolo Segni the brewpub glass door, menu board and
awning. Black steel pergola with louvred roof, slatted wooden screens, bar counter, tall tables, signs and
black planters with weeping figs. Outline from the 2008 LiDAR (add_repubblica_bunker), sizes from the photos.

Model frame: x along the front from the west corner (Via Segni) to the east corner (palazzo n. 42), front on
z = 0 facing -z (the square), y up. Run: python assets/src/bunker.py -> assets/models/bunker/model.glb
"""
import math
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image
from trimesh.visual.material import PBRMaterial

import library as L
from phototex import rectify

OUT = Path(__file__).resolve().parent.parent / "models" / "bunker"
TEX = Image.open(OUT / "intonaco.png")
TEX_UP = Image.open(OUT / "intonaco_sopra.jpg")   # the same plaster at facade scale, with the rain streaks
T = 0.6   # metres per repeat of the plaster texture


def mat(name, rgb, rough=0.85, metal=0.0, tex=None, double=False):
    kw = dict(name=name, baseColorFactor=[*rgb, 255], metallicFactor=metal, roughnessFactor=rough, doubleSided=double)
    if tex is not None:
        kw["baseColorTexture"] = tex
    return PBRMaterial(**kw)


MATS = {
    "plaster_ground": mat("plaster_ground", (255, 242, 232), tex=TEX),
    "plaster_upper": mat("plaster_upper", (250, 220, 196), tex=TEX_UP),
    "moulding": mat("moulding", (184, 128, 88), 0.9),
    "salmon": mat("salmon", (178, 110, 88), 0.9),
    "door_frame": mat("door_frame", (140, 90, 64), 0.85),
    "wood_grey": mat("wood_grey", (150, 146, 136), 0.9),
    "green_door": mat("green_door", (31, 60, 47), 0.6),
    "iron": mat("iron", (28, 28, 28), 0.5, 0.5),
    "glass": mat("glass", (40, 50, 56), 0.15, 0.3),
    "pvc": mat("pvc", (242, 242, 238), 0.4),
    "terracotta": mat("terracotta", (199, 146, 112), 0.9),
    "roof": mat("roof", (166, 90, 65), 0.85),
    "solar": mat("solar", (28, 40, 58), 0.25, 0.4),
    "pipe": mat("pipe", (104, 74, 62), 0.6),
    "marble": mat("marble", (232, 229, 223), 0.5),
    "lamp_grey": mat("lamp_grey", (160, 166, 168), 0.4, 0.6),
    "steel": mat("steel", (30, 31, 33), 0.5, 0.5),
    "canvas": mat("canvas", (64, 66, 68), 0.9, double=True),
    "slats": mat("slats", (255, 255, 255), 0.75, tex=rectify("ecf4fed2-image.jpg", [(580, 1338), (831, 1353), (831, 1366), (580, 1351)], 0.6, 0.6, 600)),
    "planter": mat("planter", (34, 34, 36), 0.8),
    "sign_white": mat("sign_white", (240, 238, 232), 0.7),
    "sign_red": mat("sign_red", (122, 29, 34), 0.7),
    "foliage": mat("foliage", (62, 96, 50), 0.85),
    "foliage_light": mat("foliage_light", (112, 140, 62), 0.85),
    "wood_light": mat("wood_light", (168, 124, 84), 0.75),
}


# ---------------------------------------------------------------- photo textures (owner's photos IMG_4160-4169)
from phototex import rectify
P68, P69, P63, P62, P66 = "10b71995-image.jpg", "cd80d1a2-image.jpg", "3712cb46-image.jpg", "f8132370-image.jpg", "ecf4fed2-image.jpg"
PHOTOS = {   # name: (photo, corners TL TR BR BL in photo pixels, width m, height m)
    "door23": (P68, [(653, 1300), (885, 1300), (885, 1986), (653, 1986)], 0.64, 2.35),
    "door22": (P68, [(1445, 1320), (1839, 1320), (1839, 2009), (1445, 2009)], 1.3, 2.43),
    "gate24": (P69, [(415, 1304), (744, 1298), (740, 1942), (412, 1946)], 1.65, 2.75),
    "win_curtain": (P69, [(460, 600), (705, 590), (705, 1160), (460, 1170)], 1.06, 2.4),
    "win_mid": (P68, [(651, 464), (960, 464), (960, 1130), (651, 1130)], 1.06, 2.4),
    "win_right": (P68, [(1395, 429), (1752, 429), (1752, 1086), (1395, 1086)], 1.06, 2.4),
    "win_segni": (P62, [(966, 506), (1352, 518), (1356, 1279), (962, 1265)], 1.06, 2.4),
    "meter": (P69, [(773, 1762), (923, 1762), (923, 1903), (773, 1903)], 0.5, 0.5),
    "notice": (P69, [(1561, 1333), (1658, 1333), (1658, 1677), (1561, 1677)], 0.46, 1.01),
    "sign_bunker": (P63, [(923, 1716), (1171, 1716), (1171, 1984), (923, 1984)], 0.8, 0.86),
    "brewpub_door": (P62, [(1169, 1638), (1484, 1638), (1488, 2425), (1175, 2425)], 0.94, 2.37),
    "menu": (P62, [(628, 1725), (941, 1725), (931, 2197), (609, 2193)], 1.0, 1.4),
    "burger": (P62, [(1613, 1687), (1778, 1687), (1778, 1865), (1613, 1865)], 0.4, 0.45),
    "wood": (P66, [(580, 1333), (831, 1352), (831, 1546), (580, 1527)], 0.6, 0.6),
}


def photo_mat(name):
    photo, quad, wm, hm = PHOTOS[name]
    img = rectify(photo, quad, wm, hm, px_per_m=500, max_px=1024)
    MATS[name] = PBRMaterial(name=name, baseColorTexture=img, baseColorFactor=[255, 255, 255, 255], metallicFactor=0.0,
                             roughnessFactor=0.55)
    return name


def photo_plane(w, name, s0, s1, y0, y1, d=0.0):
    """Front-facing quad on wall w with the rectified photo `name` (uv 0..1)."""
    if name not in MATS:
        photo_mat(name)
    V = np.array([(s0, y0, d), (s1, y0, d), (s1, y1, d), (s0, y1, d)])
    me = trimesh.Trimesh(V, np.array([(0, 1, 2), (0, 2, 3)]), process=False)
    if me.face_normals[0][2] < 0:
        me.invert()
    me._uv = np.array([(0, 0), (1, 0), (1, 1), (0, 1)])
    return name, w.put(me)


class Model:
    def __init__(self):
        self.parts = {}

    def add(self, m, *meshes):
        self.parts.setdefault(m, []).extend(meshes)

    def save(self, path):
        scene = trimesh.Scene()
        tris = 0
        for name, meshes in self.parts.items():
            V, F, UV, n = [], [], [], 0
            for me in meshes:
                V.append(np.asarray(me.vertices)); F.append(np.asarray(me.faces) + n)
                uv = getattr(me, "_uv", None)
                UV.append(uv if uv is not None else np.zeros((len(me.vertices), 2)))
                n += len(me.vertices)
            mesh = trimesh.Trimesh(np.vstack(V), np.vstack(F), process=False)
            mesh.visual = trimesh.visual.TextureVisuals(uv=np.vstack(UV), material=MATS[name])
            scene.add_geometry(mesh, node_name=name, geom_name=name)
            tris += len(mesh.faces)
        path.write_bytes(scene.export(file_type="glb"))
        lo, hi = scene.bounds
        return tris, [round(float(v), 2) for v in hi - lo]


def bx(x0, x1, y0, y1, z0, z1, tile=(T, T), vtop=None):
    """Axis-aligned box with its own vertices per face and planar UVs in metres / T (for the plaster)."""
    x0, x1 = sorted((x0, x1)); y0, y1 = sorted((y0, y1)); z0, z1 = sorted((z0, z1))
    faces = [  # (4 corners), uv axes
        ([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)], (0, 1)),
        ([(x1, y0, z1), (x0, y0, z1), (x0, y1, z1), (x1, y1, z1)], (0, 1)),
        ([(x0, y0, z1), (x0, y0, z0), (x0, y1, z0), (x0, y1, z1)], (2, 1)),
        ([(x1, y0, z0), (x1, y0, z1), (x1, y1, z1), (x1, y1, z0)], (2, 1)),
        ([(x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)], (0, 2)),
        ([(x0, y0, z1), (x1, y0, z1), (x1, y0, z0), (x0, y0, z0)], (0, 2)),
    ]
    V, F, UV = [], [], []
    for corners, (a, b) in faces:
        k = len(V)
        V += corners
        if vtop is None:
            UV += [(c[a] / tile[0], c[b] / tile[1]) for c in corners]
        else:                                   # facade texture: v measured down from the cornice
            UV += [(c[a] / tile[0], (vtop - c[1]) / tile[1] if b == 1 else c[b] / tile[1]) for c in corners]
        F += [(k, k + 1, k + 2), (k, k + 2, k + 3)]
    m = trimesh.Trimesh(np.array(V), np.array(F), process=False)
    m.fix_normals()
    m._uv = np.array(UV)
    return m


class Wall:
    """Local frame on a wall: s along it from p0, y up, d out of the wall."""
    def __init__(self, p0, p1):
        self.p0 = np.array(p0, float)
        u = np.array(p1, float) - self.p0
        self.len = float(np.linalg.norm(u))
        self.u = u / self.len
        self.n = np.array([self.u[1], -self.u[0]])     # outward for a clockwise-from-above outline (front: -z)
        ang = math.atan2(self.u[1], self.u[0])
        self.M = np.eye(4)
        self.M[:3, :3] = [[self.u[0], 0, self.n[0]], [0, 1, 0], [self.u[1], 0, self.n[1]]]
        self.M[0, 3], self.M[2, 3] = self.p0

    def put(self, mesh):
        uv = getattr(mesh, "_uv", None)
        mesh.apply_transform(self.M)
        if uv is not None:
            mesh._uv = uv
        return mesh

    def box(self, s0, s1, y0, y1, d0, d1, **kw):
        return self.put(bx(s0, s1, y0, y1, d0, d1, **kw))


FP = [(0.0, 0.0), (17.37, 0.0), (17.6, 13.1), (0.63, 16.09)]   # west, east corners on the square, then the back
H_GF, H_TOP = 4.05, 7.75


def walls(m):
    for i in range(4):
        a, b = FP[i], FP[(i + 1) % 4]
        w = Wall(a, b)
        # wall slabs, 0.4 m thick, inside the outline (outward normal +d)
        m.add("plaster_ground", w.box(0, w.len, 0, H_GF, -0.4, 0.0))
        m.add("plaster_upper", w.box(0, w.len, H_GF, H_TOP + 0.5, -0.4, 0.0, tile=(6.0, 4.0), vtop=H_TOP))
        # string course and cornice (ochre, weathered)
        m.add("moulding", w.box(-0.1, w.len + 0.1, 4.0, 4.24, 0.0, 0.09))
        m.add("moulding", w.box(-0.15, w.len + 0.15, H_TOP, H_TOP + 0.22, 0.0, 0.16))
        m.add("moulding", w.box(-0.3, w.len + 0.3, H_TOP + 0.22, H_TOP + 0.5, 0.0, 0.36))


def roof(m):
    """Hipped tiled roof with the solar panels seen on the orthophoto (front slope)."""
    y0, y1 = H_TOP + 0.5, 10.4
    e = [(-0.3, -0.3), (17.7, -0.3), (17.9, 13.4), (0.4, 16.4)]
    r0, r1 = (7.4, 7.3), (10.4, 6.9)
    V = [(x, y0, z) for x, z in e] + [(r0[0], y1, r0[1]), (r1[0], y1, r1[1])]
    F = [(0, 4, 1), (1, 4, 5), (1, 5, 2), (2, 5, 4), (2, 4, 3), (3, 4, 0)]
    me = trimesh.Trimesh(np.array(V), np.array(F), process=False)
    me.fix_normals()
    if me.face_normals[:, 1].mean() < 0:
        me.invert()
    m.add("roof", me)
    # panels on the front slope: plane through e0, e1, r0
    p0, p1, p2 = (np.array(V[i], float) for i in (0, 1, 4))
    nrm = np.cross(p1 - p0, p2 - p0); nrm /= np.linalg.norm(nrm)
    yat = lambda x, z: p0[1] - (nrm[0] * (x - p0[0]) + nrm[2] * (z - p0[2])) / nrm[1]
    for i in range(10):
        for j in range(3):
            x0, z0 = 4.6 + i * 0.92, 1.6 + j * 1.75
            q = [(x0, z0), (x0 + 0.86, z0), (x0 + 0.86, z0 + 1.65), (x0, z0 + 1.65)]
            pv = [(x, yat(x, z) + 0.08, z) for x, z in q]
            pm = trimesh.Trimesh(np.array(pv), np.array([(0, 2, 1), (0, 3, 2)]), process=False)
            if pm.face_normals[:, 1].mean() < 0:
                pm.invert()
            m.add("solar", pm)


def window(m, w, c, photo="win_mid"):
    """French window: moulded ochre surround, the real window and balustrade from the photo, a shallow reveal."""
    hw = 0.53
    m.add("moulding", w.box(c - hw - 0.25, c - hw, 4.2, 6.95, 0, 0.07), w.box(c + hw, c + hw + 0.25, 4.2, 6.95, 0, 0.07),
          w.box(c - hw - 0.3, c + hw + 0.3, 6.7, 7.0, 0, 0.1), w.box(c - hw - 0.1, c + hw + 0.1, 4.2, 4.3, 0, 0.12))
    m.add(*photo_plane(w, photo, c - hw, c + hw, 4.3, 6.7, 0.008))


def front(m):
    w = Wall(FP[0], FP[1])          # outward normal is -z, the square
    for c, ph in ((4.6, "win_right"), (8.6, "win_right"), (12.5, "win_mid"), (16.1, "win_curtain")):
        window(m, w, c, ph)
    # thin salmon line at the plinth, between the doors
    for s0, s1 in ((0.0, 7.75), (9.45, 11.95), (13.15, 15.3), (17.0, 17.37)):
        m.add("salmon", w.box(s0, s1, 0.53, 0.57, 0, 0.012))
    # n. 22: green double door with diamond lights in a brown frame
    m.add("door_frame", w.box(7.75, 7.95, 0, 2.65, 0, 0.05), w.box(9.25, 9.45, 0, 2.65, 0, 0.05), w.box(7.75, 9.45, 2.45, 2.65, 0, 0.05))
    m.add(*photo_plane(w, "door22", 7.95, 9.25, 0.02, 2.45, 0.008))
    m.add("marble", w.box(7.75, 9.45, 0, 0.04, 0, 0.25))
    # notice case and downpipe
    m.add("pvc", w.box(10.15, 10.75, 1.0, 2.15, 0, 0.06))
    m.add(*photo_plane(w, "notice", 10.2, 10.7, 1.05, 2.1, 0.062))
    p = L.tube([(11.3, 0.1, 0.08), (11.3, 7.6, 0.08)], 0.045, 8); m.add("pipe", w.put(p))
    f = L.lathe([(0.05, 7.6), (0.16, 7.75), (0.0, 7.76)], seg=10, cap_bottom=False); f.apply_translation((11.3, 0, 0.12)); m.add("lamp_grey", w.put(f))
    # n. 23: weathered plank door in a salmon frame, marble step
    m.add("salmon", w.box(11.95, 12.18, 0, 2.62, 0, 0.04), w.box(12.82, 13.05, 0, 2.62, 0, 0.04), w.box(11.95, 13.05, 2.4, 2.62, 0, 0.04))
    m.add(*photo_plane(w, "door23", 12.18, 12.82, 0.05, 2.4, 0.008))
    m.add("marble", w.box(11.95, 13.05, 0, 0.05, 0, 0.25))
    m.add("pvc", w.box(13.35, 13.85, 0.12, 0.62, 0, 0.05))       # meter box
    m.add(*photo_plane(w, "meter", 13.35, 13.85, 0.12, 0.62, 0.052))
    # n. 24: wrought-iron gate with scrolls
    m.add("salmon", w.box(15.15, 15.3, 0, 2.8, 0, 0.03), w.box(16.95, 17.1, 0, 2.8, 0, 0.03))
    m.add(*photo_plane(w, "gate24", 15.3, 16.95, 0.02, 2.75, 0.008))
    # small cone lamps over the doors
    for s, y in ((14.6, 3.55), (11.75, 3.6)):
        m.add("iron", w.box(s - 0.02, s + 0.02, y, y + 0.35, 0, 0.42))
        cone = L.lathe([(0.0, 0.18), (0.05, 0.18), (0.23, 0.0), (0.21, -0.01), (0.0, 0.12)], seg=16)
        cone.apply_translation((s, y - 0.05, 0.42)); m.add("lamp_grey", w.put(cone))


def west(m):
    w = Wall(FP[3], FP[0])          # along Via Segni, from the back to the front corner; outward = west
    Lw = w.len
    sf = lambda d: Lw - d           # distance d from the front corner
    for d in (2.4, 7.4, 12.4):
        window(m, w, sf(d), "win_segni")
    m.add("plaster_ground", w.box(0, Lw, 0, 0.9, 0, 0.03))      # raised plinth band
    # brewpub glass door and menu board under a dark awning
    a, b = sf(3.15), sf(2.05)
    m.add(*photo_plane(w, "brewpub_door", min(a, b), max(a, b), 0.02, 2.4, -0.03))
    m.add("iron", w.box(min(sf(1.75), sf(0.75)), max(sf(1.75), sf(0.75)), 0.9, 2.4, 0, 0.03))
    m.add(*photo_plane(w, "menu", min(sf(1.75), sf(0.75)), max(sf(1.75), sf(0.75)), 0.95, 2.35, 0.032))
    m.add(*photo_plane(w, "burger", min(sf(0.45), sf(0.05)), max(sf(0.45), sf(0.05)), 1.95, 2.4, 0.01))
    aw = trimesh.Trimesh(np.array([(sf(3.4), 3.0, 0.02), (sf(0.4), 3.0, 0.02), (sf(0.4), 2.75, 0.85), (sf(3.4), 2.75, 0.85)]),
                         np.array([(0, 1, 2), (0, 2, 3)]), process=False)
    m.add("canvas", w.put(aw), w.box(sf(3.4), sf(0.4), 2.5, 2.75, 0.82, 0.86))
    m.add("iron", w.put(L.tube([(sf(0.4), 3.0, 0.03), (sf(3.4), 3.0, 0.03)], 0.05, 8)))


def pergola(m):
    """Black steel pergola in front of the west part of the facade, 6.6 x 4.1 m, louvred roof."""
    X0, X1, Z0, Z1, H = -0.5, 6.1, -0.15, -4.25, 2.65
    for x in (X0, 2.8, X1):
        for z in (Z0, Z1):
            m.add("steel", bx(x - 0.06, x + 0.06, 0, H, z - 0.06, z + 0.06))
    m.add("steel", bx(X0 - 0.06, X1 + 0.06, H - 0.22, H, Z1 - 0.06, Z1 + 0.06), bx(X0 - 0.06, X1 + 0.06, H - 0.22, H, Z0 - 0.06, Z0 + 0.06),
          bx(X0 - 0.06, X0 + 0.06, H - 0.22, H, Z1, Z0), bx(X1 - 0.06, X1 + 0.06, H - 0.22, H, Z1, Z0))
    x = X0 + 0.15
    while x < X1:
        m.add("steel", bx(x, x + 0.12, H - 0.08, H - 0.03, Z1, Z0)); x += 0.2
    m.add("canvas", bx(X0 - 0.1, X1 + 0.1, H - 0.05, H + 0.12, Z1 - 0.2, Z1 - 0.06))       # rolled awning
    m.add("canvas", bx(X0 - 0.2, X0 - 0.06, H - 0.05, H + 0.12, Z1, Z0))
    # slatted screens: east side full depth, front east half
    for k in range(9):
        y = 0.35 + k * 0.16
        m.add("slats", bx(X1 - 0.03, X1 + 0.03, y, y + 0.09, Z1 + 0.1, Z0 - 0.3))
    # bar counter with dark mesh panel above, wooden slat cabinet, signs
    m.add("slats", bx(0.8, 4.6, 0, 1.1, -1.0, -1.55))
    m.add("glass", bx(0.8, 4.6, 1.1, 2.15, -1.2, -1.24))
    sg = Wall((4.75, -1.34), (5.55, -1.34))
    m.add("sign_white", bx(4.75, 5.55, 0.4, 1.3, -1.3, -1.33))
    m.add(*photo_plane(sg, "sign_bunker", 0.0, 0.8, 0.42, 1.28, 0.0))
    m.add("sign_red", bx(-0.35, 0.15, 0.4, 2.3, -3.9, -3.94)); m.add("sign_white", bx(-0.28, 0.08, 1.75, 2.2, -3.94, -3.95))
    for tx in (1.9, 3.0):                                     # tall wooden tables with stools
        m.add("wood_light", bx(tx - 0.35, tx + 0.35, 1.0, 1.05, -2.25, -2.95))
        for lx in (tx - 0.3, tx + 0.3):
            for lz in (-2.3, -2.9):
                m.add("wood_light", bx(lx - 0.025, lx + 0.025, 0, 1.0, lz - 0.025, lz + 0.025))
        for sx in (tx - 0.25, tx + 0.25):
            m.add("wood_light", bx(sx - 0.17, sx + 0.17, 0.72, 0.76, -3.15, -3.45))
            for lx in (sx - 0.14, sx + 0.14):
                m.add("wood_light", bx(lx - 0.02, lx + 0.02, 0, 0.72, -3.2, -3.24))


LEAVES = Image.open(Path(__file__).resolve().parents[2] / "client/public/textures/ficus_foglie.png")
MATS["leaves"] = PBRMaterial(name="leaves", baseColorTexture=LEAVES, baseColorFactor=[235, 245, 215, 255], metallicFactor=0.0,
                             roughnessFactor=0.7, alphaMode="MASK", alphaCutoff=0.45, doubleSided=True)


def leaf_cards(m, cx, cy, cz, r, n, seed):
    """Crown of crossed cards textured with real leaf clusters (owner's photo IMG_4163)."""
    rng = np.random.default_rng(seed)
    for _ in range(n):
        c = np.array([cx, cy, cz]) + rng.normal(0, 1, 3) * [r * 0.45, r * 0.4, r * 0.45]
        a, t = rng.uniform(0, math.pi), rng.uniform(-0.5, 0.5)
        sz = r * rng.uniform(0.7, 1.0)
        u = np.array([math.cos(a), 0, math.sin(a)]) * sz / 2
        v = np.array([-math.sin(a) * math.sin(t), math.cos(t), math.cos(a) * math.sin(t)]) * sz / 2
        V = np.array([c - u - v, c + u - v, c + u + v, c - u + v])
        me = trimesh.Trimesh(V, np.array([(0, 1, 2), (0, 2, 3)]), process=False)
        me._uv = np.array([(0, 0), (1, 0), (1, 1), (0, 1)])
        m.add("leaves", me)


def planters(m):
    """Black wooden planters with weeping figs and oleander (photos 4163-4167)."""
    def box_planter(cx, cz, w, d, rot=0.0):
        for k in range(4):
            y = k * 0.13
            m.add("planter", bx(cx - w / 2, cx + w / 2, y, y + 0.11, cz - d / 2, cz + d / 2))
    def fig(cx, cz, h, seed, mat="foliage_light"):
        for k in range(3):                      # weeping fig: three thin intertwined stems
            o = 0.04 * (k - 1)
            m.add("wood_light", L.tube([(cx + o, 0.5, cz), (cx - o, h * 0.45, cz + 0.02), (cx + o + 0.06, h * 0.8, cz - 0.02)], 0.018, 5))
        leaf_cards(m, cx + 0.05, h * 0.78, cz, 0.75 if h > 2 else 0.55, 22 if h > 2 else 12, seed)
    for cx, h in ((0.55, 2.6), (1.7, 1.3), (4.7, 2.8)):
        box_planter(cx, -4.55, 1.0, 0.5)
        fig(cx, -4.55, h, int(cx * 10))
    box_planter(5.9, -4.55, 0.9, 0.5)
    for cz in (-0.55, -1.5):
        box_planter(6.65, cz, 0.5, 0.85)
    fig(6.65, -0.7, 2.7, 7, "foliage")


def build():
    m = Model()
    walls(m); roof(m); front(m); west(m); pergola(m); planters(m)
    return m


if __name__ == "__main__":
    tris, size = build().save(OUT / "model.glb")
    print(tris, "triangles", size)
