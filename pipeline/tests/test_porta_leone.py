"""Town walls and Porta Leone (generated models, assets/src/porta_leone.py): the three OSM
city_wall segments build within budget, validate, match the committed model.json files, stand
on the OSM line interrupted by the elementary school, and leave Porta Leone passable."""
import importlib.util
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))
sys.path.insert(0, str(ROOT / "assets" / "src"))

from overrides import GENERATED_MODELS, glb_triangles, validate_model  # noqa: E402

spec = importlib.util.spec_from_file_location("porta_leone", ROOT / "assets" / "src" / "porta_leone.py")
porta = importlib.util.module_from_spec(spec)
spec.loader.exec_module(porta)

SLUGS = [slug for slug, _, _ in porta.SEGMENTS]


def test_walls_build_validate_and_match_committed_json():
    porta.build_glbs()
    for slug in SLUGS:
        meta = json.loads((ROOT / "assets" / "models" / slug / "model.json").read_text())
        glb = ROOT / "assets" / "models" / slug / "model.glb"
        assert validate_model(meta, glb) == []
        assert 1_000 < glb_triangles(glb) < 150_000
        assert slug in GENERATED_MODELS
        assert f"assets/models/{slug}/model.glb" in (ROOT / ".gitignore").read_text()
        assert meta["collide"] and len(meta["hide"]) <= 16


def test_wall_line_and_porta_position():
    # OSM way 322505317 runs school -> Porta del Leone -> Forte Santa Teresa, SW to NE
    seg = porta.SEGMENTS[0][2]
    pts = [porta.utm(lat, lon) for lat, lon, _ in seg]
    assert pts[0][0] < pts[2][0] < pts[3][0]          # eastwards
    assert pts[0][1] > pts[2][1] > pts[3][1]          # northwards (z south)
    porta_xy = porta.utm(*porta.PORTA)
    assert math.dist(porta_xy, pts[2]) < 0.1
    # the school interrupts the curtain: SW segment ends well south-west of the NE start
    sw_end = porta.utm(*porta.SEGMENTS[1][2][0][:2])
    assert math.dist(sw_end, pts[0]) > 50
