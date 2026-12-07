"""Writes pipeline/heroes/piazza_pegli.json: the gardens of Piazza Pegli around the monument. Phoenix palms,
round broadleaf trees, lawn beds edged with box hedges, and walks of pale beaten earth.

Owner's photos IMG_4198-4205 (piazza-pegli/, December 2026) show the palms, lawns and hedges. The 2022
orthophoto gives the positions:
- palms are the lit, green crowns; their dark shadows fall about 8 m to the north-west and are not trees;
- the lawn beds are the rectangles between the walks, set on the garden's grid, which is turned 21 degrees;
- heights are estimated from the photos (no measurements).

The hedges are a model: assets/src/pegli_siepi.py reads BEDS and HEDGES from this file.
"""
import json
import math
from pathlib import Path

# the garden's grid: u across it (east-south-east), v along it (south-south-west), metres from the monument
O = (3241.5, -342.5)
_A = math.radians(21.0)
_E = (math.cos(_A), math.sin(_A))
_S = (-math.sin(_A), math.cos(_A))


def at(u, v):
    return (round(O[0] + u * _E[0] + v * _S[0], 2), round(O[1] + u * _E[1] + v * _S[1], 2))


def rect(u0, u1, v0, v1):
    return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)]


# the garden inside its kerbs, down to the palm grove at the south-west corner
GARDEN = [(-20.5, -39.5), (20.3, -39.5), (20.0, 27.0), (29.0, 28.0), (6.0, 45.0), (-21.0, 57.0)]

# lawn beds (u0, u1, v0, v1)
BEDS = {
    "north_west": (-19.3, -10.8, -38.8, -21.3),
    "north": (-10.5, 19.8, -38.8, -34.0),      # under the two big round trees
    "north_east": (11.5, 19.8, -33.0, -20.2),
    "west": (-19.3, -12.3, -18.0, 4.5),
    "east": (12.4, 19.0, -17.0, 6.0),
    "south_west": (-19.8, -7.0, 9.0, 26.3),    # play tower
    "south_east": (2.0, 19.0, 12.0, 27.0),     # climbing dome
}

# hedge runs (bed, side): the outer sides, dark and thick on the orthophoto; inner sides are left open
HEDGES = [("north_west", "u0"), ("north_west", "v0"), ("north", "v0"), ("north_east", "u1"), ("north_east", "v0"),
          ("west", "u0"), ("east", "u1"), ("south_west", "u0"), ("south_west", "v1"), ("south_east", "u1"),
          ("south_east", "v1")]

surfaces = [{"material": "gravel", "color": "#cdbb9c", "polygon": [at(u, v) for u, v in GARDEN]}]
surfaces += [{"material": "grass", "color": "#71864a", "polygon": rect(*b)} for b in BEDS.values()]

# Phoenix palms (x, z, crown radius, height)
PALMS = [
    (3243.9, -387.0, 2.6, 7.0),    # young palm by the north kerb
    (3249.0, -371.3, 4.0, 11.5),   # IMG_4201, 4202
    (3263.2, -365.0, 3.8, 10.5),
    (3242.2, -350.6, 3.8, 12.0),   # either side of the monument, IMG_4198
    (3255.6, -345.6, 4.0, 12.0),
    (3234.4, -336.4, 3.6, 10.5),   # the double row south of the monument, IMG_4203
    (3232.8, -331.1, 3.6, 11.0),
    (3248.3, -331.7, 3.6, 10.5),
    (3248.3, -325.0, 3.6, 11.0),
    (3216.7, -323.3, 4.0, 12.5),   # grove at the south-west corner, IMG_4204, 4205
    (3211.1, -319.4, 4.0, 12.0),
    (3218.3, -312.8, 3.8, 11.5),
    (3215.0, -308.9, 3.8, 12.5),
    (3227.8, -311.7, 3.6, 11.0),
    (3241.1, -306.1, 3.6, 10.0),
    (3223.3, -302.8, 3.8, 11.0),
    (3213.9, -300.0, 3.8, 12.0),
    (3204.2, -308.9, 3.8, 12.0),
    (3254.4, -307.8, 3.8, 10.5),
]
# round broadleaf trees and shrubs (x, z, radius, height, species or "")
BROADLEAF = [
    (3251.9, -379.6, 4.0, 8.0, "ficus_microcarpa"),   # the pair at the north end, IMG_4201
    (3260.4, -376.5, 3.5, 7.5, "ficus_microcarpa"),
    (3271.2, -363.5, 3.5, 7.5, "ficus_microcarpa"),
    (3268.1, -359.6, 3.0, 7.0, "ficus_microcarpa"),
    (3261.9, -340.4, 3.5, 7.5, "ficus_microcarpa"),
    (3237.8, -320.3, 1.8, 4.0, ""),                   # small olive, IMG_4203
    (3230.6, -307.2, 1.8, 3.0, ""),                   # bushy shrub, not a tree (not in IMG_4205)
    (3206.7, -301.7, 2.5, 5.5, ""),
    (3210.6, -303.3, 1.8, 4.5, ""),
    (3218.9, -327.5, 1.0, 1.6, ""),
    (3229.0, -355.0, 1.2, 2.0, ""),
    (3228.0, -351.0, 1.2, 2.0, ""),
]
trees = [{"x": x, "z": z, "r": r, "h": h, "species": "phoenix"} for x, z, r, h in PALMS]
trees += [{"x": x, "z": z, "r": r, "h": h, **({"species": sp} if sp else {})} for x, z, r, h, sp in BROADLEAF]

# The generic island trees the land-cover pass puts in the garden (client trees/3_0.bin, December 2026 build).
# Each is cleared in a small circle, so the street lamps in the garden stay.
GENERIC = [(3238.5, -388.5), (3276.5, -373.5), (3244.5, -372.5), (3238.5, -367.5), (3259.5, -366.5), (3229.5, -365.5),
           (3272.5, -360.5), (3266.5, -351.5), (3250.5, -347.5), (3262.5, -341.5), (3228.5, -333.5), (3244.5, -326.5),
           (3211.5, -325.5), (3255.5, -323.5), (3212.5, -318.5), (3215.5, -315.5), (3222.5, -313.5), (3229.5, -313.5),
           (3211.5, -311.5), (3249.5, -309.5), (3204.5, -308.5), (3239.5, -305.5), (3218.5, -304.5), (3208.5, -302.5),
           (3224.5, -301.5), (3230.5, -299.5), (3202.5, -296.5)]

hero = {
    "id": "piazza_pegli",
    "name": "Piazza Pegli gardens",
    "centre": [O[0], O[1]],
    "radius": 0,
    "exclude": 0,
    "exclude_points": [[x, z, 1.5] for x, z in GENERIC],
    "balcony_share": 0.0,
    "benches": False,
    "wall_lanterns": False,
    "osm_names": [],
    "trees": trees,
    "props": [],
    "surfaces": surfaces,
    "sources": [{"photo": "survey:photos by the repository owner, Piazza Pegli, December 2026 (IMG_4198-4205)",
                 "note": "Phoenix palms, round broadleaf trees, lawn beds with box hedges, walks of pale beaten earth"},
                {"photo": "ortho:Regione Sardegna, volo costa 2022",
                 "note": "positions of the palm crowns and trees, outline of the garden and of its lawn beds"}],
}

if __name__ == "__main__":
    out = Path(__file__).resolve().parent.parent / "piazza_pegli.json"
    out.write_text(json.dumps(hero, indent=1, ensure_ascii=False) + "\n")
    print(f"{len(surfaces)} surfaces, {len(trees)} trees, {len(GENERIC)} generic trees cleared -> {out.name}")
