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
