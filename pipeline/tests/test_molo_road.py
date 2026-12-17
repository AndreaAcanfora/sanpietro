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
    for s, d in ((-26, 5.15), (10, 5.15), (40, 5.15), (-26, 11.45), (10, 11.45), (40, 11.45),
                 (-26, -7.85), (10, -7.85), (40, -7.85), (-26, -17.35), (10, -17.35), (40, -17.35)):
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
    for s, d in ((-26, 8.3), (10, 8.3), (40, 8.3), (58, 0), (40, -11.6), (10, -11.6), (-26, -11.6)):
        near = [q for q in dashes if Polygon(q["polygon"]).distance(rd(s, d)) < 3.2]
        assert near, (s, d)                             # a dash within one dash-length: continuous


def test_island_paving_flush_and_lamp_out_of_the_lane():
    surfaces = HERO["surfaces"]
    road = max(i for i, s in enumerate(surfaces) if s["material"] == "asphalt" and s.get("color") == "#77797a" and Polygon(s["polygon"]).contains(rd(25, 6.6)))
    paving = [i for i, s in enumerate(surfaces)
              if s["material"] == "porphyry_setts" and Polygon(s["polygon"]).contains(rd(25, 0))]
    assert paving and max(paving) > road                # island paving at/after the road's layer: no step face
    walls = [p for p in HERO["props"] if p.get("kind") == "wall" and p.get("style") == "granite"
             and p["x"] > 3450]                         # on the pier: the three quay walls only
    assert len(walls) == 3                              # no island kerb ring (the step face)
    assert [3501, -618, 3] in HERO["exclude_points"]    # mapped lamp out of the north lane
    assert [3510, -609, 3] in HERO["exclude_points"]    # and out of the pier-head manoeuvre area
