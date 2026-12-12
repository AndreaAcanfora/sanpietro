"""Drivable two-wheelers: a step-through scooter made here from code and a motorcycle from Kenney's Starter Kit
Racing (CC0, assets/src/kenney), written next to the cars (assets/cars/car_scooter.glb, car_moto.glb) with their
specs merged into assets/cars/cars.json, so the game parks, draws and drives them as it does the cars
(client/src/car: the specs carry `bike: true`).

Frame of the game, as the cars' (assets/src/drivable.py): metres, +y up, the front towards -z, the right towards +x,
origin on the ground under the middle. Nodes:

- `body`: everything that does not move.
- `fork_axis`: on the steering axis at the front axle's height, its y along the axis (raked back); its child `fork`
  carries the handlebar, the headlight, the fork legs and the front mudguard: rotation.y of `fork` steers.
- `wheel_f` (a child of `fork`) and `wheel_r`: origin at the wheel's centre, axle along x; rotation.x rolls them.
- `stand`: the side stand on the left, origin on its pivot, down as it is built (parked, the bike leaning on it by
  the spec's `lean`); the game turns it up about `stand_axis` by `stand_up` radians to ride.

The spec's `ride` says how the rider sits (the game's clips): `scooter` upright with the feet forward on the
floorboard, `moto` leaning to the bars with the feet on the pegs.

Materials as the cars' (the game lights and tints them by name): `car_paint` (white, tinted per bike), `car_tyre`,
`car_rim`, `car_trim_black`, `car_plastic`, `car_headlight`, `car_tail_light`, `car_indicator`, `car_plate_blank`;
and `bike_seat`, `bike_metal` (the engine), `bike_dash`.

Generic shapes, no make, no badge, a blank number plate. The motorcycle keeps Kenney's toy proportions, scaled to a
real bike's size (2.2 m long), its colours taken from the kit's palette texture into plain materials (the game draws
parked bikes instanced, with the colours in the vertices).

Run: .venv/bin/python assets/src/bikes.py  ->  assets/cars/car_scooter.glb, car_moto.glb, cars.json (bike keys)
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from houses import mat  # noqa: E402

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "cars"
KENNEY = HERE / "kenney"

# parked on the side stand: leaning to the left by this much (rad, about the line of the tyres on the ground)
LEAN = 0.16

# Engines (kerb weight with a rider, kg; peak torque Nm and its rpm; power kW; the gearbox: a scooter's
# continuously variable transmission as four close steps, the motorcycle's five gears; rev limit; cylinders, for the
# engine's note). Generic figures of a 125 cc scooter and of a mid-size twin, not a model's.
ENGINES = {
    "scooter": dict(mass=210, torque=11.5, torque_rpm=6500, power=9, gears=[2.2, 1.55, 1.15, 0.9], final=8.4,
                    redline=9500, cylinders=1),
    "moto": dict(mass=280, torque=58, torque_rpm=5500, power=40, gears=[2.6, 1.85, 1.42, 1.18, 1.0], final=5.9,
                 redline=9000, cylinders=2),
}

MATS = {
    "car_paint": mat("car_paint", (255, 255, 255), 0.3, 0.1),
    "car_tyre": mat("car_tyre", (26, 26, 28), 0.92),
    "car_rim": mat("car_rim", (190, 194, 198), 0.3, 0.3),
    "car_trim_black": mat("car_trim_black", (24, 24, 26), 0.55),
    "car_plastic": mat("car_plastic", (38, 38, 40), 0.85),
    "car_headlight": mat("car_headlight", (214, 220, 226), 0.12, 0.2),
    "car_tail_light": mat("car_tail_light", (150, 16, 22), 0.2),
    "car_indicator": mat("car_indicator", (215, 120, 30), 0.3),
    "car_plate_blank": mat("car_plate_blank", (236, 236, 232), 0.6),
    "bike_seat": mat("bike_seat", (40, 36, 34), 0.75),
    "bike_metal": mat("bike_metal", (118, 121, 126), 0.45, 0.5),
    "bike_dash": mat("bike_dash", (22, 24, 28), 0.35),
}


def r3(p):
    return [round(float(v), 4) for v in p]


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def rot_x(a):
    return trimesh.transformations.rotation_matrix(a, (1, 0, 0))


def tr(p):
    return trimesh.transformations.translation_matrix(np.asarray(p, float))


# ------------------------------------------------------------------------------------------------ shapes
def _spow(c, e):
    return np.sign(c) * np.abs(c) ** (2.0 / e)


def loft(centres, a, b, e=2.0, seg=20, axis_a=None, axis_b=None, caps=True):
    """a tube through `centres` whose sections are superellipses (exponent e: 2 an ellipse, higher squarer) of half
    sizes a (along axis_a: x unless given) and b (along axis_b: square to the path and axis_a unless given); the ends
    closed flat. Shaded smooth along the tube, the caps flat."""
    C = np.asarray(centres, float)
    n = len(C)
    a = np.broadcast_to(np.asarray(a, float), (n,))
    b = np.broadcast_to(np.asarray(b, float), (n,))
    T = np.gradient(C, axis=0)
    T /= np.linalg.norm(T, axis=1)[:, None]
    th = np.linspace(0, 2 * math.pi, seg, endpoint=False)
    cs, sn = _spow(np.cos(th), e), _spow(np.sin(th), e)
    rings = []
    for i in range(n):
        A = np.array(axis_a, float) if axis_a is not None else np.array([1.0, 0, 0])
        A = A - T[i] * (A @ T[i])
        A /= np.linalg.norm(A)
        B = np.array(axis_b, float) if axis_b is not None else np.cross(T[i], A)
        B = B - T[i] * (B @ T[i]) - A * (B @ A)
        B /= np.linalg.norm(B)
        rings.append(C[i] + a[i] * cs[:, None] * A + b[i] * sn[:, None] * B)
    V = np.concatenate(rings)
    F = []
    for i in range(n - 1):
        for j in range(seg):
            p, q = i * seg + j, i * seg + (j + 1) % seg
            F += [(p, q + seg, q), (p, p + seg, q + seg)]
    side = trimesh.Trimesh(V, np.array(F), process=False)
    # outward: the first face's normal away from the path
    f0 = side.faces[0]
    if np.dot(side.face_normals[0], V[f0].mean(0) - C[0]) < 0:
        side.invert()
    parts = [side]
    if caps:
        for i, sg in ((0, -1), (n - 1, 1)):
            ring = rings[i]
            cv = np.vstack([ring, C[i]])
            cf = np.array([(seg, (j + 1) % seg, j) for j in range(seg)])
            cap = trimesh.Trimesh(cv, cf, process=False)
            if np.dot(cap.face_normals[0], T[i] * sg) < 0:
                cap.invert()
            parts.append(cap)
    return trimesh.util.concatenate(parts)


def tube(points, r, seg=10, e=2.0):
    """a round tube along a polyline (its corners eased)"""
    P = np.asarray(points, float)
    if len(P) == 2:
        P = np.array([P[0], P[0] * 0.5 + P[1] * 0.5, P[1]])
    t = P[1] - P[0]
    ref = np.array([1.0, 0, 0]) if abs(unit(t)[0]) < 0.9 else np.array([0, 1.0, 0])
    return loft(P, r, r, e=e, seg=seg, axis_a=np.cross(t, ref))


def box(c, size, R=None):
    me = trimesh.creation.box(extents=size)
    me.unmerge_vertices()
    if R is not None:
        me.apply_transform(R)
    me.apply_translation(c)
    return me


def disc(c, normal, r, depth=0.01, seg=20):
    """a flat cylinder at c facing `normal`"""
    me = trimesh.creation.cylinder(radius=r, height=depth, sections=seg)
    me.unmerge_vertices()
    z = np.array([0, 0, 1.0])
    n = unit(normal)
    if abs(n @ z) < 0.999:
        me.apply_transform(trimesh.transformations.rotation_matrix(math.acos(np.clip(n @ z, -1, 1)), np.cross(z, n)))
    elif n @ z < 0:
        me.apply_transform(rot_x(math.pi))
    me.apply_translation(c)
    return me


def revolve_x(profile, seg=24):
    """a solid of revolution about the x axis from (radius, x) points"""
    me = trimesh.creation.revolve(np.array(profile, float), sections=seg)
    me.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, (0, 1, 0)))
    me.fix_normals()
    return me


def wheel(r, rim, w, spokes=5, seg=24):
    """tyre, rim (dish, spokes, hub) about the x axis, centre at the origin: {material: [mesh]}"""
    h = w / 2
    tyre = revolve_x([(rim, -h + 0.008), (r - 0.03, -h), (r - 0.006, -h + 0.02), (r, -h + 0.04), (r, h - 0.04),
                      (r - 0.006, h - 0.02), (r - 0.03, h), (rim, h - 0.008)], seg)
    lip = revolve_x([(rim + 0.004, h - 0.012), (rim - 0.012, h - 0.008), (rim - 0.012, -h + 0.008),
                     (rim + 0.004, -h + 0.012)], seg)
    parts = {"car_tyre": [tyre], "car_rim": [lip], "car_trim_black": []}
    parts["car_trim_black"].append(disc((0, 0, 0), (1, 0, 0), rim - 0.012, depth=w * 0.55, seg=seg))
    for side in (-1, 1):
        for k in range(spokes):
            a = 2 * math.pi * k / spokes
            sp = box((0, (rim - 0.02) / 2, 0), (0.012, rim - 0.03, 0.026))
            sp.apply_transform(rot_x(a))
            sp.apply_translation((side * w * 0.3, 0, 0))
            parts["car_rim"].append(sp)
        parts["car_rim"].append(disc((side * w * 0.3, 0, 0), (side, 0, 0), 0.035, depth=0.02, seg=12))
    return parts


class Parts:
    """meshes by node and material, in the body's frame (built upright, steering straight)"""

    def __init__(self):
        self.by: dict[tuple[str, str], list[trimesh.Trimesh]] = {}

    def add(self, node, material, *meshes):
        for m in meshes:
            self.by.setdefault((node, material), []).append(m)


# ------------------------------------------------------------------------------------------------ the side stand
def side_stand(P: Parts, pivot, d, lean=LEAN, r=0.014):
    """the stand from `pivot` along d to the ground once the bike leans on it; the axis and the angle that fold it up
    backwards along the frame. Returns its spec"""
    pivot, d = np.asarray(pivot, float), unit(d)
    s, c = math.sin(lean), math.cos(lean)
    # leaning left is a turn +lean about +z: y' = x sin + y cos; the foot is where that is 0
    L = -(pivot[0] * s + pivot[1] * c) / (d[0] * s + d[1] * c)
    foot = pivot + d * L
    P.add("stand", "car_trim_black", tube([pivot, pivot + d * L * 0.5, foot - d * 0.02], r, seg=8))
    P.add("stand", "car_trim_black", box(foot - d * 0.01 + np.array([-0.012, 0, 0.01]), (0.05, 0.012, 0.06)))
    P.add("stand", "bike_metal", tube([pivot - np.array([0.03, 0, 0]), pivot + np.array([0.03, 0, 0])], r * 1.6, seg=8))
    folded = unit([-0.12, 0.1, 1.0])
    axis = unit(np.cross(d, folded))
    return {"stand_pivot": r3(pivot), "stand_axis": r3(axis), "stand_up": round(float(math.acos(np.clip(d @ folded, -1, 1))), 4),
            "stand_foot": r3(foot)}


# ------------------------------------------------------------------------------------------------ the scooter
def scooter():
    """a step-through scooter (125 cc class): leg shield and floorboard, rounded rear body with the engine under it on
    the left and the silencer on the right, 12-inch wheels, the headlight in the handlebar's cover"""
    P = Parts()
    r, rim, tw = 0.215, 0.145, 0.11
    F, R = np.array([0, r, -0.69]), np.array([0, r, 0.66])          # front and rear axles
    rake, trail = math.radians(25), 0.085
    zg = F[2] - trail                                                 # the steering axis meets the ground
    axis_z = lambda y: zg + y * math.tan(rake)                       # noqa: E731
    A0 = np.array([0, r, axis_z(r)])                                  # fork_axis node: on the axis at axle height
    # floorboard with rubber strips
    P.add("body", "car_paint", box((0, 0.275, -0.18), (0.33, 0.05, 0.46)))
    for k in range(4):
        P.add("body", "car_plastic", box((-0.105 + k * 0.07, 0.302, -0.18), (0.035, 0.006, 0.42)))
    P.add("body", "car_trim_black", box((0, 0.225, -0.18), (0.24, 0.06, 0.42)))
    # leg shield, up in front of the knees to the handlebar
    ys = [0.27, 0.45, 0.65, 0.85, 0.97]
    zs = [-0.47, -0.50, -0.51, -0.47, -0.40]
    P.add("body", "car_paint", loft([(0, y, z) for y, z in zip(ys, zs)], [0.20, 0.215, 0.215, 0.19, 0.12],
                                   [0.05, 0.06, 0.065, 0.065, 0.06], e=3.2, seg=28))
    P.add("body", "car_trim_black", box((0, 0.74, -0.575), (0.09, 0.12, 0.01)))     # horn grille
    # the rear body over the engine and the rear wheel
    zc = [-0.06, -0.03, 0.03, 0.10, 0.30, 0.50, 0.70, 0.86, 0.92, 0.945]
    yc = [0.33, 0.37, 0.43, 0.50, 0.555, 0.605, 0.63, 0.645, 0.65, 0.65]
    ac = [0.15, 0.16, 0.19, 0.22, 0.245, 0.24, 0.215, 0.17, 0.12, 0.05]
    bc = [0.025, 0.07, 0.14, 0.22, 0.215, 0.165, 0.145, 0.12, 0.09, 0.04]
    P.add("body", "car_paint", loft([(0, y, z) for y, z in zip(yc, zc)], ac, bc, e=2.6, seg=28))
    # seat
    zs = [0.08, 0.14, 0.28, 0.45, 0.62, 0.70]
    ys = [0.745, 0.785, 0.795, 0.805, 0.81, 0.80]
    P.add("body", "bike_seat", loft([(0, y, z) for y, z in zip(ys, zs)], [0.10, 0.155, 0.17, 0.165, 0.145, 0.08],
                                    [0.03, 0.05, 0.055, 0.055, 0.05, 0.03], e=3.0, seg=24))
    # grab rail behind the seat
    rail = [(-0.165, 0.76, 0.52), (-0.16, 0.82, 0.62), (-0.13, 0.84, 0.78), (0, 0.845, 0.84), (0.13, 0.84, 0.78),
            (0.16, 0.82, 0.62), (0.165, 0.76, 0.52)]
    P.add("body", "car_rim", tube(rail, 0.012, seg=8))
    # engine and transmission on the left, its fan cover; the swinging arm to the rear axle
    P.add("body", "bike_metal", loft([(-0.11, 0.25, z) for z in (0.18, 0.3, 0.5, 0.66, 0.72)],
                                     [0.05, 0.07, 0.07, 0.06, 0.04], [0.10, 0.11, 0.09, 0.07, 0.05], e=3.0, seg=16))
    P.add("body", "car_plastic", disc((-0.185, 0.27, 0.30), (-1, 0, 0), 0.075, depth=0.02))
    P.add("body", "bike_metal", box((0.07, 0.215, 0.66), (0.03, 0.05, 0.08)))
    # exhaust on the right: down pipe and silencer
    P.add("body", "car_trim_black", tube([(0.03, 0.17, 0.12), (0.09, 0.15, 0.32), (0.13, 0.21, 0.46)], 0.02, seg=8))
    P.add("body", "car_trim_black", loft([(0.14, 0.23 + 0.11 * u, 0.46 + 0.42 * u) for u in np.linspace(0, 1, 6)],
                                         [0.05, 0.062, 0.062, 0.062, 0.06, 0.045], [0.05, 0.062, 0.062, 0.062, 0.06, 0.045],
                                         seg=16))
    P.add("body", "car_rim", tube([(0.15, 0.345, 0.88), (0.152, 0.35, 0.91)], 0.018, seg=8))
    # tail light, rear indicators, the number plate on its holder
    P.add("body", "car_tail_light", loft([(x, 0.69, 0.938) for x in np.linspace(-0.08, 0.08, 5)], 0.028, 0.018, e=4,
                                         seg=12, axis_a=(0, 1, 0), axis_b=(0, 0, 1)))
    for x in (-0.115, 0.115):
        P.add("body", "car_indicator", box((x, 0.655, 0.915), (0.04, 0.025, 0.03)))
    P.add("body", "car_trim_black", box((0, 0.5, 0.925), (0.1, 0.2, 0.02)))
    P.add("body", "car_plate_blank", box((0, 0.48, 0.94), (0.17, 0.12, 0.006)))
    # the fork: built upright and straight in the body's frame
    yh = 1.02
    zh = axis_z(yh)
    xs = [-0.25, -0.2, -0.1, 0, 0.1, 0.2, 0.25]
    P.add("fork", "car_paint", loft([(x, yh, zh - 0.02) for x in xs], [0.03, 0.05, 0.06, 0.065, 0.06, 0.05, 0.03],
                                    [0.05, 0.075, 0.095, 0.105, 0.095, 0.075, 0.05], e=2.6, seg=20,
                                    axis_a=(0, 1, 0), axis_b=(0, 0, 1)))
    head = np.array([0, yh + 0.005, zh - 0.12])
    P.add("fork", "car_headlight", disc(head, (0, -0.15, -1), 0.06, depth=0.012))
    P.add("fork", "car_rim", disc(head + [0, 0, 0.006], (0, -0.15, -1), 0.068, depth=0.012))
    for x in (-0.245, 0.245):
        P.add("fork", "car_indicator", box((x, yh, zh - 0.03), (0.03, 0.03, 0.06)))
    P.add("fork", "bike_dash", disc((0, yh + 0.06, zh + 0.04), (0, 1, 0.6), 0.05, depth=0.01))
    grips = []
    for sg in (-1, 1):
        g0, g1 = np.array([sg * 0.245, yh - 0.005, zh + 0.03]), np.array([sg * 0.36, yh - 0.01, zh + 0.035])
        P.add("fork", "car_trim_black", tube([g0, g1], 0.019, seg=10))
        P.add("fork", "car_rim", disc(g1 + [sg * 0.005, 0, 0], (sg, 0, 0), 0.02, depth=0.012, seg=10))
        grips.append((g0 + g1) / 2)
        P.add("fork", "car_rim", tube([(sg * 0.21, yh + 0.01, zh - 0.01), (sg * 0.3, yh + 0.005, zh - 0.045),
                                       (sg * 0.35, yh, zh - 0.04)], 0.007, seg=6))
        m0 = np.array([sg * 0.2, yh + 0.05, zh + 0.0])
        m1 = np.array([sg * 0.27, yh + 0.24, zh + 0.0])
        P.add("fork", "car_trim_black", tube([m0, m1], 0.007, seg=6))
        P.add("fork", "car_trim_black", loft([m1 + [sg * k, 0, 0] for k in (-0.045, -0.02, 0.02, 0.045)],
                                             [0.022, 0.035, 0.035, 0.022], [0.012, 0.014, 0.014, 0.012], e=2.4, seg=14,
                                             axis_a=(0, 1, 0), axis_b=(0, 0, 1)))
    # steering column (inside the shield), fork legs, axle, front mudguard
    u = np.array([0, math.cos(rake), math.sin(rake)])
    P.add("fork", "car_trim_black", tube([(0, 0.5, axis_z(0.5)), (0, yh - 0.04, axis_z(yh - 0.04))], 0.025, seg=10))
    for x in (-0.075, 0.075):
        top = np.array([x, 0.5, axis_z(0.5)])
        P.add("fork", "car_trim_black", tube([top, (x, r + 0.02, F[2] + 0.02)], 0.02, seg=8))
    P.add("fork", "bike_metal", box((0, 0.5, axis_z(0.5)), (0.19, 0.04, 0.06)))
    P.add("fork", "bike_metal", tube([(-0.085, r, F[2]), (0.085, r, F[2])], 0.012, seg=8))
    arc = [F + (r + 0.04) * np.array([0, math.sin(t), -math.cos(t)]) for t in np.radians(np.linspace(20, 150, 12))]
    P.add("fork", "car_paint", loft(arc, 0.075, 0.012, e=4.0, seg=16))
    # wheels
    W = wheel(r, rim, tw)
    for m, ms in W.items():
        P.add("wheel_f", m, *[x.copy().apply_translation(F) for x in ms])
        P.add("wheel_r", m, *[x.copy().apply_translation(R) for x in ms])
    stand = side_stand(P, (-0.125, 0.23, 0.08), (-0.55, -1.0, 0.16))
    spec = dict(
        kind="scooter", L=1.88, W=0.74, H=1.3, wheelbase=round(float(R[2] - F[2]), 3), front_overhang=0.245,
        track=0.12, wheel_radius=r, clearance=0.15, **ENGINES["scooter"],
        wheels={"wheel_f": r3(F), "wheel_r": r3(R)},
        seat=[0.0, 0.92, 0.2], eye=[0.0, 1.62, 0.12],
        stand=[-0.5, 0.0, 0.05],          # beside the left grip, turned to the bars (steal.ts)
        grips=[r3(g) for g in grips],
        key=[0.07, 0.83, round(-0.405, 3)],
        feet=[[-0.1, 0.31, -0.16], [0.1, 0.31, -0.16]],
        exhaust=[0.152, 0.35, 0.92], headlights=[r3(head)],
        steer={"centre": [0.0, yh, round(zh + 0.03, 4)], "radius": 0.3},
        **stand,
    )
    return P, spec, {"fork_axis": (A0, rake), "F": F, "R": R}


# ------------------------------------------------------------------------------------------------ the motorcycle
def _palette_class(c):
    r, g, b = (int(v) for v in c)
    if g > r + 40:
        return "paint"
    if max(r, g, b) < 90:
        return "dark"
    if r > g + 40:
        return "tail"
    return "chrome"


def moto():
    """Kenney's motorcycle (Starter Kit Racing, CC0): its body, fork and wheels, scaled to a real bike's size, the
    palette's colours made plain materials (green: the paint), a side stand, the headlight's lens and the tail light
    given the cars' light materials"""
    P = Parts()
    sc = trimesh.load(KENNEY / "vehicle-motorcycle.glb")
    img = np.asarray(Image.open(KENNEY / "Textures" / "colormap.png").convert("RGB"))
    S = 0.9                                                    # 2.44 m long as drawn: 2.2 m
    SX = {"body": 0.82, "fork": 0.82, "wheel-front": 0.55, "wheel-back": 0.55}   # narrower: tank, bars and tyres
    turn = trimesh.transformations.rotation_matrix(math.pi, (0, 1, 0))           # the kit's front is +z
    out = {"body": "body", "fork": "fork", "wheel-front": "wheel_f", "wheel-back": "wheel_r"}
    centres = {}
    for kn, node in out.items():
        m, g = sc.graph[kn]
        me = sc.geometry[g].copy()
        uv = me.visual.uv
        h, w = img.shape[:2]
        fu = uv[me.faces].mean(1)
        px = np.clip((fu[:, 0] * w).astype(int), 0, w - 1)
        py = np.clip(((1 - fu[:, 1]) * h).astype(int), 0, h - 1)
        cls = np.array([_palette_class(c) for c in img[py, px]])
        me.visual = trimesh.visual.ColorVisuals(mesh=me)
        # the node's place, the scale (about the origin: a wheel keeps its round shape about its centre), turned
        X = turn @ np.diag([S * SX[kn], S, S, 1.0]) @ m
        me.apply_transform(X)
        centres[node] = X[:3, 3].copy()
        normals = me.face_normals
        for k in ("paint", "dark", "chrome", "tail"):
            sel = np.where(cls == k)[0]
            if not len(sel):
                continue
            part = me.submesh([sel], append=True)
            if k == "dark":
                name = "car_tyre" if node.startswith("wheel") else "car_trim_black" if node == "fork" else "bike_seat"
            elif k == "paint":
                name = "car_paint"
            elif k == "tail":
                name = "car_tail_light"
            else:
                name = "car_rim" if node.startswith("wheel") else "bike_metal" if node == "body" else "car_rim"
            if k == "chrome" and node == "fork":
                # the headlight's lens: the chrome faces at the front of the lamp, facing forward
                cen = me.triangles_center[sel]
                lens = (normals[sel][:, 2] < -0.6) & (cen[:, 1] > 0.85) & (cen[:, 2] < -0.9)
                if lens.any():
                    P.add(node, "car_headlight", me.submesh([sel[lens]], append=True))
                    sel = sel[~lens]
                    part = me.submesh([sel], append=True)
            P.add(node, name, part)
    F, R = centres["wheel_f"], centres["wheel_r"]
    r = 0.3 * S
    # the steering axis through the front axle, raked back 17 degrees (the kit's fork legs)
    rake = math.radians(17)
    A0 = np.array([0.0, F[1], F[2]])
    stand = side_stand(P, (-0.13, 0.27, 0.12), (-0.5, -1.0, 0.2))
    b = P.by
    # where the lamp is: the frontmost bright faces of the fork
    lens = b.get(("fork", "car_headlight"), [])
    head = trimesh.util.concatenate(lens).bounds.mean(0) if lens else np.array([0, 1.0, -1.0])
    tail = trimesh.util.concatenate(b[("body", "car_tail_light")]).bounds.mean(0)
    grips = []
    fv = trimesh.util.concatenate(b[("fork", "car_trim_black")]).vertices
    for sg in (-1, 1):
        g = fv[(fv[:, 0] * sg > 0.25)]
        grips.append(g.mean(0))
    allv = np.vstack([m.vertices for ms in b.values() for m in ms])
    lo, hi = allv.min(0), allv.max(0)
    L = float(hi[2] - lo[2])
    spec = dict(
        kind="moto", L=round(L, 3), W=round(float(hi[0] - lo[0]), 3), H=round(float(hi[1]), 3),
        wheelbase=round(float(R[2] - F[2]), 3), front_overhang=round(float(F[2] - lo[2]), 3),
        track=0.12, wheel_radius=round(r, 3), clearance=0.16, **ENGINES["moto"],
        wheels={"wheel_f": r3(F), "wheel_r": r3(R)},
        seat=[0.0, 0.86, 0.08], eye=[0.0, 1.55, -0.04],
        stand=[-0.52, 0.0, 0.0],
        grips=[r3(g) for g in grips],
        key=[0.0, 0.96, -0.5],
        feet=[[-0.2, 0.33, 0.05], [0.2, 0.33, 0.05]],
        exhaust=r3([0.2, 0.25, round(float(hi[2]) - 0.05, 3)]), headlights=[r3(head)],
        steer={"centre": r3((grips[0] + grips[1]) / 2), "radius": round(float(grips[1][0]), 3)},
        tail=r3(tail),
        **stand,
    )
    return P, spec, {"fork_axis": (A0, rake), "F": F, "R": R}


# ------------------------------------------------------------------------------------------------ the GLB
def write(kind, P: Parts, spec, frames):
    A0, rake = frames["fork_axis"]
    F, R = frames["F"], frames["R"]
    world = {"body": np.eye(4), "fork_axis": tr(A0) @ rot_x(rake), "wheel_r": tr(R), "stand": tr(spec["stand_pivot"])}
    world["fork"] = world["fork_axis"]
    world["wheel_f"] = tr(F)
    parent = {"fork": "fork_axis", "wheel_f": "fork"}
    scene = trimesh.Scene()
    for n in ["body", "fork_axis", "fork", "wheel_f", "wheel_r", "stand"]:
        if n in parent:
            scene.graph.update(frame_from=parent[n], frame_to=n, matrix=np.linalg.inv(world[parent[n]]) @ world[n])
        else:
            scene.graph.update(frame_from=scene.graph.base_frame, frame_to=n, matrix=world[n])
    tris = 0
    for (node, mname), meshes in sorted(P.by.items()):
        me = trimesh.util.concatenate(meshes)
        me.apply_transform(np.linalg.inv(world[node]))           # from the body's frame into its node's
        me.vertex_normals
        me.visual = trimesh.visual.TextureVisuals(uv=np.zeros((len(me.vertices), 2)), material=MATS[mname])
        tris += len(me.faces)
        scene.add_geometry(me, geom_name=f"{node}_{mname}", node_name=f"{node}_{mname}", parent_node_name=node)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"car_{kind}.glb").write_bytes(scene.export(file_type="glb"))
    spec.update(bike=True, lean=LEAN, triangles=tris, ride=kind,
                # what the cars' spec has and a bike does not: the door is the left grip, it does not open
                handle=spec["grips"][0], hinge=spec["grips"][0], door_open=0)
    return spec


def main():
    path = OUT / "cars.json"
    specs = json.loads(path.read_text()) if path.exists() else {}
    for kind, make in (("scooter", scooter), ("moto", moto)):
        P, spec, frames = make()
        specs[kind] = write(kind, P, spec, frames)
        print(f"car_{kind:8s} {specs[kind]['triangles']:6d} triangles  L {specs[kind]['L']} W {specs[kind]['W']} "
              f"H {specs[kind]['H']}")
    path.write_text(json.dumps(specs, indent=1) + "\n")


if __name__ == "__main__":
    main()
