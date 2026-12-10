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
