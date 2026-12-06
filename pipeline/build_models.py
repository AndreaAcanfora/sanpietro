"""Step 9: publish community models (assets/models/<slug>/) to the client.

Copies every valid model.glb to client/public/world/models/<slug>.glb and writes
models.json with its placement. Invalid models are skipped with the reason.
"""
from __future__ import annotations

import json
import shutil

from common import ORIGIN, OUT, write_json
from overrides import MODELS, load_models, validate_model
from build_buildings import Rasters


def publish_library():
    """Copy the reusable asset library (assets/library/*.glb, built by assets/src/library.py)."""
    src = MODELS.parent / "library"
    dst = OUT / "library"
    dst.mkdir(parents=True, exist_ok=True)
    n = 0
    for f in src.glob("*.glb"):
        shutil.copy(f, dst / f.name)
        n += 1
    if (src / "index.json").exists():
        shutil.copy(src / "index.json", dst / "index.json")
    print(f"{n} library assets")


def main():
    publish_library()
    out = OUT / "models"
    out.mkdir(parents=True, exist_ok=True)
    for f in out.glob("*.glb"):
        f.unlink()
    R = None
    placed = []
    for m in load_models():
        glb = MODELS / m["slug"] / "model.glb"
        errors = validate_model({k: v for k, v in m.items() if k != "slug"}, glb)
        if errors:
            print(f"skip {m['slug']}: {'; '.join(errors)}")
            continue
        y = m.get("y")
        if y is None:
            R = R or Rasters()
            y = float(R.ground_at([ORIGIN[0] + m["x"]], [ORIGIN[1] - m["z"]])[0])
        shutil.copy(glb, out / f"{m['slug']}.glb")
        placed.append({"slug": m["slug"], "name": m["name"], "x": m["x"], "z": m["z"], "y": round(y, 3),
                       "yaw": m.get("yaw", 0.0), "scale": m.get("scale", 1.0), "author": m["author"], "license": m["license"]})
        if m.get("clear_trees"):
            placed[-1]["clear_trees"] = m["clear_trees"]
    write_json(OUT / "models.json", placed)
    print(f"{len(placed)} models")


if __name__ == "__main__":
    main()
