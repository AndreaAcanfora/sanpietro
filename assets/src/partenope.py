"""Pizzeria Partenope, Corso Cavour 6/7 on the Carloforte lungomare (owner's video, 2026-12-12).

The peach palazzo front (pale-green louvered shutters, white wrought-iron balconies on corbels), the
white glass veranda/dehors with curtains and string lights, cream cantilever umbrellas over wooden
tables and black wicker chairs, grey planters with shrubs, menu A-boards, and the lungomare stretch in
front: stone-slab promenade, palm in a raised planter, whitewashed-trunk trees in square pits, benches,
lamp post. Quality reference: Bar Napoleone (pipeline/heroes/src/bar_napoleone.py) — library props are
reused (cafe chairs/tables, planters, bench, lamp, menu board); only the veranda, cantilever umbrella,
Partenope menu board and whitewashed tree are new geometry here.

Local frame: x along the front (south to north), z out towards the harbour, origin at the front centre.
Built from code at publish time (binary GLBs cannot be pushed by the contributor tooling).
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFont
from trimesh.visual.material import PBRMaterial

sys.path.insert(0, str(Path(__file__).resolve().parent))
import library  # noqa: E402
from houses import Builder, MODELS, hexrgb, mat  # noqa: E402
from library import box, disc, tube  # noqa: E402

AUTHOR = "AndreaAcanfora"
SLUG = "pizzeria_partenope"


def M(B, name, colour, rough=0.85, metal=0.0):
    return B.material(name, mat(name, hexrgb(colour), rough, metal))


def place(B, model, x, z, yaw=0.0, y=0.0):
    """Merge a library Model (parts by material name) into B at (x, y, z) rotated by yaw."""
    R = trimesh.transformations.rotation_matrix(yaw, [0, 1, 0])
    for name, meshes in model.parts.items():
        B.material(name, library.MATERIALS[name])
        for m in meshes:
            mm = m.copy()
            mm.apply_transform(R)
            mm.apply_translation((x, y, z))
            B.add(name, mm)


def menu_texture():
    img = Image.new("RGB", (512, 640), (24, 22, 20))
    d = ImageDraw.Draw(img)
    try:
        big = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf", 52)
        small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 30)
    except OSError:
        big = small = ImageFont.load_default()
    d.text((256, 60), "Pizzeria", font=small, fill=(240, 230, 210), anchor="mm")
    d.text((256, 125), "PARTENOPE", font=big, fill=(245, 220, 170), anchor="mm")
    # pizza photos as painted discs
    for i, (cx, cy) in enumerate(((128, 260), (384, 260), (128, 470), (384, 470))):
        d.ellipse((cx - 95, cy - 95, cx + 95, cy + 95), fill=(214, 164, 96), outline=(150, 100, 55), width=10)
        for k in range(9):
            a = k * 2.4 + i
            px, py = cx + 55 * math.cos(a), cy + 55 * math.sin(a)
            d.ellipse((px - 17, py - 17, px + 17, py + 17), fill=(178, 52, 40) if k % 2 else (90, 130, 60))
    d.text((256, 600), "Pizza con forno a legna", font=small, fill=(240, 220, 180), anchor="mm")
    return img


def build() -> Builder:
    B = Builder()
    peach = M(B, "peach", "#f2d3a4"); cream = M(B, "cream_trim", "#f7f1e2")
    green = M(B, "shutter_green", "#b9cdb4"); white = M(B, "white_iron", "#f4f2ec", 0.5, 0.3)
    glass = M(B, "veranda_glass", "#9fb6b8", 0.15, 0.2); dark = M(B, "dark_glass", "#2c3436", 0.2)
    wood = M(B, "wood_table", "#8a6844"); canvas = M(B, "canvas_cream", "#efe6d4", 0.95)
    grey = M(B, "planter_grey", "#5a5d5c"); stone = M(B, "promenade_stone", "#b8b0a2", 0.95)
    cobble = M(B, "cobble", "#8f887c", 0.95); trunk = M(B, "whitewashed_trunk", "#cfc8ba", 0.95)
    leaf = M(B, "foliage_partenope", "#5d7a4a", 0.95); leaf2 = M(B, "foliage_light_p", "#74905c", 0.95)
    soil = M(B, "soil", "#4c4238", 1.0); black = M(B, "black_metal_p", "#2e3234", 0.5, 0.4)
    lamp = M(B, "lamp_light", "#ece8da", 0.3)
    B.material("menu_partenope", PBRMaterial(name="menu_partenope", baseColorTexture=menu_texture(),
                                             metallicFactor=0.0, roughnessFactor=0.6, doubleSided=True))

    def bx(name, cx, cy, cz, sx, sy, sz):
        B.add(name, box(sx, sy, sz, (cx, cy, cz)))

    # ---- palazzo: 17 m front, 10 m deep, ground + 3 floors, eave 13.2 m
    bx(peach, 0, 6.6, -5.0, 17.0, 13.2, 10.0)
    bx(cream, 0, 13.35, -5.0, 17.4, 0.35, 10.4)                    # cornice
    bx(M(B, "roof_p", "#a8664c"), 0, 13.9, -5.0, 16.6, 0.8, 9.6)   # shallow roof block
    for fy in (3.6, 6.9, 10.2):                                    # string courses
        bx(cream, 0, fy, 0.06, 17.1, 0.22, 0.14)
    bays = (-6.4, -3.2, 0.0, 3.2, 6.4)
    for floor, sill in ((0, 4.0), (1, 7.3), (2, 10.6)):
        for x in bays:
            bx(cream, x, sill + 1.15, 0.05, 1.5, 2.6, 0.1)         # surround
            bx(dark, x, sill + 1.15, 0.09, 1.15, 2.3, 0.08)        # window
            for sx in (-0.95, 0.95):                               # pale-green louvered shutters, open flat
                bx(green, x + sx, sill + 1.15, 0.07, 0.55, 2.3, 0.05)
                for k in range(7):
                    bx(green, x + sx, sill + 0.35 + k * 0.27, 0.105, 0.48, 0.05, 0.02)
            if floor < 2:                                          # white iron balcony on corbels
                bx(white, x, sill - 0.08, 0.55, 2.1, 0.12, 1.1)
                for cx in (-0.8, 0.8):
                    bx(cream, x + cx, sill - 0.42, 0.35, 0.22, 0.6, 0.7)
                for k in range(15):
                    bx(white, x - 0.98 + k * 0.14, sill + 0.42, 1.08, 0.025, 0.9, 0.025)
                bx(white, x, sill + 0.88, 1.08, 2.1, 0.05, 0.05)
                for sz in (0.06, 1.08):
                    bx(white, x - 1.03, sill + 0.42, sz, 0.04, 0.9, 0.04)
                    bx(white, x + 1.03, sill + 0.42, sz, 0.04, 0.9, 0.04)
    # ground floor behind the veranda: doors and windows
    for x in bays:
        bx(dark, x, 1.5, 0.06, 1.6, 3.0, 0.1)
        bx(cream, x, 3.15, 0.06, 1.9, 0.3, 0.12)

    # ---- white glass veranda/dehors, 3.6 m out, full front width
    bx(white, 0, 3.25, 1.8, 16.6, 0.18, 3.8)                       # flat roof
    bx(white, 0, 3.05, 3.62, 16.6, 0.3, 0.12)                      # fascia
    for x in np.linspace(-8.1, 8.1, 9):
        bx(white, float(x), 1.5, 3.62, 0.12, 3.0, 0.12)            # mullions
    bx(glass, 0, 1.55, 3.6, 16.2, 2.7, 0.04)
    bx(M(B, "curtain", "#e8e2d4", 0.95), 0, 1.7, 3.5, 16.0, 2.2, 0.03)
    for sx in (-8.24, 8.24):
        bx(glass, sx, 1.55, 1.8, 0.04, 2.7, 3.6)
        bx(white, sx, 1.5, 3.62, 0.14, 3.0, 0.14)
    # string lights under the fascia
    for k in range(33):
        x = -8.0 + k * 0.5
        y = 2.82 - 0.12 * abs(math.sin(k * math.pi / 4))
        s = trimesh.creation.icosphere(subdivisions=1, radius=0.035)
        s.apply_translation((x, y, 3.78))
        B.add(lamp, s)

    # ---- dehors terrace: cantilever umbrellas, wooden tables, black wicker chairs (library)
    for x in (-5.6, -1.9, 1.9, 5.6):
        # cantilever umbrella: side pole, arm, cream canopy (new geometry)
        B.add(black, tube([(x + 1.5, 0, 6.4), (x + 1.5, 2.9, 6.4)], 0.045, 8))
        B.add(black, tube([(x + 1.5, 2.9, 6.4), (x, 3.15, 5.9)], 0.035, 8))
        bx(grey, x + 1.5, 0.18, 6.4, 0.7, 0.36, 0.7)
        canopy = trimesh.creation.cone(radius=1.9, height=0.55, sections=8)
        canopy.apply_scale((1.25, 1.0, 1.0))
        canopy.apply_translation((x, 2.95, 5.9))
        B.add(canvas, canopy)
        for dx in (-0.85, 0.85):
            bx(wood, x + dx, 0.74, 5.9, 0.95, 0.05, 0.95)
            bx(black, x + dx, 0.37, 5.9, 0.08, 0.72, 0.08)
            for cx, cz, yaw in ((0, -0.78, math.pi), (0, 0.78, 0.0), (-0.78, 0, math.pi / 2), (0.78, 0, -math.pi / 2)):
                place(B, library.chair_resin_black(), x + dx + cx, 5.9 + cz, yaw)
    # grey planters with shrubs round the terrace (library planter + pots)
    for x in np.linspace(-7.6, 7.6, 9):
        place(B, library.planter_box_hedge(), float(x), 7.6, 0.0)
    for x in (-8.0, 8.0):
        for z in (4.6, 6.2):
            place(B, library.planter_pot_round(), x, z)

    # menu A-boards at the promenade edge: Partenope board (new, textured) + library black board
    for x, yaw in ((-2.6, 0.25), (2.9, -0.2)):
        board = box(0.85, 1.25, 0.04, (0, 0.72, 0))
        board.apply_transform(trimesh.transformations.rotation_matrix(-0.16, [1, 0, 0]))
        face = box(0.8, 1.18, 0.015, (0, 0.72, 0.035))
        face.apply_transform(trimesh.transformations.rotation_matrix(-0.16, [1, 0, 0]))
        # planar UVs for the printed face
        v = face.vertices
        face.visual = trimesh.visual.TextureVisuals(
            uv=np.column_stack(((v[:, 0] + 0.4) / 0.8, (v[:, 1] - 0.13) / 1.18)))
        R = trimesh.transformations.rotation_matrix(yaw, [0, 1, 0])
        for name, m in ((black, board), ("menu_partenope", face)):
            m.apply_transform(R); m.apply_translation((x, 0, 8.6)); B.add(name, m)
    place(B, library.menu_board_black(), -3.8, 8.6, math.pi + 0.2)

    # ---- lungomare stretch: stone-slab promenade, cobble strip, palm planter, whitewashed trees
    bx(stone, 0, 0.03, 10.5, 26.0, 0.06, 13.0)
    for k in range(13):                                            # slab joints
        bx(cobble, -12.0 + k * 2.0, 0.065, 10.5, 0.05, 0.012, 13.0)
    for k in range(7):
        bx(cobble, 0, 0.065, 4.6 + k * 2.0, 26.0, 0.012, 0.05)
    bx(cobble, 0, 0.04, 17.6, 26.0, 0.08, 1.4)                     # cobbled street edge
    # palm in raised planter (library planter_round_palm is small; big raised bed + palm trunk/fronds)
    bx(cream, -6.8, 0.3, 9.6, 3.4, 0.6, 2.2)
    bx(M(B, "grass_p", "#6d8a52", 1.0), -6.8, 0.62, 9.6, 3.2, 0.06, 2.0)
    B.add(M(B, "palm_trunk", "#6b5a48", 0.95), tube([(-6.8, 0.6, 9.6), (-6.7, 7.5, 9.55)], 0.24, 10, radius_end=0.17))
    for k in range(11):
        a = k * 2 * math.pi / 11
        pts = [(-6.7, 7.5, 9.55),
               (-6.7 + 1.5 * math.cos(a), 8.35, 9.55 + 1.5 * math.sin(a)),
               (-6.7 + 2.7 * math.cos(a), 7.7, 9.55 + 2.7 * math.sin(a))]
        B.add(leaf2, tube(pts, 0.05, 5, radius_end=0.015))
    for x in (-8.6, -5.0):
        place(B, library.planter_pot_round(), x, 9.6, 0.0, y=0.6)
    # whitewashed-trunk trees in square pits + benches + lamp (library bench/lamp reused)
    for i, x in enumerate((-11.0, 0.5, 11.0)):
        bx(stone, x, 0.14, 13.6, 2.0, 0.28, 2.0)
        bx(soil, x, 0.29, 13.6, 1.7, 0.04, 1.7)
        B.add(trunk, tube([(x, 0.25, 13.6), (x + 0.25, 2.6, 13.5), (x - 0.4, 4.4, 13.7)], 0.34, 9, radius_end=0.16))
        for k in range(7):
            a = k * 2.4 + i
            cx, cy, cz = x + 1.5 * math.cos(a), 5.3 + 0.5 * math.sin(k * 1.7), 13.6 + 1.5 * math.sin(a)
            s = trimesh.creation.icosphere(subdivisions=1, radius=1.15)
            s.apply_scale((1.25, 0.72, 1.25)); s.apply_translation((cx, cy, cz))
            B.add(leaf if k % 2 else leaf2, s)
        place(B, library.bench_black_metal(), x + 1.9, 12.6, math.pi)
    place(B, library.lamp_double_bell_grey(), -9.5, 8.8)
    place(B, library.lamp_double_bell_grey(), 9.5, 8.8)
    place(B, library.bin_cast_iron(), 7.8, 12.8)
    return B


META = {
    "name": "Pizzeria Partenope, Corso Cavour 6/7, with glass veranda, dehors and lungomare stretch",
    "x": 3428.3, "z": -718.0, "yaw": 1.22, "clear_trees": 9.0,
    "collide": [
        {"box": [-8.5, -10.0, 8.5, 0.2], "top": 13.2},
        {"box": [-8.3, 0.2, 8.3, 3.7], "top": 3.3},
        {"box": [-8.2, 7.3, 8.2, 7.9], "top": 1.1},
        {"box": [-8.6, 8.4, -5.0, 10.8], "top": 0.65},
        {"box": [-12.0, 12.5, -10.0, 14.7], "top": 0.3},
        {"box": [-0.5, 12.5, 1.5, 14.7], "top": 0.3},
        {"box": [10.0, 12.5, 12.0, 14.7], "top": 0.3},
    ],
    "sources": [
        {"photo": "survey:video by the repository owner, Pizzeria Partenope, 2026-12-12",
         "note": "peach palazzo, pale-green louvered shutters, white iron balconies on corbels, white glass "
                 "veranda with curtains and string lights, cream cantilever umbrellas, wooden tables, black "
                 "wicker chairs, grey planters, menu A-boards, palm in raised planter, whitewashed-trunk trees "
                 "in square pits, benches, stone-slab promenade"},
        {"photo": "osm:Corso Cavour 6/7, Carloforte (39.146061, 8.307709)",
         "note": "position on the lungomare front, continuing the Bar Napoleone palazzo line"},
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
