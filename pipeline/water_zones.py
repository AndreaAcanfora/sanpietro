"""Water tint zones for the client: the exact perimeters of the two harbour basins of
Carloforte and of the salt pans, written to client/src/water-zones.ts.

Sources (open data only, as everywhere in the pipeline):
- OpenStreetMap (ODbL): the island relation (natural=coastline, which follows the quays
  and breakwaters metre by metre), man_made=pier areas, and the landuse=salt_pond
  multipolygon "Saline di Carloforte" (relation 14353731).
- The harbour basins are the water enclosed by that coastline: the sea in a box around
  the port minus the island and the piers, cut at the two harbour mouths. A mouth is the
  segment between two breakwater tips; the tips below are approximate seeds snapped to
  the nearest coastline vertex, so the closing line always lands on the real structures.
- The salt pans are the salt_pond multipolygon itself (outer rings minus inner islets).

Polygons are simplified with a 1 m tolerance (harbours) / 1.5 m (salt pans), so every
boundary stays within that distance of the surveyed line. Coordinates are local metres
(x east, z south, relative to ORIGIN), rounded to 0.1 m.

Run:  python3 pipeline/water_zones.py     (downloads the OSM extracts if not cached)
The output file is generated: do not hand-edit it, change this script and re-run.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import linemerge, polygonize, unary_union

from common import CRS, ISLAND_RELATION, ORIGIN, RAW, ROOT, cached, http_get

OVERPASS = "https://overpass-api.de/api/interpreter"
# Carloforte and the salt pans (south, west, north, east), the only area the zones cover
TOWN_BBOX = "39.125,8.275,39.170,8.330"
OUT_TS = ROOT / "client" / "src" / "water-zones.ts"

# harbour mouths: approximate breakwater-tip seeds (local metres), snapped to the
# coastline; and a seed point well inside each basin
MOUTHS = {
    "north": ((3797, -943), (3793, -836)),    # east breakwater tip to the spur on the long breakwater
    "south": ((4214, -674), (4242, -516)),    # long breakwater tip to the south breakwater tip
}
SEEDS = {"north": (3680, -980), "south": (3750, -400)}
HARBOUR_TOL = 1.0     # simplification tolerance, metres
SALT_TOL = 1.5
# The game terrain (LiDAR/DBGT quays) leaves small water pockets a few metres landward of
# the OSM coastline, between quay structures. The basins are dilated this far into the land
# to cover them, then cut back on the sea side of every breakwater (below) so nothing
# spills outside the structures; the salt pans get a smaller dilation for the same reason.
HARBOUR_DILATE = 5.0
SALT_DILATE = 3.0
# breakwater segments (root seed, tip seed, a point in the open sea beyond them): the
# dilation is cut away on the sea side of each segment
BREAKWATERS = {
    "north": [((3734, -1236), (3797, -943), (3950, -1050))],   # east breakwater of the north basin
    "south": [((3800, -845), (4214, -674), (4050, -900)),      # long breakwater, sea to the north
              ((3920, 20), (4242, -516), (4400, -300))],       # south breakwater, sea to the east
}

to_utm = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)


def local(geometry) -> list[tuple[float, float]]:
    """OSM geometry (list of {lat, lon}) to local metres (x east, z south)."""
    xs, ys = to_utm.transform([p["lon"] for p in geometry], [p["lat"] for p in geometry])
    return [(x - ORIGIN[0], -(y - ORIGIN[1])) for x, y in zip(xs, ys)]


def fetch_osm() -> tuple[dict, dict]:
    island = cached(RAW / "osm_island.json", lambda: http_get(
        OVERPASS, data={"data": f"[out:json][timeout:200];relation({ISLAND_RELATION});out geom;"},
        timeout=300))
    features = cached(RAW / "osm_water_features.json", lambda: http_get(
        OVERPASS, data={"data": f"""[out:json][timeout:120];
        (
          way["landuse"]({TOWN_BBOX}); way["natural"]({TOWN_BBOX}); relation["natural"]({TOWN_BBOX});
          way["man_made"]({TOWN_BBOX}); way["waterway"]({TOWN_BBOX}); relation["landuse"]({TOWN_BBOX});
        );
        out geom;"""}, timeout=300))
    return json.loads(island.read_text()), json.loads(features.read_text())


def island_polygon(osm_island: dict) -> Polygon:
    """The island outline in local metres (same construction as mosaic.island_polygon)."""
    rel = osm_island["elements"][0]
    lines = [LineString(local(m["geometry"])) for m in rel["members"]
             if m["type"] == "way" and m["role"] in ("outer", "")]
    polys = list(polygonize(linemerge(unary_union(lines))))
    return max(polys, key=lambda p: p.area)


def snap(coast: list[tuple[float, float]], seed: tuple[float, float]) -> tuple[float, float]:
    """Nearest coastline vertex to a seed; the seeds are only ever a few metres off."""
    p = min(coast, key=lambda c: (c[0] - seed[0]) ** 2 + (c[1] - seed[1]) ** 2)
    d = math.hypot(p[0] - seed[0], p[1] - seed[1])
    if d > 30:
        raise ValueError(f"mouth seed {seed} is {d:.0f} m from the coastline: OSM changed?")
    return p


def harbour_basins(island: Polygon, features: dict) -> tuple[dict[str, Polygon], dict[str, tuple]]:
    piers = [Polygon(local(e["geometry"])).buffer(0) for e in features["elements"]
             if e["type"] == "way" and e.get("tags", {}).get("man_made") == "pier" and "geometry" in e]
    land = unary_union([island, *piers])
    water = box(3300, -1500, 4500, 300).difference(land)
    coast = list(island.exterior.coords)
    basins, mouths = {}, {}
    for name, (a, b) in MOUTHS.items():
        a, b = snap(coast, a), snap(coast, b)
        mouths[name] = (a, b)
        # cut the sea at the mouth: the closing segment extended into the structures
        # at both ends, as a half-metre slit, then keep the part holding the seed
        dx, dz = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dz)
        ux, uz = dx / length, dz / length
        cut = LineString([(a[0] - 80 * ux, a[1] - 80 * uz), (b[0] + 80 * ux, b[1] + 80 * uz)])
        parts = water.difference(cut.buffer(0.5))
        geoms = list(parts.geoms) if parts.geom_type == "MultiPolygon" else [parts]
        inside = [g for g in geoms if g.contains(Point(SEEDS[name]))]
        if len(inside) != 1:
            raise ValueError(f"{name} basin: {len(inside)} parts contain the seed {SEEDS[name]}")
        basins[name] = inside[0]
    # dilate into the land to cover the quay pockets, cut back seaward of the breakwaters
    for name, basin in basins.items():
        dilated = basin.buffer(HARBOUR_DILATE)
        for root, tip, sea in BREAKWATERS[name]:
            root, tip = snap(coast, root), snap(coast, tip)
            dx, dz = tip[0] - root[0], tip[1] - root[1]
            length = math.hypot(dx, dz)
            # unit normal pointing to the sea side
            nx, nz = -dz / length, dx / length
            if (sea[0] - root[0]) * nx + (sea[1] - root[1]) * nz < 0:
                nx, nz = -nx, -nz
            seaward = Polygon([root, tip,
                               (tip[0] + 500 * nx, tip[1] + 500 * nz),
                               (root[0] + 500 * nx, root[1] + 500 * nz)])
            dilated = dilated.difference(seaward)
        basins[name] = dilated.simplify(HARBOUR_TOL, preserve_topology=True)
    return basins, mouths


def salt_pans(features: dict) -> list[Polygon]:
    rel = next(e for e in features["elements"]
               if e["type"] == "relation" and e.get("tags", {}).get("landuse") == "salt_pond")
    outers = [LineString(local(m["geometry"])) for m in rel["members"] if m.get("role") == "outer"]
    inners = [Polygon(local(m["geometry"])).buffer(0) for m in rel["members"] if m.get("role") == "inner"]
    polys = list(polygonize(linemerge(unary_union(outers))))
    salt = unary_union(polys).difference(unary_union(inners)) if inners else unary_union(polys)
    geoms = list(salt.geoms) if salt.geom_type == "MultiPolygon" else [salt]
    return [g.simplify(SALT_TOL, preserve_topology=True)
            for g in sorted(geoms, key=lambda g: -g.area)]


def ring_ts(coords) -> str:
    pts = [(round(x, 1), round(z, 1)) for x, z in coords]
    if pts[0] == pts[-1]:
        pts.pop()
    return "[" + ",".join(f"[{x},{z}]" for x, z in pts) + "]"


def polygon_ts(poly: Polygon) -> str:
    holes = ",".join(ring_ts(h.coords) for h in poly.interiors)
    return "{outer:" + ring_ts(poly.exterior.coords) + ",holes:[" + holes + "]}"


def main() -> None:
    osm_island, features = fetch_osm()
    island = island_polygon(osm_island)
    basins, mouths = harbour_basins(island, features)
    salt = salt_pans(features)
    # neither dilation may tint the other's water where the lagoon meets the marina
    salt_union = unary_union(salt)
    harbour_union = unary_union(list(basins.values()))
    basins = {name: basin.difference(salt_union).simplify(HARBOUR_TOL, preserve_topology=True)
              for name, basin in basins.items()}
    salt = [p.buffer(SALT_DILATE).difference(harbour_union).simplify(SALT_TOL, preserve_topology=True)
            for p in salt]
    harbour = [basins["north"], basins["south"]]
    mouth_list = [mouths["north"], mouths["south"]]
    for name, poly in [("harbour north", basins["north"]), ("harbour south", basins["south"])] + \
                      [(f"salt {i}", p) for i, p in enumerate(salt)]:
        print(f"{name}: area {poly.area:,.0f} m2, bounds {[round(v) for v in poly.bounds]}, "
              f"ring {len(poly.exterior.coords)} pts, holes {len(poly.interiors)}")
    print("mouths:", {k: [(round(x, 1), round(z, 1)) for x, z in v] for k, v in mouths.items()})
    ts = f"""/**
 * GENERATED by pipeline/water_zones.py from OpenStreetMap data (ODbL) - do not hand-edit.
 *
 * The exact perimeters of the water that is not open sea, in local metres (x east, z south):
 * the two harbour basins of Carloforte enclosed by the OSM coastline (quays and breakwaters)
 * and cut at their mouths, and the Saline di Carloforte salt_pond multipolygon. Simplified
 * to {HARBOUR_TOL} m (harbours) / {SALT_TOL} m (salt pans) of the surveyed lines. HARBOUR_MOUTHS
 * are the closing segments between the breakwater tips, where the tint feathers out to sea.
 */
export type Ring = [number, number][];
export interface ZonePolygon {{ outer: Ring; holes: Ring[] }}

export const HARBOUR_POLYGONS: ZonePolygon[] = [
{chr(10).join('  ' + polygon_ts(p) + ',' for p in harbour)}
];
export const HARBOUR_MOUTHS: [[number, number], [number, number]][] = [
{chr(10).join(f'  [[{a[0]:.1f},{a[1]:.1f}],[{b[0]:.1f},{b[1]:.1f}]],' for a, b in mouth_list)}
];
export const SALT_POLYGONS: ZonePolygon[] = [
{chr(10).join('  ' + polygon_ts(p) + ',' for p in salt)}
];
"""
    OUT_TS.write_text(ts)
    print(f"wrote {OUT_TS} ({len(ts) / 1024:.0f} KiB)")


if __name__ == "__main__":
    main()
