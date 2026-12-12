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
    # Corso Cavour 6/7: centre of the OSM footprint's harbour front, NORTH of Via Vittorio Porcile
    # (the street between Partenope and Bar Napoleone, owner correction 2026-12-12)
    assert abs(partenope.META["x"] - 3429.2) < 0.5
    assert abs(partenope.META["z"] + 721.0) < 0.5
    # the promenade slab is a walkable floor (no sinking into the step) and stops short of the street
    floors = [c["floor"] for c in partenope.META["collide"] if "floor" in c]
    assert floors and all(f[0] >= -23.5 for f in floors)
    # the generated palazzo underneath is hidden (no old building/texture overlapping)
    assert partenope.META["hide"]
    # the body occupies exactly the original building's footprint (OSM way 1571752587, owner
    # aerial correction 2026-12-12): 18.64 m front, rear wall 11.65-13.25 m back, no gap behind
    assert partenope.META["replaces"] == ["osmw1571752587"]
    poly = [c["poly"] for c in partenope.META["collide"] if "poly" in c]
    assert poly == [[[-9.28, 0.0], [9.36, 0.0], [8.47, -13.25],
                     [-10.64, -11.65], [-10.43, -9.91], [-10.20, -7.92]]]
    # hide boxes cover the whole footprint, rear edge included
    for x, z in poly[0]:
        assert any(h[0] <= x <= h[2] and h[1] <= z <= h[3] for h in partenope.META["hide"])
    # the hero ground paving is cut exactly under the promenade slab (its asphalt poked through
    # as black blotches, owner screenshot 2026-12-12), under the sanpietrini mouth of Via Porcile
    # and under Bar Napoleone's extended pavement, and nowhere else: the harbour edge is the
    # cobbled strip (z = 18.8) so Corso Cavour and its zebra crossing stay
    assert partenope.META["ground_cut"] == [
        [[-8.8, 0.0], [13.5, 0.0], [13.5, 18.8], [-8.8, 18.8]],
        [[-15.2, 0.0], [-8.8, 0.0], [-8.8, 18.8], [-15.2, 18.8]],
        [[-23.5, 11.0], [-15.2, 11.0], [-15.2, 18.8], [-23.5, 18.8]]]
    # the junction is walkable at slab level: setts + crossing and Napoleone extension floors
    # the setts keep the full 6.4 m width between the buildings from the building line (z=0)
    # to the harbour, straight edges (owner correction 2026-12-12)
    assert {"floor": [-15.2, 0.0, -8.8, 18.8], "h": 0.06} in partenope.META["collide"]
    assert {"floor": [-8.8, 0.0, 13.5, 18.8], "h": 0.06} in partenope.META["collide"]
    assert {"floor": [-23.5, 11.0, -15.2, 18.8], "h": 0.06} in partenope.META["collide"]
    # no ficus in the middle of Via Porcile's mouth (owner correction 2026-12-12): the hero
    # ficus row is interrupted by the street between Bar Napoleone and Partenope
    hero = json.loads((ROOT / "pipeline" / "heroes" / "piazza_carlo_emanuele.json").read_text())
    assert all(abs(t["x"] - 3432.37) > 1.5 or abs(t["z"] + 707.8) > 1.5 for t in hero["trees"])
    # no big ficus in front of Partenope's veranda/awning and terrace (owner correction
    # 2026-12-12); the row resumes north of the building and south at Bar Napoleone
    for gone_x, gone_z in ((3433.38, -713.6), (3434.39, -719.4), (3435.89, -725.2)):
        assert all(abs(t["x"] - gone_x) > 1.5 or abs(t["z"] - gone_z) > 1.5 for t in hero["trees"])
    assert any(abs(t["z"] + 731.0) < 0.1 for t in hero["trees"])
