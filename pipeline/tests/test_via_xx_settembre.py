"""The first stretch of Via XX Settembre (generated models, assets/src/via_xx_settembre.py): both sides build within
their budget, validate and match the committed model.json; every house stands on the published world's outline it
replaces and the carve takes those outlines out, but not the lanes or the houses round them; no. 41 and the
tobacconist's are laid out as in the contributor's photo; the heights follow the LiDAR; the sources are cited.
And the west end of the street (pipeline/heroes/src/via_xx_settembre.py) is paved like the rest of it, not asphalt."""
import importlib.util
import json
import math
import sys
from pathlib import Path

from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))

from overrides import GENERATED_MODELS, carved_area, validate_model  # noqa: E402

spec = importlib.util.spec_from_file_location("via_xx_settembre", ROOT / "assets" / "src" / "via_xx_settembre.py")
xx = importlib.util.module_from_spec(spec)
spec.loader.exec_module(xx)

NAMES = ("via_xx_settembre_nord", "via_xx_settembre_sud")
COMMITTED = {n: json.loads((ROOT / "assets" / "models" / n / "model.json").read_text()) for n in NAMES}
# what must stay: the lane between no. 41 and the tobacconist's (Via Don Nicolo Segni), the lane across the street
# and the one before the red house (LiDAR: ground), the house west of that lane, the tall house behind no. 41's
# terrace, the square
KEEP = [(3306.0, -610.0), (3303.0, -588.0), (3362.0, -575.0), (3292.0, -592.0), (3297.0, -620.0), (3392.0, -585.0)]


def world(x, z, m):
    c, s = math.cos(m["yaw"]), math.sin(m["yaw"])
    return (m["x"] + x * c + z * s, m["z"] - x * s + z * c)


def test_both_sides_build_validate_and_match_the_committed_json(tmp_path):
    tris = xx.build_glbs(tmp_path)
    for n in NAMES:
        meta = json.loads((tmp_path / n / "model.json").read_text())
        assert validate_model(meta, tmp_path / n / "model.glb") == []
        assert 5_000 < tris[n] < 150_000
        assert meta == COMMITTED[n], n
        # rebuilt at publish time (build_generated_models), the GLB not committed
        assert n in GENERATED_MODELS
        assert f"assets/models/{n}/model.glb" in (ROOT / ".gitignore").read_text()
        assert len(meta["hide"]) <= 16


def test_each_house_stands_on_the_world_outline_it_replaces():
    for h in xx.HOUSES:
        poly, a, b = xx.house_outline(h)
        if "block" in h:
            # a slice of the world's block, its street front on the block's
            assert poly.difference(Polygon(h["block"]).buffer(0.01)).area < 0.01, h["id"]
            f0, f1 = xx._front_edge(h["block"])
            front = LineString([f0, f1])
            assert front.distance(Point(a)) < 0.01 and front.distance(Point(b)) < 0.01, h["id"]
            # and its fronts fit their bays
            for A, B, sp in xx.house_fronts(h, poly, a, b):
                L = math.hypot(B[0] - A[0], B[1] - A[1])
                assert all(0.5 < x < L - 0.5 for x in sp["bays"]), h["id"]
    # the houses of a side meet at most in slivers where an open end runs past its block (build_side clips them
    # off the later house), never one inside the other
    for side in "NS":
        polys = [xx.house_outline(h)[0] for h in xx.HOUSES if h["side"] == side]
        for i, p in enumerate(polys):
            for q in polys[i + 1:]:
                assert p.intersection(q).area < 1.0


def test_the_carve_takes_the_old_houses_out_and_nothing_round_them():
    carved = carved_area([{**COMMITTED[n], "slug": n} for n in NAMES])
    olds = [xx.N0, xx.N1, xx.N2] + [list(xx.house_outline(h)[0].exterior.coords) for h in xx.HOUSES if "block" in h]
    for ring in olds:
        assert Polygon(ring).difference(carved.buffer(0.05)).area < 0.5
    for p in KEEP:
        assert not carved.contains(Point(p)), p
    # every hide box lies inside one of the old outlines
    for n in NAMES:
        m = COMMITTED[n]
        for x0, z0, x1, z1 in m["hide"]:
            box = Polygon([world(x, z, m) for x, z in ((x0, z0), (x1, z0), (x1, z1), (x0, z1))])
            assert any(box.difference(Polygon(r).buffer(0.05)).area < 0.05 for r in olds), (n, x0, z0)


def test_no_41_as_in_the_photo():
    W = math.hypot(xx.P1[0] - xx.P0[0], xx.P1[1] - xx.P0[1])
    door = [o for o in xx.OPEN41 if o[2] == "door41"][-1]
    # the door with the plaque stands about two metres from the corner on the lane, the upper floor reaches over
    # its left jamb, the terrace and its balustrade east of it
    assert 1.8 < W - (door[0] + door[1] / 2) < 2.8
    assert abs(xx.UPPER41 - (door[0] - door[1] / 2)) < 0.6
    assert xx.GF41 < xx.CORNICE41 < xx.EAVE41 < xx.TOP41
    # the terrace at the LiDAR's 5.3 m over the street (to its floor and balustrade), the upper floor's roof at 10 m
    assert 4.8 < xx.CORNICE41 < 5.4 and 9.6 < xx.TOP41 < 10.4
    # the tobacconist's cut corner: a short face, turned half way between the lane and the street
    tab = next(h for h in xx.HOUSES if h["id"] == "n_tabacchi")
    (a, b, sp) = tab["fronts"][0]
    assert 2.0 < math.hypot(b[0] - a[0], b[1] - a[1]) < 2.5
    assert [k for _, _, k in sp["gfo"]] == ["archshop"] and sp["upper"] == ["b"]


def test_heights_follow_the_lidar():
    # the tops over each house's ground (LiDAR 2008, DSM over the terrain, rounded)
    lidar = {"n_tabacchi": 9.4, "n_salmone": 13.8, "n_azzurro": 9.6, "s_ristorante": 10.6, "s_rosa": 13.5,
             "s_pesca": 14.5, "s_paglia": 8.0, "s_rosso": 12.8}
    for h in xx.HOUSES:
        if h["id"] in lidar:
            assert abs(h["top"] - lidar[h["id"]]) < 0.3, h["id"]
            eave = max(sp["eave"] + sp["parapet"] for _, _, sp in xx.house_fronts(h, *xx.house_outline(h)))
            assert eave <= h["top"] + 0.05, h["id"]


def test_the_sources_are_cited():
    for n in NAMES:
        cited = [s["photo"] for s in COMMITTED[n]["sources"]]
        assert sum(c.startswith("own:Francesco") for c in cited) == 2
        for prefix in ("dbgt:", "lidar:", "ortho:", "osm:"):
            assert any(c.startswith(prefix) for c in cited)
        assert COMMITTED[n]["license"] == "CC BY-SA 4.0"


def test_the_west_end_is_paved_like_the_rest_of_the_street():
    heroes = ROOT / "pipeline" / "heroes"
    hero = json.loads((heroes / "via_xx_settembre.json").read_text())
    surfs = hero["surfaces"]
    assert {s["material"] for s in surfs} == {"porfido_marciapiede", "cordolo_granito", "sanpietrini"}
    paved = unary_union([Polygon(s["polygon"]).buffer(0) for s in surfs])
    # mid-street between facing house numbers (regional civici): 179 and 134 by the crossing with Via Porta Cassebba,
    # 141 and 118, 107 and 104 by the bend
    for p in ((3093.9, -574.65), (3134.25, -598.7), (3185.25, -625.3)):
        assert paved.contains(Point(p)), p
    # no longer asphalt there, and no paving over another hero area's or another street's asphalt
    roads = json.loads((ROOT / "pipeline" / "overrides" / "roads.json").read_text())
    asphalt = unary_union([Polygon(r).buffer(0) for a in roads["asphalt"] for r in a["rings"]])
    assert paved.intersection(asphalt).area < 0.5
    others = unary_union([Polygon(s["polygon"]).buffer(0) for f in heroes.glob("*.json") if f.stem != "via_xx_settembre"
                          for s in json.loads(f.read_text()).get("surfaces", [])])
    # (at most slivers a few cm wide where the side streets' paving meets it: the pieces are simplified by 4 cm)
    assert paved.intersection(others).area < 1.5
    # the zebra crossing of Via Corvetto at the crossing stays on the asphalt, west of the paving
    zebra = next(c for c in roads["crossings"] if c["street"] == "Via Corvetto" and abs(c["x"] - 3089.4) < 1)
    assert not paved.contains(Point(zebra["x"], zebra["z"]))
    assert asphalt.contains(Point(zebra["x"], zebra["z"]))
    # about 126 m of street 8 m wide, a pavement on each side
    assert 900 < paved.area < 1200
    pavement = sum(Polygon(s["polygon"]).area for s in surfs if s["material"] == "porfido_marciapiede")
    assert 200 < pavement < 270
    cited = [s["photo"] for s in hero["sources"]]
    assert any(c.startswith("own:Francesco") for c in cited)
    for prefix in ("dbgt:", "ppr:", "osm:"):
        assert any(c.startswith(prefix) for c in cited)


def test_the_mouth_on_piazza_carlo_emanuele_is_open():
    """Issue #352: the ficus row, gravel bed, kerb strip and granite cubes of Piazza Carlo Emanuele ran
    straight across the mouth of Via XX Settembre, so there was no road entrance from the waterfront.
    The opening is asphalt wall to wall between the two palazzi (~9.3 m between their real corners, not
    symmetric about the OSM centreline: north front 3.6 m north of it, red palazzo 5.7 m south), flared at
    the carriageway, with nothing
    standing in it and the flanking trees and cubes still there."""
    hero = json.loads((ROOT / "pipeline" / "heroes" / "piazza_carlo_emanuele.json").read_text())
    A, B = (3393.0, -579.9), (3407.7, -576.3)          # OSM centreline nodes of the mouth
    L = math.hypot(B[0] - A[0], B[1] - A[1])
    u = ((B[0] - A[0]) / L, (B[1] - A[1]) / L)

    def along(p):
        v = (p[0] - A[0], p[1] - A[1])
        return v[0] * u[0] + v[1] * u[1], abs(v[0] * u[1] - v[1] * u[0])   # t east of A, distance off axis

    def pt(t, d=0.0):                                  # d south of the centreline
        return Point(A[0] + u[0] * t - u[1] * d, A[1] + u[1] * t + u[0] * d)

    asphalt = unary_union([Polygon(s["polygon"]).buffer(0) for s in hero["surfaces"] if s["material"] == "asphalt"])
    paving = unary_union([Polygon(s["polygon"]).buffer(0) for s in hero["surfaces"]
                          if s["material"] in ("cubetti", "cubetti_arc", "gravel", "basalt", "granite_slabs")])
    porphyry = unary_union([Polygon(s["polygon"]).buffer(0) for s in hero["surfaces"]
                            if s["material"] == "porphyry_setts"])
    for t in (-11.5, -6, -2, 2, 6, 9):                 # the mouth is asphalt, not setts, right up to the
        # line of the palazzi corners at t=-12 (owner photo 2026-12-17: no sanpietrini strip before them)
        assert asphalt.contains(pt(t)), t
        assert not porphyry.contains(pt(t)), t
    assert asphalt.contains(pt(20))                     # continuous with the carriageway
    # wall to wall precisely: asphalt reaches both palazzo fronts inside the street, no further
    assert asphalt.contains(pt(0, -3.5)) and not asphalt.contains(pt(0, -3.8))
    assert asphalt.contains(pt(0, 5.6)) and not asphalt.contains(pt(0, 5.9))
    assert asphalt.contains(pt(-11.9, -3.5)) and asphalt.contains(pt(-11.9, 5.6))   # both corners reached
    # and it tapers back at the kerb, clear of the south ficus and its gravel bed
    assert not asphalt.contains(pt(9.26, 5.45))
    for t in (-2, 2, 6, 9):                            # no pavement, bed or kerb strip left across it
        assert not paving.contains(pt(t)), t
    zebra = unary_union([Polygon(s["polygon"]).buffer(0) for s in hero["surfaces"] if s["material"] == "zebra"])
    assert zebra.contains(pt(1))                        # the crossing forward into the street, west of the ficus row
    assert not zebra.contains(pt(9.1))                  # not among the trees, and not east on the carriageway
    assert not zebra.contains(pt(13))
    for t in hero["trees"]:                             # no trunk in the opening, flanks stay
        tt, dd = along((t["x"], t["z"]))
        assert not (-12 < tt < 19 and dd < 4.0 and not (abs(t["z"] + 572.4) < 0.1)), t
    assert any(abs(t["z"] + 572.4) < 0.1 for t in hero["trees"])       # south ficus, 2 m further south (owner)
    assert any(abs(t["z"] + 566.6) < 0.1 for t in hero["trees"])
    assert any(abs(t["z"] + 586.0) < 0.1 for t in hero["trees"])       # and the row resumes north
    gravel = [Polygon(s_["polygon"]).buffer(0) for s_ in hero["surfaces"] if s_["material"] == "gravel"]
    south = [t for t in hero["trees"] if abs(t["z"] + 572.4) < 0.1 or abs(t["z"] + 566.6) < 0.1]
    assert any(all(g.contains(Point(t["x"], t["z"])) for t in south) for g in gravel)   # both on one gravel bed
    # the mouth asphalt is drawn right after the carriageway asphalt, at its height: no raised step,
    # and in the carriageway's own material and colour
    mats = [s_["material"] for s_ in hero["surfaces"]]
    mouth = hero["surfaces"][mats.index("asphalt") + 1]
    assert mouth["material"] == "asphalt" and mouth["color"] == "#77797a"
    for p in hero["props"]:
        if "x" in p:
            tt, dd = along((p["x"], p["z"]))
            assert not (-12 < tt < 19 and dd < 4.0), p
    cubes = [p["z"] for p in hero["props"] if p.get("asset") == "granite_cube"]
    assert any(abs(z + 584.0) < 0.1 for z in cubes) and any(abs(z + 567.0) < 0.1 for z in cubes)
    # the car graph already routes in through the mouth (one-way west, OSM): navigator and NPC cars
    nav = json.loads((ROOT / "pipeline" / "overrides" / "nav.json").read_text())
    mouth = [e for e in nav["edges"] if nav["names"][e[4]] == "Via Venti Settembre"
             and nav["nodes"][e[0]] == [3407.7, -576.3] and nav["nodes"][e[1]] == [3393, -579.9]]
    assert mouth and mouth[0][2] & 1 and mouth[0][2] & 2               # cars and foot
