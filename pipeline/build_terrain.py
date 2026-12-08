"""Step 3: terrain tiles and orthophoto for the client.

Outputs in client/public/world:
- far.bin / far.jpg: the whole island plus 3 km of sea, heights every FAR_STEP metres
  (int16 centimetres) and a 2048 px orthophoto; always loaded.
- terrain/<ix>_<iy>.bin: 129 x 129 heights (int16 centimetres) for each 250 m tile.
- ortho/<ix>_<iy>.jpg: 512 x 512 orthophoto (about 0.5 m/px) for each tile.

Imagery: the 2022 coastal orthophoto of Regione Sardegna (no watermark, about 20 cm)
covers everything but a patch in the middle of the island; that patch is filled
with Sentinel-2 cloudless 2016 by EOX (CC BY 4.0, 10 m), colour-matched to the photo.
The 2022 AGEA orthophoto is not used: it is watermarked and "all rights reserved".
- world.json: origin, tile size, the list of tiles and their height ranges.

Sea pixels (no LiDAR) get a simple bathymetry: deeper with distance from the coast.
"""
from __future__ import annotations

import io
import json
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import rasterio
from PIL import Image
from scipy import ndimage
from shapely.geometry import box, shape

from common import CRS, ORIGIN, OUT, RAW, TILE, WORK, cached, http_get, tile_bounds, tile_key, write_json

N = 129                # vertices per tile side
FAR_STEP = 32.0        # metres between far-terrain vertices
FAR_MARGIN = 3000.0    # metres of sea around the island in the far terrain
ORTHO_PX = 512
FAR_ORTHO_PX = 2048
WMS = "https://webgis.regione.sardegna.it/geoserverraster/wms"
ORTHO_LAYER = "raster:Mosaico_ortofoto_costa_2022"
S2_WMS = "https://tiles.maps.eox.at/wms"
S2_LAYER = "s2cloudless"  # the 2016 mosaic, CC BY 4.0
NODATA = -9999.0


def sea_depth(dist_m: np.ndarray) -> np.ndarray:
    """Depth below sea level as a function of distance from the shore, metres (negative)."""
    return -np.minimum(1.0 + 0.04 * dist_m, 40.0)


def port_works():
    """the DBGT port works (quays, moles, piers, breakwaters) as one UTM geometry, or None without the DBGT data"""
    from shapely.ops import unary_union
    path = RAW / "dbgt" / "dbgt_10k_22_v05_02_opera_portuale_plg.json"
    if not path.exists():
        return None
    from build_details import dbgt
    return unary_union([g.buffer(0) for g, _ in dbgt("02_opera_portuale_plg")])


class Heights:
    """The DTM mosaic with sea filled in, sampled bilinearly in UTM metres."""

    def __init__(self, island):
        from rasterio.features import geometry_mask
        with rasterio.open(WORK / "dtm.tif") as r:
            a = r.read(1)
            self.t = r.transform
        # LiDAR returns about 0 m on water: low pixels outside the island outline are sea.
        # Islets (Isola Piana, scogli), quays and moles stand above 0.9 m and are kept. The outline is taken as it is
        # (no margin): a margin kept a strip of water at about 0 m along the quays, which the bilinear terrain turned
        # into banks rising out of the sea in front of them.
        # The port works of the DBGT (quays, moles, piers) are land too. Around them (30 m) nothing else is: boats
        # moored side by side against a quay stand above 0.5 m in the LiDAR and joined it into a bank in the water.
        # (Their low pixels stay sea: a pontoon or a quay built after 2008 has water under it in the LiDAR, and its
        # deck is drawn by build_details.py.)
        port = port_works()
        on_island = ~geometry_mask([island.buffer(0.5).__geo_interface__], out_shape=a.shape, transform=self.t)
        if port is not None:
            on_port = ~geometry_mask([port.__geo_interface__], out_shape=a.shape, transform=self.t)
            harbour = ~geometry_mask([port.buffer(30).__geo_interface__], out_shape=a.shape, transform=self.t)
        else:
            on_port = harbour = np.zeros(a.shape, bool)
        # the LiDAR puts the water of the harbours at up to about 0.8 m (0.65 for nine pixels in ten): land outside the
        # outline stands above 0.9 m
        land = (a != NODATA) & ((a > 0.9) | on_island)
        land &= on_island | on_port | ~harbour
        on_island |= on_port & land
        del on_port
        # drop specks above 0.9 m in the sea (waves, boats): keep what lies within 10 m of the outline (cliffs,
        # quays and rocks it cuts off) and islets of at least 2000 m2
        lab, n = ndimage.label(land)
        sizes = ndimage.sum_labels(np.ones_like(lab, np.uint8), lab, index=np.arange(1, n + 1))
        keep = np.zeros(n + 1, bool)
        keep[1:] = sizes >= 2000
        near = ~geometry_mask([island.buffer(10).__geo_interface__], out_shape=a.shape, transform=self.t)
        keep[np.unique(lab[near & ~harbour])] = True    # rocks just off the outline (not in the harbours)
        keep[np.unique(lab[on_island])] = True
        del near
        keep[0] = False
        land = keep[lab]
        del on_island, lab
        # distance to land, computed at 4 m and upsampled (memory)
        small = land[::4, ::4]
        dist = ndimage.distance_transform_edt(~small) * 4.0
        dist = np.repeat(np.repeat(dist, 4, 0), 4, 1)[: a.shape[0], : a.shape[1]]
        a[~land] = sea_depth(dist[~land]).astype(np.float32)
        # harbours are dredged: about 5 m deep a few metres from the quays, blending into the open coast's slope 30 m
        # away (a shallow floor showed the moored boats of the orthophoto through the water, like banks)
        if harbour.any():
            inner = ndimage.distance_transform_edt(harbour[::4, ::4]) * 4.0      # metres inside the 30 m ring, at 4 m
            for r0 in range(0, a.shape[0], 1024):                                    # in blocks of rows (memory)
                r1 = min(r0 + 1024, a.shape[0])
                w = np.clip(np.repeat(np.repeat(inner[r0 // 4:(r1 + 3) // 4], 4, 0), 4, 1)[: r1 - r0, : a.shape[1]] / 30.0, 0.0, 1.0)
                sea = ~land[r0:r1]
                blk, d = a[r0:r1], dist[r0:r1]
                deep = -np.minimum(1.0 + 0.6 * d, 5.0)
                blk[sea] = np.minimum(blk[sea], ((1 - w) * blk + w * deep)[sea]).astype(np.float32)
            del inner
        del harbour
        self.a = a
        self.x0, self.y0 = self.t.c, self.t.f  # top-left corner

    def sample(self, xs: np.ndarray, ys: np.ndarray) -> np.ndarray:
        col = (xs - self.x0) - 0.5
        row = (self.y0 - ys) - 0.5
        return ndimage.map_coordinates(self.a, [row, col], order=1, mode="nearest")

    @property
    def bounds(self):
        h, w = self.a.shape
        return (self.x0, self.y0 - h, self.x0 + w, self.y0)


def to_cm(h: np.ndarray) -> np.ndarray:
    return np.clip(np.round(h * 100), -32000, 32000).astype("<i2")


def wms_ortho(bounds, px: int) -> np.ndarray:
    """RGBA array of the coastal orthophoto (raw responses cached in data/raw/ortho)."""
    minx, miny, maxx, maxy = bounds
    key = f"{minx:.0f}_{miny:.0f}_{maxx:.0f}_{maxy:.0f}_{px}"
    path = RAW / "ortho" / f"{key}.png"
    for attempt in range(4):
        cached(path, lambda: http_get(WMS, params={
            "service": "WMS", "version": "1.1.1", "request": "GetMap", "layers": ORTHO_LAYER, "styles": "",
            "srs": "EPSG:7791", "bbox": f"{minx},{miny},{maxx},{maxy}", "width": px, "height": px,
            "format": "image/png", "transparent": "true",
        }, timeout=180))
        try:
            return np.array(Image.open(path).convert("RGBA"))
        except Exception:  # an XML error instead of an image: try again
            path.unlink()
            time.sleep(3 * (attempt + 1))
    raise RuntimeError(f"orthophoto request kept failing: {key}")


class HoleMask:
    """Where the coastal flight has no photo. The server paints those areas white, so the mask
    is found once on the whole-island image: large white regions only (white roofs stay)."""

    def __init__(self, photo: np.ndarray, bounds):
        white = np.all(photo[..., :3] >= 235, axis=-1) | (photo[..., 3] == 0)
        lab, n = ndimage.label(ndimage.binary_opening(white, iterations=2))
        sizes = ndimage.sum_labels(np.ones_like(lab, np.uint8), lab, index=np.arange(1, n + 1))
        keep = np.zeros(n + 1, bool)
        keep[1:] = sizes >= 400  # about 2 ha at the far image scale
        self.m = ndimage.binary_dilation(keep[lab], iterations=2)
        self.bounds = bounds

    def apply(self, photo: np.ndarray, bounds) -> np.ndarray:
        fminx, fminy, fmaxx, fmaxy = self.bounds
        hgt, wid = photo.shape[:2]
        minx, miny, maxx, maxy = bounds
        xs, ys = np.meshgrid(np.linspace(minx, maxx, wid), np.linspace(maxy, miny, hgt))
        col = np.clip(((xs - fminx) / (fmaxx - fminx) * self.m.shape[1]).astype(int), 0, self.m.shape[1] - 1)
        row = np.clip(((fmaxy - ys) / (fmaxy - fminy) * self.m.shape[0]).astype(int), 0, self.m.shape[0] - 1)
        hole = self.m[row, col]
        # inside the hole mask keep only pixels that are clearly photo (not near-white)
        whiteish = np.all(photo[..., :3] >= 235, axis=-1)
        out = photo.copy()
        out[..., 3] = np.where((hole & whiteish) | (photo[..., 3] == 0), 0, 255)
        out[..., 3] = np.where(ndimage.binary_dilation(out[..., 3] == 0, iterations=3) & hole, 0, out[..., 3])
        return out


class Sentinel:
    """Sentinel-2 cloudless 2016 warped to UTM, sampled in metres."""
    STEP = 5.0

    def __init__(self, bounds):
        from pyproj import Transformer
        from rasterio.warp import reproject, Resampling
        from rasterio.transform import from_bounds, from_origin
        minx, miny, maxx, maxy = bounds
        to_ll = Transformer.from_crs(CRS, "EPSG:4326", always_xy=True)
        lons, lats = to_ll.transform([minx, maxx, minx, maxx], [miny, miny, maxy, maxy])
        w, s_, e, n = min(lons) - 0.005, min(lats) - 0.005, max(lons) + 0.005, max(lats) + 0.005
        pw, ph = int((e - w) / 0.00009), int((n - s_) / 0.00009)  # ~8-10 m/px
        raw = cached(WORK / "s2cloudless_2016.png", lambda: http_get(S2_WMS, params={
            "service": "WMS", "version": "1.1.1", "request": "GetMap", "layers": S2_LAYER, "styles": "",
            "srs": "EPSG:4326", "bbox": f"{w},{s_},{e},{n}", "width": pw, "height": ph, "format": "image/png"}))
        src = np.asarray(Image.open(raw).convert("RGB")).transpose(2, 0, 1)
        self.w = int((maxx - minx) / self.STEP) + 1
        self.h = int((maxy - miny) / self.STEP) + 1
        self.x0, self.y0 = minx, maxy
        dst = np.zeros((3, self.h, self.w), np.uint8)
        reproject(src, dst, src_transform=from_bounds(w, s_, e, n, src.shape[2], src.shape[1]), src_crs="EPSG:4326",
                  dst_transform=from_origin(minx, maxy, self.STEP, self.STEP), dst_crs=CRS,
                  resampling=Resampling.bilinear)
        self.a = dst.astype(np.float32)
        self.gain = np.ones(3, np.float32)
        self.bias = np.zeros(3, np.float32)

    def sample(self, xs, ys) -> np.ndarray:
        col = (xs - self.x0) / self.STEP
        row = (self.y0 - ys) / self.STEP
        out = np.stack([ndimage.map_coordinates(self.a[c], [row, col], order=1, mode="nearest") for c in range(3)], -1)
        return np.clip(out * self.gain + self.bias, 0, 255)

    def match(self, photo_rgba: np.ndarray, bounds, heights: "Heights") -> None:
        """Fit per-channel mean/std of Sentinel to the aerial photo on land where both exist."""
        minx, miny, maxx, maxy = bounds
        hgt, wid = photo_rgba.shape[:2]
        xs, ys = np.meshgrid(np.linspace(minx, maxx, wid), np.linspace(maxy, miny, hgt))
        hb = heights.bounds
        ok = (photo_rgba[..., 3] > 0) & (xs > hb[0]) & (xs < hb[2]) & (ys > hb[1]) & (ys < hb[3])
        ok[ok] = heights.sample(xs[ok], ys[ok]) > 2.0
        s = self.sample(xs[ok], ys[ok])
        p = photo_rgba[..., :3][ok].astype(np.float32)
        self.gain = np.clip(p.std(0) / np.maximum(s.std(0), 1), 0.6, 1.6)
        self.bias = p.mean(0) - s.mean(0) * self.gain


def composite(photo: np.ndarray, s2: Sentinel, bounds) -> np.ndarray:
    """Photo where it has data, Sentinel elsewhere, with a soft 8 px seam."""
    hgt, wid = photo.shape[:2]
    alpha = (photo[..., 3] > 0).astype(np.float32)
    if alpha.min() == 1.0:
        return photo[..., :3]
    minx, miny, maxx, maxy = bounds
    xs, ys = np.meshgrid(np.linspace(minx, maxx, wid), np.linspace(maxy, miny, hgt))
    fill = s2.sample(xs.ravel(), ys.ravel()).reshape(hgt, wid, 3)
    soft = ndimage.uniform_filter(ndimage.grey_erosion(alpha, size=9), 9)[..., None]
    return (photo[..., :3] * soft + fill * (1 - soft)).astype(np.uint8)


def jpeg(rgb: np.ndarray, quality=82) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(rgb).save(buf, "JPEG", quality=quality, optimize=True)
    return buf.getvalue()


def main():
    island = shape(json.loads((WORK / "island.geojson").read_text())["geometry"])
    H = Heights(island)
    (OUT / "terrain").mkdir(parents=True, exist_ok=True)
    (OUT / "ortho").mkdir(parents=True, exist_ok=True)

    # tiles touching the island (+150 m of shore)
    area = island.buffer(150)
    minx, miny, maxx, maxy = area.bounds
    ix0, ix1 = int(np.floor((minx - ORIGIN[0]) / TILE)), int(np.floor((maxx - ORIGIN[0]) / TILE))
    iy0, iy1 = int(np.floor((miny - ORIGIN[1]) / TILE)), int(np.floor((maxy - ORIGIN[1]) / TILE))
    tiles = []
    lin = np.linspace(0, TILE, N)
    for iy in range(iy0, iy1 + 1):
        for ix in range(ix0, ix1 + 1):
            b = tile_bounds(ix, iy)
            if not area.intersects(box(*b)):
                continue
            xs, ys = np.meshgrid(b[0] + lin, b[3] - lin)  # row 0 = north edge
            h = H.sample(xs.ravel(), ys.ravel())
            (OUT / "terrain" / f"{tile_key(ix, iy)}.bin").write_bytes(to_cm(h).tobytes())
            tiles.append({"x": ix, "y": iy, "min": round(float(h.min()), 2), "max": round(float(h.max()), 2)})
    print(f"{len(tiles)} terrain tiles")

    # far terrain: whole island + margin, row 0 = north
    fminx, fminy = minx - FAR_MARGIN, miny - FAR_MARGIN
    fw = int(np.ceil((maxx - minx + 2 * FAR_MARGIN) / FAR_STEP)) + 1
    fh = int(np.ceil((maxy - miny + 2 * FAR_MARGIN) / FAR_STEP)) + 1
    fmaxx, fmaxy = fminx + (fw - 1) * FAR_STEP, fminy + (fh - 1) * FAR_STEP
    xs, ys = np.meshgrid(fminx + np.arange(fw) * FAR_STEP, fmaxy - np.arange(fh) * FAR_STEP)
    hb = H.bounds
    inside = (xs >= hb[0]) & (xs <= hb[2]) & (ys >= hb[1]) & (ys <= hb[3])
    far = np.full(xs.shape, -40.0, np.float32)
    far[inside] = H.sample(xs[inside], ys[inside])
    # outside the mosaic: continue the bathymetry from the nearest land
    land = far > 0.5
    dist = ndimage.distance_transform_edt(~land) * FAR_STEP
    far[~inside] = sea_depth(dist[~inside])
    (OUT / "far.bin").write_bytes(to_cm(far).tobytes())
    print(f"far terrain {fw}x{fh}")

    # orthophotos
    fb = (fminx, fminy, fmaxx, fmaxy)
    s2 = Sentinel(fb)
    far_photo = wms_ortho(fb, FAR_ORTHO_PX)
    holes = HoleMask(far_photo, fb)
    far_photo = holes.apply(far_photo, fb)
    s2.match(far_photo, fb, H)
    print("sentinel gain", s2.gain.round(2), "bias", s2.bias.round(1))
    cached(OUT / "far.jpg", lambda: jpeg(composite(far_photo, s2, fb), 80))

    def get_tile(t):
        b = tile_bounds(t["x"], t["y"])
        p = OUT / "ortho" / f"{tile_key(t['x'], t['y'])}.jpg"
        cached(p, lambda: jpeg(composite(holes.apply(wms_ortho(b, ORTHO_PX), b), s2, b)))

    with ThreadPoolExecutor(4) as ex:
        for i, _ in enumerate(ex.map(get_tile, tiles), 1):
            if i % 100 == 0:
                print(f"  ortho {i}/{len(tiles)}")

    write_json(OUT / "world.json", {
        "crs": CRS, "origin": ORIGIN, "tile": TILE, "n": N,
        "far": {"minx": fminx - ORIGIN[0], "miny": fminy - ORIGIN[1], "w": fw, "h": fh, "step": FAR_STEP},
        "tiles": tiles,
        "attribution": [
            "Terrain: Regione Autonoma della Sardegna, LiDAR 2008",
            "Orthophoto: Regione Autonoma della Sardegna, volo costa 2022",
            "Sentinel-2 cloudless 2016 by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016), CC BY 4.0",
            "Buildings and roads: © OpenStreetMap contributors (ODbL); DBGT 10k Regione Sardegna",
        ],
    })


if __name__ == "__main__":
    main()
