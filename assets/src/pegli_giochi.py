"""Playground of Piazza Pegli: the climbing dome, the play tower and the seesaw, from the owner's photos IMG_4203-4205
(piazza-pegli/, December 2026) and the 2022 orthophoto (positions: the dome's coloured disc, the slide's red roof
on its rubber floor). Generic play equipment of the same shape and colours, sizes estimated from the photos.

Run: .venv/bin/python assets/src/pegli_giochi.py -> assets/models/pegli_{cupola_giochi,torre_giochi,altalena_bilico}/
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

SRC = "survey:photos by the repository owner, Piazza Pegli, December 2026"
ORTHO = {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "position on the 10 cm orthophoto"}


def tube(a, b, r=0.03, sides=6):
    a, b = np.array(a, float), np.array(b, float)
    L = np.linalg.norm(b - a)
    c = trimesh.creation.cylinder(radius=r, height=L, sections=sides)
    c.apply_transform(trimesh.geometry.align_vectors((0, 0, 1), (b - a) / L))
    c.apply_translation((a + b) / 2)
    return c


def write(slug, B, meta):
    tris = B.save(MODELS / slug / "model.glb")
    meta.update({"license": "CC BY-SA 4.0", "author": "Francesco"})
    (MODELS / slug / "model.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    print(slug, tris, "triangles")


def dome():
    """geodesic climbing dome, 2.6 m across and 1.4 m high: the edges of a frequency-2 icosphere above the ground,
    bars in four colours as in IMG_4203"""
    R = 1.3
    ico = trimesh.creation.icosphere(subdivisions=1, radius=R)
    B = Builder()
    colours = ["#d8402e", "#2f7fc1", "#f2c230", "#3aa35b"]
    mats = [B.material("bar_" + c, mat("bar", hexrgb(c), 0.5, 0.2)) for c in colours]
    k = 0
    for i, j in ico.edges_unique:
        a, b = ico.vertices[i].copy(), ico.vertices[j].copy()
        if min(a[2], b[2]) < -0.05:                       # keep the upper half (z up in trimesh's sphere)
            continue
        a = (a[0], a[2] + 0.05, a[1]); b = (b[0], b[2] + 0.05, b[1])
        B.add(mats[k % 4], tube(a, b, 0.025))
        k += 1
    for v in ico.vertices:                                 # joints
        if v[2] >= -0.05:
            s = trimesh.creation.icosphere(subdivisions=0, radius=0.045)
            s.apply_translation((v[0], v[2] + 0.05, v[1]))
            B.add(mats[0], s)
    write("pegli_cupola_giochi", B, {
        "name": "Piazza Pegli, climbing dome of the playground", "x": 3243.4, "z": -317.2, "yaw": 0.0,
        "collide": [{"poly": [[round(R * math.cos(t), 2), round(R * math.sin(t), 2)] for t in np.linspace(0, 2 * math.pi, 12, endpoint=False)],
                     "top": 1.35}],
        "sources": [{"photo": SRC + " (IMG_4203)", "note": "shape and colours; size from the photo (no measurements)"}, ORTHO],
    })


def tower():
    """play tower (IMG_4204): a deck at 1.2 m under a red gabled roof, green posts, coloured side panels, a lower
    deck with a green climbing panel, two yellow slides (a long one to one side, a short one to the front), on its
    rubber floor"""
    B = Builder()
    post = B.material("post_green", mat("post_green", hexrgb("#3c9a4c"), 0.5, 0.1))
    deck = B.material("deck_red", mat("deck_red", hexrgb("#b8342c"), 0.7))
    roof = B.material("roof_red", mat("roof_red", hexrgb("#c8342a"), 0.6))
    pink = B.material("panel_pink", mat("panel_pink", hexrgb("#d86a8a"), 0.6))
    grey = B.material("panel_grey", mat("panel_grey", hexrgb("#c9c6c0"), 0.6))
    yel = B.material("slide_yellow", mat("slide_yellow", hexrgb("#f2b81e"), 0.4))
    rub = B.material("rubber", mat("rubber", hexrgb("#4a2e26"), 0.95))
    u, n = (1.0, 0.0), (0.0, 1.0)
    B.box(rub, (0, 0.02, 0), (8.0, 0.04, 5.5), u, n)                        # rubber floor
    def platform(cx, h, s, top):
        for dx in (-s / 2, s / 2):
            for dz in (-s / 2, s / 2):
                B.box(post, (cx + dx, top / 2, dz), (0.1, top, 0.1), u, n)
        B.box(deck, (cx, h, 0), (s, 0.06, s), u, n)
    platform(0.0, 1.2, 1.2, 2.5)
    platform(1.3, 0.8, 1.0, 1.6)
    B.box(grey, (0, 1.7, -0.6), (0.9, 0.8, 0.04), u, n)                      # panels of the main deck
    B.box(pink, (0, 1.55, 0.6), (0.9, 0.5, 0.04), u, n)
    B.box(post, (1.8, 1.2, 0.0), (0.04, 0.7, 0.8), u, n)                     # green climbing panel
    for sgn in (-1, 1):                                                       # gabled roof
        p = trimesh.creation.box((1.5, 0.05, 0.9))
        p.apply_transform(trimesh.transformations.rotation_matrix(sgn * 0.6, (1, 0, 0)))
        p.apply_translation((0, 2.75, sgn * 0.34))
        B.add(roof, p)
    def chute(x0, z0, h, L, heading):
        """a slide from (x0, h, z0) down along heading (radians in the xz plane), L long on the ground"""
        ang = math.atan2(h - 0.25, L)
        Ls = math.hypot(L, h - 0.25)
        for w, y, dz in ((0.5, 0.0, 0.0), (0.04, 0.12, 0.27), (0.04, 0.12, -0.27)):
            m = trimesh.creation.box((Ls, 0.04 if w > 0.1 else 0.2, w))
            m.apply_translation((0, y, dz))
            m.apply_transform(trimesh.transformations.rotation_matrix(-ang, (0, 0, 1)))
            m.apply_transform(trimesh.transformations.rotation_matrix(-heading, (0, 1, 0)))
            m.apply_translation((x0 + math.cos(heading) * L / 2, (h + 0.25) / 2 + 0.05, z0 + math.sin(heading) * L / 2))
            B.add(yel, m)
    chute(-0.6, 0.0, 1.2, 2.8, math.pi)                                       # long slide to one side
    chute(1.3, 0.5, 0.8, 1.6, math.pi / 2)                                    # short slide to the front
    write("pegli_torre_giochi", B, {
        "name": "Piazza Pegli, play tower with slides", "x": 3227.0, "z": -324.0, "yaw": round(math.radians(-15), 4),
        "collide": [{"box": [-0.65, -0.65, 1.85, 0.65], "top": 2.9}, {"floor": [-0.6, -0.6, 0.6, 0.6], "h": 1.23}],
        "sources": [{"photo": SRC + " (IMG_4204)", "note": "tower with a red roof, panels, two yellow slides; generic "
                     "shape and sizes estimated (no measurements)"},
                    {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "the red roof on the rubber floor, the floor's direction"}],
    })


def seesaw():
    """the red spring-free seesaw beside the olive tree (IMG_4203): 2.4 m beam on a central pivot"""
    B = Builder()
    red = B.material("seesaw_red", mat("seesaw_red", hexrgb("#c0392b"), 0.5, 0.2))
    steel = B.material("steel", mat("steel", hexrgb("#7d7f80"), 0.4, 0.6))
    u, n = (1.0, 0.0), (0.0, 1.0)
    B.box(steel, (0, 0.25, 0), (0.25, 0.5, 0.3), u, n)
    beam = trimesh.creation.box((2.4, 0.08, 0.22))
    beam.apply_transform(trimesh.transformations.rotation_matrix(0.2, (0, 0, 1)))
    beam.apply_translation((0, 0.52, 0))
    B.add(red, beam)
    for sx in (-1, 1):
        y = 0.52 + sx * math.sin(0.2) * 0.95
        B.box(red, (sx * 0.95, y + 0.25, 0), (0.05, 0.35, 0.05), u, n)          # handles
    write("pegli_altalena_bilico", B, {
        "name": "Piazza Pegli, seesaw", "x": 3234.0, "z": -321.5, "yaw": round(math.radians(35), 4),
        "collide": [{"box": [-0.2, -0.15, 0.2, 0.15], "top": 0.5}],
        "sources": [{"photo": SRC + " (IMG_4203)", "note": "shape and colour; position low confidence: placed beside "
                     "the olive tree from the photo, not visible on the orthophoto"}],
    })


if __name__ == "__main__":
    dome()
    tower()
    seesaw()
