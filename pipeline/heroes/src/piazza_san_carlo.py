"""Writes pipeline/heroes/piazza_san_carlo.json: the small Piazza San Carlo beside the church, with the
entrances of Via Goito (west, along the bell tower) and Via Giacomo Pastorino (south).
Owner's photos IMG_4117-4123 (November 2026); outlines from the 2022 orthophoto."""
import json
from pathlib import Path

surfaces = [
    # pink-beige terrazzo with rose strips, as in Corso Tagliafico (photos 4117-4119)
    {"material": "terrazzo", "color": "#ccb1a5", "angle": -9.0,
     # stops where the churchyard of corso_tagliafico.py begins (x 3256.5, z -652)
     "polygon": [(3247.5, -657.5), (3256.4, -657.5), (3256.4, -652.1), (3263.0, -652.1), (3263.0, -642.0), (3247.5, -642.0)]},
    {"material": "terrazzo_pink", "color": "#c48d80", "angle": -9.0,
     "polygon": [(3255.0, -657.5), (3255.8, -657.5), (3255.8, -642.0), (3255.0, -642.0)]},

    # Via Goito: grey-violet rectangular setts (photo 4122)
    {"material": "basalt", "color": "#706769", "angle": -9.0,
     "polygon": [(3205.0, -656.2), (3247.6, -656.2), (3247.6, -651.8), (3205.0, -651.8)]},
    # Via Giacomo Pastorino: grey granite setts laid in fan arcs, light stone edge (photo 4123)
    {"material": "basalt", "color": "#c1bbb3", "polygon": [(3252.4, -642.2), (3256.4, -642.2), (3256.6, -612.0), (3252.6, -612.0)]},
    {"material": "cubetti_arc", "color": "#9a958f", "polygon": [(3252.9, -642.0), (3255.9, -642.0), (3256.1, -612.0), (3253.1, -612.0)]},
]

props = [
    # pots and troughs in front of Ristorante Mistral (photos 4118, 4119, 4121)
    {"asset": "planter_pot_round", "x": 3258.0, "z": -651.6, "yaw": 0.0},
    {"asset": "planter_terracotta", "x": 3258.1, "z": -649.4, "yaw": 1.5},
    {"asset": "planter_terracotta", "x": 3257.8, "z": -647.3, "yaw": 1.5},
    {"asset": "planter_pot_round", "x": 3257.2, "z": -645.0, "yaw": 0.0},
    {"asset": "planter_pot_round", "x": 3255.4, "z": -643.6, "yaw": 0.0},
    {"asset": "planter_pot_round", "x": 3260.8, "z": -656.6, "yaw": 0.0},
    # cast-iron bollard at the entrance of Via Goito (photo 4122)
    {"asset": "bollard_ornate", "x": 3246.6, "z": -654.0, "yaw": 0.0},
]

lantern_points = [
    (3256.4, -646.5),   # Ristorante Mistral, side on the square (4118, 4119)
    (3252.6, -650.6),   # 'Rosso di Mare', side on the square (4119, 4120)
    (3247.0, -652.1),   # Via Goito, on 'Rosso di Mare' (4120)
]

hero = {
    "id": "piazza_san_carlo",
    "name": "Piazza San Carlo",
    "centre": [3254.5, -650.0],
    "radius": 12.0,
    "exclude": 10.0,
    "balcony_share": 0.5,
    "benches": False,
    "wall_lanterns": True,
    "osm_names": [],
    "trees": [],
    "props": props,
    "surfaces": surfaces,
    "lantern_points": lantern_points,
    "sources": [{"photo": "survey:photos by the repository owner, Piazza San Carlo, Via Goito and Via Pastorino, November 2026 (IMG_4117-4123)",
                 "note": "paving of the square and of the two lanes, pots, bollard, wall lanterns, facades"},
                {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "outline of the square and of the lanes"}],
}
out = Path(__file__).resolve().parent.parent / "piazza_san_carlo.json"
out.write_text(json.dumps(hero, indent=1, ensure_ascii=False) + "\n")
print(f"{len(surfaces)} surfaces, {len(props)} props -> {out.name}")
