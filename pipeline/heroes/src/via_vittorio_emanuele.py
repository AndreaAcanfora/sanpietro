"""Writes pipeline/heroes/via_vittorio_emanuele.json: the pedestrian street from Piazza Carlo
Emanuele III towards Piazza della Repubblica and San Carlo (owner's photos IMG_4080-4086)."""
import json
import math
from pathlib import Path

from shapely.geometry import LineString

LINE = [(3399.0, -633.5), (3328.0, -647.5)]
WIDTH = 9.0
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


half = WIDTH / 2 + 1.0  # runs under the facades: buildings cover the excess
surfaces = [{"material": "terrazzo", "color": "#d6cec4", "angle": -angle, "polygon": quad(-1, L, -half, half)}]
for o0, o1 in ((-half, -half + 1.2), (half - 1.2, half)):   # pink strips along the house fronts
    surfaces.append({"material": "terrazzo_pink", "color": "#c08a7c", "angle": -angle, "polygon": quad(-1, L, o0, o1)})
a = 2.0
while a < L - 1:                                            # pink bands across the street every 3.2 m
    surfaces.append({"material": "terrazzo_pink", "color": "#c08a7c", "angle": -angle, "polygon": quad(a, a + 0.8, -half + 1.2, half - 1.2)})
    a += 3.2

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
    "sources": [{"photo": "survey:photos by the repository owner, Via Vittorio Emanuele, November 2026 (IMG_4080-4086)",
                 "note": "facades, terrazzo paving with pink bands, wall lanterns on brackets"}],
}
out = Path(__file__).resolve().parent.parent / "via_vittorio_emanuele.json"
out.write_text(json.dumps(hero, indent=1, ensure_ascii=False) + "\n")
print(f"{len(surfaces)} surfaces -> {out.name}")
