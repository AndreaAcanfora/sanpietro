"""Step 7: street lamps and the night light maps.

Lamps every ~28 m along paved OSM roads, only where there are buildings within 45 m.
Outputs in client/public/world:
- lamps.bin            uint32 n, then n x float32 (x, z, ground y), three.js coordinates
- lights/<ix>_<iy>.png 128 px grey light-pool map for tiles with lamps
- far_lights.png       1024 px light map over the far terrain (towns glowing from afar)
- lights.json          tiles that have a light map
"""
from __future__ import annotations

import json
import struct

import numpy as np
from PIL import Image
from scipy import ndimage
from shapely import STRtree
from shapely.geometry import Point, shape

from build_buildings import Rasters, merged_footprints
from build_details import osm_highways
from common import ORIGIN, OUT, TILE, WORK, tile_bounds, tile_key, write_json

LIT = {"primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service", "pedestrian"}
STEP = 28.0
TILE_PX = 128
FAR_PX = 1024
POOL = 9.0  # metres, radius of a light pool


def lamp_positions(island):
    fps = [p for _, p, _ in merged_footprints(island)]
    tree = STRtree(fps)
    pts = []
    for line, t in osm_highways():
        if t.get("highway") not in LIT or t.get("surface") in ("unpaved", "dirt", "gravel", "ground"):
            continue
        n = int(line.length // STEP)
        for k in range(n + 1):
            p = line.interpolate(min(k * STEP + STEP / 2, line.length))
            if len(tree.query(p.buffer(45), predicate="intersects")):
                pts.append((p.x, p.y))
    pts = np.array(pts)
    # merge lamps closer than 12 m (crossings, parallel ways)
    keep = []
    grid = {}
    for x, y in pts:
        key = (int(x // 12), int(y // 12))
        if any(grid.get((key[0] + i, key[1] + j)) for i in (-1, 0, 1) for j in (-1, 0, 1)):
            continue
        grid[key] = True
        keep.append((x, y))
    return np.array(keep)


def splat(xs, ys, bounds, px, radius_px):
    minx, miny, maxx, maxy = bounds
    img = np.zeros((px, px), np.float32)
    c = ((xs - minx) / (maxx - minx) * px).astype(int)
    r = ((maxy - ys) / (maxy - miny) * px).astype(int)
    ok = (c >= 0) & (c < px) & (r >= 0) & (r < px)
    np.add.at(img, (r[ok], c[ok]), 1.0)
    img = ndimage.gaussian_filter(img, radius_px) * (2 * np.pi * radius_px ** 2)
    return np.clip(img, 0, 1.5) / 1.5


def write_light_maps(lamps: np.ndarray, root=OUT):
    """the light pools of the lamps (UTM x, y): lights/<tile>.png, far_lights.png, lights.json"""
    world = json.loads((root / "world.json").read_text())
    out = root / "lights"
    out.mkdir(parents=True, exist_ok=True)
    for f in out.glob("*.png"):
        f.unlink()
    lit = []
    for t in world["tiles"]:
        b = tile_bounds(t["x"], t["y"])
        m = (lamps[:, 0] > b[0] - 3 * POOL) & (lamps[:, 0] < b[2] + 3 * POOL) & (lamps[:, 1] > b[1] - 3 * POOL) & (lamps[:, 1] < b[3] + 3 * POOL)
        if not m.any():
            continue
        img = splat(lamps[m, 0], lamps[m, 1], b, TILE_PX, POOL / (TILE / TILE_PX) * 0.6)
        Image.fromarray((img * 255).astype(np.uint8), "L").save(out / f"{tile_key(t['x'], t['y'])}.png", optimize=True)
        lit.append(tile_key(t["x"], t["y"]))
    f = world["far"]
    fb = (ORIGIN[0] + f["minx"], ORIGIN[1] + f["miny"], ORIGIN[0] + f["minx"] + (f["w"] - 1) * f["step"],
          ORIGIN[1] + f["miny"] + (f["h"] - 1) * f["step"])
    img = splat(lamps[:, 0], lamps[:, 1], fb, FAR_PX, 1.6)
    Image.fromarray((np.clip(img * 1.6, 0, 1) * 255).astype(np.uint8), "L").save(root / "far_lights.png", optimize=True)
    write_json(root / "lights.json", {"tiles": lit, "lamps": len(lamps)})
    print(f"{len(lit)} tiles with lights")


def main():
    island = shape(json.loads((WORK / "island.geojson").read_text())["geometry"])
    lamps = lamp_positions(island)
    R = Rasters()
    g = R.ground_at(lamps[:, 0], lamps[:, 1])
    data = np.stack([lamps[:, 0] - ORIGIN[0], -(lamps[:, 1] - ORIGIN[1]), g], -1).astype("<f4")
    (OUT / "lamps.bin").write_bytes(struct.pack("<I", len(data)) + data.tobytes())
    (OUT / "lamp_walls.json").unlink(missing_ok=True)   # new lamps: build_lamps.py puts the lanterns up again
    print(f"{len(data)} lamps")
    write_light_maps(lamps)


if __name__ == "__main__":
    main()
