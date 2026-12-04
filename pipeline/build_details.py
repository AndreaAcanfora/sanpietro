"""Step 6 (phase 4): ground masks, walls and fences, port structures, trees and boats.

Outputs in client/public/world:
- masks/<ix>_<iy>.png   512 px per tile, RGB: R asphalt, G stone paving, B ground cover
                        (0 bare/urban, 64 fields, 128 macchia, 192 wood, 255 dirt track)
- walls/<cx>_<cy>.glb   walls, fences, hedges and port structures (1 km chunks);
                        COLOR_0.a = material code, TEXCOORD_0 = (metres along, metres up)
- trees/<cx>_<cy>.bin   trees and shrubs found in the LiDAR canopy height model
- boats.json            boats moored along piers and quays
- details.json          index of the above
"""
from __future__ import annotations

import json
import math
import struct
from collections import defaultdict
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.features import rasterize
from rasterio.transform import from_bounds
from scipy import ndimage
from shapely import STRtree
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon, shape
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

from build_buildings import Rasters, seed
from common import CRS, ORIGIN, OUT, RAW, TILE, WORK, tile_bounds, tile_key, write_json
from glb import write_glb

CHUNK = 1000.0
MASK_PX = 512
NODATA = -9999.0

# wall material codes (vertex colour alpha)
STONE, PLASTER, CONCRETE, FENCE, HEDGE, ROCK = 255, 200, 230, 128, 64, 250


def dbgt(name: str):
    path = RAW / "dbgt" / f"dbgt_10k_22_v05_{name}.json"
    out = []
    for f in json.loads(path.read_text())["features"]:
        g = shape(f["geometry"])
        out.append((drop_z(g), f["properties"]))
    return out


def drop_z(g):
    if isinstance(g, (Polygon, MultiPolygon)):
        polys = g.geoms if isinstance(g, MultiPolygon) else [g]
        return unary_union([Polygon([c[:2] for c in p.exterior.coords], [[c[:2] for c in r.coords] for r in p.interiors])
                            for p in polys]).buffer(0)
    if isinstance(g, (LineString, MultiLineString)):
        lines = g.geoms if isinstance(g, MultiLineString) else [g]
        return MultiLineString([[c[:2] for c in l.coords] for l in lines])
    return g


def osm_highways():
    to_utm = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)
    out = []
    for e in json.loads((RAW / "osm_features.json").read_text())["elements"]:
        t = e.get("tags", {})
        if e["type"] != "way" or "highway" not in t or len(e.get("geometry", [])) < 2:
            continue
        xs, ys = to_utm.transform([p["lon"] for p in e["geometry"]], [p["lat"] for p in e["geometry"]])
        out.append((LineString(zip(xs, ys)), t))
    return out


# ----------------------------------------------------------------------------- masks

HW_WIDTH = {"primary": 7, "secondary": 7, "tertiary": 6.5, "unclassified": 5.5, "residential": 5, "living_street": 4.5,
            "service": 3.5, "pedestrian": 5, "footway": 1.8, "steps": 2.2, "path": 1.3, "track": 3.0, "cycleway": 2}
UNPAVED = {"unpaved", "dirt", "ground", "gravel", "sand", "dirt/sand", "grass", "compacted", "fine_gravel"}


def mask_layers(island):
    asphalt, paving, dirt = [], [], []
    for g, p in dbgt("01_area_stradale"):
        asphalt.append(g)
    for g, p in dbgt("01_area_circolazione_pedonale"):
        paving.append(g)
    for line, t in osm_highways():
        hw = t["highway"]
        w = HW_WIDTH.get(hw)
        if not w:
            continue
        geom = line.buffer(w / 2, cap_style="flat" if hw == "steps" else "round")
        unpaved = t.get("surface") in UNPAVED or hw in ("track", "path") and t.get("surface") not in ("asphalt", "paved", "concrete")
        if unpaved:
            dirt.append(geom)
        elif hw in ("pedestrian", "footway", "steps") or t.get("surface") in ("sett", "paving_stones", "cobblestone"):
            paving.append(geom)
        else:
            asphalt.append(geom)
    cover = []  # (geometry, code), painted in this order
    for g, p in dbgt("06_coltura_agricola") + dbgt("06_pascolo_incolto"):
        cover.append((g, 64))
    for g, p in dbgt("06_bosco"):
        cover.append((g, 192 if "conifere" in (p.get("tipo") or "") or "latifoglie" in (p.get("tipo") or "") else 128))
    for g in dirt:
        cover.append((g, 255))
    return asphalt, paving, cover


def build_masks(tiles, island):
    asphalt, paving, cover = mask_layers(island)
    trees = {k: STRtree([g for g in v]) for k, v in (("a", asphalt), ("p", paving))}
    ctree = STRtree([g for g, _ in cover])
    out = OUT / "masks"
    out.mkdir(parents=True, exist_ok=True)
    from PIL import Image
    for t in tiles:
        b = tile_bounds(t["x"], t["y"])
        tr = from_bounds(*b, MASK_PX, MASK_PX)
        img = np.zeros((MASK_PX, MASK_PX, 3), np.uint8)
        for ch, key, src in ((0, "a", asphalt), (1, "p", paving)):
            idx = trees[key].query(Polygon.from_bounds(*b))
            if len(idx):
                img[..., ch] = rasterize([(src[i], 255) for i in idx], out_shape=(MASK_PX, MASK_PX), transform=tr,
                                         fill=0, dtype="uint8", all_touched=False)
        idx = sorted(ctree.query(Polygon.from_bounds(*b)))
        if idx:
            img[..., 2] = rasterize([(cover[i][0], cover[i][1]) for i in idx], out_shape=(MASK_PX, MASK_PX),
                                    transform=tr, fill=0, dtype="uint8", merge_alg=rasterio.enums.MergeAlg.replace)
        Image.fromarray(img).save(out / f"{tile_key(t['x'], t['y'])}.png", optimize=True)


# ----------------------------------------------------------------------------- geometry helpers

class Chunked:
    """Per-chunk triangle soup with the attributes of the walls GLBs."""

    def __init__(self):
        self.parts = defaultdict(lambda: {"pos": [], "nrm": [], "col": [], "uv": [], "idx": [], "n": 0})

    def add(self, cx, cy, pos, nrm, col, uv, tris):
        c = self.parts[(cx, cy)]
        pos = np.asarray(pos, np.float32)
        c["pos"].append(pos)
        c["nrm"].append(np.asarray(nrm, np.float32).reshape(-1, 3) if np.ndim(nrm) > 1 else np.tile(np.asarray(nrm, np.float32), (len(pos), 1)))
        c["col"].append(np.tile(np.asarray(col, np.uint8), (len(pos), 1)))
        c["uv"].append(np.asarray(uv, np.float32))
        c["idx"].append(np.asarray(tris, np.uint32).reshape(-1, 3) + c["n"])
        c["n"] += len(pos)

    def write(self, folder):
        folder.mkdir(parents=True, exist_ok=True)
        for f in folder.glob("*.glb"):
            f.unlink()
        index = []
        for (cx, cy), c in sorted(self.parts.items()):
            if not c["n"]:
                continue
            write_glb(folder / f"{cx}_{cy}.glb", {"POSITION": np.concatenate(c["pos"]), "NORMAL": np.concatenate(c["nrm"]),
                                                  "COLOR_0": np.concatenate(c["col"]), "TEXCOORD_0": np.concatenate(c["uv"])},
                      np.concatenate(c["idx"]).ravel(), normalized=("COLOR_0",))
            index.append({"x": cx, "y": cy, "tris": int(sum(len(i) for i in c["idx"]))})
        return index


def chunk_of(x, y):
    cx, cy = int(math.floor((x - ORIGIN[0]) / CHUNK)), int(math.floor((y - ORIGIN[1]) / CHUNK))
    return cx, cy, (ORIGIN[0] + cx * CHUNK, ORIGIN[1] + cy * CHUNK)


def local(x, y, z, base):
    return np.stack([np.asarray(x) - base[0], np.asarray(z), -(np.asarray(y) - base[1])], -1)


def resample(line: LineString, step: float) -> np.ndarray:
    n = max(int(math.ceil(line.length / step)), 1)
    d = np.linspace(0, line.length, n + 1)
    return np.array([line.interpolate(v).coords[0] for v in d])


def hexc(h, a):
    return [int(h[i:i + 2], 16) for i in (1, 3, 5)] + [a]


# ----------------------------------------------------------------------------- walls

WALLS = {
    # kind: (height, thickness, colour, code)
    "muro a secco": (1.0, 0.6, "#a59b88", STONE),
    "muro in muratura": (1.8, 0.35, "#ddd3c0", PLASTER),
    "muro di sostegno": (1.2, 0.5, "#a39886", STONE),
    "terrazzamento agricolo": (0.9, 0.55, "#a59b88", STONE),
    "muro d'ala": (1.2, 0.5, "#a39886", STONE),
    "rete metallica": (1.5, 0.0, "#6d6c66", FENCE),
    "recinzione": (1.3, 0.0, "#5f5c55", FENCE),
    "siepe": (1.6, 0.9, "#4c6638", HEDGE),
}


def add_wall(out: Chunked, line: LineString, kind: str, R: Rasters, rnd: int):
    H, T, color, code = WALLS[kind]
    H *= 0.85 + 0.3 * ((rnd % 100) / 100)
    pts = resample(line, 3.0)
    if len(pts) < 2:
        return
    g = R.ground_at(pts[:, 0], pts[:, 1])
    mid = pts.mean(0)
    cx, cy, base = chunk_of(*mid)
    col = hexc(color, code)
    d = np.diff(pts, axis=0)
    L = np.hypot(d[:, 0], d[:, 1])
    keep = L > 0.05
    if not keep.any():
        return
    along = np.concatenate([[0], np.cumsum(L)])
    for i in np.nonzero(keep)[0]:
        a, b = pts[i], pts[i + 1]
        ga, gb = g[i], g[i + 1]
        u = d[i] / L[i]
        nrm2 = np.array([u[1], -u[0]])  # right-hand normal (east, north)
        n3 = [nrm2[0], 0, -nrm2[1]]
        u0, u1 = along[i], along[i + 1]
        if T == 0.0:  # fence: one double-sided quad
            P = local([a[0], b[0], b[0], a[0]], [a[1], b[1], b[1], a[1]], [ga - 0.2, gb - 0.2, gb + H, ga + H], base)
            out.add(cx, cy, P, n3, col, [[u0, -0.2], [u1, -0.2], [u1, H], [u0, H]], [[0, 1, 2], [0, 2, 3]])
            continue
        o = nrm2 * T / 2
        # extend each box a little along the line so joints close
        ea, eb = a - u * T * 0.3, b + u * T * 0.3
        ar, br, al, bl = ea + o, eb + o, ea - o, eb - o
        za, zb = ga + H, gb + H
        ba, bb = ga - 0.3, gb - 0.3
        # right side, left side, top
        out.add(cx, cy, local([ar[0], br[0], br[0], ar[0]], [ar[1], br[1], br[1], ar[1]], [ba, bb, zb, za], base), n3, col,
                [[u0, -0.3], [u1, -0.3], [u1, H], [u0, H]], [[0, 1, 2], [0, 2, 3]])
        out.add(cx, cy, local([bl[0], al[0], al[0], bl[0]], [bl[1], al[1], al[1], bl[1]], [bb, ba, za, zb], base),
                [-n3[0], 0, -n3[2]], col, [[u1, -0.3], [u0, -0.3], [u0, H], [u1, H]], [[0, 1, 2], [0, 2, 3]])
        out.add(cx, cy, local([al[0], bl[0], br[0], ar[0]], [al[1], bl[1], br[1], ar[1]], [za, zb, zb, za], base), [0, 1, 0], col,
                [[u0, H], [u1, H], [u1, H + T], [u0, H + T]], [[0, 2, 1], [0, 3, 2]])
    # end caps
    for i, (p, q, gg) in enumerate(((pts[0], pts[1], g[0]), (pts[-1], pts[-2], g[-1]))):
        v = (q - p) / max(np.hypot(*(q - p)), 1e-6)
        if T == 0.0:
            break
        e = p - v * T * 0.3
        o = np.array([v[1], -v[0]]) * T / 2
        r_, l_ = e + o, e - o
        P = local([l_[0], r_[0], r_[0], l_[0]], [l_[1], r_[1], r_[1], l_[1]], [gg - 0.3, gg - 0.3, gg + H, gg + H], base)
        out.add(cx, cy, P, [-v[0], 0, v[1]], col, [[0, -0.3], [T, -0.3], [T, H], [0, H]], [[0, 2, 1], [0, 3, 2]])


def build_walls(island, R: Rasters, out: Chunked):
    area = island.buffer(300)
    n = 0
    for layer in ("02_muro_divisione_arc", "02_muro_sostegno_arc", "02_elemento_divisorio"):
        for g, p in dbgt(layer):
            kind = p.get("tipo")
            if kind not in WALLS or not g.intersects(area):
                continue
            for line in (g.geoms if isinstance(g, MultiLineString) else [g]):
                if line.length > 0.5:
                    add_wall(out, line, kind, R, seed(f"{layer}{n}"))
                    n += 1
    return n


# ----------------------------------------------------------------------------- port

PORT = {
    # tipo: (top above sea level, colour, code)
    "pontile": (1.0, "#b7b1a6", CONCRETE),
    "banchina/pontile": (1.3, "#b9b3a8", CONCRETE),
    "molo": (1.8, "#bdb7ab", CONCRETE),
    "pennello": (1.5, "#958e82", ROCK),
    "barriera frangiflutti": (2.4, "#8f887c", ROCK),
}


def hero_ramps():
    """ramps of the hero areas (pipeline/heroes/*.json, rise.planes, local coordinates) as UTM polygons: the DBGT
    quay deck (flat at its top height) must not cover them"""
    from shapely.geometry import Polygon
    out = []
    for f in sorted((Path(__file__).parent / "heroes").glob("*.json")):
        for srf in json.loads(f.read_text()).get("surfaces", []):
            for pl in (srf.get("rise") or {}).get("planes", []):
                out.append(Polygon([(ORIGIN[0] + x, ORIGIN[1] - z) for x, z in pl["ring"]]).buffer(0.3))
    return unary_union(out) if out else None


def build_port(out: Chunked):
    piers = []
    ramps = hero_ramps()
    for g, p in dbgt("02_opera_portuale_plg"):
        kind = p.get("tipo")
        if kind not in PORT:
            continue
        top, color, code = PORT[kind]
        col = hexc(color, code)
        if ramps is not None and g.intersects(ramps):
            g = g.difference(ramps)
        for poly in (g.geoms if isinstance(g, MultiPolygon) else [g]):
            poly = orient(poly.simplify(0.1), 1.0)
            if poly.area < 2:
                continue
            piers.append((poly, kind))
            c = poly.centroid
            cx, cy, base = chunk_of(c.x, c.y)
            bottom = -3.0
            for ring in [list(poly.exterior.coords)] + [list(r.coords) for r in poly.interiors]:
                along = 0.0
                for (ax, ay), (bx, by) in zip(ring[:-1], ring[1:]):
                    L = math.hypot(bx - ax, by - ay)
                    if L < 0.05:
                        continue
                    nx, ny = (by - ay) / L, -(bx - ax) / L
                    P = local([ax, bx, bx, ax], [ay, by, by, ay], [bottom, bottom, top, top], base)
                    out.add(cx, cy, P, [nx, 0, -ny], col, [[along, bottom], [along + L, bottom], [along + L, top], [along, top]],
                            [[0, 1, 2], [0, 2, 3]])
                    along += L
            rings = [np.array(poly.exterior.coords[:-1])] + [np.array(r.coords[:-1]) for r in poly.interiors]
            verts = np.concatenate(rings)
            tri = earcut.triangulate_float64(verts, np.cumsum([len(r) for r in rings]).astype(np.uint32)).reshape(-1, 3)
            P = local(verts[:, 0], verts[:, 1], np.full(len(verts), top), base)
            a, b, cc = P[tri[:, 0]], P[tri[:, 1]], P[tri[:, 2]]
            flip = np.cross(b - a, cc - a)[:, 1] < 0
            tri[flip] = tri[flip][:, ::-1]
            out.add(cx, cy, P, [0, 1, 0], col, np.stack([verts[:, 0] - verts[:, 0].min(), verts[:, 1] - verts[:, 1].min()], -1), tri)
    return piers


# water kept free of moored boats (local x0, z0, x1, z1): ferry berths, empty on the 2022 orthophoto
NO_BOATS = [(3452.0, -668.0, 3500.0, -560.0)]   # ferry quay in front of Piazza Carlo Emanuele III


def place_boats(piers, island, R: Rasters):
    """Boats moored perpendicular to the long sides of piers and quays, where there is water."""
    blockers = STRtree([p for p, _ in piers])
    land = island.buffer(-1.0)
    boats = []
    for poly, kind in piers:
        if kind in ("barriera frangiflutti", "pennello"):
            continue
        ring = list(poly.exterior.coords)
        for (ax, ay), (bx, by) in zip(ring[:-1], ring[1:]):
            L = math.hypot(bx - ax, by - ay)
            if L < 8:
                continue
            ux, uy = (bx - ax) / L, (by - ay) / L
            nx, ny = uy, -ux  # outward for a CCW ring
            k = 0
            for s in np.arange(3.0, L - 2.0, 4.4):
                k += 1
                rnd = seed(f"{ax:.1f}{ay:.1f}{k}")
                if rnd % 100 < 22:
                    continue
                length = 6.0 + (rnd >> 8) % 70 / 10.0
                sail = length > 9.5 and (rnd >> 16) % 3 == 0
                px, py = ax + ux * s, ay + uy * s
                cxp, cyp = px + nx * (length / 2 + 1.0), py + ny * (length / 2 + 1.0)
                hull = LineString([(px + nx * 2.4, py + ny * 2.4), (px + nx * (length + 0.6), py + ny * (length + 0.6))]).buffer(1.2)
                if land.intersects(hull) or any(piers[i][0].intersects(hull) for i in blockers.query(hull)):
                    continue
                if R.ground_at([cxp], [cyp])[0] > 0.3 and land.contains(Point(cxp, cyp)):
                    continue
                lx, lz = cxp - ORIGIN[0], -(cyp - ORIGIN[1])
                if any(a <= lx <= c and b <= lz <= d for a, b, c, d in NO_BOATS):
                    continue
                # bow points away from the pier
                yaw = math.atan2(-nx, -(-ny))  # three.js yaw of the outward direction
                boats.append({"x": round(cxp - ORIGIN[0], 2), "z": round(-(cyp - ORIGIN[1]), 2),
                              "yaw": round(yaw, 3), "len": round(length, 1), "sail": sail, "c": rnd % 7})
    # drop overlapping boats (corners of piers)
    kept = []
    for b in boats:
        if all(math.hypot(b["x"] - o["x"], b["z"] - o["z"]) > 3.2 for o in kept[-60:]):
            kept.append(b)
    return kept


# ----------------------------------------------------------------------------- trees

def find_trees(island, R: Rasters):
    """Local maxima of the smoothed canopy height model (DSM - building DSM)."""
    with rasterio.open(WORK / "dsm.tif") as a, rasterio.open(WORK / "dsm_buildings.tif") as b:
        H, W = a.height, a.width
        t = a.transform
        B, PAD = 1500, 8
        xs, ys, hs = [], [], []
        for r0 in range(0, H, B):
            for c0 in range(0, W, B):
                win = rasterio.windows.Window(c0 - PAD if c0 else 0, r0 - PAD if r0 else 0,
                                              min(B + 2 * PAD, W - c0 + PAD), min(B + 2 * PAD, H - r0 + PAD))
                s = a.read(1, window=win)
                sb = b.read(1, window=win)
                chm = np.where((s > NODATA) & (sb > NODATA), s - sb, 0).astype(np.float32)
                chm[chm > 30] = 0
                sm = ndimage.gaussian_filter(chm, 0.8)
                mx = (sm == ndimage.maximum_filter(sm, size=5)) & (sm > 1.2)
                rr, cc = np.nonzero(mx)
                ro, co = int(win.row_off), int(win.col_off)
                inside = (rr + ro >= r0) & (rr + ro < r0 + B) & (cc + co >= c0) & (cc + co < c0 + B)
                rr, cc = rr[inside], cc[inside]
                hs.append(chm[rr, cc] * 0.6 + sm[rr, cc] * 0.4)
                xs.append(t.c + (cc + co + 0.5))
                ys.append(t.f - (rr + ro + 0.5))
    xs, ys, hs = np.concatenate(xs), np.concatenate(ys), np.concatenate(hs)
    return xs, ys, hs


def build_trees(island, R: Rasters):
    xs, ys, hs = find_trees(island, R)
    g = R.ground_at(xs, ys)
    ok = g > 0.4
    import shapely
    ok &= shapely.contains_xy(island.buffer(5), xs, ys)
    xs, ys, hs, g = xs[ok], ys[ok], hs[ok], g[ok]
    # false positives: awnings, balconies and roof edges show up in the canopy model.
    # Drop maxima next to a building, and those whose photo colour is not vegetation.
    near_bld = np.zeros(len(xs), bool)
    for dx, dy in ((0, 0), (1.5, 0), (-1.5, 0), (0, 1.5), (0, -1.5)):
        col = (xs + dx - R.x0 - 0.5); row = (R.y0 - (ys + dy) - 0.5)
        bh = ndimage.map_coordinates(R.dsb, [row, col], order=0) - ndimage.map_coordinates(R.dtm, [row, col], order=0)
        near_bld |= bh > 2.0
    rgb = R.ortho_rgb(xs, ys)
    exg = 2 * rgb[:, 1] - rgb[:, 0] - rgb[:, 2]
    bright = rgb.mean(1)
    ok = ~near_bld & (exg > -6) & (bright < 175)
    print(f"  dropped {np.sum(near_bld)} next to buildings, {np.sum(~near_bld & ~ok)} not vegetation-coloured")
    xs, ys, hs, g, rgb = xs[ok], ys[ok], hs[ok], g[ok], rgb[ok]
    # class from DBGT woods: 0 shrub, 1 broadleaf, 2 pine
    woods = [(gg, p.get("tipo") or "") for gg, p in dbgt("06_bosco")]
    conifer = unary_union([gg for gg, tp in woods if "conifere" in tp])
    is_pine = shapely.contains_xy(conifer, xs, ys)
    cls = np.where(hs < 2.5, 0, np.where(is_pine & (hs > 4), 2, 1)).astype(np.uint8)
    radius = np.where(cls == 2, 0.42 * hs, np.where(cls == 1, 0.32 * hs + 0.6, 0.45 * hs + 0.3))
    radius = np.clip(radius, 0.6, 7.0)
    print(f"  trees: {len(xs)} ({np.bincount(cls, minlength=3).tolist()} shrub/broadleaf/pine)")
    out = OUT / "trees"
    out.mkdir(parents=True, exist_ok=True)
    for f in out.glob("*.bin"):
        f.unlink()
    cxs = np.floor((xs - ORIGIN[0]) / CHUNK).astype(int)
    cys = np.floor((ys - ORIGIN[1]) / CHUNK).astype(int)
    index = []
    for cx, cy in sorted(set(zip(cxs.tolist(), cys.tolist()))):
        sel = (cxs == cx) & (cys == cy)
        bx, by = ORIGIN[0] + cx * CHUNK, ORIGIN[1] + cy * CHUNK
        n = int(sel.sum())
        i16 = np.stack([np.round((xs[sel] - bx) * 10), np.round(-(ys[sel] - by) * 10), np.round(g[sel] * 10),
                        np.round(hs[sel] * 10), np.round(radius[sel] * 10)], -1).astype("<i2")
        u8 = np.concatenate([rgb[sel].astype(np.uint8), cls[sel][:, None]], -1)
        (out / f"{cx}_{cy}.bin").write_bytes(struct.pack("<I", n) + i16.tobytes() + u8.astype(np.uint8).tobytes())
        index.append({"x": cx, "y": cy, "n": n})
    return index


# ----------------------------------------------------------------------------- main

def main():
    island = shape(json.loads((WORK / "island.geojson").read_text())["geometry"])
    world = json.loads((OUT / "world.json").read_text())
    print("masks…")
    build_masks(world["tiles"], island)
    R = Rasters()
    print("walls…")
    walls = Chunked()
    n = build_walls(island, R, walls)
    print("port…")
    piers = build_port(walls)
    boats = place_boats(piers, island, R)
    windex = walls.write(OUT / "walls")
    print(f"  {n} walls/fences, {len(piers)} port structures, {len(boats)} boats, "
          f"{sum(c['tris'] for c in windex)} triangles in {len(windex)} chunks")
    print("trees…")
    tindex = build_trees(island, R)
    write_json(OUT / "boats.json", boats)
    write_json(OUT / "details.json", {"chunk": CHUNK, "walls": windex, "trees": tindex})


if __name__ == "__main__":
    main()
