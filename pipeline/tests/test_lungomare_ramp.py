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
    # the ferry apron rotated in line with the ferry (owner 2026-12-18, top-down
    # photo): axis along the pier face (55, 12.2), centreline on the ship's own,
    # same length and width, then ship and apron 3.5 m closer to the lateral pier
    # (hull ~0.5 m off its north face, owner 2026-12-18)
    apron = HERO["planes"][2]["ring"]
    assert apron == [[3439.09, -652.71], [3461.2, -647.8], [3459.47, -639.99], [3437.35, -644.89]]
    assert abs(math.dist(apron[0], apron[3]) - 8.0) < 0.05
    axis = (apron[1][0] - apron[0][0], apron[1][1] - apron[0][1])
    assert abs(math.degrees(math.atan2(axis[1], axis[0])) - math.degrees(math.atan2(12.2, 55))) < 0.1
    # the bow ramp tip lands on the plate, its north edge in line with the
    # platform's north edge after the owner's 0.12 m south shift (2026-12-18):
    # tip 0.20 m north of the apron centreline, ramp half width 3.8, apron 4.0
    a, b = HERO["planes"][2]["a"], HERO["planes"][2]["b"]
    ux, uz = (b[0] - a[0]), (b[1] - a[1])
    ln = math.hypot(ux, uz); ux, uz = ux / ln, uz / ln
    tip = (3458.38, -644.54)
    assert abs(abs((tip[0] - a[0]) * -uz + (tip[1] - a[1]) * ux) - 0.2) < 0.05
    # the iron plate itself (owner 2026-12-18: "Non si vede la pedana di
    # ferro"): steel_plate surfaces covering the apron's last 8.5 m, flat at
    # the plate height, so the bow ramp rests on visible iron, not on asphalt
    steel = [s for s in HERO["surfaces"] if s["material"] == "steel_plate"]
    assert len(steel) == 3
    assert all(s["color"] == "#7a4a30" and s["layer"] == 63 for s in steel)
    deck = [s for s in steel if s.get("deck")]
    assert len(deck) == 2 and all(s["deck_y"] == 1.59 for s in deck)
    plate = max(deck, key=lambda s: abs(
        (s["polygon"][1][0] - s["polygon"][0][0]) * (s["polygon"][3][1] - s["polygon"][0][1])
        - (s["polygon"][3][0] - s["polygon"][0][0]) * (s["polygon"][1][1] - s["polygon"][0][1])))
    assert plate["polygon"] == [[3451.17, -641.83], [3459.47, -639.99],
                                 [3461.2, -647.8], [3452.9, -649.64]]
    strip = HERO["planes"][3]["ring"]
    assert strip[3] == apron[2] and strip[4] == apron[3] and strip[0] == [3433.24, -638.59]
    assert "apron_point" in (ROOT / "pipeline" / "heroes" / "src" / "streets.py").read_text()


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
    patch = HERO["surfaces"][-2]
    assert patch["material"] == "asphalt" and "rise" not in patch
    assert HERO["planes"][-3]["ring"] == patch["polygon"]
    assert HERO["planes"][-3]["ya"] == 0.76 and HERO["planes"][-3]["yb"] == 1.41
    # the wedge between the square's south side and the rotated apron's north
    # edge (owner photo 2026-12-19, red outline): sloping asphalt, the
    # continuation of the apron on its right, on the apron's own plane, then
    # prolonged east over the porphyry triangle by the quay (owner photo
    # 2026-12-19, red triangle): same asphalt surface, no new texture, the
    # porphyry cut out of the triangle and the white granite border kept
    # drawn over it, flat at the quay floor the porphyry lay at
    wedge = HERO["surfaces"][-1]
    assert wedge["material"] == "asphalt" and wedge["layer"] == 62
    triangle = [[3449.68, -653.05], [3455.0, -650.53], [3459.37, -648.33],
                [3452.9, -649.64], [3449.34, -650.43]]
    assert wedge["polygon"] == [[3440.65, -655.99], [3449.68, -651.95]] + triangle + \
        [[3439.09, -652.71]]
    wplane = HERO["planes"][-2]
    assert wplane["ring"] == [[3440.65, -655.99], [3449.68, -651.95],
                              [3449.34, -650.43], [3439.09, -652.71]]
    apron_plane = HERO["planes"][2]
    assert (wplane["a"], wplane["b"], wplane["ya"], wplane["yb"]) == \
        (apron_plane["a"], apron_plane["b"], apron_plane["ya"], apron_plane["yb"])
    tplane = HERO["planes"][-1]
    assert tplane["ring"] == triangle and tplane["ya"] == tplane["yb"] == 1.33
    from shapely.geometry import Polygon
    centre = Polygon(triangle).centroid
    assert not any(s["material"] == "porphyry_setts"
                   and Polygon(s["polygon"]).contains(centre)
                   for s in HERO["surfaces"]), "porphyry still in the triangle"
    border = [s for s in HERO["surfaces"] if s["material"] == "granite_slabs"
              and Polygon(s["polygon"]).intersects(Polygon(triangle))]
    assert len(border) == 4 and all(s.get("layer") == 64 for s in border)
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
    # apron furniture rotated with the apron: barrier, yellow barriers, plate wall
    assert math.dist((props[160]["x"], props[160]["z"]), (3452.12, -649.35)) < 0.1
    assert math.dist((props[161]["x"], props[161]["z"]), (3443.10, -649.35)) < 0.1
    assert math.dist(props[163]["pts"][0][:2], (3458.76, -648.33)) < 0.1
    assert math.dist(props[163]["pts"][-1][:2], (3457.03, -640.52)) < 0.1
