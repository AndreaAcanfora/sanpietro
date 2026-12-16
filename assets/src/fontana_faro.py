"""The fountain in Piazza Carlo Emanuele III and the Capo Sandalo lighthouse.

Both are built from code, so build_models.py regenerates their GLB files every time the models are
published; model.json next to each GLB is written by this script too and committed with it.

Fountain (assets/models/fontana_piazza): the two-tier stone fountain at the south end of the square,
about 60 m south of the statue, inside its black wrought-iron railing. From the Wikimedia Commons
photo "Caffe alla fontana" (trolvag, CC BY-SA 3.0, July 2012): a round stone basin, a central
pedestal, a wide lower bowl and a smaller upper bowl, with the cafe's round tables, rattan chairs
and square burgundy umbrellas around it on the east and south sides (owner's survey). The basin's
outline and centre are the OpenStreetMap way amenity=fountain (about 3.8 m across); heights are
estimated from the photo against the cafe chairs and the railing (no survey on site).

Lighthouse (assets/models/faro_capo_sandalo): the 1864 stone tower on Capo Sandalo, 30 m with its
lantern and gallery, against the east face of the two-storey keeper's house, with the small cream
auxiliary tower to the north-east. From Wikimedia Commons photos by trolvag (CC BY-SA 3.0),
Roberto1974 (CC BY-SA 3.0) and Juan Gutierrez Andres (CC BY-SA 4.0), the OpenStreetMap outline of
the house (about 19 x 25 m, tower at its centre-east) and the 2022 orthophoto (flat roof, terrace
to the east, auxiliary building). The lantern sits about 26.5 m above the ground, so its light is
at the charted focal height of 134 m; the flashing light itself is the client's (daynight.ts),
the lantern glass here is the material `lamp_light`, which glows at night.

Model frames: x east, y up, z south, origin on the ground at the fountain's / tower's centre.
Run: .venv/bin/python assets/src/fontana_faro.py -> assets/models/{fontana_piazza,faro_capo_sandalo}/
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh

sys.path.insert(0, str(Path(__file__).resolve().parent))
from houses import Builder, MODELS, hexrgb, mat  # noqa: E402
from library import box, disc, lathe, spline, tube  # noqa: E402

AUTHOR = "AndreaAcanfora"


def M(B: Builder, name: str, colour: str, rough: float = 0.85, metal: float = 0.0) -> str:
    return B.material(name, mat(name, hexrgb(colour), rough, metal))


def ring(B: Builder, name: str, r: float, y: float, tube_r: float, seg: int = 64, cx: float = 0.0, cz: float = 0.0):
    pts = [(cx + r * math.cos(a), y, cz + r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, seg, endpoint=False)]
    B.add(name, tube(pts + [pts[0]], tube_r, 6))


def moved(mesh, x: float, y: float, z: float):
    mesh.apply_translation((x, y, z))
    return mesh


# ----------------------------------------------------------------------------------------------- fountain

def _place(meshes, x: float, z: float, yaw: float):
    """rotate meshes built facing -z (towards their table) by yaw and move them to (x, z)"""
    R = trimesh.transformations.rotation_matrix(yaw, [0, 1, 0])
    out = []
    for m in meshes:
        m = m.copy()
        m.apply_transform(R)
        m.apply_translation((x, 0, z))
        out.append(m)
    return out


def cafe_chair(B: Builder, frame: str, cane: str, x: float, z: float, yaw: float):
    """rattan cafe chair with an oval cane back, facing -z before yaw (the Commons photo)"""
    parts_frame, parts_cane = [], []
    seat = disc(0.26, 0.045, (0, 0.46, 0), seg=20)
    seat.apply_scale((1.0, 1.0, 0.88))
    parts_cane.append(seat)
    back = trimesh.creation.icosphere(1, 0.27)
    back.apply_scale((0.92, 1.22, 0.16))
    back.apply_translation((0, 0.82, 0.24))
    parts_cane.append(back)
    oval = [(0.26 * math.cos(a), 0.82 + 0.34 * math.sin(a), 0.25) for a in np.linspace(0, 2 * math.pi, 24, endpoint=False)]
    parts_frame.append(tube(oval + [oval[0]], 0.022, 6))
    for sx in (-1, 1):
        for sz in (-1, 1):
            parts_frame.append(tube([(sx * 0.2, 0.45, sz * 0.18), (sx * 0.24, 0.0, sz * 0.22)], 0.018, 5))
        parts_frame.append(tube(spline([(sx * 0.25, 0.92, 0.22), (sx * 0.28, 0.68, 0.02),
                                         (sx * 0.26, 0.64, -0.2)], 10), 0.018, 5))   # armrest
    for m in _place(parts_frame, x, z, yaw):
        B.add(frame, m)
    for m in _place(parts_cane, x, z, yaw):
        B.add(cane, m)


def cafe_table(B: Builder, top: str, iron: str, x: float, z: float):
    B.add(top, moved(disc(0.42, 0.035, (0, 0, 0), seg=28), x, 0.72, z))
    B.add(iron, tube([(x, 0.7, z), (x, 0.04, z)], 0.03, 8))
    B.add(iron, moved(disc(0.26, 0.04, (0, 0, 0), seg=20), x, 0.02, z))


def cafe_umbrella(B: Builder, canvas: str, iron: str, x: float, z: float, yaw: float):
    """square burgundy cafe umbrella, about 3.4 m across, canopy edge at 2.25 m"""
    B.add(iron, tube([(x, 0.0, z), (x, 2.72, z)], 0.035, 8))
    B.add(iron, moved(disc(0.3, 0.06, (0, 0, 0), seg=16), x, 0.03, z))
    canopy = lathe([(2.42, 2.22), (2.38, 2.34), (1.5, 2.58), (0.45, 2.74), (0.0, 2.8)], seg=4,
                   cap_bottom=False, cap_top=False)
    canopy.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 4 + yaw, [0, 1, 0]))
    canopy.apply_translation((x, 0, z))
    B.add(canvas, canopy)
    B.add(canvas, moved(lathe([(0.34, 2.78), (0.3, 2.9), (0.0, 2.98)], seg=4, cap_bottom=False, cap_top=False),
                        x, 0, z))


def fountain() -> Builder:
    B = Builder()
    stone = M(B, "fountain_stone", "#d8c9a8", 0.8)          # pale weathered stone of the bowls and pedestal
    stone_dark = M(B, "fountain_stone_dark", "#b8a888", 0.9)
    granite = M(B, "fountain_granite", "#a9a49c", 0.85)     # basin curb and step
    iron = M(B, "fountain_iron", "#1e2022", 0.5, 0.5)       # the railing
    water = M(B, "fountain_water", "#7fc4d4", 0.15)
    fall = M(B, "fountain_fall", "#cfeef2", 0.2)
    bowl = M(B, "fountain_bowl", "#b39b62", 0.65)           # the bowls weather golden-brown
    burgundy = B.material("cafe_umbrella", mat("cafe_umbrella", hexrgb("#5e1622"), 0.85, double=True))
    rattan = M(B, "cafe_rattan", "#8a6a42", 0.8)
    cane = M(B, "cafe_cane", "#d8c8a8", 0.85)
    table_top = M(B, "cafe_table_top", "#d9d2c2", 0.4)

    # basin: a low step, then the curb ring the railing stands on (OSM outline, 3.8 m across)
    B.add(granite, lathe([(2.08, 0.0), (2.08, 0.1), (1.98, 0.16), (1.92, 0.34), (1.86, 0.42), (1.68, 0.42),
                          (1.62, 0.34), (1.62, 0.14)], seg=72, cap_bottom=False, cap_top=False))
    B.add(water, disc(1.66, 0.04, (0, 0.32, 0), seg=72))

    # pedestal: moulded foot, plain column, collar under the lower bowl
    B.add(stone, lathe([(0.42, 0.1), (0.42, 0.24), (0.3, 0.34), (0.2, 0.5), (0.17, 0.9), (0.17, 1.3),
                        (0.24, 1.42), (0.3, 1.52), (0.22, 1.6)], seg=40))
    # lower bowl, about 1.9 m across, its rim at 1.95 m
    B.add(bowl, lathe([(0.2, 1.52), (0.45, 1.58), (0.75, 1.68), (0.92, 1.82), (0.97, 1.93), (0.94, 1.97),
                        (0.86, 1.9), (0.6, 1.78), (0.3, 1.72)], seg=56, cap_bottom=False, cap_top=False))
    B.add(water, disc(0.88, 0.03, (0, 1.9, 0), seg=56))
    # stem and upper bowl, about 1.2 m across, its rim at 2.55 m
    B.add(stone, lathe([(0.16, 1.7), (0.13, 2.0), (0.18, 2.12), (0.13, 2.2)], seg=32))
    B.add(bowl, lathe([(0.13, 2.14), (0.32, 2.2), (0.52, 2.32), (0.6, 2.46), (0.62, 2.54), (0.58, 2.57),
                        (0.5, 2.5), (0.3, 2.42)], seg=48, cap_bottom=False, cap_top=False))
    B.add(water, disc(0.54, 0.03, (0, 2.5, 0), seg=48))
    # finial and the jet
    B.add(stone_dark, lathe([(0.09, 2.44), (0.06, 2.66), (0.1, 2.76), (0.05, 2.88), (0.0, 2.96)], seg=24))
    B.add(fall, tube(spline([(0, 2.9, 0), (0.02, 3.18, 0), (0.1, 3.05, 0.05), (0.22, 2.62, 0.1)], 16), 0.02, 6))
    # water falling from bowl to bowl and into the basin, thin strands all round
    for k in range(16):
        a = k * 2 * math.pi / 16
        ca, sa = math.cos(a), math.sin(a)
        B.add(fall, tube(spline([(0.58 * ca, 2.52, 0.58 * sa), (0.66 * ca, 2.25, 0.66 * sa),
                                 (0.72 * ca, 1.95, 0.72 * sa)], 10), 0.012, 5))
        B.add(fall, tube(spline([(0.94 * ca, 1.92, 0.94 * sa), (1.04 * ca, 1.4, 1.04 * sa),
                                 (1.14 * ca, 0.36, 1.14 * sa)], 12), 0.014, 5))

    # the railing: vertical bars with a loop at the top, two rails, stouter posts every eighth bar
    R, H = 1.98, 1.08
    ring(B, iron, R, H, 0.028)
    ring(B, iron, R, 0.18, 0.02)
    for k in range(64):
        a = k * 2 * math.pi / 64
        x, z = R * math.cos(a), R * math.sin(a)
        if k % 8 == 0:
            B.add(iron, tube([(x, 0.05, z), (x, H + 0.06, z)], 0.035, 8))
            ball = trimesh.creation.icosphere(1, 0.055)
            ball.apply_translation((x, H + 0.1, z))
            B.add(iron, ball)
        else:
            B.add(iron, tube([(x, 0.12, z), (x, H - 0.04, z)], 0.014, 5))
    for k in range(32):                                     # looped circles along the top of the railing
        a = (k + 0.5) * 2 * math.pi / 32
        cx, cz = R * math.cos(a), R * math.sin(a)
        tx, tz = -math.sin(a), math.cos(a)                  # tangent
        loop = [(cx + 0.085 * math.cos(t) * tx, H - 0.13 + 0.085 * math.sin(t), cz + 0.085 * math.cos(t) * tz)
                for t in np.linspace(0, 2 * math.pi, 14, endpoint=False)]
        B.add(iron, tube(loop + [loop[0]], 0.011, 5))

    # The cafe around it (issue #356): four burgundy umbrellas on the east/south arc, each
    # shading TWO round tables side by side under its canopy. The old tables sat 1.7 m from
    # the umbrella pole (on the canopy's edge) with all three chairs bunched on the outward
    # side and turned away from the table. Now each table is 0.72 m tangentially from the
    # pole -- well under the 3.4 m canopy -- with three rattan chairs around it: one towards
    # the fountain, one outwards (the NPC pair's opposite seats) and one on its outer side.
    # The inner side stays chair-free, so the pair of tables keeps a walking gap at the pole
    # and the groups keep a radial corridor between neighbouring umbrellas.
    def cafe_group(prefix: str, ux: float, uz: float):
        r = math.hypot(ux, uz)
        radial = (ux / r, uz / r)
        tangent = (-radial[1], radial[0])
        for ti, side in enumerate((-1, 1)):
            tx_ = ux + side * 0.72 * tangent[0]
            tz_ = uz + side * 0.72 * tangent[1]
            with B.editable(f'tavolo_{prefix}_{ti}', 'cafe_table', tx_, 0, tz_):
                cafe_table(B, table_top, iron, tx_, tz_)
            chair_dirs = ((-radial[0], -radial[1]), radial,
                          (side * tangent[0], side * tangent[1]))
            for ci, (dx, dz) in enumerate(chair_dirs):
                cx, cz = tx_ + 0.62 * dx, tz_ + 0.62 * dz
                # chair back outwards, facing the table: built facing -z, and a Y-yaw turns
                # local -z to (-sin yaw, -cos yaw), so yaw = atan2(-dx, -dz) for the
                # chair-to-table direction (-dx, -dz)
                yaw = math.atan2(dx, dz)
                with B.editable(f'sedia_{prefix}_{ti}_{ci}', 'cafe_chair_rattan', cx, 0, cz, yaw=yaw):
                    cafe_chair(B, rattan, cane, cx, cz, yaw)

    for ui, ang in enumerate((-1.05, -0.36, 0.36, 1.05)):   # radians from east, towards south
        ux, uz = 5.2 * math.cos(ang), 5.2 * math.sin(ang)
        with B.editable(f'ombrellone_{ui}', 'cafe_umbrella', ux, 0, uz, yaw=-ang):
            cafe_umbrella(B, burgundy, iron, ux, uz, -ang)
        cafe_group(str(ui), ux, uz)
    # The other side (owner, 2026-12-16): he added three umbrellas west/north-west of the
    # fountain himself with the editor -- shared edits new:mxq9ii6d20k2 (3382.93, -570.255),
    # new:mxq9isgqxfdw (3382.661, -565.376) and new:mxq9j2d7c6ri (3386.019, -574.933), read
    # from the live server state, local frame = world - (3389.8, -568.6). Those umbrellas
    # stay his editor objects (not baked here, so no duplicates); only the same two tables
    # with three chairs each go under them, editable like the east side.
    for ui, (ux, uz) in enumerate(((-6.87, -1.655), (-7.139, 3.224), (-3.781, -6.333))):
        cafe_group(f'ovest_{ui}', ux, uz)
    return B


FOUNTAIN_META = {
    "name": "Fountain in Piazza Carlo Emanuele III, with cafe tables, chairs and umbrellas",
    "x": 3389.8, "z": -568.6, "yaw": 0.0,
    "clear_trees": 4.0,
    # cafe furniture colliders come from the editor (#310); the basin stays
    "collide": [{"box": [-2.1, -2.1, 2.1, 2.1], "top": 1.15}],
    "sources": [
        {"photo": "commons:File:Caffe alla fontana, Carloforte CI, Isola di San Pietro, Sardinia, Italy - panoramio.jpg",
         "note": "trolvag, CC BY-SA 3.0, July 2012: two stone bowls on a pedestal in a round basin, "
                 "black wrought-iron railing, cafe tables and rattan chairs around it; "
                 "heights estimated against the chairs"},
        {"photo": "survey:repository owner, December 2026",
         "note": "the cafe umbrellas around the fountain are square and burgundy, tables and chairs "
                 "on its east and south sides"},
        {"photo": "osm:way 559965582 (amenity=fountain)",
         "note": "position and basin outline, about 3.8 m across, south end of the square"},
        {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "the fountain in front of the houses, cafe tables east of it"},
    ],
}

# ----------------------------------------------------------------------------------------------- lighthouse

def window(B: Builder, frame: str, glass: str, x: float, z: float, y: float, facing: str, w: float = 0.85, h: float = 1.35):
    """a white-framed window standing proud of a wall; facing is the outward compass side"""
    if facing in ("E", "W"):
        s = 1 if facing == "E" else -1
        B.add(frame, box(0.1, h + 0.16, w + 0.16, (x + s * 0.03, y, z)))
        B.add(glass, box(0.08, h, w, (x + s * 0.07, y, z)))
        B.add(frame, box(0.09, h, 0.06, (x + s * 0.08, y, z)))
    else:
        s = 1 if facing == "S" else -1
        B.add(frame, box(w + 0.16, h + 0.16, 0.1, (x, y, z + s * 0.03)))
        B.add(glass, box(w, h, 0.08, (x, y, z + s * 0.07)))
        B.add(frame, box(0.06, h, 0.09, (x, y, z + s * 0.08)))


def lighthouse() -> Builder:
    B = Builder()
    stone = M(B, "lighthouse_stone", "#c9a97e", 0.9)        # unplastered ashlar, warm tan in the photos
    stone_dark = M(B, "lighthouse_stone_dark", "#b08e62", 0.92)
    cream = M(B, "lighthouse_cream", "#e8dcc2", 0.85)       # auxiliary tower, entrance annex, gallery
    white = M(B, "lighthouse_white", "#f2eee4", 0.6)
    roof = M(B, "lighthouse_roof", "#d9c9a8", 0.95)
    glass = M(B, "lighthouse_glass", "#2e3d46", 0.2, 0.2)
    iron = M(B, "lighthouse_iron", "#33383c", 0.5, 0.5)
    dome = M(B, "lighthouse_dome", "#cfd4d2", 0.4, 0.5)     # pale grey metal lantern dome
    solar = M(B, "lighthouse_solar", "#24344e", 0.3, 0.3)
    lamp = B.material("lamp_light", mat("lamp_light", hexrgb("#f4ecd8"), 0.3))

    # keeper's house: two storeys of ashlar under a flat roof with a parapet, tower against its east
    # face. A little larger than the generated building it replaces, so it covers it until the next
    # world build hides that one (replaces in model.json).
    HX, HZ, HW, HD, HH = -0.3, 0.0, 19.6, 25.2, 8.0        # centre, width (x), depth (z), eave height
    B.add(stone, box(HW, HH + 1.6, HD, (HX, (HH - 1.6) / 2, HZ)))
    for y in (2.7, 5.4):                                    # string courses
        B.add(stone_dark, box(HW + 0.14, 0.16, HD + 0.14, (HX, y, HZ)))
    B.add(stone_dark, box(HW + 0.3, 0.34, HD + 0.3, (HX, HH + 0.1, HZ)))       # cornice
    B.add(roof, box(HW - 0.5, 0.14, HD - 0.5, (HX, HH + 0.3, HZ)))             # roof terrace
    for sx, sz, w, d in ((0, -1, HW, 0.3), (0, 1, HW, 0.3), (-1, 0, 0.3, HD), (1, 0, 0.3, HD)):
        B.add(stone, box(w, 0.62, d, (HX + sx * (HW / 2 - 0.15), HH + 0.58, HZ + sz * (HD / 2 - 0.15))))
    for z in (-6.2, 6.2):                                   # stair bulkheads on the roof, either side of the tower
        B.add(stone, box(3.4, 1.0, 4.2, (HX + 3.4, HH + 0.8, z)))
        B.add(roof, box(3.6, 0.14, 4.4, (HX + 3.4, HH + 1.36, z)))
        B.add(glass, box(0.1, 0.7, 1.1, (HX + 5.15, HH + 0.75, z)))

    for sx, sz, w, d in ((0, -1, HW - 0.6, 0.05), (0, 1, HW - 0.6, 0.05), (-1, 0, 0.05, HD - 0.6), (1, 0, 0.05, HD - 0.6)):
        B.add(iron, box(w, 0.05, d, (HX + sx * (HW / 2 - 0.45), HH + 1.32, HZ + sz * (HD / 2 - 0.45))))  # roof railing
    for i in range(6):                                      # solar panels in a row on the roof, south of the tower
        panel = box(1.7, 0.07, 1.05, (0, 0, 0))
        panel.apply_transform(trimesh.transformations.rotation_matrix(0.4, [0, 0, 1]))
        panel.apply_translation((HX + 6.6, HH + 0.85, 3.6 + i * 1.25))
        B.add(solar, panel)

    east, west = HX + HW / 2, HX - HW / 2
    for z in (-9.5, -5.8, 5.8, 9.5):                        # east face, either side of the tower
        window(B, white, glass, east, z, 6.1, "E")
        window(B, white, glass, east, z, 2.9, "E", h=1.15)
    for x in (-6.5, -0.3, 5.9):                             # north and south faces
        window(B, white, glass, x, HZ - HD / 2, 6.1, "N")
        window(B, white, glass, x, HZ + HD / 2, 6.1, "S")
        window(B, white, glass, x, HZ + HD / 2, 2.9, "S", h=1.15)
    for z in (-7.5, 0.0, 7.5):                              # west face, to the sea
        window(B, white, glass, west, z, 6.1, "W")

    # entrance annex against the east face under the tower, cream rendered in the photos
    B.add(cream, box(2.4, 7.4, 4.6, (east + 1.1, 2.1, 0)))
    B.add(roof, box(2.6, 0.18, 4.8, (east + 1.1, 5.9, 0)))
    B.add(iron, box(0.12, 2.3, 1.1, (east + 2.32, 1.15, 0)))                   # door
    window(B, white, glass, east + 2.3, -1.5, 4.4, "E", w=0.7, h=1.0)
    window(B, white, glass, east + 2.3, 1.5, 4.4, "E", w=0.7, h=1.0)

    # terrace east of the house, stone paved, with its retaining edge (orthophoto)
    B.add(roof, box(8.5, 0.5, 25.2, (east + 4.4, -0.05, 0)))
    B.add(stone_dark, box(0.4, 1.1, 25.2, (east + 8.6, -0.35, 0)))

    # tower: ashlar shaft tapering from the ground to the gallery, slit windows up the east face
    B.add(stone, lathe([(2.85, -1.6), (2.72, 0.0), (2.6, 4.0), (2.48, 9.0), (2.38, 14.0), (2.3, 19.0),
                        (2.24, 23.2), (2.3, 24.2)], seg=48, cap_bottom=False, cap_top=False))
    for y in (4.0, 8.0, 12.0, 16.0, 20.0):                  # ashlar course bands
        r = 2.72 - 0.021 * y
        ring(B, stone_dark, r + 0.015, y, 0.035, seg=48)
    for y in (10.5, 14.5, 18.5, 22.0):
        r = 2.72 - 0.021 * y
        B.add(white, box(0.1, 0.95, 0.55, (r - 0.02, y, 0)))
        B.add(glass, box(0.1, 0.8, 0.4, (r + 0.02, y, 0)))
    B.add(glass, disc(0.34, 0.1, (2.42, 9.3, 0), axis="x", seg=24))             # round window over the roof

    # gallery: the deep white band under the lantern, corbelled out from the shaft, floor and railing
    B.add(white, lathe([(2.28, 24.0), (2.8, 24.35), (3.08, 24.7), (3.1, 25.3), (2.95, 25.45)], seg=56,
                       cap_bottom=False, cap_top=False))
    B.add(roof, disc(3.0, 0.12, (0, 25.42, 0), seg=56))
    ring(B, iron, 2.92, 26.42, 0.03, seg=56)
    ring(B, iron, 2.92, 25.95, 0.018, seg=56)
    for k in range(28):
        a = k * 2 * math.pi / 28
        x, z = 2.92 * math.cos(a), 2.92 * math.sin(a)
        B.add(iron, tube([(x, 25.45, z), (x, 26.42, z)], 0.02, 5))

    # lantern: glazed drum with mullions, the lamp inside it, grey metal dome and finial
    B.add(iron, disc(1.72, 0.22, (0, 25.58, 0), seg=40))
    B.add(glass, lathe([(1.52, 25.68), (1.52, 27.72)], seg=40, cap_bottom=False, cap_top=False))
    B.add(lamp, lathe([(0.72, 25.85), (0.82, 26.5), (0.72, 27.15)], seg=28))
    for k in range(10):
        a = k * 2 * math.pi / 10
        x, z = 1.54 * math.cos(a), 1.54 * math.sin(a)
        B.add(iron, tube([(x, 25.66, z), (x, 27.74, z)], 0.045, 6))
    ring(B, iron, 1.56, 26.7, 0.03, seg=48)
    B.add(iron, disc(1.78, 0.2, (0, 27.82, 0), seg=40))
    B.add(dome, lathe([(1.78, 27.9), (1.7, 28.25), (1.35, 28.85), (0.85, 29.35), (0.4, 29.62), (0.12, 29.78)],
                      seg=44, cap_bottom=False, cap_top=False))
    B.add(iron, tube([(0, 29.7, 0), (0, 30.35, 0)], 0.035, 6))
    ball = trimesh.creation.icosphere(2, 0.13)
    ball.apply_translation((0, 30.05, 0))
    B.add(iron, ball)

    # auxiliary tower to the north-east: cream rendered, flat roof with solar panels (2012 photo)
    AX, AZ = 14.0, -22.0
    B.add(cream, box(4.8, 10.6, 4.8, (AX, 3.7, AZ)))
    B.add(stone_dark, box(5.1, 0.3, 5.1, (AX, 9.1, AZ)))
    window(B, white, glass, AX, AZ + 2.4, 6.4, "S", w=0.7, h=1.0)
    B.add(iron, box(1.0, 2.2, 0.12, (AX - 1.2, 1.1, AZ + 2.42)))
    for i, dz in enumerate((-1.3, 0.0, 1.3)):
        panel = box(3.6, 0.08, 1.15, (0, 0, 0))
        panel.apply_transform(trimesh.transformations.rotation_matrix(-0.42, [0, 0, 1]))
        panel.apply_translation((AX, 9.75, AZ + dz))
        B.add(solar, panel)
    return B


LIGHTHOUSE_META = {
    "name": "Faro di Capo Sandalo (lighthouse and keeper's house)",
    "x": -3837.5, "z": -925.2, "yaw": 0.0,
    "clear_trees": 18.0,
    "replaces": ["osmw135793439"],
    "collide": [
        {"box": [-10.2, -12.7, 9.6, 12.7], "top": 8.9},
        {"box": [9.4, -2.4, 11.9, 2.4], "top": 6.0},
        {"box": [-2.9, -2.9, 2.9, 2.9], "top": 30.4},
        {"box": [11.5, -24.5, 16.5, -19.5], "top": 9.3},
        {"floor": [9.5, -12.6, 18.2, 12.6], "h": 0.25},
    ],
    "sources": [
        {"photo": "commons:File:Capo Sandalo faro, Isola di San Pietro, Carloforte CI, Sardinia, Italy - panoramio.jpg",
         "note": "trolvag, CC BY-SA 3.0, July 2012, from the south-east: stone tower and keeper's house, "
                 "white gallery, grey lantern dome, cream auxiliary tower with solar panels"},
        {"photo": "commons:File:Faro capo sandalo aug2017.jpg",
         "note": "Juan Gutierrez Andres, CC BY-SA 4.0: east face, entrance annex, windows, slit windows up the tower"},
        {"photo": "commons:File:Capo Sandalo (Carloforte).jpg",
         "note": "Roberto1974, CC BY-SA 3.0: the lighthouse on the headland from the north"},
        {"photo": "osm:way 135793439 and node 1490705152 (man_made=lighthouse)",
         "note": "house outline about 19 x 25 m, tower position, light height 134 m, Fl(4) W 20s"},
        {"photo": "ortho:Regione Sardegna, volo costa 2022",
         "note": "flat roof with parapet and stair bulkheads, terrace east of the house, auxiliary building north-east"},
    ],
}

MODELS_META = {"fontana_piazza": (fountain, FOUNTAIN_META), "faro_capo_sandalo": (lighthouse, LIGHTHOUSE_META)}


def build_glbs() -> list[str]:
    """Write both model.glb files (build_models.py calls this before publishing the models)."""
    done = []
    for slug, (build, _meta) in MODELS_META.items():
        out = MODELS / slug
        out.mkdir(parents=True, exist_ok=True)
        tris = build().save(out / "model.glb")
        print(slug, tris, "triangles")
        done.append(slug)
    return done


def main():
    build_glbs()
    for slug, (_build, meta) in MODELS_META.items():
        meta = {**meta, "license": "CC BY-SA 4.0", "author": AUTHOR}
        (MODELS / slug / "model.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
        print(slug, "model.json")


if __name__ == "__main__":
    main()
