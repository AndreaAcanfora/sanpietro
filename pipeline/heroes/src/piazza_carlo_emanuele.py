"""Writes pipeline/heroes/piazza_carlo_emanuele.json (Piazza Carlo Emanuele III and the waterfront
in front of the port). Positions read on the regional 2022 orthophoto (12 cm/px) and the owner's
photos of 29-30 November 2026; the waterfront curb is slightly rotated, hence curb(z)."""
import json
import math
from pathlib import Path

SRC = [{"photo": "survey:photos by the repository owner, Piazza Carlo Emanuele III and waterfront, November 2026",
        "note": "lamps, bins, granite cubes, gazebos, flower bed, palms, ficus row, paving"},
       {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "positions of trees, statue, gazebos, crossings, curb lines"}]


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


def curb(z):
    """x of the road curb on the town side of the waterfront at local z (east side of the ficus row)."""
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
def ferry_queue():
    """The queue for the ferry on Molo Tagliafico is asphalt (owner, December 2026; 2022 orthophoto): from the road
    across the forecourt onto the pier, both lanes along the pier and the turn round its end. The island with the
    ticket buildings, rounded at its east end, stays paved. Clipped to the coastline by build_hero.py; rings."""
    from shapely.geometry import LineString, Point, Polygon, box
    from streets import ferry_apron, lungomare_area
    island = LineString([(3454, -621.8), (3503, -610.5)]).buffer(7.6, cap_style=2).union(Point(3503, -610.5).buffer(7.6))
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
    # basalt slabs in rows between the gravel and the road, light granite curb (photo 4128)
    surfaces.append({"material": "basalt", "color": "#77777a", "polygon": strip(-5.25, -0.25, z - 0.15, z1 + 0.15, 2.0)})
    surfaces.append({"material": "gravel", "color": "#c9b79c", "polygon": strip(-5.1, -1.6, z, z1, 2.0)})
    z = z1 + 2.6
# zebra crossings (orthophoto)
surfaces.append({"material": "granite_slabs", "color": "#c9c7c2", "angle": 0, "polygon": strip(-0.25, 0.05, -735, -548)})
# dark kerb between the carriageway and the ferry forecourt (orthophoto)
surfaces.append({"material": "basalt", "color": "#4f4c4a", "polygon": [(road_e(z) - 0.35, z) for z in range(-649, -544, 5)] +
                 [(road_e(z), z) for z in range(-545, -650, -5)]})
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
    trees.append({"x": round(curb(z) - 3.1, 2), "z": round(z, 2), "r": 4.2, "h": 6.8, "species": "ficus_microcarpa"})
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
for z in (-697, -679, -661, -643, -607, -589, -571):
    props.append({"asset": "lamp_lungomare_swan", "x": round(curb(z) - 0.6, 2), "z": z, "yaw": -math.pi / 2})
# granite cubes along the curb (photos 9, 10)
z = -703.0
while z < -562:
    if all(abs(z - lz) > 1.2 for lz in (-697, -679, -661, -643, -607, -589, -571)) and not (-636 < z < -625) and not (-677 < z < -663):
        props.append({"asset": "granite_cube", "x": round(curb(z) - 0.35, 2), "z": round(z, 2), "yaw": 0.1})
    z += 3.4
# four-arm lamps in the square (photos 10, 11, 14, 16)
for x, zz in ((3404.0, -661.0), (3398.6, -623.6), (3399.0, -583.0)):
    props.append({"asset": "lamp_piazza_four", "x": x, "z": zz, "yaw": 0.0})
# double waterfront lamps and quay lanterns on the port side (photos 1, 3, 4)
for x, zz in ((3439.5, -664.0), (3442.0, -700.0)):
    props.append({"asset": "lamp_lungomare_double", "x": x, "z": zz, "yaw": math.pi / 2})
for x, zz in ((3447.0, -628.0), (3447.0, -612.0)):
    props.append({"asset": "lamp_quay_lantern", "x": x, "z": zz, "yaw": math.pi / 2})
for k in range(9):
    props.append({"asset": "bollard_quay", "x": 3449.5, "z": -637.0 + k * 2.6, "yaw": 0.0, "chain_to_next": k < 8})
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
# raised island 3.4 m wide from z -703 to -670 (its benches are OSM nodes 14204740403-05), a kerb step of 15 cm along its sides, light stone setts on top. On
# it: at the north nose a yellow-black painted kerb (the south nose too), the keep-right sign with its yellow panel,
# two round concrete planters with dwarf fan palms and the double lamp of the waterfront; then stone block benches
# and planters in turn, a second lamp half way. Props are appended at the end (the shared map keys them by index).
MEDIAN_Z = (-701.0, -671.5)        # centres of its rounded ends (north: the first bench, OSM 14204740403, 3.4 m in)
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
    p = _m_line.interpolate(d)
    q = _m_line.interpolate(min(d + 0.5, _m_line.length))
    p0 = _m_line.interpolate(max(d - 0.5, 0.0))
    yaw = math.atan2(-(q.x - p0.x), -(q.y - p0.y))
    return p.x, p.y, yaw


_x, _z, _yaw = _along(0.0)
median_props = [
    {"asset": "kerb_nose_striped", "x": round(_x, 2), "z": round(_z, 2), "yaw": round(_yaw + math.pi, 3), "dy": 0.0},
    # the sign 0.9 m out on the nose (towards the oncoming traffic, north)
    {"asset": "sign_keep_right", "x": round(_x + 0.9 * math.sin(_yaw), 2), "z": round(_z + 0.9 * math.cos(_yaw), 2),
     "yaw": round(_yaw + math.pi, 3), "dy": MEDIAN_H},     # facing the traffic coming from the north
]
for d, off in ((0.6, -0.8), (0.6, 0.8)):              # the two planters either side behind the sign
    x, z, yaw = _along(d)
    median_props.append({"asset": "planter_round_palm", "x": round(x + off * math.cos(yaw), 2), "z": round(z - off * math.sin(yaw), 2),
                         "yaw": 0.0, "dy": MEDIAN_H})
for d, asset in ((1.9, "lamp_lungomare_double"), (3.4, "bench_stone_block"), (6.3, "planter_round_palm"),
                 (9.3, "bench_stone_block"), (12.2, "planter_round_palm"), (15.2, "bench_stone_block"),
                 (18.2, "lamp_lungomare_double"), (20.6, "planter_round_palm"), (24.0, "bench_stone_block"),
                 (27.4, "planter_round_palm")):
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
for i, p_ in enumerate(props):
    if p_.get("asset") == "lamp_lungomare_swan" and p_["z"] in (-697, -679):
        p_["asset"] = "lamp_double_bell_grey"
    if p_.get("asset") == "granite_cube" and -705 < p_["z"] < -680:
        p_["asset"] = "bollard_chain_grey"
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

hero = {
    "id": "piazza_carlo_emanuele",
    "name": "Piazza Carlo Emanuele III e lungomare",
    "centre": [3404.3, -631.5],
    "radius": 34.0,
    "exclude": 70.0,
    "exclude_points": [[3430, -700, 25]],   # old low-poly trees in front of Bar Napoleone, duplicating the ficus row
    "balcony_share": 0.4,
    "benches": False,
    "wall_lanterns": False,
    "osm_names": [],
    "trees": trees,
    "props": props,
    "surfaces": surfaces,
    "planes": [MEDIAN_PLANE, NAP_PLANE],
    "sources": SRC,
}
out = Path(__file__).resolve().parent.parent / "piazza_carlo_emanuele.json"
out.write_text(json.dumps(hero, indent=1, ensure_ascii=False) + "\n")
print(f"{len(trees)} trees, {len(props)} props, {len(surfaces)} surfaces -> {out.name}")
