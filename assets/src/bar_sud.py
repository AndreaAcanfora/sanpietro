"""Bar opposite Bar Napoleone, south side of Via Garibaldi (owner's video, 2026-12-13).

Frame-by-frame facts from the 28.5 s video (HLG/BT.2020, tonemapped before sampling):
pink palazzo, ground-floor bar + 2 floors above, 4 bays on the harbour front
(white louvred shutters, small white balconies with AC units), 2 bays on each
side wall. Exactly three tendoni in front (owner, 2026-12-13): one coffee
pergola attached to the facade, then a clear pedestrian lane people walk
through, then two separate front tendoni in front of the planter row
towards the piazza (dark-brown aluminium
posts/beams, cream louvre roofs with warm LED strips and a colour LED edge,
beige roller screens closing both front tendoni on the piazza side, open
on the lane side), corten planters with shrubs, banana + papaya +
poinsettia in grey planters, grey square tables with grey moulded chairs,
two round pale-wood tables with white chairs, rattan chairs in the north bay,
two pyramid glass patio heaters, wine barrels, wire high stools, stacked-stone
planters with poinsettia, A-board menus (tagliere / tonno locale / pesce,
prices legible in the video), ornate piazza lamp inside the pergola.
Facade sampled #cf9b8d in overcast light -> albedo #e2ac99; screen #c9b995;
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
PERG_X = ATT_X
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

    facade = TM("sud_facade", P.plaster_texture(), 0.95)
    # tint the plaster texture pink via a second plain material for sides/body
    pink = M("sud_pink", "#e2ac99", 0.95)
    pink_side = M("sud_pink_side", "#dda48f", 0.95)
    trim = M("sud_trim", "#f6efe2", 0.8)
    shutter = M("sud_shutter", "#eef0ea", 0.75)
    shutter_d = M("sud_shutter_dark", "#d8dcd2", 0.75)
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

    def quad_final(name, p0, p1, p2, p3):
        me = trimesh.Trimesh(np.array([p0, p1, p2, p3], float),
                             np.array([(0, 1, 2), (0, 2, 3)]), process=False)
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
        a, b = FOOT[i], FOOT[(i + 1) % len(FOOT)]
        _u, n, _ln = edge_frame(a, b)
        quad_final(pink_side,
                   (a[0] + n[0] * 0.03, -0.4, a[1] + n[1] * 0.03),
                   (b[0] + n[0] * 0.03, -0.4, b[1] + n[1] * 0.03),
                   (b[0] + n[0] * 0.03, EAVE, b[1] + n[1] * 0.03),
                   (a[0] + n[0] * 0.03, EAVE, a[1] + n[1] * 0.03))
    for fy in (3.7, 7.05, 10.35):
        bx(trim, -56.5, fy, FRONT_Z + 0.1, 19.3, 0.2, 0.24)
        for a, b in ((FOOT[1], FOOT[2]), (FOOT[7], FOOT[0])):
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
    for qx, qz in FOOT:
        vx, vz = qx - _cx, qz - _cz
        vl = math.hypot(vx, vz)
        eave_pts.append((qx + vx / vl * 0.35, EAVE + 0.08, qz + vz / vl * 0.35))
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
    # side walls: 2 windows per floor each, on the footprint edges
    # (north edge FOOT[1]->FOOT[2], south edge FOOT[7]->FOOT[0])
    for a, b, dists in ((FOOT[1], FOOT[2], (3.5, 9.5)),
                        (FOOT[0], FOOT[7], (3.5, 8.0))):
        u, n, _ln = edge_frame(a, b)
        yaw = math.atan2(-u[1], u[0])
        for cy in FLOORS:
            for d in dists:
                cx, cz = a[0] + u[0] * d + n[0] * 0.06, a[1] + u[1] * d + n[1] * 0.06
                bx_final(trim, cx, cy + 1.0, cz, 1.3, 0.15, 0.18, yaw=yaw)
                bx_final(dark, cx, cy, cz, 1.1, 1.9, 0.1, yaw=yaw)
                gx, gz = cx + n[0] * 0.04, cz + n[1] * 0.04
                bx_final(glass, gx, cy, gz, 0.95, 1.75, 0.05, yaw=yaw)
                for sgn in (-1, 1):
                    hx = cx + u[0] * 0.85 * sgn + n[0] * 0.06
                    hz = cz + u[1] * 0.85 * sgn + n[1] * 0.06
                    bx_final(shutter, hx, cy, hz, 0.55, 1.9, 0.05, yaw=yaw)

    # ------------------------------------------------------------ ground-floor bar
    # No separate ground-floor band: a pink box here stayed unmapped with
    # the body (pink parts skip the facade mapping) and stood proud of
    # the attached tendone's north end as a beige slab (owner photo).
    # The facade skin behind carries the ground floor.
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
    # piazza side and open on the lane side (owner, 13 December 2026).
    for sx0, sx1 in FPERG_UNITS:
        quad(screen, (sx0 + 0.1, 0.05, FPERG_Z[1] - 0.05),
             (sx1 - 0.1, 0.05, FPERG_Z[1] - 0.05),
             (sx1 - 0.1, 3.0, FPERG_Z[1] - 0.05),
             (sx0 + 0.1, 3.0, FPERG_Z[1] - 0.05),
             uv=((0, 0), (5.6, 0), (5.6, 1), (0, 1)))
    # white squiggle light on the front pergola's north-east post (video)
    pts = [(FPERG_UNITS[0][1] + 0.13, 2.5 - k * 0.16, FPERG_Z[0] + 0.02) for k in range(10)]
    pts = [(q[0] + 0.07 * math.sin(k * 2.2), q[1], q[2]) for k, q in enumerate(pts)]
    B.add(led_warm, tube(pts, 0.018, 5))
    # ornate four-head piazza lamp post in the gap between the two front
    # tendoni, rising through it above their roofs (owner photo/video);
    # library model reused, no hero/generated lamp stands in the gap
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

    for tx, tz in TABLES_GREY:
        bx(table_grey, tx, 0.74, tz, 0.85, 0.05, 0.85)
        bx(black, tx, 0.37, tz, 0.07, 0.72, 0.07)
        bx(black, tx, 0.03, tz, 0.55, 0.05, 0.55)
        bx(dark, tx + 0.18, 0.83, tz - 0.15, 0.09, 0.13, 0.05)      # napkin holder
        moulded_chair(tx, tz - 0.72, 0.0, grey_chair)
        moulded_chair(tx, tz + 0.72, math.pi, grey_chair)
        moulded_chair(tx - 0.72, tz, math.pi / 2, grey_chair)
    for tx, tz in TABLES_ROUND:
        B.add(wood, P.planar_uv(disc(0.62, 0.05, (tx, 0.74, tz), seg=28), 1.2))
        for k in range(9):                                          # bamboo-slat base
            a = k / 9 * 2 * math.pi
            B.add(wood, tube([(tx + 0.42 * math.cos(a), 0.72, tz + 0.42 * math.sin(a)),
                              (tx + 0.3 * math.cos(a), 0.0, tz + 0.3 * math.sin(a))], 0.028, 6))
        bx(dark, tx, 0.83, tz, 0.1, 0.13, 0.06)
        for k in range(4):
            a = k * math.pi / 2 + 0.4
            moulded_chair(tx + 0.95 * math.cos(a), tz + 0.95 * math.sin(a),
                          -a + math.pi / 2, white_chair)
    # rattan chairs inside the front pergola (library model reused, video f24)
    for cx, cz, yaw in ((-57.7, 0.2, 2.6), (-56.5, 1.4, 0.6), (-55.2, 0.2, 3.0)):
        P.place(B, library.chair_resin_beige(), cx, cz, yaw)
    for tx, tz in ((-51.2, 0.8), (-48.9, 0.8)):  # grey tables, front north
        bx(table_grey, tx, 0.74, tz, 0.85, 0.05, 0.85)
        bx(black, tx, 0.37, tz, 0.07, 0.72, 0.07)
        moulded_chair(tx, tz - 0.72, 0.0, grey_chair)
        moulded_chair(tx, tz + 0.72, math.pi, grey_chair)
    for tx, tz in ((-57.1, 0.8),):
        B.add(black, disc(0.42, 0.04, (tx, 0.74, tz), seg=20))
        bx(black, tx, 0.37, tz, 0.06, 0.72, 0.06)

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

    heater(-46.05, 0.3)
    heater(-46.05, 1.7)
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

    barrel(-46.9, -3.2)
    barrel(-54.4, -3.4)
    for sx, sz, yaw in ((-46.7, -3.1, 2.8), (-48.5, -3.0, 0.4), (-47.0, -4.1, 1.6)):
        B.add(steel, disc(0.19, 0.03, (sx, 0.78, sz), seg=16))
        for k in range(4):
            a = k * math.pi / 2 + 0.4
            B.add(steel, tube([(sx + 0.15 * math.cos(a), 0.76, sz + 0.15 * math.sin(a)),
                               (sx + 0.2 * math.cos(a), 0, sz + 0.2 * math.sin(a))], 0.012, 5))
        B.add(steel, tube([(sx - 0.17, 0.25, sz), (sx + 0.17, 0.25, sz)], 0.012, 5))
    # wicker cabinet by the south-east corner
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

    aboard(-46.1, 3.1, 0.5)
    aboard(-54.6, -2.8, -0.4)

    # ------------------------------------------------------------ planters & plants
    def planter(cx, cz, w, d, mat_name, h=0.52):
        bx(mat_name, cx, h / 2, cz, w, h, d)
        bx(soil, cx, h - 0.03, cz, w - 0.12, 0.06, d - 0.12)

    # corten row along the front pergola's piazza edge + its north face
    seed = 100
    for cx in (-57.3, -53.9, -50.5):
        planter(cx, 3.45, 2.7, 0.62, corten)
        for dx in (-0.65, 0.65):
            seed += 1
            P.leaf_cards(B, cx + dx, 0.82, 3.45, 0.3, 0.3, 0.17, 18, 0.3, seed)
            B.add(dark, tube([(cx + dx, 0.5, 3.45), (cx + dx, 0.72, 3.45)], 0.02, 5))
    # grey planters on the attached pergola's lane edge: banana, papaya,
    # poinsettia (video close-ups); the lane itself stays clear
    planter(-50.3, -4.05, 1.7, 0.7, corten, 0.55)
    for k in range(7):                                              # banana leaves
        a = k / 7 * 2 * math.pi
        tip = (-50.3 + 0.85 * math.cos(a), 2.15 - 0.25 * abs(math.sin(a)), -4.05 + 0.85 * math.sin(a))
        leaf = trimesh.Trimesh(np.array([(-50.3, 1.15, -4.05), tip,
                                         (-50.3 + 0.3 * math.cos(a + 0.5), 1.7, -4.05 + 0.3 * math.sin(a + 0.5))]),
                               np.array([(0, 1, 2)]), process=False)
        B.add(banana, leaf)
    B.add(banana, tube([(-50.3, 0.55, -4.05), (-50.3, 1.3, -4.05)], 0.07, 8))
    planter(-52.1, -4.05, 1.5, 0.7, corten, 0.55)                 # papaya
    B.add(dark, tube([(-52.1, 0.55, -4.05), (-52.05, 1.75, -4.05)], 0.035, 6))
    P.leaf_cards(B, -52.05, 2.0, -4.05, 0.55, 0.35, 0.55, 55, 0.5, 777)
    for cx, cz in ((-48.6, -4.05), (-46.9, 3.45)):  # poinsettia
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

    stone_stack(-46.2, -1.9)
        # small trees in planters inside, bin, wall lantern on north wall
    for cx, cz in ((-46.05, -0.55), (-46.05, 2.55)):
        planter(cx, cz, 0.8, 0.8, corten, 0.5)
        B.add(dark, tube([(cx, 0.5, cz), (cx + 0.1, 1.6, cz)], 0.035, 6))
        P.leaf_cards(B, cx + 0.1, 1.95, cz, 0.55, 0.5, 0.55, 60, 0.45, int(-cx * 3))
    for wx in (-46.55, -45.55):  # bicycle leaning by the heaters
        wheel = trimesh.creation.torus(major_radius=0.34, minor_radius=0.025)
        wheel.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [0, 1, 0]))
        wheel.apply_translation((wx, 0.34, -1.15))
        B.add(black, wheel)
    B.add(steel, tube([(-46.55, 0.34, -1.15), (-46.05, 0.85, -1.15), (-45.6, 0.95, -1.15)], 0.022, 6))
    B.add(steel, tube([(-46.05, 0.85, -1.15), (-45.95, 0.35, -1.15), (-46.55, 0.34, -1.15)], 0.022, 6))
    bx(black, -46.12, 0.92, -1.15, 0.28, 0.05, 0.16)
    P.place(B, library.bin_cast_iron(), -47.4, -7.8)
    B.add(black, tube([(-46.9, 3.6, -11.0), (-46.35, 3.75, -11.0)], 0.025, 6))
    B.add(led_warm, disc(0.16, 0.22, (-46.3, 3.5, -11.0), seg=12))
    bx(black, -46.3, 3.66, -11.0, 0.42, 0.06, 0.42)
    # map facade/pergola/furniture onto the original front edge
    for name, meshes in B.parts.items():
        for m in meshes:
            if name in (pink, roof_tex):
                continue  # body + roof already on the original footprint
            m.apply_translation((66.0, 0, -FRONT_Z))
            m.apply_transform(trimesh.transformations.rotation_matrix(MAP_THETA, [0, 1, 0]))
            m.apply_translation((MAP_S[0], 0, MAP_S[1]))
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
    _box_poly(-60.8, 3.05, -47.6, 3.85, 0.62),                   # front planter row
    _box_poly(-52.9, -4.45, -47.9, -3.65, 0.62),                 # attached lane-edge planters
    _box_poly(-46.5, -0.1, -45.6, 2.1, 2.35),                    # heaters outside north end
    _box_poly(-48.0, -3.8, -47.2, -3.0, 0.95),                   # barrel
    _box_poly(-46.9, -2.6, -45.5, -1.2, 0.8),                    # stone stack
    _box_poly(-58.2, 0.3, -57.2, 1.3, 0.85),                     # front tables
    _box_poly(-51.7, 0.3, -48.4, 1.3, 0.85),
    _box_poly(LAMP_X - 0.35, 0.45, LAMP_X + 0.35, 1.15, 6.4),    # ornate lamp post
]
for _tx, _tz in TABLES_GREY + TABLES_ROUND:
    COLLIDE.append(_box_poly(_tx - 0.5, _tz - 0.5, _tx + 0.5, _tz + 0.5, 0.85))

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
