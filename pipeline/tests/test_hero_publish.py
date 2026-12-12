"""Hero areas publish over a downloaded world release (build_hero_publish.py):
ground heights come from the terrain tiles, paving is clipped to the land."""
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))

from build_hero_publish import TileGround  # noqa: E402
from common import ORIGIN, TILE, tile_key  # noqa: E402


def fake_world(tmp_path):
    (tmp_path / "terrain").mkdir()
    h = np.full((129, 129), -300, dtype="<i2")   # sea at -3 m
    h[:, :65] = 200                              # land at 2 m on the west half
    (tmp_path / "terrain" / f"{tile_key(0, 0)}.bin").write_bytes(h.tobytes())
    return TileGround(tmp_path)


def test_tile_ground_height(tmp_path):
    g = fake_world(tmp_path)
    assert abs(g.height(TILE / 4, -TILE / 2) - 2.0) < 0.01
    assert abs(g.height(3 * TILE / 4, -TILE / 2) + 3.0) < 0.01
    e = ORIGIN[0] + np.array([TILE / 4, 3 * TILE / 4])
    n = ORIGIN[1] + TILE / 2
    assert np.allclose(g.ground_at(e, n), [2.0, -3.0], atol=0.01)


def test_land_is_the_terrain_above_water(tmp_path):
    g = fake_world(tmp_path)
    land = g.land((0, -TILE, TILE, 0))
    assert land.contains(land.representative_point())
    from shapely.geometry import Point
    assert land.contains(Point(TILE / 4, -TILE / 2))
    assert not land.contains(Point(3 * TILE / 4, -TILE / 2))
