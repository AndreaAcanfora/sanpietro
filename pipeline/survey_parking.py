"""Parked cars along the streets of Carloforte: writes pipeline/overrides/parking.json.

Three kinds of cars:

- **photo**: where the owner's photos of December 2026 show cars parked (Via Garibaldi, Via Porcile; the class and
  the colour seen, generic shapes, blank plates). They are kept as they are in the file when it is written again.
- **ortho**: the stalls on the sea side of the Lungomare, measured on the regional orthophoto of 2022 (10 cm/px): the
  cars stand side by side with the nose to the kerb of the promenade, slanted like a herringbone ("a spina di pesce"),
  in three rows broken by the zebra crossings and the kiosk. Most stalls are taken, some are free.
- **dbgt**: kerbside parking along the town's streets, generated from the open data. The carriageway is the DBGT road
  area (`01_area_stradale`) with the asphalt of pipeline/overrides/roads.json and the cobbled carriageways of the
  hero areas (surfaces `sanpietrini`, `asphalt`); pavements, squares, crossings, buildings and community models are
  kept clear. Along every street axis (`01_elemento_stradale`, urban streets) the script finds the kerbs; where the
  street is wide enough (4.4 m for one row, 7.2 m for two) cars stand 25 cm from the kerb, facing the way of the
  traffic on their side, in groups with gaps, never within 9 m of a junction or 4 m of a zebra crossing, only where
  the town is built up (8 buildings within 40 m, within 1.5 km of
  the town's centre). Classes and colours are drawn at random with a fixed seed, in the
  shares of the cars seen in the photos (city cars, superminis, small crossovers; white, grey and silver first).

Two-wheelers (assets/src/bikes.py): far fewer than the cars. About one place in BIKE_EVERY along the streets (picked
by the car's id, so the same ones every time) holds one or two scooters or motorcycles instead of the car, square to
the kerb as they park in town: the rear wheel 25 cm from the kerb, the nose out to the street, side by side. Not where
the ground climbs steeply under them or ahead of the nose (a bank across a narrow street: the rider could not get
away; the car stays): that is read from the terrain (the 1 m DTM, or the published world's tiles).

Two-wheelers in the old town (`--bikes` too), where cars do not park: in the streets of the "centro di antica e prima
formazione" (the heroes OLD_TOWN, pipeline/heroes/src/centro_storico.py: the PPR perimeter, the streets grown up to
the house fronts), against the house fronts, a group of one to three about every OT_EVERY m, so that every street
has some. In a street at least OT_SQUARE m wide they stand square to the front, the nose out; in a narrower one along
it, the front on their right (the side stand and the rider on the street side). Never where they would leave less
than OT_PASS m of the street free, over a corner, a prop, a tree, a community model or a parked car, nor where the
ground under them is steeper than OT_SLOPE or climbs ahead of the nose (BIKE_BANK). The house fronts are the
published world's (its collide chunks), so they need the world: `make world-release`.

And the two-wheelers in the stalls a community model draws for them (MODEL_STALLS: Bar Napoleone's scooter bay,
assets/src/napoleone.py), turned and moved like the model.

The classes the photos did not show (RARE, `--rare` without the raw layers): a few places of the classes they stand in
for are given over to them, picked by the car's id (the same ones every time, and running it again changes nothing):
the eighties' city car in about one place in seven of the small city cars', the three-door off-roader in about one in
four of the crossovers', and only RARE_RALLY rally hatches (white, in the superminis' places), RARE_SUPER
mid-engined cars (red, yellow or black, in the crossovers') and RARE_COUPE red coupés (in the crossovers') along
the streets: those three are Paolino's race cars as well (client/src/races.ts), rare in town. A car of another size keeps its side 25 cm from the kerb (its nose 30 cm
from the promenade's on the Lungomare), and a larger one only takes a place where it fits between its neighbours.

These are generic cars where cars usually park, not a record of any real car. The game lets the player steal and
drive them (client/src/car).

Needs the raw DBGT layers (data/raw/dbgt, `make fetch`). Run: .venv/bin/python pipeline/survey_parking.py
(`--bikes`: only put the two-wheelers into the cars of the file as it is, without the raw layers; both need the
terrain: `make world-release` is enough. `--rare`: only give the rare classes their places in the file as it is,
without the raw layers or the terrain)
"""
from __future__ import annotations

import hashlib
import json
import math
import random

import numpy as np
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box, shape
from shapely.ops import unary_union
from shapely.prepared import prep
from shapely.strtree import STRtree

from common import ORIGIN, RAW
from overrides import HEROES, MODELS, PARKING, ROADS, model_outlines

# car sizes (length, width) of assets/src/cars.py
SIZES = {"tonda": (3.57, 1.63), "squadrata": (3.65, 1.64), "utilitaria": (4.02, 1.72), "tre_porte": (3.62, 1.66),
         "micro": (2.69, 1.56), "crossover": (4.25, 1.80), "classica": (3.38, 1.49), "fuoristrada": (4.05, 1.80),
         "supercar": (4.50, 1.95), "rally": (3.90, 1.70), "sportiva": (4.30, 1.84)}
# shares of the classes and colours (what the photos of Via Garibaldi, Via Porcile and Piazza Pegli show, and the
# usual mix of a small Italian town: many city cars, mostly white, grey and silver)
CLASSES = [("tonda", 4), ("squadrata", 5), ("utilitaria", 5), ("tre_porte", 3), ("micro", 1), ("crossover", 3)]
COLOURS = [("#eceeee", 7), ("#f0f0ee", 3), ("#b8bcbf", 5), ("#9a9ea2", 4), ("#5b6066", 3), ("#1f2124", 4),
           ("#2c3f66", 2), ("#7d1d22", 2), ("#4a0e17", 1), ("#c8b89a", 1), ("#3d5a40", 1), ("#d8d3c4", 2), ("#3e1c22", 1)]
# the two-wheelers of assets/src/bikes.py (length, width), their shares and colours (scooters first, white, red and
# black the most, then the pastels and brights of the town's scooters; the motorcycles darker, some bright)
BIKE_SIZES = {"scooter": (1.88, 0.74), "moto": (2.19, 0.8)}
BIKE_CLASSES = [("scooter", 7), ("moto", 3)]
BIKE_COLOURS = {"scooter": [("#eceeee", 3), ("#b3261e", 3), ("#1f2124", 2), ("#9fc9c0", 2), ("#2c4a7a", 2),
                            ("#b8bcbf", 2), ("#e8c547", 1), ("#6b8f3e", 1), ("#7fb3d5", 2), ("#e07b39", 1),
                            ("#e6d8b5", 2), ("#4a4e52", 2), ("#6e1a23", 1), ("#1f4d3a", 1), ("#d8a0a8", 1),
                            ("#f2a93b", 1), ("#5b7fa6", 1)],
                "moto": [("#1f2124", 3), ("#7d1d22", 2), ("#1d3557", 2), ("#5b6066", 2), ("#d35400", 1),
                         ("#eceeee", 2), ("#c0392b", 2), ("#3a7d44", 1), ("#e3b505", 1), ("#2e86c1", 1),
                         ("#b8bcbf", 1)]}
# the classes not seen in the photos (rare): (class, the classes whose places it may take, the sources of those
# places, a share of them or how many, its colours (None: the car's own))
RARE_RALLY, RARE_SUPER, RARE_COUPE = 6, 4, 4
RARE = [("classica", ("tonda", "squadrata", "tre_porte"), ("dbgt", "ortho"), 1 / 7, None),
        ("fuoristrada", ("crossover",), ("dbgt", "ortho"), 1 / 4, None),
        ("rally", ("utilitaria",), ("dbgt",), RARE_RALLY, ["#f4f4f0"]),
        ("supercar", ("crossover",), ("dbgt",), RARE_SUPER, ["#c1121f", "#f2c200", "#151515"]),
        ("sportiva", ("crossover",), ("dbgt",), RARE_COUPE, ["#c1121f"])]
BIKE_EVERY = 35          # one car's place in this many (along the streets) holds two-wheelers instead
BIKE_GAP = 1.15          # between two side by side (m)
BIKE_BANK = 0.2          # nor where the ground climbs more steeply than this under one, or ahead of its nose
# the old town's two-wheelers (old_town)
OLD_TOWN = ("centro_storico_nord", "centro_storico_centro", "centro_storico_sud")   # the heroes of its streets
OT_EVERY = 18.0          # m between two groups at least
OT_WALL = 0.3            # from the house front to the bike
OT_SQUARE = 5.5          # a street at least this wide: square to the front, nose out; narrower: along the front
OT_PASS = 2.0            # street left free beside them (along the front), or ahead of the noses (square): OT_PASS + 1
OT_SLOPE = (0.12, 0.08)  # the ground under one, along it and across it, at most
# the stalls of the community models' scooter bays: (model, its generator in assets/src, the function giving
# [(kind, x, z, yaw, colour)] in the model's frame)
MODEL_STALLS = [("bar_napoleone_palazzo", "napoleone", "two_wheeler_stalls")]
# every kind of vehicle that parks, with its size
KINDS = {**SIZES, **BIKE_SIZES}
# hero surfaces a car may stand on (the rest are pavements, squares, kerbs, lawns...)
CARRIAGEWAY = {"sanpietrini", "asphalt"}
KERB_GAP = 0.25          # from the kerb to the side of the car
ONE_ROW, TWO_ROWS = 4.4, 7.2
OCCUPANCY = 0.5          # share of the free kerb taken by cars
TOWN = (3315.0, -650.0)  # Carloforte (places.json "U Pàize"); cars only within TOWN_R of it
TOWN_R = 1500.0
SEED = 20261208

# The Lungomare, sea side (orthophoto "ortho:Regione Sardegna, volo costa 2022", 10 cm/px). The kerb of the promenade,
# south to north, in local metres: the noses of the cars stop 30 cm from it. The stalls are 2.47 m apart along it and
# slanted 8 degrees off square, the noses turned north: the cars drive in from the northbound lane.
SEAFRONT_KERB = [(3467.64, -715.44), (3477.53, -738.42), (3485.73, -756.70), (3497.15, -780.73), (3505.20, -799.05),
                 (3513.34, -817.33), (3522.28, -836.86), (3536.78, -868.75), (3544.97, -887.01), (3546.72, -892.00),
                 (3553.64, -907.62), (3561.72, -926.02), (3564.53, -932.43)]
# the rows: the first and the last stall of each (between them, the zebra crossing at the fountain and the one with
# the kiosk)
SEAFRONT_ROWS = [((3468.27, -716.80), (3493.74, -774.20)), ((3496.55, -781.20), (3534.77, -865.80)),
                 ((3541.32, -879.30), (3562.50, -928.40))]
SEAFRONT_STALL, SEAFRONT_SLANT, SEAFRONT_NOSE = 2.47, 8.0, 0.30
SEAFRONT_FULL = 0.85     # share of the stalls taken


def dbgt(name: str):
    return json.loads((RAW / "dbgt" / f"dbgt_10k_22_v05_{name}.json").read_text())["features"]


def local(g):
    """a DBGT geometry (UTM) in the game's local metres (x east, z south)"""
    from shapely import transform
    return transform(shape(g), lambda c: np.column_stack([c[:, 0] - ORIGIN[0], ORIGIN[1] - c[:, 1]]))


def pick(rng: random.Random, table):
    total = sum(w for _, w in table)
    r = rng.uniform(0, total)
    for v, w in table:
        r -= w
        if r <= 0:
            return v
    return table[-1][0]


def footprint(x, z, yaw, L, W):
    """the car's outline at (x, z) facing yaw (the game's: 0 north, forward (-sin, -cos))"""
    f = np.array([-math.sin(yaw), -math.cos(yaw)])
    r = np.array([math.cos(yaw), -math.sin(yaw)])
    c = np.array([x, z])
    return Polygon([tuple(c + a * f * L / 2 + b * r * W / 2) for a, b in ((1, 1), (1, -1), (-1, -1), (-1, 1))])


def surfaces():
    """carriageway, places to keep clear, buildings (local metres)"""
    road = [local(f["geometry"]) for f in dbgt("01_area_stradale")]
    roads = json.loads(ROADS.read_text()) if ROADS.exists() else {}
    for a in roads.get("asphalt", []):
        for ring in a["rings"]:
            road.append(Polygon(ring[0], ring[1:]) if isinstance(ring[0][0], list) else Polygon(ring))
    clear = [local(f["geometry"]) for f in dbgt("01_area_circolazione_pedonale")]
    for p in HEROES.glob("*.json"):
        h = json.loads(p.read_text())
        for s in h.get("surfaces") or []:
            poly = s.get("polygon")
            if not poly or len(poly) < 3:
                continue
            g = Polygon(poly).buffer(0)
            (road if s.get("material") in CARRIAGEWAY else clear).append(g)
    crossings = []
    import build_roads
    for c in roads.get("crossings", []):
        crossings.append(Polygon(build_roads.crossing_ring(c)).buffer(4.0))
    for m in model_files():
        for ring in model_outlines(m):
            clear.append(Polygon(ring).buffer(0.4))
    houses = [local(f["geometry"]) for f in dbgt("02_edificio_ingombro_suolo") + dbgt("02_edificio_minore_ingombro_suolo")]
    return unary_union(road).buffer(0), unary_union(clear + crossings).buffer(0), houses


def model_files():
    out = []
    for p in sorted(MODELS.glob("*/model.json")):
        m = json.loads(p.read_text())
        if p.parent.name.startswith("auto_"):
            continue                                       # the old static cars, now in this file
        out.append(m)
    return out


def axes():
    """urban street axes (local), and the junctions: points where three or more axis ends meet"""
    lines, ends, rings = [], {}, []
    for f in dbgt("01_elemento_stradale"):
        p = f["properties"]
        if "urbana" not in p["classifica"]:
            continue
        g = local(f["geometry"])
        if p.get("tipo") == "di rotatoria":            # roundabouts: no parking round them
            rings.append(g)
            continue
        for ln in getattr(g, "geoms", [g]):
            if ln.length < 6:
                continue
            lines.append((ln, p.get("nome") or ""))
            for c in (ln.coords[0], ln.coords[-1]):
                k = (round(c[0]), round(c[1]))
                ends[k] = ends.get(k, 0) + 1
    junctions = [Point(k) for k, n in ends.items() if n >= 3]
    for g in rings:                                     # every 5 m of a roundabout counts as a junction
        for ln in getattr(g, "geoms", [g]):
            junctions += [ln.interpolate(d) for d in np.arange(0, ln.length, 5.0)]
    return lines, junctions


def kerbs(road, pt: np.ndarray, n: np.ndarray, reach=9.0):
    """distances from pt to the kerb on the left (-n) and on the right (+n) side, None if pt is off the road"""
    ln = LineString([tuple(pt - n * reach), tuple(pt + n * reach)])
    inter = road.intersection(ln)
    for seg in getattr(inter, "geoms", [inter]):
        if seg.geom_type != "LineString" or seg.length < 1e-3:
            continue
        a, b = np.array(seg.coords[0]), np.array(seg.coords[-1])
        ta, tb = sorted((float(np.dot(a - pt, n)), float(np.dot(b - pt, n))))
        if ta <= 0.05 and tb >= -0.05:
            return -ta, tb
    return None


def generate(photo_cars: list[dict]) -> list[dict]:
    road, clear, houses = surfaces()
    road_p, clear_p = prep(road), prep(clear)
    htree = STRtree(houses)
    houses_u = prep(unary_union([h.buffer(0.15) for h in houses]))
    lines, junctions = axes()
    jtree = STRtree(junctions)
    rng = random.Random(SEED)
    placed = [footprint(c["x"], c["z"], c["yaw"], *SIZES[c["kind"]]).buffer(0.5) for c in photo_cars]
    out = []
    for ln, name in sorted(lines, key=lambda t: (t[0].coords[0], t[0].length)):
        L = ln.length
        for side in (1, -1):              # right of the axis direction, then left
            s = 2.0
            run = rng.random() < OCCUPANCY
            while s < L - 2.0:
                kind = pick(rng, CLASSES)
                cl, cw = SIZES[kind]
                step = cl + rng.uniform(0.7, 1.6)
                if rng.random() < 0.18:                        # a group ends or starts
                    run = not run
                if not run:
                    s += step
                    continue
                p0, p1 = ln.interpolate(s), ln.interpolate(min(L, s + 0.5))
                t = np.array([p1.x - p0.x, p1.y - p0.y])
                if np.linalg.norm(t) < 1e-6:
                    s += step; continue
                t /= np.linalg.norm(t)
                nrm = np.array([-t[1], t[0]]) * side              # local x east, z south: (-tz, tx) is to the right
                pt = np.array([p0.x, p0.y])
                k = kerbs(road, pt, nrm)
                if k is None:
                    s += step; continue
                width = k[0] + k[1]
                if width < ONE_ROW or (side == -1 and width < TWO_ROWS):
                    s += step; continue
                c = pt + nrm * (k[1] - KERB_GAP - cw / 2)
                # facing the way of the traffic on its side (driving on the right)
                fwd = t if side == 1 else -t
                yaw = math.atan2(-fwd[0], -fwd[1])
                fp = footprint(c[0], c[1], yaw, cl, cw)
                ok = road_p.contains(fp) and not clear_p.intersects(fp) and not houses_u.intersects(fp)
                ok = ok and not any(Point(c).distance(junctions[i]) < 9.0 for i in jtree.query(Point(c).buffer(9.0)))
                ok = ok and not any(fp.intersects(q) for q in placed)
                if ok:
                    near = htree.query(Point(c).buffer(40.0))
                    ok = len(near) >= 8 and math.hypot(c[0] - TOWN[0], c[1] - TOWN[1]) < TOWN_R
                if ok:
                    placed.append(fp.buffer(0.35))
                    out.append({"kind": kind, "colour": pick(rng, COLOURS), "x": round(float(c[0]), 2),
                                "z": round(float(c[1]), 2), "yaw": round(yaw, 4), "street": name.title()})
                s += step
    return out


def seafront() -> list[dict]:
    """the cars in the stalls on the sea side of the Lungomare (SEAFRONT_*)"""
    kerb = LineString(SEAFRONT_KERB)
    rng = random.Random(SEED + 1)
    slant = math.radians(SEAFRONT_SLANT)
    out = []
    for a, b in SEAFRONT_ROWS:
        s0, s1 = kerb.project(Point(a)), kerb.project(Point(b))
        n = int(round((s1 - s0) / SEAFRONT_STALL))
        for i in range(n + 1):
            s = s0 + (s1 - s0) * i / max(n, 1)
            kind, colour = pick(rng, CLASSES), pick(rng, COLOURS)
            if rng.random() > SEAFRONT_FULL:
                continue
            p, q = kerb.interpolate(max(0.0, s - 1.0)), kerb.interpolate(min(kerb.length, s + 1.0))
            t = np.array([q.x - p.x, q.y - p.y])
            t /= np.linalg.norm(t)
            sea = np.array([-t[1], t[0]])                   # right of the way north: the sea
            nose = math.cos(slant) * sea + math.sin(slant) * t
            k = kerb.interpolate(s)
            c = np.array([k.x, k.y]) - nose * (SIZES[kind][0] / 2 + SEAFRONT_NOSE)
            out.append({"kind": kind, "colour": colour, "x": round(float(c[0]), 2), "z": round(float(c[1]), 2),
                        "yaw": round(math.atan2(-nose[0], -nose[1]), 4), "street": "Lungomare"})
    return out


SOURCES = [
    {"photo": "survey:photos by the repository owner, December 2026 (IMG_4248, IMG_4250, IMG_4283-4293)",
     "note": "cars with source 'photo': where they park, their class and colour"},
    {"photo": "dbgt:Regione Sardegna DBGT 10k (01_area_stradale, 01_elemento_stradale, 02_edificio)",
     "note": "cars with source 'dbgt': kerbs, street axes, junctions, built-up area"},
    {"photo": "ortho:Regione Sardegna, volo costa 2022 (raster:Mosaico_ortofoto_costa_2022, 10 cm/px)",
     "note": "cars with source 'ortho': the stalls on the sea side of the Lungomare, their kerb, slant and spacing"},
    {"photo": "ppr:Regione Sardegna, Piano Paesaggistico Regionale, centri di antica e prima formazione "
              "(centri_antica_prima_formaz_rev), Carloforte",
     "note": "two-wheelers with source 'oldtown': the old town's streets (the heroes of "
             "pipeline/heroes/src/centro_storico.py), along the house fronts"},
    {"photo": "osm:building outlines of the game (OpenStreetMap contributors, ODbL)",
     "note": "two-wheelers with source 'oldtown': the house fronts they park against"},
    {"photo": "survey:video by the repository owner, Bar Napoleone and bank, 2026-12-12",
     "note": "two-wheelers with source 'model': the stalls of the scooter bay of assets/src/napoleone.py"},
]


def car_id(c: dict) -> str:
    return hashlib.sha1(f"{c['x']:.1f},{c['z']:.1f}".encode()).hexdigest()[:8]


def _draw(c: dict, salt: str) -> float:
    """a number in [0, 1) for a car and a purpose, from its id: the same every time"""
    return int(hashlib.sha1(f"{salt}:{c['id']}".encode()).hexdigest()[:8], 16) / 2 ** 32


def refit(c: dict, kind: str) -> dict:
    """the car c as one of `kind`, moved so that its side keeps its gap to the kerb on its right (along the streets)
    or its nose its gap to the promenade's kerb (the Lungomare's stalls)"""
    (L0, W0), (L1, W1) = SIZES[c["kind"]], SIZES[kind]
    f = np.array([-math.sin(c["yaw"]), -math.cos(c["yaw"])])
    right = np.array([math.cos(c["yaw"]), -math.sin(c["yaw"])])
    p = np.array([c["x"], c["z"]])
    if c.get("source") == "ortho":
        p = p - f * (L1 - L0) / 2
    else:
        p = p - right * (W1 - W0) / 2
    return {**c, "kind": kind, "x": round(float(p[0]), 2), "z": round(float(p[1]), 2)}


def rare(cars: list[dict]) -> list[dict]:
    """the cars with a few places given over to the classes the photos did not show (RARE), picked by their ids; a
    place already given keeps its car, so running it again changes nothing"""
    out = [dict(c) for c in cars]
    shapes = [footprint(c["x"], c["z"], c["yaw"], *KINDS[c["kind"]]) for c in out]
    tree = STRtree(shapes)
    for kind, among, sources, much, colours in RARE:
        pool = sorted((i for i, c in enumerate(out) if c.get("source") in sources and c["kind"] in (*among, kind)),
                      key=lambda i: _draw(out[i], kind))
        if isinstance(much, float):
            pool = [i for i in pool if _draw(out[i], kind) < much]
        taken = 0
        for i in pool:
            if not isinstance(much, float) and taken >= much:
                break
            c = out[i]
            if c["kind"] != kind:
                new = refit(c, kind)
                fp = footprint(new["x"], new["z"], new["yaw"], *SIZES[kind])
                # a larger car only where it fits between the others
                if any(j != i and fp.intersects(shapes[j]) for j in tree.query(fp.buffer(0.15))):
                    continue
                if colours:
                    new["colour"] = colours[int(_draw(c, kind + ":colour") * len(colours))]
                out[i], shapes[i] = new, fp
            taken += 1
    return out


def on_bank(ground):
    """a test for a two-wheeler: its nose up a bank, the ground (ground(x, z)) under it or 1.5 m on ahead climbing
    more than BIKE_BANK"""
    def steep(b: dict) -> bool:
        L = BIKE_SIZES[b["kind"]][0]
        f = (-math.sin(b["yaw"]), -math.cos(b["yaw"]))
        at = lambda d: ground(b["x"] + f[0] * d, b["z"] + f[1] * d)  # noqa: E731
        rear, front, ahead = at(-L / 2), at(L / 2), at(L / 2 + 1.5)
        return (front - rear) / L > BIKE_BANK or (ahead - front) / 1.5 > BIKE_BANK
    return steep


def two_wheelers(cars: list[dict], bank=None) -> list[dict]:
    """the cars with about one in BIKE_EVERY of those along the streets (source dbgt: the kerb on their right) given
    over to one or two two-wheelers, square to the kerb, nose out, unless bank(bike) (on_bank) says one would face up a
    bank; the same ones every time (by the car's id), and none again once done (the cars they took are gone)"""
    out = []
    for c in cars:
        if c.get("source") != "dbgt" or c["kind"] not in SIZES or int(c["id"], 16) % BIKE_EVERY:
            out.append(c)
            continue
        rng = random.Random(c["id"])
        L, W = SIZES[c["kind"]]
        f = np.array([-math.sin(c["yaw"]), -math.cos(c["yaw"])])
        right = np.array([math.cos(c["yaw"]), -math.sin(c["yaw"])])
        kerb = np.array([c["x"], c["z"]]) + right * (W / 2 + KERB_GAP)
        n = 2 if rng.random() < 0.55 else 1
        bikes = []
        for i in range(n):
            kind = pick(rng, BIKE_CLASSES)
            bl = BIKE_SIZES[kind][0]
            along = (i - (n - 1) / 2) * BIKE_GAP + rng.uniform(-0.1, 0.1)
            p = kerb - right * (KERB_GAP + bl / 2) + f * along
            yaw = c["yaw"] + math.pi / 2 + rng.uniform(-0.12, 0.12)           # facing left of the car: the street
            yaw = math.atan2(math.sin(yaw), math.cos(yaw))
            bikes.append({"kind": kind, "colour": pick(rng, BIKE_COLOURS[kind]), "x": round(float(p[0]), 2),
                          "z": round(float(p[1]), 2), "yaw": round(yaw, 4), "street": c.get("street", ""),
                          "source": "dbgt", "id": f"{c['id']}_{i + 1}"})
        out += [c] if bank and any(bank(b) for b in bikes) else bikes
    return out


def terrain():
    """the ground height at (x, z) (build_models.ground_fn: the DTM, or the published world's tiles)"""
    from build_models import ground_fn
    return ground_fn()


def model_stalls(models=MODELS) -> list[dict]:
    """the two-wheelers in the community models' stalls (MODEL_STALLS), moved and turned like the model (its
    model.json x, z, yaw, scale: the transform of overrides.model_outlines and client/src/models.ts)"""
    import importlib.util
    out = []
    for slug, gen, fn in MODEL_STALLS:
        spec = importlib.util.spec_from_file_location(gen, models.parent / "src" / f"{gen}.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        m = json.loads((models / slug / "model.json").read_text())
        c, s, k = math.cos(m.get("yaw", 0.0)), math.sin(m.get("yaw", 0.0)), m.get("scale", 1.0)
        for i, (kind, x, z, yaw, colour) in enumerate(getattr(mod, fn)()):
            yaw += m.get("yaw", 0.0)
            out.append({"kind": kind, "colour": colour, "x": round(m["x"] + k * (x * c + z * s), 2),
                        "z": round(m["z"] + k * (-x * s + z * c), 2),
                        "yaw": round(math.atan2(math.sin(yaw), math.cos(yaw)), 4), "street": m.get("name", slug),
                        "source": "model", "id": f"{gen[:12]}{i + 1}"})
    return out


def old_town_streets(heroes=HEROES):
    """the old town's streets: the surfaces of the OLD_TOWN heroes, as one geometry (local metres)"""
    polys = []
    for name in OLD_TOWN:
        p = heroes / f"{name}.json"
        for srf in (json.loads(p.read_text()).get("surfaces") or []) if p.exists() else []:
            if len(srf.get("polygon") or []) >= 3:
                polys.append(Polygon(srf["polygon"]).buffer(0))
    return unary_union(polys).buffer(0.05).buffer(-0.05)


def obstacles(heroes=HEROES, world=None) -> list:
    """what a parked two-wheeler keeps clear of: the heroes' props and trees, the community models, the zebra
    crossings, the published world's trees"""
    from common import OUT
    world = world or OUT
    out = []
    for p in sorted(heroes.glob("*.json")):
        h = json.loads(p.read_text())
        for q in h.get("props") or []:
            if "x" in q and "z" in q and "x2" not in q:            # not the cables over a square
                out.append(Point(q["x"], q["z"]).buffer(0.9))
        for t in h.get("trees") or []:
            out.append(Point(t["x"], t["z"]).buffer(1.0))
    for m in model_files():
        out += [Polygon(ring).buffer(0.4) for ring in model_outlines(m)]
    roads = json.loads(ROADS.read_text()) if ROADS.exists() else {}
    if roads.get("crossings"):
        import build_roads
        out += [Polygon(build_roads.crossing_ring(c)).buffer(1.0) for c in roads["crossings"]]
    det = world / "details.json"
    if det.exists():
        from build_road_trees import read_chunk
        size = json.loads(det.read_text())["chunk"]
        for t in json.loads(det.read_text()).get("trees", []):
            p = world / "trees" / f"{t['x']}_{t['y']}.bin"
            if p.exists():
                i16, _ = read_chunk(p)
                out += [Point(t["x"] * size + a / 10, -t["y"] * size + b / 10).buffer(0.8) for a, b in i16[:, :2]]
    return out


class Grid:
    """shapes by the 4 m cells their bounds touch: what is near a new one"""
    def __init__(self, cell=4.0):
        self.cell, self.cells = cell, {}

    def keys(self, g):
        x0, z0, x1, z1 = g.bounds
        return [(i, j) for i in range(int(x0 // self.cell), int(x1 // self.cell) + 1)
                for j in range(int(z0 // self.cell), int(z1 // self.cell) + 1)]

    def add(self, g):
        for k in self.keys(g):
            self.cells.setdefault(k, []).append(g)

    def hits(self, g) -> bool:
        return any(g.intersects(q) for k in self.keys(g) for q in self.cells.get(k, ()))


def fronts(streets, houses):
    """the places along the house fronts of the streets, every metre: (point, along, into the street, street width)"""
    from shapely.geometry.polygon import orient
    streets_p, houses_p = prep(streets), prep(houses.buffer(0.35))
    out = []
    for part in getattr(streets, "geoms", [streets]):
        part = orient(part, 1.0)                     # the street on the left of every ring
        for ring in [part.exterior, *part.interiors]:
            ln = LineString(ring.coords)
            for d in np.arange(0.5, ln.length, 1.0):
                a, b = ln.interpolate(d - 0.4), ln.interpolate(d + 0.4)
                t = np.array([b.x - a.x, b.y - a.y])
                if np.linalg.norm(t) < 1e-6:
                    continue
                t /= np.linalg.norm(t)
                n = np.array([-t[1], t[0]])
                q = ln.interpolate(d)
                c = np.array([q.x, q.y])
                if not houses_p.contains(Point(c - n * 0.3)) or not streets_p.contains(Point(c + n * 0.3)):
                    continue                         # not a house front
                cross = streets.intersection(LineString([tuple(c + n * 0.01), tuple(c + n * 30.0)]))
                w = next((g.length for g in getattr(cross, "geoms", [cross])
                          if g.geom_type == "LineString" and Point(g.coords[0]).distance(Point(c)) < 0.1), None)
                if w:
                    out.append((c, t, n, w))
    return out


def old_town(streets, houses, clear: list, taken: list[dict], ground, every=OT_EVERY) -> list[dict]:
    """the old town's two-wheelers (source oldtown) along the house fronts of `streets` (houses: their outlines),
    clear of `clear` (shapes) and of the vehicles `taken`; ground(x, z) the terrain. A group every `every` m at
    least, in the order of a hash of the place (the same every time)"""
    streets_p, near_house, clear_p = prep(streets), prep(houses.buffer(0.15)), prep(unary_union(clear))
    placed, groups = Grid(), Grid(every)
    for c in taken:
        placed.add(footprint(c["x"], c["z"], c["yaw"], *KINDS[c["kind"]]).buffer(0.3))

    def fits(b) -> bool:
        L, W = BIKE_SIZES[b["kind"]]
        f = np.array([-math.sin(b["yaw"]), -math.cos(b["yaw"])])
        r = np.array([math.cos(b["yaw"]), -math.sin(b["yaw"])])
        o = np.array([b["x"], b["z"]])
        fp = footprint(b["x"], b["z"], b["yaw"], L, W)
        a = o + f * (L / 2 + 1.0)
        way = footprint(a[0], a[1], b["yaw"], 2.0, W + 0.3)        # the way out, ahead of the nose
        if not (streets_p.contains(fp) and streets_p.contains(way)):
            return False
        if near_house.intersects(fp) or near_house.intersects(way) or clear_p.intersects(fp) or clear_p.intersects(way):
            return False
        if placed.hits(fp.buffer(0.2)) or placed.hits(way):
            return False
        h = [ground(*(o + f * u + r * v)) for u, v in ((-L / 2, 0), (L / 2, 0), (0, -W / 2 - 0.3), (0, W / 2 + 0.3),
                                                        (L / 2 + 1.5, 0))]
        if any(y is None for y in h):
            return False
        rear, front, left, right, ahead = h
        return (abs(front - rear) / L <= OT_SLOPE[0] and abs(left - right) / (W + 0.6) <= OT_SLOPE[1]
                and (ahead - front) / 1.5 <= BIKE_BANK)

    out = []
    places = fronts(streets, houses)
    key = lambda p: hashlib.sha1(f"{p[0][0]:.0f},{p[0][1]:.0f}".encode()).hexdigest()  # noqa: E731
    for c, t, n, w in sorted(places, key=key):
        spot = Point(c).buffer(every / 2)
        if groups.hits(spot):
            continue
        rng = random.Random(key((c, t, n, w)))
        square = w >= OT_SQUARE
        k = pick(rng, [(1, 4), (2, 4), (3, 2)] if square else [(1, 3), (2, 2)])
        group = []
        for i in range(k):
            kind = pick(rng, BIKE_CLASSES)
            L, W = BIKE_SIZES[kind]
            if square:                               # side by side, nose out
                f = n
                p = c + n * (OT_WALL + L / 2) + t * (i - (k - 1) / 2) * BIKE_GAP
                free = w - OT_WALL - L >= OT_PASS + 1.0
                turn = rng.uniform(-0.1, 0.1)
            else:                                    # in a row along the front, the front on their right
                f = np.array([-n[1], n[0]])
                p = c + n * (OT_WALL + W / 2) + f * (i - (k - 1) / 2) * (L + 0.6)
                free = w - OT_WALL - W >= OT_PASS
                turn = rng.uniform(-0.04, 0.04)
            yaw = math.atan2(-f[0], -f[1]) + turn
            b = {"kind": kind, "colour": pick(rng, BIKE_COLOURS[kind]), "x": round(float(p[0]), 2),
                 "z": round(float(p[1]), 2), "yaw": round(math.atan2(math.sin(yaw), math.cos(yaw)), 4),
                 "street": "Centro storico", "source": "oldtown"}
            if free and fits(b):
                b["id"] = "ot" + car_id(b)
                placed.add(footprint(b["x"], b["z"], b["yaw"], L, W))
                group.append(b)
        if group:
            groups.add(spot)
            out += group
    return out


def more_two_wheelers(cars: list[dict], ground) -> list[dict]:
    """the cars with the models' stalls' and the old town's two-wheelers made again (those of the file go first)"""
    from build_lamps import buildings
    cars = [c for c in cars if c.get("source") not in ("model", "oldtown")]
    stalls = model_stalls()
    streets = old_town_streets()
    near = prep(streets.envelope.buffer(5.0))
    houses = unary_union([h for h in buildings() if near.intersects(h)])
    if houses.is_empty:
        raise SystemExit("no house fronts: the old town's two-wheelers need the published world (make world-release)")
    return cars + stalls + old_town(streets, houses, obstacles(), cars + stalls, ground)


def bikes_only():
    """--bikes: the two-wheelers put into the file's cars as they are (no raw layers needed)"""
    doc = json.loads(PARKING.read_text())
    ground = terrain()
    doc["cars"] = more_two_wheelers(two_wheelers(doc["cars"], on_bank(ground)), ground)
    doc["sources"] = SOURCES
    PARKING.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n")
    n = sum(c["kind"] in BIKE_SIZES for c in doc["cars"])
    town = sum(c.get("source") == "oldtown" for c in doc["cars"])
    print(f"{n} two-wheelers ({town} in the old town), {len(doc['cars']) - n} cars -> {PARKING}")


def rare_only():
    """--rare: the rare classes given their places in the file's cars as they are (no raw layers needed)"""
    doc = json.loads(PARKING.read_text())
    doc["cars"] = rare(doc["cars"])
    PARKING.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n")
    n = {k: sum(c["kind"] == k for c in doc["cars"]) for k, *_ in RARE}
    print(", ".join(f"{v} {k}" for k, v in n.items()) + f" -> {PARKING}")


def main():
    old = json.loads(PARKING.read_text()) if PARKING.exists() else {}
    photo = [c for c in old.get("cars", []) if c.get("source") == "photo"]
    sea = seafront()
    for c in sea:
        c["source"] = "ortho"
    cars = generate(photo + sea)
    for c in cars:
        c["source"] = "dbgt"
    every = photo + sea + cars
    for c in every:
        c.setdefault("id", car_id(c))
    every = rare(every)
    ground = terrain()
    every = more_two_wheelers(two_wheelers(every, on_bank(ground)), ground)
    doc = {
        "about": old.get("about") or __doc__.split("\n\n")[0],
        "sources": SOURCES,
        "license": "CC BY-SA 4.0", "author": old.get("author", "Francesco"),
        "cars": every,
    }
    PARKING.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n")
    bikes = sum(c["kind"] in BIKE_SIZES for c in every)
    print(f"{len(photo)} cars from photos, {len(sea)} on the Lungomare, {len(every) - len(photo) - len(sea) - bikes} "
          f"along the streets and {bikes} two-wheelers -> {PARKING}")


if __name__ == "__main__":
    import sys
    rare_only() if "--rare" in sys.argv[1:] else bikes_only() if "--bikes" in sys.argv[1:] else main()
