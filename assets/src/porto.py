"""The two café pergolas at the corner of Via Garibaldi and the harbour square (owner's photos IMG_4310-4315,
7 December 2026).

They replace the two white gazebos the square's hero area had there (its photos and the 2022 orthophoto
were older): bioclimatic pergolas with a dark brown aluminium frame (square posts, deep beams) and a roof of
cream louvres, seen from below. The western one (IMG_4312) is one bay with a beige screen on its back side; the
eastern one (IMG_4315) is two bays with a post in the middle. Around them: corten-brown planters with
shrubs (IMG_4310, 4313) and two wine barrels (IMG_4312). Positions and turn are those of the gazebos they
replace (read on the orthophoto); sizes from the photos against the 0.9 m planters and the 2 m doors behind.

Run: .venv/bin/python assets/src/porto.py -> assets/models/pergole_porto
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np
import trimesh

sys.path.insert(0, str(Path(__file__).resolve().parent))
from houses import Builder, hexrgb, mat  # noqa: E402
from porcile import ground, write  # noqa: E402

FRAME = "#4a3b31"
LOUVRE = "#e3d9c2"
SCREEN = "#cdbfa5"
PLANTER = "#5a3a26"
LEAF = "#4d6b35"
WOOD = "#8a5a32"
HOOP = "#3a3a3a"
YAW = 0.08                                   # the gazebos' turn: the square's grid
OX, OZ = 3410.0, -673.0
# (centre x, z, bays along x, bay width, depth, screen on the north side)
PERGOLAS = [((3407.4, -675.0), 1, 4.4, 4.0, True),
            ((3412.2, -671.0), 2, 3.4, 4.0, False)]
H_CLEAR, BEAM, POST = 2.6, 0.24, 0.14


def M(B, name, colour, rough=0.7, metal=0.0):
    return B.material(name, mat(name, hexrgb(colour), rough, metal))


def to_world(c, x, z):
    """point (x along the pergola, z across) to model coordinates"""
    cs, sn = math.cos(YAW), math.sin(YAW)
    return c[0] - OX + x * cs + z * sn, c[1] - OZ - x * sn + z * cs


def box(B, name, c, x, z, w, d, y0, y1, gy):
    X, Z = to_world(c, x, z)
    u = (math.cos(YAW), -math.sin(YAW))
    n = (math.sin(YAW), math.cos(YAW))
    B.box(name, (X, gy + (y0 + y1) / 2, Z), (w, y1 - y0, d), u, n)


def barrel(B, wood, hoop, X, Z, gy):
    prof = [(0.0, 0.0), (0.27, 0.0), (0.31, 0.2), (0.33, 0.45), (0.31, 0.7), (0.27, 0.9), (0.0, 0.9)]
    m = trimesh.creation.revolve(np.array(prof), sections=16)
    m.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, (1, 0, 0)))
    m.apply_translation((X, gy, Z))
    B.add(wood, m)
    for h, r in ((0.12, 0.30), (0.78, 0.30)):
        ring = trimesh.creation.cylinder(radius=r + 0.008, height=0.04, sections=16)
        ring.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, (1, 0, 0)))
        ring.apply_translation((X, gy + h, Z))
        B.add(hoop, ring)


def shrub(B, leaf, X, y, Z, r, seed):
    rng = np.random.default_rng(seed)
    for k in range(4):
        s = trimesh.creation.icosphere(subdivisions=1, radius=r * rng.uniform(0.6, 0.9))
        s.apply_scale((1.0, rng.uniform(1.1, 1.6), 1.0))
        s.apply_translation((X + rng.uniform(-r, r) * 0.6, y + r * rng.uniform(0.5, 1.1), Z + rng.uniform(-r, r) * 0.4))
        B.add(leaf, s)


def main():
    B = Builder()
    frame, louvre, screen = M(B, "aluminium_brown", FRAME, 0.5, 0.3), M(B, "louvres", LOUVRE, 0.6), M(B, "screen", SCREEN, 0.8)
    planter, leaf = M(B, "planter_corten", PLANTER, 0.8), M(B, "shrub", LEAF, 0.9)
    wood, hoop = M(B, "barrel_oak", WOOD, 0.8), M(B, "barrel_hoop", HOOP, 0.5, 0.5)
    y0 = ground(OX, OZ)
    collide = []
    for k, (c, bays, bw, depth, screened) in enumerate(PERGOLAS):
        gy = ground(*c) - y0
        W = bays * bw
        top = H_CLEAR + BEAM
        for i in range(bays + 1):                                            # posts
            for zz in (-depth / 2, depth / 2):
                box(B, frame, c, -W / 2 + i * bw, zz, POST, POST, 0, top, gy)
        for zz in (-depth / 2, depth / 2):                                   # long beams
            box(B, frame, c, 0, zz, W + POST, POST, H_CLEAR, top, gy)
        for i in range(bays + 1):                                            # cross beams
            box(B, frame, c, -W / 2 + i * bw, 0, POST, depth, H_CLEAR, top, gy)
        n = int(depth / 0.2)
        for i in range(bays):                                                # louvres, tilted a little
            x0 = -W / 2 + i * bw
            for j in range(n):
                zz = -depth / 2 + (j + 0.5) * depth / n
                box(B, louvre, c, x0 + bw / 2, zz, bw - POST, 0.17, H_CLEAR + 0.06, H_CLEAR + 0.1, gy)
        if screened:                                                         # beige screen on the back (north)
            box(B, screen, c, 0, -depth / 2 + 0.03, W - POST, 0.03, 0.05, H_CLEAR, gy)
        # planters with shrubs along the street side, barrels at the front corners
        for p, x in enumerate(np.linspace(-W / 2 + 0.6, W / 2 - 0.6, max(2, bays * 2))):
            box(B, planter, c, x, depth / 2 + 0.45, 0.9, 0.45, 0, 0.45, gy)
            X, Z = to_world(c, x, depth / 2 + 0.45)
            shrub(B, leaf, X, gy + 0.45, Z, 0.32, 10 * k + p)
        if screened:
            for x in (-W / 2 - 0.5, W / 2 + 0.5):
                barrel(B, wood, hoop, *to_world(c, x, depth / 2 + 0.2), gy)
        # walls: the four posts (the pergola is open), so only a ring round each post
        for i in range(bays + 1):
            for zz in (-depth / 2, depth / 2):
                X, Z = to_world(c, -W / 2 + i * bw, zz)
                collide.append({"box": [round(X - 0.1, 2), round(Z - 0.1, 2), round(X + 0.1, 2), round(Z + 0.1, 2)],
                                "top": round(gy + top, 2)})
    write("pergole_porto", B, {
        "name": "Café pergolas at the corner of Via Garibaldi and the harbour",
        "x": OX, "z": OZ, "y": round(y0, 3), "yaw": 0.0, "collide": collide,
        "sources": [
            {"photo": "survey:photos by the repository owner, harbour square, 7 December 2026 (IMG_4310-4315)",
             "note": "frame, louvred roof, screen, planters and barrels; one bay (4312) and two bays (4315)"},
            {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "positions and turn (the gazebos there before)"}],
    })


if __name__ == "__main__":
    main()
