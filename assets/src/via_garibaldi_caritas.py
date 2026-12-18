"""Via Garibaldi at the corner of Via Portcile: the salmon-pink house of the Centro Caritas (nos. 2 and 4 on Via
Portcile), in the style of the Via XX Settembre houses (assets/src/via_xx_settembre.py, whose builder and parts it
uses) instead of the generated block (osmw1571752594) the world drew there.

What the photos show (own, reference/to-generate-3d-models/archiotto-via-portcile-via-garibaldi, IMG_4270-4277,
taken from the street east and north-east of the house):
- Three floors under a pitched roof whose gable faces Via Portcile (east); salmon-pink plaster, faded and peeled
  in patches, with white string courses at the first floor and at the second, and a white band at the gable's foot.
- Via Portcile (east) front, from the south: a small dark window and a small window with brown louvres on the
  ground floor, the wooden plank door of the Centro Caritas (no. 2) and a wide cream garage door of four leaves with
  a glazed transom (no. 4) near the corner; the ground floor is cream render worn to grey cement in patches. On the
  first floor a small window at the south end and, over the garage, a window with a white surround and lace
  curtains; on the second floor three windows with roller shutters; a small window in the gable.
- Via Garibaldi (north) front: the ground floor rendered grey, a small window with an iron grille by the corner;
  balconies on the first and second floors near the corner (white railing of plain bars); windows with roller
  shutters. Its western part is hidden by the bins and the parked cars: the windows there follow the same rhythm.
- The square (south) side, from the owner's three photos sent on 2026-12-18 (IMG_4099, 4108, 4109, from the square
  under the ficus): the eastern part, flush with the corner on Via Portcile, has the AMARSI shop's wide door of dark
  brown planks with its oval sign beside it, a long cantilevered slab over the ground floor (no railing) onto which
  two white French windows open, a balcony with a railing and a roller-shuttered French window on the second floor,
  and a deep slab at the eave with an air-conditioning unit on it; electricity meter boxes at the foot of the
  corner on Via Portcile. The western part stands 1.2 m back and holds a cafe's glazed door and a window with a
  brown louvred shutter; its upper floors are behind the ficus, so their windows follow the house's rhythm.
- The west wall faces a lane the photos do not show: plain plaster.

Heights: LiDAR 2008 (Regione Sardegna, DSM - DTM 1 m): ridge about 13 m above the ground, running east-west 5 m from
the Via Garibaldi front, the eaves 11-11.6 m. The street falls about 0.7 m along Via Portcile from Via Garibaldi to
the south end (the published terrain tiles): the model's foot is the lowest corner, and the ground-floor openings
stand on the street where each one is.

Run: .venv/bin/python assets/src/via_garibaldi_caritas.py (writes assets/models/via_garibaldi_caritas/)
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw
from shapely.geometry import LineString, Point, Polygon, box as shapely_box

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT / "pipeline"))
import via_xx_settembre as vx  # noqa: E402

OUT = ROOT / "assets" / "models" / "via_garibaldi_caritas"
REPLACES = "osmw1571752594"
# the generated building's outline (world local x, z), as the published world has it
RING = [(3302.46, -681.85), (3317.68, -681.59), (3315.63, -667.07), (3307.96, -668.19), (3308.08, -669.38),
        (3302.0, -670.34)]
ORIGIN = (3310.0, -675.0)
Y0 = 1.60            # the terrain at the lowest corner (south-east, Via Portcile): the model's foot
# the street at each front's ends, above Y0 (published terrain tiles, release world-20261204)
STREET = {"east": (0.0, 0.72), "north": (0.72, 1.02)}   # east: south end, north end; north: east end, west end

# the roof (heights above Y0): ridge east-west at z = RIDGE_Z, falling to the Via Garibaldi eave on the north and
# to the south wall on the south (LiDAR: 13 m over the ground at the ridge, 11.2-11.6 at the north eave, about
# 11 at the south)
RIDGE_Z, RIDGE_Y, NORTH_SLOPE, SOUTH_SLOPE = -676.5, 13.4, 0.35, 0.25
OVERHANG = 0.3
HIDE = [[-8.3, -7.15, 7.95, 4.9], [-2.3, 4.5, 6.2, 8.25], [-8.3, 4.3, -1.6, 5.95]]


def roof_y(z):
    """the roof's height above Y0 over world z"""
    d = z - RIDGE_Z
    return RIDGE_Y - (NORTH_SLOPE * -d if d < 0 else SOUTH_SLOPE * d)


def to_model(x, z):
    return (x - ORIGIN[0], z - ORIGIN[1])


def to_world(x, z):
    return (x + ORIGIN[0], z + ORIGIN[1])


# ------------------------------------------------------------------------------------------------- new parts
# The windows and doors of this house that Via XX Settembre does not have, drawn into free slots of its atlas (this
# model's own copy: the Via XX Settembre models are not touched)
NEW_SLOTS = {"win_roller": 17, "fr_roller": 18, "win_lace": 19, "garage_cream": 20, "door_planks": 22,
             "win_grill": 23, "door_brown_planks": 24}
vx.ATLAS_H = 2048                # one more row of slots (24-31) under the Via XX Settembre ones
vx.SLOT.update(NEW_SLOTS)
_slot_box = vx.slot_box


def slot_box(name):
    if name == "garage_cream":                  # two slots wide: a garage of four leaves
        k = vx.SLOT[name]
        x0, y0 = 256 * (k % 8), 512 * (k // 8)
        return (x0, y0, x0 + 512, y0 + 512)
    return _slot_box(name)


vx.slot_box = slot_box

ROLLER = (176, 172, 160)        # the roller shutters: grey-beige plastic slats (IMG_4272-4274)
WHITE = (236, 234, 226)


def _roller(d: ImageDraw.ImageDraw, box, down):
    """a roller shutter let down to `down` (0..1) of the box's height: horizontal slats, lit top, shaded seam"""
    x0, y0, x1, y1 = box
    yb = y0 + int((y1 - y0) * down)
    d.rectangle([x0, y0, x1, yb], fill=ROLLER)
    for y in range(y0 + 3, yb, 7):
        d.line([x0, y, x1, y], fill=tuple(int(c * 0.82) for c in ROLLER), width=2)
    d.rectangle([x0, yb - 6, x1, yb], fill=tuple(int(c * 0.7) for c in ROLLER))    # the bottom rail


def _frame(img, slot, seed, light=0.2, mullion=True):
    """a white window frame round two panes of glass"""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = slot
    d.rectangle(slot, fill=WHITE)
    vx._glass(img, (x0 + 14, y0 + 14, x1 - 14, y1 - 14), seed, light)
    if mullion:
        mid = (x0 + x1) // 2
        d.rectangle([mid - 5, y0, mid + 5, y1], fill=WHITE)
    return d


def draw_new_slots(img: Image.Image):
    # a window with its roller shutter two thirds down (IMG_4272, 4273: every upper window but one)
    sl = slot_box("win_roller")
    d = _frame(img, sl, 61)
    _roller(d, (sl[0] + 8, sl[1] + 8, sl[2] - 8, sl[3] - 8), 0.66)
    # a French window on a balcony, its shutter half down (IMG_4277)
    sl = slot_box("fr_roller")
    d = _frame(img, sl, 62)
    _roller(d, (sl[0] + 8, sl[1] + 8, sl[2] - 8, sl[3] - 8), 0.45)
    # the first-floor window over the garage: open shutterless glass behind white lace curtains (IMG_4273)
    sl = slot_box("win_lace")
    d = _frame(img, sl, 63, 0.1)
    x0, y0, x1, y1 = sl
    rng = np.random.default_rng(63)
    for a, c in ((x0 + 16, (x0 + x1) // 2 - 6), ((x0 + x1) // 2 + 6, x1 - 16)):
        d.rectangle([a, y0 + 30, c, y1 - 16], fill=(214, 210, 200))
        for yy in range(y0 + 36, y1 - 20, 22):                     # the lace: rows of small rosettes
            for xx in range(a + 8, c - 4, 22):
                r = 6 + int(rng.integers(0, 3))
                d.ellipse([xx - r, yy - r, xx + r, yy + r], outline=(168, 164, 156), width=2)
    # the garage of no. 4: four cream leaves of two panels each under a glazed transom, a white frame (IMG_4273)
    sl = slot_box("garage_cream")
    x0, y0, x1, y1 = sl
    d = ImageDraw.Draw(img)
    cream = (226, 218, 192)
    d.rectangle(sl, fill=WHITE)
    th = int((y1 - y0) * 0.14)
    vx._glass(img, (x0 + 12, y0 + 12, x1 - 12, y0 + th), 64, 0.0)
    d.rectangle([x0 + 12, y0 + th, x1 - 12, y0 + th + 10], fill=WHITE)
    leaf = (x1 - x0 - 24) / 4
    for k in range(4):
        a, c = int(x0 + 12 + k * leaf), int(x0 + 12 + (k + 1) * leaf)
        d.rectangle([a, y0 + th + 10, c, y1], fill=tuple(int(v * 0.8) for v in cream))
        d.rectangle([a + 3, y0 + th + 13, c - 3, y1], fill=cream)
        h = y1 - (y0 + th + 16)
        for s, e in ((0.04, 0.46), (0.52, 0.96)):
            vx._panel(d, (a + 14, y0 + th + 16 + int(h * s), c - 14, y0 + th + 16 + int(h * e)), cream)
        if k in (1, 2):
            d.line([x0 + (x1 - x0) // 2, y0 + th + 10, x0 + (x1 - x0) // 2, y1], fill=(150, 144, 126), width=3)
    d.rectangle([x0 + (x1 - x0) // 2 + 10, y0 + int((y1 - y0) * 0.55), x0 + (x1 - x0) // 2 + 16,
                 y0 + int((y1 - y0) * 0.55) + 20], fill=(70, 66, 60))                   # the handle
    # the Centro Caritas door (no. 2): a single leaf of white vertical planks, worn, a white frame (IMG_4273, 4274)
    sl = slot_box("door_planks")
    x0, y0, x1, y1 = sl
    d.rectangle(sl, fill=(196, 194, 186))
    for k, xx in enumerate(range(x0 + 14, x1 - 14, 26)):
        shade = 226 - (k % 2) * 8
        d.rectangle([xx, y0 + 14, xx + 22, y1], fill=(shade, shade - 2, shade - 8))
    d.rectangle([x0 + 14, y0 + int((y1 - y0) * 0.52), x1 - 14, y0 + int((y1 - y0) * 0.52) + 8], fill=(204, 202, 194))
    d.rectangle([x1 - 44, y0 + int((y1 - y0) * 0.5), x1 - 36, y0 + int((y1 - y0) * 0.5) + 22], fill=(80, 76, 70))
    arr = np.array(img.crop(sl)).astype(float)
    wear = np.clip(vx._noise((y1 - y0, x1 - x0), 5, 65) - 0.35, 0, 1)[..., None] * 0.5
    arr = arr * (1 - wear) + np.array((168, 158, 140), float) * wear
    img.paste(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)), (x0, y0))
    # the small ground-floor window by the corner on Via Garibaldi: dark glass behind an iron grille (IMG_4272)
    sl = slot_box("win_grill")
    x0, y0, x1, y1 = sl
    d = _frame(img, sl, 66, -0.4, mullion=False)
    for xx in range(x0 + 30, x1 - 10, 40):
        d.rectangle([xx - 4, y0, xx + 4, y1], fill=(36, 36, 36))
    for yy in range(y0 + 60, y1 - 10, 110):
        d.rectangle([x0, yy - 4, x1, yy + 4], fill=(36, 36, 36))


def draw_square_slots(img: Image.Image):
    # the AMARSI door on the square (IMG_4108): one wide leaf of dark brown vertical planks, a small white notice
    sl = slot_box("door_brown_planks")
    x0, y0, x1, y1 = sl
    d = ImageDraw.Draw(img)
    d.rectangle(sl, fill=(70, 38, 28))
    for k, xx in enumerate(range(x0 + 10, x1 - 10, 30)):
        shade = 98 - (k % 3) * 6
        d.rectangle([xx, y0 + 10, xx + 26, y1], fill=(shade, shade // 2 + 4, shade // 3 + 4))
    d.rectangle([x0 + 108, y0 + 150, x0 + 120, y0 + 162], fill=(226, 224, 216))


def tex_amarsi() -> Image.Image:
    """the AMARSI shop's oval sign (IMG_4108, 4099): a dark grey oval board, a light rim, the name in capitals"""
    w, h = 256, 128
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([2, 2, w - 3, h - 3], fill=(196, 196, 190, 255))
    d.ellipse([10, 10, w - 11, h - 11], fill=(52, 54, 56, 255))
    f = vx._sans(44)
    tw = d.textlength("AMARSI", font=f)
    d.text(((w - tw) / 2, h / 2 - 26), "AMARSI", font=f, fill=(222, 222, 214, 255))
    return img


def tex_bars() -> Image.Image:
    """the balconies' railing (IMG_4277): white plain bars every 10 cm between a handrail and a foot bar, alpha
    mask, 0.5 m along x 1.0 m up (256 x 512) as the Via XX Settembre railings"""
    w, h = 256, 512
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    col = (240, 240, 236, 255)
    d.rectangle([0, 0, w, 24], fill=col)
    d.rectangle([0, h - 20, w, h], fill=col)
    for x in range(12, w, 51):
        d.rectangle([x - 4, 0, x + 4, h], fill=col)
    return img


# ------------------------------------------------------------------------------------------------- materials
COL = {"rosa": (226, 164, 142), "crema": (214, 204, 180), "grigio": (148, 150, 148), "bianco": (238, 236, 228),
       "tetto": (214, 190, 168)}


def materials() -> dict:
    m = vx._m
    atlas = vx.tex_atlas()
    draw_new_slots(atlas)
    draw_square_slots(atlas)
    return {
        # the upper floors' faded salmon plaster, peeled in patches (IMG_4273, 4274)
        "w_rosa": m("w_rosa", None, 0.92, tex=vx.tex_plaster(COL["rosa"], 211, amount=0.022, blotch=0.04,
                                                          patches=0.14)),
        # the ground floors: cream render worn to grey cement (Via Portcile), grey render (Via Garibaldi)
        "w_crema": m("w_crema", None, 0.94, tex=vx.tex_plaster(COL["crema"], 212, amount=0.03, blotch=0.08,
                                                            patches=0.1)),
        "w_grigio": m("w_grigio", None, 0.94, tex=vx.tex_plaster(COL["grigio"], 213, amount=0.03, blotch=0.05)),
        "t_bianco": m("t_bianco", vx._lighter(COL["bianco"], 1.04), 0.8),
        "win": m("win", None, 0.55, tex=atlas),
        "rail_white": m("rail_white", None, 0.6, tex=tex_bars(), double=True, mask=True),
        "rail_iron": m("rail_iron", None, 0.5, 0.4, tex=vx.tex_rail("iron"), double=True, mask=True),
        "roof": m("roof", None, 0.9, tex=vx.tex_plaster(COL["tetto"], 214, amount=0.05, blotch=0.06), double=True),
        "stone": m("stone", (214, 208, 194), 0.8),
        "dark": m("dark", (40, 40, 42), 0.5, 0.5),
        "sign": m("sign", None, 0.6, tex=tex_amarsi(), double=True, mask=True),
        "ac": m("ac", (222, 222, 216), 0.6),
    }


vx.TILE["roof"] = 3.0


# ------------------------------------------------------------------------------------------------- fronts
class Front(vx.Front):
    """a Via XX Settembre front, with this house's windows and doors (spec 'slots': (x, floor or 'gf', slot) for
    the openings whose look differs from the street's default) and its ground-floor openings standing on the
    street where each one is (spec 'street': the street above the model's foot at the front's two ends)"""

    def layout(self):
        super().layout()
        sp = self.sp
        # French windows that open onto a slab drawn by the house itself (the square's cantilever): no balcony
        skip = [sp["floors"][k] for k in sp.get("no_balcony", [])]
        self.balconies = [bl for bl in self.balconies if bl[1] not in skip]
        s0, s1 = sp.get("street", (0.0, 0.0))
        for o in self.ops:
            level = "gf" if o.y1 <= sp["gf"] else next(k for k in range(len(sp["floors"]) - 1, -1, -1)
                                                       if o.y0 >= sp["floors"][k] - 0.01)
            o.slot = {"win": "win_roller", "fr": "fr_roller"}.get(o.kind, o.slot) if level != "gf" else o.slot
            for x, lv, slot in sp.get("slots", []):
                if lv == level and abs(o.xc - x) < 0.05:
                    o.slot = slot
            if level == "gf":
                dy = s0 + (s1 - s0) * o.xc / self.W
                o.y0 += dy
                o.y1 += dy


S = vx.S
# Via Portcile, east: x from the south end (left, as seen from the street) to the corner on Via Garibaldi
EAST = S(gf=4.3, floors=[4.5, 7.5], eave=11.0, bays=[1.0, 5.0, 7.4, 9.9], upper=["w..w", ".www"],
         gfo=[(1.0, 0.6, "win"), (3.0, 0.7, "win"), (5.0, 1.0, "door_brown"), (9.6, 2.7, "garage")],
         slots=[(1.0, "gf", "win_grill"), (3.0, "gf", "win_brown"), (5.0, "gf", "door_planks"),
                (9.6, "gf", "garage_cream"), (9.9, 0, "win_lace")],
         gfw=[(0.0, 99.0, "crema")], lesene=(False, False), cornice=0.12, plinth=False, street=STREET["east"])
# Via Garibaldi, north: x from the corner on Via Portcile (left) westwards
NORTH = S(gf=4.3, floors=[4.5, 7.5], eave=11.6, bays=[2.6, 6.4, 10.0, 13.4], upper=["bwww", "bwww"], balw=2.2,
          gfo=[(1.2, 0.8, "win"), (6.4, 1.0, "door_brown"), (10.0, 1.0, "win")],
          slots=[(1.2, "gf", "win_grill"), (10.0, "gf", "win_grill")],
          gfw=[(0.0, 99.0, "grigio")], lesene=(False, False), cornice=0.12, plinth=False, street=STREET["north"])


# the square, south: the eastern part (x from its west end, as seen from the square) and the western part, 1.2 m
# back (x from the lane on the west)
SOUTH_E = S(gf=4.3, floors=[4.5, 7.5], eave=11.0, bays=[1.6, 5.4], upper=["bb", "wb"], no_balcony=[0],
            gfo=[(4.1, 1.4, "door_brown")],
            slots=[(4.1, "gf", "door_brown_planks"), (1.6, 0, "fr_white"), (5.4, 0, "fr_white")],
            gfw=[(0.0, 99.0, "crema")], lesene=(False, False), string=False, cornice=0.12, plinth=False,
            street=(0.05, 0.0))
SOUTH_W = S(gf=4.3, floors=[4.5, 7.5], eave=11.6, bays=[1.6, 4.5], upper=["ww", "ww"],
            gfo=[(1.9, 1.4, "cafe"), (4.5, 0.9, "win")], slots=[(4.5, "gf", "win_brown")],
            gfw=[(0.0, 99.0, "crema")], lesene=(False, False), string=False, cornice=0.12, plinth=False,
            street=(0.26, 0.05))


def square_extras(b: vx.B, a, c, L):
    """on the square's eastern front (frame of the face a-c): the long slab over the ground floor, the deep slab at
    the eave with the air-conditioning unit, and the AMARSI sign beside the door (IMG_4099, 4108)"""
    M, _ = vx.front_matrix(a, c, 0.0)
    w = vx.B()
    w.box("t_bianco", -0.25, L, 4.3, 4.48, 0.0, 1.25)          # the cantilever over the ground floor
    w.box("t_bianco", 3.2, L, 10.78, 10.96, 0.0, 0.9)          # the deep slab at the eave
    w.box("ac", 5.9, 6.75, 10.96, 11.5, 0.08, 0.38)            # the air-conditioning unit on it
    w.quad("sign", 5.4, 6.4, 1.95, 2.45, 0.03, (0, 0, 1, 1))
    b.place(w, M)


def meter_boxes(b: vx.B, a, c):
    """the white electricity meter boxes at the foot of the Via Portcile front's south end (IMG_4099)"""
    M, _ = vx.front_matrix(a, c, 0.0)
    w = vx.B()
    w.box("t_bianco", 0.25, 0.75, 0.3, 1.0, 0.0, 0.22)
    w.box("t_bianco", 0.25, 0.75, 1.05, 1.6, 0.0, 0.22)
    b.place(w, M)


def sloped_wall(b: vx.B, a, c, y_foot, mat):
    """a plain wall from a to c (model x/z, outward as ordered) from y_foot up to the roof over it, the ridge's
    corner included where the wall crosses it"""
    pts = [a, c]
    za, zc = to_world(*a)[1], to_world(*c)[1]
    if (za - RIDGE_Z) * (zc - RIDGE_Z) < 0:
        t = (RIDGE_Z - za) / (zc - za)
        pts = [a, (a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t), c]
    L = math.hypot(c[0] - a[0], c[1] - a[1])
    ring = [(a[0], y_foot, a[1]), (c[0], y_foot, c[1])]
    ring += [(p[0], roof_y(to_world(*p)[1]), p[1]) for p in reversed(pts)]
    uv = []
    for x, y, z in ring:
        s = math.hypot(x - a[0], z - a[1])
        uv.append((s / vx.tile_of(mat), y / vx.tile_of(mat)))
    b.poly(mat, ring, uv)
    return L


def gable(b: vx.B, a, c, y_from, mat):
    """the part of an end wall (a to c, outward as ordered) above y_from, up to the roof, as a face of its own"""
    pts = [a, c]
    za, zc = to_world(*a)[1], to_world(*c)[1]
    if (za - RIDGE_Z) * (zc - RIDGE_Z) < 0:
        t = (RIDGE_Z - za) / (zc - za)
        pts = [a, (a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t), c]
    tops = [max(y_from, roof_y(to_world(*p)[1])) for p in reversed(pts)]
    if max(tops) - y_from < 0.05:
        return                                   # the roof meets this wall at its eave: no gable
    ring = [(a[0], y_from, a[1]), (c[0], y_from, c[1])]
    ring += [(p[0], t, p[1]) for p, t in zip(reversed(pts), tops)]
    uv = [(math.hypot(x - a[0], z - a[1]) / vx.tile_of(mat), y / vx.tile_of(mat)) for x, y, z in ring]
    b.poly(mat, ring, uv)


def roof(b: vx.B, fp: Polygon):
    """the two pitches over the outline (and an overhang round it), split on the ridge, each one flat"""
    big = fp.buffer(OVERHANG, join_style="mitre")
    zr = RIDGE_Z - ORIGIN[1]
    x0, z0, x1, z1 = big.bounds
    for half in (shapely_box(x0 - 1, z0 - 1, x1 + 1, zr), shapely_box(x0 - 1, zr, x1 + 1, z1 + 1)):
        part = big.intersection(half)
        for g in getattr(part, "geoms", [part]):
            if g.geom_type != "Polygon" or g.area < 0.01:
                continue
            v, f = trimesh.creation.triangulate_polygon(g, engine="earcut")
            ys = [roof_y(to_world(x, z)[1]) + 0.02 for x, z in v]
            m = trimesh.Trimesh(np.column_stack([v[:, 0], ys, v[:, 1]]), f, process=False)
            if m.face_normals[0][1] < 0:
                m.faces = m.faces[:, ::-1]
            b.add("roof", m)


def attic_window(b: vx.B, a, c, u, y):
    """the small window in the gable on Via Portcile (IMG_4273): 0.6 m square with a white frame"""
    M, _ = vx.front_matrix(a, c, 0.0)
    w = vx.B()
    w.quad("win", u - 0.3, u + 0.3, y, y + 0.6, 0.02, vx.slot_uv("win_roller"))
    for x0, x1, ya, yb in ((u - 0.42, u - 0.3, y - 0.08, y + 0.72), (u + 0.3, u + 0.42, y - 0.08, y + 0.72),
                           (u - 0.42, u + 0.42, y + 0.6, y + 0.72), (u - 0.46, u + 0.46, y - 0.1, y)):
        w.box("t_bianco", x0, x1, ya, yb, 0.0, 0.05)
    b.place(w, M)


SOURCES = [
    {"photo": "survey:photos by the repository owner, Via Portcile and Via Garibaldi, December 2026 "
              "(reference/to-generate-3d-models/archiotto-via-portcile-via-garibaldi, IMG_4270, 4272, 4273, 4274, "
              "4277)",
     "note": "the salmon plaster and its white string courses, the gable on Via Portcile and its small window, the "
             "ground floors (cream render worn to cement, grey render on Via Garibaldi), the Centro Caritas plank "
             "door, the garage of four leaves with its glazed transom, the window with lace curtains, the roller "
             "shutters, the balconies with white bars and the grilled window by the corner. The western part of the "
             "Via Garibaldi front is hidden by bins and cars: its windows follow the same rhythm; the west and "
             "south walls are not in the photos (plain plaster)"},
    {"photo": "survey:photos by the repository owner from the square south of the house, December 2026 (IMG_4099, "
              "4108, 4109, sent in the chat; not added to reference/ because people sit at the cafe tables in them)",
     "note": "the square side: the AMARSI door and its oval sign, the cantilevered slab over the ground floor and the "
             "white French windows on it, the second-floor balcony, the deep slab at the eave with the air "
             "conditioner, the meter boxes at the corner, the cafe's glazed door and the window with a brown shutter "
             "in the western part, set back"},
    {"photo": "lidar:Regione Sardegna, LiDAR 2008 DSM/DTM 1 m",
     "note": "the ridge (about 13 m, east-west, 5 m from the Via Garibaldi front) and the eaves (11-11.6 m)"},
    {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "the light roof"},
    {"photo": "osm:OpenStreetMap contributors (ODbL): the outline (way 1571752594) as the published world has it"},
]


def build(out: Path = OUT):
    mats = materials()
    b = vx.B()
    fp = Polygon([to_model(*p) for p in RING]).buffer(0)
    ring = [to_model(*p) for p in RING]
    fronts = {"east": ((3315.63, -667.07), (3317.68, -681.59), EAST),
              "north": ((3317.68, -681.59), (3302.46, -681.85), NORTH),
              "south_e": ((3307.96, -668.19), (3315.63, -667.07), SOUTH_E),
              "south_w": ((3302.0, -670.34), (3308.08, -669.38), SOUTH_W)}
    done = []
    for name, (A, C, sp) in fronts.items():
        a, c = vx.outward(to_model(*A), to_model(*C), fp)
        M, L = vx.front_matrix(a, c, 0.0)
        fr = Front(L, sp, "w_rosa", "t_bianco", 7 + list(fronts).index(name))
        b.place(fr.build(), M)
        done.append(LineString([a, c]))
        gable(b, a, c, sp["eave"], "w_rosa")
        if name == "east":
            attic_window(b, a, c, 7.0, 11.55)
            meter_boxes(b, a, c)
        if name == "south_e":
            square_extras(b, a, c, L)
    for p, q in zip(ring, ring[1:] + ring[:1]):
        mid = Point((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        if any(d.distance(mid) < 0.25 for d in done):
            continue
        a, c = vx.outward(p, q, fp)
        sloped_wall(b, a, c, -1.0, "w_rosa")
    roof(b, fp)
    tris = b.save(out / "model.glb", mats, "via_garibaldi_caritas")
    meta = {
        "name": "Via Garibaldi angolo Via Portcile, casa del Centro Caritas",
        "x": ORIGIN[0], "z": ORIGIN[1], "y": Y0, "yaw": 0.0,
        "replaces": [REPLACES],
        # until the next world release rebuilds the block without it (replaces), the client hides the generated
        # building inside these boxes (model frame); they reach 0.3 m past its walls, whose triangles stand on the
        # outline, and stop short of the neighbours (the lane to the west, Via Portcile to the east)
        "hide": HIDE,
        "collide": [{"poly": [[round(x, 2), round(z, 2)] for x, z in ring], "top": round(RIDGE_Y, 2)}],
        "license": "CC BY-SA 4.0",
        "author": "Andrea",
        "sources": SOURCES,
    }
    (out / "model.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False) + "\n")
    return tris


def main():
    print("via_garibaldi_caritas", build(), "triangles")


if __name__ == "__main__":
    main()
