"""Shared settings for the San Pietro data pipeline.

All geometry is in UTM zone 32N metres (EPSG:32632). The regional sources use
RDN2008 / UTM 32N (EPSG:7791) or WGS84 / UTM 32N: the difference is a few
centimetres, so the pipeline treats them as the same grid.
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
RAW = DATA / "raw"
WORK = DATA / "work"
OUT = ROOT / "client" / "public" / "world"

CRS = "EPSG:32632"
# OSM relation of the island ("San Pé/San Pietro")
ISLAND_RELATION = 14345494
# WGS84 bounding box around the island (south, west, north, east) with a margin
BBOX_LL = (39.085, 8.210, 39.195, 8.325)

# World origin and tile grid, in UTM metres. The origin is a round point near
# the middle of the island; tiles are TILE x TILE metres, aligned on the origin.
ORIGIN = (436750.0, 4332500.0)
TILE = 250.0

USER_AGENT = "sanpietro-pipeline/0.1"

for d in (RAW, WORK):
    d.mkdir(parents=True, exist_ok=True)


def http_get(url: str, *, params=None, data=None, timeout=180, tries=4) -> bytes:
    """GET (or POST when data is given) with retries and backoff."""
    last = None
    for i in range(tries):
        try:
            if data is not None:
                r = requests.post(url, data=data, timeout=timeout, headers={"User-Agent": USER_AGENT})
            else:
                r = requests.get(url, params=params, timeout=timeout, headers={"User-Agent": USER_AGENT})
            r.raise_for_status()
            return r.content
        except requests.RequestException as e:  # pragma: no cover - network
            last = e
            time.sleep(2 ** i * 2)
    raise RuntimeError(f"download failed: {url}: {last}")


def cached(path: Path, fetch) -> Path:
    """Run fetch() -> bytes only if path does not exist yet."""
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + ".part")
        tmp.write_bytes(fetch())
        tmp.replace(path)
    return path


def tile_key(ix: int, iy: int) -> str:
    return f"{ix}_{iy}"


def tile_bounds(ix: int, iy: int) -> tuple[float, float, float, float]:
    """(minx, miny, maxx, maxy) in UTM metres of tile (ix, iy)."""
    x0 = ORIGIN[0] + ix * TILE
    y0 = ORIGIN[1] + iy * TILE
    return (x0, y0, x0 + TILE, y0 + TILE)


def write_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(",", ":")))
