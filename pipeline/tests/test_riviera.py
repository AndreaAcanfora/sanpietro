"""Hotel Riviera (generated model, assets/src/riviera.py): builds within its budget, validates, matches the
committed model.json, and cuts only the hotel out of the DBGT block it shares with the house to the west."""
import importlib.util
import json
import sys
from pathlib import Path

from shapely.geometry import Polygon

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))
sys.path.insert(0, str(ROOT / "assets" / "src"))

from overrides import GENERATED_MODELS, carved_area, glb_triangles, validate_model  # noqa: E402

spec = importlib.util.spec_from_file_location("riviera", ROOT / "assets" / "src" / "riviera.py")
riviera = importlib.util.module_from_spec(spec)
spec.loader.exec_module(riviera)

COMMITTED = json.loads((ROOT / "assets" / "models" / "hotel_riviera" / "model.json").read_text())
# EDIFC_79686 (regional DBGT), local x/z: the hotel and the lower house west of it, mapped as one building
EDIFC_79686 = Polygon([(3386.2, -385.34), (3386.19, -372.74), (3356.38, -384.38), (3350.58, -386.64),
                       (3329.77, -394.77), (3330.47, -398.67), (3381.4, -398.63), (3386.18, -398.63)])


def test_riviera_builds_validates_and_matches_the_committed_json(tmp_path, monkeypatch):
    monkeypatch.setattr(riviera, "OUT", tmp_path)
    riviera.main()
    meta = json.loads((tmp_path / "model.json").read_text())
    glb = tmp_path / "model.glb"
    assert validate_model(meta, glb) == []
    assert 20_000 < glb_triangles(glb) < 150_000
    assert meta == COMMITTED
    # rebuilt at publish time like the Cavallera next door (build_generated_models)
    assert "hotel_riviera" in GENERATED_MODELS


def test_riviera_carves_the_hotel_and_leaves_the_house_to_the_west():
    m = {**COMMITTED, "slug": "hotel_riviera"}
    left = EDIFC_79686.difference(carved_area([m]).buffer(0.05))
    parts = list(getattr(left, "geoms", [left]))
    # one piece, the house: everything east of the hotel's west wall (x 3362.6) is gone, no slivers
    assert len(parts) == 1
    assert parts[0].bounds[2] < 3362.6
    assert 300 < parts[0].area < 360
    # the client's hide box (until the world is rebuilt) stays off the house's own east wall
    hx0 = COMMITTED["hide"][0][0] + COMMITTED["x"]
    assert hx0 > 3362.6


def test_riviera_cites_the_photos_and_the_open_data():
    cited = [s["photo"] for s in COMMITTED["sources"]]
    assert sum(c.startswith("own:Francesco") for c in cited) == 3
    assert sum(c.startswith("commons:File:") for c in cited) == 3
    for prefix in ("dbgt:EDIFC_79686", "lidar:", "ortho:"):
        assert any(c.startswith(prefix) for c in cited)
    assert COMMITTED["license"] == "CC BY-SA 4.0"
