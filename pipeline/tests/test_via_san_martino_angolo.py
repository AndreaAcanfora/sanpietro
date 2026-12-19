"""The yellow corner house of Via San Martino and Via Garibaldi (generated model, assets/src/via_san_martino_angolo.py):
it builds within its budget, validates and matches the committed model.json; its plan follows the LiDAR roof edges
(a 11 m block and an 8 m wing, the diagonal wall of Via San Martino), the carve takes the house out and not the
neighbours or the streets, the hide boxes stay inside it; its openings fit their faces and stand under the cornice;
the sources are cited."""
import importlib.util
import json
import math
import sys
from pathlib import Path

from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))

from overrides import GENERATED_MODELS, carved_area, validate_model  # noqa: E402

spec = importlib.util.spec_from_file_location("via_san_martino_angolo", ROOT / "assets" / "src" / "via_san_martino_angolo.py")
sm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sm)

COMMITTED = json.loads((ROOT / "assets" / "models" / "via_san_martino_angolo" / "model.json").read_text())
# inside the house (LiDAR: roof at 8 or 11 m there) and outside it (the streets, the lower or other houses)
INSIDE = [(3310.0, -690.0), (3315.5, -689.5), (3310.8, -697.0), (3307.0, -698.0), (3304.0, -690.0), (3314.0, -692.5),
          (3305.5, -702.0), (3304.0, -696.0), (3304.5, -704.0),         # the prolongation: the old residual triangle
          (3299.0, -700.0), (3299.0, -690.0), (3301.5, -690.5), (3288.0, -692.0)]   # the block west (its outlines carve)
# the streets, the houses beyond the block (west, north), Via Garibaldi
OUTSIDE = [(3318.0, -692.0), (3309.0, -702.0), (3310.0, -685.0), (3318.0, -687.0), (3311.0, -700.5),
           (3283.0, -692.0), (3302.0, -711.0), (3299.0, -686.0)]


def test_builds_validates_and_matches_the_committed_json(tmp_path):
    tris = sm.build(tmp_path)
    meta = json.loads((tmp_path / "model.json").read_text())
    assert validate_model(meta, tmp_path / "model.glb") == []
    assert 3_000 < tris < 150_000
    assert meta == COMMITTED
    # rebuilt at publish time (build_generated_models), the GLB not committed
    assert "via_san_martino_angolo" in GENERATED_MODELS
    assert "assets/models/via_san_martino_angolo/model.glb" in (ROOT / ".gitignore").read_text()
    assert len(meta["hide"]) <= 16


def test_the_plan_follows_the_lidar_roofs():
    tall = Polygon(sm.TALL).buffer(0)
    wing = Polygon(sm.WING).buffer(0)
    assert tall.is_valid and wing.is_valid
    assert 90 < tall.area < 130 and 4 < wing.area < 7
    # the south wall 12.8 m with the wing, the diagonal wall 10.8 m running north-west
    assert 12.3 < math.hypot(sm.A[0] - sm.SW0[0], sm.A[1] - sm.SW0[1]) < 13.3
    assert abs(sm._L - 10.8) < 0.3 and sm.U[0] < 0 and sm.U[1] < 0
    # heights over the lowest street: the block 11.0-11.4 (LiDAR) to its parapet, the wing 8.0
    assert 10.8 <= sm.TOP <= 11.6 and 7.8 <= sm.WING_TOP <= 8.2
    assert sm.EAVE + sm.PARAPET == sm.TOP


def test_the_diagonal_wall_and_the_west_wall_meet_at_the_tip():
    # owner, 2026-12-19 (a red outline): the street wall runs straight from the corner to the tip, the west wall
    # straight from Via Garibaldi to the tip; the prolongation fills the triangle between the old block and them
    def cross(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    L = math.hypot(sm.TIP[0] - sm.B[0], sm.TIP[1] - sm.B[1])
    assert abs(cross(sm.B, sm.F, sm.TIP)) / L < 0.1                  # B, F and the tip on one line
    assert sm.SW0[0] == sm.N3[0] == sm.TIP[0]                        # the west wall without the old notch
    ext = Polygon(sm.EXT).buffer(0)
    assert ext.is_valid and 20 < ext.area < 40
    assert not ext.intersects(Polygon(sm.TALL).buffer(0).buffer(-0.01))
    assert sm.EXT_TOP < sm.TOP                                       # a lower house, the tall block rises behind it


def test_the_block_west_of_the_house_reaches_the_next_building():
    vols = [Polygon(v).buffer(0) for v in (sm.ADJ_Z1, sm.ADJ_Z2, sm.ADJ_Z3, sm.ADJ_Z4)]
    house = unary_union([Polygon(sm.TALL).buffer(0), Polygon(sm.WING).buffer(0), Polygon(sm.EXT).buffer(0)])
    for v in vols:
        assert v.is_valid and v.area > 25
        assert v.intersection(house).area < 0.05                     # next to the house, not into it
    for i, v in enumerate(vols):
        for w in vols[i + 1:]:
            assert v.intersection(w).area < 0.05
    block = unary_union(vols)
    # owner, 2026-12-19: it must run all the way to the next building (osmw1571752591, east wall at x 3285.1)
    assert abs(block.bounds[0] - 3285.1) < 0.05 and abs(sm.ADJ_X0 - 3285.1) < 0.05
    # from Via Garibaldi to the north end, and it touches the house along its whole west wall
    assert block.bounds[1] < -709 and block.bounds[3] >= -688.0 + 0.0
    assert block.buffer(0.05).intersection(house).length > 15
    # no holes between the volumes along the house's west wall
    assert block.buffer(0.05).contains(Point(3299.0, -700.0)) and block.buffer(0.05).contains(Point(3288.0, -692.0))
    assert 12.0 < sm.ADJ_EAVE[0] < 13.5 and 8.0 < sm.ADJ_EAVE[1] < 9.5


def test_the_carve_takes_the_house_out_and_nothing_round_it():
    carved = carved_area([{**COMMITTED, "slug": "via_san_martino_angolo"}])
    for p in INSIDE:
        assert carved.contains(Point(p)), p
    for p in OUTSIDE:
        assert not carved.contains(Point(p)), p
    # the old block's walls stand on my walls' lines, so the boxes straddle them: but none reaches further than a
    # step from the house (they must not take the neighbours' geometry), and the diagonal wall is covered end to end
    house = unary_union([Polygon(sm.TALL).buffer(0), Polygon(sm.WING).buffer(0), Polygon(sm.EXT).buffer(0)])
    ox, oz = COMMITTED["x"], COMMITTED["z"]
    boxes = [Polygon([(ox + x, oz + z) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))])
             for x0, z0, x1, z1 in COMMITTED["hide"]]
    for box in boxes:
        assert box.difference(house.buffer(2.6)).area < 0.05
    cover = unary_union(boxes)
    n = 60
    for k in range(n + 1):
        assert cover.contains(Point(sm.diag(sm._LT * k / n))), k          # every point of the street wall
    for p in [(3310.0, -687.8), (3305.0, -687.8), (3303.8, -690.0), (3303.8, -693.0)]:
        assert cover.contains(Point(p)), p                               # the south wall and the old west wall
    assert len(boxes) <= 16


def test_openings_fit_their_faces_and_stand_under_the_cornice():
    for A, C, spec_, _owner in sm.FACES:
        W = math.hypot(C[0] - A[0], C[1] - A[1])
        s0, s1 = spec_["street"]
        gf, eave = spec_["gf"], spec_["eave"]
        cornice_bottom = eave - 0.8 if spec_["cornice"] else eave
        for o in spec_["ops"]:
            x, w, y0, y1, slot, kind = o[:6]
            arch = o[6] if len(o) > 6 else False
            assert slot in sm.vx.SLOT, slot
            assert 0.15 < x - w / 2 and x + w / 2 < W - 0.15, (A, slot)
            ground = o[7] if len(o) > 7 else kind == "door" or y1 <= gf + 0.1
            dy = s0 + (s1 - s0) * x / W if ground else 0.0
            top = y1 + dy + (w / 2 if arch else 0.0)
            if ground:
                assert top <= gf + 0.05, (A, slot, top, gf)           # the door and the windows fit the base
            else:
                assert y0 >= gf, (A, slot)
            assert top <= cornice_bottom + 0.01, (A, slot, top)
        for x0, x1, y, depth, n, rail in spec_["balconies"]:
            assert 0.0 < x0 < x1 < W and 0.6 <= depth <= 1.0 and y >= gf
            assert (x1 - x0) / max(n - 1, 1) <= 1.3, "corbels no further apart than 1.3 m"


def test_the_street_climbs_along_via_san_martino():
    # the ground floor's openings follow it: the end of one face is the start of the next
    assert sm.STREET["d1"][1] == sm.STREET["d2"][0]
    assert sm.STREET["d2"][1] - sm.STREET["d1"][0] > 1.2


def test_the_sources_are_cited():
    cited = [s["photo"] for s in COMMITTED["sources"]]
    assert any(c.startswith("survey:") and "4267" in c and "4269" in c and "4278" in c for c in cited)
    for prefix in ("lidar:", "dbgt:", "ortho:"):
        assert any(c.startswith(prefix) for c in cited)
    assert COMMITTED["license"] == "CC BY-SA 4.0"
