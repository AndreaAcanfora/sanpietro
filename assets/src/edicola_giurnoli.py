"""Piazza della Repubblica 20 (the square of the four trees): the palazzo with the newsagent's "dai Giurnoli" on its
ground floor, and the shop inside, walkable through its open door.

Where it is: the south side of the square, its east corner on Via Don Nicolo Segni (the lane to Via XX Settembre).
The front runs from (3299.5, -634.3) to (3308.6, -632.2), 9.34 m: the line of the repository owner's building
overrides (add_repubblica_sud_gialla, "palazzo 'dai Giurnoli' (n. 20)", and add_repubblica_sud_rosa), the LiDAR's
edge, and the contributor's photo 3, which spans the front from quoin to quoin on the same 9.34 m. The owner's yellow
outline covers only its eastern 5 m: the LiDAR finds the palazzo's height (14.2 to 15.0 m over the square) from the
lane to 3299.5, and the lower pink house (10 to 12.7 m) only west of it, so the palazzo takes the pink outline's
eastern part too, cut square to the front; the pink house keeps the rest. The back is the outlines' back, against
the houses behind (add_segni_ovest).

The front, from the contributor's photos 1 to 4 (scaled on photo 3, 88.6 px a metre, the floors on the LiDAR):
- the ground floor in dark grey-brown stone, courses of 0.47 m, over a plinth of bigger, lighter ochre blocks
  (0.48 m); two windows with white iron grilles (vertical bars and three rows of rings) and stone sills, the door
  between them in a stone frame, white panelled leaves standing open, a white marble step; a stone band from 3.3 to
  3.6 m and on it, in the yellow plaster, a fanlight over each opening, in a stone archivolt: radial bars over the
  windows, an ornate fan of scrolls over the door; two grey box lamps between them; the plaque 20;
- the shop's things on the front: the wooden sign with the seagull ("dai Giurnoli / IN SCIA CIASSA / CARTOLIBRERIA
  EDICOLA ARTICOLI DA REGALO"), the framed showcase with the compass rose, the white letterbox, red flowers on the
  sills, the postcard spinner (photo 4), grey pots with shrubs, the Italian flag and the St George cross on the
  corner by the lane;
- the upper floor: a moulded floor cornice at 5.55 m, two balconies on three stone brackets with white ornate
  cast-iron railings, French windows in stone architraves under crowns on consoles, in the middle bay a blind window
  over a sunk stone panel; a band at the balconies' rail; stone quoins on both corners, long and short blocks;
- yellow-ochre plaster, weathered.
No photo shows the top: the LiDAR's 14 m eaves need a second floor, drawn with the upper floor's architraves and
plain crowns, under a frieze and a cornice; the roof is two low tiled ridges parallel to the front (LiDAR: ridges at
14.9 and 14.7 m, 4 and 10 m back, the valley between them at 13.9 m; the orthophoto: pale tiles). The side on the
lane is in no photo either: the front's bands, cornices and quoins carried round, plaster and windows on the floors'
axes.

The shop (photo 7, the inside, and photos 2 and 4 through the door): cream walls, a light tiled floor, a white
ceiling of panels with downlights; dark wooden shelves along the walls full of books and toys, the blue "Carloforte"
sign over the back door, the red, green and orange signs of the departments; a dark wooden counter on the right of
the door, a glass cabinet on the right wall, a table of toys in the middle, the white magazine rack inside the door.

The textures are drawn here, none taken from the photos (people are in them): the stone, the plinth, the plaster,
the grilles, fans and railings, the doors and windows, the sign and the showcase, the shelves.

Model frame: x along the front from the lane (east, -4.67) to the pink house (west, +4.67), as photo 3 sees it from
the square; y up; z out of the front towards the square (yaw 2.915); origin on the ground in the middle of the front.
Run: .venv/bin/python assets/src/edicola_giurnoli.py -> assets/models/edicola_giurnoli/model.{glb,json}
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
from trimesh.visual.material import PBRMaterial

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "assets" / "models" / "edicola_giurnoli"
FONT_DIRS = (Path("/usr/share/fonts/truetype/dejavu"), Path("/usr/share/fonts/truetype/liberation"),
             Path("/usr/share/fonts/truetype/freefont"))


def _font(size: int, names=("DejaVuSans.ttf", "LiberationSans-Regular.ttf", "FreeSans.ttf")):
    """An installed font where there is one (the model is rebuilt at publish time, on CI runners too), Pillow's
    own otherwise: never a crash over the lettering."""
    for d in FONT_DIRS:
        for n in names:
            if (d / n).exists():
                return ImageFont.truetype(str(d / n), size)
    return ImageFont.load_default(size)


def _bold(size: int):
    return _font(size, ("DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf", "FreeSansBold.ttf"))


# ------------------------------------------------------------------------------------------------- the frame
EAST = (3308.6, -632.2)             # the front's corner on the lane (the owner's outline; LiDAR)
WEST = (3299.5, -634.3)             # its corner on the pink house (LiDAR: the height steps down; photo 3's quoins)
CX, CZ = (EAST[0] + WEST[0]) / 2, (EAST[1] + WEST[1]) / 2
_L = math.hypot(WEST[0] - EAST[0], WEST[1] - EAST[1])
U = ((WEST[0] - EAST[0]) / _L, (WEST[1] - EAST[1]) / _L)     # along the front, lane to pink house (model +x)
YAW = math.atan2(-U[1], U[0])       # the model's +z out of the front, to the square
_C, _S = math.cos(YAW), math.sin(YAW)
Y0 = 1.55                           # the game's ground at the origin (terrain tiles of the world release, 1.53-1.58
                                    # along the front)
HW = _L / 2                         # 4.67: half the front


def to_model(x, z):
    dx, dz = x - CX, z - CZ
    return (dx * _C - dz * _S, dx * _S + dz * _C)


def to_world(x, z):
    return (CX + x * _C + z * _S, CZ - x * _S + z * _C)


# the outline in the model frame: the front, the side on the lane (it runs back a little to the east), the back
# (the owner's outlines' back corners, (3306.2, -620.2) and the pink outline's back edge where the split meets it)
BACK_E = to_model(3306.2, -620.2)   # (-5.03, -12.23)
BACK_W = (HW, -12.21)
FOOT = [(-HW, 0.0), (HW, 0.0), BACK_W, BACK_E]
LANE = (BACK_E[0] + HW) / BACK_E[1]     # the lane side runs east by 0.029 m a metre back


def x_lane(z):
    """the outer face of the side on the lane at depth z (z <= 0)"""
    return -HW + LANE * z


# ------------------------------------------------------------------------------------------------- the levels
# heights over the square (photo 3 on the LiDAR's 14 m eaves)
PL = 0.48                           # the plinth's top
COURSE = 0.47                       # the stone courses of the ground floor
BAND = (3.3, 3.6)                   # the stone band under the fanlights
SILL, HEAD = 0.82, 3.07             # the ground floor windows
FLOORC = (5.4, 5.65)                # the floor cornice
BALC = 5.9                          # the balconies' floor, the French windows' sill
RAILH = 1.0
SBAND = (6.65, 6.8)                 # the band at the railings' top (the blind window's sill)
FW = (1.13, 5.9, 8.9)               # the French windows: width, sill, head
CROWN = (9.08, 9.5, 9.78)           # their crowns: frieze bottom, cornice bottom, cornice top
BAND2 = (10.45, 10.6)               # the second floor's sill band
W2 = (1.0, 11.0, 12.85)             # the second floor's windows: width, sill, head
FRIEZE = (13.15, 13.5)
EAVE = 14.0                         # the cornice's top (LiDAR 14.0 to 14.3 at the front)
RIDGES = ((0.0, EAVE), (-3.9, 14.9), (-7.6, 13.95), (-9.9, 14.7), (-12.22, 13.9))   # the roof's section (LiDAR)
# the bays (photo 3): the windows and the door, x of their middles
BAY_L, BAY_M, BAY_R = -2.55, 0.12, 2.77
GF_W = 1.22                         # the ground floor windows' width (and the side fanlights' span)
DOOR = (-0.74, 1.01)                # the door's opening
DOOR_H = HEAD
R_SIDE = GF_W / 2                   # the side fanlights' radius
R_MID = 0.83                        # the door's fanlight (1.65 m across)
ARCHI = 0.2                         # the archivolts' width
QUOIN = (0.72, 0.48, 0.3)           # the quoins: long, short, course
T_GF = 0.6                          # the front wall's thickness on the ground floor (the door's reveal, photo 4)
FLOOR = 0.14                        # the shop's floor (the marble step at the door)
CEIL = 5.2                          # its ceiling
ROOM = (-HW + 0.45, HW - 0.4, -T_GF, -8.0)   # the shop: x0, x1, z front (inside face), z back


# ------------------------------------------------------------------------------------------------- textures
def _noise(n, sigma, seed, wrap=True):
    shape = (n, n) if np.isscalar(n) else n
    r = np.random.default_rng(seed).standard_normal(shape)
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


YELLOW = (212, 175, 120)            # the plaster (photo 3: 196,170,136 in the light, 187,148,109 in the shade)
GF_STONE = (142, 118, 98)           # the ground floor's stone (photo 3: 110,88,70 to 118,93,72 in the shade; the
                                    # game's light darkens it as much)
PLINTH_C = (146, 114, 84)           # the plinth's blocks, lighter and ochre (photo 1)
DRESSED = (156, 136, 116)           # bands, frames, quoins (photo 3: 137,108,88 the band, 144,129,117 a quoin)
WOOD_SIGN = (204, 141, 74)          # the sign's wood
WOOD_FRAME = (200, 147, 92)         # the showcase's frame
WHITE = (236, 234, 226)
INSIDE = (238, 226, 186)            # the shop's walls (photo 7: cream, warm under the lights)


def tex_plaster(rgb, n=1024, seed=31, amount=0.02, blotch=0.03, streaks=0.012, patches=0.05) -> Image.Image:
    """Painted lime plaster: fine grain, soft clouds of fading and grime, darker streaks run down from the sills and
    cornices; the old paint a little patchy (photos 1 and 3)."""
    f = _fbm(n, seed) * amount + _noise(n, 60, seed + 9) * blotch
    streak = gaussian_filter(np.random.default_rng(seed + 3).standard_normal((n, n)), (120, 6.0), mode="wrap")
    f = f + streaks * streak / (streak.std() + 1e-9)
    patch = np.clip(_noise(n, 22, seed + 5) - 1.3, 0, 1) * patches
    f = f - patch
    img = np.clip(np.array(rgb, float)[None, None, :] * (1 + f[..., None]), 0, 255)
    return _jpeg(Image.fromarray(img.astype(np.uint8)))


def _blocks(w, h, courses, lengths, seed, wrap=True):
    """(course, x0, x1) of the blocks of an ashlar texture w x h px, courses of h/courses px, joints that wrap across
    the texture's sides"""
    rng = np.random.default_rng(seed)
    out = []
    for c in range(courses):
        x = rng.uniform(0, w)
        start = x
        while True:
            ln = rng.uniform(*lengths)
            if x + ln >= start + w - lengths[0] * 0.6:
                out.append((c, x, start + w))
                break
            out.append((c, x, x + ln))
            x += ln
    return out


def tex_ashlar(n=1024, seed=51) -> Image.Image:
    """The ground floor's stone: six courses of 0.47 m in 2.82 m (from the plinth to the band, so that the joints
    meet both), blocks of 0.55 to 1.3 m. A porous grey-brown volcanic stone (the island's trachyte), each block its
    own shade, pitted, its arrises worn lighter; fine light mortar joints; the lower courses darker with damp."""
    rng = np.random.default_rng(seed)
    px = n / 2.82
    img = np.zeros((n, n, 3))
    base = np.array(GF_STONE, float)
    grain = _fbm(n, seed + 1) * 0.05 + _noise(n, 1.2, seed + 2) * 0.025 + _noise(n, 14, seed + 6) * 0.04
    pits = (np.random.default_rng(seed + 3).random((n, n)) > 0.996).astype(float)
    pits = gaussian_filter(pits, 1.1) * 3
    yy = np.arange(n)[:, None]
    ch = n / 6
    for c, x0, x1 in _blocks(n, n, 6, (0.55 * px, 1.3 * px), seed + 4):
        tint = base * np.array([rng.uniform(0.97, 1.03), rng.uniform(0.97, 1.03), rng.uniform(0.95, 1.05)])
        tint *= rng.uniform(0.88, 1.1)
        y0, y1 = int(c * ch), int((c + 1) * ch)
        for xa, xb in ((x0, min(x1, n)), (0, x1 - n) if x1 > n else (0, 0)):
            if xb - xa < 1:
                continue
            ia, ib = int(xa), int(xb)
            img[y0:y1, ia:ib] = tint
            # worn arrises: a lighter rim inside each block, a darker hollow under its top edge
            img[y0:y0 + 6, ia:ib] *= 1.1
            img[y1 - 8:y1, ia:ib] *= 0.92
            img[y0:y1, ia:ia + 5] *= 1.06
    img *= (1 + grain[..., None])
    img *= (1 - np.clip(pits, 0, 0.5)[..., None])
    # the joints: thin, a light grey mortar
    joint = np.zeros((n, n), bool)
    for c in range(1, 7):
        y = int(c * ch) % n
        joint[max(0, y - 2):y + 2] = True
    for c, x0, x1 in _blocks(n, n, 6, (0.55 * px, 1.3 * px), seed + 4):
        x = int(x0) % n
        joint[int(c * ch):int((c + 1) * ch), max(0, x - 2):x + 2] = True
    img[joint] = img[joint] * 0.35 + np.array((158, 148, 134)) * 0.65
    # damp: the lowest courses darker (the texture's bottom is the plinth's top)
    damp = np.clip(1 - (n - yy) / (n * 0.35), 0, 1) * 0.14
    img *= (1 - damp)[..., None]
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def tex_plinth(w=1024, h=200, seed=61) -> Image.Image:
    """The plinth: one course of big blocks (0.8 to 1.5 m, 0.78 m from below the ground to 0.48 m), lighter ochre
    brown, mottled and worn (photo 1), 4 m wide."""
    rng = np.random.default_rng(seed)
    px = w / 4.0
    img = np.zeros((h, w, 3))
    base = np.array(PLINTH_C, float)
    for _, x0, x1 in _blocks(w, h, 1, (0.8 * px, 1.5 * px), seed):
        tint = base * rng.uniform(0.88, 1.1) * np.array([1, rng.uniform(0.94, 1.04), rng.uniform(0.9, 1.04)])
        for xa, xb in ((x0, min(x1, w)), (0, x1 - w) if x1 > w else (0, 0)):
            if xb - xa >= 1:
                img[:, int(xa):int(xb)] = tint
        x = int(x0) % w
        img[:, max(0, x - 2):x + 2] = (150, 140, 128)
    mot = _noise((h, w), 6, seed + 1) * 0.08 + _noise((h, w), 1.5, seed + 2) * 0.05 + _noise((h, w), 25, seed + 3) * 0.06
    img *= (1 + mot[..., None])
    img[:8] *= 0.85                                 # the top arris (the texture's top is the plinth's top)
    img[h - 60:] *= 0.92                            # splashed and darker at the foot
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def tex_stone(n=512, seed=71) -> Image.Image:
    """Dressed stone for the bands, cornices, frames and quoins: the ground floor's stone, finer and a little
    lighter, weathered in soft clouds."""
    f = _fbm(n, seed) * 0.06 + _noise(n, 30, seed + 5) * 0.06 + _noise(n, 1.0, seed + 7) * 0.04
    img = np.clip(np.array(DRESSED, float)[None, None, :] * (1 + f[..., None]), 0, 255)
    return _jpeg(Image.fromarray(img.astype(np.uint8)))


def tex_tiles(n=512, seed=5) -> Image.Image:
    """Marseille tiles, 1 m square: three courses of 0.33 m, tiles 0.25 m wide with two ribs each, pale and
    weathered terracotta (the orthophoto's roof)."""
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
    base = np.array((186, 128, 100), float)
    c = base[None, None, :] * (0.8 + 0.2 * rib)[..., None] * (0.86 + 0.14 * edge)[..., None] * lap[..., None]
    c *= tint[..., None]
    moss = np.clip(_noise(n, 30, seed + 2) - 1.1, 0, 1)[..., None]
    c = c * (1 - 0.35 * moss) + np.array((120, 112, 92)) * 0.35 * moss
    c *= (1 + 0.07 * _fbm(n, seed + 4))[..., None]
    return _jpeg(Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)))


def tex_floor(n=512, seed=81) -> Image.Image:
    """The shop's floor: light 40 cm tiles, cream-grey with a faint cloud in each, thin grey joints (photo 7);
    1.6 m square."""
    rng = np.random.default_rng(seed)
    t = n // 4
    img = np.zeros((n, n, 3))
    cloud = _noise(n, 8, seed + 1) * 0.03 + _noise(n, 1.0, seed + 2) * 0.015
    for i in range(4):
        for j in range(4):
            img[i * t:(i + 1) * t, j * t:(j + 1) * t] = np.array((226, 220, 206)) * rng.uniform(0.95, 1.03)
    img *= (1 + cloud[..., None])
    for k in range(4):
        img[k * t:k * t + 2] = (170, 164, 154)
        img[:, k * t:k * t + 2] = (170, 164, 154)
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def tex_ceiling(n=512, seed=91) -> Image.Image:
    """The ceiling: white panels of 60 cm in a thin grid (photo 7), 1.2 m square."""
    img = np.full((n, n, 3), 238.0)
    img *= (1 + _noise(n, 3, seed) * 0.012)[..., None]
    t = n // 2
    for k in range(2):
        img[k * t:k * t + 4] = (206, 204, 198)
        img[:, k * t:k * t + 4] = (206, 204, 198)
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


# ------------------------------------------------------------------------------------------------- the atlas
# Doors, windows, the sign, the showcase, the shop's shelves and signs: 2048 x 2048, slots (x0, y0, x1, y1) in px.
ATLAS = 2048
SLOT = {
    "fw": (0, 0, 256, 680), "fw2": (256, 0, 512, 680),            # the French windows
    "w2": (512, 0, 768, 486), "w2b": (768, 0, 1024, 486),          # the second floor's windows
    "leaf": (1024, 0, 1280, 768),                                  # a door leaf
    "sign": (1280, 0, 1536, 790),                                  # the shop's sign
    "case": (1536, 0, 1792, 608),                                  # the showcase
    "plaque": (1792, 0, 1856, 64), "letterbox": (1856, 0, 1920, 64),
    "pc": (1792, 128, 2048, 384),                                  # the postcards
    "books": (0, 768, 256, 1280), "books2": (256, 768, 512, 1280),
    "toys": (512, 768, 768, 1280), "toys2": (768, 768, 1024, 1280),
    "mags": (1024, 768, 1280, 1280), "figures": (1280, 768, 1536, 1280),
    "table": (1536, 768, 2048, 1024),                              # the toys on the middle table, from above
    "boxes": (1536, 1024, 2048, 1280),                             # the toys' boxes, from the side
    "carloforte": (0, 1300, 512, 1407),
    "libri": (512, 1300, 768, 1364), "cartoleria": (768, 1300, 1024, 1364),
    "giocattoli": (1024, 1300, 1280, 1364),
    "backdoor": (1280, 1300, 1408, 1582), "darkdoor": (1408, 1300, 1536, 1582),
    "poster": (1536, 1300, 1792, 1556),
}


def slot_uv(name, crop=None):
    """(u0, v0, u1, v1) of a slot, the glTF way up (v from the bottom); crop: a part of it (fractions)"""
    x0, y0, x1, y1 = SLOT[name]
    if crop:
        a, b, c, d = crop
        x0, x1, y0, y1 = x0 + (x1 - x0) * a, x0 + (x1 - x0) * c, y0 + (y1 - y0) * b, y0 + (y1 - y0) * d
    return (x0 / ATLAS, 1 - y1 / ATLAS, x1 / ATLAS, 1 - y0 / ATLAS)


def _glass(img: Image.Image, box, seed, light=0.0):
    """glass that mirrors the sky above and the square's shade below, a soft glint across it"""
    x0, y0, x1, y1 = [int(v) for v in box]
    gw, gh = x1 - x0, y1 - y0
    if gw < 3 or gh < 3:
        return
    yy = np.linspace(0, 1, gh)[:, None, None]
    xx = np.linspace(0, 1, gw)[None, :, None]
    rng = np.random.default_rng(seed)
    sky = np.array([156, 178, 200]) * (1 + light * 0.2)
    deep = np.array([40, 46, 52])
    g = sky * (1 - yy * 0.8) + deep * yy * 0.8
    g = g + np.exp(-((xx - yy * 0.5 - rng.uniform(0.0, 0.5)) ** 2) / 0.008) * 30
    img.paste(Image.fromarray(np.clip(np.broadcast_to(g, (gh, gw, 3)), 0, 255).astype(np.uint8)), (x0, y0))


def _panel(d: ImageDraw.ImageDraw, box, col, depth=0.82):
    x0, y0, x1, y1 = box
    dark = tuple(int(c * depth) for c in col)
    light = tuple(min(255, int(c * 1.05)) for c in col)
    d.rectangle(box, fill=dark)
    d.rectangle([x0 + 5, y0 + 5, x1 - 5, y1 - 5], fill=col)
    d.line([x0 + 5, y1 - 5, x1 - 5, y1 - 5], fill=light, width=2)
    d.line([x1 - 5, y0 + 5, x1 - 5, y1 - 5], fill=light, width=2)


def _french(img: Image.Image, slot, seed, curtain=False):
    """a French window: two white casements of four panes, a transom, glass mirroring the sky (photo 3)"""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = SLOT[slot]
    rng = np.random.default_rng(seed)
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=(222, 220, 212))
    mid = (x0 + x1) // 2
    top = y0 + int((y1 - y0) * 0.16)
    _glass(img, (x0 + 14, y0 + 12, x1 - 14, top - 6), seed, 0.3)
    for a, b in ((x0 + 14, mid - 5), (mid + 5, x1 - 14)):
        h = y1 - 16 - top - 8
        for k in range(4):
            if k == 3:
                _panel(d, (a, top + 8 + int(h * 0.78), b, y1 - 16), (226, 224, 216))
                continue
            ya, yb = top + 8 + int(h * k * 0.26), top + 8 + int(h * (k + 1) * 0.26) - 8
            _glass(img, (a + 4, ya, b - 4, yb), seed + k + a, 0.2)
            if curtain:
                d.rectangle([a + 4, ya, a + (b - a) // 3, yb], fill=(214, 206, 188))
    d.rectangle([mid - 5, top, mid + 5, y1 - 1], fill=(232, 230, 222))
    d.rectangle([x0, top - 6, x1 - 1, top + 6], fill=(232, 230, 222))
    for _ in range(60):                         # the paint's wear
        px, py = rng.uniform(x0, x1), rng.uniform(y0, y1)
        d.point([px, py], fill=(196, 192, 182))


def _door_leaf(img: Image.Image, seed):
    """one leaf of the shop's door: white paint, a small panel over two tall ones and one at the foot (photo 4),
    worn at the bottom"""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = SLOT["leaf"]
    col = (232, 230, 222)
    rng = np.random.default_rng(seed)
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=col)
    h = y1 - y0
    for a, b in ((0.04, 0.17), (0.21, 0.52), (0.56, 0.78), (0.82, 0.96)):
        _panel(d, (x0 + 26, y0 + int(h * a), x1 - 26, y0 + int(h * b)), col)
    d.rectangle([x0 + 6, y0 + int(h * 0.5), x0 + 18, y0 + int(h * 0.5) + 30], fill=(90, 86, 80))
    for _ in range(300):
        px, py = rng.uniform(x0, x1), rng.uniform(y1 - h * 0.18, y1)
        d.point([px, py], fill=(176, 170, 160))


def _sign(img: Image.Image, seed):
    """the shop's wooden sign: a board of orange-brown wood, the grain running up it; the seagull in flight at the
    top; "dai Giurnoli" and "IN SCIA CIASSA" up the board, "CARTOLIBRERIA / EDICOLA / ARTICOLI DA REGALO" across its
    foot (photos 2 and 4)"""
    x0, y0, x1, y1 = SLOT["sign"]
    w, h = x1 - x0, y1 - y0
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w]
    grain = np.sin(xx * 0.35 + 6 * _noise((h, w), (40, 3), seed, wrap=False)) * 0.06
    grain += _noise((h, w), (30, 1.5), seed + 1, wrap=False) * 0.05
    wood = np.array(WOOD_SIGN, float)[None, None, :] * (1 + grain[..., None])
    wood[:, :4] *= 0.8
    wood[:, -4:] *= 0.8
    board = Image.fromarray(np.clip(wood, 0, 255).astype(np.uint8))
    ink = (52, 36, 26)
    # the lettering up the board: drawn across, then turned a quarter left
    up = Image.new("RGBA", (h, w), (0, 0, 0, 0))
    du = ImageDraw.Draw(up)
    du.text((int(h * 0.2), int(w * 0.08)), "dai Giurnoli", font=_font(74), fill=ink)
    du.text((int(h * 0.31), int(w * 0.5)), "IN SCIÀ CIASSA", font=_font(34), fill=ink)
    up = up.rotate(90, expand=True)
    board.paste(up, (0, 0), up)
    d = ImageDraw.Draw(board)
    # the seagull: two wings drawn in line, its body and head
    cx, cy = w * 0.5, h * 0.13
    for s in (-1, 1):
        d.line([(cx, cy), (cx + s * 40, cy - 34), (cx + s * 90, cy - 56)], fill=ink, width=4)
        d.line([(cx, cy + 6), (cx + s * 44, cy - 22), (cx + s * 90, cy - 56)], fill=ink, width=2)
    d.ellipse([cx - 22, cy - 6, cx + 46, cy + 12], outline=ink, width=3)
    d.ellipse([cx + 40, cy - 12, cx + 58, cy + 4], outline=ink, width=3)
    d.polygon([(cx + 58, cy - 4), (cx + 72, cy - 1), (cx + 58, cy + 2)], fill=ink)
    for k, line in enumerate(("CARTOLIBRERIA", "EDICOLA", "ARTICOLI DA REGALO")):
        f = _font(20)
        tw = d.textlength(line, font=f)
        d.text(((w - tw) / 2, h * 0.86 + k * 26), line, font=f, fill=ink)
    for _ in range(80):                          # weathering of the varnish
        px, py = rng.uniform(0, w), rng.uniform(0, h)
        d.point([px, py], fill=(222, 170, 110))
    img.paste(board, (x0, y0))


def _showcase(img: Image.Image, seed):
    """the framed showcase beside the door: a wide wooden frame, behind its glass a dark board with a calendar, a
    big compass rose, notes and an old photograph (photos 2 and 3)"""
    x0, y0, x1, y1 = SLOT["case"]
    d = ImageDraw.Draw(img)
    rng = np.random.default_rng(seed)
    w, h = x1 - x0, y1 - y0
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=WOOD_FRAME)
    for k in range(0, h, 3):
        c = tuple(int(v * rng.uniform(0.9, 1.05)) for v in WOOD_FRAME)
        d.line([x0, y0 + k, x0 + 22, y0 + k], fill=c)
        d.line([x1 - 23, y0 + k, x1 - 1, y0 + k], fill=c)
    d.rectangle([x0 + 22, y0 + 22, x1 - 23, y1 - 23], fill=(92, 70, 52))
    d.rectangle([x0 + 50, y0 + 40, x1 - 50, y0 + 150], fill=(236, 230, 214))          # the calendar
    for r in range(6):
        for c in range(7):
            d.rectangle([x0 + 58 + c * 20, y0 + 60 + r * 14, x0 + 70 + c * 20, y0 + 68 + r * 14], fill=(90, 84, 76))
    cx, cy, r = x0 + w / 2, y0 + h * 0.48, 74                                         # the compass rose
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(178, 196, 208), outline=(60, 70, 90), width=3)
    for k in range(8):
        a = k * math.pi / 4
        rr = r * (0.95 if k % 2 == 0 else 0.6)
        col = (40, 110, 150) if k % 2 == 0 else (230, 190, 70)
        p = [(cx + rr * math.cos(a), cy + rr * math.sin(a)),
             (cx + 14 * math.cos(a + 0.8), cy + 14 * math.sin(a + 0.8)), (cx, cy),
             (cx + 14 * math.cos(a - 0.8), cy + 14 * math.sin(a - 0.8))]
        d.polygon(p, fill=col)
    d.ellipse([cx - 10, cy - 10, cx + 10, cy + 10], fill=(60, 130, 80))
    for _ in range(7):                                                                 # notes
        px, py = rng.uniform(x0 + 30, x1 - 80), rng.uniform(y0 + 170, y1 - 160)
        if abs(px + 25 - cx) < r and abs(py + 20 - cy) < r:
            continue
        d.rectangle([px, py, px + 50, py + 38], fill=(236, 232, 220))
    d.rectangle([x0 + 70, y1 - 150, x1 - 70, y1 - 40], fill=(206, 196, 176))            # the old photograph
    d.rectangle([x0 + 82, y1 - 138, x1 - 82, y1 - 52], fill=(120, 112, 100))
    d.rectangle([x0 + 22, y0 + 22, x1 - 23, y0 + 30], fill=(232, 236, 240))             # the glass's glint


def _shelves(img: Image.Image, slot, seed, kind):
    """a dark wooden shelving unit, 1.25 x 2.5 m, five shelves full: books' spines, toys' boxes, magazines, the
    cabinet's figurines (photo 7)"""
    x0, y0, x1, y1 = SLOT[slot]
    d = ImageDraw.Draw(img)
    rng = np.random.default_rng(seed)
    wood = (70, 44, 30)
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=wood)
    n = 5
    sh = (y1 - y0 - 12) / n
    for k in range(n):
        ya, yb = y0 + 8 + k * sh, y0 + 8 + (k + 1) * sh - 10
        d.rectangle([x0 + 6, ya, x1 - 7, yb], fill=(34, 24, 18))
        x = x0 + 8
        while x < x1 - 12:
            if kind == "books":
                bw = rng.uniform(5, 14)
                top = ya + rng.uniform(4, 22)
                col = tuple(int(c) for c in rng.choice([(176, 40, 44), (36, 70, 140), (232, 220, 200), (40, 120, 70),
                                                         (220, 180, 50), (90, 50, 110), (230, 120, 40), (24, 24, 26),
                                                         (240, 240, 236)]) * rng.uniform(0.75, 1.05))
                d.rectangle([x, top, x + bw - 1, yb], fill=col)
                if rng.random() < 0.4:
                    d.line([x + 2, top + 8, x + bw - 3, top + 8], fill=(236, 226, 190), width=2)
            elif kind == "mags":
                bw = rng.uniform(34, 46)
                col = tuple(int(c) for c in rng.integers(40, 250, 3))
                d.rectangle([x, ya + 6, x + bw - 3, yb], fill=col)
                d.rectangle([x + 3, ya + 10, x + bw - 6, ya + 18], fill=(250, 250, 250))
                d.rectangle([x + 4, ya + 26, x + bw - 10, yb - 8], fill=tuple(min(255, c + 40) for c in col))
            elif kind == "figures":
                bw = rng.uniform(16, 28)
                hh = rng.uniform(0.4, 0.9) * (yb - ya)
                col = tuple(int(c) for c in rng.choice([(220, 220, 214), (200, 60, 50), (60, 90, 150), (230, 200, 90),
                                                         (120, 160, 110), (190, 150, 120)]))
                d.ellipse([x, yb - hh, x + bw - 4, yb], fill=col)
                d.ellipse([x + bw * 0.2, yb - hh - bw * 0.5, x + bw * 0.7, yb - hh + 2], fill=(236, 214, 190))
            else:
                bw = rng.uniform(18, 46)
                top = ya + rng.uniform(2, 30)
                col = tuple(int(c) for c in rng.choice([(226, 60, 70), (60, 150, 220), (250, 200, 40), (120, 200, 90),
                                                         (240, 130, 190), (250, 250, 250), (150, 90, 200),
                                                         (250, 140, 40)]) * rng.uniform(0.8, 1.0))
                d.rectangle([x, top, x + bw - 2, yb], fill=col)
                d.rectangle([x + 3, top + 4, x + bw - 6, top + 10], fill=(250, 250, 250))
            x += bw
        d.rectangle([x0, yb, x1 - 1, yb + 9], fill=(92, 60, 40))           # the shelf's edge
    d.rectangle([x0, y0, x0 + 5, y1 - 1], fill=(92, 60, 40))
    d.rectangle([x1 - 6, y0, x1 - 1, y1 - 1], fill=(92, 60, 40))


def _label(img: Image.Image, slot, text, bg, fg=(255, 255, 255), size=40, mark=False):
    x0, y0, x1, y1 = SLOT[slot]
    d = ImageDraw.Draw(img)
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=bg)
    f = _bold(size)
    tw = d.textlength(text, font=f)
    d.text((x0 + (x1 - x0 - tw) / 2 - (14 if mark else 0), y0 + (y1 - y0 - size) / 2 - 4), text, font=f, fill=fg)
    if mark:                                     # the little island and anchor marks beside "Carloforte"
        d.ellipse([x1 - 70, y0 + 30, x1 - 44, y0 + 56], outline=fg, width=3)
        d.ellipse([x1 - 38, y0 + 30, x1 - 12, y0 + 56], outline=fg, width=3)


def _plaque(img: Image.Image):
    x0, y0, x1, y1 = SLOT["plaque"]
    d = ImageDraw.Draw(img)
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=(246, 246, 242), outline=(80, 80, 80), width=2)
    f = _bold(34)
    tw = d.textlength("20", font=f)
    d.text((x0 + (x1 - x0 - tw) / 2, y0 + 12), "20", font=f, fill=(20, 20, 20))


def _postcards(img: Image.Image, seed):
    """the spinner's postcards: views of the sea, the coast and the town, white borders, a title on some"""
    x0, y0, x1, y1 = SLOT["pc"]
    d = ImageDraw.Draw(img)
    rng = np.random.default_rng(seed)
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=(230, 230, 226))
    cw, ch = 64, 85
    for r in range(3):
        for c in range(4):
            a, b = x0 + c * cw + 4, y0 + r * ch + 4
            d.rectangle([a, b, a + cw - 8, b + ch - 8], fill=(250, 250, 248))
            sky = tuple(int(v) for v in rng.uniform([90, 150, 200], [140, 190, 235]))
            sea = tuple(int(v) for v in rng.uniform([10, 80, 130], [40, 130, 180]))
            land = tuple(int(v) for v in rng.uniform([150, 120, 80], [220, 190, 150]))
            hz = b + rng.uniform(0.3, 0.5) * (ch - 8)
            d.rectangle([a + 3, b + 3, a + cw - 11, hz], fill=sky)
            d.rectangle([a + 3, hz, a + cw - 11, b + ch - 22], fill=sea)
            if rng.random() < 0.6:
                d.polygon([(a + 3, b + ch - 22), (a + 3, hz - 8), (a + rng.uniform(15, 40), b + ch - 22)], fill=land)
            d.rectangle([a + 6, b + ch - 20, a + cw - 14, b + ch - 13], fill=(30, 80, 150))


def _table_top(img: Image.Image, seed):
    """the middle table seen from above: toys' boxes in every colour, a few soft toys"""
    x0, y0, x1, y1 = SLOT["table"]
    d = ImageDraw.Draw(img)
    rng = np.random.default_rng(seed)
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=(120, 84, 60))
    for _ in range(70):
        w, h = rng.uniform(20, 70), rng.uniform(16, 50)
        px, py = rng.uniform(x0, x1 - w), rng.uniform(y0, y1 - h)
        col = tuple(int(c) for c in rng.choice([(226, 60, 70), (60, 150, 220), (250, 200, 40), (120, 200, 90),
                                                 (240, 130, 190), (250, 250, 250), (150, 90, 200)]))
        d.rectangle([px, py, px + w, py + h], fill=col, outline=tuple(int(c * 0.7) for c in col))
    for _ in range(8):
        px, py = rng.uniform(x0 + 20, x1 - 40), rng.uniform(y0 + 20, y1 - 40)
        d.ellipse([px, py, px + 26, py + 26], fill=(240, 236, 226))
        d.ellipse([px + 6, py - 10, px + 20, py + 4], fill=(200, 40, 40))
    x0, y0, x1, y1 = SLOT["boxes"]
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=(120, 84, 60))
    x = x0
    while x < x1:
        w = rng.uniform(26, 70)
        top = y0 + rng.uniform(0, 120)
        col = tuple(int(c) for c in rng.choice([(226, 60, 70), (60, 150, 220), (250, 200, 40), (120, 200, 90),
                                                 (240, 130, 190), (250, 250, 250), (150, 90, 200)]))
        d.rectangle([x, top, x + w - 3, y1], fill=col)
        d.rectangle([x + 4, top + 8, x + w - 8, top + 20], fill=(250, 250, 250))
        x += w


def _doors_inside(img: Image.Image, seed):
    """the back door: a dark frame round glass, the lit back room beyond (photo 7); the side door: open on a dark
    room"""
    x0, y0, x1, y1 = SLOT["backdoor"]
    d = ImageDraw.Draw(img)
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=(50, 54, 56))
    d.rectangle([x0 + 10, y0 + 10, x1 - 11, y1 - 30], fill=(206, 214, 214))
    d.rectangle([x0 + 18, y0 + 40, x1 - 19, y1 - 60], fill=(176, 186, 190))
    d.rectangle([x0 + 10, y0 + 130, x1 - 11, y0 + 136], fill=(50, 54, 56))
    x0, y0, x1, y1 = SLOT["darkdoor"]
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=(64, 50, 40))
    d.rectangle([x0 + 10, y0 + 10, x1 - 11, y1 - 1], fill=(28, 26, 24))
    d.rectangle([x0 + 10, y0 + 10, x0 + 40, y1 - 1], fill=(92, 80, 66))
    x0, y0, x1, y1 = SLOT["poster"]                 # the parcel point's poster in the left window (photo 2)
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=(246, 244, 238))
    d.rectangle([x0, y0 + 60, x1 - 1, y0 + 150], fill=(236, 110, 40))
    d.rectangle([x0 + 20, y0 + 80, x1 - 40, y0 + 100], fill=(250, 250, 250))
    d.rectangle([x0 + 20, y0 + 112, x1 - 80, y0 + 132], fill=(250, 250, 250))
    d.rectangle([x0 + 20, y0 + 180, x1 - 20, y0 + 200], fill=(236, 110, 40))


def _window2(img: Image.Image, slot, seed, closed):
    """a second floor window: white casements of three panes, half-closed grey-green shutters on some (none of it in
    the photos: the floor's style)"""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = SLOT[slot]
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=(222, 220, 212))
    mid = (x0 + x1) // 2
    for a, b in ((x0 + 14, mid - 5), (mid + 5, x1 - 14)):
        h = y1 - 14 - y0 - 12
        for k in range(3):
            ya, yb = y0 + 12 + int(h * k / 3), y0 + 12 + int(h * (k + 1) / 3) - 8
            _glass(img, (a + 4, ya, b - 4, yb), seed + k + a, 0.1)
    if closed:
        col = (150, 160, 140)
        for a, b in ((x0, x0 + (x1 - x0) // 2 - 2), (x0 + (x1 - x0) // 2 + 2, x1 - 1)):
            d.rectangle([a, y0, b, y1 - 1], fill=col)
            for yy in range(y0 + 10, y1 - 10, 12):
                d.line([a + 8, yy, b - 8, yy], fill=tuple(int(c * 0.78) for c in col), width=4)


def tex_atlas() -> Image.Image:
    img = Image.new("RGB", (ATLAS, ATLAS), (128, 120, 110))
    _french(img, "fw", 1)
    _french(img, "fw2", 2, curtain=True)
    _window2(img, "w2", 3, closed=False)
    _window2(img, "w2b", 4, closed=True)
    _door_leaf(img, 5)
    _sign(img, 6)
    _showcase(img, 7)
    _plaque(img)
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = SLOT["letterbox"]
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=(240, 240, 236))
    d.rectangle([x0 + 10, y0 + 16, x1 - 10, y0 + 22], fill=(40, 40, 40))
    _postcards(img, 8)
    _shelves(img, "books", 11, "books")
    _shelves(img, "books2", 12, "books")
    _shelves(img, "toys", 13, "toys")
    _shelves(img, "toys2", 14, "toys")
    _shelves(img, "mags", 15, "mags")
    _shelves(img, "figures", 16, "figures")
    _table_top(img, 17)
    _label(img, "carloforte", "Carloforte", (30, 72, 150), size=56, mark=True)
    _label(img, "libri", "Libri", (214, 52, 52), size=36)
    _label(img, "cartoleria", "Cartoleria", (96, 170, 60), size=34)
    _label(img, "giocattoli", "Giocattoli", (236, 120, 50), size=34)
    _doors_inside(img, 18)
    return _jpeg(img, 88)


# The cut-outs (alpha): the fanlights' grilles, the windows' grilles, the railings, the flags. 1024 x 1024.
CUT = 1024
CSLOT = {
    "fan_side": (0, 0, 512, 256), "fan_mid": (0, 256, 512, 512),
    "grille": (512, 0, 768, 472),
    "rail": (0, 512, 512, 747), "rail_side": (512, 512, 680, 747),
    "flag_it": (768, 0, 1024, 170), "flag_sg": (768, 170, 1024, 340),
    "wire": (680, 512, 936, 768),                  # the magazine rack's and the spinner's white wire
}


def cslot_uv(name):
    x0, y0, x1, y1 = CSLOT[name]
    return (x0 / CUT, 1 - y1 / CUT, x1 / CUT, 1 - y0 / CUT)


def _fan(d: ImageDraw.ImageDraw, slot, ornate):
    """a fanlight's grille: a rim, a hub, radial bars; the door's (ornate) with a ring of scrolls and rings in the
    outer band (photos 2 and 4)"""
    x0, y0, x1, y1 = slot
    w = x1 - x0
    cx, cy, r = x0 + w / 2, y1 - 1, w / 2 - 2
    col = (244, 242, 236, 255)
    d.arc([cx - r, cy - r, cx + r, cy + r], 180, 360, fill=col, width=12)
    d.line([x0, y1 - 5, x1, y1 - 5], fill=col, width=10)
    hub = r * (0.2 if ornate else 0.16)
    d.pieslice([cx - hub, cy - hub, cx + hub, cy + hub], 180, 360, fill=col)
    n = 17 if ornate else 13
    for k in range(1, n):
        a = math.pi * k / n
        d.line([cx - math.cos(a) * hub, cy - math.sin(a) * hub, cx - math.cos(a) * r, cy - math.sin(a) * r],
               fill=col, width=5 if ornate else 6)
    if ornate:
        r1 = r * 0.62
        d.arc([cx - r1, cy - r1, cx + r1, cy + r1], 180, 360, fill=col, width=6)
        for k in range(n):
            a = math.pi * (k + 0.5) / n
            for rr, s in ((r * 0.79, r * 0.075), (r * 0.48, r * 0.06)):
                px, py = cx - math.cos(a) * rr, cy - math.sin(a) * rr
                d.ellipse([px - s, py - s, px + s, py + s], outline=col, width=4)
            px, py = cx - math.cos(a) * r * 0.92, cy - math.sin(a) * r * 0.92
            d.arc([px - r * 0.05, py - r * 0.05, px + r * 0.05, py + r * 0.05], 0, 360, fill=col, width=3)
    else:
        r1 = r * 0.55
        d.arc([cx - r1, cy - r1, cx + r1, cy + r1], 180, 360, fill=col, width=5)


def _grille(d: ImageDraw.ImageDraw):
    """a ground floor window's grille: a frame, vertical bars every 11 cm, three rows of rings between bars
    (photos 2 and 3)"""
    x0, y0, x1, y1 = CSLOT["grille"]
    col = (244, 242, 236, 255)
    w, h = x1 - x0, y1 - y0
    d.rectangle([x0 + 2, y0 + 2, x1 - 3, y1 - 3], outline=col, width=8)
    n = 11
    step = (w - 8) / n
    for k in range(1, n):
        x = x0 + 4 + k * step
        d.line([x, y0, x, y1], fill=col, width=5)
    for fy in (0.07, 0.5, 0.9):
        yc = y0 + h * fy
        r = step / 2 - 1
        d.line([x0, yc - r, x1, yc - r], fill=col, width=5)
        d.line([x0, yc + r, x1, yc + r], fill=col, width=5)
        for k in range(n):
            xc = x0 + 4 + (k + 0.5) * step
            d.ellipse([xc - r + 2, yc - r + 2, xc + r - 2, yc + r - 2], outline=col, width=4)


def _railing(d: ImageDraw.ImageDraw, slot, modules):
    """white cast iron: a top rail and a bottom rail, posts at the ends, panels of mirrored C-scrolls with a
    leafy stem between them (photo 3)"""
    x0, y0, x1, y1 = slot
    col = (240, 238, 232, 255)
    d.rectangle([x0, y0, x1 - 1, y0 + 12], fill=col)
    d.rectangle([x0, y1 - 14, x1 - 1, y1 - 1], fill=col)
    d.rectangle([x0, y0, x0 + 10, y1], fill=col)
    d.rectangle([x1 - 11, y0, x1 - 1, y1], fill=col)
    mw = (x1 - x0 - 20) / modules
    hh = y1 - y0 - 26
    for m in range(modules):
        a = x0 + 10 + m * mw
        cxm = a + mw / 2
        d.line([cxm, y0 + 12, cxm, y1 - 14], fill=col, width=5)
        for s in (-1, 1):
            # two C-scrolls a side, one over the other, and a ring at the top
            for k, (fy, rr) in enumerate(((0.3, 0.34), (0.7, 0.34))):
                cx = cxm + s * mw * 0.24
                cy = y0 + 12 + hh * fy
                rw, rh = mw * 0.22, hh * rr * 0.5
                start, end = (90, 360) if s < 0 else (180, 450)
                d.arc([cx - rw, cy - rh, cx + rw, cy + rh], start, end, fill=col, width=5)
                d.ellipse([cx - 6, cy - 6, cx + 6, cy + 6], fill=col)
            d.line([a + (0 if s < 0 else mw), y0 + 12, a + (0 if s < 0 else mw), y1 - 14], fill=col, width=4)
        for fy in (0.12, 0.5, 0.88):                # leaves on the stem
            cy = y0 + 12 + hh * fy
            d.ellipse([cxm - 10, cy - 16, cxm + 10, cy + 16], outline=col, width=4)


def _flags(d: ImageDraw.ImageDraw):
    x0, y0, x1, y1 = CSLOT["flag_it"]
    w = (x1 - x0) / 3
    for k, c in enumerate(((0, 140, 69), (244, 244, 240), (205, 33, 42))):
        d.rectangle([x0 + k * w, y0, x0 + (k + 1) * w, y1 - 1], fill=(*c, 255))
    x0, y0, x1, y1 = CSLOT["flag_sg"]
    d.rectangle([x0, y0, x1 - 1, y1 - 1], fill=(244, 244, 240, 255))
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    d.rectangle([x0, cy - 14, x1 - 1, cy + 14], fill=(200, 30, 40, 255))
    d.rectangle([cx - 14, y0, cx + 14, y1 - 1], fill=(200, 30, 40, 255))


def _wire(d: ImageDraw.ImageDraw):
    x0, y0, x1, y1 = CSLOT["wire"]
    col = (236, 236, 232, 255)
    for x in range(x0, x1, 16):
        d.line([x, y0, x, y1], fill=col, width=3)
    for y in range(y0, y1, 32):
        d.line([x0, y, x1, y], fill=col, width=3)


def tex_cutout() -> Image.Image:
    img = Image.new("RGBA", (CUT, CUT), (240, 238, 232, 0))
    d = ImageDraw.Draw(img)
    _fan(d, CSLOT["fan_side"], ornate=False)
    _fan(d, CSLOT["fan_mid"], ornate=True)
    _grille(d)
    _railing(d, CSLOT["rail"], 6)
    _railing(d, CSLOT["rail_side"], 2)
    _flags(d)
    _wire(d)
    return img


# ------------------------------------------------------------------------------------------------- materials
def _m(name, rgb, rough=0.85, metal=0.0, tex=None, double=False, mask=False, cutoff=0.5, alpha=None):
    kw = dict(name=name, metallicFactor=metal, roughnessFactor=rough, doubleSided=double)
    if tex is not None:
        kw["baseColorTexture"] = tex
        kw["baseColorFactor"] = [255, 255, 255, 255]
        if mask:
            kw["alphaMode"] = "MASK"
            kw["alphaCutoff"] = cutoff
    else:
        kw["baseColorFactor"] = [*rgb, 255 if alpha is None else alpha]
        if alpha is not None:
            kw["alphaMode"] = "BLEND"
    return PBRMaterial(**kw)


# planar UVs: metres per repeat across and up, and the height of the texture's foot
TILE = {"plaster": (4.0, 4.0, 0.0), "ashlar": (2.82, 2.82, PL), "plinth": (4.0, 0.78, -0.3), "stone": (1.2, 1.2, 0.0),
        "tiles": (1.0, 1.0, 0.0), "floor": (1.6, 1.6, 0.0), "ceiling": (1.2, 1.2, 0.0), "inside": (3.0, 3.0, 0.0)}


def materials() -> dict[str, PBRMaterial]:
    return {
        "plaster": _m("plaster", None, 0.92, tex=tex_plaster(YELLOW)),
        "ashlar": _m("ashlar", None, 0.95, tex=tex_ashlar()),
        "plinth": _m("plinth", None, 0.95, tex=tex_plinth()),
        "stone": _m("stone", None, 0.9, tex=tex_stone()),
        "tiles": _m("tiles", None, 0.85, tex=tex_tiles()),
        "atlas": _m("atlas", None, 0.6, tex=tex_atlas()),
        "cutout": _m("cutout", None, 0.6, tex=tex_cutout(), double=True, mask=True, cutoff=0.5),
        "glass": _m("glass", (150, 170, 180), 0.1, double=True, alpha=60),
        "white": _m("white", WHITE, 0.6),
        "iron": _m("iron", (30, 30, 32), 0.5, 0.6),
        "lamp_grey": _m("lamp_grey", (150, 154, 156), 0.5, 0.3),
        "lamp_light": _m("lamp_light", (246, 238, 214), 0.3),
        "marble": _m("marble", (232, 230, 224), 0.35),
        "pot": _m("pot", (128, 128, 124), 0.85),
        "leaves": _m("leaves", (68, 96, 52), 0.9),
        "leaves2": _m("leaves2", (96, 124, 66), 0.9),
        "flowers": _m("flowers", (206, 34, 52), 0.8),
        "terracotta": _m("terracotta", (176, 96, 64), 0.9),
        "wood": _m("wood", (46, 28, 19), 0.7),
        "wood_top": _m("wood_top", (72, 44, 28), 0.5),
        "inside": _m("inside", None, 0.9, tex=tex_plaster(INSIDE, n=512, seed=41, amount=0.01, blotch=0.012,
                                                          streaks=0.0, patches=0.0)),
        "floor": _m("floor", None, 0.4, tex=tex_floor()),
        "ceiling": _m("ceiling", None, 0.9, tex=tex_ceiling()),
    }


# ------------------------------------------------------------------------------------------------- builder
def planar_uv(mm: trimesh.Trimesh, name: str):
    """(vertices, faces, uv) of a mesh: its own UVs (metadata uv), or planar ones (TILE) projected along each
    face's main axis, the faces unmerged so that a box's corners do not share them"""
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
    su, sv, v0 = TILE.get(name, (1.0, 1.0, 0.0))
    uv[:, 0] /= su
    uv[:, 1] = (uv[:, 1] - v0) / sv
    return v, f, uv


class B:
    """Meshes grouped by material, in the model frame."""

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

    def quad(self, mat, pts, normal, uv=None):
        """four corners (in order round the quad), turned to face normal; uv for each corner"""
        p = np.array(pts, float)
        n = np.cross(p[1] - p[0], p[2] - p[0])
        if np.dot(n, normal) < 0:
            p = p[::-1]
            uv = None if uv is None else list(uv)[::-1]
        m = trimesh.Trimesh(p, np.array([[0, 1, 2], [0, 2, 3]]), process=False)
        if uv is not None:
            m.metadata["uv"] = np.array(uv, float)
        self.add(mat, m)

    def picture(self, mat, x0, x1, y0, y1, z, uv, facing=1):
        """a flat picture in a wall at depth z, facing +z (facing 1) or -z; uv = (u0, v0, u1, v1) as seen from
        its front"""
        u0, v0, u1, v1 = uv
        if facing > 0:
            pts = [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]
        else:
            pts = [(x1, y0, z), (x0, y0, z), (x0, y1, z), (x1, y1, z)]
        self.quad(mat, pts, (0, 0, facing), [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])

    def picture_x(self, mat, z0, z1, y0, y1, x, uv, facing=1):
        """a flat picture on a plane x = const, facing +x (facing 1) or -x; which of z0, z1 is its left as seen
        from its front is worked out here"""
        u0, v0, u1, v1 = uv
        a, c = (max(z0, z1), min(z0, z1)) if facing > 0 else (min(z0, z1), max(z0, z1))
        pts = [(x, y0, a), (x, y0, c), (x, y1, c), (x, y1, a)]
        self.quad(mat, pts, (facing, 0, 0), [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])

    def poly(self, mat, pts, normal):
        """a flat polygon (3d points in order), triangulated in its plane"""
        import mapbox_earcut as earcut
        p = np.array(pts, float)
        n = np.array(normal, float)
        a = np.cross(n, (0, 1, 0) if abs(n[1]) < 0.9 else (1, 0, 0))
        a /= np.linalg.norm(a)
        c = np.cross(n, a)
        flat = np.stack([p @ a, p @ c], 1)
        tri = earcut.triangulate_float64(flat, np.array([len(flat)], dtype=np.uint32)).reshape(-1, 3)
        f = []
        for t in tri:
            if np.dot(np.cross(p[t[1]] - p[t[0]], p[t[2]] - p[t[0]]), n) < 0:
                t = t[::-1]
            f.append(t)
        self.add(mat, trimesh.Trimesh(p, np.array(f), process=False))

    def place(self, other: "B", matrix: np.ndarray):
        """another builder's meshes, moved by matrix: textured ones keep the planar UVs of where they were built"""
        for name, meshes in other.parts.items():
            for mm in meshes:
                v, f, uv = planar_uv(mm, name)
                m = trimesh.Trimesh(trimesh.transform_points(v, matrix), f, process=False)
                m.metadata["uv"] = uv
                self.add(name, m)

    def save(self, path: Path, mats: dict) -> int:
        scene = trimesh.Scene()
        tris = 0
        for name, meshes in sorted(self.parts.items()):
            mat = mats[name]
            vs, fs, uvs, off = [], [], [], 0
            for mm in meshes:
                v, f, uv = planar_uv(mm, name)
                vs.append(v)
                fs.append(f + off)
                uvs.append(uv)
                off += len(v)
            m = trimesh.Trimesh(np.vstack(vs), np.vstack(fs), process=False)
            m.visual = trimesh.visual.TextureVisuals(uv=np.vstack(uvs), material=mat)
            scene.add_geometry(m, node_name=f"giurnoli_{name}", geom_name=f"giurnoli_{name}")
            tris += len(m.faces)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(scene.export(file_type="glb"))
        return tris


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
    return [p for p in out if p[3] - p[2] > 1e-6 and p[1] - p[0] > 1e-6]


def wall(b: B, mat, u0, u1, y0, y1, z, holes, facing=1):
    for a, c, ya, yb in wall_pieces(u0, u1, y0, y1, holes):
        if facing > 0:
            b.quad(mat, [(a, ya, z), (c, ya, z), (c, yb, z), (a, yb, z)], (0, 0, 1))
        else:
            b.quad(mat, [(a, ya, z), (c, ya, z), (c, yb, z), (a, yb, z)], (0, 0, -1))


def reveal(b: B, mat, x0, x1, y0, y1, z0, z1, sides="lrtb"):
    """the faces inside a rectangular opening between the depths z0 and z1, facing into it"""
    za, zb = sorted((z0, z1))
    if "l" in sides:
        b.quad(mat, [(x0, y0, za), (x0, y0, zb), (x0, y1, zb), (x0, y1, za)], (1, 0, 0))
    if "r" in sides:
        b.quad(mat, [(x1, y0, za), (x1, y0, zb), (x1, y1, zb), (x1, y1, za)], (-1, 0, 0))
    if "t" in sides:
        b.quad(mat, [(x0, y1, za), (x1, y1, za), (x1, y1, zb), (x0, y1, zb)], (0, -1, 0))
    if "b" in sides:
        b.quad(mat, [(x0, y0, za), (x1, y0, za), (x1, y0, zb), (x0, y0, zb)], (0, 1, 0))


def arc(cx, cy, r, n=16):
    """points of a half circle over (cx, cy), from its right foot to its left one"""
    return [(cx + r * math.cos(a), cy + r * math.sin(a)) for a in np.linspace(0.0, math.pi, n + 1)]


def spandrels(b: B, mat, cx, cy, r, z, facing, n=16):
    """the wall between a half-round opening and the rectangle round it (the hole cut in the wall), at depth z"""
    pts = arc(cx, cy, r, n)
    half = n // 2
    for corner, seg in (((cx + r, cy + r), pts[:half + 1]), ((cx - r, cy + r), pts[half:])):
        poly = [(corner[0], corner[1], z)] + [(x, y, z) for x, y in seg]
        b.poly(mat, poly, (0, 0, facing))


def intrados(b: B, mat, cx, cy, r, z0, z1, n=16):
    pts = arc(cx, cy, r, n)
    for (xa, ya), (xb, yb) in zip(pts, pts[1:]):
        mx, my = (xa + xb) / 2 - cx, (ya + yb) / 2 - cy
        b.quad(mat, [(xa, ya, z0), (xb, yb, z0), (xb, yb, z1), (xa, ya, z1)], (-mx, -my, 0))


def ring(b: B, mat, cx, cy, r0, r1, z0, z1, n=16):
    """an archivolt: a half ring from r0 to r1 standing out of the wall from z0 to z1"""
    ins, outs = arc(cx, cy, r0, n), arc(cx, cy, r1, n)
    for k in range(n):
        (xa, ya), (xb, yb) = ins[k], ins[k + 1]
        (xc, yc), (xd, yd) = outs[k], outs[k + 1]
        b.quad(mat, [(xa, ya, z1), (xb, yb, z1), (xd, yd, z1), (xc, yc, z1)], (0, 0, 1))
        mx, my = (xc + xd) / 2 - cx, (yc + yd) / 2 - cy
        b.quad(mat, [(xc, yc, z0), (xd, yd, z0), (xd, yd, z1), (xc, yc, z1)], (mx, my, 0))
        mx, my = (xa + xb) / 2 - cx, (ya + yb) / 2 - cy
        b.quad(mat, [(xa, ya, z0), (xb, yb, z0), (xb, yb, z1), (xa, ya, z1)], (-mx, -my, 0))


def half_disc(b: B, mat, cx, cy, r, z, uv=None, n=16):
    """a half disc facing both ways (glass) or a picture of one (the fan grille: the rectangle round it, the cut-out
    clears the corners)"""
    if uv is None:
        pts = [(cx, cy, z)] + [(x, y, z) for x, y in arc(cx, cy, r, n)]
        b.poly(mat, pts, (0, 0, 1))
    else:
        b.picture(mat, cx - r, cx + r, cy, cy + r, z, uv)


def ycyl(b: B, mat, x, z, y0, y1, r, seg=10, r1=None):
    """an upright cylinder (or a cone: r at the foot, r1 at the top)"""
    r1 = r if r1 is None else r1
    m = trimesh.creation.cylinder(radius=1.0, height=1.0, sections=seg)
    v = np.asarray(m.vertices).copy()
    t = v[:, 2] + 0.5
    rad = r + (r1 - r) * t
    out = np.stack([x + v[:, 0] * rad, y0 + t * (y1 - y0), z + v[:, 1] * rad], 1)
    b.add(mat, trimesh.Trimesh(out, m.faces, process=False))


def rod(b: B, mat, p, q, r, seg=6):
    """a round bar from p to q"""
    p, q = np.array(p, float), np.array(q, float)
    d = q - p
    L = float(np.linalg.norm(d))
    if L < 1e-6:
        return
    m = trimesh.creation.cylinder(radius=r, height=L, sections=seg)
    m.apply_transform(trimesh.geometry.align_vectors((0, 0, 1), d / L))
    m.apply_translation((p + q) / 2)
    b.add(mat, m)


def blob(b: B, mat, x, y, z, rx, ry, rz, seed=0):
    """a shrub's mass of leaves: a squashed, jittered ball"""
    m = trimesh.creation.icosphere(subdivisions=1, radius=1.0)
    rng = np.random.default_rng(seed)
    v = np.asarray(m.vertices) * rng.uniform(0.82, 1.12, (len(m.vertices), 1))
    v = v * (rx, ry, rz) + (x, y, z)
    b.add(mat, trimesh.Trimesh(v, m.faces, process=False))


# ------------------------------------------------------------------------------------------------- the front
GF_HOLES = [(BAY_L - GF_W / 2, BAY_L + GF_W / 2, SILL, HEAD), (BAY_R - GF_W / 2, BAY_R + GF_W / 2, SILL, HEAD)]
DOOR_HOLE = (DOOR[0], DOOR[1], -0.4, DOOR_H)
BAY_M = (DOOR[0] + DOOR[1]) / 2
FANS = [(BAY_L, R_SIDE, "fan_side"), (BAY_M, R_MID, "fan_mid"), (BAY_R, R_SIDE, "fan_side")]
FAN_HOLES = [(cx - r, cx + r, BAND[1], BAND[1] + r) for cx, r, _ in FANS]
FW_HOLES = [(bx - FW[0] / 2, bx + FW[0] / 2, FW[1], FW[2]) for bx in (BAY_L, BAY_R)]
W2_HOLES = [(bx - W2[0] / 2, bx + W2[0] / 2, W2[1], W2[2]) for bx in (BAY_L, BAY_M, BAY_R)]


def crown(b: B, bx, half, y0, big=True):
    """a window's crown over its architrave (its top at y0): a frieze between two consoles and a cornice"""
    fw = half + 0.18
    if big:
        b.box("stone", bx - fw, bx + fw, y0, CROWN[1], 0.0, 0.07)
        for s in (-1, 1):
            b.box("stone", bx + s * fw, bx + s * (fw + 0.14), y0 - 0.32, CROWN[1], 0.0, 0.2)
        b.box("stone", bx - fw - 0.24, bx + fw + 0.24, CROWN[1], CROWN[2] - 0.08, 0.0, 0.28)
        b.box("stone", bx - fw - 0.2, bx + fw + 0.2, CROWN[2] - 0.08, CROWN[2], 0.0, 0.22)
    else:
        b.box("stone", bx - fw - 0.08, bx + fw + 0.08, y0, y0 + 0.12, 0.0, 0.16)
        b.box("stone", bx - fw - 0.04, bx + fw + 0.04, y0 + 0.12, y0 + 0.2, 0.0, 0.11)


def architrave(b: B, x0, x1, y0, y1, w=0.18, d=0.05, sill=False):
    b.box("stone", x0 - w, x0, y0 - (0.06 if sill else 0.0), y1 + w, 0.0, d)
    b.box("stone", x1, x1 + w, y0 - (0.06 if sill else 0.0), y1 + w, 0.0, d)
    b.box("stone", x0, x1, y1, y1 + w, 0.0, d)
    if sill:
        b.box("stone", x0 - w - 0.05, x1 + w + 0.05, y0 - 0.08, y0, -0.15, d + 0.06)


def quoins(b: B, x_corner, sign, y0, y1, z0=0.0, d=0.03, start_long=True):
    """a corner's quoins on the front: long and short blocks in turn, 0.3 m courses (photo 3)"""
    long_, short, course = QUOIN
    y, k = y0, 0
    while y + course <= y1 + 1e-6:
        ln = long_ if (k % 2 == 0) == start_long else short
        xa, xb = sorted((x_corner, x_corner + sign * ln))
        b.box("stone", xa, xb, y + 0.012, y + course - 0.012, z0, z0 + d)
        y += course
        k += 1


def balcony(b: B, bx):
    """a balcony: a stone slab with a moulded edge on three brackets, white cast-iron railings (photo 3)"""
    hw, depth = 1.09, 0.78
    b.box("stone", bx - hw, bx + hw, BALC - 0.15, BALC, 0.0, depth)
    b.box("stone", bx - hw - 0.03, bx + hw + 0.03, BALC - 0.15, BALC - 0.09, 0.0, depth + 0.03)
    for s in (-0.85, 0.0, 0.85):
        x = bx + s
        b.box("stone", x - 0.07, x + 0.07, BALC - 0.38, BALC - 0.15, 0.0, depth - 0.1)
        b.box("stone", x - 0.06, x + 0.06, BALC - 0.62, BALC - 0.38, 0.0, 0.38)
        b.box("stone", x - 0.055, x + 0.055, BALC - 0.78, BALC - 0.62, 0.0, 0.16)
    z = depth - 0.04
    b.picture("cutout", bx - hw + 0.03, bx + hw - 0.03, BALC, BALC + RAILH, z, cslot_uv("rail"))
    for s in (-1, 1):
        x = bx + s * (hw - 0.03)
        b.picture_x("cutout", 0.02, z, BALC, BALC + RAILH, x, cslot_uv("rail_side"), facing=s)
    b.box("white", bx - hw + 0.01, bx + hw - 0.01, BALC + RAILH - 0.02, BALC + RAILH + 0.03, z - 0.03, z + 0.03)
    for s in (-1, 1):
        x = bx + s * (hw - 0.03)
        b.box("white", x - 0.03, x + 0.03, BALC + RAILH - 0.02, BALC + RAILH + 0.03, 0.0, z)


def front(b: B) -> list[list[float]]:
    """The front on the square, its wall at z = 0; returns the lamps' lights"""
    # the plinth, the stone of the ground floor and the door's frame
    jamb = 0.3
    for x0, x1 in ((-HW - 0.04, DOOR[0] - jamb), (DOOR[1] + jamb, HW)):
        b.box("plinth", x0, x1, -0.3, PL, -0.1, 0.04)
    wall(b, "ashlar", -HW, HW, PL, BAND[0], 0.0, GF_HOLES + [DOOR_HOLE])
    for x0, x1 in ((DOOR[0] - jamb, DOOR[0]), (DOOR[1], DOOR[1] + jamb)):
        b.box("stone", x0, x1, -0.3, BAND[0], -0.05, 0.03)
    b.box("stone", DOOR[0] - jamb, DOOR[1] + jamb, DOOR_H, BAND[0], -0.05, 0.02)
    # the band under the fanlights: a flat course and a moulding over it; carried round the corner on the lane
    b.box("stone", -HW - 0.12, HW, BAND[0], BAND[0] + 0.16, -0.05, 0.08)
    b.box("stone", -HW - 0.16, HW, BAND[0] + 0.16, BAND[1], -0.05, 0.13)
    # the plaster above, the openings cut in it
    wall(b, "plaster", -HW, HW, BAND[1], EAVE, 0.0, FAN_HOLES + FW_HOLES + W2_HOLES)
    # the ground floor's openings through the wall
    for x0, x1, y0, y1 in GF_HOLES:
        reveal(b, "stone", x0, x1, y0, y1, 0.0, -0.14, "lrt")
        reveal(b, "inside", x0, x1, y0, y1, -0.14, -T_GF, "lrtb")
        b.box("stone", x0 - 0.08, x1 + 0.08, y0 - 0.08, y0, -0.14, 0.1)        # the sill
        b.picture("cutout", x0, x1, y0, y1, -0.05, cslot_uv("grille"))
        b.picture("glass", x0, x1, y0, y1, -0.13, (0, 0, 1, 1))
    reveal(b, "stone", DOOR[0], DOOR[1], 0.0, DOOR_H, 0.0, -T_GF, "lrt")
    b.box("marble", DOOR[0] - 0.04, DOOR[1] + 0.04, -0.3, FLOOR, -T_GF - 0.02, 0.22)   # the white marble step
    for cx, r, fan in FANS:
        spandrels(b, "plaster", cx, BAND[1], r, 0.0, 1)
        spandrels(b, "inside", cx, BAND[1], r, -T_GF, -1)
        intrados(b, "stone", cx, BAND[1], r, 0.0, -T_GF)
        b.box("stone", cx - r, cx + r, BAND[1] - 0.001, BAND[1], -T_GF, 0.0)
        half_disc(b, "cutout", cx, BAND[1], r, -0.08, uv=cslot_uv(fan))
        half_disc(b, "glass", cx, BAND[1], r, -0.12)
        ring(b, "stone", cx, BAND[1], r, r + ARCHI, 0.0, 0.05)
        ring(b, "stone", cx, BAND[1], r + ARCHI - 0.05, r + ARCHI + 0.03, 0.0, 0.08)
    # the door's leaves, open into the shop against the reveals (photo 4)
    lw = (DOOR[1] - DOOR[0]) / 2
    uvl = slot_uv("leaf")
    for x, s in ((DOOR[0] + 0.045, 1), (DOOR[1] - 0.045, -1)):
        z0, z1 = -0.08, -0.08 - lw
        b.picture_x("atlas", z0, z1, FLOOR + 0.01, DOOR_H - 0.03, x + s * 0.02, uvl, facing=s)
        b.picture_x("atlas", z0, z1, FLOOR + 0.01, DOOR_H - 0.03, x - s * 0.02, uvl, facing=-s)
        b.box("white", x - 0.02, x + 0.02, FLOOR + 0.01, DOOR_H - 0.03, z1 - 0.01, z1)
    # the floor cornice; the balconies; the band at the railings' top, cut by the French windows
    b.box("stone", -HW - 0.1, HW, FLOORC[0], FLOORC[0] + 0.12, -0.05, 0.1)
    b.box("stone", -HW - 0.2, HW, FLOORC[0] + 0.12, FLOORC[1], -0.05, 0.2)
    for bx in (BAY_L, BAY_R):
        balcony(b, bx)
    xs = [-HW - 0.06] + [v for h in FW_HOLES for v in (h[0] - 0.18, h[1] + 0.18)] + [HW]
    for x0, x1 in zip(xs[::2], xs[1::2]):
        b.box("stone", x0, x1, SBAND[0], SBAND[1], -0.05, 0.06)
    # the French windows: architraves, the windows set back in the reveals, crowns on consoles
    for (x0, x1, y0, y1), slot in zip(FW_HOLES, ("fw", "fw2")):
        reveal(b, "plaster", x0, x1, y0, y1, 0.0, -0.16, "lrt")
        b.picture("atlas", x0, x1, y0, y1, -0.15, slot_uv(slot))
        architrave(b, x0, x1, y0, y1)
        crown(b, (x0 + x1) / 2, FW[0] / 2, y1 + 0.18)
    # the middle bay: a blind window on the band, in the same frame and under the same crown, a sunk stone panel
    # under it between the band and the floor cornice
    x0, x1 = BAY_M - FW[0] / 2, BAY_M + FW[0] / 2
    architrave(b, x0, x1, SBAND[1], FW[2])
    b.box("plaster", x0, x1, SBAND[1], FW[2], -0.04, 0.012)
    crown(b, BAY_M, FW[0] / 2, FW[2] + 0.18)
    px0, px1 = BAY_M - 0.7, BAY_M + 0.7
    b.box("stone", px0, px1, FLOORC[1], SBAND[0], -0.05, 0.015)
    for xa, xb, ya, yb in ((px0, px1, FLOORC[1], FLOORC[1] + 0.08), (px0, px1, SBAND[0] - 0.08, SBAND[0]),
                           (px0, px0 + 0.08, FLOORC[1], SBAND[0]), (px1 - 0.08, px1, FLOORC[1], SBAND[0])):
        b.box("stone", xa, xb, ya, yb, -0.05, 0.045)
    # the second floor (no photo): its sill band, windows in architraves with plain crowns
    b.box("stone", -HW - 0.05, HW, BAND2[0], BAND2[1], -0.05, 0.05)
    for (x0, x1, y0, y1), slot in zip(W2_HOLES, ("w2", "w2b", "w2")):
        reveal(b, "plaster", x0, x1, y0, y1, 0.0, -0.16, "lrt")
        b.picture("atlas", x0, x1, y0, y1, -0.15, slot_uv(slot))
        architrave(b, x0, x1, y0, y1, w=0.15, sill=True)
        crown(b, (x0 + x1) / 2, W2[0] / 2 - 0.03, y1 + 0.15, big=False)
    # quoins on both corners, from the band to the frieze
    quoins(b, -HW, 1, BAND[1], FRIEZE[0])
    quoins(b, HW, -1, BAND[1], FRIEZE[0])
    # the frieze and the cornice under the roof
    b.box("plaster", -HW - 0.04, HW, FRIEZE[0], FRIEZE[1], -0.05, 0.04)
    for y0, y1, d in ((FRIEZE[1], FRIEZE[1] + 0.12, 0.15), (FRIEZE[1] + 0.12, EAVE - 0.18, 0.3), (EAVE - 0.18, EAVE, 0.45)):
        b.box("stone", -HW - d, HW, y0, y1, -0.05, d)
    for k in range(14):                         # small brackets under the cornice's top course
        x = -HW + 0.35 + k * (2 * HW - 0.7) / 13
        b.box("stone", x - 0.06, x + 0.06, FRIEZE[1] + 0.12, EAVE - 0.18, 0.28, 0.43)
    return shop_front(b)



def shop_front(b: B) -> list[list[float]]:
    """the shop's things on the front: the sign, the showcase, the plaque, the lamps, the letterbox, flowers on the
    sills, the pots, the postcard spinner, the flags; the pink house's lantern next door. Returns the lights."""
    lights = []
    b.box("wood_top", -1.77, -1.16, 0.88, 2.73, 0.0, 0.03)
    b.picture("atlas", -1.765, -1.165, 0.885, 2.725, 0.031, slot_uv("sign"))
    b.box("wood_top", 1.29, 2.1, 0.85, 2.8, 0.0, 0.05)
    b.picture("atlas", 1.29, 2.1, 0.85, 2.8, 0.051, slot_uv("case"))
    b.picture("atlas", 1.22, 1.39, 2.88, 3.05, 0.032, slot_uv("plaque"))
    for x in (-1.48, 1.68):                     # the grey box lamps, their light shining down the front
        b.box("lamp_grey", x - 0.16, x + 0.16, 3.66, 3.84, 0.0, 0.15)
        b.quad("lamp_light", [(x - 0.13, 3.659, 0.02), (x + 0.13, 3.659, 0.02), (x + 0.13, 3.659, 0.13),
                              (x - 0.13, 3.659, 0.13)], (0, -1, 0))
        lights.append([x, 3.6, 0.3])
    lx = BAY_R + GF_W / 2 + 0.24                 # the white letterbox
    b.box("white", lx - 0.12, lx + 0.12, 1.25, 1.57, 0.0, 0.1)
    b.picture("atlas", lx - 0.11, lx + 0.11, 1.4, 1.5, 0.101, slot_uv("letterbox"))
    for x, seed in ((BAY_L - 0.35, 1), (BAY_R + 0.32, 2)):     # red flowers on the sills
        b.box("terracotta", x - 0.1, x + 0.1, SILL, SILL + 0.16, -0.02, 0.08)
        blob(b, "leaves2", x, SILL + 0.27, 0.03, 0.18, 0.13, 0.11, seed)
        for k in range(5):
            a = k * 1.3 + seed
            blob(b, "flowers", x + 0.11 * math.cos(a), SILL + 0.33 + 0.05 * math.sin(a * 2), 0.06 + 0.05 * math.sin(a),
                 0.045, 0.04, 0.045, seed + k)
    for k, (x, z) in enumerate(((-4.25, 0.45), (-1.8, 0.42))):    # grey pots with shrubs (photos 1 and 3)
        ycyl(b, "pot", x, z, 0.0, 0.62, 0.17, 12, r1=0.24)
        b.box("leaves", x - 0.15, x + 0.15, 0.6, 0.62, z - 0.15, z + 0.15)
        for j in range(4):
            a = j * 1.7 + k
            blob(b, "leaves" if j % 2 else "leaves2", x + 0.12 * math.cos(a), 0.95 + 0.1 * (j % 2),
                 z + 0.12 * math.sin(a), 0.26, 0.3, 0.24, 10 * k + j)
    # the postcard spinner (photo 4): a white post, four faces of postcards in white wire
    sx, sz = -1.0, 0.95
    ycyl(b, "white", sx, sz, 0.0, 0.03, 0.24, 8)
    ycyl(b, "white", sx, sz, 0.0, 1.95, 0.018, 6)
    for k in range(4):
        a = k * math.pi / 2 + 0.3
        nx, nz = math.cos(a), math.sin(a)
        tx, tz = -nz, nx
        cx, cz = sx + nx * 0.17, sz + nz * 0.17
        pts = [(cx - tx * 0.17, 0.55, cz - tz * 0.17), (cx + tx * 0.17, 0.55, cz + tz * 0.17),
               (cx + tx * 0.17, 1.85, cz + tz * 0.17), (cx - tx * 0.17, 1.85, cz - tz * 0.17)]
        u0, v0, u1, v1 = slot_uv("pc")
        b.quad("atlas", pts, (nx, 0, nz), [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
        u0, v0, u1, v1 = cslot_uv("wire")
        wire = [(p[0] + nx * 0.03, p[1], p[2] + nz * 0.03) for p in pts]
        b.quad("cutout", wire, (nx, 0, nz), [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    # the flags on the corner by the lane: two poles out of a holder on the quoins, the Italian flag and the St
    # George cross hanging from them (photo 3)
    hold = (-HW + 0.2, 3.02, 0.06)
    b.box("iron", hold[0] - 0.1, hold[0] + 0.1, hold[1] - 0.08, hold[1] + 0.08, 0.0, 0.1)
    for tip, uv in (((-5.95, 5.55, 0.95), cslot_uv("flag_it")), ((-5.35, 5.8, 1.15), cslot_uv("flag_sg"))):
        rod(b, "white", hold, tip, 0.016)
        p = np.array(hold, float)
        q = np.array(tip, float)
        a, c = p + (q - p) * 0.55, p + (q - p) * 0.97
        drop = np.array((0.0, -0.95, 0.0))
        u0, v0, u1, v1 = uv
        # the hoist along the pole (green and the cross's arm by it), the stripes hanging off it
        b.quad("cutout", [tuple(a), tuple(c), tuple(c + drop * 0.85), tuple(a + drop)], np.cross(c - a, drop),
               [(u0, v1), (u0, v0), (u1, v0), (u1, v1)])
    # the pink house's lantern on its curled bracket, beside the palazzo (photo 3, right edge)
    bx, by = 5.45, 5.35
    rod(b, "iron", (bx, by + 0.35, 0.0), (bx, by + 0.35, 0.55), 0.02)
    rod(b, "iron", (bx, by - 0.05, 0.0), (bx, by + 0.3, 0.42), 0.015)
    rod(b, "iron", (bx, by + 0.35, 0.55), (bx, by + 0.2, 0.62), 0.012)
    b.box("iron", bx - 0.11, bx + 0.11, by - 0.05, by + 0.02, 0.44, 0.66)
    b.box("lamp_light", bx - 0.09, bx + 0.09, by - 0.33, by - 0.05, 0.46, 0.64)
    b.box("iron", bx - 0.06, bx + 0.06, by - 0.38, by - 0.33, 0.49, 0.61)
    lights.append([bx, by - 0.4, 0.75])
    return lights


# ------------------------------------------------------------------------------------------------- the lane side
SIDE_L = math.hypot(BACK_E[0] + HW, BACK_E[1])          # 12.24 m


def side_matrix() -> np.ndarray:
    """the lane side's frame: x from its back corner to the front corner, z out to the lane"""
    d = np.array([-HW - BACK_E[0], 0.0, -BACK_E[1]]) / SIDE_L      # back to front
    n = np.array([d[2], 0.0, -d[0]])                                # out to the lane (-x)
    if n[0] > 0:
        n = -n
    M = np.eye(4)
    M[:3, 0], M[:3, 1], M[:3, 2] = d, (0, 1, 0), n
    M[:3, 3] = (BACK_E[0], 0.0, BACK_E[1])
    return M


def lane_side(b: B):
    """The side on Via Segni (no photo of it): the front's plinth, stone, bands, cornices and quoins carried round,
    plaster above, two windows a floor on the floors' axes, the roof's two gables over the cornice."""
    s = B()
    L = SIDE_L
    s.box("plinth", 0.0, L, -0.3, PL, -0.1, 0.04)
    wall(s, "ashlar", 0.0, L, PL, BAND[0], 0.0, [])
    s.box("stone", 0.0, L, BAND[0], BAND[0] + 0.16, -0.05, 0.08)
    s.box("stone", 0.0, L, BAND[0] + 0.16, BAND[1], -0.05, 0.13)
    ops1 = [(x - 0.5, x + 0.5, 6.2, 8.5) for x in (3.2, 7.6)]
    ops2 = [(x - 0.5, x + 0.5, W2[1], W2[2]) for x in (3.2, 7.6)]
    wall(s, "plaster", 0.0, L, BAND[1], RIDGES[-1][1], 0.0, ops1 + ops2)
    for (x0, x1, y0, y1), slot in zip(ops1 + ops2, ("w2b", "w2b", "w2", "w2b")):
        reveal(s, "plaster", x0, x1, y0, y1, 0.0, -0.16, "lrt")
        s.picture("atlas", x0, x1, y0, y1, -0.15, slot_uv(slot))
        architrave(s, x0, x1, y0, y1, w=0.15, sill=True)
    s.box("stone", 0.0, L, FLOORC[0], FLOORC[0] + 0.12, -0.05, 0.1)
    s.box("stone", 0.0, L, FLOORC[0] + 0.12, FLOORC[1], -0.05, 0.2)
    s.box("stone", 0.0, L, SBAND[0], SBAND[1], -0.05, 0.06)
    s.box("stone", 0.0, L, BAND2[0], BAND2[1], -0.05, 0.05)
    s.box("plaster", 0.0, L, FRIEZE[0], FRIEZE[1], -0.05, 0.04)
    for y0, y1, d in ((FRIEZE[1], FRIEZE[1] + 0.12, 0.15), (FRIEZE[1] + 0.12, EAVE - 0.18, 0.3), (EAVE - 0.18, EAVE, 0.45)):
        s.box("stone", 0.0, L, y0, y1, -0.05, d)
    quoins(s, L, -1, BAND[1], FRIEZE[0], start_long=False)
    # the gables over the cornice: the roof's section (two ridges)
    prof = [(L + z, y) for z, y in RIDGES]
    pts = [(L, RIDGES[-1][1] - 0.01, -0.1)] + [(x, y, -0.1) for x, y in prof] + [(0.0, RIDGES[-1][1] - 0.01, -0.1)]
    s.poly("plaster", [(max(0.0, x), y, z) for x, y, z in pts], (0, 0, 1))
    b.place(s, side_matrix())


def west_and_back(b: B):
    """the party wall over the pink house and the back on the houses behind: plain plaster, the gables"""
    zb = BACK_W[1]
    b.quad("plaster", [(HW, PL, 0.0), (HW, PL, zb), (HW, RIDGES[-1][1], zb), (HW, RIDGES[-1][1], 0.0)], (1, 0, 0))
    prof = [(z, y) for z, y in RIDGES]
    pts = [(HW, RIDGES[-1][1] - 0.01, 0.0)] + [(HW, y, z) for z, y in prof] + [(HW, RIDGES[-1][1] - 0.01, zb)]
    b.poly("plaster", pts, (1, 0, 0))
    xb = x_lane(BACK_E[1])
    b.quad("plaster", [(xb, PL, BACK_E[1]), (HW, PL, zb), (HW, RIDGES[-1][1], zb), (xb, RIDGES[-1][1], BACK_E[1])],
           (0, 0, -1))


def roof(b: B):
    """two low tiled ridges parallel to the front (LiDAR), a little over the sides, ridge tiles on top"""
    over = 0.12
    for (za, ya), (zc, yc) in zip(RIDGES, RIDGES[1:]):
        pts = [(x_lane(za) - over, ya, za), (HW, ya, za), (HW, yc, zc), (x_lane(zc) - over, yc, zc)]
        b.quad("tiles", pts, (0, 1, 0))
        b.quad("tiles", pts, (0, -1, 0))
    for z, y in (RIDGES[1], RIDGES[3]):
        b.box("terracotta", x_lane(z) - over, HW, y - 0.03, y + 0.09, z - 0.12, z + 0.12)


# ------------------------------------------------------------------------------------------------- the shop
SHELF_D, SHELF_H = 0.4, 2.5
COUNTER = (1.2, 3.2, -2.2, -2.8)            # x0, x1, z front, z back
CABINET = (ROOM[1] - 0.5, ROOM[1], -1.0, -3.2)
TABLE = (-2.0, -0.2, -4.0, -5.4)
RACK = (-1.3, -0.9, -0.75, -1.75)
BACKDOOR = (-0.55, 0.55, 2.35)
SIDEDOOR = (2.95, 3.8, 2.3)
E_SHELF = (ROOM[0], ROOM[0] + SHELF_D, -1.3, -7.6)
W_SHELF = (ROOM[1] - SHELF_D, ROOM[1], -3.6, -7.6)
B_SHELVES = ((ROOM[0] + SHELF_D, -0.75), (0.75, 2.7))


def shelving_face(b: B, a, c, y0, y1, plane, facing, axis, slots):
    """the fronts of shelving units along a wall, in 1.25 m units: axis 'z' -> the plane x = plane, running a -> c
    in z; axis 'x' -> the plane z = plane"""
    n = max(1, round(abs(c - a) / 1.25))
    for k in range(n):
        p, q = a + (c - a) * k / n, a + (c - a) * (k + 1) / n
        uv = slot_uv(slots[k % len(slots)])
        if axis == "z":
            b.picture_x("atlas", p, q, y0, y1, plane, uv, facing=facing)
        else:
            b.picture("atlas", min(p, q), max(p, q), y0, y1, plane, uv, facing=facing)


def shop(b: B) -> list[list[float]]:
    """The newsagent's inside: walls, floor, ceiling and its things (photo 7). Returns its lights."""
    x0, x1, zf, zb = ROOM
    b.quad("floor", [(x0, FLOOR, zf), (x1, FLOOR, zf), (x1, FLOOR, zb), (x0, FLOOR, zb)], (0, 1, 0))
    b.quad("ceiling", [(x0, CEIL, zf), (x1, CEIL, zf), (x1, CEIL, zb), (x0, CEIL, zb)], (0, -1, 0))
    b.quad("inside", [(x0, FLOOR, zf), (x0, FLOOR, zb), (x0, CEIL, zb), (x0, CEIL, zf)], (1, 0, 0))
    b.quad("inside", [(x1, FLOOR, zf), (x1, FLOOR, zb), (x1, CEIL, zb), (x1, CEIL, zf)], (-1, 0, 0))
    wall(b, "inside", x0, x1, FLOOR, CEIL, -T_GF, GF_HOLES + [DOOR_HOLE] + FAN_HOLES, facing=-1)
    doors = [(BACKDOOR[0], BACKDOOR[1], FLOOR, FLOOR + BACKDOOR[2]), (SIDEDOOR[0], SIDEDOOR[1], FLOOR, FLOOR + SIDEDOOR[2])]
    wall(b, "inside", x0, x1, FLOOR, CEIL, zb, doors)
    for (a, c, ya, yc), slot in zip(doors, ("backdoor", "darkdoor")):
        reveal(b, "inside", a, c, ya, yc, zb, zb - 0.12, "lrt")
        b.picture("atlas", a, c, ya, yc, zb - 0.12, slot_uv(slot))
    # the downlights in the ceiling
    lights = []
    for x in (-2.6, 0.0, 2.6):
        for z in (-2.3, -5.6):
            b.quad("lamp_light", [(x - 0.09, CEIL - 0.005, z - 0.09), (x + 0.09, CEIL - 0.005, z - 0.09),
                                  (x + 0.09, CEIL - 0.005, z + 0.09), (x - 0.09, CEIL - 0.005, z + 0.09)], (0, -1, 0))
    lights += [[-1.6, CEIL - 0.5, -3.0], [1.6, CEIL - 0.5, -5.6]]
    # the shelving: along the left wall, both sides of the back door, along the right wall
    ex0, ex1, ez0, ez1 = E_SHELF
    b.box("wood", ex0, ex1, FLOOR, FLOOR + SHELF_H, ez1, ez0)
    shelving_face(b, ez0, ez1, FLOOR, FLOOR + SHELF_H, ex1 + 0.002, 1, "z", ("books", "toys", "books2", "toys2"))
    for a, c in B_SHELVES:
        b.box("wood", a, c, FLOOR, FLOOR + SHELF_H, zb, zb + SHELF_D)
        shelving_face(b, a, c, FLOOR, FLOOR + SHELF_H, zb + SHELF_D + 0.002, 1, "x",
                      ("books2", "books") if a < 0 else ("toys", "toys2"))
    wx0, wx1, wz0, wz1 = W_SHELF
    b.box("wood", wx0, wx1, FLOOR, FLOOR + SHELF_H, wz1, wz0)
    shelving_face(b, wz1, wz0, FLOOR, FLOOR + SHELF_H, wx0 - 0.002, -1, "z", ("toys2", "books", "toys"))
    # the glass cabinet of figurines on the right wall, by the door
    cx0, cx1, cz0, cz1 = CABINET
    b.box("wood", cx0, cx1, FLOOR, FLOOR + 0.35, cz1, cz0)
    b.box("wood", cx0, cx1, FLOOR + 1.95, FLOOR + 2.05, cz1, cz0)
    b.picture_x("atlas", cz1, cz0, FLOOR + 0.35, FLOOR + 1.95, cx1 - 0.02, slot_uv("figures"), facing=-1)
    b.picture_x("glass", cz1, cz0, FLOOR + 0.35, FLOOR + 1.95, cx0, (0, 0, 1, 1), facing=-1)
    for z in (cz0, cz1):
        b.box("wood", cx0, cx0 + 0.04, FLOOR + 0.35, FLOOR + 1.95, z - 0.02, z + 0.02)
    # the dark wooden counter on the right of the door, the till and papers on it
    kx0, kx1, kz0, kz1 = COUNTER
    b.box("wood", kx0, kx1, FLOOR, FLOOR + 1.0, kz1, kz0)
    b.box("wood_top", kx0 - 0.04, kx1 + 0.04, FLOOR + 1.0, FLOOR + 1.04, kz1 - 0.02, kz0 + 0.04)
    b.box("iron", kx0 + 1.2, kx0 + 1.55, FLOOR + 1.04, FLOOR + 1.2, kz1 + 0.1, kz0 - 0.15)
    b.box("white", kx0 + 0.2, kx0 + 0.7, FLOOR + 1.04, FLOOR + 1.12, kz1 + 0.1, kz0 - 0.1)
    # the table of toys in the middle, a stepped stand of boxes on it
    tx0, tx1, tz0, tz1 = TABLE
    b.box("wood", tx0, tx1, FLOOR, FLOOR + 0.75, tz1, tz0)
    u0, v0, u1, v1 = slot_uv("table")
    b.quad("atlas", [(tx0, FLOOR + 0.752, tz0), (tx1, FLOOR + 0.752, tz0), (tx1, FLOOR + 0.752, tz1),
                     (tx0, FLOOR + 0.752, tz1)], (0, 1, 0), [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    sx0, sx1, sz0, sz1 = tx0 + 0.4, tx1 - 0.4, tz0 - 0.4, tz1 + 0.4
    b.box("wood", sx0, sx1, FLOOR + 0.75, FLOOR + 1.2, sz1, sz0)
    for z, f in ((sz0 + 0.001, 1), (sz1 - 0.001, -1)):
        b.picture("atlas", sx0, sx1, FLOOR + 0.75, FLOOR + 1.2, z, slot_uv("boxes", (0, 0.5, 1, 1)), facing=f)
    # the white magazine rack inside the door, its magazines facing the door
    rx0, rx1, rz0, rz1 = RACK
    b.box("white", rx0, rx1, FLOOR, FLOOR + 1.65, rz1, rz0)
    for x, f in ((rx1 + 0.002, 1), (rx0 - 0.002, -1)):
        b.picture_x("atlas", rz0, rz1, FLOOR + 0.1, FLOOR + 1.6, x, slot_uv("mags"), facing=f)
    # the signs: "Carloforte" over the back door, the departments over the shelves
    b.picture("atlas", -1.2, 1.2, 2.75, 3.25, zb + 0.01, slot_uv("carloforte"))
    b.picture_x("atlas", -3.0, -4.2, 2.85, 3.15, x0 + 0.01, slot_uv("libri"), facing=1)
    b.picture_x("atlas", -5.4, -6.6, 2.85, 3.15, x0 + 0.01, slot_uv("cartoleria"), facing=1)
    b.picture_x("atlas", -6.4, -5.2, 2.85, 3.15, x1 - 0.01, slot_uv("giocattoli"), facing=-1)
    # the poster in the left window (photo 2), its back white
    b.picture("atlas", BAY_L - 0.55, BAY_L + 0.05, 1.25, 2.6, -0.2, slot_uv("poster"))
    b.picture("white", BAY_L - 0.55, BAY_L + 0.05, 1.25, 2.6, -0.201, (0, 0, 1, 1), facing=-1)
    return lights


# ------------------------------------------------------------------------------------------------- model.json
def r2(v):
    return round(float(v), 2)


def collide() -> list[dict]:
    """The walls round the shop with the door open between them, the rest of the house solid, the shop's floor and
    its furniture; outside, the pots and the spinner."""
    x0, x1, zf, zb = ROOM
    box = lambda a, b, c, d, top: {"box": [r2(min(a, c)), r2(min(b, d)), r2(max(a, c)), r2(max(b, d))], "top": r2(top)}  # noqa: E731
    out = [
        box(-HW - 0.05, zf, DOOR[0], 0.05, EAVE),                          # the front wall, east of the door
        box(DOOR[1], zf, HW, 0.05, EAVE),                                  # and west of it
        {"poly": [[r2(-HW - 0.05), 0.05], [r2(x0), 0.05], [r2(x0), r2(zb)], [r2(x_lane(zb) - 0.05), r2(zb)]],
         "top": EAVE},                                                     # the side on the lane
        box(x1, zb, HW, 0.05, EAVE),                                       # the party wall
        {"poly": [[r2(x_lane(zb) - 0.05), r2(zb)], [r2(HW), r2(zb)], [r2(BACK_W[0]), r2(BACK_W[1])],
                  [r2(BACK_E[0]), r2(BACK_E[1])]], "top": RIDGES[1][1]},  # the back rooms and the stairs
        {"floor": [r2(x0), r2(zb), r2(x1), r2(zf)], "h": FLOOR},           # the shop's floor
        {"floor": [r2(DOOR[0]), r2(zf), r2(DOOR[1]), 0.22], "h": FLOOR},   # the marble step
        box(E_SHELF[0], E_SHELF[2], E_SHELF[1], E_SHELF[3], FLOOR + SHELF_H),
        box(W_SHELF[0], W_SHELF[2], W_SHELF[1], W_SHELF[3], FLOOR + SHELF_H),
        box(CABINET[0], CABINET[2], CABINET[1], CABINET[3], FLOOR + 2.05),
        box(COUNTER[0], COUNTER[2], COUNTER[1], COUNTER[3], FLOOR + 1.04),
        box(TABLE[0], TABLE[2], TABLE[1], TABLE[3], FLOOR + 1.2),
        box(RACK[0], RACK[2], RACK[1], RACK[3], FLOOR + 1.65),
    ]
    out += [box(a, zb, c, zb + SHELF_D, FLOOR + SHELF_H) for a, c in B_SHELVES]
    out += [box(x - 0.25, z - 0.25, x + 0.25, z + 0.25, 1.2) for x, z in ((-4.25, 0.45), (-1.8, 0.42))]
    out.append(box(-1.22, 0.73, -0.78, 1.17, 1.95))                     # the postcard spinner
    return out


SOURCES = [
    {"photo": "own:Francesco, the front of no. 20 from the square, photo 3 (photo sent by the contributor, who asked "
              "to use it)",
     "note": "the whole front from quoin to quoin (9.34 m, the scale: 88.6 px a metre): the bays (the windows' middles "
             "2.12 m from the lane's corner and 1.91 m from the pink house's, the door's opening 1.75 m between "
             "them), the ground floor's courses and plinth, the band at 3.3-3.6 m, the fanlights and their "
             "archivolts, the floor cornice, the balconies on three brackets and their railings, the French windows "
             "with architraves and crowns on consoles, the blind window and the stone panel of the middle bay, the "
             "quoins, the box lamps, the plaque 20, the showcase, the flags on the corner, the pots; the colours of "
             "the plaster, the stone and the plinth; the pink neighbour's lantern"},
    {"photo": "own:Francesco, the door with the sign and the fanlights, photo 2 (photo sent by the contributor, who "
              "asked to use it)",
     "note": "the sign of the shop (seagull, 'dai Giurnoli', 'IN SCIA CIASSA', 'CARTOLIBRERIA EDICOLA ARTICOLI DA "
             "REGALO'), the window grilles' rings, the fans' grilles (radial bars over the windows, scrolls over the "
             "door), the white leaves standing open, the marble step, the letterbox, the flowers on the sills, the "
             "poster in the left window, the magazine rack inside the door"},
    {"photo": "own:Francesco, the door from the square under the ficus, photo 1 (photo sent by the contributor, who "
              "asked to use it)",
     "note": "the plinth's ochre blocks, the grey pots, the depth of the shop behind the door"},
    {"photo": "own:Francesco, the door with the postcard spinner, photo 4 (photo sent by the contributor, who asked "
              "to use it)",
     "note": "the door's stone frame and its reveal, the leaf's panels, the box lamp, the downlights inside the door, "
             "the counter on the right, the postcard spinner"},
    {"photo": "own:Francesco, the inside of the shop, photo 7 (photo sent by the contributor, who asked to use it)",
     "note": "the shop: cream walls, light tiled floor, white panelled ceiling with downlights, dark wooden shelving "
             "along the walls with books, toys and boxes, the blue 'Carloforte' sign over the back door, the "
             "departments' signs, the table of toys in the middle, the glass cabinet on the right, the door to the "
             "back on the right"},
    {"photo": "survey:the repository owner's building overrides add_repubblica_sud_gialla ('palazzo dai Giurnoli, "
              "n. 20') and add_repubblica_sud_rosa",
     "note": "the line of the front, the corner on Via Don Nicolo Segni and the back; the palazzo takes the pink "
             "outline's eastern part (the LiDAR's step), cut square to the front"},
    {"photo": "lidar:Regione Sardegna 2008 DSM/DTM 1 m",
     "note": "the palazzo's extent (14.2 to 15.0 m from the lane to 3299.5, the pink house 10 to 12.7 m west of "
             "it), the eaves at 14 m (so a second floor, in no photo, drawn in the first floor's style), the roof's "
             "section: ridges at 14.9 and 14.7 m, 4 and 10 m back, the valley at 13.9 m; the square's ground"},
    {"photo": "ortho:Regione Sardegna 10 cm orthophoto 2022",
     "note": "the roof: pale tiles, the courses parallel to the front; the lane beside it"},
]


def main():
    b = B()
    lights = front(b)
    lane_side(b)
    west_and_back(b)
    roof(b)
    lights += shop(b)
    mats = materials()
    OUT.mkdir(parents=True, exist_ok=True)
    tris = b.save(OUT / "model.glb", mats)
    meta = {
        "name": "Edicola dai Giurnoli (Piazza della Repubblica 20)",
        "x": round(CX, 3), "z": round(CZ, 3), "y": Y0, "yaw": round(YAW, 5),
        # the palazzo's outline goes from the generated blocks (the owner's yellow one, the eastern part of the
        # pink one)
        "carve": [[[r2(x), r2(z)] for x, z in FOOT]],
        # the old blocks until the world is rebuilt, and their balconies (out of the front and over the lane):
        # their walls' outlines run along the front, and the release's facade details stand up to 1 m out of it
        "hide": [[-6.3, -12.35, math.floor(HW * 100) / 100, 1.3]],
        "collide": collide(),
        "lights": [[r2(v) for v in p] for p in lights],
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
