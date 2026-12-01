"""Writes pipeline/heroes/corso_tagliafico.json: Corso Agostino Tagliafico, from Piazza della Repubblica
to the church of San Carlo (owner's photos IMG_4112-4117, November 2026)."""
import json
import math
from pathlib import Path

from shapely.geometry import LineString, Polygon

# centred between the house fronts (OSM footprints, measured every 3 m; the 2008 LiDAR agrees within 1 m)
LINE = [(3298.5, -653.4), (3259.5, -659.2)]
WIDTH = 9.6
dx, dz = LINE[1][0] - LINE[0][0], LINE[1][1] - LINE[0][1]
L = math.hypot(dx, dz)
ux, uz = dx / L, dz / L
nx, nz = -uz, ux
angle = math.degrees(math.atan2(uz, ux))


def quad(a0, a1, o0, o1):
    return [(round(LINE[0][0] + ux * a + nx * o, 2), round(LINE[0][1] + uz * a + nz * o, 2))
            for a, o in ((a0, o0), (a1, o0), (a1, o1), (a0, o1))]


half = WIDTH / 2 + 1.0
# pink-beige terrazzo; rose strips along the fronts and down the middle, rows of light slabs across
# (photos 4114, 4116); the stretch starts where the square's paving ends (x 3297.5)
start = 1.0
surfaces = [{"material": "terrazzo", "color": "#ccb1a5", "angle": -angle, "polygon": quad(start, L + 1.5, -half, half)}]
for o0, o1 in ((-half, -half + 1.4), (half - 1.4, half), (-0.4, 0.4)):
    surfaces.append({"material": "terrazzo_pink", "color": "#c48d80", "angle": -angle, "polygon": quad(start, L + 1.5, o0, o1)})
a = start + 2.0
while a < L:
    for o0, o1 in ((-half + 1.4, -0.4), (0.4, half - 1.4)):
        surfaces.append({"material": "terrazzo", "color": "#dcd6ce", "angle": -angle, "polygon": quad(a, a + 0.4, o0, o1)})
    a += 4.0
# churchyard in front of San Carlo, a little wider than the street
surfaces.append({"material": "terrazzo", "color": "#ccb1a5", "angle": -angle,
                 "polygon": [(3256.5, -669.0), (3266.0, -667.5), (3266.0, -652.0), (3256.5, -653.5)]})

lantern_points = [
    (3291.0, -659.8),   # north side, above the Mini Market (4114, 4116)
    (3276.0, -661.6),   # north side, n. 53 (4116)
    (3266.4, -663.4),   # n. 57 by the church (4115)
    (3290.5, -650.6),   # south side (4116)
    (3270.0, -653.4),   # south side, Marlu shop (4114)
]

hero = {
    "id": "corso_tagliafico",
    "name": "Corso Agostino Tagliafico",
    "centre": [round((LINE[0][0] + LINE[1][0]) / 2, 2), round((LINE[0][1] + LINE[1][1]) / 2, 2)],
    "street": {"line": LINE, "width": WIDTH},
    "radius": 0,
    "exclude": 0,
    "balcony_share": 0.6,
    "benches": False,
    "wall_lanterns": True,
    "osm_names": [],
    "trees": [],
    "props": [
        {"asset": "planter_terracotta", "x": 3262.6, "z": -666.0, "yaw": 1.4},
        {"asset": "planter_terracotta", "x": 3262.0, "z": -655.0, "yaw": 1.4},
    ],
    "surfaces": surfaces,
    "lantern_points": lantern_points,
    "sources": [{"photo": "survey:photos by the repository owner, Corso Tagliafico and Piazza della Repubblica, November 2026 (IMG_4102-4117)",
                 "note": "facades, paving, wall lanterns, planters by the church door"}],
}
out = Path(__file__).resolve().parent.parent / "corso_tagliafico.json"
out.write_text(json.dumps(hero, indent=1, ensure_ascii=False) + "\n")
print(f"{len(surfaces)} surfaces -> {out.name}")
