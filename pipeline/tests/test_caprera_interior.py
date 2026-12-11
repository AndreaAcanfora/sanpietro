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
    assert kinds[:5] == ["deck", "deck", "poly", "box", "box"] and kinds[-1] == "poly"   # walls, partition, sofa
    assert meta["collide"][2]["bottom"] == 0 and meta["collide"][2]["top"] == 2.7
    # Danilo's Planner 5D plan (caprera_relayout.py): the walls' inner outline encloses about the 29.08 m2 the
    # plan states, main room to x 6.8 (partition), bathroom to 8.40, stanzino alcove west of x 0.44
    ring = meta["collide"][2]["poly"]
    area = abs(sum(x0 * z1 - x1 * z0 for (x0, z0), (x1, z1) in zip(ring, ring[1:] + ring[:1]))) / 2
    assert 28.8 < area < 29.4
    xs = [x for x, _ in ring]
    assert min(xs) < -1.4 and 8.3 < max(xs) < 8.4
    # the sofa stands well away from the TV console (it was half a metre), and the way to the bathroom doorway
    # (partition at x 6.8, open between z 2.8 and 3.55) is clear of furniture
    boxes = [sh["box"] for sh in meta["collide"][5:-1] if "box" in sh]
    console = next(sh["box"] for sh in meta["collide"] if sh.get("top") == 0.75 and "box" in sh)
    sofa = meta["collide"][-1]["poly"]
    assert console[1] - max(z for _, z in sofa) > 1.2
    way = (5.9, 2.85, 6.76, 3.42)       # 0.57 m of the 0.75 m doorway (the rattan table stands south of it)
    for x0, z0, x1, z1 in boxes:
        assert x1 <= way[0] or x0 >= way[2] or z1 <= way[1] or z0 >= way[3], (x0, z0, x1, z1)
    # every wall of the wedge and the ceiling are real named meshes
    import struct
    b = glb.read_bytes()
    gltf = json.loads(b[20:20 + struct.unpack("<I", b[12:16])[0]])
    names = [n.get("name", "") for n in gltf.get("nodes", [])]
    for wall in ("A02_parete_superiore", "A02_parete_diagonale_1",
                 "A02_parete_diagonale_3", "A02_parete_diagonale_4",
                 "A02_parete_destra_bagno", "A01_parete_inferiore_lilla",
                 "A02_parete_appendice_sud", "A02_parete_appendice_ovest", "A02_parete_sinistra",
                 "A04_soffitto_planner", "A03_pavimento_planner",
                 # stanzino fornelli: the plan's alcove, open under a lintel, V4 burners in
                 "A10_stanzino_fornelli_architrave", "A10_stanzino_fornelli_soffitto",
                 "F08_piano_cottura_corpo", "F08_bruciatore",
                 # bathroom behind the white partition, no door (Danilo's video): open doorway only; stone tiles
                 "A13_divisorio_bagno_nord", "A13_divisorio_bagno_sud",
                 "B44_ingresso_aperto_bagno_senza_porta", "A14_piastrelle_bagno_est", "A14_pavimento_bagno",
                 # red sofa, plafoniere, contact shadows
                 "E01_divano_base", "A11_plafoniera_1", "A11_plafoniera_5",
                 "A12_ombra_divano", "A02_finestra_telaio_sopra"):
        assert wall in names, wall

    # no bathroom door leaf; ceiling underside at 2.70 m (Danilo)
    assert not any("porta_bagno" in n or "anta_bagno" in n for n in names)
