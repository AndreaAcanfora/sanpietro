"""The lungomare ramp by the Stella Maris column (owner, 2026-12-18): first
the north/bench edge moved 2 m north and he approved it ("Perfetto questa va
bene"), then the south edge 2 m towards the left too (original width, whole
ramp 2 m north), then the square's south side, the statue and the ferry apron
2 m north, and finally the whole piece another 2 m north, which makes the
ramp 2 m shorter. Prop indexes preserved throughout."""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERO = json.loads((ROOT / "pipeline" / "heroes" / "lungomare.json").read_text())
SRC = (ROOT / "pipeline" / "heroes" / "src" / "lungomare.py").read_text()


def test_ramp_shorter_after_whole_piece_shifted_again():
    assert "RAMP_Z = (-667.83, -659.66)" in SRC
    ring = HERO["planes"][0]["ring"]   # south kerb, south top, north top, north kerb
    # the approved north edge is exactly where it was approved
    assert ring[2] == [3453.55, -668.67] and ring[3] == [3447.52, -671.36]
    # the south edge moved 2 m towards it twice: the ramp is 2 m shorter
    assert ring[0] == [3443.87, -663.19] and ring[1] == [3449.89, -660.5]
    width = math.dist(ring[0], ring[3])
    assert abs(width - 8.96) < 0.05, width   # 10.96 - 2.00, as the owner said
    assert HERO["planes"][0]["ya"] == 0.8 and HERO["planes"][0]["yb"] == 1.33
    # the column square shifted whole another 2 m north, same size
    sq = HERO["planes"][1]["ring"]
    assert sq[0] == ring[0] and sq[2] == [3449.68, -651.95] and sq[3] == [3440.65, -655.99]
    # the whole ferry apron shifted another 2 m north at its original width, its
    # north edge on the square's south side, the strip south of it 2 m wider again
    apron = HERO["planes"][2]["ring"]
    assert apron == [[3440.65, -655.99], [3461.32, -646.74], [3458.06, -639.44], [3437.38, -648.69]]
    assert abs(math.dist(apron[0], apron[3]) - 8.0) < 0.05
    strip = HERO["planes"][3]["ring"]
    assert strip[3] == apron[2] and strip[4] == apron[3] and strip[0] == [3433.24, -638.59]


def test_walls_and_railings_follow_both_edges():
    props = HERO["props"]
    # segments added at the very end (the square kerb run, then the quay face north
    # of the plate), so every existing prop keeps its index: the shared map keys
    # them by index. The three porphyry step faces round the asphalt west of the
    # apron are gone (owner photo 2026-12-18: two little walls and an extra texture
    # in the middle of the road), and that asphalt lies flush on the road gradient;
    # last, a granite kerb face along the apron's west edge, the height of the drop there
    assert len(props) == 167
    assert props[-1]["style"] == "granite"
    assert not any(p.get("kind") == "wall" and p.get("style") == "porphyry"
                   and p["pts"][0][0] < 3440 and -659 < p["pts"][0][1] < -644
                   for p in props)
    patch = HERO["surfaces"][-1]
    assert patch["material"] == "asphalt" and "rise" not in patch
    assert HERO["planes"][-1]["ring"] == patch["polygon"]
    assert HERO["planes"][-1]["ya"] == 0.76 and HERO["planes"][-1]["yb"] == 1.41
    assert sum(p.get("asset") == "railing_segment" for p in props) == 94
    # north side, as approved
    first, last = props[19], props[40]
    assert math.dist((first["x"], first["z"]), (3447.91, -671.49)) < 0.1
    assert math.dist((last["x"], last["z"]), (3467.05, -714.23)) < 1.5
    assert math.dist((props[105]["x"], props[105]["z"]), (3447.91, -671.49)) < 0.1
    assert math.dist(props[147]["pts"][0][:2], (3447.57, -671.34)) < 0.1
    assert math.dist(props[148]["pts"][0][:2], (3447.42, -671.41)) < 0.1
    assert all(pt[3] == 1.38 for pt in props[148]["pts"])
    # south side: square ramp wall and its railing on the twice-shifted edge
    assert math.dist(props[149]["pts"][0][:2], (3443.77, -663.24)) < 0.1
    assert all(pt[3] == 1.38 for pt in props[149]["pts"])
    assert math.dist((props[152]["x"], props[152]["z"]), (3448.50, -660.82)) < 0.1
    assert math.dist((props[153]["x"], props[153]["z"]), (3446.22, -661.84)) < 0.1
    # square kerb wall reaches both corners; kerb railing covers corner to the
    # south side with no gap (154-156 plus the appended segment)
    assert math.dist(props[150]["pts"][0][:2], (3440.69, -655.97)) < 0.1
    assert math.dist(props[150]["pts"][-1][:2], (3443.91, -663.17)) < 0.1
    assert math.dist(props[151]["pts"][0][:2], (3440.55, -656.04)) < 0.1   # south wall shifted too
    starts = [(props[i]["x"], props[i]["z"]) for i in (154, 155, 156, 164)]
    assert math.dist(starts[0], (3444.03, -662.82)) < 0.1
    for a, b in zip(starts, starts[1:]):
        assert math.dist(a, b) < 2.45, (a, b)
    assert math.dist(starts[-1], (3442.07, -658.44)) < 0.1
    # apron furniture follows it north again: barrier, yellow barriers, plate wall
    assert math.dist((props[160]["x"], props[160]["z"]), (3452.72, -650.05)) < 0.1
    assert math.dist((props[161]["x"], props[161]["z"]), (3443.91, -651.89)) < 0.1
    assert math.dist(props[163]["pts"][0][:2], (3459.46, -647.85)) < 0.1
