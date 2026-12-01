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
    "props": [],
    "surfaces": surfaces,
    "lantern_points": lantern_points,
    "sources": [{"photo": "survey:photos by the repository owner, Via Vittorio Emanuele, November 2026 (IMG_4080-4086)",
                 "note": "facades, terrazzo paving with pink bands, wall lanterns on brackets"}],
}
out = Path(__file__).resolve().parent.parent / "via_vittorio_emanuele.json"
out.write_text(json.dumps(hero, indent=1, ensure_ascii=False) + "\n")
print(f"{len(surfaces)} surfaces -> {out.name}")
