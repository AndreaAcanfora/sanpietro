"""The red school below the old town and its refectory (generated model, assets/src/scuola_pagani.py): builds
within its budget, validates, matches the committed model.json, stands its front on the line of the world's outline
(and the LiDAR), cuts the whole of the old school out of the world and nothing round it, draws the nineteen bays of
the photo on the front, takes its heights from the LiDAR, and cites its sources."""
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

spec = importlib.util.spec_from_file_location("scuola_pagani", ROOT / "assets" / "src" / "scuola_pagani.py")
scuola = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scuola)

COMMITTED = json.loads((ROOT / "assets" / "models" / "scuola_pagani" / "model.json").read_text())
# EDIFC_89403 in the published world (the corners of its walls in buildings/3_0.glb of the world release, local
# x/z): the school the model replaces. Not its collision outline, which is rounded to 10 cm: a wall 6 cm outside
# that outline was left standing by the carve as a 14 m sliver
EDIFC_89403 = Polygon([
    (3252.48, -886.61), (3314.72, -928.38), (3308.32, -937.81), (3305.42, -935.83), (3294.73, -951.59),
    (3297.73, -953.62), (3291.42, -962.92), (3276.25, -952.64), (3282.52, -943.4), (3285.53, -945.44),
    (3296.18, -929.75), (3267.63, -910.39), (3256.91, -926.2), (3260.13, -928.38), (3253.65, -937.93),
    (3238.44, -927.6), (3244.98, -917.95), (3248.23, -920.16), (3258.75, -904.36), (3237.44, -889.58),
    (3247.41, -881.03), (3252.93, -885.95)])
# the neighbours: the town wall's models start at the school's corners; a PPCS house across the street at the
# north-east end, the ground behind the courtyard, the yard south-west of the refectory, beyond the north-east
# pavilion
TOWN_WALL = [(3317.32, -930.16), (3241.85, -877.52)]
# the fence behind the courtyard, from one pavilion's back corner to the other's (DBGT EL_DIV_131945, recinzione)
FENCE_LINE = [(3253.65, -937.93), (3276.26, -952.64)]
NEIGHBOURS = [(3318.0, -918.0), (3261.5, -950.48), (3235.12, -882.15), (3298.07, -960.6)]


def world(x, z, m=COMMITTED):
    c, s = math.cos(m["yaw"]), math.sin(m["yaw"])
    return (m["x"] + x * c + z * s, m["z"] - x * s + z * c)


def test_scuola_builds_validates_and_matches_the_committed_json(tmp_path, monkeypatch):
    monkeypatch.setattr(scuola, "OUT", tmp_path)
    scuola.main()
    meta = json.loads((tmp_path / "model.json").read_text())
    glb = tmp_path / "model.glb"
    assert validate_model(meta, glb) == []
    assert 5_000 < glb_triangles(glb) < 150_000
    assert meta == COMMITTED
    # rebuilt at publish time like the Nautico (build_generated_models), its GLB not committed
    assert "scuola_pagani" in GENERATED_MODELS
    assert "assets/models/scuola_pagani/model.glb" in (ROOT / ".gitignore").read_text()


def test_the_front_faces_the_street_on_the_line_of_the_world_outline():
    # the model's +z (out of the front) points south-east, to the street and the stepped square
    out = (math.sin(COMMITTED["yaw"]), math.cos(COMMITTED["yaw"]))
    assert out[0] > 0.5 and out[1] > 0.75
    # the main body's ends stand on the front of the world's outline (the LiDAR's line), and the middle of the
    # front is the courtyard's axis: the wings' inner faces are as far from it on both sides
    front = LineString([scuola.FRONT_SW, scuola.FRONT_NE])
    for x in (-scuola.XE, scuola.XE, 0.0):
        assert front.distance(Point(world(x, 0.0))) < 0.05
    assert abs(Point(world(scuola.XE, 0.0)).distance(Point(scuola.FRONT_NE))) < 0.1
    sw_inner = (scuola.WING_SW.ring[1][0] + scuola.WING_SW.ring[2][0]) / 2
    ne_inner = (scuola.WING_NE.ring[0][0] + scuola.WING_NE.ring[3][0]) / 2
    assert abs(sw_inner + ne_inner) < 0.2


def test_the_old_school_is_cut_out_whole_and_nothing_round_it():
    m = {**COMMITTED, "slug": "scuola_pagani"}
    carved = carved_area([m])
    left = EDIFC_89403.difference(carved.buffer(0.05))
    assert left.area < 1.0
    # every corner of the old walls well inside the cut (it reaches 5 cm past the outline): a corner outside
    # leaves a thin slice of the old building standing to its full height
    for corner in EDIFC_89403.exterior.coords:
        assert carved.buffer(0.03).contains(Point(corner)), corner
    # the open courtyard is not carved: it is ground, not building
    assert not carved.contains(Point(world(0.0, -25.0)))
    for p in NEIGHBOURS + TOWN_WALL:
        assert not carved.contains(Point(p)), p
    # the blocks' walls stand on the world's outline, a few centimetres apart at most
    blocks = Polygon(scuola.WORLD_OUTLINE)
    union = Polygon(scuola.MAIN.ring)
    for blk in scuola.BLOCKS[1:]:
        union = union.union(Polygon(blk.ring))
    assert union.exterior.hausdorff_distance(blocks.exterior) < 0.1
    # every hide box lies inside the school, but the last: the town wall and the neighbours keep their geometry
    *boxes, fence = COMMITTED["hide"]
    for x0, z0, x1, z1 in boxes:
        box = Polygon([world(x, z) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))])
        assert box.difference(EDIFC_89403.buffer(0.3)).area < 0.5
    # the last hides the world's fence behind the courtyard (the model rebuilds it as its wall), and no more than a
    # strip along it
    x0, z0, x1, z1 = fence
    box = Polygon([world(x, z) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))])
    assert box.contains(LineString(FENCE_LINE)) and z1 - z0 < 2.0


def test_the_front_has_the_nineteen_bays_of_the_photo():
    f = scuola.Face(2 * scuola.XE, "two", (1.0, 1.0), (True, True), 0)
    scuola.face_front(f)
    kinds = [o.kind for o in f.ops]
    assert kinds.count("win") == 32              # sixteen bays, two floors
    assert kinds.count("door") == 3 and kinds.count("arch") == 3
    assert len(f.pavs) == 3 and sum(k == "mid" for _, _, k in f.pavs) == 1
    # the bays fitted on the photo: 5.5 m pavilions, a 3.95 m middle one, 0.8 m pilasters, bays of 2.95 m
    assert abs(scuola.BAY - 2.95) < 0.02
    xs = sorted({round((o.x0 + o.x1) / 2, 2) for o in f.ops})
    assert len(xs) == 19
    mid = f.L / 2
    assert all(abs((a - mid) + (b - mid)) < 0.01 for a, b in zip(xs, reversed(xs)))   # symmetric
    # the refectory's street front: a window, the REFETTORIO door, a window
    r = scuola.Face(11.25, "one", (0.0, 0.0), (False, False), 0)
    scuola.face_refectory_street(r)
    assert [o.kind for o in r.ops] == ["win", "door", "win"]
    assert r.ops[1].plaque == "refettorio"


def test_heights_from_the_lidar():
    tops = sorted(s["top"] for s in COMMITTED["collide"][:len(scuola.BLOCKS)])
    assert tops == [scuola.R_TOP] + [scuola.EAVE] * 5
    assert abs(scuola.EAVE - 12.35) < 0.05 and abs(scuola.R_ROOF - 5.65) < 0.05
    # the main body's ridge: the eaves plus half its depth (with the overhang) at the roofs' pitch, 13.7 m
    ridge = scuola.EAVE + (11.37 + 2 * scuola.OVER) / 2 * scuola.SLOPE
    assert abs(ridge - 13.7) < 0.1
    assert abs(COMMITTED["y"] - 24.40) < 0.01


def test_the_lanterns_light_up_on_the_faces_and_at_the_gate():
    *faces, g0, g1 = COMMITTED["lights"]
    assert len(faces) == 7
    outline = Polygon(scuola.WORLD_OUTLINE)
    for x, y, z in faces:
        d = outline.exterior.distance(Point(x, z))
        assert 0.3 < d < 1.2 and not outline.contains(Point(x, z)), (x, z)
        assert 3.5 < y < 5.0
    # the gate's two, on its pillars' street side, either side of the opening
    fence = LineString([scuola.WALL_NE, scuola.WALL_SW])
    for x, y, z in (g0, g1):
        assert 0.3 < fence.distance(Point(x, z)) < 0.8 and z < -41.5 and 2.0 < y < 3.0
        assert 1.4 < abs(x - scuola.GATE_X) < 2.2


def shapes(collide):
    out = []
    for s in collide:
        if "box" in s:
            x0, z0, x1, z1 = s["box"]
            out.append(Polygon([(x0, z0), (x1, z0), (x1, z1), (x0, z1)]))
        else:
            out.append(Polygon(s["poly"]))
    return out


def test_the_courtyard_is_walled_on_the_back_street_and_open_through_its_gate():
    # the wall's street face on the DBGT fence line, from one pavilion's back corner to the other
    for a, b in zip((scuola.WALL_NE, scuola.WALL_SW), reversed(FENCE_LINE)):
        assert Point(world(*a)).distance(Point(b)) < 0.1
    solid = shapes(COMMITTED["collide"])
    # from the back street into the courtyard through the gate, and on to the main body's back: nothing in the way
    walk = LineString([(scuola.GATE_X, -47.0), (scuola.GATE_X, -36.0), (0.0, -20.0), (0.0, -12.0)])
    assert not any(s.intersects(walk) for s in solid)
    # everywhere else the wall closes the courtyard: from the street a metre past either pillar, or in the middle
    for x in (scuola.GATE_X - scuola.GATE_W / 2 - 1.0, scuola.GATE_X + scuola.GATE_W / 2 + 1.0, 0.0, 10.0):
        assert any(s.intersects(LineString([(x, -47.0), (x, -36.0)])) for s in solid), x
    # the gate is 3 m wide (the LiDAR's gap), its leaves open against the courtyard leave 2.7 m at least
    leaves = [s for s in solid if s.bounds[3] - s.bounds[1] > 1.0 and s.bounds[2] - s.bounds[0] < 0.3]
    assert len(leaves) == 2
    gap = abs(leaves[0].centroid.x - leaves[1].centroid.x) - 0.1
    assert 2.7 < gap < 3.0


def test_the_courtyard_paving_lies_on_the_games_ground():
    # the table is the game's terrain under the courtyard: flat behind the main body, falling to the back street
    assert abs(scuola.ground(0.0, -20.0) + 0.08) < 0.05
    assert abs(scuola.ground(-10.0, -42.0) - -0.66) < 0.06
    assert scuola.LIFT >= 0.1           # over the table's worst point under the terrain (10 cm)
    for x, z in ((-16.0, -12.0), (0.0, -30.0), (scuola.GATE_X, -41.0), (12.0, -40.0)):
        assert scuola.paving(x, z) == scuola.ground(x, z) + scuola.LIFT


def test_scuola_cites_the_photos_and_the_open_data():
    cited = [s["photo"] for s in COMMITTED["sources"]]
    assert sum(c.startswith("own:Francesco") for c in cited) == 3
    for prefix in ("dbgt:EDIFC_89403", "lidar:", "ortho:"):
        assert any(c.startswith(prefix) for c in cited)
    assert COMMITTED["license"] == "CC BY-SA 4.0"
