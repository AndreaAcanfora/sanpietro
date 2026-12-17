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

from build_buildings import (FLOOR, Rasters, all_footprints, describe, merged_footprints, ring_with_ridge, roof_height_fn, seed,
                             town_centre)
from build_details import Chunked
from common import CRS, ORIGIN, OUT, RAW, WORK, write_json
from overrides import HEROES as HEROES_DIR, load_building_overrides, override_for, replaced_buildings
from glb import write_glb

CELL_W = 3.1  # must match the building shader
PLASTER, CONCRETE, RAILING, RUSTIC, BALUSTRADE, SHUTTER = 200, 230, 96, 210, 112, 150
GLASS, DOOR, ROLLER, STONEBLOCK = 140, 188, 176, 236     # detailed openings (shader: exact codes)

def load_heroes() -> list[dict]:
    return [json.loads(p.read_text()) for p in sorted(HEROES_DIR.glob("*.json"))]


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


def hexc(h: str) -> np.ndarray:
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32)


def openings(B: Boxes, a, b, u, n, L, g, eave, gh, style, stone, trim, iron):
    """The street front drawn from the photos (override "openings"): doors with panels, shop windows, roller
    shutters, gates, windows with frames, glass and shutters, balconies with corbels. x is local (east), the floor
    levels follow the ground floor height and the eave."""
    from common import ORIGIN as O
    ups = max(1, round((eave - 0.6 - gh) / 3.2))
    fh = (eave - 0.6 - gh) / ups

    ew = style.get("front", "N") in ("E", "W")   # an east or west front: positions are local z (south)

    def at(x):                                   # local x (z on an E/W front) -> position along the edge
        if ew:
            nn = O[1] - x
            return (nn - a[1]) / (b[1] - a[1]) * L if abs(b[1] - a[1]) > 1e-6 else None
        e = O[0] + x
        return (e - a[0]) / (b[0] - a[0]) * L if abs(b[0] - a[0]) > 1e-6 else None

    def floor_y(f):
        return g + (0.0 if f == 0 else gh + (f - 1) * fh)

    shutter_def = hexc(style["shutter_color"]) if "shutter_color" in style else np.array([60, 90, 70], np.float32)
    white = np.array([238, 236, 230], np.float32)

    def frame_box(u0, u1, y0, y1, col, depth=0.07, w=0.12):
        B.box(a, u, n, u0 - w, u0, 0, depth, y0, y1 + w, col, CONCRETE)
        B.box(a, u, n, u1, u1 + w, 0, depth, y0, y1 + w, col, CONCRETE)
        B.box(a, u, n, u0 - w, u1 + w, 0, depth + 0.02, y1, y1 + w + 0.04, col, CONCRETE)

    def leaves(u0, u1, y0, y1, col, code, n0=0.02, n1=0.05, split=2):
        w = (u1 - u0) / split
        for k in range(split):
            l0, l1 = u0 + k * w + 0.01, u0 + (k + 1) * w - 0.01
            B.box(a, u, n, l0, l1, n0, n1, y0, y1, col, code)
            if code == DOOR:                     # two raised panels per leaf and a handle
                pm = 0.09
                hh = (y1 - y0 - 3 * pm) / 2
                for j in range(2):
                    py0 = y0 + pm + j * (hh + pm)
                    B.box(a, u, n, l0 + pm, l1 - pm, n1, n1 + 0.018, py0, py0 + hh, col * 0.86, DOOR)
                hx = l1 - 0.07 if k == 0 else l0 + 0.04
                B.box(a, u, n, hx, hx + 0.03, n1, n1 + 0.05, y0 + 1.0, y0 + 1.12, np.array([150, 130, 80], np.float32), CONCRETE)

    def window_frame(u0, u1, y0, y1, col):
        B.box(a, u, n, u0, u1, 0.005, 0.02, y0, y1, np.array([24, 30, 36], np.float32), GLASS)
        t = 0.055
        for (p0, p1, q0, q1) in ((u0, u0 + t, y0, y1), (u1 - t, u1, y0, y1), (u0, u1, y0, y0 + t), (u0, u1, y1 - t, y1),
                                 ((u0 + u1) / 2 - t / 2, (u0 + u1) / 2 + t / 2, y0, y1)):
            B.box(a, u, n, p0, p1, 0.02, 0.06, q0, q1, col, CONCRETE)
        tr = y0 + (y1 - y0) * 0.72                 # transom
        B.box(a, u, n, u0, u1, 0.02, 0.06, tr - t / 2, tr + t / 2, col, CONCRETE)

    def balcony_at(u0, u1, y, kind, col, depth=0.75):
        B.box(a, u, n, u0, u1, 0, depth, y - 0.14, y, stone, CONCRETE)                       # slab
        k = max(2, int((u1 - u0) / 0.7) + 1)
        for i in range(k):                                                                   # corbels
            cu = u0 + 0.12 + i * (u1 - u0 - 0.34) / (k - 1)
            B.box(a, u, n, cu, cu + 0.1, 0, depth * 0.85, y - 0.46, y - 0.14, stone, CONCRETE)
            B.box(a, u, n, cu - 0.02, cu + 0.12, 0, depth * 0.5, y - 0.6, y - 0.46, stone, CONCRETE)
        if kind == "balustrade":
            B.quad(a, u, n, u0 + 0.05, u1 - 0.05, depth - 0.08, y, y + 0.9, stone, BALUSTRADE)
            B.quad_side(a, u, n, u0 + 0.05, 0.02, depth - 0.08, y, y + 0.9, stone, BALUSTRADE)
            B.quad_side(a, u, n, u1 - 0.05, 0.02, depth - 0.08, y, y + 0.9, stone, BALUSTRADE)
            B.box(a, u, n, u0, u1, depth - 0.14, depth, y + 0.88, y + 0.98, stone, CONCRETE)
        else:
            B.quad(a, u, n, u0 + 0.03, u1 - 0.03, depth - 0.04, y, y + 1.0, col, RAILING)
            B.quad_side(a, u, n, u0 + 0.03, 0.02, depth - 0.04, y, y + 1.0, col, RAILING)
            B.quad_side(a, u, n, u1 - 0.03, 0.02, depth - 0.04, y, y + 1.0, col, RAILING)
            B.box(a, u, n, u0, u1, depth - 0.07, depth, y + 0.96, y + 1.03, col, CONCRETE)

    for o in style["openings"]:
        f = int(o.get("f", 0))
        kind = o.get("kind", "window")
        if kind == "balcony":
            ua, ub = at(o["x0"]), at(o["x1"])
            if ua is None or ub is None:
                continue
            ua, ub = sorted((ua, ub))
            if ub < 0 or ua > L:
                continue
            rc = hexc(o["railing"]) if "railing" in o else iron
            balcony_at(max(ua, 0.05), min(ub, L - 0.05), floor_y(f) + 0.05, o.get("style", "iron"), rc, depth=o.get("depth", 0.9))
            continue
        cu = at(o["x"])
        if cu is None or cu < 0 or cu >= L:      # on the stretch of the front that holds its centre (a ridge can
            continue                             # split the front in two)
        w = float(o.get("w", 1.1 if kind in ("window", "door") else 1.6))
        u0, u1 = cu - w / 2, cu + w / 2
        y0 = floor_y(f) + float(o.get("sill", 0.02 if f == 0 or o.get("balcony") or kind != "window" else 0.95))
        h = float(o.get("h", 2.6 if f == 0 else (2.3 if o.get("balcony") else 1.55)))
        y1 = min(y0 + h, floor_y(f) + (gh if f == 0 else fh) - 0.25)
        col = hexc(o["color"]) if "color" in o else None
        fr = hexc(o["frame"]) if "frame" in o else white
        if kind == "door":
            frame_box(u0, u1, y0, y1, trim)
            B.box(a, u, n, u0, u1, 0.0, 0.02, y0, y1, np.array([20, 18, 16], np.float32), CONCRETE)   # reveal
            leaves(u0, u1, y0, y1, col if col is not None else np.array([92, 58, 36], np.float32), DOOR,
                   split=int(o.get("leaves", 2)))
        elif kind == "shop":
            frame_box(u0, u1, y0, y1, trim)
            fc = col if col is not None else np.array([70, 52, 36], np.float32)
            B.box(a, u, n, u0, u1, 0.005, 0.02, y0, y1, np.array([30, 34, 38], np.float32), GLASS)
            for p0 in (u0, u1 - 0.07, (u0 + u1) / 2 - 0.035):
                B.box(a, u, n, p0, p0 + 0.07, 0.02, 0.07, y0, y1, fc, CONCRETE)
            for q in (y0, y0 + 0.9, y1 - 0.07):
                B.box(a, u, n, u0, u1, 0.02, 0.07, q, q + 0.07, fc, CONCRETE)
        elif kind == "roller":
            frame_box(u0, u1, y0, y1, trim)
            rc = col if col is not None else np.array([132, 92, 62], np.float32)
            B.box(a, u, n, u0, u1, 0.01, 0.05, y0, y1 - 0.25, rc, ROLLER)
            B.box(a, u, n, u0 - 0.02, u1 + 0.02, 0.01, 0.09, y1 - 0.25, y1, rc * 0.8, CONCRETE)    # box of the roll
        elif kind == "gate":
            frame_box(u0, u1, y0, y1, trim)
            B.box(a, u, n, u0, u1, 0.0, 0.02, y0, y1, np.array([24, 22, 20], np.float32), GLASS)
            B.quad(a, u, n, u0 + 0.04, u1 - 0.04, 0.05, y0, y1, col if col is not None else np.array([36, 36, 38], np.float32), RAILING)
        else:                                    # window
            frame_box(u0, u1, y0, y1, trim)
            window_frame(u0, u1, y0, y1, fr)
            sc = hexc(o["shutter_color"]) if "shutter_color" in o else shutter_def
            mode = o.get("shutters", style.get("shutters", "open"))
            if mode == "roller":
                B.box(a, u, n, u0, u1, 0.06, 0.09, y0 + (y1 - y0) * 0.05, y1, sc, ROLLER)
            elif mode == "closed":
                leaves(u0, u1, y0, y1, sc, SHUTTER, 0.06, 0.1)
            elif mode in ("open", "half"):
                hw = (u1 - u0) / 2
                B.box(a, u, n, u0 - hw - 0.14, u0 - 0.14, 0.07, 0.11, y0, y1, sc, SHUTTER)
                if mode == "open":
                    B.box(a, u, n, u1 + 0.14, u1 + hw + 0.14, 0.07, 0.11, y0, y1, sc, SHUTTER)
                else:
                    B.box(a, u, n, cu, u1, 0.06, 0.1, y0, y1, sc, SHUTTER)
            if o.get("balcony"):
                bw = float(o.get("bal_w", w + 0.7))
                rc = hexc(o["railing"]) if "railing" in o else iron
                balcony_at(cu - bw / 2, cu + bw / 2, floor_y(f) + 0.05, o["balcony"], rc, depth=float(o.get("depth", 0.7)))
            elif f > 0:
                B.box(a, u, n, u0 - 0.1, u1 + 0.1, 0, 0.16, y0 - 0.08, y0, stone, CONCRETE)        # sill


def facade(B: Boxes, a, b, ground, eave, wall_rgb, rnd_key, balcony_share, style: dict | None = None):
    """Details for one wall edge from a to b (utm), matching the shader window grid.
    Returns wall lantern positions [(x, y_utm, height, outward unit)]."""
    style = style or {}
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
    n = (u[1], -u[0])  # outward for a CCW exterior ring
    stone = hexc(style["trim_color"]) if "trim_color" in style else np.array([236, 230, 218], np.float32)
    trim = hexc(style["trim_color"]) if "trim_color" in style else np.clip(wall_rgb * 1.08 + 12, 0, 255)
    iron = hexc(style["railing_color"]) if "railing_color" in style else np.array([40, 40, 42], np.float32)
    balcony = style.get("balcony", "iron")
    g = ground
    gh = float(style.get("ground_height", 3.6))
    band = hexc(style["ground_color"]) if "ground_color" in style else None
    band_code = STONEBLOCK if style.get("ground_finish") == "stone" else RUSTIC if style.get("rustication") else PLASTER
    # plinth, string courses, cornice
    B.box(a, u, n, 0, L, -0.05, 0.05, g - 0.3, g + 0.75, (band if band is not None else wall_rgb) * 0.82, PLASTER)
    floors = int(max(1, math.floor((eave - 0.5) / FLOOR + 0.2)))
    for f in range(1, floors):
        if f * FLOOR < eave - 0.6 and not (band is not None and abs(f * FLOOR - gh) < 0.8):
            B.box(a, u, n, 0, L, -0.02, 0.07, g + f * FLOOR - 0.04, g + f * FLOOR + 0.12, trim, PLASTER)
    B.box(a, u, n, -0.05, L + 0.05, -0.02, 0.32, g + eave - 0.32, g + eave + 0.02, stone, CONCRETE)
    cells = int(math.floor(L / CELL_W))
    off = (L - cells * CELL_W) / 2 if cells >= 1 else L / 2
    if band is not None:
        # ground floor band in its own colour, interrupted by the door / shop openings
        top = g + min(gh, eave - 0.5)
        B.box(a, u, n, -0.04, L + 0.04, 0.0, 0.14, top - 0.1, top + 0.08, trim, PLASTER)  # band cornice
        spans = [(0.0, off)] if cells >= 1 else [(0.0, L)]
        for i in range(cells):
            c0 = off + i * CELL_W
            wx0, wx1 = c0 + 0.34 * CELL_W - 0.11, c0 + 0.66 * CELL_W + 0.11
            spans += [(c0, wx0), (wx1, c0 + CELL_W)]
            B.box(a, u, n, wx0, wx1, 0, 0.04, g + 2.5, top - 0.1, band, band_code)
        if cells >= 1:
            spans.append((off + cells * CELL_W, L))
        for s0, s1 in spans:
            if s1 - s0 > 0.02:
                B.box(a, u, n, s0, s1, 0, 0.04, g + 0.75, top - 0.1, band, band_code)
    front = style.get("front", "N")
    facing = {"N": n[1] > 0.6, "S": n[1] < -0.6, "E": n[0] > 0.6, "W": n[0] < -0.6}
    if style.get("openings") and facing.get(front, False):
        if band is not None:
            top = g + min(gh, eave - 0.5)
            B.box(a, u, n, -0.04, L + 0.04, 0.0, 0.14, top - 0.1, top + 0.08, trim, PLASTER)
            B.box(a, u, n, 0, L, 0, 0.03, g + 0.75, top - 0.1, band, band_code)
        B.box(a, u, n, 0, L, 0.0, 0.016, g - 0.3, g + eave - 0.32, wall_rgb, PLASTER)   # hides the shader windows
        openings(B, a, b, u, n, L, g, eave, gh, style, stone, trim, iron)
        return []
    windows3d = "shutter_color" in style
    if windows3d:
        # a thin skin in the wall colour hides the shader-drawn windows of this facade
        B.box(a, u, n, 0, L, 0.0, 0.016, g - 0.3, g + eave - 0.32, band if band is not None and False else wall_rgb, PLASTER)
    shutter = hexc(style["shutter_color"]) if windows3d else None
    shutters_mode = style.get("shutters", "mixed")
    lanterns = []
    if L >= 7 and cells >= 2:
        # one wall lantern on a cell boundary near the middle, above the ground floor openings
        k = cells // 2
        lu = off + k * CELL_W
        lanterns.append((a[0] + u[0] * lu, a[1] + u[1] * lu, g + 4.1, n))
    if cells < 1:
        return lanterns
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
            if windows3d:
                ww = wx1 - wx0
                closed = shutters_mode == "closed" or (shutters_mode == "mixed" and (seed(f"s{rnd_key}:{i}:{f}") % 100) < 45)
                if ground_floor:
                    door = (seed(f"d{rnd_key}:{i}") % 3)
                    col = np.array([[40, 48, 52], [92, 60, 38], [40, 110, 84]][door], np.float32)
                    B.box(a, u, n, wx0, wx1, 0.016, 0.03, g + y0, g + y1, col, CONCRETE if door == 0 else SHUTTER)
                elif closed:
                    B.box(a, u, n, wx0, wx1, 0.016, 0.045, g + y0, g + y1, shutter, SHUTTER)
                else:
                    B.box(a, u, n, wx0, wx1, 0.016, 0.026, g + y0, g + y1, np.array([30, 36, 40], np.float32), CONCRETE)
                    B.box(a, u, n, wx0 - ww * 0.5 - 0.02, wx0 - 0.02, 0.016, 0.04, g + y0, g + y1, shutter, SHUTTER)
                    B.box(a, u, n, wx1 + 0.02, wx1 + ww * 0.5 + 0.02, 0.016, 0.04, g + y0, g + y1, shutter, SHUTTER)
            B.box(a, u, n, wx0 - fw, wx0, 0, 0.06, g + y0, g + y1 + fw, stone, CONCRETE)
            B.box(a, u, n, wx1, wx1 + fw, 0, 0.06, g + y0, g + y1 + fw, stone, CONCRETE)
            B.box(a, u, n, wx0 - fw, wx1 + fw, 0, 0.09, g + y1, g + y1 + 0.16, stone, CONCRETE)
            if ground_floor:
                continue
            if f >= 1 and balcony != "none" and h < balcony_share:
                bx0, bx1, depth = wx0 - 0.32, wx1 + 0.32, 0.85
                ys = g + y0 - 0.02
                B.box(a, u, n, bx0, bx1, 0, depth, ys - 0.14, ys, stone, CONCRETE)
                for bu in (bx0 + 0.15, bx1 - 0.25):
                    B.box(a, u, n, bu, bu + 0.1, 0, depth * 0.8, ys - 0.42, ys - 0.14, stone, CONCRETE)
                if balcony == "balustrade":
                    # stone/terracotta balusters (drawn by the shader) under a solid handrail
                    bal = trim if "trim_color" in style else np.array([214, 150, 112], np.float32)
                    B.quad(a, u, n, bx0 + 0.05, bx1 - 0.05, depth - 0.08, ys, ys + 0.9, bal, BALUSTRADE)
                    B.quad_side(a, u, n, bx0 + 0.05, 0.02, depth - 0.08, ys, ys + 0.9, bal, BALUSTRADE)
                    B.quad_side(a, u, n, bx1 - 0.05, 0.02, depth - 0.08, ys, ys + 0.9, bal, BALUSTRADE)
                    B.box(a, u, n, bx0, bx1, depth - 0.14, depth, ys + 0.88, ys + 0.98, bal, CONCRETE)
                else:
                    B.quad(a, u, n, bx0 + 0.03, bx1 - 0.03, depth - 0.04, ys, ys + 1.0, iron, RAILING)
                    B.quad_side(a, u, n, bx0 + 0.03, 0.02, depth - 0.04, ys, ys + 1.0, iron, RAILING)
                    B.quad_side(a, u, n, bx1 - 0.03, 0.02, depth - 0.04, ys, ys + 1.0, iron, RAILING)
                    B.box(a, u, n, bx0, bx1, depth - 0.07, depth, ys + 0.96, ys + 1.02, iron, CONCRETE)
            else:
                B.box(a, u, n, wx0 - 0.08, wx1 + 0.08, 0, 0.16, g + y0 - 0.07, g + y0, stone, CONCRETE)  # sill
    return lanterns


SURFACE_CODES = {"granite_slabs": 255, "porphyry_setts": 230, "cubetti": 200, "gravel": 170, "concrete": 140, "basalt": 120,
                 "zebra": 100, "grass": 80, "terrazzo": 60, "terrazzo_pink": 40, "cubetti_arc": 20, "cobbles": 8, "asphalt": 150, "steel_plate": 86,
                 # old-town streets (pipeline/heroes/src/centro_storico.py): 1 m pavement of rectangular porphyry setts,
                 # granite kerb strip, cubetti in fan arcs; the first two are photo textures laid from the house front
                 "porfido_marciapiede": 66, "cordolo_granito": 70, "sanpietrini": 26,
                 # first stretch of Via Solferino (piazza_repubblica.py): photo textures of assets/src/tex_solferino.py
                 "ciottoli": 34, "lastre_solferino": 46, "fascia_granito": 50, "grata": 92}


TILE_N = 129


def terrain_mesh_height(R: Rasters, e, n):
    """Height of the client's terrain mesh: DTM sampled on the 129 x 129 tile grid, linear in between.
    Paving must sit above it, or the coarser terrain pokes through on small steps of the 1 m DTM."""
    from common import TILE
    e = np.asarray(e, float); n = np.asarray(n, float)
    step = TILE / (TILE_N - 1)
    ix = np.floor((e - ORIGIN[0]) / TILE); iy = np.floor((n - ORIGIN[1]) / TILE)
    x0 = ORIGIN[0] + ix * TILE; ytop = ORIGIN[1] + (iy + 1) * TILE
    c = (e - x0) / step; r = (ytop - n) / step
    c0 = np.floor(c); r0 = np.floor(r); fc = c - c0; fr = r - r0
    def h(cc, rr):
        return R.ground_at(x0 + cc * step, ytop - rr * step)
    return ((h(c0, r0) * (1 - fc) + h(c0 + 1, r0) * fc) * (1 - fr) + (h(c0, r0 + 1) * (1 - fc) + h(c0 + 1, r0 + 1) * fc) * fr)


def layer_of(hero: dict, i: int) -> int:
    """the drawing order of a hero's surface i: later surfaces are drawn a little higher, over the earlier ones;
    a hero with "one_layer" (surfaces side by side that never overlap, thousands of them) draws all at one height.
    A surface may pin its own "layer": road paint (edge lines, dashes) appended after the road would otherwise
    climb centimetres above the asphalt segment by segment -- a raised white strip across the road (#357)."""
    if hero.get("one_layer"):
        return 0
    return hero["surfaces"][i].get("layer", i)


def quay_seaward(heroes):
    """The strip of sea along every hero plane's quay edges (Molo Tagliafico, #357): hero paving is
    clipped to the land, but the land the tiles/DBGT show includes the terrain flap and deck slab
    spilling past the quay profile, so paving drawn on them hung over the water as pink/grey patches.
    Subtracting this strip (4 m seaward of each edge, deck on the segment's right) from the land
    keeps every paving surface inside the quay profile. The strip ends flush with the segment:
    extending it past the ends cut triangular holes in the forecourt paving at the pier's west
    corners, where the edge line carried on over land (owner 2026-12-17, photos of the ferry-side
    edge and the north-west corner: white/teal triangles across the corner and the road)."""
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    strips = []
    for hero in heroes:
        for pl in hero.get("planes", []):
            for x0, z0, x1, z1 in pl.get("quay", []):
                ex, ez = x1 - x0, z1 - z0
                nx, nz = ez / (math.hypot(ex, ez) or 1.0), -ex / (math.hypot(ex, ez) or 1.0)  # seaward
                strips.append(Polygon([(x0, z0), (x1, z1), (x1 + nx * 4, z1 + nz * 4), (x0 + nx * 4, z0 + nz * 4)]))
    return unary_union(strips) if strips else Polygon()


def quay_walls(heroes, height):
    """(land, sea) along every quay face an area draws (a "wall" prop going below the sea, like the
    lungomare's granite face on the coastline): the paving reaches the face and stops there. The land
    the paving is clipped to comes from the published terrain tiles on their 2 m grid, which runs in
    and out of the face by 0.3-0.45 m: past it the paving hung over the water (owner photo
    2026-12-17, the porphyry past the white quay edge), short of it the paving's edge floated over a
    slit of water in front of the face (pipeline/check_ground.py "over_water"). So the 3 m behind
    each face are land and the 4 m in front of it sea. The sea side of each segment is the lower
    ground 2 m out (height(x, z) in local metres)."""
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    land, sea = [], []
    for hero in heroes:
        for p in hero.get("props", []):
            pts = p.get("pts") or []
            if p.get("kind") != "wall" or not pts or min(q[2] for q in pts) > -0.3:
                continue
            for (x0, z0, *_), (x1, z1, *_) in zip(pts[:-1], pts[1:]):
                L = math.hypot(x1 - x0, z1 - z0)
                if L < 0.05:
                    continue
                nx, nz = (z1 - z0) / L, -(x1 - x0) / L
                mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
                if height(mx - nx * 2, mz - nz * 2) < height(mx + nx * 2, mz + nz * 2):
                    nx, nz = -nx, -nz
                sea.append(Polygon([(x0, z0), (x1, z1), (x1 + nx * 4, z1 + nz * 4), (x0 + nx * 4, z0 + nz * 4)]))
                land.append(Polygon([(x0, z0), (x1, z1), (x1 - nx * 3, z1 - nz * 3), (x0 - nx * 3, z0 - nz * 3)]))
    # the sea wins where the strips cross (the outside of a corner)
    sea_u = unary_union(sea) if sea else Polygon()
    return (unary_union(land).difference(sea_u) if land else Polygon()), sea_u


def quay_land(heroes):
    """The deck outlines a hero area draws itself (deck_cut_extra: Molo Tagliafico) as land.
    The tiles/DBGT land stops metres inside the true quay profile on the ferry (south) and
    pier-head edges, so paving clipped to it ended in a sawtooth of white triangles with the
    water showing through into the asphalt (owner 2026-12-17: "in due bordi su 3 la texture
    non è messa bene"). The pier outline is the profile: union it into the land, then
    quay_seaward still cuts everything past the edge lines."""
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    rings = [Polygon(ring).buffer(0) for hero in heroes for ring in hero.get("deck_cut_extra", [])]
    return unary_union(rings) if rings else Polygon()


def top_lift(hero: dict, ring) -> float:
    """how far above a flat or tilted plane its paving is drawn (build_surfaces: 0.02 + 0.0008 * order): of the
    highest surface covering a real share of it, so feet and wheels rest on the paving actually drawn
    there -- the largest-area surface alone left them 4 cm under the quay road asphalt (#357), which
    is drawn late, over the early island paving"""
    from shapely.geometry import Polygon
    zone = Polygon(ring).buffer(0)
    need = max(0.5, 0.02 * zone.area)
    order = 0
    for i, srf in enumerate(hero.get("surfaces", [])):
        if Polygon(srf["polygon"]).buffer(0).intersection(zone).area > need:
            order = max(order, layer_of(hero, i))
    return round(0.02 + 0.0008 * order, 4)


def plane_y(pl: dict, x, z):
    """a ramp plane's height at (x, z): ya at a to yb at b, constant across a-b and beyond the ends"""
    (ax, az), (bx, bz) = pl["a"], pl["b"]
    t = np.clip(((np.asarray(x) - ax) * (bx - ax) + (np.asarray(z) - az) * (bz - az))
                / ((bx - ax) ** 2 + (bz - az) ** 2), 0, 1)
    return pl["ya"] + (pl["yb"] - pl["ya"]) * t


_SKIRT_POLYS: dict = {}   # plane outlines by ring, kept out of the plane dicts (they are published)


def skirt_heights(ring: np.ndarray, y: np.ndarray, skip: np.ndarray, planes, lift: float) -> np.ndarray:
    """Paving round a plane with a "skirt" (metres) meets the plane's edge instead of stopping under or
    over it as a step (owner 2026-12-17: a step is wanted only where something vertical is drawn on
    it, pipeline/check_ground.py). Outside the ring, within the skirt, the paving is pulled towards
    the plane's height at the nearest point of its edge, all the way at the edge and less with the
    distance (linear: a 25 cm difference over a 4 m skirt is a 6% slope). Vertices already on a plane
    (skip) keep it. The client does the same for the walker and the wheels (terrain.ts skirtAt)."""
    from shapely.geometry import Polygon
    for pl, _ in planes:
        k = pl.get("skirt")
        if not k:
            continue
        poly = _SKIRT_POLYS.get(key := tuple(map(tuple, pl["ring"])))
        if poly is None:
            poly = _SKIRT_POLYS[key] = Polygon(pl["ring"]).buffer(0)
        minx, minz, maxx, maxz = poly.bounds
        if (ring[:, 0].max() < minx - k or ring[:, 0].min() > maxx + k
                or ring[:, 1].max() < minz - k or ring[:, 1].min() > maxz + k):
            continue
        edge = poly.exterior
        for i, (x, z) in enumerate(ring):
            if skip[i]:
                continue
            q = Point(x, z)
            d = edge.distance(q)
            if d >= k or (d > 1e-6 and poly.contains(q)):
                continue
            e = edge.interpolate(edge.project(q))
            y[i] = y[i] + (1.0 - d / k) * (float(plane_y(pl, e.x, e.y)) + lift - y[i])
    return y


def build_surfaces(hero: dict, R: Rasters, path, land=None, quays=None, planes=()):
    """Paving polygons draped on the 1 m DTM, cut on a 1 m grid so they follow the ground.
    Vertex colour = base colour + pattern code (alpha); TEXCOORD_0 = pattern coordinates in metres
    (rotated by the surface angle)."""
    from shapely.geometry import Polygon, box as sbox
    import mapbox_earcut as earcut
    pos, col, uv, idx = [], [], [], []
    n = 0
    cx, cz = hero["centre"]
    for i_srf, srf in enumerate(hero.get("surfaces", [])):
        order = layer_of(hero, i_srf)
        poly = Polygon(srf["polygon"]).buffer(0)
        if land is not None and not srf.get("deck"):  # never pave the sea: clip to the coastline (quays included);
            poly = poly.intersection(land)            # a "deck" surface is the deck itself (the ferry plate's
                                                      # east corner, past the quay wall face below it)
            if poly.is_empty:
                continue
        code = SURFACE_CODES[srf["material"]]
        rgb = hexc(srf.get("color", "#a0a0a0"))
        ang = math.radians(srf.get("angle", 0.0))
        ou, ov = srf.get("offset", (0.0, 0.0))     # added to the pattern coordinates (e.g. v = 0 on a house front)
        lift = 0.02 + 0.0008 * order   # just above the terrain mesh: feet on the paving, not sunk in it (owner, 2026-12-16)
        rise = srf.get("rise")      # raised platform: + h, growing from 0 at a to h at b (a ramp), h beyond b
        minx, minz, maxx, maxz = poly.bounds
        hard = [(pl, Polygon(pl["ring"])) for pl, _ in planes if pl.get("hard")]
        g = float(hero.get("grid", 1.0))   # cell size: 1 m, or coarser for large areas of gentle ground
        for gx in np.arange(math.floor(minx / g) * g, maxx, g):
            for gz in np.arange(math.floor(minz / g) * g, maxz, g):
                cell = poly.intersection(sbox(gx, gz, gx + g, gz + g))
                if cell.is_empty or cell.area < 1e-4:
                    continue
                # hard-edged planes (ramps, raised platforms): the cell is split on their outline and each piece
                # takes its own height, so the edge is a step (covered by a wall) and not a 1 m slope
                pieces = []
                for pl, hp in hard:
                    if hp.intersects(cell):
                        inner = cell.intersection(hp)
                        if inner.area > 1e-4:
                            pieces.append((inner, pl))
                            cell = cell.difference(hp)
                pieces.append((cell, None))
                for piece, own in pieces:
                  for part in getattr(piece, "geoms", [piece]):
                    if part.geom_type != "Polygon" or part.area < 1e-4:
                        continue
                    ring = np.array(part.exterior.coords[:-1])
                    if len(ring) < 3:
                        continue
                    tri = earcut.triangulate_float64(ring, np.array([len(ring)], np.uint32)).reshape(-1, 3)
                    if not len(tri):
                        continue
                    e = ORIGIN[0] + ring[:, 0]
                    nn = ORIGIN[1] - ring[:, 1]
                    y = np.maximum(R.ground_at(e, nn), terrain_mesh_height(R, e, nn)) + lift
                    if rise:
                        (ax, az), (bx, bz), hh = rise["a"], rise["b"], rise["h"]
                        L2 = (bx - ax) ** 2 + (bz - az) ** 2
                        tt = np.clip(((ring[:, 0] - ax) * (bx - ax) + (ring[:, 1] - az) * (bz - az)) / L2, 0, 1)
                        # never below the quay floor + h (the DTM step is smoothed over ~1.5 m)
                        if "floor" in rise:   # a flat quay at floor + h (the DTM has bumps and smooths the step); small lift per layer
                            y = y + tt * (rise["floor"] + hh + 0.02 + 0.0008 * order - y)
                        else:
                            y = y + tt * hh
                    if quays is not None:     # on a quay the DTM has no ground (water, built after 2008): its deck
                        for qpoly, top in quays:  # height; where the DTM has ground (the DBGT outline is off by
                            if qpoly.intersects(part):  # metres on the ferry forecourt) the paving follows it
                                y = np.where(y < 0.4 + lift, np.maximum(y, top + lift), y)
                    # planes last (all heroes': a ramp or the road at the foot of a wall may cross another
                    # hero's paving): they go below the quay deck height and the smoothed DTM
                    on_plane = np.zeros(len(ring), bool)
                    for pl, hp in planes:
                        if pl.get("hard") or (rise and "floor" in rise) or not hp.intersects(part):
                            # (a flat quay's paving is never pulled down by the road plane at the foot of its wall)
                            continue
                        (pax, paz), (pbx, pbz) = pl["a"], pl["b"]
                        pt = np.clip(((ring[:, 0] - pax) * (pbx - pax) + (ring[:, 1] - paz) * (pbz - paz))
                                     / ((pbx - pax) ** 2 + (pbz - paz) ** 2), 0, 1)
                        inside = np.array([hp.contains(Point(x_, z_)) for x_, z_ in ring])
                        if inside.any():   # noqa: E501
                            y = np.where(inside, pl["ya"] + (pl["yb"] - pl["ya"]) * pt + lift, y)
                            on_plane |= inside
                    if own is None and not (rise and "floor" in rise):
                        y = skirt_heights(ring, y, on_plane, planes, lift)
                    if own is not None:      # a piece of a hard-edged plane: all of it on the plane
                        (pax, paz), (pbx, pbz) = own["a"], own["b"]
                        pt = np.clip(((ring[:, 0] - pax) * (pbx - pax) + (ring[:, 1] - paz) * (pbz - paz))
                                     / ((pbx - pax) ** 2 + (pbz - paz) ** 2), 0, 1)
                        y = own["ya"] + (own["yb"] - own["ya"]) * pt + 0.02 + 0.0008 * order   # small lift: no step at the edge
                    if "deck_y" in srf:      # a flat deck surface at its own height (the ferry plate)
                        y = np.full(len(ring), srf["deck_y"] + lift)
                    for (x, z), yy in zip(ring, y):
                        pos.append((x - cx, yy, z - cz))
                        u = x * math.cos(ang) - z * math.sin(ang)
                        v = x * math.sin(ang) + z * math.cos(ang)
                        uv.append((u + ou, v + ov))
                        col.append(list(rgb.astype(int)) + [code])
                    # earcut on (x, z): make triangles face up (+y)
                    for t in tri:
                        a, b, c = ring[t[0]], ring[t[1]], ring[t[2]]
                        cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
                        idx.append([n + t[0], n + t[2], n + t[1]] if cross > 0 else [n + t[0], n + t[1], n + t[2]])
                    n += len(ring)
    if not pos:
        return False
    P = np.array(pos, np.float32)
    C = np.array(col, np.uint8)
    T = np.array(uv, np.float32)
    # one vertex for each (position, colour, pattern coordinates): neighbouring cells share their cut lines
    key = np.hstack([np.round(P * 1000).astype(np.int64), C.astype(np.int64), np.round(T * 10000).astype(np.int64)])
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    P, C, T = P[first], C[first], T[first]
    I = inv.ravel()[np.array(idx, np.int64).ravel()].astype(np.uint32)
    write_glb(path, {"POSITION": P, "NORMAL": np.tile(np.array([0, 1, 0], np.float32), (len(P), 1)),
                     "COLOR_0": C, "TEXCOORD_0": T}, I, normalized=("COLOR_0",))
    return True


def main():
    island = shape(json.loads((WORK / "island.geojson").read_text())["geometry"])
    fps = merged_footprints(island)
    R = Rasters()
    town = town_centre(fps, island)
    overrides = load_building_overrides()
    hidden = replaced_buildings()
    fps = all_footprints(island, overrides)
    from shapely.affinity import affine_transform
    to_local = [1, 0, 0, -1, -ORIGIN[0], ORIGIN[1]]
    # paving may cover the land, the quays along the shore (DBGT "banchina") and the moles (DBGT "molo": Molo
    # Tagliafico, where the ferry queues), never the sea or the small piers
    from build_details import PORT, dbgt as dbgt_layer
    quays_local = []
    for g, p in dbgt_layer("02_opera_portuale_plg"):
        if p.get("tipo") in ("banchina/pontile", "molo"):
            quays_local.append((affine_transform(g, to_local).buffer(0), PORT[p.get("tipo")][0]))
    land_local = unary_union([affine_transform(island, to_local).buffer(0)] + [q for q, _ in quays_local]
                             + [quay_land(load_heroes())])
    land_local = land_local.difference(quay_seaward(load_heroes()))   # no paving past a quay profile (#357)
    wl, ws = quay_walls(load_heroes(), lambda x, z: float(R.ground_at([ORIGIN[0] + x], [ORIGIN[1] - z])[0]))
    land_local = land_local.union(wl).difference(ws)      # up to the quay faces an area draws, not past them
    out_dir = OUT / "hero"
    out_dir.mkdir(parents=True, exist_ok=True)
    index = []
    from shapely.geometry import Point, Polygon
    all_planes = [(pl, Polygon(pl["ring"]).buffer(0.01)) for h in load_heroes() for pl in h.get("planes", [])]
    for hero in load_heroes():
        cx, cy = to_utm(*hero["centre"])
        centre = Point(cx, cy)
        # the open space: around the centre (or along the street line) and not inside a building
        street = hero.get("street")
        if street:
            sline = LineString([to_utm(x, z) for x, z in street["line"]])
            area = sline.buffer(street["width"] / 2 + 1.5)
            hero_radius = 1e9
        else:
            area = centre.buffer(hero["radius"] + 8)
            hero_radius = hero["radius"]
        near = [p for _, p, _ in fps if p.distance(area) < 30]
        open_space = area.difference(unary_union(near).buffer(0.3))
        out = Chunked()
        B = Boxes(out, (cx, cy))
        n_fac = 0
        lanterns = []
        walls = []
        for oid, poly, attrs in fps:
            if poly.distance(area if street else centre) > (2.0 if street else hero["radius"]):
                continue
            if oid in hidden or oid.split("~")[0] in hidden or oid.split("#")[0] in hidden:
                continue
            d = describe(oid, poly, attrs, R, town, override_for(oid, overrides))
            ground, eave, ridge, kind, wall = d["ground"], d["eave"], d["ridge"], d["kind"], d["wall"]
            if kind == "ruin" or not d["windows"]:
                continue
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
                if not open_space.contains(probe) or (not street and probe.distance(centre) > hero_radius):
                    continue
                # the shader uses the flat roof height at both ends for flat roofs; with a ridge the
                # eave applies to the long walls only, gable walls get details up to the eave
                walls.append(((ax, ay), (bx, by), ground, (nx, ny)))
                for lx, ly, lh, ln in facade(B, (ax, ay), (bx, by), ground, eave, wall, f"{oid}:{ax:.1f}:{ay:.1f}",
                                             hero["balcony_share"], d.get("style")):
                    lanterns.append({"x": round(lx - ORIGIN[0], 2), "z": round(-(ly - ORIGIN[1]), 2), "y": round(lh, 2),
                                     "yaw": round(math.atan2(-ln[0], ln[1]), 3)})
                n_fac += 1
        if hero.get("lantern_points"):
            # lanterns where the photos show them: each point snaps to the nearest detailed wall
            lanterns = []
            for lp in hero["lantern_points"]:
                px, py = to_utm(lp[0], lp[1])
                best = None
                for (ax, ay), (bx, by), g, (nx, ny) in walls:
                    L = math.hypot(bx - ax, by - ay)
                    t = max(0.3, min(L - 0.3, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / L))
                    qx, qy = ax + (bx - ax) * t / L, ay + (by - ay) * t / L
                    dist = math.hypot(px - qx, py - qy)
                    if best is None or dist < best[0]:
                        best = (dist, qx, qy, g, nx, ny)
                if best and best[0] < 4.0:
                    _, qx, qy, g, nx, ny = best
                    lanterns.append({"x": round(qx - ORIGIN[0], 2), "z": round(-(qy - ORIGIN[1]), 2), "y": round(g + 4.1, 2),
                                     "yaw": round(math.atan2(-nx, ny), 3)})
        parts = out.parts.get((0, 0))
        glb = None
        if parts and parts["pos"]:          # areas without buildings (a promenade) have no facade mesh
            pos, nrm = np.concatenate(parts["pos"]), np.concatenate(parts["nrm"])
            col, uv = np.concatenate(parts["col"]), np.concatenate(parts["uv"])
            idx = np.concatenate(parts["idx"]).ravel()
            write_glb(out_dir / f"{hero['id']}.glb", {"POSITION": pos, "NORMAL": nrm, "COLOR_0": col, "TEXCOORD_0": uv}, idx,
                      normalized=("COLOR_0",))
            glb = f"hero/{hero['id']}.glb"
        trees = []
        for t in hero["trees"]:
            tx, ty = to_utm(t["x"], t["z"])
            trees.append({**t, "y": round(float(R.ground_at([tx], [ty])[0]), 2)})
        ground = None
        if hero.get("surfaces"):
            if build_surfaces(hero, R, out_dir / f"{hero['id']}_ground.glb", land_local, quays_local, all_planes):
                ground = f"hero/{hero['id']}_ground.glb"
        raises = []      # raised platforms, so the walker climbs them: outline + ramp (a -> b, h)
        rs = [s_ for s_ in hero.get("surfaces", []) if s_.get("rise")]
        if rs:
            from shapely.geometry import Polygon
            up = unary_union([Polygon(s_["polygon"]).buffer(0) for s_ in rs])
            if land_local is not None:
                up = up.intersection(land_local)
            up = up.buffer(0.2).simplify(0.3)
            for part in getattr(up, "geoms", [up]):
                if part.geom_type == "Polygon" and part.area > 1:
                    raises.append({**rs[0]["rise"], "lift": top_lift(hero, list(part.exterior.coords)), "ring": [[round(x, 2), round(z, 2)] for x, z in part.exterior.coords[:-1]]})
        # the flat DBGT quay deck (port details) is not drawn under the paving: the paving follows the DTM there
        deck_cut = []
        if hero.get("surfaces"):
            from shapely.ops import unary_union as _uu
            pav = _uu([Polygon(s_["polygon"]).buffer(0) for s_ in hero["surfaces"]])
            qs = _uu([q for q, _ in quays_local])
            # its whole outline under the paving goes (the DBGT edge runs through the forecourt), except along the
            # real coast, where its face down to the water stays
            zone = pav.intersection(qs).buffer(0.6).difference(land_local.buffer(1.5).buffer(-1.5).boundary.buffer(1.0)).simplify(0.4)
            for g in getattr(zone, "geoms", [zone]):
                if g.geom_type == "Polygon" and g.area > 4:
                    deck_cut.append([[round(x, 2), round(z, 2)] for x, z in g.exterior.coords[:-1]])
        # whole decks an area draws itself, faces included (Molo Tagliafico: its own quay walls and coping)
        deck_cut += [[[round(x, 2), round(z, 2)] for x, z in ring] for ring in hero.get("deck_cut_extra", [])]
        props = []
        for p in hero.get("props", []):
            px, py = to_utm(p["x"], p["z"])
            # y_abs: a prop standing on a plane at a known height (the quay bollards, #357):
            # dy against the DTM/tiles sinks it where the ground falls to the sea at the edge
            q = {**p, "y": round(p["y_abs"] if "y_abs" in p else float(R.ground_at([px], [py])[0]) + p.get("dy", 0.0), 3)}
            if "x2" in p:   # cables: ground under the far end too
                ex, ey = to_utm(p["x2"], p["z2"])
                q["y2"] = round(float(R.ground_at([ex], [ey])[0]), 3)
            props.append(q)
        index.append({"id": hero["id"], "name": hero["name"], "x": hero["centre"][0], "z": hero["centre"][1],
                      "exclude": hero["exclude"], "excl": hero.get("exclude_points", []), "glb": glb, "trees": trees,
                      "lanterns": lanterns if hero.get("wall_lanterns", True) else [], "benches": hero.get("benches", True),
                      "ground": ground, "props": props, "raises": raises,
                      "planes": [{**pl, "lift": top_lift(hero, pl["ring"])} for pl in hero.get("planes", [])],
                      "deck_cut": deck_cut})
        print(f"{hero['id']}: {n_fac} facades, {len(idx) // 3 if glb else 0} triangles, {len(trees)} trees, {len(lanterns)} lanterns")
    write_json(OUT / "hero.json", index)


if __name__ == "__main__":
    main()
