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
    assert kinds == ["deck", "deck", "poly"]
    assert meta["collide"][2]["bottom"] == 0 and meta["collide"][2]["top"] == 2.7
    # enclosed L-shaped plan (Danilo: only two walls, wrong shape): the collide
    # polygon is the L footprint with its concave inner corner, not a rectangle
    assert meta["collide"][2]["poly"] == [[0, 0], [13.3, 0], [13.3, 9.85],
                                          [10.55, 9.85], [10.55, 2.75], [0, 2.75]]
    # all six walls and the ceiling are real named meshes in the GLB
    import struct
    b = glb.read_bytes()
    gltf = json.loads(b[20:20 + struct.unpack("<I", b[12:16])[0]])
    names = [n.get("name", "") for n in gltf.get("nodes", [])]
    for wall in ("A01_parete_nord_lilla_dritta", "A02_parete_est_bianca",
                 "A02_parete_sud_bianca", "A02_parete_ovest_bianca",
                 "A02_parete_interna_sud_est", "A02_parete_interna_ovest_bianca",
                 "A04_soffitto_stanza_nord", "A04_soffitto_stanza_est"):
        assert wall in names, wall
