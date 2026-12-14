"""Road surface corrections (pipeline/overrides/roads.json) over the generated world.

- masks/<tile>.png: asphalt (R 255) and no stone paving (G 0) inside the listed carriageways and under the
  crossings. Applied in place over the masks of build_details.py (or of a downloaded world release): painting the
  same polygons again changes nothing, so the step can run after every build.
- roads.json: the zebra crossings, drawn by the client's terrain shader (exactly on the ground, no geometry).

Run by build_models.py, so a merged correction is published without rebuilding the world (Pages workflow).
"""
from __future__ import annotations

import json
import math

import numpy as np
from PIL import Image
from rasterio.features import rasterize
from rasterio.transform import from_bounds
from shapely.geometry import Polygon, box

from common import ORIGIN, OUT, TILE, tile_bounds, tile_key, write_json
from overrides import ROADS, validate_roads

MASK_PX = 512


def crossing_ring(c: dict) -> list[tuple[float, float]]:
    """outline of a crossing (local x, z): a parallelogram, stripes along the heading, band across it"""
    h = math.radians(c["heading"])
    u = (math.sin(h), -math.cos(h))                 # along the road (x east, z south)
    n = (-u[1], u[0])                               # across
    sk = math.tan(math.radians(c.get("skew", 0.0)))
    a, d = c["across"] / 2, c["depth"] / 2
    return [(c["x"] + n[0] * s * a + u[0] * (t * d + s * a * sk), c["z"] + n[1] * s * a + u[1] * (t * d + s * a * sk))
            for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))]


def to_utm(ring) -> Polygon:
    return Polygon([(ORIGIN[0] + x, ORIGIN[1] - z) for x, z in ring]).buffer(0)


def paint_masks(polys: list[Polygon], out=None) -> int:
    """asphalt inside the polygons, on every mask tile they touch (of the world in `out`, the published one when not
    given); returns the tiles changed"""
    tiles: dict[tuple[int, int], list[Polygon]] = {}
    for p in polys:
        x0, y0, x1, y1 = p.bounds
        for ix in range(math.floor((x0 - ORIGIN[0]) / TILE), math.floor((x1 - ORIGIN[0]) / TILE) + 1):
            for iy in range(math.floor((y0 - ORIGIN[1]) / TILE), math.floor((y1 - ORIGIN[1]) / TILE) + 1):
                if p.intersects(box(*tile_bounds(ix, iy))):
                    tiles.setdefault((ix, iy), []).append(p)
    changed = 0
    for (ix, iy), ps in tiles.items():
        path = (out or OUT) / "masks" / f"{tile_key(ix, iy)}.png"
        if not path.exists():
            continue
        img = np.array(Image.open(path).convert("RGB"))
        inside = rasterize([(p, 1) for p in ps], out_shape=img.shape[:2],
                           transform=from_bounds(*tile_bounds(ix, iy), MASK_PX, MASK_PX), fill=0, dtype="uint8").astype(bool)
        if not inside.any() or (img[inside, 0] == 255).all() and (img[inside, 1] == 0).all():
            continue
        img[inside, 0] = 255
        img[inside, 1] = 0
        Image.fromarray(img).save(path, optimize=True)
        changed += 1
    return changed


def main():
    if not ROADS.exists():
        return
    o = json.loads(ROADS.read_text())
    errors = validate_roads(o)
    if errors:
        print(f"skip roads.json: {'; '.join(errors)}")
        return
    polys = [to_utm(r) for a in o.get("asphalt", []) for r in a["rings"]]
    polys += [to_utm(crossing_ring(c)) for c in o.get("crossings", [])]
    changed = paint_masks([p for p in polys if not p.is_empty])
    out = []
    for c in o.get("crossings", []):
        h = math.radians(c["heading"])
        out.append({"x": c["x"], "z": c["z"], "ux": round(math.sin(h), 5), "uz": round(-math.cos(h), 5),
                    "a": round(c["across"] / 2, 2), "d": round(c["depth"] / 2, 2),
                    "sk": round(math.tan(math.radians(c.get("skew", 0.0))), 4)})
    write_json(OUT / "roads.json", {"crossings": out})
    print(f"roads: {len(polys)} surfaces ({changed} mask tiles changed), {len(out)} crossings")


if __name__ == "__main__":
    main()
