"""Via Caprera 51a interior: the room behind the doors, published as an interior model."""
import base64
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
from overrides import GENERATED_MODELS, glb_triangles, validate_model  # noqa: E402

SPECS = ROOT / "assets" / "src" / "houses"


def test_caprera_interior_decodes_and_validates(tmp_path):
    assert "via_caprera_51a_interno" in GENERATED_MODELS
    glb = tmp_path / "model.glb"
    glb.write_bytes(base64.b64decode((SPECS / "caprera_interior.glb.b64").read_text()))
    meta = json.loads((SPECS / "caprera_interior.json").read_text())
    assert validate_model(meta, glb) == []
    assert glb_triangles(glb) < 150_000
    # at ground level inside the house footprint (house ground y), drawn only inside;
    # deck floor + walled perimeter keep the walker in, registered only while inside
    assert meta["interior"] is True and meta["y"] == 17.619
    kinds = [next(k for k in ("box", "poly", "floor", "deck") if k in sh) for sh in meta["collide"]]
    assert kinds == ["deck", "box"]
    assert meta["collide"][1]["bottom"] == 0 and meta["collide"][1]["top"] == 2.7
