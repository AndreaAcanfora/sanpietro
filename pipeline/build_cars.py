"""Cars the player can steal and drive: publishes them to the client.

- cars/car_<class>.glb and cars/cars.json: the drivable models and their specs (assets/cars, built by
  assets/src/drivable.py, and by assets/src/bikes.py for the scooter and the motorcycle);
- cars/parked.json: the parked cars of pipeline/overrides/parking.json with the ground height under them,
  [{id, kind, colour, x, y, z, yaw}] (yaw: the game's, 0 faces north).

Run by build_models.py, so a merged change is published without rebuilding the world (Pages workflow).
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path

from common import OUT, write_json
from overrides import PARKING, validate_parking

SRC = Path(__file__).resolve().parent.parent / "assets" / "cars"


def publish(ground=None, out: Path = OUT, parking: Path = PARKING) -> int:
    """copy the models, write the parked cars; returns how many cars are parked"""
    dst = out / "cars"
    dst.mkdir(parents=True, exist_ok=True)
    for f in SRC.glob("*.glb"):
        shutil.copy(f, dst / f.name)
    if (SRC / "cars.json").exists():
        shutil.copy(SRC / "cars.json", dst / "cars.json")
    if not parking.exists():
        write_json(dst / "parked.json", [])
        return 0
    doc = json.loads(parking.read_text())
    errors = validate_parking(doc)
    if errors:
        print(f"skip parked cars: {'; '.join(errors[:5])}")
        write_json(dst / "parked.json", [])
        return 0
    if ground is None:
        from build_models import ground_fn
        ground = ground_fn()
    placed = []
    for c in doc["cars"]:
        y = ground(c["x"], c["z"])
        if y is None:
            continue
        placed.append({"id": c["id"], "kind": c["kind"], "colour": c["colour"], "x": c["x"], "y": round(y, 2),
                       "z": c["z"], "yaw": c["yaw"]})
    write_json(dst / "parked.json", placed)
    return len(placed)


def main():
    n = publish()
    print(f"{n} parked cars")


if __name__ == "__main__":
    main()
