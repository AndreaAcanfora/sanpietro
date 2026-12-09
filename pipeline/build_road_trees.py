"""No bushes in the middle of the road.

The generated trees (build_details.py) are the peaks of the canopy height model (surface model minus the
buildings'), so a car, a van, a parked truck or an awning over a street can come out as a bush, and the crown of a
roadside tree that leans over the road puts its trunk on the asphalt. This step, run with the models from the
published world alone, looks at the trees whose trunk stands on the road (the masks' asphalt and dirt tracks, the
heroes' carriageways, as build_lamps.py):

- a bush or a small tree (class shrub, or lower than SMALL m) on the road is dropped: there is none there;
- a bigger tree is moved to the nearest place just off the road (MARGIN past the edge, at most MOVE m away, out of
  the buildings), its crown still over the road as in the canopy model; if there is none (a tree in the middle of
  a paved square), it stays if it is tall (TALL m) and green in the orthophoto (GREEN), else it is dropped;
- a bush or small tree standing on a hero area's hard pedestrian surface (pavement, slabs, setts: HARD) is
  dropped too: it is a cafe table, a parked scooter or a shadow peak, not planting. Only the heroes' hard
  surfaces, never the generic paving mask (that would take real trees in planters) and never grass/gravel,
  where shrubs are real; taller trees on those surfaces stay (the square ficus).

The tree files (trees/<chunk>.bin) and their counts in details.json are written again; running the step again
changes nothing.
"""
from __future__ import annotations

import json
import math
import struct
from pathlib import Path

import numpy as np
import shapely
from shapely import STRtree
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

from build_lamps import HEROES, Masks, buildings
from common import OUT, write_json

SMALL = 2.5            # m: lower than this, on the road, it is not a tree
MOVE = 4.0             # m from the road's edge at most, for a tree moved off it
MARGIN = 0.5           # m past the edge
TALL = 5.0             # m, and
GREEN = 30             # excess green (2 G - R - B) of its photo colour at least: a real tree in a square, kept
DIRS = 36
STEP = 0.25
HARD = {"porfido_marciapiede", "cordolo_granito", "granite_slabs", "terrazzo", "terrazzo_pink", "basalt",
        "porphyry_setts", "cubetti", "cubetti_arc", "lastre_solferino", "cobbles", "ciottoli", "fascia_granito",
        "steel_plate", "grata"}   # hero pedestrian surfaces a shrub cannot grow through (not grass/gravel)


def read_chunk(p: Path):
    """trees/<chunk>.bin: uint32 n, n x int16 (x, z in the chunk, ground, height, radius, all dm), n x uint8 (r, g, b,
    class)"""
    b = p.read_bytes()
    n = struct.unpack("<I", b[:4])[0]
    i16 = np.frombuffer(b[4:4 + n * 10], "<i2").reshape(n, 5).copy()
    u8 = np.frombuffer(b[4 + n * 10:4 + n * 14], np.uint8).reshape(n, 4).copy()
    return i16, u8


def write_chunk(p: Path, i16: np.ndarray, u8: np.ndarray):
    p.write_bytes(struct.pack("<I", len(i16)) + i16.astype("<i2").tobytes() + u8.astype(np.uint8).tobytes())


def off_road(x: float, z: float, masks: Masks, blds, tree) -> tuple[float, float] | None:
    """the nearest place just off the road from (x, z), out of the buildings, or None"""
    ang = np.arange(DIRS) * 2 * math.pi / DIRS
    steps = np.arange(1, int((MOVE + MARGIN) / STEP) + 1) * STEP
    px, pz = x + np.cos(ang)[:, None] * steps, z + np.sin(ang)[:, None] * steps
    road = masks.sample(px, pz)[0]
    best = None
    for k in range(DIRS):
        free = ~road[k]
        if not free.any():
            continue
        j = int(np.argmax(free)) + int(round(MARGIN / STEP))
        if j + 2 >= len(steps) or road[k, int(np.argmax(free)):j + 3].any():   # free a little past it too
            continue
        q = (float(px[k, j]), float(pz[k, j]))
        if any(blds[b].contains(Point(q)) for b in tree.query(Point(q))):
            continue
        if best is None or steps[j] < best[0]:
            best = (steps[j], q)
    return best[1] if best else None


def hero_hard(heroes: Path = HEROES):
    """the heroes' hard pedestrian surfaces (HARD materials), as one geometry"""
    import json as _json
    polys = [Polygon(srf["polygon"]).buffer(0) for p in sorted(heroes.glob("*.json")) if heroes.exists()
             for srf in _json.loads(p.read_text()).get("surfaces") or []
             if srf.get("material") in HARD and len(srf.get("polygon") or []) >= 3]
    if not polys:
        return None
    g = unary_union(polys)
    shapely.prepare(g)
    return g


def clear(root: Path = OUT, ground=None, heroes: Path = HEROES) -> dict:
    """the trees off the road; returns counts"""
    det_p = root / "details.json"
    if not det_p.exists() or not (root / "masks").exists():
        print("no trees or no masks: trees not cleared")
        return {}
    det = json.loads(det_p.read_text())
    C = det["chunk"]
    masks = Masks(root, heroes)
    blds = buildings(root)
    tree = STRtree(blds)
    hard = hero_hard(heroes)
    stats = {"trees": 0, "dropped": 0, "moved": 0, "kept": 0, "dropped_pedestrian": 0}
    for t in det.get("trees", []):
        p = root / "trees" / f"{t['x']}_{t['y']}.bin"
        if not p.exists():
            continue
        i16, u8 = read_chunk(p)
        stats["trees"] += len(i16)
        bx, bz = t["x"] * C, -t["y"] * C                # the chunk's corner, local x, z
        x, z = bx + i16[:, 0] / 10, bz + i16[:, 1] / 10
        on = masks.sample(x, z)[0]
        keep = np.ones(len(i16), bool)
        if hard is not None:      # shrubs/small trees on hero hard pedestrian surfaces, off the road
            ped = shapely.contains_xy(hard, x, z) & ~on & ((u8[:, 3] == 0) | (i16[:, 3] / 10 < SMALL))
            if ped.any():
                keep[ped] = False
                stats["dropped_pedestrian"] += int(ped.sum())
        if not on.any():
            if not keep.all():
                stats["dropped"] += int((~keep).sum())
                write_chunk(p, i16[keep], u8[keep])
                t["n"] = int(keep.sum())
            continue
        for i in np.nonzero(on)[0]:
            if u8[i, 3] == 0 or i16[i, 3] / 10 < SMALL:
                keep[i] = False
                continue
            q = off_road(float(x[i]), float(z[i]), masks, blds, tree)
            if q is None:
                if i16[i, 3] / 10 >= TALL and 2 * int(u8[i, 1]) - int(u8[i, 0]) - int(u8[i, 2]) >= GREEN:
                    stats["kept"] += 1
                else:
                    keep[i] = False
                continue
            qx, qz = round((q[0] - bx) * 10), round((q[1] - bz) * 10)
            if masks.sample(np.array([bx + qx / 10]), np.array([bz + qz / 10]))[0][0]:   # back on it, to the dm
                keep[i] = False
                continue
            i16[i, 0], i16[i, 1] = qx, qz
            g = ground(*q) if ground else None
            if g is not None:
                i16[i, 2] = round(g * 10)
            stats["moved"] += 1
        stats["dropped"] += int((~keep).sum())
        write_chunk(p, i16[keep], u8[keep])
        t["n"] = int(keep.sum())
    write_json(det_p, det)
    return stats


def main(root: Path = OUT, ground=None, heroes: Path = HEROES) -> dict:
    if ground is None:
        from build_models import ground_from_tiles
        ground = lambda x, z: ground_from_tiles(x, z, root)   # noqa: E731
    stats = clear(root, ground, heroes)
    if stats:
        print(f"trees: {stats['trees']}, on the road: {stats['dropped']} dropped, {stats['moved']} moved off it, "
              f"{stats['kept']} kept (in a square), {stats['dropped_pedestrian']} shrubs off hero pavements")
    return stats


if __name__ == "__main__":
    main()
