"""Writes pipeline/heroes/centro_lastricato.json: the cobbled streets of the old town around the Archiotto
(owner's photos IMG_4236-4325, December 2026).

Every photo of Via Porcile, Via Solferino, Via San Martino, Via Garibaldi, the lane south of it and the lane with the bunting by the Archiotto shows grey
porphyry cubetti laid in fan arcs, wall to wall, with no pavement; the generic ground draws these streets as
asphalt (DBGT "area stradale"). Here each street's DBGT road area is widened to the house fronts (DBGT
footprints) and paved with `cubetti_arc`, the arcs turned along the street. Squares that already have their own
paving (other hero areas) keep it. No facades, lanterns or benches: only the paving.

Run with the pipeline's data (data/raw/dbgt): .venv/bin/python pipeline/heroes/src/centro_lastricato.py
"""
import json
import math
import sys
from pathlib import Path

from shapely.affinity import affine_transform
from shapely.geometry import Point, Polygon, box
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "pipeline"))
from build_buildings import dbgt_footprints  # noqa: E402
from build_details import dbgt  # noqa: E402
from common import ORIGIN  # noqa: E402

TO_LOCAL = [1, 0, 0, -1, -ORIGIN[0], ORIGIN[1]]
# one point inside each street's DBGT road area, and the photos that show its paving
STREETS = [
    ("Via Porcile", (3350.0, -712.0), "4247-4258"),
    ("Via Solferino", (3323.0, -700.0), "4259-4268"),
    ("Via Solferino at Via Garibaldi", (3320.0, -690.0), "4268, 4269, 4280"),
    ("Via San Martino", (3300.0, -710.0), "4267, 4269"),
    ("Via Garibaldi", (3345.0, -685.0), "4270-4324"),
    ("lane south of Via Garibaldi", (3317.0, -672.0), "4279, 4280"),
    ("lane with the bunting, east of the Archiotto", (3340.0, -732.0), "4241-4245"),
]
CLIP = box(3285, -745, 3425, -662)          # the streets photographed; the harbour road (asphalt) is left out
COLOUR = "#8c857c"
OUT = ROOT / "pipeline" / "heroes" / "centro_lastricato.json"


def main():
    roads = [affine_transform(g, TO_LOCAL).buffer(0) for g, _ in dbgt("01_area_stradale")]
    houses = unary_union([affine_transform(g, TO_LOCAL) for _, g, _ in dbgt_footprints()
                          if affine_transform(g, TO_LOCAL).intersects(CLIP.buffer(20))]).buffer(0.05)
    others = []
    for p in sorted((ROOT / "pipeline" / "heroes").glob("*.json")):
        if p != OUT:
            others += [Polygon(s["polygon"]).buffer(0) for s in json.loads(p.read_text()).get("surfaces", [])]
    taken = unary_union(others) if others else Polygon()
    surfaces, done = [], Polygon()
    for name, probe, photos in STREETS:
        road = next(r for r in roads if r.contains(Point(probe)))
        # to the house fronts: the road area grown 3 m, minus the houses, minus what is already paved
        area = road.buffer(3.0, join_style=2).intersection(CLIP).difference(houses).difference(taken).difference(done)
        done = done.union(area)
        rect = road.intersection(CLIP).minimum_rotated_rectangle
        c = list(rect.exterior.coords)
        e = max(((c[i], c[i + 1]) for i in range(4)), key=lambda ab: math.dist(*ab))
        angle = math.degrees(math.atan2(-(e[1][1] - e[0][1]), e[1][0] - e[0][0]))
        for g in getattr(area, "geoms", [area]):
            if g.geom_type != "Polygon" or g.area < 4:
                continue
            g = g.simplify(0.15)
            surfaces.append({"material": "cubetti_arc", "color": COLOUR, "angle": round(angle, 2),
                             "polygon": [[round(x, 2), round(z, 2)] for x, z in g.exterior.coords[:-1]],
                             "street": name, "photos": photos})
    hero = {
        "id": "centro_lastricato", "name": "Old town streets (cobbles)", "centre": [3323.0, -700.0],
        "radius": 0, "exclude": 0, "balcony_share": 0.0, "benches": False, "wall_lanterns": False, "osm_names": [],
        "trees": [], "props": [], "surfaces": surfaces,
        "sources": [{"photo": "survey:photos by the repository owner, old town around the Archiotto, December 2026 "
                              "(IMG_4236-4325)",
                     "note": "porphyry cubetti in fan arcs, wall to wall, in every street photographed"},
                    {"photo": "dbgt:Regione Sardegna DBGT 10k, area stradale and edificio layers",
                     "note": "the streets' outline and the house fronts the paving reaches"}],
    }
    OUT.write_text(json.dumps(hero, indent=1, ensure_ascii=False) + "\n")
    print(OUT.name, len(surfaces), "surfaces", round(sum(Polygon(s["polygon"]).area for s in surfaces)), "m2")


if __name__ == "__main__":
    main()
