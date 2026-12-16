"""Piazza della Repubblica 20, the palazzo of the newsagent's "dai Giurnoli" (generated model,
assets/src/edicola_giurnoli.py): builds within its budget, validates, matches the committed model.json, stands its
front on the line of the owner's outlines and the LiDAR, cuts the palazzo out of the old blocks and leaves the pink
house beside it, draws the bays of the contributor's photo 3, takes its heights from the LiDAR, lets the player walk
through the open door into the shop and stand on its floor, lights its lamps, hides the lanterns the world release
baked on the old front, and cites its sources."""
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

spec = importlib.util.spec_from_file_location("edicola_giurnoli", ROOT / "assets" / "src" / "edicola_giurnoli.py")
giurnoli = importlib.util.module_from_spec(spec)
spec.loader.exec_module(giurnoli)

COMMITTED = json.loads((ROOT / "assets" / "models" / "edicola_giurnoli" / "model.json").read_text())
# the owner's outlines (pipeline/overrides/buildings): the yellow palazzo and the pink house west of it, and the
# houses behind both; the palazzo is the yellow one and the pink one's part east of the LiDAR's step
YELLOW = Polygon([(3303.6, -633.36), (3308.57, -632.22), (3306.2, -620.2), (3301.2, -621.4)])
PINK = Polygon([(3296.5, -635.0), (3303.6, -633.36), (3301.2, -621.4), (3295.0, -622.8), (3295.2, -626.7),
                (3296.2, -633.0)])
BEHIND = Polygon([(3292.2, -625.3), (3295.2, -626.7), (3295.0, -622.8), (3306.2, -620.2), (3305.0, -614.3),
                  (3289.4, -614.6)])
# the lanterns of the hero area Piazza della Repubblica that the world release put on the old front (hero.json)
BAKED_LANTERNS = [(3308.28, -632.29, -0.225), (3302.47, -633.62, -0.227)]


def world(x, z, m=COMMITTED):
    c, s = math.cos(m["yaw"]), math.sin(m["yaw"])
    return (m["x"] + x * c + z * s, m["z"] - x * s + z * c)


def solids(collide, above=0.5):
    """the shapes one cannot walk through (walls and furniture higher than a step)"""
    out = []
    for s in collide:
        if "box" in s and s["top"] > above:
            x0, z0, x1, z1 = s["box"]
            out.append(Polygon([(x0, z0), (x1, z0), (x1, z1), (x0, z1)]))
        elif "poly" in s and s["top"] > above:
            out.append(Polygon(s["poly"]))
    return out


def test_giurnoli_builds_validates_and_matches_the_committed_json(tmp_path, monkeypatch):
    monkeypatch.setattr(giurnoli, "OUT", tmp_path)
    giurnoli.main()
    meta = json.loads((tmp_path / "model.json").read_text())
    glb = tmp_path / "model.glb"
    assert validate_model(meta, glb) == []
    assert 2_000 < glb_triangles(glb) < 150_000
    assert glb.stat().st_size < 6e6
    assert meta == COMMITTED
    # rebuilt at publish time (build_generated_models), its GLB not committed
    assert "edicola_giurnoli" in GENERATED_MODELS
    assert "assets/models/edicola_giurnoli/model.glb" in (ROOT / ".gitignore").read_text()


def test_the_front_faces_the_square_on_the_owners_line():
    # the model's +z (out of the front) points north, to the square; its x runs from the lane to the pink house
    out = (math.sin(COMMITTED["yaw"]), math.cos(COMMITTED["yaw"]))
    assert out[1] < -0.95
    assert Point(world(-giurnoli.HW, 0.0)).distance(Point(giurnoli.EAST)) < 0.02
    assert Point(world(giurnoli.HW, 0.0)).distance(Point(giurnoli.WEST)) < 0.02
    # photo 3 spans the front from quoin to quoin on 9.34 m (88.6 px a metre over 828 px)
    assert abs(2 * giurnoli.HW - 828 / 88.6) < 0.05
    # the side on the lane follows the owner's corner and back corner
    assert Point(world(*giurnoli.BACK_E)).distance(Point(3306.2, -620.2)) < 0.02
    lane = LineString([giurnoli.EAST, (3306.2, -620.2)])
    for z in (-3.0, -8.0, -12.0):
        assert lane.distance(Point(world(giurnoli.x_lane(z), z))) < 0.03


def test_the_palazzo_is_cut_out_and_the_pink_house_keeps_its_part():
    carved = carved_area([{**COMMITTED, "slug": "edicola_giurnoli"}])
    palazzo = Polygon([world(x, z) for x, z in giurnoli.FOOT])
    assert YELLOW.difference(carved.buffer(0.05)).area < 0.3
    # the pink outline's eastern part goes with the palazzo; its western part, 3 m of front, stays the pink house
    left = PINK.difference(carved.buffer(0.05))
    assert 25.0 < left.area < 40.0
    assert left.contains(Point(3297.5, -628.0))
    assert not carved.contains(Point(world(5.2, -6.0))) and carved.contains(Point(world(4.4, -6.0)))
    # the houses behind lose a few centimetres at most, the lane nothing
    assert BEHIND.intersection(carved).area < 1.0
    assert not carved.intersects(Point(3310.4, -628.0))
    assert abs(palazzo.area - (9.34 + 9.70) / 2 * 12.2) < 1.0      # 9.34 m on the square, 9.70 m at the back
    # the hide box covers the old blocks and their balconies, which the release's facade details put up to 1 m out
    # of the front and over the lane: a strip of the square and of the lane at most 1.7 m wide, never the pink
    # house's part nor the house across the lane
    (x0, z0, x1, z1), = COMMITTED["hide"]
    box = Polygon([world(x, z) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))])
    assert box.difference(YELLOW.union(PINK).buffer(1.75, join_style=2)).area < 0.01
    assert 1.0 < z1 <= 1.6 and x1 <= giurnoli.HW
    assert box.intersection(left).area < 0.05
    across = Polygon([(3316.5, -615.4), (3325.9, -613.7), (3329.0, -626.2), (3314.3, -629.2), (3310.8, -614.5)])
    assert box.distance(across) > 2.0


def test_the_hero_lanterns_on_the_old_front_are_behind_the_hide_box():
    # the client drops a hero lantern whose wall, 0.3 m behind it, lies in a hide box (hero.ts lanternOnHiddenWall)
    (x0, z0, x1, z1), = COMMITTED["hide"]
    box = Polygon([world(x, z) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))])
    for x, z, yaw in BAKED_LANTERNS:
        assert box.contains(Point(x + 0.3 * math.sin(yaw), z + 0.3 * math.cos(yaw)))
    # the shop's own lamps stand in their place: two box lamps on the front, and the pink house's lantern beside it
    front = [p for p in COMMITTED["lights"] if p[2] > 0.0]
    assert len(front) == 3
    assert sum(abs(x) < 2.0 and 3.4 < y < 4.0 for x, y, _ in front) == 2
    assert sum(x > giurnoli.HW for x, _, _ in front) == 1


def test_the_bays_of_photo_3():
    hw = giurnoli.HW
    # the windows' middles 2.12 m from the lane's corner and 1.91 m from the pink house's (photo 3)
    assert abs(giurnoli.BAY_L + hw - 2.12) < 0.05
    assert abs(hw - giurnoli.BAY_R - 1.91) < 0.05
    assert abs(giurnoli.GF_W - 1.22) < 0.02
    assert abs(giurnoli.DOOR[1] - giurnoli.DOOR[0] - 1.75) < 0.05
    # the fanlights: over the windows as wide as them, over the door 1.65 m across; three of them on the band
    assert [r for _, r, _ in giurnoli.FANS] == [giurnoli.R_SIDE, giurnoli.R_MID, giurnoli.R_SIDE]
    assert abs(2 * giurnoli.R_MID - 1.65) < 0.02
    # the upper floor's windows over the ground floor's, the middle bay over the door
    assert [round((a + b) / 2, 3) for a, b, _, _ in giurnoli.FW_HOLES] == [giurnoli.BAY_L, giurnoli.BAY_R]
    assert abs(giurnoli.BAY_M - sum(giurnoli.DOOR) / 2) < 1e-9
    # every opening inside the front, none over another's band or cornice
    for x0, x1, y0, y1 in giurnoli.GF_HOLES + giurnoli.FAN_HOLES + giurnoli.FW_HOLES + giurnoli.W2_HOLES:
        assert -hw + 0.7 < x0 < x1 < hw - 0.7
    assert giurnoli.HEAD < giurnoli.BAND[0] and giurnoli.BAND[1] + giurnoli.R_MID + giurnoli.ARCHI < giurnoli.FLOORC[0]
    assert giurnoli.CROWN[2] < giurnoli.BAND2[0] and giurnoli.W2[2] + 0.2 < giurnoli.FRIEZE[0]


def test_heights_from_the_lidar():
    # the eaves at 14 m, the roof's two ridges 4 and 10 m back at 14.9 and 14.7 m, the valley between them
    assert abs(giurnoli.EAVE - 14.0) < 0.15
    zs = [z for z, _ in giurnoli.RIDGES]
    ys = [y for _, y in giurnoli.RIDGES]
    assert zs == sorted(zs, reverse=True) and abs(zs[-1] - giurnoli.FOOT[2][1]) < 0.05
    assert abs(ys[1] - 14.9) < 0.15 and abs(ys[3] - 14.7) < 0.15 and ys[2] < 14.0
    assert max(s.get("top", 0.0) for s in COMMITTED["collide"]) <= 15.0
    assert abs(COMMITTED["y"] - 1.55) < 0.05


def test_the_shop_is_walkable_through_its_open_door():
    solid = solids(COMMITTED["collide"])
    x0, x1, zf, zb = giurnoli.ROOM
    mid = giurnoli.BAY_M
    # from the square through the door to the counter and the back shelves: nothing in the way
    walk = LineString([(mid, 3.0), (mid, -1.5), (0.4, -3.3), (0.4, -7.0)])
    assert not any(s.intersects(walk) for s in solid)
    # elsewhere the front is a wall: through either window, or the corners
    for x in (giurnoli.BAY_L, giurnoli.BAY_R, -4.4, 4.4):
        assert any(s.intersects(LineString([(x, 1.0), (x, -1.5)])) for s in solid), x
    # and the shop is closed round: its side walls, the back
    for line in (((x0 + 0.5, -4.0), (x0 - 1.0, -4.0)), ((x1 - 0.5, -4.0), (x1 + 1.0, -4.0)),
                 ((0.0, -6.5), (0.0, -9.0))):
        assert any(s.intersects(LineString(line)) for s in solid), line
    # one stands on the shop's floor, the marble step at the door included, not on the terrain under it; the ceiling
    # high over the eyes (1.7 m)
    floors = [s for s in COMMITTED["collide"] if "floor" in s]
    assert all(abs(f["h"] - giurnoli.FLOOR) < 1e-9 for f in floors)
    room = [f["floor"] for f in floors if f["floor"][3] - f["floor"][1] > 5.0][0]
    assert room == [round(v, 2) for v in (x0, zb, x1, zf)]
    step = [f["floor"] for f in floors if f["floor"] != room][0]
    assert step[0] <= giurnoli.DOOR[0] and step[2] >= giurnoli.DOOR[1] and step[1] <= zf and step[3] > 0.0
    assert giurnoli.CEIL - giurnoli.FLOOR > 1.7 + 1.0
    # the furniture stands in the room, clear of the door's way
    for s in solid:
        if s.within(Polygon([(x0, zf), (x1, zf), (x1, zb), (x0, zb)]).buffer(0.01)):
            assert not s.intersects(LineString([(mid, zf), (mid, -2.0)]))


def test_the_lights_of_the_shop_and_the_front():
    x0, x1, zf, zb = giurnoli.ROOM
    inside = [p for p in COMMITTED["lights"] if p[2] < zf]
    assert len(inside) == 2
    for x, y, z in inside:
        assert x0 < x < x1 and zb < z < zf and giurnoli.FLOOR < y < giurnoli.CEIL


def test_giurnoli_cites_the_photos_and_the_open_data():
    cited = [s["photo"] for s in COMMITTED["sources"]]
    own = [c for c in cited if c.startswith("own:Francesco")]
    assert len(own) == 5 and all("photo sent by the contributor" in c for c in own)
    for prefix in ("lidar:", "ortho:", "survey:"):
        assert any(c.startswith(prefix) for c in cited)
    # no commercial map imagery among them
    text = json.dumps(COMMITTED["sources"]).lower()
    for banned in ("google", "street view", "apple maps", "bing", "yandex"):
        assert banned not in text
    assert COMMITTED["license"] == "CC BY-SA 4.0"
