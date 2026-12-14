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
    # south of Garibaldi only the uniform sidewalk slab floor (owner
    # 2026-12-12: random texture strip there); inland the Garibaldi channel
    # itself shifts south to x~-62.6 at z=-56 (wall-following strip)
    assert floors and all(f[0] >= -65.0 for f in floors)
    assert any(f[0] == -50.5 and f[2] == -45.7 for f in floors)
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
    # the hero ground paving is cut exactly under the trapezoidal promenade slab (its
    # asphalt poked through as black blotches, owner screenshot 2026-12-12), under the
    # sanpietrini mouths and Bar Napoleone's pavement, and nowhere else. The harbour
    # kerb is parallel to the Corso Cavour median, not to the facades (owner orthophoto
    # check 2026-12-12: "il marciapiede sembra parallelo allo spartitraffico"):
    # kerb z = 17.5 + 0.0752 x, so the pavement deepens from Via Garibaldi to Partenope
    assert partenope.KERB_SLOPE == 0.0752
    assert abs(partenope.kerb_z(-45.7) - 14.06) < 0.01     # Via Garibaldi mouth
    assert abs(partenope.CROSSING_Z - partenope.kerb_z(-8.8)) < 1e-9  # sidewalk east corner on the crossing line (owner 2026-12-13)
    assert partenope.kerb_z(0.0) == 17.5                    # Partenope centre
    assert partenope.META["ground_cut"] == [
        [[-8.8, 0.0], [13.5, 0.0], [13.5, 4.9], [24.2, 4.9],
         [24.2, round(partenope.kerb_z(24.2), 2)], [-8.8, round(partenope.kerb_z(-8.8), 2)]],
        [[-14.07, 0.0], [-8.8, 0.0],
         [-8.8, round(partenope.CROSSING_Z, 2)],
         [-14.07, round(partenope.CROSSING_Z, 2)]],
        [[-39.3, 0.4], [-14.07, 0.4], [-14.07, round(partenope.CROSSING_Z, 2)],
         [-39.3, round(partenope.kerb_z(-39.3), 2)]],
        # Garibaldi cut follows the wall-to-wall channel, widened 1.5 m
        # past both walls (grey triangular terrain patches poked in along
        # the edges, owner aerial 2026-12-12; strip must touch the right
        # building, owner top screenshot 2026-12-13)
        [[round(partenope.garibaldi_south_x(z) - 1.5, 2), z]
         for z in (0.0, -12.24, -32.67, -52.47, -56.0)]
        + [[round(partenope.garibaldi_north_x(z) + 1.5, 2), z]
           for z in (-56.0, -48.42, -34.24, -14.75, 0.0)]
        + [[-37.8, round(partenope.kerb_z(-37.8) + partenope.SETTS_OVERHANG, 2)],
           [-47.2, round(partenope.kerb_z(-47.2) + partenope.SETTS_OVERHANG, 2)]],
        # south/left slab of Via Garibaldi, cut under the slab only: cutting
        # inland left a hole west of the building line, water showing through
        # as the pale-blue patch by the pergola (owner screenshot 2026-12-13)
        [[-50.5, 0.0], [-45.7, 0.0],
         [-45.7, round(partenope.kerb_z(-45.7) + partenope.SETTS_OVERHANG, 2)],
         [-50.5, round(partenope.kerb_z(-50.5) + partenope.SETTS_OVERHANG, 2)]]]
    # the sanpietrini mouth is a road at Corso Cavour asphalt level, BELOW the slabs, with
    # dropped-kerb ramps at the zebra ends (owner correction 2026-12-12: "la strada è sopra
    # il marciapiede, deve essere allo stesso livello di via Cavour"); the setts keep the
    # full 6.4 m width between the buildings from the building line (z=0) to the harbour
    assert partenope.ROAD_TOP == -0.26 and partenope.SLAB_TOP == -0.14
    # the setts reach Corso Cavour and run 1.2 m past the slanted kerb line, flush
    # into the asphalt: no hero gravel strip at the mouth end (owner audit), and
    # not protruding further (owner 2026-12-12: "la strada ora sporge troppo")
    # sidewalk only 12 cm above the road, like the one to the left -- not a
    # raised platform (owner screenshot 2026-12-13)
    assert partenope.SLAB_TOP - partenope.ROAD_TOP == 0.12
    assert {"floor": [-14.07, 0.0, -8.8,
                      round(partenope.kerb_z(-8.8) + partenope.SETTS_OVERHANG, 2)],
            "h": partenope.ROAD_TOP} in partenope.META["collide"]
    # stepped slab floors follow the trapezoid: no floor reaches past the kerb by
    # more than half a step's rise, and the southern floors are shallower than the north
    slab_floors = [c["floor"] for c in partenope.META["collide"]
                   if "floor" in c and c["h"] == partenope.SLAB_TOP]
    assert slab_floors
    for f in slab_floors:
        assert f[3] <= max(partenope.kerb_z(f[2]), partenope.CROSSING_Z) + 0.1
    # Napoleone sidewalk corner reaches the crossing line at the incrocio
    assert max(f[3] for f in slab_floors if f[2] <= -14.07) == round(partenope.CROSSING_Z, 2)
    assert max(f[3] for f in slab_floors if f[0] >= 13.5) > 18.5
    assert {"deck": [-8.8, 4.9, -7.5, 9.1], "y": [partenope.ROAD_TOP, partenope.SLAB_TOP],
            "along": "x"} in partenope.META["collide"]
    assert {"deck": [-15.37, 4.9, -14.07, 9.1], "y": [partenope.SLAB_TOP, partenope.ROAD_TOP],
            "along": "x"} in partenope.META["collide"]
    assert any(f[0] == -7.5 and f[1] == 0.0 and f[3] > 16.9 for f in floors)
    # palm planter grass sits proud of the white rim, never coplanar with it (owner
    # screenshot 2026-12-12: white glitch patches through the grass under the palms)
    assert partenope.PALM_GRASS_TOP > partenope.PALM_RIM_TOP + 0.03
    assert partenope.PALM_GRASS_SIZE[0] < partenope.PALM_PLANTER_SIZE[0]
    assert partenope.PALM_GRASS_SIZE[1] < partenope.PALM_PLANTER_SIZE[1]
    # six trees in two rows, all shifted south/left (owner photo 2026-12-12): three SMALL
    # olive-like trees in the front row by the kerb, in front of the THREE big whitewashed
    # ficus on the building side of them and a little further left/south (owner
    # 2026-12-12: palms and big trees stay, "mettere gli alberi piccoli davanti a quelli
    # grossi quindi un pochino più a sinistra"), the southernmost big one squarely in
    # front of Via Porcile's mouth but clear of the carriageway (x > -8.8) and the zebra
    assert any(f[0] >= 13.5 and f[1] == 4.9 and f[3] > 18.5 for f in floors)
    assert partenope.SMALL_TREE_CENTRES_X == (-7.6, -1.6, 4.4)
    assert partenope.BIG_TREE_CENTRES_X == (-7.0, -1.0, 5.0)
    assert all(abs((bx - sx) - 0.6) < 1e-9 for sx, bx in zip(partenope.SMALL_TREE_CENTRES_X, partenope.BIG_TREE_CENTRES_X))
    assert partenope.SMALL_TREE_CENTRES_X[0] - 0.85 > partenope.ZEBRA_ROAD_X[1]
    assert partenope.BIG_TREE_CENTRES_X[0] - 1.1 > partenope.ZEBRA_ROAD_X[1]
    # the olive/ficus beds have no static collide box: the trees are editable
    # objects now and their colliders follow them (owner 2026-12-14)
    assert [c for c in partenope.META["collide"] if c.get("top") == 0.1] == []
    # black slatted iron benches facing the sea, with collision (owner photo); the left
    # bench is exactly between the first and second big ficus trunks and ALIGNED
    # with them (owner 2026-12-12): midpoint x, centre z on the trunk row line,
    # clear of both ficus beds and of the Via Porcile carriageway
    assert partenope.LEFT_BENCH_CENTRE == (
        (partenope.BIG_TREE_CENTRES_X[0] + partenope.BIG_TREE_CENTRES_X[1]) / 2,
        partenope.BIG_TREE_CENTRE_Z)
    assert [c for c in partenope.META["collide"] if c.get("top") == 0.75] == []   # benches editable too
    assert any(f[0] == -38.0 and f[1] == 0.4 for f in floors)
    # Napoleone pavement full depth facade->cobbles (owner 2026-12-12, right of Via
    # Garibaldi): no gravel dehors strip left, ramp notch floored by its deck, and the
    # ramps span the zebra width (bars z 5.05..8.95), not a narrower slot
    assert partenope.NAPOLEONE_PAVEMENT_Z0 == 0.4
    assert partenope.RAMP_Z[0] < partenope.ZEBRA_CENTRE_Z - partenope.ZEBRA_BAR_LENGTH / 2
    assert partenope.RAMP_Z[1] > partenope.ZEBRA_CENTRE_Z + partenope.ZEBRA_BAR_LENGTH / 2
    assert {"floor": [-39.3, 0.4, -38.0, 4.9], "h": -0.14} in partenope.META["collide"]
    assert any(f[0] == -39.3 and f[1] == 9.1 and f[3] < 14.7 for f in floors)
    # every zebra bar lies wholly on the 6.4 m sanpietrini carriageway, with a margin from
    # both edges, and its length stays on the setts too (owner correction 2026-12-12: the
    # stripes ran out onto the slab/asphalt)
    road_x0, road_x1 = partenope.ZEBRA_ROAD_X
    assert (road_x0, road_x1) == (-14.07, -8.8)  # sidewalk on palazzo corner line to the crossing (owner 2026-12-13)
    for xc in partenope.ZEBRA_BAR_CENTRES_X:
        assert xc - partenope.ZEBRA_BAR_WIDTH / 2 >= road_x0 + 0.15
        assert xc + partenope.ZEBRA_BAR_WIDTH / 2 <= road_x1 - 0.15
    assert partenope.ZEBRA_CENTRE_Z - partenope.ZEBRA_BAR_LENGTH / 2 > 0.0
    assert partenope.ZEBRA_CENTRE_Z + partenope.ZEBRA_BAR_LENGTH / 2 < partenope.CROSSING_Z
    # the two palms are centred as a pair along the terrace frontage and shifted south/left
    # (owner corrections 2026-12-12): quarter/three-quarter points, equal end margins, pair
    # centre = frontage centre, planters wholly inside the frontage and clear of the crossing
    assert partenope.PALM_CENTRES_X == (-1.13, 3.20)
    fx0, fx1 = partenope.PALM_FRONTAGE_X
    p0, p1 = partenope.PALM_CENTRES_X
    assert abs((p0 + p1) / 2 - (fx0 + fx1) / 2) < 0.02
    assert abs((p0 - fx0) - (fx1 - p1)) < 0.02
    assert fx0 < p0 - 1.875 and p1 + 1.875 < fx1 + 0.5
    assert p0 - 1.875 > road_x1
    # no ficus in the middle of Via Porcile's mouth (owner correction 2026-12-12): the hero
    # ficus row is interrupted by the street between Bar Napoleone and Partenope
    hero = json.loads((ROOT / "pipeline" / "heroes" / "piazza_carlo_emanuele.json").read_text())
    assert all(abs(t["x"] - 3432.37) > 1.5 or abs(t["z"] + 707.8) > 1.5 for t in hero["trees"])
    # no big ficus in front of Partenope's veranda/awning and terrace (owner correction
    # 2026-12-12); the row resumes north of the building and south at Bar Napoleone
    for gone_x, gone_z in ((3433.38, -713.6), (3434.39, -719.4), (3435.89, -725.2)):
        assert all(abs(t["x"] - gone_x) > 1.5 or abs(t["z"] - gone_z) > 1.5 for t in hero["trees"])
    assert any(abs(t["z"] + 731.0) < 0.1 for t in hero["trees"])
    # south of Via Garibaldi the pavement edge and ficus row are aligned with the
    # Bar Napoleone kerb across the mouth, parallel to the spartitraffico (owner
    # red line 2026-12-12): the trees of that stretch sit on one straight line
    # 3.1 m inside a kerb through the Garibaldi corner (3427.2, -673.2)
    south = [t for t in hero["trees"] if -674 < t["z"] < -644 and t.get("species") == "ficus_microcarpa"]
    assert len(south) == 5
    for a, b in zip(south, south[1:]):
        assert abs((b["x"] - a["x"]) / (b["z"] - a["z"]) + 0.395) < 0.01
    assert abs(south[0]["x"] + 3.1 - 3427.2) < 0.15

    # Bar Napoleone pavement runs its whole frontage at the extension piece's depth, its
    # four big ficus aligned with Partenope's three on one row line (z=13.4, 6 m pitch,
    # interrupted only by Via Porcile), and Via Garibaldi's mouth is built exactly like
    # Via Porcile's: sanpietrini at Cavour level, zebra wholly on the setts, ramp and
    # slab pavement on the Napoleone side only -- NO sidewalk slab south/left of the
    # road (owner 2026-12-12: "a sinistra della strada di sinistra c'è un
    # marciapiede, levalo"), no tree in the road
    assert partenope.NAPOLEONE_PAVEMENT_X == (-39.3, -14.07)
    assert partenope.NAPOLEONE_BIG_TREE_CENTRES_X == (-37.0, -31.0, -25.0, -19.0)
    row = sorted(partenope.NAPOLEONE_BIG_TREE_CENTRES_X + partenope.BIG_TREE_CENTRES_X)
    assert [b - a for a, b in zip(row, row[1:])] == [6.0, 6.0, 6.0, 12.0, 6.0, 6.0]  # 12 = Porcile gap
    assert partenope.GARIBALDI_ROAD_X == (-45.7, -39.3)
    assert {"floor": [-45.7, 0.0, -39.3,
                      round(partenope.kerb_z(-39.3) + partenope.SETTS_OVERHANG, 2)],
            "h": partenope.ROAD_TOP} in partenope.META["collide"]
    # Garibaldi road runs inland sloped with the terrain (owner 2026-12-12:
    # "la strada deve essere più lunga"), deck collision along z; road type
    # from the owner's Mercato Civico screenshot: sanpietrini centre with
    # stone-slab edges, continued uniform the full length alongside the
    # building on the right to where it ends (z=-56)
    assert partenope.GARIBALDI_INLAND_Z == -56.0
    assert partenope.GARIBALDI_EDGE == 1.0 and partenope.GARIBALDI_KERB == 0.15
    # centro-storico composite up to the palazzo corner (owner 2026-12-13):
    # porphyry pavement + granite kerb photo textures, fan cubetti centre
    psrc_g = (ROOT / "assets" / "src" / "partenope.py").read_text()
    assert "porfido_marciapiede_p" in psrc_g and "cordolo_granito_p" in psrc_g
    assert "sanpietrini_fan_p" in psrc_g and "fan_sanpietrini_texture" in psrc_g
    # deck in flights following the measured DTM profile, proud of the
    # terrain the whole way (owner aerial 2026-12-12: grey asphalt triangles
    # poked through the old 0.38 profile inland); carve/cut widened past
    # both edges for the same reason
    assert partenope.GARIBALDI_INLAND_TOP >= 0.6
    # strip follows the road shape wall to wall (owner top screenshot
    # 2026-12-13: it did not touch the building on the right): channel
    # shifts south inland, width stays ~6.3-6.7 m the whole length
    for z in (0.0, -12.24, -20.0, -34.24, -48.42, -56.0):
        w = partenope.garibaldi_north_x(z) - partenope.garibaldi_south_x(z)
        assert 6.1 < w < 6.8, (z, w)
    assert partenope.garibaldi_north_x(-56.0) < -55.0
    assert partenope.garibaldi_south_x(-56.0) < -62.0
    decks = [c for c in partenope.META["collide"]
             if c.get("deck") and c["deck"][3] <= 0.0 and c["deck"][1] >= -56.0
             and c.get("along") == "z"]
    assert len(decks) == 14
    assert max(d["y"][0] for d in decks) == partenope.GARIBALDI_INLAND_TOP
    assert any(min(pt[0] for pt in cut) < -63.0 and min(pt[1] for pt in cut) == -56.0
               for cut in partenope.META["ground_cut"])
    assert any(min(pt[1] for pt in cut) == -56.0 for cut in partenope.META["ground_cut"])
    assert not hasattr(partenope, "GARIBALDI_SOUTH_PAVEMENT_X")
    # south of Garibaldi: SAME tipologia as the piazza sidewalk to its left
    # (owner 2026-12-12: uniform slab fixed but must match the left side) --
    # cubetti walkway, gravel bed, dark basalt bands round the ficus
    psrc = (ROOT / "assets" / "src" / "partenope.py").read_text()
    assert "piazza_cubetti" in psrc and "piazza_gravel" in psrc
    assert "piazza_basalt" in psrc and "piazza_basalt_dark" in psrc
    assert "kerb_z(gx0) - 5.1" in psrc and "kerb_z(gx0) - 1.6" in psrc
    assert all(c.get("floor", [0])[0] >= -65.0 for c in partenope.META["collide"])
    assert all(min(pt[0] for pt in cut) >= -65.0 for cut in partenope.META["ground_cut"])
    assert {"deck": [-39.3, 4.9, -38.0, 9.1], "y": [partenope.ROAD_TOP, partenope.SLAB_TOP],
            "along": "x"} in partenope.META["collide"]
    gx0, gx1 = partenope.GARIBALDI_ROAD_X
    for xc in partenope.GARIBALDI_ZEBRA_BAR_CENTRES_X:
        assert xc - partenope.ZEBRA_BAR_WIDTH / 2 >= gx0 + 0.4
        assert xc + partenope.ZEBRA_BAR_WIDTH / 2 <= gx1 - 0.4
    for gone_x, gone_z in ((3431.35, -702.0), (3429.35, -696.2), (3426.84, -690.4),
                           (3424.36, -684.6), (3422.27, -678.8)):
        assert all(abs(t["x"] - gone_x) > 1.5 or abs(t["z"] - gone_z) > 1.5 for t in hero["trees"])


def _inside(pt, ring):
    x, z = pt
    inside = False
    for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]):
        if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax:
            inside = not inside
    return inside


def test_garibaldi_south_open_strip_is_paved():
    # The channel ground_cut is widened 1.5 m past both walls, but the
    # composite paving stops 0.05 m short of each wall. On the south side
    # from the building line to the Mercato corner (z 0..-12.24) that
    # widening is open piazza: cut from the hero paving and covered by
    # nothing, the water showed through as a pale-blue strip beside the
    # pergola (owner screenshot 2026-12-13, still there after c7ffcec).
    # The model now lays porphyry pavement over exactly that strip.
    channel = partenope.META["ground_cut"][3]
    strip = ([(partenope.garibaldi_south_x(z) - 1.5, z)
              for z in (0.0, -4.0, -8.0, -12.24)]
             + [(partenope.garibaldi_south_x(z) - 0.05, z)
                for z in (-12.24, -8.0, -4.0, 0.0)])
    for z in (-0.5, -3.0, -6.0, -9.0, -11.5):
        pt = (partenope.garibaldi_south_x(z) - 0.8, z)
        assert _inside(pt, channel), pt        # hero paving is cut here...
        assert _inside(pt, strip), pt          # ...and the model paves it
    psrc = (ROOT / "assets" / "src" / "partenope.py").read_text()
    assert "(-12.24, -8.0), (-8.0, -4.0), (-4.0, 0.0)" in psrc
    # No second uncovered segment: inland of the Mercato corner the south
    # widening runs inside the buildings south of the wall, and the north
    # widening inside the palazzo/block north of its wall, the whole length.
    for z in (-20.0, -40.0, -55.0):
        assert partenope.garibaldi_south_x(z) - 0.8 < partenope.garibaldi_south_x(z)
        assert _inside((partenope.garibaldi_south_x(z) - 0.8, z), channel)
    for z in (-6.0, -20.0, -40.0, -55.0):
        assert _inside((partenope.garibaldi_north_x(z) + 0.8, z), channel)


def test_partenope_props_are_editable_objects(tmp_path, monkeypatch):
    # Andrea 2026-12-14: the dehors vases could not be selected or removed in
    # the editor because every prop was baked into the merged model. They are
    # individual edit__ nodes now (houses.Builder.editable), like Bar Sud's.
    monkeypatch.setattr(partenope, "MODELS", tmp_path)
    partenope.build_glbs()
    glb = (tmp_path / "pizzeria_partenope" / "model.glb").read_bytes()
    gltf = json.loads(glb[20:20 + int.from_bytes(glb[12:16], "little")])
    edit = [n["name"] for n in gltf["nodes"] if n.get("name", "").startswith("edit__")]
    from collections import Counter
    assets = Counter(n.split("__")[1] for n in edit)
    assert len(edit) == 50 and len(set(edit)) == 50
    assert assets == {"chair_resin_black": 16, "pot_topiary": 10, "ficus_lungomare": 7,
                      "cafe_table": 4, "olivo_lungomare": 3, "cafe_umbrella": 2,
                      "palma_partenope": 2, "menu_board_black": 2, "bench_black_metal": 2,
                      "planter_box_hedge": 1, "bin_cast_iron": 1}
    # the vase in front of the glass veranda Andrea wanted to remove
    assert any(n.startswith("edit__pot_topiary__vaso_dehors_") for n in edit)
    # no static collide box is left standing where an editable prop can move away
    boxes = [tuple(c["box"]) for c in partenope.META["collide"] if "box" in c]
    for gone in [(-3.0, 7.25, 0.75, 9.95), (11.2, 5.9, 12.0, 8.5)]:
        assert gone not in boxes
