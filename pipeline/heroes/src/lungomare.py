"""Writes pipeline/heroes/lungomare.json: the waterfront promenade north of the ferry pier (Lungomare / Via Roma),
from the ferry quay to the marina. Palm planters measured on the 2022 orthophoto; materials and street furniture
from the owner's photos IMG_4153-4159 (December 2026): porphyry setts with light granite bands, Washingtonia palms
in raised square planters, cast-iron railing along the road, pairs of benches about every 50 m, double lamps,
mooring bollards on the granite edge of the quay."""
import json
import math
import sys
from pathlib import Path

from shapely.affinity import affine_transform
from shapely.geometry import LineString, Point, Polygon, shape
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent.parent))
from streets import (APRON_TOP_V, APRON_Z, KERB_OFF, PALMS, Z_NORTH, Z_SOUTH, ferry_apron, lm_frame, lm_line,  # noqa: E402
                     lm_point, lungomare_area)
from common import ORIGIN, WORK  # noqa: E402
from build_details import dbgt  # noqa: E402
from build_buildings import Rasters  # noqa: E402

# the quay stands above the road: ~0.5 m in the 2008 LiDAR DTM and in the owner's photo IMG_4158 (the wall is as
# tall as the planter beside it). A ramp right after the Stella Maris column (placed by the owner at 3449.2, -659.0)
# goes down sideways to the road: a tilted plane ~10 m wide along the kerb (z -656 .. -666, where the DTM has it),
# from the granite band 2.3 m off the palm row (its top, IMG_4158 foreground) down to the road at the kerb;
# a wall with the railing on top runs along its north side, tapering to nothing at the top.
RISE, FLOOR = 0.0, 1.33     # FLOOR: the quay top in the DTM; the paving is never lower (the DTM smooths the step)
RAMP_Z = (-666.0, -656.0)   # north, south edge
RAMP_TOP = -2.05            # v of the top of the ramp (inner side of the granite band at -2.3)

R = Rasters()
ground = lambda x, z: float(R.ground_at([ORIGIN[0] + x], [ORIGIN[1] - z])[0])   # noqa: E731

# the flat quay runs to the south end of the promenade (by the ferry apron the DTM climbs to 1.6 m: humps)
_a, _b = lm_point(Z_SOUTH + 1.0, 0), lm_point(Z_SOUTH + 0.5, 0)
NOTCH = [lm_point(RAMP_Z[1], -KERB_OFF - 0.05), lm_point(RAMP_Z[1], RAMP_TOP), lm_point(RAMP_Z[0], RAMP_TOP),
         lm_point(RAMP_Z[0], -KERB_OFF - 0.05)]
_zm = (RAMP_Z[0] + RAMP_Z[1]) / 2
_pa, _pb = lm_point(_zm, -KERB_OFF), lm_point(_zm, RAMP_TOP)
ROAD_Y = round(sum(ground(*lm_point(z, -KERB_OFF - 1.0)) for z in (RAMP_Z[0], _zm, RAMP_Z[1])) / 3, 2)
PLANE = {"ring": [[round(x, 2), round(z, 2)] for x, z in NOTCH], "a": [round(_pa[0], 2), round(_pa[1], 2)],
         "b": [round(_pb[0], 2), round(_pb[1], 2)], "ya": ROAD_Y + 0.02, "yb": FLOOR}
PLANE["cut"] = True        # the flat DBGT quay deck is not drawn over it
PLANE["hard"] = True       # its edges are steps (walls), the paving is split on them

# the Stella Maris column stands on a raised square south of the ramp (LiDAR: 1.3 m; the owner drew its railings
# with the editor on 04/12): from the ramp to z -648.8, from the kerb to 1.25 m seaward of the palm row, railings on
# the ramp side (up to 3.45 m off the palm row: open towards the top of the ramp), on the kerb and on the south side
STATUE_Z = (RAMP_Z[1], -648.8)       # north (ramp side), south edge
STATUE_V = 1.25                      # seaward end of the south railing
_sq = [lm_point(STATUE_Z[0], -KERB_OFF - 0.05), lm_point(STATUE_Z[0], STATUE_V), lm_point(STATUE_Z[1], STATUE_V),
       lm_point(STATUE_Z[1], -KERB_OFF - 0.05)]
_qa, _qb = lm_point(STATUE_Z[0], 0), lm_point(STATUE_Z[1], 0)
STATUE_PLANE = {"ring": [[round(x, 2), round(z, 2)] for x, z in _sq], "a": [round(_qa[0], 2), round(_qa[1], 2)],
                "b": [round(_qb[0], 2), round(_qb[1], 2)], "ya": FLOOR, "yb": FLOOR, "hard": True}
_square = Polygon(_sq)
RISE_SPEC = {"a": [round(_a[0], 2), round(_a[1], 2)], "b": [round(_b[0], 2), round(_b[1], 2)], "h": RISE, "floor": FLOOR}

# the road along the wall: the DTM smooths the 0.5 m step over ~1.5 m, so asphalt and terrain climbed the foot of
# the wall in small humps. A flat strip 3 m wide on the road side of the kerb, at the carriageway height (sampled
# 3.5 m from the kerb), in 8 m pieces, meets the wall at a right angle.
STRIP_W = 3.0
ROAD_PLANES = []
_zs = [STATUE_Z[1]] + [RAMP_Z[1] - 8.0 * k for k in range(int((RAMP_Z[1] - Z_NORTH) / 8.0) + 1)] + [Z_NORTH]


def road_y(z):
    return round(ground(*lm_point(z, -KERB_OFF - STRIP_W - 0.5)) + 0.0, 3)


for z0, z1 in zip(_zs, _zs[1:]):
    if z0 - z1 < 0.5:
        continue
    ring = [lm_point(z0, -KERB_OFF - STRIP_W), lm_point(z0, -KERB_OFF), lm_point(z1, -KERB_OFF), lm_point(z1, -KERB_OFF - STRIP_W)]
    pa, pb = lm_point(z0, -KERB_OFF - STRIP_W / 2), lm_point(z1, -KERB_OFF - STRIP_W / 2)
    ROAD_PLANES.append({"ring": [[round(x, 2), round(z, 2)] for x, z in ring], "a": [round(pa[0], 2), round(pa[1], 2)],
                        "b": [round(pb[0], 2), round(pb[1], 2)], "ya": road_y(z0), "yb": road_y(z1)})
_notch = Polygon(NOTCH)


_az = (APRON_Z[0] + APRON_Z[1]) / 2
_pa, _pb = lm_point(_az, -KERB_OFF), lm_point(_az, APRON_TOP_V)
APRON_TOP = 1.58
APRON_PLANE = {"ring": [[round(x, 2), round(z, 2)] for x, z in ferry_apron().exterior.coords[:-1]],
               "a": [round(_pa[0], 2), round(_pa[1], 2)], "b": [round(_pb[0], 2), round(_pb[1], 2)],
               "ya": road_y(_az), "yb": APRON_TOP, "hard": True, "cut": True}

# the pier road just south of the apron: flat (the DTM has a mound there, the old berth), the quay deck not drawn
PIER_Y = 1.05
_pr = [lm_point(APRON_Z[1], -KERB_OFF - 0.05), lm_point(APRON_Z[1], 14), lm_point(APRON_Z[1] + 5.0, 14),
       lm_point(APRON_Z[1] + 5.0, -KERB_OFF - 0.05)]
PIER_PLANE = {"ring": [[round(x, 2), round(z, 2)] for x, z in _pr], "a": APRON_PLANE["a"], "b": APRON_PLANE["b"],
              "ya": PIER_Y, "yb": PIER_Y, "hard": True, "cut": True}


def apron_y(x, z):
    (ax, az), (bx, bz) = APRON_PLANE["a"], APRON_PLANE["b"]
    t = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)
    return APRON_PLANE["ya"] + (APRON_PLANE["yb"] - APRON_PLANE["ya"]) * min(1.0, max(0.0, t))



def plane_y(x, z):
    (ax, az), (bx, bz) = PLANE["a"], PLANE["b"]
    t = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)
    return PLANE["ya"] + (PLANE["yb"] - PLANE["ya"]) * min(1.0, max(0.0, t))


def rise(x, z):
    """height added over the terrain at (x, z) (same rule as build_hero and the client)"""
    if _square.contains(Point(x, z)):
        return FLOOR - ground(x, z)
    if _notch.contains(Point(x, z)):
        return plane_y(x, z) - ground(x, z)
    L2 = (_b[0] - _a[0]) ** 2 + (_b[1] - _a[1]) ** 2
    tt = min(1.0, max(0.0, ((x - _a[0]) * (_b[0] - _a[0]) + (z - _a[1]) * (_b[1] - _a[1])) / L2))
    return tt * (FLOOR + RISE - ground(x, z))          # flat quay (same rule as build_hero and the client)

# land as build_hero sees it: island + quays along the shore
to_local = [1, 0, 0, -1, -ORIGIN[0], ORIGIN[1]]
island = shape(json.loads((WORK / "island.geojson").read_text())["geometry"])
quays = [affine_transform(g, to_local).buffer(0) for g, p in dbgt("02_opera_portuale_plg") if p.get("tipo") == "banchina/pontile"]
land = unary_union([affine_transform(island, to_local).buffer(0)] + quays)

APRON = ferry_apron().intersection(land)
area = lungomare_area().intersection(land).difference(ferry_apron())
area = max(getattr(area, "geoms", [area]), key=lambda g: g.area)
ang = lambda z: math.degrees(math.atan2(lm_frame(z)[1][1], lm_frame(z)[1][0]))   # noqa: E731
A0 = -ang(-760)


def coords(g):
    gs = [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area > 0.05]
    return [[(round(x, 2), round(z, 2)) for x, z in p.exterior.coords[:-1]] for p in gs]


PORFIDO = "#9a8782"
surfaces = []
for poly in coords(area):     # porphyry setts (texture from the owner's photo IMG_4126)
    # courses (long side of the setts) parallel to the road and a warmer, red-violet tone (IMG_4158, column photo)
    surfaces.append({"material": "porphyry_setts", "color": PORFIDO, "angle": A0 + 90.0, "polygon": poly})
RAISED_FROM = 0   # index of the first raised surface (after the asphalt road)
# the road next to the promenade, north of the square's hero (z < -735): asphalt from the kerb to 15 m inland;
# the buildings and the town-side sidewalk hide the excess
road = Polygon(lm_line(-KERB_OFF, -735.0) + lm_line(-KERB_OFF - 15.0, -735.0)[::-1]).buffer(0)
for poly in coords(road):
    surfaces.insert(0, {"material": "asphalt", "color": "#77797a", "polygon": poly})
# light granite bands: along the promenade on both sides of the palm row and on the quay edge, across at every
# palm and half-way between (orthophoto, IMG_4155, 4156)
bands = []
for v in (-2.3, 2.3, 9.5):
    bands.append(LineString(lm_line(v)).buffer(0.25, cap_style=2))
zs = [p[1] for p in PALMS]
mids = [(a + b) / 2 for a, b in zip(zs, zs[1:])]
for z in zs + mids + [Z_SOUTH - 0.4]:
    bands.append(LineString([lm_point(z, -KERB_OFF - 1), lm_point(z, 40)]).buffer(0.22, cap_style=2))
edge = area.difference(land.buffer(-1.0))           # granite slabs along the quay edge, 1 m
for g in [b.intersection(area) for b in bands] + [edge]:
  for poly in coords(g):
    surfaces.append({"material": "granite_slabs", "color": "#c4c0b9", "angle": A0, "polygon": poly})

trees, props = [], []
for i, (x, z) in enumerate(PALMS):
    (_, _), t, n = lm_frame(z)
    yaw = math.atan2(-t[1], t[0])
    props.append({"asset": "planter_palm", "x": x, "z": z, "yaw": round(yaw, 3)})
    trees.append({"x": x, "z": z, "r": 2.4, "h": 6.8 + (i * 7 % 5) * 0.35, "species": "washingtonia", "dy": 0.48})

# railing on the promenade side of the kerb, 2.4 m segments, open at the two zebra crossings (orthophoto)
def railing_run(p0, p1, step=2.4):
    """segments from p0 to p1 end to end; the last one ends exactly at p1 (overlapping the previous one)"""
    L = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
    ux, uz = (p1[0] - p0[0]) / L, (p1[1] - p0[1]) / L
    n = max(1, math.ceil(L / step - 0.05))
    starts = [k * step for k in range(n - 1)] + [max(0.0, L - step)]
    yaw = round(math.atan2(-uz, ux), 4)
    return [{"asset": "railing_segment", "x": round(p0[0] + ux * d, 3), "z": round(p0[1] + uz * d, 3), "yaw": yaw} for d in starts]


# railing on the promenade side of the kerb, from the corner of the ramp wall to the north end, end to end, open at
# the zebra crossings (orthophoto). (South of the ramp the column square has its own.)
gaps = [(-722.0, -713.0), (-786.0, -776.0), (-880.0, -871.0)]
_runs, _z = [], RAMP_Z[0] - 0.25
for g0, g1 in sorted(gaps, reverse=True):          # stations go north = more negative
    _runs.append((_z, g1)); _z = g0
_runs.append((_z, Z_NORTH))
for z0, z1 in _runs:
    if z0 - z1 > 1.0:
        props += railing_run(lm_point(z0, -KERB_OFF + 0.25), lm_point(z1, -KERB_OFF + 0.25))

# railing on the wall along the north side of the ramp (IMG_4158)
side = LineString([lm_point(RAMP_Z[0] - 0.25, -KERB_OFF + 0.25), lm_point(RAMP_Z[0] - 0.25, RAMP_TOP - 0.3)])
for k in range(int(side.length // 2.4)):
    a, b = side.interpolate(k * 2.4), side.interpolate((k + 1) * 2.4)
    props.append({"asset": "railing_segment", "x": round(a.x, 2), "z": round(a.y, 2),
                  "yaw": round(math.atan2(-(b.y - a.y), b.x - a.x), 3)})

# pairs of benches about every 50 m, in front of the railing, facing the sea (IMG_4155, 4159)
for z in (-675.0, -727.0, -771.0, -823.0, -862.0):
    (_, _), t, n = lm_frame(z)
    face = math.atan2(-n[0], -n[1])
    for du in (-1.15, 1.15):
        p = lm_point(z, -KERB_OFF + 1.05)
        props.append({"asset": "bench_lungomare", "x": round(p[0] + t[0] * du, 2), "z": round(p[1] + t[1] * du, 2), "yaw": round(face, 3)})

# double lamps along the railing, between the bench pairs, every ~24 m (IMG_4159, 4153);
# the z=-668 one (3448.29, -671.23) read as a lamp post in the middle of Corso Cavour
# in front of Bar Napoleone (owner screenshot 2026-12-12: "quel palo a destra e'
# ancora in mezzo alla strada, levalo"), so it is gone
# the z=-699 one (3462.17, -702.23), by the median-nose sign in front of Bar
# Napoleone, also read as a pole in the middle of the road (owner circled
# screenshot 2026-12-12), so it is gone too
for z in (-748.0, -797.0, -845.0, -875.0):
    p = lm_point(z, -KERB_OFF + 0.7)
    props.append({"asset": "lamp_lungomare_double", "x": round(p[0], 2), "z": round(p[1], 2), "yaw": round(math.atan2(-lm_frame(z)[1][1], lm_frame(z)[1][0]), 3)})

# mushroom mooring bitts on the granite quay edge every 10 m, 0.45 m from the water, the cap's long side along the
# edge (owner's photo IMG_4154)
_coast = land.boundary.intersection(area.buffer(0.3))
for ln in getattr(_coast, "geoms", [_coast]):
    if ln.geom_type != "LineString" or ln.length < 10:
        continue
    for k in range(int(ln.length // 10.0) + 1):
        d = min(5.0 + 10.0 * k, ln.length - 0.5)
        if k and d <= 5.0 + 10.0 * (k - 1):
            continue
        q, q2 = ln.interpolate(d), ln.interpolate(min(d + 0.5, ln.length))
        tx, tz = q2.x - q.x, q2.y - q.y
        L = math.hypot(tx, tz) or 1.0
        tx, tz = tx / L, tz / L
        for sgn in (1, -1):                       # inland side of the edge
            bx, bz = q.x - tz * sgn * 0.45, q.y + tx * sgn * 0.45
            if land.buffer(-0.2).contains(Point(bx, bz)):
                props.append({"asset": "bitta", "x": round(bx, 2), "z": round(bz, 2), "yaw": round(math.atan2(-tz, tx), 3),
                              "dy": 0.05})          # on the granite edge strip, the top paving layer
                break

# no generic island trees or street lamps on the promenade
excl = [[round(p[0], 1), round(p[1], 1), 9.0] for p in lm_line(5.0, step=8.0)]

c = lm_point((Z_SOUTH + Z_NORTH) / 2, 5)
for srf in surfaces:
    if srf["material"] != "asphalt":
        srf["rise"] = RISE_SPEC
for p in props:
    p["dy"] = round(p.get("dy", 0.0) + rise(p["x"], p["z"]), 3)
for t in trees:
    t["dy"] = round(t.get("dy", 0.0) + rise(t["x"], t["z"]), 3)

# walls: along the road (porphyry slabs in courses, granite cap, IMG_4158) from the road up to the raised paving,
# and the face of the quay down to the sea
def wall_pts(line_pts, base, top):
    return [[round(x, 2), round(z, 2), round(base(x, z), 2), round(top(x, z), 2)] for x, z in line_pts]

kerb = [p for p in lm_line(-KERB_OFF, RAMP_Z[0], Z_NORTH, step=2.0)]
road_side = lambda x, z: road_y(z)          # noqa: E731   the flat road strip
def paved(x, z, d):
    """paving height d m from (x, z) towards the sea (d < 0: inland)"""
    n = lm_frame(z)[2]
    px, pz = x + n[0] * d, z + n[1] * d
    return ground(px, pz) + rise(px, pz) + 0.05


top_side = lambda x, z: FLOOR + 0.05  # noqa: E731   the quay is flat (its first point is at the ramp corner)
props.append({"kind": "wall", "x": kerb[0][0], "z": kerb[0][1], "style": "porphyry", "pts": wall_pts(kerb, road_side, top_side)})
# the side of the ramp: from the kerb (full height) to the top of the ramp (nothing)
# (from 0.16 m outside the kerb: its granite cap covers the corner with the kerb wall's)
ramp_side = [lm_point(RAMP_Z[0], v) for v in [-KERB_OFF - 0.16] + [-KERB_OFF + 0.5 * k for k in range(int((RAMP_TOP + KERB_OFF) / 0.5) + 1)]]
ramp_pts = []
for x, z in ramp_side:
    t = lm_frame(z)[1]
    low = min(plane_y(x - t[0] * 1.0, z - t[1] * 1.0), road_y(z))  # the ramp, 1 m south (the road at the corner)
    high = FLOOR + 0.05                                            # the flat quay
    ramp_pts.append([round(x, 2), round(z, 2), round(low, 2), round(max(high, low + 0.02), 2)])
props.append({"kind": "wall", "x": ramp_pts[0][0], "z": ramp_pts[0][1], "style": "porphyry", "pts": ramp_pts})

# the raised square of the column: walls on the ramp side (tapering up the ramp), on the kerb and on the south
# side (down to the ferry forecourt), and its railings, end to end (appended last: the shared map keys props by
# their index, so the earlier ones keep theirs)
def side_wall(z_edge, v0, v1, low_at):
    pts = []
    for k in range(int(abs(v1 - v0) / 0.5) + 1):
        v = v0 + (0.5 if v1 > v0 else -0.5) * k
        x, z = lm_point(z_edge, v)
        lo = low_at(v)
        pts.append([round(x, 2), round(z, 2), round(lo, 2), round(max(FLOOR + 0.05, lo + 0.02), 2)])
    return pts


props.append({"kind": "wall", "x": 0, "z": 0, "style": "porphyry",
              "pts": side_wall(STATUE_Z[0], -KERB_OFF - 0.16, RAMP_TOP, lambda v: plane_y(*lm_point(STATUE_Z[0] - 1.0, v)))})
props.append({"kind": "wall", "x": 0, "z": 0, "style": "porphyry",
              "pts": wall_pts(lm_line(-KERB_OFF, STATUE_Z[1], STATUE_Z[0], step=1.0), road_side, lambda x, z: FLOOR + 0.05)})
props.append({"kind": "wall", "x": 0, "z": 0, "style": "porphyry",
              "pts": side_wall(STATUE_Z[1], -KERB_OFF - 0.16, STATUE_V, lambda v: min(FLOOR, apron_y(*lm_point(STATUE_Z[1] + 1.0, v))))})
for w in props[-3:]:
    w["x"], w["z"] = w["pts"][0][0], w["pts"][0][1]


_rk = -KERB_OFF + 0.25
_zn = STATUE_Z[0] + 0.25
# the kerb run is exactly three segments (7.2 m): the south railing goes where it ends (~0.1 m from the edge)
_k = math.dist(lm_point(_zn, _rk), lm_point(STATUE_Z[1] - 0.25, _rk)) / abs(STATUE_Z[1] - 0.25 - _zn)
_zsq = _zn + 7.2 / _k
props += railing_run(lm_point(_zn, -3.45), lm_point(_zn, _rk))           # ramp side, from the opening to the kerb
print("railing runs (m):", [round(math.dist(a, b), 2) for a, b in [(lm_point(_zn, -3.45), lm_point(_zn, _rk)),
      (lm_point(_zn, _rk), lm_point(_zsq, _rk)), (lm_point(_zsq, _rk), lm_point(_zsq, STATUE_V))]])
props += railing_run(lm_point(_zn, _rk), lm_point(_zsq, _rk))            # along the kerb
# south side, towards the ferry apron: cast-iron posts with chains (IMG_4223)
_pa0, _pa1 = lm_point(_zsq, _rk), lm_point(_zsq, STATUE_V)
_n = max(1, round(math.dist(_pa0, _pa1) / 2.4))
for k in range(_n + 1):
    q = (_pa0[0] + (_pa1[0] - _pa0[0]) * k / _n, _pa0[1] + (_pa1[1] - _pa0[1]) * k / _n)
    props.append({"asset": "bollard_quay", "x": round(q[0], 3), "z": round(q[1], 3), "yaw": 0.0, "chain_to_next": k < _n})
for p in props:   # the railings above were added after the props were raised: on the square they stand at FLOOR
    if p.get("asset") in ("railing_segment", "bollard_quay") and "dy" not in p:
        p["dy"] = round(rise(p["x"], p["z"]), 3)
coast_lines = land.boundary.intersection(area.buffer(0.3))
for ln in getattr(coast_lines, "geoms", [coast_lines]):
    if ln.geom_type != "LineString" or ln.length < 3:
        continue
    pts = [ln.interpolate(d).coords[0] for d in [i * 2.0 for i in range(int(ln.length / 2.0) + 1)] + [ln.length]]
    inland = lambda x, z: paved(x, z, -1.0)  # noqa: E731
    props.append({"kind": "wall", "x": pts[0][0], "z": pts[0][1], "style": "granite",
                  "pts": wall_pts(pts, lambda x, z: -0.4, inland)})

# the boarding apron of the ferry berth (streets.ferry_apron): a tilted plane from the road at the kerb to the top
# of the slope, flat on the steel plate to the water; asphalt, the plate rusty steel (IMG_4224, 4225)
_plate = Polygon([lm_point(APRON_Z[0], APRON_TOP_V), lm_point(APRON_Z[0], 14), lm_point(APRON_Z[1], 14), lm_point(APRON_Z[1], APRON_TOP_V)])
for g, mat, col in ((APRON.difference(_plate), "asphalt", "#6f7173"), (APRON.intersection(_plate), "steel_plate", "#7a4a30")):
    for poly in coords(g):
        surfaces.append({"material": mat, "color": col, "angle": A0 + 90.0, "polygon": poly})
# its sides: towards the promenade (north, east of the column square) and the pier road (south), where they differ
for zz, side in ((APRON_Z[0], -1.0), (APRON_Z[1], 1.0)):
    pts = []
    for k in range(0, 50):
        v = STATUE_V + 0.5 * k if side < 0 else -KERB_OFF + 0.5 * k
        x, z = lm_point(zz, v)
        if not land.buffer(-0.3).contains(Point(x, z)):
            break
        t = lm_frame(zz)[1]
        other = PIER_Y if side > 0 else FLOOR + 0.02          # the flat pier road / the flat quay
        ay = apron_y(x, z) + 0.03
        pts.append([round(x, 2), round(z, 2), round(min(ay, other), 2), round(max(ay, other) + 0.02, 2)])
    if len(pts) > 1:
        props.append({"kind": "wall", "x": pts[0][0], "z": pts[0][1], "style": "granite", "pts": pts})
# the barrier across the apron before the steel plate: cabinet at the column square's side, arm towards the pier
# (IMG_4223, 4225); appended after the other apron props
_bp = lm_point(APRON_Z[0] + 0.45, APRON_TOP_V - 0.7)
_bt = lm_frame(APRON_Z[0])[1]
props.append({"asset": "barrier_arm", "x": round(_bp[0], 2), "z": round(_bp[1], 2),
              "yaw": round(math.atan2(_bt[1], -_bt[0]), 3), "dy": round(apron_y(*_bp) - ground(*_bp) + 0.03, 3)})
# two yellow barriers on the apron (IMG_4226), along the road
for zz in (-646.6, -643.6):
    p = lm_point(zz, -4.0)
    t = lm_frame(zz)[1]
    props.append({"asset": "barrier_yellow", "x": round(p[0], 2), "z": round(p[1], 2), "yaw": round(math.atan2(-t[1], t[0]), 3),
                  "dy": round(apron_y(*p) - ground(*p) + 0.03, 3)})

hero = {
    "id": "lungomare",
    "name": "Lungomare",
    "centre": [round(c[0], 2), round(c[1], 2)],
    "radius": 0,
    "exclude": 0,
    "exclude_points": excl,
    "balcony_share": 0.5,
    "benches": False,
    "wall_lanterns": False,
    "osm_names": [],
    "trees": trees,
    "props": props,
    "surfaces": surfaces,
    "planes": [PLANE, STATUE_PLANE, APRON_PLANE, PIER_PLANE] + ROAD_PLANES,     # tilted/flat planes the paving and the walker follow, terrain lowered under
    "sources": [
        {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "palm planters, kerb, zebra crossings, quay edge, granite bands (8 px/m)"},
        {"photo": "survey:photos by the repository owner, Lungomare di Carloforte, December 2026 (IMG_4153-4159)",
         "note": "porphyry and granite paving, Washingtonia palms in raised planters, cast-iron railing, benches, lamps, bollards"},
    ],
}
out = HERE.parent / "lungomare.json"
out.write_text(json.dumps(hero, indent=1, ensure_ascii=False) + "\n")
kinds = {}
for p in props:
    k = p.get("asset", p.get("kind")); kinds[k] = kinds.get(k, 0) + 1
print(f"{len(trees)} palms, {len(surfaces)} surfaces, {kinds} -> {out.name}")
