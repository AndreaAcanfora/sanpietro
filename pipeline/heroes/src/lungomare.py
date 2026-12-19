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
from streets import (APRON_HALF, APRON_LEN, APRON_TOP_S, APRON_U, APRON_W, APRON_Z, KERB_OFF, PALMS, Z_NORTH, Z_SOUTH,  # noqa: E402
                     apron_point, ferry_apron, lm_frame, lm_line,
                     lm_point, lungomare_area)
from common import ORIGIN, WORK  # noqa: E402
from build_details import dbgt  # noqa: E402
from build_buildings import Rasters  # noqa: E402

# the quay stands above the road: ~0.5 m in the 2008 LiDAR DTM and in the owner's photo IMG_4158 (the wall is as
# tall as the planter beside it). A ramp right after the Stella Maris column (placed by the owner at 3449.2, -659.0)
# goes down sideways to the road: a tilted plane ~10 m wide along the kerb (z -656 .. -666, where the DTM has it),
# from the granite band 2.3 m off the palm row (its top, IMG_4158 foreground) down to the road at the kerb;
# a wall with the railing on top runs along its north side, tapering to nothing at the top.
# Owner 2026-12-18 (photo from the zebra west of the ramp): first the north edge -- the left in his photo, the
# bench side -- moved 2 m north ("Perfetto questa va bene"), then the south edge, the right in his photo, moved
# 2 m towards the left as well. Net: the ramp keeps its original width and is shifted 2 m to the left/north;
# the Stella Maris square grows by the same 2 m on its ramp side. Stations are z, not metres along the curved
# kerb (1 m of station is ~1.10 m along it here), so each edge moves 1.83 of station for a true 2.00 m along
# the kerb. Walls and railings on both sides follow RAMP_Z.
RISE, FLOOR = 0.0, 1.33     # FLOOR: the quay top in the DTM; the paving is never lower (the DTM smooths the step)
RAMP_Z = (-667.83, -659.66)  # north edge 2 m north of the original -666; south edge another
# 2 m north again (owner 2026-12-18, top-down photo): the whole Stella Maris piece -- square,
# statue, ferry apron -- shifted 2 m more to the left, so the ramp is 2 m shorter (~8.96 m)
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
STATUE_Z = (RAMP_Z[1], -652.46)      # north (ramp side), south edge: the whole square moved
# 2 m more to the left/north (owner 2026-12-18, top-down photo), same size, with the statue
# itself and the whole ferry apron south of it (streets.APRON_Z); the ramp north of it is 2 m
# shorter, the apron keeps its width and the road strip south of it grows by 2 m more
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
_zs = [STATUE_Z[1]] + [-656.0 - 8.0 * k for k in range(int((-656.0 - Z_NORTH) / 8.0) + 1)] + [Z_NORTH]  # anchored at the old ramp edge: road pieces do not move with the ramp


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


# The boarding apron on the LEFT of the owner's screenshot is a RAISED quay and was not to
# be touched (owner 2026-12-17, after the one-height pass flattened it: "a sinistra dove
# c'è la banchina per salire sul traghetto lì l'hai modificato invece lì non andava toccato.
# Lì deve esserci come prima lo scalino. Perché la banchina è rialzata"): restored exactly
# as before 6e5d696 -- tilted plane from the road at the kerb up to the steel plate at
# 1.58 m, step faces on both sides. The RIGHT side (strip south of the plate + north lanes
# + approach) keeps the one-height homogeneous road from ba535c9.
_az = (APRON_Z[0] + APRON_Z[1]) / 2
# rotated in line with the ferry (streets.apron_point): the slope runs along the ship axis
_pa, _pb = apron_point(0.05, 0), apron_point(APRON_TOP_S, 0)
APRON_TOP = 1.58
APRON_PLANE = {"ring": [[round(x, 2), round(z, 2)] for x, z in ferry_apron().exterior.coords[:-1]],
               "a": [round(_pa[0], 2), round(_pa[1], 2)], "b": [round(_pb[0], 2), round(_pb[1], 2)],
               "ya": road_y(_az), "yb": APRON_TOP, "hard": True, "cut": True}
# one height field on the road side only: the approach ramp's gradient (piazza
# APPROACH_PLANE, s -30 -> -2, 0.76 -> 1.41 m), so strip, sidewalk and road are flush and
# homogeneous in front of the docking. Keep a/b/ya/yb in step with APPROACH_PLANE.
BERTH_A, BERTH_B = [3424.77, -628.54], [3452.05, -622.25]
BERTH_YA, BERTH_YB = 0.76, 1.41
# the frontage outline: apron + strip south of it + the bridge east to the molo's west
# corner (there was a water slit between the plate and the quay there); the strip alone is
# the frontage minus the raised apron, sharing its south edge (the step face)
_nw = [round(c, 2) for c in apron_point(0, -APRON_HALF)]
_ne = [round(c, 2) for c in apron_point(APRON_LEN, -APRON_HALF)]
_se = [round(c, 2) for c in apron_point(APRON_LEN, APRON_HALF)]
_sw = [round(c, 2) for c in apron_point(0, APRON_HALF)]
FRONTAGE = [_nw, _ne, _se, [3455.2, -635.9], [3456.63, -633.2], [3433.24, -638.59], _sw]
STRIP = [[3433.24, -638.59], [3456.63, -633.2], [3455.2, -635.9], _se, _sw]
PIER_Y = 1.05
# skirt: the road paving round the strip meets its edge over 4 m instead of a 10-14 cm step with
# nothing drawn on it (build_hero.skirt_heights, pipeline/check_ground.py); not on the raised
# apron above, whose step is wanted
PIER_PLANE = {"ring": STRIP, "a": BERTH_A, "b": BERTH_B,
              "ya": BERTH_YA, "yb": BERTH_YB, "hard": True, "cut": True, "skirt": 4.0}
WEDGE_PLANE = {"ring": STRIP, "a": BERTH_A, "b": BERTH_B,
               "ya": BERTH_YA, "yb": BERTH_YB, "hard": True, "cut": True, "skirt": 4.0}


def _grad_y(a, b, ya, yb, x, z):
    t = ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2)
    return ya + (yb - ya) * min(1.0, max(0.0, t))


def apron_y(x, z):
    return _grad_y(APRON_PLANE["a"], APRON_PLANE["b"], APRON_PLANE["ya"], APRON_PLANE["yb"], x, z)


def berth_y(x, z):
    return _grad_y(BERTH_A, BERTH_B, BERTH_YA, BERTH_YB, x, z)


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
def railing_run(p0, p1, step=2.4, count=None):
    """segments from p0 to p1 end to end; the last one ends exactly at p1 (overlapping the previous one).
    count fixes how many segments the run is made of, spread evenly over it: the shared map keys the props
    of an area by their index, so a run that got shorter must not drop a segment and shift every later prop"""
    L = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
    ux, uz = (p1[0] - p0[0]) / L, (p1[1] - p0[1]) / L
    n = count or max(1, math.ceil(L / step - 0.05))
    starts = ([(L - step) * k / (n - 1) for k in range(n)] if count
              else [k * step for k in range(n - 1)] + [max(0.0, L - step)])
    yaw = round(math.atan2(-uz, ux), 4)
    return [{"asset": "railing_segment", "x": round(p0[0] + ux * d, 3), "z": round(p0[1] + uz * d, 3), "yaw": yaw} for d in starts]


# railing on the promenade side of the kerb, from the corner of the ramp wall to the north end, end to end, open at
# the zebra crossings (orthophoto). (South of the ramp the column square has its own.)
gaps = [(-722.0, -713.0), (-786.0, -776.0), (-880.0, -871.0)]
_runs, _z = [], RAMP_Z[0] - 0.25
for g0, g1 in sorted(gaps, reverse=True):          # stations go north = more negative
    _runs.append((_z, g1)); _z = g0
_runs.append((_z, Z_NORTH))
for i, (z0, z1) in enumerate(_runs):
    if z0 - z1 > 1.0:
        # the first run starts at the widened ramp: it keeps its 22 segments (see railing_run)
        props += railing_run(lm_point(z0, -KERB_OFF + 0.25), lm_point(z1, -KERB_OFF + 0.25),
                             count=22 if i == 0 else None)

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
                # y_abs: base on the granite edge strip (FLOOR + its lift) at an absolute
                # height; dy against the terrain tiles sinks the bollard where the tiles
                # fall to the seabed at the quay edge (owner 2026-12-17: half sunk)
                _front = Polygon(STRIP).contains(Point(bx, bz))
                props.append({"asset": "bitta", "x": round(bx, 2), "z": round(bz, 2), "yaw": round(math.atan2(-tz, tx), 3),
                              "dy": 0.05, "y_abs": round(berth_y(bx, bz) + 0.07, 3) if _front else FLOOR + 0.05})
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
# the kerb run ends ~0.1 m from the square's south edge. It is four segments (the fourth appended
# after every other prop, below, just before the hero dict) so no existing prop index shifts: the
# shared map keys props by index. With the south side moved 2 m north (owner 2026-12-18) the run is
# shorter, so the four segments spread evenly over it instead of dropping one.
_zsq = STATUE_Z[1] - 0.38
props += railing_run(lm_point(_zn, -3.45), lm_point(_zn, _rk))           # ramp side, from the opening to the kerb
print("railing runs (m):", [round(math.dist(a, b), 2) for a, b in [(lm_point(_zn, -3.45), lm_point(_zn, _rk)),
      (lm_point(_zn, _rk), lm_point(_zsq, _rk)), (lm_point(_zsq, _rk), lm_point(_zsq, STATUE_V))]])
_kerb_run = railing_run(lm_point(_zn, _rk), lm_point(_zsq, _rk), count=4)   # along the kerb
props += _kerb_run[:3]
_extra_kerb_railing = _kerb_run[3:]
# owner 2026-12-15: no posts-and-chain barrier on the south side towards
# the ferry apron either (the bollard_quay row, IMG_4223) -- chain and
# posts both go, like the row in front of the Stazione Marittima doors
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
_plate = Polygon([apron_point(APRON_TOP_S, -APRON_HALF), apron_point(APRON_LEN, -APRON_HALF),
                  apron_point(APRON_LEN, APRON_HALF), apron_point(APRON_TOP_S, APRON_HALF)])
for g, mat, col, lay in ((APRON.difference(_plate), "asphalt", "#6f7173", 62),
                         (APRON.intersection(_plate), "steel_plate", "#7a4a30", 63)):
    for poly in coords(g):
        surfaces.append({"material": mat, "color": col, "angle": A0 + 90.0, "layer": lay, "polygon": poly})
# the plate's east corner: APRON is clipped to the mapped land, which cuts the steel short of the
# frontage edge the apron plane itself runs to, leaving a bare strip along the plate's east side
# (owner photo 2026-12-17: "riempire lo spazio vuoto dove manca la texture del ferro"). Same steel,
# only that strip, out to the frontage edge; the wall under it stays as it is. "deck": the strip is
# the plate itself, so build_surfaces must not clip it to the land/wall face that cut the plate short.
# deck_y: flat at the plate's height, as the plate's rectangle below. Without it the strip followed the
# terrain, which the quay edge sinks to -1.5 m: part of the plate lay under the water, a 3-4 m step
# with nothing drawn on it (pipeline/check_ground.py, 2026-12-18).
surfaces.append({"material": "steel_plate", "color": "#7a4a30", "angle": A0 + 90.0, "layer": 63, "deck": True,
                 "deck_y": APRON_TOP + 0.01,
                 "polygon": [_se, _ne, [round(c, 2) for c in apron_point(APRON_LEN - 1.9, -APRON_HALF)],
                             [round(c, 2) for c in apron_point(APRON_LEN - 1.9, APRON_HALF)]]})
# the bare beige patch inside the plate's south-east (owner photo 2026-12-17): the plate
# surface is clipped there, showing the apron under it. Fill only the plate's own
# rectangle with the plate's exact steel (same material, colour, angle, layer; world UVs
# in build_surfaces keep the rust continuous), flat at the plate's height.
surfaces.append({"material": "steel_plate", "color": "#7a4a30", "angle": A0 + 90.0, "layer": 63,
                 "deck": True, "deck_y": APRON_TOP + 0.01,
                 "polygon": [[round(c, 2) for c in apron_point(APRON_TOP_S, APRON_HALF)], _se, _ne,
                             [round(c, 2) for c in apron_point(APRON_TOP_S, -APRON_HALF)]]})
# one homogeneous asphalt over the road-side strip (bridge to the molo corner included),
# at the road's own layer and colour: no granite/concrete strip and no water slit in front
# of the docking. The raised apron left of it keeps its own surfaces above.
surfaces.append({"material": "asphalt", "color": "#77797a", "angle": A0 + 90.0, "layer": 62,
                 "polygon": STRIP})
# its sides: towards the promenade (north) and the pier road (south), where they differ;
# along the rotated edges now (in line with the ferry, owner 2026-12-18)
for side in (-1.0, 1.0):
    pts = []
    s0 = 9.9 if side < 0 else 0.0     # north face starts where the square's seaward edge ends
    for k in range(0, 60):
        ss = s0 + 0.5 * k
        if ss > APRON_LEN:
            break
        x, z = apron_point(ss, side * APRON_HALF)
        if not land.buffer(-0.3).contains(Point(x, z)):
            break
        # step faces both sides of the raised apron, as before: north against the flat
        # quay, south against the flush road-side strip (the scalino the owner wants kept)
        other = berth_y(x, z) if side > 0 else FLOOR + 0.02
        ay = apron_y(x, z) + 0.03
        pts.append([round(x, 2), round(z, 2), round(min(ay, other), 2), round(max(ay, other) + 0.02, 2)])
    if len(pts) > 1:
        props.append({"kind": "wall", "x": pts[0][0], "z": pts[0][1], "style": "granite", "pts": pts})
# the barrier across the apron before the steel plate: cabinet at the column square's side, arm towards the pier
# (IMG_4223, 4225); appended after the other apron props
_bp = apron_point(APRON_TOP_S - 0.7, -APRON_HALF + 0.45)
_bt = (-APRON_U[1], APRON_U[0])   # south across the apron, the arm's direction
props.append({"asset": "barrier_arm", "x": round(_bp[0], 2), "z": round(_bp[1], 2),
              "yaw": round(math.atan2(-_bt[1], _bt[0]), 3), "dy": round(apron_y(*_bp) - ground(*_bp) + 0.03, 3)})
# two yellow barriers on the apron (IMG_4226), along the road
for oo in (-1.59, 1.70):   # on the apron, rotated with it (owner 2026-12-18)
    p = apron_point(4.65, oo)
    props.append({"asset": "barrier_yellow", "x": round(p[0], 2), "z": round(p[1], 2),
                  "yaw": round(math.atan2(APRON_U[0], APRON_U[1]), 3),   # long side across the apron, as before
                  "dy": round(apron_y(*p) - ground(*p) + 0.03, 3)})
# the quay wall under the steel plate's east edge (owner 2026-12-17: "si è [sparito] il muro
# sotto la lastra di ferro", on this north berth): the coast wall above starts at the
# plate's north-east corner and runs north, so under the plate itself there was a void and
# the plate hung over the water. A granite face along the plate's east profile, from that
# corner to its south-east corner, down into the water. Appended last, indexes preserved.
# The plate's north and south edges also hang over the sea for the last 2.5 m before the east edge
# (the quay wall now starts further east), so the face turns the two corners and runs back along them;
# its top is never below the plate (pipeline/check_ground.py: over_water, 2026-12-19).
_plate_edge = [apron_point(APRON_LEN - 2.5, -APRON_HALF), apron_point(APRON_LEN, -APRON_HALF),
               apron_point(APRON_LEN, APRON_HALF), apron_point(APRON_LEN - 2.5, APRON_HALF)]
_wall_pts = []
for (x0, z0), (x1, z1) in zip(_plate_edge, _plate_edge[1:]):
    n = max(1, int(math.hypot(x1 - x0, z1 - z0) // 2.0))
    for k in range(n):
        _wx, _wz = round(x0 + (x1 - x0) * k / n, 2), round(z0 + (z1 - z0) * k / n, 2)
        _wall_pts.append([_wx, _wz, -1.6, round(max(apron_y(_wx, _wz) + 0.12, APRON_TOP + 0.08), 2)])
_wall_pts.append([_plate_edge[-1][0], _plate_edge[-1][1], -1.6,
                  round(max(apron_y(*_plate_edge[-1]) + 0.12, APRON_TOP + 0.08), 2)])
props.append({"kind": "wall", "x": _wall_pts[0][0], "z": _wall_pts[0][1], "style": "granite",
              "pts": _wall_pts})
# the carriageway reaches the carriageway on this side too (owner 2026-12-17, photo of the
# pink strip between the quay road and the lungomare road: "la strada arrivi fino alla
# strada, non deve esserci nessuna striscia di texture diversa in mezzo"): asphalt over the
# porphyry strip west of the apron, from the quay road's west link to the lungomare
# carriageway. It lies on the road's own gradient (the berth approach plane), flush with
# the carriageway around it: raised to the promenade floor it stood in the middle of the
# road as an extra slab with step walls round it (owner photo 2026-12-18: "due muretti e
# una texture di troppo che vanno levati perché sono in mezzo").
PATCH = [[3423.5, -640.84], [3437.14, -637.7], [3441.99, -655.29],
         [3428.35, -658.44]]   # north edge north with the square, twice (2026-12-18)
surfaces.append({"material": "asphalt", "color": "#77797a", "angle": A0 + 90.0, "layer": 62,
                 "polygon": PATCH})
PATCH_PLANE = {"ring": PATCH, "a": BERTH_A, "b": BERTH_B,
               "ya": BERTH_YA, "yb": BERTH_YB, "hard": True, "cut": True, "skirt": 4.0}

# the wedge between the square's south side and the rotated apron's north edge
# (owner photo 2026-12-19, red outline: "deve essere in salita e di asfalto, il
# continuo di quello che c'e' sulla destra"): it was flat porphyry at the square's
# floor with a step down to the asphalt, left behind when the apron rotated away
# from the square. Now it is asphalt on the apron's own slope, extended west:
# same plane anchors as APRON_PLANE, so it rises from the road at its west corner
# to the square's floor at the plate side, flush with the apron along their
# shared edge and meeting the square's south wall at its foot.
_sq_sw = lm_point(STATUE_Z[1], -KERB_OFF - 0.05)
_sq_se = lm_point(STATUE_Z[1], STATUE_V)
_s_east = ((_sq_se[0] - APRON_W[0]) * APRON_U[0]
           + (_sq_se[1] - APRON_W[1]) * APRON_U[1])   # square SE corner along the apron axis
WEDGE_RING = [[round(x, 2), round(z, 2)] for x, z in
              (_sq_sw, _sq_se, apron_point(_s_east, -APRON_HALF), apron_point(0, -APRON_HALF))]
# the porphyry triangle east of the wedge, between the granite band across the
# promenade and the apron/plate north edge, tapering to the quay edge (owner
# photo 2026-12-19, red outline: asphalt there, prolonging the existing asphalt
# with no new texture, the porphyry cut out and the white granite border kept):
# the same wedge asphalt surface prolonged east over the triangle, flat at the
# quay floor the porphyry lay at, so it stays flush with the white border on
# its north side and the step down to the sloping apron on its south side is
# the one already faced by the apron's north wall. The granite bands crossing
# the triangle are pinned above the asphalt, so the white border stays drawn.
TRIANGLE = [[round(_sq_se[0], 2), -653.05], [3455.0, -650.53], [3459.37, -648.33],
            [round(c, 2) for c in apron_point(APRON_TOP_S, -APRON_HALF)],
            WEDGE_RING[2]]
WEDGE = [WEDGE_RING[0], WEDGE_RING[1]] + TRIANGLE + [WEDGE_RING[3]]
for _srf in surfaces:
    if _srf["material"] == "porphyry_setts":
        _cut = Polygon(_srf["polygon"]).difference(Polygon(TRIANGLE))
        if not _cut.is_empty and _cut.area < Polygon(_srf["polygon"]).area:
            _parts = coords(_cut)
            assert len(_parts) == 1, _parts   # the triangle is on its boundary: no split, no index shift
            _srf["polygon"] = _parts[0]
    elif _srf["material"] == "granite_slabs" and Polygon(_srf["polygon"]).intersects(Polygon(TRIANGLE)):
        _srf["layer"] = 64   # the white border over the prolonged asphalt
surfaces.append({"material": "asphalt", "color": "#6f7173", "angle": A0 + 90.0, "layer": 62,
                 "polygon": WEDGE})
WEDGE_ASPHALT_PLANE = {"ring": WEDGE_RING, "a": APRON_PLANE["a"], "b": APRON_PLANE["b"],
                       "ya": APRON_PLANE["ya"], "yb": APRON_PLANE["yb"],
                       "hard": True, "cut": True, "skirt": 4.0}
TRIANGLE_PLANE = {"ring": TRIANGLE, "a": TRIANGLE[0], "b": TRIANGLE[2],
                  "ya": FLOOR, "yb": FLOOR, "hard": True, "cut": True}

for p in _extra_kerb_railing:   # appended last, see the square railing above
    p["dy"] = round(rise(p["x"], p["z"]), 3)
    props.append(p)

# No step walls round the asphalt west of the apron: with the patch flush on the road
# gradient there is no drop to face, and the porphyry faces added for the raised slab
# stood in the middle of the carriageway (owner photo 2026-12-18, above). Only the quay
# face north of the plate stays, along the piazza paving's east edge: with the plate
# wall on the fill's outer edge that edge hung over the sea.
for _edge, _lo, _hi, _style in (
        ([(3457.9, -639.5), (3457.7, -637.5), (3457.5, -635.9)], -1.6, 1.45, "granite"),):
    _pts = []
    for (x0, z0), (x1, z1) in zip(_edge, _edge[1:]):
        _n = max(1, int(math.hypot(x1 - x0, z1 - z0) // 1.0))
        for _k in range(_n):
            _pts.append([round(x0 + (x1 - x0) * _k / _n, 2),
                         round(z0 + (z1 - z0) * _k / _n, 2), _lo, _hi])
    _pts.append([_edge[-1][0], _edge[-1][1], _lo, _hi])
    props.append({"kind": "wall", "x": _pts[0][0], "z": _pts[0][1],
                  "style": _style, "pts": _pts})

# The raised apron starts low on its west edge (APRON_PLANE ya, 0.82 m), and the paving west of
# it (the asphalt flush on the road's gradient since 2026-12-18, above, and the promenade's own
# floor a few cm over it) stands 12-15 cm higher along that edge with nothing drawn on the drop
# (pipeline/check_ground.py: 0.87 -> 1.01-1.03 m). A face the height of that drop at each point,
# from the apron's edge up to the paving: the road's kerb onto the ramp, not one of the old
# porphyry walls that stood above the road (the plane formulas only, no terrain: appended last
# so no prop index shifts).
KERB_OVER = 0.08   # the promenade's floor over the road's gradient there (the ground check's upper paving)
_apron_west = [apron_point(0, -APRON_HALF), apron_point(0, APRON_HALF)]   # rotated with the apron
_pts = []
for (x0, z0), (x1, z1) in zip(_apron_west, _apron_west[1:]):
    _n = max(1, int(math.hypot(x1 - x0, z1 - z0) // 0.5))
    for _k in range(_n):
        _x, _z = x0 + (x1 - x0) * _k / _n, z0 + (z1 - z0) * _k / _n
        _pts.append([round(_x, 2), round(_z, 2), round(min(berth_y(_x, _z), apron_y(_x, _z)) - 0.03, 3),
                     round(max(berth_y(_x, _z), apron_y(_x, _z)) + KERB_OVER, 3)])
_x, _z = _apron_west[-1]
_pts.append([_x, _z, round(min(berth_y(_x, _z), apron_y(_x, _z)) - 0.03, 3),
             round(max(berth_y(_x, _z), apron_y(_x, _z)) + KERB_OVER, 3)])
props.append({"kind": "wall", "x": _pts[0][0], "z": _pts[0][1], "style": "granite", "pts": _pts})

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
    "planes": [PLANE, STATUE_PLANE, APRON_PLANE, PIER_PLANE, WEDGE_PLANE] + ROAD_PLANES + [PATCH_PLANE, WEDGE_ASPHALT_PLANE, TRIANGLE_PLANE],     # tilted/flat planes the paving and the walker follow, terrain lowered under
    "deck_cut_extra": [FRONTAGE],   # the berth frontage is land the area draws itself: no water slit by the plate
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
