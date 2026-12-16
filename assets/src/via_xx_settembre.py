"""Via XX Settembre, its first stretch from the harbour: both rows of houses from no. 41 (north side) and the house
opposite it, east to the square on the harbour, as in the contributor's two photos.

Where it is:
- The house fronts are the published world's outlines of these houses (OSM, DBGT and the building overrides of the
  release, their wall corners as in buildings/3_0.glb), so every model stands where the old house stood, and the
  house numbers of the regional survey (Regione Sardegna, "Civici centri urbani - Accessibilita'") put the doors:
  odd numbers on the north side, counted from the west, no. 41 at 3295.8, -607.9 and no. 43 at 3299.5, -607.1.
- Photo 1 (own: no. 41) looks north-east at no. 41 from the street: a yellow house with a rusticated ground floor
  (horizontal courses of about half a metre), an arched door with a fan grille in its fanlight and the plaque 41,
  a moulded cornice and on it a stone balustrade (square posts, four turned balusters between two), which closes
  a roof terrace over the eastern part and runs in front of the upper floor of the western part; that floor has a
  French window with a small iron balcony and a window with louvred shutters, quoins at its corner and a cornice
  with brackets. Faded yellow paint, peeled in patches. Across Via Don Nicolo Segni (the lane at the house's east
  end) the green corner house, its corner cut on the slant: yellow string course, cornice and corner strips, on the
  cut corner a balcony with a white railing on brackets over an arched shop door with a striped awning (red, white,
  green), the TABACCHI sign on the street front, a no-entry sign and the brown museum sign on a pole at the lane's
  mouth.
- Photo 2 (own: the street towards the harbour) looks east from the lane's mouth: on the left the green house of the
  tobacconist, then a salmon-pink house with two white balconies one over the other, an ochre one with iron
  balconies and a lantern on a bracket; on the right the restaurant's house (sage green upper floors with cream
  pilaster strips and window surrounds, white balconies on cream brackets and white louvred shutters, an orange
  ground floor with glazed wooden doors, an arched door and a long cream awning), the pink house with the dark LUXORO board, a peach
  one, a pale yellow and a pale grey-green one, the red house at the square. The houses the photos do not show
  (beyond the lantern on the north side, opposite no. 41) take the street's colours, said so in the sources.
- Heights: the LiDAR 2008 (the world's building tops); the ground floors and floors from the photos.
- Roofs: tiled hips (the 2022 orthophoto shows tiled roofs over this row), the tobacconist's flat roof with its TV
  aerials (photo 1), the terrace of no. 41 (the pale terrace of the orthophoto; LiDAR 5 m over the street).

The textures are drawn here, not taken from the photos (people and number plates in them): plaster in each house's
colour with weathering, the rustication, the shutters, doors and shop fronts, the railings, the awnings and the
signs.

Two models, one per side of the street (each has its own hide boxes): assets/models/via_xx_settembre_nord and
via_xx_settembre_sud. Run: .venv/bin/python assets/src/via_xx_settembre.py
"""
from __future__ import annotations

import io
import json
import math
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy.ndimage import gaussian_filter
from shapely.geometry import LineString, Point, Polygon
from shapely.geometry import box as shapely_box
from shapely.ops import unary_union
from trimesh.visual.material import PBRMaterial

ROOT = Path(__file__).resolve().parent.parent.parent
MODELS = ROOT / "assets" / "models"
NAMES = {"N": "via_xx_settembre_nord", "S": "via_xx_settembre_sud"}
FONT_DIRS = (Path("/usr/share/fonts/truetype/dejavu"), Path("/usr/share/fonts/truetype/liberation"),
             Path("/usr/share/fonts/truetype/freefont"))


def _font(size: int, names=("DejaVuSerif-Bold.ttf", "LiberationSerif-Bold.ttf", "FreeSerifBold.ttf")):
    """A bold serif where installed (the model is regenerated at publish time, on CI runners too); Pillow's
    default where none is: never a crash over the lettering."""
    for d in FONT_DIRS:
        for n in names:
            if (d / n).exists():
                return ImageFont.truetype(str(d / n), size)
    return ImageFont.load_default(size)


def _sans(size: int):
    return _font(size, ("DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf", "FreeSansBold.ttf"))


# ------------------------------------------------------------------------------------------------- the frame
# Both models share one origin on the street's axis (nav.json, the node at 3330.6, -594.8) and its direction from
# the junction west of no. 41 to the harbour square: the model's +x runs east along the street, +z to its south.
ORIGIN = (3330.6, -594.8)
_U = (3393.0 - 3276.4, -579.9 + 608.2)
_L = math.hypot(*_U)
U = (_U[0] / _L, _U[1] / _L)
YAW = math.atan2(-U[1], U[0])
Y0 = 1.08                           # the game's ground at the origin (terrain tiles of the world release)
_C, _S = math.cos(YAW), math.sin(YAW)


def to_model(x, z):
    dx, dz = x - ORIGIN[0], z - ORIGIN[1]
    return (dx * _C - dz * _S, dx * _S + dz * _C)


def to_world(x, z):
    return (ORIGIN[0] + x * _C + z * _S, ORIGIN[1] - x * _S + z * _C)


# ------------------------------------------------------------------------------------------------- the houses
# The world's outlines (local x, z; the wall corners of the published world release, buildings/3_0.glb, and its
# collision outlines where a corner is not a wall's): the models stand on them and cut them out. Where the world has
# one block for several houses (the DBGT's), the houses are its slices between their party walls (the LiDAR's steps
# in height, the photos' changes of colour), cut square to the street; a block deeper than a house is cut at the
# house's depth and keeps the rest.
N0 = [(3280.221, -611.527), (3288.433, -609.633), (3292.105, -625.253), (3283.823, -627.159)]   # no. 41, west part
N1 = [(3289.4, -614.6), (3288.9, -608.6), (3303.4, -606.2), (3305.0, -614.3)]   # no. 41, terrace (add_venti_settembre_bianca)
N2 = [(3309.1, -614.6), (3307.1, -604.5), (3315.9, -602.9), (3323.6, -600.7), (3326.3, -613.6)]  # add_venti_settembre_est
B3 = [(3323.6, -600.7), (3331.921, -598.391), (3334.74, -612.198), (3326.3, -613.6)]
B4 = [(3331.921, -598.391), (3348.002, -594.75), (3350.355, -607.528), (3334.415, -610.369)]
B7 = [(3350.313, -594.122), (3382.143, -586.255), (3383.846, -593.089), (3380.299, -593.76), (3381.855, -599.464),
      (3368.016, -602.521), (3366.887, -597.325), (3364.533, -597.998), (3365.635, -603.039), (3352.779, -605.745)]
BS1 = [(3313.701, -570.907), (3318.744, -593.02), (3305.746, -596.349), (3299.462, -565.733), (3313.017, -562.81),
       (3314.283, -567.984), (3311.358, -568.528), (3311.941, -571.331)]
BS2 = [(3327.096, -579.894), (3328.629, -590.492), (3318.744, -593.02), (3316.297, -582.695)]
BS3 = [(3331.183, -590.04), (3328.682, -574.876), (3335.69, -573.647), (3336.083, -575.353), (3341.648, -574.067),
       (3344.25, -586.71)]
BS5 = [(3335.6, -566.4), (3340.8, -565.4), (3341.7, -569.2), (3345.3, -568.5), (3345.6, -570.0), (3347.6, -569.4),
       (3348.2, -572.6), (3346.8, -572.9), (3347.5, -576.0), (3351.7, -575.2), (3353.272, -584.4), (3344.25, -586.71),
       (3341.2, -572.4), (3328.7, -574.9), (3325.1, -553.0), (3339.9, -550.0), (3341.7, -561.1), (3334.8, -562.3)]
S7 = [(3359.526, -582.809), (3353.272, -584.4), (3351.366, -573.527), (3357.276, -572.272)]
BS8 = [(3380.043, -577.214), (3364.888, -581.037), (3361.4, -564.5), (3369.1, -562.7), (3365.2, -544.8), (3372.3, -543.5)]

# the colours (photos; the houses they do not show in the street's colours)
COL = {
    "giallo41": (226, 196, 92), "verde": (146, 182, 70), "giallo": (236, 204, 84), "salmone": (222, 150, 128),
    "ocra": (212, 166, 78), "crema": (236, 226, 202), "azzurro": (172, 196, 212), "giallo2": (232, 200, 104),
    "albicocca": (232, 178, 134), "verdino": (190, 208, 166), "sabbia": (226, 198, 146), "salvia": (126, 152, 100),
    "arancio": (226, 128, 56), "terracotta": (198, 98, 74), "rosa": (226, 152, 160), "rosa_pt": (206, 112, 90),
    "pesca": (238, 188, 146), "paglia": (240, 222, 152), "pesca2": (236, 198, 160), "grigioverde": (204, 208, 186),
    "rosso": (172, 60, 50), "bianco": (238, 236, 228),
}


def S(**kw):
    """a front's spec with its defaults: see Front"""
    base = dict(gf=4.0, floors=[4.2, 7.2], eave=10.6, bays=[], upper=[], gfo=[], awn=[], shut="white",
                lesene=(True, True), lesene_mid=[], surround="plain", rail="white", cornice=0.45, plinth=True,
                gfw=None, lanterns=[], string=True, parapet=0.0, balw=None)
    base.update(kw)
    return base


# A house: its block (the world's outline it is cut from), its span along the block's street front (the world x of
# its party walls there, None: to the block's end), its depth at most, its ground (base: the game's terrain at its
# front) and the LiDAR's top over it (above base). fronts: ("street", spec), ("west" | "east", spec) the face at
# that end going back from the street (a lane, the square), or (A, B, spec) a face given by its ends.
HOUSES = [
    # ------------------------------------------------------------------ north side, west to east
    dict(id="n41", side="N", old=[N0, N1], special="h41", base=1.33, top=10.1, wall="giallo41", trim="giallo41"),
    # the tobacconist's: its corner on the lane is cut (photo 1: the arched shop door under the striped awning and
    # the balcony over it on that short face, the TABACCHI sign at its edge on Via XX Settembre); ground floor to
    # 4.75 m under a yellow string course, cornice and parapet to 9.4 m (LiDAR), a flat roof with TV aerials
    dict(id="n_tabacchi", side="N", old=[N2], base=1.27, top=9.4, wall="verde", trim="giallo", roof="flat",
         ring=[(3309.1, -614.6), (3307.42, -606.07), (3308.67, -604.21), (3315.9, -602.9), (3323.6, -600.7),
               (3326.3, -613.6)],
         aerials=[(3313.5, -608.6), (3318.0, -607.4)],
         fronts=[((3307.42, -606.07), (3308.67, -604.21), S(gf=4.75, floors=[4.95], eave=8.9, bays=[1.12], upper=["b"],
                                                           balw=2.3, gfo=[(1.12, 1.5, "archshop")],
                                                           awn=[(0.22, 2.02, "rgw", 3.6)], lesene=(False, False),
                                                           parapet=0.5)),
                 ((3308.67, -604.21), (3315.9, -602.9), S(gf=4.75, floors=[4.95], eave=8.9, bays=[1.6, 5.0],
                                                         upper=[".b"], gfo=[(1.6, 1.1, "shopwin"), (5.0, 1.1, "shopdoor")],
                                                         awn=[(0.85, 2.35, "rgw", 3.55), (4.2, 5.8, "yw", 3.4)],
                                                         lesene=(False, False), parapet=0.5, sign=("tabacchi", 0.3))),
                 ((3315.9, -602.9), (3323.6, -600.7), S(gf=4.75, floors=[4.95], eave=8.9, bays=[2.3, 5.6],
                                                         upper=["ww"], gfo=[(2.3, 1.6, "shopwin"), (5.6, 1.0, "shopdoor")],
                                                         awn=[(1.35, 3.25, "yw", 3.3)], lesene=(False, True), parapet=0.5)),
                 ((3309.1, -614.6), (3307.42, -606.07), S(gf=4.75, floors=[4.95], eave=8.9, bays=[3.0, 6.0],
                                                           upper=["w."], gfo=[(4.2, 1.0, "door_brown")],
                                                           lesene=(False, False), parapet=0.5))]),
    # photo 2, the north side towards the harbour: the salmon house with its white balconies one over the other,
    # the ochre one with iron balconies and a lantern; beyond, the street's colours
    dict(id="n_salmone", side="N", block=B3, base=1.25, top=13.8, wall="salmone", trim="bianco",
         fronts=[("street", S(gf=4.0, floors=[4.2, 7.4], eave=11.4, bays=[1.6, 4.3, 7.0], upper=["wbw", "wbw"],
                              gfo=[(1.6, 1.2, "shop"), (4.3, 1.0, "door_brown"), (7.0, 1.4, "shopwin")],
                              awn=[(0.8, 2.4, "yw", 3.1)]))]),
    dict(id="n_ocra", side="N", block=B4, span=(None, 3337.4), base=1.2, top=13.0, wall="ocra", trim="giallo",
         fronts=[("street", S(gf=4.0, floors=[4.2, 7.3], eave=11.0, bays=[1.5, 4.0], upper=["iw", "iw"],
                              shut="brown", rail="iron", gfo=[(1.5, 1.0, "door_brown"), (4.0, 1.8, "garage")],
                              lanterns=[(2.75, 3.9)], lesene=(False, True)))]),
    dict(id="n_crema", side="N", block=B4, span=(3337.4, 3342.6), base=1.17, top=12.5, wall="crema", trim="bianco",
         fronts=[("street", S(gf=3.8, floors=[4.0, 7.0], eave=10.6, bays=[1.4, 3.8], upper=["ww", "bw"], shut="green",
                              gfo=[(1.4, 1.0, "door_green"), (3.8, 1.4, "shopwin")]))]),
    dict(id="n_azzurro", side="N", block=B4, span=(3342.6, None), base=1.11, top=9.6, wall="azzurro", trim="bianco",
         fronts=[("street", S(gf=3.8, floors=[4.0], eave=7.9, bays=[1.5, 4.0], upper=["bw"],
                              gfo=[(1.5, 1.0, "shopdoor"), (4.0, 1.4, "shopwin")]))]),
    dict(id="n_giallo", side="N", block=B7, span=(None, 3356.0), base=1.09, top=13.2, wall="giallo2", trim="bianco",
         fronts=[("street", S(gf=4.0, floors=[4.2, 7.3], eave=11.2, bays=[1.5, 4.2], upper=["iw", "iw"], shut="green",
                              rail="iron", gfo=[(1.5, 1.0, "door_brown"), (4.2, 1.5, "shop")],
                              lanterns=[(2.85, 3.9)]))]),
    dict(id="n_albicocca", side="N", block=B7, span=(3356.0, 3364.0), base=1.08, top=13.6, wall="albicocca",
         trim="crema",
         fronts=[("street", S(gf=4.1, floors=[4.3, 7.2, 10.0], eave=12.5, bays=[1.5, 4.1, 6.7],
                              upper=["wbw", "wbw", "www"],
                              gfo=[(1.5, 1.0, "door_brown"), (4.1, 1.6, "shopwin"), (6.7, 1.0, "shopdoor")]))]),
    dict(id="n_verdino", side="N", block=B7, span=(3364.0, 3374.0), base=1.0, top=13.8, wall="verdino", trim="bianco",
         fronts=[("street", S(gf=4.0, floors=[4.2, 7.3], eave=11.4, bays=[1.8, 5.1, 8.4], upper=["wbw", "www"],
                              shut="grey", gfo=[(1.8, 1.0, "door_green"), (5.1, 1.6, "shopwin"), (8.4, 1.0, "shopdoor")],
                              awn=[(4.1, 9.2, "cream", 3.2)]))]),
    dict(id="n_angolo", side="N", block=B7, span=(3374.0, None), base=1.01, top=13.0, wall="pesca", trim="bianco",
         fronts=[("street", S(gf=4.0, floors=[4.2, 7.3], eave=10.8, bays=[1.6, 4.3, 7.0], upper=["wbw", "www"],
                              gfo=[(1.6, 1.0, "door_brown"), (4.3, 1.6, "shopwin"), (7.0, 1.6, "shopwin")])),
                 ("east", S(gf=4.0, floors=[4.2, 7.3], eave=10.8, bays=[1.7, 4.6], upper=["bw", "ww"],
                            gfo=[(2.3, 1.6, "shopwin"), (5.2, 1.0, "shopdoor")]))]),
    # ------------------------------------------------------------------ south side, west to east
    # photo 2, on the right: the restaurant's house (sage green over an orange ground floor, cream pilaster strips
    # and eared window frames, white balconies on cream brackets, the arched door and the long cream awning), the
    # pink one with the LUXORO board, a tall peach one, a pale yellow and a peach one, the pale grey-green, the red
    # house on the square
    dict(id="s_ristorante", side="S", block=BS1, depth=13.0, base=1.29, top=10.6, wall="salvia", trim="crema",
         fronts=[("street", S(gf=4.0, floors=[4.2, 6.9], eave=9.6, bays=[1.7, 5.0, 8.4, 11.7], upper=["bbbb", "wwww"],
                              lesene_mid=[3.35, 6.7, 10.05], surround="ear",
                              gfw=[(0.0, 3.35, "terracotta"), (3.35, 99.0, "arancio")],
                              gfo=[(1.7, 1.0, "win"), (5.0, 1.6, "cafe"), (8.4, 1.3, "archwood"),
                                   (11.7, 1.6, "cafe")],
                              awn=[(3.75, 13.2, "cream", 3.4)], lanterns=[(6.7, 2.9)])),
                 ("west", S(gf=4.0, floors=[4.2, 6.9], eave=9.6, bays=[3.0, 6.5, 10.0], upper=["w.w", "www"],
                            gfw=[(0.0, 99.0, "terracotta")], gfo=[(8.2, 0.9, "door_brown")]))]),
    dict(id="s_rosa", side="S", block=BS2, base=1.28, top=13.5, wall="rosa", trim="bianco",
         fronts=[("street", S(gf=4.3, floors=[4.5, 7.2, 9.9], eave=12.4, bays=[2.0, 5.1, 8.2],
                              upper=["bbw", "bbw", "www"], gfw=[(0.0, 99.0, "rosa_pt")],
                              gfo=[(2.6, 1.1, "shopdoor"), (5.6, 1.0, "door_brown"), (8.2, 1.6, "shopwin")],
                              board=("luxoro", 2.6, 3.35), lanterns=[(1.55, 2.7), (3.65, 2.7)]))]),
    dict(id="s_pesca", side="S", block=BS3, span=(None, 3338.0), depth=14.0, base=1.19, top=14.5, wall="pesca",
         trim="bianco",
         fronts=[("street", S(gf=4.0, floors=[4.2, 7.1, 10.0], eave=12.9, bays=[1.8, 4.9], upper=["bb", "bb", "ww"],
                              gfo=[(1.8, 1.0, "door_brown"), (4.9, 1.4, "shopwin")]))]),
    dict(id="s_paglia", side="S", block=BS3, span=(3338.0, None), depth=14.0, base=1.16, top=8.0, wall="paglia",
         trim="bianco",
         fronts=[("street", S(gf=3.8, floors=[4.0], eave=7.0, bays=[1.6, 4.6], upper=["ww"], shut="green",
                              gfo=[(1.6, 1.0, "door_green"), (4.6, 1.6, "shopwin")]))]),
    dict(id="s_pesca2", side="S", block=BS5, depth=12.0, base=1.11, top=9.9, wall="pesca2", trim="bianco",
         fronts=[("street", S(gf=3.9, floors=[4.1, 6.6], eave=9.0, bays=[1.7, 4.6, 7.5], upper=["bwb", "www"],
                              gfo=[(1.7, 1.0, "door_brown"), (4.6, 1.5, "shop"), (7.5, 1.0, "shopdoor")]))]),
    dict(id="s_grigioverde", side="S", block=S7, base=1.07, top=12.0, wall="grigioverde", trim="bianco",
         fronts=[("street", S(gf=4.0, floors=[4.2, 7.2], eave=10.7, bays=[1.7, 4.6], upper=["bw", "ww"], shut="grey",
                              gfo=[(1.7, 1.0, "door_green"), (4.6, 1.5, "shopwin")]))]),
    dict(id="s_rosso", side="S", block=BS8, depth=11.0, base=1.11, top=12.8, wall="rosso", trim="giallo",
         fronts=[("street", S(gf=4.2, floors=[4.4, 7.5], eave=11.4, bays=[1.8, 4.8, 7.8, 10.8, 13.8],
                              upper=["wbbbw", "wwwww"],
                              gfo=[(1.8, 1.0, "door_brown"), (4.8, 1.6, "shopwin"), (7.8, 1.0, "shopdoor"),
                                   (10.8, 1.6, "shopwin"), (13.8, 1.0, "door_green")])),
                 ("east", S(gf=4.2, floors=[4.4, 7.5], eave=11.4, bays=[1.8, 4.8, 7.8], upper=["wbw", "www"],
                            gfo=[(2.4, 1.6, "shopwin"), (6.0, 1.0, "shopdoor")]))]),
]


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


def _plaster(rgb, n, seed, amount, blotch, patches):
    """painted plaster as a float array: grain, soft weathering clouds, streaks running down from the sills and
    the cornice, and (patches > 0) paint peeled in patches down to the grey plaster, with a darker rim"""
    f = _fbm(n, seed) * amount + _noise(n, 40, seed + 9) * blotch
    streak = gaussian_filter(np.random.default_rng(seed + 3).standard_normal((n, n)), (60, 1.2), mode="wrap")
    f = f + 0.014 * streak / (streak.std() + 1e-9)
    c = np.array(rgb, float)[None, None, :] * (1 + f[..., None])
    if patches:
        p = _noise(n, 14, seed + 5) + 0.5 * _noise(n, 4, seed + 6)
        cut = np.quantile(p, 1 - patches)
        inside = np.clip((p - cut) * 6, 0, 1)[..., None]
        rim = np.clip(1 - np.abs(p - cut) * 9, 0, 1)[..., None]
        bare = np.array((196, 186, 160), float) * (1 + 0.05 * _fbm(n, seed + 7)[..., None])
        c = c * (1 - inside) + bare * inside
        c = c * (1 - 0.16 * rim)
    return np.clip(c, 0, 255)


def tex_plaster(rgb, seed, amount=0.018, blotch=0.03, patches=0.0, n=512) -> Image.Image:
    """a house's walls, 3 m to the repeat"""
    return _jpeg(Image.fromarray(_plaster(rgb, n, seed, amount, blotch, patches).astype(np.uint8)))


def tex_bugnato(rgb, seed=41, n=512) -> Image.Image:
    """the rusticated ground floor of no. 41 (photo 1): two courses to the repeat (TILE: 0.35 m each), each a soft
    band, lit along its upper edge and shaded along the joint under it; the paint peeled in patches as above"""
    c = _plaster(rgb, n, seed, 0.02, 0.03, 0.16)
    v = (np.arange(n) / n * 2.0) % 1.0                  # 0 at the top of a course
    shade = np.where(v < 0.05, 0.62 + v * 4, np.where(v < 0.12, 1.08, 1.0 - 0.06 * (v - 0.12)))
    shade = np.where(v > 0.94, 0.78, shade)
    c = c * shade[:, None, None]
    return _jpeg(Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)))


def tex_tiles(n=512, seed=5) -> Image.Image:
    """Marseille tiles, 1 m square: three courses, four tiles across with two ribs each, faded terracotta"""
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
    base = np.array((190, 116, 84), float)
    c = base[None, None, :] * (0.8 + 0.2 * rib)[..., None] * (0.86 + 0.14 * edge)[..., None] * lap[..., None]
    c *= tint[..., None]
    moss = np.clip(_noise(n, 30, seed + 2) - 1.1, 0, 1)[..., None]
    c = c * (1 - 0.35 * moss) + np.array((120, 112, 92)) * 0.35 * moss
    c *= (1 + 0.07 * _fbm(n, seed + 4))[..., None]
    return _jpeg(Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)))


# The atlas of windows, doors and shop fronts: 2048 x 1536, three rows of eight slots of 256 x 512 (two for the
# wide shop window). A slot is drawn for its opening's shape (a window 1.0 x 1.55 m, a French window 1.1 x 2.4 m, a door
# 1.0-1.6 x 2.6-3.7 m) and stretched onto it.
ATLAS_W, ATLAS_H = 2048, 1536
SLOT = {"win_white": 0, "win_green": 1, "win_half": 2, "win_brown": 3, "fr_white": 4, "fr_green": 5, "fr_open": 6,
        "fr_grey": 7, "door41": 8, "door_brown": 9, "door_green": 10, "shopdoor": 11, "shopwin": 12, "garage": 14,
        "archshop": 15, "cafedoor": 16}
WIN_SLOT = {"white": "win_white", "green": "win_green", "grey": "win_white", "brown": "win_brown"}
SHUTTER = {"white": (236, 236, 230), "green": (70, 112, 78), "grey": (196, 200, 198), "brown": (112, 74, 48)}
FRAME_COL = (58, 52, 48)


def slot_box(name):
    k = SLOT[name]
    w = 512 if name == "shopwin" else 256
    x0, y0 = 256 * (k % 8), 512 * (k // 8)
    return (x0, y0, x0 + w, y0 + 512)


def slot_uv(name, crop=None):
    x0, y0, x1, y1 = slot_box(name)
    if crop:                                    # a part of the slot: (u0, v0, u1, v1) as fractions, v from the top
        a, b, c, d = crop
        x0, x1, y0, y1 = x0 + (x1 - x0) * a, x0 + (x1 - x0) * c, y0 + (y1 - y0) * b, y0 + (y1 - y0) * d
    return (x0 / ATLAS_W, 1 - y1 / ATLAS_H, x1 / ATLAS_W, 1 - y0 / ATLAS_H)


def _glass(img: Image.Image, box, seed, light=0.0):
    x0, y0, x1, y1 = [int(v) for v in box]
    gw, gh = x1 - x0, y1 - y0
    if gw < 3 or gh < 3:
        return
    yy = np.linspace(0, 1, gh)[:, None, None]
    xx = np.linspace(0, 1, gw)[None, :, None]
    rng = np.random.default_rng(seed)
    sky = np.array([140, 164, 190]) * (1 + light * 0.3)
    deep = np.array([30, 36, 44])
    g = sky * (1 - yy * 0.8) + deep * yy * 0.8
    g = g + np.exp(-((xx - yy * 0.4 - rng.uniform(0.0, 0.5)) ** 2) / 0.01) * 24
    img.paste(Image.fromarray(np.clip(np.broadcast_to(g, (gh, gw, 3)), 0, 255).astype(np.uint8)), (x0, y0))


def _louvres(d: ImageDraw.ImageDraw, box, col, seed):
    """a shutter leaf of louvres: its frame, the slats (lit top, shaded under), a middle rail"""
    x0, y0, x1, y1 = box
    rng = np.random.default_rng(seed)
    dark = tuple(int(c * 0.62) for c in col)
    mid = tuple(int(c * 0.82) for c in col)
    d.rectangle(box, fill=col)
    fw = 9
    ix0, iy0, ix1, iy1 = x0 + fw, y0 + fw, x1 - fw, y1 - fw
    d.rectangle([ix0, iy0, ix1, iy1], fill=mid)
    railh = iy0 + int((iy1 - iy0) * 0.52)
    for y in range(iy0 + 2, iy1 - 2, 9):
        if abs(y - railh) < 8:
            continue
        d.line([ix0, y, ix1, y], fill=col, width=4)
        d.line([ix0, y + 4, ix1, y + 4], fill=dark, width=2)
    d.rectangle([ix0, railh - 6, ix1, railh + 6], fill=col)
    d.rectangle([x0, y0, x0 + 2, y1], fill=dark)
    for _ in range(30):                                 # a little weathering
        px, py = rng.uniform(x0, x1), rng.uniform(y0, y1)
        d.point([px, py], fill=dark)


def _window(img: Image.Image, slot, col, seed, kind):
    """a window seen from the street: closed louvred shutters (kind 'shut'), the left leaf folded open on the
    glass and its curtain ('half'), or a French window ('fr') with its shutters ('shut') or open ('open')"""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = slot
    d.rectangle(slot, fill=FRAME_COL)
    mid = (x0 + x1) // 2
    if kind == "open":
        _glass(img, (x0 + 10, y0 + 10, x1 - 10, y1 - 10), seed, 0.4)
        for x in range(x0 + 18, mid - 4, 6):                       # a sheer curtain on the left leaf
            d.line([x, y0 + 14, x, y1 - 14], fill=(214, 212, 204), width=4)
        d.rectangle([mid - 5, y0, mid + 5, y1], fill=FRAME_COL)
        for y in (y0 + (y1 - y0) // 3, y0 + 2 * (y1 - y0) // 3):
            d.rectangle([x0, y - 4, x1, y + 4], fill=FRAME_COL)
        return
    if kind == "half":
        _glass(img, (x0 + 10, y0 + 10, mid - 2, y1 - 10), seed, 0.5)
        d.rectangle([x0 + 10, y0 + 10, x0 + 46, y1 - 10], fill=(220, 218, 210))
        d.rectangle([x0 + 10, (y0 + y1) // 2 - 4, mid - 2, (y0 + y1) // 2 + 4], fill=FRAME_COL)
        _louvres(d, (mid + 2, y0 + 4, x1 - 4, y1 - 4), col, seed)
        return
    _louvres(d, (x0 + 4, y0 + 4, mid - 2, y1 - 4), col, seed)
    _louvres(d, (mid + 2, y0 + 4, x1 - 4, y1 - 4), col, seed + 1)


def _panel(d: ImageDraw.ImageDraw, box, col):
    x0, y0, x1, y1 = box
    dark = tuple(int(c * 0.74) for c in col)
    lite = tuple(min(255, int(c * 1.08)) for c in col)
    d.rectangle(box, fill=dark)
    d.rectangle([x0 + 4, y0 + 4, x1, y1], fill=lite)
    d.rectangle([x0 + 4, y0 + 4, x1 - 4, y1 - 4], fill=col)


def _fan(img: Image.Image, d: ImageDraw.ImageDraw, x0, y0, x1, h, col):
    """a fanlight: glass behind a semicircular iron grille of radial bars and rings (photo 1)"""
    _glass(img, (x0, y0, x1, y0 + h), 7, 0.1)
    cx, cy, r = (x0 + x1) / 2, y0 + h, (x1 - x0) / 2
    for k in range(1, 12):
        a = math.pi * k / 12
        d.line([cx, cy, cx - math.cos(a) * r, cy - math.sin(a) * r], fill=col, width=4)
    for rr in (0.25, 0.55, 0.85):
        d.arc([cx - r * rr, cy - r * rr, cx + r * rr, cy + r * rr], 180, 360, fill=col, width=5)
    d.ellipse([cx - 14, cy - 14, cx + 14, cy + 14], fill=col)


def _door(img: Image.Image, slot, col, seed, fan=False, weathered=False):
    """a double wooden door of three panels a leaf; fan: the arched door of no. 41 (the slot holds the arch, a
    quarter of its height, the fanlight over the transom bar); weathered: the paint worn to grey wood"""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = slot
    rng = np.random.default_rng(seed)
    d.rectangle(slot, fill=tuple(int(c * 0.55) for c in col))
    fy = y0
    if fan:
        fy = y0 + int((y1 - y0) * 0.25)
        _fan(img, d, x0 + 6, y0 + 4, x1 - 6, fy - y0 - 12, (40, 38, 36))
        d.rectangle([x0, fy - 10, x1, fy + 4], fill=tuple(int(c * 0.8) for c in col))
    mid = (x0 + x1) // 2
    for a, c in ((x0 + 8, mid - 3), (mid + 3, x1 - 8)):
        lc = tuple(int(v * rng.uniform(0.94, 1.04)) for v in col)
        d.rectangle([a, fy + 6, c, y1], fill=lc)
        h = y1 - fy - 20
        for s, e in ((0.03, 0.30), (0.34, 0.64), (0.68, 0.97)):
            _panel(d, (a + 12, fy + 10 + int(h * s), c - 12, fy + 10 + int(h * e)), lc)
    d.rectangle([mid - 14, fy + int((y1 - fy) * 0.5), mid - 8, fy + int((y1 - fy) * 0.5) + 16], fill=(54, 50, 46))
    if weathered:
        arr = np.array(img.crop(slot)).astype(float)
        wear = np.clip(_noise((y1 - y0, x1 - x0), 6, seed) - 0.3, 0, 1)[..., None] * 0.6
        grey = np.array((150, 140, 124), float)
        arr = arr * (1 - wear) + grey * wear
        img.paste(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)), (x0, y0))


def _shop(img: Image.Image, slot, seed, door=True, arch=False):
    """a shop front: a dark frame, glass with the shop's goods glimpsed inside (shelves of colour), a door handle
    bar (door) or a stall riser (window); arch: the tobacconist's arched door with its fanlight"""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = slot
    rng = np.random.default_rng(seed)
    d.rectangle(slot, fill=(44, 46, 48))
    gy0 = y0 + 10
    if arch:
        gy0 = y0 + int((y1 - y0) * 0.25)
        _fan(img, d, x0 + 8, y0 + 6, x1 - 8, gy0 - y0 - 14, (44, 46, 48))
    gy1 = y1 - (10 if door else 90)
    _glass(img, (x0 + 10, gy0, x1 - 10, gy1), seed, -0.4)
    for k in range(int((gy1 - gy0) / 46)):              # shelves and goods
        y = gy0 + 30 + k * 46
        d.line([x0 + 14, y, x1 - 14, y], fill=(70, 62, 54), width=3)
        x = x0 + 16
        while x < x1 - 24:
            w = int(rng.uniform(8, 22))
            c = tuple(int(v) for v in rng.choice([(180, 40, 40), (40, 90, 160), (220, 200, 60), (230, 230, 230),
                                                   (60, 140, 80), (210, 120, 40)]) * rng.uniform(0.5, 0.8))
            d.rectangle([x, y - int(rng.uniform(14, 30)), x + w, y - 2], fill=c)
            x += w + int(rng.uniform(2, 8))
    if door:
        mid = (x0 + x1) // 2
        d.rectangle([mid - 4, gy0, mid + 4, y1], fill=(44, 46, 48))
        d.rectangle([mid - 24, (gy0 + y1) // 2, mid - 16, (gy0 + y1) // 2 + 70], fill=(170, 170, 168))
    else:
        d.rectangle([x0, gy1, x1, y1], fill=(88, 84, 80))


def _cafe(img: Image.Image, slot, seed):
    """the restaurant's glazed doors of photo 2: a varnished wooden frame and transom, two glazed leaves over
    wooden kick panels, and through the glass a dim room (a table, chairs, a lamp's warm glow) instead of shelves"""
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = slot
    wood, dark = (112, 70, 42), (74, 46, 28)
    d.rectangle(slot, fill=wood)
    ty = y0 + 70                                          # the transom
    _glass(img, (x0 + 16, y0 + 14, x1 - 16, ty - 8), seed, -0.2)
    mid = (x0 + x1) // 2
    ky = y1 - 92                                          # the kick panels
    for gx0, gx1 in ((x0 + 16, mid - 6), (mid + 6, x1 - 16)):
        _glass(img, (gx0, ty + 8, gx1, ky - 8), seed + gx0, -0.6)
        g = np.asarray(img.crop((gx0, ty + 8, gx1, ky - 8))).astype(float) * 0.55
        img.paste(Image.fromarray(g.astype(np.uint8)), (gx0, ty + 8))
        d.rectangle([gx0 + 8, ky + 8, gx1 - 8, y1 - 14], outline=dark, width=4)
    glow = Image.new("L", (x1 - x0, ky - ty), 0)          # the lamp's glow inside
    ImageDraw.Draw(glow).ellipse([60, 20, x1 - x0 - 60, 150], fill=120)
    glow = glow.filter(ImageFilter.GaussianBlur(28))
    img.paste(Image.new("RGB", glow.size, (236, 190, 120)), (x0, ty), glow)
    ty2 = ky - 150                                        # a table and two chairs against the light
    d.rectangle([x0 + 70, ty2, x1 - 70, ty2 + 8], fill=(26, 20, 16))
    d.rectangle([mid - 4, ty2, mid + 4, ky - 10], fill=(26, 20, 16))
    for cx in (x0 + 44, x1 - 44):
        d.rectangle([cx - 14, ty2 + 30, cx + 14, ty2 + 36], fill=(30, 22, 16))
        d.rectangle([cx - 14, ty2 - 30, cx - 10, ky - 10], fill=(30, 22, 16))
        d.rectangle([cx + 10, ty2 + 30, cx + 14, ky - 10], fill=(30, 22, 16))
    d.rectangle([mid - 6, ty, mid + 6, y1], fill=wood)
    d.rectangle([mid - 20, (ty + ky) // 2 - 90, mid - 14, (ty + ky) // 2 - 30], fill=(190, 170, 120))


def _garage(img: Image.Image, slot):
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = slot
    d.rectangle(slot, fill=(150, 152, 150))
    for y in range(y0 + 6, y1, 12):
        d.line([x0, y, x1, y], fill=(116, 118, 116), width=3)
    d.rectangle([x0, y1 - 18, x1, y1], fill=(96, 96, 94))


def tex_atlas() -> Image.Image:
    img = Image.new("RGB", (ATLAS_W, ATLAS_H), (60, 56, 52))
    for k, (name, col) in enumerate((("win_white", "white"), ("win_green", "green"), ("win_half", "white"),
                                     ("win_brown", "brown"))):
        _window(img, slot_box(name), SHUTTER[col], 20 + k, "half" if name == "win_half" else "shut")
    for k, (name, col) in enumerate((("fr_white", "white"), ("fr_green", "green"), ("fr_open", "white"),
                                     ("fr_grey", "grey"))):
        _window(img, slot_box(name), SHUTTER[col], 30 + k, "open" if name == "fr_open" else "shut")
    _door(img, slot_box("door41"), (150, 116, 84), 41, fan=True, weathered=True)
    _door(img, slot_box("door_brown"), (104, 66, 40), 42)
    _door(img, slot_box("door_green"), (54, 96, 66), 43)
    _shop(img, slot_box("shopdoor"), 44, door=True)
    _shop(img, slot_box("shopwin"), 45, door=False)
    _garage(img, slot_box("garage"))
    _shop(img, slot_box("archshop"), 46, door=True, arch=True)
    _cafe(img, slot_box("cafedoor"), 47)
    return _jpeg(img, 90)


def tex_rail(kind: str) -> Image.Image:
    """a balcony railing, alpha mask, 0.5 m along x 1.0 m up (256 x 512): 'white', the cast iron of the photos
    (bars every 10 cm, a band of scrolls under the handrail, a lower band of rings), or 'iron', plain black bars
    with a band of rings"""
    w, h = 256, 512
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    col = (238, 238, 232, 255) if kind == "white" else (34, 34, 34, 255)
    t = 7 if kind == "white" else 6
    d.rectangle([0, 0, w, 22], fill=col)                        # the handrail
    d.rectangle([0, h - 18, w, h], fill=col)                    # the foot bar
    d.rectangle([0, 92, w, 98], fill=col)
    for x in range(12, w, 51):
        d.rectangle([x - t // 2, 0, x + t // 2, h], fill=col)
    if kind == "white":
        for x in range(0, w + 1, 64):                           # scrolls between the bars
            d.arc([x - 30, 26, x + 30, 90], 0, 360, fill=col, width=6)
            d.arc([x + 2, 300, x + 62, 360], 0, 360, fill=col, width=6)
        d.rectangle([0, 364, w, 370], fill=col)
        for x in range(25, w, 51):
            d.rectangle([x - 3, 98, x + 3, h], fill=col)
    else:
        for x in range(25, w, 51):
            d.ellipse([x - 16, 40, x + 16, 72], outline=col, width=5)
            d.rectangle([x - 2, 98, x + 2, h], fill=col)
    return img


def tex_balusters(rgb) -> Image.Image:
    """no. 41's balustrade, alpha mask: 0.6 m along x 0.7 m up (256 x 300), two fat turned balusters (photo 1:
    a plinth, a full belly low down, a neck, a cap), shaded round"""
    w, h = 256, 300
    img = np.zeros((h, w, 4), np.uint8)
    t = 1 - np.arange(h) / h                                    # 0 at the foot
    prof = np.where(t < 0.08, 0.40, np.where(t > 0.92, 0.40,
                    0.14 + 0.24 * np.exp(-((t - 0.34) ** 2) / 0.02) + 0.06 * np.exp(-((t - 0.8) ** 2) / 0.003)))
    slot = w / 2
    xs = np.arange(w)
    for k in range(2):
        cx = (k + 0.5) * slot
        r = prof[:, None] * slot
        s = (xs[None, :] - cx) / np.maximum(r, 1)
        inside = np.abs(s) <= 1
        shade = 0.62 + 0.42 * np.cos(np.clip(s, -1, 1) * np.pi / 2) - 0.12 * s
        for ch in range(3):
            img[..., ch] = np.where(inside, np.clip(rgb[ch] * shade, 0, 255), img[..., ch])
        img[..., 3] = np.where(inside, 255, img[..., 3])
    return Image.fromarray(img, "RGBA")


AWN_BAND = {"rgw": 0, "yw": 1, "cream": 2, "magenta": 3}


def tex_awnings() -> Image.Image:
    """the awnings, 512 x 512: four bands of 128 rows, each 0.5 m of cloth across: red, white and green stripes
    (photo 1, the tobacconist), yellow and white (photo 2), plain cream with a darker hem (photo 2, the
    restaurant), plain magenta (photo 1, the shop at the west end of no. 41)"""
    img = Image.new("RGB", (512, 512), (240, 236, 222))
    d = ImageDraw.Draw(img)
    seq = [(196, 46, 44), (240, 238, 230), (50, 128, 70), (240, 238, 230)]
    for k in range(8):
        d.rectangle([k * 64, 0, k * 64 + 63, 127], fill=seq[k % 4])
    for k in range(8):
        d.rectangle([k * 64, 128, k * 64 + 63, 255], fill=(236, 196, 70) if k % 2 == 0 else (244, 240, 226))
    d.rectangle([0, 256, 511, 383], fill=(232, 222, 188))
    d.rectangle([0, 360, 511, 383], fill=(196, 180, 140))
    d.rectangle([0, 384, 511, 511], fill=(176, 36, 88))
    d.rectangle([0, 488, 511, 511], fill=(146, 26, 70))
    a = np.array(img).astype(float) * (1 + 0.04 * _fbm((512, 512), 3)[..., None])
    return _jpeg(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)), 90)


SIGN = {"tabacchi": (0, 0, 256, 384), "luxoro": (256, 0, 512, 96), "n41": (256, 96, 352, 160),
        "stop": (384, 96, 512, 224), "museo": (256, 224, 384, 352)}


def sign_uv(name):
    x0, y0, x1, y1 = SIGN[name]
    return (x0 / 512, 1 - y1 / 512, x1 / 512, 1 - y0 / 512)


def tex_signs() -> Image.Image:
    """the signs of the photos: the tobacconist's (blue, a white T and TABACCHI over a white panel), the dark
    LUXORO board with gold letters, the plaque 41, a no-entry disc, the brown museum sign"""
    img = Image.new("RGB", (512, 512), (210, 210, 206))
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = SIGN["tabacchi"]
    d.rectangle([x0, y0, x1, y1], fill=(240, 240, 236))
    d.rectangle([x0 + 6, y0 + 6, x1 - 6, y0 + 200], fill=(26, 90, 168))
    d.rectangle([x0 + 70, y0 + 26, x1 - 70, y0 + 60], fill=(244, 244, 240))
    d.rectangle([x0 + 110, y0 + 26, x1 - 110, y0 + 150], fill=(244, 244, 240))
    f = _sans(34)
    tw = d.textlength("TABACCHI", font=f)
    d.text(((x0 + x1) / 2 - tw / 2, y0 + 156), "TABACCHI", font=f, fill=(244, 244, 240))
    for k, c in enumerate(((200, 40, 40), (40, 110, 60), (26, 90, 168), (220, 170, 40))):
        d.rectangle([x0 + 24, y0 + 220 + k * 38, x1 - 24, y0 + 244 + k * 38], fill=c)
    x0, y0, x1, y1 = SIGN["luxoro"]
    d.rectangle([x0, y0, x1, y1], fill=(46, 30, 24))
    d.rectangle([x0 + 6, y0 + 6, x1 - 6, y1 - 6], outline=(196, 160, 80), width=3)
    f = _font(46)
    tw = d.textlength("LUXORO", font=f)
    d.text(((x0 + x1) / 2 - tw / 2, y0 + 20), "LUXORO", font=f, fill=(214, 176, 92))
    x0, y0, x1, y1 = SIGN["n41"]
    d.rectangle([x0, y0, x1, y1], fill=(236, 236, 230))
    d.rectangle([x0 + 4, y0 + 4, x1 - 4, y1 - 4], outline=(40, 40, 40), width=3)
    f = _sans(40)
    tw = d.textlength("41", font=f)
    d.text(((x0 + x1) / 2 - tw / 2, y0 + 8), "41", font=f, fill=(30, 30, 30))
    x0, y0, x1, y1 = SIGN["stop"]
    d.rectangle([x0, y0, x1, y1], fill=(200, 200, 196))
    d.ellipse([x0 + 4, y0 + 4, x1 - 4, y1 - 4], fill=(204, 30, 36))
    d.rectangle([x0 + 22, y0 + 54, x1 - 22, y1 - 54], fill=(244, 244, 240))
    x0, y0, x1, y1 = SIGN["museo"]
    d.rectangle([x0, y0, x1, y1], fill=(120, 66, 36))
    d.rectangle([x0 + 4, y0 + 4, x1 - 4, y1 - 4], outline=(240, 232, 220), width=3)
    d.polygon([(x0 + 30, y0 + 50), (x0 + 64, y0 + 22), (x0 + 98, y0 + 50)], fill=(240, 232, 220))
    for k in range(4):
        d.rectangle([x0 + 34 + k * 17, y0 + 54, x0 + 42 + k * 17, y0 + 92], fill=(240, 232, 220))
    d.rectangle([x0 + 28, y0 + 94, x0 + 100, y0 + 100], fill=(240, 232, 220))
    f = _sans(18)
    d.text((x0 + 36, y0 + 102), "Museo", font=f, fill=(240, 232, 220))
    return _jpeg(img, 92)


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


def _lighter(rgb, k=1.08):
    return tuple(min(255, int(c * k)) for c in rgb)


def materials(houses) -> dict[str, PBRMaterial]:
    """the materials of one side's model: each house's plaster (and its ground floor's), its trims as plain
    colours, and the shared ones"""
    mats = {}
    for i, h in enumerate(houses):
        keys = [h["wall"]] + [k for f in h.get("fronts", []) for _, _, k in (f[-1].get("gfw") or [])]
        for k in keys:
            name = f"w_{k}"
            if name not in mats:
                patches = 0.16 if k == "giallo41" else 0.0
                seed = 100 + sum(map(ord, k))
                mats[name] = _m(name, None, 0.92, tex=tex_plaster(COL[k], seed, patches=patches))
        tname = f"t_{h['trim']}"
        if tname not in mats:
            mats[tname] = _m(tname, _lighter(COL[h["trim"]], 1.04), 0.8)
    mats.update({
        "win": _m("win", None, 0.55, tex=tex_atlas()),
        "rail_white": _m("rail_white", None, 0.6, tex=tex_rail("white"), double=True, mask=True),
        "rail_iron": _m("rail_iron", None, 0.5, 0.4, tex=tex_rail("iron"), double=True, mask=True),
        "awn": _m("awn", None, 0.9, tex=tex_awnings(), double=True),
        "sign": _m("sign", None, 0.6, tex=tex_signs(), double=True),
        "tiles": _m("tiles", None, 0.85, tex=tex_tiles()),
        "flat": _m("flat", None, 0.95, tex=tex_plaster((176, 170, 160), 29, amount=0.05, blotch=0.06)),
        "stone": _m("stone", (214, 208, 194), 0.8),
        "dark": _m("dark", (40, 40, 42), 0.5, 0.5),
        "lamp_light": _m("lamp_light", (236, 228, 200), 0.3),
    })
    mats.setdefault("t_bianco", _m("t_bianco", _lighter(COL["bianco"], 1.04), 0.8))
    if any(h.get("special") == "h41" for h in houses):
        mats["bug41"] = _m("bug41", None, 0.92, tex=tex_bugnato(COL["giallo41"]))
        mats["balust41"] = _m("balust41", None, 0.85, tex=tex_balusters((224, 210, 168)), double=True, mask=True)
        mats["terrace"] = _m("terrace", None, 0.9, tex=tex_plaster((206, 196, 176), 31, amount=0.04, blotch=0.05))
        mats["t_pietra41"] = _m("t_pietra41", (226, 206, 132), 0.85)
        mats["t_bal41"] = _m("t_bal41", (226, 214, 176), 0.85)
    return mats


# ------------------------------------------------------------------------------------------------- builder
TILE = {"w_": 3.0, "bug41": 0.7, "flat": 4.0, "terrace": 2.0, "tiles": 1.0}


def tile_of(name):
    return next((v for k, v in TILE.items() if name.startswith(k)), 1.0)


def planar_uv(mm: trimesh.Trimesh, name: str):
    """(vertices, faces, uv): the mesh's own UVs (metadata uv), or planar ones in metres / TILE, each face
    projected along its main axis (the faces unmerged, so that the corners of a box do not share them)"""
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
    return v, f, uv / tile_of(name)


class B:
    """Meshes grouped by material. Textured materials get planar UVs (metres / TILE) unless a mesh brings its
    own (metadata uv); place() bakes them where a piece was built, so a front built along x keeps its plaster
    and its windows the right way up on any wall."""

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

    def poly(self, mat, pts, uv):
        """any flat polygon given by its corners (x, y, z) in order and their uv, as a fan"""
        n = len(pts)
        m = trimesh.Trimesh(np.array(pts, float), np.array([[0, k, k + 1] for k in range(1, n - 1)]), process=False)
        m.metadata["uv"] = np.array(uv, float)
        self.add(mat, m)

    def place(self, other: "B", matrix: np.ndarray):
        for name, meshes in other.parts.items():
            for mm in meshes:
                v, f, uv = planar_uv(mm, name)
                m = trimesh.Trimesh(trimesh.transform_points(v, matrix), f, process=False)
                m.metadata["uv"] = uv
                self.add(name, m)

    def save(self, path: Path, mats: dict, prefix: str) -> int:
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
            textured = getattr(mat, "baseColorTexture", None) is not None
            m.visual = trimesh.visual.TextureVisuals(uv=np.vstack(uvs) if textured else np.zeros((len(m.vertices), 2)),
                                                     material=mat)
            scene.add_geometry(m, node_name=f"{prefix}_{name}", geom_name=f"{prefix}_{name}")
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
    return [p for p in out if p[3] - p[2] > 1e-6]


def front_matrix(a, b, y):
    """local frame of a face from a to b (model x/z): local +x along it, +z out of it ((-dz, dx)), y up from y"""
    dx, dz = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dz)
    dx, dz = dx / L, dz / L
    M = np.eye(4)
    M[0, 0], M[0, 2], M[2, 0], M[2, 2] = dx, -dz, dz, dx
    M[0, 3], M[1, 3], M[2, 3] = a[0], y, a[1]
    return M, L


def outward(a, b, poly: Polygon):
    """a, b ordered so that the face's +z, (-dz, dx), points out of poly"""
    dx, dz = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dz)
    mx, mz = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    n = (-dz / L, dx / L)
    return (a, b) if not poly.contains(Point(mx + n[0] * 0.05, mz + n[1] * 0.05)) else (b, a)


# ------------------------------------------------------------------------------------------------- a front
T = 0.25            # the walls' thickness
RECESS = 0.12       # windows and doors sit this far in


class Opening:
    def __init__(self, x, w, y0, y1, slot, kind, arch=False):
        self.x0, self.x1, self.y0, self.y1 = x - w / 2, x + w / 2, y0, y1
        self.slot, self.kind, self.arch = slot, kind, arch

    @property
    def xc(self):
        return (self.x0 + self.x1) / 2

    @property
    def w(self):
        return self.x1 - self.x0

    @property
    def top(self):
        return self.y1 + (self.w / 2 if self.arch else 0.0)

    @property
    def hole(self):
        return (self.x0, self.x1, self.y0, self.top)


def arch_spandrels(b: B, mat, o: Opening, out=0.0):
    """the wall over an arched opening: its bounding box above the springing line minus the half disc, two
    pieces extruded through the wall"""
    r = o.w / 2
    rect = shapely_box(o.x0, o.y1, o.x1, o.y1 + r)
    disc = Point(o.xc, o.y1).buffer(r, resolution=24)
    rest = rect.difference(disc)
    for g in getattr(rest, "geoms", [rest]):
        if g.area < 1e-4:
            continue
        m = trimesh.creation.extrude_polygon(g, T + out, engine="earcut")
        m.apply_translation((0, 0, -T))
        b.add(mat, m)


def archivolt(b: B, mat, o: Opening, width=0.16, out=0.05):
    """a moulded band round an arch, and its keystone"""
    r = o.w / 2
    ring = Point(o.xc, o.y1).buffer(r + width, resolution=24).difference(Point(o.xc, o.y1).buffer(r, resolution=24))
    ring = ring.intersection(shapely_box(o.x0 - width - 0.01, o.y1, o.x1 + width + 0.01, o.y1 + r + width + 0.01))
    for g in getattr(ring, "geoms", [ring]):
        if g.geom_type == "Polygon" and g.area > 1e-4:
            m = trimesh.creation.extrude_polygon(g, out + 0.02, engine="earcut")
            m.apply_translation((0, 0, -0.02))
            b.add(mat, m)
    b.box(mat, o.xc - 0.12, o.xc + 0.12, o.y1 + r - 0.05, o.y1 + r + width + 0.08, -0.02, out + 0.04)


def balcony(b: B, xc, y, w, depth, rail, slab_mat, bracket_mat):
    """a balcony: a stone slab on two brackets, a railing (alpha picture) on three sides, its handrail"""
    half = w / 2
    b.box(slab_mat, xc - half, xc + half, y - 0.08, y + 0.1, -0.02, depth)
    for x in (xc - half + 0.28, xc + half - 0.28):
        b.box(bracket_mat, x - 0.09, x + 0.09, y - 0.42, y - 0.08, 0.0, depth * 0.75)
        b.box(bracket_mat, x - 0.07, x + 0.07, y - 0.62, y - 0.42, 0.0, depth * 0.35)
    mat = "rail_white" if rail == "white" else "rail_iron"
    y0, y1 = y + 0.1, y + 1.05
    zf = depth - 0.04
    L = 2 * half - 0.08
    b.quad(mat, xc - L / 2, xc + L / 2, y0, y1, zf, (0, 0, L / 0.5, 1))
    for x in (xc - L / 2, xc + L / 2):
        m = trimesh.Trimesh(np.array([(x, y0, 0.0), (x, y0, zf), (x, y1, zf), (x, y1, 0.0)], float),
                            np.array([[0, 1, 2], [0, 2, 3]]), process=False)
        m.metadata["uv"] = np.array([(0, 0), (zf / 0.5, 0), (zf / 0.5, 1), (0, 1)], float)
        b.add(mat, m)
    hm = "t_bianco" if rail == "white" else "dark"
    b.box(hm, xc - L / 2 - 0.03, xc + L / 2 + 0.03, y1 - 0.02, y1 + 0.04, zf - 0.03, zf + 0.03)
    for x in (xc - L / 2, xc + L / 2):
        b.box(hm, x - 0.03, x + 0.03, y1 - 0.02, y1 + 0.04, 0.0, zf)


def awning(b: B, x0, x1, y, style, reach=1.15, drop=0.55, val=0.24):
    """a sloping awning from the wall at y, its valance hanging at the front, and two thin arms"""
    v0 = 1 - (AWN_BAND[style] + 1) * 0.25
    v1 = v0 + 0.25
    u0, u1 = x0 / 0.5, x1 / 0.5
    m = trimesh.Trimesh(np.array([(x0, y, 0.02), (x1, y, 0.02), (x1, y - drop, reach), (x0, y - drop, reach)], float),
                        np.array([[0, 2, 1], [0, 3, 2]]), process=False)
    m.metadata["uv"] = np.array([(u0, v1), (u1, v1), (u1, v0 + 0.05), (u0, v0 + 0.05)], float)
    b.add("awn", m)
    m = trimesh.Trimesh(np.array([(x0, y - drop - val, reach), (x1, y - drop - val, reach), (x1, y - drop, reach),
                                  (x0, y - drop, reach)], float), np.array([[0, 1, 2], [0, 2, 3]]), process=False)
    m.metadata["uv"] = np.array([(u0, v0), (u1, v0), (u1, v0 + 0.06), (u0, v0 + 0.06)], float)
    b.add("awn", m)
    for x in (x0 + 0.05, x1 - 0.05):
        b.box("dark", x - 0.015, x + 0.015, y - drop - 0.35, y - drop, 0.0, 0.03)
        m = trimesh.creation.box((0.025, 0.025, math.hypot(reach, 0.35 + 0.0)))
        ang = math.atan2(0.35, reach)
        m.apply_transform(trimesh.transformations.rotation_matrix(ang, (1, 0, 0)))
        m.apply_translation((x, y - drop - 0.17, reach / 2))
        b.add("dark", m)


def lantern(b: B, x, y, out=0.0):
    """a wall lantern on an iron bracket (photo 2): returns where its light is (local frame)"""
    b.box("dark", x - 0.03, x + 0.03, y - 0.05, y + 0.05, -0.02, out + 0.5)
    b.box("dark", x - 0.02, x + 0.02, y - 0.3, y, out + 0.06, out + 0.1)
    b.box("dark", x - 0.13, x + 0.13, y - 0.02, y + 0.04, out + 0.37, out + 0.63)
    b.box("lamp_light", x - 0.1, x + 0.1, y - 0.3, y - 0.02, out + 0.4, out + 0.6)
    b.box("dark", x - 0.12, x + 0.12, y - 0.34, y - 0.3, out + 0.38, out + 0.62)
    b.box("dark", x - 0.015, x + 0.015, y + 0.04, y + 0.3, out + 0.485, out + 0.515)
    return (x, y - 0.16, out + 0.5)


def blade_sign(b: B, name, x, y0, w, h, out0=0.15):
    """a sign standing out of the wall at x (both faces drawn), on an iron bracket"""
    u0, v0, u1, v1 = sign_uv(name)
    z0, z1 = out0, out0 + w
    m = trimesh.Trimesh(np.array([(x, y0, z0), (x, y0, z1), (x, y0 + h, z1), (x, y0 + h, z0)], float),
                        np.array([[0, 1, 2], [0, 2, 3]]), process=False)
    m.metadata["uv"] = np.array([(u0, v0), (u1, v0), (u1, v1), (u0, v1)], float)
    b.add("sign", m)
    b.box("dark", x - 0.02, x + 0.02, y0 + h, y0 + h + 0.05, 0.0, z1 + 0.02)
    b.box("dark", x - 0.02, x + 0.02, y0 + h * 0.3, y0 + h * 0.3 + 0.05, 0.0, z0)


class Front:
    """One front of a house, built straight along x from 0 to W (left to right as seen from the street), its
    wall at z = 0 looking to +z, y up from the street at the house. spec (S()): gf, the ground floor's top (its
    string course); floors, the upper floors' levels; eave, the cornice's top; bays, the upper openings' x; upper,
    one string a floor, a letter a bay: w a window with louvred shutters, b a French window on a balcony with a
    white railing, i the same with an iron one, . none; gfo, the ground floor's openings (x, width, kind); awn,
    awnings (x0, x1, style, height); gfw, the ground floor's paint by stretch; lesene, corner strips (left, right)
    and lesene_mid between bays; surround, plain or eared window frames; lanterns; sign; board; parapet over a
    flat roof."""

    def __init__(self, W, spec, wall, trim, seed):
        self.W, self.sp = W, spec
        self.wall, self.trim = wall, trim
        self.rng = np.random.default_rng(seed)
        self.b = B()
        self.lights = []
        self.ops: list[Opening] = []
        self.balconies = []
        self.layout()

    def head(self, k):
        sp = self.sp
        f = sp["floors"][k]
        nxt = sp["floors"][k + 1] if k + 1 < len(sp["floors"]) else sp["eave"] - 0.75
        return f, min(f + 2.5, nxt - 0.55)

    def layout(self):
        sp = self.sp
        shut = sp["shut"]
        for k, row in enumerate(sp["upper"]):
            f, head = self.head(k)
            for x, c in zip(sp["bays"], row):
                if c == "w":
                    slot = WIN_SLOT[shut]
                    if shut == "white" and self.rng.random() < 0.22:
                        slot = "win_half"
                    self.ops.append(Opening(x, 1.0, f + 0.95, head, slot, "win"))
                elif c in "bi":
                    slot = {"white": "fr_white", "green": "fr_green", "grey": "fr_grey", "brown": "fr_green"}[shut]
                    if shut == "white" and self.rng.random() < 0.25:
                        slot = "fr_open"
                    self.ops.append(Opening(x, 1.1, f + 0.1, head, slot, "fr"))
                    rail = "iron" if c == "i" else sp["rail"]
                    self.balconies.append((x, f, sp["balw"] or (1.9 if c == "b" else 1.6), 0.75 if c == "b" else 0.55, rail))
        gf = sp["gf"]
        for x, w, kind in sp["gfo"]:
            top = min(3.0, gf - 0.7)
            if kind in ("door_brown", "door_green"):
                self.ops.append(Opening(x, w, 0.0, min(2.7, gf - 0.8), kind, "door"))
            elif kind in ("shopdoor", "shop"):
                self.ops.append(Opening(x, w, 0.0, top, "shopdoor", "door"))
            elif kind == "shopwin":
                self.ops.append(Opening(x, w, 0.0, top, "shopwin", "door"))
            elif kind == "cafe":
                self.ops.append(Opening(x, w, 0.0, top, "cafedoor", "door"))
            elif kind == "garage":
                self.ops.append(Opening(x, w, 0.0, min(2.6, gf - 0.8), "garage", "door"))
            elif kind == "win":
                self.ops.append(Opening(x, w, 1.0, min(2.6, gf - 0.9), WIN_SLOT[shut], "win"))
            elif kind in ("archshop", "archwood"):
                hs = min(3.3, gf - 0.7 - w / 2)
                self.ops.append(Opening(x, w, 0.0, hs, "archshop" if kind == "archshop" else "door41", "door", arch=True))

    def build(self):
        sp, b = self.sp, self.b
        W, gf, eave = self.W, sp["gf"], sp["eave"]
        top = eave + sp["parapet"]
        holes = [o.hole for o in self.ops]
        # the walls: the ground floor in its paint(s), the upper floors in the house's
        for a, c, mat in (sp["gfw"] or [(0.0, W, self.wall)]):
            a, c = max(0.0, a), min(W, c)
            for (p, q, ya, yb) in wall_pieces(a, c, -1.0, gf, holes):
                b.box(mat if mat.startswith("w_") else f"w_{mat}", p, q, ya, yb, -T, 0.0)
        for (p, q, ya, yb) in wall_pieces(0.0, W, gf, top, holes):
            b.box(self.wall, p, q, ya, yb, -T, 0.0)
        for o in self.ops:
            if o.arch:
                gmat = self.wall
                for a, c, mat in (sp["gfw"] or []):
                    if a <= o.xc <= c:
                        gmat = f"w_{mat}"
                arch_spandrels(b, gmat, o)
                archivolt(b, self.trim, o)
            b.quad("win", o.x0, o.x1, o.y0, o.top, -RECESS, slot_uv(o.slot))
            self.surround(o)
        # string courses, the cornice, the parapet's coping
        b.box(self.trim, -0.02, W + 0.02, gf, gf + 0.2, -T, 0.09)
        if sp["string"]:
            for f in sp["floors"][1:]:
                b.box(self.trim, -0.02, W + 0.02, f - 0.12, f + 0.04, -T, 0.05)
        c0 = eave - 0.75
        b.box(self.trim, -0.02, W + 0.02, c0, c0 + 0.22, -T, 0.08)
        b.box(self.trim, -0.02, W + 0.02, c0 + 0.22, eave - 0.2, -T, 0.24)
        b.box(self.trim, -0.02, W + 0.02, eave - 0.2, eave, -T, sp["cornice"])
        if sp["parapet"]:
            b.box(self.trim, -0.02, W + 0.02, top - 0.08, top + 0.04, -T - 0.15, 0.05)
        # corner strips and pilaster strips
        strips = []
        if sp["lesene"][0]:
            strips.append((0.0, 0.5))
        if sp["lesene"][1]:
            strips.append((W - 0.5, W))
        strips += [(x - 0.22, x + 0.22) for x in sp["lesene_mid"]]
        for a, c in strips:
            b.box(self.trim, a, c, 0.0, gf, -T, 0.035)
            b.box(self.trim, a, c, gf + 0.2, c0, -T, 0.035)
        # a plinth of grey stone along the foot, broken by the doors
        if sp["plinth"]:
            doors = [(o.x0, o.x1, -1, 1) for o in self.ops if o.y0 < 0.1]
            for (p, q, ya, yb) in wall_pieces(0.0, W, -0.3, 0.38, doors):
                b.box("stone", p, q, ya, yb, -T, 0.025)
        for x, f, w, dep, rail in self.balconies:
            balcony(b, x, f, w, dep, rail, "stone", self.trim)
        for x0, x1, style, y in sp["awn"]:
            awning(b, x0, x1, y, style)
        for x, y in sp["lanterns"]:
            self.lights.append(lantern(b, x, y))
        if sp.get("sign"):
            name, x = sp["sign"]
            blade_sign(b, name, x, sp["gf"] - 1.25, 0.62, 0.93)
        if sp.get("board"):
            name, x, y = sp["board"]
            b.box("dark", x - 0.88, x + 0.88, y - 0.03, y + 0.5, 0.0, 0.05)
            b.quad("sign", x - 0.85, x + 0.85, y, y + 0.47, 0.051, sign_uv(name))
        return b

    def surround(self, o: Opening):
        b, t = self.b, self.trim
        f = 0.14
        if o.kind in ("win", "fr"):
            b.box(t, o.x0 - f, o.x0, o.y0, o.y1 + f, -T, 0.04)
            b.box(t, o.x1, o.x1 + f, o.y0, o.y1 + f, -T, 0.04)
            b.box(t, o.x0 - f, o.x1 + f, o.y1, o.y1 + f, -T, 0.04)
            if self.sp["surround"] == "ear":                         # eared frames and a small cornice (photo 2)
                for x in (o.x0 - f - 0.08, o.x1 + f):
                    b.box(t, x, x + 0.08, o.y1 - 0.22, o.y1 + f, -T, 0.04)
                b.box(t, o.x0 - f - 0.1, o.x1 + f + 0.1, o.y1 + f + 0.18, o.y1 + f + 0.3, -T, 0.12)
                b.box(t, o.x0 - f, o.x1 + f, o.y1 + f, o.y1 + f + 0.18, -T, 0.05)
            if o.kind == "win":
                b.box("stone", o.x0 - f - 0.05, o.x1 + f + 0.05, o.y0 - 0.08, o.y0, -RECESS, 0.07)
        elif o.y0 < 0.1 and not o.arch:
            b.box(t, o.x0 - f, o.x0, 0.0, o.y1 + f, -T, 0.05)
            b.box(t, o.x1, o.x1 + f, 0.0, o.y1 + f, -T, 0.05)
            b.box(t, o.x0 - f, o.x1 + f, o.y1, o.y1 + f, -T, 0.05)


# ------------------------------------------------------------------------------------------------- bodies, roofs
def plain_wall(b: B, a, c, y, y0, y1, mat, ops=()):
    """a face drawn plain from y0 to y1 (above the house's foot y), outward as (a, c) are ordered; ops: openings
    (x, width, y0, y1, slot) in its own frame"""
    M, L = front_matrix(a, c, y)
    w = B()
    holes = [(x - ww / 2, x + ww / 2, p, q) for x, ww, p, q, _ in ops]
    for (p, q, ya, yb) in wall_pieces(0.0, L, y0, y1, holes):
        w.box(mat, p, q, ya, yb, -T, 0.0)
    for x, ww, p, q, slot in ops:
        w.quad("win", x - ww / 2, x + ww / 2, p, q, -RECESS, slot_uv(slot))
    b.place(w, M)
    return L


def _orient(ring):
    """the ring counter-clockwise in (x, z) seen from above (y up, z south: the shoelace sum negative)"""
    a = sum(x0 * z1 - x1 * z0 for (x0, z0), (x1, z1) in zip(ring, ring[1:] + ring[:1]))
    return ring if a < 0 else ring[::-1]


def _inset(ring, d):
    """the ring moved in by d along each vertex's mitre (unit inward normals n: m = (n0 + n1) / (1 + n0.n1));
    None where that ring is no longer the same polygon (an edge turned round, or it crosses itself)"""
    n = len(ring)
    poly = Polygon(ring)
    normals = []
    for i in range(n):
        (x0, z0), (x1, z1) = ring[i], ring[(i + 1) % n]
        L = math.hypot(x1 - x0, z1 - z0)
        nx, nz = -(z1 - z0) / L, (x1 - x0) / L
        mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
        if not poly.contains(Point(mx + nx * 0.01, mz + nz * 0.01)):
            nx, nz = -nx, -nz
        normals.append((nx, nz))
    out = []
    for i in range(n):
        a, c = normals[i - 1], normals[i]
        k = 1 + a[0] * c[0] + a[1] * c[1]
        if k < 0.15:
            return None, normals
        out.append((ring[i][0] + d * (a[0] + c[0]) / k, ring[i][1] + d * (a[1] + c[1]) / k))
    q = Polygon(out)
    if not q.is_valid or q.area < 1e-3:
        return None, normals
    for i in range(n):
        e0 = (ring[(i + 1) % n][0] - ring[i][0], ring[(i + 1) % n][1] - ring[i][1])
        e1 = (out[(i + 1) % n][0] - out[i][0], out[(i + 1) % n][1] - out[i][1])
        if e0[0] * e1[0] + e0[1] * e1[1] <= 0:
            return None, normals
    return out, normals


def hip_roof(b: B, fp: Polygon, y_eave, y_top, over=0.3, slope=0.45):
    """a tiled hip roof over the outline: every side rises at one pitch from the eave to a short ridge (the
    largest inset that is still the same polygon); its height at most y_top (the LiDAR's)"""
    P = fp.simplify(0.45, preserve_topology=True)
    ring = _orient([(round(x, 4), round(z, 4)) for x, z in P.exterior.coords[:-1]])
    lo, hi = 0.0, 12.0
    for _ in range(30):
        mid = (lo + hi) / 2
        if _inset(ring, mid)[0] is not None:
            lo = mid
        else:
            hi = mid
    d = lo * 0.97
    inner, normals = _inset(ring, d)
    if inner is None or d < 0.4:
        return flat_roof(b, fp, y_eave, 0.0)
    s = min(slope, max(y_top - y_eave, 0.3) / d)
    outer, _ = _inset(ring, -over)
    if outer is None:
        outer = ring
    h_out, h_in = y_eave - over * s, y_eave + d * s
    k = math.sqrt(1 + s * s)
    n = len(ring)
    for i in range(n):
        j = (i + 1) % n
        nx, nz = normals[i]
        ex, ez = ring[j][0] - ring[i][0], ring[j][1] - ring[i][1]
        L = math.hypot(ex, ez)
        ex, ez = ex / L, ez / L
        pts = [(*outer[i], h_out), (*outer[j], h_out), (*inner[j], h_in), (*inner[i], h_in)]
        uv = []
        for x, z, _ in pts:
            dist = (x - ring[i][0]) * nx + (z - ring[i][1]) * nz
            uv.append(((x - ring[i][0]) * ex + (z - ring[i][1]) * ez, dist * k))
        verts = [(x, h, z) for x, z, h in pts]
        m = trimesh.Trimesh(np.array(verts, float), np.array([[0, 2, 1], [0, 3, 2]]), process=False)
        m.metadata["uv"] = np.array(uv, float)
        if m.face_normals[0][1] < 0:
            m.faces = m.faces[:, ::-1]
        b.add("tiles", m)
        # the fascia under the eave
        m = trimesh.Trimesh(np.array([(outer[i][0], h_out - 0.12, outer[i][1]), (outer[j][0], h_out - 0.12, outer[j][1]),
                                      (outer[j][0], h_out, outer[j][1]), (outer[i][0], h_out, outer[i][1])], float),
                            np.array([[0, 1, 2], [0, 2, 3]]), process=False)
        mx, mz = (outer[i][0] + outer[j][0]) / 2, (outer[i][1] + outer[j][1]) / 2
        if m.face_normals[0][0] * -nx + m.face_normals[0][2] * -nz < 0:
            m.faces = m.faces[:, ::-1]
        b.add("stone", m)
    q = Polygon(inner)
    if q.area > 0.01:
        v, f = trimesh.creation.triangulate_polygon(q, engine="earcut")
        verts = np.column_stack([v[:, 0], np.full(len(v), h_in), v[:, 1]])
        m = trimesh.Trimesh(verts, f, process=False)
        if m.face_normals[0][1] < 0:
            m.faces = m.faces[:, ::-1]
        m.metadata["uv"] = v.copy()
        b.add("tiles", m)
    return h_in


def flat_roof(b: B, fp: Polygon, y_eave, parapet, mat="flat"):
    """a flat roof at the eave, and round it a parapet (inside the walls' faces) parapet high"""
    v, f = trimesh.creation.triangulate_polygon(fp, engine="earcut")
    m = trimesh.Trimesh(np.column_stack([v[:, 0], np.full(len(v), y_eave), v[:, 1]]), f, process=False)
    if m.face_normals[0][1] < 0:
        m.faces = m.faces[:, ::-1]
    b.add(mat, m)
    if parapet > 0:
        ring = fp.buffer(-0.02, join_style="mitre").difference(fp.buffer(-0.22, join_style="mitre"))
        for g in getattr(ring, "geoms", [ring]):
            if g.geom_type != "Polygon" or g.area < 1e-3:
                continue
            m = trimesh.creation.extrude_polygon(g, parapet, engine="earcut")
            # extrude_polygon builds along +z from (x, y): turn it so that the outline lies in x/z and rises in y
            m.apply_transform(np.array([[1, 0, 0, 0], [0, 0, 1, y_eave], [0, 1, 0, 0], [0, 0, 0, 1]], float))
            b.add("flat", m)
    return y_eave + parapet


def box_inside(poly: Polygon, margin=0.2):
    """an axis-aligned box (model frame) inside the outline, for the client's hide list"""
    x0, z0, x1, z1 = poly.bounds
    m = margin
    for _ in range(60):
        bx = shapely_box(x0 + m, z0 + m, x1 - m, z1 - m)
        if bx.is_valid and bx.area > 0 and bx.within(poly):
            return [round(x0 + m, 2), round(z0 + m, 2), round(x1 - m, 2), round(z1 - m, 2)]
        m += 0.1
    c = poly.representative_point()
    return [round(c.x - 0.5, 2), round(c.y - 0.5, 2), round(c.x + 0.5, 2), round(c.y + 0.5, 2)]


def _ring(poly: Polygon):
    return [[round(x, 2), round(z, 2)] for x, z in poly.exterior.coords[:-1]]


def _largest(g):
    parts = [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon"]
    return max(parts, key=lambda p: p.area)


def _transform(M, p):
    return [round(float(v), 2) for v in trimesh.transform_points(np.array([p], float), M)[0]]


# ------------------------------------------------------------------------------------------------- no. 41
# Photo 1, measured against the corner on the lane (the yellow front's east end, P1) and the tobacconist's (its
# 9.4 m of LiDAR): the door of no. 41 stands 2.4 m from that corner; the upper floor, set back behind the
# balustrade, reaches to just over the door's left jamb, and the balustrade closes the terrace east of it and turns
# into the lane. The ground floor is rusticated up to its cornice, with an impost band at the arches' springing.
P0 = (3280.221, -611.527)           # the front's west end (N0)
P1 = (3303.4, -606.2)               # its east end, on the lane (N1)
PL = (3305.0, -614.3)               # the lane face's north end
PR = (3289.6, -614.6)               # the terrace's back edge meets the west part (N0's east side)
RING41 = [P0, P1, PL, PR, (3292.105, -625.253), (3283.823, -627.159)]
GF41, IMPOST41, CORNICE41 = 4.5, 3.2, 4.95         # the ground floor's cornice, the arches' springing, the terrace
UPPER41 = 19.5                      # the upper floor's east end along the front
SET41 = 0.9                         # how far it stands behind the front
EAVE41, TOP41 = 9.55, 10.1          # its cornice's top, its roof's (LiDAR: 9-10 m over the west part)
OPEN41 = [(2.8, 1.7, "archshop"), (7.2, 1.6, "door41"), (11.4, 1.7, "archshop"), (15.8, 1.7, "archshop"),
          (20.5, 1.8, "door41")]


def _quoins(b: B, mat, x, y0, y1, right, out=0.03):
    """alternating long and short blocks at a corner (x the corner, right: the corner is on the block's right)"""
    y, k = y0, 0
    while y < y1 - 0.05:
        h = min(0.36, y1 - y)
        w = 0.62 if k % 2 == 0 else 0.42
        a, c = (x - w, x) if right else (x, x + w)
        b.box(mat, a, c, y + 0.02, y + h - 0.02, -T, out)
        y += h
        k += 1


def _balustrade(b: B, L, y, start_post=True, end_post=True, step=1.6):
    """the stone balustrade on the cornice: square posts, a plinth, turned balusters (alpha picture, both faces),
    the coping (photo 1)"""
    n = max(1, round(L / step))
    xs = [L * k / n for k in range(n + 1)]
    yb, yt, yc = y + 0.2, y + 0.9, y + 1.15
    b.box("t_bal41", 0.0, L, y, yb, -T, 0.03)
    for a, c in zip(xs, xs[1:]):
        p0, p1 = a + 0.16, c - 0.16
        if p1 - p0 > 0.1:
            b.quad("balust41", p0, p1, yb, yt, -0.11, ((p0 - a) / 0.6, 0.0, (p1 - a) / 0.6, 1.0))
    for k, x in enumerate(xs):
        if (k == 0 and not start_post) or (k == n and not end_post):
            continue
        a, c = max(0.0, x - 0.16), min(L, x + 0.16)
        b.box("t_bal41", a, c, yb, yt, -T - 0.02, 0.05)
        b.box("t_pietra41", a + 0.05, c - 0.05, yb + 0.12, yt - 0.12, 0.05, 0.065)
    b.box("t_bal41", -0.02, L + 0.02, yt, yc, -T - 0.04, 0.09)


def _ground_wall(b: B, L, ops, y_top=GF41, impost=IMPOST41, corners=(True, True)):
    """a rusticated ground floor from 0 to L with its openings (Opening), up to its cornice"""
    holes = [o.hole for o in ops]
    for (p, q, ya, yb) in wall_pieces(0.0, L, -1.0, y_top, holes):
        b.box("bug41", p, q, ya, yb, -T, 0.0)
    for o in ops:
        if o.arch:
            arch_spandrels(b, "bug41", o)
            archivolt(b, "t_pietra41", o, width=0.2, out=0.06)
        b.quad("win", o.x0, o.x1, o.y0, o.top, -RECESS, slot_uv(o.slot))
        for x in (o.x0 - 0.2, o.x1):                     # smooth jambs beside each opening, up to the impost
            b.box("w_giallo41", x, x + 0.2, 0.0, impost, -T, 0.04)
    # the impost band, broken by the openings, and the plinth, broken by the doors
    for (p, q, ya, yb) in wall_pieces(0.0, L, impost, impost + 0.22, [(o.x0 - 0.2, o.x1 + 0.2, -9, 99) for o in ops]):
        b.box("t_pietra41", p, q, ya, yb, -T, 0.07)
    for (p, q, ya, yb) in wall_pieces(0.0, L, -0.4, 0.55, [(o.x0 - 0.2, o.x1 + 0.2, -9, 99) for o in ops if o.y0 < 0.1]):
        b.box("stone", p, q, ya, yb, -T, 0.03)
    if corners[0]:
        _quoins(b, "t_pietra41", 0.0, impost + 0.22, y_top, right=False)
    if corners[1]:
        _quoins(b, "t_pietra41", L, impost + 0.22, y_top, right=True)
    # the cornice under the balustrade
    b.box("t_pietra41", -0.02, L + 0.02, y_top, y_top + 0.12, -T, 0.1)
    b.box("t_pietra41", -0.02, L + 0.02, y_top + 0.12, y_top + 0.3, -T, 0.22)
    b.box("t_pietra41", -0.06, L + 0.06, y_top + 0.3, CORNICE41, -T, 0.36)


def _upper_cornice(b: B, L, y, mat="t_pietra41"):
    """the upper floor's cornice on brackets (photo 1: the block at its corner)"""
    b.box(mat, -0.02, L + 0.02, y - 0.55, y - 0.4, -T, 0.08)
    n = max(1, int(L / 0.8))
    for k in range(n + 1):
        x = min(max(0.12, L * k / n), L - 0.12)
        b.box(mat, x - 0.08, x + 0.08, y - 0.4, y - 0.12, 0.0, 0.3)
    b.box(mat, -0.08, L + 0.08, y - 0.12, y, -T, 0.45)


def _poly_m(ring_w):
    return Polygon([to_model(*p) for p in ring_w])


def build_h41(b: B, h, y):
    """no. 41: returns (lights, collide outlines (model x/z, top), the outline drawn)"""
    fp = _poly_m(RING41).buffer(0)
    lights = []
    a, c = outward(to_model(*P0), to_model(*P1), fp)
    M, W = front_matrix(a, c, y)
    u = ((c[0] - a[0]) / W, (c[1] - a[1]) / W)
    n_in = (u[1], -u[0])                                  # into the house (local -z)
    f = B()
    ops = []
    for x, w, slot in OPEN41:
        ops.append(Opening(x, w, 0.0, IMPOST41, slot, "door", arch=True))
    _ground_wall(f, W, ops)
    _balustrade(f, W, CORNICE41)
    awning(f, 14.85, 16.75, IMPOST41 + 0.15, "magenta", reach=1.0, drop=0.6, val=0.28)
    f.quad("sign", 21.6, 21.82, 2.78, 2.98, 0.045, sign_uv("n41"))                  # the plaque "41"
    f.box("dark", 21.58, 21.84, 2.76, 3.0, 0.0, 0.04)
    vent = trimesh.creation.cylinder(radius=0.11, height=0.06, sections=16)        # the round vent (on z: out of the wall)
    vent.apply_translation((18.6, 2.05, 0.01))
    f.add("dark", vent)
    f.box("stone", 17.15, 17.55, 0.8, 1.3, 0.0, 0.16)                                # a meter box
    lights.append(lantern(f, 20.5, IMPOST41 + 0.45, -0.1))                         # the lamp over the door
    b.place(f, M)
    lights = [_transform(M, p) for p in lights]
    # the lane face: the same ground floor, a door, the balustrade round the terrace
    a2, c2 = outward(to_model(*P1), to_model(*PL), fp)
    M2, W2 = front_matrix(a2, c2, y)
    f = B()
    ops2 = [Opening(4.6, 1.0, 0.0, 2.6, "door_brown", "door")]
    _ground_wall(f, W2, ops2, corners=(False, False))
    _balustrade(f, W2, CORNICE41, start_post=False)
    b.place(f, M2)
    # the other sides of the ground floor: plain rusticated walls (party walls and the courtyard)
    ring = list(fp.exterior.coords)[:-1]
    for p, q in zip(ring, ring[1:] + ring[:1]):
        mid = Point((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        if mid.distance(LineString([to_model(*P0), to_model(*P1), to_model(*PL)])) < 0.2:
            continue
        pa, pb = outward(p, q, fp)
        plain_wall(b, pa, pb, y, -1.0, CORNICE41, "bug41")
    flat_roof(b, fp, y + CORNICE41, 0.0, mat="terrace")
    # the upper floor: from the west end to UPPER41, SET41 behind the front, back to the terrace's back edge and
    # over the whole west part
    q0 = (a[0] + n_in[0] * SET41, a[1] + n_in[1] * SET41)
    q1 = (a[0] + u[0] * UPPER41 + n_in[0] * SET41, a[1] + u[1] * UPPER41 + n_in[1] * SET41)
    back = LineString([to_model(*PR), to_model(*PL)])
    ray = LineString([q1, (q1[0] + n_in[0] * 20, q1[1] + n_in[1] * 20)])
    hit = back.intersection(ray)
    q2 = (hit.x, hit.y)
    up = Polygon([q0, q1, q2, to_model(*PR), to_model(*RING41[4]), to_model(*RING41[5])]).buffer(0)
    up = up.intersection(fp)
    up = _largest(up)
    yu = y + CORNICE41
    hw = EAVE41 - CORNICE41
    # its front: French windows on iron balconies and windows with white louvred shutters, quoins, the cornice
    M3, W3 = front_matrix(q0, q1, yu)
    f = B()
    bays = [1.9, 4.6, 7.3, 10.0, 12.7, 15.4, 18.1]
    pattern = "wiwiwiw"
    sill = 6.45 - CORNICE41
    uops = []
    for x, k in zip(bays, pattern):
        if k == "w":
            uops.append(Opening(x, 1.0, sill + 0.2, sill + 1.9, "win_white", "win"))
        else:
            uops.append(Opening(x, 1.1, sill, sill + 2.3, "fr_white", "fr"))
    for (p, q, ya, yb) in wall_pieces(0.0, W3, 0.0, hw, [o.hole for o in uops]):
        f.box("w_giallo41", p, q, ya, yb, -T, 0.0)
    for o in uops:
        f.quad("win", o.x0, o.x1, o.y0, o.top, -RECESS, slot_uv(o.slot))
        fw = 0.13
        f.box("t_pietra41", o.x0 - fw, o.x0, o.y0, o.y1 + fw, -T, 0.04)
        f.box("t_pietra41", o.x1, o.x1 + fw, o.y0, o.y1 + fw, -T, 0.04)
        f.box("t_pietra41", o.x0 - fw - 0.05, o.x1 + fw + 0.05, o.y1 + fw, o.y1 + fw + 0.12, -T, 0.09)
        if o.kind == "win":
            f.box("stone", o.x0 - fw - 0.04, o.x1 + fw + 0.04, o.y0 - 0.07, o.y0, -RECESS, 0.07)
        else:
            balcony(f, o.xc, o.y0, 1.45, 0.5, "iron", "stone", "t_pietra41")
    _quoins(f, "t_pietra41", 0.0, 0.0, hw - 0.55, right=False)
    _quoins(f, "t_pietra41", W3, 0.0, hw - 0.55, right=True)
    _upper_cornice(f, W3, hw)
    b.place(f, M3)
    # its east face onto the terrace: a French window
    M4, W4 = front_matrix(q1, q2, yu)
    f = B()
    o = Opening(W4 / 2, 1.1, 0.1, 2.45, "fr_white", "fr")
    for (p, q, ya, yb) in wall_pieces(0.0, W4, 0.0, hw, [o.hole]):
        f.box("w_giallo41", p, q, ya, yb, -T, 0.0)
    f.quad("win", o.x0, o.x1, o.y0, o.top, -RECESS, slot_uv(o.slot))
    _quoins(f, "t_pietra41", 0.0, 0.0, hw - 0.55, right=False)
    _upper_cornice(f, W4, hw)
    b.place(f, M4)
    ring = list(up.exterior.coords)[:-1]
    for p, q in zip(ring, ring[1:] + ring[:1]):
        mid = Point((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        if mid.distance(LineString([q0, q1, q2])) < 0.2:
            continue
        pa, pb = outward(p, q, up)
        plain_wall(b, pa, pb, yu, -0.3, hw, "w_giallo41")
    hip_roof(b, up, y + EAVE41, y + TOP41, over=0.25)
    collide = [(_ring(fp), round(y + CORNICE41 + 1.15, 2)), (_ring(up), round(y + TOP41, 2))]
    return lights, collide, fp


# ------------------------------------------------------------------------------------------------- the street
def sign_pole(b: B, x, z, y, facing):
    """the pole at the lane's mouth (photo 1): a no-entry disc over the brown museum sign, facing the street"""
    pole = trimesh.creation.cylinder(radius=0.03, height=3.0, sections=10)
    pole.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, (1, 0, 0)))   # upright
    pole.apply_translation((0, 1.5, 0))
    f = B()
    f.add("dark", pole)
    u0, v0, u1, v1 = sign_uv("stop")
    f.quad("sign", -0.3, 0.3, 2.4, 3.0, 0.04, (u0, v0, u1, v1))
    u0, v0, u1, v1 = sign_uv("museo")
    f.quad("sign", -0.2, 0.2, 1.75, 2.35, 0.04, (u0, v0, u1, v1))
    f.box("dark", -0.31, 0.31, 2.4, 3.0, 0.0, 0.035)
    f.box("dark", -0.21, 0.21, 1.75, 2.35, 0.0, 0.035)
    M = np.eye(4)
    c, s_ = math.cos(facing), math.sin(facing)
    M[0, 0], M[0, 2], M[2, 0], M[2, 2] = c, s_, -s_, c
    M[0, 3], M[1, 3], M[2, 3] = x, y, z
    b.place(f, M)


def aerial(b: B, x, z, y):
    """a TV aerial on the flat roof (photo 1): a mast, a boom and its elements"""
    mast = trimesh.creation.cylinder(radius=0.025, height=2.4, sections=8)
    mast.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, (1, 0, 0)))
    mast.apply_translation((x, y + 1.2, z))
    b.add("dark", mast)
    b.box("dark", x - 0.02, x + 0.02, y + 2.15, y + 2.19, z - 0.6, z + 0.6)
    for k in range(6):
        zz = z - 0.5 + k * 0.2
        b.box("dark", x - 0.3 + k * 0.03, x + 0.3 - k * 0.03, y + 2.16, y + 2.18, zz - 0.01, zz + 0.01)


SIGN_POLE = (3305.3, -604.9)        # at the lane's mouth, by no. 41's corner (photo 1)
SOURCES = [
    {"photo": "own:Francesco, no. 41 of Via XX Settembre and the tobacconist's corner across Via Don Nicolo Segni, "
              "from the street to their south-west (photo sent by the contributor)",
     "note": "no. 41: the rusticated ground floor, its arched openings, the arched door with its fanlight grille, "
             "the plaque 41, the cornice and the stone balustrade, the upper floor behind it with its French window "
             "on an iron balcony, louvred shutters, quoins and bracketed cornice; the tobacconist's cut corner with "
             "its arched shop door, striped awning, balcony with a white railing, yellow string course and cornice, "
             "the TABACCHI sign, the TV aerials, the no-entry and museum signs at the lane's mouth"},
    {"photo": "own:Francesco, Via XX Settembre towards the harbour from the mouth of Via Don Nicolo Segni (photo "
              "sent by the contributor)",
     "note": "the houses of both sides as far as the square: their colours, balconies (white railings or iron), "
             "shutters, awnings, lanterns, the restaurant's eared window frames and pilaster strips, the LUXORO board"},
    {"photo": "dbgt:Regione Sardegna, Civici centri urbani - Accessibilita' (dbu:civici_accessibilita_cu): the house "
             "numbers of Via XX Settembre, odd on the north side"},
    {"photo": "lidar:Regione Sardegna, LiDAR 2008 DSM/DTM 1 m: the houses' heights, no. 41's terrace"},
    {"photo": "ortho:Regione Sardegna, orthophoto 2022: the tiled roofs, the terrace of no. 41, the flat roof of "
              "the tobacconist's"},
    {"photo": "osm:OpenStreetMap contributors (ODbL) and dbgt: the house outlines of the published world"},
]


def _front_edge(block):
    """the block's edge on Via XX Settembre: of its long edges along the street, the nearest to its axis"""
    ring = list(Polygon(block).exterior.coords)[:-1]
    best = None
    for p, q in zip(ring, ring[1:] + ring[:1]):
        dx, dz = q[0] - p[0], q[1] - p[1]
        L = math.hypot(dx, dz)
        if L < 3.0 or abs(dx * U[0] + dz * U[1]) / L < 0.9:
            continue
        mx, mz = (p[0] + q[0]) / 2 - ORIGIN[0], (p[1] + q[1]) / 2 - ORIGIN[1]
        d = abs(mx * U[1] - mz * U[0])
        if best is None or d < best[0]:
            best = (d, p, q)
    _, p, q = best
    return (p, q) if p[0] < q[0] else (q, p)


def _at_x(p, q, x):
    t = (x - p[0]) / (q[0] - p[0])
    return (p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]))


def house_outline(h):
    """(the house's outline in world x/z, its street front's west and east ends)"""
    if h.get("special") == "h41":
        return Polygon(RING41), P0, P1
    if h.get("ring"):
        return Polygon(h["ring"]), None, None
    f0, f1 = _front_edge(h["block"])
    x0, x1 = h.get("span", (None, None))
    a = f0 if x0 is None else _at_x(f0, f1, x0)
    b = f1 if x1 is None else _at_x(f0, f1, x1)
    n = (U[1], -U[0]) if h["side"] == "N" else (-U[1], U[0])          # into the block
    ea, eb = (4.0 if x0 is None else 0.0), (4.0 if x1 is None else 0.0)
    d = h.get("depth", 16.0)
    quad = Polygon([(a[0] - U[0] * ea - n[0] * 3, a[1] - U[1] * ea - n[1] * 3),
                    (b[0] + U[0] * eb - n[0] * 3, b[1] + U[1] * eb - n[1] * 3),
                    (b[0] + U[0] * eb + n[0] * d, b[1] + U[1] * eb + n[1] * d),
                    (a[0] - U[0] * ea + n[0] * d, a[1] - U[1] * ea + n[1] * d)])
    poly = _largest(Polygon(h["block"]).buffer(0).intersection(quad))
    poly = Polygon([(round(x, 3), round(z, 3)) for x, z in poly.exterior.coords])
    return poly, a, b


def _end_face(poly: Polygon, end):
    """the outline's edge from its street corner `end` going back (the least parallel to the street of the two)"""
    ring = list(poly.exterior.coords)[:-1]
    i = min(range(len(ring)), key=lambda k: math.hypot(ring[k][0] - end[0], ring[k][1] - end[1]))
    cands = [(ring[i - 1], ring[i]), (ring[i], ring[(i + 1) % len(ring)])]

    def along(e):
        dx, dz = e[1][0] - e[0][0], e[1][1] - e[0][1]
        return abs(dx * U[0] + dz * U[1]) / max(math.hypot(dx, dz), 1e-9)
    return min(cands, key=along)


def house_fronts(h, poly, a, b):
    """the faces drawn in full: (A, B, spec) in world x/z"""
    out = []
    for f in h.get("fronts", []):
        if f[0] == "street":
            out.append((a, b, f[1]))
        elif f[0] in ("west", "east"):
            e = _end_face(poly, a if f[0] == "west" else b)
            out.append((e[0], e[1], f[1]))
        else:
            out.append(f)
    return out


def build_side(side: str, out_dir: Path):
    houses = [h for h in HOUSES if h["side"] == side]
    mats = materials(houses)
    b = B()
    lights, collide, done = [], [], []
    carve = []
    hide = []
    for k, h in enumerate(houses):
        y = h["base"] - Y0
        outline, fa, fb = house_outline(h)
        olds = [_poly_m(r).buffer(0) for r in h["old"]] if h.get("old") else [_poly_m(list(outline.exterior.coords)[:-1])]
        for o in olds:
            hide.append(box_inside(o, 0.35))
        if h.get("special") == "h41":
            li, co, fp = build_h41(b, h, y)
            lights += li
            collide += co
        else:
            fp = _poly_m(list(outline.exterior.coords)[:-1]).buffer(0)
            if done:
                fp = _largest(fp.difference(unary_union(done)))
            wall, trim = f"w_{h['wall']}", f"t_{h['trim']}"
            fronts = house_fronts(h, outline, fa, fb)
            specs = [sp for _, _, sp in fronts]
            eave = max(sp["eave"] for sp in specs)
            parapet = max(sp["parapet"] for sp in specs)
            segs = []
            for j, (A, Bw, sp) in enumerate(fronts):
                a, c = outward(to_model(*A), to_model(*Bw), fp)
                segs.append(LineString([a, c]))
                M, L = front_matrix(a, c, y)
                fr = Front(L, sp, wall, trim, 1000 * k + j)
                b.place(fr.build(), M)
                lights += [_transform(M, p) for p in fr.lights]
            ring = list(fp.exterior.coords)[:-1]
            for p, q in zip(ring, ring[1:] + ring[:1]):
                if math.hypot(q[0] - p[0], q[1] - p[1]) < 0.05:
                    continue
                mid = Point((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
                if any(sg.distance(mid) < 0.25 for sg in segs):
                    continue
                pa, pb = outward(p, q, fp)
                plain_wall(b, pa, pb, y, -1.0, eave + parapet, wall)
            if h.get("roof") == "flat":
                flat_roof(b, fp, y + eave, 0.0)
                for ax, az in h.get("aerials", []):
                    aerial(b, *to_model(ax, az), y + eave)
            else:
                hip_roof(b, fp, y + eave, y + h["top"])
            collide.append((_ring(fp), round(y + h["top"], 2)))
        done.append(fp)
        carve.append(unary_union(olds + [fp]))
    if side == "N":
        sx, sz = to_model(*SIGN_POLE)
        sign_pole(b, sx, sz, 1.24 - Y0, 0.0)
    tris = b.save(out_dir / "model.glb", mats, NAMES[side])
    area = unary_union(carve)
    parts = [p for p in getattr(area, "geoms", [area]) if p.geom_type == "Polygon"]
    ox, oz = ORIGIN
    meta = {
        "name": {"N": "Via XX Settembre, lato nord (dal civico 41 alla piazza)",
                 "S": "Via XX Settembre, lato sud (fino alla piazza)"}[side],
        "x": ox, "z": oz, "y": Y0, "yaw": round(YAW, 5),
        "carve": [_ring(p.simplify(0.02)) for p in parts],
        "hide": hide[:16],
        "collide": [{"poly": r, "top": t} for r, t in collide],
        "lights": [[round(v, 2) for v in p] for p in lights],
        "license": "CC BY-SA 4.0",
        "author": "Francesco",
        "sources": SOURCES,
    }
    (out_dir / "model.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False) + "\n")
    return tris, meta


def build_glbs(out: Path = MODELS):
    """both sides' models into out/<name>/ (model.glb, model.json); returns their triangle counts"""
    return {NAMES[s]: build_side(s, out / NAMES[s])[0] for s in ("N", "S")}


def main():
    for name, tris in build_glbs().items():
        print(name, tris, "triangles")


if __name__ == "__main__":
    main()
