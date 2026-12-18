"""Writes pipeline/heroes/piazza_carlo_emanuele.json (Piazza Carlo Emanuele III and the waterfront
in front of the port). Positions read on the regional 2022 orthophoto (12 cm/px) and the owner's
photos of 29-30 November 2026; the waterfront curb is slightly rotated, hence curb(z)."""
import json
import math
from pathlib import Path

SRC = [{"photo": "survey:photos by the repository owner, Piazza Carlo Emanuele III and waterfront, November 2026",
        "note": "lamps, bins, granite cubes, gazebos, flower bed, palms, ficus row, paving"},
       {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "positions of trees, statue, gazebos, crossings, curb lines"},
       {"photo": "survey:screenshot marked by the repository owner, 2026-12-12",
        "note": "pavement edge south of Via Garibaldi aligned with the Bar Napoleone kerb across the mouth, "
                "parallel to the spartitraffico, ficus row moved onto the aligned edge"},
       {"photo": "survey:screenshot by the repository owner, 2026-12-16 (issue #352); osm:Via Venti Settembre "
                 "centreline (OpenStreetMap contributors, ODbL)",
        "note": "the mouth of Via XX Settembre on the south-west side of the square: the ficus row, gravel bed, "
                "kerb strip and granite cubes ran straight across it, so there was no road entrance; a 5.8 m "
                "asphalt opening on the OSM centreline, flared at the carriageway, with a zebra crossing over it; "
                "the two ficus south of the mouth on one gravel bed, 2 m further south, and the opening "
                "asphalt flush with the carriageway (owner screenshot, 2026-12-16); the road surface "
                "is asphalt wall to wall between the two palazzi, ~9.3 m between their real corners, "
                "not symmetric about the centreline (owner screenshots, 2026-12-17)"},
       {"photo": "survey:screenshots by the repository owner, 2026-12-16 (issue #357)",
        "note": "Molo Tagliafico from above and along its north (left) edge: two-lane road with stripes "
                "round the ticket buildings, yellow kerbs 1 m further towards the water, narrower "
                "north walk, clean quay edges; then, on his look at the "
                "result, the central island narrowed on the buildings' left (north) side and the quay-edge "
                "texture flaps that still spilled over the water cut away"}]


# centre of the ficus row at ground level, measured on the orthophoto every 10-25 m (crowns corrected for
# the lean of the photo); the row is not straight: steeper north of z -665
ROW = [(-735, 3438.5), (-720, 3434.5), (-700, 3431.0), (-685, 3424.5), (-675, 3420.9), (-665, 3417.4), (-650, 3413.4),
       (-640, 3412.5), (-625, 3407.5), (-610, 3405.5), (-595, 3403.5), (-575, 3401.0), (-545, 3397.5)]
# east edge of the carriageway (kerb towards the promenade and the ferry forecourt), orthophoto
ROAD_E = [(-735, 3473.5), (-720, 3468.6), (-700, 3459.0), (-690, 3455.5), (-680, 3450.0), (-660, 3440.5), (-640, 3432.0),
          (-630, 3430.0), (-620, 3427.5), (-610, 3426.5), (-600, 3425.5), (-590, 3424.0), (-545, 3418.0)]


def _interp(line, z):
    zs = [a for a, _ in line]; xs = [b for _, b in line]
    if z <= zs[0]:
        return xs[0]
    for (za, xa), (zb, xb) in zip(line, line[1:]):
        if za <= z <= zb:
            return xa + (xb - xa) * (z - za) / (zb - za)
    return xs[-1]


# South of Via Garibaldi the pavement edge is aligned with the Bar Napoleone kerb
# across the street mouth and parallel to the spartitraffico (owner, 2026-12-12,
# red line on his screenshot): a straight line from the Garibaldi corner
# (3427.2, -673.2, the south end of the Napoleone/Partenope kerb) to where it
# rejoins the measured ficus-row curb at z=-645, instead of the row's curve
# leaving a triangular wedge of asphalt at the corner. The ficus trees, lamps
# and granite cubes of that stretch are placed from curb(z), so they move east
# onto the aligned edge with it.
ALIGNED_KERB = ((-673.2, 3427.2), (-645.0, None))   # (z, x); x at z=-645 from ROW below


def curb(z):
    """x of the road curb on the town side of the waterfront at local z (east side of the ficus row)."""
    if ALIGNED_KERB[0][0] < z < ALIGNED_KERB[1][0]:
        (z0, x0), (z1, _) = ALIGNED_KERB
        x1 = _interp(ROW, z1) + 3.1
        return x0 + (x1 - x0) * (z - z0) / (z1 - z0)
    return _interp(ROW, z) + 3.1


def road_e(z):
    return _interp(ROAD_E, z)


def strip(x_off0, x_off1, z0, z1, step=5.0):
    """Polygon between two offsets from the curb line, from z0 to z1."""
    zs = [z0 + i * step for i in range(int((z1 - z0) / step) + 1)]
    if zs[-1] < z1:
        zs.append(z1)
    left = [(round(curb(z) + x_off0, 2), z) for z in zs]
    right = [(round(curb(z) + x_off1, 2), z) for z in reversed(zs)]
    return left + right


def _without_lungomare(pts):
    """the promenade north of the ferry pier is the lungomare hero (lungomare.py) and the ferry boarding apron too:
    not paved twice. The apron would be a hole (surfaces have no holes): cut out with its band to the sea, so the
    paving comes in pieces; a list of rings"""
    from shapely.geometry import Polygon
    from streets import ferry_apron, lungomare_area
    g = Polygon(pts).buffer(0).difference(lungomare_area(60.0).buffer(0.05)).difference(ferry_apron().buffer(0.05))
    return simple_rings(g)


def simple_rings(g):
    """the polygons of g as rings without holes (surfaces have none): a polygon with a hole is cut in two across it"""
    from shapely.geometry import LineString
    from shapely.ops import split
    parts = [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area > 1.0]
    simple = []
    while parts:
        p = parts.pop()
        if not p.interiors:
            simple.append(p)
            continue
        hx = p.interiors[0].centroid.x
        parts += [q for q in split(p, LineString([(hx, -2000), (hx, 2000)])).geoms if q.area > 1.0]
    return [[(round(x, 2), round(z, 2)) for x, z in p.exterior.coords[:-1]] for p in simple]


def square_without_street():
    """The square, minus the mouth of Via Vittorio Emanuele: the street's terrazzo starts there
    (via_vittorio_emanuele.py), and two pavings drawn on top of each other flicker."""
    from shapely.geometry import LineString, Polygon
    sq = Polygon([(3383, -686), (curb(-686) - 7.6, -686), (curb(-560) - 7.6, -560), (3383, -560)])
    from streets import via_area
    street = via_area()
    out = sq.difference(street)
    assert out.geom_type == "Polygon", out.geom_type
    return [(round(x, 2), round(z, 2)) for x, z in out.exterior.coords[:-1]]


# The mouth of Via XX Settembre (owner, 2026-12-16, issue #352): the street meets the square on its
# south-west side, but the walkway under the ficus row, its gravel bed and basalt edging, the granite
# kerb strip and the row of granite cubes all ran straight across the mouth, and a ficus stood in it:
# from the carriageway there was no road entrance at all, only pavement, trees and cubes. The other
# mouths were checked the same way: Via Garibaldi and Via Porcile already have their trees out of the
# carriageway, Via Vittorio Emanuele is cut out of the square above, Via Antonio Gramsci leaves north
# of the ficus strip. Here the opening is cut on the OSM centreline of Via Venti Settembre (the nav
# nodes (3393, -579.9) to (3407.7, -576.3), one-way west for cars), 5.8 m wide like the carriageway
# between the house fronts, flared where it meets the waterfront road. Only what stood in the opening
# goes: the ficus at z=-580.2 (2.35 m from the centreline) and the granite cube at z=-577.2 (on it);
# their neighbours at 3.4 m stay and flank the entrance.
XX_A, XX_B = (3393.0, -579.9), (3407.7, -576.3)     # OSM centreline nodes of the mouth
_xxl = math.hypot(XX_B[0] - XX_A[0], XX_B[1] - XX_A[1])
XX_U = ((XX_B[0] - XX_A[0]) / _xxl, (XX_B[1] - XX_A[1]) / _xxl)   # east, out of the street
XX_W = 4.0                                          # half the opening at the kerb line
# The two palazzi are not symmetric about the OSM centreline (owner, 2026-12-17, "in modo preciso"):
# measured between their real corners the mouth is ~9.3 m, the north front 3.6 m north of the
# centreline and the red palazzo's front 5.7 m south of it. The old symmetric 8 m ran over the
# north palazzo and stopped ~1.7 m short of the red one. d in xx_point is south-positive.
XX_D_NORTH, XX_D_SOUTH = -3.6, 5.7


def xx_point(t, d):
    """t m east of XX_A along the centreline, d m south of it"""
    return (round(XX_A[0] + XX_U[0] * t - XX_U[1] * d, 2), round(XX_A[1] + XX_U[1] * t + XX_U[0] * d, 2))


def xx_mouth():
    """the opening: straight through the pavement, flared at the carriageway (t 11 is the kerb line)"""
    from shapely.geometry import Polygon
    # wall to wall between the palazzi in the street, tapering back to the kerb opening east of
    # the crossing so it does not eat the ficus gravel bed south of the mouth
    # west end at t=-12, exactly the line of the two palazzi corners (north (3382.1,-586.3),
    # red (3380.0,-577.2)): at t=-9 the asphalt stopped 3 m short of both buildings and a strip
    # of sanpietrini showed between it and them (owner photo, 2026-12-17)
    return Polygon([xx_point(-12, XX_D_NORTH), xx_point(11, XX_D_NORTH), xx_point(19, -XX_W - 0.9),
                    xx_point(19, XX_W + 0.9), xx_point(11, XX_W), xx_point(2.5, XX_D_SOUTH),
                    xx_point(-12, XX_D_SOUTH)])


def _cut_xx_mouth(srfs):
    """the square's paving, walkway, beds and kerb strip stop at the opening; the asphalt carriageway
    is cut too and relaid as one piece through the mouth, so nothing is drawn twice"""
    mouth = xx_mouth()
    out = []
    for s_ in srfs:
        from shapely.geometry import Polygon
        P_ = Polygon(s_["polygon"]).buffer(0)
        if not P_.intersects(mouth):
            out.append(s_)
            continue
        for ring in simple_rings(P_.difference(mouth)):
            out.append({**s_, "polygon": ring})
    return out


surfaces = [
    # square in front of the buildings (statue, café): porphyry cubetti laid in fan arcs (photo 4124)
    {"material": "cubetti_arc", "color": "#86776f", "polygon": square_without_street()},
    # walkway under the ficus row: grey-brown cubetti with light mortar and basalt bands (photos 10, 4130)
    {"material": "cubetti", "color": "#8f8a86", "polygon": strip(-7.6, 0.0, -735, -548)},
    # road, parking and port forecourt from the ficus row to the quay edge: porphyry setts, textured with the
    # owner's photo IMG_4126 ("use this for the road": the carriageway too, as the owner surveyed it on site);
    # clipped to the coastline by build_hero.py, so nothing is paved over the sea
    {"material": "porphyry_setts", "color": "#9a8782", "polygons": _without_lungomare(strip(0.0, 120.0, -735, -545, 5.0))},
    # the carriageway along the ficus row is asphalt (owner, December 2026; orthophoto): from the curb by the ficus
    # row to the dark kerb of the ferry forecourt, and up to the wall of the raised lungomare and the boarding apron
    {"material": "asphalt", "color": "#77797a",
     "polygons": _without_lungomare([(curb(z) + 0.05, z) for z in range(-735, -544, 5)]
                                   + [(road_e(z) + (8.0 if z <= -645 else -0.35), z) for z in range(-545, -736, -5)])},
]
def _island_east_cut(rd):
    """The island's east end, cut back to the inside of the pier-head curve (owner 2026-12-17,
    photo at the curve: "nella corsia di sinistra deve essere asfaltato, c'è anche l'altra
    texture nella curva"): the old round cap (radius 7.6 m about the axis end) bulged into the
    left lane all round the turn, with the white edge line running inside the pink paving.
    The paving now ends 0.25 m inside the inner edge line: an arc about the curve centre
    (s 50.3, d -2.15 in the island frame -- midway between the north centreline d 8.3 and the
    south d -12.6) whose radius runs 7.05 m at the north kerb (d 4.9) to 5.45 m at the south
    face (d -7.6), tangent to both straight sides. rd(s, d) maps the island frame to world."""
    from shapely.geometry import Polygon
    pts = []
    for k in range(25):
        t = k / 24
        r = 7.05 - 1.6 * t
        pts.append(rd(50.3 + r * math.sin(math.pi * t), -2.15 + r * math.cos(math.pi * t)))
    return Polygon(pts + [rd(90, -20), rd(90, 20), rd(50.3, 20)]).buffer(0)   # overshoot N/S: no spike along the kerb lines


def ferry_queue():
    """The queue for the ferry on Molo Tagliafico is asphalt (owner, December 2026; 2022 orthophoto): from the road
    across the forecourt onto the pier, both lanes along the pier and the turn round its end. South of the
    south lane the forecourt stays porphyry (owner 2026-12-17: the piece to asphalt was small,
    only a few metres, not the whole forecourt): the existing ferry-front asphalt -- the apron
    south of the south lanes, APRON_RING_SD below -- is lengthened west to the carriageway
    instead of adding a separate piece. The island with the ticket buildings, rounded at its
    east end, stays paved. Clipped to the coastline by build_hero.py; rings."""
    from shapely.geometry import LineString, Point, Polygon, box
    from streets import ferry_apron, lungomare_area
    island = LineString([(3454, -621.8), (3503, -610.5)]).buffer(7.6, cap_style=2).union(Point(3503, -610.5).buffer(7.6))
    # the island's north side is cut at d = +4.9 in its frame (island_poly below, owner 2026-12-16):
    # the queue asphalt takes the freed strip too, so no pink paving is left under the north lanes
    _ia, _ib = (3454.0, -621.8), (3503.0, -610.5)
    _il = math.hypot(_ib[0] - _ia[0], _ib[1] - _ia[1])
    _iu = ((_ib[0] - _ia[0]) / _il, (_ib[1] - _ia[1]) / _il)
    _inn = (_iu[1], -_iu[0])
    _rd = lambda s, d: (_ia[0] + _iu[0] * s + _inn[0] * d, _ia[1] + _iu[1] * s + _inn[1] * d)  # noqa: E731
    island = island.intersection(Polygon([_rd(-30, 4.9), _rd(90, 4.9), _rd(90, -40), _rd(-30, -40)]))
    island = island.difference(_island_east_cut(_rd))   # east cap cut to the curve: left lane asphalt
    south = lambda x: -605 + 0.23 * (x - 3452)      # the pier's south edge, carried west across the forecourt
    east_of_road = Polygon([(road_e(z) - 0.35, z) for z in range(-650, -575, 5)] + [(3600, -575), (3600, -650)])
    north_of_south = Polygon([(3400, south(3400)), (3600, south(3600)), (3600, -700), (3400, -700)])
    g = (east_of_road.intersection(north_of_south).intersection(box(3400, -645, 3600, -560)).difference(island)
         .difference(lungomare_area(60.0).buffer(0.05)).difference(ferry_apron().buffer(0.05)))   # the apron itself only:
    # its band out to sea (as cut from the porphyry) would leave a strip of the pier unpaved
    return simple_rings(g)


surfaces.append({"material": "asphalt", "color": "#77797a", "polygons": ferry_queue()})

surfaces = [{**{k: v for k, v in s_.items() if k != "polygons"}, "polygon": ring} if "polygons" in s_ else s_
            for s_ in surfaces for ring in (s_.get("polygons") or [None])]
# gravel beds along the ficus row, interrupted by paved crossings every ~18 m, edged with basalt
z = -733.0
while z < -562:
    z1 = min(z + 15.5, -562)
    # south of the Via XX Settembre mouth the two ficus stand on one gravel bed (owner, 2026-12-16):
    # no paved crossing between the bed cut by the mouth and the next one south
    z0 = -572.7 if abs(z + 570.1) < 0.1 else z
    # basalt slabs in rows between the gravel and the road, light granite curb (photo 4128)
    surfaces.append({"material": "basalt", "color": "#77777a", "polygon": strip(-5.25, -0.25, z0 - 0.15, z1 + 0.15, 2.0)})
    surfaces.append({"material": "gravel", "color": "#c9b79c", "polygon": strip(-5.1, -1.6, z0, z1, 2.0)})
    z = z1 + 2.6
# zebra crossings (orthophoto)
surfaces.append({"material": "granite_slabs", "color": "#c9c7c2", "angle": 0, "polygon": strip(-0.25, 0.05, -735, -548)})
# dark kerb between the carriageway and the ferry forecourt (orthophoto), interrupted only where the
# lengthened ferry-front asphalt meets the carriageway (z=-610..-595, owner 2026-12-17), so there
# the two asphalts meet road to road flush, with no different-texture band or step between
for _z0, _z1 in ((-649, -610), (-595, -545)):
    surfaces.append({"material": "basalt", "color": "#4f4c4a",
                     "polygon": [(road_e(z) - 0.35, z) for z in range(_z0, _z1 + 1, 5)]
                     + [(road_e(z), z) for z in range(_z1, _z0 - 1, -5)]})
# the Via XX Settembre opening itself: asphalt continuous with the carriageway, white edge lines
# along the cut pavement, and the pedestrian crossing over the mouth just inside the kerb line
surfaces = _cut_xx_mouth(surfaces)
# drawn right after the carriageway asphalt, at its height: appended at the end it sat ~12 cm above
# the road (build_hero lifts each surface by its order), a raised step across the entrance (owner, 2026-12-16)
_mouth_asphalt = {"material": "asphalt", "color": "#77797a",  # asphalt, same material/colour as the carriageway it joins (owner, 2026-12-17: "deve essere in asfalto la strada")
                  "polygon": [(round(x, 2), round(z, 2)) for x, z in xx_mouth().exterior.coords[:-1]]}
_carriageway = next(i for i, s_ in enumerate(surfaces) if s_["material"] == "asphalt")
surfaces.insert(_carriageway + 1, _mouth_asphalt)
for d0, d1 in ((XX_D_NORTH + 0.07, XX_D_NORTH + 0.07), (XX_D_SOUTH - 0.22, XX_W - 0.22)):
    # solid white edge lines along the asphalt edges (not the zebra pattern: it cuts dashes);
    # the south line follows the taper back to the kerb opening
    surfaces.append({"material": "granite_slabs", "color": "#e9e8e2",
                     "polygon": [xx_point(-12, d0), xx_point(2.5, d0), xx_point(11, d1),
                                 xx_point(11, d1 + 0.15), xx_point(2.5, d0 + 0.15), xx_point(-12, d0 + 0.15)]})
# the crossing itself, forward into the street (west, past the ficus row and between the house
# fronts), not east on the waterfront carriageway: "più avanti" from the square looking into Via
# XX Settembre (owner, 2026-12-16; moved to the carriageway side first, wrong side). One band, the
# zebra pattern's stripes running along the street as normal parallel bars. (Five separate bar
# polygons at the old angle were cut diagonally by the pattern into diamonds, owner 2026-12-16.)
surfaces.append({"material": "zebra", "color": "#e9e8e2",
                 "angle": round(math.degrees(math.atan2(-XX_U[0], -XX_U[1])), 1),
                 "polygon": [xx_point(-0.5, XX_D_NORTH), xx_point(2.5, XX_D_NORTH),
                             xx_point(2.5, XX_D_SOUTH), xx_point(-0.5, XX_D_SOUTH)]})
# (the ferry boarding apron is in lungomare.py: streets.ferry_apron, from the owner's photos)
# zebra crossings, measured on the orthophoto
surfaces.append({"material": "zebra", "color": "#e9e8e2", "polygon": [(curb(-630.4), -630.4), (3427.0, -630.4), (3427.0, -624.6), (curb(-624.6), -624.6)]})
surfaces.append({"material": "zebra", "color": "#e9e8e2", "polygon": [(curb(-669.8), -669.8), (3445.0, -669.8), (3445.0, -664.6), (curb(-664.6), -664.6)]})
# (a crossing drawn along the road at x 3436-3441, z -680..-670 does not exist: the owner, December 2026)
surfaces.append({"material": "zebra", "color": "#e9e8e2", "angle": -17,
                 "polygon": [(3447.5, -724.5), (3466.0, -719.0), (3466.0, -713.5), (3447.5, -719.0)]})
# flower bed with palms (photos 6, 10, 11): grass oval
import math
bed_c, bed_rx, bed_rz = (3397.6, -607.0), 5.2, 4.3
surfaces.append({"material": "grass", "color": "#6f8f4a", "polygon": [(round(bed_c[0] + bed_rx * math.cos(a), 2), round(bed_c[1] + bed_rz * math.sin(a), 2))
                                                                      for a in [i * 2 * math.pi / 40 for i in range(40)]]})

trees = []
z = -731.0
while z <= -564:
    # no ficus in the mouth of Via Porcile (between Bar Napoleone and Pizzeria Partenope): the
    # row is interrupted by the street there, and the z=-707.8 tree stood in the middle of the
    # carriageway (owner correction, 2026-12-12). Nor the big ficus in front of Partenope's
    # veranda/awning and terrace (z=-713.6, -719.4, -725.2, owner correction 2026-12-12):
    # they blocked the facade; the small potted shrubs and the two palms stay, and the
    # whitewashed ficus row resumes north of the building (z=-731) and south at Napoleone.
    # Bar Napoleone's four big ficus (z=-702..-684.6) move onto the Partenope big-tree row
    # line (z=13.4 in that model's frame, 6 m pitch) and are built by the Partenope model
    # in square beds, as is Via Garibaldi's mouth in sanpietrini south of the bar: the
    # z=-678.8 tree stood in that carriageway (owner corrections 2026-12-12). Nor the z=-580.2
    # ficus in the mouth of Via XX Settembre (issue #352, see xx_mouth above).
    if all(abs(z - gone) > 0.1 for gone in (-707.8, -713.6, -719.4, -725.2,
                                            -702.0, -696.2, -690.4, -684.6, -678.8, -580.2)):
        # the two ficus south of the Via XX Settembre mouth, both on the one gravel bed above,
        # 2 m further south (owner, 2026-12-16, from his screenshot looking west: left is south)
        tz = z + 2.0 if any(abs(z - t0) < 0.1 for t0 in (-574.4, -568.6)) else z
        trees.append({"x": round(curb(tz) - 3.1, 2), "z": round(tz, 2), "r": 4.2, "h": 6.8, "species": "ficus_microcarpa"})
    z += 5.8
trees += [
    {"x": bed_c[0], "z": bed_c[1], "r": 3.4, "h": 13.5, "species": "phoenix_ivy"},
    {"x": 3409.0, "z": -659.5, "r": 3.6, "h": 12.0, "species": "phoenix"},
    {"x": 3394.6, "z": -604.6, "r": 1.6, "h": 4.2, "species": "chamaerops"},
    {"x": 3400.8, "z": -610.2, "r": 1.6, "h": 4.0, "species": "chamaerops"},
    {"x": 3395.6, "z": -610.8, "r": 1.4, "h": 3.4, "species": "chamaerops"},
    {"x": 3400.4, "z": -603.6, "r": 1.4, "h": 3.6, "species": "chamaerops"},
    {"x": 3405.8, "z": -663.0, "r": 1.5, "h": 3.8, "species": "chamaerops"},
]

# the side with the seated figures faces the street to the west (photo 4078)
props = [{"asset": "monument_carlo_emanuele", "x": 3404.3, "z": -631.5, "yaw": math.pi / 2}]
props.append({"kind": "flower_bed", "x": bed_c[0], "z": bed_c[1], "rx": bed_rx, "rz": bed_rz, "seat_from": -70, "seat_to": 95})
# swan-neck lamps along the curb, arm over the road (photos 5, 9, 10)
# owner 2026-12-13: the z=-661 swan-neck by the Napoleone scooter parking
# read as a pole in the road -- removed with the model lamps on that frontage
for z in (-697, -679, -643, -607, -589, -571):
    props.append({"asset": "lamp_lungomare_swan", "x": round(curb(z) - 0.6, 2), "z": z, "yaw": -math.pi / 2})
# granite cubes along the curb (photos 9, 10)
z = -703.0
while z < -562:
    if all(abs(z - lz) > 1.2 for lz in (-697, -679, -661, -643, -607, -589, -571)) and not (-636 < z < -625) and not (-677 < z < -663) and not (-582 < z < -572):   # zebra gaps, and the Via XX Settembre mouth (#352)
        props.append({"asset": "granite_cube", "x": round(curb(z) - 0.35, 2), "z": round(z, 2), "yaw": 0.1})
    z += 3.4
# four-arm lamps in the square (photos 10, 11, 14, 16)
for x, zz in ((3404.0, -661.0), (3398.6, -623.6), (3399.0, -583.0)):
    props.append({"asset": "lamp_piazza_four", "x": x, "z": zz, "yaw": 0.0})
# double waterfront lamps and quay lanterns on the port side (photos 1, 3, 4);
# the ones at (3442.0, -700.0) and (3439.5, -664.0) stood in the Corso Cavour
# carriageway / on the zebra crossing by the statue (owner screenshots
# 2026-12-12: lamp posts in the middle of the road, pole at the crossing to
# remove), so they are gone -- the palazzo model's sidewalk-corner lamps stay
for x, zz in ():
    props.append({"asset": "lamp_lungomare_double", "x": x, "z": zz, "yaw": math.pi / 2})
for x, zz in ((3447.0, -628.0), (3447.0, -612.0)):
    props.append({"asset": "lamp_quay_lantern", "x": x, "z": zz, "yaw": math.pi / 2})
# owner 2026-12-15: no posts-and-chain barrier in front of the Stazione
# Marittima doors (the bollard_quay row at x=3449.5, z -637..-616.2) --
# chain and posts both go, the apron in front of the building stays clear
# litter bins (photo 8)
for x, zz in ((3407.2, -636.5), (3406.0, -600.5), (3408.6, -668.0)):
    props.append({"asset": "bin_cast_iron", "x": x, "z": zz, "yaw": 0.0})
# café gazebos (photos 7, 13-16); tables and chairs only under the pair beside the statue. The two at the corner of
# Via Garibaldi (3412.2, -671.0 and 3407.4, -675.0) are dark louvered pergolas in the photos of December 2026
# (IMG_4310-4315): they are the model assets/models/pergole_porto (assets/src/porto.py)
for x, zz in ((3397.9, -618.2), (3402.3, -618.2), (3391.6, -591.6), (3396.1, -591.6)):
    props.append({"asset": "gazebo", "x": x, "z": zz, "yaw": 0.08})
for gx in (3397.9, 3402.3):
    for dx, dz in ((-0.9, -0.9), (0.9, -0.9), (-0.9, 0.9), (0.9, 0.9)):
        props.append({"asset": "cafe_table", "x": round(gx + dx, 2), "z": round(-618.2 + dz, 2), "yaw": 0.08})
        for cx, cz, yaw in ((0, -0.62, 0.0), (0, 0.62, math.pi)):
            props.append({"asset": "cafe_chair", "x": round(gx + dx + cx, 2), "z": round(-618.2 + dz + cz, 2), "yaw": yaw})

# the spartitraffico in front of Bar Napoleone, between Via Porcile and Via Garibaldi (owner's video IMG_4345,
# December 2026; its light paving and the dots of its planters on the 2022 orthophoto, between the two dark lanes): a
# raised island 3.4 m wide, shortened 2026-12-18 to the owner's two red lines on his top-down
# screenshot ("ridurre lo spartitraffico, deve essere grande come l'isolato"): the tips now fall
# at d 4.1 and 27.6 m along the old axis (z about -697.3 and -675.7), so it is about 23.6 m
# long instead of 35.6 m and no longer reaches towards Via Garibaldi or Via Porcile. A kerb
# step of 15 cm along its sides, light stone setts on top. On
# it: at the north nose a yellow-black painted kerb (the south nose too), the keep-right sign with its yellow panel,
# two round concrete planters with dwarf fan palms and the double lamp of the waterfront; then stone block benches
# and planters in turn, a second lamp half way. Props are appended at the end (the shared map keys them by index).
MEDIAN_Z = (-695.7, -677.3)        # centres of its rounded ends, between the owner's red lines (see above)
MEDIAN_W, MEDIAN_H = 3.4, 0.15


def median_axis(z):
    """centre of the spartitraffico at z: the middle of its light strip on the orthophoto, measured every 3 m"""
    return (3139.89 - 0.4417 * z, z)


def spartitraffico():
    from shapely.geometry import LineString
    line = LineString([median_axis(MEDIAN_Z[0]), median_axis(MEDIAN_Z[1])])
    return line, line.buffer(MEDIAN_W / 2, quad_segs=8)


_m_line, _m_poly = spartitraffico()
_m_ring = [(round(x, 2), round(z, 2)) for x, z in _m_poly.exterior.coords[:-1]]
surfaces.append({"material": "cubetti", "color": "#b3afa7", "polygon": _m_ring})


def _ground():
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))
    from build_buildings import Rasters
    from common import ORIGIN
    R = Rasters()
    return lambda x, z: float(R.ground_at([ORIGIN[0] + x], [ORIGIN[1] - z])[0])   # noqa: E731


ground = _ground()
# its top: a hard plane 15 cm above the road, sloping with it from end to end. The paving and the walker both stand
# on the plane (a raise on the DTM left the walker a few cm inside the paving), and its edge is a step
(_ax, _az), (_bx, _bz) = _m_line.coords
MEDIAN_PLANE = {"ring": _m_ring, "a": [round(_ax, 2), round(_az, 2)], "b": [round(_bx, 2), round(_bz, 2)],
                "ya": round(ground(_ax, _az) + MEDIAN_H, 3), "yb": round(ground(_bx, _bz) + MEDIAN_H, 3), "hard": True}


def median_top(x, z):
    """the island's top at (x, z): the plane, as build_hero lays the paving on it"""
    L2 = (_bx - _ax) ** 2 + (_bz - _az) ** 2
    t = min(1.0, max(0.0, ((x - _ax) * (_bx - _ax) + (z - _az) * (_bz - _az)) / L2))
    return MEDIAN_PLANE["ya"] + (MEDIAN_PLANE["yb"] - MEDIAN_PLANE["ya"]) * t


def _median_kerbs():
    """the kerb step all round the island: a granite face from below the road up to the island's top, along both
    sides and round both noses (the north nose is painted yellow and black over it)"""
    pts = []
    ring = list(_m_poly.exterior.coords)
    for (x0, z0), (x1, z1) in zip(ring, ring[1:]):
        n = max(1, int(math.hypot(x1 - x0, z1 - z0) // 2.0))
        for k in range(n):
            x, z = x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n
            pts.append([round(x, 2), round(z, 2), round(ground(x, z) - 0.1, 3), round(median_top(x, z) + 0.025, 3)])
    pts.append(list(pts[0]))
    return [{"kind": "wall", "x": pts[0][0], "z": pts[0][1], "style": "granite", "pts": pts}]


def _along(d):
    """the point d m along the island's axis from the centre of its north end, and the axis yaw (game convention)"""
    # interpolate() wraps negative distances to the far end, so extrapolate by hand
    # for the planter pair just behind the north nose (d < 0)
    (ax, az), (bx, bz) = _m_line.coords
    ux, uz = (bx - ax) / _m_line.length, (bz - az) / _m_line.length
    yaw = math.atan2(-ux, -uz)
    return ax + ux * d, az + uz * d, yaw


_x, _z, _yaw = _along(0.0)
median_props = [
    {"asset": "kerb_nose_striped", "x": round(_x, 2), "z": round(_z, 2), "yaw": round(_yaw + math.pi, 3), "dy": 0.0},
    # owner 2026-12-13: the keep-right sign pole on the median nose still read
    # as a lamp pole in the middle of the road; removed, island furniture stays
]
for d, off in ((-0.5, -0.8), (-0.5, 0.8)):            # the two planters either side behind the north nose
    x, z, yaw = _along(d)
    median_props.append({"asset": "planter_round_palm", "x": round(x + off * math.cos(yaw), 2), "z": round(z - off * math.sin(yaw), 2),
                         "yaw": 0.0, "dy": MEDIAN_H})
# owner 2026-12-12: the two double lamps on the spartitraffico read as lamp
# posts in the middle of the road in front of Napoleone/Partenope; removed,
# benches and planters on the island stay
# benches and planters redistributed over the shortened island, keeping the rounded
# ends, the two planters at the north (right in the owner's photo) nose and the striped
# nose at the south (left) end; the central bench and planter are removed to fit
# (owner, 2026-12-18), so prop indexes after them shift by two
for d, asset in ((2.9, "bench_stone_block"), (6.3, "planter_round_palm"),
                 (9.7, "bench_stone_block"), (13.1, "planter_round_palm"),
                 (16.5, "bench_stone_block"), (19.9, "planter_round_palm")):
    x, z, yaw = _along(d)
    median_props.append({"asset": asset, "x": round(x, 2), "z": round(z, 2),
                         "yaw": round(yaw + (math.pi / 2 if asset == "bench_stone_block" else 0.0), 3), "dy": MEDIAN_H})
for q in median_props:                                 # on the island's top, not on the road under it
    if q["asset"] != "kerb_nose_striped":
        q["dy"] = round(median_top(q["x"], q["z"]) + 0.02 - ground(q["x"], q["z"]), 3)
median_props += _median_kerbs()
props += median_props

# the pavement in front of Bar Napoleone (owner's video of 2026-12-10): from the palazzo's front to the curb, between the
# mouths of Via Garibaldi and Via Porcile, large light stone slabs with grates round the ficus, 15 cm above the road
# with a granite kerb all along its open sides (a hard plane: the walker steps up onto it). The square's paving is cut
# out of it; the ficus there are taller and lean towards the harbour as in the video, the lamps are the light grey
# double ones of the video, the granite cubes along the curb are grey bollards with chains.
NAP_A, NAP_B = (3416.5, -683.8), (3424.9, -707.5)           # the palazzo's harbour front (building osmw1571752618~2)
_nl = math.hypot(NAP_B[0] - NAP_A[0], NAP_B[1] - NAP_A[1])
_nu = ((NAP_B[0] - NAP_A[0]) / _nl, (NAP_B[1] - NAP_A[1]) / _nl)


def _front(s, d=0.0):
    """s m along the front from the Via Garibaldi corner, d m out of the wall (east)"""
    return (NAP_A[0] + _nu[0] * s - _nu[1] * d, NAP_A[1] + _nu[1] * s + _nu[0] * d)


def napoleone_zone():
    from shapely.geometry import Polygon
    ss = [-0.4 + k * (_nl + 1.4) / 10 for k in range(11)]
    wall = [_front(s, -0.3) for s in ss]
    kerb = [(round(curb(z), 2), round(z, 2)) for _, z in reversed(wall)]
    return Polygon(wall + kerb).buffer(0)


NAP_ZONE = napoleone_zone()
_zw = [(x, z) for x, z in NAP_ZONE.exterior.coords]
_za = _front(-0.4, 4.0)
_zb = _front(_nl + 1.0, 4.0)
NAP_H = 0.15
NAP_PLANE = {"ring": [[round(x, 2), round(z, 2)] for x, z in _zw[:-1]], "a": [round(_za[0], 2), round(_za[1], 2)],
             "b": [round(_zb[0], 2), round(_zb[1], 2)],
             "ya": round(ground(curb(_za[1]), _za[1]) + NAP_H, 3), "yb": round(ground(curb(_zb[1]), _zb[1]) + NAP_H, 3),
             "hard": True, "name": "napoleone_pavement"}


def nap_top(x, z):
    (ax, az), (bx, bz) = NAP_PLANE["a"], NAP_PLANE["b"]
    t = min(1.0, max(0.0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)))
    return NAP_PLANE["ya"] + (NAP_PLANE["yb"] - NAP_PLANE["ya"]) * t


def _cut_zone(srfs):
    from shapely.geometry import Polygon
    out = []
    for s_ in srfs:
        P_ = Polygon(s_["polygon"]).buffer(0)
        if not P_.intersects(NAP_ZONE):
            out.append(s_)
            continue
        for ring in simple_rings(P_.difference(NAP_ZONE)):
            out.append({**s_, "polygon": ring})
    return out


from shapely.geometry import Point as _Pt
surfaces = _cut_zone(surfaces)
surfaces.append({"material": "granite_slabs", "color": "#cdc3ae", "angle": round(math.degrees(math.atan2(_nu[0], -_nu[1])), 1),
                 "polygon": [(round(x, 2), round(z, 2)) for x, z in _zw[:-1]]})
for t in trees:
    if -721 < t["z"] < -677 and t.get("species") == "ficus_microcarpa":
        # leaning out of the front, towards the harbour (lean_dir: radians from +x towards +z)
        t.update({"h": 8.6, "r": 4.8, "crown": 3.3, "lean": 9.0, "lean_dir": round(math.atan2(_nu[0], -_nu[1]), 3)})
        if NAP_ZONE.contains(_Pt(t["x"], t["z"])):
            surfaces.append({"material": "grata", "color": "#6f6d69", "angle": 0,
                             "polygon": [(round(t["x"] + dx, 2), round(t["z"] + dz, 2)) for dx, dz in ((-0.7, -0.7), (0.7, -0.7), (0.7, 0.7), (-0.7, 0.7))]})
# owner 2026-12-12: the ornate double-bell lamps in front of Bar Napoleone
# belong on the sidewalk corners (built by bar_napoleone_palazzo); these two
# hero duplicates stood in the dehors / Via Garibaldi mouth, so they go
props = [p_ for p_ in props
         if not (p_.get("asset") == "lamp_lungomare_swan" and p_["z"] in (-697, -679))]
# owner 2026-12-12: in front of Bar Napoleone there were TWO rows of chain
# bollards; the inner/left row (these granite cubes turned bollards, local
# z ~10.5 in the Partenope frame, by the dehors) is removed -- only the
# bar_napoleone_palazzo model's row along the slanted kerb stays
props = [p_ for p_ in props
         if not (p_.get("asset") == "granite_cube" and -705 < p_["z"] < -680)]
_bol = [i for i, p_ in enumerate(props) if p_.get("asset") == "bollard_chain_grey"]
for i in _bol:
    nxt = props[i + 1] if i + 1 < len(props) else None
    if nxt and nxt.get("asset") == "bollard_chain_grey" and math.hypot(nxt["x"] - props[i]["x"], nxt["z"] - props[i]["z"]) < 4.0:
        props[i]["chain_to_next"] = True
for p_ in props:                                    # standing on the raised pavement
    if "x" in p_ and p_.get("kind") is None and NAP_ZONE.buffer(0.3).contains(_Pt(p_["x"], p_["z"])):
        p_["dy"] = round(nap_top(p_["x"], p_["z"]) + 0.02 - ground(p_["x"], p_["z"]), 3)


def _nap_kerb():
    """granite kerb faces on the open sides of the raised pavement: the curb and both street mouths"""
    ring = [(x, z) for x, z in NAP_ZONE.exterior.coords]
    pts = []
    for (x0, z0), (x1, z1) in zip(ring, ring[1:]):
        mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
        # skip the stretch along the palazzo (within 0.6 m of the front line)
        d_wall = abs((mx - NAP_A[0]) * _nu[1] - (mz - NAP_A[1]) * _nu[0])
        if d_wall < 0.6:
            if pts:
                yield pts
                pts = []
            continue
        n = max(1, int(math.hypot(x1 - x0, z1 - z0) // 1.5))
        for k in range(n + 1):
            x, z = x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n
            q = [round(x, 2), round(z, 2), round(ground(x, z) - 0.1, 3), round(nap_top(x, z) + 0.025, 3)]
            if not pts or q[:2] != pts[-1][:2]:
                pts.append(q)
    if pts:
        yield pts


for pts in _nap_kerb():
    if len(pts) >= 2:
        props.append({"kind": "wall", "x": pts[0][0], "z": pts[0][1], "style": "granite", "pts": pts})

# Molo Tagliafico, the ferry pier (owner's videos IMG_4361, December 2026): its top is a hard plane over the DBGT outline
# (the walker reaches the edge without sinking where the terrain falls to the sea), and the area draws its own quay
# walls and granite coping instead of the generic deck (deck_cut_extra). The lanes are concrete slabs with yellow
# lines; along the north side a walk behind yellow concrete kerbs, iron bollards on the edge, the old hand crane at
# the end. The moorers' island is flush with the pier (owner 2026-12-16, photo from the west: "c'è uno
# scalino prima della banchina, deve essere uniforme" — the old 15 cm raised slab showed a vertical
# step face at its west end and along the road): same plane as the quay, a granite edge strip only,
# no step across the pedestrian or vehicle path anywhere round its perimeter. Their cabin,
# three-lantern lamps, benches, bins stand on it at quay level.
MOLO = [(3450.3, -603.7), (3450.6, -606.9), (3451.5, -616.1), (3458.8, -614.8), (3458.6, -613.7), (3469.9, -611.6),
        (3470.6, -615.5), (3471.4, -619.6), (3460.0, -621.7), (3459.9, -621.0), (3452.6, -622.1), (3454.5, -631.9),
        (3455.2, -635.9), (3536.8, -617.3), (3537.2, -617.3), (3529.9, -585.6), (3451.5, -603.4)]
MOLO_N = ((3455.2, -635.9), (3536.8, -617.3))       # the north edge (the marina), east end, south edge (the ferry)
MOLO_E = ((3537.2, -617.3), (3529.9, -585.6))
MOLO_S = ((3529.9, -585.6), (3451.5, -603.4))
ISLAND_AXIS = ((3454.0, -621.8), (3503.0, -610.5))
ISLAND_R = 7.6
# Owner 2026-12-16, looking at the #357 result from above: the central area was still too wide, too
# much sidewalk on the left (north) of the buildings. The island is cut by the half-plane d <= +4.9
# in its frame (s along the axis west->east, d towards the north edge): 15.2 m -> 12.5 m wide, the
# south side and the buildings untouched, the freed 2.7 m strip asphalt, so the north side carries
# two real 3.4 m lanes (d 4.9..11.7) beside the 2.3 m walk. The moorers' cabin (centre d 3.0, north
# face 4.35) and the bins (d 3.6) stay inside the reduced island.
ISLAND_NORTH_D = 4.9


def molo_poly():
    from shapely.geometry import Polygon
    return Polygon(MOLO).buffer(0)


def island_frame(s, d):
    a, b = ISLAND_AXIS
    il = math.hypot(b[0] - a[0], b[1] - a[1])
    iu = ((b[0] - a[0]) / il, (b[1] - a[1]) / il)
    inn = (iu[1], -iu[0])
    return (a[0] + iu[0] * s + inn[0] * d, a[1] + iu[1] * s + inn[1] * d)


def island_poly():
    from shapely.geometry import LineString, Point, Polygon
    a, b = ISLAND_AXIS
    south = Polygon([island_frame(-30, ISLAND_NORTH_D), island_frame(90, ISLAND_NORTH_D),
                     island_frame(90, -40), island_frame(-30, -40)])
    g = (LineString([a, b]).buffer(ISLAND_R, cap_style=2).union(Point(b).buffer(ISLAND_R, quad_segs=12))
         .intersection(south).intersection(molo_poly()).difference(_island_east_cut(island_frame))).buffer(0)
    return max(getattr(g, "geoms", [g]), key=lambda p: p.area)


_pa, _pb = (3456.0, -612.0), (3531.0, -603.0)            # the pier's long axis, west to east
_samples = [(_pa[0] + (_pb[0] - _pa[0]) * t, _pa[1] + (_pb[1] - _pa[1]) * t) for t in (0.0, 0.1, 0.2, 0.8, 0.9, 1.0)]
_gw = sorted(ground(x, z) for x, z in _samples[:3])[1]
_ge = sorted(ground(x, z) for x, z in _samples[3:])[1]
PIER_PLANE = {"ring": [list(p_) for p_ in MOLO], "a": list(_pa), "b": list(_pb), "ya": round(_gw, 3), "yb": round(_ge, 3),
              "hard": True, "name": "molo_tagliafico",
              "quay": [[MOLO_N[0][0], MOLO_N[0][1], MOLO_N[1][0], MOLO_N[1][1]], [MOLO_E[0][0], MOLO_E[0][1], MOLO_E[1][0], MOLO_E[1][1]],
                       [MOLO_S[0][0], MOLO_S[0][1], MOLO_S[1][0], MOLO_S[1][1]]]}
_isl = island_poly()
ISLAND_PLANE = {"ring": [[round(x, 2), round(z, 2)] for x, z in _isl.exterior.coords[:-1]], "a": list(_pa), "b": list(_pb),
                "ya": round(_gw, 3), "yb": round(_ge, 3), "hard": True, "name": "molo_island"}
# The west approach (owner 2026-12-16, photos from the west and from the south side: "c'è uno scalino
# prima della banchina, deve essere uniforme"): the forecourt DTM is 0.85-1.05 m where the pier plane
# is 1.41 m, so the paving met the quay as a raised slab with a step face at the island's west end
# and along the south-west edge. A gentle ramp plane (s -30..-2 in the island frame, the whole width
# from the north lanes to the south lanes, 0.76 -> 1.41 m, ~2.3%) carries paving, walker and car up
# to quay level with no step anywhere across the path; it starts far enough west to meet the
# forecourt at its own level -- ending at s -16 left a 16 cm lip there that launched a car entering
# on the south side (drive check 2026-12-16, #357). Quay level is reached at s=-2, the plate /
# molo west corner, and the lungomare berth planes (apron, strip) are this same plane, so in
# front of the docking plate, quay, sidewalk and road are one height at every section (owner
# 2026-12-17: "i pavimenti sono ad altezze diverse", "non è omogenea la strada").
APPROACH_PLANE = {"ring": [[round(x, 2), round(z, 2)] for x, z in
                           (island_frame(-30, -17.8), island_frame(18, -17.8),
                            island_frame(18, 12.5), island_frame(-30, 12.5))],
                  "a": [round(v, 2) for v in island_frame(-30, 0)], "b": [round(v, 2) for v in island_frame(-2, 0)],
                  "ya": 0.76, "yb": 1.41, "hard": True, "name": "molo_approach",
                  # the paving round it meets its edge over 4 m instead of a step (build_hero.skirt_heights,
                  # pipeline/check_ground.py: 51 m of step with nothing drawn on it along this edge)
                  "skirt": 4.0}
# The ferry apron south of the south lanes, where the bow ramp's iron base stands (owner
# 2026-12-17, photos from the apron: the wall under the iron plate had gone, "c'è ancora lo
# scalino lì" and the bollards were half sunk): no plane covered it, so its paving draped the
# smoothed terrain (1.0-1.3 m by the plate) and met the south road and the base (1.49 m) as a
# step. This plane carries it from the forecourt up to quay level at the plate, flush with the
# south road along its north edge; its quay segment is the forecourt's east edge under the
# plate (the corner where the pier's south face meets it, measured for the ferry berth in
# client/src/ferry/index.ts), so the terrain flap seaward of it is cut and the granite wall
# added below stands there instead, continuous with the pier's south wall round the corner.
# The ring stops on the forecourt's east edge (s ~0.6 in this frame, the corner line to
# (3440.9, -560)): at s=3 the plane hung 2.4 m over the water east of the corner and the
# walker stood on air there (owner photo 2026-12-17), the paving being clipped to land.
# Lengthened west to the carriageway (owner 2026-12-17, red on the map then "non devi aggiungere
# un pezzo, devi allungare l'asfalto davanti al traghetto per farlo arrivare alla strada"): the
# apron's own west edge, which stopped at s=-16 leaving a porphyry gap against the lungomare
# road, now follows the carriageway edge line road_e(z)-0.35 (s -24.5 at the south lanes to
# s -22.8 at the south side). No separate piece; the porphyry stays everywhere south and east.
APRON_RING_SD = ((-24.5, -17.4), (0.5, -17.4), (0.6, -23), (-1, -33), (-22.8, -33), (-23.5, -25))
# The plane's gradient is diagonal (owner 2026-12-17, after the first apron fix: "qua c'è
# ancora uno scalino"): a gradient along s alone capped at quay level from s=-4, so along
# the apron's north edge it stood 9-17 cm above the south road (the approach plane) as a
# step face under the edge line. Now the height along that edge is the approach plane's
# own height at every s, rising gently southwards to quay level at the iron base: one
# uniform slope, no step and no crease across the yard.
# (gradient: the approach ramp's own, plus 0.3% southward to the iron base, capped there --
# a plain diagonal to the base fell 5-10 cm below the steeper approach along the north edge)
APRON_PLANE = {"ring": [[round(x, 2), round(z, 2)] for x, z in (island_frame(s, d) for s, d in APRON_RING_SD)],
               # gradient starts at the carriageway edge, at the approach ramp's height there
               # (s=-24.5: 0.888 m), so the lengthened apron meets the road flush, no step
               "a": [3426.22, -610.35], "b": [3448.88, -603.11],
               "ya": 0.888, "yb": 1.444, "hard": True, "name": "molo_apron",
               # the lungomare road west of it and the porphyry south of it are draped on the
               # 0.75-0.8 m forecourt: they meet the apron's edge over 4 m instead of a 20-30 cm
               # step with nothing drawn on it (pipeline/check_ground.py, 130 m of it)
               "skirt": 4.0,
               # the quay cut runs on south along the forecourt's east edge past the ferry (owner photo
               # 2026-12-17: porphyry triangles spilling into the water all along it, the cut having
               # stopped where the granite wall ends): straight segments on the edge line
               "quay": [[3450.35, -603.47, 3446.53, -585.88], [3446.53, -585.88, 3440.9, -560.0],
                        [3440.9, -560.0, 3437.25, -544.0], [3437.25, -544.0, 3434.5, -526.75]]}


def _plane_y(pl, x, z):
    (ax, az), (bx, bz) = pl["a"], pl["b"]
    t = min(1.0, max(0.0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)))
    return pl["ya"] + (pl["yb"] - pl["ya"]) * t


def _edge(e, s, d):
    """s m along edge e from its first point, d m into the pier (the edges run with the pier on their right)"""
    (x0, z0), (x1, z1) = e
    L = math.hypot(x1 - x0, z1 - z0)
    ux, uz = (x1 - x0) / L, (z1 - z0) / L
    nx, nz = -uz, ux                                 # into the pier
    return x0 + ux * s + nx * d, z0 + uz * s + nz * d, math.atan2(-ux, -uz), L


# the lanes on the pier are concrete; the queue across the forecourt stays asphalt
from shapely.geometry import Polygon as _Poly, LineString as _Line
_mp = molo_poly()
_new = []
for s_ in surfaces:
    if s_.get("material") == "asphalt" and _Poly(s_["polygon"]).buffer(0).intersects(_mp):
        P_ = _Poly(s_["polygon"]).buffer(0)
        for ring in simple_rings(P_.difference(_mp)):
            _new.append({**s_, "polygon": ring})
        for ring in simple_rings(P_.intersection(_mp)):
            _new.append({**s_, "material": "concrete", "color": "#aeaca6", "polygon": ring})
    else:
        _new.append(s_)
surfaces = _new
# the walk along the north edge (lighter concrete) and the granite coping all round the open edges.
# Owner 2026-12-16 (#357, satellite photo): the walk on the left (north) side of the building was too
# wide and squeezed the road to one lane: 3.4 m -> 2.3 m, and the yellow kerbs/line move towards the
# water (left in his screenshot looking east along the north edge) — first 1 m (blocks 3.55 -> 2.55 m
# from the edge), then, on his look at the result, "ancora più a sinistra": another 1 m, blocks at
# 1.55 m from the edge (1.40..1.70, clear of the bollards at 0.75 and the lamp bases at 1.15), the
# yellow line at 1.75 m, so the strip sits by the real quay edge as in the satellite photo and the
# 1.4 m edge walk inside it stays usable.
for e, w in ((MOLO_N, 2.3),):
    x0, z0, _, L = _edge(e, 6.0, 0.0)
    pts = [_edge(e, t, 0.45)[:2] for t in (6.0, L - 4.0)] + [_edge(e, t, w)[:2] for t in (L - 4.0, 6.0)]
    surfaces.append({"material": "concrete", "color": "#c2bfb7", "polygon": [(round(x, 2), round(z, 2)) for x, z in pts]})
for e in (MOLO_N, MOLO_E, MOLO_S):
    L = _edge(e, 0, 0)[3]
    pts = [_edge(e, t, 0.0)[:2] for t in (0.0, L)] + [_edge(e, t, 0.45)[:2] for t in (L, 0.0)]
    surfaces.append({"material": "granite_slabs", "color": "#d3d0c8", "angle": 0, "polygon": [(round(x, 2), round(z, 2)) for x, z in pts]})
# yellow lines: along the kerbs of the north walk, and round the end of the island
for e in (MOLO_N,):
    L = _edge(e, 0, 0)[3]
    pts = [_edge(e, t, 1.75)[:2] for t in (7.0, L - 6.0)] + [_edge(e, t, 1.87)[:2] for t in (L - 6.0, 7.0)]
    surfaces.append({"material": "concrete", "color": "#d8b93c", "polygon": [(round(x, 2), round(z, 2)) for x, z in pts]})
_c = ISLAND_AXIS[1]
_arc = _Line([(_c[0] + 11.5 * math.cos(a), _c[1] + 11.5 * math.sin(a)) for a in [math.radians(-80 + k * 8) for k in range(21)]])
for ring in simple_rings(_arc.buffer(0.07, cap_style=2).intersection(_mp)):
    surfaces.append({"material": "concrete", "color": "#d8b93c", "polygon": ring})
# manhole covers on the edge walk, inside the yellow kerbs
for t in (14.0, 34.0, 54.0, 72.0):
    x, z, _, _ = _edge(MOLO_N, t, 0.95)
    surfaces.append({"material": "steel_plate", "color": "#6b5546", "angle": 0,
                     "polygon": [(round(x + dx, 2), round(z + dz, 2)) for dx, dz in ((-0.4, -0.3), (0.4, -0.3), (0.4, 0.3), (-0.4, 0.3))]})

# The two-lane road round the island (owner 2026-12-16, #357, satellite photo of the port): asphalt
# distinct from the island's porphyry and the north walk, the turn round the east end and
# No zebra bars on the quay (owner 2026-12-16/17: "le strisce si fermano a metà", "levale
# proprio", "e anche dall'altro lato", then still seeing the zebra bars from the west, and
# "le strisce pedonali vanno levate anche dall'altra parte"); the final markings (below) are
# the dashed centreline delimiting the lanes plus solid edge lines right and left of the
# carriageway, all running the full road without stopping halfway, and the yellow kerbs stay. In the island frame (s along
# the axis west->east, d towards the north edge): the north edge is at d ~ +14 and the island kerb
# now at +4.9 (ISLAND_NORTH_D), so with the 2.3 m walk the north road is d 4.9..11.7: two 3.4 m
# lanes; the south side is d -18..-7.6 (10.4 m: two queue lanes against the south edge). The road
# runs west off the
# pier root onto the forecourt, joining the Piazza Carlo Emanuele carriageway. Surfaces only: the
# pier plane already floors the whole outline, so feet and wheels stay on the paving drawn.
_ia0, _ib0 = ISLAND_AXIS
_iL0 = math.hypot(_ib0[0] - _ia0[0], _ib0[1] - _ia0[1])
_iu0 = ((_ib0[0] - _ia0[0]) / _iL0, (_ib0[1] - _ia0[1]) / _iL0)
_in0 = (_iu0[1], -_iu0[0])


def _rd(s, d):
    return (_ia0[0] + _iu0[0] * s + _in0[0] * d, _ia0[1] + _iu0[1] * s + _in0[1] * d)


_walk_strip = _Poly([_edge(MOLO_N, t, 0.0)[:2] for t in (0.0, _edge(MOLO_N, 0, 0)[3])]
                    + [_edge(MOLO_N, t, 2.3)[:2] for t in (_edge(MOLO_N, 0, 0)[3], 0.0)])
_road = _mp.buffer(-0.45).difference(_isl.buffer(0.15)).difference(_walk_strip)
# Owner 2026-12-17, looking at the west view again: "vedo ancora le strisce e non è uniforme
# l'asfalto, vedo uno scalino". The road polygons stopped at s=-16, so their straight west edge
# crossed the foreground as a grey/dark break reading as a step, and the road colour (#626466)
# differed from the forecourt/queue asphalt (#77797a) it joins. The road now runs west to
# s=-34, past the approach ramp onto the forecourt carriageway, in the same asphalt colour as
# the queue and the lungomare carriageway: one uniform surface, no edge, no step, across the
# whole west join (the approach plane already carries feet and wheels flush there).
_road = _road.union(_Poly([_rd(-34, ISLAND_NORTH_D), _rd(2, ISLAND_NORTH_D), _rd(2, 11.7), _rd(-34, 11.7)]))
_road = _road.union(_Poly([_rd(-34, -17.6), _rd(2, -17.6), _rd(2, -7.6), _rd(-34, -7.6)]))
for ring in simple_rings(_road):
    surfaces.append({"material": "asphalt", "color": "#77797a", "polygon": ring})
# The island's own paving, drawn again here at the road's layer (owner 2026-12-16, looking at the
# west view: "qua sembra ci sia tipo uno scalino, non è uniforme"): the porphyry under it is an
# early surface, laid ~4 cm below the road asphalt by build_hero's per-layer lift, so the island
# read as a raised slab with a face along the lanes and at its west front even though the planes
# are flush. This copy meets the asphalt edge to edge (the road stops 0.15 m short of the island)
# at the same height, and there is no granite kerb wall round the island any more: uniform.
for ring in simple_rings(_isl.buffer(0.15)):
    surfaces.append({"material": "porphyry_setts", "color": "#9a8782", "polygon": ring})
# the ferry apron in the same asphalt, at the road's layer on its plane (above): one uniform
# surface from the south lanes to the iron base, no step and no pale slab in between
surfaces.append({"material": "asphalt", "color": "#77797a",
                 "polygon": [(round(x, 2), round(z, 2)) for x, z in (island_frame(s, d) for s, d in APRON_RING_SD)]})
# west of the island the carriageway runs road to road (owner 2026-12-17, photo of the pink
# strip between the two roads: "la strada arrivi fino alla strada, non deve esserci nessuna
# striscia di texture diversa in mezzo"): the whole west link between the north and south
# lanes is asphalt at the road's layer, up to the island's west front, no porphyry strip
surfaces.append({"material": "asphalt", "color": "#77797a",
                 "polygon": [(round(x, 2), round(z, 2)) for x, z in
                             (_rd(-34, -17.6), _rd(0, -17.6), _rd(0, 11.7), _rd(-34, 11.7))]})
# No parking-bay markings on the south side (owner 2026-12-16: "su questo lato leva i segni dei
# parcheggi che hai messo") and no zebra crossings
# on the quay road either (owner 2026-12-17, west view: "vedo ancora le strisce" -- the zebra
# bars across the north lanes by the buildings were what he still saw; the Via XX Settembre
# crossing, outside the quay, is untouched). The yellow rubber kerbs/line stay.
# What does belong (owner 2026-12-17: "Anche la striscia di delimitazione delle corsie manca",
# then "Se non ci sono metti anche le strisce a destra e sinistra della carreggiata"): the
# lane-delimitation centreline, dashed, and solid edge lines right and left of the carriageway,
# all continuous for the whole two-lane road -- none of them may stop halfway. The edge lines
# run just inside the carriageway edges (north d 5.15 and 11.45, south d -7.85 and -17.35),
# round the pier-head curve and out the west link with the centreline. One path: in from the west link along the north lanes' centre (d=8.3,
# between the two 3.4 m lanes), round the pier-head manoeuvre curve east of the island, and
# back west along the south lanes' centre. The south centre is d=-12.6, midway between its
# edge lines (-7.85 and -17.35): it sat at -11.6, a metre off centre towards the buildings
# (owner 2026-12-17, photo along the south road: "la striscia bianca al centro qua"). The
# curve is one arc about (s 50.3, d -2.15), radius 10.45 m to both centrelines, so the dashes
# stay centred and even round the turn. West end s=-22, at the junction mouth: the lines ran
# to s=-32, across the lungomare carriageway and its zebra (owner, same evening: "le linee
# vanno troppo avanti"). Dashes 3 m on, 3 m off, 15 cm wide.
def _curve_path(d_north, d_south):
    """west link -> north straight -> pier-head arc -> south straight, in the island frame;
    the arc radius eases from the north offset to the south one (the south road is wider)"""
    pts = [(-22.0, d_north), (50.3, d_north)]
    for k in range(1, 24):
        t = k / 24
        r = (d_north + 2.15) + ((-2.15 - d_south) - (d_north + 2.15)) * t
        pts.append((50.3 + r * math.sin(math.pi * t), -2.15 + r * math.cos(math.pi * t)))
    pts += [(50.3, d_south), (-22.0, d_south)]
    return pts


_cl_path = _curve_path(8.3, -12.6)
_cl_pts = [_rd(s, d) for s, d in _cl_path]
_cl_seg = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(_cl_pts, _cl_pts[1:])]
_cl_total = sum(_cl_seg)


def _cl_point(dist):
    for (a, b), L in zip(zip(_cl_pts, _cl_pts[1:]), _cl_seg):
        if dist <= L:
            t_ = dist / L if L else 0.0
            return (a[0] + (b[0] - a[0]) * t_, a[1] + (b[1] - a[1]) * t_,
                    (b[0] - a[0]) / L, (b[1] - a[1]) / L)
        dist -= L
    a, b = _cl_pts[-2], _cl_pts[-1]
    L = _cl_seg[-1]
    return (b[0], b[1], (b[0] - a[0]) / L, (b[1] - a[1]) / L)


for _d_north, _d_south in ((5.15, -7.85), (11.45, -17.35)):   # inner and outer edge lines
    _edge_path = _curve_path(_d_north, _d_south)
    _edge_pts = [_rd(s, d) for s, d in _edge_path]
    for _a_pt, _b_pt in zip(_edge_pts, _edge_pts[1:]):
        _L = math.hypot(_b_pt[0] - _a_pt[0], _b_pt[1] - _a_pt[1])
        _ux, _uz = (_b_pt[0] - _a_pt[0]) / _L, (_b_pt[1] - _a_pt[1]) / _L
        surfaces.append({"material": "granite_slabs", "color": "#e9e8e2", "layer": 63,   # paint, flush with the road
                         "polygon": [(round(_a_pt[0] - _uz * 0.075, 2), round(_a_pt[1] + _ux * 0.075, 2)),
                                     (round(_b_pt[0] - _uz * 0.075, 2), round(_b_pt[1] + _ux * 0.075, 2)),
                                     (round(_b_pt[0] + _uz * 0.075, 2), round(_b_pt[1] - _ux * 0.075, 2)),
                                     (round(_a_pt[0] + _uz * 0.075, 2), round(_a_pt[1] - _ux * 0.075, 2))]})
_dash = 0.0
while _dash + 3.0 <= _cl_total:
    _quad = []
    for _dist, _side in ((_dash, 0.075), (_dash + 3.0, 0.075), (_dash + 3.0, -0.075), (_dash, -0.075)):
        _x, _z, _ux, _uz = _cl_point(_dist)
        _quad.append((round(_x - _uz * _side, 2), round(_z + _ux * _side, 2)))
    surfaces.append({"material": "granite_slabs", "color": "#e9e8e2", "layer": 63, "polygon": _quad})
    _dash += 6.0

molo_props = []


def _pput(asset, x, z, yaw=0.0, top=None, **kw):
    pl = ISLAND_PLANE if _isl.contains(_Pt(x, z)) else PIER_PLANE
    y = top if top is not None else _plane_y(pl, x, z)
    # y_abs: the base sits on the paving drawn over the plane (plane + its lift, ~5-7 cm), at an
    # absolute height. dy alone is measured against the DTM here but applied to the terrain
    # tiles at publish time, and the tiles sink to the seabed at the quay edges: every bollard
    # on the edges came out half sunk in the asphalt, the east ones buried (owner 2026-12-17).
    molo_props.append({"asset": asset, "x": round(x, 2), "z": round(z, 2), "yaw": round(yaw, 3),
                       "dy": round(y + 0.02 - ground(x, z), 3), "y_abs": round(y + 0.055, 3), **kw})


# the crane at the north-east corner, its boom over the end
_cx, _cz, _, _ = _edge(MOLO_N, _edge(MOLO_N, 0, 0)[3] - 2.4, 2.1)
_ex, _ez = 0.975, 0.224                                   # out of the east end
_pput("crane_molo", _cx, _cz, math.atan2(-_ex, -_ez))
# iron bollards on the edges: the north side every 12 m, two at the end, the ferry side every 14 m
for t in range(6, 80, 12):
    x, z, yaw, _ = _edge(MOLO_N, t, 0.75); _pput("bitta", x, z, yaw)
for t in (8.0, 22.0):
    x, z, yaw, _ = _edge(MOLO_E, t, 0.75); _pput("bitta", x, z, yaw)
for t in range(8, 78, 14):
    x, z, yaw, _ = _edge(MOLO_S, t, 0.75); _pput("bitta", x, z, yaw)
# yellow concrete kerbs between the north walk and the lanes
_L = _edge(MOLO_N, 0, 0)[3]
t = 7.5
while t < _L - 6.0:
    x, z, yaw, _ = _edge(MOLO_N, t, 1.55); _pput("kerb_block_yellow", x, z, yaw + math.pi / 2)
    t += 1.0
# the moorers' island
_ia, _ib = ISLAND_AXIS
_iL = math.hypot(_ib[0] - _ia[0], _ib[1] - _ia[1])
_iu = ((_ib[0] - _ia[0]) / _iL, (_ib[1] - _ia[1]) / _iL)
_inn = (_iu[1], -_iu[0])                                  # towards the north side


def _isle(s, d):
    return _ia[0] + _iu[0] * s + _inn[0] * d, _ia[1] + _iu[1] * s + _inn[1] * d


_south_face = math.atan2(_inn[0], _inn[1])               # -z of an object towards the south lanes
x, z = _isle(36.5, 3.0); _pput("cabin_ormeggiatori", x, z, _south_face)
x, z = _isle(31.6, 3.6); _pput("bins_recycling", x, z, _south_face)
for s in (30.0, 43.0):
    x, z = _isle(s, -2.0); _pput("lamp_three_lanterns", x, z, _south_face)
x, z = _isle(_iL + 3.5, 0.0); _pput("lamp_three_lanterns", x, z, _south_face)
for s in (33.0, 37.0, 41.0):
    x, z = _isle(s, -5.6); _pput("bench_lungomare", x, z, _south_face + math.pi)
# quay lanterns on the narrowed north walk (#357), appended last so earlier prop indexes keep theirs
for t in (20.0, 45.0, 70.0):
    x, z, yaw, _ = _edge(MOLO_N, t, 1.15); _pput("lamp_quay_lantern", x, z, yaw)
# owner 2026-12-15: no chain-and-bollard ring at the moorers' island end in
# front of the Stazione Marittima -- the whole barrier (chain and posts) goes
props += molo_props
# no granite kerb wall round the island: its face was the visible step along the lanes and at the
# west front (owner 2026-12-16); the paving meets the asphalt flush. The pier's quay walls stay.
for e in (MOLO_N, MOLO_E, MOLO_S):
    L = _edge(e, 0, 0)[3]
    pts = []
    for k in range(int(L // 2) + 2):
        tt = min(k * 2.0, L)
        x, z, _, _ = _edge(e, tt, 0.0)
        pts.append([round(x, 2), round(z, 2), -1.6, round(_plane_y(PIER_PLANE, x, z) + 0.03, 3)])
    props.append({"kind": "wall", "x": pts[0][0], "z": pts[0][1], "style": "granite", "pts": pts})
# iron mooring bollards at the two west corners (owner 2026-12-17, photo of the north-west
# corner: "l'angolo va sistemato. È sparito un pezzo del ferro a sinistra (anche lì
# teoricamente potrebbe attraccare il traghetto)"): the bollard rows started 6-8 m in from
# the corners, leaving both berthing corners bare. Appended last, indexes preserved.
for e, t in ((MOLO_N, 1.2), (MOLO_S, _edge(MOLO_S, 0, 0)[3] - 1.2)):
    x, z, yaw, _ = _edge(e, t, 0.75)
    props.append({"asset": "bitta", "x": round(x, 2), "z": round(z, 2), "yaw": round(yaw, 3),
                  "dy": round(_plane_y(PIER_PLANE, x, z) + 0.02 - ground(x, z), 3),
                  "y_abs": round(_plane_y(PIER_PLANE, x, z) + 0.072, 3)})   # base on the drawn paving top
# the quay wall under the ferry ramp's iron plate (owner 2026-12-17: "si è [sparito] il muro
# sotto la lastra di ferro"): the plate straddles the forecourt's east edge south of the pier's
# south-west corner, where no wall was drawn -- the generic deck face there is cut away under
# the paving and the terrain flap with it, so the plate hung over a void. A granite face on
# that edge, from the corner south past the plate, continuous with the pier's south wall.
_wall_pts = []
for k in range(10):
    t = k * 2.0
    _wall_pts.append([round(3450.35 - 0.2124 * t, 2), round(-603.47 + 0.9772 * t, 2), -1.6, 1.5])
props.append({"kind": "wall", "x": _wall_pts[0][0], "z": _wall_pts[0][1], "style": "granite", "pts": _wall_pts})

# the south nose of the shortened spartitraffico gets the same yellow-black striped kerb
# as the north one (appended last, indexes preserved)
_x, _z, _yaw = _along(_m_line.length)
props.append({"asset": "kerb_nose_striped", "x": round(_x, 2), "z": round(_z, 2),
              "yaw": round(_yaw, 3), "dy": 0.0})

hero = {
    "id": "piazza_carlo_emanuele",
    "name": "Piazza Carlo Emanuele III e lungomare",
    "centre": [3404.3, -631.5],
    "radius": 34.0,
    "exclude": 70.0,
    # old low-poly trees in front of Bar Napoleone, duplicating the ficus row; and two mapped lamps
    # standing in the quay road — (3501, -618) in the middle of the north lane at the island's east
    # end and (3510, -609) in the pier-head manoeuvre area: driving the road ran straight into both
    # (measured 2026-12-16, #357 drive check)
    "exclude_points": [[3430, -700, 25], [3501, -618, 3], [3510, -609, 3]],
    "balcony_share": 0.4,
    "benches": False,
    "wall_lanterns": False,
    "osm_names": [],
    "trees": trees,
    "props": props,
    "surfaces": surfaces,
    "planes": [MEDIAN_PLANE, NAP_PLANE, APPROACH_PLANE, APRON_PLANE, ISLAND_PLANE, PIER_PLANE],
    "deck_cut_extra": [MOLO],
    "sources": SRC,
}
out = Path(__file__).resolve().parent.parent / "piazza_carlo_emanuele.json"
out.write_text(json.dumps(hero, indent=1, ensure_ascii=False) + "\n")
print(f"{len(trees)} trees, {len(props)} props, {len(surfaces)} surfaces -> {out.name}")
