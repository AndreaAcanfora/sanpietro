"""Bar Napoleone + bank palazzo (generated model) builds, validates, 5x2 above the bar."""
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))
sys.path.insert(0, str(ROOT / "assets" / "src"))

from overrides import glb_triangles, validate_model  # noqa: E402

spec = importlib.util.spec_from_file_location("napoleone", ROOT / "assets" / "src" / "napoleone.py")
napoleone = importlib.util.module_from_spec(spec)
spec.loader.exec_module(napoleone)


def test_napoleone_builds_and_validates(tmp_path, monkeypatch):
    monkeypatch.setattr(napoleone, "MODELS", tmp_path)
    assert napoleone.build_glbs() == ["bar_napoleone_palazzo"]
    glb = tmp_path / "bar_napoleone_palazzo" / "model.glb"
    assert validate_model(napoleone.META, glb) == []
    assert 1_000 < glb_triangles(glb) < 150_000
    committed = json.loads((ROOT / "assets" / "models" / "bar_napoleone_palazzo" / "model.json").read_text())
    assert committed == napoleone.META


def test_napoleone_layout():
    # bank LEFT (south), bar RIGHT (north); 5 windows x 2 floors above the bar (owner 2026-12-12)
    assert napoleone.BANK_X[1] <= napoleone.BAR_BAYS_X[0]
    assert len(napoleone.BAR_BAYS_X) == 5
    assert napoleone.FLOORS_ABOVE_BAR == 2
    assert len(napoleone.UMBRELLAS) == 6
    assert len({z for _, z in napoleone.UMBRELLAS}) == 2  # two rows
    assert napoleone.META["hide"] and napoleone.META["replaces"] == ["osmw1571752618~2"]
    # the building override agrees: 5 bays, floors 1 and 2 only above the ground floor
    ov = json.loads((ROOT / "pipeline" / "overrides" / "buildings" / "osmw1571752618~2.json").read_text())
    assert {o["f"] for o in ov["openings"]} == {0, 1, 2}
    assert len([o for o in ov["openings"] if o["f"] == 1]) == 5
    assert len([o for o in ov["openings"] if o["f"] == 2]) == 5
