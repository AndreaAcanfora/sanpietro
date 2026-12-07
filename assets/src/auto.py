"""Parked cars where the owner's photos of December 2026 show them: Via Garibaldi and Via Porcile.

Generic cars, not copies of the real ones: the body class and colour seen in the photo (round city car, upright
city car, five-door supermini, three-door hatch, small crossover; see assets/src/cars.py) and **blank number
plates** (never a real plate). Parked cars change every day: these stand for the usual parking, flagged low
confidence in the inventory.

Run: .venv/bin/python assets/src/auto.py -> assets/models/auto_via_garibaldi, assets/models/auto_via_porcile
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cars import CarKit, car  # noqa: E402
from houses import Builder, MODELS  # noqa: E402

EAST, WEST = math.pi / 2, -math.pi / 2       # three.js yaw of a car facing east / west

STREETS = {
    "auto_via_garibaldi": {
        "name": "Parked cars along Via Garibaldi (generic, blank plates)",
        "anchor": (3345.0, -682.7),
        # (x, z of the centre, heading, colour, class, photo): the south kerb, cars' centre 1.2 m from the fronts,
        # all facing west (4283, 4285 and 4290 see their fronts or backs that way)
        "cars": [
            (3329.0, -682.7, WEST, "#b8bcbf", "utilitaria", "IMG_4283 (silver supermini, in front of no. 38)"),
            (3336.5, -682.7, WEST, "#eceeee", "tonda", "IMG_4284, IMG_4285 (white round city car)"),
            (3340.6, -682.7, WEST, "#3e1c22", "micro", "IMG_4284, IMG_4285 (dark maroon two-seater)"),
            (3345.5, -682.7, WEST, "#4a0e17", "crossover", "IMG_4290 (dark red crossover with roof rails, nos. 28-30)"),
            (3361.0, -682.7, WEST, "#f0f0ee", "crossover", "IMG_4293 (white crossover)"),
        ],
    },
    "auto_via_porcile": {
        "name": "Parked car in Via Porcile (generic, blank plates)",
        "anchor": (3309.0, -713.0),
        # along the north kerb in front of no. 45 (the street is 4.6 m wide), facing west: IMG_4250 sees its back
        "cars": [
            (3308.6, -713.0, WEST, "#9a9ea2", "tre_porte", "IMG_4250, IMG_4248 (grey three-door hatch)"),
        ],
    },
}


def main():
    sys.path.insert(0, str(MODELS.parent.parent / "pipeline"))
    from build_models import ground_fn
    g = ground_fn()
    for slug, st in STREETS.items():
        B = Builder()
        kit = CarKit(B)
        ax, az = st["anchor"]
        collide = []
        for x, z, heading, colour, kind, _ in st["cars"]:
            gy = g(x, z)
            L, W, H = car(kit, kind, colour, (x - ax, z - az), heading, gy)
            # the footprint, turned with the car
            fx, fz = math.sin(heading), math.cos(heading)
            pts = [(x - ax + fx * a * L / 2 - fz * b * W / 2, z - az + fz * a * L / 2 + fx * b * W / 2)
                   for a, b in ((1, 1), (1, -1), (-1, -1), (-1, 1))]
            collide.append({"poly": [[round(p, 2), round(q, 2)] for p, q in pts], "top": round(gy + H, 2)})
        out = MODELS / slug
        tris = B.save(out / "model.glb")
        meta = {
            "name": st["name"], "x": ax, "z": az, "yaw": 0.0, "y": 0.0,
            "collide": collide, "license": "CC BY-SA 4.0", "author": "Francesco",
            "sources": [{"photo": "survey:photos by the repository owner, December 2026 ("
                         + "; ".join(c[5] for c in st["cars"]) + ")",
                         "note": "where cars park, their class and colour; generic shapes (assets/src/cars.py), "
                                 "no make, no badge, no real number plate"}],
        }
        (out / "model.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
        print(slug, tris, "triangles")


if __name__ == "__main__":
    main()
