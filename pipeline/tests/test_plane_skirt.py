"""A plane's skirt (build_hero.skirt_heights): the paving round it meets its edge, no step."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build_hero import skirt_heights  # noqa: E402

PLANE = {"ring": [[0, 0], [10, 0], [10, 10], [0, 10]], "a": [0, 5], "b": [10, 5], "ya": 1.0, "yb": 1.0, "skirt": 4.0}


def test_paving_meets_the_edge_and_fades_out():
    ring = np.array([[10.0, 5.0], [12.0, 5.0], [14.0, 5.0], [20.0, 5.0]])
    y = skirt_heights(ring, np.full(4, 0.5), np.zeros(4, bool), [(PLANE, None)], 0.02)
    assert abs(y[0] - 1.02) < 1e-9          # on the edge: the plane's paving height
    assert abs(y[1] - (0.5 + 0.5 * 0.52)) < 1e-9   # half way: half the difference
    assert y[2] == 0.5 and y[3] == 0.5      # past the skirt: its own height


def test_points_on_another_plane_and_planes_without_skirt_are_left_alone():
    ring = np.array([[11.0, 5.0], [11.0, 6.0]])
    y = skirt_heights(ring, np.full(2, 0.5), np.array([True, False]), [(PLANE, None)], 0.0)
    assert y[0] == 0.5 and y[1] > 0.5
    plain = {**PLANE, "skirt": None}
    assert (skirt_heights(ring, np.full(2, 0.5), np.zeros(2, bool), [(plain, None)], 0.0) == 0.5).all()
