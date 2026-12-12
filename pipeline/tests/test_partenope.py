"""Pizzeria Partenope (generated model) builds, validates, and sits on the Corso Cavour lungomare."""
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))
sys.path.insert(0, str(ROOT / "assets" / "src"))

from overrides import glb_triangles, validate_model  # noqa: E402

spec = importlib.util.spec_from_file_location("partenope", ROOT / "assets" / "src" / "partenope.py")
partenope = importlib.util.module_from_spec(spec)
spec.loader.exec_module(partenope)


def test_partenope_builds_and_validates(tmp_path, monkeypatch):
    monkeypatch.setattr(partenope, "MODELS", tmp_path)
    assert partenope.build_glbs() == ["pizzeria_partenope"]
    glb = tmp_path / "pizzeria_partenope" / "model.glb"
    assert validate_model(partenope.META, glb) == []
    assert 1_000 < glb_triangles(glb) < 150_000
    committed = json.loads((ROOT / "assets" / "models" / "pizzeria_partenope" / "model.json").read_text())
    assert committed == partenope.META


def test_partenope_position():
    # Corso Cavour 6/7 (39.146061, 8.307709), continuing the Bar Napoleone palazzo line north
    assert abs(partenope.META["x"] - 3428.3) < 1
    assert abs(partenope.META["z"] + 718.0) < 1
