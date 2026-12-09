"""Bushes and trees off the road (build_road_trees.py), on a small made-up world."""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import build_road_trees as rt  # noqa: E402
from test_lamps import world  # noqa: E402


def trees(root, rows):
    """one chunk (0, 0) of trees: (x, z, height, class)"""
    (root / "trees").mkdir()
    i16 = np.array([[round(x * 10), round(z * 10), 20, round(h * 10), 30] for x, z, h, _ in rows], "<i2")
    u8 = np.array([[60, 90, 40, c] for *_, c in rows], np.uint8)
    rt.write_chunk(root / "trees" / "0_0.bin", i16, u8)
    (root / "details.json").write_text(json.dumps({"chunk": 1000, "walls": [], "trees": [{"x": 0, "y": 0, "n": len(rows)}]}))


def read(root):
    i16, u8 = rt.read_chunk(root / "trees" / "0_0.bin")
    return i16[:, 0] / 10, i16[:, 1] / 10, i16, u8


def test_bushes_on_the_road_go_trees_move_off_it(tmp_path):
    root = world(tmp_path, [])
    # a bush in the middle of the road (a car), a tree leaning over it from the south side, one in a field
    trees(root, [(50, -100, 1.6, 0), (80, -96.8, 9.0, 1), (120, -80, 6.0, 1)])
    stats = rt.clear(root, lambda x, z: 3.0, root / "heroes")
    assert stats == {"trees": 3, "dropped": 1, "moved": 1, "kept": 0, "dropped_pedestrian": 0}
    x, z, i16, u8 = read(root)
    assert len(x) == 2 and json.loads((root / "details.json").read_text())["trees"][0]["n"] == 2
    assert abs(x[0] - 80) < 1 and -96 < z[0] < -94.5       # just past the road's south edge (z -96)
    assert i16[0, 2] == 30 and i16[0, 3] == 90             # on the ground there, as tall as it was
    assert (x[1], z[1]) == (120, -80) and u8[1, 3] == 1


def test_clearing_again_changes_nothing(tmp_path):
    root = world(tmp_path, [])
    trees(root, [(50, -100, 1.6, 0), (80, -96.8, 9.0, 1), (60, -103.5, 7.0, 2), (120, -80, 6.0, 1)])
    rt.clear(root, lambda x, z: 3.0, root / "heroes")
    once = (root / "trees" / "0_0.bin").read_bytes()
    assert rt.clear(root, lambda x, z: 3.0, root / "heroes") == {"trees": 3, "dropped": 0, "moved": 0, "kept": 0, "dropped_pedestrian": 0}
    assert (root / "trees" / "0_0.bin").read_bytes() == once


def test_nothing_to_clear(tmp_path):
    assert rt.clear(tmp_path) == {}


def test_shrubs_off_hero_pavements_but_trees_and_grass_stay(tmp_path):
    root = world(tmp_path, [])
    (root / "heroes" / "piazza.json").write_text(json.dumps({"surfaces": [
        {"material": "granite_slabs", "polygon": [[40, -90], [70, -90], [70, -70], [40, -70]]},
        {"material": "grass", "polygon": [[80, -90], [110, -90], [110, -70], [80, -70]]}]}))
    # shrub on slabs (a cafe table), tall ficus on slabs, shrub on grass, small tree on slabs
    trees(root, [(50, -80, 1.2, 0), (55, -80, 8.0, 1), (90, -80, 1.2, 0), (60, -80, 2.0, 1)])
    stats = rt.clear(root, lambda x, z: 3.0, root / "heroes")
    assert stats["dropped_pedestrian"] == 2 and stats["dropped"] == 2
    x, z, i16, u8 = read(root)
    assert sorted(x.tolist()) == [55.0, 90.0]
    # again: nothing more goes
    assert rt.clear(root, lambda x, z: 3.0, root / "heroes")["dropped"] == 0
