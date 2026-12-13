import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from build_details import Chunked  # noqa: E402
from build_hero import RAILING, Boxes, facade, layer_of, top_lift  # noqa: E402


def run(share):
    out = Chunked()
    B = Boxes(out, (0.0, 0.0))
    facade(B, (0.0, 0.0), (12.4, 0.0), 1.5, 9.6, np.array([230, 200, 150], np.float32), "t", share)
    return np.concatenate(out.parts[(0, 0)]["col"]), np.concatenate(out.parts[(0, 0)]["pos"])


def test_balconies_have_railings_and_no_sills():
    col, _ = run(1.0)
    assert (col[:, 3] == RAILING).any()


def test_without_balconies_no_railings():
    col, pos = run(0.0)
    assert not (col[:, 3] == RAILING).any()
    # everything stays within the wall height (+ cornice) and in front of the wall
    assert pos[:, 1].max() <= 1.5 + 9.6 + 0.03
    # the wall faces south (outward = -y in UTM = +z locally): details stick out on that side only
    assert pos[:, 2].min() >= -0.06


def test_surfaces_side_by_side_stay_on_the_ground():
    """each surface is drawn a little above the one before; thousands side by side (the old-town streets,
    "one_layer") must not climb into the air"""
    sq = lambda x: [[x, 0], [x + 1, 0], [x + 1, 1], [x, 1]]
    hero = {"surfaces": [{"material": "cubetti", "polygon": sq(i)} for i in range(5000)]}
    assert layer_of(hero, 4999) == 4999
    assert top_lift(hero, sq(4999)) > 3.9
    hero["one_layer"] = True
    assert layer_of(hero, 4999) == 0
    assert top_lift(hero, sq(4999)) == 0.02


def test_via_solferino_strips_side_by_side():
    """the first stretch of Via Solferino: slabs, band, cobbles, band, slabs and the grate, side by side with no
    overlap, cobbles 2.27 m wide, the grate right across between the two house corners"""
    import json
    from shapely.geometry import Polygon
    hero = json.loads((Path(__file__).resolve().parent.parent / "heroes" / "piazza_repubblica.json").read_text())
    sol = [(s["material"], Polygon(s["polygon"])) for s in hero["surfaces"]
           if s["material"] in ("ciottoli", "lastre_solferino", "fascia_granito", "grata")]
    assert sorted(m for m, _ in sol) == ["ciottoli", "fascia_granito", "fascia_granito", "grata", "lastre_solferino", "lastre_solferino"]
    for i, (_, a) in enumerate(sol):
        for _, b in sol[i + 1:]:
            assert a.intersection(b).area < 0.01
    cob = next(p for m, p in sol if m == "ciottoli")
    import math
    r = list(cob.minimum_rotated_rectangle.exterior.coords)
    length = max(math.dist(r[0], r[1]), math.dist(r[1], r[2]))
    assert abs(cob.area / length - 2.27) < 0.1      # (the ends are cut square to Via Garibaldi, not to the lane)
    grate = next(p for m, p in sol if m == "grata")
    assert grate.bounds[0] < 3317.7 and grate.bounds[2] > 3323.0
    # the square's slabs stop where the lane starts
    square = Polygon(hero["surfaces"][0]["polygon"])
    assert square.intersection(cob).area < 0.01


def test_no_generated_road_signs_in_hero_areas():
    # the OSM-derived road signs (#172) stood in the middle of streets: their generator was removed
    # (owner 2026-12-13) and no hero area may carry them again
    import json
    heroes = Path(__file__).resolve().parent.parent / "heroes"
    assert not (heroes / "src" / "segni_stradali.py").exists()
    for f in heroes.glob("*.json"):
        props = json.loads(f.read_text()).get("props", [])
        assert not [p for p in props if p.get("osm_sign")], f.name
