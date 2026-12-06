import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from build_models import N, ground_from_tiles  # noqa: E402
from common import ORIGIN, TILE, tile_bounds, tile_key  # noqa: E402


def write_tile(root, ix, iy, fn):
    """a tile whose heights follow fn(easting, northing), as build_terrain.py writes it"""
    x0, y0, x1, y1 = tile_bounds(ix, iy)
    lin = np.linspace(0, TILE, N)
    xs, ys = np.meshgrid(x0 + lin, y1 - lin)
    h = fn(xs, ys)
    (root / "terrain").mkdir(parents=True, exist_ok=True)
    (root / "terrain" / f"{tile_key(ix, iy)}.bin").write_bytes(np.round(h * 100).astype("<i2").tobytes())


def test_ground_from_tiles_follows_a_slope(tmp_path):
    slope = lambda e, n: 5.0 + 0.02 * (e - ORIGIN[0]) - 0.01 * (n - ORIGIN[1])   # noqa: E731
    write_tile(tmp_path, 12, 1, slope)                    # local x 3000..3250, z -500..-250
    for x, z in ((3241.5, -342.5), (3000.0, -250.1), (3249.9, -499.9), (3123.4, -400.0)):
        expect = slope(ORIGIN[0] + x, ORIGIN[1] - z)
        assert abs(ground_from_tiles(x, z, tmp_path) - expect) < 0.01


def test_ground_from_tiles_missing_tile(tmp_path):
    assert ground_from_tiles(0.0, 0.0, tmp_path) is None
