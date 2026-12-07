"""Footprints of the buildings for the walker's collisions: client/public/world/collide/<chunk>.json.

From the building catalog written by build_buildings.py (every building, overrides and added ones included, the
hero areas' and the models' too): per 1 km chunk, the outline of each building (simplified to 0.2 m, local x/z,
decimetres) and its top (ground + ridge or eave). The client loads a chunk's file with its buildings."""
import json
from collections import defaultdict

from shapely.geometry import Polygon

from common import CRS, ORIGIN, OUT, WORK


def main():
    cat = json.loads((WORK / "buildings_catalog.json").read_text())
    chunks = defaultdict(list)
    for b in cat:
        ring = Polygon(b["footprint"]).buffer(0).simplify(0.2)
        if ring.is_empty or ring.area < 2:
            continue
        for g in getattr(ring, "geoms", [ring]):
            pts = [v for x, z in g.exterior.coords for v in (round(x * 10), round(z * 10))]
            top = (b.get("ground") or 0) + max(b.get("eave") or 0, b.get("ridge") or 0)
            chunks[f"{b['chunk'][0]}_{b['chunk'][1]}"].append({"p": pts, "t": round(top, 1)})
    # the buildings replaced by contributed models (the Bunker, the church of San Carlo) are not in the catalog:
    # their own outlines, 12 m tall (only the top matters, for jumping), unless the model describes its collisions
    from shapely.affinity import affine_transform
    from shapely.geometry import shape
    from build_buildings import Rasters, merged_footprints
    from overrides import load_models, replaced_buildings
    # (models with their own "collide" shapes need no outline: theirs are exact, steps and passages included)
    own = {r for m in load_models() if m.get("collide") for r in (m.get("replaces") or [])}
    gone = replaced_buildings() - own
    if gone:
        island = shape(json.loads((WORK / "island.geojson").read_text())["geometry"])
        R = Rasters()
        to_local = [1, 0, 0, -1, -ORIGIN[0], ORIGIN[1]]
        for fid, poly, _ in merged_footprints(island):
            if fid not in gone:
                continue
            c = poly.centroid
            g = affine_transform(poly, to_local).buffer(0).simplify(0.2)
            cx, cy = int((c.x - ORIGIN[0]) // 1000), int((c.y - ORIGIN[1]) // 1000)
            top = float(R.ground_at([c.x], [c.y])[0]) + 12
            for part in getattr(g, "geoms", [g]):
                pts = [v for x, z in part.exterior.coords for v in (round(x * 10), round(z * 10))]
                chunks[f"{cx}_{cy}"].append({"p": pts, "t": round(top, 1)})
    out = OUT / "collide"
    out.mkdir(parents=True, exist_ok=True)
    for k, v in chunks.items():
        (out / f"{k}.json").write_text(json.dumps(v, separators=(",", ":")))
    print(f"{sum(len(v) for v in chunks.values())} footprints in {len(chunks)} chunks -> {out}")


if __name__ == "__main__":
    main()
