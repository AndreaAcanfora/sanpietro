"""Molo Tagliafico two-lane road (issue #357, owner satellite photo 2026-12-16, then his look at
the result the same evening): in the committed piazza hero JSON the central island is cut to
12.5 m wide on the buildings' left (north) side, the north road carries two 3.4 m asphalt lanes
round the island with no zebra crossings on the quay
(he had them taken off: "le strisce si fermano a metà", "levale proprio", "e anche dall'altro
lato", then, still seeing the zebra bars from the west, "vedo ancora le strisce" and "le strisce
pedonali vanno levate anche dall'altra parte"); the dashed lane-delimitation centreline and the solid edge lines right and left of the
carriageway run the full road instead ("la striscia di delimitazione delle corsie manca",
"metti anche le strisce a destra e sinistra della carreggiata"), the yellow kerbs
stay, and the asphalt is one uniform colour flush across the west join ("non è uniforme
l'asfalto, vedo uno scalino": the road no longer stops at s=-16 in a darker colour), the yellow kerbs sit by the quay edge (1.55 m from it, 2 m closer to the
water than the original 3.55 m), the island paving is flush with the quay and drawn at the road's
layer with no kerb wall face (no step, visually either), no parking-bay markings on the south
side, and the mapped lamp that stood in the north lane at the island's east end is excluded."""
import json
import math
from pathlib import Path

from shapely.geometry import LineString, Point, Polygon

ROOT = Path(__file__).resolve().parents[2]
HERO = json.loads((ROOT / "pipeline/heroes/piazza_carlo_emanuele.json").read_text())
NORTH = LineString([(3455.2, -635.9), (3536.8, -617.3)])
IA, IB = (3454.0, -621.8), (3503.0, -610.5)
IL = math.hypot(IB[0] - IA[0], IB[1] - IA[1])
IU = ((IB[0] - IA[0]) / IL, (IB[1] - IA[1]) / IL)
IN = (IU[1], -IU[0])


def rd(s, d):
    return Point(IA[0] + IU[0] * s + IN[0] * d, IA[1] + IU[1] * s + IN[1] * d)


def d_of(point):
    return (point.x - IA[0]) * IN[0] + (point.y - IA[1]) * IN[1]


def covering(point, material=None, color=None):
    return [s for s in HERO["surfaces"]
            if (material is None or s["material"] == material)
            and (color is None or s.get("color") == color)
            and Polygon(s["polygon"]).contains(point)]


def test_yellow_kerbs_by_the_quay_edge():
    kerbs = [p for p in HERO["props"] if p.get("asset") == "kerb_block_yellow"]
    assert len(kerbs) == 71
    for p in kerbs:                                     # 1.55 m from the edge, clear of the bollards
        assert abs(NORTH.distance(Point(p["x"], p["z"])) - 1.55) < 0.05


def test_central_island_narrowed_and_flush():
    island = next(p for p in HERO["planes"] if p.get("name") == "molo_island")
    pier = next(p for p in HERO["planes"] if p.get("name") == "molo_tagliafico")
    ring = Polygon(island["ring"])
    ds = [d_of(Point(x, z)) for x, z in island["ring"]]
    assert max(ds) < 4.95                               # north kerb cut at d +4.9 (was +7.6)
    assert min(ds) < -7.5                               # south side untouched
    assert abs((max(ds) - min(ds)) - 12.5) < 0.15       # 15.2 m -> 12.5 m wide
    assert island["ya"] == pier["ya"] and island["yb"] == pier["yb"]   # no step: uniform level
    for asset in ("cabin_ormeggiatori", "bins_recycling"):
        p = next(q for q in HERO["props"] if q.get("asset") == asset)
        assert ring.contains(Point(p["x"], p["z"]))     # still inside the reduced island


def test_north_lanes_are_asphalt_and_the_walk_stays_pedestrian():
    assert covering(rd(25, 6.6), "asphalt", "#77797a")  # eastbound lane centre
    assert covering(rd(25, 10.0), "asphalt", "#77797a")  # westbound lane centre
    assert covering(rd(25, -11.5), "asphalt")           # south lanes
    assert covering(rd(62, 0), "asphalt")               # turning area east of the island
    walk = NORTH.interpolate(40)
    assert not covering(Point(walk.x - 1.0 * 0.222, walk.y + 1.0 * 0.975), "asphalt", "#77797a")
    assert covering(rd(-25, 8.3), "asphalt", "#77797a")  # uniform asphalt across the west join
    assert covering(rd(-25, -11.6), "asphalt", "#77797a")


def test_centreline_and_edge_lines_full_length_no_zebras_no_parking_bays():
    # solid edge lines right and left of the carriageway, both roads, full length
    for s, d in ((-20, 5.15), (10, 5.15), (40, 5.15), (-20, 11.45), (10, 11.45), (40, 11.45),
                 (-20, -7.85), (10, -7.85), (40, -7.85), (-20, -17.35), (10, -17.35), (40, -17.35)):
        assert covering(rd(s, d), "granite_slabs", "#e9e8e2"), (s, d)
    for k in range(8):                                  # no bay markings left on the south side
        assert not covering(rd(4.25 + 2.5 * k, -15.2), "granite_slabs", "#e9e8e2")
    # no zebra bars anywhere on the quay road, north or south (Via XX Settembre keeps its own)
    assert not covering(rd(8, 8.3), "zebra") and not covering(rd(8, -10.2), "zebra")
    # the dashed centreline delimiting the lanes runs the whole road, not halfway: west link,
    # north lanes, pier-head turn and south lanes all carry dashes
    dashes = [s for s in HERO["surfaces"] if s["material"] == "granite_slabs"
              and s.get("color") == "#e9e8e2" and Polygon(s["polygon"]).area < 1.0
              and Polygon(s["polygon"]).centroid.x > 3415]
    assert len(dashes) >= 30
    for s, d in ((-20, 8.3), (10, 8.3), (40, 8.3), (60.75, -2.15), (40, -12.6), (10, -12.6), (-20, -12.6)):
        near = [q for q in dashes if Polygon(q["polygon"]).distance(rd(s, d)) < 3.2]
        assert near, (s, d)                             # a dash within one dash-length: continuous


def test_island_paving_flush_and_lamp_out_of_the_lane():
    surfaces = HERO["surfaces"]
    road = max(i for i, s in enumerate(surfaces) if s["material"] == "asphalt" and s.get("color") == "#77797a" and Polygon(s["polygon"]).contains(rd(25, 6.6)))
    paving = [i for i, s in enumerate(surfaces)
              if s["material"] == "porphyry_setts" and Polygon(s["polygon"]).contains(rd(25, 0))]
    assert paving and max(paving) > road                # island paving at/after the road's layer: no step face
    walls = [p for p in HERO["props"] if p.get("kind") == "wall" and p.get("style") == "granite"
             and p["x"] > 3450]                         # on the pier: the three quay walls, plus
    assert len(walls) == 4                              # the wall under the iron plate (below); no island kerb ring
    assert [3501, -618, 3] in HERO["exclude_points"]    # mapped lamp out of the north lane
    assert [3510, -609, 3] in HERO["exclude_points"]    # and out of the pier-head manoeuvre area


def test_south_centreline_centred_lines_stop_at_junction_curve_lane_asphalt():
    # owner 2026-12-17, five photos of the result: south centre stripe off centre, island
    # paving in the curve's left lane, lines overshooting the west junction, edge texture
    # triangles, corner iron missing. South centreline midway between its edge lines:
    assert abs((-7.85 + -17.35) / 2 - -12.6) < 0.01
    dashes = [Polygon(s["polygon"]) for s in HERO["surfaces"] if s["material"] == "granite_slabs"
              and s.get("color") == "#e9e8e2" and Polygon(s["polygon"]).area < 1.0
              and Polygon(s["polygon"]).centroid.x > 3415]
    south = [q for q in dashes if -13.2 < d_of(q.centroid) < -12.0]
    assert len(south) >= 10                             # dashes on the true centre, not -11.6
    assert not [q for q in dashes if -12.0 < d_of(q.centroid) < -11.0 and q.centroid.x < 3500]  # straight only; curve dashes pass through
    # no quay marking west of the junction mouth (s=-22): nothing across the lungomare zebra
    for d in (8.3, 5.15, 11.45, -12.6, -7.85, -17.35):
        assert not covering(rd(-26, d), "granite_slabs", "#e9e8e2"), d
    # the curve's left (inner) lane is asphalt, island paving cut back inside the edge line
    island = Polygon(next(p for p in HERO["planes"] if p.get("name") == "molo_island")["ring"])
    assert not island.contains(rd(57, -2.15))           # was round cap bulging into the lane
    assert island.contains(rd(53.8, 0))                 # lamp base still on the island
    assert covering(rd(57, -2.15), "asphalt", "#77797a")
    # iron bollards restored at both west berthing corners
    bittas = [Point(p["x"], p["z"]) for p in HERO["props"] if p.get("asset") == "bitta"]
    assert any(q.distance(Point(3455.2, -635.9)) < 2.0 for q in bittas)
    assert any(q.distance(Point(3451.5, -603.4)) < 2.0 for q in bittas)


def test_apron_flush_wall_under_plate_bollards_at_level():
    # owner 2026-12-17, photos on the ferry apron: wall gone under the iron plate, a step
    # there, bollards half sunk in the asphalt
    apron = next(p for p in HERO["planes"] if p.get("name") == "molo_apron")
    ring = Polygon(apron["ring"])
    assert ring.contains(rd(0, -25)) and ring.contains(rd(-8, -28))   # south road -> iron base
    assert apron["yb"] >= 1.42                     # quay level at the plate (top 1.49), no step
    assert covering(rd(0, -25), "asphalt", "#77797a")   # uniform asphalt, no pale slab
    # east edge under the plate, and the cut runs on south past the ferry (owner 2026-12-17:
    # porphyry triangles spilling into the water all along the forecourt's east edge)
    assert apron["quay"] == [[3450.35, -603.47, 3446.53, -585.88], [3446.53, -585.88, 3440.9, -560.0],
                             [3440.9, -560.0, 3437.25, -544.0], [3437.25, -544.0, 3434.5, -526.75]]
    wall = next(p for p in HERO["props"] if p.get("kind") == "wall"
                and abs(p["x"] - 3450.35) < 0.01 and abs(p["z"] + 603.47) < 0.01)
    assert wall["pts"][0][2] <= -1.5 and wall["pts"][-1][3] >= 1.49   # water -> plate underside
    assert LineString([(q[0], q[1]) for q in wall["pts"]]).length >= 17.0   # past the plate
    pier = next(p for p in HERO["planes"] if p.get("name") == "molo_tagliafico")
    for p in HERO["props"]:
        if p.get("asset") == "bitta":              # base on the paving, full 0.42 m above it
            assert pier["ya"] + 0.03 < p["y_abs"] < pier["yb"] + 0.08, p


def _plane_y(pl, point):
    (ax, az), (bx, bz) = pl["a"], pl["b"]
    t = min(1.0, max(0.0, ((point.x - ax) * (bx - ax) + (point.y - az) * (bz - az))
                     / ((bx - ax) ** 2 + (bz - az) ** 2)))
    return pl["ya"] + (pl["yb"] - pl["ya"]) * t


def test_other_side_north_berth_and_no_step_or_pink_strip():
    # owner 2026-12-17, after the south fix: "era l'altro lato" (the north berth's steel
    # plate: wall gone under it, a step there, bollards half sunk), then "qua c'è ancora
    # uno scalino" at the south yard and the pink strip between the roads. No revert: the
    # south wall/apron stay, the same three fixes land on the north side too.
    apron = next(p for p in HERO["planes"] if p.get("name") == "molo_apron")
    approach = next(p for p in HERO["planes"] if p.get("name") == "molo_approach")
    for s in (-12, -8, -4):                        # apron north edge flush with the south road
        assert abs(_plane_y(apron, rd(s, -17.4)) - _plane_y(approach, rd(s, -17.4))) < 0.02, s
    assert abs(_plane_y(apron, rd(0, -17.4)) - _plane_y(approach, rd(0, -17.4))) < 0.04
    assert _plane_y(apron, rd(0, -30)) > 1.42      # and up to quay level at the iron base
    # asphalt road to road west of the island, at/after the island paving's layer
    west = [i for i, s in enumerate(HERO["surfaces"]) if s["material"] == "asphalt"
            and Polygon(s["polygon"]).contains(rd(-20, 0))]
    pink = [i for i, s in enumerate(HERO["surfaces"]) if s["material"] == "porphyry_setts"
            and Polygon(s["polygon"]).contains(rd(-20, 0))]
    assert west and max(west) > max(pink)
    lung = json.loads((ROOT / "pipeline/heroes/lungomare.json").read_text())
    napron = lung["planes"][2]
    assert napron["yb"] == 1.58                    # the raised boarding quay, as before
    wedge = lung["planes"][4]                      # strip south of the plate:
    assert Polygon(wedge["ring"]).contains(Point(3452, -635))
    # the platform was rotated in line with the ferry on 2026-12-18/19 (owner: ferry
    # closer to the side pier, plate well visible), so its east edge -- and the wall
    # under it -- runs from the north-east corner (3461.2, -647.8) to the south-east
    wall = next(p for p in lung["props"] if p.get("kind") == "wall"
                and abs(p["x"] - 3458.76) < 0.01 and abs(p["z"] + 648.33) < 0.01
                and p["pts"][0][2] <= -1.5)        # not the coast wall north from the corner
    assert wall["pts"][0][2] <= -1.5 and wall["pts"][-1][3] >= 1.6    # water -> raised plate top
    assert LineString([(q[0], q[1]) for q in wall["pts"]]).length >= 7.9   # whole east edge (8 m wide)
    for p in lung["props"]:
        if p.get("asset") == "bitta":              # base on the granite edge strip / berth paving
            assert p["y_abs"] >= 1.38, p
    conn = [s for s in lung["surfaces"] if s["material"] == "asphalt"
            and Polygon(s["polygon"]).contains(rd(-26, 18))]
    assert conn                                    # asphalt across the pink strip, road to road


def test_berth_frontage_one_height_homogeneous_road():
    # owner 2026-12-17, in front of the boat docking: "si vede ancora lo scalino sulla
    # destra", "non è omogenea la strada", "i pavimenti sono ad altezze diverse", plus a
    # water slit between the plate and the quay. Then the owner's correction: the right
    # side is right at one height, but the LEFT boarding quay is raised and was not to be
    # touched -- "lì deve esserci come prima lo scalino, perché la banchina è rialzata".
    # So: one plane for strip/road/approach on the right, the apron restored raised.
    lung = json.loads((ROOT / "pipeline/heroes/lungomare.json").read_text())
    approach = next(p for p in HERO["planes"] if p.get("name") == "molo_approach")
    berth = [lung["planes"][i] for i in (3, 4)] + [approach]   # right side only
    for pl in berth:                               # identical gradient: drawn = stood on
        assert (pl["a"], pl["b"], pl["ya"], pl["yb"]) == \
            (approach["a"], approach["b"], approach["ya"], approach["yb"]), pl
    assert approach["yb"] == 1.41                  # quay level at the molo corner
    for s in (-14, -8, -2):                        # transect right side: road, strip, quay strip
        hs = [_plane_y(approach, rd(s, d)) for d in (8.3, 11.45, 14.3)]
        assert max(hs) - min(hs) < 0.005, (s, hs)
    napron = lung["planes"][2]                     # left: raised boarding quay, rotated with the platform
    assert (napron["a"], napron["b"], napron["ya"], napron["yb"]) == \
        ([3438.27, -648.79], [3452.03, -645.74], 0.82, 1.58)
    plate = Point(3456, -646)                      # on the steel plate, in its shifted place
    assert _plane_y(napron, plate) - _plane_y(approach, plate) > 0.15   # the scalino stays
    strip = Polygon(lung["planes"][3]["ring"])     # road-side strip stops at the step face
    assert not strip.contains(plate) and strip.contains(Point(3452, -636))
    front = Polygon(lung["deck_cut_extra"][0])     # frontage is land: no water slit
    assert front.contains(Point(3454.9, -635.2)) and front.contains(Point(3452, -636))
    top = [s for s in lung["surfaces"] if s.get("layer", 0) >= 62
           and Polygon(s["polygon"]).buffer(0).contains(Point(3452, -636))]
    assert not any(s["material"] == "asphalt" and s.get("color") == "#77797a"
                   and Polygon(s["polygon"]).buffer(0).contains(plate) for s in lung["surfaces"])
    assert top and all(s["material"] in ("asphalt", "steel_plate") for s in top)
    assert any(s["material"] == "asphalt" and s["color"] == "#77797a" for s in top)
    paint = [s for s in HERO["surfaces"][63:] if s["material"] == "granite_slabs"
             and s.get("color") == "#e9e8e2"]
    assert paint and all(s.get("layer") == 63 for s in paint)   # lines/dashes flush, not raised



def test_ferry_front_asphalt_lengthened_to_road_porphyry_restored():
    # owner correction 2026-12-17: the piece to asphalt was small, not the whole forecourt;
    # he marked the porphyry gap west of the ferry-front asphalt in red, then corrected the
    # first attempt: "non devi aggiungere un pezzo, devi allungare l'asfalto davanti al
    # traghetto per farlo arrivare alla strada", flush, no step. So the apron polygon itself
    # (surface + plane, one ring) now reaches the carriageway edge; no separate piece south
    # of it, and the porphyry stays south/east and where the wrong piece sat (z -590..-573)
    for x, z in ((3436, -580), (3430, -580), (3430, -568), (3440, -575), (3435, -560),
                 (3450, -555), (3445, -585), (3430, -588)):
        top = covering(Point(x, z))[-1]                 # last drawn wins
        assert top["material"] == "porphyry_setts", (x, z, top)
    # the lengthened apron covers the marked gap, same asphalt, one polygon with the old apron
    apron = next(p for p in HERO["planes"] if p.get("name") == "molo_apron")
    ring = Polygon(apron["ring"])
    for x, z in ((3430, -600), (3428, -605), (3427, -597), (3440, -600)):
        assert ring.contains(Point(x, z)), (x, z)
        top = covering(Point(x, z))[-1]
        assert top["material"] == "asphalt" and top.get("color") == "#77797a", (x, z, top)
    assert Polygon(next(s for s in HERO["surfaces"]
                        if s["material"] == "asphalt" and s["polygon"] == apron["ring"])["polygon"]) == ring
    # it reaches the carriageway flush: west edge on the road edge line, no dark kerb band
    # across it, kerb present again north and south; plane starts at the approach height
    assert covering(Point(3425.9, -602))[-1]["material"] == "asphalt"
    assert not covering(Point(3425.9, -602), "basalt")   # no kerb band across the join
    assert covering(Point(3427.3, -620), "basalt")       # kerb still there north of it
    assert covering(Point(3422.5, -580))[-1]["material"] == "basalt"
    approach = next(p for p in HERO["planes"] if p.get("name") == "molo_approach")
    for s in (-24.5, -20, -16, -12, -8):
        assert abs(_plane_y(apron, rd(s, -17.4)) - _plane_y(approach, rd(s, -17.4))) < 0.02, s


def test_ferry_plate_east_corner_filled_with_same_steel():
    # owner photo 2026-12-17: a bare strip along the steel plate's east side, where the
    # land clip cut the plate short of the frontage edge. Fill only that strip, with the
    # plate's own material/colour/angle/layer (same rusty texture, continuous UV), marked
    # "deck" so build_surfaces does not clip it away again; the wall below stays.
    lung = json.loads((ROOT / "pipeline/heroes/lungomare.json").read_text())
    steel = [s for s in lung["surfaces"] if s["material"] == "steel_plate"]
    plate, fill = steel[0], steel[1]
    assert (fill["color"], fill["angle"], fill["layer"]) == \
        (plate["color"], plate["angle"], plate["layer"])
    assert fill.get("deck") is True
    assert Polygon(fill["polygon"]).contains(Point(3459.5, -643))   # the bare corner, rotated with the plate
    # only the strip: 1.9 m deep along the rotated east edge, 8 m wide (the plate is 68 m2)
    assert 14 < Polygon(fill["polygon"]).area < 16
