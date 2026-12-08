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
    shapes = [sp.footprint(c["x"], c["z"], c["yaw"], *sp.SIZES[c["kind"]]) for c in cars]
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
    assert set(sp.SIZES) == set(ov.CAR_CLASSES)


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
    assert {p.name for p in (tmp_path / "world" / "cars").glob("car_*.glb")} == {f"car_{k}.glb" for k in ov.CAR_CLASSES}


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
