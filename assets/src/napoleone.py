"""Bar Napoleone + Intesa Sanpaolo bank palazzo, Carloforte lungomare (owner's video 2026-12-12).

Rebuild against the 47-item incongruence catalogue (your_files/sanpietro-napoleone-incongruenze.md):
bank on the LEFT (south, Via Garibaldi), bar on the RIGHT (north, Via Porcile), one palazzo.
Whole palazzo front: 5 bays x 2 upper floors in total (bank + bar together, not 5 above
the bar plus 2 above the bank = 7): plain - arched - plain centre - arched - plain, the two
arched piano-nobile windows with colonnettes; white rusticated pilasters; arched ground-floor openings with wrought-iron lunettes;
bank sign INTESA SANPAOLO, ATM arch with white awning; Via Porcile side near-blind with 3+3
windows; dehors with 6 taupe square umbrellas in two rows, round light-wood tables, mesh chairs
with wooden armrests, grey hedge planters, white wicker planters on the north side, banner
screens, 2 white cabinets; context: asphalt parking (the original Corso Cavour asphalt, white stall stripes only) where the game's drivable
scooters and motorcycles park (two_wheeler_stalls, pipeline/survey_parking.py), 2.50 m height sign,
bench, round planters, double-bell lamps, chain bollards.

Colours sampled from the owner's HDR video after HLG->sRGB conversion (catalogue 1.10):
facade #eed49b, trim #f7f2e2, shutters #5d3a28, rusticated ground floor #cbb489,
Via Porcile side more saturated #e9c46a. Facade rule: every object is geometry, nothing
standing off the wall is drawn in a texture. Library models reused: parasols, banners,
double-bell lamps, chain bollards, bench.

Local frame = the Partenope model's frame (origin 3429.2,-721, yaw 1.23): x south->north
along the front, z out towards the harbour. Front x -39.3 (Via Garibaldi) .. -14.07 (Via
Porcile) at z=0.4; the Via Porcile wall is the original slanted line to
(-16.24, -15.88), aligned with the Partenope south wall across the street
(owner 2026-12-13: move the palazzo wall in Via Porcile, it must align
with the other building -- the straight x=-15.2 wall tapered the street). bank ground floor under bays 1-2 (south), bar under bays 3-5 (north). The pavement slab, Via Porcile
and Via Garibaldi setts and the ficus row are the Partenope model's; this model is the
palazzo, its dehors and the parking context east of the slanted Corso Cavour kerb
(parallel to the median, partenope.kerb_z), on the original asphalt with white stripes only (owner, 2026-12-12). Built from code at
publish time (binary GLBs cannot be pushed by the contributor tooling).
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw
from trimesh.visual.material import PBRMaterial

sys.path.insert(0, str(Path(__file__).resolve().parent))
import library  # noqa: E402
import partenope as P  # noqa: E402  (textures, place(), leaf_cards(), planar_uv())
from shapely.geometry import Polygon  # noqa: E402
from houses import Builder, MODELS, hexrgb, mat  # noqa: E402
from library import box, disc, lathe, tube  # noqa: E402

AUTHOR = "AndreaAcanfora"
SLUG = "bar_napoleone_palazzo"
FRONT_X = (-39.3, -14.07)
# Via Porcile (north) wall: the ORIGINAL generated building's wall line
# (collide outline osmw1571752618~2 in this frame), measured 2026-12-13:
# front corner (-14.07, 0.43) to rear corner (-16.24, -15.88), the rear
# corner flush with the building behind. Across the street the Partenope
# south wall runs (-9.33, 0.02) to (-10.60, -11.63): the two walls are
# near-parallel (slopes 0.133 vs 0.109), so Via Porcile keeps a near-uniform
# width (~4.7 m at the fronts, ~5.1 m inland) instead of tapering against
# the model's old straight x=-15.2 wall.
PORCILE_WALL = ((-14.07, 0.43), (-16.24, -15.88))
PORCILE_SLOPE = (PORCILE_WALL[1][0] - PORCILE_WALL[0][0]) / (PORCILE_WALL[1][1] - PORCILE_WALL[0][1])
PORCILE_ANGLE = math.atan(PORCILE_SLOPE)  # rotation.y aligning +z boxes to the wall


def porcile_wall_x(z: float) -> float:
    """Local x of the Via Porcile wall plane at local z."""
    return PORCILE_WALL[0][0] + PORCILE_SLOPE * (z - PORCILE_WALL[0][1])


# Via Garibaldi (south) wall: same treatment (owner 2026-12-13, photo in
# Via Garibaldi: align the wall on the other side too). Measured on the
# published collide outlines in this frame: the palazzo front corner is
# (-39.31, 0.46) and the adjoining original building behind/left starts at
# (-42.79, -14.75); across the street the Mercato Civico north wall runs
# (-48.37, -12.24) to (-55.09, -32.67), slope 0.329. The old straight
# x=-39.3 wall stepped against the adjoining building and tapered Via
# Garibaldi (width to the Mercato wall ~5.0 m at the front, ~10 m inland);
# on the slanted line to the adjoining corner the wall is attached to that
# building and near-parallel to the Mercato wall (slope 0.230), so the
# street keeps a near-uniform width.
GARIBALDI_WALL = ((-39.3, 0.4), (-42.79, -14.75))
GARIBALDI_SLOPE = (GARIBALDI_WALL[1][0] - GARIBALDI_WALL[0][0]) / (GARIBALDI_WALL[1][1] - GARIBALDI_WALL[0][1])
GARIBALDI_ANGLE = math.atan(GARIBALDI_SLOPE)


def garibaldi_wall_x(z: float) -> float:
    """Local x of the Via Garibaldi wall plane at local z."""
    return GARIBALDI_WALL[0][0] + GARIBALDI_SLOPE * (z - GARIBALDI_WALL[0][1])
BANK_X = (-39.3, -29.67)                # bank LEFT (south, bays 1-2), bar RIGHT (north, bays 3-5)
# 5 bays x 2 upper floors across the WHOLE front (video recount 2026-12-12, frames 8/10/18/48s):
# plain (bank) - arched - plain centre with pediment balcony - arched - plain (bar end).
BAYS_X = (-36.89, -32.07, -27.25, -22.43, -17.61)
PILASTERS_X = (-39.05, -34.48, -29.66, -24.84, -20.02, -15.45)
FLOORS_ABOVE_BAR = 2
# Original shape and height (owner 2026-12-12: two buildings one over the other,
# the building must have the SAME SHAPE as the original, the original height was
# right). Measured on the published generated building osmw1571752618~2 (chunk
# 3_0 geometry + collide outline): front x -39.5..-14.1, back to local z -15.9,
# front eave absolute y 17.4, ridge 18.67; model origin y 1.223, so local eave
# 16.2 and ridge 17.47. The 5x2 facade composition is kept, stretched over the
# original height: tall rusticated ground floor, piano nobile, upper floor.
EAVE = 16.2
GROUND_H = 5.2
NOBLE = (6.0, 3.6)                      # sill, height
UPPER = (11.8, 2.8)
DEPTH_Z = -15.6                         # back wall, original footprint depth
# Owner 2026-12-13 (aerial, circled): this street-facing palazzo is the one to
# keep; the buildings behind it (rear x -33.8..-16.2, z -27.9..-13.8 and
# south-west x -48.9..-32.1, z -37.6..-14.7 in this frame) are separate
# originals and must stay visible -- do not stretch this model over the
# whole block again (that replaced them with one red roof).
SLAB = -0.14                            # pavement top (Partenope model), local: 12 cm above the road,
                                        # like the sidewalk to the left, not a raised platform (owner 2026-12-13)
# Scooter parking east of the kerb: the bay follows the kerb/median slant
# (partenope.kerb_z, owner orthophoto check 2026-12-12), so its depth from the
# kerb is constant and it no longer reaches the median at the north end.
PARKING_X = (-40.2, -13.8)
PARKING_DEPTH = 4.9
# owner 2026-12-12: the two ornate double-bell lamps stood in the roadway/
# parking; they belong ON the sidewalk at its corners -- south corner by
# Via Garibaldi and north corner by Via Porcile, on the stone slabs well
# inside the slanted kerb (kerb_z - 2.1, clear of the cobbled strip).
# owner 2026-12-13 (photos by the scooter parking): the corner poles still
# read as standing in the road -- both removed entirely, geometry and
# colliders; no lamp posts left on the Napoleone frontage.
LAMP_X = ()
LAMP_Z = tuple(round(P.kerb_z(x) - 2.1, 2) for x in LAMP_X)
UMBRELLAS = tuple((x, 4.3) for x in (-28.2, -23.0, -17.8)) + tuple((x + 1.3, 8.0) for x in (-28.2, -23.0, -17.8))  # 6, two staggered rows
# The two-wheelers parked in the bay are the game's own, drivable ones (pipeline/overrides/parking.json, written by
# pipeline/survey_parking.py from two_wheeler_stalls), no longer static meshes in this model: (kind, stall base x
# on the kerb, small parked turn, colour), the colours of the four first modelled here.
TWO_WHEELERS = (("scooter", -38.1, 0.03, "#ad1f2b"), ("moto", -35.3, -0.03, "#1a7075"),
                ("scooter", -32.5, -0.02, "#2e4a6b"), ("moto", -29.7, 0.04, "#4a4e52"))


def stall_dir() -> tuple[float, float]:
    """the scooter stalls' direction in the model frame, from the slanted kerb out to the street: 40 degrees off the
    kerb normal (owner 2026-12-12), the kerb parallel to the median (partenope.kerb_z)"""
    norm = math.hypot(1.0, P.KERB_SLOPE)
    along = (1.0 / norm, P.KERB_SLOPE / norm)       # slanted kerb direction
    across = (-P.KERB_SLOPE / norm, 1.0 / norm)     # kerb normal
    ang = math.radians(40.0)
    return (across[0] * math.cos(ang) + along[0] * math.sin(ang),
            across[1] * math.cos(ang) + along[1] * math.sin(ang))


def two_wheeler_stalls() -> list[tuple[str, float, float, float, str]]:
    """[(kind, x, z, yaw, colour)] in the model frame: centred in their angled stalls (base midpoint + 1.05 m along
    the stall from the slanted kerb), the nose out to Corso Cavour so the rider can leave; yaw as the game's (0
    faces -z, forward (-sin, -cos)), turned like the model (three.js rotation.y)"""
    s = stall_dir()
    return [(kind, sx + s[0] * 1.05, P.kerb_z(sx) + 0.35 + s[1] * 1.05, math.atan2(-s[0], -s[1]) + dyaw, colour)
            for kind, sx, dyaw, colour in TWO_WHEELERS]


def _tex(draw_fn, size=(1024, 256)):
    img = Image.new("RGB", size, (238, 212, 155))
    draw_fn(ImageDraw.Draw(img), size)
    return img


def bank_sign_texture():
    def d(dr, size):
        dr.rectangle([0, 0, size[0], size[1]], fill=(203, 180, 137))
        dr.text((size[0] / 2, size[1] / 2), "INTESA  SANPAOLO",
                font=P._font("LiberationSans-Bold.ttf", 104), fill=(52, 48, 44), anchor="mm")
    return _tex(d, (2048, 160))


def vendesi_texture():
    def d(dr, size):
        dr.rectangle([0, 0, size[0], size[1]], fill=(246, 244, 238))
        dr.text((size[0] / 2, size[1] / 2), "VENDESI",
                font=P._font("LiberationSans-Bold.ttf", 110), fill=(178, 40, 36), anchor="mm")
    return _tex(d, (512, 192))


def height_sign_texture():
    img = Image.new("RGB", (256, 256), (245, 245, 245))
    dr = ImageDraw.Draw(img)
    dr.ellipse([8, 8, 248, 248], outline=(200, 30, 30), width=26)
    dr.text((128, 128), "2,50", font=P._font("LiberationSans-Bold.ttf", 72),
            fill=(20, 20, 20), anchor="mm")
    return img


def build() -> Builder:
    B = Builder()

    def M(name, colour, rough=0.85, metal=0.0):
        return B.material(name, mat(name, hexrgb(colour), rough, metal))

    def TM(name, tex, rough=0.9):
        return B.material(name, PBRMaterial(name=name, baseColorTexture=tex, metallicFactor=0.0,
                                            roughnessFactor=rough, doubleSided=True))

    facade = M("nap_facade", "#eed49b", 0.95)
    facade_side = M("nap_facade_side", "#e9c46a", 0.95)
    trim = M("nap_trim", "#f7f2e2", 0.8)
    ground_stone = M("nap_ground_stone", "#cbb489", 0.95)
    ground_dark = M("nap_ground_dark", "#b39d72", 0.95)
    shutter = M("nap_shutter", "#5d3a28", 0.75)
    shutter_d = M("nap_shutter_dark", "#4a2d1f", 0.75)
    baluster = M("nap_baluster", "#e3c078", 0.85)
    glass = M("nap_glass", "#46565e", 0.1, 0.35)
    dark = M("nap_dark", "#2c2620", 0.95)
    iron = M("nap_iron", "#33373b", 0.5, 0.5)
    alu = M("nap_alu", "#b9bec2", 0.4, 0.6)
    wood = M("nap_wood_light", "#c8a06a", 0.65)
    mesh_grey = M("nap_mesh_grey", "#4a4e52", 0.9)
    grey_pot = M("nap_pot_grey", "#5b6064", 0.7)
    white_wicker = M("nap_wicker_white", "#e8e4da", 0.9)
    white_cab = M("nap_cabinet_white", "#f2f0ea", 0.6)
    green_box = M("nap_mailbox_green", "#2e6b46", 0.6)
    soil = M("nap_soil", "#4c4238", 1.0)
    roof_tex = TM("nap_roof_tiles", P.roof_texture(), 0.9)
    # no asphalt skin of our own: the original hero Corso Cavour asphalt (photographic
    # asfalto.jpg texture in the paving shader) shows through under the scooters, with
    # only the white stall stripes painted on it (owner, 2026-12-12: a flat grey skin
    # read as a grey texture patch, not as the asphalt that was there before)
    stripe_white = M("nap_stripe_white", "#f5f5f2", 0.85)
    TM("nap_bank_sign", bank_sign_texture(), 0.6)
    TM("nap_vendesi", vendesi_texture(), 0.8)
    TM("nap_height_sign", height_sign_texture(), 0.6)
    bulb = B.material("lamp_light", PBRMaterial(name="lamp_light", baseColorFactor=[255, 240, 200, 255],
                                                emissiveFactor=[1.0, 0.85, 0.5], metallicFactor=0.0,
                                                roughnessFactor=0.5))

    def bx(name, cx, cy, cz, sx, sy, sz, tile=None):
        m = box(sx, sy, sz, (cx, cy, cz))
        B.add(name, P.planar_uv(m, tile) if tile else m)

    def rbx(name, cx, cy, cz, sx, sy, sz, rot_y=PORCILE_ANGLE):
        """box rotated in plan (Via Porcile wall elements follow the slant)"""
        m = box(sx, sy, sz, (cx, cy, cz))
        m.apply_transform(trimesh.transformations.rotation_matrix(rot_y, [0, 1, 0], [cx, cy, cz]))
        B.add(name, m)

    def quad(name, p0, p1, p2, p3, uv=((0, 0), (1, 0), (1, 1), (0, 1))):
        B.quad(name, p0, p1, p2, p3, uv=uv)

    # ============================================================ palazzo body
    FOOT = [GARIBALDI_WALL[0], PORCILE_WALL[0], PORCILE_WALL[1], (garibaldi_wall_x(DEPTH_Z), DEPTH_Z)]
    body = trimesh.creation.extrude_polygon(Polygon(FOOT), EAVE + 0.6)
    body.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    body.apply_translation((0, EAVE, 0))
    B.add(facade, body)
    # side skins: both side walls the same saturated yellow (the south/
    # Garibaldi left wall in the paler facade colour read washed-out blank
    # in full sun in game, owner 2026-12-12; rear plain facade)
    _wx0, _wz0 = PORCILE_WALL[0][0] + 0.02, PORCILE_WALL[0][1]
    _wx1, _wz1 = PORCILE_WALL[1][0] + 0.02, PORCILE_WALL[1][1]
    quad(facade_side, (_wx0, -0.6, _wz0), (_wx1, -0.6, _wz1),
         (_wx1, EAVE, _wz1), (_wx0, EAVE, _wz0))
    _gx0, _gz0 = GARIBALDI_WALL[0][0] - 0.02, GARIBALDI_WALL[0][1]
    _gx1, _gz1 = garibaldi_wall_x(DEPTH_Z) - 0.02, DEPTH_Z
    quad(facade_side, (_gx1, -0.6, _gz1), (_gx0, -0.6, _gz0),
         (_gx0, EAVE, _gz0), (_gx1, EAVE, _gz1))
    quad(facade, (garibaldi_wall_x(DEPTH_Z), -0.6, DEPTH_Z - 0.02), (PORCILE_WALL[1][0], -0.6, PORCILE_WALL[1][1] - 0.02),
         (PORCILE_WALL[1][0], EAVE, PORCILE_WALL[1][1] - 0.02), (garibaldi_wall_x(DEPTH_Z), EAVE, DEPTH_Z - 0.02))
    # rusticated ground floor: horizontal stone courses, front + both sides
    for k in range(8):
        y = 0.35 + k * 0.62
        bx(ground_stone if k % 2 else ground_dark, -26.7, y, 0.48, 25.4, 0.56, 0.16)
        rbx(ground_stone if k % 2 else ground_dark, porcile_wall_x(-7.6) + 0.08, y, -7.6, 0.16, 0.56, 16.6)
        rbx(ground_stone if k % 2 else ground_dark, garibaldi_wall_x(-7.6) - 0.08, y, -7.6, 0.16, 0.56, 16.6, GARIBALDI_ANGLE)
    # string courses + dentilled cornice, front and sides
    for fy in (GROUND_H, 10.6, 15.3):
        bx(trim, -26.7, fy, 0.52, 25.6, 0.22, 0.28)
        rbx(trim, porcile_wall_x(-7.6) + 0.12, fy, -7.6, 0.28, 0.22, 16.7)
        rbx(trim, garibaldi_wall_x(-7.6) - 0.12, fy, -7.6, 0.28, 0.22, 16.7, GARIBALDI_ANGLE)
    bx(trim, -26.7, EAVE - 0.25, 0.6, 25.8, 0.24, 0.44)
    for k in range(84):
        bx(trim, -39.15 + k * 0.3, EAVE - 0.52, 0.56, 0.15, 0.26, 0.34)
    rbx(trim, porcile_wall_x(-7.6) + 0.18, EAVE - 0.25, -7.6, 0.44, 0.24, 16.8)
    rbx(trim, garibaldi_wall_x(-7.6) - 0.18, EAVE - 0.25, -7.6, 0.44, 0.24, 16.8, GARIBALDI_ANGLE)
    # hipped tiled roof over the full footprint
    ridge_y, ridge_z = EAVE + 1.27, -7.6
    rs, rn = (-37.5, ridge_y, ridge_z), (-17.0, ridge_y, ridge_z)
    fs, fn = (-39.5, EAVE + 0.12, 0.65), (-13.85, EAVE + 0.12, 0.65)
    bs, bn = (garibaldi_wall_x(DEPTH_Z) - 0.2, EAVE + 0.12, DEPTH_Z - 0.25), (-16.05, EAVE + 0.12, PORCILE_WALL[1][1] - 0.2)

    def roof_face(pts):
        me = trimesh.Trimesh(np.array(pts, float),
                             np.array([(0, 1, 2), (0, 2, 3)] if len(pts) == 4 else [(0, 1, 2)]),
                             process=False)
        if me.face_normals[0][1] < 0:
            me.invert()
        B.add(roof_tex, P.planar_uv(me, 2.4))
        under = me.copy(); under.apply_translation((0, -0.14, 0)); under.invert()
        B.add(roof_tex, P.planar_uv(under, 2.4))

    roof_face([fs, fn, rn, rs]); roof_face([bn, bs, rs, rn])
    roof_face([bs, fs, rs]); roof_face([fn, bn, rn])
    B.add(trim, tube([rs, rn], 0.09, 6))

    # white rusticated pilasters between the bays, full upper height
    for px in PILASTERS_X:
        for k in range(13):
            bx(trim, px, GROUND_H + 0.42 + k * 0.82, 0.5, 0.5, 0.74, 0.18)

    # ============================================================ windows / balconies
    def shutter_panel(cx, cy, w, h, z=0.62):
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

    def balustrade(x, sill, w=2.0, depth=0.62):
        bx(trim, x, sill - 0.08, 0.4 + depth / 2, w + 0.18, 0.14, depth + 0.15)
        for cx in (-w / 2 + 0.25, 0.0, w / 2 - 0.25):       # moulded corbels
            for k in range(4):
                t = k / 3
                bx(trim, x + cx, sill - 0.3 - t * 0.45, 0.55 + (1 - t) * 0.32,
                   0.22 - t * 0.05, 0.18, 0.7 - t * 0.45)
        zf = 0.4 + depth - 0.06
        bx(baluster, x, sill + 0.88, zf, w, 0.09, 0.14)     # handrail
        bx(baluster, x, sill + 0.1, zf, w, 0.08, 0.12)
        n = int(w / 0.19)
        for k in range(n + 1):                              # turned yellow-ocra balusters
            prof = [(0.001, 0), (0.045, 0), (0.03, 0.12), (0.055, 0.38), (0.03, 0.62), (0.045, 0.72)]
            bal = lathe(prof, seg=10)
            bal.apply_translation((x - w / 2 + 0.08 + k * (w - 0.16) / n, sill + 0.14, zf))
            B.add(baluster, bal)
        for sx in (-1, 1):                                  # side returns
            bx(baluster, x + sx * w / 2, sill + 0.88, 0.4 + depth / 2, 0.12, 0.09, depth)
            for k in range(4):
                prof = [(0.001, 0), (0.045, 0), (0.03, 0.12), (0.055, 0.38), (0.03, 0.62), (0.045, 0.72)]
                bal = lathe(prof, seg=8)
                bal.apply_translation((x + sx * w / 2, sill + 0.14, 0.55 + k * (depth - 0.25) / 3))
                B.add(baluster, bal)

    def window(x, sill, h, state="closed", balcony=False, w=1.08, balcony_w=2.0, balcony_depth=0.62):
        cy = sill + h / 2
        bx(trim, x, cy, 0.5, w + 0.3, h + 0.32, 0.14)       # elaborate white surround
        bx(trim, x, sill - 0.06, 0.58, w + 0.58, 0.12, 0.3)  # sill
        bx(trim, x, sill + h + 0.3, 0.56, w + 0.58, 0.18, 0.24)  # lintel
        ped = box(w + 0.3, 0.09, 0.2, (x, sill + h + 0.48, 0.54))
        B.add(trim, ped)
        bx(dark, x, cy, 0.54, w, h, 0.1)
        if state == "glass":          # white-framed glass, no shutters (centre/north bays)
            bx(glass, x, cy, 0.6, w - 0.12, h - 0.12, 0.04)
            for fx in (-w / 2 + 0.04, 0.0, w / 2 - 0.04):
                bx(trim, x + fx, cy, 0.62, 0.06, h - 0.04, 0.05)
            bx(trim, x, cy, 0.62, w, 0.06, 0.05)
        elif state == "open":
            bx(glass, x, cy, 0.6, w - 0.12, h - 0.12, 0.04)
            for fx in (-w / 2 + 0.04, 0.0, w / 2 - 0.04):
                bx(trim, x + fx, cy, 0.62, 0.06, h - 0.04, 0.05)
            bx(trim, x, cy, 0.62, w, 0.06, 0.05)
            shutter_panel(x - w / 2 - 0.28, cy, 0.52, h)
            shutter_panel(x + w / 2 + 0.28, cy, 0.52, h)
        elif state == "half":
            bx(glass, x - w / 4, cy, 0.6, w / 2 - 0.06, h - 0.12, 0.04)
            shutter_panel(x + w / 4, cy, w / 2, h)
            shutter_panel(x - w / 2 - 0.28, cy, 0.52, h)
        else:
            shutter_panel(x - w / 4, cy, w / 2, h)
            shutter_panel(x + w / 4, cy, w / 2, h)
        if balcony:
            balustrade(x, sill, w=balcony_w, depth=balcony_depth)

    # 5 bays x 2 upper floors across the whole front (bank + bar), symmetric:
    # noble: plain/open - arched - plain/glass with balcony - arched - plain/glass
    # upper: closed - balcony (VENDESI) - closed - balcony - closed
    noble_states = ("open", "arch", "glass", "arch", "glass")
    upper_states = ("closed", "half", "closed", "half", "closed")
    for i, x in enumerate(BAYS_X):
        if noble_states[i] != "arch":
            window(x, NOBLE[0], NOBLE[1], noble_states[i], balcony=(i == 2), w=1.08,
                   balcony_w=2.2, balcony_depth=0.7)
        window(x, UPPER[0], UPPER[1], upper_states[i], balcony=(i in (1, 3)), w=0.98,
               balcony_w=1.8, balcony_depth=0.55)

    def arched_window(cx):
        """Arched piano-nobile window with colonnettes (bays 2 and 4)."""
        sill, h = NOBLE
        bx(trim, cx, sill + h / 2 - 0.3, 0.5, 1.75, h - 0.4, 0.14)
        bx(dark, cx, sill + 1.05, 0.54, 1.25, 2.1, 0.1)
        bx(glass, cx, sill + 1.05, 0.6, 1.1, 1.98, 0.04)
        for fx in (-0.37, 0.0, 0.37):
            bx(trim, cx + fx, sill + 1.05, 0.63, 0.06, 2.0, 0.05)
        arc_pts = [(cx + 0.72 * math.cos(a), sill + 2.1 + 0.72 * math.sin(a), 0.62)
                   for a in np.linspace(0, math.pi, 17)]
        B.add(trim, tube(arc_pts, 0.11, 8))                     # arch moulding
        lun = disc(0.6, 0.05, (0, 0, 0), seg=24)               # lunette with brown shutter
        lun.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        lun.apply_translation((cx, sill + 2.1, 0.58))
        B.add(shutter, lun)
        bx(facade, cx, sill + 1.8, 0.6, 1.35, 0.65, 0.06)       # mask lower half of the disc
        bx(glass, cx, sill + 1.8, 0.62, 1.1, 0.62, 0.04)
        for sx in (-0.78, 0.78):                                # colonnettes with capitals
            col = lathe([(0.09, 0), (0.07, 0.12), (0.055, 0.4), (0.055, 2.1), (0.09, 2.3), (0.11, 2.42)], seg=12)
            col.apply_translation((cx + sx, sill, 0.68))
            B.add(trim, col)
        balustrade(cx, sill, w=1.9, depth=0.38)  # Juliet balustrade, as in the video

    arched_window(BAYS_X[1])
    arched_window(BAYS_X[3])
    # VENDESI banner on the bay-2 upper balcony, no phone numbers (privacy)
    vx = BAYS_X[1]
    quad("nap_vendesi", (vx - 0.85, UPPER[0] + 0.25, 1.32), (vx + 0.85, UPPER[0] + 0.25, 1.32),
         (vx + 0.85, UPPER[0] + 0.9, 1.32), (vx - 0.85, UPPER[0] + 0.9, 1.32))

    # ============================================================ ground floor arches
    def arch_opening(x, w=1.7, h=3.6, door=True):
        bx(ground_dark, x, h / 2, 0.52, w + 0.36, h, 0.14)
        bx(dark, x, (h - w / 2) / 2, 0.56, w, h - w / 2, 0.1)
        top = disc(w / 2, 0.08, (0,0,0), seg=24)
        top.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        top.apply_translation((x, h - w / 2, 0.56))
        B.add(dark, top)
        arc = [(x + (w / 2 + 0.12) * math.cos(a), h - w / 2 + (w / 2 + 0.12) * math.sin(a), 0.62)
               for a in np.linspace(0, math.pi, 15)]
        B.add(ground_stone, tube(arc, 0.1, 8))
        bx(trim, x, h + 0.08, 0.62, 0.24, 0.42, 0.16)       # keystone
        # wrought-iron lunette: radial bars + scroll circles
        for a in np.linspace(0.15, math.pi - 0.15, 7):
            B.add(iron, tube([(x, h - w / 2, 0.63),
                              (x + (w / 2 - 0.05) * math.cos(a), h - w / 2 + (w / 2 - 0.05) * math.sin(a), 0.63)],
                             0.014, 5))
        for dx in (-w / 4, w / 4):
            ring = trimesh.creation.torus(0.13, 0.015, major_sections=16, minor_sections=5)
            ring.apply_translation((x + dx, h - w / 2 + 0.22, 0.63))
            B.add(iron, ring)
        if door:
            bx(glass, x, 1.35, 0.6, w - 0.24, 2.7, 0.05)
            bx(iron, x, 1.35, 0.63, 0.06, 2.7, 0.05)
            bx(iron, x, 2.72, 0.63, w - 0.2, 0.07, 0.05)
        else:
            bx(glass, x, 1.6, 0.6, w - 0.24, 2.2, 0.05)
            bx(ground_stone, x, 0.4, 0.6, w - 0.1, 0.8, 0.08)

    for x in BAYS_X[2:]:                                    # bar arches under bays 3-5
        arch_opening(x, door=(x in (BAYS_X[2], BAYS_X[3])))
    # relief panel with garland near the north corner (1.13)
    bx(ground_dark, -15.85, 3.9, 0.58, 1.1, 0.7, 0.08)
    gar = trimesh.creation.torus(0.3, 0.045, major_sections=20, minor_sections=6)
    gar.apply_scale((1.35, 0.75, 1.0)); gar.apply_translation((-15.85, 3.9, 0.64))
    B.add(ground_stone, gar)

    # bank ground floor: entrance, ATM arch with white awning, sign, mailboxes (2.2-2.5, 2.8)
    bx(dark, -36.89, 1.55, 0.56, 1.7, 3.1, 0.12)             # glazed entrance, off-centre
    bx(glass, -36.89, 1.55, 0.62, 1.5, 2.95, 0.05)
    bx(iron, -36.89, 1.55, 0.65, 0.07, 2.95, 0.05)
    bx(alu, -36.54, 1.05, 0.7, 0.04, 0.5, 0.04)             # handle
    bx(trim, -36.89, 3.25, 0.58, 2.0, 0.22, 0.2)
    bx(trim, -38.15, 1.6, 0.6, 0.55, 0.4, 0.05)             # small plaque
    quad("nap_bank_sign", (-38.6, 3.88, 0.66), (-31.8, 3.88, 0.66),
         (-31.8, 4.3, 0.66), (-38.6, 4.3, 0.66))
    arch_opening(-32.07, w=1.45, h=3.5, door=False)          # ATM arch
    bx(alu, -32.07, 1.25, 0.66, 0.75, 1.5, 0.14)             # ATM machine
    bx(dark, -32.07, 1.55, 0.74, 0.5, 0.4, 0.03)             # screen
    bx(iron, -32.07, 1.05, 0.74, 0.42, 0.08, 0.03)
    awn = box(1.5, 0.05, 0.85, (-32.07, 2.62, 0.95))         # white awning over the ATM
    awn.apply_transform(trimesh.transformations.rotation_matrix(0.5, [1, 0, 0], [-32.07, 2.62, 0.95]))
    B.add(white_cab, awn)
    for k in range(3):                                      # 3 green mailboxes
        bx(green_box, -38.6 + k * 0.42, 2.0, 0.62, 0.36, 0.48, 0.14)
        bx(trim, -38.6 + k * 0.42, 2.12, 0.7, 0.2, 0.1, 0.02)

    # ============================================================ Via Porcile side (3.x)
    def side_window(z, sill, h, state="closed"):
        # on the slanted Via Porcile wall plane (porcile_wall_x), rotated to it
        cy = sill + h / 2
        wx = porcile_wall_x(z)
        rbx(trim, wx + 0.1, cy, z, 0.14, h + 0.32, 1.3)
        rbx(dark, wx + 0.14, cy, z, 0.1, h, 0.95)
        if state == "open":
            rbx(glass, wx + 0.18, cy, z, 0.05, h - 0.1, 1.0)
        for dz in (-0.29, 0.29):
            # shutter leaves on the side wall (slats as thin boxes)
            rbx(shutter, wx + 0.2 + PORCILE_SLOPE * dz, cy, z + dz, 0.05, h, 0.56)
            for k in range(9):
                rbx(shutter_d, wx + 0.24 + PORCILE_SLOPE * dz,
                    sill + 0.25 + k * (h - 0.5) / 8, z + dz, 0.03, 0.05, 0.48)
        rbx(trim, wx + 0.18, sill - 0.06, z, 0.3, 0.12, 1.7)

    for z in (-3.0, -7.6, -12.2):                           # 3 + 3 windows, near-blind side
        side_window(z, NOBLE[0], 3.2, "closed")
        side_window(z, UPPER[0], 2.4, "half")
    for z, door in ((-3.0, True), (-7.6, False), (-12.2, False)):  # ground arches on the side
        wx = porcile_wall_x(z)
        rbx(ground_dark, wx + 0.12, 1.8, z, 0.14, 3.6, 1.7)
        rbx(glass if door else dark, wx + 0.18, 1.45, z, 0.08, 2.9, 1.3)
        arc = [(wx + 0.2 + PORCILE_SLOPE * 0.8 * math.cos(a),
                2.9 + 0.8 * math.sin(a), z + 0.8 * math.cos(a))
               for a in np.linspace(0, math.pi, 13)]
        B.add(ground_stone, tube(arc, 0.09, 7))
        rbx(trim, wx + 0.2, 3.85, z, 0.16, 0.4, 0.22)
    # south side (Via Garibaldi, the LEFT wall facing the front): same
    # quality as the facade and the Porcile side (owner 2026-12-12: right
    # wall and facade very good, left wall to fix -- in game it read as a
    # washed-out blank wall: windows shorter than the facade floors, plain
    # surrounds, no pilasters, dentils or lanterns). Windows now match the
    # facade floors exactly (sill and height), with the same elaborate
    # white surround, lintel and pediment, real louvered shutter panels,
    # rusticated pilasters between the bays, dentils under the cornice and
    # ground arches with iron lunettes like the front.
    def south_shutter_panel(cz, cy, w, h):
        # on the slanted Via Garibaldi wall plane, rotated to it
        x = garibaldi_wall_x(cz) - 0.32
        rbx(shutter, garibaldi_wall_x(cz - w / 2 + 0.035) - 0.32, cy, cz - w / 2 + 0.035, 0.045, h, 0.07, GARIBALDI_ANGLE)
        rbx(shutter, garibaldi_wall_x(cz + w / 2 - 0.035) - 0.32, cy, cz + w / 2 - 0.035, 0.045, h, 0.07, GARIBALDI_ANGLE)
        for ry in (cy - h / 2 + 0.06, cy, cy + h / 2 - 0.06):
            rbx(shutter, x, ry, cz, 0.045, 0.12, w, GARIBALDI_ANGLE)
        for field in (-1, 1):
            y0, y1 = cy + field * 0.08, cy + field * (h / 2 - 0.14)
            n = max(6, int(abs(y1 - y0) / 0.075))
            for k in range(n):
                y = y0 + (y1 - y0) * (k + 0.5) / n
                slat = box(0.055, 0.016, w - 0.1, (x, y, cz))
                slat.apply_transform(trimesh.transformations.rotation_matrix(0.85, [0, 0, 1], [x, y, cz]))
                slat.apply_transform(trimesh.transformations.rotation_matrix(GARIBALDI_ANGLE, [0, 1, 0], [x, y, cz]))
                B.add(shutter_d if k % 2 else shutter, slat)

    def south_window(z, sill, h, state="closed", w=1.08):
        cy = sill + h / 2
        wx = garibaldi_wall_x(z)
        rbx(trim, wx - 0.12, cy, z, 0.16, h + 0.32, w + 0.3, GARIBALDI_ANGLE)  # white surround
        rbx(trim, wx - 0.2, sill - 0.06, z, 0.32, 0.12, w + 0.58, GARIBALDI_ANGLE)  # sill
        rbx(trim, wx - 0.18, sill + h + 0.3, z, 0.26, 0.18, w + 0.58, GARIBALDI_ANGLE)  # lintel
        rbx(trim, wx - 0.16, sill + h + 0.48, z, 0.22, 0.09, w + 0.3, GARIBALDI_ANGLE)  # pediment
        for dz in (-w / 2 + 0.12, w / 2 - 0.12):              # sill corbels
            rbx(trim, garibaldi_wall_x(z + dz) - 0.16, sill - 0.24, z + dz, 0.24, 0.24, 0.16, GARIBALDI_ANGLE)
        rbx(dark, wx - 0.18, cy, z, 0.1, h, w, GARIBALDI_ANGLE)
        if state in ("glass", "open", "half"):
            rbx(glass, wx - 0.25, cy, z, 0.04, h - 0.12, w - 0.12, GARIBALDI_ANGLE)
            for dz in (-w / 2 + 0.04, 0.0, w / 2 - 0.04):
                rbx(trim, garibaldi_wall_x(z + dz) - 0.27, cy, z + dz, 0.05, h - 0.04, 0.06, GARIBALDI_ANGLE)
            rbx(trim, wx - 0.27, cy, z, 0.05, 0.06, w, GARIBALDI_ANGLE)
        if state == "open":
            south_shutter_panel(z - w / 2 - 0.28, cy, 0.52, h)
            south_shutter_panel(z + w / 2 + 0.28, cy, 0.52, h)
        elif state == "half":
            south_shutter_panel(z + w / 4, cy, w / 2, h)
            south_shutter_panel(z - w / 2 - 0.28, cy, 0.52, h)
        elif state == "closed":
            south_shutter_panel(z - w / 4, cy, w / 2, h)
            south_shutter_panel(z + w / 4, cy, w / 2, h)

    for z, noble_state, upper_state in ((-3.0, "open", "half"), (-7.6, "glass", "closed"),
                                        (-12.2, "closed", "half")):
        south_window(z, NOBLE[0], NOBLE[1], noble_state, w=1.08)
        south_window(z, UPPER[0], UPPER[1], upper_state, w=0.98)
    # white rusticated pilasters between the south bays, full upper height,
    # and dentils under the cornice, matching the front
    for pz in (-0.15, -5.3, -9.9, -14.9):
        for k in range(13):
            rbx(trim, garibaldi_wall_x(pz) - 0.12, GROUND_H + 0.42 + k * 0.82, pz, 0.18, 0.74, 0.5, GARIBALDI_ANGLE)
    for k in range(52):
        dz = 0.25 - k * 0.3
        rbx(trim, garibaldi_wall_x(dz) - 0.18, EAVE - 0.52, dz, 0.34, 0.26, 0.15, GARIBALDI_ANGLE)
    # ground arches with wrought-iron lunettes, like the front
    for z, door in ((-3.0, True), (-7.6, False), (-12.2, False)):
        w, h = 1.7, 3.6
        wx = garibaldi_wall_x(z)
        rbx(ground_dark, wx - 0.12, h / 2, z, 0.16, h, w + 0.36, GARIBALDI_ANGLE)
        rbx(dark, wx - 0.18, (h - w / 2) / 2, z, 0.1, h - w / 2, w, GARIBALDI_ANGLE)
        top = disc(w / 2, 0.08, (0, 0, 0), seg=24)
        top.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [0, 0, 1]))
        top.apply_transform(trimesh.transformations.rotation_matrix(GARIBALDI_ANGLE, [0, 1, 0]))
        top.apply_translation((wx - 0.18, h - w / 2, z))
        B.add(dark, top)
        arc = [(garibaldi_wall_x(z + (w / 2 + 0.12) * math.cos(a)) - 0.25,
                h - w / 2 + (w / 2 + 0.12) * math.sin(a), z + (w / 2 + 0.12) * math.cos(a))
               for a in np.linspace(0, math.pi, 15)]
        B.add(ground_stone, tube(arc, 0.1, 8))
        rbx(trim, wx - 0.25, h + 0.08, z, 0.16, 0.42, 0.24, GARIBALDI_ANGLE)  # keystone
        for a in np.linspace(0.15, math.pi - 0.15, 7):        # radial lunette bars
            ez = z + (w / 2 - 0.05) * math.cos(a)
            B.add(iron, tube([(wx - 0.26, h - w / 2, z),
                              (garibaldi_wall_x(ez) - 0.26, h - w / 2 + (w / 2 - 0.05) * math.sin(a),
                               ez)], 0.014, 5))
        for dz in (-w / 4, w / 4):                            # scroll circles
            ring = trimesh.creation.torus(0.13, 0.015, major_sections=16, minor_sections=5)
            ring.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2 + GARIBALDI_ANGLE, [0, 1, 0]))
            ring.apply_translation((garibaldi_wall_x(z + dz) - 0.26, h - w / 2 + 0.22, z + dz))
            B.add(iron, ring)
        if door:
            rbx(glass, wx - 0.24, 1.35, z, 0.05, 2.7, w - 0.24, GARIBALDI_ANGLE)
            rbx(iron, wx - 0.27, 1.35, z, 0.05, 2.7, 0.06, GARIBALDI_ANGLE)
            rbx(iron, wx - 0.27, 2.72, z, 0.05, 0.07, w - 0.2, GARIBALDI_ANGLE)
        else:
            rbx(glass, wx - 0.24, 1.6, z, 0.05, 2.2, w - 0.24, GARIBALDI_ANGLE)
            rbx(ground_stone, wx - 0.24, 0.4, z, 0.08, 0.8, w - 0.1, GARIBALDI_ANGLE)

    def wall_lantern(x, y, z, yaw):
        """Wrought-iron bracket lantern; yaw rotates the arm direction in plan."""
        dx, dz = math.sin(yaw), math.cos(yaw)
        B.add(iron, tube([(x, y, z), (x + dx * 0.55, y + 0.28, z + dz * 0.55),
                          (x + dx * 0.85, y + 0.3, z + dz * 0.85)], 0.02, 6))
        B.add(iron, tube([(x, y - 0.55, z), (x + dx * 0.5, y + 0.18, z + dz * 0.5)], 0.012, 5))
        lx, lz = x + dx * 0.85, z + dz * 0.85
        cap = lathe([(0.02, 0.22), (0.2, 0.05), (0.23, 0.0)], seg=12, cap_top=False, cap_bottom=False)
        cap.apply_translation((lx, y + 0.02, lz)); B.add(iron, cap)
        lamp = trimesh.creation.icosphere(subdivisions=1, radius=0.11)
        lamp.apply_translation((lx, y - 0.12, lz)); B.add(bulb, lamp)
        return [lx, y - 0.12, lz]

    lights = [wall_lantern(-38.9, 3.9, 0.55, 0.0),          # bank corner (2.9)
              wall_lantern(-15.5, 3.9, 0.55, 0.0),
              wall_lantern(porcile_wall_x(-1.2) + 0.1, 3.9, -1.2, math.pi / 2 + PORCILE_ANGLE),  # Porcile side x2 (3.2)
              wall_lantern(porcile_wall_x(-7.5) + 0.1, 3.9, -7.5, math.pi / 2 + PORCILE_ANGLE),
              wall_lantern(garibaldi_wall_x(-1.2) - 0.1, 3.9, -1.2, -math.pi / 2 + GARIBALDI_ANGLE),
              wall_lantern(garibaldi_wall_x(-7.5) - 0.1, 3.9, -7.5, -math.pi / 2 + GARIBALDI_ANGLE)]
    # cables along front and sides (3.5)
    B.add(iron, tube([(-39.2, 4.85, 0.62), (-27.0, 4.72, 0.62), (-15.3, 4.85, 0.62)], 0.012, 5))
    B.add(iron, tube([(porcile_wall_x(0.3) + 0.2, 4.85, 0.3), (porcile_wall_x(-6.0) + 0.2, 4.7, -6.0), (porcile_wall_x(-12.8) + 0.2, 4.85, -12.8)], 0.012, 5))
    B.add(iron, tube([(garibaldi_wall_x(0.3) - 0.25, 4.85, 0.3), (garibaldi_wall_x(-6.0) - 0.25, 4.7, -6.0), (garibaldi_wall_x(-12.8) - 0.25, 4.85, -12.8)], 0.012, 5))
    # bins + pots at the Porcile corner (menu panel removed, owner 2026-12-12)
    # dehors furniture is editable in the game's object editor (#310): every
    # chair/table/planter/bollard/chain is its own edit__ node, not merged
    for i, (bx_, bz, col) in enumerate(((porcile_wall_x(-0.6) + 0.55, -0.6, green_box), (porcile_wall_x(-1.5) + 0.55, -1.5, iron))):
        with B.editable(f'cestino_porcile_{i}', 'bin_cast_iron', bx_, SLAB, bz):
            bin_ = lathe([(0.3, 0), (0.34, 0.1), (0.32, 0.95), (0.36, 1.05)], seg=14)
            bin_.apply_translation((bx_, SLAB, bz)); B.add(col, bin_)
    for i, pz in enumerate((-3.6, -8.6)):
        with B.editable(f'vaso_porcile_{i}', 'pot_topiary', porcile_wall_x(pz) + 0.55, SLAB, pz):
            pot = lathe([(0.0, 0), (0.26, 0), (0.32, 0.55), (0.0, 0.55)], seg=14)
            pot.apply_translation((porcile_wall_x(pz) + 0.55, SLAB, pz)); B.add(grey_pot, pot)
            P.leaf_cards(B, porcile_wall_x(pz) + 0.55, SLAB + 0.95, pz, 0.42, 0.4, 0.42, 90, 0.3, int(-pz * 10))

    # ============================================================ dehors (4.x)
    def chair(x, z, yaw):
        """Mesh chair, aluminium frame, wooden armrests (4.3). Faces -z before yaw."""
        c, s = math.cos(yaw), math.sin(yaw)

        def T(px, py, pz):
            return (x + px * c + pz * s, SLAB + py, z - px * s + pz * c)
        for sx in (-0.23, 0.23):
            B.add(alu, tube([T(sx, 0, -0.22), T(sx, 0.45, -0.2)], 0.015, 6))
            B.add(alu, tube([T(sx, 0, 0.24), T(sx, 0.45, 0.2), T(sx, 0.9, 0.31)], 0.015, 6))
            arm = box(0.07, 0.03, 0.42)
            arm.apply_transform(trimesh.transformations.rotation_matrix(yaw, [0, 1, 0]))
            arm.apply_translation(T(sx, 0.65, -0.02)); B.add(wood, arm)
        seat = box(0.46, 0.02, 0.44)
        seat.apply_transform(trimesh.transformations.rotation_matrix(yaw, [0, 1, 0]))
        seat.apply_translation(T(0, 0.45, 0)); B.add(mesh_grey, seat)
        back = box(0.46, 0.44, 0.02)
        back.apply_transform(trimesh.transformations.rotation_matrix(-0.18, [1, 0, 0]))
        back.apply_transform(trimesh.transformations.rotation_matrix(yaw, [0, 1, 0]))
        back.apply_translation(T(0, 0.68, 0.27)); B.add(mesh_grey, back)

    def round_table(x, z):
        top = disc(0.4, 0.035, (x, SLAB + 0.74, z), seg=26)   # Ø0.8 light-wood top (4.2)
        B.add(wood, top)
        B.add(iron, tube([(x, SLAB + 0.02, z), (x, SLAB + 0.72, z)], 0.035, 8))
        B.add(iron, disc(0.26, 0.03, (x, SLAB + 0.015, z), seg=18))
        ash = lathe([(0.02, 0), (0.07, 0.01), (0.08, 0.045)], seg=12)
        ash.apply_translation((x + 0.14, SLAB + 0.76, z + 0.1)); B.add(alu, ash)

    for ui, (ux, uz) in enumerate(UMBRELLAS):               # 6 taupe umbrellas, two rows (4.1)
        with B.editable(f'ombrellone_{ui}', 'parasol_square_dark', ux, SLAB, uz):
            P.place(B, library.parasol_square_dark(), ux, uz, 0.0, y=SLAB)
        for ti, dx in enumerate((-0.95, 0.95)):
            with B.editable(f'tavolo_{ui}_{ti}', 'tavolo_napoleone', ux + dx, SLAB, uz):
                round_table(ux + dx, uz)
            for k, (cx_, cz_, yaw) in enumerate(((0, -0.72, math.pi), (0, 0.72, 0.0),
                                                 (-0.68, 0, -math.pi / 2), (0.68, 0, math.pi / 2))):
                if (dx < 0 and k == 3) or (dx > 0 and k == 2):
                    continue
                with B.editable(f'sedia_{ui}_{ti}_{k}', 'sedia_napoleone', ux + dx + cx_, SLAB, uz + cz_, yaw=yaw):
                    chair(ux + dx + cx_, uz + cz_, yaw)
    # banner screens + tall grey hedge planters on the harbour side (4.4-4.5)
    for i, bx_ in enumerate((-29.6, -26.2, -19.4, -16.2)):
        with B.editable(f'banner_{i}', 'banner_screen_napoleone', bx_, SLAB, 9.7):
            P.place(B, library.banner_screen_napoleone(), bx_, 9.7, 0.0, y=SLAB)
    # the three southernmost harbour-side hedge planters (x -37.9/-34.5/-31.1) were removed
    # on the owner's circled screenshot 2026-12-12; the main dehors hedge row stays
    for i, bx_ in enumerate((-27.9, -24.5, -21.1, -17.7)):
        with B.editable(f'fioriera_est_{i}', 'planter_hedge', bx_, SLAB, 9.7):
            bx(grey_pot, bx_, SLAB + 0.32, 9.7, 1.7, 0.64, 0.5)
            bx(soil, bx_, SLAB + 0.66, 9.7, 1.6, 0.05, 0.42)
            P.leaf_cards(B, bx_, SLAB + 1.15, 9.7, 0.85, 0.45, 0.3, 170, 0.34, int(-bx_ * 7))
    # hedge planters ALSO on the LEFT/south side of the bar dehors (owner
    # 2026-12-12, video frames: the grey hedge row encloses the south end of
    # the dehors too, entrance gap kept at the south-east corner)
    for i, pz in enumerate((2.0, 4.2, 6.4)):
        with B.editable(f'fioriera_sud_{i}', 'planter_hedge', -30.4, SLAB, pz):
            bx(grey_pot, -30.4, SLAB + 0.32, pz, 0.5, 0.64, 1.7)
            bx(soil, -30.4, SLAB + 0.66, pz, 0.42, 0.05, 1.6)
            P.leaf_cards(B, -30.4, SLAB + 1.15, pz, 0.3, 0.45, 0.85, 170, 0.34, int(pz * 11))
    # white wicker low planters along the north side (4.5), tall grey square pots (4.6)
    # centred x=-15.0 so planter + hedge sit fully on the sidewalk, whose
    # north edge now runs on the palazzo corner line x=-14.07 east to the
    # crossing (owner 2026-12-13: extend it, bushes on the sidewalk, "ancora
    # piu lungo, in modo che arrivi all'incrocio")
    for i, pz in enumerate((2.2, 4.4, 6.6, 8.8)):
        with B.editable(f'fioriera_nord_{i}', 'planter_hedge', -15.0, SLAB, pz):
            bx(white_wicker, -15.0, SLAB + 0.26, pz, 0.55, 0.52, 1.9)
            P.leaf_cards(B, -15.0, SLAB + 0.85, pz, 0.3, 0.35, 0.9, 130, 0.32, int(pz * 13))
    for i, (px, pz) in enumerate(((-30.1, 9.3), (-15.6, 9.3), (-30.1, 1.6))):
        with B.editable(f'vaso_alto_{i}', 'pot_topiary', px, SLAB, pz):
            bx(grey_pot, px, SLAB + 0.42, pz, 0.62, 0.84, 0.62)
            P.leaf_cards(B, px, SLAB + 1.45, pz, 0.5, 0.55, 0.5, 150, 0.34, int(-px * 3 + pz))
    # 2 white cabinets + service counter + wreath against the facade (4.7-4.8)
    for i, cx_ in enumerate((-29.3, -27.7)):
        with B.editable(f'armadio_{i}', 'armadio', cx_, SLAB, 1.05):
            bx(white_cab, cx_, SLAB + 1.05, 1.05, 1.45, 2.1, 0.55)
            for dx in (-0.36, 0.36):
                bx(glass, cx_ + dx, SLAB + 1.35, 1.34, 0.6, 1.3, 0.03)
                bx(white_cab, cx_ + dx, SLAB + 0.45, 1.34, 0.6, 0.55, 0.03)
    with B.editable('bancone', 'bancone', -25.9, SLAB, 1.3):
        bx(dark, -25.9, SLAB + 0.55, 1.3, 1.9, 1.1, 0.7)    # service counter
        bx(wood, -25.9, SLAB + 1.13, 1.3, 2.0, 0.06, 0.8)
    wreath = trimesh.creation.torus(0.3, 0.07, major_sections=18, minor_sections=7)
    wreath.apply_translation((-26.9, 2.9, 0.66)); B.add(M("nap_wreath", "#3d5c33", 0.95), wreath)
    # menu boards removed (owner 2026-12-12)

    # ============================================================ context east (5.x)
    # asphalt parking bay in front of the bank (5.4-5.5): the original Corso Cavour
    # asphalt stays exactly as it was, ONLY the white stall stripes are painted on it
    # (owner 2026-12-12: no cobbles/setts and no flat grey skin under the scooters).
    # No ground_cut over the bay either, so the hero asphalt surface (asfalto.jpg in
    # the paving shader, following the DTM) is what shows. That mesh undulates
    # (measured on the published piazza ground, 2026-12-12: absolute y 0.95-1.08
    # along the bay, worst near local x -32..-30), and flat stripes at one height
    # were partly buried (owner screenshot). So each stripe is built in short
    # segments draped over the measured asphalt profile: segment top = measured
    # maximum asphalt height at that x + 4 cm, converted to local y (model origin
    # y 1.223), sides dropping 6 cm into the asphalt. No floating slab, and the
    # full stripe length stays visible.
    # Scooter stalls are angled and short (owner 2026-12-12): diagonal herringbone
    # stripes 2.3 m long at 40 degrees to the kerb normal, 1.4 m apart along the
    # SLANTED kerb (parallel to the median, partenope.kerb_z), back line parallel
    # to it, so the bay takes far less depth than car stalls; the parked scooters
    # and motorcycles (TWO_WHEELERS, the game's drivable ones) stand at the same angle in their stalls.
    def prism(mat, pts, y0, y1, tile):
        m = trimesh.creation.extrude_polygon(Polygon([(x, -z) for x, z in pts]), y1 - y0)
        m.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
        m.apply_translation((0, y0, 0))
        B.add(mat, P.planar_uv(m, tile))

    stall = stall_dir()
    stall_side = (-stall[1], stall[0])
    # measured maximum hero-asphalt height (absolute y) every 2 m along the bay
    ASPHALT_MAX = [(-40, 1.022), (-38, 1.004), (-36, 1.007), (-34, 1.025),
                   (-32, 1.071), (-30, 1.077), (-28, 1.031), (-26, 1.041),
                   (-24, 1.001), (-22, 1.003), (-20, 1.016), (-18, 1.028),
                   (-16, 1.016), (-14, 0.993)]

    def stripe_top(x):
        for (x0, y0), (x1, y1) in zip(ASPHALT_MAX, ASPHALT_MAX[1:]):
            if x0 <= x <= x1:
                return y0 + (y1 - y0) * (x - x0) / (x1 - x0) + 0.04 - 1.223
        return ASPHALT_MAX[0][1] + 0.04 - 1.223 if x < ASPHALT_MAX[0][0] \
            else ASPHALT_MAX[-1][1] + 0.04 - 1.223

    for k in range(17):
        sx = -39.5 + k * 1.4
        cx, cz = sx + stall[0] * 1.15, P.kerb_z(sx) + 0.35 + stall[1] * 1.15
        for seg in range(5):                    # draped segments along the stripe
            b0, b1 = -1.15 + seg * 0.46, -1.15 + (seg + 1) * 0.46
            pts = [(cx + a * 0.06 * stall_side[0] + b * stall[0],
                    cz + a * 0.06 * stall_side[1] + b * stall[1])
                   for a, b in ((-1, b0), (1, b0), (1, b1), (-1, b1))]
            top = max(stripe_top(px) for px, _ in pts)
            prism(stripe_white, pts, top - 0.06, top, 1.0)
    for k in range(18):                         # back line, draped the same way
        x0, x1 = -39.3 + k * 1.38, -39.3 + (k + 1) * 1.38
        pts = [(x0, P.kerb_z(x0) + 0.29), (x1, P.kerb_z(x1) + 0.29),
               (x1, P.kerb_z(x1) + 0.41), (x0, P.kerb_z(x0) + 0.41)]
        top = max(stripe_top(px) for px, _ in pts)
        prism(stripe_white, pts, top - 0.06, top, 1.0)

    # 2.50 m height-limit sign (5.9) at the LEFT corner of the building
    # (south/Garibaldi harbour corner, on the sidewalk; owner 2026-12-12)
    sign_x, sign_z = -38.7, P.kerb_z(-38.7) - 1.0
    with B.editable('cartello_altezza', 'sign_height', sign_x, SLAB, sign_z):
        B.add(alu, tube([(sign_x, SLAB, sign_z), (sign_x, 2.9, sign_z)], 0.035, 8))
        quad("nap_height_sign", (sign_x - 0.42, 2.15, sign_z + 0.02), (sign_x + 0.42, 2.15, sign_z + 0.02),
             (sign_x + 0.42, 2.99, sign_z + 0.02), (sign_x - 0.42, 2.99, sign_z + 0.02))
    # bench between the 2nd and 3rd big ficus from the left (trees x -37/-31/-25/-19,
    # midpoint -28.0), on the trunk line z 13.4 facing the sea, same type as the
    # spartitraffico benches (owner 2026-12-12)
    with B.editable('panchina', 'bench_stone_block', -28.0, SLAB, 13.4):
        P.place(B, library.bench_stone_block(), -28.0, 13.4, 0.0, y=SLAB)
    for i, px in enumerate((-34.2, -28.2)):                  # round light planters (5.11)
        pz = P.kerb_z(px) - 0.85
        with B.editable(f'fioriera_tonda_{i}', 'planter_round_palm', px, SLAB, pz):
            pot = lathe([(0.0, 0), (0.42, 0), (0.5, 0.55), (0.44, 0.62), (0.0, 0.62)], seg=18)
            pot.apply_translation((px, SLAB, pz)); B.add(white_wicker, pot)
            P.leaf_cards(B, px, SLAB + 0.85, pz, 0.4, 0.28, 0.4, 80, 0.28, int(-px))
    for i, (lx, lz) in enumerate(zip(LAMP_X, LAMP_Z)):      # ornate double-bell lamps (5.6), sidewalk corners
        with B.editable(f'lampione_{i}', 'lamp_double_bell_grey', lx, SLAB, lz):
            P.place(B, library.lamp_double_bell_grey(), lx, lz, 0.0, y=SLAB)
    # chain bollards along the slanted pavement edge in front of the bank (5.7)
    bollards = list(np.arange(-39.0, -14.9, 3.0))
    for i, bx_ in enumerate(bollards):
        with B.editable(f'paletto_{i}', 'bollard_chain_grey', float(bx_), SLAB, P.kerb_z(float(bx_)) - 0.45):
            P.place(B, library.bollard_chain_grey(), float(bx_), P.kerb_z(float(bx_)) - 0.45, 0.0, y=SLAB)
    for i, (a, b) in enumerate(zip(bollards, bollards[1:])):
        # each chain span is its own editable object (#310), origin at its
        # midpoint, yaw along the span so the editor collider is one segment
        mx, mz = float((a + b) / 2), P.kerb_z(float((a + b) / 2)) - 0.45
        yaw = math.atan2(-(P.kerb_z(float(b)) - P.kerb_z(float(a))), float(b - a))
        with B.editable(f'catena_{i}', 'catena', mx, SLAB, mz, yaw=yaw):
            pts = [(float(a + (b - a) * t / 8), SLAB + 0.7 - 0.16 * math.sin(math.pi * t / 8),
                    P.kerb_z(float(a + (b - a) * t / 8)) - 0.45)
                   for t in range(9)]
            B.add(iron, tube(pts, 0.014, 5))

    # bicycles removed (owner 2026-12-12)
    B._lights = lights
    return B


def _parking_floors():
    """Stepped floor rectangles approximating the slanted parking bay."""
    floors, x = [], PARKING_X[0]
    while x < PARKING_X[1] - 1e-9:
        xn = min(PARKING_X[1], x + 2.2)
        z0 = P.kerb_z((x + xn) / 2)
        floors.append({"floor": [round(x, 2), round(z0, 2), round(xn, 2),
                                 round(z0 + PARKING_DEPTH, 2)], "h": -0.24})
        x = xn
    return floors


META = {
    "name": "Bar Napoleone and Intesa Sanpaolo bank palazzo, lungomare, with dehors",
    "x": 3429.2, "z": -721.0, "yaw": 1.23,
    "replaces": ["osmw1571752618~2"],
    "hide": [[-40.2, -16.8, -13.4, 2.4]],   # front palazzo only + protruding hero balconies; buildings behind stay
    # no ground_cut: the parking bay east of the slanted kerb keeps the original
    # hero asphalt surface, only the white stall stripes are ours
    "lights": [[-38.9, 3.78, 1.4], [-15.5, 3.78, 1.4], [-13.35, 3.78, -1.2], [-14.2, 3.78, -7.5],
               [-40.6, 3.78, -1.0], [-42.05, 3.78, -7.3]],
    "collide": [
        {"poly": [[-39.3, 0.4], [-14.07, 0.43], [-16.24, -15.88], [-42.98, -15.6]], "top": 17.5},
    ] + _parking_floors(),   # furniture colliders come from the editor (#310): they follow/remove with it
    "sources": [
        {"photo": "survey:video by the repository owner, Bar Napoleone and bank, 2026-12-12",
         "note": "bank Intesa Sanpaolo on the left (south), Bar Napoleone on the right (north), one cream-yellow "
                 "palazzo (#eed49b): 5 bays x 2 upper floors across the whole front (plain-arched-plain centre-arched-plain), arched piano-nobile windows with "
                 "colonnettes, white rusticated pilasters, yellow-ocra balustrade balconies, brown louvered shutters "
                 "(#5d3a28) mixed open/closed, rusticated ground floor (#cbb489) with arched openings and wrought-"
                 "iron lunettes, bank sign and ATM arch with white awning, Via Porcile side near-blind 3+3 windows, "
                 "dehors with 6 taupe square umbrellas in two rows, round light-wood tables, mesh chairs with wooden "
                 "armrests, grey hedge planters, white wicker planters, banner screens, 2 white cabinets, asphalt "
                 "scooter parking with white stall stripes only, 2.50 m height sign at the left corner, chain bollards"},
        {"photo": "ortho:2022 Regione Sardegna orthophoto (client/public/world/ortho/13_2.jpg)",
         "note": "kerb, chain bollards and scooter parking follow the Corso Cavour median slant "
                 "(partenope.kerb_z), not the facade line (owner check 2026-12-12); parking bay "
                 "4.9 m deep from the kerb at constant distance from the median; diagonal short "
                 "stall stripes and scooters on the original asphalt, no grey skin"},
        {"photo": "osm:Corso Cavour, Carloforte, between Via Garibaldi and Via Vittorio Porcile",
         "note": "front line x -39.3..-14.07 in the Partenope model frame (origin 3429.2,-721, yaw 1.23), ""Via Porcile wall on the original slanted line (-14.07,0.43)-(-16.24,-15.88) aligned with the ""Partenope south wall across the street (owner 2026-12-13), Via Garibaldi wall on the slanted line " "(-39.3,0.4)-(-42.79,-14.75) attached to the adjoining building and near-parallel to the Mercato " "Civico wall opposite (owner 2026-12-13); "
                 "pavement, setts and ficus row are the pizzeria_partenope model"},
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
