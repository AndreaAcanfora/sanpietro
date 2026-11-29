"""Step 5: places.json for the teleport menu: named buildings plus named beaches, coves,
capes, viewpoints and historic sites from OpenStreetMap."""
from __future__ import annotations

import json

import numpy as np
from pyproj import Transformer
from shapely.geometry import Point, shape

from common import CRS, ORIGIN, OUT, RAW, WORK, write_json

KINDS = {
    ("natural", "beach"): "spiaggia", ("natural", "bay"): "cala", ("natural", "cape"): "capo",
    ("natural", "peak"): "cima", ("man_made", "lighthouse"): "faro", ("tourism", "viewpoint"): "panorama",
    ("leisure", "marina"): "porto", ("natural", "cliff"): "scogliera", ("tourism", "attraction"): "attrazione",
    ("natural", "cave_entrance"): "grotta", ("place", "town"): "paese", ("place", "village"): "paese",
    ("place", "hamlet"): "località", ("place", "locality"): "località", ("place", "islet"): "isolotto",
    ("place", "isolated_dwelling"): "località",
}


def main():
    island = shape(json.loads((WORK / "island.geojson").read_text())["geometry"]).buffer(600)
    to_utm = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)
    places = {p["name"]: {**p, "kind": "edificio"} for p in json.loads((WORK / "places_buildings.json").read_text())}
    elements = json.loads((RAW / "osm_features.json").read_text())["elements"]
    elements += json.loads((RAW / "osm_places.json").read_text())["elements"]
    for e in elements:
        t = e.get("tags", {})
        name = t.get("name")
        if t.get("man_made") == "lighthouse" and not name:
            name = "Faro"
        if not name or "building" in t:
            continue
        kind = next((v for (k, val), v in KINDS.items() if t.get(k) == val), None)
        if kind is None and "historic" in t:
            kind = "storico"
        if kind is None:
            continue
        if e["type"] == "node":
            lon, lat = e["lon"], e["lat"]
        else:
            g = e.get("geometry") or [p for m in e.get("members", []) for p in (m.get("geometry") or [])]
            if not g:
                continue
            lon, lat = float(np.mean([p["lon"] for p in g])), float(np.mean([p["lat"] for p in g]))
        x, y = to_utm.transform(lon, lat)
        if not island.contains(Point(x, y)):
            continue
        places.setdefault(name, {"name": name, "x": round(x - ORIGIN[0], 1), "z": round(-(y - ORIGIN[1]), 1),
                                 "y": 0, "kind": kind})
    out = sorted(places.values(), key=lambda p: (p["kind"] == "edificio", p["name"]))
    write_json(OUT / "places.json", out)
    print(f"{len(out)} places", {k: sum(p['kind'] == k for p in out) for k in set(p['kind'] for p in out)})


if __name__ == "__main__":
    main()
