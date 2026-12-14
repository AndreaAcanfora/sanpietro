"""Bar south of Via Garibaldi (generated model) builds, validates, 4 bays x 2 floors."""
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))
sys.path.insert(0, str(ROOT / "assets" / "src"))

from overrides import SUPERSEDED_MODELS, glb_triangles, validate_model  # noqa: E402

spec = importlib.util.spec_from_file_location("bar_sud", ROOT / "assets" / "src" / "bar_sud.py")
bar_sud = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bar_sud)


def test_bar_sud_builds_and_validates(tmp_path, monkeypatch):
    monkeypatch.setattr(bar_sud, "MODELS", tmp_path)
    assert bar_sud.build_glbs() == ["bar_garibaldi_sud"]
    glb = tmp_path / "bar_garibaldi_sud" / "model.glb"
    assert validate_model(bar_sud.META, glb) == []
    assert 1_000 < glb_triangles(glb) < 150_000
    committed = json.loads((ROOT / "assets" / "models" / "bar_garibaldi_sud" / "model.json").read_text())
    assert committed == bar_sud.META
    import trimesh
    scene = trimesh.load(glb)
    materials = {g.visual.material.name for g in scene.geometry.values()}
    assert {"sud_facade", "sud_frame", "sud_louvre", "sud_screen", "sud_menu", "sud_ground"} <= materials


def test_bar_sud_layout():
    # owner video 2026-12-13: 4 bays x 2 floors above the bar, south of
    # Via Garibaldi (x < -45.7 in the Partenope frame). Owner correction
    # 2026-12-13: exactly three tendoni -- one in front of the bar, then
    # two in front of the planter row, pedestrian lane between them.
    assert len(bar_sud.TENDONI) == 3
    assert [t[0] for t in bar_sud.TENDONI] == ["attached", "front_south", "front_north"]
    assert bar_sud.TENDONI[0][3:5] == bar_sud.ATT_Z
    for t in bar_sud.TENDONI[1:]:
        assert t[3:5] == bar_sud.FPERG_Z
        assert t[4] < bar_sud.PLANTER_Z  # in front of the planter row
        assert t[5] == 2  # corner posts only, one roof each
    # the two front tendoni are separate, with the lamp gap between them
    assert bar_sud.TENDONI[1][2] < bar_sud.TENDONI[2][1]
    assert bar_sud.ATT_Z[1] == bar_sud.LANE_Z[0]
    assert bar_sud.LANE_Z[1] == bar_sud.FPERG_Z[0]
    assert bar_sud.LANE_Z[1] - bar_sud.LANE_Z[0] >= 3.0
    # owner red-marked top view: north ends about 1 m from the road edge
    assert abs(bar_sud.ATT_X[1] - (bar_sud.ROAD_X - 1.0)) < 0.05
    assert abs(bar_sud.FPERG_X[1] - (bar_sud.ROAD_X - 1.0)) < 0.05
    assert bar_sud.ATT_X[0] > -54.0  # attached tendone, northern part only
    assert bar_sud.FPERG_X[0] > -59.0
    # second front tendone smaller, closer to the other, off the planter
    south, north = bar_sud.TENDONI[1], bar_sud.TENDONI[2]
    # owner correction 2026-12-14: the north front tendone is closed on
    # its north SHORT end only; the small centre panel by the lamp gap
    # was removed at his request, long sides unchanged
    assert bar_sud.CLOSED_NORTH_END == ("front_north",)
    assert not hasattr(bar_sud, "CLOSED_SHORT_ENDS")
    # owner correction later 2026-12-14: the south tendone is closed on
    # its south short end, in front of the oval flower bed, and the bed
    # (aiuola_porto) is moved 1 m south so it no longer overlaps it
    assert bar_sud.CLOSED_SOUTH_END == ("front_south",)
    bed = json.loads((ROOT / "assets" / "models" / "aiuola_porto" / "model.json").read_text())
    assert bed["z"] == -657.5  # was -658.5, overlapping the south tendone
    assert south[2] - south[1] < north[2] - north[1]
    assert 0.8 < north[1] - south[2] <= 1.2  # lamp gap preserved
    for tx, tz in bar_sud.TABLES_GREY + bar_sud.TABLES_ROUND:
        assert bar_sud.ATT_Z[0] < tz < bar_sud.ATT_Z[1]
        assert bar_sud.ATT_X[0] < tx < bar_sud.ATT_X[1]
    # owner 2026-12-14: left/south wall is a party wall, attached neighbour,
    # that facade is not visible; right/north facade is the one to fix
    # owner photos 2026-12-14: right wall, two first-floor balconies the
    # first much larger, no window at the start (corner lantern only),
    # two ground doors
    assert len(bar_sud.RIGHT_BALCONIES) == 2
    assert bar_sud.RIGHT_BALCONIES[0][1] > 1.8 * bar_sud.RIGHT_BALCONIES[1][1]
    assert bar_sud.RIGHT_BALCONIES[0][0] - bar_sud.RIGHT_BALCONIES[0][1] / 2 > 9.0
    assert len(bar_sud.RIGHT_DOORS) == 2
    assert bar_sud.RIGHT_CORNER_LAMP_D < 3.0
    assert bar_sud.PARTY_EDGE == (bar_sud.FOOT[7], bar_sud.FOOT[0])
    assert len(bar_sud.BAYS_X) == 4
    assert len(bar_sud.FLOORS) == 2
    assert bar_sud.PERG_X[1] < -45.7
    assert len(bar_sud.TABLES_GREY) == 4  # distanced, video ~18 s
    assert len(bar_sud.TABLES_ROUND) == 2
    assert bar_sud.META["hide"]
    # owner 2026-12-13: same shape as the original generated building, corner
    # out of Via Garibaldi; collide polygon is that exact footprint and the
    # hide boxes cover its whole bounding box (rear z=-32.7, x=-70.3)
    assert bar_sud.COLLIDE[0]["poly"] == [list(q) for q in bar_sud.FOOT]
    assert bar_sud.FOOT[1][0] < -48.0
    xs = [q[0] for q in bar_sud.FOOT]; zs = [q[1] for q in bar_sud.FOOT]
    for x, z in bar_sud.FOOT:
        assert any(h[0] <= x <= h[2] and h[1] <= z <= h[3] for h in bar_sud.META["hide"])
    assert min(xs) >= -70.4 and min(zs) >= -32.8
    # the simple pergolas it replaces must not be published alongside it
    assert "pergole_porto" in SUPERSEDED_MODELS


def test_bar_sud_furniture_is_editable(tmp_path, monkeypatch):
    # owner 2026-12-14: the objects placed in the model must be movable /
    # removable in the object editor, like hero props. The generator tags
    # furniture as edit__<asset>__<key> nodes; the building stays merged.
    monkeypatch.setattr(bar_sud, "MODELS", tmp_path)
    bar_sud.build_glbs()
    import trimesh
    scene = trimesh.load(tmp_path / "bar_garibaldi_sud" / "model.glb")
    roots = [n for n in scene.graph.nodes if n.startswith("edit__") and n.count("__") == 2]
    assert len(roots) >= 50
    for name in ("edit__cafe_table__tavolo_grigio_0", "edit__lamp_piazza_four__lampione",
                 "edit__planter_hedge__fioriera_corten_0", "edit__stufa__stufa_0",
                 "edit__bin_cast_iron__cestino"):
        assert name in roots
    # furniture colliders are the editor's now: only the building footprint
    # and the tendoni structures remain in the model collide list
    assert len(bar_sud.COLLIDE) <= 23  # building + tendoni posts/screens only
