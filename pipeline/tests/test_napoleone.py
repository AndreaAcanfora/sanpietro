"""Bar Napoleone + bank palazzo (generated model) builds, validates, 5 bays x 2 floors total."""
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "pipeline"))
sys.path.insert(0, str(ROOT / "assets" / "src"))

from overrides import glb_triangles, validate_model  # noqa: E402

spec = importlib.util.spec_from_file_location("napoleone", ROOT / "assets" / "src" / "napoleone.py")
napoleone = importlib.util.module_from_spec(spec)
spec.loader.exec_module(napoleone)


def test_napoleone_builds_and_validates(tmp_path, monkeypatch):
    monkeypatch.setattr(napoleone, "MODELS", tmp_path)
    assert napoleone.build_glbs() == ["bar_napoleone_palazzo"]
    glb = tmp_path / "bar_napoleone_palazzo" / "model.glb"
    assert validate_model(napoleone.META, glb) == []
    assert 1_000 < glb_triangles(glb) < 150_000
    committed = json.loads((ROOT / "assets" / "models" / "bar_napoleone_palazzo" / "model.json").read_text())
    assert committed == napoleone.META
    # owner 2026-12-12: under the scooters only white stripes on the original asphalt
    # that was there before, no cobble/sett paving and no flat grey asphalt skin of
    # ours in the parking bay, and no ground_cut hiding the hero asphalt surface
    import trimesh
    scene = trimesh.load(glb)
    materials = {g.visual.material.name for g in scene.geometry.values()}
    assert "nap_stripe_white" in materials
    assert "nap_asphalt" not in materials and "nap_cobble" not in materials
    assert "ground_cut" not in napoleone.META
    # the walkable floors at road level stay (stepped along the slanted kerb),
    # so the player stands on the asphalt
    assert any(c.get("h") == -0.24 for c in napoleone.META["collide"] if "floor" in c)


def test_napoleone_layout():
    # bank LEFT (south), bar RIGHT (north); 5 bays x 2 upper floors across the WHOLE
    # front (owner recount 2026-12-12: not 5 above the bar plus 2 above the bank)
    assert len(napoleone.BAYS_X) == 5
    assert napoleone.BAYS_X[1] < napoleone.BANK_X[1] < napoleone.BAYS_X[2]
    assert len(napoleone.PILASTERS_X) == 6
    # symmetric plain-arched-centre-arched-plain spacing
    gaps = [round(b - a, 2) for a, b in zip(napoleone.BAYS_X, napoleone.BAYS_X[1:])]
    assert len(set(gaps)) == 1
    assert napoleone.FLOORS_ABOVE_BAR == 2
    assert len(napoleone.UMBRELLAS) == 6
    assert len({z for _, z in napoleone.UMBRELLAS}) == 2  # two rows
    assert napoleone.META["hide"] and napoleone.META["replaces"] == ["osmw1571752618~2"]
    # the building override agrees: 5 bays total, floors 1 and 2 only above the ground floor
    ov = json.loads((ROOT / "pipeline" / "overrides" / "buildings" / "osmw1571752618~2.json").read_text())
    assert {o["f"] for o in ov["openings"]} == {0, 1, 2}
    assert len([o for o in ov["openings"] if o["f"] == 1]) == 5
    assert len([o for o in ov["openings"] if o["f"] == 2]) == 5


def test_napoleone_parking_follows_slanted_kerb():
    # kerb, bollards and scooter parking are parallel to the Corso Cavour median
    # (partenope.kerb_z), not to the facade (owner orthophoto check 2026-12-12):
    # the bay keeps a constant 4.9 m depth from the kerb, so its north end no
    # longer reaches the median
    import partenope as P
    # no ground cut / asphalt skin: the original asphalt stays under the scooters
    assert "ground_cut" not in napoleone.META
    assert P.kerb_z(napoleone.PARKING_X[1]) - P.kerb_z(napoleone.PARKING_X[0]) > 1.9
    floors = [c["floor"] for c in napoleone.META["collide"] if "floor" in c]
    assert floors and all(abs(f[3] - f[1] - napoleone.PARKING_DEPTH) < 0.01 for f in floors)
    assert max(f[3] for f in floors) < 21.4                  # clear of the median
    # edge furniture collision stays inside the kerb line
    for box in (c["box"] for c in napoleone.META["collide"] if "box" in c):
        if box[1] > 10 and box[0] > -39.5:                  # notice board / bench (sign stands in the bay)
            assert box[3] < P.kerb_z(box[2]) + 0.6


def test_napoleone_single_chain_bollard_row():
    # owner 2026-12-12: two rows of chain bollards in front of Bar Napoleone,
    # remove the inner/left one by the dehors; only the palazzo model's kerb
    # row stays. The hero source/JSON must not carry the inner row (local
    # z ~10.5 in the Partenope frame), and the client filters it out of
    # older published worlds (geometry + chain colliders).
    import math
    hero = json.loads((ROOT / "pipeline" / "heroes" / "piazza_carlo_emanuele.json").read_text())
    for p in hero["props"]:
        if p.get("asset") != "bollard_chain_grey":
            continue
        dx, dz = p["x"] - 3429.2, p["z"] + 721.0
        lx = math.cos(1.23) * dx - math.sin(1.23) * dz
        lz = math.sin(1.23) * dx + math.cos(1.23) * dz
        assert not (-40 < lx < -14 and 8 < lz < 13), p
    src = (ROOT / "pipeline" / "heroes" / "src" / "piazza_carlo_emanuele.py").read_text()
    assert 'p_["asset"] = "bollard_chain_grey"' not in src
    client = (ROOT / "client" / "src" / "hero.ts").read_text()
    assert "inner/left row by the dehors" in client


def test_napoleone_lamps_on_sidewalk_corners():
    # owner 2026-12-12: the two ornate lamps were in the roadway/parking;
    # they stand on the sidewalk at its corners (Garibaldi south, Porcile
    # north), on the slabs inside the slanted kerb, with colliders, and no
    # hero double-bell duplicates remain in the dehors/road mouth
    import math
    import partenope as P
    assert napoleone.LAMP_X == ()  # both corner poles removed 2026-12-13 (owner photos)
    for lx, lz in zip(napoleone.LAMP_X, napoleone.LAMP_Z):
        assert -39.3 < lx < -15.2
        assert lz < P.kerb_z(lx) - P.COBBLE_WIDTH  # on slabs, not cobbles/road
        assert any(c.get("box") == [lx - 0.22, lz - 0.22, lx + 0.22, lz + 0.22]
                   for c in napoleone.META["collide"])
    hero = json.loads((ROOT / "pipeline" / "heroes" / "piazza_carlo_emanuele.json").read_text())
    for p in hero["props"]:
        if p.get("asset") != "lamp_double_bell_grey":
            continue
        dx, dz = p["x"] - 3429.2, p["z"] + 721.0
        lx = math.cos(1.23) * dx - math.sin(1.23) * dz
        lz = math.sin(1.23) * dx + math.cos(1.23) * dz
        assert not (-42 < lx < -14 and 8 < lz < 13), p


def test_napoleone_owner_list_2026_12_12_evening():
    # 3) south/Garibaldi facade treated like Porcile side; 4) road sign at
    # left corner; 5) no bicycles; 7) hedge planters on left side too;
    # 9) no menu sign/board
    src = (ROOT / "assets" / "src" / "napoleone.py").read_text()
    assert "def south_window" in src
    assert "sign_x, sign_z = -38.7" in src
    assert "def bicycle" not in src and "bicycle(" not in src
    assert "menu_board" not in src and "nap_menu_panel" not in src
    assert "enumerate((-27.9, -24.5, -21.1, -17.7))" in src  # main hedge row; southern circled planters removed
    # #310: hedge planters are editable objects; their collider is the editor's, no fixed box left
    assert not any(c.get("box") == [-30.4, 9.35, -15.2, 10.05] for c in napoleone.META["collide"])
    # 6/8) Garibaldi south strip ground_cut in the Partenope model
    part = json.loads((ROOT / "assets" / "models" / "pizzeria_partenope" / "model.json").read_text())
    assert any(min(p[0] for p in ring) <= -50.5 for ring in part["ground_cut"])


def test_stripes_draped_and_no_lamps_in_carriageway():
    # owner 2026-12-12: scooter stripes sometimes buried by the undulating
    # hero asphalt; they are draped segments over the measured profile
    src = (ROOT / "assets" / "src" / "napoleone.py").read_text()
    assert "ASPHALT_MAX" in src and "draped segments" in src
    # and still two ornate lamp posts in the middle of Corso Cavour: the
    # spartitraffico double lamps and the waterfront lamp at (3442, -700)
    # are gone from hero source and JSON; no lamp base in the carriageway
    # along the Napoleone-Partenope frontage (local z between kerb and median)
    import math
    import partenope as P
    hero = json.loads((ROOT / "pipeline" / "heroes" / "piazza_carlo_emanuele.json").read_text())
    for p in hero["props"]:
        if "lamp" not in str(p.get("asset", "")):
            continue
        dx, dz = p["x"] - 3429.2, p["z"] + 721.0
        lx = math.cos(1.23) * dx - math.sin(1.23) * dz
        lz = math.sin(1.23) * dx + math.cos(1.23) * dz
        assert not (-45 < lx < 25 and P.kerb_z(lx) < lz < 28), p
    hsrc = (ROOT / "pipeline" / "heroes" / "src" / "piazza_carlo_emanuele.py").read_text()
    assert '(1.9, "lamp_lungomare_double")' not in hsrc
    assert "(3442.0, -700.0)):" not in hsrc
    # owner 2026-12-12 again: the dark ornate pole on the right, in the road
    # by the scooters -- the lungomare double lamp at (3448.29, -671.23)
    lung = json.loads((ROOT / "pipeline" / "heroes" / "lungomare.json").read_text())
    assert not any(p.get("asset") == "lamp_lungomare_double" and p["x"] == 3448.29
                   for p in lung["props"])
    lsrc = (ROOT / "pipeline" / "heroes" / "src" / "lungomare.py").read_text()
    assert "for z in (-748.0," in lsrc and "(-668.0," not in lsrc and "(-699.0," not in lsrc
    assert not any(p.get("asset") == "lamp_lungomare_double" and p["x"] == 3462.17
                   for p in lung["props"])  # circled pole by the median sign
    # no lamp base in carriageway/parking along the whole frontage, all heroes
    for name in ("piazza_carlo_emanuele", "lungomare", "bar_napoleone"):
        hero = json.loads((ROOT / "pipeline" / "heroes" / f"{name}.json").read_text())
        for p in hero["props"]:
            if "lamp" not in str(p.get("asset", "")):
                continue
            dx, dz = p["x"] - 3429.2, p["z"] + 721.0
            lx = math.cos(1.23) * dx - math.sin(1.23) * dz
            lz = math.sin(1.23) * dx + math.cos(1.23) * dz
            assert not (-50 < lx < 25 and P.kerb_z(lx) < lz < 28), (name, p)


def test_napoleone_original_shape_and_height():
    # owner 2026-12-12: two buildings one over the other; same shape as the
    # original, original height was right. Original generated building
    # measured: back to local z -15.9, front eave abs y 17.4, ridge 18.67
    # (model origin y 1.223 -> local eave 16.2, ridge 17.47)
    assert napoleone.EAVE == 16.2
    assert napoleone.DEPTH_Z == -15.6
    # Owner 2026-12-13 aerial, circled: the street-facing palazzo is the one
    # to keep, and the buildings behind it must be the originals again. So
    # the hide box covers only the front palazzo (incl. protruding hero
    # balconies) and must NOT reach the rear building (z to -27.9) or the
    # south-west part (x to -48.9, z to -37.6) behind it: stretching the
    # model over the whole block replaced those originals with one roof.
    (x0, z0, x1, z1), = napoleone.META["hide"]
    assert x0 <= -39.5 and x1 >= -14.1 and z0 <= -15.9 and z1 >= 2.4
    assert x0 > -48.9 and z0 > -27.9  # rear/south-west originals stay visible
    poly = napoleone.META["collide"][0]["poly"]
    assert poly == [[-39.3, 0.4], [-14.07, 0.43], [-16.24, -15.88], [-42.98, -15.6]]  # Garibaldi wall slanted to adjoining building (2026-12-13)
    assert not hasattr(napoleone, "FOOT")  # no whole-block footprint
    # the median-nose sign pole read as a lamp pole in the road: gone
    hero = json.loads((ROOT / "pipeline" / "heroes" / "piazza_carlo_emanuele.json").read_text())
    assert not any(p.get("asset") == "sign_keep_right" for p in hero["props"])
    # side walls: 3+3 shuttered windows on both Garibaldi and Porcile sides
    src = (ROOT / "assets" / "src" / "napoleone.py").read_text()
    assert "side_window(z, NOBLE[0], 3.2" in src
    # owner 2026-12-12: right wall and facade very good, LEFT (south/
    # Garibaldi) wall to fix -- its windows match the facade floors exactly
    # (sill and height), with pilasters, dentils and lanterns like the rest
    assert "south_window(z, NOBLE[0], NOBLE[1]" in src
    assert "south_window(z, UPPER[0], UPPER[1]" in src
    assert "south_shutter_panel" in src
    assert len(napoleone.META["lights"]) == 6


def test_no_cobble_strip_napoleone_partenope():
    # owner 2026-12-12 item 11: kerb strip in normal sidewalk slab texture,
    # no cobble strip in front of Napoleone or Partenope
    src = (ROOT / "assets" / "src" / "partenope.py").read_text()
    assert "cobble_tex = stone_tex" in src and '"cobble_tex"' not in src


def test_old_bank_palazzo_not_published():
    # owner 2026-12-13, cache cleared: the whole old building was still there
    # with collisions -- it was the separate via_garibaldi_palazzo_banca placed
    # model (3408.4, -693) standing over the south half of the new palazzo,
    # not the generated chunk or the hero facade mesh
    from overrides import SUPERSEDED_MODELS, load_models
    assert "via_garibaldi_palazzo_banca" in SUPERSEDED_MODELS
    slugs = [m["slug"] for m in load_models()]
    assert "via_garibaldi_palazzo_banca" not in slugs
    assert "bar_napoleone_palazzo" in slugs


def test_porcile_wall_aligned_with_partenope():
    # owner 2026-12-13 (photo in Via Porcile): move the palazzo wall in
    # Via Porcile, it must align with the other building. The original
    # generated wall line is (-14.07, 0.43) -> (-16.24, -15.88) in this
    # frame (collide outline), rear corner flush with the building behind;
    # across the street the Partenope south wall is (-9.33, 0.02) ->
    # (-10.60, -11.63). Near-parallel: street width stays near-uniform
    # instead of tapering against the old straight x=-15.2 wall.
    assert napoleone.PORCILE_WALL == ((-14.07, 0.43), (-16.24, -15.88))
    part_slope = (-10.60 + 9.33) / (-11.63 - 0.02)
    assert abs(napoleone.PORCILE_SLOPE - part_slope) < 0.03
    def part_x(z):
        return -9.33 + part_slope * (z - 0.02)
    widths = [part_x(z) - napoleone.porcile_wall_x(z) for z in (0.0, -4.0, -8.0, -11.63)]
    assert max(widths) - min(widths) < 0.45, widths
    assert napoleone.porcile_wall_x(-15.88) == -16.24  # flush with rear building corner


def test_napoleone_garibaldi_wall_aligned():
    # owner 2026-12-13 (photo in Via Garibaldi): align the wall on the other
    # side too. South wall on the slanted line from the front corner to the
    # adjoining original building's corner (-42.79, -14.75 in this frame,
    # published collide outline), near-parallel to the Mercato Civico wall
    # opposite ((-48.37,-12.24) to (-55.09,-32.67), slope 0.329), so Via
    # Garibaldi keeps a near-uniform width instead of tapering.
    assert napoleone.GARIBALDI_WALL == ((-39.3, 0.4), (-42.79, -14.75))
    assert abs(napoleone.GARIBALDI_SLOPE - 0.329) < 0.11
    poly = napoleone.META["collide"][0]["poly"]
    assert poly[0] == [-39.3, 0.4] and poly[3] == [-42.98, -15.6]
    # road width to the Mercato wall line varies far less than with the old
    # straight x=-39.3 wall
    def mercato_x(z):
        return -48.37 + 0.329 * (z + 12.24)
    widths = [napoleone.garibaldi_wall_x(z) - mercato_x(z) for z in (0.0, -7.5, -14.75)]
    assert max(widths) - min(widths) < 1.6


def test_napoleone_furniture_editable_310(tmp_path, monkeypatch):
    # #310: a Napoleone chair (and the chain) could not be deleted: the whole
    # dehors was merged into the palazzo. Every chair/table/umbrella/planter/
    # banner/bollard/chain span is now its own edit__ node.
    monkeypatch.setattr(napoleone, "MODELS", tmp_path)
    napoleone.build_glbs()
    import trimesh
    scene = trimesh.load(tmp_path / "bar_napoleone_palazzo" / "model.glb")
    roots = [n for n in scene.graph.nodes if n.startswith("edit__")]
    chairs = [n for n in roots if n.startswith("edit__sedia_napoleone__")]
    tables = [n for n in roots if n.startswith("edit__tavolo_napoleone__")]
    chains = [n for n in roots if n.startswith("edit__catena__")]
    bollards = [n for n in roots if n.startswith("edit__bollard_chain_grey__")]
    assert len(chairs) == 36 and len(tables) == 12
    assert len(chains) == len(bollards) - 1 >= 7
    assert len(roots) >= 95


def test_median_shortened_to_the_block():
    # owner 2026-12-18, red lines on his top-down screenshot: same shape, smaller --
    # rounded ends between the lines, two planters at the north nose, striped nose at
    # both ends, central bench and planter removed (3 benches, 5 planters)
    hero = json.loads((ROOT / "pipeline" / "heroes" / "piazza_carlo_emanuele.json").read_text())
    plane = hero["planes"][0]
    zs = [p[1] for p in plane["ring"]]
    assert -697.6 < min(zs) and max(zs) < -675.4          # tips inside the red lines
    props = [p for p in hero["props"] if 3435 < p.get("x", 0) < 3452 and -700 < p.get("z", 0) < -673]
    assets = [p.get("asset") for p in props]
    assert assets.count("bench_stone_block") == 3
    assert assets.count("planter_round_palm") == 5
    assert assets.count("kerb_nose_striped") == 2
    pair = [p for p in props if p.get("asset") == "planter_round_palm" and p["z"] < -695]
    assert len(pair) == 2                                  # the two bushes at the north end
