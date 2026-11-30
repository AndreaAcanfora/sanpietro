"""Facade and bell tower of the church of San Carlo Borromeo, Carloforte (west end of the street from
Piazza della Repubblica). The nave is the generated building osmw1340049667; this model adds what the
generator cannot draw: the neoclassical facade and the bell tower behind its south corner.

Reference: the owner's photos IMG_4089, 4093, 4095 (November 2026) and photo 2 of summer 2026; facade
width from the OSM outline (11.2 m), heights estimated from the photos (no survey on site).

Model frame: facade on the plane z = 0 facing -z, x across the facade (+x = left for a viewer facing it,
south once placed), origin at the middle of the facade on the ground.
Run: python assets/src/san_carlo.py  ->  assets/models/chiesa_san_carlo/model.glb
"""
import math
from pathlib import Path

import numpy as np
import trimesh

import library as L
from library import Model, box, lathe, tube

W = 11.2           # facade width
APEX = 16.5        # top of the pediment
TOWER = (8.25, 16.9)    # bell tower centre in the model frame: OSM way 1340048120, south of the nave


def prism(points_xy, z0, z1):
    """Extrude a polygon in the XY plane between z0 and z1."""
    from shapely.geometry import Polygon
    m = trimesh.creation.extrude_polygon(Polygon(points_xy), z1 - z0)
    m.apply_translation((0, 0, z0))
    return m


def pilaster(m, x, y0, y1, w, depth=0.28):
    m.add("stucco_white", box(w, y1 - y0, depth, (x, (y0 + y1) / 2, -depth / 2)))
    m.add("stucco_white", box(w + 0.18, 0.28, depth + 0.12, (x, y1 - 0.14, -(depth + 0.12) / 2)))   # capital
    m.add("stucco_white", box(w + 0.14, 0.3, depth + 0.1, (x, y0 + 0.15, -(depth + 0.1) / 2)))     # base


def facade(m: Model):
    """Photo 4115 (close-up): two orders. Lower: four broad white pilasters, portal with an inscription
    frieze (DIVO CAROLO) and a small pediment, entablature with a strong cornice. Upper: four narrower
    pilasters, rose window in a thick white ring, entablature, pediment with a wrought-iron cross."""
    m.add("plaster_yellow", box(W, 14.0, 0.8, (0, 7.0, 0.4)))
    m.add("stucco_white", box(W + 0.2, 0.6, 0.45, (0, 0.3, -0.12)))                          # plinth
    for x, w in ((-W / 2 + 0.6, 1.2), (W / 2 - 0.6, 1.2), (-2.55, 0.95), (2.55, 0.95)):
        pilaster(m, x, 0.6, 7.8, w)
    # lower entablature: architrave, frieze (yellow wall shows between), projecting cornice
    m.add("stucco_white", box(W + 0.25, 0.45, 0.42, (0, 8.02, -0.2)))
    m.add("stucco_white", box(W + 0.25, 0.25, 0.3, (0, 8.75, -0.15)))
    m.add("stucco_white", box(W + 0.7, 0.3, 0.75, (0, 9.4, -0.3)), box(W + 0.5, 0.18, 0.6, (0, 9.18, -0.25)))
    # upper order, a little narrower
    WU = W - 0.6
    for x, w in ((-WU / 2 + 0.5, 0.85), (WU / 2 - 0.5, 0.85), (-2.25, 0.75), (2.25, 0.75)):
        pilaster(m, x, 9.55, 13.3, w, 0.22)
    m.add("stucco_white", box(WU + 0.3, 0.35, 0.4, (0, 13.48, -0.18)))
    m.add("stucco_white", box(WU + 0.7, 0.3, 0.7, (0, 13.95, -0.28)))
    # pediment
    base = 14.1
    tri = [(-WU / 2 - 0.3, base), (WU / 2 + 0.3, base), (0, APEX)]
    m.add("plaster_yellow", prism(tri, -0.05, 0.6))
    slope = math.atan2(APEX - base, WU / 2 + 0.3)
    run = math.hypot(WU / 2 + 0.3, APEX - base)
    for sg in (-1, 1):
        c = box(run + 0.45, 0.3, 0.75)
        c.apply_transform(trimesh.transformations.rotation_matrix(-sg * slope, [0, 0, 1]))
        c.apply_translation((sg * (WU / 2 + 0.3) / 2, (base + APEX) / 2 + 0.12, -0.25))
        m.add("stucco_white", c)
    # wrought-iron cross with small scrolls
    m.add("cast_iron", box(0.07, 1.7, 0.07, (0, APEX + 0.9, 0)), box(0.9, 0.07, 0.07, (0, APEX + 1.25, 0)))
    for sx in (-1, 1):
        v = [(x, y, 0.0) for x, y, _ in L.volute(sx * 0.18, APEX + 0.55, 0.1, 1.2, 0.0, sx)]
        m.add("cast_iron", tube(v, 0.015, 4))
    # portal: panelled door, white frame, frieze with the inscription, small pediment
    m.add("wood_dark", box(1.9, 3.7, 0.12, (0, 0.6 + 1.85, -0.02)))
    for x in (-1.12, 1.12):
        m.add("stucco_white", box(0.34, 4.3, 0.3, (x, 0.6 + 2.15, -0.12)))
    m.add("stucco_white", box(2.6, 0.75, 0.32, (0, 5.25, -0.14)))           # DIVO CAROLO frieze
    m.add("stucco_white", box(2.9, 0.18, 0.42, (0, 5.7, -0.18)))
    m.add("stucco_white", prism([(-1.55, 5.79), (1.55, 5.79), (0, 6.45)], -0.38, 0.0))
    # rose window in the upper order
    cy = 11.3
    ring = trimesh.creation.annulus(r_min=0.88, r_max=1.28, height=0.33, sections=48)   # axis along z
    ring.apply_translation((0, cy, -0.12))
    m.add("stucco_white", ring)
    glass = trimesh.creation.cylinder(radius=0.9, height=0.06, sections=40)
    glass.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    glass.apply_translation((0, cy, -0.02))
    m.add("stained_glass", glass)
    # south side: lower wing with a curved scroll shoulder (photo 4115, left)
    m.add("plaster_yellow", box(1.6, 9.2, 4.0, (W / 2 + 0.8, 4.6, 2.2)))
    prof = [(0.0, 9.2), (1.6, 9.2)] + [(1.6 - 1.6 * math.sin(t), 9.2 + 2.2 * (1 - math.cos(t))) for t in np.linspace(0.15, math.pi / 2, 8)]
    m.add("plaster_yellow", prism([(W / 2 + x, y) for x, y in prof[1:]] + [(W / 2, 9.2)], 0.2, 4.0))


def tower(m: Model, cx, cz):
    """Photos 4112, 4114: square bell tower, yellow with white corner pilasters, clock, belfry with an
    arched opening on each side and the bell in view, cornice, small dome with a cross."""
    S, TOP = 3.6, 20.6   # LiDAR 2008: about 26.5 m to the top of the cross
    m.add("plaster_yellow", box(S, TOP, S, (cx, TOP / 2, cz)))
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.add("stucco_white", box(0.42, TOP, 0.42, (cx + sx * (S / 2 - 0.16), TOP / 2, cz + sz * (S / 2 - 0.16))))
    m.add("stucco_white", box(S + 0.3, 0.3, S + 0.3, (cx, TOP - 2.2, cz)), box(S + 0.45, 0.4, S + 0.45, (cx, TOP, cz)))
    face = trimesh.creation.cylinder(radius=0.55, height=0.08, sections=32)
    face.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    face.apply_translation((cx, TOP - 1.1, cz - S / 2 - 0.04))
    m.add("stucco_white", face)
    m.add("cast_iron", box(0.05, 0.4, 0.03, (cx, TOP - 0.93, cz - S / 2 - 0.1)), box(0.3, 0.05, 0.03, (cx + 0.14, TOP - 1.1, cz - S / 2 - 0.1)))
    B0, B1 = TOP + 0.2, TOP + 3.2
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.add("plaster_yellow", box(0.85, B1 - B0, 0.85, (cx + sx * (S / 2 - 0.42), (B0 + B1) / 2, cz + sz * (S / 2 - 0.42))))
            m.add("stucco_white", box(0.32, B1 - B0, 0.32, (cx + sx * (S / 2 - 0.16), (B0 + B1) / 2, cz + sz * (S / 2 - 0.16))))
    for ang in range(4):
        R = trimesh.transformations.rotation_matrix(ang * math.pi / 2, [0, 1, 0])
        spandrel = box(S - 0.2, 0.8, 0.5, (0, B1 - 0.4, -S / 2 + 0.25))
        spandrel.apply_transform(R); spandrel.apply_translation((cx, 0, cz))
        m.add("plaster_yellow", spandrel)
    m.add("cast_iron", lathe([(0.0, 0.0), (0.5, 0.0), (0.42, 0.25), (0.3, 0.8), (0.0, 0.85)], seg=16).apply_translation((cx, B0 + 0.8, cz)))
    m.add("stucco_white", box(S + 0.55, 0.4, S + 0.55, (cx, B1 + 0.2, cz)))
    cap = lathe([(1.2, B1 + 0.4), (1.2, B1 + 0.9), (1.0, B1 + 1.3), (0.55, B1 + 1.75), (0.2, B1 + 1.95), (0.0, B1 + 2.0)], seg=8)
    cap.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 8, [0, 1, 0]))
    cap.apply_translation((cx, 0, cz))
    m.add("plaster_yellow", cap)
    m.add("stucco_white", lathe([(0.12, B1 + 1.95), (0.18, B1 + 2.15), (0.0, B1 + 2.3)], seg=8).apply_translation((cx, 0, cz)))
    m.add("cast_iron", box(0.07, 0.9, 0.07, (cx, B1 + 2.7, cz)), box(0.45, 0.07, 0.07, (cx, B1 + 2.85, cz)))


def build() -> Model:
    m = Model()
    facade(m)
    tower(m, *TOWER)
    return m


if __name__ == "__main__":
    out = Path(__file__).resolve().parent.parent / "models" / "chiesa_san_carlo"
    L.OUT = out
    info = build().save("model")
    print(info)
