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
    """Photo 4120 (and 4112, 4114): square shaft about 4 m wide, yellow with narrow white corner pilasters,
    white string courses and small square windows; clock stage narrowing with concave scroll shoulders
    and round medallions; belfry with an arched opening on each side and the bell in view; cornice,
    small attic and cross. LiDAR 2008: about 27 m to the top."""
    S, SHAFT = 4.0, 17.4
    m.add("plaster_yellow", box(S, SHAFT, S, (cx, SHAFT / 2, cz)))
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.add("stucco_white", box(0.3, SHAFT, 0.3, (cx + sx * (S / 2 - 0.1), SHAFT / 2, cz + sz * (S / 2 - 0.1))))
    for y in (6.6, 12.0):
        m.add("stucco_white", box(S + 0.12, 0.22, S + 0.12, (cx, y, cz)))
    m.add("stucco_white", box(S + 0.35, 0.35, S + 0.35, (cx, SHAFT, cz)))
    for y in (8.6, 14.0):                                  # small square windows
        for ang in range(4):
            w = box(0.45, 0.55, 0.06, (0, y, -S / 2 - 0.01))
            w.apply_transform(trimesh.transformations.rotation_matrix(ang * math.pi / 2, [0, 1, 0]))
            w.apply_translation((cx, 0, cz))
            m.add("cast_iron", w)
    # clock stage: core 2.8 m with concave shoulders down to the full width of the shaft
    C0, C1, core = SHAFT + 0.18, SHAFT + 3.6, 2.8
    m.add("plaster_yellow", box(core, C1 - C0, core, (cx, (C0 + C1) / 2, cz)))
    prof = [(core / 2, C0), (S / 2, C0)] + [(S / 2 - (S - core) / 2 * math.sin(t), C0 + 2.2 * (1 - math.cos(t)))
                                          for t in np.linspace(0.2, math.pi / 2, 7)]
    for ang in range(4):
        sh = prism(prof, -core / 2, core / 2)              # shoulder on the +x side, extruded along z
        sh.apply_transform(trimesh.transformations.rotation_matrix(ang * math.pi / 2, [0, 1, 0]))
        sh.apply_translation((cx, 0, cz))
        m.add("plaster_yellow", sh)
    for ang in range(4):
        R = trimesh.transformations.rotation_matrix(ang * math.pi / 2, [0, 1, 0])
        for sx in (-1, 1):                                 # round medallions on the shoulders
            d = trimesh.creation.cylinder(radius=0.32, height=0.06, sections=20)
            d.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
            d.apply_translation((sx * 1.62, C0 + 0.75, -S / 2 - 0.02))
            d.apply_transform(R); d.apply_translation((cx, 0, cz))
            m.add("stucco_white", d)
        panel = box(1.3, 1.4, 0.06, (0, C0 + 1.4, -core / 2 - 0.03))
        panel.apply_transform(R); panel.apply_translation((cx, 0, cz))
        m.add("stucco_white", panel)
    clock = trimesh.creation.cylinder(radius=0.48, height=0.05, sections=32)
    clock.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    clock.apply_translation((cx, C0 + 1.4, cz - core / 2 - 0.09))
    m.add("marble", clock)
    m.add("cast_iron", box(0.04, 0.36, 0.02, (cx, C0 + 1.55, cz - core / 2 - 0.13)), box(0.28, 0.04, 0.02, (cx + 0.13, C0 + 1.4, cz - core / 2 - 0.13)))
    m.add("stucco_white", box(core + 0.3, 0.3, core + 0.3, (cx, C1, cz)))
    # belfry: piers with white pilasters, an arch on each side, the bell
    B0, B1 = C1 + 0.15, C1 + 3.3
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.add("plaster_yellow", box(0.6, B1 - B0, 0.6, (cx + sx * (core / 2 - 0.3), (B0 + B1) / 2, cz + sz * (core / 2 - 0.3))))
            m.add("stucco_white", box(0.24, B1 - B0, 0.24, (cx + sx * (core / 2 - 0.08), (B0 + B1) / 2, cz + sz * (core / 2 - 0.08))))
    for ang in range(4):
        R = trimesh.transformations.rotation_matrix(ang * math.pi / 2, [0, 1, 0])
        top = prism([(-1.4, 0.0), (1.4, 0.0), (1.4, 0.95), (-1.4, 0.95)], 0, 0.5)
        top.apply_translation((0, B1 - 0.95, -core / 2))
        top.apply_transform(R); top.apply_translation((cx, 0, cz))
        m.add("plaster_yellow", top)
        ys = B1 - 1.8                                     # springing of the arch, white voussoirs
        for k in range(9):
            t = math.pi * k / 8
            v = box(0.16, 0.16, 0.52, (0.84 * math.cos(t), ys + 0.84 * math.sin(t), -core / 2 + 0.25))
            v.apply_transform(R); v.apply_translation((cx, 0, cz))
            m.add("stucco_white", v)
        sill = box(1.9, 0.12, 0.6, (0, B0 + 0.55, -core / 2 + 0.25))
        sill.apply_transform(R); sill.apply_translation((cx, 0, cz))
        m.add("stucco_white", sill)
    m.add("cast_iron", lathe([(0.0, 0.0), (0.45, 0.0), (0.38, 0.22), (0.27, 0.72), (0.0, 0.78)], seg=16).apply_translation((cx, B0 + 1.1, cz)))
    m.add("stucco_white", box(core + 0.45, 0.35, core + 0.45, (cx, B1 + 0.17, cz)))
    m.add("plaster_yellow", box(core - 0.4, 0.6, core - 0.4, (cx, B1 + 0.65, cz)))
    m.add("stucco_white", box(core - 0.2, 0.12, core - 0.2, (cx, B1 + 0.98, cz)))
    m.add("cast_iron", box(0.07, 0.9, 0.07, (cx, B1 + 1.5, cz)), box(0.45, 0.07, 0.07, (cx, B1 + 1.65, cz)))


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
