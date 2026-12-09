"""houses.py mask: a plain-colour box covers sky/street caught in a front rectangle (Via Solferino palazzo)."""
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
