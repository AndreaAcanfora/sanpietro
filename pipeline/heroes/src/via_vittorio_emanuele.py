"""Writes pipeline/heroes/via_vittorio_emanuele.json: the pedestrian street from Piazza Carlo
Emanuele III towards Piazza della Repubblica and San Carlo (owner's photos IMG_4080-4086)."""
import json
import math
from pathlib import Path

from shapely.geometry import LineString

# axis and width measured between the house fronts (OSM footprints) and confirmed on the 2008 LiDAR (open
# street from z -650..-642 at x 3332 to -637..-629 at x 3392); the 2022 orthophoto is locally distorted here
from streets import VIA_LINE as LINE, VIA_WIDTH as WIDTH, via_clip
line = LineString(LINE)
dx, dz = LINE[1][0] - LINE[0][0], LINE[1][1] - LINE[0][1]
L = math.hypot(dx, dz)
ux, uz = dx / L, dz / L
nx, nz = -uz, ux
angle = math.degrees(math.atan2(uz, ux))


def quad(a0, a1, o0, o1):
    """Rectangle along the street: a = distance along, o = offset across."""
    pts = []
    for a, o in ((a0, o0), (a1, o0), (a1, o1), (a0, o1)):
        pts.append((round(LINE[0][0] + ux * a + nx * o, 2), round(LINE[0][1] + uz * a + nz * o, 2)))
    return pts


F = WIDTH / 2            # house fronts
half = F + 1.0           # the paving runs under the facades: buildings cover the excess
# pink-beige terrazzo slabs; rose strips 1.2 m wide along the fronts; across the street a row of rose
# slabs and, next to it, a row of light grey ones every 3.2 m (photos 4087, 4089, 4102)
surfaces = [{"material": "terrazzo", "color": "#ccb1a5", "angle": -angle, "polygon": quad(-1, L, -half, half)}]
for o0, o1 in ((-half, -F + 1.2), (F - 1.2, half)):
    surfaces.append({"material": "terrazzo_pink", "color": "#c48d80", "angle": -angle, "polygon": quad(-1, L, o0, o1)})
a = 2.0
while a < L - 1:
    surfaces.append({"material": "terrazzo_pink", "color": "#c48d80", "angle": -angle, "polygon": quad(a, a + 0.4, -F + 1.2, F - 1.2)})
    surfaces.append({"material": "terrazzo", "color": "#dcd6ce", "angle": -angle, "polygon": quad(a + 0.4, a + 0.8, -F + 1.2, F - 1.2)})
    a += 3.2

# wall lanterns where the photos show them (4080-4089)
lantern_points = [
    (3337.5, -640.4),   # red-orange palazzo n. 34-38 (4087, 4089)
    (3345.4, -638.4),   # green house above bar Cipollina (4088)
    (3352.0, -646.4),   # north side, yellow house (4089)
    (3371.0, -642.5),   # north side, middle of the street (4083)
    (3384.0, -634.6),   # south side near the square (4080, 4084)
]

# cut every surface at the house corners at both ends (no paving sticking out into the squares)
from shapely.geometry import Polygon as _P
_clip = via_clip()
_out = []
for srf in surfaces:
    g = _P(srf["polygon"]).intersection(_clip)
    if g.is_empty or g.area < 0.01:
        continue
    srf["polygon"] = [(round(x, 2), round(z, 2)) for x, z in g.exterior.coords[:-1]]
    _out.append(srf)
surfaces = _out

# ----------------------------------------------------------------------------- the bars of the south side
# (owner's photos IMG_4229-4232, December 2026): positions along the street front (local x) and out from the wall
FRONT = [(3392.6, -628.1), (3384.0, -630.0), (3376.5, -631.7), (3367.0, -633.7), (3357.0, -636.0), (3347.4, -638.1),
         (3343.0, -639.0), (3333.5, -641.1), (3329.6, -642.0)]
_d = ((FRONT[-1][0] - FRONT[0][0]), (FRONT[-1][1] - FRONT[0][1]))
_l = math.hypot(*_d)
D = (_d[0] / _l, _d[1] / _l)                 # along the street, westwards
N = (-D[1], D[0]) if D[0] < 0 else (D[1], -D[0])   # out of the south facades, into the street (northwards)
YAW_D = math.atan2(-D[1], D[0])              # a model's local +x along D, its +z along N


def front_z(x):
    for (x0, z0), (x1, z1) in zip(FRONT[:-1], FRONT[1:]):
        if x1 <= x <= x0:
            return z0 + (z1 - z0) * (x - x0) / (x1 - x0)
    return FRONT[0][1] if x > FRONT[0][0] else FRONT[-1][1]


def P(x, off):
    return x + N[0] * off, front_z(x) + N[1] * off


props = []


def put(asset, x, off, yaw=None, dy=0.0):
    px, pz = P(x, off)
    props.append({"asset": asset, "x": round(px, 3), "z": round(pz, 3), "yaw": round(YAW_D if yaw is None else yaw, 4),
                  **({"dy": dy} if dy else {})})


def table_set(table, chair, x, off, k, start=0.0):
    put(table, x, off, YAW_D)
    tx, tz = P(x, off)
    for i in range(k):
        a = start + i * 2 * math.pi / k
        cx, cz = tx + 0.62 * math.cos(a), tz + 0.62 * math.sin(a)
        props.append({"asset": chair, "x": round(cx, 3), "z": round(cz, 3), "yaw": round(math.atan2(tx - cx, tz - cz), 4)})


# Bar Cipollina (n. 20): the outdoor room (east corner at x 3349.0 on the wall), its tables, plants and sign
put("canopy_cipollina", 3349.0, 0.05)
for x, off, k in ((3347.6, 1.5, 3), (3345.1, 1.5, 3), (3346.9, 3.2, 3), (3344.3, 3.2, 3),
                  (3341.5, 1.7, 2), (3338.4, 1.7, 2), (3341.0, 3.3, 2), (3338.0, 3.3, 2)):
    table_set("table_black", "chair_resin_black", x, off, k, start=0.6 * k)
table_set("table_black", "chair_resin_black", 3350.6, 2.6, 3, start=1.0)
put("pot_ficus_variegated", 3346.0, 4.85)
for x in (3342.4, 3341.3, 3340.2, 3339.1, 3338.0, 3335.8):
    put("pot_topiary", x, 4.75)
put("sign_cipollina", 3349.45, 0.0, dy=3.45)
# n. 16-18: a bench by the roller shutters, small black tables, three topiaries in round pots
put("bench_black_metal", 3357.6, 0.75)
table_set("table_black", "chair_resin_black", 3355.4, 1.3, 2, start=0.3)
table_set("table_black", "chair_resin_black", 3352.3, 1.7, 3, start=0.9)
for x in (3358.4, 3355.2, 3352.0):
    put("pot_topiary", x, 3.5)
# n. 14: ficus in long black planters
put("planter_rect_ficus", 3366.0, 0.9)
put("planter_rect_ficus", 3364.3, 0.9)
put("planter_rect_ficus", 3361.8, 2.7)
# the cafe with the umbrellas (n. 4-8): two big umbrellas, mosaic tables, beige chairs
put("parasol_large", 3371.5, 2.3)
put("parasol_large", 3378.2, 2.3)
for x, off in ((3369.0, 1.4), (3371.8, 2.9), (3374.4, 1.4), (3377.0, 2.9), (3379.6, 1.4), (3382.0, 2.9)):
    table_set("table_mosaic", "chair_resin_beige", x, off, 4 if off > 2 else 3, start=0.4)
put("planter_rect_ficus", 3385.4, 1.0)

hero = {
    "id": "via_vittorio_emanuele",
    "name": "Via Vittorio Emanuele",
    "centre": [round((LINE[0][0] + LINE[1][0]) / 2, 2), round((LINE[0][1] + LINE[1][1]) / 2, 2)],
    "street": {"line": LINE, "width": WIDTH},
    "radius": 0,
    "exclude": 0,
    "balcony_share": 0.55,
    "benches": False,
    "wall_lanterns": True,
    "osm_names": [],
    "trees": [],
    "props": props,
    "surfaces": surfaces,
    "lantern_points": lantern_points,
    "sources": [
        {"photo": "survey:photos by the repository owner, Via Vittorio Emanuele, December 2026 (IMG_4229-4232)",
         "note": "south side: Bar Cipollina's outdoor room, tables, chairs, umbrellas, benches, planters, sign"},{"photo": "survey:photos by the repository owner, Via Vittorio Emanuele, November 2026 (IMG_4080-4086)",
                 "note": "facades, terrazzo paving with pink bands, wall lanterns on brackets"}],
}
out = Path(__file__).resolve().parent.parent / "via_vittorio_emanuele.json"
out.write_text(json.dumps(hero, indent=1, ensure_ascii=False) + "\n")
print(f"{len(surfaces)} surfaces -> {out.name}")
