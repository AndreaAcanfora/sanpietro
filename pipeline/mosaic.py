"""Step 2: island outline + LiDAR mosaics (DTM, DSM, building DSM) as GeoTIFF in data/work."""
from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path

import numpy as np
import rasterio
from rasterio.merge import merge
from rasterio.transform import from_origin
from pyproj import Transformer
from shapely.geometry import LineString, mapping, shape
from shapely.ops import linemerge, polygonize, unary_union

from common import CRS, RAW, WORK

NODATA = -9999.0


def island_polygon():
    rel = json.loads((RAW / "osm_island.json").read_text())["elements"][0]
    to_utm = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)
    lines = []
    for m in rel["members"]:
        if m["type"] == "way" and m["role"] in ("outer", ""):
            xs, ys = to_utm.transform([p["lon"] for p in m["geometry"]], [p["lat"] for p in m["geometry"]])
            lines.append(LineString(zip(xs, ys)))
    polys = list(polygonize(linemerge(unary_union(lines))))
    return max(polys, key=lambda p: p.area)


def sheet_tif(path: Path, kind: str) -> Path:
    """Convert one ZIP'd ASCII grid sheet to a compressed GeoTIFF on disk (cached)."""
    out = WORK / "sheets" / kind / (path.stem + ".tif")
    if out.exists():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path) as z:
        name = [n for n in z.namelist() if n.upper().endswith(".ASC")][0]
        data = z.read(name)
    with rasterio.io.MemoryFile(data, ext=".asc") as mem, mem.open() as src:
        a = src.read(1).astype("float32")
        prof = dict(driver="GTiff", height=src.height, width=src.width, count=1, dtype="float32", crs=CRS,
                    transform=src.transform, nodata=NODATA, compress="deflate", tiled=True)
        with rasterio.open(out, "w", **prof) as dst:
            dst.write(a, 1)
    return out


def build_mosaic(kind: str, bounds) -> Path:
    out = WORK / f"{kind}.tif"
    if out.exists():
        return out
    sheets = [sheet_tif(p, kind) for p in sorted((RAW / "lidar" / kind).glob("*.zip"))]
    # merge() streams window by window when given dst_path
    merge(sheets, bounds=bounds, res=1.0, nodata=NODATA, method="first", dst_path=out,
          dst_kwds=dict(compress="deflate", tiled=True, predictor=3, dtype="float32"), mem_limit=256)
    return out


if __name__ == "__main__":
    isl = island_polygon()
    (WORK / "island.geojson").write_text(json.dumps({"type": "Feature", "properties": {}, "geometry": mapping(isl)}))
    print(f"island area {isl.area / 1e6:.2f} km2, bounds {[round(v) for v in isl.bounds]}")
    minx, miny, maxx, maxy = isl.bounds
    b = (np.floor(minx / 10) * 10 - 200, np.floor(miny / 10) * 10 - 200, np.ceil(maxx / 10) * 10 + 200, np.ceil(maxy / 10) * 10 + 200)
    for kind in ("dtm", "dsm", "dsm_buildings"):
        p = build_mosaic(kind, b)
        with rasterio.open(p) as r:
            a = r.read(1)
            print(kind, r.width, r.height, f"valid {np.mean(a != NODATA):.2%}", np.nanmax(a))
    # coverage of the island by the DTM
    from rasterio.features import geometry_mask
    with rasterio.open(WORK / "dtm.tif") as r:
        a = r.read(1)
        inside = ~geometry_mask([mapping(isl)], out_shape=a.shape, transform=r.transform)
        print(f"island pixels covered by DTM: {np.mean(a[inside] != NODATA):.2%}")
