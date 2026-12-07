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
