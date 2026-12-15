"""Parked cars: the parking override's checks, its publication for the client and the survey's helpers."""
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import build_cars  # noqa: E402
import overrides as ov  # noqa: E402
import survey_parking as sp  # noqa: E402

SOURCES = [{"photo": "own:own-13931688a093", "note": "cars parked in Via Garibaldi"}]


def doc(cars):
    return {"sources": SOURCES, "license": "CC BY-SA 4.0", "author": "test", "cars": cars}


def car(**k):
    c = {"id": "gar1", "kind": "tonda", "colour": "#eceeee", "x": 3329.0, "z": -682.7, "yaw": 1.5708, "source": "photo"}
    c.update(k)
    return c


def test_valid_parking():
    assert ov.validate_parking(doc([car(), car(id="gar2", kind="crossover", source="dbgt")])) == []


def test_bad_cars():
    errs = ov.validate_parking(doc([car(id="Gar 1"), car(kind="tank"), car(colour="white"), car(x=float("nan")),
                                    car(source="street view")]))
    assert any("id" in e for e in errs)
    assert any("kind" in e for e in errs)
    assert any("colour" in e for e in errs)
    assert any("x, z, yaw" in e for e in errs)
    assert any("source" in e for e in errs)


def test_ids_are_unique_and_licence_open():
    assert any("unique" in e for e in ov.validate_parking(doc([car(), car()])))
    assert any("licence" in e for e in ov.validate_parking({**doc([car()]), "license": "all rights reserved"}))
    assert ov.validate_parking({**doc([car()]), "cars": "many"})


def test_the_parking_file_is_valid_and_sane():
    d = json.loads(ov.PARKING.read_text())
    assert ov.validate_parking(d) == []
    cars = d["cars"]
    assert len(cars) > 500
    # the cars seen in the photos are kept, with where they were seen
    photo = [c for c in cars if c["source"] == "photo"]
    assert len(photo) >= 6 and all(c.get("photo") for c in photo)
    # in town, and no two cars in each other
    for c in cars:
        assert math.hypot(c["x"] - sp.TOWN[0], c["z"] - sp.TOWN[1]) < sp.TOWN_R + 1
    from shapely.strtree import STRtree
    shapes = [sp.footprint(c["x"], c["z"], c["yaw"], *sp.KINDS[c["kind"]]) for c in cars]
    tree = STRtree(shapes)
    for i, s in enumerate(shapes):
        for j in tree.query(s):
            if j != i:
                assert s.intersection(shapes[j]).area < 0.05, (cars[i]["id"], cars[j]["id"])


def test_footprint_faces_its_yaw():
    L, W = 4.0, 1.7
    f = sp.footprint(10.0, 20.0, 0.0, L, W)      # yaw 0: facing north (-z)
    x0, z0, x1, z1 = f.bounds
    assert math.isclose(f.area, L * W, rel_tol=1e-9)
    assert math.isclose(z1 - z0, L) and math.isclose(x1 - x0, W)
    g = sp.footprint(10.0, 20.0, math.pi / 2, L, W)  # facing west: long along x
    gx0, gz0, gx1, gz1 = g.bounds
    assert math.isclose(gx1 - gx0, L) and math.isclose(gz1 - gz0, W, abs_tol=1e-9)


def test_pick_and_ids_are_stable():
    import random
    a = [sp.pick(random.Random(1), sp.CLASSES) for _ in range(3)]
    b = [sp.pick(random.Random(1), sp.CLASSES) for _ in range(3)]
    assert a == b and all(k in sp.SIZES for k in a)
    assert sp.car_id({"x": 1.0, "z": 2.0}) == sp.car_id({"x": 1.04, "z": 2.0})
    assert len(sp.car_id({"x": 1.0, "z": 2.0})) == 8
    assert set(sp.SIZES) == set(ov.CAR_CLASSES) and set(sp.BIKE_SIZES) == set(ov.BIKE_CLASSES)


def test_publish(tmp_path):
    parking = tmp_path / "parking.json"
    parking.write_text(json.dumps(doc([car(), car(id="sea", x=99999.0 / 10)])))
    ground = lambda x, z: None if x > 5000 else 3.456  # noqa: E731  (the second car is off the land)
    n = build_cars.publish(ground=ground, out=tmp_path / "world", parking=parking)
    assert n == 1
    out = json.loads((tmp_path / "world" / "cars" / "parked.json").read_text())
    assert out == [{"id": "gar1", "kind": "tonda", "colour": "#eceeee", "x": 3329.0, "y": 3.46, "z": -682.7, "yaw": 1.5708}]
    # the drivable models and their specs go with them
    assert (tmp_path / "world" / "cars" / "cars.json").exists()
    assert {p.name for p in (tmp_path / "world" / "cars").glob("car_*.glb")} == {f"car_{k}.glb" for k in ov.VEHICLES}


def test_publish_skips_a_bad_file(tmp_path):
    parking = tmp_path / "parking.json"
    parking.write_text(json.dumps(doc([car(kind="tank")])))
    assert build_cars.publish(ground=lambda x, z: 0.0, out=tmp_path / "w", parking=parking) == 0
    assert json.loads((tmp_path / "w" / "cars" / "parked.json").read_text()) == []
    assert build_cars.publish(ground=lambda x, z: 0.0, out=tmp_path / "w2", parking=tmp_path / "none.json") == 0


def test_specs_match_the_models():
    specs = json.loads((build_cars.SRC / "cars.json").read_text())
    for k in ov.CAR_CLASSES:
        s = specs[k]
        L, W = sp.SIZES[k]
        assert abs(s["L"] - L) < 0.05 and abs(s["W"] - W) < 0.05, k
        # the stand point is outside the driver's side, the handle on it, the seat inside
        assert s["stand"][0] < -W / 2 and abs(s["handle"][0]) < W / 2 + 0.05 and s["handle"][0] < 0
        assert s["wheel_radius"] > 0.2 and s["mass"] > 600


def test_bike_specs_match_the_models():
    """the two-wheelers (assets/src/bikes.py): their sizes, two wheels, a side stand that folds, the rider's points"""
    specs = json.loads((build_cars.SRC / "cars.json").read_text())
    for k in ov.BIKE_CLASSES:
        s = specs[k]
        L, W = sp.BIKE_SIZES[k]
        assert s["bike"] is True and abs(s["L"] - L) < 0.05 and abs(s["W"] - W) < 0.05, k
        assert set(s["wheels"]) == {"wheel_f", "wheel_r"} and abs(s["wheels"]["wheel_r"][2] - s["wheels"]["wheel_f"][2] - s["wheelbase"]) < 0.01
        assert s["front_overhang"] + s["wheelbase"] < s["L"] and 0.2 < s["wheel_radius"] < 0.35
        assert 150 < s["mass"] < 400 and s["cylinders"] in (1, 2)
        # parked: leaning left on the stand, its foot on the ground (the bike turned about the line of its tyres)
        foot, lean = s["stand_foot"], s["lean"]
        assert foot[0] < 0 and abs(foot[0] * math.sin(lean) + foot[1] * math.cos(lean)) < 0.01
        assert 1.2 < s["stand_up"] < 2.5 and abs(math.hypot(*s["stand_axis"]) - 1) < 1e-3
        # one stands on the left, the grips either side of the middle, the seat above the wheels
        assert s["stand"][0] < -W / 2 and s["grips"][0][0] < 0 < s["grips"][1][0]
        assert s["seat"][1] > 2 * s["wheel_radius"]
        assert s["triangles"] < 20000


def test_two_wheelers_take_a_few_places():
    d = json.loads(ov.PARKING.read_text())
    bikes = [c for c in d["cars"] if c["kind"] in ov.BIKE_CLASSES and c["source"] == "dbgt"]
    cars = [c for c in d["cars"] if c["kind"] in ov.CAR_CLASSES]
    # far fewer than the cars, along many streets (the old town's and the models' stalls are other tests')
    assert 25 < len(bikes) < len(cars) / 15
    assert len({c["street"] for c in bikes}) > 15
    # the same every time, and none taken twice: the cars they replaced are gone, the places left to cars are those
    # where they would face up a bank (on_bank: the terrain, not here; a bank everywhere takes none)
    assert sp.two_wheelers(d["cars"], bank=lambda b: True) == d["cars"]
    left = [c for c in sp.two_wheelers(d["cars"]) if c not in d["cars"]]
    assert len(left) <= 6
    one = [{"id": "00000000", "kind": "tonda", "colour": "#eceeee", "x": 10.0, "z": 20.0, "yaw": 0.0, "source": "dbgt",
            "street": "Via Roma"}]
    out = sp.two_wheelers(one)
    assert out == sp.two_wheelers(one) and 1 <= len(out) <= 2 and all(b["kind"] in sp.BIKE_SIZES for b in out)
    # not facing up a bank: there the car stays
    assert sp.two_wheelers(one, bank=lambda b: True) == one
    up = sp.on_bank(lambda x, z: -0.3 * x)          # the ground climbing to the west, where the noses point
    flat = sp.on_bank(lambda x, z: 0.0)
    assert all(up(b) and not flat(b) for b in out)
    for b in out:
        # square to the kerb (on the car's right, +x for yaw 0), nose out to the street, the rear wheel by the kerb
        assert abs(abs(math.atan2(math.sin(b["yaw"]), math.cos(b["yaw"]))) - math.pi / 2) < 0.15
        f = (-math.sin(b["yaw"]), -math.cos(b["yaw"]))
        assert f[0] < -0.95
        kerb = 10.0 + sp.SIZES["tonda"][1] / 2 + sp.KERB_GAP
        rear = b["x"] - f[0] * sp.BIKE_SIZES[b["kind"]][0] / 2
        assert abs(kerb - rear - sp.KERB_GAP) < 0.05


def street(houses_n=True):
    """a test street, east-west: 8 m wide from z 0 to 8, between two rows of houses (12 m deep), and a 3.6 m lane
    north from its middle, between houses too; the old town's helpers on it"""
    from shapely.geometry import box
    from shapely.ops import unary_union
    streets = unary_union([box(0, 0, 200, 8), box(96.4, -60, 100, 0)])
    houses = unary_union([box(0, 8, 200, 20), box(0, -12, 96.4, 0), box(100, -12, 200, 0),
                          box(84.4, -60, 96.4, -12), box(100, -60, 112, -12)])
    return streets, houses


def test_old_town_two_wheelers_along_the_house_fronts():
    from shapely.geometry import Point
    streets, houses = street()
    flat = lambda x, z: 0.0  # noqa: E731
    bikes = sp.old_town(streets, houses, [], [], flat)
    assert bikes == sp.old_town(streets, houses, [], [], flat)              # the same every time
    assert len(bikes) > 12 and all(b["source"] == "oldtown" and b["id"].startswith("ot") for b in bikes)
    assert len({b["id"] for b in bikes}) == len(bikes) and ov.validate_parking(doc(bikes)) == []
    wide = [b for b in bikes if b["z"] > 0]
    lane = [b for b in bikes if b["z"] < -1]
    assert wide and lane
    for b in bikes:
        L, W = sp.BIKE_SIZES[b["kind"]]
        fp = sp.footprint(b["x"], b["z"], b["yaw"], L, W)
        assert streets.contains(fp) and fp.distance(houses) > 0.15
        f = (-math.sin(b["yaw"]), -math.cos(b["yaw"]))
        right = (math.cos(b["yaw"]), -math.sin(b["yaw"]))
        if b in wide:
            # the 8 m street: square to the nearer front, the rear by it, the nose out to the street
            out = 1.0 if b["z"] < 4 else -1.0
            assert f[1] * out > 0.99
            rear = b["z"] - f[1] * L / 2
            assert abs(min(rear, 8 - rear) - sp.OT_WALL) < 0.05
        else:
            # the 3.6 m lane: along the front, which is on its right, the street left free beside it
            assert abs(f[0]) < 0.05
            side = b["x"] + right[0] * (W / 2 + sp.OT_WALL)
            assert min(abs(side - 96.4), abs(side - 100)) < 0.05
    # the groups spread out: a few metres apart in a group, else OT_EVERY
    pts = [Point(b["x"], b["z"]) for b in bikes]
    gaps = [a.distance(c) for i, a in enumerate(pts) for c in pts[i + 1:]]
    assert all(g < 6 or g > sp.OT_EVERY - 6 for g in gaps)


def test_old_town_two_wheelers_keep_clear():
    from shapely.geometry import box
    streets, houses = street()
    flat = lambda x, z: 0.0  # noqa: E731
    # nothing under a prop, a car or a model; nothing on a steep street; none where the street is all taken
    blocked = box(0, -1, 200, 3)
    bikes = sp.old_town(streets, houses, [blocked], [], flat)
    assert bikes and all(not sp.footprint(b["x"], b["z"], b["yaw"], *sp.BIKE_SIZES[b["kind"]]).intersects(blocked)
                         for b in bikes)
    cars = [{"id": f"c{i}", "kind": "tonda", "colour": "#eceeee", "x": 5.0 + 5 * i, "z": 6.7, "yaw": 1.5708,
             "source": "dbgt"} for i in range(39)]
    car_shapes = [sp.footprint(c["x"], c["z"], c["yaw"], *sp.SIZES["tonda"]) for c in cars]
    for b in sp.old_town(streets, houses, [], cars, flat):
        fp = sp.footprint(b["x"], b["z"], b["yaw"], *sp.BIKE_SIZES[b["kind"]])
        assert not any(fp.intersects(c) for c in car_shapes)
    assert sp.old_town(streets, houses, [], [], lambda x, z: 0.2 * x) == []        # 20 % along the street and lane
    assert sp.old_town(streets, houses, [], [], lambda x, z: 0.2 * (x + z)) == []


def test_the_old_town_and_napoleone_two_wheelers_are_in_the_file():
    d = json.loads(ov.PARKING.read_text())
    town = [c for c in d["cars"] if c["source"] == "oldtown"]
    # at least 250, of many colours, in every part of the old town (north to south), scooters the most
    assert len(town) >= 250 and len({c["colour"] for c in town}) >= 15
    assert min(c["z"] for c in town) < -900 and max(c["z"] for c in town) > -300
    assert sum(c["kind"] == "scooter" for c in town) > sum(c["kind"] == "moto" for c in town)
    # Bar Napoleone's scooter bay holds the drivable ones, where the model drew its own before
    stalls = [c for c in d["cars"] if c["source"] == "model"]
    assert stalls == sp.model_stalls() and len(stalls) == 4
    m = json.loads((ov.MODELS / "bar_napoleone_palazzo" / "model.json").read_text())
    for c in stalls:
        dx, dz = c["x"] - m["x"], c["z"] - m["z"]
        x = dx * math.cos(m["yaw"]) - dz * math.sin(m["yaw"])        # back in the model's frame
        z = dx * math.sin(m["yaw"]) + dz * math.cos(m["yaw"])
        assert -40.2 < x < -13.8 and 0 < z - (17.5 + 0.0752 * x) < 4.9       # in the bay (napoleone.PARKING_*)
        f = (-math.sin(c["yaw"] - m["yaw"]), -math.cos(c["yaw"] - m["yaw"]))
        assert f[1] > 0.6                                                     # nose out, away from the kerb


def test_the_seafront_stalls():
    """the Lungomare's sea side: nose to the promenade's kerb, side by side, slanted like a herringbone"""
    from shapely.geometry import LineString, Point
    cars = sp.seafront()
    assert cars == sp.seafront()                                   # the same every time
    assert 60 < len(cars) < 95
    kerb = LineString(sp.SEAFRONT_KERB)
    for c in cars:
        L, W = sp.SIZES[c["kind"]]
        f = (-math.sin(c["yaw"]), -math.cos(c["yaw"]))
        nose = Point(c["x"] + f[0] * L / 2, c["z"] + f[1] * L / 2)
        # the nose 30 cm short of the kerb, on the road's side of it (the sea to the right of the way north)
        assert abs(nose.distance(kerb) - sp.SEAFRONT_NOSE) < 0.1, c
        s = kerb.project(nose)
        a, b = kerb.interpolate(max(0, s - 1)), kerb.interpolate(min(kerb.length, s + 1))
        t = ((b.x - a.x) / a.distance(b), (b.y - a.y) / a.distance(b))
        sea = (-t[1], t[0])
        assert f[0] * sea[0] + f[1] * sea[1] > 0.98                   # nose to the sea, 8 degrees off square...
        assert 0.1 < f[0] * t[0] + f[1] * t[1] < 0.2                  # ...turned north
    # one per stall: 2.47 m apart along the kerb, none in another
    s = sorted(kerb.project(Point(c["x"], c["z"])) for c in cars)
    assert min(b - a for a, b in zip(s, s[1:])) > 2.3
    shapes = [sp.footprint(c["x"], c["z"], c["yaw"], *sp.KINDS[c["kind"]]) for c in cars]
    assert all(not a.intersects(b) for i, a in enumerate(shapes) for b in shapes[i + 1:])


def test_the_seafront_cars_are_in_the_file():
    d = json.loads(ov.PARKING.read_text())
    sea = [c for c in d["cars"] if c["source"] == "ortho"]
    # as the survey makes them, with a few stalls given over to the rare classes (sp.rare)
    want = sp.rare([{**c, "id": sp.car_id(c), "source": "ortho"} for c in sp.seafront()])
    strip = lambda cs: [{k: v for k, v in c.items() if k not in ("id", "source")} for c in cs]  # noqa: E731
    assert strip(sea) == strip(want)
    assert all(c["street"] == "Lungomare" for c in sea)
    assert any(s["photo"].startswith("ortho:") for s in d["sources"])


def test_the_models_have_both_front_doors():
    import struct
    for k in ov.CAR_CLASSES:
        b = (build_cars.SRC / f"car_{k}.glb").read_bytes()
        n = struct.unpack_from("<I", b, 12)[0]
        nodes = {nd.get("name") for nd in json.loads(b[20:20 + n])["nodes"]}
        assert {"door_l", "glass_driver", "door_r", "glass_passenger", "steer_col", "steer"} <= nodes, k


def test_the_rare_classes_have_a_few_places():
    """the classes the photos did not show (sp.RARE): the city car of the eighties and the off-roader in a share of
    the small cars' and the crossovers' places, only a handful of rally hatches, mid-engined cars and red coupés,
    in their colours,
    the same ones every time, each kept off the kerb as the car it replaced"""
    d = json.loads(ov.PARKING.read_text())
    cars = d["cars"]
    n = {k: sum(c["kind"] == k for c in cars) for k in ("classica", "fuoristrada", "rally", "supercar", "sportiva")}
    small = sum(c["kind"] in ("tonda", "squadrata", "tre_porte", "classica") for c in cars)
    assert 0.08 < n["classica"] / small < 0.2
    assert 0.15 < n["fuoristrada"] / sum(c["kind"] in ("crossover", "fuoristrada", "supercar", "sportiva") for c in cars) < 0.35
    assert n["rally"] == sp.RARE_RALLY and n["supercar"] == sp.RARE_SUPER and n["sportiva"] == sp.RARE_COUPE
    assert all(c["colour"] == "#f4f4f0" for c in cars if c["kind"] == "rally")
    assert all(c["colour"] == "#c1121f" for c in cars if c["kind"] == "sportiva")
    assert len({c["colour"] for c in cars if c["kind"] == "supercar"}) >= 2
    assert all(c["source"] == "dbgt" for c in cars if c["kind"] in ("rally", "supercar", "sportiva"))
    assert not any(c["source"] == "photo" and c["kind"] in n for c in cars)       # the photographed ones as seen
    # running it again changes nothing
    assert sp.rare(cars) == cars
    # a car given over keeps its side 25 cm from the kerb on its right: the kerb line stays where it was
    c = {"id": "00000002", "kind": "crossover", "colour": "#eceeee", "x": 10.0, "z": 20.0, "yaw": 0.7, "source": "dbgt"}
    r = sp.refit(c, "supercar")
    kerb = lambda q: (q["x"] + math.cos(q["yaw"]) * sp.SIZES[q["kind"]][1] / 2,  # noqa: E731
                      q["z"] - math.sin(q["yaw"]) * sp.SIZES[q["kind"]][1] / 2)
    assert all(abs(a - b) < 0.011 for a, b in zip(kerb(c), kerb(r)))

    # a larger one takes a place only where it does not touch its neighbour (a city car `gap` m ahead, centre to centre)
    def ahead(gap):
        return [c, {**c, "id": "00000007", "kind": "tonda", "x": 10.0 - gap * math.sin(0.7), "z": 20.0 - gap * math.cos(0.7)}]
    assert sp.rare(ahead(10.0))[0]["kind"] == "supercar"
    assert sp.rare(ahead(4.0))[0]["kind"] == "sportiva"      # the mid-engined car does not fit there, the coupé does
    assert sp.rare(ahead(3.8))[0]["kind"] == "crossover"
