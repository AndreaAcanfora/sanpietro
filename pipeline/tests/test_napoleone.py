"""Bar Napoleone + bank palazzo (generated model) builds, validates, 5 bays x 2 floors total."""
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
    # owner 2026-12-12: under the scooters only white stripes on the original asphalt
    # that was there before, no cobble/sett paving and no flat grey asphalt skin of
    # ours in the parking bay, and no ground_cut hiding the hero asphalt surface
    import trimesh
    scene = trimesh.load(glb)
    materials = {g.visual.material.name for g in scene.geometry.values()}
    assert "nap_stripe_white" in materials
    assert "nap_asphalt" not in materials and "nap_cobble" not in materials
    assert "ground_cut" not in napoleone.META
    # the walkable floor at road level stays, so the player stands on the asphalt
    assert {"floor": [-40.2, 18.7, -13.8, 23.7], "h": -0.24} in napoleone.META["collide"]


def test_napoleone_layout():
    # bank LEFT (south), bar RIGHT (north); 5 bays x 2 upper floors across the WHOLE
    # front (owner recount 2026-12-12: not 5 above the bar plus 2 above the bank)
    assert len(napoleone.BAYS_X) == 5
    assert napoleone.BAYS_X[1] < napoleone.BANK_X[1] < napoleone.BAYS_X[2]
    assert len(napoleone.PILASTERS_X) == 6
    # symmetric plain-arched-centre-arched-plain spacing
    gaps = [round(b - a, 2) for a, b in zip(napoleone.BAYS_X, napoleone.BAYS_X[1:])]
    assert len(set(gaps)) == 1
    assert napoleone.FLOORS_ABOVE_BAR == 2
    assert len(napoleone.UMBRELLAS) == 6
    assert len({z for _, z in napoleone.UMBRELLAS}) == 2  # two rows
    assert napoleone.META["hide"] and napoleone.META["replaces"] == ["osmw1571752618~2"]
    # the building override agrees: 5 bays total, floors 1 and 2 only above the ground floor
    ov = json.loads((ROOT / "pipeline" / "overrides" / "buildings" / "osmw1571752618~2.json").read_text())
    assert {o["f"] for o in ov["openings"]} == {0, 1, 2}
    assert len([o for o in ov["openings"] if o["f"] == 1]) == 5
    assert len([o for o in ov["openings"] if o["f"] == 2]) == 5
