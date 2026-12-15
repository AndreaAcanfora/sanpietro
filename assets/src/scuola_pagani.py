"""The red school on the street below the old town (DBGT EDIFC_89403, "sede di scuola", named there Istituto
d'Istruzione Secondaria Superiore "Don Gabriele Pagani"): the contributor's elementary school of Carloforte, with its
refectory, across the street from the stepped square.

Where it is: DBGT building EDIFC_89403 and its outline in the published world, which the LiDAR 2008 (1 m) follows:
the front on the street from (3252.50, -886.60) to (3314.71, -928.41), 63.7 m of it two floors high, a refectory of
one floor beside its south-west end; two wings go back from the main body round a courtyard open at the back, each
ending in a pavilion across it (18.4 x 11.6 m). The LiDAR gives the heights over the street (24.40, the game's
terrain there): the cornice at 12.35 m, low hipped roofs up to 13.7 m (a pitch of 12 degrees), the refectory's flat
roof at 5.65 m; the 2022 orthophoto the roofs: the main body, the wings and the pavilions hipped, in pale
terracotta tiles, the wings' ridges running into the main body's and the pavilions' roofs.

The fronts, from the contributor's three photos (the front from the stepped square; the street front along the
refectory; the north-east corner over the old town wall):
- red plaster all over, a darker red plinth band, a string course between the floors, a band under the upper
  sills, a plain frieze and a projecting cornice under the roof;
- nineteen bays on the front: a pavilion at each end and one in the middle, a little proud of the wall and framed
  by pilasters, each with a door under a white plaque, a balcony with balusters on stone brackets over it and an
  arched French window with a moulded crown on the upper floor; between them six and two bays a side, two
  pilasters marking the middle section (the bays fitted on the photo: 5.5 m pavilions, a 3.95 m middle one, 0.8 m
  pilasters, bays of 2.95 m);
- tall windows with moulded surrounds, sills and small cornices over them, dark frames with a transom, curtains
  drawn in some; cream panelled doors with fanlights; black wall lanterns on curled brackets; the Italian and
  the European flags on the middle balcony;
- the refectory: one floor in the same dress, eared window surrounds, the cream door under the plaque
  "REFETTORIO", pilaster strips between the bays, its own cornice at 6 m;
- the north-east end: three windows a floor on the side, over the old wall.
The back is in no photo: it is drawn, as the contributor asked, in the same style: the courtyard faces and the
wings' outer faces with the same windows, bands and cornice on both floors, a door in the middle of the main body
on the courtyard, and the pavilions' backs composed like the front's pavilions (door, balcony, arched window,
crown) in the middle of five bays.

The courtyard, walkable through its gate from the back street (none of it in the photos): the wall that closes it
between the pavilions on the DBGT's fence line, 2.4 to 2.9 m over the street (LiDAR), red like the school with a
darker plinth, pilaster strips and a moulded coping; the gate where the LiDAR finds the wall open and the orthophoto
the shadow of its bars on the street, two leaves of square tubes, a sheet below and bars above, standing open
between two pillars with caps and lanterns. Inside, from the 2022 orthophoto: concrete paving, beaten earth between
the pavilions with the paved lane from the gate, a small tiled shed against the wall and three white water tanks
beside it, two trees on the north-east side and one by the main body, a bed of shrubs along the south-west wing and
a long bench in the main body's shade. The paving follows the game's ground (a table of its terrain, in the code).

Model frame: x along the front from south-west to north-east, y up, z out of the front towards the street (yaw
0.592), origin on the ground in the middle of the front (the middle pavilion's axis, also the courtyard's).
Run: .venv/bin/python assets/src/scuola_pagani.py -> assets/models/scuola_pagani/model.{glb,json}
"""
from __future__ import annotations

import io
import json
import math
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter
from shapely.geometry import Polygon
from shapely.geometry import box as shapely_box
from trimesh.visual.material import PBRMaterial

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "assets" / "models" / "scuola_pagani"
FONT_DIRS = (Path("/usr/share/fonts/truetype/dejavu"), Path("/usr/share/fonts/truetype/liberation"),
             Path("/usr/share/fonts/truetype/freefont"))


def _font(size: int, names=("DejaVuSerif.ttf", "LiberationSerif-Regular.ttf", "FreeSerif.ttf")):
    """A serif where installed (the model is regenerated at publish time, on CI runners too); Pillow's default
    where none is: never a crash over the lettering."""
    for d in FONT_DIRS:
        for n in names:
            if (d / n).exists():
                return ImageFont.truetype(str(d / n), size)
    return ImageFont.load_default(size)


# ------------------------------------------------------------------------------------------------- where
FRONT_SW = (3252.498, -886.599)     # the front on the street (the world's outline of EDIFC_89403; LiDAR edge),
FRONT_NE = (3314.705, -928.405)     # from the refectory's step to the north-east corner
_dx, _dz = FRONT_NE[0] - FRONT_SW[0], FRONT_NE[1] - FRONT_SW[1]
_L = math.hypot(_dx, _dz)
U = (_dx / _L, _dz / _L)            # along the front, south-west to north-east (the model's +x)
YAW = math.atan2(-U[1], U[0])       # the model's +x goes along U, its +z out of the front
A0 = 43.1                           # the middle of the main body's front, metres from FRONT_SW
CX, CZ = FRONT_SW[0] + A0 * U[0], FRONT_SW[1] + A0 * U[1]
Y0 = 24.40                          # the street along the front (game terrain 24.30-24.47, DTM the same)

# ------------------------------------------------------------------------------------------------- dimensions
XE = 31.85                          # the main body, -XE..XE along the front (LiDAR; symmetric on the courtyard)
T = 0.3                             # the walls' thickness
YB = -1.8                           # the walls go down to here (the ground falls to -1.3 behind the pavilions)
BASE = 0.8                          # top of the plinth band
GF = (1.25, 4.0)                    # ground floor windows: sill, head
SC = (4.95, 5.55, 5.9)              # the string course: its flat band, its moulding, its top
UB = (6.6, 6.75)                    # the band under the upper sills
F1 = (6.85, 9.55)                   # upper floor windows: sill, head
FRIEZE = (10.3, 10.4)               # the moulding under the frieze
CORN0 = 11.25                       # the cornice's bottom
EAVE = 12.35                        # the cornice's top, where the roofs start (LiDAR 36.75)
OVER = 0.6                          # the cornice's overhang
SLOPE = 0.215                       # the roofs' pitch (LiDAR: 1.35 m from the eaves to the ridge at 13.7 m)
WIN_W = 1.4                         # the windows' width
FRAME = 0.2                         # their surrounds
CORNER_W = 0.7                      # the pilaster strips at the building's corners
PAV_D = 0.22                        # how far the pavilions stand out of the wall
PAV_W, MID_W, PIL_W = 5.5, 3.95, 0.8   # the end and middle pavilions, the pilasters of the middle section (photo 1)
BAY = (2 * XE - 2 * PAV_W - MID_W - 2 * PIL_W) / 16    # 2.95 m
# the refectory, one floor
R_BASE, R_SILL, R_HEAD, R_DOOR = 0.85, 1.3, 4.05, 3.55
R_FRIEZE, R_CORN0, R_TOP, R_ROOF = (4.75, 4.85), 5.3, 6.0, 5.65


# ------------------------------------------------------------------------------------------------- textures
def _noise(n, sigma, seed, wrap=True):
    r = np.random.default_rng(seed).standard_normal((n, n) if np.isscalar(n) else n)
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


RED = (164, 64, 54)                 # the walls (photos: a deep brick red, orange in the evening light)
PLINTH = (112, 42, 38)              # the plinth band, darker
MOULD = (176, 74, 62)               # the mouldings, the same paint catching more light
STONE = (222, 218, 208)             # sills, steps' treads: light stone


def tex_plaster(rgb, n=512, seed=21, amount=0.016, blotch=0.022) -> Image.Image:
    """Painted plaster: fine grain and soft weathering clouds, a few darker streaks running down."""
    f = _fbm(n, seed) * amount + _noise(n, 40, seed + 9) * blotch
    streak = gaussian_filter(np.random.default_rng(seed + 3).standard_normal((n, n)), (60, 1.2), mode="wrap")
    f = f + 0.012 * streak / (streak.std() + 1e-9)
    img = np.clip(np.array(rgb, float)[None, None, :] * (1 + f[..., None]), 0, 255)
    return _jpeg(Image.fromarray(img.astype(np.uint8)))


def tex_tiles(n=512, seed=5) -> Image.Image:
    """Marseille tiles, 1 m square: three courses of 0.33 m, tiles 0.25 m wide with two ribs each, pale and
    weathered terracotta (the orthophoto's roofs are faded), the lower edge of each course shading the next."""
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:n, 0:n] / n
    rows, cols = 3, 4
    row = np.floor(yy * rows)
    v = yy * rows - row
    off = (row % 2) * 0.5 / cols
    xs = (xx + off) % 1.0
    col = np.floor(xs * cols)
    u = xs * cols - col
    rib = np.maximum(np.exp(-((u - 0.25) ** 2) / 0.004), np.exp(-((u - 0.72) ** 2) / 0.004))
    edge = np.clip(u * 12, 0, 1) * np.clip((1 - u) * 12, 0, 1)
    lap = 0.72 + 0.28 * np.clip(v * 5, 0, 1) ** 0.6
    tint = rng.uniform(0.86, 1.08, (rows + 1, cols + 1))[row.astype(int), col.astype(int)]
    base = np.array((192, 120, 88), float)
    c = base[None, None, :] * (0.8 + 0.2 * rib)[..., None] * (0.86 + 0.14 * edge)[..., None] * lap[..., None]
    c *= tint[..., None]
    moss = np.clip(_noise(n, 30, seed + 2) - 1.1, 0, 1)[..., None]
    c = c * (1 - 0.35 * moss) + np.array((120, 112, 92)) * 0.35 * moss
    c *= (1 + 0.07 * _fbm(n, seed + 4))[..., None]
    return _jpeg(Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)))


# The atlas of the windows, doors and plaques: 2048 x 1024. The top row holds 256 x 512 slots (a 1.4 x 2.75 m
# window, a 1.8 x 3.75 m door); the bottom row the arched French windows, more doors and the plaques.
ATLAS_W, ATLAS_H = 2048, 1024
WINDOW = {k: (256 * k, 0, 256 * (k + 1), 512) for k in range(6)}
DOOR = {"arched": (1536, 0, 1792, 512), "glass": (1792, 0, 2048, 512), "plain": (768, 512, 1024, 512 + 512)}
ARCH = (0, 512, 256, 1024)
ARCH_SMALL = (256, 512, 512, 1024)
PLAQUE = {"wide": (1024, 512, 1536, 640), "wide2": (1536, 512, 2048, 640), "refettorio": (1024, 640, 1280, 768),
          "small": (1280, 640, 1536, 768)}
FRAME_COL = (62, 56, 52)            # the windows' frames: dark (photos)
CREAM = (228, 220, 198)             # the doors


def _glass(img: Image.Image, box, seed, light=0.0):
    x0, y0, x1, y1 = [int(v) for v in box]
    gw, gh = x1 - x0, y1 - y0
    if gw < 3 or gh < 3:
        return
    yy = np.linspace(0, 1, gh)[:, None, None]
    xx = np.linspace(0, 1, gw)[None, :, None]
    rng = np.random.default_rng(seed)
    sky = np.array([150, 176, 204]) * (1 + light * 0.3)
    deep = np.array([34, 44, 58])
    g = sky * (1 - yy * 0.75) + deep * yy * 0.75
    g = g + np.exp(-((xx - yy * 0.4 - rng.uniform(0.0, 0.5)) ** 2) / 0.01) * 26
    img.paste(Image.fromarray(np.clip(np.broadcast_to(g, (gh, gw, 3)), 0, 255).astype(np.uint8)), (x0, y0))


def _curtain(img: Image.Image, box, seed, side):
    """a white sheer curtain gathered at one side of a pane"""
    x0, y0, x1, y1 = [int(v) for v in box]
    d = ImageDraw.Draw(img)
    w = int((x1 - x0) * np.random.default_rng(seed).uniform(0.35, 0.7))
    a, c = (x0, x0 + w) if side < 0 else (x1 - w, x1)
    d.rectangle([a, y0, c, y1], fill=(222, 222, 216))
    for x in range(a + 4, c, 9):
        d.line([x, y0, x, y1], fill=(196, 196, 190), width=2)


def _casement(img: Image.Image, slot, seed: int, kind: str):
    """A window seen from outside: the dark frame, a transom light over two leaves, each leaf split by a bar;
    kind: 'glass', 'curtains', 'blind' (a white roller blind half down) or 'ajar' (the right leaf open)"""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = slot
    d.rectangle(slot, fill=FRAME_COL)
    f = 14
    ix0, iy0, ix1, iy1 = x0 + f, y0 + f, x1 - f, y1 - f
    ty = iy0 + int((iy1 - iy0) * 0.24)
    mid = (ix0 + ix1) // 2
    _glass(img, (ix0, iy0, ix1, ty - 5), seed, 0.6)
    leaves = [(ix0, ty + 5, mid - 5, iy1), (mid + 5, ty + 5, ix1, iy1)]
    for k, box in enumerate(leaves):
        _glass(img, box, seed + 1 + k)
    if kind == "curtains":
        _curtain(img, leaves[0], seed, -1)
        _curtain(img, leaves[1], seed + 5, 1)
    elif kind == "blind":
        by = ty + 5 + int((iy1 - ty) * np.random.default_rng(seed).uniform(0.3, 0.6))
        d.rectangle([ix0, ty + 5, ix1, by], fill=(232, 230, 222))
        d.rectangle([ix0, by - 4, ix1, by], fill=(190, 188, 180))
    elif kind == "ajar":
        a, b, c, e = leaves[1]
        d.rectangle([a, b, c, e], fill=(30, 28, 26))
        d.rectangle([a, b, a + 10, e], fill=FRAME_COL)
    for a, b, c, e in leaves:
        hy = b + int((e - b) * 0.55)
        d.rectangle([a, hy - 3, c, hy + 3], fill=FRAME_COL)
    d.rectangle([ix0, ty - 5, ix1, ty + 5], fill=FRAME_COL)
    d.rectangle([mid - 5, ty, mid + 5, iy1], fill=FRAME_COL)


def _arch_top(d: ImageDraw.ImageDraw, x0, y0, x1, rise, fill):
    """paint the wall over a segmental or round head: everything above the arc from (x0, y0 + rise) through
    (centre, y0) to (x1, y0 + rise)"""
    w = (x1 - x0) / 2
    r = (w * w + rise * rise) / (2 * rise)
    cx, cy = (x0 + x1) / 2, y0 + r
    for y in range(int(y0), int(y0 + rise) + 1):
        dy = cy - y
        half = math.sqrt(max(r * r - dy * dy, 0.0))
        d.line([x0, y, cx - half, y], fill=fill)
        d.line([cx + half, y, x1, y], fill=fill)


def _panel(d: ImageDraw.ImageDraw, box, col):
    """a raised panel: a lit upper-left edge, a shaded lower-right one"""
    x0, y0, x1, y1 = box
    dark = tuple(int(c * 0.78) for c in col)
    lite = tuple(min(255, int(c * 1.06)) for c in col)
    d.rectangle(box, fill=dark)
    d.rectangle([x0 + 4, y0 + 4, x1, y1], fill=lite)
    d.rectangle([x0 + 4, y0 + 4, x1 - 4, y1 - 4], fill=col)


def _door(img: Image.Image, slot, seed: int, fan: bool, col=CREAM, glass=False):
    """A double door: cream panelled leaves (or glazed ones) under a fanlight with radial bars in a segmental head
    (the pavilions' doors), or a plain rectangular one (the refectory's)"""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = slot
    rng = np.random.default_rng(seed)
    d.rectangle(slot, fill=tuple(int(c * 0.7) for c in col))
    fy = y0 + (int((y1 - y0) * 0.22) if fan else 0)
    if fan:
        _glass(img, (x0 + 12, y0 + 10, x1 - 12, fy - 6), seed, 0.3)
        cx, cy = (x0 + x1) / 2, fy - 6
        for k in range(7):
            a = math.pi * (k + 1) / 8
            d.line([cx, cy, cx - math.cos(a) * 140, cy - math.sin(a) * 140], fill=col, width=5)
        d.rectangle([x0, fy - 8, x1, fy + 2], fill=col)
        _arch_top(d, x0, y0, x1, int((y1 - y0) * 0.07), RED)
    mid = (x0 + x1) // 2
    for a, c in ((x0 + 8, mid - 3), (mid + 3, x1 - 8)):
        lc = tuple(int(v * rng.uniform(0.96, 1.03)) for v in col)
        d.rectangle([a, fy + 4, c, y1], fill=lc)
        if glass:
            _glass(img, (a + 12, fy + 18, c - 12, y1 - 90), seed + a, 0.2)
            d.rectangle([a + 12, y1 - 80, c - 12, y1 - 14], fill=tuple(int(v * 0.85) for v in lc))
        else:
            h = y1 - fy - 20
            for k, (s, e) in enumerate(((0.04, 0.34), (0.38, 0.72), (0.76, 0.96))):
                _panel(d, (a + 14, fy + 10 + int(h * s), c - 14, fy + 10 + int(h * e)), lc)
        d.rectangle([c - 12 if a < mid else a + 6, fy + int((y1 - fy) * 0.5), c - 6 if a < mid else a + 12,
                     fy + int((y1 - fy) * 0.5) + 18], fill=(60, 56, 50))
    if not glass:                               # wear at the foot of the doors (photo 2)
        for _ in range(40):
            px, py = rng.uniform(x0, x1), rng.uniform(y1 - 120, y1)
            d.point([px, py], fill=tuple(int(v * 0.8) for v in col))


def _french(img: Image.Image, slot, seed: int):
    """An arched French window onto a balcony: two leaves of four panes each down to the floor, a round-headed
    light with radial bars, the wall painted in the corners over the arch"""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = slot
    w = x1 - x0
    d.rectangle(slot, fill=FRAME_COL)
    sy = y0 + w // 2
    _glass(img, (x0 + 12, y0 + 10, x1 - 12, y1 - 12), seed, 0.5)
    cx = (x0 + x1) / 2
    for k in range(5):
        a = math.pi * (k + 1) / 6
        d.line([cx, sy, cx - math.cos(a) * w, sy - math.sin(a) * w], fill=FRAME_COL, width=6)
    d.rectangle([x0, sy - 5, x1, sy + 5], fill=FRAME_COL)
    d.rectangle([cx - 5, sy, cx + 5, y1], fill=FRAME_COL)
    for k in range(1, 4):
        y = sy + (y1 - sy) * k / 4
        d.rectangle([x0, y - 3, x1, y + 3], fill=FRAME_COL)
    if seed % 2:
        _curtain(img, (x0 + 12, sy + 6, cx - 5, y1 - 12), seed, -1)
    _arch_top(d, x0, y0, x1, w // 2, RED)
    d.arc([x0 + 2, y0 + 2, x1 - 2, y0 + w - 2], 180, 360, fill=FRAME_COL, width=10)


def _plaque(img: Image.Image, slot, text: str | None, seed: int):
    """A white marble plaque: a thin moulded edge, and either the word (photo 2: REFETTORIO) or a few lines too
    small to read in the photos, drawn as grey strokes, not invented words"""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = slot
    rng = np.random.default_rng(seed)
    a = np.array((236, 234, 226), float) * (1 + 0.03 * _noise((y1 - y0, x1 - x0), 3, seed)[..., None])
    img.paste(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)), (x0, y0))
    d.rectangle([x0 + 3, y0 + 3, x1 - 4, y1 - 4], outline=(176, 172, 164), width=3)
    ink = (52, 50, 48)
    if text:
        size = int((y1 - y0) * 0.36)
        font = _font(size)
        while d.textlength(text, font=font) > (x1 - x0) * 0.84 and size > 8:
            size -= 2
            font = _font(size)
        tw = d.textlength(text, font=font)
        d.text(((x0 + x1) / 2 - tw / 2, y0 + (y1 - y0) * 0.42), text, font=font, fill=ink)
        d.line([(x0 + x1) / 2 - tw * 0.3, y0 + 26, (x0 + x1) / 2 + tw * 0.3, y0 + 26], fill=(120, 118, 114), width=3)
        return
    for k, ww in enumerate((0.7, 0.55, 0.4)):
        y = y0 + (y1 - y0) * (0.3 + 0.2 * k)
        half = (x1 - x0) * ww / 2 * rng.uniform(0.9, 1.0)
        d.line([(x0 + x1) / 2 - half, y, (x0 + x1) / 2 + half, y], fill=(140, 136, 130), width=6 if k == 0 else 4)


def tex_atlas() -> Image.Image:
    img = Image.new("RGB", (ATLAS_W, ATLAS_H), RED)
    for k, kind in enumerate(("glass", "curtains", "glass", "blind", "curtains", "ajar")):
        _casement(img, WINDOW[k], 10 + k, kind)
    _door(img, DOOR["arched"], 61, fan=True)
    _door(img, DOOR["glass"], 71, fan=True, col=(84, 70, 58), glass=True)
    _door(img, DOOR["plain"], 81, fan=False, col=(226, 218, 196))
    _french(img, ARCH, 91)
    _french(img, ARCH_SMALL, 92)
    _plaque(img, PLAQUE["wide"], None, 3)
    _plaque(img, PLAQUE["wide2"], None, 4)
    _plaque(img, PLAQUE["refettorio"], "REFETTORIO", 5)
    _plaque(img, PLAQUE["small"], None, 6)
    return _jpeg(img, 90)


def tex_balusters(w=256, h=256) -> Image.Image:
    """The balconies' balustrade, alpha mask: w = 0.6 m along, h = 0.65 m up, four turned balusters (vase
    profile: a plinth, a full belly, a neck, a cap), painted like the mouldings and shaded round."""
    img = np.zeros((h, w, 4), np.uint8)
    yy = np.arange(h) / h                       # 0 at the top
    t = 1 - yy                                  # 0 at the foot
    prof = np.where(t < 0.1, 0.42, np.where(t > 0.9, 0.42,
                    0.17 + 0.2 * np.exp(-((t - 0.36) ** 2) / 0.018) + 0.05 * np.exp(-((t - 0.78) ** 2) / 0.004)))
    slot = w / 4
    for k in range(4):
        cx = (k + 0.5) * slot
        for y in range(h):
            r = prof[y] * slot
            x0, x1 = int(cx - r), int(cx + r)
            for x in range(max(x0, 0), min(x1, w)):
                s = (x - cx) / max(r, 1)
                shade = 0.62 + 0.45 * math.cos(s * math.pi / 2) - 0.15 * s
                img[y, x, :3] = [min(255, int(c * shade)) for c in MOULD]
                img[y, x, 3] = 255
    return Image.fromarray(img, "RGBA")


def tex_flags() -> Image.Image:
    """Italy and the European Union, 300 x 200 each."""
    img = Image.new("RGB", (640, 200), (255, 255, 255))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 100, 200], fill=(0, 146, 70))
    d.rectangle([100, 0, 200, 200], fill=(244, 245, 240))
    d.rectangle([200, 0, 300, 200], fill=(206, 43, 55))
    d.rectangle([340, 0, 640, 200], fill=(0, 51, 153))
    for k in range(12):
        a = 2 * math.pi * k / 12
        cx, cy = 490 + 60 * math.sin(a), 100 - 60 * math.cos(a)
        pts = [(cx + (10 if j % 2 == 0 else 4) * math.sin(math.pi * j / 5),
                cy - (10 if j % 2 == 0 else 4) * math.cos(math.pi * j / 5)) for j in range(10)]
        d.polygon(pts, fill=(255, 204, 0))
    return _jpeg(img, 90)


FLAG_UV = {"it": (0, 300), "eu": (340, 640)}


# ------------------------------------------------------------------------------------------------- materials
def _m(name, rgb, rough=0.85, metal=0.0, tex=None, double=False, mask=False, cutoff=0.5):
    kw = dict(name=name, metallicFactor=metal, roughnessFactor=rough, doubleSided=double)
    if tex is not None:
        kw["baseColorTexture"] = tex
        kw["baseColorFactor"] = [255, 255, 255, 255]
        if mask:
            kw["alphaMode"] = "MASK"
            kw["alphaCutoff"] = cutoff
    else:
        kw["baseColorFactor"] = [*rgb, 255]
    return PBRMaterial(**kw)


TILE = {"red": 3.0, "plinth": 3.0, "mould": 3.0, "flat": 3.0, "tiles": 1.0, "concrete": 4.0, "earth": 4.0}


def materials() -> dict[str, PBRMaterial]:
    return {
        "red": _m("red", None, 0.9, tex=tex_plaster(RED, seed=21)),
        "plinth": _m("plinth", None, 0.92, tex=tex_plaster(PLINTH, seed=22, amount=0.03, blotch=0.035)),
        "mould": _m("mould", None, 0.85, tex=tex_plaster(MOULD, seed=23, amount=0.012, blotch=0.016)),
        "stone": _m("stone", STONE, 0.8),
        "tiles": _m("tiles", None, 0.85, tex=tex_tiles()),
        "flat": _m("flat", None, 0.95, tex=tex_plaster((178, 172, 162), seed=29, amount=0.05, blotch=0.06)),
        "windows": _m("windows", None, 0.55, tex=tex_atlas()),
        "balust": _m("balust", None, 0.85, tex=tex_balusters(), double=True, mask=True, cutoff=0.5),
        "dark": _m("dark", (34, 34, 36), 0.5, 0.5),
        "lamp_light": _m("lamp_light", (236, 232, 218), 0.3),
        "flags": _m("flags", None, 0.9, tex=tex_flags(), double=True),
        "concrete": _m("concrete", None, 0.95, tex=tex_concrete()),
        "earth": _m("earth", None, 1.0, tex=tex_earth()),
        "leaves": _m("leaves", (66, 92, 54), 0.9),
        "leaves2": _m("leaves2", (98, 124, 70), 0.9),
        "bark": _m("bark", (88, 72, 58), 0.95),
        "tank": _m("tank", (232, 232, 226), 0.6),
    }


# ------------------------------------------------------------------------------------------------- builder
TEXTURED = {"red", "plinth", "mould", "flat", "tiles", "windows", "balust", "flags", "concrete", "earth"}


def planar_uv(mm: trimesh.Trimesh, name: str):
    """(vertices, faces, uv) of a mesh: its own UVs (metadata uv), or planar ones in metres / TILE, each face
    projected along its main axis (the faces unmerged, so that the corners of a box do not share them)."""
    if "uv" in mm.metadata:
        return np.asarray(mm.vertices), np.asarray(mm.faces), np.asarray(mm.metadata["uv"], float)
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
    return v, f, uv / TILE.get(name, 1.0)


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
        x0, x1 = sorted((x0, x1))
        y0, y1 = sorted((y0, y1))
        z0, z1 = sorted((z0, z1))
        if x1 - x0 < 1e-4 or y1 - y0 < 1e-4 or z1 - z0 < 1e-4:
            return
        b = trimesh.creation.box((x1 - x0, y1 - y0, z1 - z0))
        b.apply_translation(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
        self.add(mat, b)

    def quad(self, mat, x0, x1, y0, y1, z, uv):
        """a flat picture at depth z facing +z, uv = (u0, v0, u1, v1) left to right as seen from the front"""
        u0, v0, u1, v1 = uv
        m = trimesh.Trimesh(np.array([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], float),
                            np.array([[0, 1, 2], [0, 2, 3]]), process=False)
        m.metadata["uv"] = np.array([(u0, v0), (u1, v0), (u1, v1), (u0, v1)], float)
        self.add(mat, m)

    def place(self, other: "B", matrix: np.ndarray):
        """Move another builder's meshes in, through matrix (a rotation about y and a shift): the textured ones
        keep the planar UVs of where they were built, so a front built straight along x keeps its plaster and
        its windows the right way up on any wall."""
        for name, meshes in other.parts.items():
            for mm in meshes:
                if name in TEXTURED:
                    v, f, uv = planar_uv(mm, name)
                    m = trimesh.Trimesh(trimesh.transform_points(v, matrix), f, process=False)
                    m.metadata["uv"] = uv
                else:
                    m = mm.copy()
                    m.apply_transform(matrix)
                self.add(name, m)

    def save(self, path: Path, mats: dict) -> int:
        scene = trimesh.Scene()
        tris = 0
        for name, meshes in sorted(self.parts.items()):
            mat = mats[name]
            if getattr(mat, "baseColorTexture", None) is not None:
                vs, fs, uvs, off = [], [], [], 0
                for mm in meshes:
                    v, f, uv = planar_uv(mm, name)
                    vs.append(v)
                    fs.append(f + off)
                    uvs.append(uv)
                    off += len(v)
                m = trimesh.Trimesh(np.vstack(vs), np.vstack(fs), process=False)
                m.visual = trimesh.visual.TextureVisuals(uv=np.vstack(uvs), material=mat)
            else:
                m = trimesh.util.concatenate(meshes)
                m.visual = trimesh.visual.TextureVisuals(uv=np.zeros((len(m.vertices), 2)), material=mat)
            scene.add_geometry(m, node_name=f"scuola_{name}", geom_name=f"scuola_{name}")
            tris += len(m.faces)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(scene.export(file_type="glb"))
        return tris


def slot_uv(slot):
    x0, y0, x1, y1 = slot
    return (x0 / ATLAS_W, 1 - y1 / ATLAS_H, x1 / ATLAS_W, 1 - y0 / ATLAS_H)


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


# ------------------------------------------------------------------------------------------------- one face
# Every face is built straight along x from 0 to its length, its wall face at z = 0 looking to +z (as the front),
# then turned into place (Face.build -> B.place). A pavilion stands PAV_D out of the face: its wall, bands and
# cornice are built at that depth.
class Opening:
    def __init__(self, x, w, y0, y1, slot, kind="win", d=0.0):
        self.x0, self.x1, self.y0, self.y1 = x - w / 2, x + w / 2, y0, y1
        self.slot, self.kind, self.d = slot, kind, d

    @property
    def hole(self):
        return (self.x0, self.x1, self.y0, self.y1)


class Face:
    """One face of the building: length, the depths of its stretches (pavilions stand out), its openings, its
    pilasters and pavilions. style: 'two' (two floors), 'upper' (the upper floor over the refectory's roof) or
    'one' (the refectory)."""

    def __init__(self, length, style="two", ends=(0.0, 0.0), strips=(False, False), seed=0):
        self.L, self.style, self.ends, self.strips = length, style, ends, strips
        self.rng = np.random.default_rng(seed)
        self.segs: list[tuple[float, float, float]] = []     # (x0, x1, depth) of the pavilions
        self.ops: list[Opening] = []
        self.pilasters: list[tuple[float, float, float, float, float]] = []   # x0, x1, depth, y0, y1
        self.pavs: list[tuple[float, float, str]] = []      # (centre, depth, 'end' | 'mid')
        self.lanterns: list[tuple[float, float, float]] = []    # (x, y, depth)
        self.flags = False
        self.lights: list[tuple[float, float, float]] = []     # the lanterns' glass, where the light goes at night
        self.b = B()

    # -------------------------------------------------------------------- layout
    def depth_at(self, x):
        for a, c, d in self.segs:
            if a - 1e-6 <= x <= c + 1e-6:
                return d
        return 0.0

    def window(self, x, floor, w=WIN_W):
        y0, y1 = (GF if floor == 0 else F1) if self.style != "one" else (R_SILL, R_HEAD)
        k = int(self.rng.integers(0, 6))
        self.ops.append(Opening(x, w, y0, y1, WINDOW[k], "win", self.depth_at(x)))

    def door(self, x, w, slot, top, plaque=None):
        o = Opening(x, w, 0.0, top, slot, "door", self.depth_at(x))
        o.plaque = plaque
        self.ops.append(o)

    def bays(self, xs, doors=()):
        for x in xs:
            if self.style == "one":
                if x in doors:
                    self.door(x, 1.6, DOOR["plain"], R_DOOR, "refettorio")
                else:
                    self.window(x, 0)
                continue
            if self.style == "two":
                if x in doors:
                    self.door(x, 1.7, DOOR["glass"], 3.75, "small")
                else:
                    self.window(x, 0)
            self.window(x, 1)

    def pavilion(self, xc, width, kind):
        """a pavilion: out of the wall, framed by pilasters, its door under a plaque, the balcony and the arched
        French window under a moulded crown"""
        x0, x1 = xc - width / 2, xc + width / 2
        self.segs.append((x0, x1, PAV_D))
        pw = 0.6 if kind == "end" else 0.45
        for a, c in ((x0, x0 + pw), (x1 - pw, x1)):
            self.pilasters.append((a, c, PAV_D, BASE, FRIEZE[0]))
        dw = 1.8 if kind == "end" else 1.7
        self.door(xc, dw, DOOR["arched"] if kind == "end" else DOOR["glass"], 3.85, "wide" if kind == "end" else "wide2")
        ww = 1.7 if kind == "end" else 1.5
        self.ops.append(Opening(xc, ww, SC[2] + 0.18, F1[1] + 0.3, ARCH if kind == "end" else ARCH_SMALL, "arch",
                                PAV_D))
        self.pavs.append((xc, PAV_D, kind))

    # -------------------------------------------------------------------- geometry
    def wall(self, mat, x0, x1, y0, y1, d, holes=None):
        holes = [o.hole for o in self.ops] if holes is None else holes
        for (a, c, ya, yb) in wall_pieces(x0, x1, y0, y1, holes):
            self.b.box(mat, a, c, ya, yb, -T, d)

    def stretches(self):
        """the face cut into stretches of one depth: [(x0, x1, depth)]"""
        cuts = sorted({0.0, self.L, *[v for a, c, _ in self.segs for v in (a, c)]})
        return [(a, c, self.depth_at((a + c) / 2)) for a, c in zip(cuts, cuts[1:]) if c - a > 1e-6]

    def band(self, mat, y0, y1, out, skip=()):
        """a horizontal band standing `out` from the face (from inside the wall), along every stretch at its depth,
        reaching round the building's outer corners (ends) and interrupted where skip says (x0, x1)"""
        for a, c, d in self.stretches():
            a2 = a - (self.ends[0] * (d + out) + 0.01 if a == 0.0 and self.ends[0] else 0.0)
            c2 = c + (self.ends[1] * (d + out) + 0.01 if c == self.L and self.ends[1] else 0.0)
            xs = [(a2, c2)]
            for s0, s1 in skip:
                xs = [p for q in xs for p in ((q[0], min(q[1], s0)), (max(q[0], s1), q[1])) if p[1] - p[0] > 1e-3]
            for p, q in xs:
                self.b.box(mat, p, q, y0, y1, -T, d + out)

    def build(self) -> B:
        b = self.b
        two = self.style in ("two", "upper")
        top = CORN0 if two else R_CORN0
        bottom = YB if self.style != "upper" else R_ROOF
        for a, c, d in self.stretches():
            if self.style != "upper":
                plinth_top = BASE if two else R_BASE
                self.wall("plinth", a, c, bottom, plinth_top, d)
                self.wall("red", a, c, plinth_top, top, d)
            else:
                self.wall("red", a, c, bottom, top, d)
        # the openings: the window or door sits 0.12 m in, the reveals are the cut wall
        for o in self.ops:
            b.quad("windows", o.x0, o.x1, o.y0, o.y1, o.d - 0.12, slot_uv(o.slot))
            self.surround(o)
        # bands and cornice
        doors = [(o.x0 - 0.05, o.x1 + 0.05) for o in self.ops if o.kind == "door"]
        crowns = [(xc - 1.45, xc + 1.45) for xc, _, _ in self.pavs]
        if two:
            if self.style == "two":
                self.band("plinth", BASE - 0.08, BASE, 0.04, skip=doors)
                self.band("mould", SC[0], SC[1], 0.07)
                self.band("mould", SC[1], SC[2], 0.15)
            self.band("mould", UB[0], UB[1], 0.05)
            self.band("mould", FRIEZE[0], FRIEZE[1], 0.06, skip=crowns)
            self.band("mould", CORN0, CORN0 + 0.2, 0.12)
            self.band("mould", CORN0 + 0.2, CORN0 + 0.6, 0.28)
            self.band("mould", CORN0 + 0.6, EAVE - 0.15, OVER)
            self.band("mould", EAVE - 0.15, EAVE, OVER - 0.08)
        else:
            self.band("plinth", R_BASE - 0.08, R_BASE, 0.04, skip=doors)
            self.band("mould", R_FRIEZE[0], R_FRIEZE[1], 0.06)
            self.band("mould", R_CORN0, R_CORN0 + 0.2, 0.1)
            self.band("mould", R_CORN0 + 0.2, R_TOP - 0.15, 0.34)
            self.band("mould", R_TOP - 0.15, R_TOP, 0.28)
        # pilasters: at the building's corners, the pavilions' edges, the refectory's bays
        lo = BASE if self.style == "two" else (SC[2] if self.style == "upper" else R_BASE)
        hi = FRIEZE[0] if two else R_FRIEZE[0]
        if self.strips[0]:
            self.pilaster(0.0, CORNER_W, self.depth_at(0.01), lo, hi)
        if self.strips[1]:
            self.pilaster(self.L - CORNER_W, self.L, self.depth_at(self.L - 0.01), lo, hi)
        for a, c, d, y0, y1 in self.pilasters:
            self.pilaster(a, c, d, max(y0, lo), y1)
        for xc, d, kind in self.pavs:
            self.pav_dress(xc, d, kind)
        for x, y, d in self.lanterns:
            lantern(b, x, y, d)
            self.lights.append((x, y + 0.21, d + 0.45))
        if self.flags:
            xc, d, _ = next(p for p in self.pavs if p[2] == "mid")
            for dx, (u0, u1) in ((-0.9, FLAG_UV["it"]), (0.9, FLAG_UV["eu"])):
                flag(b, xc + dx, SC[2] + 1.0, d + 0.7, u0, u1, -1 if dx < 0 else 1)
        return b

    def pilaster(self, a, c, d, y0, y1):
        """a pilaster strip, interrupted by the string course (which runs over it)"""
        spans = [(y0, y1)]
        if self.style == "two":
            spans = [(y0, min(y1, SC[0])), (max(y0, SC[2]), y1)]
        for p, q in spans:
            if q - p > 0.05:
                self.b.box("mould", a, c, p, q, -T, d + 0.05)

    def surround(self, o: Opening):
        b, d = self.b, o.d
        f = FRAME
        if o.kind == "win":
            b.box("mould", o.x0 - f, o.x0, o.y0, o.y1 + f, -T, d + 0.06)
            b.box("mould", o.x1, o.x1 + f, o.y0, o.y1 + f, -T, d + 0.06)
            b.box("mould", o.x0 - f, o.x1 + f, o.y1, o.y1 + f, -T, d + 0.06)
            if self.style == "one":                         # the refectory's eared surrounds (photo 2)
                for x in (o.x0 - f - 0.1, o.x1 + f):
                    b.box("mould", x, x + 0.1, o.y1 - 0.25, o.y1 + f, -T, d + 0.06)
            b.box("mould", o.x0 - f, o.x1 + f, o.y1 + f, o.y1 + f + 0.2, -T, d + 0.05)     # the frieze over it
            b.box("mould", o.x0 - f - 0.1, o.x1 + f + 0.1, o.y1 + f + 0.2, o.y1 + f + 0.3, -T, d + 0.16)
            b.box("mould", o.x0 - f - 0.14, o.x1 + f + 0.14, o.y1 + f + 0.3, o.y1 + f + 0.36, -T, d + 0.2)
            b.box("stone", o.x0 - f - 0.06, o.x1 + f + 0.06, o.y0 - 0.1, o.y0, -0.12 + d, d + 0.1)   # the sill
        elif o.kind == "door":
            b.box("mould", o.x0 - f, o.x0, 0.0, o.y1 + f, -T, d + 0.07)
            b.box("mould", o.x1, o.x1 + f, 0.0, o.y1 + f, -T, d + 0.07)
            b.box("mould", o.x0 - f, o.x1 + f, o.y1, o.y1 + f, -T, d + 0.07)
            b.box("stone", o.x0 - 0.15, o.x1 + 0.15, -0.6, 0.1, -0.12 + d, d + 0.38)    # the step
            pl = getattr(o, "plaque", None)
            if pl:
                pw = {"wide": 1.9, "wide2": 1.6, "refettorio": 1.15, "small": 0.9}[pl]
                ph = {"wide": 0.5, "wide2": 0.42, "refettorio": 0.55, "small": 0.4}[pl]
                y0, xm = o.y1 + f + 0.06, (o.x0 + o.x1) / 2
                b.box("stone", xm - pw / 2 - 0.03, xm + pw / 2 + 0.03, y0 - 0.03, y0 + ph + 0.03, -T, d + 0.03)
                b.quad("windows", xm - pw / 2, xm + pw / 2, y0, y0 + ph, d + 0.031, slot_uv(PLAQUE[pl]))
        else:                                               # the arched French window
            b.box("mould", o.x0 - f, o.x0, o.y0, o.y1 + f, -T, d + 0.07)
            b.box("mould", o.x1, o.x1 + f, o.y0, o.y1 + f, -T, d + 0.07)
            b.box("mould", o.x0 - f, o.x1 + f, o.y1, o.y1 + f, -T, d + 0.07)

    def pav_dress(self, xc, d, kind):
        """the balcony over the pavilion's door and the crown over its window"""
        b = self.b
        half = 1.5 if kind == "end" else 1.25
        y = SC[2]
        b.box("mould", xc - half, xc + half, y, y + 0.16, -T, d + 0.75)                  # the slab
        for x in (xc - half + 0.3, xc, xc + half - 0.3):                                  # stone brackets
            b.box("mould", x - 0.11, x + 0.11, y - 0.5, y, d, d + 0.62)
            b.box("mould", x - 0.09, x + 0.09, y - 0.8, y - 0.5, d, d + 0.32)
        yb, yt = y + 0.16, y + 1.02
        b.box("mould", xc - half + 0.04, xc + half - 0.04, yb, yb + 0.12, d, d + 0.7)    # the balustrade's plinth
        bal_y0, bal_y1 = yb + 0.12, yt - 0.1
        L = 2 * half - 0.2
        uv_w = L / 0.6
        m = trimesh.Trimesh(np.array([(xc - L / 2, bal_y0, d + 0.62), (xc + L / 2, bal_y0, d + 0.62),
                                      (xc + L / 2, bal_y1, d + 0.62), (xc - L / 2, bal_y1, d + 0.62)]),
                            np.array([[0, 1, 2], [0, 2, 3]]), process=False)
        m.metadata["uv"] = np.array([(0, 0), (uv_w, 0), (uv_w, 1), (0, 1)], float)
        b.add("balust", m)
        for sx in (-1, 1):
            x = xc + sx * (half - 0.1)
            m = trimesh.Trimesh(np.array([(x, bal_y0, d), (x, bal_y0, d + 0.62), (x, bal_y1, d + 0.62),
                                          (x, bal_y1, d)]), np.array([[0, 1, 2], [0, 2, 3]]), process=False)
            m.metadata["uv"] = np.array([(0, 0), (1.03, 0), (1.03, 1), (0, 1)], float)
            b.add("balust", m)
            b.box("mould", x - 0.09, x + 0.09, yb, yt, d + 0.53, d + 0.71)               # the corner posts
            b.box("mould", x - 0.08, x + 0.08, yt - 0.1, yt, d, d + 0.7)                 # the side rails
        b.box("mould", xc - half, xc + half, yt - 0.1, yt, d + 0.52, d + 0.75)           # the handrail
        # the crown: a cornice over the window and a segmental pediment on it, a cartouche in the middle
        ww = 1.7 if kind == "end" else 1.5
        y0 = F1[1] + 0.3 + FRAME
        cw = ww / 2 + FRAME + 0.25
        b.box("mould", xc - cw, xc + cw, y0, y0 + 0.14, -T, d + 0.18)
        b.box("mould", xc - cw - 0.06, xc + cw + 0.06, y0 + 0.14, y0 + 0.2, -T, d + 0.22)
        rise = 0.5 if kind == "end" else 0.42
        r = (cw * cw + rise * rise) / (2 * rise)
        a = math.asin(cw / r)
        outer = [(xc + r * math.sin(t), y0 + 0.2 + rise - r + r * math.cos(t)) for t in np.linspace(-a, a, 13)]
        inner = [(xc + (r - 0.16) * math.sin(t), y0 + 0.2 + rise - r + (r - 0.16) * math.cos(t))
                 for t in np.linspace(a, -a, 13)]
        ring = Polygon(outer + inner)
        if ring.is_valid and ring.area > 0.01:
            m = trimesh.creation.extrude_polygon(ring, 0.2)
            m.apply_translation((0, 0, d - 0.02))
            b.add("mould", m)
        b.box("mould", xc - 0.26, xc + 0.26, y0 + 0.2, y0 + 0.2 + rise * 0.75, -T, d + 0.1)


def lantern(b: B, x, y, d):
    """a black wall lantern on a curled bracket (photos 2 and 3), its glass lit at night"""
    b.box("dark", x - 0.05, x + 0.05, y - 0.25, y + 0.05, d, d + 0.04)               # the plate
    b.box("dark", x - 0.02, x + 0.02, y - 0.02, y + 0.02, d, d + 0.52)               # the arm
    b.box("dark", x - 0.015, x + 0.015, y - 0.24, y, d + 0.02, d + 0.06)
    for k in range(6):                                                                # the curl under it
        t = k / 5
        b.box("dark", x - 0.012, x + 0.012, y - 0.22 + 0.2 * t, y - 0.2 + 0.2 * t,
              d + 0.05 + 0.4 * t, d + 0.08 + 0.4 * t)
    z = d + 0.45
    b.box("dark", x - 0.07, x + 0.07, y + 0.02, y + 0.06, z - 0.07, z + 0.07)
    b.box("lamp_light", x - 0.1, x + 0.1, y + 0.06, y + 0.36, z - 0.1, z + 0.1)
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box("dark", x + sx * 0.1 - 0.012, x + sx * 0.1 + 0.012, y + 0.06, y + 0.36, z + sz * 0.1 - 0.012,
                  z + sz * 0.1 + 0.012)
    b.box("dark", x - 0.14, x + 0.14, y + 0.36, y + 0.42, z - 0.14, z + 0.14)
    b.box("dark", x - 0.06, x + 0.06, y + 0.42, y + 0.5, z - 0.06, z + 0.06)


def flag(b: B, x, y, z, u0, u1, side):
    """a flag on a pole from the balcony's handrail, slanting up and out, the cloth turned by the breeze"""
    a = math.radians(40)
    p0 = np.array((x, y, z))
    p1 = p0 + 1.8 * np.array((side * 0.25, math.sin(a), math.cos(a)))
    b.add("dark", trimesh.creation.cylinder(radius=0.02, segment=[p0, p1], sections=6))
    q0, q1 = p0 + 0.5 * (p1 - p0), p1
    th = math.radians(55)
    down = math.cos(th) * np.array((0.0, -math.cos(a), math.sin(a))) + math.sin(th) * np.array((side * 1.0, 0.0, 0.0))
    drop = 0.62 * down / np.linalg.norm(down)
    v = np.array([q0, q1, q1 + drop, q0 + drop])
    m = trimesh.Trimesh(v, np.array([[0, 1, 2], [0, 2, 3]]), process=False)
    m.metadata["uv"] = np.array([(u0 / 640, 1.0), (u1 / 640, 1.0), (u1 / 640, 0.0), (u0 / 640, 0.0)])
    b.add("flags", m)


# ------------------------------------------------------------------------------------------------- the faces
def even(a, c, pitch=BAY, odd=False):
    """bay centres from a to c, about pitch apart (an odd number of them if odd, so one is in the middle)"""
    n = max(1, int(round((c - a) / pitch)))
    if odd and n % 2 == 0:
        n += 1 if (c - a) / (n + 1) > 2.6 else -1
        n = max(n, 1)
    w = (c - a) / n
    return [a + (k + 0.5) * w for k in range(n)]


def face_front(f: Face):
    """the front on the street: pavilions at the ends and in the middle, six bays and two a side between them,
    the middle section marked by two pilasters (photo 1)"""
    L = f.L
    xc = L / 2
    f.pavilion(PAV_W / 2, PAV_W, "end")
    f.pavilion(L - PAV_W / 2, PAV_W, "end")
    f.pavilion(xc, MID_W, "mid")
    xs = []
    a = PAV_W
    xs += [a + (k + 0.5) * BAY for k in range(6)]
    p0 = a + 6 * BAY
    f.pilasters.append((p0, p0 + PIL_W, 0.0, BASE, FRIEZE[0]))
    xs += [p0 + PIL_W + (k + 0.5) * BAY for k in range(2)]
    b0 = xc + MID_W / 2
    xs += [b0 + (k + 0.5) * BAY for k in range(2)]
    p1 = b0 + 2 * BAY
    f.pilasters.append((p1, p1 + PIL_W, 0.0, BASE, FRIEZE[0]))
    xs += [p1 + PIL_W + (k + 0.5) * BAY for k in range(6)]
    f.bays(xs)
    # lanterns: beside the end pavilions' doors, both on their south-west side (photos 2 and 3), on the middle
    # section's pilasters (photo 1)
    f.lanterns += [(PAV_W / 2 - 1.55, 4.35, PAV_D), (L - PAV_W / 2 - 1.55, 4.35, PAV_D),
                   (p0 + PIL_W / 2, 4.35, 0.05), (p1 + PIL_W / 2, 4.35, 0.05)]
    f.flags = True


def face_pavilion_back(f: Face):
    """a pavilion's back, composed like the front's pavilions: the middle one with its balcony and crown, two
    bays a side"""
    xc = f.L / 2
    f.pavilion(xc, MID_W, "end")
    a, c = (CORNER_W if f.strips[0] else 0.0), f.L - (CORNER_W if f.strips[1] else 0.0)
    f.bays(even(a, xc - MID_W / 2) + even(xc + MID_W / 2, c))
    f.lanterns.append((xc + MID_W / 2 + 0.45, 4.35, 0.05))


def face_auto(f: Face, door_middle=False):
    a, c = (CORNER_W if f.strips[0] else 0.0), f.L - (CORNER_W if f.strips[1] else 0.0)
    if c - a < 1.9:
        return
    xs = even(a, c, odd=door_middle)
    w = (c - a) / len(xs)
    doors = (min(xs, key=lambda x: abs(x - f.L / 2)),) if door_middle else ()
    if w < 2.3:                                     # a narrow face: narrower windows, no door
        for x in xs:
            for floor in ((0, 1) if f.style == "two" else (1,) if f.style == "upper" else (0,)):
                f.window(x, floor, w=max(0.8, w - 0.9))
        return
    f.bays(xs, doors)


def face_refectory_street(f: Face):
    """the refectory on the street, on the main body's line: a window, the REFETTORIO door, a window (photo 2),
    pilaster strips between the bays"""
    w = f.L / 3
    xs = [(k + 0.5) * w for k in range(3)]
    f.bays(xs, doors=(xs[1],))
    for k in (1, 2):
        f.pilasters.append((k * w - 0.25, k * w + 0.25, 0.0, R_BASE, R_FRIEZE[0]))
    f.lanterns.append((w - 0.0, 3.9, 0.05))


def face_refectory_bays(f: Face):
    a, c = (CORNER_W if f.strips[0] else 0.0), f.L - (CORNER_W if f.strips[1] else 0.0)
    if c - a < 1.9:
        return
    xs = even(a, c, pitch=3.6)
    f.bays(xs)
    w = (c - a) / len(xs)
    for k in range(1, len(xs)):
        x = a + k * w
        f.pilasters.append((x - 0.25, x + 0.25, 0.0, R_BASE, R_FRIEZE[0]))


# ------------------------------------------------------------------------------------------------- the blocks
class Block:
    def __init__(self, name, ring, style="two", shared=(), upper=(), layouts=None):
        self.name, self.ring = name, [tuple(map(float, p)) for p in ring]
        self.style, self.shared, self.upper = style, set(shared), set(upper)
        self.layouts = layouts or {}

    def kind(self, i: int) -> str:
        return "shared" if i in self.shared else "upper" if i in self.upper else "faces"


# the outline (the world's EDIFC_89403, model frame), block by block; a ring's edge i runs from point i to i + 1
MAIN = Block("the main body", [(-XE, 0.0), (XE, 0.0), (31.78, -11.37), (28.26, -11.33), (17.27, -11.48),
                               (-17.28, -11.33), (-27.93, -11.26), (-XE, -11.21)],
             shared=(3, 5), upper=(7,), layouts={0: face_front, 4: lambda f: face_auto(f, door_middle=True)})
WING_SW = Block("the south-west wing", [(-27.93, -11.26), (-17.28, -11.33), (-17.36, -30.41), (-27.93, -30.29)],
                shared=(0, 2))
WING_NE = Block("the north-east wing", [(17.27, -11.48), (28.26, -11.33), (28.19, -30.41), (17.09, -30.4)],
                shared=(0, 2))
PAV_SW = Block("the south-west pavilion", [(-31.81, -30.25), (-27.93, -30.29), (-17.36, -30.41), (-13.47, -30.46),
                                           (-13.57, -41.97), (-31.93, -41.9)],
               shared=(1,), layouts={4: face_pavilion_back})
PAV_NE = Block("the north-east pavilion", [(13.49, -30.41), (17.09, -30.4), (28.19, -30.41), (31.8, -30.4),
                                           (31.76, -41.63), (13.39, -41.56)],
               shared=(1,), layouts={4: face_pavilion_back})
REFECTORY = Block("the refectory", [(-53.95, -10.91), (-50.45, 1.81), (-43.1, 0.72), (-43.1, 0.0), (-XE, 0.0),
                                    (-XE, -11.21)],
                  style="one", shared=(4,), layouts={3: face_refectory_street})
BLOCKS = (MAIN, WING_SW, WING_NE, PAV_SW, PAV_NE, REFECTORY)
# the world's outline of the whole school (published world, model frame): what the model replaces. The corners
# are the old building's own wall vertices (world release 20261204, buildings/3_0.glb), not its collision outline:
# that one is rounded to 10 cm, and where a wall stood 6 cm outside it (the refectory's step) the carve left a
# 0.7 m sliver that the publish step closed into a 14 m salmon needle beside the new walls
WORLD_OUTLINE = [(-43.11, -0.02), (31.85, 0.03), (31.8, -11.37), (28.29, -11.35), (28.2, -30.38), (31.82, -30.4),
                 (31.78, -41.64), (13.45, -41.56), (13.5, -30.4), (17.14, -30.41), (17.22, -11.45), (-17.27, -11.3),
                 (-17.35, -30.4), (-13.46, -30.42), (-13.51, -41.96), (-31.9, -41.88), (-31.85, -30.21),
                 (-27.92, -30.23), (-28.01, -11.26), (-53.93, -10.87), (-50.43, 1.78), (-43.1, 0.78)]


def _turn(ring, i, ccw):
    """the inside angle at vertex i (radians) and whether it is an outer corner"""
    n = len(ring)
    a, o, c = np.array(ring[i - 1]), np.array(ring[i]), np.array(ring[(i + 1) % n])
    u, v = a - o, c - o
    ang = math.acos(max(-1.0, min(1.0, float(u @ v / np.linalg.norm(u) / np.linalg.norm(v)))))
    d1, d2 = o - a, c - o
    cross = float(d1[0] * d2[1] - d1[1] * d2[0])
    convex = (cross > 0) == ccw
    return (ang if convex else 2 * math.pi - ang), convex


def faces(b: B) -> list[list[float]]:
    """every block's faces, built straight and turned into place; returns the lanterns' lights (model frame)"""
    seed = 100
    lights = []
    for blk in BLOCKS:
        ring = blk.ring
        n = len(ring)
        ccw = Polygon(ring).exterior.is_ccw      # in x, z: the outward normal (-t_z, t_x) needs the ring clockwise
        kinds = [blk.kind(i) for i in range(n)]
        for i in range(n):
            if kinds[i] == "shared":
                continue
            j = (i + 1) % n
            p, q = (ring[j], ring[i]) if ccw else (ring[i], ring[j])
            vp, vq = (j, i) if ccw else (i, j)
            p, q = np.array(p), np.array(q)
            length = float(np.linalg.norm(q - p))
            t = (q - p) / length
            nrm = np.array((-t[1], t[0]))
            ends, strips = [], []
            for v in (vp, vq):
                nb = (i - 1) % n if v == i else j          # the block's other face at that corner
                ang, convex = _turn(ring, v, ccw)
                corner = convex and kinds[nb] != "shared"
                ends.append(1 / math.tan(ang / 2) if corner else 0.0)
                strips.append(corner)
            style = "upper" if kinds[i] == "upper" else blk.style
            f = Face(length, style, tuple(ends), tuple(strips), seed + i)
            if i in blk.layouts:
                blk.layouts[i](f)
            elif blk.style == "one":
                face_refectory_bays(f)
            else:
                face_auto(f)
            M = np.array([[t[0], 0, nrm[0], p[0]], [0, 1, 0, 0], [t[1], 0, nrm[1], p[1]], [0, 0, 0, 1]], float)
            b.place(f.build(), M)
            lights += [[round(float(v), 2) for v in (M @ np.array((*p, 1.0)))[:3]] for p in f.lights]
        seed += 50
    return lights


# ------------------------------------------------------------------------------------------------- roofs
def roof(b: B, x0, x1, z0, z1, along: str, hips=(True, True), eave=EAVE):
    """A roof over the rectangle x0..x1, z0..z1 (the overhang included): the ridge along x or z in the middle,
    hipped at the ends (hips) or gabled where it runs into a higher roof; a closed solid, the tiles' courses
    along the eaves on every slope."""
    if along == "x":
        L, W = x1 - x0, z1 - z0
    else:
        L, W = z1 - z0, x1 - x0
    h = W / 2 * SLOPE
    a = W / 2 if hips[0] else 0.0
    c = W / 2 if hips[1] else 0.0
    # canonical: ridge along u from 0 to L, w across from -W/2 to W/2
    pts = np.array([(0, 0, -W / 2), (L, 0, -W / 2), (L, 0, W / 2), (0, 0, W / 2), (a, h, 0), (L - c, h, 0)], float)
    tri = [(3, 2, 5), (3, 5, 4), (1, 0, 4), (1, 4, 5), (0, 3, 4), (2, 1, 5), (0, 1, 2), (0, 2, 3)]
    if along == "x":
        v = np.c_[x0 + pts[:, 0], eave + pts[:, 1], (z0 + z1) / 2 + pts[:, 2]]
    else:
        v = np.c_[(x0 + x1) / 2 + pts[:, 2], eave + pts[:, 1], z0 + pts[:, 0]]
    m = trimesh.Trimesh(v, np.array(tri), process=False)
    m.fix_normals()
    m.unmerge_vertices()
    vv, ff = np.asarray(m.vertices), np.asarray(m.faces)
    uv = np.zeros((len(vv), 2))
    for k, nrm in enumerate(m.face_normals):
        horiz = np.cross((0.0, 1.0, 0.0), nrm)
        if np.linalg.norm(horiz) < 1e-6:
            horiz = np.array((1.0, 0.0, 0.0))
        horiz /= np.linalg.norm(horiz)
        up = np.cross(nrm, horiz)
        for i in ff[k]:
            uv[i] = (vv[i] @ horiz, vv[i] @ up)
    m.metadata["uv"] = uv / TILE["tiles"]
    b.add("tiles", m)


def roofs(b: B):
    """the hipped roofs (orthophoto 2022): the main body's, the pavilions', and the wings' running from one into
    the other (gabled ends hidden in them); the refectory's flat roof inside its parapet"""
    o = OVER
    zb = -11.37
    roof(b, -XE - o, XE + o, zb - o, o, "x")
    mid_main = zb / 2                                      # the main body's ridge line
    for blk in (PAV_SW, PAV_NE):
        xs = [p[0] for p in blk.ring]
        zs = [p[1] for p in blk.ring]
        zf = sum(sorted(zs)[-4:]) / 4                      # the front (towards the main body)
        zk = sum(sorted(zs)[:2]) / 2                       # the back
        roof(b, min(xs) - o, max(xs) + o, zk - o, zf + o, "x")
        mid = (zk + zf) / 2
        wing = WING_SW if blk is PAV_SW else WING_NE
        wx0 = (wing.ring[0][0] + wing.ring[3][0]) / 2
        wx1 = (wing.ring[1][0] + wing.ring[2][0]) / 2
        roof(b, min(wx0, wx1) - o, max(wx0, wx1) + o, mid, mid_main, "z", hips=(False, False))
    # the refectory: flat, a pale membrane, inside the parapet of its cornice
    flat = Polygon(REFECTORY.ring).buffer(-T, join_style=2)
    m = trimesh.creation.extrude_polygon(Polygon([(x, -z) for x, z in flat.exterior.coords]), 0.15)
    m.apply_transform(np.array([[1, 0, 0, 0], [0, 0, 1, R_ROOF - 0.15], [0, -1, 0, 0], [0, 0, 0, 1]], float))
    b.add("flat", m)


# ------------------------------------------------------------------------------------------------- the courtyard
# The courtyard behind the main body, between the wings and the pavilions, and the wall that closes it on the back
# street (DBGT EL_DIV_131945, a "recinzione" from one pavilion's back corner to the other's) with its gate. No photo
# shows them: the wall's height comes from the LiDAR, the gate from the LiDAR's gap in the wall and the shadow of its
# bars on the street in the orthophoto, the courtyard's ground, trees, beds, shed and tanks from the 2022
# orthophoto; the wall and the gate's pillars are dressed like the school.

# The game's ground there (its terrain: the LiDAR's DTM), centimetres over the street at the front (Y0), every 2 m
# from x = -18 to 18 (columns) and from z = -11 to -43 (rows). Between its points the table is within 6 cm under and
# 10 cm over the terrain: the paving lies LIFT over the table, so that the terrain never shows through it.
GROUND = (
    (17, 18, 17, 12, 6, -1, -4, -8, -7, -7, -11, -10, -11, -11, -9, -3, 17, 25, 19),
    (13, 13, 11, 5, -3, -6, -10, -12, -10, -10, -14, -13, -12, -11, -10, -5, 14, 15, 11),
    (3, -1, 2, -3, -11, -9, -8, -11, -14, -11, -11, -13, -12, -9, -8, -3, -1, -4, 1),
    (1, -10, -3, -4, -5, -7, -6, -8, -9, -9, -6, -8, -8, -8, -6, -5, -8, -4, 0),
    (-2, -10, -9, -2, -1, -5, -6, -9, -8, -6, -6, -7, -8, -9, -9, -10, -11, -7, -6),
    (-11, -14, -11, -4, -1, -4, -6, -8, -8, -8, -8, -8, -11, -11, -8, -9, -9, -10, -13),
    (-11, -13, -10, -8, -3, -6, -10, -10, -9, -11, -10, -8, -10, -11, -10, -9, -6, -11, -14),
    (-13, -14, -11, -11, -6, -4, -10, -11, -11, -11, -10, -10, -11, -11, -9, -7, -6, -10, -15),
    (-9, -15, -10, -12, -8, -8, -12, -12, -12, -11, -11, -10, -11, -9, -10, -8, -8, -11, -14),
    (-12, -15, -14, -15, -11, -12, -11, -12, -13, -14, -13, -13, -13, -10, -11, -9, -10, -13, -16),
    (-21, -18, -16, -18, -21, -20, -22, -17, -18, -21, -18, -19, -17, -19, -15, -13, -12, -14, -21),
    (-31, -29, -25, -26, -32, -34, -31, -30, -29, -30, -27, -29, -27, -25, -21, -15, -14, -21, -28),
    (-41, -39, -36, -37, -41, -36, -34, -32, -32, -31, -30, -30, -28, -28, -19, -16, -19, -29, -36),
    (-53, -50, -46, -48, -52, -45, -38, -35, -34, -31, -30, -29, -26, -27, -25, -14, -25, -36, -43),
    (-64, -61, -60, -59, -60, -54, -40, -38, -40, -39, -36, -30, -26, -31, -21, -12, -26, -43, -51),
    (-74, -67, -61, -64, -66, -62, -52, -46, -50, -49, -45, -36, -32, -27, -18, -9, -29, -47, -59),
    (-84, -68, -68, -73, -70, -71, -60, -58, -59, -57, -55, -51, -47, -46, -39, -43, -48, -58, -66),
)
GROUND_X0, GROUND_Z0, GROUND_STEP = -18.0, -11.0, 2.0
LIFT = 0.1


def ground(x, z) -> float:
    """the game's ground at (x, z) in the courtyard, metres over Y0 (the table, bilinear)"""
    nx, nz = len(GROUND[0]), len(GROUND)
    fx = min(max((x - GROUND_X0) / GROUND_STEP, 0.0), nx - 1.0)
    fz = min(max((GROUND_Z0 - z) / GROUND_STEP, 0.0), nz - 1.0)
    i, j = min(int(fx), nx - 2), min(int(fz), nz - 2)
    ax, az = fx - i, fz - j
    g = GROUND
    v = (g[j][i] * (1 - ax) * (1 - az) + g[j][i + 1] * ax * (1 - az) + g[j + 1][i] * (1 - ax) * az
         + g[j + 1][i + 1] * ax * az)
    return v / 100.0


def paving(x, z) -> float:
    """the top of the courtyard's paving at (x, z)"""
    return ground(x, z) + LIFT


# the courtyard: the main body's back, the wings' and the pavilions' inner faces, the wall on the back street
WALL_NE = (13.39, -41.56)           # the pavilions' back corners: the wall's street face runs between them, on the
WALL_SW = (-13.57, -41.97)          # DBGT's fence line (EL_DIV_131945, (13.45, -41.56) to (-13.51, -41.96))
COURT = [(-17.28, -11.33), (17.27, -11.48), (17.09, -30.4), (13.49, -30.41), WALL_NE, WALL_SW, (-13.47, -30.46),
         (-17.36, -30.41)]
# between the pavilions (orthophoto): beaten earth with tufts of dry grass, the lane from the gate paved like the rest
YARD = (-6.2, -43.0, 13.6, -31.0)

WALL_T = 0.4                        # the wall's thickness, inwards from the fence line
WALL_TOP = 2.2                      # its top over Y0 (LiDAR 2.1 to 2.3; the street at its foot -0.7 to -0.25)
WALL_BOT = -1.3                     # down into the ground
WALL_PL = 0.3                       # its plinth band's top
GATE_X = -10.3                      # the gate's middle: the LiDAR finds the wall open there, and the orthophoto the
GATE_W = 3.0                        # shadow of its bars on the street; 3 m between the pillars
PIER = 0.6                          # the gate's pillars, square
PIER_TOP = 2.75                     # (LiDAR 2.76 on the south-west one)
LEAF_H = 2.4                        # the gate's two leaves, open against the courtyard
LEAF_W = GATE_W / 2 - 0.06

# in the courtyard (orthophoto 2022; trunks set back from the crowns, which the photo shows leaning away from its
# centre like the roofs, 0.27 m per metre of height)
TREES = ((11.7, -27.0, 6.6, 2.3, "leaves"), (13.4, -23.0, 6.0, 2.5, "leaves2"),   # two in the north-east half
         (-9.4, -14.2, 6.4, 1.8, "leaves"))                                       # one by the main body (LiDAR 2008)
BED = (-13.6, -10.8, -28.2, -18.2)  # a bed of shrubs along the south-west wing, a walk between them and the wing
SHRUBS = ((-12.2, -27.0, 2.3, 1.2), (-12.0, -24.4, 2.6, 1.35), (-12.3, -21.8, 2.1, 1.1), (-12.1, -19.4, 2.4, 1.2))
BENCH = (-7.6, -16.0, 3.6)          # a long bench in the main body's shade
SHED = (-4.4, -1.4, -41.3, -38.0)   # a small shed against the wall, a tiled roof sloping to the courtyard
TANKS = ((0.8, -39.9), (3.4, -39.9), (6.0, -39.9))   # three white water tanks beside it, 1.6 m across


def tex_concrete(n=512, seed=41) -> Image.Image:
    """The courtyard's concrete, 4 m square: slabs of 2 m with sawn joints, grey, worn and stained."""
    f = _fbm(n, seed) * 0.045 + _noise(n, 50, seed + 1) * 0.05
    stain = np.clip(_noise(n, 22, seed + 2) - 1.0, 0, 2) * 0.09
    img = np.array((152, 149, 142), float)[None, None, :] * (1 + f - stain)[..., None]
    yy, xx = np.mgrid[0:n, 0:n]
    joint = ((xx % (n // 2)) < 2) | ((yy % (n // 2)) < 2)
    img[joint] *= 0.68
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def tex_earth(n=512, seed=43) -> Image.Image:
    """Beaten earth, 4 m square: pale brown, darker where it is trodden, tufts of dry grass and small stones."""
    f = _fbm(n, seed) * 0.08 + _noise(n, 35, seed + 1) * 0.06
    img = np.array((168, 145, 112), float)[None, None, :] * (1 + f)[..., None]
    grass = np.clip((_noise(n, 6, seed + 2) + 0.6 * _noise(n, 30, seed + 3) - 1.3) * 1.5, 0, 1)[..., None]
    img = img * (1 - 0.75 * grass) + np.array((122, 120, 78)) * 0.75 * grass
    rng = np.random.default_rng(seed + 4)
    for x, y in rng.integers(0, n, (900, 2)):
        img[y:y + 2, x:x + 2] = img[y:y + 2, x:x + 2] * 0.5 + np.array((214, 206, 190)) * 0.5
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def wall_frame():
    """the wall's frame: u along its street face from the north-east pavilion to the south-west one, z out to the
    street (as the faces' frames); returns its length, the matrix into the model frame and the gate's middle u"""
    p, q = np.array(WALL_NE), np.array(WALL_SW)
    length = float(np.linalg.norm(q - p))
    t = (q - p) / length
    nrm = np.array((-t[1], t[0]))
    M = np.array([[t[0], 0, nrm[0], p[0]], [0, 1, 0, 0], [t[1], 0, nrm[1], p[1]], [0, 0, 0, 1]], float)
    return length, M, float((GATE_X - p[0]) / t[0])


def wall_point(M, u, z):
    v = M @ np.array((u, 0.0, z, 1.0))
    return float(v[0]), float(v[2])


def gate_leaf(w: B, u, y0):
    """one leaf of the gate, opened square into the courtyard (its plane across the wall, at u): a frame of
    square tubes, a sheet below and bars above"""
    z0, z1 = -WALL_T - 0.03 - LEAF_W, -WALL_T - 0.03
    y1 = y0 + LEAF_H
    w.box("dark", u - 0.025, u + 0.025, y0, y1, z0, z0 + 0.06)
    w.box("dark", u - 0.025, u + 0.025, y0, y1, z1 - 0.06, z1)
    for y in (y0, y0 + 0.95, y1 - 0.06):
        w.box("dark", u - 0.025, u + 0.025, y, y + 0.06, z0, z1)
    w.box("dark", u - 0.01, u + 0.01, y0 + 0.06, y0 + 0.95, z0 + 0.06, z1 - 0.06)
    nb = int((LEAF_W - 0.12) / 0.12)
    for k in range(1, nb + 1):
        zz = z0 + 0.06 + (LEAF_W - 0.12) * k / (nb + 1)
        w.box("dark", u - 0.011, u + 0.011, y0 + 1.01, y1 - 0.06, zz - 0.011, zz + 0.011)


def court_wall(b: B) -> list[list[float]]:
    """the wall on the back street, red like the school, a darker plinth, pilaster strips, a moulded coping; the gate
    between two pillars with caps and lanterns, its leaves open. Returns the lanterns' lights (model frame)."""
    length, M, gu = wall_frame()
    w = B()
    a0, a1 = gu - GATE_W / 2, gu + GATE_W / 2
    zt = -WALL_T
    for u0, u1 in ((0.0, a0 - PIER), (a1 + PIER, length)):
        w.box("red", u0, u1, WALL_BOT, WALL_TOP, zt, 0.0)
        w.box("plinth", u0, u1, WALL_BOT, WALL_PL, zt - 0.03, 0.03)
        w.box("mould", u0, u1, WALL_TOP - 0.16, WALL_TOP - 0.1, zt - 0.025, 0.025)
        w.box("mould", u0, u1, WALL_TOP, WALL_TOP + 0.1, zt - 0.06, 0.06)
        k = max(1, round((u1 - u0) / 4.5))
        for i in range(k + 1):
            c = min(max(u0 + (u1 - u0) * i / k, u0 + 0.25), u1 - 0.25)
            w.box("red", c - 0.25, c + 0.25, WALL_PL, WALL_TOP - 0.16, zt - 0.05, 0.05)
    lights = []
    for c in (a0 - PIER / 2, a1 + PIER / 2):
        h = PIER / 2
        w.box("red", c - h, c + h, WALL_BOT, PIER_TOP, zt - 0.1, 0.1)
        w.box("plinth", c - h - 0.03, c + h + 0.03, WALL_BOT, WALL_PL, zt - 0.13, 0.13)
        w.box("mould", c - h - 0.06, c + h + 0.06, PIER_TOP, PIER_TOP + 0.1, zt - 0.16, 0.16)
        w.box("mould", c - h + 0.05, c + h - 0.05, PIER_TOP + 0.1, PIER_TOP + 0.2, zt - 0.05, 0.05)
        lantern(w, c, 2.2, 0.1)
        lights.append([round(float(v), 2) for v in (M @ np.array((c, 2.4, 0.55, 1.0)))[:3]])
    # the threshold, a stone sill level with the paving inside
    gx, gz = wall_point(M, gu, zt / 2)
    w.box("stone", a0, a1, WALL_BOT, paving(gx, gz) + 0.02, zt, 0.02)
    y0 = paving(*wall_point(M, gu, zt - 0.8)) + 0.03
    gate_leaf(w, a0 + 0.05, y0)
    gate_leaf(w, a1 - 0.05, y0)
    b.place(w, M)
    return lights


def surface(b: B, mat, area):
    """a skin on the game's ground over an area (a shapely polygon), cut by the table's 2 m cells"""
    parts = [area] if area.geom_type == "Polygon" else list(area.geoms)
    for part in parts:
        minx, minz, maxx, maxz = part.bounds
        for x0 in np.arange(GROUND_X0, maxx, GROUND_STEP):
            for z0 in np.arange(GROUND_Z0, minz - GROUND_STEP, -GROUND_STEP):
                cell = part.intersection(shapely_box(x0, z0 - GROUND_STEP, x0 + GROUND_STEP, z0))
                pieces = [cell] if cell.geom_type == "Polygon" else getattr(cell, "geoms", [])
                for pc in pieces:
                    if pc.geom_type != "Polygon" or pc.area < 1e-4:
                        continue
                    v, f = trimesh.creation.triangulate_polygon(pc, engine="earcut")
                    verts = np.array([(x, paving(x, z), z) for x, z in v])
                    a, c, d = verts[f[:, 0]], verts[f[:, 1]], verts[f[:, 2]]
                    up = (c[:, 2] - a[:, 2]) * (d[:, 0] - a[:, 0]) - (c[:, 0] - a[:, 0]) * (d[:, 2] - a[:, 2])
                    f = np.where((up < 0)[:, None], f[:, ::-1], f)
                    b.add(mat, trimesh.Trimesh(verts, f, process=False))


def tree(b: B, x, z, h, r, leaves, seed):
    """a tree in the game's manner: a trunk and a crown of a few faceted lumps"""
    g = paving(x, z)
    b.add("bark", trimesh.creation.cylinder(radius=0.09 + 0.012 * h, segment=[(x, g - 0.2, z), (x, g + h - r, z)],
                                            sections=7))
    rng = np.random.default_rng(seed)
    lumps = [(0.0, h - r * 0.9, 0.0, r)]
    for k in range(3):
        a = 2 * math.pi * (k + rng.uniform(0, 0.6)) / 3
        lumps.append((math.cos(a) * r * 0.45, h - r * rng.uniform(1.0, 1.25), math.sin(a) * r * 0.45,
                      r * rng.uniform(0.6, 0.75)))
    for dx, cy, dz, rr in lumps:
        m = trimesh.creation.icosphere(subdivisions=1, radius=rr)
        m.vertices = m.vertices * np.array((1.0, 0.82, 1.0)) + rng.normal(0, rr * 0.07, m.vertices.shape)
        m.apply_translation((x + dx, g + cy, z + dz))
        m.unmerge_vertices()
        b.add(leaves, m)


def shrub(b: B, x, z, h, r, seed):
    """a shrub: a few faceted lumps from the bed up to h, no trunk to see"""
    g = paving(x, z)
    rng = np.random.default_rng(seed)
    lumps = [(0.0, h - r * 0.8, 0.0, r * 0.85)]
    for k in range(4):
        a = 2 * math.pi * (k + rng.uniform(0, 0.5)) / 4
        lumps.append((math.cos(a) * r * 0.5, r * rng.uniform(0.55, 0.75), math.sin(a) * r * 0.5,
                      r * rng.uniform(0.6, 0.75)))
    for dx, cy, dz, rr in lumps:
        m = trimesh.creation.icosphere(subdivisions=1, radius=rr)
        m.vertices = m.vertices * np.array((1.0, 0.8, 1.0)) + rng.normal(0, rr * 0.08, m.vertices.shape)
        m.apply_translation((x + dx, g + cy, z + dz))
        m.unmerge_vertices()
        b.add("leaves2", m)


def kerb_bed(b: B, x0, x1, z0, z1, top=0.14, w=0.12):
    """a raised bed of earth inside a stone kerb"""
    g = max(paving(x, z) for x in (x0, x1) for z in (z0, z1))
    for bx in ((x0, x0 + w, z0, z1), (x1 - w, x1, z0, z1), (x0, x1, z0, z0 + w), (x0, x1, z1 - w, z1)):
        b.box("stone", bx[0], bx[1], g - 0.3, g + top, bx[2], bx[3])
    b.box("earth", x0 + w, x1 - w, g - 0.3, g + top - 0.04, z0 + w, z1 - w)


def hull(b: B, mat, pts):
    b.add(mat, trimesh.convex.convex_hull(np.array(pts, float)))


def courtyard(b: B) -> list[list[float]]:
    """the courtyard's ground, beds, trees, bench, shed and tanks, and the wall with its gate; returns its lights"""
    court = Polygon(COURT)
    yard = court.intersection(shapely_box(*YARD))
    lane = shapely_box(GATE_X - GATE_W / 2 - 0.6, -43.0, -6.2, -31.0)
    earth = yard.difference(lane)
    surface(b, "concrete", court.difference(earth))
    surface(b, "earth", earth)
    kerb_bed(b, *BED)
    for k, (x, z, h, r) in enumerate(SHRUBS):
        shrub(b, x, z, h, r, 300 + k)
    for k, (x, z, h, r, leaves) in enumerate(TREES):
        kerb_bed(b, x - 0.7, x + 0.7, z - 0.7, z + 0.7, top=0.1)
        tree(b, x, z, h, r, leaves, 200 + k)
    x, z, length = BENCH
    g = paving(x, z)
    b.box("stone", x - length / 2, x + length / 2, g + 0.38, g + 0.46, z - 0.22, z + 0.22)
    for sx in (-1, 1):
        xx = x + sx * (length / 2 - 0.35)
        b.box("plinth", xx - 0.12, xx + 0.12, g - 0.1, g + 0.38, z - 0.18, z + 0.18)
    # the shed: red walls on a dark plinth, a door to the courtyard, a tiled roof falling from the wall
    x0, x1, z0, z1 = SHED
    g = min(paving(x, z) for x in (x0, x1) for z in (z0, z1))
    yf, yk = g + 2.25, g + 2.6
    hull(b, "red", [(x, y, z) for x in (x0, x1) for y, z in ((g - 0.3, z0), (g - 0.3, z1), (yk, z0), (yf, z1))])
    b.box("plinth", x0 - 0.02, x1 + 0.02, g - 0.3, g + 0.45, z0, z1 + 0.02)
    hull(b, "tiles", [(x, y + d, z) for x in (x0 - 0.15, x1 + 0.15) for y, z in ((yk, z0), (yf - 0.06, z1 + 0.3))
                      for d in (0.0, 0.12)])
    xc = (x0 + x1) / 2
    b.quad("windows", xc - 0.48, xc + 0.48, g + 0.02, g + 2.02, z1 + 0.025, slot_uv(DOOR["plain"]))
    for x, z in TANKS:
        g = paving(x, z)
        b.box("concrete", x - 0.9, x + 0.9, g - 0.2, g + 0.08, z - 0.9, z + 0.9)
        b.add("tank", trimesh.creation.cylinder(radius=0.8, segment=[(x, g + 0.08, z), (x, g + 1.85, z)],
                                                sections=18))
        ring = [(math.cos(a), math.sin(a)) for a in np.linspace(0, 2 * math.pi, 18, endpoint=False)]
        hull(b, "tank", [(x + 0.8 * c, g + 1.85, z + 0.8 * s) for c, s in ring]
             + [(x + 0.3 * c, g + 2.12, z + 0.3 * s) for c, s in ring])
        b.add("tank", trimesh.creation.cylinder(radius=0.24, segment=[(x, g + 2.1, z), (x, g + 2.2, z)], sections=12))
    return court_wall(b)


def court_collide() -> list[dict]:
    """the wall and its pillars (the gate open between them), the open leaves, the shed, the tanks, the trees'
    trunks and the bench"""
    r = lambda v: round(v, 2)  # noqa: E731
    length, M, gu = wall_frame()
    a0, a1 = gu - GATE_W / 2, gu + GATE_W / 2

    def rect(u0, u1, z0, z1):
        return [[r(v) for v in wall_point(M, u, z)] for u, z in ((u0, z0), (u1, z0), (u1, z1), (u0, z1))]

    zt = -WALL_T
    y0 = paving(*wall_point(M, gu, zt - 0.8)) + 0.03
    out = [{"poly": rect(0.0, a0 - PIER, zt - 0.06, 0.06), "top": r(WALL_TOP + 0.1)},
           {"poly": rect(a1 + PIER, length, zt - 0.06, 0.06), "top": r(WALL_TOP + 0.1)}]
    for c in (a0 - PIER / 2, a1 + PIER / 2):
        out.append({"poly": rect(c - PIER / 2 - 0.06, c + PIER / 2 + 0.06, zt - 0.16, 0.16), "top": r(PIER_TOP + 0.2)})
    for u in (a0 + 0.05, a1 - 0.05):
        out.append({"poly": rect(u - 0.05, u + 0.05, zt - 0.03 - LEAF_W, zt - 0.03), "top": r(y0 + LEAF_H)})
    x0, x1, z0, z1 = SHED
    g = min(paving(x, z) for x in (x0, x1) for z in (z0, z1))
    out.append({"box": [r(x0), r(z0), r(x1), r(z1)], "top": r(g + 2.6)})
    for x, z in TANKS:
        oct_ = [[r(x + 0.85 * math.cos(a)), r(z + 0.85 * math.sin(a))] for a in np.linspace(0, 2 * math.pi, 8,
                                                                                          endpoint=False)]
        out.append({"poly": oct_, "top": r(paving(x, z) + 2.2)})
    for x, z, h, _, _ in TREES:
        out.append({"box": [r(x - 0.25), r(z - 0.25), r(x + 0.25), r(z + 0.25)], "top": r(paving(x, z) + h)})
    x, z, length_b = BENCH
    out.append({"box": [r(x - length_b / 2), r(z - 0.22), r(x + length_b / 2), r(z + 0.22)],
                "top": r(paving(x, z) + 0.46)})
    return out


# ------------------------------------------------------------------------------------------------- model.json
def collide() -> list[dict]:
    r = lambda v: round(v, 2)  # noqa: E731
    out = []
    for blk in BLOCKS:
        out.append({"poly": [[r(x), r(z)] for x, z in blk.ring], "top": R_TOP if blk.style == "one" else EAVE})
    return out + court_collide()


SOURCES = [
    {"photo": "own:Francesco, the front from the stepped square across the street (photo sent by the contributor)",
     "note": "the composition of the front: nineteen bays, the end and middle pavilions with their doors, plaques, "
             "balconies with balusters, arched French windows and crowns, the pilasters of the middle section, the "
             "windows' surrounds and cornices, the string course, the bands, the frieze and the cornice, the "
             "lanterns; the bays fitted on it (5.5 m pavilions, a 3.95 m middle one, 0.8 m pilasters, bays of "
             "2.95 m) and the floor levels scaled from it on the LiDAR heights; the red paint, the darker plinth"},
    {"photo": "own:Francesco, the street front along the refectory, looking north-east (photo sent by the contributor)",
     "note": "the refectory: one floor, its eared window surrounds, the cream door under the plaque REFETTORIO, the "
             "lantern on its curled bracket, the pilaster strips, its cornice level with the main body's string "
             "course; the south-west pavilion's cream door with its fanlight, the main body's upper windows on its "
             "south-west side over the refectory's roof"},
    {"photo": "own:Francesco, the north-east corner over the old town wall (photo sent by the contributor)",
     "note": "the north-east side: three windows a floor, the corner pilasters; the north-east pavilion's balcony, "
             "door and lantern; the flags on the front"},
    {"photo": "dbgt:EDIFC_89403", "note": "the school's outline: the main body, the refectory, the two wings and their "
             "pavilions round the courtyard"},
    {"photo": "dbgt:EL_DIV_131945", "note": "the fence behind the courtyard, from one pavilion's back corner to the "
             "other's: the line of the wall on the back street"},
    {"photo": "lidar:Regione Sardegna 2008 DSM/DTM 1 m",
     "note": "the line of the front (as the world's outline, 1.2 degrees off the DBGT's), the main body's ends, the "
             "cornice at 12.35 m and the roofs' ridges at 13.7 m over the street (24.40), the refectory's roof at "
             "5.65 m and its parapet, the ground round the building (0.9 m higher at the refectory's end, 1.3 m "
             "lower behind the south-west pavilion); the courtyard's wall, its top 2.1 to 2.3 m over the street "
             "(2.76 m on the gate's south-west pillar) and its gap at the gate; the courtyard's ground, flat behind "
             "the main body and falling 0.6 m to the back street; a tree by the main body"},
    {"photo": "ortho:Regione Sardegna 10 cm orthophoto 2022",
     "note": "the roofs: hipped, pale terracotta tiles, the wings' ridges running into the main body's and the "
             "pavilions'; the refectory's flat roof; the courtyard: its concrete, the beaten earth between the "
             "pavilions and the lane from the gate, the shadow of the gate's bars on the street, the two trees on "
             "the north-east side, the shrubs along the south-west wing, the bench, the shed and the three tanks"},
]


def main():
    b = B()
    lights = faces(b)
    roofs(b)
    lights += courtyard(b)
    mats = materials()
    tris = b.save(OUT / "model.glb", mats)
    r = lambda v: round(v, 2)  # noqa: E731
    meta = {
        "name": "Scuola elementare (edificio Don Gabriele Pagani)",
        "x": round(CX, 3), "z": round(CZ, 3), "y": Y0, "yaw": round(YAW, 5),
        # the world's outline of the school goes, all of it: the model draws every part
        "carve": [[[r(x), r(z)] for x, z in WORLD_OUTLINE]],
        # the old block until the world is rebuilt (the carve cuts it out of the published world): boxes inside
        # its outline, block by block, so that nothing round it is hidden
        "hide": [[r(v) for v in bx] for bx in (
            (-31.7, -11.1, 31.7, -0.1), (-43.0, -10.8, -31.9, -0.1), (-50.4, -10.8, -43.2, 0.6),
            (-52.0, -10.8, -50.4, -4.0), (-27.8, -30.2, -17.4, -11.4), (-31.8, -41.8, -13.6, -30.4),
            (17.2, -30.3, 28.1, -11.6), (13.5, -41.5, 31.7, -30.5),
            # and the world's fence on the DBGT line behind the courtyard, which the model rebuilds as its wall
            (-13.7, -42.5, 13.6, -40.9))],
        "collide": collide(),
        "lights": lights,
        "license": "CC BY-SA 4.0",
        "author": "Francesco",
        "sources": SOURCES,
    }
    (OUT / "model.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False) + "\n")
    print(f"{tris} triangles, {len(b.parts)} materials, {(OUT / 'model.glb').stat().st_size / 1e6:.2f} MB")


def build_glbs():
    main()


if __name__ == "__main__":
    main()
