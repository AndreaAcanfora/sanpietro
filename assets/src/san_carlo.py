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
H_ORDER = 8.4      # top of the lower pilasters
APEX = 15.0


def prism(points_xy, z0, z1):
    """Extrude a polygon in the XY plane between z0 and z1."""
    from shapely.geometry import Polygon
    m = trimesh.creation.extrude_polygon(Polygon(points_xy), z1 - z0)
    m.apply_translation((0, 0, z0))
    return m


def facade(m: Model):
    m.add("plaster_yellow", box(W, APEX - 2.2, 0.8, (0, (APEX - 2.2) / 2, 0.4)))
    m.add("stucco_white", box(W + 0.2, 0.7, 0.5, (0, 0.35, -0.1)))                       # plinth
    for x, w in ((-W / 2 + 0.5, 1.0), (W / 2 - 0.5, 1.0), (-2.35, 0.8), (2.35, 0.8)):    # lower pilasters
        m.add("stucco_white", box(w, H_ORDER - 0.7, 0.3, (x, 0.7 + (H_ORDER - 0.7) / 2, -0.15)))
        m.add("stucco_white", box(w + 0.2, 0.3, 0.42, (x, H_ORDER - 0.05, -0.2)))       # capitals
        m.add("stucco_white", box(w + 0.16, 0.25, 0.4, (x, 0.82, -0.2)))                 # bases
    m.add("stucco_white", box(W + 0.3, 0.9, 0.5, (0, H_ORDER + 0.55, -0.2)))             # entablature
    m.add("stucco_white", box(W + 0.7, 0.28, 0.8, (0, H_ORDER + 1.12, -0.3)))            # cornice
    top = H_ORDER + 1.26
    for x in (-W / 2 + 0.5, W / 2 - 0.5, -2.35, 2.35):                                    # attic pilasters
        m.add("stucco_white", box(0.7, 12.4 - top, 0.22, (x, (top + 12.4) / 2, -0.11)))
    m.add("stucco_white", box(W + 0.4, 0.45, 0.55, (0, 12.55, -0.22)))
    # pediment: yellow tympanum framed by white raking cornices, cross on the apex
    base = 12.78
    tri = [(-W / 2 - 0.2, base), (W / 2 + 0.2, base), (0, APEX)]
    m.add("plaster_yellow", prism(tri, -0.05, 0.6))
    slope = math.atan2(APEX - base, W / 2 + 0.2)
    run = math.hypot(W / 2 + 0.2, APEX - base)
    for s in (-1, 1):
        c = box(run + 0.5, 0.3, 0.75)
        c.apply_transform(trimesh.transformations.rotation_matrix(-s * slope, [0, 0, 1]))
        c.apply_translation((s * (W / 2 + 0.2) / 2, (base + APEX) / 2 + 0.12, -0.25))
        m.add("stucco_white", c)
    m.add("stucco_white", box(W + 0.6, 0.25, 0.7, (0, base + 0.05, -0.25)))
    m.add("stucco_white", box(0.14, 1.3, 0.14, (0, APEX + 0.8, 0)), box(0.75, 0.14, 0.14, (0, APEX + 1.05, 0)))
    # portal: dark wooden door in a white frame with a small pediment
    m.add("wood_dark", box(2.0, 3.9, 0.1, (0, 0.7 + 1.95, -0.02)))
    for x in (-1.2, 1.2):
        m.add("stucco_white", box(0.4, 4.3, 0.3, (x, 0.7 + 2.15, -0.12)))
    m.add("stucco_white", box(2.9, 0.45, 0.35, (0, 5.2, -0.15)))
    m.add("stucco_white", prism([(-1.65, 5.42), (1.65, 5.42), (0, 6.15)], -0.3, 0.0))
    # rose window between the portal and the entablature
    cy = 7.05
    ring = lathe([(0.95, -0.25), (1.25, -0.25), (1.25, 0.05), (0.95, 0.05)], seg=40)
    ring.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    ring.apply_translation((0, cy, -0.1))
    m.add("stucco_white", ring)
    glass = trimesh.creation.cylinder(radius=0.96, height=0.06, sections=40)
    glass.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    glass.apply_translation((0, cy, -0.02))
    m.add("stained_glass", glass)
    for k in range(8):                                   # tracery spokes
        a = k * math.pi / 4
        m.add("stucco_white", tube([(0, cy, -0.06), (0.95 * math.cos(a), cy + 0.95 * math.sin(a), -0.06)], 0.035, 4))


def tower(m: Model, cx, cz):
    S, TOP = 3.4, 17.6
    m.add("plaster_yellow", box(S, TOP, S, (cx, TOP / 2, cz)))
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.add("stucco_white", box(0.4, TOP, 0.4, (cx + sx * (S / 2 - 0.15), TOP / 2, cz + sz * (S / 2 - 0.15))))
    m.add("stucco_white", box(S + 0.3, 0.3, S + 0.3, (cx, 14.8, cz)), box(S + 0.4, 0.35, S + 0.4, (cx, TOP, cz)))
    # clock on the face towards the street
    face = trimesh.creation.cylinder(radius=0.62, height=0.08, sections=32)
    face.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    face.apply_translation((cx, 16.2, cz - S / 2 - 0.04))
    m.add("stucco_white", face)
    m.add("cast_iron", box(0.05, 0.45, 0.03, (cx, 16.38, cz - S / 2 - 0.1)), box(0.32, 0.05, 0.03, (cx + 0.15, 16.2, cz - S / 2 - 0.1)))
    # belfry: corner piers, an arched opening on each side, bell inside
    B0, B1 = TOP + 0.18, TOP + 3.0
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.add("plaster_yellow", box(0.8, B1 - B0, 0.8, (cx + sx * (S / 2 - 0.45), (B0 + B1) / 2, cz + sz * (S / 2 - 0.45))))
            m.add("stucco_white", box(0.3, B1 - B0, 0.3, (cx + sx * (S / 2 - 0.15), (B0 + B1) / 2, cz + sz * (S / 2 - 0.15))))
    for ang in range(4):
        R = trimesh.transformations.rotation_matrix(ang * math.pi / 2, [0, 1, 0])
        frame = box(S - 0.2, 0.9, 0.5, (0, B1 - 0.45, -S / 2 + 0.25))
        frame.apply_transform(R); frame.apply_translation((cx, 0, cz))
        m.add("plaster_yellow", frame)
    m.add("cast_iron", lathe([(0.0, 0.0), (0.5, 0.0), (0.42, 0.25), (0.3, 0.8), (0.0, 0.85)], seg=16).apply_translation((cx, B0 + 0.6, cz)))
    m.add("stucco_white", box(S + 0.5, 0.35, S + 0.5, (cx, B1 + 0.17, cz)))
    # octagonal drum and small dome, cross on top
    drum = lathe([(1.25, B1 + 0.35), (1.25, B1 + 1.2), (1.35, B1 + 1.3), (1.0, B1 + 1.9), (0.45, B1 + 2.35), (0.15, B1 + 2.5), (0.0, B1 + 2.5)], seg=8)
    drum.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 8, [0, 1, 0]))
    drum.apply_translation((cx, 0, cz))
    m.add("plaster_yellow", drum)
    m.add("cast_iron", box(0.08, 1.0, 0.08, (cx, B1 + 3.0, cz)), box(0.5, 0.08, 0.08, (cx, B1 + 3.2, cz)))


def build() -> Model:
    m = Model()
    facade(m)
    tower(m, 3.7, 4.6)
    return m


if __name__ == "__main__":
    out = Path(__file__).resolve().parent.parent / "models" / "chiesa_san_carlo"
    L.OUT = out
    info = build().save("model")
    print(info)
