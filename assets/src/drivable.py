"""Drivable cars: one GLB per class of assets/src/cars.py, with the parts the game moves, and cars.json with what the
game needs to drive them (sizes, where the driver sits, the engine and the gearbox).

The body is the loft of cars.py with real openings behind the glass (the game draws the glass of a driven car
see-through) and an inner skin 3 cm in (door cards, headliner, floor), sealed with a black rubber strip round every
opening. Moving parts are separate nodes, in the frame of the game (metres, +y up, the front towards -z, the
car's right towards +x, origin on the ground under the middle of the car):

- `door_l`: the driver's door (Italy: on the left), its origin on the hinge at the A-pillar; rotation.y negative
  opens it. It carries its window (`glass_driver`, hidden when the window is broken in), its mirror and handle.
- `door_r`: the front passenger's door, the mirror image of the driver's; rotation.y positive opens it. It carries
  `glass_passenger`. (The car is symmetric: the game mirrors the driver's door's points in x for it.)
- `wheel_fl`, `wheel_fr`, `wheel_rl`, `wheel_rr`: origin at the wheel's centre, axle along x: rotation.x rolls the
  wheel, rotation.y steers it (Euler order YXZ).
- `steer_col` (tilted with the column) and its child `steer`: the steering wheel, rotation.z turns it.

Inside: two front seats, a rear bench (not in the two-seater), the dashboard with the instrument cluster
(material `car_gauges`, lit at night), the steering wheel, a gear lever and the rear-view mirror. Lights have their
own materials, so the game can light them: `car_headlight`, `car_tail_light` (tail and brake lights, and the
third brake light), `car_reverse`, `car_indicator`. The paint is `car_paint`, white: the game tints it per car.

Generic shapes, no make, no badge, blank number plates (see cars.py).

Run: .venv/bin/python assets/src/drivable.py [class...]  ->  assets/cars/car_<class>.glb, assets/cars/cars.json (the cars'
keys); with class names only those are built again.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh
from shapely.geometry import Point, Polygon

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cars import SHAPES, CarKit, Decals, _flat, _rrect, _strip, _wheel  # noqa: E402
from houses import Builder, mat  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "cars"
INSET = 0.03            # inner skin, metres inside the body
SEAT_SINK = 0.14        # how much lower a low car's seats are
EPS = 1e-6

# car frame of cars.py (x forward, y up, z right) -> game frame (x right, y up, z backward)
TO_GAME = np.array([[0, 0, 1, 0], [0, 1, 0, 0], [-1, 0, 0, 0], [0, 0, 0, 1]], float)


def game(p):
    """a point of the car frame in the game frame"""
    x, y, z = p
    return [round(float(z), 4), round(float(y), 4), round(float(-x), 4)]


# Engine and gearbox by class: typical petrol engines of these cars (kerb weight with a driver, kg; peak torque Nm
# and the rpm where it peaks; power kW; gear ratios, final drive; rev limit). Generic figures, not a model's.
ENGINES = {
    "tonda": dict(mass=1010, torque=102, torque_rpm=3000, power=51, gears=[3.909, 2.174, 1.48, 1.121, 0.902],
                  final=4.071, redline=6200),
    "squadrata": dict(mass=1040, torque=102, torque_rpm=3000, power=51, gears=[3.909, 2.174, 1.48, 1.121, 0.902],
                      final=4.071, redline=6200),
    "utilitaria": dict(mass=1180, torque=127, torque_rpm=4000, power=66, gears=[3.727, 2.048, 1.32, 0.971, 0.757],
                       final=4.067, redline=6400),
    "tre_porte": dict(mass=930, torque=93, torque_rpm=3600, power=50, gears=[3.545, 1.913, 1.31, 1.027, 0.85],
                      final=4.06, redline=6300),
    "micro": dict(mass=900, torque=92, torque_rpm=2800, power=52, gears=[3.67, 2.05, 1.38, 1.03, 0.82],
                  final=4.2, redline=6100),
    "crossover": dict(mass=1350, torque=190, torque_rpm=2200, power=88, gears=[3.909, 2.238, 1.444, 1.029, 0.767],
                      final=3.833, redline=6000),
    # a six-cylinder sports coupé: rear-wheel drive, the weight even on the axles, six gears, revving to 7,400
    "sportiva": dict(mass=1320, torque=330, torque_rpm=4600, power=210, gears=[3.82, 2.36, 1.69, 1.31, 1.0, 0.82],
                     final=3.62, redline=7400, cylinders=6, drive="rear", weight_front=0.5),
    # the eighties' city car on its four-wheel drive: a litre, light, short gears
    "classica": dict(mass=840, torque=80, torque_rpm=3000, power=37, gears=[3.909, 2.158, 1.345, 0.974, 0.766],
                     final=4.92, redline=6000, drive="all", drive_rear=0.5, weight_front=0.6),
    # the off-roader: a big petrol six, heavy, four-wheel drive, long-legged gears
    "fuoristrada": dict(mass=1800, torque=285, torque_rpm=3600, power=118, gears=[3.85, 2.33, 1.45, 1.0, 0.8],
                        final=3.73, redline=6000, cylinders=6, drive="all", drive_rear=0.5, weight_front=0.55),
    # the mid-engined two-seater: a V8 behind the seats, rear-wheel drive, the weight on the rear, seven gears
    "supercar": dict(mass=1480, torque=560, torque_rpm=5500, power=420, gears=[3.13, 2.12, 1.63, 1.3, 1.07, 0.88, 0.72],
                     final=3.65, redline=8500, cylinders=8, drive="rear", weight_front=0.42),
    # the rally hatch: a turbo four, four-wheel drive with a little more to the rear, short gears for the stages
    "rally": dict(mass=1260, torque=310, torque_rpm=3000, power=165, gears=[3.5, 2.17, 1.52, 1.13, 0.89],
                  final=4.1, redline=6800, drive="all", drive_rear=0.56, weight_front=0.6),
}

# The tyres by class, for the game's handling (client/src/car/physics.ts): grip as a share of a city car's, and how much
# of what loose ground takes an off-roader keeps (0 when not given). Generic, chosen for how each should drive: the race
# cars stick, the off-roaders give a little on asphalt and a lot less on dirt.
TYRES = {
    "crossover": dict(grip=0.97, offroad=0.2),
    "sportiva": dict(grip=1.1),
    "classica": dict(grip=0.95, offroad=0.45),
    "fuoristrada": dict(grip=0.9, offroad=0.6),
    "supercar": dict(grip=1.2),
    "rally": dict(grip=1.08, offroad=0.6),
}


class Parts:
    """meshes by node and material, in the car frame"""

    def __init__(self):
        self.by: dict[tuple[str, str], list[trimesh.Trimesh]] = {}

    def add(self, node, material, mesh):
        self.by.setdefault((node, material), []).append(mesh)


def _vertex_normals(V, F):
    """area-weighted vertex normals of the grid (collapsed tip vertices keep their own)"""
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    vn = np.zeros_like(V)
    for k in range(3):
        np.add.at(vn, F[:, k], fn)
    ln = np.linalg.norm(vn, axis=1, keepdims=True)
    return vn / np.where(ln > 1e-12, ln, 1.0)


def _seal(V, Vi, F, keep, others):
    """rubber strips between the outer and the inner skin along every edge where the kept faces meet faces of
    `others` (an opening or the door's cut): [(quads as triangles)]"""
    owner = {}
    for fi in np.nonzero(keep | others)[0]:
        a, b, c = F[fi]
        for e in ((a, b), (b, c), (c, a)):
            owner.setdefault((min(e), max(e)), []).append(fi)
    tris = []
    for (a, b), fs in owner.items():
        if len(fs) != 2 or keep[fs[0]] == keep[fs[1]]:
            continue
        if np.linalg.norm(V[a] - V[b]) < 1e-5:
            continue
        tris += [(V[a], V[b], Vi[b]), (V[a], Vi[b], Vi[a])]
    if not tris:
        return None
    T = np.array(tris)
    return trimesh.Trimesh(T.reshape(-1, 3), np.arange(len(T) * 3).reshape(-1, 3), process=False)


def shell(kit: CarKit, kind: str, parts: Parts):
    """the body with its window openings, the inner skin and the door cut out of both"""
    s = SHAPES[kind]
    inf = kit.info[kind]
    body = inf["body"]
    D = body.d
    V, F, meta = body.grid()
    i0, seg, side, under = meta["i"], meta["seg"], meta["side"], meta["under"]
    d0, d1 = D[i0], D[np.minimum(i0 + 1, len(D) - 1)]
    d_f, d_b, pil, c_end = inf["d_f"], inf["d_b"], inf["pil_w"], inf["c_end"]
    win_f, win_r = (s.ws - 0.05, d_b - pil), (d_b + pil, c_end)
    within = lambda r: (d0 >= r[0] - EPS) & (d1 <= r[1] + EPS)
    # openings: side windows between the split profile points 8 and 9, windscreen over the roof panel's segments,
    # rear window where the tailgate's faces fall inside its outline (seen from behind)
    hole = (seg == 8) & (within(win_f) | within(win_r))
    hole |= np.isin(seg, (11, 12)) & within((s.ws + 0.04, s.roof_f - 0.03))
    sec = body.sections
    wr = sec[:, body.I["roof"], 0]
    y0, y1 = s.belt_r + 0.04, s.H - 0.15
    w0, w1 = s.W / 2 - 0.24, wr[int(np.searchsorted(D, s.roof_r))] - 0.16
    rear = Polygon([(-w0, y0), (w0, y0), (w1, y1), (-w1, y1)]).buffer(-0.012)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
    cand = np.nonzero(np.isin(seg, (11, 12)) & (d0 >= s.roof_r - EPS) & (fn[:, 0] < -0.2))[0]
    for fi in cand:
        if all(rear.contains(Point(V[v, 2], V[v, 1])) for v in F[fi]):
            hole[fi] = True
    # the front doors: the side below the belt between their cut lines, the window frame up to the A-pillar
    front = ~under & ~hole & (((seg >= 2) & (seg <= 6) & within((d_f, d_b))) | ((seg >= 7) & (seg <= 9) & within(win_f)))
    door, door_r = front & (side == -1), front & (side == 1)
    keep_body = ~hole & ~door & ~door_r
    Vi = V - _vertex_normals(V, F) * INSET
    def mk(P, faces, flip=False):
        m = trimesh.Trimesh(P, faces[:, ::-1] if flip else faces, process=False)
        m.remove_unreferenced_vertices()
        return m
    parts.add("body", "car_paint", mk(V, F[keep_body & ~under]))
    parts.add("body", "car_underbody", mk(V, F[keep_body & under]))
    parts.add("body", "car_interior", mk(Vi, F[keep_body], flip=True))
    for node, faces in (("door_l", door), ("door_r", door_r)):
        parts.add(node, "car_paint", mk(V, F[faces]))
        parts.add(node, "car_interior", mk(Vi, F[faces], flip=True))
    for node, keep in (("body", keep_body), ("door_l", door), ("door_r", door_r)):
        sl = _seal(V, Vi, F, keep, ~keep)
        if sl is not None:
            parts.add(node, "car_seal", sl)
    # where the door is (car frame), for the decals and parts that go with it: below the belt between its cut lines,
    # above it up to the A-pillar
    belt = float(np.interp(d_b, D, sec[:, body.I["belt"], 1]))
    lower = (body.x(d_b) + 0.03, body.x(d_f) + 0.01)
    upper = (body.x(d_b) + 0.03, body.x(win_f[0]) + 0.06)
    return body, (lower, upper, belt)


def interior(kind: str, body, parts: Parts) -> dict:
    """seats, dashboard, steering wheel, gear lever, mirror; returns the driver's points (car frame)"""
    s = SHAPES[kind]
    X = body.x
    seat_z = 0.36 * s.W / 1.65                             # driver at -seat_z (left), passenger at +seat_z
    floor = s.clear + 0.07
    # the dashboard's back face 41 cm behind the windscreen's base, the steering wheel 12 cm out of it, the hip 47 cm
    # behind the wheel, the backrest 13 cm behind the hip
    x_wheel = X(s.ws + 0.41) - 0.12
    # a low car (the coupé) seats its driver lower: the hip 14 cm down, the seats with it; a lower one (the mid-engined
    # car) further still, so the eyes keep their room under the roof
    sink = SEAT_SINK + max(0.0, 1.27 - s.H) * 0.6 if s.H < 1.4 else 0.0
    hip = np.array([x_wheel - 0.47, floor + 0.36 - sink, -seat_z])
    d_back = s.L / 2 - (hip[0] - 0.13)

    def box(node, material, c, size, rot=None):
        me = _flat(trimesh.creation.box(extents=size))
        if rot is not None:
            me.apply_transform(rot)
        me.apply_translation(c)
        parts.add(node, material, me)

    tilt = lambda deg: trimesh.transformations.rotation_matrix(math.radians(deg), (0, 0, 1))
    for z in (-seat_z, seat_z):
        box("body", "car_seat", (X(d_back) + 0.25, floor + 0.24 - sink, z), (0.5, 0.12, 0.48))          # cushion
        box("body", "car_seat", (X(d_back) - 0.02, floor + 0.58 - sink, z), (0.1, 0.62, 0.48), tilt(14))   # backrest
        box("body", "car_seat", (X(d_back) - 0.1, floor + 0.96 - sink, z), (0.08, 0.16, 0.26), tilt(10))   # headrest
        box("body", "car_seat", (X(d_back) + 0.22, floor + 0.1 - sink * 0.6, z), (0.42, 0.18 - sink * 0.8, 0.36))  # base
    if kind not in ("micro", "sportiva", "supercar"):    # two-seaters: no rear bench
        d_rear = d_back + 0.78
        wb_ = 2 * (seat_z + 0.2)
        box("body", "car_seat", (X(d_rear) + 0.22, floor + 0.2, 0), (0.46, 0.14, wb_))
        box("body", "car_seat", (X(d_rear) - 0.04, floor + 0.5, 0), (0.1, 0.56, wb_), tilt(18))
    # dashboard: under the windscreen's base, from door card to door card
    yd = s.belt_f - 0.03
    hw = body.half_width(s.ws + 0.35) - 0.07
    box("body", "car_dash", (X(s.ws + 0.2), yd - 0.17, 0), (0.42, 0.34, 2 * hw))
    box("body", "car_dash", (X(s.ws + 0.44), yd - 0.3, 0), (0.12, 0.24, 2 * hw - 0.04))
    box("body", "car_dash", (X(s.ws + 0.4), yd - 0.42, 0), (0.3, 0.36, 0.2))                       # centre console
    # instrument cluster in a hood over the column
    box("body", "car_dash", (X(s.ws + 0.38), yd + 0.02, -seat_z), (0.14, 0.1, 0.32))
    box("body", "car_gauges", (X(s.ws + 0.452), yd - 0.035, -seat_z), (0.004, 0.08, 0.28))
    # steering wheel: 37 cm, the column 23 degrees up from the horizontal
    wheel_c = np.array([x_wheel, hip[1] + 0.33, -seat_z])
    col = np.array([-math.cos(math.radians(23)), math.sin(math.radians(23)), 0.0])     # towards the driver
    rim = trimesh.creation.torus(major_radius=0.185, minor_radius=0.016, major_sections=36, minor_sections=8)
    hub = trimesh.creation.cylinder(radius=0.05, height=0.05, sections=14)
    hub.apply_translation((0, 0, -0.01))
    spokes = []
    for a in (0, math.pi, -math.pi / 2):
        sp = _flat(trimesh.creation.box(extents=(0.15, 0.03, 0.014)))
        sp.apply_translation((0.1, 0, -0.008))
        sp.apply_transform(trimesh.transformations.rotation_matrix(a, (0, 0, 1)))
        spokes.append(sp)
    for me in [rim, hub] + spokes:
        parts.add("steer", "car_steer", me)
    column = trimesh.creation.cylinder(radius=0.03, height=0.32, sections=10)
    column.apply_translation((0, 0, -0.18))
    parts.add("steer_col", "car_dash", column)
    # gear lever between the seats, the rear-view mirror at the top of the windscreen
    box("body", "car_dash", (X(s.ws + 0.62), floor + 0.32, 0), (0.08, 0.32, 0.03), tilt(-12))
    knob = trimesh.creation.icosphere(subdivisions=1, radius=0.028)
    knob.apply_translation((X(s.ws + 0.62) + 0.035, floor + 0.49, 0))
    parts.add("body", "car_steer", knob)
    box("body", "car_trim_black", (X(s.roof_f) - 0.04, s.H - 0.13, 0), (0.03, 0.06, 0.2))
    return dict(hip=hip, wheel_c=wheel_c, col=col, seat_z=seat_z)


def column_frame(c, col):
    """the steering column's node in the game frame: origin at the wheel's centre (c, car frame), local z along the
    column towards the driver (col, car frame), local y as close to up as it can be"""
    z = TO_GAME[:3, :3] @ col
    z /= np.linalg.norm(z)
    y = np.array([0.0, 1.0, 0.0]) - z * z[1]
    y /= np.linalg.norm(y)
    x = np.cross(y, z)
    M = np.eye(4)
    M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, y, z, TO_GAME[:3, :3] @ c
    return M


def build(kind: str):
    s = SHAPES[kind]
    B = Builder()
    kit = CarKit(B, drivable=True)
    pieces = kit.pieces(kind)
    parts = Parts()
    inf = kit.info[kind]
    body, (lower, upper, belt) = shell(kit, kind, parts)
    slot_name = lambda slot: "car_paint" if slot == "paint" else slot
    for slot, me in pieces[2:]:                        # [0], [1]: the closed shell, replaced above
        m = me.metadata
        c = me.vertices.mean(axis=0)
        if m.get("tag") in ("gap0", "gap1"):
            continue                                  # the doors' own lines: their rubber seals draw them
        if m.get("tag") == "glass_front":
            parts.add("glass_driver" if m.get("view") == "left" else "glass_passenger", "car_glass", me)
            continue
        xr = lower if c[1] < belt else upper
        on_door = abs(c[2]) > 0.3 and xr[0] <= c[0] <= xr[1] and s.clear + 0.05 < c[1] < s.H - 0.12
        parts.add(("door_l" if c[2] < 0 else "door_r") if on_door else "body", slot_name(slot), me)
    # lights the game switches: reverse lamps by the tail lights, a third brake light over the rear window
    dec = Decals(trimesh.util.concatenate(list(body.mesh())))
    hw, t_ = s.W / 2, s.tail
    for zc in (-1, 1):
        rv = _rrect(zc * (hw - 0.3) - 0.05, t_ - 0.2, zc * (hw - 0.3) + 0.05, t_ - 0.15, 0.01) if s.tails == "corner" \
            else _rrect(zc * (hw - 0.14) - 0.05, t_ - 0.36, zc * (hw - 0.14) + 0.05, t_ - 0.3, 0.01)
        me = dec.project(rv, "rear", 0.011, 0.03)
        if me is not None:
            parts.add("body", "car_reverse", me)
    me = dec.project([(-0.16, s.H - 0.135), (0.16, s.H - 0.135), (0.16, s.H - 0.11), (-0.16, s.H - 0.11)], "rear", 0.012, 0.04)
    if me is not None:
        parts.add("body", "car_tail_light", me)
    pts = interior(kind, body, parts)
    # wheels, each in its own frame (axle along the car's z)
    tyre, rim, dish = _wheel(s)
    zw = s.W / 2 - s.tyre_w / 2 - 0.035
    wheels = {}
    for a, fr in zip(body.axles, "fr"):
        for sg, lr in ((-1, "l"), (1, "r")):
            name = f"wheel_{fr}{lr}"
            R = trimesh.transformations.rotation_matrix(math.pi, (0, 1, 0)) if sg < 0 else np.eye(4)
            for slot, ps in (("car_tyre", [tyre]), ("car_rim", rim), ("car_wheel_dark", [dish])):
                for p in ps:
                    q = p.copy(); q.apply_transform(R); parts.add(name, slot, q)
            wheels[name] = np.array([body.x(a), s.r, sg * zw])
    # materials: the kit's, and the new ones of a drivable car
    M = dict(B.mats)
    M["car_paint"] = mat("car_paint", (255, 255, 255), 0.3, 0.1)
    M["car_interior"] = mat("car_interior", (58, 56, 54), 0.95)
    M["car_seat"] = mat("car_seat", (44, 44, 48), 0.92)
    M["car_dash"] = mat("car_dash", (36, 36, 38), 0.75)
    M["car_gauges"] = mat("car_gauges", (24, 28, 34), 0.35)
    M["car_steer"] = mat("car_steer", (26, 26, 28), 0.6)
    M["car_seal"] = mat("car_seal", (14, 14, 15), 0.8, double=True)
    M["car_reverse"] = mat("car_reverse", (226, 228, 230), 0.15, 0.2)
    # nodes, in the game frame: parts given in the car frame are moved into their node's frame; the wheels are built
    # round their centre (car axes), the steering wheel and its column in their node's own axes
    hinge = np.array([body.x(s.ws - 0.05), 0.0, -(s.W / 2 + 0.01)])
    T = lambda c: trimesh.transformations.translation_matrix(TO_GAME[:3, :3] @ np.asarray(c, float))
    world = {"body": np.eye(4), "door_l": T(hinge), "door_r": T(hinge * [1, 1, -1]),
             "steer_col": column_frame(pts["wheel_c"], pts["col"])}
    world["glass_driver"], world["glass_passenger"], world["steer"] = world["door_l"], world["door_r"], world["steer_col"]
    for n, c in wheels.items():
        world[n] = T(c)
    parent = {"glass_driver": "door_l", "glass_passenger": "door_r", "steer": "steer_col"}
    scene = trimesh.Scene()
    for n in ["body", "door_l", "glass_driver", "door_r", "glass_passenger", "steer_col", "steer"] + sorted(wheels):
        if n in parent:
            scene.graph.update(frame_from=parent[n], frame_to=n, matrix=np.linalg.inv(world[parent[n]]) @ world[n])
        else:
            scene.graph.update(frame_from=scene.graph.base_frame, frame_to=n, matrix=world[n])
    tris = 0
    for (node, mname), meshes in sorted(parts.by.items()):
        me = trimesh.util.concatenate(meshes)
        if node.startswith("wheel_"):
            me.apply_transform(TO_GAME)
        elif node not in ("steer", "steer_col"):
            me.apply_transform(np.linalg.inv(world[node]) @ TO_GAME)
        me.vertex_normals
        me.visual = trimesh.visual.TextureVisuals(uv=np.zeros((len(me.vertices), 2)), material=M[mname])
        tris += len(me.faces)
        scene.add_geometry(me, geom_name=f"{node}_{mname}", node_name=f"{node}_{mname}", parent_node_name=node)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"car_{kind}.glb").write_bytes(scene.export(file_type="glb"))
    e = ENGINES[kind]
    hip = pts["hip"]
    spec = {
        "kind": kind, "L": s.L, "W": s.W, "H": s.H, "wheelbase": s.wb, "front_overhang": s.fo, "track": round(2 * zw, 3),
        "wheel_radius": s.r, "clearance": s.clear, **e, **TYRES.get(kind, {}),
        "wheels": {n: game(c) for n, c in wheels.items()},
        "seat": game(hip),                                   # the driver's hip joint
        "eye": game(hip + np.array([-0.1, 0.7 - (0.04 if s.H < 1.4 else 0.0), 0.0])),   # the driver's eyes (reclined in the coupé)
        "stand": game([body.x(inf["d_b"]) + 0.2, 0.0, -(s.W / 2 + 0.55)]),   # where one stands to open the door
        "handle": game([body.x(inf["d_b"]) + 0.205, float(body.glasshouse(inf["d_b"])[3]) - 0.072, -(s.W / 2 + 0.02)]),
        "hinge": game(hinge),
        "door_open": 66,                                     # degrees
        "steer": {"centre": game(pts["wheel_c"]), "radius": 0.185},
        "exhaust": game([-s.L / 2 + 0.06, 0.25, -0.38]),
        "headlights": [game([s.L / 2 - 0.12, s.nose - 0.08, z * (s.W / 2 - 0.27)]) for z in (-1, 1)],
        "triangles": tris,
    }
    return spec


def main():
    # the cars' specs, keeping the two-wheelers' (assets/src/bikes.py writes those); with class names, only those
    # classes are built again and the other cars keep their specs and models as they are
    path = OUT / "cars.json"
    only = [k for k in sys.argv[1:] if k in SHAPES]
    old = json.loads(path.read_text()) if path.exists() else {}
    specs = {k: v for k, v in old.items() if v.get("bike") or (only and k not in only)}
    for kind in (only or SHAPES):
        specs[kind] = build(kind)
        print(f"car_{kind:12s} {specs[kind]['triangles']:6d} triangles")
    # in the order the file had, new classes at the end (a rebuilt class keeps its place)
    order = [k for k in old if k in specs] + [k for k in specs if k not in old]
    path.write_text(json.dumps({k: specs[k] for k in order}, indent=1) + "\n")


if __name__ == "__main__":
    main()
