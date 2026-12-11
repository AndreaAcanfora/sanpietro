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
    assert kinds == ["deck", "deck", "poly", "box", "box",
                     "box", "box", "box", "poly", "box"]  # + stanzino walls + furniture
    assert meta["collide"][2]["bottom"] == 0 and meta["collide"][2]["top"] == 2.7
    # Planner 5D wedge plan (Danilo's design, about 29 m2): long straight
    # bottom side, short top, long diagonal descending right, short right
    # side, narrow appendix bottom-left; not the old L or a rectangle
    assert meta["collide"][2]["poly"] == [[0.35, 0], [3.30, 0], [4.05, 0.40],
                                          [5.15, 0.83], [7.05, 1.41], [8.75, 1.96],
                                          [9.82, 2.20], [9.82, 3.66], [1.92, 3.66],
                                          [1.92, 4.27], [0, 4.27], [0, 0.37]]
    # every wall of the wedge and the ceiling are real named meshes
    import struct
    b = glb.read_bytes()
    gltf = json.loads(b[20:20 + struct.unpack("<I", b[12:16])[0]])
    names = [n.get("name", "") for n in gltf.get("nodes", [])]
    for wall in ("A02_parete_superiore", "A02_parete_diagonale_1",
                 "A02_parete_diagonale_3", "A02_parete_diagonale_5",
                 "A02_parete_destra_bagno", "A01_parete_inferiore_lilla",
                 "A02_parete_appendice_sud", "A02_parete_sinistra",
                 "A04_soffitto_planner", "A03_pavimento_planner",
                 # stanzino fornelli (~1 m2 appendix, far right on entry /
                 # right of the TV): enclosed, open doorway, V4 burners in
                 "A10_stanzino_fornelli_parete_ovest",
                 "A10_stanzino_fornelli_parete_est",
                 "A10_stanzino_fornelli_architrave",
                 "A10_stanzino_fornelli_soffitto",
                 "F08_piano_cottura_corpo", "F08_bruciatore",
                 # bathroom has no door (Danilo's video): open entry only
                 "B44_ingresso_aperto_bagno_senza_porta",
                 # red sofa, plafoniere, contact shadows (improvements)
                 "E01_divano_base", "A11_plafoniera_1", "A11_plafoniera_5",
                 "A12_ombra_divano", "A02_finestra_telaio_sopra"):
        assert wall in names, wall

    # no bathroom door leaf; ceiling underside at 2.70 m (Danilo)
    assert not any("porta_bagno" in n or "anta_bagno" in n for n in names)
