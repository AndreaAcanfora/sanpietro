"""Reusable street furniture of Carloforte, generated as GLB files (metres, +Y up, origin on the ground).

Modelled from the owner's photos of the waterfront and Piazza Carlo Emanuele III (November 2026).
Dimensions are estimates from the photos (no measurements on site): every model keeps its
main sizes as named constants so they can be corrected.

Materials named `lamp_light` are lamp glass: the client makes them glow at night.

Run: python assets/src/library.py  ->  assets/library/<name>.glb
"""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np
import trimesh
from trimesh.visual.material import PBRMaterial

OUT = Path(__file__).resolve().parent.parent / "library"

MATERIALS = {
    "cast_iron": PBRMaterial(name="cast_iron", baseColorFactor=[58, 62, 62, 255], metallicFactor=0.55, roughnessFactor=0.5),
    "black_steel": PBRMaterial(name="black_steel", baseColorFactor=[34, 36, 38, 255], metallicFactor=0.5, roughnessFactor=0.45),
    "lamp_light": PBRMaterial(name="lamp_light", baseColorFactor=[236, 232, 218, 255], metallicFactor=0.0, roughnessFactor=0.3),
    "granite": PBRMaterial(name="granite", baseColorFactor=[196, 194, 188, 255], metallicFactor=0.0, roughnessFactor=0.75),
    "sandstone": PBRMaterial(name="sandstone", baseColorFactor=[203, 166, 110, 255], metallicFactor=0.0, roughnessFactor=0.9),
    "marble": PBRMaterial(name="marble", baseColorFactor=[234, 230, 220, 255], metallicFactor=0.0, roughnessFactor=0.45),
    "canvas": PBRMaterial(name="canvas", baseColorFactor=[236, 229, 210, 255], metallicFactor=0.0, roughnessFactor=0.9, doubleSided=True),
    "rattan": PBRMaterial(name="rattan", baseColorFactor=[38, 38, 40, 255], metallicFactor=0.0, roughnessFactor=0.8),
    "glass_top": PBRMaterial(name="glass_top", baseColorFactor=[60, 70, 72, 255], metallicFactor=0.2, roughnessFactor=0.1),
}


# ----------------------------------------------------------------------------- geometry helpers

def lathe(profile, seg=32, mod=None, cap_top=True, cap_bottom=True) -> trimesh.Trimesh:
    """Surface of revolution around +Y. profile: [(radius, y), ...] bottom to top.
    mod(theta, y) -> radius multiplier (flutes, lobes)."""
    prof = np.asarray(profile, float)
    th = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    verts = []
    for r, y in prof:
        for t in th:
            k = mod(t, y) if mod else 1.0
            verts.append((r * k * math.cos(t), y, r * k * math.sin(t)))
    faces = []
    n = len(prof)
    for i in range(n - 1):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg
            c, d = a + seg, b + seg
            faces += [(a, c, b), (b, c, d)]
    verts = list(verts)
    if cap_bottom and prof[0][0] > 1e-4:
        verts.append((0, prof[0][1], 0))
        ci = len(verts) - 1
        faces += [(ci, j, (j + 1) % seg) for j in range(seg)]
    if cap_top and prof[-1][0] > 1e-4:
        verts.append((0, prof[-1][1], 0))
        ci = len(verts) - 1
        base = (n - 1) * seg
        faces += [(ci, base + (j + 1) % seg, base + j) for j in range(seg)]
    m = trimesh.Trimesh(np.array(verts), np.array(faces), process=True)
    m.fix_normals()
    return m


def tube(points, radius, sides=8, radius_end=None) -> trimesh.Trimesh:
    """Tube along a 3D polyline (parallel-transport frames), optional taper."""
    P = np.asarray(points, float)
    n = len(P)
    radii = np.linspace(radius, radius if radius_end is None else radius_end, n)
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9
    ref = np.array([0, 0, 1.0]) if abs(T[0][2]) < 0.9 else np.array([1.0, 0, 0])
    N = np.cross(T[0], ref); N /= np.linalg.norm(N)
    verts, faces = [], []
    for i in range(n):
        if i > 0:
            v = np.cross(T[i - 1], T[i])
            s = np.linalg.norm(v)
            if s > 1e-8:
                v /= s
                ang = math.atan2(s, np.dot(T[i - 1], T[i]))
                N = N * math.cos(ang) + np.cross(v, N) * math.sin(ang) + v * np.dot(v, N) * (1 - math.cos(ang))
        B = np.cross(T[i], N)
        for k in range(sides):
            a = 2 * math.pi * k / sides
            verts.append(P[i] + radii[i] * (math.cos(a) * N + math.sin(a) * B))
    for i in range(n - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            faces += [(a, b, a + sides), (b, b + sides, a + sides)]
    verts.append(P[0]); verts.append(P[-1])
    s0, s1 = len(verts) - 2, len(verts) - 1
    faces += [(s0, (k + 1) % sides, k) for k in range(sides)]
    last = (n - 1) * sides
    faces += [(s1, last + k, last + (k + 1) % sides) for k in range(sides)]
    m = trimesh.Trimesh(np.array(verts), np.array(faces), process=True)
    m.fix_normals()
    return m


def spline(ctrl, samples=24):
    """Catmull-Rom through control points."""
    C = np.asarray(ctrl, float)
    C = np.vstack([C[0] * 2 - C[1], C, C[-1] * 2 - C[-2]])
    out = []
    for i in range(1, len(C) - 2):
        p0, p1, p2, p3 = C[i - 1], C[i], C[i + 1], C[i + 2]
        for t in np.linspace(0, 1, max(2, samples // (len(C) - 3)), endpoint=False):
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(C[-2])
    return np.array(out)


def box(sx, sy, sz, at=(0, 0, 0), rot_y=0.0) -> trimesh.Trimesh:
    m = trimesh.creation.box((sx, sy, sz))
    if rot_y:
        m.apply_transform(trimesh.transformations.rotation_matrix(rot_y, [0, 1, 0]))
    m.apply_translation(at)
    return m


def disc(r, thick, at, axis="y", seg=24) -> trimesh.Trimesh:
    m = trimesh.creation.cylinder(radius=r, height=thick, sections=seg)
    if axis == "y":
        m.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    elif axis == "x":
        m.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [0, 1, 0]))
    m.apply_translation(at)
    return m


def volute(cx, cy, r0, turns=1.4, start=0.0, sign=1, n=40):
    """Spiral in the XY plane winding inwards (scrollwork)."""
    pts = []
    for i in range(n):
        t = i / (n - 1)
        a = start + sign * t * turns * 2 * math.pi
        r = r0 * (1 - 0.75 * t)
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a), 0))
    return pts


class Model:
    def __init__(self):
        self.parts: dict[str, list[trimesh.Trimesh]] = {}

    def add(self, mat: str, *meshes):
        self.parts.setdefault(mat, []).extend(meshes)

    def rotated_copy(self, angle):
        m = Model()
        R = trimesh.transformations.rotation_matrix(angle, [0, 1, 0])
        for k, v in self.parts.items():
            m.parts[k] = [x.copy().apply_transform(R) for x in v]
        return m

    def merge(self, other: "Model"):
        for k, v in other.parts.items():
            self.add(k, *v)

    def save(self, name: str) -> dict:
        scene = trimesh.Scene()
        tris = 0
        for mat, meshes in self.parts.items():
            m = trimesh.util.concatenate(meshes)
            m.visual = trimesh.visual.TextureVisuals(material=MATERIALS[mat])
            scene.add_geometry(m, node_name=f"{name}_{mat}", geom_name=f"{name}_{mat}")
            tris += len(m.faces)
        OUT.mkdir(parents=True, exist_ok=True)
        (OUT / f"{name}.glb").write_bytes(scene.export(file_type="glb"))
        lo, hi = scene.bounds
        return {"name": name, "triangles": tris, "size_m": [round(float(v), 2) for v in (hi - lo)]}


# ----------------------------------------------------------------------------- shared parts

def flutes(n=16, depth=0.07):
    return lambda t, y: 1 + depth * math.cos(n * t)


def acanthus(y0, y1, n=8, depth=0.12):
    def f(t, y):
        if y0 <= y <= y1:
            w = math.sin(math.pi * (y - y0) / (y1 - y0))
            return 1 + depth * w * (0.5 + 0.5 * math.cos(n * t))
        return 1.0
    return f


def bell_lamp(m: Model, x, y_bottom, z, r=0.34, h=0.39):
    """Cast-iron shade as in the photos: rounded cylindrical head, trumpet flare to a wide skirt with a
    small lip, flat diffuser underneath."""
    k = h / 0.39
    prof = [(r, 0), (r * 1.015, 0.012 * k), (r * 0.97, 0.028 * k), (r * 0.8, 0.05 * k), (r * 0.59, 0.085 * k),
            (r * 0.47, 0.12 * k), (r * 0.43, 0.17 * k), (r * 0.43, 0.22 * k), (r * 0.41, 0.25 * k), (r * 0.35, 0.29 * k),
            (r * 0.25, 0.32 * k), (r * 0.15, 0.34 * k), (r * 0.09, 0.36 * k), (r * 0.1, 0.38 * k), (0.0, h)]
    shade = lathe(prof, seg=32)
    shade.apply_translation((x, y_bottom, z))
    m.add("cast_iron", shade)
    m.add("lamp_light", disc(r * 0.9, 0.02, (x, y_bottom + 0.02, z)))
    m.add("cast_iron", lathe([(0.03, h), (0.04, h + 0.03), (0.02, h + 0.07), (0.0, h + 0.08)], seg=10).apply_translation((x, y_bottom, z)))


def ornate_base(m: Model, kind="round"):
    """Cast-iron column base: moulded foot, fluted drum, acanthus bulb (photo 14)."""
    prof = [(0.34, 0), (0.34, 0.1), (0.29, 0.15), (0.29, 0.2), (0.24, 0.26), (0.19, 0.33), (0.18, 0.68), (0.21, 0.72),
            (0.25, 0.8), (0.26, 0.95), (0.22, 1.08), (0.15, 1.16), (0.17, 1.2), (0.22, 1.32), (0.23, 1.45), (0.17, 1.56),
            (0.1, 1.64), (0.11, 1.7), (0.085, 1.74)]

    def mod(t, y):
        k = 1.0
        if 0.33 < y < 0.68:
            k *= 1 + 0.05 * math.cos(20 * t)
        if 0.78 < y < 1.06 or 1.22 < y < 1.5:
            k *= acanthus(0.78, 1.5, n=10, depth=0.2)(t, y)
            k *= 1 + 0.03 * math.cos(40 * t)
        return k
    m.add("cast_iron", lathe(prof, seg=48, mod=mod))
    return 1.74


def fluted_shaft(m: Model, y0, y1, r0=0.085, r1=0.065, rings=()):
    m.add("cast_iron", lathe([(r0, y0), (r1, y1)], seg=40, mod=flutes(16, 0.06), cap_top=False, cap_bottom=False))
    for y in rings:
        m.add("cast_iron", lathe([(r1 * 1.05, y - 0.05), (r1 * 1.45, y - 0.02), (r1 * 1.45, y + 0.03), (r1 * 1.05, y + 0.06)], seg=24))


def cage(m: Model, y0, y1, r=0.11, n=4):
    """Thin decorative rods around the stem between the arms' collars (photos 1, 11)."""
    for k in range(n):
        a = k * 2 * math.pi / n + math.pi / n
        pts = spline([(r * 0.5 * math.cos(a), y0, r * 0.5 * math.sin(a)), (r * math.cos(a), (y0 * 2 + y1) / 3, r * math.sin(a)),
                      (r * math.cos(a), (y0 + y1 * 2) / 3, r * math.sin(a)), (r * 0.5 * math.cos(a), y1, r * 0.5 * math.sin(a))], 16)
        m.add("cast_iron", tube(pts, 0.012, 5))


def finial(m: Model, y, height=0.5):
    """Ring, ball and spike (photos 1, 11)."""
    m.add("cast_iron", lathe([(0.0, y), (0.06, y + 0.01), (0.06, y + 0.04), (0.04, y + 0.05), (0.07, y + 0.08),
                              (0.105, y + 0.14), (0.08, y + 0.21), (0.03, y + 0.24), (0.035, y + 0.25), (0.012, y + height),
                              (0.0, y + height + 0.02)], seg=20))


def scroll_arm(m: Model, angle, ya, reach, lamp_drop=0.12, rosette=True, radius=0.028, root_drop=0.55):
    """Arm as in photos 1 and 11, in its plane (x outwards), then rotated by `angle` around Y:
    a vertical root bar beside the stem (pendant drop below), a large round arc over the top coming
    down on the outer side to the lamp, and an inner spiral ending in a rosette."""
    a = Model()
    x0 = 0.11
    rc = (reach - x0) / 2
    cx, cy = x0 + rc, ya + 0.12
    a.add("cast_iron", tube([(x0, ya - root_drop, 0), (x0, cy, 0)], radius * 0.9, 8))
    a.add("cast_iron", lathe([(0.0, -0.1), (0.025, -0.07), (0.03, -0.03), (0.02, 0.0)], seg=10).apply_translation((x0, ya - root_drop, 0)))
    arc = [(cx - rc * math.cos(t), cy + rc * math.sin(t), 0) for t in np.linspace(0, math.pi, 28)]
    arc += [(reach + 0.004, cy - 0.12, 0), (reach, cy - 0.3, 0)]
    a.add("cast_iron", tube(arc, radius, 9))
    for t in (0.3, 0.62, 0.8):  # leaf bosses along the arc
        bx, by = cx - rc * math.cos(t * math.pi), cy + rc * math.sin(t * math.pi)
        boss = trimesh.creation.icosphere(1, radius * 1.25); boss.apply_translation((bx, by, 0)); a.add("cast_iron", boss)
    inner = spline([(x0, ya - 0.18, 0), (x0 + rc * 0.55, ya - 0.25, 0), (x0 + rc * 1.35, ya - 0.12, 0), (x0 + rc * 1.6, ya + 0.05, 0),
                    (cx + rc * 0.35, cy + rc * 0.3, 0), (cx, cy + rc * 0.42, 0), (cx - rc * 0.3, cy + rc * 0.15, 0),
                    (cx - rc * 0.15, cy - rc * 0.1, 0), (cx + rc * 0.05, cy, 0)], 60)
    a.add("cast_iron", tube(inner, radius * 0.55, 6))
    if rosette:
        a.add("cast_iron", disc(rc * 0.32, 0.03, (cx - 0.02, cy + 0.02, 0), axis="z", seg=18))
        a.add("cast_iron", disc(rc * 0.17, 0.06, (cx - 0.02, cy + 0.02, 0), axis="z", seg=12))
    hook_y = cy - 0.3
    a.add("cast_iron", lathe([(0.0, -0.02), (0.03, 0.0), (0.035, 0.03), (0.0, 0.06)], seg=10).apply_translation((reach, hook_y - 0.04, 0)))
    a.add("cast_iron", tube([(reach, hook_y, 0), (reach, hook_y - lamp_drop, 0)], 0.016, 6))
    bell_lamp(a, reach, hook_y - lamp_drop - 0.42, 0, r=0.37, h=0.42)
    m.merge(a.rotated_copy(angle))


# ----------------------------------------------------------------------------- assets

def lamp_lungomare_double() -> Model:
    """Photo 1: tall waterfront lamp, square pedestal, two scroll arms, central finial. ~7.4 m."""
    m = Model()
    m.add("cast_iron", box(0.66, 0.1, 0.66, (0, 0.05, 0)), box(0.5, 0.84, 0.5, (0, 0.52, 0)),
          box(0.6, 0.06, 0.6, (0, 0.97, 0)), box(0.66, 0.05, 0.66, (0, 1.02, 0)))
    for s in (-1, 1):  # recessed panels on the pedestal
        m.add("cast_iron", box(0.36, 0.55, 0.02, (0, 0.55, s * 0.255)), box(0.02, 0.55, 0.36, (s * 0.255, 0.55, 0)))
    base = [(0.2, 1.045), (0.22, 1.09), (0.17, 1.14), (0.24, 1.36), (0.25, 1.55), (0.18, 1.74), (0.1, 1.9), (0.13, 1.95),
            (0.13, 2.02), (0.095, 2.06)]
    m.add("cast_iron", lathe(base, seg=44, mod=acanthus(1.14, 1.8, n=8, depth=0.14)))
    fluted_shaft(m, 2.06, 5.4, 0.095, 0.07, rings=(3.1, 5.4))
    m.add("cast_iron", lathe([(0.06, 5.45), (0.05, 6.85)], seg=16, cap_top=False, cap_bottom=False))
    for y in (5.85, 6.35, 6.8):
        m.add("cast_iron", lathe([(0.05, y - 0.03), (0.075, y), (0.075, y + 0.04), (0.05, y + 0.07)], seg=16))
    finial(m, 6.87, 0.55)
    for ang in (0.0, math.pi):
        scroll_arm(m, ang, 6.4, 0.95, lamp_drop=0.1, radius=0.03, root_drop=0.85)
    return m


def lamp_lungomare_swan() -> Model:
    """Photos 5, 9, 10: lamp along the tree row: ornate base, fluted shaft, one swan-neck arm with a
    scroll, bell lamp hanging forward (-Z). ~5.6 m."""
    m = Model()
    top = ornate_base(m)
    fluted_shaft(m, top, 4.7, 0.085, 0.065, rings=(2.8, 4.7))
    neck = spline([(0, 4.7, 0), (0, 5.05, 0), (0, 5.3, -0.15), (0, 5.42, -0.45), (0, 5.4, -0.8), (0, 5.3, -1.08),
                   (0, 5.16, -1.16), (0, 5.06, -1.1), (0, 5.08, -1.0), (0, 5.15, -1.02)], 60)
    m.add("cast_iron", tube(neck, 0.032, 9, radius_end=0.022))
    curl = [(p[2], p[1], 0) for p in volute(-0.32, 5.12, 0.11, turns=1.3, start=math.pi * 0.5, sign=1)]
    curl = [(0, y, x) for x, y, _ in curl]
    m.add("cast_iron", tube(curl, 0.014, 6))
    m.add("cast_iron", tube([(0, 5.22, -1.05), (0, 5.0, -1.05)], 0.015, 6))
    bell_lamp(m, 0, 4.62, -1.05, r=0.3, h=0.36)
    return m


def lamp_piazza_four() -> Model:
    """Photos 10, 11, 14, 16: square lamp, big acanthus base, four scroll arms, central finial. ~6.4 m."""
    m = Model()
    top = ornate_base(m)
    fluted_shaft(m, top, 4.6, 0.085, 0.065, rings=(3.0, 4.6))
    m.add("cast_iron", lathe([(0.055, 4.65), (0.045, 5.75)], seg=16, cap_top=False, cap_bottom=False))
    for y in (4.95, 5.35, 5.7):
        m.add("cast_iron", lathe([(0.045, y - 0.03), (0.07, y), (0.07, y + 0.04), (0.045, y + 0.07)], seg=16))
    finial(m, 5.77, 0.5)
    for k in range(4):
        big = k % 2 == 0
        scroll_arm(m, k * math.pi / 2, 5.35 if big else 5.05, 0.95 if big else 0.72, lamp_drop=0.08 if big else 0.06,
                   radius=0.03 if big else 0.026, root_drop=0.7 if big else 0.55)
    return m


def lamp_quay_lantern() -> Model:
    """Photos 3, 4: quay lamp with two upright glass lanterns on a scrolled crossbar. ~4.2 m."""
    m = Model()
    m.add("cast_iron", lathe([(0.2, 0), (0.2, 0.08), (0.15, 0.12), (0.13, 0.5), (0.16, 0.56), (0.1, 0.7), (0.07, 0.75)], seg=32,
                             mod=lambda t, y: 1 + (0.06 * math.cos(12 * t) if 0.12 < y < 0.5 else 0)))
    fluted_shaft(m, 0.75, 3.35, 0.07, 0.055, rings=(1.6, 3.35))
    for s in (-1, 1):
        arm = spline([(0, 3.2, 0), (s * 0.2, 3.36, 0), (s * 0.38, 3.42, 0), (s * 0.45, 3.4, 0)], 20)
        m.add("cast_iron", tube(arm, 0.02, 6))
        m.add("cast_iron", tube(volute(s * 0.18, 3.25, 0.08, 1.2, math.pi, -s), 0.012, 5))
        x = s * 0.45
        m.add("cast_iron", lathe([(0.06, 3.4), (0.1, 3.44), (0.1, 3.47)], seg=6))
        glass = lathe([(0.1, 3.47), (0.15, 3.55), (0.17, 3.85), (0.12, 3.92)], seg=6, cap_bottom=False, cap_top=False)
        glass.apply_translation((x, 0, 0)); m.add("lamp_light", glass)
        for k in range(6):  # lantern frame ribs
            a = k * math.pi / 3
            rib = [(x + 0.15 * math.cos(a), 3.55, 0.15 * math.sin(a)), (x + 0.17 * math.cos(a), 3.85, 0.17 * math.sin(a))]
            m.add("cast_iron", tube(rib, 0.008, 4))
        roof = lathe([(0.2, 3.92), (0.17, 3.98), (0.07, 4.08), (0.03, 4.12), (0.02, 4.2), (0, 4.22)], seg=6)
        roof.apply_translation((x, 0, 0)); m.add("cast_iron", roof)
    finial(m, 3.42, 0.3)
    return m


def bin_cast_iron() -> Model:
    """Photo 8: cylindrical cast-iron litter bin with ribbed body and domed lid with a knob. ~1.2 m."""
    m = Model()
    body = [(0.27, 0), (0.3, 0.03), (0.28, 0.07), (0.27, 0.12), (0.27, 0.78), (0.3, 0.82), (0.3, 0.86)]
    m.add("cast_iron", lathe(body, seg=48, mod=lambda t, y: 1 + (0.035 * math.cos(24 * t) if 0.12 < y < 0.78 else 0)))
    m.add("cast_iron", lathe([(0.28, 0.44), (0.3, 0.46), (0.3, 0.5), (0.28, 0.52)], seg=32))
    lid = [(0.36, 0.86), (0.36, 0.9), (0.33, 0.93), (0.27, 0.99), (0.19, 1.04), (0.1, 1.08), (0.05, 1.1), (0.04, 1.15),
           (0.06, 1.17), (0.05, 1.2), (0.0, 1.21)]
    m.add("cast_iron", lathe(lid, seg=40, mod=lambda t, y: 1 + (0.03 * math.cos(16 * t) if 0.93 < y < 1.06 else 0)))
    return m


def granite_cube() -> Model:
    """Photos 9, 10: light granite cube seats/bollards along the tree row. 0.42 m."""
    m = Model()
    m.add("granite", box(0.42, 0.4, 0.42, (0, 0.2, 0)), box(0.4, 0.02, 0.4, (0, 0.41, 0)))
    return m


def bollard_quay() -> Model:
    """Photos 3, 4: cast-iron quay post with a ball top and a ring for the chain. ~0.95 m."""
    m = Model()
    m.add("cast_iron", lathe([(0.1, 0), (0.1, 0.05), (0.075, 0.09), (0.065, 0.78), (0.085, 0.8), (0.085, 0.84), (0.05, 0.86),
                              (0.07, 0.9), (0.06, 0.95), (0.0, 0.97)], seg=20))
    for s in (-1, 1):
        ring = trimesh.creation.torus(0.035, 0.008, major_sections=12, minor_sections=6)
        ring.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [0, 1, 0]))
        ring.apply_translation((s * 0.075, 0.8, 0))
        m.add("cast_iron", ring)
    return m


def gazebo() -> Model:
    """Photos 7, 13-16: square café gazebo, black steel frame with scrollwork frieze, pyramid canvas
    roof with an iron finial. 4 x 4 m, eaves 2.5 m."""
    m = Model()
    S, H, F = 4.0, 2.45, 0.32  # size, post height, frieze height
    h = S / 2 - 0.04
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.add("black_steel", box(0.08, H + F, 0.08, (sx * h, (H + F) / 2, sz * h)))
    for y in (H, H + F):
        for s in (-1, 1):
            m.add("black_steel", box(S, 0.07, 0.07, (0, y, s * h)), box(0.07, 0.07, S, (s * h, y, 0)))
    # frieze: vertical bars and scroll motifs (photo 14: "fleur" scrolls between bars)
    for side in range(4):
        R = trimesh.transformations.rotation_matrix(side * math.pi / 2, [0, 1, 0])
        part = Model()
        for i in range(4):
            x0 = -h + (i + 0.5) * (S / 4)
            part.add("black_steel", box(0.05, F, 0.05, (-h + i * S / 4, H + F / 2, h)))
            for s in (-1, 1):
                v = volute(x0 + s * 0.16, H + F * 0.55, 0.09, 1.1, math.pi / 2 * (1 - s), s)
                part.add("black_steel", tube([(x, y, h) for x, y, _ in v], 0.009, 5))
            part.add("black_steel", tube([(x0 - 0.4, H + 0.04, h), (x0, H + F - 0.05, h), (x0 + 0.4, H + 0.04, h)], 0.01, 5))
        for k, v in part.parts.items():
            m.add(k, *[x.copy().apply_transform(R) for x in v])
    # canvas: slightly concave pyramid with a short valance
    apex = (0, 4.05, 0)
    rows = 8
    verts, faces = [], []
    corners = [(-S / 2 - 0.05, H + F, -S / 2 - 0.05), (S / 2 + 0.05, H + F, -S / 2 - 0.05), (S / 2 + 0.05, H + F, S / 2 + 0.05),
               (-S / 2 - 0.05, H + F, S / 2 + 0.05)]
    for c in range(4):
        a, b = np.array(corners[c]), np.array(corners[(c + 1) % 4])
        base = len(verts)
        for i in range(rows + 1):
            t = i / rows
            sag = 0.18 * math.sin(math.pi * t) * (1 - t)
            for j in range(rows + 1 - i):
                u = j / rows
                p = a * (1 - t - u) + b * u + np.array(apex) * t
                p = p - np.array([0, sag, 0])
                verts.append(p)
        idx = lambda i, j: base + sum(rows + 1 - k for k in range(i)) + j
        for i in range(rows):
            for j in range(rows - i):
                faces.append((idx(i, j), idx(i, j + 1), idx(i + 1, j)))
                if j < rows - i - 1:
                    faces.append((idx(i, j + 1), idx(i + 1, j + 1), idx(i + 1, j)))
    roof = trimesh.Trimesh(np.array(verts), np.array(faces), process=True)
    roof.fix_normals()
    m.add("canvas", roof)
    for s in (-1, 1):
        m.add("canvas", box(S + 0.1, 0.14, 0.01, (0, H + F - 0.07, s * (S / 2 + 0.05))), box(0.01, 0.14, S + 0.1, (s * (S / 2 + 0.05), H + F - 0.07, 0)))
    m.add("black_steel", tube([(0, 4.0, 0), (0, 4.45, 0)], 0.015, 6))
    for s in (-1, 1):
        m.add("black_steel", tube([(x, y, 0) for x, y, _ in volute(s * 0.07, 4.25, 0.07, 1.2, math.pi / 2 * (1 + s), -s)], 0.008, 5))
    return m


def cafe_table() -> Model:
    """Photos 13, 14: square black table with a glass top."""
    m = Model()
    m.add("rattan", box(0.06, 0.7, 0.06, (0, 0.35, 0)), box(0.5, 0.03, 0.5, (0, 0.02, 0)))
    m.add("glass_top", box(0.75, 0.02, 0.75, (0, 0.73, 0)))
    m.add("rattan", box(0.78, 0.04, 0.78, (0, 0.7, 0)))
    return m


def cafe_chair() -> Model:
    """Photos 13, 14: black woven-plastic armchair."""
    m = Model()
    m.add("rattan", box(0.5, 0.05, 0.48, (0, 0.45, 0)), box(0.5, 0.42, 0.04, (0, 0.68, 0.23)))
    for sx in (-1, 1):
        m.add("rattan", box(0.04, 0.45, 0.04, (sx * 0.22, 0.225, -0.2)), box(0.04, 0.45, 0.04, (sx * 0.22, 0.225, 0.2)),
              box(0.04, 0.22, 0.46, (sx * 0.24, 0.58, 0)))
    return m


def monument_carlo_emanuele() -> Model:
    """Photos 7, 8, 15, 16: monument to Carlo Emanuele III. Round basin, stepped sandstone pedestal with
    white marble inscription panels, cornice, upper plinth with a seated allegorical figure, standing
    statue on top. The statues are simplified figures: a faithful version needs photogrammetry."""
    m = Model()
    m.add("granite", lathe([(3.25, 0), (3.28, 0.05), (3.28, 0.5), (3.22, 0.56), (3.0, 0.56), (2.96, 0.5), (2.96, 0.08)], seg=72,
                           cap_bottom=False, cap_top=False))
    m.add("granite", disc(2.97, 0.08, (0, 0.04, 0), seg=72))
    # pedestal and statues, scaled up as a whole (photo 16: the statue rises about twice the gazebos);
    # the basin keeps the diameter measured on the orthophoto
    top = Model()
    st = "sandstone"
    top.add(st, box(2.5, 0.3, 2.5, (0, 0.23, 0)), box(2.2, 0.25, 2.2, (0, 0.5, 0)), box(1.9, 0.12, 1.9, (0, 0.68, 0)))
    top.add(st, box(1.6, 2.0, 1.6, (0, 1.74, 0)))
    for s in (-1, 1):
        top.add("marble", box(1.05, 1.35, 0.03, (0, 1.72, s * 0.815)), box(0.03, 1.35, 1.05, (s * 0.815, 1.72, 0)))
    top.add(st, box(1.85, 0.1, 1.85, (0, 2.79, 0)), box(2.0, 0.16, 2.0, (0, 2.92, 0)), box(1.75, 0.08, 1.75, (0, 3.04, 0)))
    top.add(st, box(1.3, 1.0, 1.3, (0, 3.58, 0)), box(1.45, 0.1, 1.45, (0, 4.13, 0)))
    # standing figure (about 2.3 m): robe, torso, cloak, head, one arm raised forward
    fig = Model()
    fig.add("marble", lathe([(0.42, 0), (0.4, 0.15), (0.33, 0.7), (0.27, 1.1), (0.25, 1.3), (0.3, 1.55), (0.29, 1.75),
                             (0.18, 1.85), (0.08, 1.9), (0.0, 1.92)], seg=24, mod=lambda t, y: 1 + 0.08 * math.cos(2 * t)))
    head = trimesh.creation.icosphere(2, 0.13); head.apply_translation((0, 2.03, 0)); fig.add("marble", head)
    fig.add("marble", tube(spline([(0.27, 1.7, 0), (0.38, 1.45, -0.1), (0.42, 1.25, -0.28), (0.45, 1.3, -0.45)], 12), 0.07, 8, 0.05))
    fig.add("marble", tube(spline([(-0.27, 1.7, 0), (-0.33, 1.4, 0.05), (-0.3, 1.1, 0.1)], 10), 0.07, 8, 0.055))
    fig.add("marble", box(0.75, 0.04, 0.75, (0, 0.02, 0)))
    for k, v in fig.parts.items():
        top.add(k, *[x.copy().apply_translation((0, 4.18, 0)) for x in v])
    # seated figure at the front corner of the upper plinth (photo 16)
    seat = Model()
    seat.add("marble", lathe([(0.32, 0), (0.3, 0.3), (0.22, 0.45), (0.2, 0.75), (0.13, 0.85), (0.0, 0.87)], seg=18))
    h2 = trimesh.creation.icosphere(2, 0.1); h2.apply_translation((0, 0.96, 0)); seat.add("marble", h2)
    seat.add("marble", tube(spline([(0.0, 0.3, -0.15), (0.0, 0.3, -0.45), (0.0, 0.05, -0.55)], 8), 0.08, 7))
    for k, v in seat.parts.items():
        top.add(k, *[x.copy().apply_translation((-0.75, 3.1, -0.75)) for x in v])
    S = 1.32
    T = trimesh.transformations.scale_matrix(S)
    for k, v in top.parts.items():
        m.add(k, *[x.copy().apply_transform(T) for x in v])
    return m


ASSETS = {
    "lamp_lungomare_double": lamp_lungomare_double,
    "lamp_lungomare_swan": lamp_lungomare_swan,
    "lamp_piazza_four": lamp_piazza_four,
    "lamp_quay_lantern": lamp_quay_lantern,
    "bin_cast_iron": bin_cast_iron,
    "granite_cube": granite_cube,
    "bollard_quay": bollard_quay,
    "gazebo": gazebo,
    "cafe_table": cafe_table,
    "cafe_chair": cafe_chair,
    "monument_carlo_emanuele": monument_carlo_emanuele,
}


if __name__ == "__main__":
    import json
    index = [fn().save(name) for name, fn in ASSETS.items()]
    (OUT / "index.json").write_text(json.dumps(index, indent=1) + "\n")
    for a in index:
        print(f"{a['name']:28s} {a['triangles']:7d} tris  {a['size_m']}")
