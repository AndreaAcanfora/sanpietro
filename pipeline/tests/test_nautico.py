"""Istituto Tecnico Nautico (generated model, assets/src/nautico.py): builds within its budget, validates, matches
the committed model.json, cuts the slab and the wings around the courtyard out of the school's DBGT outline (the
courtyard's own building and the buildings to the west stay), stands its wings on the DBGT and LiDAR lines, and
rebuilds the school's fence on the DBGT fence line with the gate open in front of the entrance, the world's own
fence there hidden."""
import importlib.util
import json
import math
import sys
from pathlib import Path

from shapely.geometry import LineString, Point, Polygon

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))
sys.path.insert(0, str(ROOT / "assets" / "src"))

from overrides import GENERATED_MODELS, carved_area, glb_triangles, validate_model  # noqa: E402

spec = importlib.util.spec_from_file_location("nautico", ROOT / "assets" / "src" / "nautico.py")
nautico = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nautico)

COMMITTED = json.loads((ROOT / "assets" / "models" / "istituto_nautico" / "model.json").read_text())
# EDIFC_89404 (regional DBGT), local x/z: the whole Istituto d'Istruzione Superiore, the nautical school's slab on the
# port at its east end
EDIFC_89404 = Polygon([
    (3357.65, -276.38), (3338.93, -285.79), (3339.13, -282.81), (3311.91, -296.63), (3316.81, -321.65), (3335.3, -321.84),
    (3336.89, -303.49), (3334.73, -303.31), (3335.18, -297.98), (3337.55, -298.18), (3338.38, -288.29), (3339.26, -288.36),
    (3348.89, -306.98), (3368.4, -296.89), (3366.7, -293.64), (3392.98, -304.54), (3399.79, -307.53), (3397.75, -312.59),
    (3364.14, -311.65), (3363.83, -322.13), (3403.97, -322.54), (3432.09, -256.7), (3420.95, -251.9), (3417.91, -258.96),
    (3413.87, -251.29), (3359.49, -279.9)])
# EL_DIV_131818 (recinzione): the school's fence on the road, from the annexe's corner back to the road and south
FENCE = LineString([(3403.97, -322.54), (3413.6, -323.08), (3442.43, -255.97)])
# the courtyard's red-roofed building, a building of its own in the world (its outline in the published world)
COURTYARD = Polygon([(3374.8, -296.6), (3380.5, -283.4), (3402.9, -293.4), (3397.3, -306.5)])


def world(x, z, m=COMMITTED):
    c, s = math.cos(m["yaw"]), math.sin(m["yaw"])
    return (m["x"] + x * c + z * s, m["z"] - x * s + z * c)


def test_nautico_builds_validates_and_matches_the_committed_json(tmp_path, monkeypatch):
    monkeypatch.setattr(nautico, "OUT", tmp_path)
    nautico.main()
    meta = json.loads((tmp_path / "model.json").read_text())
    glb = tmp_path / "model.glb"
    assert validate_model(meta, glb) == []
    assert 5_000 < glb_triangles(glb) < 150_000
    assert meta == COMMITTED
    # rebuilt at publish time like the Riviera (build_generated_models), its GLB not committed
    assert "istituto_nautico" in GENERATED_MODELS
    assert "assets/models/istituto_nautico/model.glb" in (ROOT / ".gitignore").read_text()


def test_the_front_faces_the_port_on_the_dbgt_line():
    # the model's +z (out of the front) points east-north-east, to the quay car park
    out = (math.sin(COMMITTED["yaw"]), math.cos(COMMITTED["yaw"]))
    assert out[0] > 0.9 and out[1] < -0.35
    # both ends of the front stand on the DBGT front, 0.3 m out of it (the wall face)
    front = LineString([(3432.09, -256.7), (3403.97, -322.54)])
    for x in (nautico.XS, nautico.XN):
        assert abs(front.distance(Point(world(x, nautico.ZF))) - nautico.ZF) < 0.05


def test_nautico_carves_its_slab_and_wings_and_leaves_the_rest_of_the_school():
    m = {**COMMITTED, "slug": "istituto_nautico"}
    carved = carved_area([m])
    left = EDIFC_89404.difference(carved.buffer(0.05))
    slab = Polygon([world(x, z) for x, z in ((nautico.XS, nautico.ZB), (nautico.XN, nautico.ZB),
                                             (nautico.XN, nautico.ZF), (nautico.XS, nautico.ZF))])
    # nothing of the old block is left inside the slab, nor in front of its back wall (the DBGT front is inside it)
    assert left.intersection(slab.buffer(-0.2)).area < 0.5
    assert left.intersection(Polygon([world(x, z) for x, z in ((nautico.XS, 0), (nautico.XN, 0), (nautico.XN, 2),
                                                               (nautico.XS, 2))])).area < 0.5
    # the wings go with it, the model draws them: the annexe north of the slab, the arm along the canal, the north wing
    for p in (world(nautico.XN + 5, -4), (3390.0, -270.0), (3380.0, -317.0)):
        assert not left.contains(Point(p)), p
    # the rest stays: the courtyard's building, untouched, and the buildings to the west
    for p in (COURTYARD.centroid.coords[0], (3325.0, -305.0), (3345.0, -290.0)):
        assert left.contains(Point(p)), p
    assert COURTYARD.intersection(carved).area < 0.5
    # the slab and the wings around the courtyard go, a little under half of the school's 4,019 m2
    assert 1850 < EDIFC_89404.area - left.area < 1950


def test_the_wings_stand_on_the_dbgt_and_lidar_lines():
    polys = [s for s in COMMITTED["collide"] if "poly" in s and s["top"] > 3]
    # LiDAR roofs over the ground (Y0 1.27); the annexe's fascia from photo 1
    assert sorted(s["top"] for s in polys) == [4.6, 8.0, 8.3, 12.15]
    # the arm's front on the canal: on the DBGT's edge, its wall face 0.5 m inside it (LiDAR)
    canal = LineString([(3413.87, -251.29), (3359.49, -279.9)])
    for x, z in nautico.ARM.ring[3:5]:
        assert abs(canal.distance(Point(world(x, z))) - 0.5) < 0.1
    # the north wing's front on the street, a metre north of the DBGT's edge (LiDAR)
    street = LineString([(3403.97, -322.54), (3363.83, -322.13)])
    for x, z in (nautico.ANNEX.ring[1], *nautico.NORTH.ring[0:2]):
        assert street.distance(Point(world(x, z))) < 1.2
    # the annexe and the north wing meet on one straight front on the street
    a, m, c = (nautico.ANNEX.ring[1], nautico.NORTH.ring[0], nautico.NORTH.ring[1])
    assert LineString([a, c]).distance(Point(m)) < 0.02
    # every wing's outline is a simple polygon, and the wings do not stand in the courtyard's building
    for blk in nautico.BLOCKS:
        ring = Polygon([world(x, z) for x, z in blk.ring])
        assert ring.is_valid
        assert ring.intersection(COURTYARD).area < 0.5


def test_the_fence_is_rebuilt_on_the_dbgt_line_with_the_gate_open_and_the_old_one_hidden():
    boxes = [s["box"] for s in COMMITTED["collide"] if "box" in s and s["top"] < 3]
    # the wall and railing on the DBGT fence line, the gate's pillars beside the entrance
    for x0, z0, x1, z1 in boxes:
        zc = (z0 + z1) / 2
        for x in (x0, x1):
            assert FENCE.distance(Point(world(x, zc))) < 0.3
    gate = Point(world(0.0, nautico.FENCE))
    assert FENCE.distance(gate) < 0.3
    assert not any(x0 <= 0.0 <= x1 for x0, z0, x1, z1 in boxes)
    assert max(x1 for x0, z0, x1, z1 in boxes if x1 < 0) < -1.9 and min(x0 for x0, z0, x1, z1 in boxes if x0 > 0) > 1.9
    # every point of the DBGT fence (the world's chain-link, solid in the game) is in a hide box, but its very end
    # on the annexe's corner
    rings = [Polygon([world(x, z) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))])
             for x0, z0, x1, z1 in COMMITTED["hide"]]
    n = int(FENCE.length / 0.5)
    for k in range(n + 1):
        p = FENCE.interpolate(k * 0.5)
        if p.distance(Point(3403.97, -322.54)) < 0.5:
            continue
        assert any(r.contains(p) for r in rings), (p.x, p.y)


def test_nautico_cites_the_photos_and_the_open_data():
    cited = [s["photo"] for s in COMMITTED["sources"]]
    assert sum(c.startswith("own:Francesco") for c in cited) == 2
    for prefix in ("dbgt:EDIFC_89404", "dbgt:EL_DIV_131818", "lidar:", "ortho:"):
        assert any(c.startswith(prefix) for c in cited)
    assert COMMITTED["license"] == "CC BY-SA 4.0"
