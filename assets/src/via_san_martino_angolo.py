"""Via San Martino at Via Garibaldi: the yellow corner house with the grey base (the Via Garibaldi front is no. 61),
in the style of the Via XX Settembre houses (assets/src/via_xx_settembre.py, whose builder and parts it uses). It
replaces the thin facade of 7 December (POR-YEL of assets/src/houses/solferino.json: 5.3 m of front, plain sides, the
rest of the block left to the generator).

What the photos show (own, reference/to-generate-3d-models/archiotto-via-portcile-via-garibaldi, IMG_4267, 4269, 4278,
each turned into a true front view with assets/src/vprect.py and read on it):
- Via Garibaldi (south), 11.4 m (IMG_4278): a grey rough-cast ground floor (the tall base of the town: 3.3 m) under a
  thin white string course, then two yellow floors with the same three axes: a French window with a balcony (left),
  a window (middle), a French window with a balcony (right); dark green shutters on the first floor, teal on the
  second; the balconies are grey slabs on three white scrolled corbels with a wavy iron railing; a white moulded
  cornice and a parapet; on the ground floor a window with two white louvred leaves, the white glazed double door of
  no. 61, a window with one white louvred leaf folded open on a brown pane, a downpipe and a meter box at the east
  end, an iron wall lantern on a scrolled bracket by the second axis.
- The south-east end is a lower wing (LiDAR 8 m): 1.4 m of the Via Garibaldi front and the whole east face
  (IMG_4267, left): the old double door in a stone architrave under a brick arch ornament, the plate VIA SAN MARTINO, a
  French window on a balcony (the same wavy railing) and a plain attic with a flat cap under which a white string course
  runs. The tall block rises behind it.
- Via San Martino (north-east, 10.8 m, on a diagonal): the corner part (3 m) has a lower ground floor with the green
  double door no. 2 and a high small window; then the base steps up (3.5 m under the first floor), with an arched
  window with brown louvres under a fan, a window with brown shutters over it, a window with dark green shutters on
  the second floor, a brown door under a fan lunette (IMG_4269), and two long balconies, one on each floor, on five
  corbels with an iron railing of scrolls (a brown French window on the first, a dark green one on the second); a
  yellow downpipe under the first balcony, a red-brown one at the north end, another marble-framed door by it.
  The street climbs 1.4 m along this face: the ground-floor openings stand on it where each is.
- Prolonged north-west (owner, 2026-12-19, a red outline on a view from above): the diagonal wall goes on from the
  tip of the old block to meet the straight line of the west wall, filling the triangle where the generator had left
  a small residual building. That piece is a lower house of its own (LiDAR 6.5-8 m over the street, top 9.0 over the
  lowest street), in the same yellow with a base of grey, two doors and its windows.
- The block west of it (from x 3303 to the next building of the world, the ochre one whose east wall is at 3285, and
  from Via Garibaldi to 3309.5 m north) was only the orthophoto on the ground: the world has no building there (the
  LiDAR shows 8-13 m roofs). It is built as four plain volumes that step up with
  the street (9.1 to 13.0 m over the lowest street), flat roofs, light yellow, a regular rhythm of windows
  on the two fronts that face a street (Via Garibaldi and the diagonal wall) and plain walls elsewhere: the simple
  kind of building most of the town is made of.
- The north and west walls of the house itself are party walls (the photos do not show them): plain yellow plaster.

Heights: LiDAR 2008 (Regione Sardegna, DSM - DTM 1 m): the block is 11.0-11.4 m, the wing 8.0 m; the cornice and
parapet are fitted to that (top 11.0 over the lowest street) and the floors and openings to the front views.
The plan: the LiDAR roof edges (the south wall at z -687.8, the east wall at x 3316.1, the diagonal wall from the
corner to the north tip, the steps of the west wall) and the DBGT block outline of the published world.

Run: .venv/bin/python assets/src/via_san_martino_angolo.py (writes assets/models/via_san_martino_angolo/)
"""
from __future__ import annotations

import importlib.util
import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw
from shapely.geometry import Polygon
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = ROOT / "assets" / "models" / "via_san_martino_angolo"


def _private_vx():
    """a copy of the Via XX Settembre module of its own: its atlas slots are redefined below, and the two models of
    Via XX Settembre (and the Centro Caritas house) must not see that"""
    spec = importlib.util.spec_from_file_location("vx_san_martino", HERE / "via_xx_settembre.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules["vx_san_martino"] = mod
    spec.loader.exec_module(mod)
    return mod


vx = _private_vx()
T = vx.T

ORIGIN = (3310.0, -694.0)
Y0 = 2.40             # the street at the south-east corner, the lowest: the model's foot
TOP = 11.0            # the parapet's top (LiDAR 11.0-11.4 over the street), above Y0
EAVE, PARAPET = 10.4, 0.6
WING_TOP, WING_EAVE = 8.0, 7.6


def to_model(p):
    return (p[0] - ORIGIN[0], p[1] - ORIGIN[1])


# ------------------------------------------------------------------------------------------------- plan (world x, z)
SW0, S1, A = (3303.3, -687.8), (3314.7, -687.8), (3316.1, -687.8)
B = (3316.1, -691.7)
F = (3308.92, -699.77)                                   # the north tip of the diagonal
N1, N2, N3 = (3304.7, -699.77), (3304.7, -693.6), (3303.3, -693.6)
WING = [S1, A, B, (S1[0], B[1])]
TALL = [SW0, S1, (S1[0], B[1]), B, F, N1, N2, N3]
TIP = (3303.3, -706.1)                                   # the diagonal wall meets the west wall's straight line
EXT = [F, TIP, N3, N2, N1]                               # the lower house that prolongs it
EXT_EAVE, EXT_PARAPET = 8.6, 0.4
EXT_TOP = EXT_EAVE + EXT_PARAPET
# the light yellow block between the house and the next building of the world (the ochre one, whose east wall is at
# x 3285.1): four volumes from the LiDAR roof edges that step with the street, tops over Y0 from the roofs' median
# heights (12.9, 9.1, 11.3 and 13.0)
ADJ_X0 = 3285.1
ADJ_Z1 = [(ADJ_X0, -688.0), (3294.0, -688.0), (3294.0, -704.0), (3290.0, -704.0), (3290.0, -700.5), (ADJ_X0, -700.5)]
ADJ_Z2 = [(3294.0, -688.0), (3303.3, -688.0), (3303.3, -697.0), (3294.0, -697.0)]
ADJ_Z3 = [(3294.0, -697.0), (3303.3, -697.0), (3303.3, -704.0), (3294.0, -704.0)]
ADJ_Z4 = [(3290.0, -704.0), (3303.3, -704.0), TIP, (3300.3, -709.5), (3290.0, -709.5)]
ADJ_EAVE = (12.5, 8.75, 10.95, 12.65)
ADJ_PARAPET = 0.4
_L = math.hypot(F[0] - B[0], F[1] - B[1])
U = ((F[0] - B[0]) / _L, (F[1] - B[1]) / _L)             # along Via San Martino, from the corner to the tip
S_STEP = 2.7                                             # where the ground floor steps up, from the corner
_LT = math.hypot(TIP[0] - B[0], TIP[1] - B[1])           # the whole diagonal wall, from the corner to the tip
_UT = ((TIP[0] - B[0]) / _LT, (TIP[1] - B[1]) / _LT)


def diag(s):
    return (B[0] + _UT[0] * s, B[1] + _UT[1] * s)


def along(s):
    return (B[0] + U[0] * s, B[1] + U[1] * s)


def hide_boxes():
    """What the client hides of the generated block until the next world release carves it out (model frame, at most
    16 boxes). The old block's walls and the facade-detail mesh of its fronts stand ON the lines of my walls, so a box
    inside the plan never takes them (a triangle is hidden when its centroid is in a box): along the diagonal wall
    boxes straddle the line, the south and west walls get boxes that reach 0.3 m past them."""
    ox, oz = ORIGIN
    boxes = [
        (3303.4, -691.7, 3316.0, -687.5),            # the south wall (z -687.8) and the first floor's inside
        (3303.4, -695.6, 3312.4, -691.7),            # inside, and the old west wall (x 3303.8-3306.7)
        (3304.8, -697.6, 3310.8, -695.6), (3304.8, -699.6, 3309.0, -697.6),
        (3305.4, -702.0, 3307.1, -699.7), (3305.3, -703.3, 3305.7, -702.0),      # the old residual triangle
    ]
    n = math.ceil(_LT / 2.4)
    for k in range(n):
        (xa, za), (xb, zb) = diag(k * 2.4), diag(min((k + 1) * 2.4, _LT))
        boxes.append((min(xa, xb) - 0.5, min(za, zb) - 0.1, max(xa, xb) + 0.5, max(za, zb) + 0.1))
    return [[round(x0 - ox, 2), round(z0 - oz, 2), round(x1 - ox, 2), round(z1 - oz, 2)] for x0, z0, x1, z1 in boxes]


# the street above Y0 at a face's two ends (published terrain tiles, release world-20261204)
STREET = {"south": (0.20, 0.04), "east": (0.02, 0.30), "d1": (0.36, 0.66), "d2": (0.66, 1.70),
          "d3a": (1.71, 2.31), "d3b": (2.31, 2.98), "z1": (0.54, 0.39), "z2": (0.39, 0.22), "v3": (2.98, 3.69)}

# ------------------------------------------------------------------------------------------------- atlas
SLOTS = ["win_white", "win_dkgreen", "win_teal", "win_orange", "fr_dkgreen", "fr_teal", "fr_orange", "win_small",
         "win_g2", "_g2b", "door61", "door_green2", "door_brown1", "door_east", "win_arch", "door_arch", "orn_arch"]
WIDE = {"win_g2"}
vx.SLOT = {n: i for i, n in enumerate(SLOTS)}
vx.ATLAS_W, vx.ATLAS_H = 2048, 1536


def slot_box(name):
    k = vx.SLOT[name]
    x0, y0 = 256 * (k % 8), 512 * (k // 8)
    return (x0, y0, x0 + (512 if name in WIDE else 256), y0 + 512)


vx.slot_box = slot_box

SHUT = {"white": (238, 236, 228), "dkgreen": (50, 70, 60), "teal": (112, 160, 140), "orange": (150, 84, 46),
        "dkgreen2": (36, 54, 44)}


def _fan2(img, d, x0, y0, x1, ah, col):
    """a fanlight in a half ellipse of height ah (the arch of an opening whose picture is stretched: the opening maps
    it back to a half circle): glass, radial bars and two rings"""
    w = x1 - x0
    vx._glass(img, (x0, y0, x1, y0 + ah), 7, 0.1)
    cx, cy = (x0 + x1) / 2, y0 + ah
    for k in range(1, 11):
        a = math.pi * k / 11
        d.line([cx, cy, cx - math.cos(a) * w / 2, cy - math.sin(a) * ah], fill=col, width=4)
    for rr in (0.3, 0.62):
        d.arc([cx - w / 2 * rr, cy - ah * rr, cx + w / 2 * rr, cy + ah * rr], 180, 360, fill=col, width=4)
    d.ellipse([cx - 12, cy - 9, cx + 12, cy + 9], fill=col)


def draw_atlas() -> Image.Image:
    img = Image.new("RGB", (vx.ATLAS_W, vx.ATLAS_H), (60, 56, 52))
    for k, (name, col) in enumerate((("win_white", "white"), ("win_dkgreen", "dkgreen"), ("win_teal", "teal"),
                                     ("win_orange", "orange"), ("fr_dkgreen", "dkgreen"), ("fr_teal", "teal"),
                                     ("fr_orange", "orange"))):
        vx._window(img, slot_box(name), SHUT[col], 70 + k, "shut")
    d = ImageDraw.Draw(img)
    # a small high window, white frame, dark glass and a curtain
    x0, y0, x1, y1 = slot_box("win_small")
    d.rectangle([x0, y0, x1, y1], fill=(236, 232, 220))
    vx._glass(img, (x0 + 26, y0 + 26, x1 - 26, y1 - 26), 77, -0.4)
    d.rectangle([x0 + 26, y0 + 26, x0 + 86, y1 - 26], fill=(214, 210, 200))
    # the ground-floor window with one white louvred leaf folded open and a brown pane (IMG_4278, right)
    x0, y0, x1, y1 = slot_box("win_g2")
    d.rectangle([x0, y0, x1, y1], fill=(240, 238, 230))
    vx._louvres(d, (x0 + 8, y0 + 8, x0 + 232, y1 - 8), SHUT["white"], 78)
    d.rectangle([x0 + 252, y0 + 12, x1 - 10, y1 - 12], fill=(82, 56, 40))
    for xx in (x0 + 252 + (x1 - 10 - x0 - 252) // 2,):
        d.line([xx, y0 + 12, xx, y1 - 12], fill=(112, 84, 62), width=4)
    for yy in (y0 + 190, y0 + 340):
        d.line([x0 + 252, yy, x1 - 10, yy], fill=(112, 84, 62), width=4)
    # no. 61: a white double door, glazed in its upper part (IMG_4278)
    x0, y0, x1, y1 = slot_box("door61")
    mid = (x0 + x1) // 2
    d.rectangle([x0, y0, x1, y1], fill=(226, 224, 214))
    for a, c in ((x0 + 8, mid - 3), (mid + 3, x1 - 8)):
        d.rectangle([a, y0 + 8, c, y1], fill=(242, 240, 232))
        gy = y0 + int((y1 - y0) * 0.64)
        vx._glass(img, (a + 12, y0 + 22, c - 12, gy), 79, 0.0)
        d.line([(a + c) // 2, y0 + 22, (a + c) // 2, gy], fill=(242, 240, 232), width=5)
        vx._panel(d, (a + 12, gy + 14, c - 12, y1 - 14), (238, 236, 228))
    d.rectangle([mid - 20, y0 + int((y1 - y0) * 0.56), mid - 14, y0 + int((y1 - y0) * 0.56) + 22], fill=(120, 116, 108))
    # no. 2, the old green double door (IMG_4267) and the dark door of the east face
    vx._door(img, slot_box("door_green2"), (50, 90, 62), 80, weathered=True)
    vx._door(img, slot_box("door_east"), (52, 58, 46), 81, weathered=True)
    # the brown single leaf of Via San Martino, four panels
    x0, y0, x1, y1 = slot_box("door_brown1")
    d.rectangle([x0, y0, x1, y1], fill=(60, 36, 24))
    d.rectangle([x0 + 10, y0 + 8, x1 - 10, y1], fill=(108, 64, 38))
    for s, e in ((0.03, 0.30), (0.34, 0.64), (0.68, 0.98)):
        vx._panel(d, (x0 + 26, y0 + 14 + int(500 * s), x1 - 26, y0 + 14 + int(500 * e)), (112, 66, 40))
    # the arched window of the ground floor: brown louvres under a fan (IMG_4269)
    x0, y0, x1, y1 = slot_box("win_arch")
    ah = 122
    d.rectangle([x0, y0, x1, y1], fill=(196, 190, 178))
    _fan2(img, d, x0 + 10, y0 + 8, x1 - 10, ah - 10, (60, 56, 50))
    vx._window(img, (x0, y0 + ah, x1, y1), SHUT["orange"], 82, "shut")
    # the brown door under a fan lunette
    x0, y0, x1, y1 = slot_box("door_arch")
    ah = 87
    d.rectangle([x0, y0, x1, y1], fill=(196, 190, 178))
    _fan2(img, d, x0 + 12, y0 + 8, x1 - 12, ah - 10, (60, 56, 50))
    d.rectangle([x0 + 12, y0 + ah, x1 - 12, y1], fill=(96, 56, 34))
    for s, e in ((0.03, 0.30), (0.34, 0.64), (0.68, 0.98)):
        vx._panel(d, (x0 + 30, y0 + ah + 8 + int((512 - ah - 14) * s), x1 - 30,
                      y0 + ah + 8 + int((512 - ah - 14) * e)), (104, 62, 38))
    # the arch ornament over the east door: a brick arch round a yellow tympanum (IMG_4267), on the grey wall
    x0, y0, x1, y1 = slot_box("orn_arch")
    d.rectangle([x0, y0, x1, y1], fill=(112, 98, 84))
    d.pieslice([x0 + 4, y0 + 96, x1 - 4, y0 + 96 + 230], 180, 360, fill=(176, 120, 92))
    d.pieslice([x0 + 30, y0 + 120, x1 - 30, y0 + 120 + 190], 180, 360, fill=(226, 186, 104))
    return vx._jpeg(img, 90)


def tex_wave() -> Image.Image:
    """the first balconies' railing (IMG_4278, 4267): a handrail, a foot rail, and between them bars bent into a chain
    of lenses, alpha mask 0.5 m along x 1.0 m up (256 x 512), dark green-grey iron"""
    w, h = 256, 512
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    col = (52, 68, 60, 255)
    d.rectangle([0, 0, w, 20], fill=col)
    d.rectangle([0, h - 16, w, h], fill=col)
    d.rectangle([0, h - 120, w, h - 112], fill=col)
    for k in range(4):
        xc = 32 + 64 * k
        for sgn in (1, -1):
            pts = [(xc + sgn * 15 * math.sin(2 * math.pi * (y - 20) / 118), y) for y in range(20, h - 16, 2)]
            d.line(pts, fill=col, width=6)
    return img


def tex_scroll() -> Image.Image:
    """Via San Martino's balconies (IMG_4269): upright bars every 10 cm and a scroll in each second bay, in the same
    iron; the 'white' cast-iron railing of Via XX Settembre recoloured"""
    img = vx.tex_rail("white")
    arr = np.array(img)
    arr[..., 0], arr[..., 1], arr[..., 2] = 52, 68, 60
    return Image.fromarray(arr)


def tex_plate() -> Image.Image:
    """the street plate: white enamel, a thin border, VIA / SAN MARTINO in small capitals"""
    img = Image.new("RGBA", (256, 128), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([2, 2, 253, 125], radius=14, fill=(238, 238, 232, 255), outline=(40, 56, 96, 255), width=5)
    d.text((98, 10), "VIA", font=vx._sans(26), fill=(30, 40, 80, 255))
    d.text((24, 42), "SAN MARTINO", font=vx._sans(30), fill=(30, 40, 80, 255))
    d.line([20, 92, 236, 92], fill=(30, 40, 80, 255), width=2)
    return img


COL = {"giallo": (244, 184, 98), "grigio": (168, 154, 140), "grigio2": (136, 120, 106), "tetto": (178, 172, 162), "chiaro": (255, 240, 150)}


def materials() -> dict:
    m = vx._m
    return {
        "w_giallo": m("w_giallo", None, 0.92, tex=vx.tex_plaster(COL["giallo"], 311, amount=0.02, blotch=0.045,
                                                              patches=0.025)),
        "w_grigio": m("w_grigio", None, 0.95, tex=vx.tex_plaster(COL["grigio"], 312, amount=0.055, blotch=0.07,
                                                              patches=0.02)),
        "w_grigio2": m("w_grigio2", None, 0.95, tex=vx.tex_plaster(COL["grigio2"], 313, amount=0.055, blotch=0.08,
                                                                patches=0.07)),
        "w_chiaro": m("w_chiaro", None, 0.92, tex=vx.tex_plaster(COL["chiaro"], 315, amount=0.012, blotch=0.022)),
        "t_bianco": m("t_bianco", vx._lighter((238, 234, 224), 1.0), 0.8),
        "marble": m("marble", (222, 218, 208), 0.7),
        "stone": m("stone", (192, 186, 174), 0.85),
        "dark": m("dark", (40, 40, 42), 0.5, 0.5),
        "pipe": m("pipe", (226, 222, 210), 0.7),
        "pipe_y": m("pipe_y", (226, 196, 124), 0.7),
        "pipe_r": m("pipe_r", (172, 98, 82), 0.7),
        "win": m("win", None, 0.55, tex=draw_atlas()),
        "rail_wave": m("rail_wave", None, 0.5, 0.4, tex=tex_wave(), double=True, mask=True),
        "rail_scroll": m("rail_scroll", None, 0.5, 0.4, tex=tex_scroll(), double=True, mask=True),
        "sign": m("sign", None, 0.6, tex=tex_plate(), double=True, mask=True),
        "flat": m("flat", None, 0.95, tex=vx.tex_plaster(COL["tetto"], 314, amount=0.05, blotch=0.06)),
        "lamp_light": m("lamp_light", (236, 228, 200), 0.3),
    }


# ------------------------------------------------------------------------------------------------- a face
class Face:
    """One face of the house built straight along x from 0 to W (left to right as seen from outside), its wall at
    z = 0 looking to +z, y up from Y0. spec:
      gf: the ground floor's top; eave, parapet: the cornice's top and the parapet over it; from_y: the wall only
      from here up (a wall rising over the wing's roof); cornice: moulded (True) or a flat cap;
      wmat, gmat: the upper and the ground-floor plaster; strings: heights of thin white string courses;
      street: the street's height above Y0 at the left and the right end (ground openings stand on it);
      ops: openings (x, w, y0, y1, slot, kind[, arch, ground]); balconies: (x0, x1, y, depth, corbels, rail);
      boxes: (mat, x0, x1, y0, y1, z0, z1); lanterns: (x, y); plates: (x, y, w, h)"""

    def __init__(self, W, spec):
        self.W, self.sp = W, spec
        self.b = vx.B()
        self.lights = []
        self.ops = []
        s0, s1 = spec.get("street", (0.0, 0.0))
        for o in spec.get("ops", []):
            x, w, y0, y1, slot, kind = o[:6]
            arch = o[6] if len(o) > 6 else False
            ground = (o[7] if len(o) > 7 else kind == "door" or y1 <= spec["gf"] + 0.1)
            dy = (s0 + (s1 - s0) * x / W) if ground else 0.0
            op = vx.Opening(x, w, y0 + dy, y1 + dy, slot, kind, arch)
            op.ground = ground
            self.ops.append(op)

    def build(self):
        sp, b, W = self.sp, self.b, self.W
        gf, eave, par = sp["gf"], sp["eave"], sp["parapet"]
        top = eave + par
        y_from = sp.get("from_y")
        wmat, gmat = sp.get("wmat", "w_giallo"), sp.get("gmat", "w_grigio")
        holes = [o.hole for o in self.ops]
        if y_from is None:
            if gf > 0:
                for (p, q, ya, yb) in vx.wall_pieces(0.0, W, -1.5, gf, holes):
                    b.box(gmat, p, q, ya, yb, -T, 0.0)
            for (p, q, ya, yb) in vx.wall_pieces(0.0, W, gf if gf > 0 else -1.5, top, holes):
                b.box(wmat, p, q, ya, yb, -T, 0.0)
        else:
            b.box(wmat, 0.0, W, y_from, top, -T, 0.0)
        for o in self.ops:
            if o.arch:
                vx.arch_spandrels(b, gmat if o.ground else wmat, o)
                vx.archivolt(b, "marble", o, width=0.11, out=0.04)
            b.quad("win", o.x0, o.x1, o.y0, o.top, -vx.RECESS, vx.slot_uv(o.slot))
            self.surround(o)
        # string courses, the cornice and the parapet's cap
        if y_from is None and gf > 0 and sp.get("gf_string", True):
            b.box("t_bianco", -0.02, W + 0.02, gf - 0.04, gf + 0.1, -T, 0.05)
        for y in sp.get("strings", []):
            b.box("t_bianco", -0.02, W + 0.02, y, y + 0.12, -T, 0.05)
        if sp.get("cornice", True):
            c0 = eave - 0.8
            b.box("t_bianco", -0.02, W + 0.02, c0, c0 + 0.14, -T, 0.07)
            b.box("t_bianco", -0.02, W + 0.02, c0 + 0.14, c0 + 0.46, -T, 0.17)
            b.box("t_bianco", -0.02, W + 0.02, c0 + 0.46, eave - 0.1, -T, 0.30)
            b.box("t_bianco", -0.02, W + 0.02, eave - 0.1, eave, -T, 0.34)
        b.box("t_bianco", -0.02, W + 0.02, top - 0.05, top + 0.05, -T - 0.04, 0.09)
        for (x0, x1, y, depth, n, rail) in sp.get("balconies", []):
            balcony(b, x0, x1, y, depth, n, rail)
        for (mat, x0, x1, y0, y1, z0, z1) in sp.get("boxes", []):
            b.box(mat, x0, x1, y0, y1, z0, z1)
        for x, y in sp.get("lanterns", []):
            self.lights.append(vx.lantern(b, x, y))
        for x, y, w, h in sp.get("plates", []):
            b.quad("sign", x - w / 2, x + w / 2, y, y + h, 0.03, (0, 0, 1, 1))
        for (x, y, w, h) in sp.get("ornaments", []):
            b.quad("win", x - w / 2, x + w / 2, y, y + h, 0.02, vx.slot_uv("orn_arch", (0.0, 0.18, 1.0, 0.42)))
        return b

    def surround(self, o):
        b = self.b
        if o.kind in ("win", "fr"):
            f = 0.08
            b.box("t_bianco", o.x0 - f, o.x0, o.y0, o.y1 + f, -T, 0.03)
            b.box("t_bianco", o.x1, o.x1 + f, o.y0, o.y1 + f, -T, 0.03)
            b.box("t_bianco", o.x0 - f, o.x1 + f, o.y1, o.y1 + f, -T, 0.03)
            if o.kind == "win":
                b.box("t_bianco", o.x0 - f - 0.04, o.x1 + f + 0.04, o.y0 - 0.06, o.y0, -vx.RECESS, 0.07)
        elif not o.arch:                                   # a door in a stone architrave
            f = 0.12
            b.box("marble", o.x0 - f, o.x0, o.y0, o.y1 + f, -T, 0.05)
            b.box("marble", o.x1, o.x1 + f, o.y0, o.y1 + f, -T, 0.05)
            b.box("marble", o.x0 - f - 0.03, o.x1 + f + 0.03, o.y1, o.y1 + f, -T, 0.07)
            b.box("stone", o.x0 - f, o.x1 + f, o.y0 - 0.06, o.y0, -vx.RECESS, 0.14)      # the sill


def balcony(b: vx.B, x0, x1, y, depth, n, rail):
    """a balcony: a grey slab on n white scrolled corbels, a railing (alpha picture) on three sides, its handrail"""
    b.box("stone", x0, x1, y - 0.16, y + 0.03, -0.02, depth)
    for k in range(n):
        xc = x0 + 0.3 + (x1 - x0 - 0.6) * (k / (n - 1) if n > 1 else 0.5)
        b.box("t_bianco", xc - 0.11, xc + 0.11, y - 0.32, y - 0.16, 0.0, depth * 0.92)
        b.box("t_bianco", xc - 0.09, xc + 0.09, y - 0.52, y - 0.32, 0.0, depth * 0.62)
        b.box("t_bianco", xc - 0.07, xc + 0.07, y - 0.68, y - 0.52, 0.0, depth * 0.30)
    mat = "rail_wave" if rail == "wave" else "rail_scroll"
    ry0, ry1 = y + 0.03, y + 1.0
    zf = depth - 0.05
    L = (x1 - x0) - 0.1
    xa, xb = x0 + 0.05, x1 - 0.05
    b.quad(mat, xa, xb, ry0, ry1, zf, (0, 0, L / 0.5, 1))
    for x in (xa, xb):
        m = trimesh.Trimesh(np.array([(x, ry0, 0.0), (x, ry0, zf), (x, ry1, zf), (x, ry1, 0.0)], float),
                            np.array([[0, 1, 2], [0, 2, 3]]), process=False)
        m.metadata["uv"] = np.array([(0, 0), (zf / 0.5, 0), (zf / 0.5, 1), (0, 1)], float)
        b.add(mat, m)
    b.box("dark", xa - 0.02, xb + 0.02, ry1 - 0.02, ry1 + 0.04, zf - 0.03, zf + 0.03)
    for x in (xa, xb):
        b.box("dark", x - 0.025, x + 0.025, ry1 - 0.02, ry1 + 0.04, 0.0, zf)


# ------------------------------------------------------------------------------------------------- the faces
def S(**kw):
    base = dict(gf=3.3, eave=EAVE, parapet=PARAPET, strings=[], ops=[], balconies=[], boxes=[], lanterns=[],
                plates=[], ornaments=[], cornice=True, street=(0.0, 0.0))
    base.update(kw)
    return base


def op(x, w, y0, y1, slot, kind, arch=False, ground=None):
    return (x, w, y0, y1, slot, kind, arch) if ground is None else (x, w, y0, y1, slot, kind, arch, ground)


F1, F2 = 3.9, 7.25            # the floors of Via Garibaldi, above Y0
SOUTH = S(gf=3.3, strings=[6.7], street=STREET["south"],
          ops=[op(3.0, 1.0, 0.95, 2.3, "win_white", "win"), op(6.7, 1.0, 0.0, 2.3, "door61", "door"),
               op(9.55, 1.25, 1.1, 2.15, "win_g2", "win"),
               op(3.0, 0.95, F1, F1 + 2.1, "fr_dkgreen", "fr"), op(6.55, 0.95, F1 + 0.75, F1 + 2.2, "win_dkgreen", "win"),
               op(10.0, 0.95, F1, F1 + 2.1, "fr_dkgreen", "fr"),
               op(3.0, 0.95, F2, F2 + 2.1, "fr_teal", "fr"), op(6.55, 0.95, F2 + 0.75, F2 + 2.2, "win_teal", "win"),
               op(10.0, 0.95, F2, F2 + 2.1, "fr_teal", "fr")],
          balconies=[(1.85, 4.2, F1, 0.8, 3, "wave"), (8.85, 11.2, F1, 0.8, 3, "wave"),
                     (1.85, 4.2, F2, 0.8, 3, "wave"), (8.85, 11.2, F2, 0.8, 3, "wave")],
          lanterns=[(7.95, 4.7)])
SOUTH_WING = S(gf=3.3, eave=WING_EAVE, parapet=WING_TOP - WING_EAVE, strings=[6.85], cornice=False,
               street=STREET["south"][1:] * 2,
               boxes=[("pipe", 0.22, 0.31, -1.0, 3.2, 0.0, 0.09), ("pipe", 0.62, 1.12, 0.1, 0.65, 0.0, 0.17)])
EAST = S(gf=3.3, eave=WING_EAVE, parapet=WING_TOP - WING_EAVE, strings=[6.85], cornice=False, street=STREET["east"],
         wmat="w_giallo", gmat="w_grigio2",
         ops=[op(2.6, 0.95, 0.0, 2.3, "door_east", "door"), op(2.7, 0.95, F1, F1 + 2.15, "fr_dkgreen", "fr")],
         balconies=[(1.5, 3.8, F1, 0.75, 3, "wave")], plates=[(3.4, 1.95, 0.5, 0.25)],
         ornaments=[(2.6, 2.68, 1.3, 0.62)])
D1 = S(gf=3.1, street=STREET["d1"], gmat="w_grigio2", strings=[6.7],
       ops=[op(1.2, 0.95, 0.0, 2.3, "door_green2", "door"), op(1.2, 0.4, 4.45, 5.1, "win_small", "win")],
       boxes=[("pipe", 0.15, 0.8, 0.1, 0.75, 0.0, 0.17), ("pipe_y", 0.06, 0.15, -0.5, 9.6, 0.0, 0.09)])
D2 = S(gf=4.2, street=STREET["d2"], gmat="w_grigio2", strings=[6.9],
       ops=[op(0.5, 0.62, 1.15, 2.1, "win_arch", "win", True, True),
            op(1.16, 0.85, 4.95, 6.4, "win_orange", "win"),
            op(1.13, 0.85, 8.2, 9.5, "win_dkgreen", "win"),
            op(2.5, 0.85, 0.0, 2.2, "door_arch", "door", True, True),
            op(3.2, 0.9, 4.3, 6.4, "fr_orange", "fr"), op(3.2, 0.9, 7.5, 9.5, "fr_dkgreen", "fr"),
            op(7.0, 0.85, 0.0, 2.25, "door_brown1", "door", False, True)],
       balconies=[(1.9, 6.1, 4.3, 0.9, 5, "scroll"), (1.9, 6.1, 7.5, 0.9, 5, "scroll")],
       boxes=[("pipe_y", 5.4, 5.49, 0.5, 4.1, 0.0, 0.09), ("pipe_r", 7.7, 7.79, -0.5, 10.0, 0.0, 0.09)],
       lanterns=[(7.5, 4.9)])
PLAIN = S(gf=0.0, strings=[6.7])
ABOVE_WING = S(gf=0.0, from_y=WING_TOP, strings=[])
ABOVE_EXT = S(gf=0.0, from_y=EXT_TOP, strings=[])

# the lower house that prolongs the diagonal wall (F to the tip, 8.5 m, split where its ground floor steps up)
_LE = math.hypot(TIP[0] - F[0], TIP[1] - F[1])
UE = ((TIP[0] - F[0]) / _LE, (TIP[1] - F[1]) / _LE)


def ext_at(s):
    return (F[0] + UE[0] * s, F[1] + UE[1] * s)


D3A = S(gf=4.9, eave=EXT_EAVE, parapet=EXT_PARAPET, street=STREET["d3a"], gmat="w_grigio2", strings=[],
        ops=[op(1.5, 0.85, 0.0, 2.25, "door_brown1", "door", False, True),
             op(3.3, 0.8, 0.9, 2.2, "win_orange", "win", False, True),
             op(1.5, 0.85, 5.8, 7.2, "win_orange", "win"), op(3.3, 0.85, 5.8, 7.2, "win_orange", "win")])
D3B = S(gf=5.5, eave=EXT_EAVE, parapet=EXT_PARAPET, street=STREET["d3b"], gmat="w_grigio2", strings=[],
        ops=[op(2.0, 0.85, 0.0, 2.25, "door_brown1", "door", False, True),
             op(3.6, 0.8, 0.9, 2.2, "win_orange", "win", False, True),
             op(1.0, 0.85, 6.35, 7.7, "win_orange", "win"), op(3.1, 0.85, 6.35, 7.7, "win_orange", "win")])


# the light yellow block west of the house: plain volumes, windows only on the two fronts that face a street
def adj(eave, **kw):
    return S(gf=kw.pop("gf", 0.0), eave=eave, parapet=ADJ_PARAPET, cornice=False, wmat="w_chiaro", gmat="w_chiaro",
             gf_string=False, strings=[], **kw)


def row(xs, y0, y1, slot="win_white"):
    return [op(x, 0.9, y0, y1, slot, "win") for x in xs]


Z1_SOUTH = adj(ADJ_EAVE[0], gf=3.5, street=STREET["z1"],
               ops=row((1.3, 7.6), 1.0, 2.3) + [op(4.45, 0.95, 0.0, 2.25, "door_brown1", "door")]
               + row((1.3, 4.45, 7.6), 4.5, 5.9) + row((1.3, 4.45, 7.6), 7.2, 8.6) + row((1.3, 4.45, 7.6), 9.9, 11.3))
Z2_SOUTH = adj(ADJ_EAVE[1], gf=3.5, street=STREET["z2"],
               ops=row((1.4, 7.9), 1.0, 2.3) + [op(4.65, 0.95, 0.0, 2.25, "door_brown1", "door")]
               + row((1.4, 4.65, 7.9), 4.5, 5.9) + row((1.4, 4.65, 7.9), 7.1, 8.4))
Z4_DIAG = adj(ADJ_EAVE[3], gf=6.2, street=STREET["v3"],
              ops=[op(1.2, 0.95, 0.0, 2.25, "door_brown1", "door")] + row((3.2,), 0.9, 2.2)
              + row((1.2, 3.2), 7.2, 8.6) + row((1.2, 3.2), 9.9, 11.3))
Z_PLAIN = [adj(e) for e in ADJ_EAVE]
Z2_TOP, Z3_TOP = ADJ_EAVE[1] + ADJ_PARAPET, ADJ_EAVE[2] + ADJ_PARAPET
Z3_ABOVE_Z2 = adj(ADJ_EAVE[2], from_y=Z2_TOP)
Z4_ABOVE_Z3 = adj(ADJ_EAVE[3], from_y=Z3_TOP)
Z1_ABOVE_Z2 = adj(ADJ_EAVE[0], from_y=Z2_TOP)
Z1_ABOVE_Z3 = adj(ADJ_EAVE[0], from_y=Z3_TOP)
Z3_ABOVE_EXT = adj(ADJ_EAVE[2], from_y=EXT_TOP)
Z4_ABOVE_EXT = adj(ADJ_EAVE[3], from_y=EXT_TOP)

FACES = [
    (SW0, S1, SOUTH, TALL), (S1, A, SOUTH_WING, WING), (A, B, EAST, WING),
    (B, along(S_STEP), D1, TALL), (along(S_STEP), F, D2, TALL),
    (F, ext_at(4.2), D3A, EXT), (ext_at(4.2), TIP, D3B, EXT),
    (F, N1, ABOVE_EXT, TALL), (N1, N2, ABOVE_EXT, TALL), (N2, N3, ABOVE_EXT, TALL), (N3, SW0, PLAIN, TALL),
    ((S1[0], S1[1]), (S1[0], B[1]), ABOVE_WING, TALL), ((S1[0], B[1]), B, ABOVE_WING, TALL),
    # the block between the house and the next building of the world
    ((ADJ_X0, -688.0), (3294.0, -688.0), Z1_SOUTH, ADJ_Z1), ((3294.0, -688.0), (3303.3, -688.0), Z2_SOUTH, ADJ_Z2),
    ((ADJ_X0, -700.5), (ADJ_X0, -688.0), Z_PLAIN[0], ADJ_Z1), ((3290.0, -700.5), (ADJ_X0, -700.5), Z_PLAIN[0], ADJ_Z1),
    ((3290.0, -704.0), (3290.0, -700.5), Z_PLAIN[0], ADJ_Z1),
    ((3294.0, -688.0), (3294.0, -697.0), Z1_ABOVE_Z2, ADJ_Z1), ((3294.0, -697.0), (3294.0, -704.0), Z1_ABOVE_Z3, ADJ_Z1),
    ((3294.0, -697.0), (3303.3, -697.0), Z3_ABOVE_Z2, ADJ_Z3),
    ((3303.3, -697.0), (3303.3, -704.0), Z3_ABOVE_EXT, ADJ_Z3), ((3303.3, -704.0), TIP, Z4_ABOVE_EXT, ADJ_Z4),
    ((3294.0, -704.0), (3303.3, -704.0), Z4_ABOVE_Z3, ADJ_Z4),
    ((3290.0, -709.5), (3290.0, -704.0), Z_PLAIN[3], ADJ_Z4), ((3300.3, -709.5), (3290.0, -709.5), Z_PLAIN[3], ADJ_Z4),
    (TIP, (3300.3, -709.5), Z4_DIAG, ADJ_Z4),
]


def flat_roof(b: vx.B, poly: Polygon, y):
    v, f = trimesh.creation.triangulate_polygon(poly, engine="earcut")
    m = trimesh.Trimesh(np.column_stack([v[:, 0], np.full(len(v), y), v[:, 1]]), f, process=False)
    if m.face_normals[0][1] < 0:
        m.faces = m.faces[:, ::-1]
    b.add("flat", m)


SOURCES = [
    {"photo": "survey:photos by the repository owner, Via Garibaldi and Via San Martino, December 2026 "
              "(reference/to-generate-3d-models/archiotto-via-portcile-via-garibaldi, IMG_4267, 4269, 4278), each "
              "rectified from its vanishing points (assets/src/vprect.py)",
     "note": "the Via Garibaldi front (the three axes, balconies on three corbels with a wavy railing, no. 61, the "
             "ground-floor windows, the lantern), the east face of the wing (the double door and its arch ornament, "
             "the plate VIA SAN MARTINO, the French window on its balcony), the corner part of Via San Martino (the "
             "green door no. 2, the high small window) and the long balconies, the arched window and the doors "
             "further along it. The north and west walls are not in the photos (plain plaster)"},
    {"photo": "lidar:Regione Sardegna, LiDAR 2008 DSM/DTM 1 m",
     "note": "the roof edges (the plan), the 11 m block, the 8 m wing, the lower house that prolongs the diagonal wall and "
             "the three volumes of the block west of it (their heights over the street), the climb of the street along "
             "Via San Martino"},
    {"photo": "dbgt:DBGT 10k Regione Sardegna, edifici", "note": "the block outline, which the roof edges agree with"},
    {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "flat roofs"},
]


def build(out: Path = OUT):
    mats = materials()
    b = vx.B()
    lights = []
    tall = Polygon([to_model(p) for p in TALL]).buffer(0)
    wing = Polygon([to_model(p) for p in WING]).buffer(0)
    for (A_, C_, spec, owner) in FACES:
        a, c = vx.outward(to_model(A_), to_model(C_), Polygon([to_model(p) for p in owner]).buffer(0))
        M, L = vx.front_matrix(a, c, 0.0)
        face = Face(L, spec)
        b.place(face.build(), M)
        lights += [vx._transform(M, p) for p in face.lights]
    ext = Polygon([to_model(p) for p in EXT]).buffer(0)
    adj_polys = [Polygon([to_model(p) for p in v]).buffer(0) for v in (ADJ_Z1, ADJ_Z2, ADJ_Z3, ADJ_Z4)]
    flat_roof(b, tall, EAVE + 0.02)
    flat_roof(b, wing, WING_EAVE + 0.02)
    flat_roof(b, ext, EXT_EAVE + 0.02)
    for poly, eave in zip(adj_polys, ADJ_EAVE):
        flat_roof(b, poly, eave + 0.02)
    # a TV aerial on the high roof, as the photos show one over the Via Garibaldi front
    vx.aerial(b, *to_model((3312.0, -689.9)), EAVE)
    tris = b.save(out / "model.glb", mats, "via_san_martino_angolo")
    union = unary_union([tall, wing, ext])
    ring = lambda p: [[round(x, 2), round(z, 2)] for x, z in p.exterior.coords[:-1]]       # noqa: E731
    meta = {
        "name": "Via San Martino, the yellow corner house with the grey base",
        "x": ORIGIN[0], "z": ORIGIN[1], "y": Y0, "yaw": 0.0,
        "carve": [ring(union.simplify(0.02))],
        # until the next world release carves it out, the client hides the generated block inside these boxes
        # (model frame; they stay inside the walls: the diagonal wall, the party walls)
        "hide": hide_boxes(),
        "collide": [{"poly": ring(tall), "top": TOP}, {"poly": ring(wing), "top": WING_TOP},
                    {"poly": ring(ext), "top": EXT_TOP}]
                   + [{"poly": ring(poly), "top": round(eave + ADJ_PARAPET, 2)} for poly, eave in zip(adj_polys, ADJ_EAVE)],
        "lights": [[round(v, 2) for v in p] for p in lights],
        "license": "CC BY-SA 4.0",
        "author": "Andrea",
        "sources": SOURCES,
    }
    (out / "model.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False) + "\n")
    return tris


def main():
    print("via_san_martino_angolo", build(), "triangles")


if __name__ == "__main__":
    main()
