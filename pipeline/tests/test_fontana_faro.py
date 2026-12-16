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


def test_fontana_cafe_tables_under_umbrellas_chairs_around():
    """Issue #356: two tables under each umbrella, three chairs around each table,
    every chair facing its table, all of it editable (#310)."""
    import math

    B = fontana_faro.fountain()
    umbrellas = {k: e for k, e in B.editables.items() if e["asset"] == "cafe_umbrella"}
    tables = {k: e for k, e in B.editables.items() if e["asset"] == "cafe_table"}
    chairs = {k: e for k, e in B.editables.items() if e["asset"] == "cafe_chair_rattan"}
    assert len(umbrellas) == 4 and len(tables) == 14 and len(chairs) == 42
    for ui in range(4):
        ux, _uy, uz, _uyaw = umbrellas[f"ombrellone_{ui}"]["origin"]
        for ti in range(2):
            tx, _ty, tz, _tyaw = tables[f"tavolo_{ui}_{ti}"]["origin"]
            # under the canopy (3.4 m across), not on its edge
            assert math.hypot(tx - ux, tz - uz) < 1.0
            dirs = []
            for ci in range(3):
                cx, _cy, cz, yaw = chairs[f"sedia_{ui}_{ti}_{ci}"]["origin"]
                d = math.hypot(cx - tx, cz - tz)
                assert 0.5 < d < 0.75                      # at the table, not in it
                dirs.append(((cx - tx) / d, (cz - tz) / d))
                # built facing -z; a Y-yaw turns that to (-sin yaw, -cos yaw),
                # which must point from the chair to the table
                fx, fz = -math.sin(yaw), -math.cos(yaw)
                assert fx * (tx - cx) / d + fz * (tz - cz) / d > 0.99
            # around the table: no two chairs on the same side
            for a in range(3):
                for b in range(a + 1, 3):
                    assert dirs[a][0] * dirs[b][0] + dirs[a][1] * dirs[b][1] < 0.2
    # the west side: tables/chairs under the three umbrellas Andrea added with the
    # editor (live shared edits, world coords; the umbrellas themselves stay editor
    # objects, so the model still has only its four)
    west = [(3382.93, -570.255), (3382.661, -565.376), (3386.019, -574.933)]
    for ui, (wx, wz) in enumerate(west):
        ux, uz = wx - 3389.8, wz + 568.6
        for ti in range(2):
            tx, _ty, tz, _tyaw = tables[f"tavolo_ovest_{ui}_{ti}"]["origin"]
            assert math.hypot(tx - ux, tz - uz) < 1.0
            for ci in range(3):
                cx, _cy, cz, yaw = chairs[f"sedia_ovest_{ui}_{ti}_{ci}"]["origin"]
                d = math.hypot(cx - tx, cz - tz)
                assert 0.5 < d < 0.75
                fx, fz = -math.sin(yaw), -math.cos(yaw)
                assert fx * (tx - cx) / d + fz * (tz - cz) / d > 0.99
    # corridors: neighbouring umbrella groups keep a walking gap between chair edges
    pts = [(e["origin"][0], e["origin"][2]) for e in chairs.values()]
    for i, (ax, az) in enumerate(pts):
        for bx, bz in pts[i + 1:]:
            assert math.hypot(ax - bx, az - bz) > 0.55
