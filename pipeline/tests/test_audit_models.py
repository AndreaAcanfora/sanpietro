"""The audit models (Le Colonne stacks, OSM benches on the Cavour promenade) build and validate."""
import importlib.util
import json
import sys
from pathlib import Path

import trimesh

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))
sys.path.insert(0, str(ROOT / "assets" / "src"))

from overrides import glb_triangles, validate_model  # noqa: E402

spec = importlib.util.spec_from_file_location("audit_models", ROOT / "assets" / "src" / "audit_models.py")
audit_models = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit_models)


def test_audit_models_build_and_validate(tmp_path, monkeypatch):
    monkeypatch.setattr(audit_models, "MODELS", tmp_path)
    assert audit_models.build_glbs() == ["le_colonne", "arredi_cavour"]
    for slug in ("le_colonne", "arredi_cavour"):
        meta = json.loads((ROOT / "assets" / "models" / slug / "model.json").read_text())
        glb = tmp_path / slug / "model.glb"
        assert validate_model(meta, glb) == []
        assert 500 < glb_triangles(glb) < 150_000


def test_colonne_one_standing_one_collapsed(tmp_path, monkeypatch):
    meta = json.loads((ROOT / "assets" / "models" / "le_colonne" / "model.json").read_text())
    # off Punta delle Colonne, origin 2 m under the sea: the standing stack tops out
    # about 16 m over the water, the collapsed base only about 3 m (2013 storm)
    assert (meta["x"], meta["z"], meta["y"]) == (2022.0, 5072.0, -2.0)
    # the GLB is generated from code and not committed: build it, don't load it from the repo
    monkeypatch.setattr(audit_models, "MODELS", tmp_path)
    audit_models.build_glbs()
    scene = trimesh.load(tmp_path / "le_colonne" / "model.glb")
    lo, hi = scene.bounds
    assert 15.5 < hi[1] + meta["y"] < 17.0
    tops = sorted(sh["top"] for sh in meta["collide"])
    assert tops[0] + meta["y"] < 4.0 < tops[1] + meta["y"]


def test_arredi_cavour_are_the_osm_benches():
    # the four of the forecourt; the three on the spartitraffico are its stone benches (hero piazza_carlo_emanuele)
    assert len(audit_models.BENCHES) == 4
    meta = json.loads((ROOT / "assets" / "models" / "arredi_cavour" / "model.json").read_text())
    assert len(meta["collide"]) == 4
    # every bench on the east promenade / south forecourt, none in the old town lanes
    assert all(3400 < x < 3460 and -710 < z < -540 for x, z, _y, _yaw in audit_models.BENCHES)
