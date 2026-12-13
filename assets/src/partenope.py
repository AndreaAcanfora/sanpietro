"""Pizzeria Partenope, Corso Cavour 6/7 on the Carloforte lungomare (owner's video, 2026-12-12).

High-quality rebuild after the owner's recheck request, frame by frame against the video and at (above) the
Bar Napoleone standard (library props with real textures, no flat blobs):

- the salmon-peach palazzo (3 bays x 2 floors above the restaurant, as in the video): subtly varied plaster, layered string courses, dentilled cornice, tiled roof edge,
  pale-green louvered shutters built from real angled slats (mostly closed, as in the video; a few open on
  white-framed windows with mullions and glass), white wrought-iron balconies with individual bars, scroll
  circles and moulded corbels;
- the white glass veranda on the south half of the front: thick white posts and fascia, individual glass panes,
  gathered curtains with real folds, vertical fairy-light strands with warm bulbs, and a visible interior
  (warm back wall, framed pictures, tables and chairs);
- the open terrace on the north half: two square cream cantilever umbrellas with sagging seamed canvas and dark
  wooden ribs, rectangular light-wood tables (grain texture), black woven-resin chairs from the library,
  tall grey tapered pots with small leafy trees, the two big menu boards at the palm planter;
- the lungomare: large stone slabs with joints and tonal variation (texture), cobbled strip and kerb, two tall
  palms with ringed trunks and leafleted fronds in raised white planters with grass and small pots, the
  gnarled whitewashed ficus trees in square pits with leaf-card canopies, lungomare benches, swan-neck lamps,
  cast-iron bin, wooden pallet planter with lime troughs.

Facade rule respected: nothing standing off the wall is drawn in a texture and there are no plain-colour
patches; every object is geometry. Library models are reused where they are already good (chairs, benches,
lamps, bin) with their textures' UVs preserved.

Local frame: x along the front (south to north), z out towards the harbour, origin at the front centre.
Placement (owner corrections 2026-12-12): the palazzo stands NORTH of Via Vittorio Porcile, which runs
between it and Bar Napoleone; the origin is the centre of the OSM footprint's harbour front
(3426.1,-712.2)-(3432.3,-729.8), so the south wall lines the street's north side and the promenade
slab stops at x=-8.8, short of the carriageway. A `floor` collide shape makes the slab a raised
platform the walker stands on (and carves the terrain under it); `hide` removes the generated
palazzo underneath; `ground_cut` (the slab's exact outline) stops the hero ground paving being
drawn under the slab — that mesh follows the DTM, undulates up to 16 cm above the slab top, and
its asphalt/basalt showed through as black blotches (owner screenshot 2026-12-12). The mouth of
Via Porcile is modelled too (owner's local knowledge): only sanpietrini setts with the zebra
crossing from Bar Napoleone to this slab, and Napoleone's stone-slab pavement extended east to
meet them, all at slab level with floor collision and the hero paving cut underneath — no asphalt
in the junction; the Corso Cavour asphalt and zebra crossing east of the cobbled strip stay intact. The body occupies EXACTLY the
original generated building's footprint (OSM way 1571752587, 18.64 m front x 11.65-13.25 m deep,
235.9 m2): the earlier 17 x 10 m box left a gap behind it that does not exist (owner aerial check).
Built from code at publish time (binary GLBs cannot be pushed by the contributor tooling).
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from trimesh.visual.material import PBRMaterial

sys.path.insert(0, str(Path(__file__).resolve().parent))
import library  # noqa: E402
from shapely.geometry import Polygon  # noqa: E402
from houses import Builder, MODELS, hexrgb, mat  # noqa: E402
from library import box, disc, lathe, tube  # noqa: E402

AUTHOR = "AndreaAcanfora"
SLUG = "pizzeria_partenope"
RNG = np.random.default_rng(1212)

# Via Porcile zebra crossing, local frame: the sanpietrini carriageway spans
# x -14.07..-8.8 and z 0..CROSSING_Z. The Napoleone sidewalk was extended
# north in two steps (owner 2026-12-13: first ~0.5 m so the hedge planters
# sit fully on it, then "ancora piu lungo, in modo che arrivi all'incrocio"):
# its north edge now runs on the palazzo corner line x=-14.07 (the front
# corner (-14.07, 0.43)) and its east corner reaches the crossing line
# z=kerb_z(-8.8), aligned with the Partenope slab corner across the mouth,
# instead of stopping short on the slanted kerb. Every zebra bar must lie
# wholly on the setts: 6 bars 0.5 m wide span x -13.87..-9.0, leaving
# 0.2 m of setts at each side.
ZEBRA_ROAD_X = (-14.07, -8.8)
ZEBRA_BAR_CENTRES_X = tuple(-13.62 + 0.874 * i for i in range(6))
ZEBRA_BAR_WIDTH = 0.5          # across the street (local x)
ZEBRA_BAR_LENGTH = 3.9         # along the traffic (local z)
ZEBRA_CENTRE_Z = 7.0

# Levels, local frame (model origin y = 1.223 world, terrain at the footprint front).
# The sanpietrini mouth of Via Porcile is a ROAD, not pavement: it sits at Corso Cavour's
# asphalt level, below the Napoleone/Partenope slabs, with a kerb up to them on both sides
# and dropped-kerb ramps at the zebra ends (owner correction 2026-12-12: "la strada è
# sopra il marciapiede, deve essere allo stesso livello di via Cavour"). Measured on the
# published hero ground mesh east of the cobbled strip: Corso Cavour asphalt y 0.93-0.99
# world = local -0.29..-0.23. The slab top is local -0.14 (world 1.083), only
# 12 cm above the road like the hero sidewalk to the left/south: at 0.06
# (world 1.283) it read as a raised platform with a tall white face at the
# corner (owner screenshot 2026-12-13: "deve essere come quello di sinistra,
# non rialzato"). Outdoor props built for the old level shift by DY.
SLAB_TOP = -0.14
ROAD_TOP = -0.26               # sanpietrini + zebra, level with Corso Cavour asphalt
KERB_TOP = -0.11                # kerb stones along both road edges, just proud of the slabs
DY = SLAB_TOP - 0.06            # outdoor props were built standing on the old slab level
# The harbour kerb is NOT parallel to the facades: on the 2022 orthophoto it follows
# Corso Cavour and the median (spartitraffico) in front of Bar Napoleone, about 4 degrees
# across the facade line (owner correction 2026-12-12: "il marciapiede sembra parallelo
# allo spartitraffico"). In this local frame the median axis is z = 26.75 + 0.0752 x
# (from pipeline/heroes/src/piazza_carlo_emanuele.py, measured on the orthophoto), so the
# kerb keeps the same slope and a constant distance from it: the pavement is trapezoidal,
# about 14.1 m deep at Via Garibaldi, 16.4 m at the north end of Bar Napoleone and
# 17.5 m in front of the centre of Partenope, instead of a constant 18.8 m rectangle.
KERB_SLOPE = 0.0752
KERB_Z_AT_ORIGIN = 17.5
COBBLE_WIDTH = 1.5             # cobbled strip inside the kerb, following the same slant
SETTS_OVERHANG = 0.0           # setts end flush on the slanted kerb line, aligned with
                               # the sidewalk kerbs both sides, no protruding skewed
                               # tongue into Corso Cavour (owner screenshot 2026-12-12)


def kerb_z(x):
    """Local z of the Corso Cavour kerb at local x (parallel to the median)."""
    return KERB_Z_AT_ORIGIN + KERB_SLOPE * x


# East corner of the Napoleone sidewalk / Via Porcile mouth: the crossing
# line aligned with the Partenope slab corner across the street (owner
# 2026-12-13, see ZEBRA_* above), a straight mouth edge at the incrocio.
CROSSING_Z = kerb_z(-8.8)

# The two palms, local frame: centred in their raised planters (vertical trunk through the
# planter centre, canopy over it) and symmetric as a pair along the terrace frontage. The
# pair sits 4 m further SOUTH (left in the top-down render) than the first centred version
# (owner corrections 2026-12-12: "le due palme più a sinistra", then "ancora più a sinistra"):
# frontage x -3.3..5.36, palms at its quarter and three-quarter points, pair centre 1.03,
# equal end margins, both the same distance from the facade (z=8.6), the first by the menu
# boards, clear of Via Porcile's carriageway (x < -8.8) and its zebra crossing.
PALM_FRONTAGE_X = (-3.3, 5.36)
PALM_CENTRES_X = (-1.13, 3.20)
PALM_CENTRE_Z = 8.6
# Raised white planter: cream walls and rim, grass covering the WHOLE inner top around the
# trunk and the small pots. The grass slab sits proud of the rim (top 0.67 vs rim 0.625):
# when the two tops were coplanar at 0.625 the white rim z-fought through the grass in
# patches (owner screenshot 2026-12-12: "la texture sotto le palme ha un glitch, si vede
# bianco"), so the grass must never share a plane with the rim.
PALM_PLANTER_SIZE = (3.75, 2.65)     # rim outer size (x, z)
PALM_GRASS_SIZE = (3.5, 2.4)         # grass slab: full inner top, thin cream border left
PALM_RIM_TOP = 0.425
PALM_GRASS_TOP = 0.47

# Six trees in two rows, all shifted SOUTH (left in the top-down render) as in the owner's
# photo: three SMALL slender olive-like trees in the front row by the kerb (thin
# multi-stems, sparse silvery-green canopy, each centred in a low square concrete bed
# flush with the slab paving, small shrub at the base), and THREE big whitewashed ficus
# on the building side of them. Palm and big-tree positions are settled (owner
# 2026-12-12: "la posizione delle palme e degli alberi grossi va bene"); the small trees
# sit IN FRONT of the big ones, a little further left/south (owner 2026-12-12: "devi solo
# mettere gli alberi piccoli davanti a quelli grossi quindi un pochino più a sinistra"):
# each small tree 0.6 m south of its big tree, in the kerb row ahead of it, its bed
# still clear of Via Porcile's carriageway (x > -8.8). The southernmost big tree
# (x=-7.0) stands on the slab squarely in front of Via Porcile's mouth, clear of the
# carriageway and the zebra crossing, as in the photo foreground.
SMALL_TREE_CENTRES_X = (-7.6, -1.6, 4.4)
SMALL_TREE_CENTRE_Z = 15.9
BIG_TREE_CENTRES_X = (-7.0, -1.0, 5.0)
BIG_TREE_CENTRE_Z = 13.4
# Partenope's left black iron bench sits BETWEEN the first and second big ficus
# (owner 2026-12-12: "la panchina di sinistra di Partenope è tra il primo e il
# secondo albero"): midpoint x=-4.0 of the x=-7/-1 trees, ALIGNED with the trunks
# (owner 2026-12-12: "la panchina deve essere proprio in mezzo ai due tronchi.
# Allineata. Ora è più in avanti"): bench centre on the trunk row line itself
# (z=BIG_TREE_CENTRE_Z=13.4, not forward at z=10.6), facing the sea, clear of
# both tree beds (bench x -4.95..-3.05 vs beds ending -5.9 / starting -2.1),
# the small olive beds and the Via Porcile crossing.
LEFT_BENCH_CENTRE = (-4.0, BIG_TREE_CENTRE_Z)

# Bar Napoleone, south of Via Porcile (owner correction 2026-12-12, top-down render):
# its stone-slab pavement was too short -- only the small extension piece by Via Porcile
# reached the cobbled strip. That piece now runs the WHOLE Napoleone frontage
# (front x -39.3..-15.2 in this frame) to the slanted kerb, continuous to the Via
# Porcile setts. Its FOUR big ficus move onto the same row line as Partenope's
# three (z=13.4, 6 m pitch, the row interrupted only by Via Porcile's 6.4 m carriageway
# x -15.2..-8.8, where the x=-13 tree would stand in the road): x -19/-25/-31/-37.
# The hero ficus row trees they replace (world z -702/-696.2/-690.4/-684.6, at local
# z ~8) are removed in the hero source and filtered in the client until the next world
# build; these four are built here in square beds like Partenope's three, so the seven
# big trees read as one aligned row across the street.
NAPOLEONE_PAVEMENT_X = (-39.3, -14.07)  # north edge on palazzo corner line, owner 2026-12-13 (see ZEBRA_*)
# The pavement runs the FULL depth from the Napoleone facade (z=0.4) to the slanted
# kerb, not just the promenade band: the dehors strip z 0.4..11 was left
# as the hero gravel plane with dark paving patches, at a lower level than the slabs,
# and the Garibaldi dropped-kerb ramp landed on it (owner screenshot 2026-12-12:
# "sistema il pavimento del bar Napoleone, sulla destra della strada"). One uniform
# stone-slab surface at SLAB_TOP, hero paving cut underneath, floor collision over
# the whole area; the hero dehors props and chain bollards are raised onto it in
# the client (hero.ts) until the next world build.
NAPOLEONE_PAVEMENT_Z0 = 0.4
# Dropped-kerb ramps span the zebra crossing's full width (bars z 5.05..8.95),
# not a narrower slot (owner screenshot: ramp/kerb misaligned with the stripes).
RAMP_Z = (4.9, 9.1)
NAPOLEONE_BIG_TREE_CENTRES_X = (-37.0, -31.0, -25.0, -19.0)

# Via Giuseppe Garibaldi, south of Bar Napoleone (owner 2026-12-12: fix its entrance
# exactly like Via Porcile): the last stretch is only sanpietrini setts, 6.4 m wide
# between the Napoleone south wall (x=-39.3) and the south side (x=-45.7), from the
# building line (z=0) to the slanted Corso Cavour kerb, at Corso
# Cavour asphalt level (ROAD_TOP), zebra crossing wholly on the setts, kerbs with
# dropped-kerb ramp on the Napoleone side, stone-slab pavement on the Napoleone
# side only: NO sidewalk slab south/left of the road (owner 2026-12-12: "a sinistra
# della strada di sinistra c'è un marciapiede, levalo" -- the x -54..-45.7 slab
# added earlier is removed entirely, geometry/floor/ground_cut, so the original
# ground shows there again and the kerb simply ends at the road corner), hero
# paving cut underneath the road, no tree in the road (the hero row tree at world
# (3422.27,-678.8), local (-42.1,7.6), stood in the mouth and is removed/filtered).
GARIBALDI_ROAD_X = (-45.7, -39.3)
# The setts run LONGER inland (owner 2026-12-12: "la strada deve essere più lunga"),
# west between the buildings replacing the gravel street surface, rising gently
# with the terrain (DTM centreline world y 0.97 at z=0 to 1.34 at z=-35, local
# -0.25..0.12): sloped segments from ROAD_TOP at the building line inland, where
# a granite band meets the existing street surface. The inland road TYPE is the
# one in the owner's top-down screenshot by the Mercato Civico (2026-12-12):
# sanpietrini centre with stone-slab edges both sides, continued uniform and
# aligned for the full length alongside the building on the right, to where
# that building ends (the block west of Bar Napoleone ends at local z=-56 in
# the published collide outlines).
GARIBALDI_INLAND_Z = -56.0
GARIBALDI_INLAND_TOP = 0.62   # above the DTM (world 1.78 at z=-56): the old 0.38 profile sank under the terrain triangles inland, grey asphalt showing through (owner aerial screenshot 2026-12-12)
GARIBALDI_EDGE = 1.0           # old-town composite (owner 2026-12-13: bring it up to the palazzo corner):
GARIBALDI_KERB = 0.15          # 1 m porphyry-sett pavement each side, 15 cm granite kerb, fan-arc cubetti centre,
                               # exactly the centro_storico hero paving that stops inland at z=-56
GARIBALDI_ZEBRA_BAR_CENTRES_X = tuple(-45.0 + i for i in range(6))
# The street channel is NOT the rectangle x -45.7..-39.3 inland: both walls
# step south-west as it runs inland (owner top screenshot 2026-12-13: the
# composite strip must follow the road shape and touch the building on the
# right). Wall lines measured on the published collide outlines in this
# frame: north = palazzo corner, its Garibaldi wall to the adjoining
# building, then that block's street wall; south = mouth corner, then the
# Mercato Civico north wall and the block behind it. Width stays ~6.3-6.7 m
# while the whole channel shifts ~17 m south over the 56 m length.
GARIBALDI_NORTH_WALL = ((0.4, -39.3), (-14.75, -42.79), (-34.24, -48.85),
                        (-48.42, -53.46), (-56.0, -55.97))
GARIBALDI_SOUTH_WALL = ((0.0, -45.7), (-12.24, -48.37), (-32.67, -55.09),
                        (-52.47, -61.47), (-56.0, -62.61))


def _wall_x(wall, z):
    for (za, xa), (zb, xb) in zip(wall, wall[1:]):
        if zb <= z <= za:
            return xa + (xb - xa) * (z - za) / (zb - za)
    return wall[-1][1] if z < wall[-1][0] else wall[0][1]


def garibaldi_north_x(z):
    """Local x of the north (palazzo-side) wall of Via Garibaldi at local z."""
    return _wall_x(GARIBALDI_NORTH_WALL, z)


# measured terrain profile along the centreline (world y 0.97 at z=0 to 1.78
# at z=-56, local = world - 1.223), kept 5-8 cm proud of the DTM
GARIBALDI_PROFILE = ((0.0, -0.26), (-10.0, 0.02), (-20.0, 0.05), (-30.0, 0.15),
                     (-40.0, 0.32), (-50.0, 0.45), (GARIBALDI_INLAND_Z, GARIBALDI_INLAND_TOP))


def _garibaldi_top(z):
    for (za, ya), (zb, yb) in zip(GARIBALDI_PROFILE, GARIBALDI_PROFILE[1:]):
        if zb <= z <= za:
            return ya + (yb - ya) * (z - za) / (zb - za)
    return GARIBALDI_PROFILE[-1][1] if z < GARIBALDI_INLAND_Z else GARIBALDI_PROFILE[0][1]


def garibaldi_south_x(z):
    """Local x of the south (Mercato-side) wall of Via Garibaldi at local z."""
    return _wall_x(GARIBALDI_SOUTH_WALL, z)


# ----------------------------------------------------------------------------------------------- textures
def _noise(base, amp=7, n=512, blotch=26):
    rng = np.random.default_rng(len(str(base)) * 31 + n)
    a = np.zeros((n, n, 3), float) + np.array(base, float)
    small = rng.normal(0, amp, (n // 16, n // 16, 1))
    small_img = Image.fromarray(((small - small.min()) / (np.ptp(small) + 1e-9) * 255).astype(np.uint8)[:, :, 0])
    up = np.asarray(small_img.resize((n, n), Image.BICUBIC), float) / 255.0 - 0.5
    a += up[:, :, None] * blotch + rng.normal(0, amp * 0.45, (n, n, 1))
    return a


def plaster_texture():
    a = _noise((231, 178, 140), 3, 512, 9)    # #e7b28c, sampled from the owner video (see build())
    rng = np.random.default_rng(4)
    for _ in range(10):                                   # faint weather streaks
        x = rng.integers(0, 512); y = rng.integers(0, 380); ln = rng.integers(40, 150)
        a[y:y + ln, x:x + 2] *= 0.985
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))


def slabs_texture():
    """large promenade slabs: 2 x 2 slabs per tile (tile = 3 m), joints, speckle, tonal drift"""
    n = 512
    a = _noise((186, 178, 164), 6, n, 16)
    rng = np.random.default_rng(9)
    for i in range(2):
        for j in range(2):
            a[i * 256:(i + 1) * 256, j * 256:(j + 1) * 256] *= rng.uniform(0.94, 1.05)
    for _ in range(9000):
        x, y = rng.integers(0, n, 2)
        a[y, x] *= rng.uniform(0.8, 1.12)
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    for k in (0, 256, 511):
        d.line([(k, 0), (k, n)], fill=(112, 104, 92), width=5)
        d.line([(0, k), (n, k)], fill=(112, 104, 92), width=5)
    for _ in range(14):                                   # hairline cracks
        x, y = rng.integers(0, n, 2)
        pts = [(x, y)]
        for _ in range(5):
            x += rng.integers(-46, 47); y += rng.integers(-20, 21); pts.append((x, y))
        d.line(pts, fill=(140, 132, 118), width=2)
    return im.filter(ImageFilter.GaussianBlur(0.5))


def sanpietrini_texture():
    """basalt setts (sanpietrini) in light mortar: 12 x 12 cubes per tile (tile = 1.8 m, 15 cm cubes),
    staggered courses, each cube its own dark grey tone with a worn lighter top"""
    n = 512
    a = _noise((192, 184, 168), 6, n, 10)          # light mortar
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    rng = np.random.default_rng(17)
    s = n // 12
    for row in range(13):
        for col in range(13):
            x = col * s + (s // 2 if row % 2 else 0) - s // 2
            y = row * s - s // 2
            tone = int(rng.uniform(-20, 26))
            d.rounded_rectangle([x + 2, y + 2, x + s - 3, y + s - 3], radius=10,
                                fill=(66 + tone, 64 + tone, 62 + tone), outline=(44, 42, 40), width=3)
            d.rounded_rectangle([x + 9, y + 8, x + s - 11, y + s - 13], radius=8,
                                fill=(104 + tone, 102 + tone, 98 + tone))
    return im.filter(ImageFilter.GaussianBlur(0.6))


def fan_sanpietrini_texture():
    """fan-arc cubetti ("coda di pavone"), tile = 1.6 m: the same formula the client
    paving shader draws for the centro_storico hero streets (props.ts, code 26), baked
    so the model strip of Via Garibaldi continues that paving up to the palazzo corner.
    Texture u runs across the street, v along it (planar_uv), so shader p = (v, u)."""
    n = 384
    across = (np.arange(n) + 0.5) / n * 1.6
    along = (np.arange(n) + 0.5) / n * 1.6
    px, py = np.meshgrid(along, across)          # shader p.x along, p.y across
    def ph(x, y):
        p3 = np.mod(np.stack([x, y, x], -1) * 0.1031, 1.0)
        p3 = p3 + (np.sum(p3 * (p3[..., [1, 2, 0]] + 33.33), -1, keepdims=True))
        return np.mod((p3[..., 0] + p3[..., 1]) * p3[..., 2], 1.0)
    cf = (np.mod(px / 1.6, 1.0) - 0.5) * 1.6
    cy = np.mod(py / 1.6, 1.0) * 1.6
    r = np.hypot(cf, cy + 0.3)
    ring = r / 0.1
    qx = np.arctan2(cf, cy + 0.3) * r / 0.1 + 0.5 * np.mod(np.floor(ring), 2.0)
    idx, idy = np.floor(qx), np.floor(ring)
    jitx, jity = ph(idx + 1.7, idy + 1.7) - 0.5, ph(idx + 5.3, idy + 5.3) - 0.5
    hs = 0.43 - 0.06 * ph(idx + 9.1, idy + 9.1)
    dd = np.abs(np.stack([np.mod(qx, 1.0) - 0.5 - jitx * 0.08,
                          np.mod(ring, 1.0) - 0.5 - jity * 0.08], -1)) - (hs - 0.14)[..., None]
    sd = (np.hypot(np.maximum(dd[..., 0], 0), np.maximum(dd[..., 1], 0))
          + np.minimum(np.maximum(dd[..., 0], dd[..., 1]), 0) - 0.14) * 0.1
    j = np.clip(-sd / 0.003, 0, 1)
    tone = 0.7 + 0.45 * ph(idx, idy)
    base = np.array([111.0, 103.0, 95.0])        # #6f675f, the hero cubetti colour
    redder = np.where((ph(idx + 2.2, idy + 2.2) >= 0.65)[..., None],
                      np.array([1.1, 0.95, 0.9]), 1.0)
    stone = base * tone[..., None] * redder
    mortar = np.array([163.0, 158.0, 145.0])
    a = mortar + (stone - mortar) * j[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def centro_storico_photo(name, size):
    """the contributor's old-town pavement photos (client/public/textures, CC BY-SA 4.0,
    see SOURCES.md there), rotated so u runs across the street and v along it"""
    path = Path(__file__).resolve().parents[2] / "client" / "public" / "textures" / name
    return Image.open(path).convert("RGB").resize(size).rotate(90, expand=True)


def cubetti_texture():
    """the piazza ficus-row walkway (hero 'cubetti', #8f8a86): 10 cm grey-brown
    cubes in light mortar, tile = 1.2 m (12 x 12), as the client paving shader"""
    n = 512
    a = _noise((154, 148, 138), 6, n, 10)          # light mortar
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    rng = np.random.default_rng(23)
    s = n // 12
    for row in range(13):
        for col in range(13):
            x = col * s + (s // 2 if row % 2 else 0) - s // 2
            y = row * s - s // 2
            tone = int(rng.uniform(-22, 24))
            d.rounded_rectangle([x + 2, y + 2, x + s - 3, y + s - 3], radius=8,
                                fill=(143 + tone, 138 + tone, 134 + tone), outline=(105, 100, 94), width=3)
            d.rounded_rectangle([x + 8, y + 7, x + s - 10, y + s - 12], radius=6,
                                fill=(165 + tone, 160 + tone, 154 + tone))
    return im.filter(ImageFilter.GaussianBlur(0.6))


def gravel_texture():
    """the piazza ficus-row gravel beds (hero 'gravel', #c9b79c): pale gravel speckle"""
    n = 512
    a = _noise((201, 183, 156), 10, n, 18)
    rng = np.random.default_rng(29)
    for _ in range(26000):
        x, y = rng.integers(0, n, 2)
        a[y, x] *= rng.uniform(0.68, 1.22)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.4))


def basalt_texture():
    """the dark bands edging the gravel beds (hero 'basalt', #77777a): 50 x 30 cm
    slabs in staggered rows, tile = 1.5 m, as the client paving shader"""
    n = 512
    a = _noise((96, 96, 98), 6, n, 10)
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    rng = np.random.default_rng(31)
    w, h = n // 3, n // 5
    for row in range(6):
        for col in range(4):
            x = col * w + (w // 2 if row % 2 else 0) - w // 2
            y = row * h - h // 2
            tone = int(rng.uniform(-16, 18))
            d.rectangle([x + 2, y + 2, x + w - 3, y + h - 3],
                        fill=(119 + tone, 119 + tone, 122 + tone), outline=(62, 62, 64), width=3)
    return im.filter(ImageFilter.GaussianBlur(0.5))


def wood_texture(base=(196, 152, 96)):
    n = 384
    rng = np.random.default_rng(12)
    a = np.zeros((n, n, 3), float)
    phase = np.cumsum(rng.normal(0, 0.5, n))
    for y in range(n):
        grain = 0.9 + 0.1 * np.sin(np.arange(n) * 0.11 + phase[y] * 2 + 2.2 * np.sin(y * 0.05))
        plank = 0.94 + 0.06 * ((y // 64) % 2)
        a[y] = np.array(base, float) * grain[:, None] * plank
        if y % 64 == 0:
            a[y] *= 0.62
    a += rng.normal(0, 4, (n, n, 1))
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.5))


def canvas_texture():
    n = 384
    a = _noise((238, 228, 204), 4, n, 10)
    yy, xx = np.mgrid[0:n, 0:n]
    a *= (0.985 + 0.015 * np.sin(xx * 2.4))[:, :, None]           # weave
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    for k in range(0, n + 1, 96):                                  # seams
        d.line([(k, 0), (k, n)], fill=(206, 192, 162), width=3)
    return im


def grass_texture():
    n = 256
    rng = np.random.default_rng(3)
    a = _noise((96, 128, 66), 10, n, 22)
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    for _ in range(2600):
        x, y = rng.integers(0, n, 2)
        d.line([(x, y), (x + rng.integers(-2, 3), y - rng.integers(3, 8))],
               fill=tuple(int(v) for v in (70 + rng.integers(0, 60), 115 + rng.integers(0, 55), 45)))
    return im


def roof_texture():
    n = 384
    a = _noise((168, 104, 76), 7, n, 16)
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    for y in range(0, n, 42):
        d.line([(0, y), (n, y)], fill=(120, 70, 50), width=5)
        for x in range((y // 42 % 2) * 32, n, 64):
            d.line([(x, y), (x, y + 42)], fill=(132, 80, 56), width=4)
    return im.filter(ImageFilter.GaussianBlur(0.6))


def _font(name, size):
    for p in (f"/usr/share/fonts/truetype/liberation/{name}",
              f"/usr/share/fonts/truetype/dejavu/{name.replace('Liberation', 'DejaVu')}"):
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    return ImageFont.load_default()


def menu_texture():
    img = Image.new("RGB", (512, 720), (26, 24, 22))
    d = ImageDraw.Draw(img)
    d.rectangle([10, 10, 502, 710], outline=(190, 150, 90), width=4)
    d.text((256, 52), "Pizzeria", font=_font("LiberationSerif-Italic.ttf", 44), fill=(240, 230, 210), anchor="mm")
    d.text((256, 112), "PARTENOPE", font=_font("LiberationSerif-Bold.ttf", 62), fill=(248, 222, 168), anchor="mm")
    rng = np.random.default_rng(2)
    for i, (cx, cy) in enumerate(((132, 268), (380, 268), (132, 478), (380, 478))):
        d.ellipse((cx - 102, cy - 102, cx + 102, cy + 102), fill=(222, 172, 102), outline=(150, 100, 55), width=12)
        d.ellipse((cx - 84, cy - 84, cx + 84, cy + 84), fill=(196, 74, 48))
        for k in range(26):
            a = rng.random() * 2 * math.pi; r = rng.random() * 68
            px, py = cx + r * math.cos(a), cy + r * math.sin(a)
            col = (240, 226, 190) if k % 3 else ((84, 128, 58) if k % 3 == 1 else (160, 44, 34))
            d.ellipse((px - 13, py - 10, px + 13, py + 10), fill=col)
    d.text((256, 622), "Pizza con forno a legna", font=_font("LiberationSerif-Bold.ttf", 40),
           fill=(248, 226, 182), anchor="mm")
    d.text((256, 668), "Corso Cavour · Carloforte", font=_font("LiberationSans.ttf", 30),
           fill=(214, 202, 180), anchor="mm")
    return img


def menu_list_texture():
    img = Image.new("RGB", (512, 720), (30, 30, 32))
    d = ImageDraw.Draw(img)
    d.rectangle([10, 10, 502, 710], outline=(150, 150, 150), width=3)
    d.text((256, 54), "MENU", font=_font("LiberationSerif-Bold.ttf", 56), fill=(240, 236, 224), anchor="mm")
    rng = np.random.default_rng(5)
    y = 130
    for sec in ("PIZZE", "ANTIPASTI", "PRIMI", "DOLCI"):
        d.text((44, y), sec, font=_font("LiberationSans-Bold.ttf", 30), fill=(232, 196, 130))
        y += 44
        for _ in range(4):
            w = rng.integers(190, 320)
            d.rounded_rectangle([44, y, 44 + w, y + 11], radius=5, fill=(196, 196, 196))
            d.text((468, y + 6), f"{rng.integers(6, 15)},00", font=_font("LiberationSans.ttf", 24),
                   fill=(226, 226, 226), anchor="rm")
            y += 34
        y += 22
    return img


# ----------------------------------------------------------------------------------------------- helpers
def M(B, name, colour, rough=0.85, metal=0.0):
    return B.material(name, mat(name, hexrgb(colour), rough, metal))


def TM(B, name, tex, rough=0.9):
    return B.material(name, PBRMaterial(name=name, baseColorTexture=tex, metallicFactor=0.0,
                                        roughnessFactor=rough, doubleSided=True))


def set_uv(mesh, uv):
    mesh.visual = trimesh.visual.TextureVisuals(uv=np.asarray(uv, float))
    return mesh


def planar_uv(mesh, tile):
    """UVs per face along its main axis, `tile` metres per texture repeat (as library.Model.save)."""
    m = mesh.copy()
    m.unmerge_vertices()
    v, f = m.vertices, m.faces
    ax = np.argmax(np.abs(m.face_normals), axis=1)
    uv = np.zeros((len(v), 2))
    for k, a in enumerate(ax):
        i = f[k]
        uv[i] = v[i][:, [1, 2]] if a == 0 else (v[i][:, [0, 2]] if a == 1 else v[i][:, [0, 1]])
    return set_uv(m, uv / tile)


def place(B, model, x, z, yaw=0.0, y=0.0):
    """Merge a library Model into B, preserving its texture UVs (the old version dropped them)."""
    R = trimesh.transformations.rotation_matrix(yaw, [0, 1, 0])
    for name, meshes in model.parts.items():
        B.material(name, library.MATERIALS[name])
        textured = getattr(library.MATERIALS[name], "baseColorTexture", None) is not None
        for m in meshes:
            mm = m.copy()
            uv = mm.metadata.get("uv")
            mm.apply_transform(R)
            mm.apply_translation((x, y, z))
            if uv is not None:
                set_uv(mm, uv)
            elif textured:
                mm = planar_uv(mm, mm.metadata.get("tile", 0.3))
            B.add(name, mm)


def leaf_cards(B, cx, cy, cz, rx, ry, rz, n, size, seed, mat_name="leaves_dark_p"):
    """Foliage as many leaf-textured cards on an ellipsoid (library texture), never solid blobs."""
    if mat_name not in B.mats:
        B.material(mat_name, PBRMaterial(name=mat_name, baseColorTexture=library._leaves((0.68, 0.78, 0.58)),
                                         alphaMode="MASK", alphaCutoff=0.5, doubleSided=True,
                                         metallicFactor=0.0, roughnessFactor=0.85))
    rng = np.random.default_rng(seed)
    for _ in range(n):
        d = rng.normal(size=3)
        d /= np.linalg.norm(d)
        p = np.array([cx + d[0] * rx, cy + d[1] * ry, cz + d[2] * rz])
        s = size * rng.uniform(0.75, 1.3)
        q = box(s, s, 0.001)
        q.apply_transform(trimesh.transformations.random_rotation_matrix(rng.random(3)))
        q.apply_translation(p)
        quad = trimesh.Trimesh(q.vertices[[0, 4, 6, 2]], [[0, 1, 2], [0, 2, 3]], process=False)
        B.add(mat_name, set_uv(quad, [(0, 0), (1, 0), (1, 1), (0, 1)]))


def _bx(B, name, cx, cy, cz, sx, sy, sz, tile=None):
    """A box with planar UVs (`tile` m per repeat), as build()'s bx() but usable outside it."""
    m = box(sx, sy, sz, (cx, cy, cz))
    B.add(name, planar_uv(m, tile) if tile else m)


def palm(B, px_, pz_, seed=7, height=8.6, dy=None, planter=True):
    """Tall palm with a ringed trunk and leafleted fronds (Partenope's pair). With `planter` it stands in the
    raised white planter with grass and three small pots on top; without, the trunk rises straight from a
    paving at `dy` (a palm in a pavement pit, Corso Cavour). `dy` is the paving level the props were built
    for: Partenope's DY by default."""
    DY = globals()["DY"] if dy is None else dy  # noqa: N806
    cream = M(B, "cream_trim", "#f3efe6", 0.8)
    grass_tex = TM(B, "grass_tex", grass_texture(), 1.0)
    palm_trunk = M(B, "palm_trunk", "#5d4c3a", 0.95)
    palm_leaf = M(B, "palm_frond", "#4e7440", 0.85)
    palm_leaf2 = M(B, "palm_frond_light", "#648c4e", 0.85)
    if planter:
        _bx(B, cream, px_, 0.28 + DY, pz_, 3.6, 0.56, 2.5)
        _bx(B, cream, px_, PALM_RIM_TOP - 0.045, pz_, PALM_PLANTER_SIZE[0], 0.09, PALM_PLANTER_SIZE[1])
        # grass over the entire inner top, raised clear of the rim plane (see PALM_GRASS_TOP)
        _bx(B, grass_tex, px_, PALM_GRASS_TOP - 0.03, pz_, PALM_GRASS_SIZE[0], 0.06, PALM_GRASS_SIZE[1], tile=1.4)
    # vertical trunk through the exact centre of the planter (no lean off-centre)
    trunk_pts = [(px_, 0.55 + DY + t * height, pz_) for t in np.linspace(0, 1, 15)]
    B.add(palm_trunk, tube(trunk_pts, 0.3, 12, radius_end=0.19))
    for k in range(30):                                                            # trunk rings
        t = k / 30
        y = 0.75 + DY + t * (height - 0.3)
        r = 0.315 - 0.115 * t
        ring = trimesh.creation.torus(r, 0.02, major_sections=16, minor_sections=5)
        ring.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        ring.apply_translation((px_, y, pz_))
        B.add(M(B, "palm_ring", "#4c3d30", 0.95), ring)
    top = np.array([px_, 0.65 + DY + height, pz_])   # canopy centred over the planter
    rng = np.random.default_rng(seed)
    for k in range(23):                                                            # fronds with leaflets
        a = k * 2 * math.pi / 23 + rng.uniform(-0.12, 0.12)
        length = rng.uniform(3.3, 4.3)
        lift = rng.uniform(0.55, 1.25)
        pts = []
        for s in np.linspace(0, 1, 9):
            pts.append(tuple(top + np.array([math.cos(a) * length * s,
                                             lift * math.sin(s * math.pi * 0.72) - 1.5 * s * s,
                                             math.sin(a) * length * s])))
        B.add(palm_leaf, tube(pts, 0.032, 6, radius_end=0.008))
        side = np.array([-math.sin(a), 0, math.cos(a)])
        for s in np.linspace(0.14, 0.98, 21):
            base = top + np.array([math.cos(a) * length * s,
                                   lift * math.sin(s * math.pi * 0.72) - 1.5 * s * s,
                                   math.sin(a) * length * s])
            ll = 1.05 * math.sin(math.pi * min(1.0, s * 1.12)) + 0.14
            for sgn in (-1, 1):
                tip = base + side * sgn * ll + np.array([math.cos(a) * 0.3, -0.34 * ll, math.sin(a) * 0.3])
                mid = (base + tip) / 2 + np.array([0, 0.05, 0])
                wdt = np.array([math.cos(a), 0, math.sin(a)]) * 0.075
                B.quad(palm_leaf if (k + int(s * 20)) % 2 else palm_leaf2,
                     tuple(base - wdt), tuple(base + wdt), tuple(tip + wdt * 0.3), tuple(tip - wdt * 0.3))
    for dx, dz in ((-1.35, 0.75), (1.35, 0.75), (0.0, -0.8)) if planter else ():   # pots symmetric about the trunk                       # small pots on the grass
        pot = lathe([(0.0, 0), (0.17, 0), (0.23, 0.34), (0.0, 0.34)], seg=16)
        pot.apply_translation((px_ + dx, PALM_GRASS_TOP, pz_ + dz))
        B.add(M(B, "pot_light", "#cfc8ba", 0.85), pot)
        leaf_cards(B, px_ + dx, PALM_GRASS_TOP + 0.56, pz_ + dz, 0.3, 0.26, 0.3, 60, 0.24, 40 + seed + int(dx * 10))


def ficus(B, x, z, seed, scale=1.0, dy=None):
    """Big gnarled whitewashed ficus in a square stone pit with a leaf-card canopy (Partenope's row)."""
    DY = globals()["DY"] if dy is None else dy  # noqa: N806
    soil = M(B, "soil_p", "#4c4238", 1.0)
    trunk_w = M(B, "whitewashed_trunk", "#c9bda6", 0.95)
    trunk_grey = M(B, "ficus_bark", "#b9ac98", 0.95)
    _bx(B, M(B, "pit_stone", "#b3aa99", 0.95), x, 0.13 + DY, z, 2.15, 0.26, 2.15)
    _bx(B, soil, x, 0.27 + DY, z, 1.85, 0.05, 1.85)
    rng = np.random.default_rng(seed)
    lean = rng.uniform(-0.35, 0.35)
    main = [(x, 0.2 + DY, z), (x + lean * 0.4, 1.3 * scale + DY, z + 0.12), (x + lean, 2.5 * scale + DY, z - 0.08),
            (x + lean * 1.25, 3.5 * scale + DY, z + 0.05)]
    B.add(trunk_w, tube(main, 0.42 * scale, 11, radius_end=0.2 * scale))
    B.add(trunk_grey, tube([(x - 0.3, 0.2 + DY, z + 0.25), (x - 0.42, 1.1 * scale + DY, z + 0.3),
                            (x - 0.3, 2.1 * scale + DY, z + 0.18)], 0.2 * scale, 9, radius_end=0.1))
    for k in range(6):                                                         # branches into the canopy
        a = k * 1.13 + seed
        start = np.array(main[2]) + np.array([0, 0.35 * k / 6, 0])
        end = start + np.array([math.cos(a) * 1.7 * scale, rng.uniform(1.2, 2.0) * scale,
                                math.sin(a) * 1.7 * scale])
        mid = (start + end) / 2 + np.array([rng.uniform(-0.2, 0.2), 0.25, rng.uniform(-0.2, 0.2)])
        B.add(trunk_w, tube([tuple(start), tuple(mid), tuple(end)], 0.13 * scale, 8, radius_end=0.05))
    for k in range(5):                                                         # roots over the pit edge
        a = k * 1.35 + seed * 0.7
        B.add(trunk_grey, tube([(x, 0.42 + DY, z), (x + math.cos(a) * 0.75, 0.3 + DY, z + math.sin(a) * 0.75),
                                (x + math.cos(a) * 1.12, 0.24 + DY, z + math.sin(a) * 1.12)],
                               0.09, 7, radius_end=0.035))
    leaf_cards(B, x + lean, 5.35 * scale + DY, z, 2.45 * scale, 1.35 * scale, 2.45 * scale,
               620, 0.62, seed * 3 + 1)
    leaf_cards(B, x + lean - 1.5 * scale, 4.7 * scale + DY, z + 0.7, 1.35 * scale, 0.95 * scale, 1.35 * scale,
               300, 0.55, seed * 5 + 2)
    leaf_cards(B, x + lean + 1.65 * scale, 4.95 * scale + DY, z - 0.55, 1.2 * scale, 0.85 * scale, 1.2 * scale,
               260, 0.52, seed * 7 + 3)


def small_olive(B, x, z, seed, dy=None):
    """Small slender olive-like tree in a low square concrete bed (owner photo):
    bed flush with the slab, soil and a small shrub at the base, three thin curved
    stems, sparse silvery-green canopy. Centred in its bed."""
    DY = globals()["DY"] if dy is None else dy  # noqa: N806
    soil = M(B, "soil_p", "#4c4238", 1.0)
    _bx(B, M(B, "bed_concrete", "#a49a8a", 0.95), x, 0.14 + DY, z, 1.7, 0.16, 1.7)
    _bx(B, soil, x, 0.21 + DY, z, 1.42, 0.05, 1.42)
    leaf_cards(B, x, 0.38 + DY, z, 0.34, 0.16, 0.34, 70, 0.2, seed + 5)   # shrub at the base
    rng = np.random.default_rng(seed)
    for k, (dx, dz) in enumerate(((-0.14, 0.05), (0.13, -0.08), (0.02, 0.15))):
        lean = rng.uniform(0.25, 0.5) * (1 if k % 2 else -1)
        pts = [(x + dx, 0.2 + DY, z + dz), (x + dx + lean * 0.35, 1.15 + DY, z + dz + 0.08),
               (x + dx + lean * 0.7, 2.05 + DY, z + dz - 0.05), (x + lean, 2.75 + DY, z + dz)]
        B.add(M(B, "olive_stem", "#6b6257", 0.9), tube(pts, 0.045, 7, radius_end=0.018))
        for b in range(3):   # thin branches into the canopy
            a = rng.uniform(0, 6.28)
            start = np.array(pts[2]) + np.array([0, 0.25 * b, 0])
            end = start + np.array([math.cos(a) * rng.uniform(0.55, 0.95),
                                    rng.uniform(0.45, 0.8), math.sin(a) * rng.uniform(0.55, 0.95)])
            B.add(M(B, "olive_stem", "#6b6257", 0.9), tube([tuple(start), tuple((start + end) / 2), tuple(end)],
                                   0.016, 5, radius_end=0.006))
    leaf_cards(B, x - 0.35, 3.2 + DY, z, 0.8, 0.62, 0.8, 75, 0.3, seed, mat_name="leaves_olive_p")
    leaf_cards(B, x + 0.42, 3.45 + DY, z + 0.15, 0.72, 0.55, 0.72, 65, 0.3, seed + 3, mat_name="leaves_olive_p")


def build() -> Builder:
    B = Builder()
    plaster = TM(B, "plaster_peach", plaster_texture(), 0.95)
    # Colours sampled from the owner's video after proper HLG/BT.2020 -> sRGB tonemapping
    # (the raw extraction is washed out): facade pixels #d5a180-#dba781 in overcast light,
    # white veranda post #dae6e4 as exposure reference -> albedo #e7b28c (salmon-peach, not
    # the previous pale yellow #f3d6a8). Shutters sampled #d6e3c6 (lit) / #babe9e (shade).
    peach = M(B, "peach_plain", "#e7b28c")
    cream = M(B, "cream_trim", "#f3efe6", 0.8)
    green = M(B, "shutter_green", "#c2d6ab", 0.7)
    green_d = M(B, "shutter_green_dark", "#a9bf92", 0.7)
    white = M(B, "white_iron", "#f4f2ec", 0.45, 0.25)
    iron = M(B, "iron_dark_p", "#3a3f42", 0.5, 0.5)
    glass_win = M(B, "window_glass", "#5d7076", 0.08, 0.35)
    dark = M(B, "interior_dark", "#2a2724", 0.95)
    warm_wall = M(B, "interior_wall", "#e6d9c2", 0.95)
    wood_dark = M(B, "wood_dark_p", "#5d4230", 0.7)
    wood_tex = TM(B, "wood_table_tex", wood_texture(), 0.6)
    canvas = TM(B, "canvas_cream_tex", canvas_texture(), 0.95)
    grey_pot = M(B, "pot_grey", "#565b5e", 0.65)
    stone_tex = TM(B, "piazza_cubetti", cubetti_texture(), 0.95)  # owner 2026-12-13: extend the pale dotted cubetti of this area over the pale slab patch in front of the road/dehors
    # kerb strip: same cubetti, no cobble strip
    cobble_tex = stone_tex
    sanpietrini_tex = TM(B, "sanpietrini", sanpietrini_texture(), 0.95)
    # centro-storico composite for Via Garibaldi inland (owner 2026-12-13)
    porfido_tex = TM(B, "porfido_marciapiede_p", centro_storico_photo("marciapiede.jpg", (384, 349)), 0.95)
    cordolo_tex = TM(B, "cordolo_granito_p", centro_storico_photo("cordolo.jpg", (384, 48)), 0.95)
    fan_tex = TM(B, "sanpietrini_fan_p", fan_sanpietrini_texture(), 0.95)
    cubetti_tex = stone_tex
    gravel_tex = TM(B, "piazza_gravel", gravel_texture(), 1.0)
    basalt_tex = TM(B, "piazza_basalt", basalt_texture(), 0.95)
    grass_tex = TM(B, "grass_tex", grass_texture(), 1.0)
    roof_tex = TM(B, "roof_tiles", roof_texture(), 0.9)
    trunk_w = M(B, "whitewashed_trunk", "#c9bda6", 0.95)
    trunk_grey = M(B, "ficus_bark", "#b9ac98", 0.95)
    palm_trunk = M(B, "palm_trunk", "#5d4c3a", 0.95)
    palm_leaf = M(B, "palm_frond", "#4e7440", 0.85)
    palm_leaf2 = M(B, "palm_frond_light", "#648c4e", 0.85)
    soil = M(B, "soil_p", "#4c4238", 1.0)
    lime = M(B, "lime_trough", "#b7d94e", 0.7)
    bulb = B.material("warm_bulb_p", PBRMaterial(name="warm_bulb_p", baseColorFactor=[255, 238, 190, 255],
                                                 emissiveFactor=[1.0, 0.82, 0.45], metallicFactor=0.0,
                                                 roughnessFactor=0.5))
    glass = B.material("veranda_glass_p", PBRMaterial(name="veranda_glass_p",
                                                      baseColorFactor=[180, 202, 208, 40], metallicFactor=0.15,
                                                      roughnessFactor=0.06, alphaMode="BLEND", doubleSided=True))
    curtain_mat = M(B, "curtain_p", "#f2ede1", 0.95)
    TM(B, "menu_partenope", menu_texture(), 0.55)
    TM(B, "menu_list_partenope", menu_list_texture(), 0.55)

    def bx(name, cx, cy, cz, sx, sy, sz, tile=None):
        m = box(sx, sy, sz, (cx, cy, cz))
        B.add(name, planar_uv(m, tile) if tile else m)

    def quad(name, p0, p1, p2, p3, uv=((0, 0), (1, 0), (1, 1), (0, 1))):
        B.quad(name, p0, p1, p2, p3, uv=uv)

    # =============================================================== palazzo
    # Ground-floor restaurant + ONLY 2 floors above it, 3 bays wide (owner correction
    # 2026-12-12: 3 x 2 windows/balconies, not 5 x 3). The body fills the ORIGINAL building's
    # footprint exactly (OSM way 1571752587 in this frame, owner aerial correction 2026-12-12):
    # 18.64 m harbour front, 11.65 m deep at the south (Via Porcile) end, 13.25 m at the north
    # end, rear wall against the building behind -- no invented alley. Was 17.0 x 10.0 m.
    EAVE = 10.6
    FOOTPRINT = [(-9.28, 0.0), (9.36, 0.0), (8.47, -13.25),
                 (-10.64, -11.65), (-10.43, -9.91), (-10.20, -7.92)]
    body = trimesh.creation.extrude_polygon(Polygon(FOOTPRINT), EAVE + 0.6)
    body.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    body.apply_translation((0, EAVE, 0))                   # carried below ground
    B.add(peach, body)
    # plaster skin on every exposed wall (front, both sides, rear), offset just off the body
    centroid = np.array(Polygon(FOOTPRINT).centroid.coords[0])
    for i in range(len(FOOTPRINT)):
        a = np.array(FOOTPRINT[i], float)
        b = np.array(FOOTPRINT[(i + 1) % len(FOOTPRINT)], float)
        edge = b - a
        n = np.array([edge[1], -edge[0]])
        n /= np.linalg.norm(n)
        if np.dot((a + b) / 2 + n * 0.05 - centroid, n) < 0:
            n = -n
        a2, b2 = a + n * 0.015, b + n * 0.015
        ln = np.linalg.norm(edge)
        quad(plaster, (a2[0], -0.6, a2[1]), (b2[0], -0.6, b2[1]),
             (b2[0], EAVE, b2[1]), (a2[0], EAVE, a2[1]),
             uv=((0, 0), (ln / 4, 0), (ln / 4, 2.65), (0, 2.65)))
    bx(M(B, "stone_base", "#8d8578", 0.95), 0.04, 0.15, 0.04, 18.7, 1.5, 0.1)    # grey stone plinth, below ground
    for fy in (3.55, 6.95, 10.05):                         # layered string courses
        bx(cream, 0.04, fy, 0.09, 18.76, 0.16, 0.2)
        bx(cream, 0.04, fy - 0.14, 0.05, 18.7, 0.12, 0.12)
    for sx in (-9.1, 9.18):                                # corner pilasters
        bx(cream, sx, EAVE / 2, 0.05, 0.36, EAVE, 0.12)
    # dentilled cornice + parapet + tiled hipped roof over the FULL footprint depth
    bx(cream, 0.04, EAVE - 0.28, 0.12, 18.94, 0.18, 0.34)
    for k in range(62):
        bx(cream, -9.11 + k * 0.3, EAVE - 0.48, 0.1, 0.15, 0.22, 0.26)
    bx(cream, 0.04, EAVE + 0.02, -0.1, 19.09, 0.22, 0.7)
    ridge_y, ridge_z = EAVE + 1.95, -6.4
    rs, rn = (-9.95, ridge_y, ridge_z), (8.9, ridge_y, ridge_z)   # ridge ends (south, north)
    fs, fn = (-9.28, EAVE + 0.15, 0.25), (9.36, EAVE + 0.15, 0.25)  # front eave corners
    bs, bn = (-10.64, EAVE + 0.15, -11.65), (8.47, EAVE + 0.15, -13.25)  # rear eave corners

    def roof_face(pts):
        """One tiled roof plane (thickened quad/triangle) with planar tile UVs."""
        me = trimesh.Trimesh(np.array(pts, float),
                             np.array([(0, 1, 2), (0, 2, 3)] if len(pts) == 4 else [(0, 1, 2)]),
                             process=False)
        if me.face_normals[0][1] < 0:
            me.invert()
        B.add(roof_tex, planar_uv(me, 2.4))
        under = me.copy()
        under.apply_translation((0, -0.14, 0))
        under.invert()
        B.add(roof_tex, planar_uv(under, 2.4))

    roof_face([fs, fn, rn, rs])                            # harbour slope
    roof_face([bn, bs, rs, rn])                            # rear slope, to the rear wall
    roof_face([bs, fs, rs])                                # south hip (Via Porcile side)
    roof_face([fn, bn, rn])                                # north hip
    B.add(cream, tube([rs, rn], 0.09, 6))                  # ridge roll

    bays = (-5.66, 0.04, 5.74)
    # (sill y, window height, balcony?) per floor; shutters closed except the centre bay of the
    # first floor, open in the video
    floors = [(3.95, 2.45, True), (7.35, 2.3, True)]
    open_bays = {(0, 1)}

    def shutter_panel(cx, cy, w, h, z=0.14):
        """One louvered shutter leaf: stiles, rails, and real angled slats in two fields."""
        bx(green, cx - w / 2 + 0.035, cy, z, 0.07, h, 0.045)
        bx(green, cx + w / 2 - 0.035, cy, z, 0.07, h, 0.045)
        for ry in (cy - h / 2 + 0.06, cy, cy + h / 2 - 0.06):
            bx(green, cx, ry, z, w, 0.12, 0.045)
        for field in (-1, 1):
            y0 = cy + field * 0.08
            y1 = cy + field * (h / 2 - 0.14)
            n = max(6, int(abs(y1 - y0) / 0.075))
            for k in range(n):
                y = y0 + (y1 - y0) * (k + 0.5) / n
                slat = box(w - 0.1, 0.016, 0.055, (cx, y, z))
                slat.apply_transform(trimesh.transformations.rotation_matrix(0.85, [1, 0, 0], [cx, y, z]))
                B.add(green_d if k % 2 else green, slat)

    def balcony(x, sill, ornate):
        w, depth = 2.4, 0.95
        bx(cream, x, sill - 0.07, depth / 2, w + 0.16, 0.13, depth + 0.1)          # slab
        bx(cream, x, sill - 0.16, depth / 2, w + 0.02, 0.07, depth - 0.04)         # moulding under
        for cx in (-0.88, 0.0, 0.88):                                              # tapered corbel brackets
            for k in range(4):
                t = k / 3
                bx(cream, x + cx, sill - 0.28 - t * 0.42, 0.1 + (1 - t) * 0.3,
                   0.2 - t * 0.05, 0.16, 0.62 - t * 0.42)
            bx(cream, x + cx, sill - 0.78, 0.08, 0.14, 0.14, 0.16)
        rail = iron if ornate else white
        top_y, bot_y, zf = sill + 0.92, sill + 0.06, depth - 0.03
        B.add(rail, tube([(x - w / 2, top_y, zf), (x + w / 2, top_y, zf)], 0.028, 8))
        B.add(rail, tube([(x - w / 2, bot_y, zf), (x + w / 2, bot_y, zf)], 0.018, 6))
        for k in range(21):
            bx_ = x - w / 2 + 0.06 + k * (w - 0.12) / 20
            B.add(rail, tube([(bx_, bot_y, zf), (bx_, top_y, zf)], 0.011, 5))
        for k in range(4):                                                         # scroll circles
            ring = trimesh.creation.torus(0.11, 0.013, major_sections=18, minor_sections=5)
            ring.apply_translation((x - 0.81 + k * 0.54, sill + 0.5, zf))
            B.add(rail, ring)
        for sx in (-1, 1):                                                         # side returns
            B.add(rail, tube([(x + sx * w / 2, top_y, 0.04), (x + sx * w / 2, top_y, zf)], 0.024, 6))
            for k in range(6):
                zz = 0.1 + k * (zf - 0.12) / 5
                B.add(rail, tube([(x + sx * w / 2, bot_y, zz), (x + sx * w / 2, top_y, zz)], 0.01, 5))

    for fi, (sill, wh, has_balcony) in enumerate(floors):
        for bi, x in enumerate(bays):
            cy = sill + wh / 2
            bx(cream, x, cy, 0.05, 1.62, wh + 0.34, 0.1)                          # surround
            bx(cream, x, sill - 0.05, 0.12, 1.78, 0.11, 0.26)                     # sill
            bx(cream, x, sill + wh + 0.22, 0.1, 1.78, 0.16, 0.2)                  # lintel cap
            bx(dark, x, cy, 0.08, 1.24, wh, 0.08)                                  # reveal
            if (fi, bi) in open_bays:
                # white-framed window, glass, mullions; shutters open flat against the wall
                bx(glass_win, x, cy, 0.13, 1.08, wh - 0.14, 0.03)
                for fx in (-0.56, 0.0, 0.56):
                    bx(white, x + fx, cy, 0.15, 0.055, wh - 0.06, 0.05)
                for fy in (sill + 0.05, cy, sill + wh - 0.05):
                    bx(white, x, fy, 0.15, 1.16, 0.055, 0.05)
                shutter_panel(x - 1.02, cy, 0.58, wh)
                shutter_panel(x + 1.02, cy, 0.58, wh)
            else:
                shutter_panel(x - 0.31, cy, 0.6, wh)                               # closed pair
                shutter_panel(x + 0.31, cy, 0.6, wh)
            if has_balcony:
                balcony(x, sill, ornate=(fi == 0))

    # ground floor behind veranda/terrace: warm interior wall, doors, pictures
    bx(warm_wall, -4.2, 1.75, 0.1, 9.8, 3.5, 0.12)
    for x in (-6.4, -3.2, 0.0):
        bx(wood_dark, x, 1.35, 0.2, 1.25, 2.7, 0.08)
        bx(glass_win, x, 1.85, 0.25, 0.95, 1.5, 0.03)
    for x in (-4.8, -1.6, 1.2):
        bx(wood_dark, x, 2.15, 0.2, 0.72, 0.92, 0.05)
        bx(cream, x, 2.15, 0.23, 0.6, 0.8, 0.02)
    for x in (3.2, 6.4):                                                           # terrace-side doors
        bx(dark, x, 1.4, 0.08, 1.35, 2.8, 0.1)
        bx(cream, x, 2.95, 0.08, 1.65, 0.28, 0.14)

    # =============================================================== veranda (south half)
    vx0, vx1, vz, vh = -9.1, 0.7, 3.75, 3.35
    bx(M(B, "veranda_floor", "#9a8f7c", 0.9), (vx0 + vx1) / 2, 0.05, vz / 2, vx1 - vx0, 0.1, vz)
    bx(white, (vx0 + vx1) / 2, vh + 0.12, vz / 2, vx1 - vx0 + 0.35, 0.16, vz + 0.4)   # roof slab
    bx(white, (vx0 + vx1) / 2, vh - 0.14, vz + 0.06, vx1 - vx0 + 0.35, 0.42, 0.14)    # fascia
    bx(white, vx0 - 0.06, vh - 0.14, vz / 2, 0.14, 0.42, vz + 0.3)
    for bx_ in np.linspace(vx0 + 0.5, vx1 - 0.5, 5):                               # ceiling beams
        bx(white, float(bx_), vh - 0.04, vz / 2, 0.12, 0.14, vz)
    posts = np.linspace(vx0, vx1, 6)
    for px in posts:
        bx(white, float(px), vh / 2, vz, 0.16, vh, 0.16)
    bx(white, (vx0 + vx1) / 2, 0.09, vz, vx1 - vx0, 0.18, 0.14)                    # sill rail
    for i in range(len(posts) - 1):                                                # individual glass panes
        cx = (posts[i] + posts[i + 1]) / 2
        w = posts[i + 1] - posts[i] - 0.18
        quad(glass, (cx - w / 2, 0.2, vz), (cx + w / 2, 0.2, vz), (cx + w / 2, vh - 0.36, vz),
             (cx - w / 2, vh - 0.36, vz))
    for sx, px in ((-1, vx0), (1, vx1)):                                           # glass sides
        quad(glass, (px, 0.2, 0.1), (px, 0.2, vz), (px, vh - 0.36, vz), (px, vh - 0.36, 0.1))
        bx(white, px, vh / 2, 0.08, 0.16, vh, 0.16)
    # gathered curtains with real folds at both ends and one post
    def curtain(cx, cz, width=0.85, yaw=0.0):
        seg = 28
        verts, faces = [], []
        for j, y in enumerate((0.12, vh - 0.38)):
            for k in range(seg + 1):
                t = k / seg
                fold = 0.09 * math.sin(t * math.pi * 9) * (1 - 0.35 * j)
                lx = (t - 0.5) * width
                verts.append((cx + lx * math.cos(yaw) - fold * math.sin(yaw), y,
                              cz - lx * math.sin(yaw) - fold * math.cos(yaw)))
        for k in range(seg):
            faces.append((k, k + 1, seg + 1 + k + 1))
            faces.append((k, seg + 1 + k + 1, seg + 1 + k))
        m = trimesh.Trimesh(np.array(verts), np.array(faces), process=False)
        B.add(curtain_mat, m)
        B.add(iron, tube([(cx - width / 2 * math.cos(yaw), vh - 0.32, cz + width / 2 * math.sin(yaw)),
                          (cx + width / 2 * math.cos(yaw), vh - 0.32, cz - width / 2 * math.sin(yaw))], 0.014, 5))

    curtain(vx0 + 0.55, vz - 0.22)
    curtain(vx1 - 0.55, vz - 0.22)
    curtain(-3.85, vz - 0.22, 0.7)
    # fairy-light strands hanging inside the glass
    for sx in np.linspace(vx0 + 0.35, vx1 - 0.35, 13):
        B.add(iron, tube([(float(sx), vh - 0.4, vz - 0.14), (float(sx), 0.55, vz - 0.14)], 0.004, 4))
        for k in range(9):
            s = trimesh.creation.icosphere(subdivisions=1, radius=0.021)
            s.apply_translation((float(sx), vh - 0.62 - k * 0.27, vz - 0.14))
            B.add(bulb, s)
    # interior tables and chairs (silhouettes through the glass)
    for tx in (-6.6, -4.4, -2.2, -0.2):
        bx(wood_dark, tx, 0.74, 2.1, 1.15, 0.05, 0.8)
        bx(iron, tx, 0.37, 2.1, 0.07, 0.72, 0.07)
        place(B, library.chair_resin_black(), tx - 0.35, 1.45, math.pi)
        place(B, library.chair_resin_black(), tx + 0.35, 2.75, 0.0)
    for lx in (-5.5, -1.2):                                                        # pendant lamps inside
        B.add(iron, tube([(lx, vh - 0.1, 2.0), (lx, 2.45, 2.0)], 0.008, 4))
        shade = lathe([(0.02, 2.45), (0.2, 2.28), (0.22, 2.24)], seg=16, cap_top=False, cap_bottom=False)
        shade.apply_translation((lx, 0, 2.0))
        B.add(iron, shade)
        s = trimesh.creation.icosphere(subdivisions=1, radius=0.045)
        s.apply_translation((lx, 2.22, 2.0))
        B.add(bulb, s)

    # =============================================================== terrace (north half)
    def grey_pot_tree(x, z, h=1.9, seed=1, pot_h=0.62, y=0.0):
        pot = lathe([(0.0, 0), (0.24, 0), (0.3, pot_h * 0.85), (0.33, pot_h), (0.3, pot_h), (0.0, pot_h - 0.03)], seg=20)
        pot.apply_translation((x, y, z))
        B.add(grey_pot, pot)
        B.add(trunk_grey, tube([(x, y + pot_h - 0.05, z), (x + 0.06, y + pot_h + h * 0.45, z + 0.03),
                                (x - 0.04, y + pot_h + h * 0.72, z - 0.02)], 0.035, 7, radius_end=0.02))
        leaf_cards(B, x, y + pot_h + h * 0.82, z, 0.52, 0.5, 0.52, 130, 0.34, seed)

    def umbrella(cx, cz):
        """Square cream cantilever umbrella: side pole, arm, sagging seamed canvas, dark ribs, valance."""
        px, pz = cx + 1.85, cz + 0.4
        bx(grey_pot, px, 0.22, pz, 0.72, 0.44, 0.72)
        B.add(iron, tube([(px, 0.4, pz), (px, 3.05, pz)], 0.045, 10))
        B.add(iron, tube([(px, 3.05, pz), (cx + 0.5, 3.32, cz + 0.15), (cx, 3.38, cz)], 0.035, 8))
        B.add(iron, tube([(px, 2.2, pz), (cx + 1.15, 3.18, cz + 0.25)], 0.02, 6))
        S, ye, ya = 1.85, 2.62, 3.34
        seg = 10
        verts, faces, uvs = [], [], []
        for j in range(seg + 1):
            for i in range(seg + 1):
                u, v = i / seg * 2 - 1, j / seg * 2 - 1
                r = max(abs(u), abs(v))
                y = ya - (ya - ye) * r ** 1.25 - 0.07 * math.sin(math.pi * min(1.0, r)) * (1 - abs(u * v))
                verts.append((cx + u * S, y, cz + v * S))
                uvs.append((i / seg * 2, j / seg * 2))
        for j in range(seg):
            for i in range(seg):
                a = j * (seg + 1) + i
                faces.append((a, a + seg + 1, a + 1))
                faces.append((a + 1, a + seg + 1, a + seg + 2))
        canopy = trimesh.Trimesh(np.array(verts), np.array(faces), process=False)
        B.add(canvas, set_uv(canopy, uvs))
        for k in range(8):                                                         # dark wooden ribs
            a = k * math.pi / 4
            r = S / max(abs(math.cos(a)), abs(math.sin(a)))
            B.add(wood_dark, tube([(cx, ya - 0.06, cz),
                                   (cx + r * 0.55 * math.cos(a), ya - 0.42, cz + r * 0.55 * math.sin(a)),
                                   (cx + r * 0.99 * math.cos(a), ye - 0.02, cz + r * 0.99 * math.sin(a))],
                                  0.02, 6, radius_end=0.012))
        for (x0, z0, x1, z1) in ((-S, -S, S, -S), (S, -S, S, S), (S, S, -S, S), (-S, S, -S, -S)):
            quad(canvas, (cx + x0, ye - 0.2, cz + z0), (cx + x1, ye - 0.2, cz + z1),
                 (cx + x1, ye + 0.02, cz + z1), (cx + x0, ye + 0.02, cz + z0),
                 uv=((0, 0), (2, 0), (2, 0.25), (0, 0.25)))
        fin = lathe([(0.05, 0), (0.02, 0.14), (0.0, 0.2)], seg=10)
        fin.apply_translation((cx, ya, cz))
        B.add(wood_dark, fin)

    for ux in (2.6, 6.3):
        umbrella(ux, 3.1)
        for dx in (-0.95, 0.95):
            bx(wood_tex, ux + dx, 0.75, 3.1, 1.5, 0.055, 0.92, tile=1.1)          # rectangular wood table
            bx(iron, ux + dx, 0.72, 3.1, 1.3, 0.04, 0.72)
            bx(iron, ux + dx, 0.36, 3.1, 0.09, 0.7, 0.09)
            bx(iron, ux + dx, 0.025, 3.1, 0.72, 0.05, 0.5)
            for cx_, cz_, yaw in ((-0.45, -0.78, math.pi), (0.45, -0.78, math.pi),
                                  (-0.45, 0.78, 0.0), (0.45, 0.78, 0.0)):
                place(B, library.chair_resin_black(), ux + dx + cx_, 3.1 + cz_, yaw)
            for px_ in (-0.42, 0.42):                                              # plates and glasses
                B.add(cream, disc(0.13, 0.018, (ux + dx + px_, 0.79, 3.1 - 0.24), seg=18))
                B.add(cream, disc(0.13, 0.018, (ux + dx + px_, 0.79, 3.1 + 0.24), seg=18))
    for i, (x, z) in enumerate(((-7.6, 4.6), (-5.4, 4.55), (-2.9, 4.55), (-0.4, 4.6),
                                (1.1, 5.1), (4.45, 5.15), (8.1, 4.9), (8.15, 2.2))):
        grey_pot_tree(x, z, h=1.55 + 0.25 * (i % 3), seed=20 + i)

    # =============================================================== lungomare
    # The slab's south edge is the straight line x=-8.8, parallel to Bar Napoleone's side at
    # x=-14.07 (palazzo corner line, owner 2026-12-13), so Via Porcile keeps ONE width (5.27 m,
    # their fronts) from the building line all the way to Corso Cavour (owner correction
    # 2026-12-12: the road must be as wide as the part between the buildings and start from
    # there; the earlier diagonal kerb made it widen towards the harbour). Top y=0.06
    # everywhere, matching the `floor` collide shapes; thickened downwards so no terrain gap
    # shows at the edges.
    def prism(mat, pts, y0, y1, tile):
        m = trimesh.creation.extrude_polygon(Polygon([(x, -z) for x, z in pts]), y1 - y0)
        m.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
        m.apply_translation((0, y0, 0))
        B.add(mat, planar_uv(m, tile))

    # Trapezoidal pavement: the harbour edge is kerb_z(x), parallel to the Corso
    # Cavour median, not a rectangle parallel to the facade (see KERB_* above).
    # Stone slabs run to the cobbled strip, which follows the same slant inside
    # the kerb stones on the edge itself.
    prism(stone_tex, [(-8.8, 0.0), (13.5, 0.0), (13.5, 4.9), (24.2, 4.9),
                      (24.2, kerb_z(24.2) - COBBLE_WIDTH),
                      (-8.8, kerb_z(-8.8) - COBBLE_WIDTH)], -0.24, SLAB_TOP, 1.2)
    prism(cobble_tex, [(-8.8, kerb_z(-8.8) - COBBLE_WIDTH),
                       (24.2, kerb_z(24.2) - COBBLE_WIDTH),
                       (24.2, kerb_z(24.2) - 0.25), (-8.8, kerb_z(-8.8) - 0.25)],
          -0.4, SLAB_TOP + 0.005, 1.2)
    prism(M(B, "kerb_p", "#a79d8c", 0.95),
          [(-8.8, kerb_z(-8.8) - 0.25), (24.2, kerb_z(24.2) - 0.25),
           (24.2, kerb_z(24.2)), (-8.8, kerb_z(-8.8))], -0.34, SLAB_TOP + 0.03, 2.3)

    # The mouth of Via Porcile, between Bar Napoleone (south, x < -14.07) and this slab (owner's
    # local knowledge, 2026-12-12): the last stretch is ONLY sanpietrini setts, with the zebra
    # crossing from the Napoleone side to the Partenope side, and Napoleone's stone-slab pavement
    # extended east to meet the setts and the crossing, no asphalt anywhere in the junction.
    # The setts are a ROAD at Corso Cavour's asphalt level (ROAD_TOP, below the slabs), not a
    # raised pedestrian platform (owner correction 2026-12-12): kerb stones run along both
    # edges up to the slabs, dropped with ramps at the zebra ends, and the setts run
    # 1.2 m past the slanted kerb line into the Corso Cavour junction at the same
    # level. The setts start at the building line (z=0, between the two palazzi) at
    # the full 6.4 m width between the buildings.
    prism(sanpietrini_tex, [(-14.07, 0.0), (-8.8, 0.0),
                            (-8.8, CROSSING_Z),
                            (-14.07, CROSSING_Z)],
          ROAD_TOP - 0.3, ROAD_TOP, 1.8)
    # Bar Napoleone's pavement along its WHOLE frontage (see NAPOLEONE_* above),
    # trapezoidal to the same slanted kerb: cobbled strip + kerb stones following
    # the slant, never across a road mouth. No slab south/left of Via Garibaldi
    # (owner 2026-12-12: remove that sidewalk).
    for px0, px1 in (NAPOLEONE_PAVEMENT_X,):
        pz0 = NAPOLEONE_PAVEMENT_Z0
        rz0, rz1 = RAMP_Z
        # full-depth slab with a notch where the Garibaldi ramp wedge sits, so the
        # ramp surface (road level up to slab level) is not buried under the slab
        prism(stone_tex, [(px0, pz0), (px1, pz0),
                          (px1, CROSSING_Z - COBBLE_WIDTH),
                          (px0, kerb_z(px0) - COBBLE_WIDTH),
                          (px0, rz1), (px0 + 1.3, rz1), (px0 + 1.3, rz0), (px0, rz0)],
              -0.24, SLAB_TOP, 1.2)
        prism(cobble_tex, [(px0, kerb_z(px0) - COBBLE_WIDTH),
                           (px1, CROSSING_Z - COBBLE_WIDTH),
                           (px1, CROSSING_Z - 0.25), (px0, kerb_z(px0) - 0.25)],
              -0.4, SLAB_TOP + 0.005, 1.2)
        prism(M(B, "kerb_p", "#a79d8c", 0.95),
              [(px0, kerb_z(px0) - 0.25), (px1, CROSSING_Z - 0.25),
               (px1, CROSSING_Z), (px0, kerb_z(px0))], -0.34, SLAB_TOP + 0.03, 2.3)
    # Via Garibaldi's mouth in sanpietrini, same construction as Via Porcile's
    gx0, gx1 = GARIBALDI_ROAD_X
    prism(sanpietrini_tex, [(gx0, 0.0), (gx1, 0.0),
                            (gx1, kerb_z(gx1) + SETTS_OVERHANG),
                            (gx0, kerb_z(gx0) + SETTS_OVERHANG)],
          ROAD_TOP - 0.3, ROAD_TOP, 1.8)
    # south/left of Via Garibaldi: SAME tipologia as the piazza sidewalk to
    # its left (owner screenshot 2026-12-12: the uniform slab was fixed but
    # must match the left side), continuous with it -- cubetti walkway, a
    # gravel bed edged with dark basalt bands round the ficus, at the hero
    # offsets from the kerb (gravel strip -5.1..-1.6, basalt -5.25..-0.25 in
    # piazza_carlo_emanuele.py). The ground_cut below cuts the hero paving
    # here; this patterned slab is what shows instead, at slab level.
    prism(cubetti_tex, [(-50.5, 0.0), (gx0, 0.0),
                        (gx0, kerb_z(gx0)), (-50.5, kerb_z(-50.5))],
          -0.24, SLAB_TOP, 1.2)
    prism(basalt_tex, [(-50.5, kerb_z(-50.5) - 5.25), (gx0, kerb_z(gx0) - 5.25),
                       (gx0, kerb_z(gx0) - 0.25), (-50.5, kerb_z(-50.5) - 0.25)],
          -0.2, SLAB_TOP + 0.004, 1.5)
    prism(gravel_tex, [(-50.5, kerb_z(-50.5) - 5.1), (gx0, kerb_z(gx0) - 5.1),
                       (gx0, kerb_z(gx0) - 1.6), (-50.5, kerb_z(-50.5) - 1.6)],
          -0.2, SLAB_TOP + 0.008, 1.2)
    # dark basalt bands closing the gravel bed at both ends (the cubetti
    # crossing bands of the piazza pattern) and round the ficus pit
    dark_band = M(B, "piazza_basalt_dark", "#4f4c4a", 0.95)
    for bx0, bx1 in ((-50.5, -50.15), (gx0 - 0.35, gx0)):
        prism(dark_band, [(bx0, kerb_z(bx0) - 5.25), (bx1, kerb_z(bx1) - 5.25),
                          (bx1, kerb_z(bx1) - 0.25), (bx0, kerb_z(bx0) - 0.25)],
              -0.2, SLAB_TOP + 0.01, 1.5)
    prism(dark_band, [(-47.8, 10.4), (-46.2, 10.4), (-46.2, 12.0), (-47.8, 12.0)],
          -0.2, SLAB_TOP + 0.012, 1.5)          # ficus pit frame, tree at (-47.0, 11.2)
    prism(gravel_tex, [(-47.6, 10.6), (-46.4, 10.6), (-46.4, 11.8), (-47.6, 11.8)],
          -0.2, SLAB_TOP + 0.014, 1.2)
    prism(M(B, "kerb_p", "#a79d8c", 0.95),
          [(-50.5, kerb_z(-50.5) - 0.25), (gx0, kerb_z(gx0) - 0.25),
           (gx0, kerb_z(gx0)), (-50.5, kerb_z(-50.5))], -0.34, SLAB_TOP + 0.03, 2.3)
    def slope_box(mat, x0, x1, z0, z1, y0, y1, depth=0.3, tile=1.8):
        """box whose top slopes from y0 at z0 to y1 at z1 (inland road/kerb segments)"""
        m = box(x1 - x0, 0.4, z1 - z0, ((x0 + x1) / 2, 0.0, (z0 + z1) / 2))
        v = m.vertices.copy()
        top = v[:, 1] > 0
        v[top, 1] = y0 + (y1 - y0) * (v[top, 2] - z0) / (z1 - z0)
        v[~top, 1] = v[~top, 1] * 0 + min(y0, y1) - depth
        m.vertices = v
        B.add(mat, planar_uv(m, tile))
    # profile measured on the published terrain tile along the centreline
    # (world y 0.97 at z=0, 1.19 at -20, 1.30 at -30, 1.47 at -40, 1.60 at
    # -50, 1.78 at -56; local = world - 1.223), kept 5-8 cm proud of it the
    # whole way so no DTM triangle pokes through the setts
    garibaldi_top = _garibaldi_top
    # inland road type: the centro-storico composite (owner 2026-12-13: "falla
    # arrivare fino qua, fino all'angolo del palazzo") -- 1 m porphyry-sett
    # pavement both sides, 15 cm granite kerb, fan-arc cubetti centre, all on
    # the same gentle slope at one level (not raised, as in the hero streets),
    # continuous from where the hero paving stops inland (z=-56) up to the
    # palazzo corner (z=0); the mouth east of the corner keeps its zebra setts
    def slope_strip(mat, xa0, xa1, za, xb0, xb1, zb, ya, yb, tile, depth=0.3):
        """trapezoid strip segment: x edges xa* at za to xb* at zb, top ya->yb"""
        m = trimesh.creation.extrude_polygon(
            Polygon([(xa0, -za), (xa1, -za), (xb1, -zb), (xb0, -zb)]), depth)
        m.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
        v = m.vertices.copy()
        top = v[:, 1] > depth / 2
        v[top, 1] = ya + (yb - ya) * (v[top, 2] - za) / (zb - za)
        v[~top, 1] = min(ya, yb) - depth
        m.vertices = v
        B.add(mat, planar_uv(m, tile))
    # edges follow the walls (see GARIBALDI_*_WALL): 1 m porphyry pavement
    # against each wall, 15 cm granite kerb, fan cubetti centre between
    seg = -GARIBALDI_INLAND_Z / 14                       # 4 m sloped segments inland
    for k in range(14):
        za, zb = GARIBALDI_INLAND_Z + seg * k, GARIBALDI_INLAND_Z + seg * (k + 1)
        na, nb = garibaldi_north_x(za) + 0.05, garibaldi_north_x(zb) + 0.05
        sa, sb = garibaldi_south_x(za) - 0.05, garibaldi_south_x(zb) - 0.05
        e, kb = GARIBALDI_EDGE, GARIBALDI_KERB
        ya, yb = garibaldi_top(za), garibaldi_top(zb)
        slope_strip(fan_tex, sa + e + kb, na - e - kb, za, sb + e + kb, nb - e - kb, zb,
                    ya, yb, tile=1.6)
        slope_strip(porfido_tex, sa, sa + e, za, sb, sb + e, zb, ya, yb, tile=1.0)
        slope_strip(porfido_tex, na - e, na, za, nb - e, nb, zb, ya, yb, tile=1.0)
        slope_strip(cordolo_tex, sa + e, sa + e + kb, za, sb + e, sb + e + kb, zb,
                    ya + 0.002, yb + 0.002, tile=1.8, depth=0.2)
        slope_strip(cordolo_tex, na - e - kb, na - e, za, nb - e - kb, nb - e, zb,
                    ya + 0.002, yb + 0.002, tile=1.8, depth=0.2)
    # South side, building line to the Mercato corner (z 0..-12.24), the
    # ground_cut ring is widened 1.5 m past the south wall, but there the
    # widening is open piazza, not building: the 1.45 m between the cut edge
    # and the composite pavement was cut from the hero paving and covered by
    # nothing, so the water showed through as the pale-blue strip beside the
    # pergola (owner screenshot 2026-12-13, still there after c7ffcec cut
    # only the slab ring). Lay the same porphyry pavement over that strip, at
    # the road profile, up to the cut edge; inland of the Mercato corner the
    # widening runs inside the buildings, and on the north side inside the
    # palazzo and the block behind it, so no other stretch is uncovered.
    for za, zb in ((-12.24, -8.0), (-8.0, -4.0), (-4.0, 0.0)):
        slope_strip(porfido_tex, garibaldi_south_x(za) - 1.5,
                    garibaldi_south_x(za) - 0.05, za,
                    garibaldi_south_x(zb) - 1.5,
                    garibaldi_south_x(zb) - 0.05, zb,
                    garibaldi_top(za), garibaldi_top(zb), tile=1.0)
    prism(M(B, "granite_band", "#8d8578", 0.95),
          [(garibaldi_south_x(GARIBALDI_INLAND_Z), GARIBALDI_INLAND_Z - 0.35),
           (garibaldi_north_x(GARIBALDI_INLAND_Z), GARIBALDI_INLAND_Z - 0.35),
           (garibaldi_north_x(GARIBALDI_INLAND_Z), GARIBALDI_INLAND_Z + 0.05),
           (garibaldi_south_x(GARIBALDI_INLAND_Z), GARIBALDI_INLAND_Z + 0.05)],
          GARIBALDI_INLAND_TOP - 0.3, GARIBALDI_INLAND_TOP + 0.01, 1.9)
    # kerb stones along both edges of the setts, up to the slabs, with a gap at the zebra
    # (RAMP_Z, the zebra width) where the dropped-kerb ramps are
    kerb_mat = M(B, "kerb_p", "#a79d8c", 0.95)
    for kx in (-8.675, -14.195, -39.175, -45.825):   # Porcile edges, Garibaldi edges
        # the Napoleone-side Porcile kerb runs east to the crossing corner
        kend = CROSSING_Z if kx == -14.195 else kerb_z(kx)
        for z0, z1 in ((0.0, RAMP_Z[0]), (RAMP_Z[1], kend)):
            bx(kerb_mat, kx, (KERB_TOP + ROAD_TOP) / 2, (z0 + z1) / 2,
               0.25, KERB_TOP - ROAD_TOP, z1 - z0, tile=2.3)
    # the side kerbs end on the slanted Corso Cavour kerb line: clean junction
    # corners opening flush onto Corso Cavour at asphalt level
    # dropped-kerb ramps at both zebra ends: stone wedges from road level up to the slabs
    def ramp(x0, x1, y0, y1, z0=RAMP_Z[0], z1=RAMP_Z[1]):
        # clean wedge, built face by face (owner in-game audit 2026-12-12: the old
        # deformed box showed a pale triangular cheek and slab/gravel texture clash
        # at the zebra end): slab-textured top continuing the pavement, kerb-coloured
        # cheeks and end faces, bottom tucked 2 cm under road level
        yb = ROAD_TOP - 0.02
        quad(stone_tex, (x0, y0, z1), (x1, y1, z1), (x1, y1, z0), (x0, y0, z0),
             uv=((x0 / 1.2, z1 / 1.2), (x1 / 1.2, z1 / 1.2), (x1 / 1.2, z0 / 1.2), (x0 / 1.2, z0 / 1.2)))
        quad(kerb_mat, (x0, yb, z0), (x1, yb, z0), (x1, y1, z0), (x0, y0, z0))   # south cheek
        quad(kerb_mat, (x1, yb, z1), (x0, yb, z1), (x0, y0, z1), (x1, y1, z1))   # north cheek
        if y0 > yb + 0.01:
            quad(kerb_mat, (x0, yb, z1), (x0, yb, z0), (x0, y0, z0), (x0, y0, z1))
        if y1 > yb + 0.01:
            quad(kerb_mat, (x1, yb, z0), (x1, yb, z1), (x1, y1, z1), (x1, y1, z0))
    ramp(-8.8, -7.5, ROAD_TOP, SLAB_TOP)             # up to the Partenope slab
    ramp(-15.37, -14.07, SLAB_TOP, ROAD_TOP)               # down from the Napoleone side
    ramp(-39.3, -38.0, ROAD_TOP, SLAB_TOP)           # Garibaldi zebra: up to Napoleone pavement
    # no ramp/slab south of Garibaldi: the crossing meets the restored original ground
    # granite band where the setts begin, west end of the mouth, at road level
    prism(M(B, "granite_band", "#8d8578", 0.95), [(-14.07, -0.3), (-8.8, -0.3), (-8.8, 0.05), (-14.07, 0.05)],
          ROAD_TOP - 0.3, ROAD_TOP + 0.01, 1.9)
    # zebra crossing over the setts, Napoleone side to Partenope slab: worn white stripes.
    # Pedestrians cross Via Porcile north-south (local x, from Napoleone at x < -14.07 to this
    # slab at x > -8.8), so each bar's long axis runs east-west with the traffic (local z,
    # 3.9 m long) and the bars repeat across the street's width (owner correction 2026-12-12:
    # the first version had them the other way round). All six bars stay on the setts with
    # 0.45 m to spare at both edges (see ZEBRA_* above). The crossing sits well inland, by the
    # building fronts (centre z=7.0), not at the harbour edge (owner correction 2026-12-12:
    # in the top-down render the stripes must be further left). No tree pit in the setts
    # either: the ficus-row tree that stood at local (-11.4, 7.4) was in the middle of the
    # street mouth and is removed (piazza_carlo_emanuele hero, and filtered in the client
    # until the next world build), as are the big ficus in front of the veranda/awning.
    zebra = M(B, "zebra_white", "#e6e3da", 0.9)
    for xc in ZEBRA_BAR_CENTRES_X:
        bx(zebra, xc, ROAD_TOP + 0.008, ZEBRA_CENTRE_Z, ZEBRA_BAR_WIDTH, 0.016, ZEBRA_BAR_LENGTH)
    for xc in GARIBALDI_ZEBRA_BAR_CENTRES_X:         # Garibaldi zebra, same orientation/margins
        bx(zebra, xc, ROAD_TOP + 0.008, ZEBRA_CENTRE_Z, ZEBRA_BAR_WIDTH, 0.016, ZEBRA_BAR_LENGTH)

    # TWO tall palms in raised white planters along the terrace front, centred in their
    # planters and symmetric as a pair (see PALM_* above; owner corrections 2026-12-12, and
    # the video: both on the terrace front, the first by the menu boards), menu boards
    # leaning in front of the first planter
    palm(B, PALM_CENTRES_X[0], PALM_CENTRE_Z, seed=7)
    palm(B, PALM_CENTRES_X[1], PALM_CENTRE_Z, seed=19)   # same height, same z: a centred pair

    def menu_board(x, z, yaw, tex_name):
        """A-frame menu board: two panels hinged at the top, feet spread on the ground.

        The previous version rotated each panel the wrong way (tops splayed apart, feet
        together - an upside-down A) and textured a whole box, so the print read crooked.
        Here each printed face is a single quad built counter-clockwise seen from outside,
        with UVs (0,0) bottom-left -> (1,1) top-right on BOTH faces, so the text reads
        upright and unmirrored from either side (verified in the close-up render).
        """
        tilt = 0.16                                    # panel lean from vertical, radians
        hinge_y, half_w, panel_h = 1.44 + DY, 0.49, 1.46
        foot = math.sin(tilt) * panel_h                # feet this far from the centre line
        R = trimesh.transformations.rotation_matrix(yaw, [0, 1, 0])
        for sgn in (-1, 1):                            # +1 faces the harbour (+z), -1 the restaurant
            # panel slab: top edge at the hinge, foot spread outwards
            slab = box(half_w * 2, panel_h, 0.035, (0, 0, 0))
            slab.apply_transform(trimesh.transformations.rotation_matrix(-sgn * tilt, [1, 0, 0]))
            slab.apply_translation((0, hinge_y - math.cos(tilt) * panel_h / 2, sgn * foot / 2))
            slab.apply_transform(R)
            slab.apply_translation((x, DY, z))
            B.add(iron, slab)
            # printed face, offset just outside the slab along its normal
            n = np.array([0.0, math.sin(tilt), sgn * math.cos(tilt)])
            top_c = np.array([0.0, hinge_y, 0.0]) + n * 0.022
            bot_c = np.array([0.0, hinge_y - math.cos(tilt) * (panel_h - 0.08),
                              sgn * math.sin(tilt) * (panel_h - 0.08)]) + n * 0.022
            fw = half_w - 0.03
            # left/right as seen by a viewer standing on this face's side
            left = np.array([-sgn * fw, 0.0, 0.0])
            corners = [bot_c + left, bot_c - left, top_c - left, top_c + left]
            corners = [tuple((R[:3, :3] @ c) + np.array([x, DY, z])) for c in corners]
            quad(tex_name, *corners, uv=((0, 0), (1, 0), (1, 1), (0, 1)))
        B.add(iron, tube([(x - half_w * math.cos(yaw), hinge_y + 0.01, z + half_w * math.sin(yaw)),
                          (x + half_w * math.cos(yaw), hinge_y + 0.01, z - half_w * math.sin(yaw))], 0.016, 6))

    menu_board(-1.95, 10.45, 0.05, "menu_list_partenope")
    menu_board(-0.7, 10.45, -0.03, "menu_partenope")

    # wooden pallet planter with lime troughs beside the terrace (video)
    bx(wood_tex, 11.6, 0.55 + DY, 7.2, 0.75, 1.1, 2.6, tile=1.3)
    for k in range(5):
        bx(wood_dark, 11.2, 0.18 + DY + k * 0.22, 7.2, 0.05, 0.13, 2.6)
    for dz in (-0.75, 0.75):
        bx(lime, 11.6, 1.22 + DY, 7.2 + dz, 0.62, 0.2, 1.15)
        leaf_cards(B, 11.6, 1.5 + DY, 7.2 + dz, 0.34, 0.24, 0.55, 80, 0.26, 60 + int(dz * 10))

    # gnarled whitewashed ficus trees in square pits, benches, lamps, bin
    # THREE big whitewashed ficus on the building side of the small trees (z=13.4), the
    # lower row in the top-down render; their positions are settled (owner 2026-12-12).
    # The first stands squarely in front of Via Porcile's mouth on the slab. They sit
    # well out from the veranda/awning (z=13.4 against the facade at z=0).
    for i, tx in enumerate(BIG_TREE_CENTRES_X):
        ficus(B, tx, BIG_TREE_CENTRE_Z, 37 + i * 11, 1.06 - 0.04 * i)
    # Bar Napoleone's four big ficus on the same row line (z=13.4, 6 m pitch continuing
    # across Via Porcile), in the same square beds: seven aligned big trees in all
    for i, tx in enumerate(NAPOLEONE_BIG_TREE_CENTRES_X):
        ficus(B, tx, BIG_TREE_CENTRE_Z, 71 + i * 13, 1.02 - 0.03 * i)

    for i, tx in enumerate(SMALL_TREE_CENTRES_X):
        small_olive(B, tx, SMALL_TREE_CENTRE_Z, 51 + i * 7)

    def iron_bench(x, z):
        """Bench as in the owner's photo: dark/black metal, horizontal thin slats with gaps
        for seat and backrest (no wood), ornate curved wrought-iron side frames with scroll
        armrests. Sitter faces the sea/road (+z); backrest on the -z side."""
        iron_dark = M(B, "bench_iron", "#23262a", 0.6)
        L = 1.9
        for i in range(5):    # seat slats
            bx(iron_dark, x, 0.45 + DY, z - 0.2 + i * 0.11, L, 0.025, 0.075)
        for i in range(5):    # backrest slats, leaning back slightly
            bx(iron_dark, x, 0.62 + DY + i * 0.11, z - 0.27 - i * 0.022, L, 0.075, 0.025)
        for sx in (-L / 2 + 0.07, L / 2 - 0.07):   # ornate side frames
            # front leg curving into the scroll armrest, back leg rising to the backrest
            B.add(iron_dark, tube([(x + sx, 0.02 + DY, z + 0.26), (x + sx, 0.3 + DY, z + 0.24),
                                   (x + sx, 0.52 + DY, z + 0.27), (x + sx, 0.66 + DY, z + 0.18),
                                   (x + sx, 0.68 + DY, z + 0.02), (x + sx, 0.6 + DY, z - 0.08),
                                   (x + sx, 0.52 + DY, z - 0.02)], 0.026, 8))
            B.add(iron_dark, tube([(x + sx, 0.02 + DY, z - 0.3), (x + sx, 0.45 + DY, z - 0.28),
                                   (x + sx, 0.78 + DY, z - 0.33), (x + sx, 1.06 + DY, z - 0.38)], 0.026, 8))
            # foot bar and a decorative scroll circle under the armrest
            B.add(iron_dark, tube([(x + sx, 0.04 + DY, z - 0.32), (x + sx, 0.04 + DY, z + 0.3)], 0.022, 8))
            ring = trimesh.creation.torus(0.11, 0.018, major_sections=20, minor_sections=6)
            ring.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [0, 1, 0]))
            ring.apply_translation((x + sx, 0.3 + DY, z - 0.02))
            B.add(iron_dark, ring)
            B.add(iron_dark, tube([(x + sx, 0.44 + DY, z - 0.26), (x + sx, 0.44 + DY, z + 0.26)], 0.02, 8))
    iron_bench(*LEFT_BENCH_CENTRE)   # left bench between 1st and 2nd big ficus (owner 2026-12-12)
    iron_bench(10.6, 12.7)
    # owner 2026-12-13: the white swan-neck poles on this frontage read as
    # standing in the road by the scooter parking -- removed entirely.
    place(B, library.bin_cast_iron(), 2.0, 12.5, y=DY)   # between the big ficus beds, clear of them
    grey_pot_tree(-7.5, 6.4, h=1.7, seed=71, y=DY)
    grey_pot_tree(11.9, 10.8, h=1.8, seed=73, y=DY)
    return B


def _pt(x, z):
    return [round(x, 2), round(z, 2)]


def _slab_floors(x0, x1, z0, step=2.2):
    """Stepped floor rectangles approximating the trapezoidal slab to kerb_z(x)."""
    floors, x = [], x0
    while x < x1 - 1e-9:
        xn = min(x1, x + step)
        floors.append({"floor": [round(x, 2), z0, round(xn, 2),
                                 round(kerb_z((x + xn) / 2), 2)], "h": SLAB_TOP})
        x = xn
    return floors


def _partenope_floors():
    # south strip split around the Via Porcile dropped-kerb ramp (z 4.9..9.1)
    floors = [{"floor": [-8.8, 0.0, -7.5, RAMP_Z[0]], "h": SLAB_TOP},
              {"floor": [-8.8, RAMP_Z[1], -7.5, round(kerb_z(-8.15), 2)], "h": SLAB_TOP}]
    floors += _slab_floors(-7.5, 13.5, 0.0)
    floors += _slab_floors(13.5, 24.2, 4.9)      # promenade north of the front
    return floors


def _napoleone_floors():
    # west strip split around the Via Garibaldi dropped-kerb ramp (z 4.9..9.1)
    floors = [{"floor": [-39.3, NAPOLEONE_PAVEMENT_Z0, -38.0, RAMP_Z[0]], "h": SLAB_TOP},
              {"floor": [-39.3, RAMP_Z[1], -38.0, round(kerb_z(-38.65), 2)], "h": SLAB_TOP}]
    floors += _slab_floors(-38.0, -14.07, NAPOLEONE_PAVEMENT_Z0)
    # corner fill east to the crossing line (see CROSSING_Z)
    floors.append({"floor": [-16.0, round(kerb_z(-15.03), 2), -14.07,
                             round(CROSSING_Z, 2)], "h": SLAB_TOP})
    return floors


META = {
    "name": "Pizzeria Partenope, Corso Cavour 6/7, with glass veranda, dehors and lungomare stretch",
    "x": 3429.2, "z": -721.0, "yaw": 1.23, "clear_trees": 9.0,
    "replaces": ["osmw1571752587"],
    # stepped boxes covering the whole original footprint (rear edge runs z=-11.65 at the south
    # end to z=-13.25 at the north end), without reaching the building behind it
    "hide": [[-11.0, -12.0, -4.0, 0.6], [-4.0, -12.6, 2.0, 0.6],
             [2.0, -13.1, 6.0, 0.6], [6.0, -13.6, 9.7, 0.6]],
    # exact outlines of the trapezoidal slabs (harbour edge kerb_z(x), parallel to
    # the Corso Cavour median), the sanpietrini mouths of Via Porcile / Via
    # Garibaldi running 1.2 m past that slanted kerb, and the extended Bar
    # Napoleone pavement: no hero ground paving drawn inside any of them
    "ground_cut": [[[-8.8, 0.0], [13.5, 0.0], [13.5, 4.9], [24.2, 4.9],
                    _pt(24.2, kerb_z(24.2)), _pt(-8.8, kerb_z(-8.8))],
                   [[-14.07, 0.0], [-8.8, 0.0],
                    _pt(-8.8, CROSSING_Z),
                    _pt(-14.07, CROSSING_Z)],
                   [[-39.3, 0.4], [-14.07, 0.4], _pt(-14.07, CROSSING_Z),
                    _pt(-39.3, kerb_z(-39.3))],
                   # widened 1.5 m past both edges: hero/terrain triangles
                   # from vertices outside the road poked in as grey
                   # triangular patches along the edges (owner aerial)
                   [[round(garibaldi_south_x(z) - 1.5, 2), z] for z in (0.0, -12.24, -32.67, -52.47, GARIBALDI_INLAND_Z)]
                   + [[round(garibaldi_north_x(z) + 1.5, 2), z] for z in (GARIBALDI_INLAND_Z, -48.42, -34.24, -14.75, 0.0)]
                   + [_pt(-37.8, kerb_z(-37.8) + SETTS_OVERHANG),
                      _pt(-47.2, kerb_z(-47.2) + SETTS_OVERHANG)],
                   # south/left slab of Via Garibaldi (cubetti/gravel/basalt,
                   # z 0..kerb): cut the hero paving under the slab only.
                   # Cutting this strip the whole inland length left a hole
                   # west of the building line where the model lays no paving:
                   # hero and terrain discarded, the water showed through as
                   # the pale-blue patch by the pergola (owner 2026-12-13).
                   # Inland, the widened channel ring above already cuts
                   # under the composite road strip.
                   [[-50.5, 0.0], [-45.7, 0.0],
                    _pt(-45.7, kerb_z(-45.7) + SETTS_OVERHANG),
                    _pt(-50.5, kerb_z(-50.5) + SETTS_OVERHANG)]],
    "collide": _partenope_floors() + [
        # the sanpietrini mouth of Via Porcile (full 6.4 m width between the buildings, from
        # the building line) at Corso Cavour asphalt level, below the slabs, running
        # past the slanted kerb; Bar Napoleone's trapezoidal pavement at slab level
        {"floor": [-14.07, 0.0, -8.8, round(kerb_z(-8.8) + SETTS_OVERHANG, 2)], "h": ROAD_TOP},
    ] + _napoleone_floors() + [
        {"floor": [-45.7, 0.0, -39.3, round(kerb_z(-39.3) + SETTS_OVERHANG, 2)], "h": ROAD_TOP},
        {"floor": [-50.5, 0.0, -45.7, round(kerb_z(-45.7), 2)], "h": SLAB_TOP},  # patterned piazza slab south of Garibaldi
        # inland extension: carve under the slope, widened past both edges
        # so terrain triangles from outside vertices cannot poke in
        {"floor": [garibaldi_south_x(GARIBALDI_INLAND_Z) - 1.5, GARIBALDI_INLAND_Z,
                   garibaldi_north_x(0.0) + 1.5, 0.0], "h": ROAD_TOP},
        # deck flights following the measured profile (see garibaldi_top)
        # and the shifting channel: one rect per 4 m segment spanning the
        # trapezoid's bounding box, wall to wall
        *[{"deck": [round(garibaldi_south_x(zb), 2), zb,
                     round(garibaldi_north_x(za), 2), za],
           "y": [round(_garibaldi_top(zb), 3), round(_garibaldi_top(za), 3)],
           "along": "z"}
          for za, zb in (( -4.0 * k, -4.0 * (k + 1)) for k in range(14))],
        # no floor south/left of Via Garibaldi: that sidewalk slab is removed (owner 2026-12-12)
        # dropped-kerb ramps at the zebra ends, road level up to each slab; a road-level
        # floor under each ramp carves the terrain below it so the walker rides the ramp
        {"floor": [-8.8, 4.9, -7.5, 9.1], "h": -0.26},
        {"floor": [-15.37, 4.9, -14.07, 9.1], "h": -0.26},
        {"deck": [-8.8, 4.9, -7.5, 9.1], "y": [ROAD_TOP, SLAB_TOP], "along": "x"},
        {"deck": [-15.37, 4.9, -14.07, 9.1], "y": [SLAB_TOP, ROAD_TOP], "along": "x"},
        {"floor": [-39.3, 4.9, -38.0, 9.1], "h": -0.26},    # Garibaldi dropped-kerb ramp (Napoleone side)
        {"deck": [-39.3, 4.9, -38.0, 9.1], "y": [ROAD_TOP, SLAB_TOP], "along": "x"},
        # the palazzo itself: exactly the original OSM footprint (osmw1571752587)
        {"poly": [[-9.28, 0.0], [9.36, 0.0], [8.47, -13.25],
                  [-10.64, -11.65], [-10.43, -9.91], [-10.20, -7.92]], "top": 10.8},
        {"box": [-9.2, 0.2, 0.8, 3.85], "top": 3.5},
        {"box": [-3.0, 7.25, 0.75, 9.95], "top": 0.47},   # palm planters, centred pair shifted south (PALM_CENTRES_X)
        {"box": [1.32, 7.25, 5.08, 9.95], "top": 0.47},
        {"box": [11.2, 5.9, 12.0, 8.5], "top": 1.15},
        {"box": [-8.1, 12.3, -5.9, 14.5], "top": 0.1},   # three big ficus beds, building side of the small row
        {"box": [-2.1, 12.3, 0.1, 14.5], "top": 0.1},
        {"box": [3.9, 12.3, 6.1, 14.5], "top": 0.1},
        {"box": [-38.1, 12.3, -35.9, 14.5], "top": 0.1},   # Napoleone's four big ficus beds,
        {"box": [-32.1, 12.3, -29.9, 14.5], "top": 0.1},   # aligned with Partenope's three
        {"box": [-26.1, 12.3, -23.9, 14.5], "top": 0.1},
        {"box": [-20.1, 12.3, -17.9, 14.5], "top": 0.1},
        {"box": [-8.45, 15.05, -6.75, 16.75], "top": 0.1},   # three small olive beds, in front of the big ficus
        {"box": [-2.45, 15.05, -0.75, 16.75], "top": 0.1},
        {"box": [3.55, 15.05, 5.25, 16.75], "top": 0.1},
        {"box": [-4.95, 13.0, -3.05, 13.8], "top": 0.75},   # black iron benches (left one aligned between 1st/2nd ficus trunks)
        {"box": [9.65, 12.3, 11.55, 13.1], "top": 0.75},
    ],
    "sources": [
        {"photo": "survey:video by the repository owner, Pizzeria Partenope, 2026-12-12",
         "note": "salmon-peach palazzo (#e7b28c sampled from the video), 3 bays x 2 floors above the restaurant, "
                 "pale sage-green louvered shutters mostly closed, white iron balconies on corbels, "
                 "white glass veranda with gathered curtains and fairy lights on the south half, square cream "
                 "cantilever umbrellas over rectangular wooden tables and black wicker chairs on the north half, "
                 "tall grey pots with small trees, two menu boards by the first of the two palms in raised white planters, "
                 "gnarled whitewashed ficus trees in square pits, stone-slab promenade"},
        {"photo": "ortho:2022 Regione Sardegna orthophoto (client/public/world/ortho/13_2.jpg)",
         "note": "the Corso Cavour kerb in front of Bar Napoleone and Partenope is parallel to the "
                 "median (spartitraffico), not to the facades (owner check 2026-12-12): trapezoidal "
                 "pavement, kerb z = 17.5 + 0.0752 x in the model frame, about 14.1 m deep at Via "
                 "Garibaldi, 16.4 m at the north end of Bar Napoleone, 17.5 m at Partenope centre; "
                 "Via Porcile and Via Garibaldi mouths end on the same slanted kerb line"},
        {"photo": "osm:Corso Cavour 6/7, Carloforte (39.146061, 8.307709)",
         "note": "centre of the OSM footprint's harbour front (3426.1,-712.2)-(3432.3,-729.8), north of "
                 "Via Vittorio Porcile, which separates it from Bar Napoleone; body fills the original "
                 "building's footprint exactly (OSM way 1571752587, 18.64 m front, 11.65-13.25 m deep, "
                 "235.9 m2), rear wall against the building behind, no gap"},
    ],
    "license": "CC BY-SA 4.0", "author": AUTHOR,
}


def build_glbs() -> list[str]:
    out = MODELS / SLUG
    out.mkdir(parents=True, exist_ok=True)
    tris = build().save(out / "model.glb")
    print(SLUG, tris, "triangles")
    return [SLUG]


def main():
    build_glbs()
    (MODELS / SLUG / "model.json").write_text(json.dumps(META, indent=2, ensure_ascii=False) + "\n")
    print(SLUG, "model.json")


if __name__ == "__main__":
    main()
