"""The generated models (fountain and lighthouse) build, validate, and sit where the sources put them."""
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))
sys.path.insert(0, str(ROOT / "assets" / "src"))

from overrides import glb_triangles, validate_model  # noqa: E402

spec = importlib.util.spec_from_file_location("fontana_faro", ROOT / "assets" / "src" / "fontana_faro.py")
fontana_faro = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fontana_faro)


def test_generated_models_build_and_validate(tmp_path, monkeypatch):
    monkeypatch.setattr(fontana_faro, "MODELS", tmp_path)
    assert fontana_faro.build_glbs() == ["fontana_piazza", "faro_capo_sandalo"]
    for slug, (_build, meta) in fontana_faro.MODELS_META.items():
        meta = {**meta, "license": "CC BY-SA 4.0", "author": fontana_faro.AUTHOR}
        glb = tmp_path / slug / "model.glb"
        assert validate_model(meta, glb) == []
        assert 1_000 < glb_triangles(glb) < 150_000
        # the committed model.json is the one the script writes
        committed = json.loads((ROOT / "assets" / "models" / slug / "model.json").read_text())
        assert committed == meta


def test_fountain_and_lighthouse_positions():
    fountain = fontana_faro.FOUNTAIN_META
    # south end of Piazza Carlo Emanuele III, about 60 m south of the statue (3404.3, -631.5)
    assert abs(fountain["x"] - 3389.8) < 1 and abs(fountain["z"] + 568.6) < 1
    lighthouse = fontana_faro.LIGHTHOUSE_META
    # the OSM lighthouse node on Capo Sandalo, replacing the generated keeper's house
    assert (lighthouse["x"], lighthouse["z"]) == (-3837.5, -925.2)
    assert lighthouse["replaces"] == ["osmw135793439"]
