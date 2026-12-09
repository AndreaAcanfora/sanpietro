"""Street lamps moved off the carriageway (build_lamps.py), on a small made-up world."""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from shapely.geometry import Point, Polygon

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import build_lamps as bl  # noqa: E402

PX = bl.PX


def flat(x, z):
    return 2.0


def world(tmp_path, lamps, buildings=(), cars=(), hero=()):
    """one mask tile (0, 0: x 0..250, z -250..0) with an east-west road 8 m wide (z -104..-96), a pavement 2 m
    wide north of it (z -106..-104) and a lane 6 m wide going south between two buildings (x 147..153)"""
    m = np.zeros((bl.MASK_PX, bl.MASK_PX, 3), np.uint8)

    def rows(z0, z1):
        return slice(int((250 + z0) / PX), int((250 + z1) / PX))

    def cols(x0, x1):
        return slice(int(x0 / PX), int(x1 / PX))

    m[rows(-104, -96), :, 0] = 255
    m[rows(-106, -104), :, 1] = 255
    m[rows(-96, -40), cols(140, 160), 0] = 255          # the lane runs under the buildings, as in town
    (tmp_path / "masks").mkdir()
    Image.fromarray(m).save(tmp_path / "masks" / "0_0.png")
    (tmp_path / "collide").mkdir()
    (tmp_path / "collide" / "0_0.json").write_text(json.dumps(
        [{"p": [round(v * 10) for xz in b for v in xz], "t": 8} for b in buildings]))
    (tmp_path / "cars").mkdir()
    (tmp_path / "cars" / "parked.json").write_text(json.dumps(list(cars)))
    (tmp_path / "hero.json").write_text(json.dumps(list(hero)))
    bl.write_lamps(np.array(lamps, float), tmp_path)
    (tmp_path / "heroes").mkdir()
    return tmp_path


LANE = [[(140, -95), (147, -95), (147, -40), (140, -40)], [(153, -95), (160, -95), (160, -40), (153, -40)]]


def run(root):
    masks = bl.Masks(root, root / "heroes")
    return bl.roadside(bl.read_lamps(root), masks, bl.buildings(root), bl.exclusions(root), flat,
                       bl.parked_cars(root))


def test_a_lamp_in_the_middle_of_the_road_goes_to_the_pavement(tmp_path):
    root = world(tmp_path, [(50, -100, 0)])
    out, stats = run(root)
    x, z, y = out[0]
    road, walk = bl.Masks(root, root / "heroes").sample(np.array([x]), np.array([z]))
    assert not road[0] and walk[0]
    assert stats["pavement"] == 1
    assert abs(x - 50) < 1 and -106 < z < -104      # straight across, to the near side
    assert y == 2.0                                   # on the ground there


def test_off_the_road_and_hidden_lamps_stay(tmp_path):
    hero = [{"x": 100, "z": -100, "exclude": 10}]
    root = world(tmp_path, [(50, -110, 1), (100, -100, 1)], hero=hero)
    out, stats = run(root)
    assert np.array_equal(out, bl.read_lamps(root))
    assert stats["off"] == 1 and stats["hidden"] == 1


def test_a_lamp_in_a_lane_goes_against_a_wall(tmp_path):
    root = world(tmp_path, [(150, -60, 0)], buildings=LANE)
    out, stats = run(root)
    x, z, _ = out[0]
    assert stats["wall"] == 1
    assert abs(x - 147) < 0.6 or abs(x - 153) < 0.6   # by a facade, not in the middle of the lane
    assert not any(Polygon(b).contains(Point(x, z)) for b in LANE)


def test_a_lamp_in_a_building_comes_out_of_it(tmp_path):
    root = world(tmp_path, [(145, -60, 0)], buildings=LANE)
    out, stats = run(root)
    x, z, _ = out[0]
    assert stats["out of a building"] == 1
    assert not any(Polygon(b).contains(Point(x, z)) for b in LANE)
    assert 147 < x < 150                               # on the lane side of the wall


def test_parked_cars_and_other_lamps_are_kept_clear_of(tmp_path):
    # a car on the pavement straight across from the lamp, and a lamp already there a little further on
    car = {"id": "c1", "kind": "utilitaria", "colour": "#ffffff", "x": 50.0, "y": 0, "z": -105.0, "yaw": 1.5708}
    root = world(tmp_path, [(50, -100, 0), (53.5, -105.5, 0)], cars=[car])
    out, _ = run(root)
    x, z, _ = out[0]
    cars = bl.parked_cars(root)
    assert not any(c.contains(Point(x, z)) for c in cars)
    assert np.hypot(x - 53.5, z + 105.5) >= bl.SPACING
    assert not bl.Masks(root, root / "heroes").sample(np.array([x]), np.array([z]))[0][0]


def test_moving_them_again_changes_nothing(tmp_path):
    root = world(tmp_path, [(20, -100, 0), (50, -98, 0), (150, -60, 0), (150, -80, 0), (200, -101, 0)],
                 buildings=LANE)
    once, _ = run(root)
    assert not bl.Masks(root, root / "heroes").sample(once[[0, 1, 4], 0], once[[0, 1, 4], 1])[0].any()
    bl.write_lamps(once, root)
    twice, stats = run(root)
    assert np.allclose(once, twice, atol=1e-3)
    assert stats["pavement"] == stats["verge"] == stats["wall"] == 0


def test_main_writes_the_lamps(tmp_path):
    root = world(tmp_path, [(50, -100, 0)])
    stats = bl.main(root, ground=flat)
    assert stats["pavement"] == 1
    assert bl.read_lamps(root)[0, 1] < -104
    assert bl.main(tmp_path / "nothing") == {}


def test_a_hero_pavement_over_the_asphalt_is_a_pavement(tmp_path):
    # the old town's porphyry pavements are laid by a hero over the masks' asphalt
    root = world(tmp_path, [(50, -97.6, 0)])
    (root / "heroes" / "old_town.json").write_text(json.dumps({"surfaces": [
        {"material": "porfido_marciapiede", "polygon": [[0, -97], [250, -97], [250, -96], [0, -96]]}]}))
    out, stats = run(root)
    x, z, _ = out[0]
    assert stats["pavement"] == 1
    assert -97 < z < -96 and abs(x - 50) < 1


def test_in_a_narrow_street_the_lamp_is_a_lantern_on_a_facade(tmp_path, monkeypatch):
    monkeypatch.setattr(bl, "TOWN", (150.0, -60.0))
    root = world(tmp_path, [(150, -60, 0), (50, -100, 0)], buildings=LANE)
    walls = bl.lanterns(bl.read_lamps(root), bl.buildings(root), [], flat)
    assert list(walls) == [0]                            # the lane, 6 m from wall to wall; not the open road
    x, z, y, yaw = walls[0]
    assert y == 2.0
    assert abs(x - 147) < 0.1 or abs(x - 153) < 0.1      # on a facade
    lx, lz = bl.lantern_light(x, z, yaw)
    assert 147.3 < lx < 152.7 and abs(lz - z) < 1e-6     # the bracket points into the lane


def test_in_the_old_town_even_a_wider_street_has_lanterns(tmp_path, monkeypatch):
    monkeypatch.setattr(bl, "TOWN", (50.0, -100.0))
    wide = [[(40, -112), (60, -112), (60, -107), (40, -107)], [(40, -93), (60, -93), (60, -88), (40, -88)]]
    root = world(tmp_path, [(50, -100, 0)], buildings=wide)
    lamps, blds = bl.read_lamps(root), bl.buildings(root)
    assert bl.lanterns(lamps, blds, [], flat) == {}       # 14 m: not narrow
    town = Polygon([(0, -110), (250, -110), (250, -90), (0, -90)])
    assert list(bl.lanterns(lamps, blds, [], flat, town)) == [0]


def test_main_puts_the_lanterns_up_once(tmp_path, monkeypatch):
    monkeypatch.setattr(bl, "TOWN", (150.0, -60.0))
    root = world(tmp_path, [(150, -60, 0), (150, -80, 0), (50, -100, 0)], buildings=LANE)
    stats = bl.main(root, ground=flat, heroes=root / "heroes")
    assert stats["lantern"] == 2 and stats["pavement"] == 1
    doc = json.loads((root / "lamp_walls.json").read_text())
    assert [i for i, _ in doc["lamps"]] == [0, 1] and doc["asset"] == "lamp_wall_lantern"
    once = bl.read_lamps(root)
    stats = bl.main(root, ground=flat, heroes=root / "heroes")
    assert np.array_equal(bl.read_lamps(root), once) and json.loads((root / "lamp_walls.json").read_text()) == doc
    assert stats["lantern"] == 2


def test_head_yaw_points_at_the_road_and_dupes_are_suppressed(tmp_path):
    # a pole on the pavement north of the road: its head turns south, towards the asphalt
    # (head offset (cos yaw, -sin yaw): south (+z) is yaw -pi/2, as (cos, -sin) = (0, +1)); one far from any road gets no yaw
    root = world(tmp_path, [(50, -105, 0), (50, -60, 0), (60, -105, 0)])
    masks = bl.Masks(root, root / "heroes")
    heads = bl.head_yaws(bl.read_lamps(root), masks)
    assert abs(heads[0] + 1.5708) < 0.35
    assert 1 not in heads
    # a hero double lamp 10 m from lamp 2 suppresses it; the one 19 m across the road from lamp 0 does not
    (root / "heroes" / "lungomare.json").write_text(json.dumps({"props": [
        {"asset": "lamp_lungomare_double", "x": 70, "z": -105},
        {"asset": "lamp_lungomare_double", "x": 50, "z": -86}]}))
    assert bl.duplicates(bl.read_lamps(root), [], {}, root / "heroes") == [2]
    assert bl.hero_lamps(root / "heroes") == {"lamp_lungomare_double": [(70.0, -105.0), (50.0, -86.0)]}


def test_main_publishes_heads_hidden_and_stats_idempotently(tmp_path):
    root = world(tmp_path, [(50, -100, 0)])
    bl.main(root, ground=flat, heroes=root / "heroes")
    doc = json.loads((root / "lamp_walls.json").read_text())
    assert doc["heads"] and doc["hidden"] == []
    stats = json.loads((root / "stats.json").read_text())["lamps"]
    assert stats["total"] == 1 and stats["head_yaw_computed"] == 1 and stats["visible"] == 1
    once = (root / "lamp_walls.json").read_bytes(), (root / "stats.json").read_bytes()
    bl.main(root, ground=flat, heroes=root / "heroes")
    assert ((root / "lamp_walls.json").read_bytes(), (root / "stats.json").read_bytes()) == once
