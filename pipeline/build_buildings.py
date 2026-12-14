"""Step 4: procedural buildings.

Footprints: OpenStreetMap (split house by house), with use, state and name joined from the
regional DBGT 10k; DBGT buildings missing from OSM are added.
Heights: LiDAR 2008 building DSM minus DTM inside the footprint. Pitched roofs are detected
from the spread of heights on the roof; buildings newer than 2008 get a default height.
Colours: roof from the orthophoto under the footprint, walls from a Carloforte palette.

Output: client/public/world/buildings/<cx>_<cy>.glb (1 km chunks), buildings.json and
data/work/places_buildings.json (named buildings, merged into places.json by build_places.py).

Vertex attributes for the client shader:
  COLOR_0.a   255 wall with windows, 230 ashlar wall with windows, 128 plain wall, 0 roof;
              build_facades.py refines it per side at publish (front/commercial/back/blind)
  TEXCOORD_0  (metres along the wall edge, metres above ground)
  TEXCOORD_1  (wall edge length, eave height above ground)
"""
from __future__ import annotations

import hashlib
import json
import math
from collections import defaultdict
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np
import rasterio
from PIL import Image
from pyproj import Transformer
from rasterio.features import geometry_mask
from rasterio.windows import Window
from scipy import ndimage
from shapely import STRtree
from shapely.geometry import LineString, MultiPolygon, Polygon, shape
from shapely.geometry.polygon import orient
from shapely.ops import linemerge, polygonize, split, unary_union

from common import CRS, ORIGIN, OUT, RAW, TILE, WORK, tile_key, write_json
from glb import write_glb
from overrides import load_building_overrides, override_for, replaced_buildings
from ppcs import (ROOF_FLAT_BELOW_M, block_specs, load_blocks, party_segments,
                  roof_rise, umi_volumes, weathered_roof)

CHUNK = 1000.0
NODATA = -9999.0
FLOOR = 3.0

# Carloforte facades: ochre, yellow, salmon, cream, pink, light blue, white
TOWN_PALETTE = ["#e3b96f", "#f0d494", "#e6a184", "#f2e3c8", "#e8b3a3", "#c3d6d9", "#efece4", "#d9906c",
                "#f3dcb3", "#dcc6a0"]
RURAL_PALETTE = ["#efece4", "#ece4d2", "#e6dcc6", "#f2efe8", "#ddd3bf", "#e9dfcc"]
RUIN = "#9b9284"


def hexrgb(h: str) -> np.ndarray:
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32)


def seed(key: str) -> int:
    return int(hashlib.md5(key.encode()).hexdigest()[:8], 16)


# ----------------------------------------------------------------------------- footprints

def osm_footprints():
    to_utm = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)
    data = json.loads((RAW / "osm_features.json").read_text())

    def ring(geom):
        xs, ys = to_utm.transform([p["lon"] for p in geom], [p["lat"] for p in geom])
        return list(zip(xs, ys))

    out = []
    for e in data["elements"]:
        t = e.get("tags", {})
        if "building" not in t or t.get("building") in ("no", "roof") and False:
            continue
        try:
            if e["type"] == "way" and len(e.get("geometry", [])) >= 4:
                p = Polygon(ring(e["geometry"]))
            elif e["type"] == "relation":
                outers = [LineString(ring(m["geometry"])) for m in e.get("members", [])
                          if m.get("role") == "outer" and m.get("geometry")]
                inners = [Polygon(ring(m["geometry"])) for m in e.get("members", [])
                          if m.get("role") == "inner" and m.get("geometry") and len(m["geometry"]) >= 4]
                polys = list(polygonize(linemerge(unary_union(outers))))
                if not polys:
                    continue
                p = unary_union(polys)
                for h in inners:
                    p = p.difference(h)
            else:
                continue
        except Exception:
            continue
        p = p.buffer(0)
        for part in (p.geoms if isinstance(p, MultiPolygon) else [p]):
            if part.area >= 4:
                out.append((f"osm{e['type'][0]}{e['id']}", part, t))
    return out


def dbgt_footprints():
    out = []
    for layer in ("dbgt_10k_22_v05_02_edificio_ingombro_suolo", "dbgt_10k_22_v05_02_edificio_minore_ingombro_suolo"):
        for f in json.loads((RAW / "dbgt" / f"{layer}.json").read_text())["features"]:
            g = shape(f["geometry"]).buffer(0)
            # drop the z coordinate
            g = unary_union([Polygon([(x, y) for x, y, *_ in poly.exterior.coords],
                                     [[(x, y) for x, y, *_ in r.coords] for r in poly.interiors])
                             for poly in (g.geoms if isinstance(g, MultiPolygon) else [g])])
            out.append((f["properties"]["classid"], g, f["properties"]))
    return out


def merged_footprints(island):
    from shapely.prepared import prep
    area = prep(island.buffer(200))  # computed once: buffering the coastline per building took minutes
    osm = osm_footprints()
    dbgt = dbgt_footprints()
    tree = STRtree([g for _, g, _ in dbgt])
    used = set()
    result = []
    for oid, poly, tags in osm:
        if not area.intersects(poly):
            continue
        attrs = {"osm": tags}
        best, best_a = None, 0.0
        for j in tree.query(poly):
            a = poly.intersection(dbgt[j][1]).area
            if a > best_a:
                best, best_a = j, a
        if best is not None and best_a > 0.3 * poly.area:
            attrs["dbgt"] = dbgt[best][2]
            used.add(best)
        result.append((oid, poly, attrs))
    osm_union = STRtree([p for _, p, _ in result])
    for j, (did, g, props) in enumerate(dbgt):
        if j in used or not area.intersects(g):
            continue
        covered = sum(g.intersection(result[k][1]).area for k in osm_union.query(g))
        if covered < 0.3 * g.area:
            for part in (g.geoms if isinstance(g, MultiPolygon) else [g]):
                if part.area >= 4:
                    result.append((did, part, {"dbgt": props}))
    return result


# ----------------------------------------------------------------------------- rasters

class Rasters:
    def __init__(self):
        with rasterio.open(WORK / "dtm.tif") as r:
            self.dtm = r.read(1)
            self.t = r.transform
        with rasterio.open(WORK / "dsm_buildings.tif") as r:
            self.dsb = r.read(1)
        self.x0, self.y0 = self.t.c, self.t.f
        self.ortho = {}

    def window(self, poly):
        minx, miny, maxx, maxy = poly.bounds
        c0 = max(int(math.floor(minx - self.x0)) - 1, 0)
        r0 = max(int(math.floor(self.y0 - maxy)) - 1, 0)
        c1 = min(int(math.ceil(maxx - self.x0)) + 1, self.dtm.shape[1])
        r1 = min(int(math.ceil(self.y0 - miny)) + 1, self.dtm.shape[0])
        return r0, r1, c0, c1

    def footprint_pixels(self, poly):
        r0, r1, c0, c1 = self.window(poly)
        if r1 <= r0 or c1 <= c0:
            return None
        win_t = rasterio.windows.transform(Window(c0, r0, c1 - c0, r1 - r0), self.t)
        mask = geometry_mask([poly.__geo_interface__], out_shape=(r1 - r0, c1 - c0), transform=win_t, invert=True)
        if mask.sum() >= 20:
            er = ndimage.binary_erosion(mask)
            if er.sum() >= 8:
                mask = er
        rows, cols = np.nonzero(mask)
        g = self.dtm[r0:r1, c0:c1][mask]
        s = self.dsb[r0:r1, c0:c1][mask]
        xs = self.x0 + c0 + cols + 0.5
        ys = self.y0 - (r0 + rows + 0.5)
        return g, s, xs, ys

    def ground_at(self, xs, ys):
        col = np.asarray(xs) - self.x0 - 0.5
        row = self.y0 - np.asarray(ys) - 0.5
        return ndimage.map_coordinates(self.dtm, [row, col], order=1, mode="nearest")

    def ortho_rgb(self, xs, ys):
        out = np.zeros((len(xs), 3), np.float32)
        ix = np.floor((xs - ORIGIN[0]) / TILE).astype(int)
        iy = np.floor((ys - ORIGIN[1]) / TILE).astype(int)
        for (tx, ty) in set(zip(ix.tolist(), iy.tolist())):
            k = tile_key(tx, ty)
            if k not in self.ortho:
                p = OUT / "ortho" / f"{k}.jpg"
                self.ortho[k] = np.asarray(Image.open(p).convert("RGB")) if p.exists() else None
            img = self.ortho[k]
            sel = (ix == tx) & (iy == ty)
            if img is None:
                out[sel] = 150
                continue
            n = img.shape[0]
            px = np.clip(((xs[sel] - (ORIGIN[0] + tx * TILE)) / TILE * n).astype(int), 0, n - 1)
            py = np.clip((((ORIGIN[1] + (ty + 1) * TILE) - ys[sel]) / TILE * n).astype(int), 0, n - 1)
            out[sel] = img[py, px]
        return out


# ----------------------------------------------------------------------------- analysis

def analyse(poly, attrs, R: Rasters):
    """Heights relative to ground: (ground, eave, ridge or None, kind)."""
    d = attrs.get("dbgt") or {}
    osm = attrs.get("osm") or {}
    ruin = d.get("stato") == "diruto, rudere" or osm.get("building") == "ruins" or osm.get("ruins") == "yes"
    px = R.footprint_pixels(poly)
    ground = None
    rel = np.array([])
    if px is not None:
        g, s, xs, ys = px
        ok = (g != NODATA) & (s != NODATA)
        if ok.any():
            ground = float(np.percentile(g[ok], 20))
            rel = (s[ok] - g[ok])
    if ground is None:
        c = poly.representative_point()
        ground = float(R.ground_at([c.x], [c.y])[0])

    levels = osm.get("building:levels")
    try:
        levels = float(levels) if levels else None
    except ValueError:
        levels = None

    if rel.size >= 4 and np.percentile(rel, 80) >= 2.0:
        h05, h20, h70, h97 = np.percentile(rel, [5, 20, 70, 97])
        spread = h97 - h05
        if ruin:
            return ground, float(np.clip(h70, 1.0, 4.0)), None, "ruin"
        if 0.9 <= spread <= 7.0 and poly.area <= 900 and h05 >= 1.8:
            eave = max(float(h05), 2.4)
            ridge = max(float(h97), eave + 0.8)
            return ground, eave, min(ridge, eave + 6.0), "pitched"
        return ground, float(np.clip(h70, 2.4, 60.0)), None, "flat"
    # no LiDAR evidence (built after 2008, or tiny): defaults
    if ruin:
        return ground, 2.0, None, "ruin"
    if levels:
        return ground, levels * FLOOR + 0.5, None, "flat"
    small = poly.area < 25
    return ground, 2.6 if small else 6.5, None, "flat"


# ----------------------------------------------------------------------------- geometry

class Mesh:
    def __init__(self):
        self.pos, self.nrm, self.col, self.uv0, self.uv1, self.idx = [], [], [], [], [], []
        self.n = 0

    def add(self, pos, nrm, col, uv0, uv1, tris):
        pos = np.asarray(pos, np.float32)
        k = len(pos)
        self.pos.append(pos)
        self.nrm.append(np.broadcast_to(np.asarray(nrm, np.float32), (k, 3)) if np.ndim(nrm) == 1 else np.asarray(nrm, np.float32))
        self.col.append(np.broadcast_to(np.asarray(col, np.uint8), (k, 4)))
        self.uv0.append(np.asarray(uv0, np.float32))
        self.uv1.append(np.broadcast_to(np.asarray(uv1, np.float32), (k, 2)) if np.ndim(uv1) == 1 else np.asarray(uv1, np.float32))
        self.idx.append(np.asarray(tris, np.uint32) + self.n)
        self.n += k

    def arrays(self):
        return (np.concatenate(self.pos), np.concatenate(self.nrm), np.concatenate(self.col),
                np.concatenate(self.uv0), np.concatenate(self.uv1), np.concatenate(self.idx).ravel())


def to3(x, y, z, base):
    """UTM (x east, y north, z up) -> chunk-local three.js (x east, y up, z south)."""
    return [x - base[0], z, -(y - base[1])]


def roof_height_fn(poly, eave, ridge, axis=None):
    if ridge is None:
        return (lambda x, y: np.full(np.shape(x), eave)), None
    rect = poly.minimum_rotated_rectangle
    c = np.array(rect.exterior.coords[:4])
    if axis is not None:
        # a PPCS UMI volume is deeper than wide, so its long axis points at the
        # street; the ridge runs along the block axis (parallel to the street,
        # as in the PPCS profiles), not front-to-back over each house
        u = np.asarray(axis, float)
        u = u / np.linalg.norm(u)
        w = np.array([-u[1], u[0]])
        proj = np.asarray(poly.exterior.coords) @ w
        half = (proj.max() - proj.min()) / 2
        center = np.array([poly.centroid.x, poly.centroid.y])
        center = center + w * ((proj.max() + proj.min()) / 2 - center @ w)
    else:
        e1, e2 = c[1] - c[0], c[2] - c[1]
        long_, short = (e1, e2) if np.linalg.norm(e1) >= np.linalg.norm(e2) else (e2, e1)
        u = long_ / np.linalg.norm(long_)
        w = np.array([-u[1], u[0]])
        half = np.linalg.norm(short) / 2
        center = c.mean(0)

    def fn(x, y):
        d = np.abs((np.asarray(x) - center[0]) * w[0] + (np.asarray(y) - center[1]) * w[1])
        return eave + (ridge - eave) * np.clip(1 - d / max(half, 0.5), 0, 1)

    ridge_line = LineString([center - u * 1e4, center + u * 1e4])
    return fn, (center, w, ridge_line)


def ring_with_ridge(coords, ridge):
    """Insert the points where the ridge crosses the ring, so wall tops follow the roof."""
    if ridge is None:
        return coords
    center, w, _ = ridge
    out = []
    for a, b in zip(coords[:-1], coords[1:]):
        out.append(a)
        sa = (a[0] - center[0]) * w[0] + (a[1] - center[1]) * w[1]
        sb = (b[0] - center[0]) * w[0] + (b[1] - center[1]) * w[1]
        if sa * sb < 0:
            t = sa / (sa - sb)
            out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
    out.append(coords[-1])
    return out


def _party_cover(party, ax, ay, bx, by):
    """Cover height (m above ground) of the party segment over this edge.

    ``party`` segments are (ax, ay, bx, by, cover_h) in the same UTM
    frame as the edge. A segment covers the edge when it is collinear
    (within 0.25 m) and overlaps more than half its length; the tallest
    covering neighbour wins. None when the edge is a street front.
    """
    L = math.hypot(bx - ax, by - ay)
    if L < 0.05:
        return None
    ux, uy = (bx - ax) / L, (by - ay) / L
    best = None
    for px, py, qx, qy, cover_h in party:
        # perpendicular distance of both segment ends from the edge line
        if abs((px - ax) * uy - (py - ay) * ux) > 0.25:
            continue
        if abs((qx - ax) * uy - (qy - ay) * ux) > 0.25:
            continue
        t0 = (px - ax) * ux + (py - ay) * uy
        t1 = (qx - ax) * ux + (qy - ay) * uy
        overlap = min(L, max(t0, t1)) - max(0.0, min(t0, t1))
        if overlap > 0.5 * L and (best is None or cover_h > best):
            best = cover_h
    return best


def build_one(mesh: Mesh, poly, ground, eave, ridge, kind, wall_rgb, roof_rgb, base, R: Rasters, windows: bool = True,
              ashlar: bool = False, ppcs: bool = False, roof_axis=None, party=None):
    # PPCS polygons are Tav. 8 vector outlines: 0.3 m simplification drops
    # digitising jitter without moving a visible corner (issue #261)
    poly = orient(poly.simplify(0.3 if ppcs else 0.15), 1.0)
    if poly.is_empty or not isinstance(poly, Polygon) or poly.area < 2:
        return
    fn, rdg = roof_height_fn(poly, eave, ridge, roof_axis)
    # wall code in the colour alpha: 255 plaster + windows, 230 ashlar + windows, 128 plain, 0 roof;
    # 247 is a PPCS surveyed wall (build_facades keeps the -8 offset per side): the client shader
    # divides its eave into whole storeys, so window rows fill the surveyed height exactly
    win = (230 if ashlar else 247 if ppcs else 255) if windows and kind in ("flat", "pitched") and eave >= 2.3 else 128
    wall_col = list(wall_rgb.astype(np.uint8)) + [win]
    rings = [list(poly.exterior.coords)] + [list(r.coords) for r in poly.interiors]
    for ring in rings:
        ring = ring_with_ridge(ring, rdg)
        xs = np.array([p[0] for p in ring])
        ys = np.array([p[1] for p in ring])
        zfoot = R.ground_at(xs, ys)
        zbot = np.minimum(zfoot, ground) - 1.0
        ztop = ground + fn(xs, ys)
        for i in range(len(ring) - 1):
            ax, ay, bx, by = xs[i], ys[i], xs[i + 1], ys[i + 1]
            L = math.hypot(bx - ax, by - ay)
            if L < 0.05:
                continue
            zb_a, zb_b = zbot[i], zbot[i + 1]
            if party:
                # a party wall below the neighbour's eave is inside the
                # neighbour's volume: start the quad at the cover height
                # (0.3 m safety for ground differences), or skip it when
                # the neighbour covers the whole edge. UVs keep the
                # ground-relative v, so window rows stay aligned.
                cover = _party_cover(party, ax, ay, bx, by)
                if cover is not None:
                    zb_a = max(zb_a, ground + cover - 0.3)
                    zb_b = max(zb_b, ground + cover - 0.3)
                    if zb_a >= ztop[i] and zb_b >= ztop[i + 1]:
                        continue
            nx, ny = (by - ay) / L, -(bx - ax) / L
            P = [to3(ax, ay, zb_a, base), to3(bx, by, zb_b, base),
                 to3(bx, by, ztop[i + 1], base), to3(ax, ay, ztop[i], base)]
            uv = [(0, zbot[i] - ground), (L, zbot[i + 1] - ground), (L, ztop[i + 1] - ground), (0, ztop[i] - ground)]
            mesh.add(P, [nx, 0, -ny], wall_col, uv, [L, eave], [[0, 1, 2], [0, 2, 3]])
    if kind == "ruin":
        return
    roof_col = list(roof_rgb.astype(np.uint8)) + [0]
    # The roof is split by the ridge line and earcut per piece: each
    # slope of roof_height_fn is a plane, so the split triangulation is
    # exact with shared vertices. (A Delaunay over boundary+ridge points
    # subdivided every 2 m cost ~28 triangles per PPCS house for the
    # same surface; earcut over the unsplit boundary would fold a slope
    # along a party-wall diagonal, which the split prevents.)
    pieces = [poly]
    if rdg is not None:
        try:
            pieces = [g for g in split(poly, rdg[2]).geoms if isinstance(g, Polygon) and g.area > 0.01]
        except Exception:
            pieces = [poly]
    for piece in pieces:
        piece = orient(piece, 1.0)
        rings2 = [np.array(piece.exterior.coords[:-1])] + [np.array(r.coords[:-1]) for r in piece.interiors]
        verts = np.concatenate(rings2)
        ends = np.cumsum([len(r) for r in rings2]).astype(np.uint32)
        try:
            tri = earcut.triangulate_float64(verts, ends).reshape(-1, 3)
        except Exception:
            continue
        if len(tri) == 0:
            continue
        z = ground + fn(verts[:, 0], verts[:, 1])
        P = np.array([to3(x, y, zz, base) for (x, y), zz in zip(verts, z)], np.float32)
        a, b, c = P[tri[:, 0]], P[tri[:, 1]], P[tri[:, 2]]
        nrm = np.cross(b - a, c - a)
        flip = nrm[:, 1] < 0
        tri[flip] = tri[flip][:, ::-1]
        nrm[flip] *= -1
        n = nrm.sum(0)
        n /= max(np.linalg.norm(n), 1e-6)
        mesh.add(P, n, roof_col, np.zeros((len(P), 2)), [0, eave], tri)


# ----------------------------------------------------------------------------- main

def added_footprints(overrides):
    """Buildings missing from OSM and DBGT, drawn by contributors ('add_<name>' overrides)."""
    from shapely.geometry import Polygon
    out = []
    for oid, o in sorted(overrides.items()):
        if oid.startswith("add_") and o.get("footprint"):
            out.append((oid, Polygon([(ORIGIN[0] + x, ORIGIN[1] - z) for x, z in o["footprint"]]), {"added": True}))
    return out


def all_footprints(island, overrides, carve="models"):
    """OSM + DBGT footprints, the buildings added by contributors, split row houses, minus the outlines of the
    models that carve (carve: a shapely area in local x/z, or "models" to read them from assets/models)."""
    if carve == "models":
        from overrides import carved_area
        carve = carved_area()
    fps = apply_carves(apply_splits(merged_footprints(island) + added_footprints(overrides), overrides), carve)
    return apply_ppcs_blocks(fps)


_PPCS_SPECS = None


def apply_ppcs_blocks(fps):
    """Split the generated footprints of a PPCS block spec into its UMI volumes.

    Each part keeps the footprint's attributes plus ``ppcs`` (the UMI code and
    surveyed height, read by describe) and ``ppcs_seed`` (the footprint id, so
    the wall colour stays the one the fused block had: the PPCS step changes
    heights and roofs, not colours, until the colour plan lands). Parts are
    '<id>#<k>' in street order, like split_x parts. A footprint the spec names
    but the data no longer has is left alone; audit_ppcs.py reports it.
    """
    global _PPCS_SPECS
    if _PPCS_SPECS is None:
        _PPCS_SPECS = block_specs(Path(__file__).parent)
    entries = load_blocks(Path(__file__).parent)
    if entries:
        # whole centre: generated footprints mostly inside the applied UMI
        # polygons are replaced by the UMI volumes themselves (local x/z
        # polygons flipped to UTM); excluded UMI keep their building
        from shapely.ops import unary_union
        union_local = unary_union([e["polygon"] for e in entries])
        kept = []
        for oid, poly, attrs in fps:
            local = Polygon([(x - ORIGIN[0], -(y - ORIGIN[1]))
                             for x, y in poly.exterior.coords])
            if (local.is_valid and local.area > 0
                    and local.intersection(union_local).area > 0.5 * local.area):
                continue
            kept.append((oid, poly, attrs))
        party = party_segments(entries)
        for e in entries:
            poly_utm = Polygon([(ORIGIN[0] + x, ORIGIN[1] - z)
                                for x, z in e["polygon"].exterior.coords])
            # party segments local x/z -> UTM, cover = neighbour eave
            segs = [(ORIGIN[0] + s["a"][0], ORIGIN[1] - s["a"][1],
                     ORIGIN[0] + s["b"][0], ORIGIN[1] - s["b"][1],
                     s["cover_h"]) for s in party.get(e["code"], [])]
            kept.append((f"ppcs{e['code']}", poly_utm,
                         {"ppcs": {"code": e["code"], "height": e["height"],
                                   "verified": True, "depth_m": e["depth_m"],
                                   "axis": [e["axis"][0], -e["axis"][1]],
                                   "rgb": e["rgb"], "party": segs}}))
        return kept
    if not _PPCS_SPECS:
        return fps
    by_id = {}
    for spec in _PPCS_SPECS:
        # spec axis is local x/z; footprints here are UTM (y north), so flip it
        utm_spec = {**spec, "axis_local": [spec["axis_local"][0], -spec["axis_local"][1]]}
        present = {oid: poly for oid, poly, _ in fps if oid in spec["footprints"]}
        for v in umi_volumes(utm_spec, present):
            by_id.setdefault(v["footprint"], []).append(v)
    if not by_id:
        return fps
    out = []
    for oid, poly, attrs in fps:
        volumes = by_id.get(oid)
        if not volumes:
            out.append((oid, poly, attrs))
            continue
        for k, v in enumerate(volumes, 1):
            part_attrs = {**attrs, "ppcs_seed": oid,
                          "ppcs": {"code": v["code"], "height": v["umi"].height_m,
                                   "verified": v["umi"].verified, "depth_m": v["depth_m"],
                                   "axis": v["axis"]}}
            out.append((f"{oid}#{k}", v["poly"], part_attrs))
    return out


def apply_carves(fps, carve):
    """Cut the footprints by `carve` (local x/z): a house modelled by hand inside a block mapped as one building
    takes its place, the rest of the block stays. Pieces under 3 m2 or narrower than 0.8 m are dropped; the largest
    piece keeps the id, the others get '<id>~2'.."""
    if carve is None or carve.is_empty:
        return fps
    from shapely.affinity import affine_transform
    cut = affine_transform(carve.buffer(0.05), [1, 0, 0, -1, ORIGIN[0], ORIGIN[1]])   # local x/z -> UTM
    out = []
    for oid, poly, attrs in fps:
        if not poly.intersects(cut):
            out.append((oid, poly, attrs))
            continue
        rest = poly.difference(cut)
        pieces = sorted((g for g in getattr(rest, "geoms", [rest])
                         if g.geom_type == "Polygon" and g.area >= 3 and not g.buffer(-0.4).is_empty),
                        key=lambda g: -g.area)
        for k, g in enumerate(pieces):
            out.append((oid if k == 0 else f"{oid}~{k + 1}", g, attrs))
    return out


def apply_splits(fps, overrides):
    """Cut footprints listed with split_x into parts '<id>#1'.. (west to east)."""
    from shapely.geometry import box as sbox
    out = []
    for oid, poly, attrs in fps:
        xs = (overrides.get(oid) or {}).get("split_x")
        if not xs:
            out.append((oid, poly, attrs))
            continue
        cuts = [-1e9] + sorted(ORIGIN[0] + float(x) for x in xs) + [1e9]
        k = 0
        for a, b in zip(cuts[:-1], cuts[1:]):
            k += 1
            part = poly.intersection(sbox(a, poly.bounds[1] - 1, b, poly.bounds[3] + 1))
            geoms = [g for g in getattr(part, "geoms", [part]) if g.geom_type == "Polygon" and g.area > 3]
            if geoms:
                out.append((f"{oid}#{k}", max(geoms, key=lambda g: g.area), attrs))
    return out


def town_centre(fps, island):
    for _, poly, attrs in fps:
        nome = (attrs.get("dbgt") or {}).get("nome")
        if nome and "MUNICIPIO" in nome:
            return poly.centroid
    return island.centroid


def chunk_key(poly):
    c = poly.centroid
    return (int(math.floor((c.x - ORIGIN[0]) / CHUNK)), int(math.floor((c.y - ORIGIN[1]) / CHUNK)))


def describe(oid, poly, attrs, R: Rasters, town, override: dict | None = None):
    """Everything the generator decides about one building, with community overrides applied."""
    ground, eave, ridge, kind = analyse(poly, attrs, R)
    o = override or {}
    rnd = seed(attrs.get("ppcs_seed", oid))
    if kind == "ruin":
        wall = hexrgb(RUIN)
    else:
        pal = TOWN_PALETTE if poly.centroid.distance(town) < 900 else RURAL_PALETTE
        wall = hexrgb(pal[rnd % len(pal)]) * (0.94 + 0.06 * ((rnd >> 8) % 100) / 100)
    px = R.footprint_pixels(poly)
    roof = np.median(R.ortho_rgb(px[2], px[3]), 0) if px is not None and len(px[2]) else hexrgb("#b5553a")
    ppcs = attrs.get("ppcs")
    if ppcs:
        # surveyed height as the eave, contained roof rise (ppcs.roof_rise):
        # the LiDAR pair on the fused block is what the audit found wrong
        eave = float(ppcs["height"])
        if ppcs.get("rgb"):
            wall = np.array(ppcs["rgb"], float)
        rise = roof_rise(ppcs["depth_m"])
        if rise < ROOF_FLAT_BELOW_M:
            ridge, kind = None, "flat"
        else:
            ridge, kind = eave + rise, "pitched"
        roof = np.array(weathered_roof(roof), float)
    if "eave" in o:
        eave = float(o["eave"])
    if o.get("roof") == "flat":
        ridge, kind = None, "flat"
    elif o.get("roof") == "pitched":
        kind = "pitched"
        ridge = float(o.get("ridge") or (ridge if ridge else eave + 2.0))
    elif o.get("roof") == "none":
        ridge, kind = None, "ruin"
    elif "ridge" in o and o["ridge"]:
        ridge, kind = float(o["ridge"]), "pitched"
    if "wall_color" in o:
        wall = hexrgb(o["wall_color"])
    if "roof_color" in o:
        roof = hexrgb(o["roof_color"])
    windows = o.get("windows", True)
    return {"ground": ground, "eave": eave, "ridge": ridge, "kind": kind, "wall": wall, "roof": roof, "windows": windows,
            "ashlar": o.get("wall_finish") == "ashlar", "style": o, "ppcs": bool(ppcs), "roof_axis": (ppcs or {}).get("axis"),
            "party": (ppcs or {}).get("party")}


def to_hex(rgb) -> str:
    return "#" + "".join(f"{int(np.clip(v, 0, 255)):02x}" for v in rgb)


def main(only_chunks: set[tuple[int, int]] | None = None):
    island = shape(json.loads((WORK / "island.geojson").read_text())["geometry"])
    overrides = load_building_overrides()
    fps = merged_footprints(island)
    town = town_centre(fps, island)
    fps = all_footprints(island, overrides)
    print(f"{len(fps)} footprints")
    R = Rasters()
    hidden = replaced_buildings()

    places = []
    catalog = []
    chunks: dict[tuple[int, int], Mesh] = defaultdict(Mesh)
    stats = defaultdict(int)
    for n, (oid, poly, attrs) in enumerate(fps):
        ck = chunk_key(poly)
        if only_chunks is not None and ck not in only_chunks:
            continue
        chunks[ck]  # a chunk whose buildings are all hidden still gets rewritten
        if oid in hidden or oid.split("~")[0] in hidden or oid.split("#")[0] in hidden:
            stats["hidden"] += 1
            continue
        d = describe(oid, poly, attrs, R, town, override_for(oid, overrides))
        stats[d["kind"]] += 1
        base = (ORIGIN[0] + ck[0] * CHUNK, ORIGIN[1] + ck[1] * CHUNK)
        build_one(chunks[ck], poly, d["ground"], d["eave"], d["ridge"], d["kind"], d["wall"], d["roof"], base, R,
                  windows=d["windows"], ashlar=d["ashlar"], ppcs=d["ppcs"], roof_axis=d["roof_axis"],
                  party=d.get("party"))
        c = poly.centroid
        dg = attrs.get("dbgt") or {}
        name = dg.get("nome") or (attrs.get("osm") or {}).get("name")
        if name and poly.area > 30:
            places.append({"name": name.strip().title(), "x": round(c.x - ORIGIN[0], 1), "z": round(-(c.y - ORIGIN[1]), 1),
                           "y": round(d["ground"] + (d["ridge"] or d["eave"]), 1)})
        catalog.append({"id": oid, "chunk": list(ck), "x": round(c.x - ORIGIN[0], 1), "z": round(-(c.y - ORIGIN[1]), 1),
                        "footprint": [[round(x - ORIGIN[0], 2), round(-(y - ORIGIN[1]), 2)] for x, y in poly.exterior.coords],
                        "area": round(poly.area, 1), "ground": round(d["ground"], 2), "eave": round(d["eave"], 2),
                        "ridge": round(d["ridge"], 2) if d["ridge"] else None, "kind": d["kind"],
                        "wall_color": to_hex(d["wall"]), "roof_color": to_hex(d["roof"]), "windows": d["windows"],
                        "use": dg.get("uso"), "state": dg.get("stato"), "name": name,
                        "osm": {k: v for k, v in (attrs.get("osm") or {}).items() if not k.startswith("addr:")} or None,
                        "address": " ".join(filter(None, [(attrs.get("osm") or {}).get("addr:street"),
                                                          (attrs.get("osm") or {}).get("addr:housenumber")])) or None,
                        "override": oid.split("#")[0] in overrides, "ppcs": (attrs.get("ppcs") or {}).get("code")})
        if n % 1000 == 0:
            print(f"  {n}/{len(fps)}")
    print(dict(stats))

    out = OUT / "buildings"
    out.mkdir(parents=True, exist_ok=True)
    old_index = {}
    if only_chunks is None:
        for f in out.glob("*.glb"):
            f.unlink()
    elif (OUT / "buildings.json").exists():
        old_index = {(c["x"], c["y"]): c for c in json.loads((OUT / "buildings.json").read_text())["chunks"]}
    total = 0
    for (cx, cy), m in sorted(chunks.items()):
        path = out / f"{cx}_{cy}.glb"
        if not m.pos:
            path.unlink(missing_ok=True)
            old_index.pop((cx, cy), None)
            continue
        pos, nrm, col, uv0, uv1, idx = m.arrays()
        total += write_glb(path, {"POSITION": pos, "NORMAL": nrm, "COLOR_0": col, "TEXCOORD_0": uv0, "TEXCOORD_1": uv1}, idx,
                           normalized=("COLOR_0",))
        old_index[(cx, cy)] = {"x": cx, "y": cy, "tris": int(len(idx) // 3)}
    index = [old_index[k] for k in sorted(old_index)]
    print(f"{len(chunks)} chunks written, {total / 1e6:.1f} MB")
    write_json(OUT / "buildings.json", {"chunk": CHUNK, "chunks": index})
    # the catalog (read by the MCP server) is merged chunk by chunk on partial runs
    cat_path = WORK / "buildings_catalog.json"
    if only_chunks is not None and cat_path.exists():
        keep = [b for b in json.loads(cat_path.read_text()) if tuple(b["chunk"]) not in only_chunks]
        catalog = keep + catalog
    write_json(cat_path, sorted(catalog, key=lambda b: b["id"]))
    if only_chunks is None:
        seen = {}
        for p in places:
            seen.setdefault(p["name"], p)
        write_json(WORK / "places_buildings.json", sorted(seen.values(), key=lambda p: p["name"]))


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--chunks", help="only rebuild these 1 km chunks, e.g. 3_-1,3_0")
    a = ap.parse_args()
    only = {tuple(int(v) for v in c.split("_")) for c in a.chunks.split(",")} if a.chunks else None
    main(only)
