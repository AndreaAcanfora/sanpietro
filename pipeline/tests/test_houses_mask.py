"""houses.py: mask plain-colour boxes, and hide boxes covering a footprint (Via Caprera 51a)."""
import importlib.util
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
spec = importlib.util.spec_from_file_location("houses", ROOT / "assets" / "src" / "houses.py")
houses = importlib.util.module_from_spec(spec)
spec.loader.exec_module(houses)


def test_mask_plain_colour():
    img = Image.new("RGB", (100, 100), (10, 20, 30))
    out = houses.mask(img, [[0, 5, 5, 10, "#eab9a6"]], 0, 10, 0, 10)
    px = out.getpixel((10, 10))                      # inside the box: the colour, with stucco grain
    assert all(abs(a - b) <= 20 for a, b in zip(px, (234, 185, 166)))
    assert out.getpixel((90, 90)) == (10, 20, 30)      # outside it


def test_hide_boxes_cover_footprint():
    # Via Caprera 51a's footprint in the model frame: a long diagonal house, salmon neighbour to the east
    ring = [(-5.19, -0.38), (-8.13, -6.67), (-6.25, -8.33), (-4.9, -7.2), (1.38, -1.98), (9.34, 4.71), (5.07, 7.35)]
    boxes = houses.hide_boxes(ring)
    assert 1 <= len(boxes) <= 16
    assert all(x0 < x1 and z0 < z1 for x0, z0, x1, z1 in boxes)
    covered = lambda x, z: any(x0 <= x <= x1 and z0 <= z <= z1 for x0, z0, x1, z1 in boxes)  # noqa: E731
    assert covered(-1.77, 2.2) and covered(1.65, 4.77)   # centres of the generated front-wall triangles
    assert covered(0, 0)                                  # inside the footprint
    assert not covered(12, 0) and not covered(0, 12)      # neighbour / street well outside it


def test_front_frame_s_runs_left_to_right():
    from shapely.geometry import Polygon
    # Via Caprera 51a: south-west front, edge [6, 0] of the spec; balcony at s 2.4 (left in the photos),
    # wooden door at s 10.5 (right), salmon neighbour beyond the door
    ring = [(5.07, 7.35), (9.34, 4.71), (1.38, -1.98), (-4.9, -7.2), (-6.25, -8.33), (-8.13, -6.67), (-5.19, -0.38)]
    a, b, u, n = houses.front_frame(Polygon(ring), ring[6], ring[0])
    assert a == ring[6] and b == ring[0]
    at = lambda s: (a[0] + u[0] * s, a[1] + u[1] * s)  # noqa: E731
    assert at(2.4)[0] < at(10.5)[0]                   # balcony west of the door
    right = (n[1], -n[0])                             # screen-right for a viewer in the street
    assert u[0] * right[0] + u[1] * right[1] > 0.99   # s increases to the viewer's right
    # a north front specified west-to-east is swapped: s runs east-to-west, the viewer's left to right
    square = Polygon([(-5, -5), (5, -5), (5, 5), (-5, 5)])
    a, b, u, n = houses.front_frame(square, (-5, -5), (5, -5))
    assert a == (5, -5) and u[0] < 0 and n[1] < 0


def test_caprera_house_wraps_the_corner():
    # Danilo's on-site corrections: the two doors are on the right (south-west) facade, edge [6, 0],
    # by the corner at vertex 6 (his annotated screenshot arrow), not at the far end; balcony and
    # windows are on the left (west) facade, edge [5, 6], around the same corner
    import json
    spec = json.loads((ROOT / "assets" / "src" / "houses" / "caprera.json").read_text())
    house = spec["houses"][0]
    fronts = {tuple(f["edge"]): f for f in house["fronts"]}
    assert set(fronts) == {(5, 6), (6, 0)}
    left, right = fronts[(5, 6)], fronts[(6, 0)]
    assert [o["kind"] for o in right["openings"]] == ["door", "door"]
    # s runs from the corner (vertex 6) to vertex 0: both doors sit in the first third, wide then narrow
    assert [o["s"] for o in right["openings"]] == [1.55, 2.86]
    assert right["openings"][0]["w"] > right["openings"][1]["w"]
    assert not right.get("balconies")
    assert [o["kind"] for o in left["openings"]] == ["window", "window", "window"]
    assert len(left["balconies"]) == 1
    for front in (left, right):
        for o in front["openings"]:
            assert front["s0"] <= o["s"] - o["w"] / 2 and o["s"] + o["w"] / 2 <= front["s1"]
        img = houses.front_texture(front, house["walls"])
        assert img.width > 0 and img.height > 0
