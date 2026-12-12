"""Hotel Riviera on the port of Carloforte (Corso Battellieri), outside, with the hall, the lounge and the breakfast
room on the ground floor.

Where it is: the east end of DBGT building EDIFC_79686 (839 m2, mapped together with the lower house west of it),
across the lane south of the Cine Teatro Cavallera. The DBGT gives the front on the port (x 3386.2, 25.9 m long),
the north side on the lane (z -398.63) and the south side, slanting along the street to the west-north-west. The
LiDAR 2008 (1 m) gives the west end of the tall block (x 3362.6: the house west of it is 9-11 m high), the main roof
at 16.0-16.5 m, a 13 m strip 3.5 m deep along the front of the south part (the floors below the fourth stand flush
with the ground floor there, the fourth stands back) and, in the north part, the upper floors 2.2 m behind the
ground floor, whose roof is a terrace at 4 m. The regional 10 cm orthophoto 2022 (oblique: tall things lean east)
gives the roof: the glass penthouse at the front, a white plant room with two fans behind it, the air conditioners
along the north parapet, and a terrace with tables at the south-east corner.

The fronts, from the photos (the contributor's own, 2026, and trolvag 2012 on Wikimedia Commons, CC BY-SA 3.0):
- east, on the port: the ground floor with an arched French window, a pair of arches (the left one a white niche
  with a railing, the right one glazed), the white portal with the arched glass door and the flags, two shop windows
  with white awnings; above it, from the south: a narrow wing (one window a floor, a corner balcony on the second
  floor, a solid parapet on top), a wing with two windows a floor (French windows with low rails on the first,
  a common balcony on the second, one window and balcony on the third), both flush with the ground floor and with a
  terrace on top; the vertical "HOTEL RIVIERA" sign on the north return of that wing; then the north part, set back
  over the first floor terrace: three window columns, a long balcony on the second floor, single balconies on the
  third, a railing on top, the corner bay with a ledge instead; the fourth floor behind, with the wall lights, the
  arched window at the north end, white pilasters and a white cornice all round; the glass penthouse on the roof
  (the contributor's photo: in 2012 it was a cream box with a pergola);
- north, on the lane (trolvag 2012, the contributor's night photo): doors with awnings and an arched door on the
  ground floor, five bays of French windows with balconies on thick slabs over scalloped brackets, white
  bombe' railings near the port and wrought ones with arches and scrolls further in; floodlights on the band;
- the south and west sides are not in any open photo: the south one is drawn with the same bays as the north one,
  the west one, over the roof of the next house, blind.
The red is the current one (the contributor's 2026 photo: a bright red; in 2012 it was darker).

Inside, walkable (collide floors): the hall with the reception, the lounge behind the arches, the breakfast room
behind the shop windows; the back of the ground floor and the upper floors are closed.

Model frame: x east, y up, z south (yaw 0), origin at (3374.4, -385.7) on the street level of the entrance.
Run: .venv/bin/python assets/src/riviera.py -> assets/models/hotel_riviera/model.{glb,json}
"""
from __future__ import annotations

import io
import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy.ndimage import gaussian_filter
from shapely.geometry import LineString, MultiLineString, Point, Polygon, box as sbox
from shapely.ops import linemerge, unary_union
from trimesh.visual.material import PBRMaterial

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "assets" / "models" / "hotel_riviera"
FONT_DIRS = (Path("/usr/share/fonts/truetype/liberation"), Path("/usr/share/fonts/truetype/dejavu"),
             Path("/usr/share/fonts/truetype/freefont"))


def _font(size: int, names=("LiberationSerif-Regular.ttf", "DejaVuSerif.ttf", "FreeSerif.ttf")):
    """A serif font where installed (the model is regenerated at publish time, on CI runners too); Pillow's
    default where none is: never a crash over the lettering."""
    for d in FONT_DIRS:
        for n in names:
            if (d / n).exists():
                return ImageFont.truetype(str(d / n), size)
    return ImageFont.load_default(size)


# ------------------------------------------------------------------------------------------------- dimensions
CX, CZ = 3374.40, -385.70          # model origin (local x, z)
Y0 = 1.22                          # the street at the entrance (game terrain 1.21)
XF = 11.80                         # ground floor front, and the south wings' front (DBGT x 3386.2)
XD = 9.60                          # floors 1-3 of the north part (LiDAR: the 13 m strip ends at x 3384)
X4 = 8.20                          # the fourth floor (LiDAR: 16 m from x 3382.6)
XW = -11.80                        # west end of the tall block (LiDAR x 3362.6)
ZN = -12.93                        # north side on the lane (DBGT z -398.63)
ZS = 12.96                         # south-east corner (DBGT z -372.74)
ZBD = 0.0                          # where the north part meets the south wings (13 m along the front)
SD = (0.93148, 0.36371)            # the south side, west to east (DBGT EDIFC_79686)
SET4 = 2.2                         # the fourth floor stands back from the south side (LiDAR)


def zs(x: float) -> float:
    """z of the south side at x"""
    return ZS + (x - XF) * SD[1] / SD[0]


def z4(x: float) -> float:
    """z of the fourth floor's south wall at x"""
    return zs(x) - SET4 / SD[0]


ZSW = zs(XW)                       # 3.745: south-west corner
FL = (0.0, 3.95, 6.85, 9.80, 12.75)   # floor levels (photos, LiDAR: 13 m at the terrace, 16.4 at the cornice)
ROOF = 15.75
TOP = 16.40                        # top of the cornice and parapet
FLOOR = 0.30                       # the ground floor inside (the street rises 0.3 m along the south side)
CEIL = 3.70
T = 0.35                           # outer walls
PH = (1.6, 6.6, -11.4, 3.4, 18.95)  # penthouse: x0, x1, z0, z1, top

G = Polygon([(XW, ZN), (XF, ZN), (XF, ZS), (XW, ZSW)])                          # ground floor
U = Polygon([(XW, ZN), (XD, ZN), (XD, ZBD), (XF, ZBD), (XF, ZS), (XW, ZSW)])   # floors 1-3
F4 = Polygon([(XW, ZN), (X4, ZN), (X4, z4(X4)), (XW, z4(XW))])                  # fourth floor


# ------------------------------------------------------------------------------------------------- textures
def _noise(n, sigma, seed, wrap=True):
    r = np.random.default_rng(seed).standard_normal((n, n))
    a = gaussian_filter(r, sigma, mode="wrap" if wrap else "reflect")
    return (a - a.mean()) / (a.std() + 1e-9)


def _fbm(n, seed, sigmas=(1.0, 3.0, 9.0, 27.0), weights=(0.15, 0.25, 0.35, 0.25)):
    return sum(w * _noise(n, s, seed + i) for i, (s, w) in enumerate(zip(sigmas, weights)))


def _jpeg(img: Image.Image, q=86) -> Image.Image:
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "JPEG", quality=q)
    buf.seek(0)
    out = Image.open(buf)
    out.load()
    return out


def tex_plaster(rgb, n=512, seed=21, amount=0.07, blotch=0.05) -> Image.Image:
    """Smooth plaster, sponged: fine grain and soft darker clouds (the photos)."""
    f = _fbm(n, seed) * amount + _noise(n, 40, seed + 9) * blotch
    img = np.clip(np.array(rgb, float)[None, None, :] * (1 + f[..., None]), 0, 255)
    return _jpeg(Image.fromarray(img.astype(np.uint8)))


def tex_tiles(rgb, n=512, tiles=2, joint=(150, 146, 138), seed=5, var=0.05, jw=3) -> Image.Image:
    rng = np.random.default_rng(seed)
    img = np.zeros((n, n, 3))
    s = n // tiles
    for i in range(tiles):
        for j in range(tiles):
            img[i * s:(i + 1) * s, j * s:(j + 1) * s] = np.array(rgb) * (1 + rng.normal(0, var))
    img *= (1 + 0.04 * _fbm(n, seed + 3))[..., None]
    for k in range(tiles):
        img[k * s:k * s + jw, :] = joint
        img[:, k * s:k * s + jw] = joint
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def tex_marble(n=512, seed=8) -> Image.Image:
    """the hall: light marble slabs, 0.6 m, soft veins"""
    v = _noise(n, 6, seed) + 0.5 * _noise(n, 2, seed + 1)
    veins = np.exp(-np.abs(np.sin(v * 3.0 + np.linspace(0, 6, n)[None, :])) * 9)
    base = np.array([232, 226, 214], float)
    img = base[None, None, :] * (1 - 0.10 * veins[..., None]) * (1 + 0.02 * _noise(n, 1, seed + 2)[..., None])
    s = n // 2
    for k in range(2):
        img[k * s:k * s + 2, :] = (200, 194, 184)
        img[:, k * s:k * s + 2] = (200, 194, 184)
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def tex_wood(n=512, seed=4, rgb=(150, 108, 72)) -> Image.Image:
    """oak boards, 0.16 m wide, running along x"""
    rng = np.random.default_rng(seed)
    img = np.zeros((n, n, 3))
    rows = 12
    s = n // rows
    grain = gaussian_filter(rng.standard_normal((n, n)), (0.7, 14), mode="wrap")
    grain = grain / (grain.std() + 1e-9)
    for r in range(rows):
        c = np.array(rgb) * (1 + rng.normal(0, 0.07))
        img[r * s:(r + 1) * s] = c
        img[r * s:r * s + 2] = c * 0.6
        off = rng.integers(0, n)
        img[r * s:(r + 1) * s, off:off + 2] = c * 0.6
    img *= (1 + 0.06 * grain)[..., None]
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def tex_rail(kind="bars", w=256, h=256) -> Image.Image:
    """Railings, white paint, alpha mask: w = 0.48 m along, h = 1.0 m up. bars: straight balusters with a lower
    and a middle rail (the bombe' railings of the front); ornate: balusters under small arches, scrolls at the
    bottom (the wrought railings of the north side, photo 3)."""
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    col = (238, 236, 230, 255)
    px = w / 0.48                       # pixels per metre along
    py = h / 1.0
    Y = lambda v: h - 1 - v * py        # noqa: E731
    if kind == "bars":
        for k in range(5):                 # balusters every 9.6 cm, 2.2 cm thick (photos 2, 4)
            x = (k + 0.5) * w / 5
            d.rectangle([x - 6, Y(0.97), x + 6, Y(0.0)], fill=col)
        d.rectangle([0, Y(0.13), w, Y(0.10)], fill=col)
        d.rectangle([0, Y(0.035), w, Y(0.0)], fill=col)
    else:
        for k in range(4):
            x = (k + 0.5) * w / 4
            d.rectangle([x - 5, Y(0.97), x + 5, Y(0.0)], fill=col)
        step = w / 4
        for k in range(5):                          # arches between the balusters, under the top rail
            x0 = (k - 0.5) * step
            d.arc([x0, Y(0.92), x0 + step, Y(0.74)], 180, 360, fill=col, width=8)
        d.rectangle([0, Y(0.705), w, Y(0.67)], fill=col)
        for k in range(4):                          # scrolls (C pairs) at the bottom
            x0 = k * step
            r = step * 0.24
            d.arc([x0 + step * 0.5 - 2 * r, Y(0.30), x0 + step * 0.5, Y(0.30) + 2 * r], 90, 360, fill=col, width=7)
            d.arc([x0 + step * 0.5, Y(0.30), x0 + step * 0.5 + 2 * r, Y(0.30) + 2 * r], 180, 450, fill=col, width=7)
            d.ellipse([x0 + step * 0.5 - 5, Y(0.15) - 5, x0 + step * 0.5 + 5, Y(0.15) + 5], outline=col, width=6)
        d.rectangle([0, Y(0.33), w, Y(0.305)], fill=col)
        d.rectangle([0, Y(0.03), w, Y(0.0)], fill=col)
    return img


# window leaves: one atlas (slot name -> pixel box); painted at 180 px/m
ATLAS_W, ATLAS_H = 1024, 1024
SLOTS = {"fr2": (0, 0, 288, 400), "fr1": (288, 0, 456, 400), "arch": (456, 0, 744, 480), "w3": (0, 480, 420, 800),
         "door": (744, 0, 1024, 480), "fr3": (420, 480, 860, 880)}


def _leaf_glass(d: ImageDraw.ImageDraw, img: Image.Image, box, seed, curtain=True):
    x0, y0, x1, y1 = [int(v) for v in box]
    gw, gh = x1 - x0, y1 - y0
    if gw < 4 or gh < 4:
        return
    yy = np.linspace(0, 1, gh)[:, None]
    xx = np.linspace(0, 1, gw)[None, :]
    sky = np.array([128, 150, 160]) * (1 - yy[..., None] * 0.6) + np.array([38, 46, 52]) * yy[..., None] * 0.6
    streak = np.exp(-((xx - yy * 0.6 - 0.15) ** 2) / 0.004)[..., None] * 34
    g = sky + streak
    if curtain:   # white curtains gathered at the sides of the leaf, a sheer one across the middle, folds
        rng = np.random.default_rng(seed)
        folds = 0.5 + 0.5 * np.sin(xx * (16 + rng.integers(0, 6)) * math.pi + rng.uniform(0, 6))
        side = rng.uniform(0.16, 0.3)
        drawn = ((xx < side) | (xx > 1 - side)).astype(float)
        cover = np.clip(drawn * (0.8 + 0.18 * folds) + (1 - drawn) * rng.uniform(0.15, 0.45), 0, 1)
        cover = np.broadcast_to(cover, (gh, gw))[..., None]
        cur = np.array([234, 230, 218]) * (0.82 + 0.18 * folds)[..., None]
        g = g * (1 - cover) + cur * cover
    img.paste(Image.fromarray(np.clip(g, 0, 255).astype(np.uint8)), (x0, y0))


def _french(img, d, box, leaves, seed, frame=(242, 241, 236), fan=False, panel=False):
    x0, y0, x1, y1 = box
    f = 10
    d.rectangle(box, fill=frame)
    top = y0
    if fan:     # semicircular fanlight with radial bars over the leaves
        r = (x1 - x0) / 2
        cx, cy = (x0 + x1) / 2, y0 + r
        top = int(cy)
        _leaf_glass(d, img, (x0 + f, y0 + f, x1 - f, top), seed, curtain=False)
        mask = Image.new("L", img.size, 0)
        ImageDraw.Draw(mask).pieslice([x0, y0, x1, y0 + 2 * r], 180, 360, fill=255)
        bg = Image.new("RGB", img.size, frame)
        ring = Image.new("L", img.size, 0)
        ImageDraw.Draw(ring).pieslice([x0 + f, y0 + f, x1 - f, y0 + 2 * r - f], 180, 360, fill=255)
        img.paste(bg, (0, 0), Image.fromarray((np.array(mask) - np.array(ring)).clip(0, 255).astype(np.uint8)))
        for k in range(1, 4):
            a = math.pi * k / 4
            d.line([cx, cy, cx - math.cos(a) * r, cy - math.sin(a) * r], fill=frame, width=6)
        d.rectangle([x0, top - f // 2, x1, top + f // 2], fill=frame)
        top += f // 2
    lw = (x1 - x0) / leaves
    for k in range(leaves):
        lx0, lx1 = x0 + k * lw, x0 + (k + 1) * lw
        gy1 = y1 - f - (int((y1 - y0) * 0.22) if panel else 0)
        _leaf_glass(d, img, (lx0 + f, top + f, lx1 - f, gy1), seed + k)
        if panel:
            d.rectangle([lx0 + f + 6, gy1 + 8, lx1 - f - 6, y1 - f - 8], outline=(214, 212, 206), width=3)
        d.rectangle([lx0 + (lw - 8 if k < leaves - 1 else f + 4), (top + y1) / 2 - 14,
                     lx0 + (lw - 4 if k < leaves - 1 else f + 8), (top + y1) / 2 + 14], fill=(150, 150, 150))


def tex_windows() -> Image.Image:
    img = Image.new("RGB", (ATLAS_W, ATLAS_H), (242, 241, 236))
    d = ImageDraw.Draw(img)
    _french(img, d, SLOTS["fr2"], 2, 1)
    _french(img, d, SLOTS["fr1"], 1, 3)
    _french(img, d, SLOTS["arch"], 2, 5, fan=True)
    _french(img, d, SLOTS["w3"], 3, 7)
    _french(img, d, SLOTS["fr3"], 3, 9)
    # a solid door (the back of the hall, the service door on the lane): white panels
    x0, y0, x1, y1 = SLOTS["door"]
    d.rectangle(SLOTS["door"], fill=(236, 234, 228))
    for (a, b) in ((0.08, 0.46), (0.54, 0.92)):
        d.rectangle([x0 + (x1 - x0) * a, y0 + 30, x0 + (x1 - x0) * b, y0 + (y1 - y0) * 0.45], outline=(200, 198, 190), width=5)
        d.rectangle([x0 + (x1 - x0) * a, y0 + (y1 - y0) * 0.52, x0 + (x1 - x0) * b, y1 - 30], outline=(200, 198, 190), width=5)
    return _jpeg(img, 90)


def tex_flags() -> Image.Image:
    """EU, Italy, Sardinia (the four Moors), side by side, 300 x 200 each"""
    img = Image.new("RGB", (1024, 256), (255, 255, 255))
    d = ImageDraw.Draw(img)
    # EU
    d.rectangle([0, 0, 300, 200], fill=(0, 51, 153))
    for k in range(12):
        a = 2 * math.pi * k / 12
        cx, cy = 150 + 60 * math.sin(a), 100 - 60 * math.cos(a)
        pts = [(cx + (10 if j % 2 == 0 else 4) * math.sin(math.pi * j / 5), cy - (10 if j % 2 == 0 else 4) * math.cos(math.pi * j / 5))
               for j in range(10)]
        d.polygon(pts, fill=(255, 204, 0))
    # Italy
    d.rectangle([340, 0, 440, 200], fill=(0, 146, 70))
    d.rectangle([440, 0, 540, 200], fill=(244, 245, 240))
    d.rectangle([540, 0, 640, 200], fill=(206, 43, 55))
    # Sardinia: red cross on white, four black heads with white bands, facing away from the pole
    x0 = 680
    d.rectangle([x0, 0, x0 + 300, 200], fill=(246, 246, 242))
    d.rectangle([x0 + 135, 0, x0 + 165, 200], fill=(200, 30, 40))
    d.rectangle([x0, 85, x0 + 300, 115], fill=(200, 30, 40))
    for (hx, hy) in ((x0 + 68, 42), (x0 + 232, 42), (x0 + 68, 158), (x0 + 232, 158)):
        d.ellipse([hx - 22, hy - 26, hx + 22, hy + 26], fill=(22, 22, 22))
        d.polygon([(hx - 20, hy - 14), (hx + 22, hy - 20), (hx + 22, hy - 10), (hx - 22, hy - 4)], fill=(246, 246, 242))
    return _jpeg(img, 90)


FLAG_UV = {"eu": (0, 300), "it": (340, 640), "sar": (680, 980)}


# ------------------------------------------------------------------------------------------------- materials
def _m(name, rgb, rough=0.85, metal=0.0, tex=None, double=False, alpha=None, mask=False, cutoff=0.5):
    kw = dict(name=name, metallicFactor=metal, roughnessFactor=rough, doubleSided=double)
    if tex is not None:
        kw["baseColorTexture"] = tex
        kw["baseColorFactor"] = [255, 255, 255, 255]
        if mask:
            kw["alphaMode"] = "MASK"
            kw["alphaCutoff"] = cutoff
    else:
        kw["baseColorFactor"] = [*rgb, 255 if alpha is None else alpha]
    if alpha is not None and tex is None:
        kw["alphaMode"] = "BLEND"
    return PBRMaterial(**kw)


RED = (198, 88, 66)
TILE = {"red": 2.0, "terrace": 1.2, "roof": 1.2, "marble": 1.2, "wood_floor": 2.0}


def materials() -> dict[str, PBRMaterial]:
    return {
        "red": _m("red", None, 0.9, tex=tex_plaster(RED, amount=0.035, blotch=0.025)),
        "white": _m("white", (238, 236, 229), 0.8),
        "windows": _m("windows", None, 0.35, tex=tex_windows()),
        "glass": _m("glass", (180, 205, 215), 0.05, 0.1, alpha=70, double=True),
        "glass_blue": _m("glass_blue", (150, 185, 205), 0.05, 0.2, alpha=120, double=True),
        "rail": _m("rail", None, 0.5, tex=tex_rail("bars"), double=True, mask=True, cutoff=0.3),
        "rail_ornate": _m("rail_ornate", None, 0.5, tex=tex_rail("ornate"), double=True, mask=True, cutoff=0.3),
        "metal": _m("metal", (236, 235, 230), 0.45, 0.2, double=True),
        "dark": _m("dark", (34, 35, 37), 0.5, 0.4),
        "canvas": _m("canvas", (238, 235, 226), 0.9, double=True),
        "terrace": _m("terrace", None, 0.85, tex=tex_tiles((198, 190, 176), seed=6)),
        "roof": _m("roof", None, 0.9, tex=tex_tiles((184, 152, 136), tiles=4, joint=(140, 118, 104), seed=9, var=0.06, jw=2)),
        "marble": _m("marble", None, 0.3, tex=tex_marble()),
        "wood_floor": _m("wood_floor", None, 0.6, tex=tex_wood()),
        "plaster_in": _m("plaster_in", (238, 232, 218), 0.9),
        "wood_dark": _m("wood_dark", (88, 58, 38), 0.55),
        "fabric": _m("fabric", (196, 180, 152), 0.95),
        "fabric_blue": _m("fabric_blue", (52, 76, 108), 0.95),
        "cloth": _m("cloth", (246, 245, 240), 0.9),
        "chair": _m("chair", (60, 58, 56), 0.6),
        "chair_white": _m("chair_white", (232, 230, 224), 0.5),
        "lamp_light": PBRMaterial(name="lamp_light", baseColorFactor=[240, 236, 222, 255], metallicFactor=0.0,
                                  roughnessFactor=0.3),
        "flags": _m("flags", None, 0.9, tex=tex_flags(), double=True),
        "pot": _m("pot", (236, 234, 228), 0.6),
        "soil": _m("soil", (78, 60, 44), 1.0),
        "foliage": _m("foliage", (64, 98, 52), 0.85),
        "foliage_light": _m("foliage_light", (104, 132, 70), 0.85),
        "flowers": _m("flowers", (206, 40, 52), 0.8),
        "ac": _m("ac", (196, 198, 196), 0.6, 0.3),
        "steel": _m("steel", (150, 152, 154), 0.4, 0.7),
        "door_wood": _m("door_wood", (110, 74, 46), 0.6),
        "bottle": _m("bottle", (60, 96, 70), 0.15, 0.2),
    }


# ------------------------------------------------------------------------------------------------- builder
class B:
    """Meshes grouped by material, in the model frame. Textured materials get planar UVs (metres / TILE) along the
    face unless a mesh brings its own (metadata uv)."""

    def __init__(self):
        self.parts: dict[str, list[trimesh.Trimesh]] = {}

    def add(self, mat, *meshes):
        for m in meshes:
            if m is not None and len(m.faces):
                self.parts.setdefault(mat, []).append(m)

    def box(self, mat, x0, x1, y0, y1, z0, z1):
        if x1 - x0 < 1e-4 or y1 - y0 < 1e-4 or z1 - z0 < 1e-4:
            return
        b = trimesh.creation.box((x1 - x0, y1 - y0, z1 - z0))
        b.apply_translation(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
        self.add(mat, b)

    def mesh(self, mat, m: trimesh.Trimesh, matrix=None):
        if matrix is not None:
            m = m.copy()
            m.apply_transform(matrix)
        self.add(mat, m)

    def save(self, path: Path, mats: dict) -> int:
        scene = trimesh.Scene()
        tris = 0
        for name, meshes in sorted(self.parts.items()):
            mat = mats[name]
            if getattr(mat, "baseColorTexture", None) is not None:
                vs, fs, uvs, off = [], [], [], 0
                for mm in meshes:
                    if "uv" in mm.metadata:
                        v, f, uv = np.asarray(mm.vertices), np.asarray(mm.faces), np.asarray(mm.metadata["uv"], float)
                    else:
                        c = mm.copy()
                        c.unmerge_vertices()
                        v, f = np.asarray(c.vertices), np.asarray(c.faces)
                        uv = np.zeros((len(v), 2))
                        for k, n in enumerate(c.face_normals):
                            i = f[k]
                            p = v[i]
                            ax = int(np.argmax(np.abs(n)))
                            if ax == 1:
                                uv[i] = p[:, [0, 2]]
                            elif ax == 0:
                                uv[i] = np.stack([p[:, 2] * -np.sign(n[0]), p[:, 1]], 1)
                            else:
                                uv[i] = np.stack([p[:, 0] * np.sign(n[2]), p[:, 1]], 1)
                        uv = uv / TILE.get(name, 1.0)
                    vs.append(v)
                    fs.append(f + off)
                    uvs.append(uv)
                    off += len(v)
                m = trimesh.Trimesh(np.vstack(vs), np.vstack(fs), process=False)
                m.visual = trimesh.visual.TextureVisuals(uv=np.vstack(uvs), material=mat)
            else:
                m = trimesh.util.concatenate(meshes)
                m.visual = trimesh.visual.TextureVisuals(uv=np.zeros((len(m.vertices), 2)), material=mat)
            scene.add_geometry(m, node_name=f"riviera_{name}", geom_name=f"riviera_{name}")
            tris += len(m.faces)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(scene.export(file_type="glb"))
        return tris


def plan_prism(b: B, mat, poly, y0, y1):
    """a polygon in plan (x, z), extruded from y0 to y1"""
    for p in getattr(poly, "geoms", [poly]):
        if p.is_empty or p.area < 1e-4 or not isinstance(p, Polygon):
            continue
        q = Polygon([(x, -z) for x, z in p.exterior.coords], [[(x, -z) for x, z in r.coords] for r in p.interiors])
        m = trimesh.creation.extrude_polygon(q, y1 - y0)
        b.mesh(mat, m, np.array([[1, 0, 0, 0], [0, 0, 1, y0], [0, -1, 0, 0], [0, 0, 0, 1]], float))


def cyl(b: B, mat, p0, p1, r, n=8):
    b.add(mat, trimesh.creation.cylinder(radius=r, segment=[p0, p1], sections=n))


def disc_y(b: B, mat, x, y, z, r, h, n=16):
    cyl(b, mat, (x, y, z), (x, y + h, z), r, n)


# ------------------------------------------------------------------------------------------------- walls
class Wall:
    """A front in its own coordinates: u along the wall from p0 to p1, y up, d out of the wall's face (d < 0 inside
    the wall). The outward side is to the right walking from p0 to p1 seen from above with z to the south."""

    def __init__(self, p0, p1):
        self.p0 = np.array(p0, float)
        dv = np.array(p1, float) - self.p0
        self.length = float(np.hypot(*dv))
        self.t = dv / self.length
        self.n = np.array([-self.t[1], self.t[0]])
        t, n, p = self.t, self.n, self.p0
        self.M = np.array([[t[0], 0, n[0], p[0]], [0, 1, 0, 0], [t[1], 0, n[1], p[1]], [0, 0, 0, 1]], float)

    def at(self, u, y=0.0, d=0.0):
        p = self.p0 + self.t * u + self.n * d
        return (float(p[0]), float(y), float(p[1]))

    def plan(self, u, d=0.0):
        p = self.p0 + self.t * u + self.n * d
        return (float(p[0]), float(p[1]))

    def rect(self, u0, u1, d0, d1) -> Polygon:
        return Polygon([self.plan(u0, d0), self.plan(u1, d0), self.plan(u1, d1), self.plan(u0, d1)])


def wbox(b: B, mat, w: Wall, u0, u1, y0, y1, d0, d1):
    if u1 - u0 < 1e-4 or y1 - y0 < 1e-4 or d1 - d0 < 1e-4:
        return
    m = trimesh.creation.box((u1 - u0, y1 - y0, d1 - d0))
    m.apply_translation(((u0 + u1) / 2, (y0 + y1) / 2, (d0 + d1) / 2))
    b.mesh(mat, m, w.M)


def wprism(b: B, mat, w: Wall, poly, d0, d1):
    """a polygon in the wall's (u, y) plane, extruded from d0 to d1"""
    for p in getattr(poly, "geoms", [poly]):
        if p.is_empty or p.area < 1e-5 or not isinstance(p, Polygon):
            continue
        m = trimesh.creation.extrude_polygon(p, d1 - d0)
        m.apply_translation((0, 0, d0))
        b.mesh(mat, m, w.M)


def wside(b: B, mat, w: Wall, poly_dy, u0, u1):
    """a polygon in the (d, y) plane (a bracket's profile), extruded along the wall from u0 to u1"""
    m = trimesh.creation.extrude_polygon(poly_dy, u1 - u0)
    m.apply_translation((0, 0, -u1))
    P = np.array([[0, 0, -1, 0], [0, 1, 0, 0], [1, 0, 0, 0], [0, 0, 0, 1]], float)   # (d, y, -u) -> (u, y, d)
    b.mesh(mat, m, w.M @ P)


def wflat(b: B, mat, w: Wall, poly, d, uvbox=None, rect=None):
    """a flat polygon in the wall's plane at depth d, facing out; uvbox (u0, v0, u1, v1) maps rect (its bounds)"""
    for p in getattr(poly, "geoms", [poly]):
        if p.is_empty or p.area < 1e-5:
            continue
        v2, f = trimesh.creation.triangulate_polygon(p)
        v3 = np.c_[v2, np.full(len(v2), d)]
        m = trimesh.Trimesh(v3, f, process=False)
        if uvbox is not None:
            bx = rect or p.bounds
            su = (v2[:, 0] - bx[0]) / (bx[2] - bx[0])
            sv = (v2[:, 1] - bx[1]) / (bx[3] - bx[1])
            m.metadata["uv"] = np.c_[uvbox[0] + su * (uvbox[2] - uvbox[0]), uvbox[1] + sv * (uvbox[3] - uvbox[1])]
        b.mesh(mat, m, w.M)


def half_disc(uc, yc, r, n=20):
    return Polygon([(uc + r * math.cos(t), yc + r * math.sin(t)) for t in np.linspace(0, math.pi, n)])


def half_ring(uc, yc, r0, r1, n=16):
    pts = [(uc + r1 * math.cos(t), yc + r1 * math.sin(t)) for t in np.linspace(0, math.pi, n)]
    pts += [(uc + r0 * math.cos(t), yc + r0 * math.sin(t)) for t in np.linspace(math.pi, 0, n)]
    return Polygon(pts)


def arch_shape(u0, u1, y0, ys):
    r = (u1 - u0) / 2
    return sbox(u0, y0, u1, ys).union(half_disc((u0 + u1) / 2, ys, r, 24))


def wall_pieces(u0, u1, y0, y1, holes):
    """rectangles (ua, ub, ya, yb) covering u0..u1 x y0..y1 minus the holes (ua, ub, ya, yb)"""
    us = sorted({u0, u1, *[min(max(h[0], u0), u1) for h in holes], *[min(max(h[1], u0), u1) for h in holes]})
    out = []
    for a, c in zip(us, us[1:]):
        if c - a < 1e-6:
            continue
        mid = (a + c) / 2
        cut = sorted((h[2], h[3]) for h in holes if h[0] < mid < h[1])
        y = y0
        for ya, yb in cut:
            if ya > y + 1e-6:
                out.append((a, c, y, min(ya, y1)))
            y = max(y, yb)
        if y < y1 - 1e-6:
            out.append((a, c, y, y1))
    return [p for p in out if p[3] - p[2] > 1e-6]


class Win:
    """An opening. kind: fr2 / fr1 / fr3 / w3 (window leaves from the atlas, at the back of the reveal), arch
    (arched French window), glass (clear glass: shop windows, the hall), niche (white blind niche, arched), door
    (panelled door). arch=True: y1 is the springing line and a half circle closes the top."""

    def __init__(self, u0, u1, y0, y1, kind="fr2", arch=False, surround=0.13, sill=True, juliet=False, keystone=False,
                 mullions=1, transom=None):
        self.u0, self.u1, self.y0, self.y1, self.kind, self.arch = u0, u1, y0, y1, kind, arch
        self.surround, self.sill, self.juliet, self.keystone = surround, sill, juliet, keystone
        self.mullions, self.transom = mullions, transom

    @property
    def r(self):
        return (self.u1 - self.u0) / 2

    @property
    def top(self):
        return self.y1 + (self.r if self.arch else 0.0)

    @property
    def uc(self):
        return (self.u0 + self.u1) / 2

    def shape(self):
        return arch_shape(self.u0, self.u1, self.y0, self.y1) if self.arch else sbox(self.u0, self.y0, self.u1, self.y1)


def wall(b: B, w: Wall, u0, u1, y0, y1, wins: list[Win], mat="red", th=T, inner="plaster_in"):
    """A wall from u0 to u1 and y0 to y1 with its openings, the white reveals and surrounds, and what fills them."""
    holes = [(o.u0, o.u1, o.y0, o.top) for o in wins if o.kind != "niche"]
    for (a, c, ya, yb) in wall_pieces(u0, u1, y0, y1, holes):
        wbox(b, mat, w, a, c, ya, yb, -th + 0.02, 0.0)
        wbox(b, inner, w, a, c, ya, yb, -th, -th + 0.02)
    for o in wins:
        if o.arch and o.kind != "niche":
            sp = sbox(o.u0, o.y1, o.u1, o.top).difference(half_disc(o.uc, o.y1, o.r, 24))
            wprism(b, mat, w, sp, -th, 0.0)
        fill(b, w, o, th)


def fill(b: B, w: Wall, o: Win, th=T):
    u0, u1, uc = o.u0, o.u1, o.uc
    s = o.surround
    if o.kind == "niche":           # a white arched niche, 0.25 deep, with a railing and a flower box
        wprism(b, "red", w, sbox(u0 - 0.01, o.y0, u1 + 0.01, o.top).difference(arch_shape(u0, u1, o.y0, o.y1)), -0.25, 0.0)
        wprism(b, "white", w, arch_shape(u0, u1, o.y0, o.y1), -th, -0.25)
        wprism(b, "white", w, half_ring(uc, o.y1, o.r, o.r + s, 24), 0.0, 0.04)
        wbox(b, "white", w, u0 - s, u0, o.y0, o.y1, 0.0, 0.04)
        wbox(b, "white", w, u1, u1 + s, o.y0, o.y1, 0.0, 0.04)
        rail_straight(b, w, u0 + 0.05, u1 - 0.05, o.y0 + 0.02, 0.95, d=-0.12)
        flower_box(b, w, uc, o.y0 + 0.95, 0.9, d=-0.05)
        return
    # reveals (white lining), so the red does not show inside the openings
    L = 0.02
    if o.arch:
        wbox(b, "white", w, u0, u0 + L, o.y0, o.y1, -th, 0.0)
        wbox(b, "white", w, u1 - L, u1, o.y0, o.y1, -th, 0.0)
        wprism(b, "white", w, half_ring(uc, o.y1, o.r - L, o.r, 20), -th, 0.0)
    else:
        wbox(b, "white", w, u0, u0 + L, o.y0, o.y1, -th, 0.0)
        wbox(b, "white", w, u1 - L, u1, o.y0, o.y1, -th, 0.0)
        wbox(b, "white", w, u0, u1, o.y1 - L, o.y1, -th, 0.0)
    wbox(b, "white", w, u0, u1, o.y0, o.y0 + L, -th, 0.0)
    # surround: flat white frame on the face (the photos: white bands round every opening)
    if s > 0:
        if o.arch:
            wprism(b, "white", w, half_ring(uc, o.y1, o.r, o.r + s, 24), 0.0, 0.035)
            if o.keystone:
                wbox(b, "white", w, uc - 0.12, uc + 0.12, o.top - 0.05, o.top + s + 0.08, 0.0, 0.06)
        else:
            wbox(b, "white", w, u0 - s, u1 + s, o.y1, o.y1 + s, 0.0, 0.035)
        wbox(b, "white", w, u0 - s, u0, o.y0, o.y1, 0.0, 0.035)
        wbox(b, "white", w, u1, u1 + s, o.y0, o.y1, 0.0, 0.035)
    if o.sill:
        wbox(b, "white", w, u0 - s - 0.04, u1 + s + 0.04, o.y0 - 0.06, o.y0, 0.0, 0.07)
    # what fills it
    rect = (u0, o.y0, u1, o.top)
    if o.kind in SLOTS:
        sl = SLOTS["arch" if o.arch else o.kind]
        uvb = (sl[0] / ATLAS_W, 1 - sl[3] / ATLAS_H, sl[2] / ATLAS_W, 1 - sl[1] / ATLAS_H)
        wflat(b, "windows", w, o.shape(), -0.16, uvb, rect)
    elif o.kind == "glass":
        glazing(b, w, o, -0.16, o.mullions, o.transom)
    if o.juliet:
        rail_straight(b, w, u0 + 0.02, u1 - 0.02, o.y0, 0.55, d=-0.04)


def glazing(b: B, w: Wall, o: Win, d, mullions=1, transom=None):
    """clear glass with white frames (the hall's door, the shop windows, the arched French windows of the lounge)"""
    u0, u1 = o.u0, o.u1
    f = 0.06
    wflat(b, "glass", w, o.shape(), d)
    ytop = o.y1
    wbox(b, "metal", w, u0, u0 + f, o.y0, ytop, d - 0.03, d + 0.03)
    wbox(b, "metal", w, u1 - f, u1, o.y0, ytop, d - 0.03, d + 0.03)
    wbox(b, "metal", w, u0, u1, o.y0, o.y0 + 0.1, d - 0.03, d + 0.03)
    if not o.arch:
        wbox(b, "metal", w, u0, u1, ytop - f, ytop, d - 0.03, d + 0.03)
    else:
        wbox(b, "metal", w, u0, u1, ytop - f / 2, ytop + f / 2, d - 0.03, d + 0.03)
        wprism(b, "metal", w, half_ring(o.uc, o.y1, o.r - f, o.r, 20), d - 0.03, d + 0.03)
        for k in range(1, 4):       # radial bars of the fanlight
            a = math.pi * k / 4
            c, s_ = math.cos(a), math.sin(a)
            bar = Polygon([(o.uc - 0.02 * s_, o.y1 + 0.02 * c), (o.uc + 0.02 * s_, o.y1 - 0.02 * c),
                           (o.uc + o.r * c + 0.02 * s_, o.y1 + o.r * s_ - 0.02 * c),
                           (o.uc + o.r * c - 0.02 * s_, o.y1 + o.r * s_ + 0.02 * c)])
            wprism(b, "metal", w, bar, d - 0.02, d + 0.02)
    n = mullions
    for k in range(1, n + 1):
        uu = u0 + (u1 - u0) * k / (n + 1)
        wbox(b, "metal", w, uu - f / 2, uu + f / 2, o.y0, ytop, d - 0.03, d + 0.03)
    if transom:
        wbox(b, "metal", w, u0, u1, transom - f / 2, transom + f / 2, d - 0.03, d + 0.03)


def pilaster(b: B, w: Wall, u0, u1, y0, y1, d=0.07, base=True):
    wbox(b, "white", w, u0, u1, y0, y1, 0.0, d)
    if base:
        wbox(b, "white", w, u0 - 0.03, u1 + 0.03, y0, y0 + 0.25, 0.0, d + 0.03)


def cornice(b: B, w: Wall, u0, u1, y=TOP, ext=(0.0, 0.0)):
    """the white top cornice: a fascia and three steps out to 0.32 m, the top flush with the parapet"""
    a, c = u0 - ext[0], u1 + ext[1]
    wbox(b, "white", w, u0, u1, y - 0.75, y - 0.55, 0.0, 0.06)
    wbox(b, "white", w, a, c, y - 0.55, y - 0.38, 0.0, 0.14)
    wbox(b, "white", w, a, c, y - 0.38, y - 0.2, 0.0, 0.24)
    wbox(b, "white", w, a, c, y - 0.2, y, 0.0, 0.32)
    wbox(b, "white", w, a, c, y, y + 0.04, -T, 0.32)


def band(b: B, w: Wall, u0, u1, y0, y1, d=0.06, ext=(0.0, 0.0)):
    wbox(b, "white", w, u0 - ext[0], u1 + ext[1], y0, y1, 0.0, d)


# ------------------------------------------------------------------------------------------------- railings
def _normals(path, outside: Polygon):
    """unit normals (x, z) of a plan path, pointing away from the building"""
    P = np.asarray(path, float)
    N = []
    for i in range(len(P)):
        a, c = P[max(i - 1, 0)], P[min(i + 1, len(P) - 1)]
        t = c - a
        t = t / (np.hypot(*t) + 1e-12)
        n = np.array([-t[1], t[0]])
        if outside.distance(Point(*(P[i] + 0.05 * n))) < outside.distance(Point(*(P[i] - 0.05 * n))):
            n = -n
        N.append(n)
    return np.array(N)


def sweep(b: B, mat, path, normals, section, closed=False, tile_u=0.48, uv=True):
    """sweep a cross-section [(n offset, y), ...] along a plan path (points (x, z, y0) or (x, z) at y0 in section);
    u along the path (metres / tile_u), v = y (1 m = one tile)"""
    P = np.asarray(path, float)
    if len(P) < 2:
        return
    s = np.r_[0, np.cumsum(np.hypot(*(np.diff(P[:, :2], axis=0).T)))]
    sec = list(section) + ([section[0]] if closed else [])
    V, UV = [], []
    base = P[:, 2] if P.shape[1] > 2 else np.zeros(len(P))
    for i, p in enumerate(P):
        for (o, y) in sec:
            V.append((p[0] + normals[i][0] * o, base[i] + y, p[1] + normals[i][1] * o))
            UV.append((s[i] / tile_u, y))
    m = len(sec)
    F = []
    for i in range(len(P) - 1):
        for j in range(m - 1):
            a, c = i * m + j, (i + 1) * m + j
            F += [(a, c, c + 1), (a, c + 1, a + 1)]
    mesh = trimesh.Trimesh(np.array(V), np.array(F), process=False)
    if uv:
        mesh.metadata["uv"] = np.array(UV)
    b.add(mat, mesh)


BOMBE = [(0.0, 0.02), (0.09, 0.22), (0.11, 0.42), (0.07, 0.66), (0.02, 0.86), (0.0, 0.97)]
STRAIGHT = [(0.0, 0.02), (0.0, 0.97)]
HANDRAIL = [(-0.025, 0.95), (0.025, 0.95), (0.025, 1.0), (-0.025, 1.0)]


def railing(b: B, path, y, outside: Polygon, kind="rail", profile=BOMBE, height=1.0):
    """a railing along a plan path at level y: the balusters (an alpha texture on a ribbon bent out at the bottom,
    the bombe' of the photos), the handrail, posts at both ends"""
    path = [tuple(p) for p in path]
    if len(path) < 2:
        return
    N = _normals(path, outside)
    P3 = [(p[0], p[1], y) for p in path]
    prof = [(o, v * height) for o, v in profile]
    sweep(b, kind, P3, N, prof)
    hr = [(o, v - 1.0 + height) for o, v in HANDRAIL]
    sweep(b, "metal", P3, N, hr, closed=True, uv=False)
    for p in (path[0], path[-1]):
        b.box("metal", p[0] - 0.03, p[0] + 0.03, y, y + height, p[1] - 0.03, p[1] + 0.03)


def rail_straight(b: B, w: Wall, u0, u1, y, h, d=0.0, kind="rail"):
    """a straight railing along a wall (in an opening, on a parapet)"""
    p0, p1 = w.plan(u0, d), w.plan(u1, d)
    path = [p0, p1]
    N = np.array([w.n, w.n])
    sweep(b, kind, [(p0[0], p0[1], y), (p1[0], p1[1], y)], N, [(0, v * h) for _, v in STRAIGHT])
    sweep(b, "metal", [(p0[0], p0[1], y), (p1[0], p1[1], y)], N,
          [(-0.02, h - 0.04), (0.02, h - 0.04), (0.02, h), (-0.02, h)], closed=True, uv=False)
    for p in path:
        b.box("metal", p[0] - 0.02, p[0] + 0.02, y, y + h, p[1] - 0.02, p[1] + 0.02)


# ------------------------------------------------------------------------------------------------- balconies
def balcony_shape(F: Polygon, sel: Polygon, depth, r=0.3):
    """the slab of a balcony in plan: F buffered by depth (round round the corners), cut by sel, the free ends
    rounded, minus the building"""
    s0 = F.buffer(depth, quad_segs=6).intersection(sel)
    if r > 0:
        s0 = s0.buffer(-r, quad_segs=4).buffer(r, quad_segs=4)
    out = s0.difference(F)
    if out.geom_type == "MultiPolygon":
        out = max(out.geoms, key=lambda g: g.area)
    return out


def rail_path(slab: Polygon, F: Polygon, inset=0.04):
    """the railing along the free edge of a slab: its outline set in by inset, without what runs along the wall"""
    ring = LineString(slab.buffer(-inset, join_style=2).exterior.coords)
    line = ring.difference(F.buffer(inset + 0.03, join_style=2))
    if line.geom_type == "MultiLineString":
        line = linemerge(line)
    if line.geom_type == "MultiLineString":
        line = max(line.geoms, key=lambda g: g.length)
    return list(line.coords)


def bracket(b: B, w: Wall, u, ytop, depth, th=0.16):
    """a scalloped bracket under a slab (photo 3 and the north side in photo 2)"""
    d1 = min(0.55, depth * 0.62)
    pts = [(0.0, ytop), (d1, ytop), (d1, ytop - 0.07)]
    for k in range(1, 10):
        t = k / 9
        pts.append((d1 * (1 - t) ** 1.3, ytop - 0.07 - 0.38 * t + 0.045 * math.sin(t * math.pi * 3)))
    pts.append((0.0, ytop - 0.46))
    wside(b, "white", w, Polygon(pts).buffer(0), u - th / 2, u + th / 2)


def balcony(b: B, F: Polygon, sel: Polygon, y, depth, kind="rail", profile=BOMBE, brackets=(), r=0.3, thick=0.17):
    """a balcony at floor level y: the slab with a lip and its tiles, the brackets under it ((wall, [u, ...]),
    ...), the railing along its free edge"""
    slab = balcony_shape(F, sel, depth, r)
    if slab.is_empty:
        return
    plan_prism(b, "white", slab, y - thick, y)
    plan_prism(b, "white", slab.buffer(0.03, join_style=1).difference(F), y - 0.06, y - 0.01)
    plan_prism(b, "terrace", slab.buffer(-0.02), y, y + 0.01)
    for w, us in brackets:
        for u in us:
            bracket(b, w, u, y - thick, depth)
    railing(b, rail_path(slab, F), y, F, kind, profile)


def wall_balcony(b: B, w: Wall, F: Polygon, u0, u1, y, depth=0.9, kind="rail", profile=BOMBE, r=0.3, brackets=None,
                 free=(True, True)):
    """a balcony on one wall from u0 to u1; free: whether each end is free (rounded) or runs into a wall"""
    sel = w.rect(u0 if free[0] else u0 - 0.8, u1 if free[1] else u1 + 0.8, -1.2, depth + 0.6)
    if brackets is None:
        n = max(2, int((u1 - u0) / 1.6) + 1)
        brackets = [u0 + 0.3 + (u1 - u0 - 0.6) * k / (n - 1) for k in range(n)]
    balcony(b, F, sel, y, depth, kind, profile, [(w, brackets)], r)


def balcony_chairs(b: B, w: Wall, uc, y, depth, table=False):
    """two dark chairs side by side looking out, a small round table between them on the narrow balconies"""
    yaw = math.atan2(-w.n[0], -w.n[1])
    for du in (-0.36, 0.36) if table else (-0.3, 0.3):
        x, _, z = w.at(uc + du, 0.0, depth * 0.5)
        chair(b, x, y + 0.01, z, yaw)
    if table:
        x, _, z = w.at(uc, 0.0, depth * 0.55)
        cyl(b, "dark", (x, y + 0.01, z), (x, y + 0.6, z), 0.02, 6)
        cyl(b, "dark", (x, y + 0.6, z), (x, y + 0.62, z), 0.2, 12)


def flower_box(b: B, w: Wall, uc, y, width, d=0.0):
    wbox(b, "pot", w, uc - width / 2, uc + width / 2, y, y + 0.16, d - 0.18, d)
    wbox(b, "foliage", w, uc - width / 2 + 0.03, uc + width / 2 - 0.03, y + 0.16, y + 0.27, d - 0.16, d - 0.02)
    for k in range(5):
        uu = uc - width / 2 + 0.1 + (width - 0.2) * k / 4
        q = w.at(uu, y + 0.29, d - 0.09)
        b.add("flowers", trimesh.creation.icosphere(0, radius=0.06).apply_translation(q))


# ------------------------------------------------------------------------------------------------- the fronts
W_EAB = Wall((XF, ZS), (XF, ZBD))         # front of the south wings, floors 0-3 (u 0 at the south-east corner)
W_EDG = Wall((XF, ZBD), (XF, ZN))         # front of the north part, ground floor (u 0 at the south wing)
W_EDU = Wall((XD, ZBD), (XD, ZN))         # front of the north part, floors 1-3
W_SIGN = Wall((XF, ZBD), (XD, ZBD))       # the north return of the south wing, with the sign
W_E4 = Wall((X4, z4(X4)), (X4, ZN))       # the fourth floor's front
W_NG = Wall((XF, ZN), (XW, ZN))           # north side on the lane, ground floor (u 0 at the front)
W_NU = Wall((XD, ZN), (XW, ZN))           # north side, floors 1-3
W_N4 = Wall((X4, ZN), (XW, ZN))           # north side, fourth floor
W_S = Wall((XW, ZSW), (XF, ZS))           # south side, floors 0-3 (u 0 at the west end)
W_S4 = Wall((XW, z4(XW)), (X4, z4(X4)))   # the fourth floor's south wall
W_W = Wall((XW, ZN), (XW, ZSW))           # west end, floors 0-3
W_W4 = Wall((XW, ZN), (XW, z4(XW)))       # west end, fourth floor
CORNER = 0.75                             # the acute south-east corners are built as solid pieces this deep
S_END = (XF - CORNER - XW) / SD[0]        # where the south walls stop at those corners
S4_END = (X4 - CORNER - XW) / SD[0]

FU = lambda u: u - (ZS - ZBD)            # noqa: E731 front u (from the south-east corner) -> W_EDG / W_EDU u
D_COLS = (2.42, 5.79, 10.04)              # the three window columns of the north part (W_EDU u)
N_BAYS = (2.2, 6.0, 9.8, 13.8, 17.8)      # the bays of the north side (W_NU u)
S_BAYS = (3.0, 7.4, 11.8, 16.2, 20.4)     # the bays of the south side (W_S u)
A_PARAPET = 13.85                         # top of the solid parapet of the south wing


def corners(b: B):
    """the acute south-east corners of the south wing and of the fourth floor, solid (red)"""
    c1 = G.intersection(sbox(XF - CORNER, ZS - CORNER, XF, ZS))
    plan_prism(b, "red", c1, -0.6, A_PARAPET)
    c4 = F4.intersection(sbox(X4 - CORNER, z4(X4) - CORNER, X4, z4(X4)))
    plan_prism(b, "red", c4, FL[4], TOP)


def front_south_wing(b: B):
    """The two south wings on the port, flush with the ground floor (front u 0-13): the narrow one with the corner
    balcony and the solid parapet, the wider one with two windows a floor and a terrace on top."""
    w = W_EAB
    ys = 2.05                                  # springing of the ground floor arches (top 3.0 m: photo 4)
    wins = [
        Win(1.57, 3.46, 0.0, ys, "glass", arch=True, sill=False, keystone=True, surround=0.32),   # arched French window
        Win(6.87, 8.76, 0.0, ys, "niche", arch=True, surround=0.32),                               # the white niche
        Win(9.37, 11.26, 0.0, ys, "glass", arch=True, sill=False, keystone=True, surround=0.32),  # glazed arch
        Win(1.36, 3.67, 4.25, 6.0, "w3"),                                               # first floor
        Win(7.40, 8.75, 4.25, 6.15, "fr1", juliet=True), Win(9.20, 10.55, 4.25, 6.15, "fr1", juliet=True),
        Win(1.53, 3.30, 6.95, 9.0, "fr2", sill=False),                                  # second floor
        Win(7.40, 8.75, 6.95, 9.0, "fr1", sill=False), Win(9.20, 10.55, 6.95, 9.0, "fr1", sill=False),
        Win(1.74, 3.09, 9.90, 11.9, "fr2", sill=False),                                 # third floor
        Win(8.05, 9.50, 9.90, 11.9, "fr2", sill=False),
    ]
    wall(b, w, CORNER, ZS - ZBD, -0.6, FL[4], wins)
    for y0, y1 in ((4.25, 6.15), (6.95, 9.0)):
        wbox(b, "white", w, 8.75 + 0.12, 9.20 - 0.12, y0 - 0.12, y1 + 0.12, 0.0, 0.04)
    for o in wins:
        if o.kind == "glass":           # the railing inside the glazed arches, and flowers on it
            rail_straight(b, w, o.u0 + 0.05, o.u1 - 0.05, 0.02, 0.95, d=-0.1)
            flower_box(b, w, o.uc, 0.95, 1.0, d=0.0)
    # the solid parapet of the narrow wing, with a white coping, and the corner strip
    wbox(b, "red", w, CORNER, 4.65, FL[4], A_PARAPET, -0.25, 0.0)
    wbox(b, "white", w, -0.02, 4.67, A_PARAPET, A_PARAPET + 0.06, -0.3, 0.04)
    pilaster(b, w, 0.0, 0.24, 4.2, A_PARAPET, base=False)
    pilaster(b, w, 4.62, 5.25, 4.2, A_PARAPET, base=False)     # between the wings
    pilaster(b, w, 12.2, ZS - ZBD, 4.2, A_PARAPET, base=False)  # the north corner of the wider wing
    # the ground floor band, a small cornice on it
    band(b, w, 0.0, ZS - ZBD, 3.85, 4.2, 0.06)
    band(b, w, 0.0, ZS - ZBD, 4.05, 4.2, 0.13)
    band(b, w, 0.0, ZS - ZBD, -0.6, 0.25, 0.04)                 # plinth
    # the wider wing's terrace edge: a white slab edge and the railing on it
    band(b, w, 5.25, 12.2, FL[4] - 0.22, FL[4], 0.08)
    rail_straight(b, w, 5.25, 12.2, FL[4], 1.0, d=0.0)
    # balconies: the corner balcony on the second floor wraps round onto the south side (photo 5)
    sel = W_EAB.rect(-0.2, 4.55, -1.5, 1.6).union(W_S.rect(S_END - 2.4, W_S.length + 0.2, -1.5, 1.6))
    balcony(b, U, sel, FL[2], 0.95, "rail", BOMBE, [(w, [1.0, 2.4, 3.9]), (W_S, [W_S.length - 1.8])])
    wall_balcony(b, w, U, 6.15, 11.1, FL[2], 0.95)
    wall_balcony(b, w, U, 0.7, 3.5, FL[3], 0.85)
    wall_balcony(b, w, U, 7.3, 10.25, FL[3], 0.85)
    # the black chairs out on the balconies (photos 2, 4, 5)
    for uc, y, dep in ((2.4, FL[2], 0.95), (8.98, FL[2], 0.95), (2.1, FL[3], 0.85), (8.78, FL[3], 0.85)):
        balcony_chairs(b, w, uc, y, dep, table=(y == FL[3]))


def portal(b: B):
    """the white portal of the hall (photo 4: from the ground to the band, the arched opening, the glass door)"""
    w = W_EDG
    u0, u1 = FU(13.40), FU(16.80)
    a0, a1, ys = FU(14.05), FU(16.35), 2.2
    shape = sbox(u0, 0.0, u1, 4.2).difference(arch_shape(a0, a1, -0.1, ys))
    wprism(b, "white", w, shape, 0.0, 0.28)
    wprism(b, "white", w, half_ring((a0 + a1) / 2, ys, (a1 - a0) / 2, (a1 - a0) / 2 + 0.12, 24), 0.28, 0.33)
    wbox(b, "white", w, u0 - 0.04, u1 + 0.04, 3.95, 4.2, 0.0, 0.36)
    # the doors: two sliding glass leaves open to the sides, a fixed panel each side, the fanlight
    d = -0.1
    wflat(b, "glass", w, half_disc((a0 + a1) / 2, ys + 0.1, (a1 - a0) / 2 - 0.02, 24), d)
    wbox(b, "metal", w, a0, a1, ys + 0.05, ys + 0.15, d - 0.03, d + 0.03)
    wprism(b, "metal", w, half_ring((a0 + a1) / 2, ys + 0.1, (a1 - a0) / 2 - 0.06, (a1 - a0) / 2, 20), d - 0.03, d + 0.03)
    for (p0, p1) in ((a0, a0 + 0.45), (a1 - 0.45, a1)):
        wflat(b, "glass", w, sbox(p0, 0.0, p1, ys + 0.05), d)
        for q in (p0, p1 - 0.06):
            wbox(b, "metal", w, q, q + 0.06, 0.0, ys + 0.05, d - 0.03, d + 0.03)
    for p0 in (a0 + 0.40, a1 - 0.95):          # the open leaves, behind the fixed panels
        wflat(b, "glass", w, sbox(p0, 0.02, p0 + 0.55, ys), d - 0.08)
        wbox(b, "metal", w, p0, p0 + 0.55, 0.0, 0.08, d - 0.1, d - 0.06)
    # the hotel's plates by the door: the stars and the name
    wbox(b, "fabric_blue", w, u1 + 0.15, u1 + 0.5, 1.55, 1.85, 0.0, 0.02)


def front_north_part(b: B):
    """The north part of the front: the ground floor with the portal and the shop windows, the first floor
    terrace on its roof, the three floors set back above it, the sign on the return of the south wing."""
    w = W_EDG
    shop = [Win(FU(18.45), FU(20.45), 0.15, 2.6, "glass", surround=0.14, sill=False, transom=2.05),
            Win(FU(22.25), FU(24.50), 0.15, 2.6, "glass", surround=0.14, sill=False, transom=2.05)]
    door_hole = Win(FU(14.05), FU(16.35), -0.1, 2.2, "none", arch=True, surround=0, sill=False)
    wall(b, w, 0.0, w.length, -0.6, FL[1], shop + [door_hole])
    for o in shop:
        awning(b, w, o.u0 - 0.1, o.u1 + 0.1, 2.75, 0.95)
    band(b, w, 0.0, w.length, -0.6, 0.25, 0.04)
    portal(b)
    # the terrace parapet on the ground floor's roof (white), the glass screen on it, its return on the lane
    wbox(b, "white", w, 0.0, w.length, FL[1], 4.6, -0.25, 0.0)
    band(b, w, 0.0, w.length, 3.85, 4.2, 0.08)
    band(b, w, 0.0, w.length, 4.45, 4.62, 0.05)
    wbox(b, "glass", w, 0.1, w.length - 0.1, 4.6, 5.05, -0.14, -0.12)
    for k in range(9):
        uu = 0.1 + (w.length - 0.2) * k / 8
        wbox(b, "metal", w, uu - 0.02, uu + 0.02, 4.6, 5.07, -0.16, -0.1)
    wbox(b, "metal", w, 0.1, w.length - 0.1, 5.03, 5.07, -0.17, -0.09)
    plan_prism(b, "terrace", Polygon([(XD, ZN + 0.02), (XF - 0.25, ZN + 0.02), (XF - 0.25, ZBD), (XD, ZBD)]), FL[1] - 0.2, FL[1])

    # floors 1-3, set back (W_EDU)
    w = W_EDU
    wins = []
    for i, c in enumerate(D_COLS):
        hw1 = 1.0 if i < 2 else 0.9
        wins.append(Win(c - hw1, c + hw1, FL[1] + 0.05, 6.3, "fr3" if i < 2 else "fr2", sill=False))
        wins.append(Win(c - 0.8, c + 0.8, 6.95, 9.0, "fr2", sill=False))
        wins.append(Win(c - 0.75, c + 0.75, 9.9, 11.9, "fr2", sill=False))
    wall(b, w, 0.0, w.length, FL[1], FL[4], wins)
    for (p0, p1) in ((0.0, 0.54), (3.64, 4.18), (7.04, 7.64), (12.48, w.length)):
        pilaster(b, w, p0, p1, FL[1], FL[4], base=False)
    # the long balcony on the second floor, single ones on the third
    wall_balcony(b, w, U, 0.0, w.length, FL[2], 0.95, free=(False, True), brackets=[0.6, 2.4, 4.2, 6.0, 7.6, 9.4, 11.2, 12.6])
    for (p0, p1) in ((3.64, 4.18), (7.04, 7.64)):
        wbox(b, "white", w, p0 + 0.06, p1 - 0.06, FL[2], FL[2] + 1.02, 0.55, 0.97)
        wbox(b, "white", w, p0 + 0.03, p1 - 0.03, FL[2] + 1.02, FL[2] + 1.08, 0.52, 1.0)
    for c in D_COLS:
        wall_balcony(b, w, U, c - 1.1, c + 1.1, FL[3], 0.85)
        balcony_chairs(b, w, c, FL[3], 0.85, table=True)
        balcony_chairs(b, w, c, FL[2], 0.95)
    # on top: the railing of the terrace (left), the ledge of the corner bay (right)
    band(b, w, 0.0, w.length, FL[4] - 0.22, FL[4], 0.08)
    rail_straight(b, w, 0.0, 7.04, FL[4], 1.0)
    wbox(b, "white", w, 7.04, w.length, FL[4], 13.1, -0.3, 0.05)
    # the north return of the south wing: the sign, the corner strips
    w = W_SIGN
    wall(b, w, 0.0, w.length, FL[1], FL[4], [])
    pilaster(b, w, 0.0, 0.25, FL[1], A_PARAPET, base=False)
    rail_straight(b, w, 0.0, w.length, FL[4], 1.0)
    sign_letters(b, w)


def sign_letters(b: B, w: Wall):
    """HOTEL RIVIERA, white serif capitals one above the other (photos 1, 2, 6), lit at night: extruded from the
    font's outline, on short studs off the wall"""
    from rasterio import features
    text = "HOTEL RIVIERA"
    cap, pitch, top = 0.40, 0.44, 11.95
    size = 400
    font = _font(size)
    uc = 0.75           # nearer the front than the middle, clear of the long balcony's end (photo 2)
    for i, ch in enumerate(text):
        if ch == " ":
            continue
        img = Image.new("L", (size * 2, size * 2), 0)
        d = ImageDraw.Draw(img)
        d.text((size // 2, size // 2), ch, font=font, fill=255)
        a = np.array(img) > 127
        ys_, xs_ = np.nonzero(a)
        if not len(xs_):
            continue
        x0, x1, y0, y1 = xs_.min(), xs_.max(), ys_.min(), ys_.max()
        k = cap / (y1 - y0 + 1)
        polys = [Polygon(g["coordinates"][0], g["coordinates"][1:])
                 for g, v in features.shapes(a.astype(np.uint8), mask=a) if v == 1]
        glyph = unary_union(polys).simplify(2.0)
        ytop = top - i * pitch
        cx = (x0 + x1) / 2
        # pixel (x right, y down) -> wall (u along, y up); the wall's u runs from the front inwards, so seen from
        # the north (outside) u grows to the right
        glyph = Polygon() if glyph.is_empty else glyph
        geoms = getattr(glyph, "geoms", [glyph])
        out = []
        for g in geoms:
            ext = [(uc + (x - cx) * k, ytop - (y - y0) * k) for x, y in g.exterior.coords]
            holes = [[(uc + (x - cx) * k, ytop - (y - y0) * k) for x, y in r.coords] for r in g.interiors]
            out.append(Polygon(ext, holes).buffer(0))
        wprism(b, "lamp_light", w, unary_union(out), 0.06, 0.1)
        wbox(b, "dark", w, uc - 0.02, uc + 0.02, ytop - cap / 2 - 0.02, ytop - cap / 2 + 0.02, 0.0, 0.06)


def awning(b: B, w: Wall, u0, u1, y, depth, drop=0.35):
    """a white awning: the canvas sloping down and out, a straight valance, the arms"""
    p = [w.at(u0, y, 0.02), w.at(u1, y, 0.02), w.at(u1, y - drop, depth), w.at(u0, y - drop, depth)]
    q = trimesh.Trimesh(np.array(p), np.array([(0, 2, 1), (0, 3, 2)]), process=False)
    b.add("canvas", q)
    v = [w.at(u0, y - drop, depth), w.at(u1, y - drop, depth), w.at(u1, y - drop - 0.22, depth), w.at(u0, y - drop - 0.22, depth)]
    b.add("canvas", trimesh.Trimesh(np.array(v), np.array([(0, 2, 1), (0, 3, 2)]), process=False))
    wbox(b, "metal", w, u0 - 0.04, u1 + 0.04, y - 0.06, y + 0.06, 0.0, 0.1)
    for uu in (u0 + 0.05, u1 - 0.05):
        cyl(b, "metal", w.at(uu, y - 0.6, 0.02), w.at(uu, y - drop - 0.02, depth - 0.02), 0.015, 6)


def front_fourth(b: B):
    """the fourth floor, behind the terraces: French windows, the arched one at the north end, the wall lights,
    pilasters, the cornice all round"""
    w = W_E4
    f = lambda u: u - 3.77                 # noqa: E731 front u -> W_E4 u
    wins = [Win(f(5.17), f(7.17), FL[4] + 0.08, 15.0, "fr3", sill=False),
            Win(f(10.5), f(12.3), FL[4] + 0.08, 15.0, "fr2", sill=False),
            Win(f(15.6), f(17.8), FL[4] + 0.08, 15.0, "fr3", sill=False),
            Win(f(22.3), f(23.8), FL[4] + 0.08, 14.35, "fr2", arch=True, sill=False, keystone=True)]
    wall(b, w, CORNER, w.length, FL[4], TOP, wins)
    for (p0, p1) in ((0.0, 0.6), (f(12.4), f(13.0)), (f(19.75), f(20.35)), (w.length - 0.5, w.length)):
        pilaster(b, w, p0, p1, FL[4], TOP - 0.75, base=False)
    cornice(b, w, 0.0, w.length, TOP, (0.3, 0.3))
    for u in (f(4.9), f(8.8), f(14.9), f(18.8)):
        uplight(b, w, u, 14.55)


def uplight(b: B, w: Wall, u, y):
    """the small black wall lights that wash the top floor at night (photos 4 and 6)"""
    wbox(b, "dark", w, u - 0.05, u + 0.05, y - 0.08, y + 0.04, 0.0, 0.06)
    cyl(b, "dark", w.at(u, y, 0.1), w.at(u, y + 0.1, 0.1), 0.055, 10)
    cyl(b, "lamp_light", w.at(u, y + 0.1, 0.1), w.at(u, y + 0.115, 0.1), 0.045, 10)
    cyl(b, "dark", w.at(u, y - 0.02, 0.0), w.at(u, y - 0.02, 0.1), 0.02, 6)


def north_side(b: B):
    """The north side on the lane: the ground floor with doors under awnings, the arched door and windows, the
    band with two floodlights; five bays of French windows with balconies above."""
    w = W_NG
    gwins = [Win(1.0, 2.4, 0.15, 2.55, "glass", surround=0.13, sill=False, transom=2.0),
             Win(3.7, 5.1, 0.15, 2.55, "glass", surround=0.13, sill=False, transom=2.0),
             Win(6.6, 7.7, 0.15, 2.35, "glass", arch=True, surround=0.13, sill=False, mullions=0),
             Win(10.0, 11.0, 1.0, 2.6, "fr1"), Win(12.8, 13.8, 1.0, 2.6, "fr1"), Win(15.6, 16.6, 1.0, 2.6, "fr1"),
             Win(18.4, 19.4, 0.15, 2.4, "door", sill=False), Win(21.2, 22.2, 1.0, 2.6, "fr1")]
    wall(b, w, 0.0, w.length, -0.6, FL[1], gwins)
    for o in gwins[:2]:
        awning(b, w, o.u0 - 0.1, o.u1 + 0.1, 2.8, 0.85)
    band(b, w, 0.0, w.length, -0.6, 0.25, 0.04)
    # the parapet of the first floor terrace returns along the lane, then the band runs on
    wbox(b, "white", w, 0.0, XF - XD, FL[1], 4.6, -0.25, 0.0)
    band(b, w, 0.0, w.length, 3.85, 4.2, 0.08)
    band(b, w, 0.0, w.length, 4.05, 4.2, 0.15)
    wbox(b, "glass", w, 0.1, XF - XD, 4.6, 5.05, -0.14, -0.12)
    wbox(b, "metal", w, 0.1, XF - XD, 5.03, 5.07, -0.17, -0.09)
    for u in (1.2, 7.9):
        floodlight(b, w, u, 4.25)
    # floors 1-3
    w = W_NU
    wins = []
    for i, c in enumerate(N_BAYS):
        if i == 0:
            wins.append(Win(c - 0.55, c + 0.55, 4.3, 6.2, "fr2"))
        else:
            wins.append(Win(c - 0.6, c + 0.6, FL[1] + 0.05, 6.15, "fr2", sill=False))
        wins.append(Win(c - 0.6, c + 0.6, FL[2] + 0.05, 9.0, "fr2", sill=False))
        wins.append(Win(c - 0.6, c + 0.6, FL[3] + 0.05, 11.9, "fr2", sill=False))
    wall(b, w, 0.0, w.length, FL[1], FL[4], wins)
    for i, c in enumerate(N_BAYS):
        kind = "rail" if i == 0 else "rail_ornate"
        prof = BOMBE if i == 0 else STRAIGHT
        for k, y in enumerate(FL[1:4]):
            if i == 0 and k == 0:
                continue
            wall_balcony(b, w, U, c - 0.95, c + 0.95, y, 0.8 if k else 0.7, kind, prof, r=0.25)
    pilaster(b, w, 0.0, 0.5, FL[1], FL[4], base=False)
    pilaster(b, w, 11.6, 12.1, FL[1], FL[4], base=False)
    pilaster(b, w, w.length - 0.5, w.length, FL[1], FL[4], base=False)
    band(b, w, 0.0, w.length, FL[4] - 0.2, FL[4], 0.06)
    downpipe(b, w, 0.75, 0.0, TOP - 0.6)
    # fourth floor
    w = W_N4
    off = XD - X4
    wins4 = [Win(0.55, 1.45, FL[4] + 0.05, 14.3, "fr2", arch=True, sill=False)]
    for c in N_BAYS[1:]:
        wins4.append(Win(c - off - 0.6, c - off + 0.6, FL[4] + 0.05, 15.0, "fr2", sill=False))
    wall(b, w, 0.0, w.length, FL[4], TOP, wins4)
    wall_balcony(b, w, F4, 0.2, 1.8, FL[4], 0.75, "rail_ornate", STRAIGHT, r=0.25)
    for c in N_BAYS[1:]:
        wall_balcony(b, w, F4, c - off - 0.95, c - off + 0.95, FL[4], 0.8, "rail_ornate", STRAIGHT, r=0.25)
    pilaster(b, w, 0.0, 0.45, FL[4], TOP - 0.75, base=False)
    pilaster(b, w, w.length - 0.5, w.length, FL[4], TOP - 0.75, base=False)
    cornice(b, w, 0.0, w.length, TOP, (0.3, 0.3))
    # the ledge of the north part's corner bay seen from the lane
    plan_prism(b, "white", Polygon([(X4, ZN - 0.05), (XD + 0.05, ZN - 0.05), (XD + 0.05, ZN + 0.4), (X4, ZN + 0.4)]),
               FL[4], 13.1)


def floodlight(b: B, w: Wall, u, y):
    """a black floodlight on an arm over the band (photo 2: the lane)"""
    wbox(b, "dark", w, u - 0.06, u + 0.06, y - 0.06, y + 0.06, 0.0, 0.05)
    cyl(b, "dark", w.at(u, y, 0.05), w.at(u, y + 0.05, 0.45), 0.02, 6)
    wbox(b, "dark", w, u - 0.13, u + 0.13, y - 0.02, y + 0.1, 0.4, 0.58)
    wbox(b, "lamp_light", w, u - 0.11, u + 0.11, y - 0.035, y - 0.02, 0.42, 0.56)


def downpipe(b: B, w: Wall, u, y0, y1):
    cyl(b, "metal", w.at(u, y0, 0.09), w.at(u, y1, 0.09), 0.05, 8)
    for y in np.arange(y0 + 1.0, y1, 2.0):
        wbox(b, "metal", w, u - 0.06, u + 0.06, y, y + 0.04, 0.0, 0.12)


def south_side(b: B):
    """The south side on the street (not in any photo): the bays of the north side, balconies on the second and
    third floors, the solid parapet of the terrace on top; the fourth floor's south wall behind the terrace."""
    w = W_S
    wins = []
    for c in S_BAYS:
        wins.append(Win(c - 0.55, c + 0.55, 1.15, 2.75, "fr2"))
        wins.append(Win(c - 0.6, c + 0.6, 4.3, 6.2, "fr2"))
        wins.append(Win(c - 0.6, c + 0.6, FL[2] + 0.05, 9.0, "fr2", sill=False))
        wins.append(Win(c - 0.6, c + 0.6, FL[3] + 0.05, 11.9, "fr2", sill=False))
    wall(b, w, 0.0, S_END, -0.6, A_PARAPET, wins)
    for c in S_BAYS:
        for y in FL[2:4]:
            wall_balcony(b, w, U, c - 0.95, c + 0.95, y, 0.8, "rail", BOMBE, r=0.25)
    band(b, w, 0.0, w.length, 3.85, 4.2, 0.06)
    band(b, w, 0.0, w.length, 4.05, 4.2, 0.13)
    band(b, w, 0.0, w.length, -0.6, 0.25, 0.04)
    wbox(b, "white", w, 0.0, w.length, A_PARAPET, A_PARAPET + 0.06, -0.3, 0.04)
    pilaster(b, w, 0.0, 0.5, 4.2, A_PARAPET, base=False)
    pilaster(b, w, 9.3, 9.8, 4.2, A_PARAPET, base=False)
    pilaster(b, w, w.length - 0.3, w.length, 4.2, A_PARAPET, base=False)
    # the fourth floor's south wall
    w = W_S4
    wins4 = [Win(c - 0.6, c + 0.6, FL[4] + 0.05, 15.0, "fr2", sill=False) for c in (2.6, 6.6, 10.6, 14.6, 18.2)]
    wall(b, w, 0.0, S4_END, FL[4], TOP, wins4)
    pilaster(b, w, 0.0, 0.45, FL[4], TOP - 0.75, base=False)
    pilaster(b, w, w.length - 0.45, w.length, FL[4], TOP - 0.75, base=False)
    cornice(b, w, 0.0, w.length, TOP, (0.3, 0.3))


def west_end(b: B):
    """the west end, over the roof of the next house: blind, white corner strips"""
    w = W_W
    wall(b, w, 0.0, w.length, -0.6, FL[4], [])
    wbox(b, "red", w, z4(XW) - ZN, w.length, FL[4], A_PARAPET, -0.25, 0.0)
    wbox(b, "white", w, z4(XW) - ZN, w.length, A_PARAPET, A_PARAPET + 0.06, -0.3, 0.04)
    pilaster(b, w, 0.0, 0.45, 9.0, FL[4], base=False)
    pilaster(b, w, w.length - 0.45, w.length, 9.0, A_PARAPET, base=False)
    w = W_W4
    wall(b, w, 0.0, w.length, FL[4], TOP, [])
    pilaster(b, w, 0.0, 0.45, FL[4], TOP - 0.75, base=False)
    pilaster(b, w, w.length - 0.45, w.length, FL[4], TOP - 0.75, base=False)
    cornice(b, w, 0.0, w.length, TOP, (0.3, 0.3))


# ------------------------------------------------------------------------------------------------- roofs
def roofs(b: B):
    """the terraces at 12.75 m in front of and beside the fourth floor, the main roof with the glass penthouse,
    the plant room with its two fans, the lift's housing and the air conditioners along the north parapet
    (orthophoto 2022)"""
    plan_prism(b, "terrace", U.difference(F4).buffer(0.01), FL[4] - 0.25, FL[4])
    plan_prism(b, "roof", F4.buffer(-0.05), ROOF - 0.3, ROOF)
    plan_prism(b, "plaster_in", G.buffer(-0.05), CEIL, FL[1] - 0.2)
    # the penthouse
    x0, x1, z0, z1, top = PH
    plan_prism(b, "wood_floor", sbox(x0, z0, x1, z1), ROOF, ROOF + 0.05)
    b.box("white", x0 - 0.35, x1 + 0.35, top - 0.4, top, z0 - 0.35, z1 + 0.35)       # roof slab, overhanging
    b.box("white", x0 - 0.3, x1 + 0.3, top, top + 0.06, z0 - 0.3, z1 + 0.3)
    b.box("white", x0, x0 + 0.2, ROOF, top - 0.4, z0, z1)                               # back wall
    # glass all round the other three sides, white posts, a transom
    glass_h0, glass_h1 = ROOF + 0.05, top - 0.4
    bays = np.cumsum([0, 2.9, 2.6, 2.3, 3.7, 3.6])
    bays = z0 + bays / bays[-1] * (z1 - z0)
    b.box("glass_blue", x1 - 0.06, x1 - 0.03, glass_h0, glass_h1, z0, z1)
    for zz in bays:
        b.box("white", x1 - 0.14, x1, glass_h0, glass_h1, zz - 0.07, zz + 0.07)
    for zz in np.linspace(z0, z1, 16):
        b.box("metal", x1 - 0.08, x1 - 0.01, glass_h0, glass_h1, zz - 0.025, zz + 0.025)
    b.box("white", x1 - 0.12, x1, 17.95, 18.05, z0, z1)
    b.box("white", x1 - 0.12, x1, glass_h0, glass_h0 + 0.12, z0, z1)
    for zz in (z0, z1):
        b.box("glass_blue", x0 + 0.2, x1, glass_h0, glass_h1, zz - 0.015, zz + 0.015)
        b.box("white", x0 + 0.2, x1, 17.95, 18.05, zz - 0.06, zz + 0.06)
        for xx in np.linspace(x0 + 0.2, x1, 5):
            b.box("white", xx - 0.06, xx + 0.06, glass_h0, glass_h1, zz - 0.07, zz + 0.07)
    # inside the penthouse: tables, chairs, a bar along the back
    b.box("wood_dark", x0 + 0.3, x0 + 0.9, ROOF, ROOF + 1.1, z0 + 2.0, z0 + 7.0)
    b.box("white", x0 + 0.25, x0 + 0.95, ROOF + 1.1, ROOF + 1.15, z0 + 1.95, z0 + 7.05)
    for zz in np.arange(z0 + 1.2, z1 - 0.8, 2.4):
        table(b, 4.6, zz, ROOF + 0.05, top_mat="cloth", chairs=2, r=0.4)
    # plant room, lift housing
    b.box("white", -9.4, -3.4, ROOF, 18.6, -11.0, -2.8)
    b.box("white", -9.5, -3.3, 18.6, 18.7, -11.1, -2.7)
    for zz in (-8.6, -5.2):
        cyl(b, "steel", (-6.4, 18.7, zz), (-6.4, 19.0, zz), 0.55, 16)
        cyl(b, "dark", (-6.4, 19.0, zz), (-6.4, 19.02, zz), 0.5, 16)
    wbox(b, "door_wood", Wall((-3.4, -4.0), (-3.4, -5.0)), 0.0, 1.0, ROOF, ROOF + 2.1, 0.0, 0.03)
    b.box("white", -0.6, 1.6, ROOF, 18.9, -7.2, -3.2)
    for k in range(6):
        x = -10.6 + k * 1.25
        b.box("ac", x, x + 0.95, ROOF, ROOF + 0.75, -12.5, -12.1)
        cyl(b, "dark", (x + 0.35, ROOF + 0.38, -12.1), (x + 0.35, ROOF + 0.38, -12.08), 0.26, 14)


# ------------------------------------------------------------------------------------------------- furniture
def chair(b: B, x, y, z, yaw, mat="chair"):
    c, s = math.cos(yaw), math.sin(yaw)
    def place(m):
        T_ = np.eye(4)
        T_[:3, :3] = [[c, 0, s], [0, 1, 0], [-s, 0, c]]
        T_[:3, 3] = (x, y, z)
        b.mesh(mat, m, T_)
    seat = trimesh.creation.box((0.44, 0.05, 0.44))
    seat.apply_translation((0, 0.45, 0))
    back = trimesh.creation.box((0.44, 0.45, 0.04))
    back.apply_translation((0, 0.7, 0.2))
    place(seat)
    place(back)
    for dx in (-0.19, 0.19):
        for dz in (-0.19, 0.19):
            leg = trimesh.creation.box((0.03, 0.45, 0.03))
            leg.apply_translation((dx, 0.225, dz))
            place(leg)


def table(b: B, x, z, y, top_mat="chair_white", chairs=4, r=0.4, chair_mat="chair"):
    cyl(b, top_mat, (x, y + 0.72, z), (x, y + 0.75, z), r, 16)
    cyl(b, "dark", (x, y, z), (x, y + 0.72, z), 0.04, 6)
    cyl(b, "dark", (x, y, z), (x, y + 0.02, z), 0.22, 10)
    for k in range(chairs):
        a = k * 2 * math.pi / chairs
        chair(b, x + math.sin(a) * (r + 0.32), y, z + math.cos(a) * (r + 0.32), a, chair_mat)


def lounger(b: B, x, z, y, yaw):
    c, s = math.cos(yaw), math.sin(yaw)
    T_ = np.eye(4)
    T_[:3, :3] = [[c, 0, s], [0, 1, 0], [-s, 0, c]]
    T_[:3, 3] = (x, y, z)
    m = trimesh.creation.box((0.65, 0.08, 1.4))
    m.apply_translation((0, 0.32, 0.25))
    b.mesh("chair_white", m, T_)
    m = trimesh.creation.box((0.65, 0.06, 0.6))
    m.apply_transform(trimesh.transformations.rotation_matrix(0.8, (1, 0, 0)))
    m.apply_translation((0, 0.55, -0.62))
    b.mesh("chair_white", m, T_)
    for dz in (-0.35, 0.85):
        m = trimesh.creation.box((0.6, 0.3, 0.05))
        m.apply_translation((0, 0.15, dz))
        b.mesh("chair_white", m, T_)


def umbrella(b: B, x, z, y, r=1.3):
    cyl(b, "metal", (x, y, z), (x, y + 2.3, z), 0.025, 6)
    cone = trimesh.creation.cone(radius=r, height=0.45, sections=8)
    cone.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, (1, 0, 0)))
    cone.apply_translation((x, y + 2.0, z))
    b.add("canvas", cone)
    b.box("white", x - 0.25, x + 0.25, y, y + 0.08, z - 0.25, z + 0.25)


def shrub(b: B, x, y, z, r, mat="foliage", seed=0):
    m = trimesh.creation.icosphere(1, radius=r)
    rng = np.random.default_rng(seed)
    m.vertices *= (1 + rng.uniform(-0.12, 0.12, (len(m.vertices), 1)))
    m.vertices[:, 1] *= 1.1
    m.apply_translation((x, y + r * 0.9, z))
    b.add(mat, m)


def fan_palm(b: B, x, y, z, h=0.9, seed=0):
    """a small palm in a pot (a cycad, the forecourt's planters): fronds round a short trunk"""
    rng = np.random.default_rng(seed)
    cyl(b, "door_wood", (x, y, z), (x, y + h * 0.35, z), 0.08, 6)
    for k in range(9):
        a = k * 2 * math.pi / 9 + rng.uniform(-0.2, 0.2)
        L = h * rng.uniform(0.7, 1.0)
        tip = (x + math.sin(a) * L * 0.8, y + h * 0.35 + L * 0.55, z + math.cos(a) * L * 0.8)
        base = (x, y + h * 0.35, z)
        side = np.array([math.cos(a), 0, -math.sin(a)]) * 0.11
        mid = (np.array(base) + np.array(tip)) / 2 + np.array([0, 0.12, 0])
        v = np.array([base, mid + side, tip, mid - side])
        b.add("foliage_light", trimesh.Trimesh(v, [(0, 1, 2), (0, 2, 3), (0, 2, 1), (0, 3, 2)], process=False))


def pot(b: B, x, z, y=0.0, s=0.5, h=0.5, plant="shrub", seed=0):
    b.box("pot", x - s / 2, x + s / 2, y, y + h, z - s / 2, z + s / 2)
    b.box("soil", x - s / 2 + 0.04, x + s / 2 - 0.04, y + h - 0.02, y + h + 0.005, z - s / 2 + 0.04, z + s / 2 - 0.04)
    if plant == "shrub":
        shrub(b, x, y + h, z, s * 0.55, seed=seed)
    elif plant == "palm":
        fan_palm(b, x, y + h, z, h=0.9 + s * 0.4, seed=seed)
    elif plant == "olive":
        cyl(b, "door_wood", (x, y + h, z), (x, y + h + 0.9, z), 0.04, 6)
        shrub(b, x, y + h + 0.7, z, 0.45, "foliage_light", seed)


def flag(b: B, base, which, dirx=1.0):
    """a flag on a pole slanting up and out from the terrace parapet over the portal (photos 1, 2, 5)"""
    p0 = np.array(base, float)
    dirv = np.array([0.75 * dirx, 0.66, 0.0])
    p1 = p0 + dirv * 2.4
    cyl(b, "metal", tuple(p0), tuple(p1), 0.022, 6)
    b.add("metal", trimesh.creation.icosphere(1, radius=0.04).apply_translation(p1))
    u0, u1 = FLAG_UV[which]
    a, c = p0 + dirv * 0.9, p0 + dirv * 2.3
    n = 6
    V, UV, F = [], [], []
    for k in range(n + 1):
        t = k / n
        top = a + (c - a) * t
        wave = 0.06 * math.sin(t * math.pi * 2.5)
        for j, drop in enumerate((0.0, 1.05)):
            V.append((top[0], top[1] - drop - 0.12 * t * (j), top[2] + wave + 0.05 * j))
            UV.append(((u0 + (u1 - u0) * t) / 1024, (1 - (200 / 256) * j)))
    for k in range(n):
        a_, c_ = 2 * k, 2 * (k + 1)
        F += [(a_, c_, c_ + 1), (a_, c_ + 1, a_ + 1)]
    m = trimesh.Trimesh(np.array(V), np.array(F), process=False)
    m.metadata["uv"] = np.array(UV)
    b.add("flags", m)


def wall_lantern(b: B, w: Wall, u, y):
    """the black lanterns either side of the portal (photo 4)"""
    wbox(b, "dark", w, u - 0.06, u + 0.06, y - 0.12, y + 0.12, 0.0, 0.04)
    wbox(b, "dark", w, u - 0.02, u + 0.02, y - 0.02, y + 0.02, 0.04, 0.14)
    wbox(b, "dark", w, u - 0.1, u + 0.1, y - 0.2, y + 0.2, 0.14, 0.34)
    wbox(b, "lamp_light", w, u - 0.085, u + 0.085, y - 0.16, y + 0.16, 0.135, 0.345)
    wbox(b, "dark", w, u - 0.12, u + 0.12, y + 0.2, y + 0.24, 0.12, 0.36)


def outside(b: B):
    """the flags, the lanterns, the planters along the front, the tables on the first floor terrace, the sun
    loungers and tables on the terraces at 12.75 m"""
    w = W_EDG
    for k, (which, u) in enumerate((("eu", FU(13.55)), ("it", FU(15.1)), ("sar", FU(16.65)))):
        x, _, z = w.at(u, 0, 0.3)
        flag(b, (x, 4.45, z), which)
    for u in (FU(13.10), FU(17.10)):
        wall_lantern(b, w, u, 2.45)
    # pots along the front (photos 4 and 5) and the two olive trees by the door
    for k, (u, s) in enumerate(POTS):
        pl = "olive" if u in (13.05, 17.4) else "shrub"
        pot(b, XF + 0.5, ZS - u, 0.0, s, 0.45 if pl == "shrub" else 0.55, pl, seed=k)
    # first floor terrace: tables, chairs, pots
    for zz in (-1.8, -4.6, -8.6, -11.4):
        table(b, 10.7, zz, FL[1], "chair_white", chairs=2, r=0.35, chair_mat="chair")
    for zz in (-0.4, -6.6, -12.5):
        pot(b, 11.3, zz, FL[1], 0.45, 0.45, "shrub", seed=int(-zz * 10))
    # the terraces at 12.75: loungers on the wider wing, tables at the south-east corner (orthophoto)
    for zz in (1.4, 3.4, 5.4):
        lounger(b, 10.2, zz, FL[4], math.pi / 2)
    for (x, z) in ((9.6, 9.4), (5.6, 7.9), (1.6, 6.4)):
        table(b, x, z, FL[4], "chair_white", chairs=2, r=0.35, chair_mat="chair_white")
    umbrella(b, 7.6, 8.4, FL[4])
    umbrella(b, 3.6, 6.9, FL[4])


# ------------------------------------------------------------------------------------------------- inside
INNER_X = XF - T                 # inner face of the front
BACK_X = 2.4                     # the back wall of the public rooms (the offices, the kitchen and the stairs behind)
ZB_L = -5.0                      # breakfast room | hall
ZL_L = 0.5                       # hall | lounge


def inside(b: B):
    """The hall with the reception, the lounge behind the arches, the breakfast room behind the shop windows."""
    zsw = zs(BACK_X) - T / SD[0]
    rooms = Polygon([(BACK_X, ZN + T), (INNER_X, ZN + T), (INNER_X, zs(INNER_X) - T / SD[0]), (BACK_X, zsw)])
    hall = rooms.intersection(sbox(BACK_X, ZB_L, INNER_X, ZL_L))
    lounge = rooms.intersection(sbox(BACK_X, ZL_L, INNER_X, 20))
    breakfast = rooms.intersection(sbox(BACK_X, -20, INNER_X, ZB_L))
    plan_prism(b, "marble", hall, -0.3, FLOOR)
    plan_prism(b, "wood_floor", lounge, -0.3, FLOOR)
    plan_prism(b, "wood_floor", breakfast, -0.3, FLOOR)
    # threshold of the portal
    b.box("white", INNER_X, XF + 0.3, -0.3, 0.15, -FU(16.35), -FU(14.05))
    # partitions (0.15 thick), with their doorways
    for (z, gaps) in ((ZB_L, ((4.6, 6.2),)), (ZL_L, ((4.8, 7.4),))):
        xs = [BACK_X] + [v for g in gaps for v in g] + [INNER_X]
        for a, c in zip(xs[0::2], xs[1::2]):
            b.box("plaster_in", a, c, FLOOR, CEIL, z - 0.075, z + 0.075)
        for g in gaps:
            b.box("plaster_in", g[0], g[1], 2.6, CEIL, z - 0.075, z + 0.075)
            b.box("wood_dark", g[0], g[0] + 0.05, FLOOR, 2.6, z - 0.09, z + 0.09)
            b.box("wood_dark", g[1] - 0.05, g[1], FLOOR, 2.6, z - 0.09, z + 0.09)
    b.box("plaster_in", BACK_X - 0.2, BACK_X, FLOOR, CEIL, ZN + T, zsw + 0.3)
    for z0, z1 in ((ZN + T, ZB_L), (ZB_L, ZL_L)):
        b.box("wood_dark", BACK_X - 0.01, BACK_X + 0.01, FLOOR, FLOOR + 0.12, z0, z1)
    wb = Wall((BACK_X, ZL_L - 0.2), (BACK_X, ZB_L + 0.2))   # the back wall of the hall, facing east
    # reception: the counter facing the door, the wood panel behind with the name, a door to the office
    b.box("wood_dark", 3.9, 4.5, FLOOR, FLOOR + 1.1, -3.8, -0.8)
    b.box("white", 3.85, 4.6, FLOOR + 1.1, FLOOR + 1.16, -3.85, -0.75)
    b.box("wood_dark", 3.3, 3.9, FLOOR, FLOOR + 0.75, -3.8, -0.8)
    b.box("wood_dark", BACK_X, BACK_X + 0.05, FLOOR + 0.9, FLOOR + 2.7, -3.6, -0.7)
    for k in range(3):
        b.box("wood_dark", BACK_X, BACK_X + 0.3, FLOOR + 1.3 + k * 0.45, FLOOR + 1.33 + k * 0.45, -3.6, -2.4)
    plaque_name(b, wb, FL[0])
    wflat(b, "windows", wb, sbox(4.2, FLOOR, 5.0, FLOOR + 2.1), 0.01,
          (SLOTS["door"][0] / ATLAS_W, 1 - SLOTS["door"][3] / ATLAS_H, SLOTS["door"][2] / ATLAS_W, 1 - SLOTS["door"][1] / ATLAS_H))
    # hall: two armchairs and a low table by the front, a palm in a pot, a rug
    for zz in (-4.1, -2.7 + 1.9):
        b.box("fabric", 9.8, 10.6, FLOOR, FLOOR + 0.42, zz - 0.4, zz + 0.4)
        b.box("fabric", 10.45, 10.65, FLOOR, FLOOR + 0.85, zz - 0.4, zz + 0.4)
    b.box("wood_dark", 9.0, 9.6, FLOOR, FLOOR + 0.4, -3.9, -3.3)
    pot(b, 10.8, -0.1, FLOOR, 0.5, 0.5, "palm", 3)
    pot(b, 3.0, 0.0, FLOOR, 0.45, 0.45, "palm", 4)
    b.box("fabric_blue", 5.6, 8.6, FLOOR, FLOOR + 0.01, -3.6, -0.6)
    # lounge: two sofas face to face, armchairs, low tables, a bookcase on the back wall, plants
    for (x0, x1, z, back) in ((5.2, 7.6, 2.2, -1), (5.2, 7.6, 5.0, 1)):
        b.box("fabric", x0, x1, FLOOR, FLOOR + 0.42, z - 0.42, z + 0.42)
        bz = z + back * 0.32
        b.box("fabric", x0, x1, FLOOR, FLOOR + 0.82, bz - 0.1, bz + 0.1)
        b.box("fabric", x0 - 0.15, x0, FLOOR, FLOOR + 0.6, z - 0.42, z + 0.42)
        b.box("fabric", x1, x1 + 0.15, FLOOR, FLOOR + 0.6, z - 0.42, z + 0.42)
    b.box("wood_dark", 5.6, 7.2, FLOOR, FLOOR + 0.4, 3.25, 3.95)
    b.box("fabric_blue", 4.8, 8.0, FLOOR, FLOOR + 0.01, 1.6, 5.6)
    for (x, z) in ((9.4, 2.4), (9.4, 4.6)):
        b.box("fabric_blue", x - 0.4, x + 0.4, FLOOR, FLOOR + 0.42, z - 0.4, z + 0.4)
        b.box("fabric_blue", x - 0.4, x - 0.2, FLOOR, FLOOR + 0.8, z - 0.4, z + 0.4)
    b.box("wood_dark", BACK_X, BACK_X + 0.35, FLOOR, FLOOR + 2.2, 1.2, 4.6)
    for k in range(4):
        b.box("door_wood", BACK_X + 0.05, BACK_X + 0.3, FLOOR + 0.4 + k * 0.48, FLOOR + 0.66 + k * 0.48, 1.3, 4.5)
    pot(b, 3.2, 6.2, FLOOR, 0.5, 0.5, "palm", 6)
    pot(b, 10.9, 6.9, FLOOR, 0.45, 0.45, "shrub", 7)
    # breakfast room: tables with white cloths, the buffet along the back wall
    for (x, z) in ((4.7, -7.2), (6.9, -7.2), (9.1, -7.2), (4.7, -9.5), (6.9, -9.5), (9.1, -9.5), (6.9, -11.6), (9.1, -11.6)):
        b.box("cloth", x - 0.42, x + 0.42, FLOOR + 0.72, FLOOR + 0.76, z - 0.42, z + 0.42)
        b.box("cloth", x - 0.43, x + 0.43, FLOOR + 0.5, FLOOR + 0.74, z - 0.43, z + 0.43)
        cyl(b, "dark", (x, FLOOR, z), (x, FLOOR + 0.5, z), 0.04, 6)
        for a in (0.0, math.pi):
            chair(b, x + math.sin(a) * 0.62, FLOOR, z + math.cos(a) * 0.62, a, "chair_white")
    b.box("wood_dark", BACK_X, BACK_X + 0.7, FLOOR, FLOOR + 0.9, -12.2, -5.8)
    b.box("white", BACK_X - 0.02, BACK_X + 0.75, FLOOR + 0.9, FLOOR + 0.95, -12.25, -5.75)
    for k in range(10):
        z = -11.9 + k * 0.6
        cyl(b, "bottle" if k % 3 else "steel", (BACK_X + 0.35, FLOOR + 0.95, z), (BACK_X + 0.35, FLOOR + 1.2, z), 0.08, 8)
    # ceiling lights (lit at night)
    for (x, z) in ((6.8, -2.2), (6.8, -7.2), (6.8, -10.4), (6.6, 3.6), (9.0, 3.6)):
        cyl(b, "dark", (x, CEIL - 0.5, z), (x, CEIL, z), 0.006, 4)
        cyl(b, "lamp_light", (x, CEIL - 0.62, z), (x, CEIL - 0.5, z), 0.28, 14)


def plaque_name(b: B, w: Wall, y0):
    """the hotel's name behind the reception: brass letters on the wood panel"""
    font = _font(64)
    img = Image.new("L", (900, 110), 0)
    d = ImageDraw.Draw(img)
    d.text((10, 10), "HOTEL RIVIERA", font=font, fill=255)
    from rasterio import features
    a = np.array(img) > 127
    if not a.any():
        return
    ys_, xs_ = np.nonzero(a)
    k = 1.6 / (xs_.max() - xs_.min() + 1)
    polys = [Polygon(g["coordinates"][0], g["coordinates"][1:]) for g, v in features.shapes(a.astype(np.uint8), mask=a) if v == 1]
    glyph = unary_union(polys).simplify(1.0)
    cu = (w.length) / 2 - 0.4
    out = []
    for g in getattr(glyph, "geoms", [glyph]):
        out.append(Polygon([(cu - 0.8 + (x - xs_.min()) * k, FLOOR + 2.45 - (y - ys_.min()) * k) for x, y in g.exterior.coords],
                           [[(cu - 0.8 + (x - xs_.min()) * k, FLOOR + 2.45 - (y - ys_.min()) * k) for x, y in r.coords]
                            for r in g.interiors]).buffer(0))
    wprism(b, "steel", w, unary_union(out), 0.06, 0.08)


# ------------------------------------------------------------------------------------------------- collide
DOOR_Z = (-(FU(16.35) - 0.45), -(FU(14.05) + 0.45))    # the passage between the open leaves of the portal


def collide() -> list[dict]:
    S: list[dict] = []
    r = lambda v: round(float(v), 3)                     # noqa: E731

    def box(x0, z0, x1, z1, top=TOP, bottom=None):
        s = {"box": [r(x0), r(z0), r(x1), r(z1)], "top": r(top)}
        if bottom is not None:
            s["bottom"] = r(bottom)
        S.append(s)

    # outer walls, with the passage of the portal
    box(XF - T, ZN, XF + 0.3, DOOR_Z[0])
    box(XF - T, DOOR_Z[1], XF + 0.3, ZS)
    box(XW, ZN, XF, ZN + T)
    box(XW, ZN, XW + T, ZSW)
    off = T / SD[0]
    S.append({"poly": [[r(XW), r(ZSW)], [r(XF), r(ZS)], [r(XF), r(ZS - off)], [r(XW), r(ZSW - off)]], "top": TOP})
    # the back wall of the public rooms, the partitions beside their doorways
    box(BACK_X - 0.2, ZN, BACK_X, zs(BACK_X), CEIL)
    for (z, gaps) in ((ZB_L, ((4.6, 6.2),)), (ZL_L, ((4.8, 7.4),))):
        xs = [BACK_X] + [v for g in gaps for v in g] + [INNER_X]
        for a, c in zip(xs[0::2], xs[1::2]):
            box(a, z - 0.075, c, z + 0.075, CEIL)
    # furniture
    box(3.3, -3.85, 4.6, -0.75, FLOOR + 1.16)                    # reception
    box(9.8, -4.5, 10.65, -3.7, FLOOR + 0.85)                    # armchairs and table in the hall
    box(9.8, -1.2, 10.65, -0.4, FLOOR + 0.85)
    box(9.0, -3.9, 9.6, -3.3, FLOOR + 0.4)
    for z in (2.2, 5.0):                                         # lounge
        box(5.05, z - 0.42, 7.75, z + 0.42, FLOOR + 0.82)
    box(5.6, 3.25, 7.2, 3.95, FLOOR + 0.4)
    for z in (2.4, 4.6):
        box(9.0, z - 0.4, 9.8, z + 0.4, FLOOR + 0.8)
    box(BACK_X, 1.2, BACK_X + 0.35, 4.6, FLOOR + 2.2)
    for (x, z) in ((10.8, -0.1), (3.0, 0.0), (3.2, 6.2), (10.9, 6.9)):
        box(x - 0.25, z - 0.25, x + 0.25, z + 0.25, FLOOR + 1.2)
    for (x, z) in ((4.7, -7.2), (6.9, -7.2), (9.1, -7.2), (4.7, -9.5), (6.9, -9.5), (9.1, -9.5), (6.9, -11.6), (9.1, -11.6)):
        box(x - 0.43, z - 0.43, x + 0.43, z + 0.43, FLOOR + 0.76)
    box(BACK_X, -12.25, BACK_X + 0.75, -5.75, FLOOR + 0.95)      # buffet
    # pots along the front
    for u, s in POTS:
        z = ZS - u
        box(XF + 0.5 - s / 2, z - s / 2, XF + 0.5 + s / 2, z + s / 2, 0.6)
    # the floors one walks on: the rooms (the lounge's south side follows the street), the portal's threshold
    S.append({"floor": [r(BACK_X), r(ZN + T), r(INNER_X), r(ZL_L)], "h": FLOOR})
    for x0, z0 in ((BACK_X, ZL_L), (5.4, zs(BACK_X) - off), (8.0, zs(5.4) - off), (10.6, zs(8.0) - off)):
        S.append({"floor": [r(x0), r(z0), r(INNER_X), r(zs(x0) - off)], "h": FLOOR})
    S.append({"floor": [r(INNER_X), r(-FU(16.35)), r(XF + 0.3), r(-FU(14.05))], "h": 0.15})
    return S


POTS = ((4.3, 0.5), (5.0, 0.4), (12.55, 0.5), (13.05, 0.55), (17.4, 0.55), (18.05, 0.45), (21.3, 0.5), (25.3, 0.5))


def lights() -> list[list[float]]:
    r = lambda v: round(float(v), 2)                     # noqa: E731
    out = []
    for u in (FU(13.10), FU(17.10)):                     # the lanterns of the portal
        x, _, z = W_EDG.at(u, 0, 0.3)
        out.append([r(x), 2.45, r(z)])
    x, _, z = W_SIGN.at(W_SIGN.length / 2, 0, 0.6)       # the sign
    out.append([r(x), 8.5, r(z)])
    for u in (4.9, 8.8, 14.9, 18.8):                      # the wall lights of the fourth floor
        x, _, z = W_E4.at(u - 3.77, 0, 0.25)
        out.append([r(x), 14.9, r(z)])
    for u in (1.2, 7.9):                                  # the floodlights on the lane
        x, _, z = W_NG.at(u, 0, 0.5)
        out.append([r(x), 4.1, r(z)])
    out += [[6.8, 3.0, -2.2], [6.8, 3.0, -8.8], [7.6, 3.0, 3.6], [4.0, 18.0, -4.0]]   # hall, breakfast, lounge, penthouse
    return out


SOURCES = [
    {"photo": "own:Francesco, the front on the port from above, 2026 (the current red, the glass penthouse, the forecourt), CC BY-SA 4.0",
     "note": "the composition of the front: the wings, the set-back north part over the first floor terrace, every window, "
             "balcony, pilaster and band, the fourth floor with its wall lights, the arched window, the penthouse's five bays; "
             "the measures (floor levels, widths) scaled from it on the 25.9 m of the DBGT front"},
    {"photo": "own:Francesco, the front from the street with the flags, CC BY-SA 4.0",
     "note": "the ground floor: the arched French window, the niche and the glazed arch with railings and flower boxes, "
             "the portal, the shop windows; the corner balcony turning onto the south side; the three flags"},
    {"photo": "own:Francesco, the front and the lane by night, CC BY-SA 4.0",
     "note": "the lit sign, the wall lights washing the top floor, the shop windows and the doors on the lane"},
    {"photo": "commons:File:Hotel Riviera - panoramio.jpg",
     "note": "trolvag 2012, CC BY-SA 3.0: the front seen across the harbour, the Cavallera beside it: the sign on the return of "
             "the south wing, the 2012 penthouse (a cream box with a pergola)"},
    {"photo": "commons:File:Hotel Riviera, Carloforte, Isola di San Pietro, Carbonia-Iglesias, Sardinia, Italy - panoramio.jpg",
     "note": "trolvag 2012, CC BY-SA 3.0: the front and the north side from the north-east: the set-back north part, the bombe' "
             "railings with rounded ends, the brackets, the doors with awnings and the arched door on the lane, the floodlights"},
    {"photo": "commons:File:Carloforte porto, Carloforte, Carbonia-Iglesias, Sardinia, Italy - panoramio.jpg",
     "note": "trolvag 2012, CC BY-SA 3.0: the north side from the lane: thick balcony slabs on scalloped brackets, the wrought "
             "railings with arches and scrolls, the white reveals"},
    {"photo": "dbgt:EDIFC_79686", "note": "the front (x 3386.2, 25.9 m), the north side on the lane (z -398.63), the slanting south side"},
    {"photo": "lidar:Regione Sardegna 2008 DSM/DTM 1 m",
     "note": "the west end of the tall block (x 3362.6), the cornice at 16.0-16.5 m, the 13 m terraces in front of and beside the "
             "fourth floor, the ground floor's terrace at 4 m in front of the north part"},
    {"photo": "ortho:Regione Sardegna 10 cm orthophoto 2022",
     "note": "the roof: the penthouse at the front, the plant room with two fans, the lift housing, the air conditioners along the "
             "north parapet, the tables on the south-east terrace"},
]


def main():
    b = B()
    corners(b)
    front_south_wing(b)
    front_north_part(b)
    front_fourth(b)
    north_side(b)
    south_side(b)
    west_end(b)
    roofs(b)
    inside(b)
    outside(b)
    mats = materials()
    tris = b.save(OUT / "model.glb", mats)
    meta = {
        "name": "Hotel Riviera",
        "x": CX, "z": CZ, "y": Y0, "yaw": 0.0,
        "carve": [[[round(x, 3), round(z, 3)] for x, z in list(G.exterior.coords)[:-1]]],
        # the old block until the world is rebuilt; not past the west wall, where the neighbour's carved remainder
        # keeps its own east wall
        "hide": [[round(XW + 0.15, 2), round(ZN - 0.3, 2), round(XF + 0.4, 2), round(ZS + 0.3, 2)]],
        "collide": collide(),
        "lights": lights(),
        "license": "CC BY-SA 4.0",
        "author": "Francesco",
        "sources": SOURCES,
    }
    (OUT / "model.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False) + "\n")
    print(f"{tris} triangles, {len(b.parts)} materials, {(OUT / 'model.glb').stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
