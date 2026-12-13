"""Istituto Tecnico Nautico "C. Colombo" of Carloforte, on the port road (SP 102) across the quay car park.

Where it is: the long slab on the port at the east end of DBGT building EDIFC_89404 ("sede di scuola", mapped as one
building with the rest of the Istituto d'Istruzione Superiore: the arm along the canal, the north wing, the low
annexe). The DBGT gives the front on the port, from the south-east corner (3432.1, -256.7) towards the north-east
corner (3404.0, -322.5), and the school's fence on the road 9.15 m in front of it (EL_DIV_131818, recinzione). The
LiDAR 2008 (1 m) gives the rest: the slab runs 59.8 m along the front from that corner, then the red brick annexe
(two floors, 7.7 m) carries on to the north; the wings' roof is at 12.35 m over the ground (DSM 13.5-13.7, DTM
1.2-1.3), the central block's at 15.8 m (DSM 17.1) between 19.6 and 39.2 m along the front, the overhang of its
roof slab included; the back is 10 m behind the front (9.6-9.9 m in the world's outline). The regional 10 cm
orthophoto 2022 gives the roof: four rows of solar panels facing south on the north wing.

The fronts, from the contributor's photos (the front from the sea across the car park; an older photo of the
entrance from the south-east):
- two wings of three floors (ground floor and two more) and a central block of four, under a thin roof slab that
  overhangs all round; the floors 3.88 m apart (the window rows of the photo on the LiDAR heights);
- the wings: light blue plaster over a greige ground floor band, a white cornice band on top, thin white pilasters,
  a white strip at the outer corners; the windows (azure roller shutters, mostly down, small railings in front of
  the lower panes) in pairs near the central block and single and wider at the ends; the wooden double door of a
  garage on the ground floor at the south end;
- the central block: five travertine pilasters with the windows of the middle in between, cream panels under them,
  two windows a floor on light blue at each side, travertine strips at the corners; over the ground floor a
  travertine band with the lettering ISTITUTO TECNICO NAUTICO "C. Colombo", round emblems at its ends and
  "Carloforte" under it; under the band two glass doors with dark frames and transoms, a window at each side, the
  plaques on the piers; the Italian and the European flags on the second and fourth pilaster;
- air conditioners on the walls; two radio masts on the roof behind the central block, on the box of the stairs;
- the fence on the road: a low wall of rough red trachyte blocks with a concrete coping and a railing of bars on
  it, the gate between two rendered pillars in front of the entrance (the zebra crossing leads to it).
The back, on the school's courtyard, is in no photo: it is drawn like the front (the same wings, block, band and
windows), without the entrance: windows instead of the doors, no lettering, no flags, no fence.
The rest of the school's block around the courtyard (the arm along the canal and the north wing on the street) is in
no photo either: it is drawn, as the contributor asked, in the pattern and the colours of the front, on the LiDAR's
plans and heights (see "the other wings"). The annexe beside the slab, at the right edge of the photo from the sea,
is drawn as the photo shows it: a white concrete frame with red brick bands and ribbon windows, a grey tower on its
roof (facade_annex).

Model frame: x along the front from south to north, y up, z out of the front towards the port (yaw 1.975), origin
on the ground at the entrance, on the line of the DBGT front.
Run: .venv/bin/python assets/src/nautico.py -> assets/models/istituto_nautico/model.{glb,json}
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
from scipy.spatial import cKDTree
from shapely.geometry import LineString, box as sbox
from trimesh.visual.material import PBRMaterial

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "assets" / "models" / "istituto_nautico"
FONT_DIRS = (Path("/usr/share/fonts/truetype/dejavu"), Path("/usr/share/fonts/truetype/liberation"),
             Path("/usr/share/fonts/truetype/freefont"))


def _font(size: int, names=("DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf", "FreeSansBold.ttf")):
    """A bold sans serif where installed (the model is regenerated at publish time, on CI runners too); Pillow's
    default where none is: never a crash over the lettering."""
    for d in FONT_DIRS:
        for n in names:
            if (d / n).exists():
                return ImageFont.truetype(str(d / n), size)
    return ImageFont.load_default(size)


# ------------------------------------------------------------------------------------------------- where
DBGT_S = (3432.1, -256.7)          # EDIFC_89404: the south-east corner of the front on the port
DBGT_N = (3404.0, -322.5)          # the north-east corner, at the end of the annexe
_dx, _dz = DBGT_N[0] - DBGT_S[0], DBGT_N[1] - DBGT_S[1]
_L = math.hypot(_dx, _dz)
U = (_dx / _L, _dz / _L)           # along the front, south to north (the model's +x)
YAW = math.atan2(-U[1], U[0])      # the model's +x goes along U, its +z out of the front
A0 = 29.2                          # the entrance, metres along the front from the south-east corner
CX, CZ = DBGT_S[0] + A0 * U[0], DBGT_S[1] + A0 * U[1]
Y0 = 1.27                          # the ground along the front (game terrain 1.24-1.33, DTM 1.17-1.33)

# ------------------------------------------------------------------------------------------------- dimensions
XS, XN = -29.2, 30.6               # the ends of the slab (LiDAR: 0.3 and 59.8 m along the front, less the 0.3 cornice)
XC = 9.3                           # the central block, -XC..XC (LiDAR 19.6-39.2 m with the 0.65 m overhang; photo)
ZF, ZB = 0.3, -9.8                 # the front and the back wall faces
T = 0.3                            # the walls' thickness
FL = (0.0, 3.88, 7.76, 11.64)      # floor levels
SILL, HEAD = 0.68, 2.60            # windows, above their floor
BAND = 2.65                        # top of the greige ground floor band
CORN = 11.30                       # bottom of the wings' white cornice band
ROOF_W = 11.90                     # the wings' roof, inside the parapet
TOP_W = 12.35                      # top of the wings' parapet (LiDAR 13.6 - 1.25)
SLAB0, SLAB1 = 15.20, 15.80        # the central block's roof slab (LiDAR 17.1 - 1.25)
OVER = 0.65                        # its overhang
FASCIA = (2.39, 3.45)              # the lettered band over the entrance
TZ = 5.42                          # the travertine part of the central block, -TZ..TZ
PIL = (0.0, -2.40, 2.40, -4.81, 4.81)   # travertine pilasters (centres), 1.22 wide
PW = 1.22
CORNER = 8.42                      # the corner strips of the central block, CORNER..XC
FENCE = 9.15                       # the fence (DBGT EL_DIV_131818), from -4.7 to 68.3 m along the front
FENCE_X = (-4.7 - A0, 68.3 - A0)
GATE = 1.95                        # the gate's half width, between the pillars

# window columns (centre, width) of the wings: from the photo, regularised on the mirror symmetry it shows
PAIR = 0.89                        # half the distance between the two windows of a pair
WING_LEFT = [(-26.85, 1.6), (-23.45, 1.6)] + [(c + k * PAIR, 1.0) for c in (-19.9, -15.7, -11.2) for k in (-1, 1)]
WING_RIGHT = [(c + k * PAIR, 1.0) for c in (11.2, 15.75, 20.2) for k in (-1, 1)] + [(24.75, 1.6), (28.5, 1.6)]
WING_PILASTERS = (-21.9, -13.74, 13.74, 22.6)
GARAGE = (-25.15, 2.7, 2.6)        # the garage door at the south end: centre, width, height
OUTER = (-7.8, -6.07, 6.07, 7.8)   # the central block's windows on light blue
INNER = (-3.6, -1.2, 1.2, 3.6)     # its windows between the pilasters
DOORS = (-1.2, 1.2)                # the entrance doors (front only), between the pilasters
AC = [(-27.7, 3.7), (-22.9, 3.7), (-10.3, 3.7), (-1.2, 7.9), (3.6, 7.9), (7.55, 3.7), (12.2, 3.7), (17.8, 3.7),
      (21.3, 3.7), (24.9, 3.6), (-17.0, 7.5), (15.0, 7.5)]   # air conditioners (x, bottom)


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


def tex_plaster(rgb, n=512, seed=21, amount=0.015, blotch=0.016) -> Image.Image:
    """Smooth painted plaster: fine grain and soft weathering clouds."""
    f = _fbm(n, seed) * amount + _noise(n, 40, seed + 9) * blotch
    img = np.clip(np.array(rgb, float)[None, None, :] * (1 + f[..., None]), 0, 255)
    return _jpeg(Image.fromarray(img.astype(np.uint8)))


def tex_travertine(n=512, seed=3) -> Image.Image:
    """Travertine slabs, 1 m square: warm beige with horizontal veins and pores, a joint every 0.5 m (photo 2:
    the pilasters are striped across)."""
    rng = np.random.default_rng(seed)
    base = np.array([214, 196, 172], float)
    veins = gaussian_filter(rng.standard_normal((n, n)), (0.8, 40), mode="wrap")
    veins = (veins - veins.mean()) / (veins.std() + 1e-9)
    band = gaussian_filter(rng.standard_normal((n, 1)), (6, 0), mode="wrap")
    band = (band - band.mean()) / (band.std() + 1e-9)
    f = 0.045 * veins + 0.03 * band + 0.02 * _noise(n, 1.0, seed + 5)
    img = base[None, None, :] * (1 + f[..., None])
    pores = rng.random((n, n)) < 0.004
    img[pores] *= 0.78
    for y in (0, n // 2):
        img[y:y + 2] *= 0.86
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def tex_stone(n=512, seed=11) -> Image.Image:
    """The fence wall, 2 m square: rough blocks of red and violet trachyte in light mortar (photo 2)."""
    rng = np.random.default_rng(seed)
    pts = rng.random((230, 2)) * n
    tiled = np.vstack([pts + (dx * n, dy * n) for dx in (-1, 0, 1) for dy in (-1, 0, 1)])
    yy, xx = np.mgrid[0:n, 0:n]
    q = np.c_[xx.ravel(), yy.ravel() * 1.35]          # blocks a little wider than tall
    tree = cKDTree(np.c_[tiled[:, 0], tiled[:, 1] * 1.35])
    d, i = tree.query(q, k=2)
    edge = (d[:, 1] - d[:, 0]).reshape(n, n)
    idx = (i[:, 0] % len(pts)).reshape(n, n)
    palette = np.array([(132, 92, 86), (146, 104, 94), (120, 88, 90), (152, 116, 102), (136, 108, 108), (124, 96, 90),
                        (160, 128, 114)], float)
    cols = palette[rng.integers(0, len(palette), len(pts))] * rng.uniform(0.85, 1.12, (len(pts), 1))
    img = cols[idx] * (1 + 0.08 * _noise(n, 1.2, seed + 3)[..., None])
    mortar = np.clip((10.0 - edge) / 3.0, 0, 1)[..., None]
    img = img * (1 - mortar) + np.array([196, 190, 178]) * mortar
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def tex_roof(n=512, seed=17) -> Image.Image:
    """Grey bitumen membrane in 1 m sheets, 2 m square."""
    f = _fbm(n, seed) * 0.06
    img = np.array([150, 150, 146], float)[None, None, :] * (1 + f[..., None])
    for x in range(0, n, n // 2):
        img[:, x:x + 2] *= 0.85
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


def tex_rail(w=256, h=256) -> Image.Image:
    """The fence's railing, alpha mask: w = 0.6 m along, h = 1.22 m up; bars every 12 cm, a top and a bottom rail."""
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    col = (150, 154, 156, 255)
    for k in range(5):
        x = (k + 0.5) * w / 5
        d.rectangle([x - 4, 0, x + 4, h], fill=col)
    d.rectangle([0, 0, w, 9], fill=col)
    d.rectangle([0, h - 12, w, h], fill=col)
    d.rectangle([0, int(h * 0.82), w, int(h * 0.82) + 5], fill=col)
    return img


def tex_pv(n=256) -> Image.Image:
    """Solar panels: dark blue cells with silver joints, 6 x 10 cells on the texture."""
    img = Image.new("RGB", (n, n), (28, 40, 70))
    d = ImageDraw.Draw(img)
    for k in range(7):
        d.line([k * n / 6, 0, k * n / 6, n], fill=(170, 176, 184), width=3)
    for k in range(11):
        d.line([0, k * n / 10, n, k * n / 10], fill=(70, 84, 110), width=1)
    return img


def tex_brick(n=512, seed=31) -> Image.Image:
    """The annexe's red brick (photo 1): 1 m square, 16 courses of 25 cm bricks in running bond, light mortar."""
    rng = np.random.default_rng(seed)
    img = np.zeros((n, n, 3))
    img[:] = (186, 176, 160)                                    # mortar
    ch, bw, joint = n // 16, n // 4, 4
    for r in range(16):
        off = (bw // 2) * (r % 2)
        for k in range(-1, 5):
            x0, x1 = k * bw + off + joint // 2, (k + 1) * bw + off - joint // 2
            y0, y1 = r * ch + joint // 2, (r + 1) * ch - joint // 2
            col = np.array((172, 84, 54)) * rng.uniform(0.88, 1.06) + rng.normal(0, 4, 3)
            xs = np.arange(max(x0, 0), min(x1, n))
            img[y0:y1, xs] = col
            if x0 < 0:                                          # the brick that wraps round the tile's edge
                img[y0:y1, n + x0:] = col
            if x1 > n:
                img[y0:y1, :x1 - n] = col
    img *= 1 + _fbm(n, seed + 3)[..., None] * 0.05
    return _jpeg(Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)))


RIBBON = 2.4                        # the ribbon windows' texture repeats every 2.4 m: a wide pane and two narrow ones


def tex_ribbon(w=1024, h=512) -> Image.Image:
    """The annexe's ribbon windows (photo 1), one strip of 1.5 m a floor: the upper half the first floor's (blue
    glass, blinds down), the lower half the ground floor's (pale glass); white frames, a wide and two narrow panes
    every 2.4 m."""
    img = Image.new("RGB", (w, h), (236, 236, 230))
    d = ImageDraw.Draw(img)
    px = w / RIBBON
    for half, base in ((0, (96, 156, 214)), (1, (178, 192, 202))):
        y0, y1 = half * h // 2 + 12, (half + 1) * h // 2 - 12
        for a, b in ((0.04, 1.17), (1.23, 1.77), (1.83, 2.36)):
            x0, x1 = int(a * px), int(b * px)
            rng = np.random.default_rng(7 + half * 10 + x0)
            pane = np.zeros((y1 - y0, x1 - x0, 3))
            pane[:] = base
            pane *= 1 + (np.sin(np.arange(x1 - x0) / 3.0) * 0.03)[None, :, None]       # the blinds' slats
            pane *= (1 - np.linspace(0, 0.18, y1 - y0))[:, None, None]
            pane += rng.normal(0, 3, pane.shape)
            img.paste(Image.fromarray(np.clip(pane, 0, 255).astype(np.uint8)), (x0, y0))
        d.rectangle([0, y1 - 26, w, y1 - 22], fill=(236, 236, 230))                    # the low transom
    return _jpeg(img, 90)


# the window atlas: 8 narrow slots (256 x 512) on the top row, 4 wide ones (400 x 512) and the garage door below
ATLAS_W, ATLAS_H = 2048, 1024
NARROW = {k: (256 * k, 0, 256 * (k + 1), 512) for k in range(8)}
WIDE = {k: (400 * k, 512, 400 * (k + 1), 1024) for k in range(4)}
GARAGE_SLOT = (1600, 512, 2048, 1024)
SHUTTER = (92, 168, 214)
# (slot, shutter down as a share of the opening, railing): the photos have most shutters down
NARROW_KINDS = {0: (1.0, True), 1: (0.82, True), 2: (0.64, True), 3: (0.47, True), 4: (1.0, False), 5: (0.72, False)}
WIDE_KINDS = {0: (1.0, True), 1: (0.78, True), 2: (0.58, True), 3: (1.0, False)}


def _glass(img: Image.Image, box, seed):
    x0, y0, x1, y1 = [int(v) for v in box]
    gw, gh = x1 - x0, y1 - y0
    if gw < 4 or gh < 4:
        return
    yy = np.linspace(0, 1, gh)[:, None, None]
    xx = np.linspace(0, 1, gw)[None, :, None]
    rng = np.random.default_rng(seed)
    g = np.array([92, 112, 126]) * (1 - yy * 0.55) + np.array([30, 36, 42]) * yy * 0.55
    g = g + np.exp(-((xx - yy * 0.5 - rng.uniform(0.0, 0.4)) ** 2) / 0.006) * 30
    img.paste(Image.fromarray(np.clip(np.broadcast_to(g, (gh, gw, 3)), 0, 255).astype(np.uint8)), (x0, y0))


def _window(img: Image.Image, slot, down: float, railing: bool, seed: int):
    """A window seen from outside: the white frame, two leaves of glass, the azure roller shutter let down from the
    top over a share of the opening, and the small railing in front of the lower panes on the upper floors."""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = slot
    w, h = x1 - x0, y1 - y0
    d.rectangle(slot, fill=(228, 229, 226))
    f = 12
    ix0, iy0, ix1, iy1 = x0 + f, y0 + f, x1 - f, y1 - f
    mid = (ix0 + ix1) // 2
    _glass(img, (ix0, iy0, mid - 4, iy1), seed)
    _glass(img, (mid + 4, iy0, ix1, iy1), seed + 1)
    d.rectangle([mid - 4, iy0, mid + 4, iy1], fill=(220, 221, 218))
    d.rectangle([ix0, iy0 + int((iy1 - iy0) * 0.62), ix1, iy0 + int((iy1 - iy0) * 0.62) + 6], fill=(220, 221, 218))
    sy = iy0 + int((iy1 - iy0) * down)
    if sy > iy0:
        rng = np.random.default_rng(seed + 7)
        col = np.array(SHUTTER, float) * rng.uniform(0.95, 1.05)
        for y in range(iy0, sy, 9):
            shade = 1.0 if (y - iy0) // 9 % 2 == 0 else 0.9
            d.rectangle([ix0 - 2, y, ix1 + 2, min(y + 8, sy)], fill=tuple(int(c * shade) for c in col))
        d.rectangle([ix0 - 2, sy - 7, ix1 + 2, sy], fill=tuple(int(c * 0.7) for c in col))
    if railing:
        rt = iy1 - int(h * 0.36)
        dark = (36, 38, 40)
        d.rectangle([ix0, rt, ix1, rt + 6], fill=dark)
        d.rectangle([ix0, iy1 - 6, ix1, iy1], fill=dark)
        for x in range(ix0 + 10, ix1, 22):
            d.rectangle([x, rt, x + 4, iy1], fill=dark)


def _door(img: Image.Image, slot, seed: int):
    """A glass entrance door: dark aluminium, two leaves with a cross bar, a transom of dark glass over them."""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = slot
    frame = (52, 54, 56)
    d.rectangle(slot, fill=frame)
    tr = y0 + int((y1 - y0) * 0.2)
    _glass(img, (x0 + 14, y0 + 14, x1 - 14, tr - 6), seed)
    mid = (x0 + x1) // 2
    for a, b in ((x0 + 14, mid - 6), (mid + 6, x1 - 14)):
        _glass(img, (a, tr + 8, b, y1 - 50), seed + a)
        d.rectangle([a, y1 - 50, b, y1 - 14], fill=(70, 72, 74))
        hy = tr + int((y1 - tr) * 0.5)
        d.rectangle([a, hy, b, hy + 8], fill=(160, 164, 168))
    rng = np.random.default_rng(seed)
    for k in range(2):                              # notices taped on the glass (photo 3)
        px = int(rng.uniform(x0 + 30, x1 - 80))
        py = int(rng.uniform(tr + 40, tr + 160))
        d.rectangle([px, py, px + 44, py + 60], fill=(236, 236, 230))


def _garage(img: Image.Image, slot):
    """The garage's wooden double door at the south end: vertical boards, light brown (photo 1)."""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = slot
    rng = np.random.default_rng(31)
    d.rectangle(slot, fill=(176, 144, 118))
    bw = (x1 - x0) / 16
    for k in range(16):
        c = np.array([176, 144, 118]) * rng.uniform(0.9, 1.06)
        d.rectangle([x0 + k * bw + 2, y0, x0 + (k + 1) * bw - 2, y1], fill=tuple(int(v) for v in c))
    d.rectangle([x0, y0, x1, y0 + 10], fill=(140, 112, 92))
    d.rectangle([(x0 + x1) / 2 - 3, y0, (x0 + x1) / 2 + 3, y1], fill=(92, 70, 56))
    for y in (y0 + (y1 - y0) * 0.25, y0 + (y1 - y0) * 0.75):
        d.rectangle([x0 + 10, y - 5, x1 - 10, y + 5], fill=(150, 120, 98))
    d.rectangle([(x0 + x1) / 2 - 22, (y0 + y1) / 2 - 4, (x0 + x1) / 2 - 8, (y0 + y1) / 2 + 30], fill=(60, 60, 60))


def tex_windows() -> Image.Image:
    img = Image.new("RGB", (ATLAS_W, ATLAS_H), (228, 229, 226))
    for k, (down, rail) in NARROW_KINDS.items():
        _window(img, NARROW[k], down, rail, 10 + k)
    _door(img, NARROW[6], 61)
    _door(img, NARROW[7], 71)
    for k, (down, rail) in WIDE_KINDS.items():
        _window(img, WIDE[k], down, rail, 40 + k)
    _garage(img, GARAGE_SLOT)
    return _jpeg(img, 90)


LETTER_W, LETTER_H = 2048, 200      # the band over the entrance, 2 * TZ = 10.84 m by 1.06 m


def _emblem(d: ImageDraw.ImageDraw, cx, cy, r, col):
    """The round emblem at each end of the lettering: a ring with an anchor."""
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=col, width=5)
    d.line([cx, cy - r * 0.6, cx, cy + r * 0.55], fill=col, width=5)
    d.line([cx - r * 0.35, cy - r * 0.35, cx + r * 0.35, cy - r * 0.35], fill=col, width=4)
    d.arc([cx - r * 0.55, cy - r * 0.2, cx + r * 0.55, cy + r * 0.62], 20, 160, fill=col, width=5)
    d.ellipse([cx - 6, cy - r * 0.6 - 10, cx + 6, cy - r * 0.6 + 2], outline=col, width=3)


def tex_letters() -> Image.Image:
    """The travertine band with ISTITUTO TECNICO NAUTICO "C. Colombo", the emblems and "Carloforte" (photo 3)."""
    tr = tex_travertine(LETTER_H * 2, seed=9).resize((LETTER_W, LETTER_H))
    img = tr.convert("RGB")
    d = ImageDraw.Draw(img)
    navy = (30, 38, 78)
    text = 'ISTITUTO TECNICO NAUTICO "C. Colombo"'
    font = _font(64)
    tw = d.textlength(text, font=font)
    cx = LETTER_W / 2
    d.text((cx - tw / 2, 44), text, font=font, fill=navy)
    small = _font(30, ("DejaVuSerif-Bold.ttf", "LiberationSerif-Italic.ttf", "FreeSerif.ttf"))
    sw = d.textlength("Carloforte", font=small)
    d.text((cx - sw / 2, 126), "Carloforte", font=small, fill=navy)
    for sx in (-1, 1):
        _emblem(d, cx + sx * (tw / 2 + 60), 80, 38, navy)
    d.rectangle([0, 0, LETTER_W, 5], fill=(176, 160, 140))
    d.rectangle([0, LETTER_H - 6, LETTER_W, LETTER_H], fill=(170, 154, 134))
    return _jpeg(img, 90)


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


BLUE = (194, 212, 232)              # the walls (photos: a pale sky blue)
GREIGE = (176, 158, 144)            # the ground floor band
CREAM = (230, 225, 212)             # the panels between the travertine pilasters
TILE = {"blue": 3.0, "greige": 3.0, "cream": 3.0, "trav": 1.0, "roof": 2.0, "stone": 2.0, "brick": 1.0,
        "concrete": 3.0}


def materials() -> dict[str, PBRMaterial]:
    return {
        "blue": _m("blue", None, 0.9, tex=tex_plaster(BLUE, seed=21)),
        "greige": _m("greige", None, 0.9, tex=tex_plaster(GREIGE, seed=22, amount=0.025)),
        "cream": _m("cream", None, 0.85, tex=tex_plaster(CREAM, seed=23, amount=0.012, blotch=0.012)),
        "trav": _m("trav", None, 0.6, tex=tex_travertine()),
        "white": _m("white", (234, 232, 224), 0.8),
        "roof": _m("roof", None, 0.95, tex=tex_roof()),
        "windows": _m("windows", None, 0.4, tex=tex_windows()),
        "letters": _m("letters", None, 0.6, tex=tex_letters()),
        "stone": _m("stone", None, 0.95, tex=tex_stone()),
        "coping": _m("coping", (196, 194, 186), 0.9),
        "pillar": _m("pillar", (178, 176, 170), 0.9),
        "rail": _m("rail", None, 0.5, 0.3, tex=tex_rail(), double=True, mask=True, cutoff=0.4),
        "metal": _m("metal", (150, 154, 156), 0.5, 0.4),
        "flags": _m("flags", None, 0.9, tex=tex_flags(), double=True),
        "ac": _m("ac", (214, 214, 208), 0.6, 0.2),
        "dark": _m("dark", (40, 42, 44), 0.6, 0.2),
        "pv": _m("pv", None, 0.25, 0.3, tex=tex_pv()),
        "plaque": _m("plaque", (240, 238, 232), 0.4),
        "brick": _m("brick", None, 0.9, tex=tex_brick()),
        "ribbon": _m("ribbon", None, 0.35, tex=tex_ribbon()),
        "concrete": _m("concrete", None, 0.95, tex=tex_plaster((132, 128, 122), seed=29, amount=0.05, blotch=0.06)),
    }


# ------------------------------------------------------------------------------------------------- builder
TEXTURED = {"blue", "greige", "cream", "trav", "roof", "windows", "letters", "stone", "rail", "flags", "pv", "brick",
            "ribbon", "concrete"}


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

    def place(self, other: "B", matrix: np.ndarray):
        """Move another builder's meshes in, through matrix (a rotation about y and a shift): the textured ones
        keep the planar UVs of where they were built, so a front built straight along x keeps its plaster and
        its windows the right way up on an oblique wall."""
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
            scene.add_geometry(m, node_name=f"nautico_{name}", geom_name=f"nautico_{name}")
            tris += len(m.faces)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(scene.export(file_type="glb"))
        return tris


# The two long fronts are built by the same code: side +1 is the front on the port (its face at z = ZF, looking to
# +z), side -1 the back on the courtyard (z = ZB, looking to -z). d is the distance out of the face.
def face_z(side: int, d: float) -> float:
    return ZF + d if side > 0 else ZB - d


def fbox(b: B, mat, side, x0, x1, y0, y1, d0, d1):
    za, zb = sorted((face_z(side, d0), face_z(side, d1)))
    b.box(mat, x0, x1, y0, y1, za, zb)


def fquad(b: B, mat, side, x0, x1, y0, y1, d, uv):
    """A flat picture on the face at depth d, facing out, uv = (u0, v0, u1, v1) left to right as seen from outside."""
    z = face_z(side, d)
    u0, v0, u1, v1 = uv
    if side > 0:
        v = [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]
    else:
        v = [(x1, y0, z), (x0, y0, z), (x0, y1, z), (x1, y1, z)]
    m = trimesh.Trimesh(np.array(v, float), np.array([[0, 1, 2], [0, 2, 3]]), process=False)
    m.metadata["uv"] = np.array([(u0, v0), (u1, v0), (u1, v1), (u0, v1)], float)
    b.add(mat, m)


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


class Opening:
    def __init__(self, x, w, y0, y1, slot, surround=True):
        self.x0, self.x1, self.y0, self.y1, self.slot, self.surround = x - w / 2, x + w / 2, y0, y1, slot, surround


def wall(b: B, side, mat, x0, x1, y0, y1, openings: list[Opening]):
    """A stretch of front from x0 to x1 and y0 to y1, T thick, with its openings cut out: the cut faces are the
    reveals; the window sits 0.14 m in, on a white sill, inside a thin light frame."""
    inside = [o for o in openings if o.x0 < x1 and o.x1 > x0 and o.y0 < y1 and o.y1 > y0]
    for (a, c, ya, yb) in wall_pieces(x0, x1, y0, y1, [(o.x0, o.x1, o.y0, o.y1) for o in inside]):
        fbox(b, mat, side, a, c, ya, yb, -T, 0.0)
    for o in inside:
        if not (y0 <= o.y0 and o.y1 <= y1 + 1e-6):
            continue
        fquad(b, "windows", side, o.x0, o.x1, o.y0, o.y1, -0.14, slot_uv(o.slot))
        if o.surround:
            s = 0.07
            fbox(b, "white", side, o.x0 - s, o.x1 + s, o.y1, o.y1 + s, 0.0, 0.025)
            fbox(b, "white", side, o.x0 - s, o.x0, o.y0, o.y1, 0.0, 0.025)
            fbox(b, "white", side, o.x1, o.x1 + s, o.y0, o.y1, 0.0, 0.025)
            if o.y0 > 0.2:
                fbox(b, "white", side, o.x0 - s - 0.03, o.x1 + s + 0.03, o.y0 - 0.06, o.y0, -0.14, 0.06)


# ------------------------------------------------------------------------------------------------- the fronts
def _pick(rng, kinds: dict, railing: bool) -> int:
    keys = [k for k, (_, r) in kinds.items() if r == railing]
    weights = np.array([2.2 if kinds[k][0] >= 1.0 else 1.0 for k in keys])
    return int(rng.choice(keys, p=weights / weights.sum()))


def openings(side: int) -> list[Opening]:
    """Every window and door of one long front. The back has the same, with windows where the front has its doors."""
    rng = np.random.default_rng(5 if side > 0 else 6)
    out = []

    def win(x, w, fl, ground=False, head=None, sill=None):
        y0 = FL[fl] + (SILL if sill is None else sill)
        y1 = FL[fl] + HEAD if head is None else head
        rail = not ground
        if w > 1.3:
            slot = WIDE[_pick(rng, WIDE_KINDS, rail)]
        else:
            slot = NARROW[_pick(rng, NARROW_KINDS, rail)]
        out.append(Opening(x, w, y0, y1, slot))

    for fl in (0, 1, 2):
        for x, w in WING_LEFT:
            if fl == 0 and w > 1.3:
                continue            # the south end's ground floor: the garage door instead (photo 1)
            win(x, w, fl, ground=fl == 0)
        for x, w in WING_RIGHT:
            win(x, w, fl, ground=fl == 0)
    gx, gw, gh = GARAGE
    out.append(Opening(gx, gw, 0.0, gh, GARAGE_SLOT))
    for fl in (0, 1, 2, 3):
        for x in OUTER:
            win(x, 1.0, fl, ground=fl == 0)
        if fl:
            for x in INNER:
                win(x, 1.0, fl)
    for x in INNER:                 # under the band
        if side > 0 and x in DOORS:
            out.append(Opening(x, PW - 0.04, 0.0, FASCIA[0], NARROW[6 if x < 0 else 7], surround=False))
        else:
            win(x, 1.0, 0, ground=True, sill=0.57, head=FASCIA[0])
    for o in out:
        if abs(o.x0 + o.x1) / 2 < TZ:
            o.surround = False      # between the pilasters the windows fill the bays
    return out


def front(b: B, side: int):
    ops = openings(side)
    # wings: greige ground floor band, light blue above, up to the cornice
    for x0, x1 in ((XS, -XC), (XC, XN)):
        wall(b, side, "greige", x0, x1, -0.5, BAND, ops)
        wall(b, side, "blue", x0, x1, BAND, CORN, ops)
        fbox(b, "white", side, x0, x1, CORN, TOP_W, -T, 0.1)                       # the cornice band
    for x in WING_PILASTERS:
        fbox(b, "greige", side, x - 0.15, x + 0.15, -0.5, BAND, 0.0, 0.05)
        fbox(b, "white", side, x - 0.15, x + 0.15, BAND, CORN, 0.0, 0.05)
    for x0, x1 in ((XS - 0.05, XS + 0.45), (XN - 0.45, XN + 0.05)):            # the white strips at the corners
        fbox(b, "greige", side, x0, x1, -0.5, BAND, 0.0, 0.05)
        fbox(b, "white", side, x0, x1, BAND, CORN, 0.0, 0.05)
    # the central block: light blue at the sides, cream between the travertine pilasters
    for x0, x1 in ((-CORNER, -TZ), (TZ, CORNER)):
        wall(b, side, "greige", x0, x1, -0.5, BAND, ops)
        wall(b, side, "blue", x0, x1, BAND, SLAB0, ops)
    for sx in (-1, 1):
        x0, x1 = sorted((sx * CORNER, sx * XC))
        fbox(b, "trav", side, x0, x1, -0.5, SLAB0, -T, 0.1)
    wall(b, side, "trav", -TZ, TZ, -0.5, FASCIA[0], ops)
    wall(b, side, "cream", -TZ, TZ, FASCIA[1], SLAB0, ops)
    fbox(b, "trav", side, -TZ, TZ, FASCIA[0], FASCIA[1], -T, 0.22)                  # the band
    for x in PIL:
        fbox(b, "trav", side, x - PW / 2, x + PW / 2, -0.5, FASCIA[0], 0.0, 0.12)
        fbox(b, "trav", side, x - PW / 2, x + PW / 2, FASCIA[1], SLAB0, 0.0, 0.12)
    for x, y in AC:
        ac(b, side, x, y)
    if side > 0:
        entrance(b)


def ac(b: B, side, x, y):
    """an air conditioner on the wall: the box, its dark grille and the two brackets"""
    fbox(b, "ac", side, x - 0.4, x + 0.4, y, y + 0.55, 0.06, 0.34)
    fbox(b, "dark", side, x - 0.3, x + 0.1, y + 0.08, y + 0.47, 0.34, 0.345)
    for dx in (-0.32, 0.32):
        fbox(b, "metal", side, x + dx - 0.02, x + dx + 0.02, y - 0.05, y + 0.02, 0.0, 0.36)


def entrance(b: B):
    """the port side's entrance: the lettering on the band, the plaques, the flags"""
    fquad(b, "letters", 1, -TZ, TZ, FASCIA[0], FASCIA[1], 0.222, (0.0, 0.0, 1.0, 1.0))
    for x, w, h in ((-4.81, 0.62, 0.8), (4.81, 0.9, 0.62), (0.0, 0.5, 0.7)):     # plaques and notice board on the piers
        fbox(b, "plaque", 1, x - w / 2, x + w / 2, 1.25, 1.25 + h, 0.12, 0.14)
    for x, (u0, u1) in ((-2.40, FLAG_UV["it"]), (2.40, FLAG_UV["eu"])):
        flag(b, x, u0, u1)


def flag(b: B, x, u0, u1):
    """a flag on a pole from the top of the band, slanting up and out (photo 3)"""
    a = math.radians(40)
    p0 = np.array((x, FASCIA[1] + 0.25, ZF + 0.12))
    p1 = p0 + 1.7 * np.array((0.0, math.sin(a), math.cos(a)))
    b.add("metal", trimesh.creation.cylinder(radius=0.02, segment=[p0, p1], sections=6))
    # the cloth hangs from the outer half of the pole, turned 50 degrees about it by the breeze (both flags blow
    # to the left in photo 3), so that it is not seen edge on from the front
    q0 = p0 + 0.5 * (p1 - p0)
    q1 = p1
    th = math.radians(50)
    down = math.cos(th) * np.array((0.0, -math.cos(a), math.sin(a))) + math.sin(th) * np.array((-1.0, 0.0, 0.0))
    drop = 0.62 * down
    v = np.array([q0, q1, q1 + drop, q0 + drop])
    m = trimesh.Trimesh(v, np.array([[0, 1, 2], [0, 2, 3]]), process=False)
    m.metadata["uv"] = np.array([(u0 / 640, 1.0), (u1 / 640, 1.0), (u1 / 640, 0.0), (u0 / 640, 0.0)])
    b.add("flags", m)


def ends(b: B):
    """the two short ends, blind (the south one faces the next house across a passage, the north one the annexe),
    the central block's sides over the wings' roofs, the roofs, the slab"""
    for x0, x1 in ((XS, XS + T), (XN - T, XN)):
        b.box("greige", x0, x1, -0.5, BAND, ZB, ZF)
        b.box("blue", x0, x1, BAND, CORN, ZB, ZF)
        ox = (x0 - 0.1, x1) if x0 == XS else (x0, x1 + 0.1)
        b.box("white", ox[0], ox[1], CORN, TOP_W, ZB - 0.1, ZF + 0.1)
        sx = -1 if x0 == XS else 1
        for z0, z1 in ((ZF - 0.45, ZF + 0.05), (ZB - 0.05, ZB + 0.45)):         # corner strips on the ends
            if sx < 0 and z0 < ZB:
                continue            # the south end's back corner: the arm along the canal carries the wall on
            e0, e1 = sorted((XS - 0.05, XS) if sx < 0 else (XN, XN + 0.05))
            b.box("white", e0, e1, BAND, CORN, z0, z1)
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (XC - T), sx * XC))
        b.box("blue", x0, x1, CORN, SLAB0, ZB, ZF)
    # the wings' roofs inside the parapet, and the parapet's inner face (the cornice boxes close the outside)
    for x0, x1 in ((XS + T, -XC), (XC, XN - T)):
        b.box("roof", x0, x1, CORN, ROOF_W, ZB + T, ZF - T)
    # the central block's slab, white, its top a grey membrane
    b.box("white", -XC - OVER, XC + OVER, SLAB0, SLAB1, ZB - OVER, ZF + OVER)
    b.box("roof", -XC - OVER + 0.2, XC + OVER - 0.2, SLAB1, SLAB1 + 0.03, ZB - OVER + 0.2, ZF + OVER - 0.2)


def roof_things(b: B):
    """the stairs' box behind the central block with the radio masts (photo 1, LiDAR), the solar panels on the north
    wing (orthophoto 2022), a few air conditioners on the south wing's roof"""
    bx0, bx1, bz0, bz1 = XC, 12.8, ZB + 0.8, ZB + 4.6
    b.box("blue", bx0, bx1, ROOF_W - 0.05, SLAB0, bz0, bz1)
    b.box("white", bx0, bx1 + 0.2, SLAB0, SLAB1 - 0.1, bz0 - 0.2, bz1 + 0.2)
    b.box("roof", bx0, bx1, SLAB1 - 0.1, SLAB1 - 0.07, bz0, bz1)
    for x, top in ((10.4, 19.4), (12.0, 20.0)):
        z = bz0 + 1.9
        base = SLAB1 - 0.1
        b.add("metal", trimesh.creation.cylinder(radius=0.05, segment=[(x, base, z), (x, top, z)], sections=8))
        for y, half in ((top - 0.9, 0.7), (top - 1.6, 0.5)):
            b.add("metal", trimesh.creation.cylinder(radius=0.02, segment=[(x - half, y, z), (x + half, y, z)], sections=6))
        b.add("metal", trimesh.creation.cylinder(radius=0.015, segment=[(x, top, z), (x, top + 1.2, z)], sections=5))
    # solar panels: rows along the world's east, tilted 20 degrees to the south, 2.9 m apart (orthophoto 2022)
    # a world direction W in the model frame is (W.U, W.N), N = (-U_z, U_x) the front's normal (to the port)
    e = np.array((U[0], -U[1]))             # world east
    s = np.array((U[1], U[0]))              # world south
    roof = sbox(XC + 4.2, ZB + T + 0.5, XN - T - 0.5, ZF - T - 0.5)
    centre = np.array((21.5, (ZB + ZF) / 2))
    tilt = math.radians(20)
    for k in range(4):
        c = centre + (k - 1.5) * 2.9 * s
        seg = LineString([tuple(c - 14 * e), tuple(c + 14 * e)]).intersection(roof.buffer(-0.6))
        if seg.is_empty or seg.length < 1.0:
            continue
        p0, p1 = np.array(seg.coords[0]), np.array(seg.coords[-1])
        half = 0.5
        lo, hi = ROOF_W + 0.25, ROOF_W + 0.25 + 2 * half * math.sin(tilt)
        pts = []
        for p in (p0, p1):
            pts.append((p + s * half * math.cos(tilt), lo))
            pts.append((p - s * half * math.cos(tilt), hi))
        a0, a1, b0, b1 = pts[0], pts[2], pts[3], pts[1]      # low edge p0, low edge p1, high edge p1, high edge p0
        v = np.array([(a0[0][0], a0[1], a0[0][1]), (a1[0][0], a1[1], a1[0][1]),
                      (b0[0][0], b0[1], b0[0][1]), (b1[0][0], b1[1], b1[0][1])])
        n = np.cross(v[1] - v[0], v[2] - v[0])
        faces = np.array([[0, 1, 2], [0, 2, 3]]) if n[1] > 0 else np.array([[0, 2, 1], [0, 3, 2]])
        m = trimesh.Trimesh(v, faces, process=False)
        length = float(np.linalg.norm(p1 - p0))
        m.metadata["uv"] = np.array([(0, 0), (length / 1.0, 0), (length / 1.0, 1), (0, 1)], float)
        b.add("pv", m)
        for p in (p0, p1, (p0 + p1) / 2):                     # the frames' legs
            hp = p - s * half * math.cos(tilt)
            b.box("metal", hp[0] - 0.03, hp[0] + 0.03, ROOF_W, hi, hp[1] - 0.03, hp[1] + 0.03)
    for x, z in ((-20.0, -3.0), (-17.5, -3.0), (-25.0, -6.5)):
        b.box("ac", x - 0.45, x + 0.45, ROOF_W, ROOF_W + 0.7, z - 0.35, z + 0.35)


# ------------------------------------------------------------------------------------------------- the other wings
# The rest of the school's block, around its courtyard (the world's building in the shape of a U, DBGT EDIFC_89404),
# drawn in the pattern and the colours of the fronts on the port, as the contributor asked: no photo shows it. The
# plans are the LiDAR's (DSM 1 m, model frame), the heights its roofs over the ground (1.1-1.45 all round):
# - the arm along the canal: three floors like the wings, its roof at 13.4 (12.15 m); its front on the canal, 60 m
#   from the notch at the slab's south end to the next building, 10.5 m deep, with a wing towards the courtyard at
#   its west end (16 m deep, 7.5 m wide) and a one-floor room beside it (6-7, 4.6 m); at its east end it takes in
#   the slab's back as far as the notch (the slab is 12.4 m deep there);
# - the north wing on the street and the annexe beside the slab: two floors, the roof at 9.4-9.6 (8.3 m), 10.5 m
#   deep, 40 m from the port road to the next building to the west; the annexe, as far back as the slab's back, in
#   its own white and red brick (photo 1), its fascia at 8.0 m.
# The ends against the next buildings are blind; the walls the wings share with the slab, and with the courtyard's
# red-roofed building, are not drawn.
class Block:
    def __init__(self, name, ring, floors, corn, top, roof, blind=(), shared=(), doors=(), style="wing"):
        self.name, self.ring, self.floors = name, [tuple(map(float, p)) for p in ring], floors
        self.corn, self.top, self.roof = corn, top, roof
        self.blind, self.shared, self.doors = set(blind), set(shared), set(doors)
        self.style = style

    def kind(self, i: int) -> str:
        return "shared" if i in self.shared else "blind" if i in self.blind else "windows"


ARM = Block("the arm along the canal",
            [(XS, ZB), (XS, -12.2), (-21.5, -12.2), (-26.70, -18.50), (19.84, -56.36), (29.94, -43.95),
             (24.12, -39.22), (20.65, -43.49), (-20.76, ZB)],
            floors=3, corn=CORN, top=12.15, roof=11.75, blind=(0, 4), shared=(8,), doors=(7,))
ROOM = Block("the one-floor room at the arm's west end", [(23.72, -37.10), (30.0, -37.03), (29.94, -43.95), (24.12, -39.22)],
             floors=1, corn=3.85, top=4.6, roof=4.2, shared=(0, 2))
# the annexe: the north wing's end on the port road, as far back as the slab's back (its lighter roof on the
# orthophoto), in its own dress (photo 1): see facade_annex
ANNEX = Block("the annexe", [(XN, ZF), (43.3, ZF), (47.49, ZB), (36.12, ZB), (XN, ZB)],
              floors=2, corn=6.30, top=8.0, roof=7.6, shared=(2, 4), style="annex")
NORTH = Block("the north wing", [(47.49, ZB), (58.83, -37.11), (49.13, -41.14), (36.12, ZB)],
              floors=2, corn=7.30, top=8.30, roof=7.85, blind=(1,), shared=(3,), doors=(2,))
BLOCKS = (ARM, ROOM, ANNEX, NORTH)
BAY = 4.45                          # a window pair every 4.45 m, as on the wings (11.2, 15.75, 20.2)


def bays(length: float):
    """The window pairs of a face: their centres, evenly along it, about BAY apart, clear of the corner strips;
    one window in the middle of a short face, none on a narrower one. Returns (centres, pairs?, bay width)."""
    if length < 2.6:
        return [], False, length
    n = int((length - 2.4 + 1.67) / BAY)
    if n < 1:
        return [length / 2], False, length
    w = length / n
    return [(k + 0.5) * w for k in range(n)], True, w


def _ext(k: float, depth: float) -> float:
    """how far a band standing depth out of the wall reaches past an outer corner (k = 1 / tan(half its angle))"""
    return depth * k + 0.01 if k else 0.0


def facade(blk: Block, length: float, kind: str, rng, ends: tuple[float, float], strips: tuple[bool, bool],
           door: bool = False) -> B:
    """One face of a wing, built straight along x from 0 to length with its face at z = ZF looking to +z (as the
    front on the port): the greige band, the light blue walls, the white cornice band, pilasters every two bays,
    white strips at the building's corners, windows in pairs on every floor, glass doors in the middle of a face on
    the courtyard, air conditioners here and there. ends: 1 / tan(half the angle) at an outer corner of the
    building, 0 elsewhere (_ext: how far the cornice reaches past the end to close the corner); strips: whether each
    end is a corner of the building; door: glass doors in the middle bay."""
    b = B()
    ops: list[Opening] = []
    centres, pairs, w = bays(length) if kind == "windows" else ([], False, length)
    door_at = min(centres, key=lambda c: abs(c - length / 2)) if (door and pairs) else None
    for fl in range(blk.floors):
        for c in centres:
            for x in ((c - PAIR, c + PAIR) if pairs else (c,)):
                if fl == 0 and c == door_at:
                    ops.append(Opening(x, 1.0, 0.0, HEAD, NARROW[6 if x < c else 7]))
                    continue
                rail = fl > 0
                ops.append(Opening(x, 1.0, FL[fl] + SILL, FL[fl] + HEAD, NARROW[_pick(rng, NARROW_KINDS, rail)]))
    wall(b, 1, "greige", 0.0, length, -0.5, BAND, ops)
    wall(b, 1, "blue", 0.0, length, BAND, blk.corn, ops)
    fbox(b, "white", 1, -_ext(ends[0], 0.1), length + _ext(ends[1], 0.1), blk.corn, blk.top, -T, 0.1)
    if pairs and len(centres) >= 4:
        for k in range(2, len(centres) - 1, 2):
            x = k * w
            fbox(b, "greige", 1, x - 0.15, x + 0.15, -0.5, BAND, 0.0, 0.05)
            fbox(b, "white", 1, x - 0.15, x + 0.15, BAND, blk.corn, 0.0, 0.05)
    for on, (x0, x1) in zip(strips, ((-0.05, 0.45), (length - 0.45, length + 0.05))):
        if on:
            fbox(b, "greige", 1, x0, x1, -0.5, BAND, 0.0, 0.05)
            fbox(b, "white", 1, x0, x1, BAND, blk.corn, 0.0, 0.05)
    if pairs and blk.floors > 1:
        for k in range(1, len(centres)):
            if k % 2 and rng.random() < 0.3:
                fl = int(rng.integers(1, blk.floors))
                ac(b, 1, k * w, FL[fl] - 0.18)
    return b


def wings(b: B):
    """the arm along the canal, its one-floor room and the north wing, face by face, and their roofs"""
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    seed = 100
    for blk in BLOCKS:
        ring = blk.ring
        n = len(ring)
        poly = Polygon(ring)
        ccw = poly.exterior.is_ccw          # in x, z: the outward normal (-t_z, t_x) needs the ring clockwise
        kinds = [blk.kind(i) for i in range(n)]

        def turn(i):
            """the inside angle at vertex i (radians) and whether it is an outer corner of the building"""
            a, o, c = np.array(ring[i - 1]), np.array(ring[i]), np.array(ring[(i + 1) % n])
            u, v = a - o, c - o
            ang = math.acos(max(-1.0, min(1.0, float(u @ v / np.linalg.norm(u) / np.linalg.norm(v)))))
            d1, d2 = o - a, c - o
            cross = float(d1[0] * d2[1] - d1[1] * d2[0])
            convex = (cross > 0) == ccw
            return (ang if convex else 2 * math.pi - ang), convex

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
                nb = (i - 1) % n if v == i else j          # the wing's other face at that corner
                ang, convex = turn(v)
                corner = convex and kinds[nb] != "shared"
                ends.append(1 / math.tan(ang / 2) if corner else 0.0)
                strips.append(corner)
            if blk.style == "annex":
                local = facade_annex(length, tuple(ends))
            else:
                local = facade(blk, length, kinds[i], np.random.default_rng(seed + i), tuple(ends), tuple(strips),
                               door=i in blk.doors)
            M = np.array([[t[0], 0, nrm[0], p[0] - ZF * nrm[0]],
                          [0, 1, 0, 0],
                          [t[1], 0, nrm[1], p[1] - ZF * nrm[1]],
                          [0, 0, 0, 1]], float)
            b.place(local, M)
        seed += 50
        # the roof inside the parapet, up to the walls the wing shares (where there is no parapet)
        inner = [poly.buffer(-T, join_style=2)]
        for i in range(n):
            if kinds[i] == "shared":
                inner.append(LineString([ring[i], ring[(i + 1) % n]]).buffer(T + 0.02, cap_style=2).intersection(poly))
        roof = unary_union(inner)
        for g in getattr(roof, "geoms", [roof]):
            if g.geom_type != "Polygon" or g.area < 0.5:
                continue
            flat = Polygon([(x, -z) for x, z in g.exterior.coords])
            m = trimesh.creation.extrude_polygon(flat, blk.roof - blk.corn)
            # (x, -z, h) -> (x, corn + h, z): a rotation, so the faces keep their winding
            m.apply_transform(np.array([[1, 0, 0, 0], [0, 0, 1, blk.corn], [0, -1, 0, 0], [0, 0, 0, 1]], float))
            b.add("roof", m)
    # a few air conditioners on the arm's roof
    for x, z in ((-12.0, -18.0), (-9.5, -20.0), (6.0, -33.0), (14.0, -40.5)):
        b.box("ac", x - 0.45, x + 0.45, ARM.roof, ARM.roof + 0.7, z - 0.35, z + 0.35)
    # on the annexe's roof, against the slab's end (photo 1, over its fascia): the grey concrete tower of the stairs
    # with a slit window, as high as the slab, and a lower white box beside it
    tz0, tz1 = -5.0, -1.2
    b.box("concrete", XN, XN + 2.35, ANNEX.roof - 0.05, 12.2, tz0, tz1)
    b.box("dark", XN + 0.85, XN + 1.1, 8.1, 9.75, tz1, tz1 + 0.02)
    b.box("white", XN + 2.35, XN + 3.55, ANNEX.roof - 0.05, 11.1, tz0 + 1.0, tz1 - 0.3)
    b.box("coping", XN + 2.3, XN + 3.6, 11.1, 11.2, tz0 + 0.95, tz1 - 0.25)


ANNEX_BRICK = ((-0.5, 1.45), (2.95, 4.80))           # the red brick bands (photo 1, scaled on the slab's floors)
ANNEX_RIBBON = ((1.45, 2.95, 0.0, 0.5), (4.80, 6.30, 0.5, 1.0))   # the ribbon windows: y0, y1, v0, v1 in tex_ribbon


def facade_annex(length: float, ends: tuple[float, float]) -> B:
    """One face of the annexe, built like facade (along x, its face at z = ZF looking to +z), in its own dress
    (photo 1, the right edge): a white concrete frame, its pillars at the ends and about every 4.2 m, the red brick
    bands and the ribbon windows of the two floors between them, set back in the brick; on top a white beam, the
    white fascia and its deeper top edge."""
    b = B()
    n = max(1, round(length / 4.2))
    w = length / n
    pillars = [min(max(k * w, 0.15), length - 0.15) for k in range(n + 1)]
    for y0, y1 in ANNEX_BRICK:
        fbox(b, "brick", 1, 0.0, length, y0, y1, -T, 0.0)
    for y0, y1, v0, v1 in ANNEX_RIBBON:
        for xa, xb in zip(pillars, pillars[1:]):
            xa, xb = xa + 0.15, xb - 0.15
            fquad(b, "ribbon", 1, xa, xb, y0, y1, -0.12, (xa / RIBBON, v0, xb / RIBBON, v1))
            fbox(b, "white", 1, xa, xb, y0 - 0.05, y0, -0.12, 0.04)                 # the sill
    for x in pillars:
        fbox(b, "white", 1, x - 0.15, x + 0.15, -0.5, ANNEX.corn, -T, 0.12)
    fbox(b, "white", 1, -_ext(ends[0], 0.08), length + _ext(ends[1], 0.08), ANNEX.corn, 6.65, -T, 0.08)
    fbox(b, "white", 1, -_ext(ends[0], 0.22), length + _ext(ends[1], 0.22), 6.65, 7.5, -T, 0.22)
    fbox(b, "white", 1, -_ext(ends[0], 0.35), length + _ext(ends[1], 0.35), 7.5, ANNEX.top, -T, 0.35)
    return b


# ------------------------------------------------------------------------------------------------- the fence
def seg_box(b: B, mat, p0, p1, y0, y1, th):
    """a straight piece of wall in plan from p0 to p1 (x, z), th thick"""
    p0, p1 = np.array(p0, float), np.array(p1, float)
    d = p1 - p0
    length = float(np.hypot(*d))
    m = trimesh.creation.box((length, y1 - y0, th))
    ang = math.atan2(-d[1], d[0])
    M = trimesh.transformations.rotation_matrix(ang, (0, 1, 0))
    m.apply_transform(M)
    c = (p0 + p1) / 2
    m.apply_translation((c[0], (y0 + y1) / 2, c[1]))
    b.add(mat, m)


def rail_quad(b: B, p0, p1, y0, y1):
    p0, p1 = np.array(p0, float), np.array(p1, float)
    length = float(np.hypot(*(p1 - p0)))
    v = np.array([(p0[0], y0, p0[1]), (p1[0], y0, p1[1]), (p1[0], y1, p1[1]), (p0[0], y1, p0[1])])
    m = trimesh.Trimesh(v, np.array([[0, 1, 2], [0, 2, 3]]), process=False)
    m.metadata["uv"] = np.array([(0, 0), (length / 0.6, 0), (length / 0.6, 1), (0, 1)], float)
    b.add("rail", m)


WALL_TOP, COPING, RAIL_TOP = 0.75, 0.83, 2.05


def fence_run(b: B, p0, p1):
    """the low trachyte wall with its coping and the railing on it, posts every 2 m"""
    seg_box(b, "stone", p0, p1, -0.4, WALL_TOP, 0.32)
    seg_box(b, "coping", p0, p1, WALL_TOP, COPING, 0.38)
    rail_quad(b, p0, p1, COPING, RAIL_TOP)
    p0, p1 = np.array(p0, float), np.array(p1, float)
    n = max(1, int(np.hypot(*(p1 - p0)) / 2.0))
    for k in range(n + 1):
        p = p0 + (p1 - p0) * k / n
        b.box("metal", p[0] - 0.03, p[0] + 0.03, COPING, RAIL_TOP + 0.03, p[1] - 0.03, p[1] + 0.03)


def fence(b: B):
    z = FENCE
    corner = (FENCE_X[1], z)
    back_to = (FENCE_X[1] + 3.3, 0.6)                 # the fence turns back to the annexe's corner (DBGT)
    fence_run(b, (FENCE_X[0], z), (-GATE - 0.3, z))
    fence_run(b, (GATE + 0.3, z), corner)
    fence_run(b, corner, back_to)
    for sx in (-1, 1):                                 # the gate's pillars, rendered, with a cap
        x = sx * (GATE + 0.3)
        b.box("pillar", x - 0.3, x + 0.3, -0.4, 2.3, z - 0.3, z + 0.3)
        b.box("coping", x - 0.36, x + 0.36, 2.3, 2.4, z - 0.36, z + 0.36)
        # the gate's leaves, open against the forecourt side
        hx = sx * GATE
        rail_quad(b, (hx, z - 0.3), (hx, z - 0.3 - GATE + 0.05), 0.05, 2.0)
        b.box("metal", hx - 0.03, hx + 0.03, 0.05, 2.0, z - 0.32 - GATE, z - 0.3)


# ------------------------------------------------------------------------------------------------- model.json
def collide() -> list[dict]:
    r = lambda v: round(v, 2)  # noqa: E731
    out = [
        {"box": [r(XS), r(ZB), r(XN), r(ZF)], "top": TOP_W},
        {"box": [r(-XC), r(ZB), r(XC), r(ZF)], "top": SLAB1},
        {"box": [r(FENCE_X[0]), r(FENCE - 0.19), r(-GATE - 0.6), r(FENCE + 0.19)], "top": RAIL_TOP},
        {"box": [r(GATE + 0.6), r(FENCE - 0.19), r(FENCE_X[1]), r(FENCE + 0.19)], "top": RAIL_TOP},
        {"poly": [[r(FENCE_X[1] - 0.2), r(FENCE + 0.19)], [r(FENCE_X[1] + 0.2), r(FENCE + 0.19)],
                  [r(FENCE_X[1] + 3.5), r(0.6)], [r(FENCE_X[1] + 3.1), r(0.6)]], "top": RAIL_TOP},
    ]
    for sx in (-1, 1):
        x = sx * (GATE + 0.3)
        out.append({"box": [r(x - 0.3), r(FENCE - 0.3), r(x + 0.3), r(FENCE + 0.3)], "top": 2.4})
    for blk in BLOCKS:
        out.append({"poly": [[r(x), r(z)] for x, z in blk.ring], "top": blk.top})
    return out


# what the world's outline of the school still has behind the back wall, cut away with the slab (it would stand up
# behind the back front): the stairs' tower behind the central block and the deeper back of the north wing; and the
# whole of the world's building around the courtyard (its outline in the published world, model frame), which the
# wings replace: no strip of it is left between them and the slab
CARVE_EXTRA = [[[-3.0, -14.4], [3.6, -14.4], [3.6, ZB], [-3.0, ZB]],
               [[15.8, -12.4], [XN + 0.1, -12.4], [XN + 0.1, ZB], [15.8, ZB]],
               [[43.18, 0.35], [58.78, -36.7], [48.09, -40.94], [35.72, -9.68], [30.2, -9.75], [30.25, -11.91],
                [15.99, -12.13], [16.1, -9.58], [3.47, -9.54], [3.37, -14.14], [-2.85, -14.08], [-2.78, -9.92],
                [-17.46, -9.67], [-17.56, -12.75], [2.67, -28.04], [2.13, -28.81], [20.26, -44.77], [24.29, -40.22],
                [23.72, -37.1], [30.0, -37.03], [29.91, -45.22], [20.18, -57.31], [-27.02, -18.86], [-21.51, -12.16],
                [-29.22, -12.19], [-29.2, 0.0], [-21.9, -0.04], [-21.91, 0.5]]]


SOURCES = [
    {"photo": "own:Francesco, the front on the port seen from the sea across the quay car park (photo sent by the contributor)",
     "note": "the composition of the front: two wings of three floors and a central block of four under an overhanging slab, "
             "the window columns (pairs near the block, single wider windows at the ends), the white pilasters and cornice "
             "band, the greige ground floor band, the five travertine pilasters, the air conditioners, the garage door, "
             "the radio masts and the stairs' box on the roof; the floor levels scaled from it on the LiDAR heights; at its right "
             "edge the annexe: the white concrete frame and fascia, the red brick bands, the ribbon windows of its two "
             "floors, the grey tower and the white box on its roof"},
    {"photo": "own:Francesco, the entrance from the south-east, an older photo (photo sent by the contributor)",
     "note": "the lettered band with the emblems and 'Carloforte', the glass doors with transoms, the plaques, the flags, "
             "the windows' railings, the fence: trachyte wall, coping, railing of bars, the rendered gate pillars"},
    {"photo": "dbgt:EDIFC_89404", "note": "the front on the port (the line from 3432.1, -256.7 to 3404.0, -322.5), the depth"},
    {"photo": "dbgt:EL_DIV_131818", "note": "the fence on the road, 9.15 m in front of the building, and its return to the annexe"},
    {"photo": "lidar:Regione Sardegna 2008 DSM/DTM 1 m",
     "note": "the ends of the slab (0.3 and 59.8 m along the front), the wings' roof at 12.35 m and the central block's at "
             "15.8 m over the forecourt (1.22), the central block between 19.6 and 39.2 m, the back 10 m behind the front; "
             "the other wings' plans and roofs: the arm along the canal (12.15 m, 10.5 m deep, its wing towards the "
             "courtyard and the one-floor room at its west end), the north wing and the annexe (8.3 m, 10.5 m deep)"},
    {"photo": "ortho:Regione Sardegna 10 cm orthophoto 2022",
     "note": "the roof: the four rows of solar panels on the north wing, the zebra crossing to the gate; the outline of "
             "the wings around the courtyard"},
]


def main():
    b = B()
    front(b, 1)
    front(b, -1)
    ends(b)
    roof_things(b)
    wings(b)
    fence(b)
    mats = materials()
    tris = b.save(OUT / "model.glb", mats)
    meta = {
        "name": 'Istituto Tecnico Nautico "C. Colombo"',
        "x": round(CX, 3), "z": round(CZ, 3), "y": Y0, "yaw": round(YAW, 5),
        "carve": [[[round(x, 2), round(z, 2)] for x, z in ring] for ring in CARVE_EXTRA],
        # the old block until the world is rebuilt: the slab and what stood behind its back wall; and for good the
        # world's fence on the DBGT line, which the model rebuilds with its wall, railing and open gate
        "hide": [[round(v, 2) for v in bx] for bx in (
            (XS - 0.1, -12.5, XN + 0.1, ZF + 1.0), (-3.1, -14.6, 3.7, -9.0),
            (FENCE_X[0] - 0.5, FENCE - 0.6, FENCE_X[1] + 0.6, FENCE + 0.6),
            (FENCE_X[1] - 0.2, 0.1, FENCE_X[1] + 3.8, FENCE + 0.6))],
        "collide": collide(),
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
