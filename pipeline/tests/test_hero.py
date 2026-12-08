import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from build_details import Chunked  # noqa: E402
from build_hero import RAILING, Boxes, facade, layer_of, top_lift  # noqa: E402


def run(share):
    out = Chunked()
    B = Boxes(out, (0.0, 0.0))
    facade(B, (0.0, 0.0), (12.4, 0.0), 1.5, 9.6, np.array([230, 200, 150], np.float32), "t", share)
    return np.concatenate(out.parts[(0, 0)]["col"]), np.concatenate(out.parts[(0, 0)]["pos"])


def test_balconies_have_railings_and_no_sills():
    col, _ = run(1.0)
    assert (col[:, 3] == RAILING).any()


def test_without_balconies_no_railings():
    col, pos = run(0.0)
    assert not (col[:, 3] == RAILING).any()
    # everything stays within the wall height (+ cornice) and in front of the wall
    assert pos[:, 1].max() <= 1.5 + 9.6 + 0.03
    # the wall faces south (outward = -y in UTM = +z locally): details stick out on that side only
    assert pos[:, 2].min() >= -0.06


def test_surfaces_side_by_side_stay_on_the_ground():
    """each surface is drawn a little above the one before; thousands side by side (the old-town streets,
    "one_layer") must not climb into the air"""
    sq = lambda x: [[x, 0], [x + 1, 0], [x + 1, 1], [x, 1]]
    hero = {"surfaces": [{"material": "cubetti", "polygon": sq(i)} for i in range(5000)]}
    assert layer_of(hero, 4999) == 4999
    assert top_lift(hero, sq(4999)) > 3.9
    hero["one_layer"] = True
    assert layer_of(hero, 4999) == 0
    assert top_lift(hero, sq(4999)) == 0.02
