"""The island's roads made to be driven: rounder curves, their real width, a smooth carriageway and painted lines.

From the road graph of the game (pipeline/overrides/nav.json: OpenStreetMap, ODbL), over the published world, so it
runs from build_models.py after build_roads.py (the Pages workflow publishes it without a world rebuild):

- Roads: the car ways joined into chains between junctions, their corners rounded with arcs that stay within
  ROUND_DEV of the mapped line (OSM's vertices stay where they are: the road is where it was, only rounder).
- Width (masks/<tile>.png, asphalt): the extra-urban roads, out of town, at WIDTH by class (measured on the 2022
  orthophoto: the provincial roads about 6-7 m between their edges, the country roads 4-5 m; a little wider here so
  two cars pass), wider again in tight bends (curve widening, as real roads have). Asphalt is only added, never
  taken away (the town's streets are the regional DBGT's, left as they are).
- Smooth carriageway (terrain/<tile>.bin): along the extra-urban roads the ground's 2 m grid (the LiDAR, with its
  ruts, banks and walls) is replaced by the road's own profile: the heights along the centre line smoothed over
  PROFILE_SIGMA, level across with a 2 % camber, blended into the ground beyond the edges over SHOULDER m. Never
  within BUILDING_GAP of a building, nor into the sea, nor more than MAX_MOVE. Done once per world (world.json
  "roadways"): running it again leaves the ground as it is.
- Lines (marks/<tile>.bin, marks.json): the provincial roads (tertiary) get white edge lines and a dashed centre
  line as on the island's roads (12 cm, the dashes 4.5 m every 12 m), draped on the new ground, only where the
  mask is asphalt (where the mapped line strays off the carriageway, no paint in the field).

- Kerbs (kerbs/<tile>.bin, kerbs.json): in town, where the asphalt of the masks meets the stone paving of a pavement
  (the regional DBGT's pedestrian areas), a granite kerb KERB_H high and KERB_W wide along the edge, its outline
  smoothed out of the mask's pixels; not inside the hero areas, which draw their own.

Out of town is where fewer than TOWN_BUILDINGS buildings stand within 40 m (the collision outlines of the published
world). Standard library, numpy and shapely.
"""
from __future__ import annotations

import json
import math
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union
from shapely.strtree import STRtree

from common import ORIGIN, OUT, TILE, write_json

NAV = Path(__file__).resolve().parent / "overrides" / "nav.json"
CLASSES = ("tertiary", "unclassified", "residential", "service")
# carriageway width by class (m), out of town
WIDTH = {"tertiary": 7.0, "unclassified": 5.2, "residential": 5.0, "service": 3.8}
SMOOTHED = ("tertiary", "unclassified")     # their ground is levelled
LINED = ("tertiary",)                         # and these are painted
ROUND_DEV = 1.5          # a rounded corner stays within this of the mapped vertex (m)
ARC_STEP = 2.0           # m between the points of an arc and of the profile
PROFILE_SIGMA = 9.0      # m: the heights along a road smoothed over this
MAX_GRADE = 0.22         # no steeper than this along the road (the island's steepest roads)
SHOULDER = 4.5           # m past the edge where the road's level blends back into the ground
CAMBER = 0.02
MAX_MOVE = 2.0           # m: the ground is never moved more than this
BUILDING_GAP = 2.5       # m: the ground next to a building is left as it is
TOWN_BUILDINGS = 6       # buildings within 40 m: in town
LINE_W, DASH, PERIOD = 0.12, 4.5, 12.0
EDGE_IN = 0.3            # the edge lines this far inside the asphalt's edge
MARK_LIFT = 0.025        # m over the ground
# The channel bridge and its roundabout arm draw their own stripes on the deck profile
# (client/src/rotonda.ts PONTE_MARK_CORRIDOR): lines draped on the old ground floated
# up to 0.67 m over the deck there, so none are painted inside this corridor.
PONTE_MARK_CORRIDOR = [(3468.2, -205.7), (3490.5, -180.4), (3506.1, -165.9),
                       (3521.6, -151.3), (3542.3, -126.0), (3552.7, -113.3)]
PONTE_MARK_RADIUS = 4.2
KERB_H, KERB_W = 0.12, 0.15
N = 129                  # heights per tile side (build_terrain.py)
VERSION = 1              # world.json "roadways": the ground already levelled (a new version needs a fresh world)
MASK_PX = 512


# ----------------------------------------------------------------------------------------------- the road chains

def chains(nav: dict) -> list[tuple[str, list[tuple[float, float]]]]:
    """the car ways of the classes in CLASSES joined into polylines [(class, [(x, z)])], broken at junctions, at a
    change of class, and at dead ends"""
    nodes, cls = nav["nodes"], nav["classes"]
    adj: dict[int, list[tuple[int, str]]] = defaultdict(list)
    for a, b, flags, _speed, _name, ci in nav["edges"]:
        c = cls[ci]
        if flags & 1 and c in CLASSES:
            adj[a].append((b, c)); adj[b].append((a, c))
    seen: set[tuple[int, int]] = set()
    out = []

    def through(n: int, c: str) -> bool:
        return len(adj[n]) == 2 and all(k == c for _, k in adj[n])

    for start in list(adj):
        for nxt, c in adj[start]:
            if (start, nxt) in seen or through(start, c):
                continue
            line = [start]
            prev, cur = start, nxt
            seen.add((prev, cur)); seen.add((cur, prev))
            line.append(cur)
            while through(cur, c):
                n2 = next(o for o, _ in adj[cur] if o != prev)
                if (cur, n2) in seen:
                    break
                seen.add((cur, n2)); seen.add((n2, cur))
                prev, cur = cur, n2
                line.append(cur)
            out.append((c, [tuple(nodes[i]) for i in line]))
    # loops with no junction at all
    for a in list(adj):
        for b, c in adj[a]:
            if (a, b) not in seen:
                line, prev, cur = [a, b], a, b
                seen.add((a, b)); seen.add((b, a))
                while True:
                    n2 = next((o for o, _ in adj[cur] if o != prev and (cur, o) not in seen), None)
                    if n2 is None:
                        break
                    seen.add((cur, n2)); seen.add((n2, cur))
                    line.append(n2); prev, cur = cur, n2
                out.append((c, [tuple(nodes[i]) for i in line]))
    return out


def rounded(pts: list[tuple[float, float]], dev: float = ROUND_DEV, step: float = ARC_STEP) -> list[tuple[float, float]]:
    """the polyline with each corner replaced by a circular arc tangent to both legs, as large as stays within `dev`
    of the corner's vertex and takes at most 45 % of either leg; the ends stay put"""
    if len(pts) < 3:
        return list(pts)
    P = [np.array(p, float) for p in pts]
    out = [tuple(P[0])]
    for i in range(1, len(P) - 1):
        a, v, b = P[i - 1], P[i], P[i + 1]
        u1, u2 = v - a, b - v
        l1, l2 = np.linalg.norm(u1), np.linalg.norm(u2)
        if l1 < 1e-6 or l2 < 1e-6:
            continue
        u1, u2 = u1 / l1, u2 / l2
        turn = math.acos(max(-1.0, min(1.0, float(u1 @ u2))))
        if turn < 0.02:
            out.append(tuple(v)); continue
        half = turn / 2
        # the arc's middle is R (1/cos(half) - 1) from the vertex; its tangent points R tan(half) along the legs
        r_dev = dev / (1 / math.cos(half) - 1)
        r_leg = 0.45 * min(l1, l2) / math.tan(half)
        R = min(r_dev, r_leg)
        t = R * math.tan(half)
        p1, p2 = v - u1 * t, v + u2 * t
        nrm = np.array([-u1[1], u1[0]])
        side = 1.0 if (u1[0] * u2[1] - u1[1] * u2[0]) > 0 else -1.0
        c = p1 + nrm * side * R
        a0, a1 = math.atan2(*(p1 - c)[::-1]), math.atan2(*(p2 - c)[::-1])
        da = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
        n = max(1, int(abs(da) * R / step))
        for k in range(n + 1):
            ang = a0 + da * k / n
            out.append((float(c[0] + R * math.cos(ang)), float(c[1] + R * math.sin(ang))))
    out.append(tuple(P[-1]))
    return out


def resample(pts, step: float = ARC_STEP) -> np.ndarray:
    line = LineString(pts)
    n = max(2, int(math.ceil(line.length / step)) + 1)
    return np.array([line.interpolate(d).coords[0] for d in np.linspace(0, line.length, n)])


def curvature(P: np.ndarray) -> np.ndarray:
    """1/radius at each point of an evenly resampled line (0 at the ends)"""
    k = np.zeros(len(P))
    for i in range(1, len(P) - 1):
        a, b, c = P[i - 1], P[i], P[i + 1]
        ab, bc, ca = np.linalg.norm(b - a), np.linalg.norm(c - b), np.linalg.norm(a - c)
        cross = abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
        if ab * bc * ca > 1e-9:
            k[i] = 2 * cross / (ab * bc * ca)
    # over about 20 m: a bend, not a kink
    w = np.ones(9) / 9
    return np.convolve(np.pad(k, 4, mode="edge"), w, mode="valid")


def widths(cls: str, P: np.ndarray) -> np.ndarray:
    """the carriageway's width along the line: the class's, plus the curve widening of a tight bend"""
    k = curvature(P)
    return WIDTH[cls] + np.minimum(1.6, 40.0 * k)        # +0.8 m at 50 m radius, +1.6 m in a hairpin


# ----------------------------------------------------------------------------------------------- the world

class World:
    """the published world's terrain heights and building outlines, tile by tile"""

    def __init__(self, out: Path = OUT):
        self.out = out
        self.meta = json.loads((out / "world.json").read_text())
        self.T = self.meta["tile"]
        self.have = {(t["x"], t["y"]) for t in self.meta["tiles"]}
        self.h: dict[tuple[int, int], np.ndarray] = {}
        self.dirty: set[tuple[int, int]] = set()
        outlines = []
        for f in (out / "collide").glob("*.json"):
            for b in json.loads(f.read_text()):
                p = b["p"]
                ring = [(p[i] / 10, p[i + 1] / 10) for i in range(0, len(p) - 1, 2)]
                if len(ring) >= 3:
                    g = Polygon(ring).buffer(0)
                    if not g.is_empty:
                        outlines.append(g)
        self.buildings = outlines
        self.btree = STRtree(outlines) if outlines else None

    def tile_of(self, x: float, z: float) -> tuple[int, int]:
        return math.floor(x / self.T), math.floor(-z / self.T)

    def heights(self, key) -> np.ndarray | None:
        if key not in self.have:
            return None
        if key not in self.h:
            raw = np.frombuffer((self.out / "terrain" / f"{key[0]}_{key[1]}.bin").read_bytes(), dtype="<i2")
            self.h[key] = raw.reshape(N, N).astype(np.float64) / 100
        return self.h[key]

    def ground(self, x: float, z: float) -> float | None:
        key = self.tile_of(x, z)
        h = self.heights(key)
        if h is None:
            return None
        step = self.T / (N - 1)
        c = (x - key[0] * self.T) / step
        r = (z + (key[1] + 1) * self.T) / step
        c0, r0 = min(N - 2, max(0, int(c))), min(N - 2, max(0, int(r)))
        fc, fr = c - c0, r - r0
        return float(h[r0, c0] * (1 - fc) * (1 - fr) + h[r0, c0 + 1] * fc * (1 - fr)
                     + h[r0 + 1, c0] * (1 - fc) * fr + h[r0 + 1, c0 + 1] * fc * fr)

    def in_town(self, x: float, z: float) -> bool:
        if self.btree is None:
            return False
        return len(self.btree.query(Point(x, z).buffer(40.0))) >= TOWN_BUILDINGS

    def save(self):
        for key in self.dirty:
            h = self.h[key]
            cm = np.clip(np.round(h * 100), -32768, 32767).astype("<i2")
            (self.out / "terrain" / f"{key[0]}_{key[1]}.bin").write_bytes(cm.tobytes())
            for t in self.meta["tiles"]:
                if (t["x"], t["y"]) == key:
                    t["min"], t["max"] = round(float(h.min()), 2), round(float(h.max()), 2)
        if self.dirty:
            write_json(self.out / "world.json", self.meta)


# ----------------------------------------------------------------------------------------------- the profile

def profile(ground: np.ndarray, step: float = ARC_STEP, ends: tuple[float, float] | None = None) -> np.ndarray:
    """the road's heights along its centre line from the ground's: outliers (a wall, a bank the line runs over) taken
    out, smoothed over PROFILE_SIGMA, no steeper than MAX_GRADE; the ends brought to `ends` (the junctions' heights,
    the same for every road that meets there), the ground's when not given"""
    g = ground.copy()
    n = len(g)
    if n < 3:
        return g
    k = 5
    med = np.array([np.median(g[max(0, i - k):i + k + 1]) for i in range(n)])
    s = PROFILE_SIGMA / step
    r = int(3 * s)
    w = np.exp(-0.5 * (np.arange(-r, r + 1) / s) ** 2)
    pad = np.pad(med, r, mode="edge")
    sm = np.convolve(pad, w / w.sum(), mode="valid")
    # the ends: to the junctions' heights over 12 m, so roads meeting at a junction meet at one height
    if ends is not None and math.isnan(ends[0]):
        pass
    elif ends is not None:
        i = np.arange(n) * step
        fa = np.clip(1 - i / 12.0, 0, 1)
        fb = np.clip(1 - (i[-1] - i) / 12.0, 0, 1)
        sm = sm + fa * (ends[0] - sm[0]) + fb * (ends[1] - sm[-1])
    else:
        e = np.clip(np.minimum(np.arange(n), np.arange(n)[::-1]) * step / 12.0, 0, 1)
        sm = g * (1 - e) + sm * e
    # grade limit, forwards and back
    lim = MAX_GRADE * step
    for i in range(1, n):
        sm[i] = min(max(sm[i], sm[i - 1] - lim), sm[i - 1] + lim)
    for i in range(n - 2, -1, -1):
        sm[i] = min(max(sm[i], sm[i + 1] - lim), sm[i + 1] + lim)
    return sm


# ----------------------------------------------------------------------------------------------- building it

def level(world: World, roads: list[tuple[str, np.ndarray, np.ndarray, np.ndarray]]) -> int:
    """the extra-urban roads' ground levelled to their profiles; returns how many heights changed"""
    T, step = world.T, world.T / (N - 1)
    best: dict[tuple[int, int], tuple[np.ndarray, np.ndarray]] = {}   # per tile: distance into the blend, new height
    for _cls, P, W, Hp in roads:
        for i in range(len(P) - 1):
            a, b = P[i], P[i + 1]
            half = max(W[i], W[i + 1]) / 2
            reach = half + SHOULDER
            x0, x1 = min(a[0], b[0]) - reach, max(a[0], b[0]) + reach
            z0, z1 = min(a[1], b[1]) - reach, max(a[1], b[1]) + reach
            for key in {world.tile_of(x, z) for x in (x0, x1) for z in (z0, z1)}:
                h = world.heights(key)
                if h is None:
                    continue
                c0 = max(0, int(math.floor((x0 - key[0] * T) / step))); c1 = min(N - 1, int(math.ceil((x1 - key[0] * T) / step)))
                r0 = max(0, int(math.floor((z0 + (key[1] + 1) * T) / step))); r1 = min(N - 1, int(math.ceil((z1 + (key[1] + 1) * T) / step)))
                if c0 > c1 or r0 > r1:
                    continue
                cc, rr = np.meshgrid(np.arange(c0, c1 + 1), np.arange(r0, r1 + 1))
                X = key[0] * T + cc * step
                Z = -(key[1] + 1) * T + rr * step
                d = b - a
                L2 = float(d @ d) or 1e-9
                t = np.clip(((X - a[0]) * d[0] + (Z - a[1]) * d[1]) / L2, 0, 1)
                px, pz = a[0] + t * d[0], a[1] + t * d[1]
                dist = np.hypot(X - px, Z - pz)
                hw = W[i] + (W[i + 1] - W[i]) * t
                hw = hw / 2
                hr = Hp[i] + (Hp[i + 1] - Hp[i]) * t
                y = hr - CAMBER * np.minimum(dist, hw)
                # how far into the blend: 0 on the carriageway (and half a metre past it), 1 at the shoulder's end
                u = np.clip((dist - hw - 0.5) / (SHOULDER - 0.5), 0, 1)
                if key not in best:
                    best[key] = (np.full((N, N), np.inf), np.zeros((N, N)))
                bu, by = best[key]
                sub_u, sub_y = bu[r0:r1 + 1, c0:c1 + 1], by[r0:r1 + 1, c0:c1 + 1]
                u = u + dist * 1e-4                        # on two roads at once (a junction): the nearer
                take = (dist <= reach) & (u < sub_u)
                sub_u[take] = u[take]
                sub_y[take] = y[take]
    changed = 0
    for key, (bu, by) in best.items():
        h = world.heights(key)
        mask = np.isfinite(bu)
        if not mask.any():
            continue
        rr, cc = np.nonzero(mask)
        X = key[0] * T + cc * step
        Z = -(key[1] + 1) * T + rr * step
        keep = np.ones(len(rr), bool)
        if world.btree is not None:
            for j in range(len(rr)):
                if len(world.btree.query(Point(X[j], Z[j]).buffer(BUILDING_GAP))):
                    keep[j] = False
        u = np.minimum(1.0, bu[rr, cc])
        w = 0.5 + 0.5 * np.cos(np.pi * u)                 # 1 on the road, easing to 0 at the shoulder's end
        old = h[rr, cc]
        # never moved more than MAX_MOVE (more is the mapped line off the road: a bank, a cut), and not into the sea
        new = old + np.clip((by[rr, cc] - old) * w, -MAX_MOVE, MAX_MOVE)
        keep &= (old > 0.4) & (by[rr, cc] > 0.4)
        ch = keep & (np.abs(new - old) >= 0.005)
        if ch.any():
            h[rr[ch], cc[ch]] = new[ch]
            world.dirty.add(key)
            changed += int(ch.sum())
    return changed


def paint(world: World, roads) -> int:
    """the carriageways as asphalt in the masks (only added), clear of the buildings"""
    from build_roads import paint_masks
    polys = []
    for _cls, P, W, _H in roads:
        segs = [LineString([P[i], P[i + 1]]).buffer((W[i] + W[i + 1]) / 4, cap_style="round") for i in range(len(P) - 1)]
        g = unary_union(segs)
        if world.btree is not None:
            near = [world.buildings[i] for i in world.btree.query(g)]
            if near:
                g = g.difference(unary_union([b.buffer(0.4) for b in near]))
        for p in getattr(g, "geoms", [g]):
            if p.is_empty:
                continue
            polys.append(Polygon([(ORIGIN[0] + x, ORIGIN[1] - z) for x, z in p.exterior.coords],
                                 [[(ORIGIN[0] + x, ORIGIN[1] - z) for x, z in r.coords] for r in p.interiors]).buffer(0))
    return paint_masks(polys, world.out)


class Masks:
    def __init__(self, out: Path, T: float):
        self.out, self.T, self.im = out, T, {}

    def asphalt(self, x: float, z: float) -> bool:
        key = (math.floor(x / self.T), math.floor(-z / self.T))
        if key not in self.im:
            p = self.out / "masks" / f"{key[0]}_{key[1]}.png"
            self.im[key] = np.array(Image.open(p).convert("RGB")) if p.exists() else None
        m = self.im[key]
        if m is None:
            return False
        c = int((x - key[0] * self.T) / self.T * MASK_PX)
        r = int((1 - (-z - key[1] * self.T) / self.T) * MASK_PX)
        return m[min(MASK_PX - 1, max(0, r)), min(MASK_PX - 1, max(0, c)), 0] > 127


def on_ponte_deck(x: float, z: float) -> bool:
    """inside the channel bridge corridor, where the deck paints its own stripes"""
    for (ax, az), (bx, bz) in zip(PONTE_MARK_CORRIDOR, PONTE_MARK_CORRIDOR[1:]):
        vx, vz = bx - ax, bz - az
        t = min(1.0, max(0.0, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)))
        if math.hypot(x - ax - vx * t, z - az - vz * t) < PONTE_MARK_RADIUS:
            return True
    return False


def marks(world: World, masks: Masks, roads) -> dict[tuple[int, int], list[float]]:
    """the painted lines as triangles (x, y, z per vertex), by tile"""
    out: dict[tuple[int, int], list[float]] = defaultdict(list)

    def strip(P: np.ndarray, off: np.ndarray, dashed: bool):
        n = len(P)
        if n < 2:
            return
        d = np.gradient(P, axis=0)
        d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
        nrm = np.stack([-d[:, 1], d[:, 0]], axis=1)
        C = P + nrm * off[:, None]
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))])
        for i in range(n - 1):
            if dashed and (s[i] % PERIOD) > DASH:
                continue
            a, b = C[i], C[i + 1]
            mid = (a + b) / 2
            if on_ponte_deck(*mid):
                continue
            if not (masks.asphalt(*a) and masks.asphalt(*b)):
                continue
            ga, gb = world.ground(*a), world.ground(*b)
            if ga is None or gb is None:
                continue
            na, nb = nrm[i] * LINE_W / 2, nrm[i + 1] * LINE_W / 2
            q = [(a - na, ga), (a + na, ga), (b + nb, gb), (b - nb, gb)]
            v = [(p[0], y + MARK_LIFT, p[1]) for p, y in q]
            key = world.tile_of(*mid)
            for tri in ((0, 1, 2), (0, 2, 3)):
                for k in tri:
                    out[key].extend(v[k])
    for cls, P, W, _H in roads:
        if cls not in LINED:
            continue
        half = W / 2 - EDGE_IN
        strip(P, half, False)
        strip(P, -half, False)
        strip(P, np.zeros(len(P)), True)
    return out


def kerb_lines(m: np.ndarray, x0: float, z0: float, T: float) -> list[np.ndarray]:
    """the asphalt's edges that face stone paving, in a tile's mask (rows from north), as smoothed polylines in local
    (x, z) with the asphalt on their left"""
    from rasterio.features import shapes
    from rasterio.transform import Affine
    px = T / m.shape[0]
    asphalt = (m[..., 0] > 127).astype(np.uint8)
    paving = m[..., 1] > 127
    if not asphalt.any() or not paving.any():
        return []
    tr = Affine(px, 0, x0, 0, px, z0)                     # column -> x east, row -> z south
    out = []
    for geom, val in shapes(asphalt, mask=asphalt.astype(bool), transform=tr):
        if not val:
            continue
        poly = Polygon(geom["coordinates"][0], geom["coordinates"][1:]).buffer(0)
        if poly.area < 20:
            continue
        poly = poly.buffer(0.6, join_style="round").buffer(-0.6, join_style="round").simplify(0.25)
        for g in getattr(poly, "geoms", [poly]):
            for ring in [g.exterior, *g.interiors]:
                P = resample(list(ring.coords), 1.0)
                if len(P) < 3:
                    continue
                # outward: the side away from the asphalt
                d = np.gradient(P, axis=0)
                d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
                nrm = np.stack([d[:, 1], -d[:, 0]], axis=1)
                if Polygon(ring).buffer(0).contains(Point(*(P[0] + nrm[0] * 0.7))) == (ring is g.exterior):
                    nrm = -nrm
                probe = P + nrm * 0.8
                c = ((probe[:, 0] - x0) / px).astype(int)
                r = ((probe[:, 1] - z0) / px).astype(int)
                ok = (c >= 0) & (c < m.shape[1]) & (r >= 0) & (r < m.shape[0])
                pave = np.zeros(len(P), bool)
                pave[ok] = paving[r[ok], c[ok]]
                # runs along paving, at least 3 m
                i = 0
                while i < len(P):
                    if not pave[i]:
                        i += 1; continue
                    j = i
                    while j + 1 < len(P) and pave[j + 1]:
                        j += 1
                    if j - i >= 3:
                        out.append((P[i:j + 1], nrm[i:j + 1]))
                    i = j + 1
    return out


def kerbs(world: World, heroes: list[tuple[float, float, float]]) -> dict[tuple[int, int], list[float]]:
    """the kerbs' triangles (x, y, z) by tile: a face from the road up, a top towards the pavement"""
    out: dict[tuple[int, int], list[float]] = defaultdict(list)
    T = world.T
    for key in sorted(world.have):
        p = world.out / "masks" / f"{key[0]}_{key[1]}.png"
        if not p.exists():
            continue
        m = np.array(Image.open(p).convert("RGB"))
        if (m[..., 0] > 127).sum() < 50 or (m[..., 1] > 127).sum() < 50:
            continue
        x0, z0 = key[0] * T, -(key[1] + 1) * T
        for P, nrm in kerb_lines(m, x0, z0, T):
            for i in range(len(P) - 1):
                a, b = P[i], P[i + 1]
                mid = (a + b) / 2
                if not world.in_town(*mid) or any(math.hypot(mid[0] - hx, mid[1] - hz) < hr for hx, hz, hr in heroes):
                    continue
                ga, gb = world.ground(*a), world.ground(*b)
                if ga is None or gb is None:
                    continue
                ia, ib = a + nrm[i] * KERB_W, b + nrm[i + 1] * KERB_W
                lo = [(a, ga), (b, gb)]
                face = [(a[0], ga - 0.05, a[1]), (b[0], gb - 0.05, b[1]), (b[0], gb + KERB_H, b[1]), (a[0], ga + KERB_H, a[1])]
                top = [(a[0], ga + KERB_H, a[1]), (b[0], gb + KERB_H, b[1]), (ib[0], gb + KERB_H, ib[1]), (ia[0], ga + KERB_H, ia[1])]
                k = world.tile_of(*mid)
                for q in (face, top):
                    for tri in ((0, 1, 2), (0, 2, 3)):
                        for t in tri:
                            out[k].extend(q[t])
                del lo
    return out


def hero_circles(out: Path) -> list[tuple[float, float, float]]:
    p = out / "hero.json"
    if not p.exists():
        return []
    return [(c[0], c[1], c[2]) for h in json.loads(p.read_text()) for c in h.get("excl") or []]


def write_tiles(out: Path, folder: str, tiles: dict) -> int:
    (out / folder).mkdir(parents=True, exist_ok=True)
    for f in (out / folder).glob("*.bin"):
        f.unlink()
    index = []
    for key, v in tiles.items():
        (out / folder / f"{key[0]}_{key[1]}.bin").write_bytes(np.asarray(v, dtype="<f4").tobytes())
        index.append(f"{key[0]}_{key[1]}")
    write_json(out / f"{folder}.json", {"tiles": sorted(index)})
    return len(index)


def build(out: Path = OUT, nav_path: Path = NAV) -> dict:
    nav = json.loads(nav_path.read_text())
    world = World(out)
    found = []
    for cls, pts in chains(nav):
        P = resample(rounded(pts))
        mid = P[len(P) // 2]
        if world.in_town(*mid):
            continue
        g = np.array([world.ground(x, z) for x, z in P], dtype=object)
        if any(v is None for v in g):
            continue
        found.append((cls, P, g.astype(float)))
    # a junction's height: the mean of the smoothed ends of the levelled roads that meet there
    meet: dict[tuple[int, int], list[float]] = defaultdict(list)
    at = lambda p: (round(p[0] * 2), round(p[1] * 2))  # noqa: E731  (half a metre)
    for cls, P, g in found:
        if cls in SMOOTHED:
            sm = profile(g, ends=(math.nan, math.nan))                 # smoothed, its ends free
            meet[at(P[0])].append(float(sm[0])); meet[at(P[-1])].append(float(sm[-1]))
    roads = []
    for cls, P, g in found:
        if cls in SMOOTHED:
            ends = (float(np.mean(meet[at(P[0])])), float(np.mean(meet[at(P[-1])])))
            Hp = profile(g, ends=ends)
        else:
            Hp = g
        roads.append((cls, P, widths(cls, P), Hp))
    smoothed = [r for r in roads if r[0] in SMOOTHED]
    # once per world: the published release comes unlevelled, and levelling twice would move it again
    changed = 0
    if world.meta.get("roadways") != VERSION:
        changed = level(world, smoothed)
        world.meta["roadways"] = VERSION
        world.dirty.add(next(iter(world.have)))
        world.heights(next(iter(world.have)))
    world.save()
    tiles = paint(world, roads)
    masks = Masks(out, world.T)
    n_marks = write_tiles(out, "marks", marks(world, masks, roads))
    n_kerbs = write_tiles(out, "kerbs", kerbs(world, hero_circles(out)))
    km = sum(float(np.sum(np.linalg.norm(np.diff(P, axis=0), axis=1))) for _c, P, _W, _H in roads) / 1000
    stats = {"roads": len(roads), "km": round(km, 1), "heights": changed, "mask_tiles": tiles, "mark_tiles": n_marks,
             "kerb_tiles": n_kerbs}
    print(f"roadways: {stats['roads']} extra-urban roads, {stats['km']} km; {changed} heights levelled, "
          f"{tiles} mask tiles, lines on {n_marks} tiles, kerbs on {n_kerbs}")
    return stats


def main():
    if not (OUT / "world.json").exists() or not NAV.exists():
        return
    build()


if __name__ == "__main__":
    main()
