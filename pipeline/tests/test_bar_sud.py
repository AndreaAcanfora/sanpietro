"""Bar south of Via Garibaldi (generated model) builds, validates, 4 bays x 2 floors."""
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))
sys.path.insert(0, str(ROOT / "assets" / "src"))

from overrides import SUPERSEDED_MODELS, glb_triangles, validate_model  # noqa: E402

spec = importlib.util.spec_from_file_location("bar_sud", ROOT / "assets" / "src" / "bar_sud.py")
bar_sud = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bar_sud)


def test_bar_sud_builds_and_validates(tmp_path, monkeypatch):
    monkeypatch.setattr(bar_sud, "MODELS", tmp_path)
    assert bar_sud.build_glbs() == ["bar_garibaldi_sud"]
    glb = tmp_path / "bar_garibaldi_sud" / "model.glb"
    assert validate_model(bar_sud.META, glb) == []
    assert 1_000 < glb_triangles(glb) < 150_000
    committed = json.loads((ROOT / "assets" / "models" / "bar_garibaldi_sud" / "model.json").read_text())
    assert committed == bar_sud.META
    import trimesh
    scene = trimesh.load(glb)
    materials = {g.visual.material.name for g in scene.geometry.values()}
    assert {"sud_facade", "sud_frame", "sud_louvre", "sud_screen", "sud_menu"} <= materials


def test_bar_sud_layout():
    # owner video 2026-12-13: 4 bays x 2 floors above the bar, pergola the whole
    # frontage, south of Via Garibaldi (x < -45.7 in the Partenope frame)
    assert len(bar_sud.BAYS_X) == 4
    assert len(bar_sud.FLOORS) == 2
    assert bar_sud.PERG_X[1] < -45.7
    assert len(bar_sud.TABLES_GREY) == 8
    assert len(bar_sud.TABLES_ROUND) == 2
    assert bar_sud.META["hide"]
    # the simple pergolas it replaces must not be published alongside it
    assert "pergole_porto" in SUPERSEDED_MODELS
