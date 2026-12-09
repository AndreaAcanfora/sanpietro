"""San Pietro 1:1 contribution server (MCP, stdio).

Lets a developer working with Claude improve the island from open photos: find reference
photos around a building, look at them, correct the generated building (colours, heights,
roof), export the surroundings to model a building in Blender, register the model, rebuild
the area and compare a screenshot taken from the photo's viewpoint.

Run by Claude Code through the repository's .mcp.json. Optional environment:
  MAPILLARY_TOKEN   a free Mapillary client token (mapillary.com/dashboard/developers)
"""
from __future__ import annotations

import hashlib
import io
import json
import math
import os
import re
import shutil
import socket
import subprocess
import sys
import time
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))

import numpy as np  # noqa: E402
import requests  # noqa: E402
from PIL import Image as PILImage, ImageOps  # noqa: E402
from pyproj import Transformer  # noqa: E402
from mcp.server.mcpserver import Image, MCPServer  # noqa: E402

from common import ORIGIN, OUT, WORK  # noqa: E402
import overrides as ov  # noqa: E402

UA = {"User-Agent": "sanpietro-contrib/0.1 (https://github.com/AndreaAcanfora/sanpietro)"}

# MAPILLARY_TOKEN from the environment, or from ~/.config/sanpietro/mapillary.env (never from the repository)
_env_file = Path.home() / ".config" / "sanpietro" / "mapillary.env"
if not os.environ.get("MAPILLARY_TOKEN") and _env_file.exists():
    for _line in _env_file.read_text().splitlines():
        if _line.startswith("MAPILLARY_TOKEN="):
            os.environ["MAPILLARY_TOKEN"] = _line.split("=", 1)[1].strip().strip("'\"")
PHOTO_CACHE = ROOT / "data" / "photos"
CONTEXT_DIR = ROOT / "data" / "context"
CATALOG = WORK / "buildings_catalog.json"
PREVIEW_PORT = int(os.environ.get("SANPIETRO_PREVIEW_PORT", "5190"))
_to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32632", always_xy=True)
_to_ll = Transformer.from_crs("EPSG:32632", "EPSG:4326", always_xy=True)

INSTRUCTIONS = """Tools to improve the 1:1 model of Isola di San Pietro (Carloforte) from open photos.

Coordinates: local metres, x = east, z = south (north is -z), relative to the world origin;
every tool also accepts lat/lon. Building ids look like osmw123456 or EDIFC_79429.

Typical loop for one building:
1. find_places / buildings_near -> pick a building id
2. photos_for_building -> get_photo to look at the best ones
3. set_building with the colours, heights or roof you can see, citing the photo ids
4. rebuild -> screenshot(from_photo=...) to compare with the photo; iterate
5. check_contribution before opening a pull request

For a landmark: export_context gives a GLB of the surroundings to model in Blender (with the
Blender MCP if available); add_model registers the finished GLB (it can replace buildings).

Licence rules: only open sources (Wikimedia Commons, Mapillary, Panoramax, contributors' own
photos, on-site survey). Never use Google Maps / Street View / Earth, Apple or Bing imagery:
their terms forbid deriving models. Own photos are shared as CC BY-SA 4.0; avoid faces and
number plates."""

server = MCPServer("sanpietro", instructions=INSTRUCTIONS, version="0.1.0")


# ----------------------------------------------------------------------------- coordinates

def to_local(lat: float, lon: float) -> tuple[float, float]:
    x, y = _to_utm.transform(lon, lat)
    return round(x - ORIGIN[0], 2), round(-(y - ORIGIN[1]), 2)


def to_latlon(x: float, z: float) -> tuple[float, float]:
    lon, lat = _to_ll.transform(ORIGIN[0] + x, ORIGIN[1] - z)
    return round(lat, 7), round(lon, 7)


def resolve_point(x: float | None, z: float | None, lat: float | None, lon: float | None) -> tuple[float, float]:
    if x is not None and z is not None:
        return float(x), float(z)
    if lat is not None and lon is not None:
        return to_local(lat, lon)
    raise ValueError("give either x and z (local metres) or lat and lon")


def bearing(dx: float, dz: float) -> float:
    """Compass bearing in degrees of a local direction (x east, z south)."""
    return (math.degrees(math.atan2(dx, -dz)) + 360) % 360


def compass(deg: float) -> str:
    return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][int((deg + 22.5) // 45) % 8]


# ----------------------------------------------------------------------------- world data

_catalog: dict = {"mtime": 0, "items": {}}


def catalog() -> dict[str, dict]:
    if not CATALOG.exists():
        raise RuntimeError("the buildings need the full world data: run `make venv world` in the repository (about 15 min); "
                           "`make world-release` is enough for models, photos and screenshots")
    m = CATALOG.stat().st_mtime
    if m != _catalog["mtime"]:
        _catalog["items"] = {b["id"]: b for b in json.loads(CATALOG.read_text())}
        _catalog["mtime"] = m
    return _catalog["items"]


def building_or_error(building_id: str) -> dict:
    b = catalog().get(building_id)
    if not b:
        raise ValueError(f"unknown building id {building_id!r}: use buildings_near or find_places")
    return b


def facades(b: dict) -> list[dict]:
    """Walls of the footprint with their outward compass direction (footprint ring is CCW in UTM)."""
    pts = b["footprint"]
    # orientation of the ring in the (x, z) plane: with area2 > 0, (dz, -dx) points outside
    area2 = sum(pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1] for i in range(len(pts) - 1))
    out = []
    for i in range(len(pts) - 1):
        (ax, az), (bx, bz) = pts[i], pts[i + 1]
        L = math.hypot(bx - ax, bz - az)
        if L < 1.5:
            continue
        nx, nz = (bz - az) / L, -(bx - ax) / L
        if area2 < 0:  # flip so that (nx, nz) points outside
            nx, nz = -nx, -nz
        d = bearing(nx, nz)
        out.append({"edge": i, "from": [ax, az], "to": [bx, bz], "length_m": round(L, 1),
                    "faces": compass(d), "faces_deg": round(d)})
    return out


# ----------------------------------------------------------------------------- photos

def _cache_key(photo_id: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", photo_id)[:120] + "_" + hashlib.md5(photo_id.encode()).hexdigest()[:8]


def _strip_html(s: str) -> str:
    return re.sub(r"<[^>]+>", "", s or "").strip()


def _date(text: str) -> str | None:
    """ISO date, or at least the year, from Commons' free-text dates."""
    t = _strip_html(text)
    m = re.search(r"(\d{4})[-:](\d{2})[-:](\d{2})", t)
    if m:
        return "-".join(m.groups())
    m = re.search(r"(19|20)\d{2}", t)
    return m.group(0) if m else None


def commons_search(lat: float, lon: float, radius: float) -> list[dict]:
    api = "https://commons.wikimedia.org/w/api.php"
    geo = requests.get(api, headers=UA, timeout=40, params={
        "action": "query", "list": "geosearch", "gscoord": f"{lat}|{lon}", "gsradius": int(min(max(radius, 10), 10000)),
        "gslimit": 50, "gsnamespace": 6, "format": "json"}).json()
    hits = {g["title"]: g for g in (geo.get("query") or {}).get("geosearch", [])}
    if not hits:
        return []
    info = requests.get(api, headers=UA, timeout=40, params={
        "action": "query", "titles": "|".join(hits), "prop": "imageinfo", "iiprop": "url|extmetadata",
        "iiurlwidth": 1600, "format": "json"}).json()
    out = []
    for p in (info.get("query") or {}).get("pages", {}).values():
        if "imageinfo" not in p or p["title"] not in hits:
            continue
        ii = p["imageinfo"][0]
        m = ii.get("extmetadata", {})
        g = hits[p["title"]]
        heading = m.get("GPSImgDirection", {}).get("value")
        try:
            heading = float(heading) if heading not in (None, "") else None
        except ValueError:
            heading = None
        out.append({"id": "commons:" + p["title"], "source": "Wikimedia Commons", "lat": g["lat"], "lon": g["lon"],
                    "heading": heading, "date": _date(m.get("DateTimeOriginal", {}).get("value", "")),
                    "author": _strip_html(m.get("Artist", {}).get("value", "")), "license": m.get("LicenseShortName", {}).get("value"),
                    "title": _strip_html(m.get("ImageDescription", {}).get("value", ""))[:160] or p["title"][5:],
                    "page": ii.get("descriptionurl"), "url": ii.get("thumburl") or ii.get("url")})
    return out


def panoramax_search(lat: float, lon: float, radius: float) -> list[dict]:
    d = radius / 111000
    r = requests.get("https://api.panoramax.xyz/api/search", headers=UA, timeout=40, params={
        "bbox": f"{lon - d / math.cos(math.radians(lat))},{lat - d},{lon + d / math.cos(math.radians(lat))},{lat + d}",
        "limit": 100})
    out = []
    for f in r.json().get("features", []):
        p = f["properties"]
        assets = f.get("assets", {})
        out.append({"id": "panoramax:" + f["id"], "source": "Panoramax", "lat": f["geometry"]["coordinates"][1],
                    "lon": f["geometry"]["coordinates"][0], "heading": p.get("view:azimuth"), "date": (p.get("datetime") or "")[:10],
                    "author": (p.get("geovisio:producer") or ""), "license": p.get("license"), "title": "Panoramax picture",
                    "page": f"https://api.panoramax.xyz/#focus=pic&pic={f['id']}",
                    "url": (assets.get("sd") or assets.get("hd") or assets.get("thumb") or {}).get("href"),
                    "urls": [a.get("href") for k in ("sd", "hd", "thumb") if (a := assets.get(k))]})
    return out


def mapillary_search(lat: float, lon: float, radius: float) -> list[dict]:
    token = os.environ.get("MAPILLARY_TOKEN")
    if not token:
        return []
    d = radius / 111000
    dl = d / math.cos(math.radians(lat))
    r = requests.get("https://graph.mapillary.com/images", headers=UA, timeout=40, params={
        "access_token": token, "bbox": f"{lon - dl},{lat - d},{lon + dl},{lat + d}", "limit": 100,
        "fields": "id,computed_geometry,geometry,compass_angle,computed_compass_angle,captured_at,creator,thumb_2048_url,is_pano"})
    out = []
    for im in r.json().get("data", []):
        g = (im.get("computed_geometry") or im.get("geometry") or {}).get("coordinates", [None, None])
        out.append({"id": f"mapillary:{im['id']}", "source": "Mapillary", "lat": g[1], "lon": g[0],
                    "heading": im.get("computed_compass_angle", im.get("compass_angle")),
                    "date": time.strftime("%Y-%m-%d", time.gmtime(im["captured_at"] / 1000)) if im.get("captured_at") else None,
                    "author": (im.get("creator") or {}).get("username", ""), "license": "CC BY-SA 4.0",
                    "title": "360° panorama" if im.get("is_pano") else "Mapillary picture",
                    "page": f"https://www.mapillary.com/app/?pKey={im['id']}", "url": im.get("thumb_2048_url")})
    return out


def own_photos() -> list[dict]:
    out = []
    for p in sorted(ov.OWN_PHOTOS.glob("*.json")):
        m = json.loads(p.read_text())
        out.append({**m, "id": f"own:{p.stem}", "source": "own photo", "url": str(ov.OWN_PHOTOS / f"{p.stem}.jpg")})
    return out


def all_photos(lat: float, lon: float, radius: float, sources: list[str]) -> tuple[list[dict], list[str]]:
    found, notes = [], []
    funcs = {"commons": commons_search, "panoramax": panoramax_search, "mapillary": mapillary_search}
    for s in sources:
        if s == "own":
            found += [p for p in own_photos() if p.get("lat") is not None]
            continue
        if s == "mapillary" and not os.environ.get("MAPILLARY_TOKEN"):
            notes.append("mapillary skipped: set MAPILLARY_TOKEN (free client token from mapillary.com/dashboard/developers)")
            continue
        try:
            found += funcs[s](lat, lon, radius)
        except Exception as e:  # noqa: BLE001
            notes.append(f"{s}: {e}")
    for p in found:
        if p.get("lat") is not None:
            px, pz = to_local(p["lat"], p["lon"])
            p["x"], p["z"] = px, pz
    for p in found:  # remember metadata for get_photo
        PHOTO_CACHE.mkdir(parents=True, exist_ok=True)
        (PHOTO_CACHE / (_cache_key(p["id"]) + ".json")).write_text(json.dumps(p))
    return found, notes


def photo_meta(photo_id: str) -> dict:
    p = PHOTO_CACHE / (_cache_key(photo_id) + ".json")
    if p.exists():
        return json.loads(p.read_text())
    if photo_id.startswith("own:"):
        return {**json.loads((ov.OWN_PHOTOS / (photo_id[4:] + ".json")).read_text()), "id": photo_id,
                "url": str(ov.OWN_PHOTOS / (photo_id[4:] + ".jpg"))}
    if photo_id.startswith("commons:"):
        r = requests.get("https://commons.wikimedia.org/w/api.php", headers=UA, timeout=40, params={
            "action": "query", "titles": photo_id[8:], "prop": "imageinfo|coordinates", "iiprop": "url|extmetadata",
            "iiurlwidth": 1600, "format": "json"}).json()
        page = next(iter(r["query"]["pages"].values()))
        ii = page["imageinfo"][0]
        m = ii.get("extmetadata", {})
        c = (page.get("coordinates") or [{}])[0]
        return {"id": photo_id, "lat": c.get("lat"), "lon": c.get("lon"), "author": _strip_html(m.get("Artist", {}).get("value", "")),
                "license": m.get("LicenseShortName", {}).get("value"), "page": ii.get("descriptionurl"),
                "url": ii.get("thumburl") or ii.get("url")}
    if photo_id.startswith("mapillary:") and os.environ.get("MAPILLARY_TOKEN"):
        im = requests.get(f"https://graph.mapillary.com/{photo_id[10:]}", headers=UA, timeout=40, params={
            "access_token": os.environ["MAPILLARY_TOKEN"],
            "fields": "id,computed_geometry,compass_angle,captured_at,creator,thumb_2048_url"}).json()
        g = (im.get("computed_geometry") or {}).get("coordinates", [None, None])
        return {"id": photo_id, "lat": g[1], "lon": g[0], "heading": im.get("compass_angle"), "license": "CC BY-SA 4.0",
                "author": (im.get("creator") or {}).get("username", ""), "url": im.get("thumb_2048_url"),
                "page": f"https://www.mapillary.com/app/?pKey={photo_id[10:]}"}
    raise ValueError(f"unknown photo {photo_id!r}: search for it first (search_photos / photos_for_building)")


def photo_bytes(meta: dict) -> bytes:
    cache = PHOTO_CACHE / (_cache_key(meta["id"]) + ".jpg")
    if cache.exists():
        return cache.read_bytes()
    if meta["id"].startswith("own:"):
        return Path(meta["url"]).read_bytes()
    last = None
    for url in [meta.get("url")] + list(meta.get("urls") or []):
        if not url:
            continue
        try:
            r = requests.get(url, headers=UA, timeout=90)
            r.raise_for_status()
            PILImage.open(io.BytesIO(r.content)).verify()
            cache.write_bytes(r.content)
            return r.content
        except Exception as e:  # noqa: BLE001
            last = e
    raise RuntimeError(f"could not download {meta['id']}: {last}")


def attribution(m: dict) -> str:
    return f"{m.get('id')} — {m.get('author') or 'unknown author'}, {m.get('license') or 'licence unknown'}, {m.get('page') or ''}".strip()


# ----------------------------------------------------------------------------- tools: world

@server.tool()
def world_status() -> dict:
    """Is the world data built, how many community corrections and models exist, which photo sources are available."""
    built = CATALOG.exists() and (OUT / "world.json").exists()
    downloaded = not built and (OUT / "world.json").exists()
    return {
        "world_built": built,
        "world_downloaded": downloaded,
        "how_to_build": None if built else (
            "the published world is here: models, photos, places and screenshots work; building corrections and hero "
            "areas need `make world` (~500 MB of open data, ~15 min, ~3 GB RAM)" if downloaded else
            "quick: make venv && make world-release (~210 MB, enough for models, photos and screenshots); "
            "full: make venv && make world (~500 MB of open data, ~15 min, ~3 GB RAM; needed for buildings and hero areas)"),
        "buildings": len(catalog()) if built else 0,
        "building_overrides": len(list(ov.BUILDING_OVERRIDES.glob("*.json"))),
        "models": len(ov.load_models()),
        "own_photos": len(list(ov.OWN_PHOTOS.glob("*.json"))),
        "photo_sources": ["commons", "panoramax", "own"] + (["mapillary"] if os.environ.get("MAPILLARY_TOKEN") else []),
        "mapillary": "enabled" if os.environ.get("MAPILLARY_TOKEN") else "set MAPILLARY_TOKEN to enable (free)",
        "preview": f"http://127.0.0.1:{PREVIEW_PORT}/ (started by screenshot)",
    }


@server.tool()
def find_places(query: str) -> list[dict]:
    """Named places (squares, churches, beaches, capes...) matching the query, with local and lat/lon coordinates."""
    places = json.loads((OUT / "places.json").read_text())
    heroes = json.loads((OUT / "hero.json").read_text()) if (OUT / "hero.json").exists() else []
    places = [{"name": h["name"], "x": h["x"], "z": h["z"], "kind": "hero area"} for h in heroes] + places
    q = query.lower().strip()
    hits = [p for p in places if q in p["name"].lower()][:25]
    for p in hits:
        p["lat"], p["lon"] = to_latlon(p["x"], p["z"])
    return hits


@server.tool()
def convert(lat: float | None = None, lon: float | None = None, x: float | None = None, z: float | None = None) -> dict:
    """Convert between lat/lon (WGS84) and local metres (x east, z south)."""
    if lat is not None and lon is not None:
        lx, lz = to_local(lat, lon)
        return {"x": lx, "z": lz}
    if x is not None and z is not None:
        la, lo = to_latlon(x, z)
        return {"lat": la, "lon": lo}
    raise ValueError("give lat+lon or x+z")


@server.tool()
def buildings_near(x: float | None = None, z: float | None = None, lat: float | None = None, lon: float | None = None,
                   radius: float = 40) -> list[dict]:
    """Buildings within `radius` metres (max 150) of a point, measured to their footprint, nearest first."""
    from shapely.geometry import Point, Polygon
    px, pz = resolve_point(x, z, lat, lon)
    radius = min(radius, 150)
    pt = Point(px, pz)
    out = []
    for b in catalog().values():
        if math.hypot(b["x"] - px, b["z"] - pz) > radius + 150:
            continue
        d = Polygon(b["footprint"]).distance(pt)
        if d <= radius:
            out.append({"id": b["id"], "distance_m": round(d, 1), "x": b["x"], "z": b["z"], "area_m2": b["area"],
                        "eave": b["eave"], "ridge": b["ridge"], "roof": b["kind"], "wall_color": b["wall_color"],
                        "name": b["name"], "address": b.get("address"), "use": b["use"], "override": b["override"]})
    return sorted(out, key=lambda r: r["distance_m"])[:60]


@server.tool()
def building(building_id: str) -> dict:
    """Everything about one building: footprint, heights, roof, colours, data sources, facades with their
    compass direction, and the current community override if any."""
    b = dict(building_or_error(building_id))
    b["lat"], b["lon"] = to_latlon(b["x"], b["z"])
    b["facades"] = facades(b)
    p = ov.BUILDING_OVERRIDES / f"{building_id}.json"
    b["override"] = json.loads(p.read_text()) if p.exists() else None
    b["editable_fields"] = ov.BUILDING_FIELDS
    b["heights_note"] = "eave/ridge are metres above ground; LiDAR 2008, so newer buildings have defaults (6.5 m)"
    return b


# ----------------------------------------------------------------------------- tools: photos

@server.tool()
def search_photos(x: float | None = None, z: float | None = None, lat: float | None = None, lon: float | None = None,
                  radius: float = 80, sources: list[str] | None = None) -> dict:
    """Open-licence photos taken within `radius` metres of a point. Sources: commons, panoramax, mapillary
    (needs MAPILLARY_TOKEN), own. Returns ids for get_photo, with position, heading, date, author, licence."""
    px, pz = resolve_point(x, z, lat, lon)
    la, lo = to_latlon(px, pz)
    found, notes = all_photos(la, lo, max(radius, 30), sources or ["commons", "panoramax", "mapillary", "own"])
    for p in found:
        p["distance_m"] = round(math.hypot(p["x"] - px, p["z"] - pz), 1) if "x" in p else None
    found = [p for p in found if p["distance_m"] is not None and p["distance_m"] <= radius]
    found.sort(key=lambda p: p["distance_m"])
    keep = ("id", "source", "distance_m", "x", "z", "heading", "date", "author", "license", "title", "page")
    return {"photos": [{k: p.get(k) for k in keep} for p in found[:60]], "notes": notes}


@server.tool()
def photos_for_building(building_id: str, radius: float = 90) -> dict:
    """Photos most likely to show this building: taken nearby and, when the heading is known, pointing at it.
    Each result says which facade (compass direction) faces the camera."""
    b = building_or_error(building_id)
    la, lo = to_latlon(b["x"], b["z"])
    found, notes = all_photos(la, lo, radius, ["commons", "panoramax", "mapillary", "own"])
    fac = facades(b)
    ranked = []
    for p in found:
        if "x" not in p:
            continue
        d = math.hypot(b["x"] - p["x"], b["z"] - p["z"])
        if d > radius:
            continue
        to_b = bearing(b["x"] - p["x"], b["z"] - p["z"])
        off = None if p.get("heading") is None else abs((to_b - float(p["heading"]) + 180) % 360 - 180)
        if off is not None and off > 70:
            continue  # looking elsewhere
        score = (1 - d / radius) + (0.5 if off is not None and off < 30 else 0) + (0.2 if p.get("date", "") >= "2018" else 0)
        cam_dir = bearing(p["x"] - b["x"], p["z"] - b["z"])
        facing = min(fac, key=lambda f: abs((f["faces_deg"] - cam_dir + 180) % 360 - 180)) if fac else None
        ranked.append({"id": p["id"], "score": round(score, 2), "distance_m": round(d, 1),
                       "heading_offset_deg": None if off is None else round(off), "sees_facade": facing and facing["faces"],
                       "date": p.get("date"), "license": p.get("license"), "author": p.get("author"), "page": p.get("page")})
    ranked.sort(key=lambda r: -r["score"])
    if not ranked:
        notes.append("no open photo found: take your own (add_own_photo), or enable Mapillary with MAPILLARY_TOKEN")
    return {"building": building_id, "photos": ranked[:20], "notes": notes}


@server.tool()
def get_photo(photo_id: str, max_size: int = 1400) -> list:
    """Download (cached) and show a photo, with its attribution. Use the attribution in pull requests."""
    meta = photo_meta(photo_id)
    lic = (meta.get("license") or "").upper().replace("-", " ").strip()
    data = photo_bytes(meta)
    im = ImageOps.exif_transpose(PILImage.open(io.BytesIO(data))).convert("RGB")
    im.thumbnail((max_size, max_size))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=85)
    info = attribution(meta)
    if meta.get("x") is not None or meta.get("lat") is not None:
        px, pz = (meta["x"], meta["z"]) if "x" in meta else to_local(meta["lat"], meta["lon"])
        info += f"\ncamera at x={px} z={pz}" + (f", heading {meta['heading']}°" if meta.get("heading") is not None else "")
    if lic and not any(lic.startswith(l.replace("-", " ")) for l in ov.OK_LICENCES):
        info += f"\nWARNING: licence {meta.get('license')!r} is not on the open list; use only as orientation, not as a source"
    return [Image(data=buf.getvalue(), format="jpeg"), info]


@server.tool()
def add_own_photo(path: str, author: str, i_took_it_and_share_it_cc_by_sa: bool, lat: float | None = None,
                  lon: float | None = None, heading: float | None = None, note: str = "") -> dict:
    """Add a photo you took yourself as a reference (shared as CC BY-SA 4.0 in reference/photos).
    Position and heading are read from EXIF GPS when present. Metadata is stripped; avoid faces and number plates."""
    if not i_took_it_and_share_it_cc_by_sa:
        raise ValueError("only photos you took yourself, shared as CC BY-SA 4.0, can be added")
    src = Path(path).expanduser()
    raw = src.read_bytes()
    try:
        import exifread
        tags = exifread.process_file(io.BytesIO(raw), details=False)

        def dms(v, ref):
            d, m, s = [float(x.num) / float(x.den) for x in v.values]
            return (d + m / 60 + s / 3600) * (-1 if str(ref) in ("S", "W") else 1)
        if lat is None and "GPS GPSLatitude" in tags:
            lat = dms(tags["GPS GPSLatitude"], tags.get("GPS GPSLatitudeRef"))
            lon = dms(tags["GPS GPSLongitude"], tags.get("GPS GPSLongitudeRef"))
        if heading is None and "GPS GPSImgDirection" in tags:
            v = tags["GPS GPSImgDirection"].values[0]
            heading = float(v.num) / float(v.den)
        date = str(tags.get("EXIF DateTimeOriginal", ""))[:10].replace(":", "-") or None
    except Exception:  # noqa: BLE001
        date = None
    if lat is None or lon is None:
        raise ValueError("no GPS position in the photo: pass lat and lon (and heading if you can)")
    im = ImageOps.exif_transpose(PILImage.open(io.BytesIO(raw))).convert("RGB")
    im.thumbnail((2000, 2000))
    pid = "own-" + hashlib.sha1(raw).hexdigest()[:12]
    ov.OWN_PHOTOS.mkdir(parents=True, exist_ok=True)
    im.save(ov.OWN_PHOTOS / f"{pid}.jpg", "JPEG", quality=86)  # re-encoded: no EXIF kept
    x, z = to_local(lat, lon)
    meta = {"author": author, "license": "CC BY-SA 4.0", "lat": round(lat, 7), "lon": round(lon, 7), "x": x, "z": z,
            "heading": heading, "date": date, "note": note, "title": src.name}
    (ov.OWN_PHOTOS / f"{pid}.json").write_text(json.dumps(meta, indent=2) + "\n")
    return {"id": f"own:{pid}", **meta}


# ----------------------------------------------------------------------------- tools: corrections

@server.tool()
def set_building(building_id: str, changes: dict, sources: list[dict], note: str, author: str) -> dict:
    """Correct a generated building. `changes` may contain wall_color, roof_color (#rrggbb), eave, ridge
    (metres above ground), roof (flat|pitched|none), windows (bool), remove (bool); null removes a key.
    `sources`: [{photo: '<photo id>', note: 'what it shows'}], e.g. commons:File:..., mapillary:..., own:..., survey:...
    Writes pipeline/overrides/buildings/<id>.json; call rebuild afterwards."""
    building_or_error(building_id)
    p = ov.BUILDING_OVERRIDES / f"{building_id}.json"
    cur = json.loads(p.read_text()) if p.exists() else {"id": building_id}
    for k, v in changes.items():
        if v is None:
            cur.pop(k, None)
        else:
            cur[k] = v
    known = {s.get("photo") for s in cur.get("sources", []) if isinstance(s, dict)}
    cur["sources"] = cur.get("sources", []) + [s for s in sources if s.get("photo") not in known]
    cur["note"] = note
    cur["author"] = author
    errors = ov.validate_building(cur)
    if errors:
        return {"saved": False, "errors": errors}
    ov.BUILDING_OVERRIDES.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(cur, indent=2, ensure_ascii=False) + "\n")
    return {"saved": True, "file": str(p.relative_to(ROOT)), "override": cur, "next": "rebuild, then screenshot to compare"}


@server.tool()
def hero_areas() -> list[dict]:
    """Areas modelled in more detail (e.g. Piazza della Repubblica): trees, exclusion radius, sources."""
    return [json.loads(p.read_text()) | {"file": str(p.relative_to(ROOT))} for p in sorted(ov.HEROES.glob("*.json"))]


@server.tool()
def set_hero_tree(hero_id: str, index: int, changes: dict, sources: list[dict]) -> dict:
    """Edit one tree of a hero area: x, z (local m), r (crown radius m), h (height m), species. Sources required."""
    p = ov.HEROES / f"{hero_id}.json"
    hero = json.loads(p.read_text())
    errors = ov.check_sources(sources)
    bad = [k for k in changes if k not in ("x", "z", "r", "h", "species")]
    if bad or errors:
        return {"saved": False, "errors": errors + [f"unknown field {k!r}" for k in bad]}
    hero["trees"][index].update(changes)
    hero.setdefault("sources", [])
    hero["sources"] += [s for s in sources if s not in hero["sources"]]
    p.write_text(json.dumps(hero, indent=2, ensure_ascii=False) + "\n")
    return {"saved": True, "tree": hero["trees"][index], "next": "rebuild(hero=true)"}


# ----------------------------------------------------------------------------- tools: models

@server.tool()
def export_context(building_id: str | None = None, x: float | None = None, z: float | None = None, radius: float = 60) -> dict:
    """Write a GLB of the surroundings (terrain patch + neighbouring buildings as blocks) to model a building
    in place, e.g. in Blender. The GLB origin is the anchor point on the ground; +Y up, -Z north, metres.
    Register the finished model with add_model(anchor_x=..., anchor_z=...)."""
    import rasterio
    from glb import write_glb
    import mapbox_earcut as earcut
    if building_id:
        b = building_or_error(building_id)
        ax, az = b["x"], b["z"]
    else:
        ax, az = resolve_point(x, z, None, None)
    radius = min(radius, 150)
    with rasterio.open(WORK / "dtm.tif") as r:
        e, n = ORIGIN[0] + ax, ORIGIN[1] - az
        win = rasterio.windows.from_bounds(e - radius, n - radius, e + radius, n + radius, r.transform)
        dtm = r.read(1, window=win)
    ground0 = float(dtm[dtm.shape[0] // 2, dtm.shape[1] // 2])
    step = 2
    hs = dtm[::step, ::step]
    rows, cols = hs.shape
    gx, gz = np.meshgrid(np.arange(cols) * step - radius, np.arange(rows) * step - radius)
    pos = [np.stack([gx.ravel(), (np.maximum(hs, -1) - ground0).ravel(), gz.ravel()], -1)]
    idx = []
    for rr in range(rows - 1):
        for cc in range(cols - 1):
            a = rr * cols + cc
            idx += [a, a + cols, a + 1, a + 1, a + cols, a + cols + 1]
    col = [np.tile([150, 140, 120, 255], (rows * cols, 1))]
    n_v = rows * cols
    blocks = 0
    for bb in catalog().values():
        if math.hypot(bb["x"] - ax, bb["z"] - az) > radius:
            continue
        pts = np.array(bb["footprint"][:-1]) - [ax, az]
        top = bb["ground"] + (bb["ridge"] or bb["eave"]) - ground0
        bot = bb["ground"] - ground0 - 1
        k = len(pts)
        verts = np.concatenate([np.c_[pts[:, 0], np.full(k, bot), pts[:, 1]], np.c_[pts[:, 0], np.full(k, top), pts[:, 1]]])
        tri = earcut.triangulate_float64(pts, np.array([k], np.uint32)).reshape(-1, 3)
        faces = [[v + k for v in t] for t in tri.tolist()]
        for i in range(k):
            j = (i + 1) % k
            faces += [[i, j, j + k], [i, j + k, i + k]]
        pos.append(verts)
        idx += [v + n_v for f in faces for v in f]
        is_target = bb["id"] == building_id
        col.append(np.tile([220, 90, 60, 255] if is_target else [210, 205, 195, 255], (2 * k, 1)))
        n_v += 2 * k
        blocks += 1
    P = np.concatenate(pos).astype(np.float32)
    CONTEXT_DIR.mkdir(parents=True, exist_ok=True)
    out = CONTEXT_DIR / f"context_{building_id or f'{ax:.0f}_{az:.0f}'}.glb"
    write_glb(out, {"POSITION": P, "COLOR_0": np.concatenate(col).astype(np.uint8)}, np.array(idx, np.uint32),
              normalized=("COLOR_0",))
    return {"file": str(out), "anchor_x": ax, "anchor_z": az, "anchor_ground": round(ground0, 2), "buildings": blocks,
            "notes": "metres; +Y up, -Z north; the target building is red. Blocks use the ridge height. "
                     "Model with the origin at the anchor on the ground, export GLB, then add_model."}


@server.tool()
def add_model(glb_path: str, name: str, anchor_x: float, anchor_z: float, license: str, author: str, sources: list[dict],
              yaw: float = 0.0, scale: float = 1.0, replaces: list[str] | None = None, y: float | None = None,
              clear_trees: float | None = None, collide: list[dict] | None = None) -> dict:
    """Register a hand-made model (GLB, max 6 MB and 150k triangles) at a local position. `replaces` hides
    generated buildings (their ids); `clear_trees` (m) hides the LiDAR trees around the origin. `collide` keeps
    walkers out of solid parts and lets them climb steps, in the model's frame (metres, before yaw):
    {"box": [x0, z0, x1, z1], "top": h}, {"poly": [[x, z], ...], "top": h}, {"floor": [x0, z0, x1, z1], "h": h}
    (one per step); for an interior with floors above each other (galleries, a first floor) {"deck": [x0, z0, x1, z1],
    "y": h} and stair flights {"deck": [...], "y": [y0, y1], "along": "x"|"z"}, and walls that start above the
    ground ({"box": ..., "top": h, "bottom": b}: a gallery's parapet). Licence: CC BY-SA 4.0 (required if it was modelled from CC BY-SA photos),
    CC BY 4.0 or CC0. Copies it to assets/models/<slug>/; call rebuild afterwards."""
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:48] or "model"
    folder = ov.MODELS / slug
    folder.mkdir(parents=True, exist_ok=True)
    shutil.copy(Path(glb_path).expanduser(), folder / "model.glb")
    for rid in replaces or []:
        building_or_error(rid)
    meta = {"name": name, "x": anchor_x, "z": anchor_z, "yaw": yaw, "scale": scale, "replaces": replaces or [],
            "license": license, "author": author, "sources": sources}
    if y is not None:
        meta["y"] = y
    if clear_trees:
        meta["clear_trees"] = clear_trees
    if collide:
        meta["collide"] = collide
    errors = ov.validate_model(meta, folder / "model.glb")
    if errors:
        shutil.rmtree(folder)
        return {"saved": False, "errors": errors}
    (folder / "model.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    return {"saved": True, "folder": str(folder.relative_to(ROOT)), "triangles": ov.glb_triangles(folder / "model.glb"),
            "next": "rebuild, then screenshot"}


# ----------------------------------------------------------------------------- tools: build and look

def _run(args: list[str], timeout: int) -> str:
    p = subprocess.run(args, cwd=ROOT / "pipeline", capture_output=True, text=True, timeout=timeout)
    tail = (p.stdout + p.stderr)[-1500:]
    if p.returncode:
        raise RuntimeError(f"{' '.join(args[1:])} failed:\n{tail}")
    return tail


@server.tool()
def rebuild(building_ids: list[str] | None = None, hero: bool = True, models: bool = True) -> dict:
    """Regenerate what corrections touch: the 1 km chunks of the given buildings (default: every building with
    an override or replaced by a model), the hero areas and the models. Takes about 1-3 minutes."""
    py = sys.executable
    if not CATALOG.exists():                 # only the published world (make world-release): models only
        if building_ids:
            raise ValueError("building corrections need the full world data: make world")
        log = {"models": _run([py, "build_models.py"], 600)} if models else {}
        _build_client()
        return {"chunks": [], "note": "published world only: models rebuilt; hero areas and buildings need make world",
                "log": {k: v[-400:] for k, v in log.items()}}
    ids = set(building_ids or [])
    if not building_ids:
        ids |= {p.stem for p in ov.BUILDING_OVERRIDES.glob("*.json")} | ov.replaced_buildings()
    cat = catalog()
    chunks = sorted({f"{cat[i]['chunk'][0]}_{cat[i]['chunk'][1]}" for i in ids if i in cat})
    log = {}
    t0 = time.time()
    if chunks:
        log["buildings"] = _run([py, "build_buildings.py", "--chunks", ",".join(chunks)], 1800)
    if hero:
        log["hero"] = _run([py, "build_hero.py"], 1800)
    if models:
        log["models"] = _run([py, "build_models.py"], 600)
    _build_client()
    return {"chunks": chunks, "seconds": round(time.time() - t0), "log": {k: v[-400:] for k, v in log.items()}}


def _port_open(port: int) -> bool:
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def _build_client():
    client = ROOT / "client"
    if not (client / "node_modules").exists():
        subprocess.run(["npm", "ci"], cwd=client, check=True, capture_output=True, timeout=900)
    subprocess.run(["npx", "vite", "build"], cwd=client, check=True, capture_output=True, timeout=600)


def _ensure_preview():
    if _port_open(PREVIEW_PORT):
        return
    if not (ROOT / "client" / "dist" / "index.html").exists():
        _build_client()
    subprocess.Popen(["npx", "vite", "preview", "--port", str(PREVIEW_PORT), "--strictPort", "--host", "127.0.0.1", "--bypass-lock"],
                     cwd=ROOT / "client", stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    for _ in range(60):
        if _port_open(PREVIEW_PORT):
            return
        time.sleep(0.5)
    raise RuntimeError("the preview server did not start")


def _free_distance(b: dict, ox: float, oz: float, dx: float, dz: float, limit: float = 40) -> float:
    """Distance from (ox, oz) along (dx, dz) to the first other building footprint."""
    from shapely.geometry import LineString, Polygon
    ray = LineString([(ox, oz), (ox + dx * limit, oz + dz * limit)])
    best = limit
    for other in catalog().values():
        if other["id"] == b["id"] or math.hypot(other["x"] - ox, other["z"] - oz) > limit + 60:
            continue
        poly = Polygon(other["footprint"])
        if poly.intersects(ray):
            best = min(best, poly.distance(Polygon([(ox, oz), (ox + 0.01, oz), (ox, oz + 0.01)])))
    return best


def _viewpoint(b: dict) -> tuple[float, float, float, float]:
    """Camera in front of the facade with the most open space, before the first obstacle."""
    best = None
    for f in facades(b):
        mx, mz = (f["from"][0] + f["to"][0]) / 2, (f["from"][1] + f["to"][1]) / 2
        rad = math.radians(f["faces_deg"])
        dx, dz = math.sin(rad), -math.cos(rad)
        free = _free_distance(b, mx + dx * 0.5, mz + dz * 0.5, dx, dz)
        score = min(free, 25) * min(f["length_m"], 15)
        if best is None or score > best[0]:
            best = (score, mx, mz, dx, dz, free, f["faces_deg"])
    if best is None:
        return b["x"], b["z"] + 25, 0.0, 10.0
    _, mx, mz, dx, dz, free, faces_deg = best
    dist = max(3.0, min(25.0, free - 1.0))
    top = (b["ridge"] or b["eave"]) - 1.7
    pitch = min(35.0, math.degrees(math.atan2(top * 0.6, dist)))
    return mx + dx * dist, mz + dz * dist, (faces_deg + 180) % 360, pitch


@server.tool()
def screenshot(from_photo: str | None = None, building_id: str | None = None, x: float | None = None, z: float | None = None,
               yaw_deg: float | None = None, pitch_deg: float = 4, eye_height: float | None = None, time_of_day: float = 11.0,
               date: str = "2026-07-15", wait_s: int = 20) -> list:
    """Render the game and return the image. Viewpoint: `from_photo` (same position and heading as a photo:
    the best way to compare), or `building_id` (from 25 m in front of its longest facade), or x/z with a compass
    yaw_deg (0 = north). eye_height above ground (default 1.7 m on foot). Rebuild first if you changed data."""
    if from_photo:
        m = photo_meta(from_photo)
        x, z = (m["x"], m["z"]) if "x" in m else to_local(m["lat"], m["lon"])
        if yaw_deg is None:
            yaw_deg = float(m.get("heading") or 0)
    elif building_id:
        b = building_or_error(building_id)
        x, z, yaw_deg, auto_pitch = _viewpoint(b)
        if pitch_deg == 4:
            pitch_deg = auto_pitch
    if x is None or z is None:
        raise ValueError("give from_photo, building_id, or x and z")
    yaw_deg = yaw_deg or 0.0
    _ensure_preview()
    # game yaw: 0 looks north (-z), positive turns left (counter-clockwise from above)
    q = {"shadows": "1", "x": f"{x:.2f}", "z": f"{z:.2f}", "yaw": f"{-math.radians(yaw_deg):.4f}",
         "pitch": f"{math.radians(pitch_deg):.4f}", "time": str(time_of_day), "date": date}
    if eye_height is not None and eye_height > 3:
        q["fly"] = "1"
        q["above"] = f"{eye_height:.1f}"
    url = f"http://127.0.0.1:{PREVIEW_PORT}/?nointro&" + urllib.parse.urlencode(q)
    out = CONTEXT_DIR / "shot.png"
    CONTEXT_DIR.mkdir(parents=True, exist_ok=True)
    p = subprocess.run(["node", str(ROOT / "scripts" / "shot.mjs"), url, str(out), str(wait_s * 1000)], capture_output=True,
                       text=True, timeout=wait_s + 240, env=os.environ.copy())
    if p.returncode or not out.exists():
        raise RuntimeError("screenshot failed (is Playwright installed? `cd client && npx playwright install chromium`):\n"
                           + (p.stderr or p.stdout)[-800:])
    im = PILImage.open(out).convert("RGB")
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=85)
    return [Image(data=buf.getvalue(), format="jpeg"), f"camera x={x:.1f} z={z:.1f} heading {yaw_deg:.0f}°, {url}"]


@server.tool()
def check_contribution() -> dict:
    """Validate every correction, model and own photo (schema, sources, licences, size limits) and list the
    attributions to paste in the pull request description."""
    report = ov.validate_all()
    problems = {k: v for k, v in report.items() if v}
    attributions = set()
    for p in list(ov.BUILDING_OVERRIDES.glob("*.json")) + list(ov.MODELS.glob("*/model.json")) + list(ov.HEROES.glob("*.json")):
        for s in json.loads(p.read_text()).get("sources", []):
            ref = s.get("photo") if isinstance(s, dict) else s
            if ref and ref.split(":")[0] in ("commons", "mapillary", "panoramax", "own"):
                try:
                    attributions.add(attribution(photo_meta(ref)))
                except Exception:  # noqa: BLE001
                    attributions.add(ref)
    git = subprocess.run(["git", "status", "--porcelain", "--", "pipeline/overrides", "pipeline/heroes", "assets", "reference"],
                         cwd=ROOT, capture_output=True, text=True).stdout.splitlines()
    return {"ok": not problems, "problems": problems, "checked": len(report), "changed_files": git,
            "attributions": sorted(attributions),
            "pull_request": "commit only pipeline/overrides, pipeline/heroes, assets/models and reference/photos; "
                            "paste the attributions in the PR description"}


if __name__ == "__main__":
    server.run("stdio")
