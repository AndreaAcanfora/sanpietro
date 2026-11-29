import sys
from pathlib import Path

import numpy as np
from shapely.geometry import LineString

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from build_details import Chunked, add_wall  # noqa: E402


class FlatGround:
    def ground_at(self, xs, ys):
        return np.full(len(xs), 10.0)


def tris(out: Chunked) -> int:
    return sum(len(i) for c in out.parts.values() for i in c["idx"])


def test_dry_stone_wall_is_a_closed_box():
    out = Chunked()
    add_wall(out, LineString([(436800, 4332600), (436806, 4332600)]), "muro a secco", FlatGround(), 0)
    # 2 segments of 3 m: 3 quads each, plus 2 end caps
    assert tris(out) == 2 * 6 + 2 * 2
    pos = np.concatenate([p for c in out.parts.values() for p in c["pos"]])
    assert pos[:, 1].min() == np.float32(10.0 - 0.3)       # sunk into the ground
    assert 10.8 < pos[:, 1].max() < 11.2                    # about 1 m tall


def test_fence_is_a_single_quad_strip():
    out = Chunked()
    add_wall(out, LineString([(436800, 4332600), (436806, 4332600)]), "rete metallica", FlatGround(), 0)
    assert tris(out) == 2 * 2
    col = np.concatenate([c for p in out.parts.values() for c in p["col"]])
    assert set(col[:, 3]) == {128}
