import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import build_roads as br  # noqa: E402
import overrides as ov  # noqa: E402
from common import ORIGIN, tile_bounds  # noqa: E402

SRC = [{"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "crossings"}]


def test_crossing_ring_follows_the_road():
    # road running north: stripes north-south, the band east-west
    r = br.crossing_ring({"x": 10.0, "z": -20.0, "heading": 0.0, "across": 6.0, "depth": 3.0})
    xs, zs = [p[0] for p in r], [p[1] for p in r]
    assert np.allclose([min(xs), max(xs), min(zs), max(zs)], [7.0, 13.0, -21.5, -18.5])
    # skewed: the band's ends move along the road by across/2 * tan(skew)
    r = br.crossing_ring({"x": 0.0, "z": 0.0, "heading": 0.0, "across": 4.0, "depth": 2.0, "skew": 45.0})
    ends = sorted(r, key=lambda p: p[0])
    assert abs((ends[0][1] + ends[1][1]) / 2 - 2.0) < 1e-9 and abs((ends[2][1] + ends[3][1]) / 2 + 2.0) < 1e-9


def test_validate_roads():
    good = {"sources": SRC, "license": "CC BY-SA 4.0", "author": "x",
            "asphalt": [{"street": "Via Roma", "rings": [[[0, 0], [5, 0], [5, 5], [0, 0]]]}],
            "crossings": [{"x": 0, "z": 0, "heading": 90, "across": 6, "depth": 3}]}
    assert ov.validate_roads(good) == []
    bad = dict(good, crossings=[{"x": 0, "z": 0, "heading": 90, "across": 60, "depth": 3}, {"x": 0}], colour=1)
    errs = ov.validate_roads(bad)
    assert len(errs) == 3
    assert ov.validate_roads(dict(good, sources=[{"photo": "seen on google maps"}]))


def test_paint_masks_is_idempotent(tmp_path, monkeypatch):
    monkeypatch.setattr(br, "OUT", tmp_path)
    (tmp_path / "masks").mkdir()
    img = np.zeros((512, 512, 3), np.uint8)
    img[..., 1] = 255                                  # all stone paving
    img[..., 2] = 64
    Image.fromarray(img).save(tmp_path / "masks" / "0_0.png")
    x0, y0, x1, y1 = tile_bounds(0, 0)
    sq = br.Polygon([(x0 + 100, y0 + 100), (x0 + 150, y0 + 100), (x0 + 150, y0 + 150), (x0 + 100, y0 + 150)])
    assert br.paint_masks([sq]) == 1
    out = np.array(Image.open(tmp_path / "masks" / "0_0.png"))
    inside = out[512 - 280, 256]                       # 125 m east, 125 m north of the tile corner
    assert tuple(inside) == (255, 0, 64)
    assert tuple(out[10, 10]) == (0, 255, 64)          # outside: untouched
    assert br.paint_masks([sq]) == 0                   # a second run changes nothing
