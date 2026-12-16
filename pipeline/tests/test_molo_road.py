"""Molo Tagliafico two-lane road (issue #357, owner satellite photo 2026-12-16): in the committed
piazza hero JSON the north walk is 2.3 m, the yellow kerbs sit 1 m closer to the water than before
(2.55 m from the north edge), asphalt lanes with white centre dashes run round the island, and eight
perpendicular parking bays line the south edge south of the ticket buildings."""
import json
import math
from pathlib import Path

from shapely.geometry import LineString, Point, Polygon

ROOT = Path(__file__).resolve().parents[2]
HERO = json.loads((ROOT / "pipeline/heroes/piazza_carlo_emanuele.json").read_text())
NORTH = LineString([(3455.2, -635.9), (3536.8, -617.3)])
IA, IB = (3454.0, -621.8), (3503.0, -610.5)
IL = math.hypot(IB[0] - IA[0], IB[1] - IA[1])
IU = ((IB[0] - IA[0]) / IL, (IB[1] - IA[1]) / IL)
IN = (IU[1], -IU[0])


def rd(s, d):
    return Point(IA[0] + IU[0] * s + IN[0] * d, IA[1] + IU[1] * s + IN[1] * d)


def covering(point, material=None, color=None):
    return [s for s in HERO["surfaces"]
            if (material is None or s["material"] == material)
            and (color is None or s.get("color") == color)
            and Polygon(s["polygon"]).contains(point)]


def test_yellow_kerbs_moved_one_metre_towards_the_water():
    kerbs = [p for p in HERO["props"] if p.get("asset") == "kerb_block_yellow"]
    assert len(kerbs) == 71
    for p in kerbs:
        assert abs(NORTH.distance(Point(p["x"], p["z"])) - 2.55) < 0.05


def test_north_lane_is_asphalt_and_the_walk_stays_pedestrian():
    # north lane centre (d 9.65) on asphalt, walk (1.5 m from the edge) not
    assert covering(rd(25, 9.65), "asphalt")
    assert covering(rd(25, -11.5), "asphalt")          # south lanes
    assert covering(rd(62, 0), "asphalt")              # turning area east of the island
    walk = NORTH.interpolate(40)
    assert not covering(Point(walk.x - 1.5 * 0.222, walk.y + 1.5 * 0.975), "asphalt")


def test_centre_dashes_and_parking_bays():
    dashes = [s for s in HERO["surfaces"] if s.get("color") == "#e9e8e2" and s["material"] == "granite_slabs"]
    assert len(dashes) >= 40                            # centre dashes, edge lines, bay lines
    for k in range(8):                                  # eight bays south of the buildings
        assert covering(rd(4.25 + 2.5 * k, -15.2), "asphalt")
    zebras = [s for s in HERO["surfaces"] if s["material"] == "zebra"]
    assert len(zebras) >= 2
