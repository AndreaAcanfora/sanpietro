import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "assets" / "src"))
sys.path.insert(0, str(ROOT / "pipeline"))

import cavour_nord as C  # noqa: E402
from overrides import GENERATED_MODELS, validate_model  # noqa: E402


def test_one_step_at_partenope_then_two():
    L = C.Levels()
    # run 1 starts at Via Caprera: the band is under the asphalt, one step from the road to the pavement
    _, start = C.profile(L, 1, 1.0)
    assert start["yb"] < start["R"]
    # past the transition the band is a step of its own, about half the measured kerb
    for s in (30.0, 60.0, 150.0, 200.0):
        _, p = C.profile(L, 1, s)
        lower, upper = p["yb"] - p["R"], p["yk"] - p["yb"]
        assert 0.1 < lower < 0.4 and 0.1 < upper < 0.4, (s, lower, upper)


def test_ramp_rises_from_the_road_to_the_pavement():
    L = C.Levels()
    b0, b1 = C.ramp_span()
    _, foot = C.profile(L, 1, b0 + 1.0)
    _, top = C.profile(L, 1, b1 - 0.5)
    assert foot["recess"] > 0 and top["recess"] > 0
    assert foot["yr"] - foot["R"] < 0.1           # the zebra lands on it at the road level
    assert top["W"] - top["yr"] < 0.1             # and it ends at the pavement level
    # the crossing at its foot has no dropped kerb of its own; the OSM one does
    assert C.crossings(1)[1] not in C.dropped_crossings(1)
    _, drop = C.profile(L, 1, C.dropped_crossings(1)[0])
    assert drop["yk"] - drop["R"] < 0.05


def test_models_validate_and_rebuild_every_lidar_tree(tmp_path):
    # the GLBs are gitignored and built at publish time: build each one here, as the deploy does
    L = C.Levels()
    clears = 0
    for slug, ri, s0, s1 in C.segments():
        assert slug in GENERATED_MODELS
        B, meta = C.build_segment(L, slug, ri, s0, s1)
        glb = tmp_path / f"{slug}.glb"
        B.save(glb)
        assert not validate_model(meta, glb), slug
        clears += len(meta.get("clear_trees", []))
        committed = json.loads((ROOT / "assets" / "models" / slug / "model.json").read_text())
        assert committed == json.loads(json.dumps(meta)), f"{slug}: model.json is stale, run assets/src/cavour_nord.py"
    assert clears == sum(len(L.trees(ri)) for ri in range(len(C.KERB_RUNS)))
