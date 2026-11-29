"""Step 8: hero areas, places modelled in more detail than the procedural town.

For each area in HEROES:
- facade details on every wall that faces the open space: window frames, sills and
  lintels aligned with the shader-drawn windows, balconies with iron railings, string
  courses, a plinth and a cornice under the eaves (hero/<id>.glb, wall material codes);
- the trees measured on the 2022 orthophoto (positions, crown radius) with heights from
  the LiDAR, for the client to build as detailed trees;
- an exclusion circle where the generic LiDAR trees and street lamps are not drawn.
Output: client/public/world/hero.json and hero/<id>.glb
"""
from __future__ import annotations

import json
import math

import numpy as np
from shapely.geometry import LineString, Point, shape
from shapely.geometry.polygon import orient
from shapely.ops import unary_union
from pyproj import Transformer

from build_buildings import (FLOOR, RURAL_PALETTE, TOWN_PALETTE, Rasters, analyse, hexrgb, merged_footprints,
                             ring_with_ridge, roof_height_fn, seed)
from build_details import Chunked
from common import CRS, ORIGIN, OUT, RAW, WORK, write_json
from glb import write_glb

CELL_W = 3.1  # must match the building shader
PLASTER, CONCRETE, RAILING = 200, 230, 96

HEROES = [{
    "id": "piazza_repubblica",
    "name": "Piazza della Repubblica (piazza dei 4 alberi)",
    "centre": (3314.6, -648.8),        # local x, z
    "radius": 30.0,                    # facades within this distance of the centre
    "exclude": 26.0,                   # no generic trees / lamps within this radius
    "osm_names": ["Piazza della Repubblica"],
    # crowns measured on the 2022 orthophoto (12 cm/px); heights: LiDAR 2008 (9-10 m) + growth
    "trees": [
        {"x": 3310.6, "z": -659.6, "r": 5.6, "h": 10.5},
        {"x": 3324.2, "z": -657.8, "r": 7.3, "h": 11.5},
        {"x": 3311.6, "z": -641.6, "r": 7.2, "h": 11.5},
        {"x": 3321.6, "z": -639.4, "r": 7.8, "h": 12.0},
    ],
    "balcony_share": 0.55,
}]


def to_utm(x, z):
    return ORIGIN[0] + x, ORIGIN[1] - z


def local(x, y, z, base):
    return [x - base[0], z, -(y - base[1])]


class Boxes:
    """Axis-aligned boxes in a wall frame (along u, out n, up y) appended to a Chunked."""

    def __init__(self, out: Chunked, base):
        self.out, self.base = out, base

    def box(self, a, u, n, u0, u1, n0, n1, y0, y1, color, code):
        # a: wall start (x, y utm); u: unit along; n: unit outward; extents in metres
        col = list(np.clip(color, 0, 255).astype(int)) + [code]
        def P(uu, nn):
            return a[0] + u[0] * uu + n[0] * nn, a[1] + u[1] * uu + n[1] * nn
        corners = {(i, j): P(uu, nn) for i, uu in enumerate((u0, u1)) for j, nn in enumerate((n0, n1))}
        faces = [
            # (4 corner keys in ccw order seen from outside, y pairs, normal 2d or up/down)
            ([(0, 1), (1, 1), (1, 1), (0, 1)], (y0, y0, y1, y1), (n[0], n[1])),     # front
            ([(1, 0), (0, 0), (0, 0), (1, 0)], (y0, y0, y1, y1), (-n[0], -n[1])),   # back
            ([(0, 0), (0, 1), (0, 1), (0, 0)], (y0, y0, y1, y1), (-u[0], -u[1])),   # start side
            ([(1, 1), (1, 0), (1, 0), (1, 1)], (y0, y0, y1, y1), (u[0], u[1])),     # end side
        ]
        cid = (0, 0)
        for keys, ys, nn in faces:
            pts = [local(*corners[k], yy, self.base) for k, yy in zip(keys, ys)]
            self.out.add(*cid, pts, [nn[0], 0, -nn[1]], col, [[u0, y0], [u1, y0], [u1, y1], [u0, y1]], [[0, 1, 2], [0, 2, 3]])
        for yy, ny, keys in ((y1, 1, [(0, 1), (1, 1), (1, 0), (0, 0)]), (y0, -1, [(0, 0), (1, 0), (1, 1), (0, 1)])):
            pts = [local(*corners[k], yy, self.base) for k in keys]
            tris = [[0, 1, 2], [0, 2, 3]] if ny > 0 else [[0, 1, 2], [0, 2, 3]]
            # orient so the normal faces +y / -y
            p = np.array(pts, np.float32)
            if np.cross(p[1] - p[0], p[2] - p[0])[1] * ny < 0:
                tris = [[0, 2, 1], [0, 3, 2]]
            self.out.add(*cid, pts, [0, ny, 0], col, [[u0, n0], [u1, n0], [u1, n1], [u0, n1]], tris)

    def quad(self, a, u, n, u0, u1, nn, y0, y1, color, code):
        """Single double-sided vertical quad (railings) at offset nn, spanning u0..u1."""
        col = list(np.clip(color, 0, 255).astype(int)) + [code]
        p0 = (a[0] + u[0] * u0 + n[0] * nn, a[1] + u[1] * u0 + n[1] * nn)
        p1 = (a[0] + u[0] * u1 + n[0] * nn, a[1] + u[1] * u1 + n[1] * nn)
        pts = [local(*p0, y0, self.base), local(*p1, y0, self.base), local(*p1, y1, self.base), local(*p0, y1, self.base)]
        self.out.add(0, 0, pts, [n[0], 0, -n[1]], col, [[0, 0], [abs(u1 - u0), 0], [abs(u1 - u0), y1 - y0], [0, y1 - y0]],
                     [[0, 1, 2], [0, 2, 3]])

    def quad_side(self, a, u, n, uu, n0, n1, y0, y1, color, code):
        """Railing side panel perpendicular to the wall at position uu."""
        col = list(np.clip(color, 0, 255).astype(int)) + [code]
        p0 = (a[0] + u[0] * uu + n[0] * n0, a[1] + u[1] * uu + n[1] * n0)
        p1 = (a[0] + u[0] * uu + n[0] * n1, a[1] + u[1] * uu + n[1] * n1)
        pts = [local(*p0, y0, self.base), local(*p1, y0, self.base), local(*p1, y1, self.base), local(*p0, y1, self.base)]
        self.out.add(0, 0, pts, [u[0], 0, -u[1]], col, [[0, 0], [n1 - n0, 0], [n1 - n0, y1 - y0], [0, y1 - y0]],
                     [[0, 1, 2], [0, 2, 3]])


def facade(B: Boxes, a, b, ground, eave, wall_rgb, rnd_key, balcony_share):
    """Details for one wall edge from a to b (utm), matching the shader window grid."""
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
    n = (u[1], -u[0])  # outward for a CCW exterior ring
    stone = np.array([236, 230, 218], np.float32)
    trim = np.clip(wall_rgb * 1.08 + 12, 0, 255)
    iron = np.array([40, 40, 42], np.float32)
    g = ground
    # plinth, string courses, cornice
    B.box(a, u, n, 0, L, -0.05, 0.05, g - 0.3, g + 0.75, wall_rgb * 0.82, PLASTER)
    floors = int(max(1, math.floor((eave - 0.5) / FLOOR + 0.2)))
    for f in range(1, floors):
        if f * FLOOR < eave - 0.6:
            B.box(a, u, n, 0, L, -0.02, 0.07, g + f * FLOOR - 0.04, g + f * FLOOR + 0.12, trim, PLASTER)
    B.box(a, u, n, -0.05, L + 0.05, -0.02, 0.32, g + eave - 0.32, g + eave + 0.02, stone, CONCRETE)
    cells = int(math.floor(L / CELL_W))
    if cells < 1:
        return
    off = (L - cells * CELL_W) / 2
    for i in range(cells):
        c0 = off + i * CELL_W
        wx0, wx1 = c0 + 0.34 * CELL_W, c0 + 0.66 * CELL_W
        for f in range(floors + 1):
            ground_floor = f == 0
            y0 = f * FLOOR + (0.06 if ground_floor else 0.9)
            y1 = f * FLOOR + (2.34 if ground_floor else 2.46)
            if y1 > eave - 0.5 or y0 > eave - 0.5:
                break
            h = (seed(f"{rnd_key}:{i}:{f}") % 1000) / 1000
            fw = 0.11
            # frame around the opening
            B.box(a, u, n, wx0 - fw, wx0, 0, 0.06, g + y0, g + y1 + fw, stone, CONCRETE)
            B.box(a, u, n, wx1, wx1 + fw, 0, 0.06, g + y0, g + y1 + fw, stone, CONCRETE)
            B.box(a, u, n, wx0 - fw, wx1 + fw, 0, 0.09, g + y1, g + y1 + 0.16, stone, CONCRETE)
            if ground_floor:
                continue
            if f >= 1 and h < balcony_share:
                # balcony: stone slab on two brackets, iron railing on three sides
                bx0, bx1, depth = wx0 - 0.32, wx1 + 0.32, 0.85
                ys = g + y0 - 0.02
                B.box(a, u, n, bx0, bx1, 0, depth, ys - 0.14, ys, stone, CONCRETE)
                for bu in (bx0 + 0.15, bx1 - 0.25):
                    B.box(a, u, n, bu, bu + 0.1, 0, depth * 0.8, ys - 0.42, ys - 0.14, stone, CONCRETE)
                B.quad(a, u, n, bx0 + 0.03, bx1 - 0.03, depth - 0.04, ys, ys + 1.0, iron, RAILING)
                B.quad_side(a, u, n, bx0 + 0.03, 0.02, depth - 0.04, ys, ys + 1.0, iron, RAILING)
                B.quad_side(a, u, n, bx1 - 0.03, 0.02, depth - 0.04, ys, ys + 1.0, iron, RAILING)
                B.box(a, u, n, bx0, bx1, depth - 0.07, depth, ys + 0.96, ys + 1.02, iron, CONCRETE)
            else:
                B.box(a, u, n, wx0 - 0.08, wx1 + 0.08, 0, 0.16, g + y0 - 0.07, g + y0, stone, CONCRETE)  # sill


def main():
    island = shape(json.loads((WORK / "island.geojson").read_text())["geometry"])
    fps = merged_footprints(island)
    R = Rasters()
    town = next((p.centroid for _, p, a in fps if "MUNICIPIO" in ((a.get("dbgt") or {}).get("nome") or "")), island.centroid)
    out_dir = OUT / "hero"
    out_dir.mkdir(parents=True, exist_ok=True)
    index = []
    for hero in HEROES:
        cx, cy = to_utm(*hero["centre"])
        centre = Point(cx, cy)
        # the open space: everything around the centre that is not a building
        near = [p for _, p, _ in fps if p.distance(centre) < hero["radius"] + 30]
        open_space = centre.buffer(hero["radius"] + 8).difference(unary_union(near).buffer(0.3))
        out = Chunked()
        B = Boxes(out, (cx, cy))
        n_fac = 0
        for oid, poly, attrs in fps:
            if poly.distance(centre) > hero["radius"]:
                continue
            ground, eave, ridge, kind = analyse(poly, attrs, R)
            if kind == "ruin":
                continue
            rnd = seed(oid)
            pal = TOWN_PALETTE if poly.centroid.distance(town) < 900 else RURAL_PALETTE
            wall = hexrgb(pal[rnd % len(pal)]) * (0.94 + 0.06 * ((rnd >> 8) % 100) / 100)
            p = orient(poly.simplify(0.15), 1.0)
            _, rdg = roof_height_fn(p, eave, ridge)
            ring = ring_with_ridge(list(p.exterior.coords), rdg)
            for (ax, ay), (bx, by) in zip(ring[:-1], ring[1:]):
                L = math.hypot(bx - ax, by - ay)
                if L < 2.0:
                    continue
                mid = Point((ax + bx) / 2, (ay + by) / 2)
                nx, ny = (by - ay) / L, -(bx - ax) / L
                probe = Point(mid.x + nx * 1.5, mid.y + ny * 1.5)
                if not open_space.contains(probe) or probe.distance(centre) > hero["radius"]:
                    continue
                # the shader uses the flat roof height at both ends for flat roofs; with a ridge the
                # eave applies to the long walls only, gable walls get details up to the eave
                facade(B, (ax, ay), (bx, by), ground, eave, wall, f"{oid}:{ax:.1f}:{ay:.1f}", hero["balcony_share"])
                n_fac += 1
        parts = out.parts[(0, 0)]
        pos, nrm = np.concatenate(parts["pos"]), np.concatenate(parts["nrm"])
        col, uv = np.concatenate(parts["col"]), np.concatenate(parts["uv"])
        idx = np.concatenate(parts["idx"]).ravel()
        write_glb(out_dir / f"{hero['id']}.glb", {"POSITION": pos, "NORMAL": nrm, "COLOR_0": col, "TEXCOORD_0": uv}, idx,
                  normalized=("COLOR_0",))
        trees = []
        for t in hero["trees"]:
            tx, ty = to_utm(t["x"], t["z"])
            trees.append({**t, "y": round(float(R.ground_at([tx], [ty])[0]), 2)})
        index.append({"id": hero["id"], "name": hero["name"], "x": hero["centre"][0], "z": hero["centre"][1],
                      "exclude": hero["exclude"], "glb": f"hero/{hero['id']}.glb", "trees": trees})
        print(f"{hero['id']}: {n_fac} facades, {len(idx) // 3} triangles, {len(trees)} trees")
    write_json(OUT / "hero.json", index)


if __name__ == "__main__":
    main()
