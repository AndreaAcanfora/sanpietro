"""Corso Cavour north, the building-side (west) pavement from Pizzeria Partenope to Ristorante 035 (Corso Cavour 68).

About 230 m of the harbour-front pavement that no hero area details: the ground was the procedural terrain with the
lungomare hero's porphyry and the generic LiDAR trees. Rebuilt from code as seven placed models (one per straight
stretch of kerb, so each has its own frame along the street), which go online at the merge:

- the pavement in the stone slabs of Partenope's slab (the same `piazza_cubetti` texture), walkable (`floor` collide
  shapes at the measured levels) with the hero paving cut under it (`ground_cut`);
- the kerb to the road: ONE step at the Partenope end, then TWO from about 10 m past Via Caprera: an intermediate band
  of pinkish granite rises out of the road level along the kerb and becomes the lower step, with the upper step on it
  up to the pavement (the measured kerb grows from 0.30 to 0.40-0.55 m there, too tall for one step);
- dropped kerbs at the two zebra crossings, and the long ramp in the kerb recess in front of Da Nicolo (the DBGT
  pedestrian area steps back from the kerb there, and the DTM shows the surface rising along it from the road to the
  pavement), with a low parapet on the road side;
- every LiDAR tree on this pavement rebuilt as Partenope's trees (`partenope.ficus`, `partenope.small_olive`: the
  ficus row of the lungomare; a low one as a small tree), the generic ones hidden one by one (`clear_trees` circles);
- the worn white road markings on the Corso Cavour asphalt: the parallel parking line and bays along this kerb, the
  dashed line between the two lanes, the angled bays on the harbour side and the two zebra crossings.

Sources: the regional DBGT (area di circolazione pedonale AC_PED_76: kerb and facade lines, the recess of the ramp),
the 2008 regional LiDAR DTM at 1 m (levels, measured by assets/src/cavour_nord_measure.py into
cavour_nord_levels.json), the 2022 orthophoto (the tree row, the parking, the crossings), the LiDAR trees of the
published world, OSM (the crossing node by Via Santa Lucia) and the Wikimedia Commons photo of the Corso by trolvag
(2012, CC BY-SA 3.0: the whitewashed ficus row). The ramp in front of Da Nicolo is the owner's local knowledge
(2026-12-13). Nothing here is taken from proprietary imagery.

Frame of every model: x along the kerb (south to north), z out from the kerb towards the road and the harbour (the
kerb face at z = 0, the pavement at z < 0), y up from the road at the model's origin (as pizzeria_partenope).
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh
from shapely.geometry import LineString, Point, Polygon

sys.path.insert(0, str(Path(__file__).resolve().parent))
import partenope as P  # noqa: E402  (textures, materials, trees, planar_uv)
from houses import Builder, MODELS  # noqa: E402

AUTHOR = "AndreaAcanfora"
LEVELS = Path(__file__).resolve().parent / "cavour_nord_levels.json"

# ------------------------------------------------------------------ the measured outline (world local metres)
# DBGT area di circolazione pedonale AC_PED_76 ("su marciapiede"): from Via Caprera to the corner by 035.
PAVEMENT = Polygon([
    (3461.6, -748.3), (3441.5, -755.2), (3450.3, -780.0), (3450.7, -781.2), (3451.2, -782.4), (3467.1, -817.7),
    (3521.6, -915.3), (3523.2, -918.5), (3523.8, -919.7), (3528.3, -926.5), (3531.4, -931.2), (3538.9, -949.1),
    (3537.4, -949.9), (3538.4, -952.5), (3543.0, -962.4), (3545.5, -960.3), (3546.4, -959.6), (3547.7, -956.5),
    (3548.0, -947.5), (3547.5, -942.4), (3547.0, -938.0), (3511.1, -855.9), (3508.8, -854.6), (3504.1, -855.4),
    (3495.3, -837.2), (3495.7, -823.2)])
# The strip between the north end of Partenope's slab (its local x = 24.2, pizzeria_partenope ground_cut) and the
# mouth of Via Caprera: the north end of DBGT AC_PED_67, its kerb continuing Partenope's.
STRIP = Polygon([(3441.9, -742.2), (3455.5, -737.35), (3459.1, -743.4), (3440.2, -752.1)])

# Kerb runs, south to north. Run 0 is the strip (Partenope's kerb line); run 1 is AC_PED_76's kerb, straight across
# the ramp recess (the recess is behind the kerb line), split where the kerb bends and in the middle of the two long
# straights so that every model stays within ~45 m.
KERB_RUNS = [
    [(3455.5, -737.35), (3459.1, -743.4)],
    [(3461.6, -748.3), (3478.65, -785.75), (3495.7, -823.2), (3511.1, -855.9), (3529.05, -896.95),
     (3547.0, -938.0), (3547.7, -956.5)],
]
RUN_POLYGONS = [STRIP, PAVEMENT]

PARTENOPE_SLAB = 1.083       # world y of Partenope's slab top (its origin 1.223 + SLAB_TOP -0.14)
BAND_W = 0.45                # the pinkish granite band, road side of the kerb
KERB_W = 0.25                # the kerb stones on the pavement edge
TWO_STEPS = (6.0, 16.0)      # run 1: the band rises out of the road between these distances along the kerb
DROP_DEPTH = 2.4             # dropped kerb at a crossing: the pavement slopes down over this depth (about 1:4)
ZEBRA_HALF = 2.0             # zebra crossings are 4 m wide along the road
OSM_CROSSING = (3484.7, -782.0)   # highway=crossing by Via Santa Lucia (OSM), mid-road
PARK_W = 2.0                 # parallel parking bays along this kerb, outside the band
BAY_LEN = 5.5
EAST_BAY = 5.0               # depth of the angled bays on the harbour side, at the far edge of the asphalt


# ------------------------------------------------------------------ runs: arc length, frames
def run_length(run):
    return sum(math.dist(a, b) for a, b in zip(run, run[1:]))


def edges(run):
    out, s = [], 0.0
    for a, b in zip(run, run[1:]):
        L = math.dist(a, b)
        out.append((s, s + L, a, ((b[0] - a[0]) / L, (b[1] - a[1]) / L)))
        s += L
    return out


def at(run, s):
    """kerb point and unit tangent (northwards) at distance s along the run"""
    for s0, s1, a, t in edges(run):
        if s <= s1 + 1e-9:
            return (a[0] + t[0] * (s - s0), a[1] + t[1] * (s - s0)), t
    s0, s1, a, t = edges(run)[-1]
    return (a[0] + t[0] * (s - s0), a[1] + t[1] * (s - s0)), t


def to_run(run, x, z):
    """(s, u) of a world point: s along the run, u out towards the road (+) or the facades (-)"""
    best = None
    for s0, s1, a, t in edges(run):
        d = (x - a[0]) * t[0] + (z - a[1]) * t[1]
        dc = min(max(d, 0.0), s1 - s0)
        px, pz = a[0] + t[0] * dc, a[1] + t[1] * dc
        dist = math.hypot(x - px, z - pz)
        if best is None or dist < best[0]:
            u = (x - a[0]) * (-t[1]) + (z - a[1]) * t[0]
            best = (dist, s0 + d, u)
    return best[1], best[2]


def run_polygon(run):
    return RUN_POLYGONS[KERB_RUNS.index(run)]


def depths(run, s):
    """(recess, facade): distances from the kerb line inwards to where the pavement starts (the ramp recess) and
    to where it ends (the facades), measured on the DBGT outline"""
    (x, z), (tx, tz) = at(run, s)
    nx, nz = -tz, tx
    ray = LineString([(x + nx * 0.02, z + nz * 0.02), (x - nx * 40, z - nz * 40)])
    hit = ray.intersection(run_polygon(run))
    parts = [hit] if hit.geom_type == "LineString" else list(getattr(hit, "geoms", []))
    parts = [p for p in parts if p.geom_type == "LineString" and p.length > 0.05]
    if not parts:
        return 0.0, 0.0
    ds = sorted((Point(x, z).distance(Point(p.coords[0])), Point(x, z).distance(Point(p.coords[-1]))) for p in parts)
    recess = min(ds[0])
    facade = max(ds[0])
    return (recess if recess > 0.3 else 0.0), facade


# ------------------------------------------------------------------ levels
class Levels:
    def __init__(self, path=LEVELS):
        self.data = json.loads(path.read_text())
        self.offsets = np.array(self.data["offsets"])

    def rows(self, ri):
        return self.data["runs"][ri]["levels"]

    def _interp(self, ri, s, key):
        rows = self.rows(ri)
        ss = np.array([r["s"] for r in rows])
        return float(np.interp(s, ss, [r[key] for r in rows]))

    def walk(self, ri, s):
        return PARTENOPE_SLAB if ri == 0 else self._interp(ri, s, "walk")

    def road(self, ri, s):
        return self._interp(ri, s, "road")

    def east(self, ri, s):
        return self._interp(ri, s, "east")

    def asphalt(self, ri, s, u):
        rows = self.rows(ri)
        ss = np.array([r["s"] for r in rows])
        i = int(np.clip(np.searchsorted(ss, s) - 1, 0, len(ss) - 2))
        f = float(np.clip((s - ss[i]) / (ss[i + 1] - ss[i]), 0, 1))
        a = np.array(rows[i]["asphalt"]) * (1 - f) + np.array(rows[i + 1]["asphalt"]) * f
        return float(np.interp(u, self.offsets, a))

    def trees(self, ri):
        return self.data["runs"][ri]["trees"]


def crossings(ri):
    """centres (s) of the zebra crossings on a run: the OSM crossing node, and the one at the foot of the ramp"""
    if ri != 1:
        return []
    return [dropped_crossings(ri)[0], ramp_span()[0] + ZEBRA_HALF]


def dropped_crossings(ri):
    """the crossings that need a dropped kerb: not the one at the ramp, whose foot is already at the road level"""
    return [to_run(KERB_RUNS[1], *OSM_CROSSING)[0]] if ri == 1 else []


def ramp_span():
    """(bottom, top): where the kerb recess of the ramp starts and ends along run 1"""
    run = KERB_RUNS[1]
    return to_run(run, 3495.7, -823.2)[0], to_run(run, 3508.8, -854.6)[0]


def blend(s, centre, half, fade=1.2):
    d = abs(s - centre)
    return 1.0 if d <= half else max(0.0, 1.0 - (d - half) / fade)


def profile(L, ri, s):
    """the cross-section of the pavement edge at s: points (u, y) from the facade to under the road, world y"""
    run = KERB_RUNS[ri]
    recess, facade = depths(run, s)
    W, R = L.walk(ri, s), L.road(ri, s)
    rise = W - R
    t = 0.0
    if ri == 1:
        t = float(np.clip((s - TWO_STEPS[0]) / (TWO_STEPS[1] - TWO_STEPS[0]), 0, 1))
    yb = R - 0.02 + t * (rise / 2 + 0.02)          # band top: under the asphalt where there is one step
    c = max([blend(s, sc, ZEBRA_HALF, 2.0) for sc in dropped_crossings(ri)] + [0.0])
    yk = W + (R + 0.03 - W) * c                    # kerb stones, lowered at a crossing
    yb = yb + (R + 0.005 - yb) * c
    if recess > 0:
        b0, b1 = ramp_span()
        f = float(np.clip((s - b0) / (b1 - b0), 0, 1))
        yr = (L.road(ri, b0) + 0.03) * (1 - f) + W * f
        # the low parapet between the ramp and the road, flush at the foot where the zebra lands on the ramp
        yk2 = min(W, yr + 0.15 * float(np.clip((s - b0 - 2 * ZEBRA_HALF) / 4.0, 0, 1)))
        yb = min(yb, (yk2 + R) / 2)
        ua, ya, yp = -recess, yr, yr
    else:
        ua = -(KERB_W + DROP_DEPTH * c) if c > 0 else -KERB_W
        ya, yp, yk2 = W, yk, yk
    ua = max(ua, -facade + 0.1)
    pts = [(-facade, W - 0.3), (-facade, W), (ua, W), (ua, ya), (-KERB_W, yp), (-KERB_W, yk2), (0.0, yk2),
           (0.0, yb), (BAND_W, yb), (BAND_W, R - 0.12)]
    return pts, dict(recess=recess, facade=facade, W=W, R=R, yb=yb, yk=yk2, ua=ua, yr=ya, c=c)


# materials of the gaps between consecutive profile points
GAP_MATS = ["kerb_p", "piazza_cubetti", "kerb_p", "piazza_cubetti", "kerb_p", "kerb_p", "kerb_p", "granito_rosa",
            "granito_rosa"]


def materials(B):
    P.TM(B, "piazza_cubetti", P.cubetti_texture(), 0.95)
    P.M(B, "kerb_p", "#a79d8c", 0.95)
    P.M(B, "granito_rosa", "#b39a91", 0.9)       # the pinkish granite of the intermediate band
    P.M(B, "zebra_white", "#e6e3da", 0.9)        # worn white paint, as Partenope's zebra


def samples(ri, s0, s1):
    """distances along the run: every metre, every half metre near crossings and the ramp"""
    out, s = [s0], s0
    fine = [(c - ZEBRA_HALF - 2, c + ZEBRA_HALF + 2) for c in crossings(ri)]
    if ri == 1:
        b0, b1 = ramp_span()
        fine.append((b0 - 2, b1 + 2))
        fine.append((TWO_STEPS[0] - 1, TWO_STEPS[1] + 1))
    while s < s1 - 1e-6:
        step = 0.5 if any(a <= s <= b for a, b in fine) else 1.0
        s = min(s1, s + step)
        out.append(s)
    return out


def add_quad(B, name, a, b, c, d, want):
    """quad a-b-c-d (3D, model frame), its face turned towards `want`"""
    v = np.array([a, b, c, d], float)
    n = np.cross(v[1] - v[0], v[2] - v[0])
    if np.linalg.norm(n) < 1e-6:
        n = np.cross(v[2] - v[0], v[3] - v[0])
        if np.linalg.norm(n) < 1e-6:
            return
    faces = [[0, 1, 2], [0, 2, 3]] if np.dot(n, want) >= 0 else [[0, 2, 1], [0, 3, 2]]
    m = trimesh.Trimesh(v, faces, process=False)
    B.add(name, P.planar_uv(m, 1.2) if name == "piazza_cubetti" else m)


def prism(B, name, pts, y0, y1):
    m = trimesh.creation.extrude_polygon(Polygon([(x, -z) for x, z in pts]), y1 - y0)
    m.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
    m.apply_translation((0, y0, 0))
    B.add(name, m)


# ------------------------------------------------------------------ one model
def segments():
    """(slug, run index, s0, s1): one model per straight stretch of kerb"""
    out = [("cavour_nord_0", 0, 0.0, run_length(KERB_RUNS[0]))]
    for k, (s0, s1, _a, _t) in enumerate(edges(KERB_RUNS[1]), 1):
        out.append((f"cavour_nord_{k}", 1, s0, s1))
    return out


def build_segment(L, slug, ri, s0, s1):
    run = KERB_RUNS[ri]
    (ox, oz), (tx, tz) = at(run, s0 + 1e-6)
    y0 = L.road(ri, s0)
    yaw = math.atan2(-tz, tx)
    B = Builder()
    materials(B)
    ss = samples(ri, s0, s1)
    profs = [profile(L, ri, s) for s in ss]

    def V(s, u, y):
        return (s - s0, y - y0, u)

    # ---- the swept pavement edge
    for (sa, (pa, _ia)), (sb, (pb, _ib)) in zip(zip(ss, profs), zip(ss[1:], profs[1:])):
        for j, name in enumerate(GAP_MATS):
            (ua0, ya0), (ua1, ya1) = pa[j], pa[j + 1]
            (ub0, yb0), (ub1, yb1) = pb[j], pb[j + 1]
            du, dy = (ua1 - ua0 + ub1 - ub0) / 2, (ya1 - ya0 + yb1 - yb0) / 2
            if abs(du) < 1e-3 and abs(dy) < 1e-3:
                continue
            want = np.array([0.0, du, -dy])            # (x, y, z): the profile normal (-dy, du) in (u, y)
            add_quad(B, name, V(sa, ua0, ya0), V(sa, ua1, ya1), V(sb, ub1, yb1), V(sb, ub0, yb0), want)
    # ---- caps where the pavement ends at a street mouth (not at a joint with the next model)
    run_end = run_length(run)
    for s, prof, sign in ((ss[0], profs[0][0], -1.0), (ss[-1], profs[-1][0], 1.0)):
        at_end = (s <= 1e-6 and ri == 1) or (s >= run_end - 1e-6)
        if not at_end:
            continue
        for (u0, y_0), (u1, y_1) in zip(prof, prof[1:]):
            if abs(u1 - u0) < 1e-3:
                continue
            low = min(y_0, y_1, L.road(ri, s) - 0.12)
            add_quad(B, "kerb_p", V(s, u0, low), V(s, u1, low), V(s, u1, y_1), V(s, u0, y_0), np.array([sign, 0, 0]))

    # ---- trees: the LiDAR trees of this stretch, rebuilt as Partenope's
    clears, collide = [], []
    for k, tr in enumerate(L.trees(ri)):
        # a tree just past either end of the run (on the corner of a side street) goes with the end segment
        if not (s0 <= tr["s"] < s1 or (s1 >= run_end - 1e-6 and tr["s"] >= s1) or (s0 < 1e-6 and tr["s"] < 0)):
            continue
        s_, u_ = tr["s"], min(tr["u"], -1.4)
        wl = L.walk(ri, s_) - y0
        x_, z_ = s_ - s0, u_
        seed = 300 + 17 * k + 7 * ri
        if tr["h"] >= 3.0:
            P.ficus(B, x_, z_, seed, float(np.clip(tr["h"] / 6.7, 0.8, 1.6)), dy=wl - 0.06)
            collide.append({"box": [round(x_ - 1.1, 2), round(z_ - 1.1, 2), round(x_ + 1.1, 2), round(z_ + 1.1, 2)],
                            "top": round(wl + 0.2, 2)})
        else:
            P.small_olive(B, x_, z_, seed, dy=wl - 0.06)
            collide.append({"box": [round(x_ - 0.85, 2), round(z_ - 0.85, 2), round(x_ + 0.85, 2), round(z_ + 0.85, 2)],
                            "top": round(wl + 0.1, 2)})
        clears.append([round(tr["s"] - s0, 2), round(tr["u"], 2), 1.5])

    # ---- road markings, draped on the hero asphalt
    zebras = crossings(ri)
    b0, b1 = ramp_span() if ri == 1 else (1e9, -1e9)

    def free(s, margin=3.0):
        if any(abs(s - c) < ZEBRA_HALF + margin for c in zebras):
            return False
        if b0 - margin < s < b1 + 1.0:
            return False
        return 4.0 < s < run_end - 6.0

    def paint(s_a, s_b, u_a, u_b, w):
        """a painted line from (s_a, u_a) to (s_b, u_b), w wide, in pieces of at most 1 m on the asphalt"""
        n = max(1, int(math.ceil(math.hypot(s_b - s_a, u_b - u_a) / 1.0)))
        ds, du = s_b - s_a, u_b - u_a
        Ln = math.hypot(ds, du)
        ps, pu = -du / Ln * w / 2, ds / Ln * w / 2
        for i in range(n):
            fa, fb = i / n, (i + 1) / n
            ca = (s_a + ds * fa, u_a + du * fa)
            cb = (s_a + ds * fb, u_a + du * fb)
            quad = [(ca[0] - ps, ca[1] - pu), (ca[0] + ps, ca[1] + pu), (cb[0] + ps, cb[1] + pu), (cb[0] - ps, cb[1] - pu)]
            # 4 cm over the highest asphalt under it, as napoleone.py's bay stripes: the hero paving is drawn with a
            # polygon offset that pulls it towards the camera, and at a grazing view it ate lower paint
            top = max(L.asphalt(ri, qs, qu) for qs, qu in quad) + 0.04
            prism(B, "zebra_white", [(qs - s0, qu) for qs, qu in quad], top - 0.07 - y0, top - y0)

    if ri == 1:
        edge_u = BAND_W + PARK_W
        s = math.ceil(s0)
        while s < s1:                                   # parallel parking: edge line and bay ends
            if free(s) and free(s + 1.0):
                paint(s, min(s + 1.0, s1), edge_u, edge_u, 0.12)
            s += 1.0
        k0 = math.ceil(s0 / BAY_LEN)
        for k in range(k0, int(s1 / BAY_LEN) + 1):
            s = k * BAY_LEN
            if s0 <= s < s1 and free(s):
                paint(s, s, BAND_W + 0.1, edge_u, 0.12)
        s = math.ceil(s0 / 7.5) * 7.5                    # dashed line between the two lanes: 3 m on, 4.5 m off
        while s < s1:
            if free(s, 1.0) and free(min(s + 3.0, s1), 1.0):
                uc = (edge_u + L.east(ri, s) - EAST_BAY) / 2
                uc2 = (edge_u + L.east(ri, min(s + 3.0, s1)) - EAST_BAY) / 2
                paint(s, min(s + 3.0, s1), uc, uc2, 0.12)
            s += 7.5
        s = math.ceil(s0)
        while s < s1:                                   # harbour side: edge of the angled bays
            if free(s, 1.0):
                ue = L.east(ri, s) - EAST_BAY
                paint(s, min(s + 1.0, s1), ue, L.east(ri, min(s + 1.0, s1)) - EAST_BAY, 0.12)
            s += 1.0
        s = math.ceil(s0 / 2.6) * 2.6                   # angled bays, 60 degrees to the kerb
        while s < s1 - 2.9:
            if free(s, 1.0) and free(s + 2.9, 1.0):
                ue = L.east(ri, s) - EAST_BAY
                paint(s, s + EAST_BAY / math.tan(math.radians(60)), ue, ue + EAST_BAY - 0.3, 0.12)
            s += 2.6
        for c in zebras:                                # zebra bars along the traffic, 0.5 m wide, 0.5 m apart
            if not (s0 <= c < s1):
                continue
            far = L.east(ri, c) - 0.3
            u = BAND_W + 0.4
            while u + 0.5 <= far:
                paint(c - ZEBRA_HALF + 0.05, c + ZEBRA_HALF - 0.05, u + 0.25, u + 0.25, 0.5)
                u += 1.0

    # ---- walkable floors (the terrain under them takes their height) and the ground cut
    floors = []
    edges_s = [s0]
    while edges_s[-1] < s1 - 1e-6:
        s = edges_s[-1]
        fine = any(abs(s - c) < ZEBRA_HALF + 3 for c in zebras) or (b0 - 2 < s < b1 + 2)
        edges_s.append(min(s1, s + (1.0 if fine else 2.0)))
    for sa, sb in zip(edges_s, edges_s[1:]):
        pr = [profile(L, ri, s)[1] for s in (sa, (sa + sb) / 2, sb)]
        mid = pr[1]
        facade = min(p["facade"] for p in pr)
        ua = min(p["ua"] for p in pr)
        x0, x1 = round(sa - s0, 2), round(sb - s0, 2)
        if ua - (-facade) > 0.3:
            floors.append({"floor": [x0, round(-facade + 0.1, 2), x1, round(ua, 2)],
                           "h": round(min(p["W"] for p in pr) - 0.01 - y0, 3)})
        if mid["recess"] > 0:
            inner = max(p["ua"] for p in pr)
            if inner < -KERB_W - 0.05:
                floors.append({"floor": [x0, round(inner, 2), x1, -KERB_W],
                               "h": round(min(p["yr"] for p in pr) - 0.01 - y0, 3)})
        elif mid["c"] > 0:
            for k in range(3):                         # the dropped kerb, in three steps down to the road
                za, zb = ua + (-KERB_W - ua) * k / 3, ua + (-KERB_W - ua) * (k + 1) / 3
                h = min(p["W"] + (p["yk"] - p["W"]) * (k + 1) / 3 for p in pr) - 0.01
                floors.append({"floor": [x0, round(za, 2), x1, round(zb, 2)], "h": round(h - y0, 3)})
        floors.append({"floor": [x0, -KERB_W, x1, 0.0], "h": round(min(p["yk"] for p in pr) - 0.01 - y0, 3)})
        floors.append({"floor": [x0, 0.0, x1, BAND_W],
                       "h": round(min(max(p["yb"], p["R"]) for p in pr) - 0.01 - y0, 3)})
    top = [[round(s - s0, 2), round(-p[1]["facade"], 2)] for s, p in zip(ss, profs)]
    cut = top + [[round(ss[-1] - s0, 2), BAND_W], [round(ss[0] - s0, 2), BAND_W]]

    meta = {
        "name": f"Corso Cavour north, pavement and kerb ({int(slug[-1]) + 1} of {len(segments())})",
        "x": round(ox, 2), "z": round(oz, 2), "y": round(y0, 3), "yaw": round(yaw, 4),
        "ground_cut": [cut],
        "collide": floors + collide,
        "license": "CC BY-SA 4.0", "author": AUTHOR,
        "sources": SOURCES,
    }
    if clears:
        meta["clear_trees"] = clears
    return B, meta


SOURCES = [
    {"photo": "dbgt:area di circolazione pedonale AC_PED_76 and AC_PED_67, Regione Sardegna DBGT 10k",
     "note": "the pavement outline from Via Caprera to the corner by Ristorante 035: kerb line, facade line, and "
             "the recess behind the kerb in front of Da Nicolo where the ramp runs"},
    {"photo": "lidar:Regione Sardegna 2008 DTM 1 m, sheet 563080_04",
     "note": "pavement and kerb levels (assets/src/cavour_nord_levels.json, by cavour_nord_measure.py): the kerb "
             "rises from 0.30 m at Via Caprera to 0.40-0.55 m further north, hence one step and then two; the "
             "surface of the recess rises from the road to the pavement (the ramp)"},
    {"photo": "ortho:2022 Regione Sardegna orthophoto (client/public/world/ortho/13_3.jpg, 14_3.jpg)",
     "note": "the ficus row along the pavement, parallel parking on this side and angled bays on the harbour side, "
             "the zebra crossing by Via Santa Lucia"},
    {"photo": "osm:highway=crossing on Corso Cavour by Via Santa Lucia, OpenStreetMap contributors",
     "note": "position of the zebra crossing"},
    {"photo": "commons:File:Corso Camillo Benso Conte di Cavour - panoramio (1).jpg",
     "note": "trolvag, 2012, CC BY-SA 3.0: the row of big whitewashed ficus on this pavement"},
    {"photo": "survey:owner's local knowledge, 2026-12-13",
     "note": "the ramp along the kerb in front of Da Nicolo, with a zebra crossing at its foot; one kerb step at "
             "the Partenope end becoming two further north, with an intermediate pinkish granite band"},
]


def build_glbs() -> list[str]:
    L = Levels()
    slugs = []
    for slug, ri, s0, s1 in segments():
        B, meta = build_segment(L, slug, ri, s0, s1)
        out = MODELS / slug
        out.mkdir(parents=True, exist_ok=True)
        tris = B.save(out / "model.glb")
        (out / "model.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False) + "\n")
        print(slug, tris, "triangles")
        slugs.append(slug)
    return slugs


if __name__ == "__main__":
    build_glbs()
