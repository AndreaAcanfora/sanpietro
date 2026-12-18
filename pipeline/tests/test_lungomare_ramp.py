"""The lungomare ramp by the Stella Maris column, shifted 2 m to the left
(north) at the owner's request (2026-12-18): first the north/bench edge moved
2 m north and he approved it ("Perfetto questa va bene"), then the south edge
moved 2 m towards the left too. Net: original width, whole ramp 2 m north,
the column square 2 m larger on its ramp side, prop indexes preserved."""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERO = json.loads((ROOT / "pipeline" / "heroes" / "lungomare.json").read_text())
SRC = (ROOT / "pipeline" / "heroes" / "src" / "lungomare.py").read_text()


def test_ramp_shifted_two_metres_left_at_original_width():
    assert "RAMP_Z = (-667.83, -657.83)" in SRC
    ring = HERO["planes"][0]["ring"]   # south kerb, south top, north top, north kerb
    # the approved north edge is exactly where it was approved
    assert ring[2] == [3453.55, -668.67] and ring[3] == [3447.52, -671.36]
    # the south edge moved 2 m towards it: back to the original width
    assert ring[0] == [3443.05, -661.36] and ring[1] == [3449.07, -658.67]
    width = math.dist(ring[0], ring[3])
    assert abs(width - 10.96) < 0.05, width   # the original width, shifted
    assert HERO["planes"][0]["ya"] == 0.8 and HERO["planes"][0]["yb"] == 1.33
    # the column square grew by the same strip on its ramp side, south edge fixed
    sq = HERO["planes"][1]["ring"]
    assert sq[0] == ring[0] and sq[2] == [3448.05, -648.29] and sq[3] == [3439.01, -652.33]


def test_walls_and_railings_follow_both_edges():
    props = HERO["props"]
    # one segment added at the very end (the longer square kerb run), so every
    # existing prop keeps its index: the shared map keys them by index
    assert len(props) == 165
    assert sum(p.get("asset") == "railing_segment" for p in props) == 94
    # north side, as approved
    first, last = props[19], props[40]
    assert math.dist((first["x"], first["z"]), (3447.91, -671.49)) < 0.1
    assert math.dist((last["x"], last["z"]), (3467.05, -714.23)) < 1.5
    assert math.dist((props[105]["x"], props[105]["z"]), (3447.91, -671.49)) < 0.1
    assert math.dist(props[147]["pts"][0][:2], (3447.57, -671.34)) < 0.1
    assert math.dist(props[148]["pts"][0][:2], (3447.42, -671.41)) < 0.1
    assert all(pt[3] == 1.38 for pt in props[148]["pts"])
    # south side: square ramp wall and its railing on the shifted edge
    assert math.dist(props[149]["pts"][0][:2], (3442.95, -661.41)) < 0.1
    assert all(pt[3] == 1.38 for pt in props[149]["pts"])
    assert math.dist((props[152]["x"], props[152]["z"]), (3447.68, -658.99)) < 0.1
    assert math.dist((props[153]["x"], props[153]["z"]), (3445.40, -660.01)) < 0.1
    # square kerb wall reaches the new corner; kerb railing covers corner to
    # the old south end with no gap (154-156 plus the appended segment)
    assert math.dist(props[150]["pts"][-1][:2], (3443.09, -661.34)) < 0.1
    starts = [(props[i]["x"], props[i]["z"]) for i in (154, 155, 156, 164)]
    assert math.dist(starts[0], (3443.21, -660.99)) < 0.1
    for a, b in zip(starts, starts[1:]):
        assert math.dist(a, b) < 2.45, (a, b)
    assert math.dist(starts[-1], (3440.43, -654.78)) < 0.1
