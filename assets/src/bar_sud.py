"""Bar opposite Bar Napoleone, south side of Via Garibaldi (owner's video, 2026-12-13).

Frame-by-frame facts from the 28.5 s video (HLG/BT.2020, tonemapped before sampling):
pink palazzo, ground-floor bar + 2 floors above, 4 bays on the harbour front
(white louvred shutters, small white balconies with AC units), 2 bays on
the north (right, Via Garibaldi) side wall. The left/south wall is a party
wall: another building stands attached against it (owner, 2026-12-14), so
that facade is not visible -- no windows, string courses or skin are put
on it, and the body stays flush on the shared line, no gap, no overlap. Exactly three tendoni in front (owner, 2026-12-13): one coffee
pergola attached to the facade, then a clear pedestrian lane people walk
through, then two separate front tendoni in front of the planter row
towards the piazza (dark-brown aluminium
posts/beams, cream louvre roofs with warm LED strips and a colour LED edge,
beige roller screens closing both front tendoni on the piazza side, open
on the lane side; the north front tendone is also closed on both short
ends and the south one on its south short end, facing the oval flower
bed -- owner corrections 2026-12-14), corten planters with shrubs, banana + papaya +
poinsettia in grey planters, grey square tables with grey moulded chairs,
two round pale-wood tables with white chairs, rattan chairs in the north bay,
two pyramid glass patio heaters, wine barrels, wire high stools, stacked-stone
planters with poinsettia, A-board menus (tagliere / tonno locale / pesce,
prices legible in the video), ornate piazza lamp inside the pergola.
Right wall from owner's photos 2026-12-14: blank first-floor start with
corner lantern, two balconies (first much larger), two ground doors,
darker red textured ground floor front and side. Facade sampled #cf9b8d in overcast light -> albedo #e2ac99; screen #c9b995;
frame #4a3a32. No faces or plates are modelled. Same local frame as
pizzeria_partenope / bar_napoleone_palazzo (origin 3429.2,-721, yaw 1.23;
x south->north, z out to the harbour): the palazzo front is at z=-9, south of
Via Garibaldi (x -45.7..-39.3). Replaces the simple pergole_porto model.
Built from code at publish time (binary GLBs cannot be pushed).
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFont
from shapely.geometry import Polygon
from trimesh.visual.material import PBRMaterial

sys.path.insert(0, str(Path(__file__).resolve().parent))
import library  # noqa: E402
import partenope as P  # noqa: E402
from houses import Builder, MODELS, hexrgb, mat  # noqa: E402
from library import box, disc, lathe, tube  # noqa: E402

SLUG = "bar_garibaldi_sud"
BAYS_X = [-62.8, -58.2, -53.6, -49.0]      # 4 bays, harbour front
FLOORS = [5.1, 8.5]                        # window centres, 2 floors above the bar
EAVE = 11.3
FRONT_Z = -9.0
# Exactly three tendoni (x south->north, z facade->piazza): one attached
# coffee pergola in front of the bar, a clear pedestrian lane, then two
# front tendoni in front of the planter row (planter centres z=3.45), with
# the ornate lamp in the gap between them. Each tendone is ONE structure
# with a single continuous louvre roof: no bay divisions or intermediate
# cross beams, so from above three roofs are counted, not eight panels.
# (name, x0, x1, z0, z1, post columns along x)
# Owner red-marked top view 2026-12-13: the three tendoni sit in the
# northern part only, their north ends about 1 m from the Via Garibaldi
# road edge (south edge of the road channel x=-45.7 in this frame).
ROAD_X = -45.7
ATT_X = (-53.7, -46.7)
ATT_Z = (-8.6, -4.4)
LANE_Z = (-4.4, -1.2)
# Owner 2026-12-13: the second (south) front tendone is smaller and
# closer to the other, otherwise it stands over the planter row.
FPERG_X = (-58.8, -46.7)
FPERG_UNITS = [(-58.8, -53.9), (-52.8, -46.7)]  # two front tendoni, ornate lamp in the gap
LAMP_X = (FPERG_UNITS[0][1] + FPERG_UNITS[1][0]) / 2  # ornate lamp post between them
FPERG_Z = (-1.2, 2.8)
PLANTER_Z = 3.45
TENDONI = [
    ("attached", ATT_X[0], ATT_X[1], ATT_Z[0], ATT_Z[1], 3),
    ("front_south", FPERG_UNITS[0][0], FPERG_UNITS[0][1], FPERG_Z[0], FPERG_Z[1], 2),
    ("front_north", FPERG_UNITS[1][0], FPERG_UNITS[1][1], FPERG_Z[0], FPERG_Z[1], 2),
]
# Owner correction 2026-12-14: the north front tendone (foreground in his
# photo, taken from the north looking south) is closed on both SHORT
# ends -- the end facing the photo and the opposite end by the lamp gap.
# Its long sides stay as before: piazza closed, lane open.
CLOSED_SHORT_ENDS = ("front_north",)
# Owner correction 2026-12-14 (photo from the north): the left (north)
# tendone is correct; the other (south) one must be closed on the short
# end in front of the oval flower bed (aiuola_porto), which overlapped
# it -- the bed is moved 1 m south in its own model.json/generator.
CLOSED_SOUTH_END = ("front_south",)
PERG_X = ATT_X
# Right/north wall from owner's photos 2026-12-14 (d = metres from the
# harbour-front corner along FOOT[1]->FOOT[2], wall 21.5 m): no window at
# the start of the first floor, just the corner lantern; two first-floor
# balconies, the first much larger; two ground-floor doors.
RIGHT_BALCONIES = [(12.5, 5.2), (19.0, 2.6)]   # (centre d, width)
RIGHT_DOORS = [11.5, 19.3]
RIGHT_CORNER_LAMP_D = 1.6
TABLES_GREY = [(-52.3, -7.4), (-50.1, -7.4), (-47.9, -7.4), (-52.3, -5.4)]
TABLES_ROUND = [(-51.2, -6.4), (-48.9, -6.4)]
# Original generated building footprint (published collide polygon, world
# (3397.6,-660.2)->(3401.5,-679.5) east front etc.) converted to this frame.
# Owner 2026-12-13: the building must keep exactly this shape, the old one
# removed; the rectangular model's north-east corner stood in Via Garibaldi.
FOOT = [(-67.87, -9.46), (-48.37, -12.24), (-55.09, -32.67), (-64.46, -29.77),
        (-65.31, -31.59), (-70.33, -31.08), (-66.77, -19.82), (-69.03, -19.34)]
# The model is authored on a straight front (x -66..-47 at z=FRONT_Z); map it
# onto the original front edge FOOT[0]->FOOT[1] so facade and pergola follow
# the real building line and the corner stays out of the road.
PARTY_EDGE = (FOOT[7], FOOT[0])  # left/south wall, attached neighbour: hidden
MAP_S = FOOT[0]
_fx, _fz = FOOT[1][0] - FOOT[0][0], FOOT[1][1] - FOOT[0][1]
_fl = math.hypot(_fx, _fz)
MAP_U = (_fx / _fl, _fz / _fl)
MAP_N = (-MAP_U[1], MAP_U[0])
MAP_THETA = math.asin(-MAP_U[1])


def map_pt(x, z):
    dx, dz = x + 66.0, z - FRONT_Z
    return (round(MAP_S[0] + dx * MAP_U[0] + dz * MAP_N[0], 2),
            round(MAP_S[1] + dx * MAP_U[1] + dz * MAP_N[1], 2))


def _font(size):
    for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
              "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"):
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def salmon_plaster_texture():
    """Partenope's plaster noise recoloured salmon pink: the owner's photo
    (2026-12-14, overcast) samples facade #967569 / lower #a37f6f against
    white shutters, a red/green ratio of 1.28 -- albedo #eaa99b."""
    a = np.asarray(P.plaster_texture()).astype(float)
    a *= np.array([1.02, 0.95, 1.10])
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def menu_texture():
    im = Image.new("RGB", (512, 720), (38, 34, 32))
    d = ImageDraw.Draw(im)
    d.rectangle([10, 10, 502, 710], outline=(230, 225, 215), width=5)
    lines = [("TAGLIERE E BOTTIGLIA", 34), ("da € 15,00", 40), ("", 20),
             ("TONNO LOCALE", 36), ("", 20), ("PESCE FRESCO", 36),
             ("a partire da € 15,00", 32), ("", 20), ("APERITIVO", 36),
             ("da € 20,00", 40)]
    y = 46
    for txt, size in lines:
        if txt:
            f = _font(size)
            w = d.textlength(txt, font=f)
            d.text(((512 - w) / 2, y), txt, font=f, fill=(245, 240, 228))
        y += size + 26
    for yy in (215, 400, 585):             # food-photo bands, abstract warm blocks
        for k in range(4):
            d.rounded_rectangle([36 + k * 112, yy, 132 + k * 112, yy + 62], 10,
                                fill=[(176, 116, 84), (198, 150, 96), (150, 96, 74), (186, 132, 88)][k])
    return im


def poster_texture():
    im = Image.new("RGB", (256, 384), (242, 238, 230))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 256, 70], fill=(150, 52, 44))
    for i, yy in enumerate(range(95, 360, 62)):
        d.rectangle([18, yy, 92, yy + 46], fill=[(176, 140, 100), (120, 140, 150), (170, 110, 90), (140, 150, 110), (160, 130, 140)][i])
        for k in range(3):
            d.rectangle([106, yy + k * 15, 106 + 120 - k * 26, yy + k * 15 + 7], fill=(90, 88, 84))
    return im


def brick_texture():
    rng = np.random.default_rng(7)
    im = Image.new("RGB", (512, 256), (196, 178, 160))
    d = ImageDraw.Draw(im)
    for r in range(10):
        for c in range(8):
            x = c * 64 + (32 if r % 2 else 0) - 32
            tone = int(rng.uniform(-16, 16))
            d.rectangle([x + 2, r * 26 + 2, x + 62, r * 26 + 24],
                        fill=(178 + tone, 128 + tone // 2, 104 + tone // 3))
    return im


def ground_texture():
    """Rough darker red render of the ground floor (owner photos
    2026-12-14): coarse stippled plaster, deeper than the salmon above."""
    rng = np.random.default_rng(11)
    a = np.zeros((256, 256, 3), float); a[:] = (206, 116, 92)
    a += rng.normal(0, 16, a.shape)
    a[::3, ::3] *= 0.88; a[1::4, 2::5] *= 1.10
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def tile_texture():
    """Patterned cement tiles closing the ground openings (photos)."""
    im = Image.new("RGB", (256, 256), (214, 206, 192)); d = ImageDraw.Draw(im)
    for r in range(4):
        for c in range(4):
            x, y = c * 64, r * 64
            d.rectangle([x, y, x + 63, y + 63], outline=(120, 112, 100), width=3)
            d.ellipse([x + 14, y + 14, x + 50, y + 50], outline=(96, 96, 104), width=5)
            d.rectangle([x + 26, y + 26, x + 38, y + 38], fill=(140, 124, 108))
    return im


def screen_texture():
    rng = np.random.default_rng(3)
    a = np.zeros((256, 256, 3), np.uint8)
    a[:] = (201, 185, 149)
    a = np.clip(a.astype(int) + rng.normal(0, 7, a.shape), 0, 255).astype(np.uint8)
    a[::4] = (a[::4] * 0.94).astype(np.uint8)
    return Image.fromarray(a)


def build() -> Builder:
    B = Builder()

    def M(name, colour, rough=0.85, metal=0.0):
        return B.material(name, mat(name, hexrgb(colour), rough, metal))

    def TM(name, tex, rough=0.9):
        return B.material(name, PBRMaterial(name=name, baseColorTexture=tex, metallicFactor=0.0,
                                            roughnessFactor=rough, doubleSided=True))

    facade = TM("sud_facade", salmon_plaster_texture(), 0.95)
    # salmon pink sampled from the owner photo 2026-12-14 (see above);
    # cream string courses, white shutters and balconies
    pink = M("sud_pink", "#eaa99b", 0.95)
    trim = M("sud_trim", "#f3e9d2", 0.8)
    shutter = M("sud_shutter", "#f2efe6", 0.75)
    shutter_d = M("sud_shutter_dark", "#d9d5c8", 0.75)
    glass = M("sud_glass", "#3d4c52", 0.12, 0.35)
    dark = M("sud_dark", "#2c2620", 0.95)
    frame = M("sud_frame", "#4a3a32", 0.5, 0.35)
    louvre = M("sud_louvre", "#e6ddc8", 0.6)
    screen = TM("sud_screen", screen_texture(), 0.9)
    corten = M("sud_corten", "#5a4034", 0.8)
    grey_pot = M("sud_pot_grey", "#7a766e", 0.85)
    soil = M("sud_soil", "#4c4238", 1.0)
    stone = M("sud_stone", "#9a968e", 0.9)
    grey_chair = M("sud_chair_grey", "#8b8d8c", 0.7)
    white_chair = M("sud_chair_white", "#ece9e0", 0.7)
    table_grey = M("sud_table_grey", "#6e6f6e", 0.55, 0.2)
    wood = TM("sud_wood", P.wood_texture(), 0.65)
    steel = M("sud_steel", "#b9bec2", 0.35, 0.65)
    black = M("sud_black", "#26262a", 0.7)
    brick = TM("sud_brick", brick_texture(), 0.95)
    ground = TM("sud_ground", ground_texture(), 1.0)
    tiles = TM("sud_tiles", tile_texture(), 0.85)
    utility = M("sud_utility", "#8f8d84", 0.7, 0.25)
    roof_tex = TM("sud_roof", P.roof_texture(), 0.9)
    menu = TM("sud_menu", menu_texture(), 0.8)
    poster = TM("sud_poster", poster_texture(), 0.8)
    red = M("sud_poinsettia", "#b01e28", 0.8)
    banana = M("sud_banana", "#7fae4c", 0.8)
    led_warm = B.material("lamp_light", PBRMaterial(
        name="lamp_light", baseColorFactor=[255, 240, 200, 255],
        emissiveFactor=[1.0, 0.85, 0.5], metallicFactor=0.0, roughnessFactor=0.5))
    led_colour = B.material("sud_led_colour", PBRMaterial(
        name="sud_led_colour", baseColorFactor=[200, 90, 200, 255],
        emissiveFactor=[0.85, 0.3, 0.9], metallicFactor=0.0, roughnessFactor=0.5))

    def bx(name, cx, cy, cz, sx, sy, sz, tile=None):
        m = box(sx, sy, sz, (cx, cy, cz))
        B.add(name, P.planar_uv(m, tile) if tile else m)

    def quad(name, p0, p1, p2, p3, uv=((0, 0), (1, 0), (1, 1), (0, 1))):
        B.quad(name, p0, p1, p2, p3, uv=uv)

    def add_final(name, mesh):
        """Add a mesh authored in final footprint coordinates: pre-apply
        the inverse of the facade mapping applied at the end of build(),
        so it lands exactly where authored (side walls on FOOT edges)."""
        mesh.apply_translation((-MAP_S[0], 0, -MAP_S[1]))
        mesh.apply_transform(trimesh.transformations.rotation_matrix(-MAP_THETA, [0, 1, 0]))
        mesh.apply_translation((-66.0, 0, FRONT_Z))
        B.add(name, mesh)

    def quad_final(name, p0, p1, p2, p3, uv=None):
        me = trimesh.Trimesh(np.array([p0, p1, p2, p3], float),
                             np.array([(0, 1, 2), (0, 2, 3)]), process=False)
        if uv is not None:
            me.visual = trimesh.visual.TextureVisuals(uv=np.array(uv, float))
        add_final(name, me)

    def bx_final(name, cx, cy, cz, sx, sy, sz, yaw=0.0):
        m = box(sx, sy, sz, (cx, cy, cz))
        if yaw:
            m.apply_transform(trimesh.transformations.rotation_matrix(yaw, [0, 1, 0], [cx, cy, cz]))
        add_final(name, m)

    _centroid = (sum(q[0] for q in FOOT) / len(FOOT), sum(q[1] for q in FOOT) / len(FOOT))

    def edge_frame(a, b):
        """Unit direction a->b and outward normal of that footprint edge."""
        ux, uz = b[0] - a[0], b[1] - a[1]
        ln = math.hypot(ux, uz)
        ux, uz = ux / ln, uz / ln
        nx, nz = uz, -ux
        mx, mz = (a[0] + b[0]) / 2 - _centroid[0], (a[1] + b[1]) / 2 - _centroid[1]
        if nx * mx + nz * mz < 0:
            nx, nz = -nx, -nz
        return (ux, uz), (nx, nz), ln

    # ------------------------------------------------------------ palazzo body
    body = trimesh.creation.extrude_polygon(Polygon(FOOT), EAVE + 0.6)
    body.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    body.apply_translation((0, EAVE, 0))
    B.add(pink, body)
    # front skin with plaster texture, side skins, string courses, cornice
    quad(facade, (-66, -0.4, FRONT_Z + 0.03), (-47, -0.4, FRONT_Z + 0.03),
         (-47, EAVE, FRONT_Z + 0.03), (-66, EAVE, FRONT_Z + 0.03),
         uv=((0, 0), (6, 0), (6, 3.6), (0, 3.6)))
    # Side skins follow the original footprint edges exactly (owner
    # 2026-12-14: the old rectangular side skin stood proud of the
    # diagonal north wall as a pink half-wall fragment in the street).
    for i in range(1, len(FOOT)):
        if i == len(FOOT) - 1:
            continue  # party wall FOOT[7]->FOOT[0]: attached, not visible,
            # a skin offset outward would overlap the neighbour
        a, b = FOOT[i], FOOT[(i + 1) % len(FOOT)]
        _u, n, _ln = edge_frame(a, b)
        # same salmon plaster texture and tile scale as the front (owner
        # 2026-12-14: right and front walls were different colours)
        quad_final(facade,
                   (a[0] + n[0] * 0.03, -0.4, a[1] + n[1] * 0.03),
                   (b[0] + n[0] * 0.03, -0.4, b[1] + n[1] * 0.03),
                   (b[0] + n[0] * 0.03, EAVE, b[1] + n[1] * 0.03),
                   (a[0] + n[0] * 0.03, EAVE, a[1] + n[1] * 0.03),
                   uv=((0, 0), (_ln / 3.17, 0), (_ln / 3.17, 3.6), (0, 3.6)))
    for fy in (3.7, 7.05, 10.35):
        bx(trim, -56.5, fy, FRONT_Z + 0.1, 19.3, 0.2, 0.24)
        for a, b in ((FOOT[1], FOOT[2]),):  # not the party wall
            u, n, ln = edge_frame(a, b)
            mx, mz = (a[0] + b[0]) / 2 + n[0] * 0.08, (a[1] + b[1]) / 2 + n[1] * 0.08
            bx_final(trim, mx, fy, mz, ln, 0.2, 0.24, yaw=math.atan2(-u[1], u[0]))
    bx(trim, -56.5, EAVE - 0.2, FRONT_Z + 0.16, 19.5, 0.26, 0.4)
    for k in range(62):
        bx(trim, -65.8 + k * 0.31, EAVE - 0.48, FRONT_Z + 0.12, 0.15, 0.28, 0.3)
    # hipped tiled roof over the original footprint: eave ring pushed out
    # from the centroid, ridge ring scaled toward it, cap fan on top.
    _cx = sum(q[0] for q in FOOT) / len(FOOT)
    _cz = sum(q[1] for q in FOOT) / len(FOOT)
    eave_pts, ridge_pts = [], []
    for qi, (qx, qz) in enumerate(FOOT):
        vx, vz = qx - _cx, qz - _cz
        vl = math.hypot(vx, vz)
        ex, ez = qx + vx / vl * 0.35, qz + vz / vl * 0.35
        if qi in (0, len(FOOT) - 1):
            ex = max(ex, qx)  # party wall: no eave overhang into the neighbour
        eave_pts.append((ex, EAVE + 0.08, ez))
        ridge_pts.append((_cx + vx * 0.42, EAVE + 1.7, _cz + vz * 0.42))

    def roof_face(pts):
        me = trimesh.Trimesh(np.array(pts, float),
                             np.array([(0, 1, 2), (0, 2, 3)] if len(pts) == 4 else [(0, 1, 2)]),
                             process=False)
        if me.face_normals[0][1] < 0:
            me.invert()
        B.add(roof_tex, P.planar_uv(me, 2.4))

    for i in range(len(FOOT)):
        j = (i + 1) % len(FOOT)
        roof_face([eave_pts[i], eave_pts[j], ridge_pts[j], ridge_pts[i]])
        roof_face([ridge_pts[i], ridge_pts[j], (_cx, EAVE + 1.78, _cz)])

    # ------------------------------------------------------------ windows
    def shutter_panel(cx, cy, w, h, z):
        bx(shutter, cx - w / 2 + 0.035, cy, z, 0.07, h, 0.045)
        bx(shutter, cx + w / 2 - 0.035, cy, z, 0.07, h, 0.045)
        for ry in (cy - h / 2 + 0.06, cy, cy + h / 2 - 0.06):
            bx(shutter, cx, ry, z, w, 0.12, 0.045)
        for field in (-1, 1):
            y0, y1 = cy + field * 0.08, cy + field * (h / 2 - 0.14)
            n = max(6, int(abs(y1 - y0) / 0.075))
            for k in range(n):
                y = y0 + (y1 - y0) * (k + 0.5) / n
                slat = box(w - 0.1, 0.016, 0.055, (cx, y, z))
                slat.apply_transform(trimesh.transformations.rotation_matrix(0.85, [1, 0, 0], [cx, y, z]))
                B.add(shutter_d if k % 2 else shutter, slat)

    def window_front(cx, cy, state, balcony=True):
        """state: closed / open / half. White frame, mullions, balcony, AC unit."""
        z = FRONT_Z
        bx(trim, cx, cy + 1.02, z + 0.09, 1.5, 0.16, 0.2)          # lintel
        bx(trim, cx, cy - 1.02, z + 0.12, 1.6, 0.14, 0.3)          # sill
        bx(dark, cx, cy, z + 0.05, 1.24, 1.95, 0.1)
        bx(glass, cx, cy, z + 0.11, 1.1, 1.8, 0.04)
        bx(trim, cx, cy, z + 0.14, 0.06, 1.8, 0.05)
        bx(trim, cx, cy + 0.3, z + 0.14, 1.1, 0.06, 0.05)
        if state == "closed":
            shutter_panel(cx - 0.31, cy, 0.6, 1.92, z + 0.2)
            shutter_panel(cx + 0.31, cy, 0.6, 1.92, z + 0.2)
        elif state == "open":
            shutter_panel(cx - 0.95, cy, 0.6, 1.92, z + 0.14)
            shutter_panel(cx + 0.95, cy, 0.6, 1.92, z + 0.14)
        else:
            shutter_panel(cx - 0.31, cy, 0.6, 1.92, z + 0.2)
            shutter_panel(cx + 0.95, cy, 0.6, 1.92, z + 0.14)
        by = cy - 1.12
        if not balcony:  # upper floor: light Juliet rail only (video)
            for k in range(9):
                bx(trim, cx - 0.56 + k * 0.14, by + 0.45, z + 0.22, 0.025, 0.85, 0.025)
            bx(trim, cx, by + 0.9, z + 0.22, 1.3, 0.05, 0.06)
            return
        # small white balcony: slab, corbels, bars, top rail
        bx(trim, cx, by, z + 0.42, 1.9, 0.12, 0.85)
        for dx in (-0.7, 0, 0.7):
            bx(trim, cx + dx, by - 0.16, z + 0.3, 0.16, 0.22, 0.5)
        for k in range(13):
            bx(trim, cx - 0.84 + k * 0.14, by + 0.5, z + 0.82, 0.03, 0.92, 0.03)
        bx(trim, cx, by + 0.97, z + 0.82, 1.9, 0.06, 0.07)
        for dx in (-0.92, 0.92):
            for k in range(5):
                bx(trim, cx + dx, by + 0.5, z + 0.14 + k * 0.17, 0.03, 0.92, 0.03)
            bx(trim, cx + dx, by + 0.97, z + 0.48, 0.06, 0.06, 0.85)
        # AC unit on the balcony (video: most bays)
        bx(white_chair, cx + 0.55, by + 0.32, z + 0.35, 0.62, 0.5, 0.28)
        bx(dark, cx + 0.55, by + 0.32, z + 0.5, 0.5, 0.38, 0.02)

    states = [["open", "closed", "open", "half"], ["closed", "open", "half", "open"]]
    for fi, cy in enumerate(FLOORS):
        for bi, cx in enumerate(BAYS_X):
            window_front(cx, cy, states[fi][bi], balcony=(fi == 0))
    # Right/north wall rebuilt from the owner's three photos 2026-12-14.
    # d runs from the harbour-front corner (FOOT[1]) west along Via
    # Garibaldi. Ground floor: rough darker red render (also on the
    # front, below), utility boxes and cables at the corner, a small
    # grilled vent, then two doors with a dark window and a tiled
    # opening between them. First floor: NO window at the start -- just
    # the ornate corner lantern on the blank wall -- then two balconies,
    # the first much larger (5.2 m, AC unit on it), a small louvred vent
    # between them. Upper floor: three small shuttered windows and a
    # balcony over the smaller first-floor one, recessed panel beside it.
    _a, _b = FOOT[1], FOOT[2]
    _u, _n, _ln = edge_frame(_a, _b)
    _yaw = math.atan2(-_u[1], _u[0])
    def _side(d, out):
        return (_a[0] + _u[0] * d + _n[0] * out, _a[1] + _u[1] * d + _n[1] * out)
    def _sbx(mat_name, d, cy, out, sx, sy, sz):
        cx, cz = _side(d, out)
        bx_final(mat_name, cx, cy, cz, sx, sy, sz, yaw=_yaw)
    # darker red textured ground band, corner to west end
    _g0, _g1 = _side(0, 0.055), _side(_ln, 0.055)
    quad_final(ground, (_g0[0], -0.4, _g0[1]), (_g1[0], -0.4, _g1[1]),
               (_g1[0], 3.62, _g1[1]), (_g0[0], 3.62, _g0[1]),
               uv=((0, 0), (_ln / 1.4, 0), (_ln / 1.4, 2.9), (0, 2.9)))
    def _shutters(d, cy, w, h, state):
        if state == "closed":
            for sgn in (-1, 1):
                _sbx(shutter, d + sgn * w / 4, cy, 0.16, w / 2, h, 0.05)
                for k in range(max(6, int(h / 0.16))):
                    _sbx(shutter_d, d + sgn * w / 4, cy - h / 2 + 0.12 + k * 0.16,
                         0.19, w / 2 - 0.08, 0.05, 0.06)
        else:  # open flat against the wall / half
            sides = (-1, 1) if state == "open" else (1,)
            if state == "half":
                _sbx(shutter, d - w / 4, cy, 0.16, w / 2, h, 0.05)
            for sgn in sides:
                _sbx(shutter, d + sgn * (w / 2 + w / 4 + 0.04), cy, 0.1, w / 2, h, 0.05)
                for k in range(max(6, int(h / 0.16))):
                    _sbx(shutter_d, d + sgn * (w / 2 + w / 4 + 0.04),
                         cy - h / 2 + 0.12 + k * 0.16, 0.13, w / 2 - 0.08, 0.05, 0.06)
    def _opening(d, cy, w, h, state):
        _sbx(trim, d, cy + h / 2 + 0.08, 0.09, w + 0.3, 0.15, 0.18)
        _sbx(trim, d, cy - h / 2 - 0.06, 0.11, w + 0.34, 0.12, 0.26)
        _sbx(dark, d, cy, 0.06, w, h, 0.1)
        _sbx(glass, d, cy, 0.11, w - 0.16, h - 0.16, 0.04)
        _sbx(trim, d, cy, 0.14, 0.06, h - 0.16, 0.05)
        _shutters(d, cy, w, h, state)
    def _balcony(d, cy, width, state, ac=False):
        _opening(d, cy, 1.15, 2.0, state)
        by = cy - 1.12
        _sbx(trim, d, by, 0.5, width, 0.13, 1.0)
        ncor = max(3, int(width / 1.3) + 1)
        for k in range(ncor):
            _sbx(trim, d - width / 2 + 0.35 + k * (width - 0.7) / (ncor - 1),
                 by - 0.18, 0.34, 0.18, 0.26, 0.55)
        nb = int(width / 0.15)
        for k in range(nb + 1):
            _sbx(trim, d - width / 2 + 0.06 + k * (width - 0.12) / nb,
                 by + 0.5, 0.96, 0.028, 0.92, 0.028)
        _sbx(trim, d, by + 0.97, 0.96, width, 0.06, 0.07)
        for sgn in (-1, 1):
            for k in range(6):
                _sbx(trim, d + sgn * (width / 2 - 0.03), by + 0.5,
                     0.14 + k * 0.165, 0.028, 0.92, 0.028)
            _sbx(trim, d + sgn * (width / 2 - 0.03), by + 0.97, 0.55, 0.06, 0.06, 0.9)
        if ac:  # AC unit at the east end of the big balcony (photo)
            _sbx(white_chair, d - width / 2 + 0.55, by + 0.36, 0.42, 0.8, 0.6, 0.32)
            _sbx(dark, d - width / 2 + 0.55, by + 0.36, 0.59, 0.66, 0.46, 0.02)
    # first floor: the two balconies only, nothing before the big one
    _balcony(RIGHT_BALCONIES[0][0], FLOORS[0], RIGHT_BALCONIES[0][1], "closed", ac=True)
    _balcony(RIGHT_BALCONIES[1][0], FLOORS[0], RIGHT_BALCONIES[1][1], "closed")
    _sbx(trim, 16.35, 5.75, 0.09, 0.62, 0.72, 0.14)      # small louvred vent
    for k in range(5):
        _sbx(shutter_d, 16.35, 5.5 + k * 0.13, 0.15, 0.48, 0.06, 0.06)
    # upper floor: small windows + balcony over the smaller one + panel
    _opening(3.4, 8.75, 0.95, 1.05, "open")
    _sbx(M("sud_cloth", "#3d9e4d", 0.9), 3.62, 8.28, 0.2, 0.42, 0.55, 0.03)  # green cloth
    _opening(10.6, 8.7, 0.8, 0.95, "closed")
    _opening(15.9, 8.7, 0.7, 0.85, "half")
    _balcony(19.0, FLOORS[1], 2.6, "half")
    for _pd, _pw, _ph, _py in ((20.95, 1.0, 2.3, 8.5),):  # recessed panel
        _sbx(trim, _pd, _py + _ph / 2, 0.07, _pw, 0.09, 0.1)
        _sbx(trim, _pd, _py - _ph / 2, 0.07, _pw, 0.09, 0.1)
        _sbx(trim, _pd - _pw / 2, _py, 0.07, 0.09, _ph, 0.1)
        _sbx(trim, _pd + _pw / 2, _py, 0.07, 0.09, _ph, 0.1)
    # corner lantern on the blank first-floor wall (no window there)
    _lx, _lz = _side(RIGHT_CORNER_LAMP_D, 0.62)
    _wx, _wz = _side(RIGHT_CORNER_LAMP_D, 0.05)
    add_final(dark, tube([(_wx, 5.15, _wz), (_wx, 5.75, _wz),
                          ((_wx + _lx) / 2, 5.95, (_wz + _lz) / 2), (_lx, 5.9, _lz)], 0.03, 6))
    _cap = lathe([(0.02, 0.3), (0.27, 0.07), (0.31, 0.0)], seg=12, cap_top=False, cap_bottom=False)
    _cap.apply_translation((_lx, 5.62, _lz)); add_final(dark, _cap)
    _bulb = trimesh.creation.icosphere(subdivisions=1, radius=0.15)
    _bulb.apply_translation((_lx, 5.42, _lz)); add_final(led_warm, _bulb)
    _sbx(dark, RIGHT_CORNER_LAMP_D + 0.75, 4.35, 0.18, 0.34, 0.14, 0.22)  # camera
    _sbx(trim, 1.15, 3.15, 0.09, 0.85, 0.5, 0.06)                          # street plaque
    # ground doors and openings
    def _door(d, kind):
        _sbx(trim, d, 1.28, 0.08, 1.24, 2.62, 0.14)
        if kind == "grille":
            _sbx(dark, d, 1.28, 0.13, 1.02, 2.44, 0.06)
            for k in range(5):
                _sbx(steel, d - 0.4 + k * 0.2, 1.62, 0.18, 0.035, 1.65, 0.035)
            for k in range(7):
                _sbx(steel, d, 0.9 + k * 0.24, 0.18, 0.92, 0.035, 0.035)
            _sbx(white_chair, d, 0.38, 0.16, 1.0, 0.72, 0.05)
        else:  # tiled lower leaf, glazed upper (photo)
            _sbx(tiles, d, 0.85, 0.14, 1.0, 1.66, 0.05)
            _sbx(glass, d, 2.08, 0.14, 1.0, 0.78, 0.05)
            _sbx(frame, d, 1.68, 0.17, 1.04, 0.09, 0.06)
        _sbx(steel, d + 0.42, 1.15, 0.22, 0.05, 0.34, 0.05)
    _door(RIGHT_DOORS[0], "grille")
    _door(RIGHT_DOORS[1], "tiles")
    _sbx(trim, 15.1, 1.5, 0.08, 1.3, 2.2, 0.14)          # dark ground window
    _sbx(glass, 15.1, 1.5, 0.14, 1.08, 1.98, 0.05)
    _sbx(trim, 17.35, 1.42, 0.08, 1.06, 2.36, 0.14)      # tiled opening
    _sbx(tiles, 17.35, 1.05, 0.14, 0.86, 1.6, 0.05)
    _sbx(glass, 17.35, 2.28, 0.14, 0.86, 0.62, 0.05)
    _sbx(dark, 6.6, 1.55, 0.1, 1.0, 1.15, 0.12)          # grilled vent / AC grille
    for k in range(6):
        _sbx(steel, 6.6, 1.12 + k * 0.17, 0.17, 0.88, 0.04, 0.04)
    # utility boxes, pipes and cables at the corner (no graffiti text)
    _sbx(utility, 2.7, 1.05, 0.34, 1.15, 2.1, 0.55)
    _sbx(utility, 2.7, 2.38, 0.26, 0.8, 0.55, 0.4)
    _sbx(white_chair, 4.35, 0.95, 0.3, 0.95, 1.9, 0.48)
    _sbx(white_chair, 0.85, 0.72, 0.26, 0.62, 1.44, 0.42)
    for _pd in (0.35, 0.55, 3.55, 10.25):                # downpipes / conduits
        _px, _pz = _side(_pd, 0.14)
        add_final(utility if _pd > 3 else dark,
                  tube([(_px, 0.1, _pz), (_px, 10.2 if _pd == 10.25 else 3.7, _pz)], 0.055, 8))
    for _cy in (3.42, 3.28):                             # cables under the course
        _pts = []
        for _d in (0.3, 4.0, 8.0, 12.0, 16.0, 20.5):
            _cx, _cz = _side(_d, 0.13)
            _pts.append((_cx, _cy - 0.05 * math.sin(_d), _cz))
        add_final(dark, tube(_pts, 0.028, 6))

    # ------------------------------------------------------------ ground-floor bar
    # No separate ground-floor band: a pink box here stayed unmapped with
    # the body (pink parts skip the facade mapping) and stood proud of
    # the attached tendone's north end as a beige slab (owner photo).
    # The facade skin behind carries the ground floor.
    # darker red textured ground floor on the front too (owner 2026-12-14)
    bx(ground, -56.5, 1.62, FRONT_Z + 0.045, 19.0, 4.05, 0.03, tile=1.4)
    # wide glazed openings + door, warm interior, posters, fairy lights
    for cx, w in ((-62.8, 3.4), (-58.2, 3.4), (-49.0, 3.2)):
        bx(dark, cx, 1.65, FRONT_Z + 0.16, w, 3.1, 0.1)
        bx(glass, cx, 1.65, FRONT_Z + 0.22, w - 0.3, 2.9, 0.04)
        for k in range(1, 4):
            bx(frame, cx - w / 2 + k * w / 4, 1.65, FRONT_Z + 0.26, 0.07, 2.9, 0.06)
        bx(frame, cx, 3.22, FRONT_Z + 0.26, w, 0.12, 0.08)
    bx(dark, -53.6, 1.6, FRONT_Z + 0.16, 2.2, 3.2, 0.12)           # entrance
    bx(glass, -54.15, 1.6, FRONT_Z + 0.24, 0.95, 3.0, 0.04)
    bx(glass, -53.05, 1.6, FRONT_Z + 0.24, 0.95, 3.0, 0.04)
    bx(steel, -53.45, 1.5, FRONT_Z + 0.32, 0.04, 0.7, 0.04)
    quad(poster, (-51.3, 0.9, FRONT_Z + 0.16), (-50.5, 0.9, FRONT_Z + 0.16),
         (-50.5, 2.1, FRONT_Z + 0.16), (-51.3, 2.1, FRONT_Z + 0.16))
    quad(poster, (-56.6, 0.9, FRONT_Z + 0.16), (-55.8, 0.9, FRONT_Z + 0.16),
         (-55.8, 2.1, FRONT_Z + 0.16), (-56.6, 2.1, FRONT_Z + 0.16))
    for k in range(18):                                             # fairy-light strand
        x = -53.5 + k * 0.4
        y = 3.42 - 0.1 * abs(math.sin(k * 0.9))
        B.add(led_warm, disc(0.035, 0.035, (x, y, FRONT_Z + 0.35), seg=8))
    B.add(dark, tube([(-53.5, 3.5, FRONT_Z + 0.35), (-46.9, 3.5, FRONT_Z + 0.35)], 0.012, 5))

    # ------------------------------------------------------------ pergolas
    def pergola(x0, x1, z0, z1, posts, colour_edge=True, back_posts=True):
        """One tendone: one continuous louvre roof, cross beams at the two
        ends only. Intermediate post columns (attached tendone) support the
        long beams but do not divide the roof into separate panels."""
        post_xs = [x0 + i * (x1 - x0) / (posts - 1) for i in range(posts)]
        for px in post_xs:
            for pz in ((z0 + 0.12, z1 - 0.12) if back_posts else (z1 - 0.12,)):
                bx(frame, px, 1.55, pz, 0.2, 3.1, 0.2)
                bx(frame, px, 0.06, pz, 0.34, 0.12, 0.34)
        for pz in (z0 + 0.12, z1 - 0.12):
            bx(frame, (x0 + x1) / 2, 3.22, pz, x1 - x0 + 0.3, 0.28, 0.22)
        for px in (x0, x1):  # end beams only: the roof reads as one tendone
            bx(frame, px, 3.22, (z0 + z1) / 2, 0.2, 0.28, z1 - z0)
        n = 22
        for j in range(n):
            zz = z0 + 0.25 + (j + 0.5) * (z1 - z0 - 0.5) / n
            slat = box(x1 - x0 - 0.24, 0.025, 0.2, ((x0 + x1) / 2, 3.3, zz))
            slat.apply_transform(trimesh.transformations.rotation_matrix(
                0.32, [1, 0, 0], [(x0 + x1) / 2, 3.3, zz]))
            B.add(louvre, slat)
        for f in (0.3, 0.7):
            bx(led_warm, (x0 + x1) / 2, 3.12, z0 + f * (z1 - z0), x1 - x0 - 0.4, 0.03, 0.05)
        if colour_edge:
            bx(led_colour, (x0 + x1) / 2, 3.06, z1 - 0.02, x1 - x0, 0.04, 0.04)
            bx(led_colour, x1 - 0.02, 3.06, (z0 + z1) / 2, 0.04, 0.04, z1 - z0)
            bx(led_colour, x0 + 0.02, 3.06, (z0 + z1) / 2, 0.04, 0.04, z1 - z0)
        return post_xs

    # Exactly three tendoni: 1 attached in front of the bar, pedestrian
    # lane LANE_Z completely clear, 2 front tendoni in front of the
    # planter row, so the lane exits north to the zebra crossing.
    for _name, _x0, _x1, _z0, _z1, _posts in TENDONI:
        pergola(_x0, _x1, _z0, _z1, _posts,
                colour_edge=(_name != "attached"),
                back_posts=(_name != "attached"))
    # Both front tendoni are closed with beige roller screens on the
    # piazza side and open on the lane side (owner, 13 December 2026);
    # the north one is also closed on both short ends (owner correction,
    # 14 December 2026): the end facing his photo and the opposite end.
    for sx0, sx1 in FPERG_UNITS:
        quad(screen, (sx0 + 0.1, 0.05, FPERG_Z[1] - 0.05),
             (sx1 - 0.1, 0.05, FPERG_Z[1] - 0.05),
             (sx1 - 0.1, 3.0, FPERG_Z[1] - 0.05),
             (sx0 + 0.1, 3.0, FPERG_Z[1] - 0.05),
             uv=((0, 0), (5.6, 0), (5.6, 1), (0, 1)))
    for _name, sx0, sx1, _z0, _z1, _posts in TENDONI:
        if _name in CLOSED_SHORT_ENDS:
            # north short end (facing the owner's photo), outward +x
            quad(screen, (sx1 - 0.05, 0.05, FPERG_Z[1] - 0.1),
                 (sx1 - 0.05, 0.05, FPERG_Z[0] + 0.1),
                 (sx1 - 0.05, 3.0, FPERG_Z[0] + 0.1),
                 (sx1 - 0.05, 3.0, FPERG_Z[1] - 0.1),
                 uv=((0, 0), (3.8, 0), (3.8, 1), (0, 1)))
            # opposite (south) short end by the lamp gap, outward -x
            quad(screen, (sx0 + 0.05, 0.05, FPERG_Z[0] + 0.1),
                 (sx0 + 0.05, 0.05, FPERG_Z[1] - 0.1),
                 (sx0 + 0.05, 3.0, FPERG_Z[1] - 0.1),
                 (sx0 + 0.05, 3.0, FPERG_Z[0] + 0.1),
                 uv=((0, 0), (3.8, 0), (3.8, 1), (0, 1)))
    for _name, sx0, sx1, _z0, _z1, _posts in TENDONI:
        if _name in CLOSED_SOUTH_END:
            # south short end, in front of the oval flower bed, outward -x
            quad(screen, (sx0 + 0.05, 0.05, FPERG_Z[0] + 0.1),
                 (sx0 + 0.05, 0.05, FPERG_Z[1] - 0.1),
                 (sx0 + 0.05, 3.0, FPERG_Z[1] - 0.1),
                 (sx0 + 0.05, 3.0, FPERG_Z[0] + 0.1),
                 uv=((0, 0), (3.8, 0), (3.8, 1), (0, 1)))
    # white squiggle light on the front pergola's north-east post (video)
    pts = [(FPERG_UNITS[0][1] + 0.13, 2.5 - k * 0.16, FPERG_Z[0] + 0.02) for k in range(10)]
    pts = [(q[0] + 0.07 * math.sin(k * 2.2), q[1], q[2]) for k, q in enumerate(pts)]
    B.add(led_warm, tube(pts, 0.018, 5))
    # ornate four-head piazza lamp post in the gap between the two front
    # tendoni, rising through it above their roofs (owner photo/video);
    # library model reused, no hero/generated lamp stands in the gap
    with B.editable('lampione', 'lamp_piazza_four', LAMP_X, 0, 0.8):
        P.place(B, library.lamp_piazza_four(), LAMP_X, 0.8)

    # ------------------------------------------------------------ furniture
    def moulded_chair(cx, cz, yaw, mat_name):
        """Grey/white moulded cafe chair: seat, curved back, splayed legs."""
        c, s = math.cos(yaw), math.sin(yaw)

        def tr(dx, dz):
            return cx + dx * c - dz * s, cz + dx * s + dz * c

        seat = box(0.46, 0.05, 0.44, (cx, 0.45, cz))
        seat.apply_transform(trimesh.transformations.rotation_matrix(yaw, [0, 1, 0], [cx, 0.45, cz]))
        B.add(mat_name, seat)
        bx_, bz_ = tr(0, -0.24)
        back = box(0.46, 0.5, 0.05, (bx_, 0.72, bz_))
        back.apply_transform(trimesh.transformations.rotation_matrix(yaw, [0, 1, 0], [bx_, 0.72, bz_]))
        back.apply_transform(trimesh.transformations.rotation_matrix(
            -0.14, [c, 0, s], [bx_, 0.5, bz_]))
        B.add(mat_name, back)
        for dx, dz in ((-0.19, -0.18), (0.19, -0.18), (-0.19, 0.18), (0.19, 0.18)):
            lx, lz = tr(dx, dz)
            B.add(steel, tube([(lx, 0.45, lz), (lx + dx * 0.25, 0.0, lz + dz * 0.25)], 0.016, 6))

    for i, (tx, tz) in enumerate(TABLES_GREY):
        with B.editable(f'tavolo_grigio_{i}', 'cafe_table', tx, 0, tz):
            bx(table_grey, tx, 0.74, tz, 0.85, 0.05, 0.85)
            bx(black, tx, 0.37, tz, 0.07, 0.72, 0.07)
            bx(black, tx, 0.03, tz, 0.55, 0.05, 0.55)
            bx(dark, tx + 0.18, 0.83, tz - 0.15, 0.09, 0.13, 0.05)  # napkin holder
        for j, (cx, cz, cyaw) in enumerate(((tx, tz - 0.72, 0.0), (tx, tz + 0.72, math.pi),
                                            (tx - 0.72, tz, math.pi / 2))):
            with B.editable(f'sedia_grigia_{i}_{j}', 'chair_resin_black', cx, 0, cz):
                moulded_chair(cx, cz, cyaw, grey_chair)
    for i, (tx, tz) in enumerate(TABLES_ROUND):
        with B.editable(f'tavolo_tondo_{i}', 'cafe_table', tx, 0, tz):
            B.add(wood, P.planar_uv(disc(0.62, 0.05, (tx, 0.74, tz), seg=28), 1.2))
            for k in range(9):                                      # bamboo-slat base
                a = k / 9 * 2 * math.pi
                B.add(wood, tube([(tx + 0.42 * math.cos(a), 0.72, tz + 0.42 * math.sin(a)),
                                  (tx + 0.3 * math.cos(a), 0.0, tz + 0.3 * math.sin(a))], 0.028, 6))
            bx(dark, tx, 0.83, tz, 0.1, 0.13, 0.06)
        for k in range(4):
            a = k * math.pi / 2 + 0.4
            cx, cz = tx + 0.95 * math.cos(a), tz + 0.95 * math.sin(a)
            with B.editable(f'sedia_bianca_{i}_{k}', 'chair_resin_beige', cx, 0, cz):
                moulded_chair(cx, cz, -a + math.pi / 2, white_chair)
    # rattan chairs inside the front pergola (library model reused, video f24)
    for i, (cx, cz, yaw) in enumerate(((-57.7, 0.2, 2.6), (-56.5, 1.4, 0.6), (-55.2, 0.2, 3.0))):
        with B.editable(f'sedia_rattan_{i}', 'chair_resin_beige', cx, 0, cz):
            P.place(B, library.chair_resin_beige(), cx, cz, yaw)
    for i, (tx, tz) in enumerate(((-51.2, 0.8), (-48.9, 0.8))):  # grey tables, front north
        with B.editable(f'tavolo_frontale_{i}', 'cafe_table', tx, 0, tz):
            bx(table_grey, tx, 0.74, tz, 0.85, 0.05, 0.85)
            bx(black, tx, 0.37, tz, 0.07, 0.72, 0.07)
        for j, (cx, cz, cyaw) in enumerate(((tx, tz - 0.72, 0.0), (tx, tz + 0.72, math.pi))):
            with B.editable(f'sedia_frontale_{i}_{j}', 'chair_resin_black', cx, 0, cz):
                moulded_chair(cx, cz, cyaw, grey_chair)
    with B.editable('tavolo_nero', 'cafe_table', -57.1, 0, 0.8):
        B.add(black, disc(0.42, 0.04, (-57.1, 0.74, 0.8), seg=20))
        bx(black, -57.1, 0.37, 0.8, 0.06, 0.72, 0.06)

    # pyramid glass patio heaters x2 (west end, video)
    def heater(cx, cz):
        bx(black, cx, 0.45, cz, 0.55, 0.9, 0.55)
        prof = [(0.001, 0), (0.26, 0), (0.1, 1.35), (0.001, 1.35)]
        cone = lathe(prof, seg=4)
        cone.apply_translation((cx, 0.9, cz))
        B.add(glass, cone)
        B.add(led_warm, tube([(cx, 0.95, cz), (cx, 2.1, cz)], 0.045, 8))
        bx(black, cx, 2.32, cz, 0.72, 0.05, 0.72)
        for dx, dz in ((-0.28, -0.28), (0.28, -0.28), (-0.28, 0.28), (0.28, 0.28)):
            B.add(steel, tube([(cx + dx, 0.9, cz + dz), (cx + dx * 0.4, 2.3, cz + dz * 0.4)], 0.014, 5))

    for i, hz in enumerate((0.3, 1.7)):
        with B.editable(f'stufa_{i}', 'stufa', -46.05, 0, hz):
            heater(-46.05, hz)
    # wine barrels + wire high stools
    def barrel(cx, cz):
        prof = [(0.001, 0), (0.27, 0), (0.33, 0.45), (0.27, 0.9), (0.001, 0.9)]
        m = lathe(prof, seg=20)
        m.apply_translation((cx, 0, cz))
        B.add(wood, P.planar_uv(m, 1.4))
        for hy in (0.14, 0.76):
            ring = trimesh.creation.cylinder(radius=0.315, height=0.045, sections=20)
            ring.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
            ring.apply_translation((cx, hy, cz))
            B.add(black, ring)

    for i, (bx_, bz) in enumerate(((-46.9, -3.2), (-54.4, -3.4))):
        with B.editable(f'botte_{i}', 'botte', bx_, 0, bz):
            barrel(bx_, bz)
    for i, (sx, sz, yaw) in enumerate(((-46.7, -3.1, 2.8), (-48.5, -3.0, 0.4), (-47.0, -4.1, 1.6))):
        with B.editable(f'sgabello_{i}', 'sgabello', sx, 0, sz):
            B.add(steel, disc(0.19, 0.03, (sx, 0.78, sz), seg=16))
            for k in range(4):
                a = k * math.pi / 2 + 0.4
                B.add(steel, tube([(sx + 0.15 * math.cos(a), 0.76, sz + 0.15 * math.sin(a)),
                                   (sx + 0.2 * math.cos(a), 0, sz + 0.2 * math.sin(a))], 0.012, 5))
            B.add(steel, tube([(sx - 0.17, 0.25, sz), (sx + 0.17, 0.25, sz)], 0.012, 5))
    # wicker cabinet by the south-east corner
    with B.editable('cubo_vimini', 'armadio', -47.7, 0, -3.2):
        bx(black, -47.7, 0.55, -3.2, 0.6, 1.1, 0.6)
        bx(table_grey, -47.7, 1.12, -3.2, 0.66, 0.05, 0.66)
    # A-board menus x2, legible both faces, feet on the ground
    def aboard(cx, cz, yaw):
        c, s = math.cos(yaw), math.sin(yaw)
        for sgn in (1, -1):
            # panel leaning: top edge shared, foot offset
            top = (cx, 1.18, cz)
            foot = (cx + sgn * 0.34 * s, 0.02, cz + sgn * 0.34 * c)
            side = (0.36 * c, 0, -0.36 * s)
            p = [(foot[0] - side[0], foot[1], foot[2] - side[2]),
                 (foot[0] + side[0], foot[1], foot[2] + side[2]),
                 (top[0] + side[0], top[1], top[2] + side[2]),
                 (top[0] - side[0], top[1], top[2] - side[2])]
            if sgn < 0:
                p = [p[1], p[0], p[3], p[2]]
            quad(menu, *p)
            quad(black, p[0], p[1], (p[1][0], p[1][1] + 0.05, p[1][2]), (p[0][0], p[0][1] + 0.05, p[0][2]))
        B.add(steel, tube([(cx - 0.36 * c, 1.2, cz + 0.36 * s), (cx + 0.36 * c, 1.2, cz - 0.36 * s)], 0.02, 6))

    for i, (ax, az, ayaw) in enumerate(((-46.1, 3.1, 0.5), (-54.6, -2.8, -0.4))):
        with B.editable(f'menu_{i}', 'menu_board', ax, 0, az):
            aboard(ax, az, ayaw)

    # ------------------------------------------------------------ planters & plants
    def planter(cx, cz, w, d, mat_name, h=0.52):
        bx(mat_name, cx, h / 2, cz, w, h, d)
        bx(soil, cx, h - 0.03, cz, w - 0.12, 0.06, d - 0.12)

    # corten row along the front pergola's piazza edge + its north face
    seed = 100
    for i, cx in enumerate((-57.3, -53.9, -50.5)):
        with B.editable(f'fioriera_corten_{i}', 'planter_hedge', cx, 0, 3.45):
            planter(cx, 3.45, 2.7, 0.62, corten)
            for dx in (-0.65, 0.65):
                seed += 1
                P.leaf_cards(B, cx + dx, 0.82, 3.45, 0.3, 0.3, 0.17, 18, 0.3, seed)
                B.add(dark, tube([(cx + dx, 0.5, 3.45), (cx + dx, 0.72, 3.45)], 0.02, 5))
    # grey planters on the attached pergola's lane edge: banana, papaya,
    # poinsettia (video close-ups); the lane itself stays clear
    with B.editable('fioriera_banana', 'planter_hedge', -50.3, 0, -4.05):
        planter(-50.3, -4.05, 1.7, 0.7, corten, 0.55)
        for k in range(7):                                              # banana leaves
            a = k / 7 * 2 * math.pi
            tip = (-50.3 + 0.85 * math.cos(a), 2.15 - 0.25 * abs(math.sin(a)), -4.05 + 0.85 * math.sin(a))
            leaf = trimesh.Trimesh(np.array([(-50.3, 1.15, -4.05), tip,
                                             (-50.3 + 0.3 * math.cos(a + 0.5), 1.7, -4.05 + 0.3 * math.sin(a + 0.5))]),
                                   np.array([(0, 1, 2)]), process=False)
            B.add(banana, leaf)
        B.add(banana, tube([(-50.3, 0.55, -4.05), (-50.3, 1.3, -4.05)], 0.07, 8))
    with B.editable('fioriera_papaia', 'planter_hedge', -52.1, 0, -4.05):
        planter(-52.1, -4.05, 1.5, 0.7, corten, 0.55)                 # papaya
        B.add(dark, tube([(-52.1, 0.55, -4.05), (-52.05, 1.75, -4.05)], 0.035, 6))
        P.leaf_cards(B, -52.05, 2.0, -4.05, 0.55, 0.35, 0.55, 55, 0.5, 777)
    for i, (cx, cz) in enumerate(((-48.6, -4.05), (-46.9, 3.45))):  # poinsettia
        with B.editable(f'fioriera_stella_{i}', 'planter_hedge', cx, 0, cz):
            planter(cx, cz, 1.3, 0.65, corten, 0.5)
            P.leaf_cards(B, cx, 0.78, cz, 0.34, 0.2, 0.24, 30, 0.3, int(-cx * 10))
            for k in range(7):
                a = k / 7 * 2 * math.pi
                B.add(red, disc(0.09, 0.03, (cx + 0.22 * math.cos(a), 0.92, cz + 0.15 * math.sin(a)), seg=8))
    # stacked-stone planters with poinsettia at the north corners
    def stone_stack(cx, cz):
        for i, r in enumerate((0.52, 0.44, 0.35)):
            m = lathe([(0.001, 0), (r, 0.02), (r * 1.05, 0.13), (r * 0.8, 0.24), (0.001, 0.26)], seg=18)
            m.apply_translation((cx, i * 0.22, cz))
            B.add(stone, m)
        P.leaf_cards(B, cx, 0.82, cz, 0.26, 0.16, 0.26, 24, 0.28, int(-cx * 7))
        for k in range(6):
            a = k / 6 * 2 * math.pi
            B.add(red, disc(0.085, 0.03, (cx + 0.17 * math.cos(a), 0.95, cz + 0.17 * math.sin(a)), seg=8))

    with B.editable('pila_pietre', 'planter_hedge', -46.2, 0, -1.9):
        stone_stack(-46.2, -1.9)
        # small trees in planters inside, bin, wall lantern on north wall
    for i, (cx, cz) in enumerate(((-46.05, -0.55), (-46.05, 2.55))):
        with B.editable(f'alberello_{i}', 'pot_tree', cx, 0, cz):
            planter(cx, cz, 0.8, 0.8, corten, 0.5)
            B.add(dark, tube([(cx, 0.5, cz), (cx + 0.1, 1.6, cz)], 0.035, 6))
            P.leaf_cards(B, cx + 0.1, 1.95, cz, 0.55, 0.5, 0.55, 60, 0.45, int(-cx * 3))
    with B.editable('bicicletta', 'bicicletta', -46.05, 0, -1.15):
        for wx in (-46.55, -45.55):  # bicycle leaning by the heaters
            wheel = trimesh.creation.torus(major_radius=0.34, minor_radius=0.025)
            wheel.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [0, 1, 0]))
            wheel.apply_translation((wx, 0.34, -1.15))
            B.add(black, wheel)
        B.add(steel, tube([(-46.55, 0.34, -1.15), (-46.05, 0.85, -1.15), (-45.6, 0.95, -1.15)], 0.022, 6))
        B.add(steel, tube([(-46.05, 0.85, -1.15), (-45.95, 0.35, -1.15), (-46.55, 0.34, -1.15)], 0.022, 6))
        bx(black, -46.12, 0.92, -1.15, 0.28, 0.05, 0.16)
    with B.editable('cestino', 'bin_cast_iron', -47.4, 0, -7.8):
        P.place(B, library.bin_cast_iron(), -47.4, -7.8)
    B.add(black, tube([(-46.9, 3.6, -11.0), (-46.35, 3.75, -11.0)], 0.025, 6))
    B.add(led_warm, disc(0.16, 0.22, (-46.3, 3.5, -11.0), seg=12))
    bx(black, -46.3, 3.66, -11.0, 0.42, 0.06, 0.42)
    # map facade/pergola/furniture (and the editable origins) onto the
    # original front edge; body + roof already on the original footprint
    B.transform_all(
        trimesh.transformations.translation_matrix((MAP_S[0], 0, MAP_S[1]))
        @ trimesh.transformations.rotation_matrix(MAP_THETA, [0, 1, 0])
        @ trimesh.transformations.translation_matrix((66.0, 0, -FRONT_Z)),
        skip_mats=(pink, roof_tex))
    return B


COLLIDE = [
    {"poly": [list(q) for q in FOOT], "top": 13.0},
]


def _box_poly(x0, z0, x1, z1, top):
    return {"poly": [list(map_pt(x0, z0)), list(map_pt(x1, z0)),
                     list(map_pt(x1, z1)), list(map_pt(x0, z1))], "top": top}
for _name, _x0, _x1, _z0, _z1, _posts in TENDONI:
    for _i in range(_posts):
        _px = _x0 + _i * (_x1 - _x0) / (_posts - 1)
        for _pz in (_z0 + 0.12, _z1 - 0.12):
            COLLIDE.append(_box_poly(_px - 0.14, _pz - 0.14, _px + 0.14, _pz + 0.14, 3.4))
COLLIDE += [
    _box_poly(FPERG_UNITS[0][0], FPERG_Z[1] - 0.2, FPERG_UNITS[0][1], FPERG_Z[1] + 0.15, 3.0),  # piazza screens
    _box_poly(FPERG_UNITS[1][0], FPERG_Z[1] - 0.2, FPERG_UNITS[1][1], FPERG_Z[1] + 0.15, 3.0),
    # short-end screens of the north front tendone, both ends closed
    _box_poly(FPERG_UNITS[1][1] - 0.2, FPERG_Z[0], FPERG_UNITS[1][1] + 0.15, FPERG_Z[1], 3.0),
    _box_poly(FPERG_UNITS[1][0] - 0.15, FPERG_Z[0], FPERG_UNITS[1][0] + 0.2, FPERG_Z[1], 3.0),
    # south short-end screen of the south front tendone, facing the bed
    _box_poly(FPERG_UNITS[0][0] - 0.15, FPERG_Z[0], FPERG_UNITS[0][0] + 0.2, FPERG_Z[1], 3.0),
    # furniture collisions are the editor's (editable objects): their
    # colliders follow the object when a player moves or deletes it
]

META = {
    "name": "Bar opposite Bar Napoleone, south of Via Garibaldi, pink palazzo and pergola dehor",
    "x": 3429.2, "z": -721.0, "y": 1.223, "yaw": 1.23,
    # hide boxes tile the whole original footprint (rear reaches z=-32.7,
    # x=-70.3) so no part of the generated building remains visible
    "hide": [[-68.6, -13.2, -47.7, -8.7], [-69.4, -23.2, -49.8, -12.6],
             [-70.7, -33.3, -54.2, -22.6]],
    "lights": [[map_pt(-50.2, -6.5)[0], 3.0, map_pt(-50.2, -6.5)[1]],
               [map_pt(-56.9, 0.8)[0], 3.0, map_pt(-56.9, 0.8)[1]],
               [map_pt(-49.7, 0.8)[0], 3.0, map_pt(-49.7, 0.8)[1]],
               [map_pt(-46.3, -11.0)[0], 3.5, map_pt(-46.3, -11.0)[1]],
               [map_pt(LAMP_X, 0.8)[0], 5.2, map_pt(LAMP_X, 0.8)[1]]],
    "collide": COLLIDE,
    "sources": [
        {"photo": "survey:video by the repository owner, bar south of Via Garibaldi, 13 December 2026",
         "note": "pink palazzo 4 bays x 2 floors above the bar, exactly three tendoni: one "
                 "attached coffee pergola, clear pedestrian lane, two front tendoni in front "
                 "of the planter row with louvres/LED/screens, planters, "
                 "menu boards, stone stacks; colours sampled after HLG tonemapping"},
        {"photo": "survey:photos by the repository owner, right wall of the bar, 14 December 2026",
         "note": "blank first-floor start with corner lantern, two balconies the first "
                 "much larger, two ground doors, darker red textured ground floor; "
                 "north front tendone closed on both short ends, south one closed "
                 "on the short end facing the oval flower bed"},
        {"photo": "ortho:Regione Sardegna, volo costa 2022",
         "note": "footprint and pergola position south of Via Garibaldi"}],
    "license": "CC BY-SA 4.0",
    "author": "AndreaAcanfora",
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
