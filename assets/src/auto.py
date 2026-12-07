"""Parked cars of Via Garibaldi, where the owner's photos of December 2026 show them.

Generic cars, not copies of the real ones: a body of the class and colour seen in the photo (small hatchback, compact,
small SUV), wheels, glass, lights, and **blank number plates** (never a real plate). Parked cars change every day:
these stand for the usual parking along the south side of the street, flagged low confidence in the inventory.

Run: .venv/bin/python assets/src/auto.py -> assets/models/auto_via_garibaldi/model.{glb,json}
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh

sys.path.insert(0, str(Path(__file__).resolve().parent))
from houses import Builder, MODELS, hexrgb, mat  # noqa: E402

# class: length, width, body height, roof height, bonnet length, boot length
CLASSES = {
    "hatchback": (3.7, 1.66, 0.85, 1.48, 0.75, 0.35),
    "compact": (4.0, 1.72, 0.85, 1.5, 0.85, 0.45),
    "suv": (4.25, 1.8, 0.95, 1.6, 0.9, 0.5),
}
# (x of the centre, colour, class, photo): along the south kerb of Via Garibaldi, cars' centre 1 m from the fronts
CARS = [
    (3329.0, "#b8bcbf", "compact", "IMG_4283 (silver, in front of no. 38)"),
    (3336.5, "#eceeee", "hatchback", "IMG_4284 (white)"),
    (3345.5, "#7a1a26", "compact", "IMG_4290 (dark red, in front of nos. 28-30)"),
    (3361.0, "#f0f0ee", "suv", "IMG_4293 (white small SUV)"),
]
Z = -682.7          # centre line of the parked cars (the south fronts are at z -681.5)
ANCHOR_X = 3345.0


def car(B: Builder, cx, colour, kind, gy=0.0):
    L, W, hb, hr, bon, boot = CLASSES[kind]
    paint = B.material("paint_" + colour, mat("paint", hexrgb(colour), 0.35, 0.3))
    glass = B.material("glass", mat("glass", (40, 48, 56), 0.1, 0.2))
    tyre = B.material("tyre", mat("tyre", (28, 28, 30), 0.9))
    plate = B.material("plate_blank", mat("plate_blank", (236, 236, 232), 0.6))
    light = B.material("lamp_light", mat("lamp_light", (240, 236, 220), 0.3))
    red = B.material("tail_light", mat("tail_light", (150, 20, 24), 0.3))
    u, n = (1.0, 0.0), (0.0, 1.0)                                     # length along x (parallel to the street)
    box, add = B.box, B.add
    B = type("Lifted", (), {})()                                      # every part raised to the ground under the car
    B.box = lambda m, c, s, u, n: box(m, (c[0], c[1] + gy, c[2]), s, u, n)
    B.add = lambda m, me: (me.apply_translation((0, gy, 0)), add(m, me))
    B.box(paint, (cx, 0.22 + hb / 2 - 0.05, 0), (L, hb - 0.1, W), u, n)    # body
    cab_l = L - bon - boot
    cab_x = cx + (boot - bon) / 2
    B.box(glass, (cab_x, hb + (hr - hb) / 2, 0), (cab_l, hr - hb, W - 0.16), u, n)   # glasshouse
    B.box(paint, (cab_x, hr - 0.03, 0), (cab_l - 0.2, 0.06, W - 0.12), u, n)       # roof
    for sx in (-1, 1):
        for sz in (-1, 1):
            w = trimesh.creation.cylinder(radius=0.3, height=0.2, sections=14)
            w.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, (1, 0, 0)))
            w.apply_translation((cx + sx * (L / 2 - 0.65), 0.3, sz * (W / 2 - 0.08)))
            B.add(tyre, w)
    for end, sgn in ((plate, 1), (plate, -1)):                        # blank plates front and back
        B.box(end, (cx + sgn * (L / 2 + 0.005), 0.45, 0), (0.01, 0.11, 0.52), u, n)
    for sz in (-1, 1):
        B.box(light, (cx + L / 2 + 0.004, 0.72, sz * (W / 2 - 0.2)), (0.01, 0.1, 0.25), u, n)
        B.box(red, (cx - L / 2 - 0.004, 0.75, sz * (W / 2 - 0.15)), (0.01, 0.12, 0.2), u, n)
    return L, W, hr


def main():
    sys.path.insert(0, str(MODELS.parent.parent / "pipeline"))
    from build_models import ground_fn
    g = ground_fn()
    B = Builder()
    collide = []
    for x, colour, kind, _ in CARS:
        gy = g(x, Z)
        L, W, hr = car(B, x - ANCHOR_X, colour, kind, gy)
        collide.append({"box": [round(x - ANCHOR_X - L / 2, 2), -W / 2, round(x - ANCHOR_X + L / 2, 2), W / 2],
                        "top": round(gy + hr, 2)})
    out = MODELS / "auto_via_garibaldi"
    tris = B.save(out / "model.glb")
    meta = {
        "name": "Parked cars along Via Garibaldi (generic, blank plates)", "x": ANCHOR_X, "z": Z, "yaw": 0.0, "y": 0.0,
        "collide": collide, "license": "CC BY-SA 4.0", "author": "Francesco",
        "sources": [{"photo": "survey:photos by the repository owner, Via Garibaldi, December 2026 ("
                     + "; ".join(c[3] for c in CARS) + ")",
                     "note": "where cars park and their class and colour; generic shapes, no make, no real number plate"}],
    }
    (out / "model.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    print("auto_via_garibaldi", tris, "triangles")


if __name__ == "__main__":
    main()
