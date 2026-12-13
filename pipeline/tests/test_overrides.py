import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent / "contrib"))

import overrides as ov  # noqa: E402

GOOD = [{"photo": "commons:File:Carloforte.jpg", "note": "facade"}]


def test_valid_building_override():
    assert ov.validate_building({"id": "osmw1", "wall_color": "#e3b96f", "eave": 9.5, "roof": "flat", "sources": GOOD}) == []


def test_sources_are_required_and_open():
    assert ov.validate_building({"wall_color": "#e3b96f"})
    errs = ov.validate_building({"wall_color": "#e3b96f", "sources": [{"photo": "commons:x", "note": "seen on Google Street View"}]})
    assert any("proprietary" in e for e in errs)
    errs = ov.validate_building({"wall_color": "#e3b96f", "sources": [{"photo": "https://maps.google.com/abc"}]})
    assert errs


def test_bad_values():
    errs = ov.validate_building({"wall_color": "red", "eave": 500, "roof": "dome", "colour": 1, "sources": GOOD})
    assert len(errs) == 4


def test_ridge_above_eave():
    assert ov.validate_building({"roof": "pitched", "eave": 9, "ridge": 8, "sources": GOOD})


def test_facades_point_outwards():
    import server
    # a 10 x 6 m block with its north side at z = -3 (north is -z)
    b = {"footprint": [[0, -3], [10, -3], [10, 3], [0, 3], [0, -3]]}
    faces = {f["faces"] for f in server.facades(b)}
    assert faces == {"N", "E", "S", "W"}
    first = server.facades(b)[0]  # edge along z = -3 is the north facade
    assert first["faces"] == "N"
    # same block, opposite winding
    b2 = {"footprint": list(reversed(b["footprint"]))}
    assert {f["faces"] for f in server.facades(b2)} == {"N", "E", "S", "W"}
    assert [f for f in server.facades(b2) if f["from"][1] == -3 and f["to"][1] == -3][0]["faces"] == "N"


def test_bearing():
    import server
    assert round(server.bearing(0, -1)) == 0     # north
    assert round(server.bearing(1, 0)) == 90     # east
    assert round(server.bearing(0, 1)) == 180    # south


def test_facade_style_fields():
    ok = {"wall_finish": "ashlar", "ground_color": "#ecd394", "ground_height": 3.8, "rustication": True,
          "trim_color": "#f0dfab", "balcony": "balustrade", "sources": GOOD}
    assert ov.validate_building(ok) == []
    bad = {"wall_finish": "marble", "balcony": "glass", "ground_height": 12, "rustication": "yes", "sources": GOOD}
    assert len(ov.validate_building(bad)) == 4


def test_committed_overrides_are_valid():
    report = ov.validate_all()
    assert all(not errs for errs in report.values()), report


def test_split_parts_get_their_own_overrides():
    from shapely.geometry import box
    from build_buildings import apply_splits
    from common import ORIGIN
    from overrides import override_for
    ov = {"b": {"wall_color": "#ffffff", "split_x": [10], "parts": [{"wall_color": "#ff0000"}, {}]}}
    fps = [("b", box(ORIGIN[0], 0, ORIGIN[0] + 20, 8), {}), ("c", box(0, 0, 5, 5), {})]
    out = apply_splits(fps, ov)
    assert [o[0] for o in out] == ["b#1", "b#2", "c"]
    assert abs(out[0][1].area - 80) < 1e-6
    assert override_for("b#1", ov)["wall_color"] == "#ff0000"
    assert override_for("b#2", ov)["wall_color"] == "#ffffff"
    assert override_for("b#2~2", ov)["wall_color"] == "#ffffff"   # a piece left over by a carve
    assert "split_x" not in override_for("b#2", ov) and "parts" not in override_for("b#1", ov)
    assert override_for("c", ov) is None


def test_added_buildings():
    from build_buildings import added_footprints
    from common import ORIGIN
    src = [{"photo": "survey:test", "note": "x"}]
    good = {"id": "add_test", "footprint": [[0, 0], [10, 0], [10, -8], [0, -8]], "sources": src}
    assert ov.validate_building(good) == []
    assert any("footprint" in e for e in ov.validate_building({"id": "osmw1", "footprint": good["footprint"], "sources": src}))
    assert any("footprint" in e for e in ov.validate_building({"id": "add_x", "sources": src}))
    (oid, poly, attrs), = added_footprints({"add_test": good, "osmw1": {"wall_color": "#ffffff"}})
    assert oid == "add_test" and abs(poly.area - 80) < 1e-6
    assert abs(poly.bounds[0] - ORIGIN[0]) < 1e-6 and abs(poly.bounds[3] - (ORIGIN[1] + 8)) < 1e-6


def test_model_clear_trees(tmp_path):
    glb = tmp_path / "model.glb"
    meta = {"name": "m", "x": 0, "z": 0, "license": "CC0", "author": "a", "sources": GOOD}
    assert not [e for e in ov.validate_model({**meta, "clear_trees": 4.0}, glb) if "clear_trees" in e]
    assert any("clear_trees" in e for e in ov.validate_model({**meta, "clear_trees": 0}, glb))
    assert any("clear_trees" in e for e in ov.validate_model({**meta, "clear_trees": "big"}, glb))
    # one circle per rebuilt tree, in the model's frame
    assert not [e for e in ov.validate_model({**meta, "clear_trees": [[1.0, 2.0, 3.5], [10, -4, 2]]}, glb) if "clear_trees" in e]
    assert any("clear_trees" in e for e in ov.validate_model({**meta, "clear_trees": [[1.0, 2.0]]}, glb))
    assert any("clear_trees" in e for e in ov.validate_model({**meta, "clear_trees": [[1.0, 2.0, 40]]}, glb))
    assert any("clear_trees" in e for e in ov.validate_model({**meta, "clear_trees": []}, glb))


def test_model_hide(tmp_path):
    glb = tmp_path / "model.glb"
    meta = {"name": "m", "x": 0, "z": 0, "license": "CC0", "author": "a", "sources": GOOD}
    bad = lambda m: [e for e in ov.validate_model(m, glb) if "hide" in e]  # noqa: E731
    assert not bad({**meta, "hide": [[-20.8, -10.35, 20.8, 10.35]]})
    assert bad({**meta, "hide": [[20.8, -10.35, -20.8, 10.35]]})       # x0 > x1
    assert bad({**meta, "hide": [[0, 0, 1]]})
    assert bad({**meta, "hide": "everywhere"})


def test_model_collide():
    assert ov.check_collide(None) == []
    good = [{"box": [-1, -1, 1, 1], "top": 3}, {"poly": [[0, 0], [2, 0], [1, 2]], "top": 2.5}, {"floor": [-2, -2, 2, 2], "h": 0.2}]
    assert ov.check_collide(good) == []
    assert ov.check_collide({"box": [0, 0, 1, 1]})
    assert ov.check_collide([{"box": [1, 0, 0, 1], "top": 3}])          # x0 > x1
    assert ov.check_collide([{"box": [0, 0, 1, 1]}])                     # no top
    assert ov.check_collide([{"poly": [[0, 0], [1, 1]], "top": 1}])      # two points
    assert ov.check_collide([{"floor": [0, 0, 1, 1], "h": 50}])          # not a step
    assert ov.check_collide([{"box": [0, 0, 1, 1], "floor": [0, 0, 1, 1], "top": 1, "h": 1}])
    # floors above each other, stair flights and walls that start above the ground
    assert ov.check_collide([{"deck": [0, 0, 2, 10], "y": 4}, {"deck": [2, 6, 3, 10], "y": [0, 4], "along": "z"},
                             {"box": [2, 0, 2.1, 6], "top": 5, "bottom": 4}]) == []
    assert ov.check_collide([{"deck": [0, 0, 1, 1]}])                        # no height
    assert ov.check_collide([{"deck": [0, 0, 1, 1], "y": [0, 4], "along": "y"}])
    assert ov.check_collide([{"box": [0, 0, 1, 1], "top": 3, "bottom": 3}])  # starts at its top


def test_model_outlines_follow_the_client_transform():
    import math
    m = {"x": 100, "z": -50, "yaw": math.pi / 2, "collide": [{"box": [0, 0, 2, 1], "top": 3}, {"floor": [0, 0, 1, 1], "h": 0.2}]}
    (ring,) = ov.model_outlines(m)                      # floors are not walls: not an outline
    # three.js rotation.y = +90 degrees turns +x to -z: the box corner (2, 0) lands 2 m north of the origin
    assert [round(v, 6) for v in ring[1]] == [100, -52]
    assert ov.carved_area([m]) is None                  # carve not asked
    assert abs(ov.carved_area([{**m, "carve": True}]).area - 2) < 1e-9


def test_carve_needs_an_outline(tmp_path):
    meta = {"name": "m", "x": 0, "z": 0, "license": "CC0", "author": "a", "sources": GOOD, "carve": True}
    assert any("carve" in e for e in ov.validate_model(meta, tmp_path / "model.glb"))
    ok = {**meta, "collide": [{"box": [0, 0, 1, 1], "top": 3}]}
    assert not [e for e in ov.validate_model(ok, tmp_path / "model.glb") if "carve" in e]


def test_carving_a_house_out_of_a_block():
    from shapely.geometry import Polygon, box
    from build_buildings import apply_carves
    from common import ORIGIN
    utm = lambda x0, z0, x1, z1: box(ORIGIN[0] + x0, ORIGIN[1] - z1, ORIGIN[0] + x1, ORIGIN[1] - z0)  # noqa: E731
    block = ("osmw7", utm(0, 0, 30, 10), {})                      # a row of three houses mapped as one building
    other = ("osmw8", utm(100, 0, 110, 10), {})
    # the middle house modelled by hand: the block splits in two, the far building is untouched
    out = apply_carves([block, other], Polygon([(10, 0), (20, 0), (20, 10), (10, 10)]))
    assert [o[0] for o in out] == ["osmw7", "osmw7~2", "osmw8"]
    assert all(abs(o[1].area - 99.5) < 0.01 for o in out[:2])     # 10 x 10 each, less the 5 cm margin
    # a model covering the whole block hides it; slivers along its edge are dropped
    out = apply_carves([block], Polygon([(-0.3, -0.3), (30.2, -0.3), (30.2, 10.3), (-0.3, 10.3)]))
    assert out == []
    assert apply_carves([block], None) == [block]
    # a house whose front stands 1.2 m behind the block's outline cuts a strip in front of it too
    from overrides import carved_area
    house = {"x": 15, "z": 5.6, "yaw": 0.0, "collide": [{"box": [-5, -4.4, 5, 4.4], "top": 8}],
             "carve": [[[-5, -4.4], [5, -4.4], [5, -6.2], [-5, -6.2]]]}
    out = apply_carves([block], carved_area([house]))
    assert [o[0] for o in out] == ["osmw7", "osmw7~2"]
    assert all(abs(o[1].area - 99.5) < 0.01 for o in out)


def test_model_lights(tmp_path):
    glb = tmp_path / "model.glb"
    meta = {"name": "m", "x": 0, "z": 0, "license": "CC0", "author": "a", "sources": GOOD}
    bad = lambda m: [e for e in ov.validate_model(m, glb) if "lights" in e or "lamps" in e]  # noqa: E731
    assert not bad({**meta, "lights": [[0, 3.4, 0.5], [12, 3.6, 0.5]], "clear_lamps": 40})
    assert bad({**meta, "lights": [[0, 3.4]]})
    assert bad({**meta, "lights": "on"})
    assert bad({**meta, "clear_lamps": 0})
