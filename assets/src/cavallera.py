"""Palazzo Cavallera, the Cine Teatro Cavallera of Carloforte ("u Palassiu"), outside and inside.

Built by the battellieri (the boatmen who carried the ore to the ships) between May 1920 and May 1922 as the "Casa del
Proletariato", later named after Giuseppe Cavallera; a theatre with three galleries, national monument since 1998. Its
stone fronts were never plastered: fascism shut down the workers' associations before the facade was finished
(the information panel on the building, Commons "Palazzo Cavallera info.jpg").

Where it is: DBGT building EDIFC_89338 "CASA DEL PROLETARIATO" (41.3 x 20.4 m, long side east-west), between the
port square (east) and the old town (west); the LiDAR 2008 gives the stone parapet 14 m over the street and the
hipped roof behind it up to 16 m; the regional 10 cm orthophoto (taken obliquely: the roof is drawn 7 m east of
the walls, the west front shows) gives the roof plan: a hipped roof over the theatre (south 14 m), a flat terrace
over the north wing, a separate hipped roof over the east wing.

The fronts, from the open photos on Wikimedia Commons:
- east, on the port (trolvag 2012, CC BY-SA 3.0; and a historic photo, public domain): five bays, the
  middle one between paired pilasters with a French window, a glazed lunette above it under the cornice; round
  fanlights over the ground floor doors; the restaurant's long awning over a glazed dehors, two Canary palms;
- north (trolvag 2012, "Caffe Roma"): seven bays, three storeys: round-headed doors, round-headed windows on the
  first floor, square windows on the second, a lunette over the middle bay, the "Casa del Proletariato" plaque;
- west, the entrance of the cine-theatre (Juan Gutierrez Andres 2017, CC BY-SA 4.0): five bays, the middle one with
  the wooden door, a balcony window and a blind lunette; dentilled cornice, attic with sunk panels;
- the inside (the historic photo on the information panel, Juan Gutierrez Andres 2017, CC BY-SA 4.0): a long hall with three tiers of galleries on slender
  columns along both sides and the back, balustrades of small balusters, the stage behind a square proscenium with a
  painted frieze above it.
The south front, on the lane, is not in any open photo: drawn like the north one with fewer openings.
The contributor (GitHub francescofarris3-droid, December 2026) adds that the restaurant "da Andrea" is on the port
side and the cinema entrance on the opposite side.

Inside, walkable (collide decks): the foyer with the box office, the stalls (192 seats), the three galleries
reached by the stair in the north-west corner, the stage with its steps; the restaurant in the east wing and its
dehors. The shops of the north wing and the upper floors of the wings are closed.

Model frame: x east, y up, z south (yaw 0), origin at the middle of the footprint on the ground.
Run: .venv/bin/python assets/src/cavallera.py -> assets/models/cineteatro_cavallera/model.{glb,json}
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
from shapely.geometry import Point, Polygon, box as sbox
from trimesh.visual.material import PBRMaterial

sys.path.insert(0, str(Path(__file__).resolve().parent))
import library as L  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "assets" / "models" / "cineteatro_cavallera"
FONTS = Path("/usr/share/fonts/truetype/liberation")

# ------------------------------------------------------------------------------------------------- dimensions
CX, CZ = 3359.17, -413.80          # footprint centre (local x, z): DBGT EDIFC_89338, checked on the LiDAR
HX, HZ = 20.65, 10.20              # half sizes: 41.3 x 20.4 m
T = 0.6                            # outer walls
IX, IZ = HX - T, HZ - T            # inner faces: x +-20.05, z +-9.6
TOP = 14.0                         # top of the stone parapet (LiDAR: 14 m over the street)
FL = 0.25                          # ground floor (stalls, foyer, restaurant)
G = (3.4, 6.3, 9.2)                # the three galleries
CEIL = 12.3                        # flat ceiling of the hall
STAGE = 1.25                       # stage floor
PROS_X = 5.6                       # proscenium wall (west face, 0.5 thick); the stage behind it, to x = 12.4 (the
                                   # wall clears the windows of the bay at x = 4.9)
HALL_N = -3.4                      # hall: z -3.4 .. 9.6 (inner), the north wing beyond the wall at z -3.8 .. -3.4
BACK_X = -16.0                     # hall: x -16.0 .. 5.0; the foyer west of the wall at x -16.4 .. -16.0
GAL_D = 2.1                        # depth of a gallery
EAST_X = 12.75                     # restaurant: x 12.75 .. 20.05 (the wall behind the stage at 12.4 .. 12.75)

# the bands of the fronts, over the street (photos: string course under the first floor, sill course under the
# second, dentilled cornice, attic with sunk panels, coping)
PLINTH = 0.35
BAND1 = (4.95, 5.4)                # flat band, then a small cornice to 5.6
SILL1 = 6.5                        # first floor windows
BAND2 = (9.45, 9.7)                # sill course of the second floor
CORNICE = (12.25, 12.85)
ATTIC = 13.88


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


def tex_rubble(n=1024, metres=3.0, seed=7) -> Image.Image:
    """The fronts: roughly coursed rubble of the island's stone (photos: ochre, beige and grey blocks of very
    different sizes, wide light mortar joints, no plaster)."""
    rng = np.random.default_rng(seed)
    k = n / metres
    img = np.zeros((n, n, 3))
    mortar = np.array([176, 166, 146], float)
    img[:] = mortar
    palette = np.array([[188, 168, 128], [166, 158, 142], [178, 152, 112], [200, 188, 160], [146, 134, 114],
                        [184, 176, 156], [160, 142, 118], [204, 182, 138], [174, 170, 160]], float)
    grain = _fbm(n, seed)
    lab = np.full((n, n), -1, int)
    stones = []
    y = 0.0
    rows = []
    while y < metres - 0.12:
        h = rng.uniform(0.13, 0.3)
        rows.append([y, h]); y += h
    scale = metres / y
    yy = 0.0
    for r in rows:
        r[0] = yy; r[1] *= scale; yy += r[1]
    yy_grid, xx_grid = np.mgrid[0:n, 0:n] / k
    for (y0, h) in rows:
        x = rng.uniform(0, 0.4)
        start = x
        while x < start + metres - 0.1:
            w = rng.uniform(0.16, 0.6)
            if x + w > start + metres - 0.12:
                w = start + metres - x
            stones.append((x, y0, w, h, len(stones)))
            x += w
    img_draw = Image.new("I", (n, n), -1)
    d = ImageDraw.Draw(img_draw)
    for (x0, y0, w, h, i) in stones:
        j = 0.012 + rng.uniform(0, 0.012)       # half joint
        pts = []
        for (px, py) in ((x0 + j, y0 + j), (x0 + w - j, y0 + j), (x0 + w - j, y0 + h - j), (x0 + j, y0 + h - j)):
            pts.append((px + rng.uniform(-0.012, 0.012), py + rng.uniform(-0.01, 0.01)))
        for off in (-metres, 0.0, metres):
            d.polygon([((px + off) * k, py * k) for px, py in pts], fill=i)
    lab = np.array(img_draw)
    cols = palette[rng.integers(0, len(palette), len(stones))] * rng.uniform(0.9, 1.08, (len(stones), 1))
    inside = lab >= 0
    img[inside] = cols[lab[inside]]
    # each stone a little rounded: darker towards its edges
    dist = gaussian_filter(inside.astype(float), 2.2, mode="wrap")
    shade = 0.82 + 0.18 * dist
    img *= shade[..., None]
    img *= (1 + 0.07 * grain)[..., None]
    img += (_noise(n, 0.6, seed + 9) * 6)[..., None]
    grey = img.mean(axis=2, keepdims=True)
    img = grey + (img - grey) * 0.8                          # the photos: greyer than ochre
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def tex_ashlar(n=512, metres=1.5, seed=11) -> Image.Image:
    """Dressed stone of the pilasters, bands, cornices and window frames: lighter, squared blocks, thin joints."""
    rng = np.random.default_rng(seed)
    k = n / metres
    base = np.array([206, 190, 152], float)
    img = np.zeros((n, n, 3)) + base
    grain = _fbm(n, seed, sigmas=(0.8, 2.5, 8.0, 20.0))
    img *= (1 + 0.05 * grain)[..., None]
    pil = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(pil)
    joint = (168, 156, 128)
    rows = 5
    for r in range(rows):
        y = r * metres / rows
        d.line([(0, y * k), (n, y * k)], fill=joint, width=2)
        x = rng.uniform(0, 0.5)
        while x < metres:
            d.line([(x * k, y * k), (x * k, (y + metres / rows) * k)], fill=joint, width=2)
            x += rng.uniform(0.4, 0.75)
    a = np.array(pil).astype(float)
    tint = rng.uniform(0.94, 1.04, (rows, 1, 1))
    for r in range(rows):
        a[int(r * n / rows):int((r + 1) * n / rows)] *= tint[r]
    return _jpeg(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)))


def tex_tiles(n=512, metres=1.0, seed=3, colour=(178, 98, 62)) -> Image.Image:
    """Coppi (curved clay tiles) in rows: the hipped roofs."""
    rng = np.random.default_rng(seed)
    k = n / metres
    yy, xx = np.mgrid[0:n, 0:n] / k
    w, h = 0.125, 0.25
    col = np.floor(xx / w); u = (xx / w) - col
    row = np.floor(yy / h); v = (yy / h) - row
    prof = np.abs(np.cos(u * math.pi * 2)) ** 0.7           # alternate rows of channel and cover tiles
    lap = np.clip(v * 4, 0, 1) ** 0.5                        # the lower end of the tile above casts a shadow
    tint = rng.uniform(0.85, 1.1, (int(metres / h) + 2, int(metres / w) + 2))
    t = tint[row.astype(int), col.astype(int)]
    c = np.array(colour, float)[None, None, :] * (0.62 + 0.38 * prof)[..., None] * (0.75 + 0.25 * lap)[..., None]
    c *= t[..., None]
    c *= (1 + 0.06 * _fbm(n, seed))[..., None]
    return _jpeg(Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)))


def tex_boards(n=512, metres=2.0, seed=5, colour=(150, 98, 58)) -> Image.Image:
    """Wooden floor boards (stalls, galleries, stage), running along x."""
    rng = np.random.default_rng(seed)
    k = n / metres
    img = np.zeros((n, n, 3))
    bw = 0.12
    nrows = int(round(metres / bw))
    grain = gaussian_filter(np.random.default_rng(seed).standard_normal((n, n)), (0.6, 14), mode="wrap")
    grain = grain / grain.std()
    for r in range(nrows):
        y0, y1 = int(r * n / nrows), int((r + 1) * n / nrows)
        x = rng.uniform(0, metres)
        while x < 2 * metres:
            ln = rng.uniform(0.6, 1.4)
            tint = rng.uniform(0.82, 1.12)
            for off in (0, -metres):
                a0, a1 = int((x + off) * k), int((x + ln + off) * k)
                a0, a1 = max(a0, 0), min(a1, n)
                if a1 > a0:
                    img[y0:y1, a0:a1] = np.array(colour) * tint
                    img[y0:y1, max(a0, 0):max(a0, 0) + 1] *= 0.6
            x += ln
        img[y0:y0 + 1] *= 0.55
    img *= (1 + 0.08 * grain)[..., None]
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def tex_checker(n=512, metres=1.2, seed=13) -> Image.Image:
    """The foyer floor: white and dark grey marble squares set diagonally."""
    k = n / metres
    yy, xx = np.mgrid[0:n, 0:n] / k
    s = 0.3 * math.sqrt(2) / 2
    a = np.floor((xx + yy) / (2 * s)); b = np.floor((xx - yy) / (2 * s))
    dark = ((a + b) % 2 == 0)
    vein = np.abs(_noise(n, 3, seed) + 0.6 * _noise(n, 9, seed + 1))
    white = np.array([232, 228, 218], float) - 30 * np.exp(-vein * 3)[..., None]
    grey = np.array([88, 90, 94], float) + 26 * np.exp(-vein * 3)[..., None]
    img = np.where(dark[..., None], grey, white)
    fx = ((xx + yy) / (2 * s)) % 1; fy = ((xx - yy) / (2 * s)) % 1
    edge = (np.minimum(fx, 1 - fx) < 0.012) | (np.minimum(fy, 1 - fy) < 0.012)
    img[edge] *= 0.75
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def tex_frieze(w=1024, h=512) -> Image.Image:
    """The painted panel over the proscenium (historic photo: a painted scene in a frame, too blurred to read):
    painted drapery and garlands round a medallion with a lyre, in the colours of the period."""
    img = Image.new("RGB", (w, h), (196, 184, 150))
    d = ImageDraw.Draw(img)
    gold, dark, red, green, sky = (190, 150, 70), (96, 70, 40), (150, 40, 36), (88, 112, 60), (150, 178, 196)
    d.rectangle([24, 24, w - 24, h - 24], outline=gold, width=10)
    d.rectangle([44, 44, w - 44, h - 44], fill=sky)
    # drapery from the top corners
    for side in (-1, 1):
        x0 = w // 2 + side * (w // 2 - 44)
        pts = [(x0, 44), (w // 2 + side * 120, 44), (x0 + side * -40, 210), (x0, 330)]
        d.polygon(pts, fill=red)
        for i in range(6):
            d.line([(x0 + side * -i * 30, 44), (x0 + side * -(i * 12), 300 - i * 30)], fill=(120, 30, 28), width=4)
    # garlands
    for side in (-1, 1):
        for g in range(2):
            cx0 = w // 2 + side * (170 + g * 150)
            for t in np.linspace(0, math.pi, 22):
                x = cx0 + side * 75 * math.cos(t); y = 120 + 70 * math.sin(t)
                d.ellipse([x - 11, y - 9, x + 11, y + 9], fill=green)
                if int(t * 10) % 3 == 0:
                    d.ellipse([x - 5, y - 5, x + 5, y + 5], fill=(200, 90, 80))
    # medallion with a lyre
    cx, cy = w // 2, h // 2 + 10
    d.ellipse([cx - 120, cy - 150, cx + 120, cy + 150], fill=(226, 214, 180), outline=gold, width=12)
    d.arc([cx - 60, cy - 90, cx + 60, cy + 90], 120, 420, fill=dark, width=10)
    for i in range(5):
        d.line([(cx - 30 + i * 15, cy - 60), (cx - 30 + i * 15, cy + 60)], fill=dark, width=3)
    d.rectangle([cx - 50, cy + 60, cx + 50, cy + 78], fill=dark)
    d.rectangle([cx - 55, cy - 78, cx + 55, cy - 62], fill=dark)
    img = img.filter(ImageFilter.GaussianBlur(1.2))
    return _jpeg(img)


def tex_balusters(w=256, h=256) -> Image.Image:
    """A run of the gallery balustrade, 0.9 x 0.9 m (historic photo: small turned balusters between a moulded
    rail and a plinth), as an alpha mask."""
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    ivory, shade = (236, 228, 208, 255), (205, 194, 168, 255)
    d.rectangle([0, 0, w, 26], fill=ivory)                   # rail
    d.rectangle([0, 26, w, 32], fill=shade)
    d.rectangle([0, h - 34, w, h], fill=ivory)               # plinth
    d.rectangle([0, h - 40, w, h - 34], fill=shade)
    n = 4
    for i in range(n):
        cx = (i + 0.5) * w / n
        prof = [(0.0, 9), (0.08, 9), (0.12, 6), (0.3, 7), (0.55, 15), (0.72, 13), (0.82, 6), (0.9, 9), (1.0, 9)]
        top, bot = 32, h - 40
        left, right = [], []
        for t, r in prof:
            y = top + t * (bot - top)
            left.append((cx - r, y)); right.append((cx + r, y))
        d.polygon(left + right[::-1], fill=ivory)
        d.line([(cx + 4, top + 4), (cx + 4, bot - 4)], fill=shade, width=2)
    return img


def tex_frond(w=256, h=64) -> Image.Image:
    """A Canary palm frond (east photo): pinnate, stiff, the leaflets in a V along the rachis; alpha mask."""
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    rng = np.random.default_rng(21)
    for i in range(70):
        t = i / 70
        x = 6 + t * (w - 12)
        L_ = (h / 2 - 2) * (0.35 + 0.65 * math.sin(math.pi * min(1, t * 1.15)))
        for s in (-1, 1):
            g = (int(70 + rng.integers(0, 40)), int(104 + rng.integers(0, 40)), int(40 + rng.integers(0, 20)), 255)
            d.line([(x, h / 2), (x + L_ * 0.6, h / 2 + s * L_)], fill=g, width=2)
    d.line([(0, h / 2), (w, h / 2)], fill=(150, 140, 80, 255), width=3)
    return img


def tex_text(text, w, h, size, fg, bg, font="LiberationSerif-Bold.ttf", border=None, spacing=0):
    img = Image.new("RGB", (w, h), bg)
    d = ImageDraw.Draw(img)
    f = ImageFont.truetype(str(FONTS / font), size)
    lines = text.split("\n")
    boxes = [d.textbbox((0, 0), ln, font=f) for ln in lines]
    th = sum(b[3] - b[1] for b in boxes) + 10 * (len(lines) - 1)
    y = (h - th) / 2
    for ln, b in zip(lines, boxes):
        d.text(((w - (b[2] - b[0])) / 2 - b[0], y - b[1]), ln, font=f, fill=fg)
        y += b[3] - b[1] + 10
    if border:
        d.rectangle([4, 4, w - 5, h - 5], outline=border, width=6)
    return _jpeg(img, 90)


def tex_poster(title, sub, colours, seed) -> Image.Image:
    """A generic poster for the foyer frames (no real film)."""
    rng = np.random.default_rng(seed)
    w, h = 256, 384
    img = Image.new("RGB", (w, h), colours[0])
    d = ImageDraw.Draw(img)
    for i in range(6):
        r = rng.integers(30, 120)
        x, y = rng.integers(0, w), rng.integers(60, h - 100)
        d.ellipse([x - r, y - r, x + r, y + r], fill=colours[1 + i % (len(colours) - 1)])
    f = ImageFont.truetype(str(FONTS / "LiberationSans-Bold.ttf"), 34)
    g = ImageFont.truetype(str(FONTS / "LiberationSans-Regular.ttf"), 20)
    d.rectangle([0, h - 92, w, h], fill=(20, 20, 24))
    d.text((14, h - 86), title, font=f, fill=(240, 230, 200))
    d.text((14, h - 40), sub, font=g, fill=(200, 190, 160))
    return _jpeg(img)


# ------------------------------------------------------------------------------------------------- materials
def _m(name, rgb, rough=0.85, metal=0.0, tex=None, double=False, alpha=None, emissive=None):
    kw = dict(name=name, metallicFactor=metal, roughnessFactor=rough, doubleSided=double)
    if tex is not None:
        kw["baseColorTexture"] = tex
        kw["baseColorFactor"] = [255, 255, 255, 255]
    else:
        kw["baseColorFactor"] = [*rgb, 255 if alpha is None else alpha]
    if alpha is not None and tex is None:
        kw["alphaMode"] = "BLEND"
    if emissive is not None:
        kw["emissiveFactor"] = emissive
    return PBRMaterial(**kw)


# texture tile sizes (metres per repeat) for the planar UVs
TILE = {"stone": 3.0, "ashlar": 1.5, "tiles": 1.0, "tiles_grey": 1.0, "boards": 2.0, "stage_boards": 2.0,
        "marble": 1.2}


def materials() -> dict[str, PBRMaterial]:
    M = {
        "stone": _m("stone", None, 0.95, tex=tex_rubble()),
        "ashlar": _m("ashlar", None, 0.9, tex=tex_ashlar()),
        "tiles": _m("tiles", None, 0.85, tex=tex_tiles()),
        "tiles_grey": _m("tiles_grey", None, 0.9, tex=tex_tiles(seed=4, colour=(132, 112, 96))),
        "terrace": _m("terrace", (196, 192, 182), 0.9),
        "boards": _m("boards", None, 0.7, tex=tex_boards()),
        "stage_boards": _m("stage_boards", None, 0.75, tex=tex_boards(seed=6, colour=(92, 66, 46))),
        "marble": _m("marble", None, 0.35, tex=tex_checker()),
        "frieze": _m("frieze", None, 0.8, tex=tex_frieze()),
        "balusters": PBRMaterial(name="balusters", baseColorTexture=tex_balusters(), alphaMode="MASK", alphaCutoff=0.5,
                                 doubleSided=True, metallicFactor=0.0, roughnessFactor=0.7),
        "frond": PBRMaterial(name="frond", baseColorTexture=tex_frond(), alphaMode="MASK", alphaCutoff=0.5,
                             doubleSided=True, metallicFactor=0.0, roughnessFactor=0.8),
        "plaque_casa": _m("plaque_casa", None, 0.5, tex=tex_text("CASA DEL PROLETARIATO", 1024, 128, 72, (60, 56, 50),
                                                                  (232, 228, 218), border=(170, 160, 140))),
        "plaque_cine": _m("plaque_cine", None, 0.5, tex=tex_text("CINE TEATRO CAVALLERA", 1024, 128, 72, (60, 56, 50),
                                                                  (232, 228, 218), border=(170, 160, 140))),
        "awning_text": _m("awning_text", None, 0.9, double=True,
                          tex=tex_text("Ristorante da Andrea", 1024, 96, 64, (40, 70, 56), (233, 226, 204),
                                       font="LiberationSerif-BoldItalic.ttf")),
        "exit_sign": _m("exit_sign", None, 0.5, emissive=[0.1, 0.5, 0.2],
                        tex=tex_text("USCITA", 256, 96, 56, (255, 255, 255), (20, 140, 70), font="LiberationSans-Bold.ttf")),
        "poster_a": _m("poster_a", None, 0.6, tex=tex_poster("CINEMA", "Cine Teatro Cavallera", [(30, 60, 110), (200, 80, 60), (230, 190, 90)], 1)),
        "poster_b": _m("poster_b", None, 0.6, tex=tex_poster("TEATRO", "stagione di prosa", [(110, 30, 40), (230, 200, 150), (60, 40, 30)], 2)),
        "poster_c": _m("poster_c", None, 0.6, tex=tex_poster("CONCERTO", "banda musicale", [(30, 90, 70), (240, 220, 160), (20, 40, 60)], 3)),
        "door_grey": _m("door_grey", (150, 166, 174), 0.7),
        "door_brown": _m("door_brown", (112, 66, 36), 0.65),
        "window_wood": _m("window_wood", (104, 58, 36), 0.6),
        "louvre": _m("louvre", (128, 150, 166), 0.7),
        "shutter": _m("shutter", (96, 52, 32), 0.7),
        "glass_dark": _m("glass_dark", (40, 50, 58), 0.12, 0.3),
        "glass_clear": _m("glass_clear", (200, 215, 220), 0.05, 0.1, alpha=60, double=True),
        "curtain": _m("curtain", (226, 220, 206), 0.95),
        "iron": _m("iron", (40, 41, 43), 0.5, 0.5),
        "plaster": _m("plaster", (236, 228, 208), 0.9),
        "plaster_warm": _m("plaster_warm", (222, 206, 172), 0.9),
        "dado": _m("dado", (118, 34, 36), 0.7),
        "gold": _m("gold", (198, 160, 78), 0.35, 0.8),
        "velvet": _m("velvet", (142, 22, 28), 0.95, double=True),
        "velvet_dark": _m("velvet_dark", (30, 28, 30), 0.95, double=True),
        "wood_dark": _m("wood_dark", (74, 46, 28), 0.6),
        "screen": _m("screen", (238, 238, 234), 0.9),
        "black": _m("black", (18, 18, 20), 0.9),
        "lamp_light": PBRMaterial(name="lamp_light", baseColorFactor=[236, 232, 218, 255], metallicFactor=0.0, roughnessFactor=0.3),
        "brass": _m("brass", (176, 140, 70), 0.3, 0.85),
        "crystal": _m("crystal", (232, 238, 242), 0.08, 0.3),
        "cloth": _m("cloth", (244, 242, 236), 0.9),
        "chair_wood": _m("chair_wood", (122, 82, 50), 0.6),
        "counter": _m("counter", (86, 56, 34), 0.55),
        "counter_top": _m("counter_top", (216, 210, 196), 0.3),
        "bottle": _m("bottle", (46, 90, 58), 0.15, 0.2),
        "canvas": _m("canvas", (233, 226, 204), 0.9, double=True),
        "post": _m("post", (47, 51, 54), 0.5, 0.5),
        "terracotta": _m("terracotta", (178, 100, 66), 0.9),
        "soil": _m("soil", (74, 58, 44), 1.0),
        "palm_trunk": _m("palm_trunk", (128, 106, 78), 0.95),
        "leaves": L.MATERIALS["leaves"],
        "trunk": L.MATERIALS["trunk"],
        "foliage": _m("foliage", (70, 104, 52), 0.85),
        "white_chair": _m("white_chair", (232, 230, 224), 0.5),
        "sign_tickets": _m("sign_tickets", None, 0.6, tex=tex_text("BIGLIETTERIA", 512, 72, 44, (214, 180, 96), (40, 28, 22))),
        "menu": _m("menu", None, 0.8, tex=tex_text("Ristorante\nda Andrea\n\npesce del giorno\ntonno di Carloforte",
                                                    256, 384, 30, (238, 236, 228), (34, 40, 38),
                                                    font="LiberationSerif-Italic.ttf")),
    }
    return M


# ------------------------------------------------------------------------------------------------- builder
class B:
    """Meshes grouped by material, in the model frame. Textured materials get planar UVs (metres / TILE) along the
    face: walls (u along the wall, v up), floors and ceilings (x, z); a mesh can bring its own (metadata uv)."""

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

    def quad(self, mat, p0, p1, p2, p3, uv=None):
        """p0..p3 counter-clockwise seen from the side the face looks at"""
        q = trimesh.Trimesh(np.array([p0, p1, p2, p3], float), np.array([(0, 1, 2), (0, 2, 3)]), process=False)
        if uv is not None:
            q.metadata["uv"] = np.array(uv, float)
        self.add(mat, q)

    def mesh(self, mat, m: trimesh.Trimesh, matrix=None):
        if matrix is not None:
            m = m.copy(); m.apply_transform(matrix)
        self.add(mat, m)

    def save(self, path: Path, mats: dict) -> int:
        scene = trimesh.Scene()
        tris = 0
        for name, meshes in sorted(self.parts.items()):
            mat = mats[name]
            textured = getattr(mat, "baseColorTexture", None) is not None
            if textured:
                vs, fs, uvs, off = [], [], [], 0
                for mm in meshes:
                    if "uv" in mm.metadata:
                        v, f, uv = np.asarray(mm.vertices), np.asarray(mm.faces), np.asarray(mm.metadata["uv"], float)
                    else:
                        c = mm.copy(); c.unmerge_vertices()
                        v, f = np.asarray(c.vertices), np.asarray(c.faces)
                        uv = np.zeros((len(v), 2))
                        nrm = c.face_normals
                        tile = TILE.get(name, 1.0)
                        for k, n in enumerate(nrm):
                            i = f[k]; ax = int(np.argmax(np.abs(n)))
                            p = v[i]
                            if ax == 1:
                                uv[i] = p[:, [0, 2]]
                            elif ax == 0:
                                uv[i] = np.stack([p[:, 2] * -np.sign(n[0]), p[:, 1]], 1)
                            else:
                                uv[i] = np.stack([p[:, 0] * np.sign(n[2]), p[:, 1]], 1)
                        uv = uv / tile
                    vs.append(v); fs.append(f + off); uvs.append(uv); off += len(v)
                m = trimesh.Trimesh(np.vstack(vs), np.vstack(fs), process=False)
                m.visual = trimesh.visual.TextureVisuals(uv=np.vstack(uvs), material=mat)
            else:
                m = trimesh.util.concatenate(meshes)
                m.visual = trimesh.visual.TextureVisuals(uv=np.zeros((len(m.vertices), 2)), material=mat)
            scene.add_geometry(m, node_name=f"cavallera_{name}", geom_name=f"cavallera_{name}")
            tris += len(m.faces)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(scene.export(file_type="glb"))
        return tris


# ------------------------------------------------------------------------------------------------- fronts
# Each front in its own coordinates: u along the wall (N, S: u = x; W, E: u = z), y up, d out of the wall's outer
# face (d < 0 inside the wall). FMAT maps (u, y, d) to the model frame.
FMAT = {
    "N": np.array([[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, -1, -HZ], [0, 0, 0, 1]], float),
    "S": np.array([[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, HZ], [0, 0, 0, 1]], float),
    "W": np.array([[0, 0, -1, -HX], [0, 1, 0, 0], [1, 0, 0, 0], [0, 0, 0, 1]], float),
    "E": np.array([[0, 0, 1, HX], [0, 1, 0, 0], [1, 0, 0, 0], [0, 0, 0, 1]], float),
}
LENGTH = {"N": 2 * HX, "S": 2 * HX, "W": 2 * HZ, "E": 2 * HZ}


def fbox(b: B, mat, side, u0, u1, y0, y1, d0, d1):
    """a box given in a front's coordinates"""
    if u1 - u0 < 1e-4 or y1 - y0 < 1e-4 or d1 - d0 < 1e-4:
        return
    m = trimesh.creation.box((u1 - u0, y1 - y0, d1 - d0))
    m.apply_translation(((u0 + u1) / 2, (y0 + y1) / 2, (d0 + d1) / 2))
    b.mesh(mat, m, FMAT[side])


def fprism(b: B, mat, side, poly, d0, d1):
    """a polygon in a front's (u, y) plane, extruded from d0 to d1"""
    for p in getattr(poly, "geoms", [poly]):
        if p.area < 1e-5:
            continue
        m = trimesh.creation.extrude_polygon(p, d1 - d0)
        m.apply_translation((0, 0, d0))
        b.mesh(mat, m, FMAT[side])


def half_ring(uc, yc, r0, r1, n=14):
    pts = [(uc + r1 * math.cos(t), yc + r1 * math.sin(t)) for t in np.linspace(0, math.pi, n)]
    pts += [(uc + r0 * math.cos(t), yc + r0 * math.sin(t)) for t in np.linspace(math.pi, 0, n)]
    return Polygon(pts)


def half_disc(uc, yc, r, n=16):
    return Polygon([(uc + r * math.cos(t), yc + r * math.sin(t)) for t in np.linspace(0, math.pi, n)])


def wall_pieces(length, y0, y1, holes):
    """rectangles (u0, u1, ya, yb) covering u 0..length x y0..y1 minus the holes (u0, u1, ya, yb)"""
    us = sorted({0.0, length, *[h[0] for h in holes], *[h[1] for h in holes]})
    out = []
    for a, c in zip(us, us[1:]):
        if c - a < 1e-6:
            continue
        mid = (a + c) / 2
        cut = sorted((h[2], h[3]) for h in holes if h[0] < mid < h[1])
        y = y0
        for ya, yb in cut:
            if ya > y + 1e-6:
                out.append((a, c, y, ya))
            y = max(y, yb)
        if y < y1 - 1e-6:
            out.append((a, c, y, y1))
    return out


class Opening:
    """An opening in a front. kind: door_brown, door_grey, door_glass, window, french, lunette (glazed half moon),
    tympanum (window under a stone-filled arch), blind (no hole: a sunk panel), blind_arch (sunk lunette)."""

    def __init__(self, u, w, y0, yi, kind, arch=True, fan="glass", room="closed", railing=False, balcony=False,
                 open_=False, shutters=False):
        self.u, self.w, self.y0, self.yi, self.kind, self.arch = u, w, y0, yi, kind, arch
        self.fan, self.room, self.railing, self.balcony, self.open = fan, room, railing, balcony, open_
        self.shutters = shutters            # closed louvred shutters in the reveal (the brown ones of the west front)

    @property
    def r(self):
        return self.w / 2

    @property
    def top(self):
        return self.yi + (self.r if self.arch else 0.0)

    def hole(self, off):
        if self.kind in ("blind", "blind_arch"):
            return None
        return (off + self.u - self.w / 2, off + self.u + self.w / 2, self.y0, self.top)


def front(b: B, side, openings: list[Opening], pilasters: list[tuple[float, float]], lining="plaster"):
    """One front: rubble walls (with a plaster lining inside) around the openings, the dressed-stone plinth,
    pilasters, bands, frames, cornice and attic, and what fills each opening."""
    Lg = LENGTH[side]
    off = Lg / 2                              # u = 0 at the middle of the front; pieces in 0..Lg
    holes = [h for h in (o.hole(off) for o in openings) if h]
    y_bot = -1.0
    for (a, c, ya, yb) in wall_pieces(Lg, y_bot, ATTIC, holes):
        fbox(b, "stone", side, a - off, c - off, ya, yb, -0.45, 0.0)
        fbox(b, lining, side, a - off, c - off, ya, yb, -T, -0.45)
    for o in openings:
        if o.arch and o.kind not in ("blind", "blind_arch"):
            u0, u1 = o.u - o.w / 2, o.u + o.w / 2
            spandrel = sbox(u0, o.yi, u1, o.top).difference(half_disc(o.u, o.yi, o.r, 24))
            fprism(b, "stone", side, spandrel, -0.45, 0.0)
            fprism(b, lining, side, spandrel, -T, -0.45)
    # plinth, with gaps at the doors
    doors = [(o.u - o.w / 2, o.u + o.w / 2) for o in openings if o.y0 < PLINTH and o.kind not in ("blind", "blind_arch")]
    for (a, c, ya, yb) in wall_pieces(Lg, y_bot, PLINTH, [(d0 + off, d1 + off, y_bot, PLINTH) for d0, d1 in doors]):
        fbox(b, "ashlar", side, a - off, c - off, ya, yb, 0.0, 0.06)
    # bands and cornice (full length; at the corners they run past the end so neighbouring fronts meet)
    e = 0.45
    fbox(b, "ashlar", side, -off - 0.05, off + 0.05, BAND1[0], BAND1[1], 0.0, 0.05)
    fbox(b, "ashlar", side, -off - 0.15, off + 0.15, BAND1[1], BAND1[1] + 0.2, 0.0, 0.15)
    fbox(b, "ashlar", side, -off - 0.06, off + 0.06, BAND2[0], BAND2[1], 0.0, 0.06)
    fbox(b, "ashlar", side, -off - 0.06, off + 0.06, CORNICE[0], CORNICE[0] + 0.2, 0.0, 0.06)
    n = int(Lg / 0.3)
    for i in range(n):
        u = -off + (i + 0.5) * Lg / n
        fbox(b, "ashlar", side, u - 0.06, u + 0.06, CORNICE[0] + 0.02, CORNICE[0] + 0.2, 0.06, 0.16)
    fbox(b, "ashlar", side, -off - e, off + e, CORNICE[0] + 0.2, CORNICE[0] + 0.38, 0.0, 0.32)
    fbox(b, "ashlar", side, -off - e, off + e, CORNICE[0] + 0.38, CORNICE[1], 0.0, e)
    fbox(b, "ashlar", side, -off - 0.1, off + 0.1, ATTIC, ATTIC + 0.14, -T, 0.08)       # coping
    # pilasters (u0, u1): dressed stone from the plinth to the cornice, capital, and a block in the attic
    for (p0, p1) in pilasters:
        fbox(b, "ashlar", side, p0, p1, PLINTH, CORNICE[0], 0.0, 0.07)
        fbox(b, "ashlar", side, p0 - 0.06, p1 + 0.06, CORNICE[0] - 0.3, CORNICE[0], 0.0, 0.13)
        fbox(b, "ashlar", side, p0, p1, CORNICE[1], ATTIC, 0.0, 0.05)
    # the attic's sunk panels between the pilaster blocks: a moulded frame
    edges = sorted([-off] + [v for p in pilasters for v in p] + [off])
    for a, c in zip(edges[0::2], edges[1::2]):
        if c - a < 1.2:
            continue
        for (ua, ub, ya, yb) in ((a + 0.25, c - 0.25, 13.05, 13.13), (a + 0.25, c - 0.25, 13.6, 13.68),
                                 (a + 0.25, a + 0.33, 13.05, 13.68), (c - 0.33, c - 0.25, 13.05, 13.68)):
            fbox(b, "ashlar", side, ua, ub, ya, yb, 0.0, 0.035)
    for o in openings:
        fill(b, side, o)


def fill(b: B, side, o: Opening):
    """frames, sills, arches and the leaves or glass of one opening"""
    u0, u1, uc, w = o.u - o.w / 2, o.u + o.w / 2, o.u, o.w
    R = 0.26                                   # the reveal: leaves and frames this far behind the face
    if o.kind == "blind":
        fbox(b, "ashlar", side, u0 - 0.12, u1 + 0.12, o.y0 - 0.12, o.yi + 0.12, 0.0, 0.04)
        fbox(b, "stone", side, u0, u1, o.y0, o.yi, -0.06, 0.042)
        fbox(b, "ashlar", side, u0 - 0.2, u1 + 0.2, o.y0 - 0.22, o.y0 - 0.1, 0.0, 0.08)
        return
    if o.kind == "blind_arch":
        fprism(b, "ashlar", side, half_ring(uc, o.yi, o.r, o.r + 0.24), 0.0, 0.06)
        fprism(b, "ashlar", side, half_disc(uc, o.yi, o.r - 0.02), -0.05, 0.0)
        fbox(b, "ashlar", side, u0 - 0.3, u1 + 0.3, o.yi - 0.14, o.yi, 0.0, 0.08)
        return
    # dressed stone: jambs, arch ring with keystone, or a lintel
    if o.y0 > PLINTH + 0.05:
        fbox(b, "ashlar", side, u0 - 0.12, u1 + 0.12, o.y0 - 0.12, o.y0, 0.0, 0.09)     # sill
    fbox(b, "ashlar", side, u0 - 0.2, u0, max(o.y0, PLINTH), o.yi, 0.0, 0.035)
    fbox(b, "ashlar", side, u1, u1 + 0.2, max(o.y0, PLINTH), o.yi, 0.0, 0.035)
    if o.arch:
        fprism(b, "ashlar", side, half_ring(uc, o.yi, o.r, o.r + 0.24), 0.0, 0.045)
        fbox(b, "ashlar", side, uc - 0.13, uc + 0.13, o.top - 0.05, o.top + 0.3, 0.0, 0.075)   # keystone
        fbox(b, "ashlar", side, u0 - 0.24, u0 + 0.02, o.yi - 0.12, o.yi, 0.0, 0.06)          # imposts
        fbox(b, "ashlar", side, u1 - 0.02, u1 + 0.24, o.yi - 0.12, o.yi, 0.0, 0.06)
    else:
        fbox(b, "ashlar", side, u0 - 0.2, u1 + 0.2, o.yi, o.yi + 0.25, 0.0, 0.05)
    # what is behind the reveal
    y0, yi = o.y0, o.yi
    fr = 0.07
    if o.y0 < PLINTH:                                        # threshold: up to the floor inside if the door is open
        fbox(b, "ashlar", side, u0, u1, -0.6, FL if o.open else y0 + 0.02, -T, 0.03)
    if o.open:                                               # two leaves swung in against the reveal
        lw = w / 2
        for a0 in (u0, u1 - 0.05):
            if o.kind == "door_glass":
                for (ya, yb) in ((y0, y0 + 0.2), (yi - 0.07, yi)):
                    fbox(b, "post", side, a0, a0 + 0.05, ya, yb, -R - lw, -R)
                for (da, db) in ((-R - 0.07, -R), (-R - lw, -R - lw + 0.07)):
                    fbox(b, "post", side, a0, a0 + 0.05, y0, yi, da, db)
                fbox(b, "glass_dark", side, a0 + 0.015, a0 + 0.035, y0 + 0.2, yi - 0.07, -R - lw + 0.07, -R - 0.07)
            else:
                fbox(b, o.kind, side, a0, a0 + 0.05, y0, yi, -R - lw, -R)
                for (ya, yb) in ((y0 + 0.15, y0 + 1.1), (y0 + 1.25, yi - 0.15)):
                    for e in (a0 - 0.02, a0 + 0.05):
                        fbox(b, o.kind, side, e, e + 0.02, ya, yb, -R - lw + 0.1, -R - 0.1)
        fbox(b, "window_wood", side, u0, u1, yi - 0.035, yi + 0.035, -R - 0.06, -R)
    elif o.kind in ("door_brown", "door_grey"):
        mat = o.kind
        fbox(b, mat, side, u0, u1, y0, yi, -R - 0.06, -R)
        for k in (0, 1):                                     # two leaves with raised panels
            a = u0 + k * w / 2
            for (ya, yb) in ((y0 + 0.15, y0 + 1.1), (y0 + 1.25, yi - 0.15)):
                fbox(b, mat, side, a + 0.1, a + w / 2 - 0.1, ya, yb, -R, -R + 0.025)
        fbox(b, "iron", side, uc - 0.02, uc + 0.02, y0 + 1.0, y0 + 1.2, -R, -R + 0.06)
        fbox(b, "wood_dark", side, uc - 0.015, uc + 0.015, y0, yi, -R, -R + 0.01)
    elif o.kind in ("door_glass", "window", "french", "tympanum"):
        sash_y0 = y0 + (0.0 if o.kind in ("door_glass", "french") else 0.0)
        fbox(b, "glass_dark", side, u0, u1, sash_y0, yi, -R - 0.03, -R - 0.02)
        frame = "window_wood" if o.kind != "door_glass" else "post"
        for (a0, a1) in ((u0, u0 + fr), (u1 - fr, u1), (uc - fr / 2, uc + fr / 2)):
            fbox(b, frame, side, a0, a1, sash_y0, yi, -R - 0.06, -R)
        fbox(b, frame, side, u0, u1, yi - fr, yi, -R - 0.06, -R)
        fbox(b, frame, side, u0, u1, sash_y0, sash_y0 + (0.2 if o.kind in ("door_glass", "french") else fr), -R - 0.06, -R)
        if o.kind in ("window", "tympanum"):
            mid = sash_y0 + (yi - sash_y0) * 0.62
            fbox(b, frame, side, u0, u1, mid - 0.025, mid + 0.025, -R - 0.05, -R)
        if o.kind == "french":
            fbox(b, frame, side, u0, u1, yi - 0.55, yi - 0.5, -R - 0.05, -R)            # transom
        if o.room == "closed":                                                        # curtains inside
            fbox(b, "curtain", side, u0, u1, sash_y0, yi, -0.5, -0.48)
        if o.shutters:
            for (a0, a1) in ((u0, uc - 0.005), (uc + 0.005, u1)):
                fbox(b, "shutter", side, a0, a1, sash_y0, yi, -R + 0.005, -R + 0.03)
                for (ya, yb) in ((sash_y0 + 0.06, sash_y0 + 0.1), (yi - 0.1, yi - 0.06)):
                    fbox(b, "shutter", side, a0, a1, ya, yb, -R + 0.03, -R + 0.05)
                for yk in np.arange(sash_y0 + 0.16, yi - 0.12, 0.07):
                    fbox(b, "shutter", side, a0 + 0.05, a1 - 0.05, yk - 0.012, yk + 0.012, -R + 0.03, -R + 0.045)
    if o.arch:
        if o.kind == "tympanum" or o.fan == "stone":
            fprism(b, "ashlar", side, half_disc(uc, yi, o.r), -R - 0.02, -R + 0.02)
        elif o.fan == "louvre":
            lm = "shutter" if o.shutters else "louvre"
            fprism(b, lm, side, half_disc(uc, yi, o.r), -R - 0.03, -R)
            for k in range(1, int(o.r / 0.07)):
                yk = yi + k * 0.07
                hw = math.sqrt(max(o.r ** 2 - (yk - yi) ** 2, 0))
                fbox(b, lm, side, uc - hw, uc + hw, yk - 0.012, yk + 0.012, -R, -R + 0.03)
        else:
            fprism(b, "glass_dark", side, half_disc(uc, yi, o.r), -R - 0.03, -R - 0.02)
            for t in np.linspace(0, math.pi, 7)[1:-1]:                                # radial bars
                bar = trimesh.creation.box((o.r, 0.035, 0.04))
                bar.apply_translation((o.r / 2, 0, 0))
                bar.apply_transform(trimesh.transformations.rotation_matrix(t, [0, 0, 1]))
                bar.apply_translation((uc, yi, -R - 0.03))
                b.mesh("window_wood", bar, FMAT[side])
            ring = half_ring(uc, yi, o.r - 0.06, o.r, 16)
            fprism(b, "window_wood", side, ring, -R - 0.06, -R)
            fbox(b, "window_wood", side, u0, u1, yi - 0.035, yi + 0.035, -R - 0.06, -R)
            if o.room == "closed" and o.kind != "door_glass":
                fprism(b, "curtain", side, half_disc(uc, yi, o.r), -0.5, -0.48)
    if o.balcony:                                                                     # slab on corbels
        fbox(b, "ashlar", side, u0 - 0.35, u1 + 0.35, y0 - 0.16, y0, 0.0, 0.55)
        for uu in (u0 - 0.2, u1 + 0.2):
            fbox(b, "ashlar", side, uu - 0.08, uu + 0.08, y0 - 0.5, y0 - 0.16, 0.0, 0.45)
    if o.railing:
        d_out = 0.5 if o.balcony else 0.08
        ua, ub = (u0 - 0.3, u1 + 0.3) if o.balcony else (u0, u1)
        fbox(b, "iron", side, ua, ub, y0 + 0.95, y0 + 1.0, d_out - 0.03, d_out + 0.02)
        fbox(b, "iron", side, ua, ub, y0 + 0.08, y0 + 0.12, d_out - 0.03, d_out + 0.02)
        k = int((ub - ua) / 0.12)
        for i in range(k + 1):
            uu = ua + i * (ub - ua) / k
            fbox(b, "iron", side, uu - 0.012, uu + 0.012, y0, y0 + 1.0, d_out - 0.015, d_out + 0.01)
        if o.balcony:
            for uu in (ua, ub):
                fbox(b, "iron", side, uu - 0.02, uu + 0.02, y0 + 0.95, y0 + 1.0, 0.0, d_out)
                fbox(b, "iron", side, uu - 0.012, uu + 0.012, y0, y0 + 1.0, 0.0, 0.03)


def fronts(b: B):
    """The four fronts. Bays from the photos: north and south seven (the two end bays outside the pilasters at
    +-12.4 m), west and east five, the middle bay between paired pilasters with a lunette over its French window."""
    gf_i, ff_s, ff_i, sf_0, sf_1 = 2.95, SILL1, 7.95, 9.85, 11.0
    twin_ns = [(-1.78, -1.33), (1.33, 1.78)]
    twin_we = [(-1.68, -1.23), (1.23, 1.68)]

    def corners(side):
        Lh = LENGTH[side] / 2
        return [(-Lh - 0.07, -Lh + 0.9), (Lh - 0.9, Lh + 0.07)]

    # north, on the street (Caffe Roma photo): u = x
    N = []
    for u in (-16.3, 16.3):
        N.append(Opening(u, 1.2, 1.0, 2.9, "window", room="restaurant" if u > 0 else "closed"))
    N += [Opening(9.8, 1.5, 0.0, gf_i, "door_glass"), Opening(4.9, 1.5, 0.0, gf_i, "door_grey"),
          Opening(0.0, 1.9, 0.0, 3.0, "door_brown"), Opening(-4.9, 1.5, 0.0, gf_i, "door_glass"),
          Opening(-9.8, 1.5, 0.0, gf_i, "door_grey", fan="louvre")]
    for u in (-16.3, -9.8, -4.9, 4.9, 9.8, 16.3):
        N.append(Opening(u, 1.2, ff_s, ff_i, "window"))
        N.append(Opening(u, 1.15, sf_0, sf_1, "window", arch=False))
    N.append(Opening(0.0, 1.45, 5.75, 8.3, "french", arch=False, railing=True))
    N.append(Opening(0.0, 2.0, 9.75, 9.75, "blind_arch"))
    front(b, "N", N, corners("N") + [(-12.8, -12.0), (12.0, 12.8)] + twin_ns)
    # south, on the lane (no open photo: like the north front, the theatre's exits on the ground floor): u = x
    S = []
    for u in (-9.8, 0.0, 9.8):
        S.append(Opening(u, 1.4, 0.0, 2.3, "door_grey", fan="louvre"))
    for u in (-16.3, -4.9, 4.9, 16.3):
        S.append(Opening(u, 1.0, 1.3, 2.4, "window", room="hall" if -16 < u < PROS_X else
                         ("restaurant" if u > EAST_X else "closed")))
    for u in (-16.3, -9.8, -4.9, 0.0, 4.9, 9.8, 16.3):
        hall = -16.0 < u < PROS_X
        S.append(Opening(u, 1.2, ff_s, ff_i, "window", room="hall" if hall else "closed"))
        S.append(Opening(u, 1.15, sf_0, sf_1, "window", arch=False, room="hall" if hall else "closed"))
    front(b, "S", S, corners("S") + [(-12.8, -12.0), (12.0, 12.8)])
    # west, the entrance of the cine-theatre (Palazzo Cavallera.jpg): u = z, north to south
    W = [Opening(0.0, 1.9, 0.2, 3.1, "door_brown", room="foyer", open_=True),
         Opening(-4.05, 1.0, 1.3, 2.9, "window", fan="louvre"),
         Opening(4.05, 1.0, 1.3, 2.9, "window", fan="louvre", room="foyer"),
         Opening(-8.05, 1.0, 1.3, 2.9, "window", fan="louvre"), Opening(8.05, 1.2, 0.2, 2.9, "door_grey", fan="louvre"),
         Opening(0.0, 1.4, 5.75, 8.3, "french", arch=False, railing=True, balcony=True, shutters=True)]
    for u in (-8.05, -4.05, 4.05, 8.05):
        W.append(Opening(u, 1.1, ff_s, ff_i, "window", fan="louvre", shutters=True))
    W.append(Opening(-8.05, 1.0, sf_0, sf_1, "window", arch=False))
    for u in (-4.05, 4.05, 8.05):
        W.append(Opening(u, 1.1, sf_0, sf_1, "blind", arch=False))
    W.append(Opening(0.0, 1.9, 9.75, 9.75, "blind_arch"))
    front(b, "W", W, corners("W") + twin_we)
    # east, on the port (Cine Teatro Cavallera panoramio photo): u = z; the restaurant behind the ground floor
    E = [Opening(0.0, 1.9, 0.0, 3.45, "door_glass", room="restaurant", open_=True)]
    for u in (-8.05, -4.05, 4.05, 8.05):
        E.append(Opening(u, 1.0, 0.0, 3.45, "door_glass", room="restaurant"))
        E.append(Opening(u, 1.1, ff_s, 8.1, "tympanum"))
        E.append(Opening(u, 1.0, 10.0, 11.0, "window", arch=False))
    E.append(Opening(0.0, 1.4, 5.8, 8.2, "french", arch=False, railing=True))
    E.append(Opening(0.0, 1.9, 9.75, 9.75, "lunette"))
    front(b, "E", E, corners("E") + twin_we)
    # the middle bays' entablature between the paired pilasters (over the French windows)
    for side, tw in (("N", twin_ns), ("S", None), ("W", twin_we), ("E", twin_we)):
        if tw:
            fbox(b, "ashlar", side, tw[0][0] - 0.05, tw[1][1] + 0.05, 8.95, 9.4, 0.0, 0.11)
    # plaques: "Casa del Proletariato" over the north door, "Cine Teatro Cavallera" over the west door
    for side, mat, y in (("N", "plaque_casa", 4.32), ("W", "plaque_cine", 4.45)):
        plaque(b, side, mat, 0.0, y, 2.4, 0.3)


def plaque(b: B, side, mat, u, y, w, h, d=0.04):
    fbox(b, "ashlar", side, u - w / 2 - 0.05, u + w / 2 + 0.05, y - h / 2 - 0.05, y + h / 2 + 0.05, 0.0, d)
    p = [(u - w / 2, y - h / 2, d + 0.002), (u + w / 2, y - h / 2, d + 0.002), (u + w / 2, y + h / 2, d + 0.002),
         (u - w / 2, y + h / 2, d + 0.002)]
    q = trimesh.Trimesh(np.array(p), np.array([(0, 1, 2), (0, 2, 3)]), process=False)
    q.apply_transform(FMAT[side])
    # the transform may flip the winding: keep the face looking out of the wall
    out = FMAT[side][:3, :3] @ np.array([0, 0, 1.0])
    if np.dot(q.face_normals[0], out) < 0:
        q.invert()
    uv = np.array([(0, 0), (1, 0), (1, 1), (0, 1)], float)
    if side in ("N", "E"):                    # u runs to the viewer's left on these fronts
        uv[:, 0] = 1 - uv[:, 0]
    q.metadata["uv"] = uv
    b.add(mat, q)


# ------------------------------------------------------------------------------------------------- small parts
def tquad(b: B, mat, c, r, u, w, h, uv=((0, 0), (1, 0), (1, 1), (0, 1))):
    """a w x h quad centred at c, its right along r and its up along u: it looks along r x u"""
    c, r, u = (np.asarray(v, float) for v in (c, r, u))
    b.quad(mat, c - r * w / 2 - u * h / 2, c + r * w / 2 - u * h / 2, c + r * w / 2 + u * h / 2,
           c - r * w / 2 + u * h / 2, uv)


def rod(b: B, mat, p0, p1, r, n=6):
    b.add(mat, trimesh.creation.cylinder(radius=r, segment=[p0, p1], sections=n))


def ball(b: B, mat, c, r, sub=0):
    b.add(mat, trimesh.creation.icosphere(sub, r).apply_translation(c))


def bx(x0, x1, y0, y1, z0, z1):
    m = trimesh.creation.box((x1 - x0, y1 - y0, z1 - z0))
    m.apply_translation(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    return m


def facing(dx, dz):
    """the angle about y that turns +x to (dx, dz)"""
    return math.atan2(-dz, dx)


def placed(b: B, parts, x, y, z, ang=0.0):
    """meshes built facing +x, turned by ang about y and set at (x, y, z)"""
    M = trimesh.transformations.rotation_matrix(ang, [0, 1, 0])
    M[:3, 3] = (x, y, z)
    for mat, m in parts:
        b.mesh(mat, m, M)


def drape(b: B, mat, x, z0, z1, y0, y1, folds, depth):
    """a pleated curtain hanging in the plane x = const from z0 to z1"""
    n = folds * 2
    V = []
    for i, z in enumerate(np.linspace(z0, z1, n + 1)):
        xx = x + (depth if i % 2 else 0.0)
        V += [(xx, y0, z), (xx, y1, z)]
    F = []
    for i in range(n):
        a = 2 * i
        F += [(a, a + 2, a + 3), (a, a + 3, a + 1)]
    b.add(mat, trimesh.Trimesh(np.array(V), np.array(F), process=False))


def iwall(b: B, along, c0, c1, a0, a1, y0, y1, holes=(), mats=("plaster", "plaster"), frames=True):
    """an inner wall along x (from x a0 to a1, between z c0 and c1) or along z (from z a0 to a1, between x c0 and c1),
    two layers for the two faces (mats: the c0 side, the c1 side), holes (a0, a1, y0, y1) with wooden architraves"""
    cm = (c0 + c1) / 2
    hs = [(h[0] - a0, h[1] - a0, h[2], h[3]) for h in holes]
    for (p, q, ya, yb) in wall_pieces(a1 - a0, y0, y1, hs):
        for (k0, k1, mat) in ((c0, cm, mats[0]), (cm, c1, mats[1])):
            if along == "x":
                b.box(mat, a0 + p, a0 + q, ya, yb, k0, k1)
            else:
                b.box(mat, k0, k1, ya, yb, a0 + p, a0 + q)
    if frames:
        for (h0, h1, ya, yb) in holes:
            for (k0, k1) in ((c0 - 0.03, c0), (c1, c1 + 0.03)):
                for (p, q, ra, rb) in ((h0 - 0.12, h0, ya, yb + 0.12), (h1, h1 + 0.12, ya, yb + 0.12),
                                       (h0, h1, yb, yb + 0.12)):
                    if along == "x":
                        b.box("wood_dark", p, q, ra, rb, k0, k1)
                    else:
                        b.box("wood_dark", k0, k1, ra, rb, p, q)


# ------------------------------------------------------------------------------------------------- roofs
def roof_face(b: B, mat, pts, ea, eb, tile=1.0):
    """a roof plane (a convex polygon), the tiles' courses along the eave ea-eb"""
    P = np.array(pts, float)
    ea = np.asarray(ea, float)
    e = np.asarray(eb, float) - ea
    e /= np.linalg.norm(e)
    n = np.cross(P[1] - P[0], P[2] - P[0])
    n /= np.linalg.norm(n)
    s_ = np.cross(n, e)
    if s_[1] < 0:
        s_ = -s_
    uv = np.stack([(P - ea) @ e, (P - ea) @ s_], 1) / tile
    faces = [(0, i, i + 1) for i in range(1, len(P) - 1)]
    if n[1] < 0:
        faces = [(a, c, d) for a, d, c in faces]
    m = trimesh.Trimesh(P, np.array(faces), process=False)
    m.metadata["uv"] = uv
    b.add(mat, m)


def hip(b: B, mat, x0, x1, z0, z1, ye, yr, along="x"):
    """a hipped roof over the rectangle, eaves at ye, the ridge (along x or z) at yr, ridge and hip tiles"""
    A, B_, C, D = (x0, ye, z0), (x1, ye, z0), (x1, ye, z1), (x0, ye, z1)
    if along == "x":
        hw, zc = (z1 - z0) / 2, (z0 + z1) / 2
        ra, rb = (x0 + hw, yr, zc), (x1 - hw, yr, zc)
        faces = [((A, B_, rb, ra), A, B_), ((C, D, ra, rb), C, D), ((D, A, ra), D, A), ((B_, C, rb), B_, C)]
        ridges = [(ra, rb), (A, ra), (D, ra), (B_, rb), (C, rb)]
    else:
        hw, xc = (x1 - x0) / 2, (x0 + x1) / 2
        ra, rb = (xc, yr, z0 + hw), (xc, yr, z1 - hw)
        faces = [((A, B_, ra), A, B_), ((B_, C, rb, ra), B_, C), ((C, D, rb), C, D), ((D, A, ra, rb), D, A)]
        ridges = [(ra, rb), (A, ra), (B_, ra), (C, rb), (D, rb)]
    for pts, ea, eb in faces:
        roof_face(b, mat, pts, ea, eb)
    for p, q in ridges:
        rod(b, mat, p, q, 0.1, 6)


def roofs(b: B):
    """The orthophoto and the LiDAR: a hipped roof over the theatre (ridge 16 m), a flat terrace over the north wing
    with the head of the stair, a lower hipped roof of grey tiles over the east wing; all behind the parapet."""
    hip(b, "tiles", -IX - 0.25, 13.6, HALL_N - 0.4, IZ + 0.3, 13.5, 16.0, "x")
    hip(b, "tiles_grey", 13.6, IX + 0.35, -IZ - 0.3, IZ + 0.3, 13.5, 14.6, "z")
    b.box("terrace", -IX, 13.6, 13.3, 13.45, -IZ, HALL_N - 0.4)
    # the head of the stair and two chimneys, set back from the north front: the north photo shows nothing over
    # the parapet from the street
    b.box("plaster_warm", -2.0, 2.5, 13.45, 15.05, -6.6, -4.2)
    b.box("ashlar", -2.1, 2.6, 15.05, 15.15, -6.7, -4.1)
    b.box("door_grey", 2.5, 2.53, 13.45, 14.95, -5.9, -4.9)
    for x in (-9.0, 8.0):
        b.box("plaster_warm", x, x + 0.6, 13.45, 14.9, -6.0, -5.4)
        b.box("terracotta", x - 0.05, x + 0.65, 14.9, 15.0, -6.05, -5.35)


# ------------------------------------------------------------------------------------------------- inside
GN, GS, GB = HALL_N + GAL_D, IZ - GAL_D, BACK_X + GAL_D                  # gallery front edges: -1.3, 7.5, -13.9
RN, RS, RB = HALL_N + GAL_D / 2, IZ - GAL_D / 2, BACK_X + GAL_D / 2     # their second row, a step up
RISE = 0.3
DOOR_G = (-14.6, -13.2)          # the doors from the stair hall to the stalls and to each gallery
LEVELS = (FL,) + G
MIDS = tuple((LEVELS[k] + LEVELS[k + 1]) / 2 for k in range(3))        # the west landings of the stair
SX_W, SX_E, SX_1 = -18.6, -15.2, -12.6                                 # stair: flights between x -18.6 and -15.2
SZ_A, SZ_B = (-IZ, -7.0), (-6.4, -3.8)                                 # the two bands of flights, the spine between
APRON = PROS_X - 1.0
OPEN_Z, OPEN_TOP = (-0.8, 7.0), 7.6                                    # proscenium opening (over the stage, 1.25)
STEPS_Z = ((-0.6, 0.4), (5.8, 6.8))
CHAND = (-5.2, 3.1)                                                    # middle of the stalls


def gallery_columns():
    xs = [GB + i * (PROS_X - 0.4 - GB) / 6 for i in range(7)]
    return ([(x, GN + 0.15) for x in xs] + [(x, GS - 0.15) for x in xs] +
            [(GB + 0.15, GN + (GS - GN) * k / 3) for k in (1, 2)])


def floors(b: B):
    b.box("marble", -IX, -16.4, 0.0, FL, HALL_N, IZ)                     # foyer
    b.box("marble", -IX, SX_1, 0.0, FL, -IZ, -3.8)                       # stair hall
    b.box("boards", -16.4, PROS_X, 0.0, FL, HALL_N, IZ)                  # stalls
    b.box("plaster", SX_1, 12.4, 0.0, FL, -IZ, -3.8)                     # the shops of the north wing (closed)
    b.box("boards", EAST_X, IX, 0.0, FL, -IZ, IZ)                        # restaurant
    b.box("stage_boards", PROS_X + 0.5, 12.4, 0.0, STAGE, HALL_N, IZ)
    b.box("stage_boards", APRON, PROS_X + 0.5, 0.0, STAGE, *OPEN_Z)      # the apron, through the opening
    for za, zb in STEPS_Z:
        for i in range(4):
            b.box("stage_boards", APRON - 1.0 + 0.25 * i, APRON, 0.0, 0.45 + 0.2 * i, za, zb)
    b.box("wood_dark", APRON - 0.03, APRON, FL, STAGE - 0.05, *OPEN_Z)
    b.box("plaster", -IX, -16.4, 4.9, 5.05, HALL_N, IZ)                  # ceilings: foyer, restaurant, stair, hall
    b.box("plaster", EAST_X, IX, 4.9, 5.05, -IZ, IZ)
    b.box("plaster", -IX, SX_1, CEIL, CEIL + 0.15, -IZ, -3.8)
    b.box("plaster", BACK_X, PROS_X, CEIL, CEIL + 0.15, HALL_N, IZ)
    b.box("black", PROS_X + 0.5, 12.4, CEIL, CEIL + 0.15, HALL_N, IZ)


def partitions(b: B):
    holes = [(*DOOR_G, FL, 2.6)] + [(*DOOR_G, h, h + 2.3) for h in G]
    iwall(b, "x", -3.8, HALL_N, -IX, 12.4, 0.0, 13.5, holes, ("plaster", "plaster_warm"))
    iwall(b, "z", -16.4, BACK_X, HALL_N, IZ, 0.0, CEIL, [(-0.2, 1.2, FL, 2.6), (5.8, 7.2, FL, 2.6)],
          ("plaster_warm", "plaster_warm"))
    iwall(b, "z", PROS_X, PROS_X + 0.5, HALL_N, IZ, 0.0, 13.5, [(*OPEN_Z, STAGE, OPEN_TOP)], ("plaster_warm", "black"),
          frames=False)
    iwall(b, "z", 12.4, EAST_X, -IZ, IZ, 0.0, 13.5, [], ("black", "plaster"), frames=False)
    iwall(b, "z", -12.8, SX_1, -IZ, -3.8, 0.0, CEIL, [], ("plaster", "plaster"), frames=False)


def seat(b: B, x, y, z, ang, w=0.52):
    """a theatre seat in red velvet on a cast-iron standard, facing +x before turning"""
    placed(b, [("velvet", bx(-0.2, 0.22, 0.4, 0.5, -w / 2 + 0.03, w / 2 - 0.03)),
               ("velvet", bx(-0.27, -0.2, 0.45, 0.98, -w / 2 + 0.03, w / 2 - 0.03)),
               ("iron", bx(-0.27, 0.2, 0.0, 0.62, -w / 2, -w / 2 + 0.03))], x, y, z, ang)


def hall(b: B):
    """The stalls: 16 rows of 12 seats with a middle aisle, a red dado, the cornice, the ceiling's gilt panel with
    the rosette and the chandelier."""
    pitch = 3.4 / 6
    for k in range(16):
        for z0 in (-0.9, 3.7):
            for i in range(6):
                seat(b, 2.6 - 0.9 * k, FL, z0 + (i + 0.5) * pitch, 0.0, pitch)
    d = 1.2
    for (x0, x1) in ((BACK_X, DOOR_G[0] - 0.12), (DOOR_G[1] + 0.12, PROS_X)):
        b.box("dado", x0, x1, FL, d, HALL_N, HALL_N + 0.03)
    for (x0, x1) in ((BACK_X, -10.5), (-9.1, -0.7), (0.7, PROS_X)):
        b.box("dado", x0, x1, FL, d, IZ - 0.03, IZ)
    for (z0, z1) in ((HALL_N, -0.32), (1.32, 5.68), (7.32, IZ)):
        b.box("dado", BACK_X, BACK_X + 0.03, FL, d, z0, z1)
    for (z0, z1) in ((HALL_N, OPEN_Z[0] - 0.3), (OPEN_Z[1] + 0.3, IZ)):
        b.box("dado", PROS_X - 0.03, PROS_X, FL, d, z0, z1)
    for (x0, x1, z0, z1) in ((BACK_X, PROS_X, HALL_N, HALL_N + 0.3), (BACK_X, PROS_X, IZ - 0.3, IZ),
                             (BACK_X, BACK_X + 0.3, HALL_N, IZ), (PROS_X - 0.3, PROS_X, HALL_N, IZ)):
        b.box("plaster_warm", x0, x1, CEIL - 0.3, CEIL, z0, z1)                       # cornice
    cx, cz = CHAND
    for (w, dz) in ((7.0, 3.2), (6.4, 2.6)):                                          # gilt frames
        for (x0, x1, z0, z1) in ((cx - w, cx + w, cz - dz, cz - dz + 0.12), (cx - w, cx + w, cz + dz - 0.12, cz + dz),
                                 (cx - w, cx - w + 0.12, cz - dz, cz + dz), (cx + w - 0.12, cx + w, cz - dz, cz + dz)):
            b.box("gold", x0, x1, CEIL - 0.05, CEIL, z0, z1)
    b.box("plaster_warm", cx - 6.4, cx + 6.4, CEIL - 0.02, CEIL, cz - 2.6, cz + 2.6)
    rod(b, "gold", (cx, CEIL - 0.08, cz), (cx, CEIL, cz), 0.75, 24)                    # rosette
    chandelier(b, cx, cz, CEIL - 0.08, 10.5)
    # exit signs over the doors to the foyer
    for z in (0.5, 6.5):
        tquad(b, "exit_sign", (BACK_X + 0.035, 2.85, z), (0, 0, -1), (0, 1, 0), 0.5, 0.18)


def chandelier(b: B, x, z, top, y):
    rod(b, "brass", (x, top, z), (x, y + 0.5, z), 0.02, 5)
    b.add("brass", L.lathe([(0.02, y - 0.4), (0.12, y - 0.25), (0.18, y), (0.1, y + 0.25), (0.05, y + 0.5)],
                           seg=12).apply_translation((x, 0, z)))
    for (r, yy, n) in ((0.85, y, 12), (0.5, y + 0.32, 8)):
        pts = [(x + r * math.cos(2 * math.pi * i / n), yy, z + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
        for i, p in enumerate(pts):
            rod(b, "brass", p, pts[(i + 1) % n], 0.016, 4)
            rod(b, "brass", (x, yy - 0.12, z), p, 0.012, 4)
            rod(b, "brass", p, (p[0], yy + 0.08, p[2]), 0.025, 6)                 # candle cup
            ball(b, "lamp_light", (p[0], yy + 0.15, p[2]), 0.06)
            b.add("crystal", trimesh.creation.icosphere(0, 0.035).apply_scale((1, 2.4, 1))
                  .apply_translation((p[0], yy - 0.12, p[2])))


def galleries(b: B):
    """Three tiers of galleries round the hall (historic photo): wooden floors in two rows, the second a step up;
    ivory fronts with gilt mouldings, the balustrade of small balusters with a velvet rail, slender cast-iron columns
    in front from the floor to the ceiling, wall lamps on the fronts; the seats."""
    for h in G:
        for (x0, x1, z0, z1) in ((BACK_X, PROS_X, HALL_N, GN), (BACK_X, PROS_X, GS, IZ), (BACK_X, GB, GN, GS)):
            b.box("plaster", x0, x1, h - 0.32, h - 0.04, z0, z1)
            b.box("boards", x0, x1, h - 0.04, h, z0, z1)
        b.box("boards", BACK_X, PROS_X, h, h + RISE, HALL_N, RN)
        b.box("boards", BACK_X, PROS_X, h, h + RISE, RS, IZ)
        b.box("boards", BACK_X, RB, h, h + RISE, RN, RS)
        n_run = (PROS_X - GB) / 0.9
        n_back = (GS - GN) / 0.9
        # north and south fronts
        for (zf, s) in ((GN, 1), (GS, -1)):
            za, zb = sorted((zf, zf + s * 0.06))
            b.box("plaster_warm", GB, PROS_X, h - 0.55, h + 0.1, za, zb)
            zc0, zc1 = sorted((zf + s * 0.06, zf + s * 0.09))
            b.box("gold", GB, PROS_X, h - 0.55, h - 0.5, zc0, zc1)
            b.box("gold", GB, PROS_X, h + 0.04, h + 0.1, zc0, zc1)
            tquad(b, "balusters", ((GB + PROS_X) / 2, h + 0.1 + 0.425, zf + s * 0.03), (1, 0, 0), (0, 1, 0),
                  PROS_X - GB, 0.85, ((0, 0), (n_run, 0), (n_run, 1), (0, 1)))
            zr0, zr1 = sorted((zf - s * 0.06, zf + s * 0.12))
            b.box("velvet", GB, PROS_X, h + 0.95, h + 1.03, zr0, zr1)
        # the back front
        b.box("plaster_warm", GB, GB + 0.06, h - 0.55, h + 0.1, GN, GS)
        for (ya, yb) in ((h - 0.55, h - 0.5), (h + 0.04, h + 0.1)):
            b.box("gold", GB + 0.06, GB + 0.09, ya, yb, GN, GS)
        tquad(b, "balusters", (GB + 0.03, h + 0.1 + 0.425, (GN + GS) / 2), (0, 0, 1), (0, 1, 0), GS - GN, 0.85,
              ((0, 0), (n_back, 0), (n_back, 1), (0, 1)))
        b.box("velvet", GB - 0.06, GB + 0.12, h + 0.95, h + 1.03, GN, GS)
        # seats: two rows on each side, facing the middle of the hall; the back rows facing the stage
        n = int((PROS_X - 0.3 - (GB + 0.4)) / 0.55)
        for i in range(n):
            x = GB + 0.4 + (i + 0.5) * 0.55
            seat(b, x, h, GN - 0.5, facing(0, 1))
            seat(b, x, h, GS + 0.5, facing(0, -1))
            if x > DOOR_G[1] + 0.4:
                seat(b, x, h + RISE, RN - 0.5, facing(0, 1))
            seat(b, x, h + RISE, RS + 0.5, facing(0, -1))
        m = int((GS - GN - 0.8) / 0.55)
        for i in range(m):
            z = GN + 0.4 + (i + 0.5) * 0.55
            seat(b, GB - 0.5, h, z, 0.0)
            seat(b, RB - 0.5, h + RISE, z, 0.0)
    for (x, z) in gallery_columns():
        rod(b, "iron", (x, FL, z), (x, CEIL - 0.3, z), 0.06, 8)
        b.box("gold", x - 0.1, x + 0.1, FL, FL + 0.14, z - 0.1, z + 0.1)
        for y in [h - 0.32 for h in G] + [CEIL - 0.3]:
            b.box("gold", x - 0.12, x + 0.12, y - 0.12, y, z - 0.12, z + 0.12)          # capitals
        for h in G:                                                                   # a lamp on each
            if abs(z - GN - 0.15) < 0.01 or abs(z - GS + 0.15) < 0.01 or abs(x - GB - 0.15) < 0.01:
                rod(b, "brass", (x, h + 1.25, z), (x, h + 1.45, z), 0.03, 5)
                ball(b, "lamp_light", (x, h + 1.53, z), 0.075, 1)


def proscenium(b: B):
    """The square proscenium (historic photo): a gilt frame round the opening, the painted frieze over it; the red
    curtain drawn to the sides under its valance; behind it black masking, the cinema screen, footlights."""
    z0, z1 = OPEN_Z
    xf = PROS_X
    b.box("gold", xf - 0.08, xf, STAGE, OPEN_TOP + 0.3, z0 - 0.3, z0)
    b.box("gold", xf - 0.08, xf, STAGE, OPEN_TOP + 0.3, z1, z1 + 0.3)
    b.box("gold", xf - 0.08, xf, OPEN_TOP, OPEN_TOP + 0.3, z0 - 0.3, z1 + 0.3)
    fy0, fy1 = OPEN_TOP + 0.55, OPEN_TOP + 3.05
    tquad(b, "frieze", (xf - 0.012, (fy0 + fy1) / 2, (z0 + z1) / 2), (0, 0, 1), (0, 1, 0), z1 - z0, fy1 - fy0)
    for (ya, yb, za, zb) in ((fy0 - 0.15, fy0, z0 - 0.15, z1 + 0.15), (fy1, fy1 + 0.15, z0 - 0.15, z1 + 0.15),
                             (fy0, fy1, z0 - 0.15, z0), (fy0, fy1, z1, z1 + 0.15)):
        b.box("gold", xf - 0.06, xf, ya, yb, za, zb)
    xc = xf + 0.6
    drape(b, "velvet", xc, z0, z0 + 1.2, STAGE, OPEN_TOP, 8, 0.16)
    drape(b, "velvet", xc, z1 - 1.2, z1, STAGE, OPEN_TOP, 8, 0.16)
    for (za, zb) in ((z0, z0 + 1.2), (z1 - 1.2, z1)):
        b.box("gold", xc - 0.05, xc + 0.25, 3.2, 3.3, za, zb)
    drape(b, "velvet", xf + 0.52, z0 - 0.1, z1 + 0.1, OPEN_TOP - 0.85, OPEN_TOP + 0.05, 30, 0.08)
    b.box("gold", xf + 0.5, xf + 0.62, OPEN_TOP - 0.9, OPEN_TOP - 0.83, z0 - 0.1, z1 + 0.1)
    for x in (8.2, 10.2):
        drape(b, "velvet_dark", x, z0 - 0.6, z0 + 0.4, STAGE, OPEN_TOP + 0.6, 4, 0.12)
        drape(b, "velvet_dark", x, z1 - 0.4, z1 + 0.6, STAGE, OPEN_TOP + 0.6, 4, 0.12)
        drape(b, "velvet_dark", x - 0.2, z0 - 0.6, z1 + 0.6, OPEN_TOP - 0.7, OPEN_TOP + 0.8, 16, 0.06)
    b.box("black", 11.9, 12.0, 1.9, 6.4, z0 + 0.4, z1 - 0.4)
    b.box("screen", 11.86, 11.9, 2.2, 6.1, z0 + 0.7, z1 - 0.7)
    b.box("brass", APRON + 0.02, APRON + 0.1, STAGE, STAGE + 0.1, z0 + 0.2, z1 - 0.2)
    b.box("lamp_light", APRON + 0.1, APRON + 0.13, STAGE, STAGE + 0.06, z0 + 0.2, z1 - 0.2)


def foyer(b: B):
    """The foyer behind the west door: marble floor, the box office in the corner, posters, a lamp, a bench."""
    x0, x1, z0, z1 = -IX, -17.8, HALL_N, -1.9
    b.box("wood_dark", x0, x1, FL, 1.1, z1 - 0.1, z1)
    b.box("counter_top", x0, x1 + 0.05, 1.1, 1.15, z1 - 0.25, z1 + 0.05)
    b.box("wood_dark", x1 - 0.1, x1, FL, 2.6, z0, z1)
    b.box("glass_clear", x0, x1 - 0.1, 1.15, 2.3, z1 - 0.07, z1 - 0.03)
    for x in (x0 + 0.75, x0 + 1.5):
        b.box("wood_dark", x - 0.025, x + 0.025, 1.15, 2.3, z1 - 0.1, z1)
    b.box("wood_dark", x0, x1, 2.3, 2.6, z1 - 0.1, z1)
    b.box("wood_dark", x0, x1, 2.6, 2.66, z0, z1 + 0.05)
    tquad(b, "sign_tickets", ((x0 + x1) / 2, 2.45, z1 + 0.005), (1, 0, 0), (0, 1, 0), 1.9, 0.26)
    for (z, mat) in ((-1.8, "poster_b"), (3.5, "poster_a"), (8.4, "poster_c")):
        b.box("gold", -16.44, -16.4, 1.1, 2.4, z - 0.45, z + 0.45)
        tquad(b, mat, (-16.445, 1.75, z), (0, 0, 1), (0, 1, 0), 0.8, 1.2)
    tquad(b, "exit_sign", (-IX + 0.01, 4.4, 0.0), (0, 0, -1), (0, 1, 0), 0.6, 0.22)
    rod(b, "brass", (-18.2, 4.9, 3.1), (-18.2, 4.35, 3.1), 0.012, 4)
    ball(b, "lamp_light", (-18.2, 4.2, 3.1), 0.17, 1)
    b.box("wood_dark", -19.7, -17.3, 0.42 + FL, 0.47 + FL, 9.05, 9.5)
    for x in (-19.5, -17.5):
        b.box("iron", x - 0.03, x + 0.03, FL, 0.42 + FL, 9.1, 9.45)


def flight(b: B, xa, xb, ya, yb, z0, z1, solid=False):
    n = max(1, round(abs(yb - ya) / 0.175))
    rise, run = (yb - ya) / n, (xb - xa) / n
    for i in range(n):
        xs = sorted((xa + run * i, xa + run * (i + 1)))
        top = ya + rise * (i + 1)
        b.box("ashlar", xs[0], xs[1], 0.0 if solid else top - rise - 0.3, top, z0, z1)


def stair(b: B):
    """The stair to the galleries in the north-west corner: flights of stone steps west and back east between the
    landings, a spine wall between them; at each gallery a door into the hall."""
    for k in range(3):
        flight(b, SX_E, SX_W, LEVELS[k], MIDS[k], *SZ_A, solid=k == 0)
        flight(b, SX_W, SX_E, MIDS[k], LEVELS[k + 1], *SZ_B, solid=k == 0)
        b.box("ashlar", -IX, SX_W, 0.0 if k == 0 else MIDS[k] - 0.25, MIDS[k], -IZ, -3.8)
        b.box("ashlar", SX_E, SX_1, LEVELS[k + 1] - 0.25, LEVELS[k + 1], -IZ, -3.8)
        b.box("ashlar", *DOOR_G, LEVELS[k + 1] - 0.25, LEVELS[k + 1], -3.8, HALL_N)
        for z in (SZ_A[0] + 0.07, SZ_A[1] - 0.07):
            rod(b, "wood_dark", (SX_E, LEVELS[k] + 0.9, z), (SX_W, MIDS[k] + 0.9, z), 0.03, 6)
        for z in (SZ_B[0] + 0.07, SZ_B[1] - 0.07):
            rod(b, "wood_dark", (SX_W, MIDS[k] + 0.9, z), (SX_E, LEVELS[k + 1] + 0.9, z), 0.03, 6)
    b.box("plaster", SX_W, SX_E, 0.0, CEIL, SZ_A[1], SZ_B[0])
    x = SX_E - 0.05                                                       # the guard at the top, over the last flight
    b.box("iron", x - 0.03, x + 0.03, G[2] + 0.95, G[2] + 1.0, *SZ_A)
    for z in np.arange(SZ_A[0] + 0.1, SZ_A[1], 0.12):
        b.box("iron", x - 0.01, x + 0.01, G[2], G[2] + 0.95, z - 0.01, z + 0.01)
    tquad(b, "exit_sign", ((DOOR_G[0] + DOOR_G[1]) / 2, 2.88, HALL_N + 0.035), (1, 0, 0), (0, 1, 0), 0.5, 0.18)
    rod(b, "brass", (-13.9, CEIL, -6.7), (-13.9, CEIL - 0.3, -6.7), 0.012, 4)
    ball(b, "lamp_light", (-13.9, CEIL - 0.45, -6.7), 0.18, 1)


def chair(b: B, x, y, z, ang, mat="chair_wood"):
    parts = [(mat, bx(-0.21, 0.21, 0.43, 0.47, -0.21, 0.21)), (mat, bx(-0.23, -0.19, 0.47, 0.95, -0.2, 0.2))]
    for (lx, lz) in ((-0.19, -0.19), (-0.19, 0.19), (0.19, -0.19), (0.19, 0.19)):
        parts.append((mat, bx(lx - 0.02, lx + 0.02, 0.0, 0.43, lz - 0.02, lz + 0.02)))
    placed(b, parts, x, y, z, ang)


def table(b: B, x, z, y0=FL, s=0.8, sides=(0, 1, 2, 3), chair_mat="chair_wood"):
    b.box("cloth", x - s / 2 - 0.04, x + s / 2 + 0.04, y0 + 0.74, y0 + 0.78, z - s / 2 - 0.04, z + s / 2 + 0.04)
    e = s / 2 + 0.04
    for (ax0, ax1, az0, az1) in ((x - e, x + e, z - e, z - e + 0.01), (x - e, x + e, z + e - 0.01, z + e),
                                 (x - e, x - e + 0.01, z - e, z + e), (x + e - 0.01, x + e, z - e, z + e)):
        b.box("cloth", ax0, ax1, y0 + 0.56, y0 + 0.78, az0, az1)
    b.box("wood_dark", x - 0.3, x + 0.3, y0 + 0.08, y0 + 0.11, z - 0.03, z + 0.03)
    b.box("wood_dark", x - 0.03, x + 0.03, y0 + 0.08, y0 + 0.11, z - 0.3, z + 0.3)
    b.box("wood_dark", x - 0.04, x + 0.04, y0, y0 + 0.74, z - 0.04, z + 0.04)
    for k in sides:
        a = k * math.pi / 2
        dx, dz = math.cos(a), math.sin(a)
        chair(b, x + dx * (s / 2 + 0.22), y0, z + dz * (s / 2 + 0.22), facing(-dx, -dz), chair_mat)


def pendant(b: B, x, z, top, y):
    rod(b, "black", (x, top, z), (x, y, z), 0.008, 4)
    b.add("brass", L.lathe([(0.24, y - 0.22), (0.2, y - 0.16), (0.08, y - 0.04), (0.03, y)], seg=12,
                           cap_bottom=False).apply_translation((x, 0, z)))
    ball(b, "lamp_light", (x, y - 0.17, z), 0.07, 1)


RESTAURANT_TABLES = [(x, z) for x in (14.7, 16.75, 18.8) for z in (-4.9, -2.6, 2.6, 4.9, 7.2)]


def restaurant(b: B):
    """The restaurant in the east wing, behind the five glazed doors on the port: wooden dado, the bar along the
    north wall with its shelves of bottles, tables laid with white cloths, pendant lamps."""
    for (z0, z1) in ((-IZ, -8.55), (-7.55, -4.55), (-3.55, -0.95), (0.95, 3.55), (4.55, 7.55), (8.55, IZ)):
        b.box("counter", IX - 0.03, IX, FL, 0.95, z0, z1)
    for (z0, z1) in ((-IZ, 5.0), (6.1, IZ)):
        b.box("counter", EAST_X, EAST_X + 0.03, FL, 0.95, z0, z1)
    for zf in (-IZ, IZ - 0.03):
        b.box("counter", EAST_X, 15.5, FL, 0.95, zf, zf + 0.03)
        b.box("counter", 17.1, IX, FL, 0.95, zf, zf + 0.03)
    b.box("door_brown", EAST_X, EAST_X + 0.05, FL, 2.4, 5.1, 6.0)                 # kitchen door
    b.box("wood_dark", EAST_X, EAST_X + 0.07, 2.4, 2.52, 5.0, 6.1)
    b.box("counter", 14.2, 18.6, FL, 1.08, -7.6, -7.0)                           # the bar
    b.box("counter_top", 14.15, 18.65, 1.08, 1.13, -7.65, -6.92)
    b.box("brass", 14.2, 18.6, 0.35, 0.39, -6.96, -6.92)
    b.box("counter", 14.0, 18.8, FL, 1.0, -IZ, -9.0)
    b.box("counter_top", 14.0, 18.8, 1.0, 1.03, -IZ, -8.98)
    b.box("brass", 15.0, 15.7, 1.03, 1.45, -9.5, -9.1)                           # coffee machine
    b.box("glass_dark", 14.0, 18.8, 1.5, 2.7, -IZ, -IZ + 0.02)                   # mirror
    for y in (1.55, 2.05, 2.55):
        b.box("counter", 14.0, 18.8, y - 0.04, y, -IZ, -IZ + 0.25)
        for i, x in enumerate(np.arange(14.15, 18.7, 0.17)):
            if y == 1.55 and 14.9 < x < 15.8:
                continue
            rod(b, "bottle", (x, y, -IZ + 0.13), (x, y + 0.26 + 0.05 * ((i * 7) % 3), -IZ + 0.13), 0.034, 6)
    for x in np.arange(14.8, 18.3, 0.8):                                          # bar stools
        rod(b, "iron", (x, FL, -6.55), (x, FL + 0.74, -6.55), 0.025, 5)
        rod(b, "counter", (x, FL + 0.74, -6.55), (x, FL + 0.8, -6.55), 0.18, 10)
    for (x, z) in RESTAURANT_TABLES:
        table(b, x, z)
        pendant(b, x, z, 4.9, 3.3)
    tquad(b, "menu", (EAST_X + 0.02, 1.9, 2.6), (0, 0, -1), (0, 1, 0), 0.6, 0.9)    # the day's menu on the wall


# ------------------------------------------------------------------------------------------------- outside
DX0, DX1, DZ = HX, HX + 3.9, 12.0          # the dehors on the port side: x 20.65 .. 24.55, z -12 .. 12
DEHORS_TABLES = [(x, z) for x in (21.75, 23.45) for z in (-10.6, -8.2, -5.8, -3.4, 3.4, 5.8, 8.2, 10.6)]
PALMS = [(25.4, 7.2, 9.2, 3), (25.4, -6.4, 8.6, 4)]                     # x, z, trunk height (crowns up to the
                                                                         # cornice in the east photo), seed
TOPIARY = [(v - CX, -429.5 - CZ) for v in (3340.0, 3346.0, 3351.0, 3354.5, 3360.5)]
WALL_LANTERNS = [("E", 6.2, 4.9), ("E", -5.8, 4.9), ("N", 7.0, 4.3), ("W", -2.5, 4.3), ("S", -18.5, 4.3)]


def dehors(b: B):
    """The restaurant's dehors under the awning (east photo): a wooden deck, glass screens on dark posts with the
    way in at the middle door, the canvas awning sloping from the wall with "Ristorante da Andrea" on its valance;
    tables with white cloths and white chairs; two lamps under the awning, a menu board at the way in."""
    b.box("boards", DX0, DX1 + 0.05, 0.0, 0.1, -DZ, DZ)
    posts = [-DZ, -9.0, -6.0, -3.0, -1.2, 1.2, 3.0, 6.0, 9.0, DZ]
    for z in posts:
        b.box("post", DX1 - 0.05, DX1 + 0.05, 0.1, 2.55, z - 0.05, z + 0.05)
    for z in (-DZ, DZ):
        for x in (DX0 + 1.3, DX0 + 2.6):
            b.box("post", x - 0.04, x + 0.04, 0.1, 3.35 - 0.8 * (x - DX0) / 3.9, z - 0.04, z + 0.04)
        rod(b, "post", (DX0, 3.3, z), (DX1, 2.5, z), 0.04, 6)
        b.box("glass_clear", DX0, DX1 - 0.05, 0.15, 1.6, z - 0.015, z + 0.015)
        b.box("post", DX0, DX1, 1.6, 1.65, z - 0.03, z + 0.03)
        b.box("post", DX0, DX1, 0.1, 0.17, z - 0.03, z + 0.03)
    b.box("post", DX1 - 0.06, DX1 + 0.06, 2.42, 2.55, -DZ, DZ)
    for za, zb in zip(posts, posts[1:]):
        if za == -1.2:
            continue
        b.box("glass_clear", DX1 - 0.015, DX1 + 0.015, 0.17, 1.6, za + 0.05, zb - 0.05)
        b.box("post", DX1 - 0.03, DX1 + 0.03, 1.6, 1.65, za, zb)
        b.box("post", DX1 - 0.03, DX1 + 0.03, 0.1, 0.17, za, zb)
    yw, yf = 3.35, 2.55
    e = 0.1
    b.quad("canvas", (DX0, yw, DZ + e), (DX1 + e, yf, DZ + e), (DX1 + e, yf, -DZ - e), (DX0, yw, -DZ - e))
    b.quad("canvas", (DX1 + e, yf - 0.32, DZ + e), (DX1 + e, yf - 0.32, -DZ - e), (DX1 + e, yf, -DZ - e),
           (DX1 + e, yf, DZ + e))
    for z in (-DZ - e, DZ + e):
        b.quad("canvas", (DX0, yw - 0.32, z), (DX1 + e, yf - 0.32, z), (DX1 + e, yf, z), (DX0, yw, z))
    for zc in (-5.6, 5.6):
        tquad(b, "awning_text", (DX1 + e + 0.006, yf - 0.16, zc), (0, 0, -1), (0, 1, 0), 3.3, 0.31)
    for (x, z) in DEHORS_TABLES:
        table(b, x, z, y0=0.1, s=0.7, sides=(1, 3), chair_mat="white_chair")
    for z in (-6.0, 6.0):
        rod(b, "black", (22.6, 3.0, z), (22.6, 2.7, z), 0.01, 4)
        ball(b, "lamp_light", (22.6, 2.6, z), 0.11, 1)
    # the menu board and two potted shrubs at the way in
    for dz in (-0.25, 0.25):
        rod(b, "wood_dark", (25.0, 0.0, 1.9 + dz), (25.05, 1.3, 1.9 + dz), 0.02, 4)
    tquad(b, "menu", (25.06, 0.95, 1.9), (0, 0, -1), (0, 1, 0), 0.5, 0.75)
    for z in (-1.6, 1.6):
        b.add("terracotta", L.lathe([(0.2, 0.0), (0.28, 0.5), (0.3, 0.55)], seg=12).apply_translation((24.85, 0, z)))
        b.add("foliage", trimesh.creation.icosphere(1, 0.4).apply_scale((1, 1.3, 1)).apply_translation((24.85, 0.95, z)))


def palm(b: B, x, z, h, seed, n=52):
    """A Canary palm (east photo): a thick trunk with the rings of old leaf bases, a dense crown of long arching
    fronds with the leaflets in a V."""
    rng = np.random.default_rng(seed)
    prof = [(0.4 - 0.06 * i / 30 + (0.03 if i % 2 else 0.0) + (0.12 * (1 - i / 3) if i < 3 else 0.0), h * i / 30)
            for i in range(31)]
    b.add("palm_trunk", L.lathe(prof, seg=10, cap_bottom=False).apply_translation((x, 0, z)))
    b.add("palm_trunk", trimesh.creation.icosphere(1, 0.52).apply_scale((1, 0.8, 1)).apply_translation((x, h + 0.15, z)))
    b.box("ashlar", x - 0.75, x + 0.75, 0.0, 0.12, z - 0.75, z + 0.75)
    b.box("soil", x - 0.62, x + 0.62, 0.12, 0.13, z - 0.62, z + 0.62)
    up = np.array([0.0, 1.0, 0.0])
    for i in range(n):
        az = 2 * math.pi * (i + rng.uniform(-0.3, 0.3)) / n
        el = rng.uniform(-0.25, 1.1)
        L_ = rng.uniform(4.0, 4.8)
        droop = rng.uniform(1.6, 2.8)
        d = np.array([math.cos(az), 0.0, math.sin(az)])
        side = np.array([-math.sin(az), 0.0, math.cos(az)])
        base = np.array([x, h + 0.25, z])
        V, UV = [], []
        for t in np.linspace(0, 1, 6):
            p = base + d * L_ * t * math.cos(el) + up * (L_ * t * math.sin(el) - droop * t * t)
            p[1] = max(p[1], 3.7)
            w = 1.1
            V += [p - side * 0.45 * w + up * 0.18 * w, p, p + side * 0.45 * w + up * 0.18 * w]
            UV += [(t, 0.0), (t, 0.5), (t, 1.0)]
        F = []
        for k in range(5):
            a, c = 3 * k, 3 * (k + 1)
            F += [(a, c, c + 1), (a, c + 1, a + 1), (a + 1, c + 1, c + 2), (a + 1, c + 2, a + 2)]
        m = trimesh.Trimesh(np.array(V), np.array(F), process=False)
        m.metadata["uv"] = np.array(UV)
        b.add("frond", m)


def topiary(b: B, x, z, seed):
    """the clipped ficus of the street on the north side ("Caffe Roma" photo): a round head on a short trunk"""
    rod(b, "trunk", (x, -0.3, z), (x, 2.3, z), 0.11, 7)
    b.add("foliage", trimesh.creation.icosphere(2, 1.0).apply_scale((1, 0.85, 1)).apply_translation((x, 3.1, z)))
    for q in L._leaf_ball("leaves", x, 3.1, z, 1.15, 0.95, 1.15, 70, 0.55, seed):
        b.add("leaves", q)
    b.box("iron", x - 0.6, x + 0.6, 0.0, 0.03, z - 0.6, z + 0.6)


def lanterns(b: B) -> list[list[float]]:
    """Carloforte's wall lanterns (the same as on Via Porcile) where the photos show them; returns the lamps."""
    from porcile import GLASS_C, lantern
    pts = []
    for side, u, y in WALL_LANTERNS:
        iron, glass = lantern()
        T_ = np.eye(4)
        T_[:3, 3] = (u, y, 0.0)
        M = FMAT[side] @ T_
        for m in iron:
            b.mesh("iron", m, M)
        for m in glass:
            b.mesh("lamp_light", m, M)
        c = M @ np.array([GLASS_C[0], GLASS_C[1], GLASS_C[2], 1.0])
        pts.append([round(float(v), 2) for v in c[:3]])
    return pts


def posters_outside(b: B):
    """two glazed poster cases beside the cinema's door (west photo)"""
    for u, mat in ((-2.55, "poster_a"), (2.55, "poster_c")):
        fbox(b, "wood_dark", "W", u - 0.5, u + 0.5, 1.15, 2.65, 0.0, 0.08)
        p = FMAT["W"] @ np.array([u, 1.9, 0.085, 1.0])
        tquad(b, mat, p[:3], (0, 0, 1), (0, 1, 0), 0.8, 1.2)
        fbox(b, "glass_clear", "W", u - 0.45, u + 0.45, 1.2, 2.6, 0.1, 0.11)


# ------------------------------------------------------------------------------------------------- walking, lights
def collide() -> list[dict]:
    """Walls (doors open on the west, cinema, and east, restaurant), the foyer and the stalls, the stage with its
    steps, the stair to the three galleries and the galleries themselves (decks), the restaurant and the dehors."""
    C: list[dict] = []
    r2 = lambda vs: [round(float(v), 2) for v in vs]  # noqa: E731

    def box(x0, z0, x1, z1, top, bottom=None):
        d = {"box": r2((x0, z0, x1, z1)), "top": round(top, 2)}
        if bottom is not None:
            d["bottom"] = round(bottom, 2)
        C.append(d)

    def deck(x0, z0, x1, z1, y, along=None):
        d = {"deck": r2((x0, z0, x1, z1)), "y": r2(y) if isinstance(y, tuple) else round(y, 2)}
        if along:
            d["along"] = along
        C.append(d)

    W = ATTIC + 0.15
    box(-HX, -HZ, HX, -IZ, W)                                              # outer walls
    box(-HX, IZ, HX, HZ, W)
    box(-HX, -IZ, -IX, -0.95, W)
    box(-HX, 0.95, -IX, IZ, W)
    box(IX, -IZ, HX, -0.95, W)
    box(IX, 0.95, HX, IZ, W)
    top = CEIL + 0.1
    box(-IX, -3.8, DOOR_G[0], HALL_N, top)                                 # the hall's north wall, its doors
    box(DOOR_G[1], -3.8, 12.4, HALL_N, top)
    for lo, hi in ((2.6, G[0]), (G[0] + 2.3, G[1]), (G[1] + 2.3, G[2]), (G[2] + 2.3, top)):
        box(DOOR_G[0], -3.8, DOOR_G[1], HALL_N, hi, lo)
    box(-16.4, HALL_N, BACK_X, -0.2, top)                                  # the hall's back wall, two doors
    box(-16.4, 1.2, BACK_X, 5.8, top)
    box(-16.4, 7.2, BACK_X, IZ, top)
    box(-16.4, -0.2, BACK_X, 1.2, top, 2.6)
    box(-16.4, 5.8, BACK_X, 7.2, top, 2.6)
    box(PROS_X, HALL_N, PROS_X + 0.5, OPEN_Z[0], top)                      # proscenium
    box(PROS_X, OPEN_Z[1], PROS_X + 0.5, IZ, top)
    box(12.4, -IZ, EAST_X, IZ, top)                                        # stage | restaurant
    box(-12.8, -IZ, SX_1, -3.8, top)                                       # stair | shops
    box(SX_1, -IZ, 12.4, -3.8, top)                                        # the shops (closed)
    # the front of the apron between the steps, its sides, the steps' sides
    zs = [OPEN_Z[0], STEPS_Z[0][0], STEPS_Z[0][1], STEPS_Z[1][0], STEPS_Z[1][1], OPEN_Z[1]]
    for za, zb in zip(zs[0::2], zs[1::2]):
        box(APRON - 0.05, za, APRON, zb, STAGE)
    box(APRON, OPEN_Z[0] - 0.05, PROS_X, OPEN_Z[0], STAGE)
    box(APRON, OPEN_Z[1], PROS_X, OPEN_Z[1] + 0.05, STAGE)
    for za, zb in STEPS_Z:
        box(APRON - 0.75, za - 0.03, APRON, za, 1.05)
        box(APRON - 0.75, zb, APRON, zb + 0.03, 1.05)
    box(14.15, -7.65, 18.65, -6.92, 1.13)                                  # the bar
    box(-IX, HALL_N, -17.8, -1.9, 2.66)                                    # box office
    # stair: the spine, the solid first flights, the guard at the top landing
    box(SX_W, SZ_A[1], SX_E, SZ_B[0], top)
    box(-IX, -IZ, SX_W, -3.8, MIDS[0] - 0.12)
    box(SX_W, SZ_B[0], SX_E, SZ_B[1], MIDS[0] - 0.12)
    box(SX_E - 0.1, SZ_A[0], SX_E, SZ_A[1], G[2] + 1.2, G[2] - 0.2)
    # galleries: the parapets (one walks under them), the columns
    for h in G:
        box(GB, GN - 0.05, PROS_X, GN + 0.05, h + 1.0, h - 0.3)
        box(GB, GS - 0.05, PROS_X, GS + 0.05, h + 1.0, h - 0.3)
        box(GB - 0.05, GN, GB + 0.05, GS, h + 1.0, h - 0.3)
    for (x, z) in gallery_columns():
        box(x - 0.08, z - 0.08, x + 0.08, z + 0.08, CEIL)
    # dehors: glass screens, the way in at the middle; the palms, the ficus
    box(DX1 - 0.05, -DZ, DX1 + 0.05, -1.2, 1.65)
    box(DX1 - 0.05, 1.2, DX1 + 0.05, DZ, 1.65)
    box(DX0, -DZ - 0.05, DX1, -DZ + 0.05, 1.65)
    box(DX0, DZ - 0.05, DX1, DZ + 0.05, 1.65)
    for (x, z, h, _) in PALMS:
        box(x - 0.45, z - 0.45, x + 0.45, z + 0.45, h)
    for (x, z) in TOPIARY:
        box(x - 0.15, z - 0.15, x + 0.15, z + 0.15, 2.3)
    # floors: inside, the stage, the apron, the steps, the dehors' deck
    C.append({"floor": r2((-IX, -IZ, IX, IZ)), "h": FL})
    C.append({"floor": r2((PROS_X, HALL_N, 12.4, IZ)), "h": STAGE})
    C.append({"floor": r2((APRON, OPEN_Z[0], PROS_X, OPEN_Z[1])), "h": STAGE})
    for za, zb in STEPS_Z:
        for i in range(4):
            C.append({"floor": r2((APRON - 1.0 + 0.25 * i, za, APRON - 0.75 + 0.25 * i, zb)), "h": round(0.45 + 0.2 * i, 2)})
    C.append({"floor": r2((DX0, -DZ, DX1, DZ)), "h": 0.1})
    # decks: galleries (front row, second row), thresholds, stair landings and flights
    for h in G:
        deck(RB, RN, PROS_X, GN, h)
        deck(RB, GS, PROS_X, RS, h)
        deck(RB, GN, GB, GS, h)
        deck(BACK_X, HALL_N, PROS_X, RN, h + RISE)
        deck(BACK_X, RS, PROS_X, IZ, h + RISE)
        deck(BACK_X, RN, RB, RS, h + RISE)
        deck(DOOR_G[0], -3.8, DOOR_G[1], HALL_N, h)
    for k in range(3):
        deck(SX_E, -IZ, SX_1, -3.8, LEVELS[k + 1])
        deck(-IX, -IZ, SX_W, -3.8, MIDS[k])
        deck(SX_W, SZ_A[0], SX_E, SZ_A[1], (MIDS[k], LEVELS[k]), "x")
        deck(SX_W, SZ_B[0], SX_E, SZ_B[1], (MIDS[k], LEVELS[k + 1]), "x")
    return C


SOURCES = [
    {"photo": "commons:File:Palazzo Cavallera.jpg",
     "note": "Juan Gutierrez Andres 2017, CC BY-SA 4.0: the west front, the cinema's entrance: five bays, the wooden "
             "door between paired pilasters, the balcony window, the blind lunette; rubble walls, dressed-stone bands, "
             "dentilled cornice, attic with sunk panels, louvred fanlights"},
    {"photo": "commons:File:Palazzo Cavallera info.jpg",
     "note": "Juan Gutierrez Andres 2017, CC BY-SA 4.0: the information panel on the building: history (1920-22, the battellieri, the facade never plastered), "
             "the historic photo of the inside: the hall with three tiers of galleries on slender columns, small "
             "balusters, the square proscenium with the painted frieze"},
    {"photo": "commons:File:Cine Teatro Cavallera, Carloforte, Isola di San Pietro, Carbonia-Iglesias, Sardinia, "
              "Italy - panoramio.jpg",
     "note": "trolvag 2012, CC BY-SA 3.0: the east front on the port: five bays, glazed doors with round fanlights, "
             "the windows under stone-filled arches, the middle French window and the glazed lunette, the "
             "restaurant's awning and glass dehors, the two Canary palms"},
    {"photo": "commons:File:Caffe Roma, Carloforte, Isola di San Pietro, Carbonia-Iglesias, Sardinia, Italy - "
              "panoramio.jpg",
     "note": "trolvag 2012, CC BY-SA 3.0: the north front, seven bays on three storeys, the plaque, the clipped "
             "ficus along the street"},
    {"photo": "commons:File:PALAZZO cavallera.jpg",
     "note": "historic photo (unknown author, public domain): the east front, its bays and the lunette before the "
             "awning"},
    {"photo": "dbgt:EDIFC_89338", "note": "footprint 41.3 x 20.4 m, named CASA DEL PROLETARIATO"},
    {"photo": "lidar:Regione Sardegna 2008 DSM/DTM 1 m",
     "note": "the parapet 14 m over the street, the hipped roof to 16 m, the lower east wing"},
    {"photo": "ortho:Regione Sardegna 10 cm orthophoto",
     "note": "roof plan: hipped roof over the theatre, flat terrace on the north wing, grey hipped roof on the east "
             "wing; the dehors and the palms on the port side, the ficus on the north street"},
    {"photo": "survey:il contributore (GitHub francescofarris3-droid), dicembre 2026",
     "note": "the restaurant da Andrea is on the port side (east), the cinema's entrance on the opposite side (west)"},
]


def main():
    M = materials()
    b = B()
    fronts(b)
    posters_outside(b)
    roofs(b)
    floors(b)
    partitions(b)
    hall(b)
    galleries(b)
    proscenium(b)
    foyer(b)
    stair(b)
    restaurant(b)
    dehors(b)
    for (x, z, h, seed) in PALMS:
        palm(b, x, z, h, seed)
    for i, (x, z) in enumerate(TOPIARY):
        topiary(b, x, z, 30 + i)
    lamps = lanterns(b)
    tris = b.save(OUT / "model.glb", M)
    lights = [[*CHAND[:1], 10.3, CHAND[1]], [9.0, 7.5, 3.1], [-18.2, 3.9, 3.1], [16.75, 3.9, -3.0], [16.75, 3.9, 4.9],
              [-13.9, 11.0, -6.7], [22.6, 2.5, -6.0], [22.6, 2.5, 6.0]] + lamps
    meta = {
        "name": "Cine Teatro Cavallera (Palazzo Cavallera, the Casa del Proletariato) and the restaurant da Andrea",
        "x": CX, "z": CZ, "yaw": 0.0,
        "replaces": ["EDIFC_89338"],
        # the replaced building is still in the published world until the next world release: hide its
        # generated geometry and outline (the footprint, with a small margin) in the client meanwhile
        "hide": [[-HX - 0.15, -HZ - 0.15, HX + 0.15, HZ + 0.15]],
        "clear_trees": 26, "clear_lamps": 16,
        "collide": collide(),
        "lights": [[round(float(v), 2) for v in p] for p in lights],
        "license": "CC BY-SA 4.0", "author": "Francesco",
        "sources": SOURCES,
    }
    (OUT / "model.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False) + "\n")
    size = (OUT / "model.glb").stat().st_size
    print(f"{tris} triangles, {size / 1e6:.2f} MB, {len(meta['collide'])} collide shapes, {len(lights)} lights")
    return tris


if __name__ == "__main__":
    main()
