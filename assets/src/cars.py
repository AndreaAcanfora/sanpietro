"""Parked cars: smooth bodies of the commonest classes on Carloforte's streets, generic (no make, no badge,
blank number plates).

A car is built in three steps:

1. **Body.** A loft of cross-sections along the length. Each section is a rounded profile: underbody, lower
   side with a slight bulge, belt line, glasshouse leaning in (tumblehome), roof. Every section is set by four
   curves of the side view (top line, belt line, bottom line with the wheel arches cut in) and one of the plan
   (half-width, rounded at the ends with a superellipse). The ends are then sheared so that the nose and the
   tailgate lean as on a real car.
2. **Details** are "decals": polygons drawn in a side, front, rear or top view and projected onto the body
   with rays, a few millimetres proud of the paint. These are the glass, lights, grille, plates, door gaps,
   handles, wipers and plastic cladding. They follow the curved body exactly.
3. **Parts.** Wheels (tyre with rounded shoulders, rim with five spokes), mirrors, roof rails and dark
   wheel-well liners, so that you cannot see through the arches.

Classes (sizes of the commonest models in Italy, but generic shapes):

| Class | Like | Size |
| --- | --- | --- |
| tonda | round city car (Fiat 500 class) | 3.57 x 1.63 x 1.49 m |
| squadrata | upright city car (Panda class) | 3.65 x 1.64 x 1.55 m |
| utilitaria | five-door supermini (Punto, Corsa, Yaris class) | 4.02 x 1.72 x 1.48 m |
| tre_porte | three-door small hatch (Ka, 107 class) | 3.62 x 1.66 x 1.46 m |
| micro | two-seater (ForTwo class) | 2.69 x 1.56 x 1.55 m |
| crossover | small SUV (500X, Captur, Duster class) | 4.25 x 1.80 x 1.60 m |
| sportiva | two-seater coupé, Paolino's race car (rare; parked in town too) | 4.30 x 1.84 x 1.27 m |
| classica | the square city car of the eighties, raised on its four-wheel drive (Panda 4x4 class) | 3.38 x 1.49 x 1.50 m |
| fuoristrada | three-door off-roader: upright glass, round lamps, flared arches, spare wheel on the back | 4.05 x 1.80 x 1.82 m |
| supercar | mid-engined two-seater: low wedge, long tail, side intakes, rear wing (rare; a race car) | 4.50 x 1.95 x 1.14 m |
| rally | square five-door hatch with box-flared arches, four round lamps, roof spoiler, its own rally livery (white, red and night-blue stripes, the number, "Rally di San Pietro"); rare, a race car | 3.90 x 1.77 x 1.38 m |

The last four are shapes of a kind, not any make's: no badge, no maker's grille or livery (the rally's stripes are
the game's own).

About 6,000 triangles a car. Use: `car(B, kind, colour, (x, z), heading, ground_y)` adds a car to a Builder;
the front points along `heading` (radians, three.js yaw: 0 looks +z).
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import trimesh
from scipy.interpolate import PchipInterpolator
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

from houses import Builder, hexrgb, mat


@dataclass
class Shape:
    L: float            # length
    W: float            # width without mirrors
    H: float            # height
    r: float            # wheel radius
    wb: float           # wheelbase
    fo: float           # front overhang (front end to front axle)
    clear: float        # ground clearance
    nose: float         # height of the bonnet's front edge
    hood: float         # bonnet height at the windscreen base
    ws: float           # windscreen base, from the front end
    roof_f: float       # roof front edge, from the front end
    roof_r: float       # roof rear edge, from the front end
    tail: float         # height of the top line at the rear end (top of the tailgate panel)
    belt_f: float       # belt line at the windscreen
    belt_r: float       # belt line at the rear
    round_f: float = 2.4    # superellipse exponent of the plan at the nose (higher = squarer)
    round_r: float = 3.0
    end_f: float = 0.5      # length of the rounded zone at the nose
    end_r: float = 0.32
    tumble: float = 0.2     # how much the glasshouse leans in
    lean_f: float = 0.12    # how far the top of the nose leans back
    lean_r: float = 0.06    # how far the top of the tailgate leans forward
    doors: int = 5
    lamps: str = "sweep"    # headlight shape: round, sweep, tall, rect, quad, slit (seen from above, on the nose)
    tails: str = "corner"   # tail light shape: corner, pillar, bar (one strip across the tail)
    cladding: bool = False
    rails: bool = False
    tyre_w: float = 0.185
    rim: float = 0.19
    flares: float = 0.0     # how far the arches stand out of the side (box flares), metres
    grille: str = ""        # "bars": horizontal bars between the lamps (the off-roader)
    band: bool = False      # a wide plastic band round the lower body and the bumpers (the eighties' city car)
    spare: bool = False     # a spare wheel on the tailgate
    spoiler: str = ""       # "roof": a spoiler on the roof's rear edge; "wing": a wing on posts over the tail
    intakes: bool = False   # side intakes behind the doors and big ones in the nose (the mid-engined car)
    livery: str = ""        # "rally": the game's own rally stripes, number and name


SHAPES = {
    "tonda": Shape(3.57, 1.63, 1.49, 0.29, 2.30, 0.70, 0.13, 0.80, 0.97, 0.78, 1.42, 2.95, 1.02, 0.95, 1.02,
                   round_f=2.1, round_r=2.6, end_f=0.55, end_r=0.38, tumble=0.22, lean_f=0.16, lean_r=0.03,
                   doors=3, lamps="round", rim=0.18),
    "squadrata": Shape(3.65, 1.64, 1.55, 0.29, 2.30, 0.68, 0.15, 0.82, 0.95, 0.74, 1.30, 3.45, 1.40, 0.95, 1.00,
                       round_f=3.2, round_r=4.0, end_f=0.4, end_r=0.22, tumble=0.16, lean_f=0.10, lean_r=0.02,
                       lamps="tall", tails="pillar", rim=0.18),
    "utilitaria": Shape(4.02, 1.72, 1.48, 0.31, 2.51, 0.80, 0.14, 0.70, 0.93, 0.96, 1.62, 3.38, 1.04, 0.93, 1.02,
                        round_f=2.6, round_r=3.0, end_f=0.42, end_r=0.32, tumble=0.21, lean_f=0.2, lean_r=0.05),
    "tre_porte": Shape(3.62, 1.66, 1.46, 0.29, 2.34, 0.70, 0.13, 0.72, 0.94, 0.86, 1.48, 3.05, 1.02, 0.93, 1.02,
                       round_f=2.6, round_r=2.8, end_f=0.42, end_r=0.3, tumble=0.21, lean_f=0.18, lean_r=0.05,
                       doors=3),
    "micro": Shape(2.69, 1.56, 1.55, 0.27, 1.87, 0.42, 0.14, 0.78, 0.98, 0.52, 1.05, 2.42, 1.08, 0.97, 1.02,
                   round_f=2.4, round_r=3.6, end_f=0.32, end_r=0.2, tumble=0.17, lean_f=0.12, lean_r=0.03,
                   doors=3, lamps="sweep", rim=0.18, tyre_w=0.175),
    "crossover": Shape(4.25, 1.80, 1.60, 0.34, 2.57, 0.85, 0.19, 0.88, 1.05, 1.02, 1.70, 3.62, 1.12, 1.04, 1.10,
                       round_f=2.8, round_r=3.2, end_f=0.45, end_r=0.32, tumble=0.18, lean_f=0.14, lean_r=0.05,
                       cladding=True, rails=True, tyre_w=0.21, rim=0.21),
    # Paolino's race car: a low two-seater coupé with a long bonnet and a fastback (front-engined, rear-wheel drive;
    # generic, no make), driven in the races and parked in town, a few each
    "sportiva": Shape(4.30, 1.84, 1.27, 0.33, 2.55, 0.88, 0.11, 0.60, 0.82, 1.62, 2.30, 3.10, 0.98, 0.86, 0.92,
                      round_f=2.3, round_r=2.6, end_f=0.55, end_r=0.38, tumble=0.27, lean_f=0.3, lean_r=0.16,
                      doors=3, lamps="sweep", tyre_w=0.235, rim=0.23),
    # the eighties' square city car, raised on its four-wheel drive: flat glass, flat panels, an upright tailgate,
    # rectangular lamps in a black grille band and a wide grey plastic band all round the bottom
    "classica": Shape(3.38, 1.49, 1.46, 0.28, 2.16, 0.62, 0.19, 0.80, 0.90, 0.80, 1.30, 3.20, 1.28, 0.94, 0.97,
                      round_f=5.0, round_r=5.0, end_f=0.22, end_r=0.14, tumble=0.06, lean_f=0.05, lean_r=0.04,
                      doors=3, lamps="rect", tails="pillar", band=True, tyre_w=0.165, rim=0.165),
    # a three-door off-roader: upright windscreen, round lamps and bars between them, plastic box flares, high on big
    # tyres, the spare wheel on its tailgate, roof rails
    "fuoristrada": Shape(4.05, 1.80, 1.82, 0.38, 2.42, 0.72, 0.26, 1.00, 1.08, 1.10, 1.44, 3.95, 1.62, 1.15, 1.18,
                         round_f=4.5, round_r=5.0, end_f=0.3, end_r=0.18, tumble=0.05, lean_f=0.04, lean_r=0.0,
                         doors=3, lamps="round", grille="bars", tails="pillar", cladding=True, flares=0.06, spare=True,
                         rails=True, tyre_w=0.255, rim=0.22),
    # a mid-engined two-seater: a low wedge, the cabin forward, a long tail over the engine, side intakes, a wing
    "supercar": Shape(4.50, 1.95, 1.14, 0.32, 2.65, 0.98, 0.10, 0.52, 0.84, 1.30, 2.05, 2.85, 0.98, 0.86, 0.95,
                      round_f=2.2, round_r=2.4, end_f=0.6, end_r=0.35, tumble=0.30, lean_f=0.35, lean_r=0.12,
                      doors=3, lamps="slit", tails="bar", intakes=True, spoiler="wing", tyre_w=0.29, rim=0.25),
    # a square five-door hatch made for the rallies: box-flared arches, four round lamps, a spoiler on the roof, and
    # the game's own livery (white, red and night-blue stripes, its number, "Rally di San Pietro")
    "rally": Shape(3.90, 1.70, 1.38, 0.31, 2.48, 0.74, 0.13, 0.74, 0.90, 0.98, 1.62, 3.22, 1.00, 0.92, 1.0,
                   round_f=4.0, round_r=4.0, end_f=0.32, end_r=0.2, tumble=0.14, lean_f=0.10, lean_r=0.12,
                   lamps="quad", flares=0.035, spoiler="roof", livery="rally", tyre_w=0.215, rim=0.20),
}

# The rally's stripes, roundel and lettering (the game's own: no sponsor, no maker's livery)
LIVERY_RED, LIVERY_BLUE, LIVERY_WHITE = (196, 18, 40), (20, 32, 74), (244, 244, 240)

# A stroke font for the rally's number and name: each glyph a few lines on a 4 x 6 grid (x right, y up)
GLYPHS = {
    "A": [[(0, 0), (0, 4), (2, 6), (4, 4), (4, 0)], [(0, 3), (4, 3)]],
    "D": [[(0, 0), (0, 6), (2.6, 6), (4, 4.4), (4, 1.6), (2.6, 0), (0, 0)]],
    "E": [[(4, 0), (0, 0), (0, 6), (4, 6)], [(0, 3), (3, 3)]],
    "I": [[(2, 0), (2, 6)], [(0.8, 0), (3.2, 0)], [(0.8, 6), (3.2, 6)]],
    "L": [[(0, 6), (0, 0), (4, 0)]],
    "N": [[(0, 0), (0, 6), (4, 0), (4, 6)]],
    "O": [[(1.2, 0), (2.8, 0), (4, 1.2), (4, 4.8), (2.8, 6), (1.2, 6), (0, 4.8), (0, 1.2), (1.2, 0)]],
    "P": [[(0, 0), (0, 6), (3, 6), (4, 5), (4, 4), (3, 3), (0, 3)]],
    "R": [[(0, 0), (0, 6), (3, 6), (4, 5), (4, 4), (3, 3), (0, 3)], [(1.6, 3), (4, 0)]],
    "S": [[(4, 5), (3, 6), (1, 6), (0, 5), (0, 4), (1, 3), (3, 3), (4, 2), (4, 1), (3, 0), (1, 0), (0, 1)]],
    "T": [[(0, 6), (4, 6)], [(2, 6), (2, 0)]],
    "Y": [[(0, 6), (2, 3), (4, 6)], [(2, 3), (2, 0)]],
    "1": [[(1, 4.6), (2.4, 6), (2.4, 0)], [(1, 0), (3.8, 0)]],
    "4": [[(3, 0), (3, 6), (0, 1.8), (4, 1.8)]],
    " ": [],
}


N_PROFILE = 13          # points of half a cross-section, bottom centre to top centre
UNDER = 2               # the first two segments are the underbody


def _smooth(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


class Body:
    """The lofted body of one shape, in the car frame: x forward (front end at +L/2), y up from the ground,
    z to the car's right."""

    def __init__(self, s: Shape, extra=(), split=False):
        """extra: more stations (distances from the front end); split: two more profile points on the glasshouse
        at the bottom and top edge of the side windows (drivable cars cut the window openings along them)"""
        self.s = s
        self.split = split
        self.N = N_PROFILE + (1 if split else 0)
        # profile indices: belt line, top of the glasshouse side, edge of the roof (and windscreen) panel
        self.I = {"belt": 7, "gtop": 10 if split else 9, "roof": 11 if split else 10}
        L = s.L
        self.axles = (s.fo, s.fo + s.wb)                     # distances from the front end
        self.Ra = s.r + 0.065                                # wheel-arch radius
        top = [(0.0, s.nose), (0.12, s.nose + 0.06), (s.ws, s.hood), (s.roof_f, s.H - 0.025),
               (s.roof_f + 0.3, s.H), (s.roof_r - 0.25, s.H - 0.005), (s.roof_r, s.H - 0.04),
               (L - 0.06, s.tail + 0.07), (L, s.tail)]
        self.top = PchipInterpolator(*zip(*top))
        # stations: dense at the ends (the rounding) and over the arches
        u = np.linspace(0, 1, 46)
        d = list(L * (0.5 - 0.5 * np.cos(np.pi * u)))
        for a in self.axles:
            d += list(np.linspace(a - self.Ra, a + self.Ra, 17))
        d = np.unique(np.round(np.clip(d, 0, L), 3))
        if len(extra):                                       # exact stations replace the ones closer than 1.2 cm
            ex = np.round(np.clip(np.asarray(extra, float), 0, L), 3)
            d = np.concatenate([[v for v in d if np.abs(ex - v).min() > 0.012], ex])
        d = np.unique(np.round(np.clip(d, 0, L), 3))
        keep = [d[0]]
        for v in d[1:]:
            if v - keep[-1] > 0.012:
                keep.append(v)
        keep[-1] = L
        self.d = np.array(keep)
        self.sections = np.array([self.section(v) for v in self.d])       # (n, self.N, 2): (half-width, y)

    # --- curves of the side view and the plan, as functions of the distance d from the front end
    def half_width(self, d):
        s = self.s
        w = s.W / 2
        if d < s.end_f:
            t = 1 - d / s.end_f
            w *= max(0.0, 1 - t ** s.round_f) ** (1 / s.round_f)
        elif d > s.L - s.end_r:
            t = (d - (s.L - s.end_r)) / s.end_r
            w *= max(0.0, 1 - t ** s.round_r) ** (1 / s.round_r)
        return w

    def belt(self, d):
        s = self.s
        t = np.clip((d - s.ws) / (s.L - s.ws), 0, 1)
        return s.belt_f + (s.belt_r - s.belt_f) * t

    def bottom(self, d):
        s = self.s
        y = s.clear
        zf, zr = s.fo - s.r - 0.1, s.L - s.fo - s.wb - s.r - 0.1        # bumper zones before/after the arches
        if d < zf:
            y += (0.30 - s.clear) * (1 - d / zf) ** 2
        if d > s.L - zr:
            y += (0.33 - s.clear) * ((d - (s.L - zr)) / zr) ** 2
        for a in self.axles:
            if abs(d - a) < self.Ra:
                y = max(y, s.r + math.sqrt(self.Ra ** 2 - (d - a) ** 2))
        return y

    def glasshouse(self, d):
        """half-width, top, bottom, belt, glasshouse share g (0 on the bonnet, 1 under the roof), inset k, half-width
        and height of the glasshouse top at d"""
        s = self.s
        w = self.half_width(d)
        yt = float(self.top(d))
        yb = self.bottom(d)
        yl = min(self.belt(d), yt - 0.05)
        g = float(_smooth((yt - yl) / 0.32))
        k = min(1.0, w / 0.35)                                       # insets shrink where the body narrows to its tip
        wr = max(0.0, w - k * (0.05 + s.tumble * g))
        yg = max(yl, yt - 0.03 - 0.03 * g)
        return w, yt, yb, yl, g, k, wr, yg

    def window_top(self, d):
        """top edge of the side windows: under the glasshouse top, 3.5 cm down, 9 cm behind the A-pillar"""
        return min(self.glasshouse(d)[7], self.glasshouse(max(0.0, d - 0.09))[7]) - 0.035

    def flare(self, d):
        """how far the lower side stands out at d: the box flares round the arches, flat over them"""
        s = self.s
        if not s.flares:
            return 0.0
        near = min(abs(d - a) for a in self.axles)
        return s.flares * float(_smooth((self.Ra + 0.2 - near) / 0.12))

    def section(self, d):
        w, yt, yb, yl, g, k, wr, yg = self.glasshouse(d)
        h = yl - yb
        fl = self.flare(d)
        P = [(0.0, yb), (w - 0.12 * k + fl, yb), (w - 0.04 * k + fl, yb + 0.03),
             (w - 0.015 * k + fl, yb + 0.15 * h), (w + fl, yb + 0.45 * h), (w - 0.004 * k + fl * 0.6, yb + 0.75 * h),
             (w - 0.02 * k, yl - 0.02), (w - 0.045 * k, yl),
             ((w - 0.05 * k + wr) / 2 + 0.008 * g, (yl + yg) / 2), (wr, yg),
             (max(0.0, wr - 0.06 * k), yt - 0.008), (wr * 0.5, yt), (0.0, yt)]
        if self.split:
            # the glasshouse side (7 -> 8 -> 9) gets points at the windows' bottom and top edges instead of its middle
            ys = [P[7][1], P[8][1], P[9][1]]
            xs = [P[7][0], P[8][0], P[9][0]]
            lo = min(yl + 0.024, yg)
            hi = min(max(self.window_top(d) - 0.004, lo), yg)
            at = lambda y: (float(np.interp(y, ys, xs)) if ys[2] > ys[0] else xs[0], y)
            P = P[:8] + [at(lo), at(hi)] + P[9:]
        return [(max(0.0, x), y) for x, y in P]

    def x(self, d):
        """car-frame x of a distance from the front end"""
        return self.s.L / 2 - d

    # --- the mesh
    def grid(self):
        """the loft as a grid: vertices (stations x ring), faces, and for every face its station, its profile
        segment (between profile points seg and seg + 1), its side (1 right, -1 left) and whether it is underbody"""
        s = self.s
        n = len(self.d)
        N = self.N
        ring = list(range(N)) + list(range(N - 2, 0, -1))      # right side up, left side down
        side = [1] * N + [-1] * (N - 2)
        m = len(ring)
        V = np.zeros((n, m, 3))
        for i, dv in enumerate(self.d):
            for j, (pj, sg) in enumerate(zip(ring, side)):
                hw, y = self.sections[i, pj]
                V[i, j] = (self.x(dv), y, sg * hw)
        V = V.reshape(-1, 3)
        # lean the nose and the tailgate: shear the top of the end zones
        d = s.L / 2 - V[:, 0]
        yb = 0.42
        wf = _smooth(1 - d / 0.65)
        V[:, 0] -= s.lean_f * wf * _smooth((V[:, 1] - yb) / (s.nose - yb))
        V[:, 0] -= 0.05 * wf * _smooth((0.36 - V[:, 1]) / 0.2)             # bumper tucks in below
        dr = s.L - d
        wr = _smooth(1 - dr / 0.5)
        V[:, 0] += s.lean_r * wr * _smooth((V[:, 1] - 0.55) / max(0.1, s.tail - 0.55))
        V[:, 0] += 0.04 * wr * _smooth((0.4 - V[:, 1]) / 0.2)
        F, meta = [], []
        for i in range(n - 1):
            for j in range(m):
                a, b = i * m + j, i * m + (j + 1) % m
                c, e = (i + 1) * m + (j + 1) % m, (i + 1) * m + j
                seg = min(ring[j], ring[(j + 1) % m])
                und = seg < UNDER and abs(ring[j] - ring[(j + 1) % m]) == 1
                sg = side[j] if ring[j] != N - 1 else side[(j + 1) % m]
                F += [(a, b, c), (a, c, e)]
                meta += [(i, seg, sg, und)] * 2
        F = np.array(F)
        if trimesh.Trimesh(V, F, process=False).volume < 0:
            F = F[:, ::-1]
        return V, F, np.array(meta, dtype=[("i", int), ("seg", int), ("side", int), ("under", bool)])

    def mesh(self):
        V, F, meta = self.grid()
        paint, under = F[~meta["under"]], F[meta["under"]]
        body = trimesh.Trimesh(V, paint, process=False)
        bottom = trimesh.Trimesh(V, under, process=False)
        body.remove_unreferenced_vertices(); bottom.remove_unreferenced_vertices()
        # merge the collapsed vertices at the tips, so the normals there are smooth
        body.merge_vertices(merge_tex=True, merge_norm=True)
        return body, bottom


class Decals:
    """polygons of a view projected onto the body"""

    def __init__(self, body: trimesh.Trimesh):
        self.body = body
        self.T = body.triangles

    def cast(self, O, D):
        """first hit of rays O + t D (D one unit vector for all) on the body: (points, face index), NaN/-1 if none
        (Moller-Trumbore, in numpy: no spatial index needed for a few thousand faces)"""
        v0, e1, e2 = self.T[:, 0], self.T[:, 1] - self.T[:, 0], self.T[:, 2] - self.T[:, 0]
        p = np.cross(D, e2)
        det = np.einsum("ij,ij->i", e1, p)
        ok = np.abs(det) > 1e-12
        inv = np.where(ok, 1 / np.where(ok, det, 1), 0)
        hit = np.full((len(O), 3), np.nan)
        face = np.full(len(O), -1)
        for k in range(0, len(O), 128):
            o = O[k:k + 128][:, None, :]
            s = o - v0[None]
            u = np.einsum("rfj,fj->rf", s, p) * inv
            q = np.cross(s, e1[None])
            v = np.einsum("rfj,j->rf", q, D) * inv
            t = np.einsum("rfj,fj->rf", q, e2) * inv
            good = ok & (u >= -1e-9) & (v >= -1e-9) & (u + v <= 1 + 1e-9) & (t > 0)
            t = np.where(good, t, np.inf)
            f = t.argmin(axis=1)
            tm = t[np.arange(len(f)), f]
            sel = np.isfinite(tm)
            hit[k:k + 128][sel] = O[k:k + 128][sel] + tm[sel, None] * D
            face[k:k + 128][sel] = f[sel]
        return hit, face

    def project(self, poly, view, offset=0.006, max_edge=0.09):
        """poly: [(a, b)] in the view's plane; view: 'right' (x, y), 'left' (x, y), 'front' (z, y),
        'rear' (z, y), 'top' (x, z)"""
        P = (poly if isinstance(poly, Polygon) else Polygon(poly)).buffer(0)    # a shapely polygon may have holes
        if P.geom_type == "MultiPolygon":
            P = max(P.geoms, key=lambda g: g.area)
        if P.is_empty or P.area < 1e-5:
            return None
        v2, f = _grid_triangulate(P, max_edge)
        a, b = v2[:, 0], v2[:, 1]
        far = 5.0
        if view == "right":
            O, D = np.column_stack([a, b, np.full_like(a, far)]), (0, 0, -1)
        elif view == "left":
            O, D = np.column_stack([a, b, np.full_like(a, -far)]), (0, 0, 1)
        elif view == "front":
            O, D = np.column_stack([np.full_like(a, far), b, a]), (-1, 0, 0)
        elif view == "rear":
            O, D = np.column_stack([np.full_like(a, -far), b, a]), (1, 0, 0)
        else:
            O, D = np.column_stack([a, np.full_like(a, far), b]), (0, -1, 0)
        D = np.array(D, float)
        loc, face = self.cast(O, D)
        out = loc + self.body.face_normals[np.maximum(face, 0)] * offset
        good = ~np.isnan(out).any(axis=1)
        f = f[good[f].all(axis=1)]
        if not len(f):
            return None
        me = trimesh.Trimesh(np.nan_to_num(out), f, process=False)
        me.remove_unreferenced_vertices()
        me.merge_vertices()
        # faces must look outwards, against the ray
        flip = (me.face_normals @ -D) < 0
        if flip.mean() > 0.5:
            me.invert()
        return me


def _grid_triangulate(P: Polygon, h: float):
    """triangulate a polygon on a square grid of side h, clipped to its outline, so that the projected decal
    bends with the body without slivers"""
    x0, y0, x1, y1 = P.bounds
    nx, ny = max(1, math.ceil((x1 - x0) / h)), max(1, math.ceil((y1 - y0) / h))
    hx, hy = (x1 - x0) / nx, (y1 - y0) / ny
    V, F = [], []
    for i in range(nx):
        for j in range(ny):
            cell = box(x0 + i * hx, y0 + j * hy, x0 + (i + 1) * hx, y0 + (j + 1) * hy)
            c = cell.intersection(P)
            if c.is_empty or c.area < 1e-8:
                continue
            for g in getattr(c, "geoms", [c]):
                if g.geom_type != "Polygon" or g.area < 1e-8:
                    continue
                v, f = trimesh.creation.triangulate_polygon(g)
                F.append(f + sum(len(x) for x in V))
                V.append(v)
    if not V:
        return np.zeros((0, 2)), np.zeros((0, 3), int)
    return np.vstack(V), np.vstack(F)


def _flat(me):
    """unshare the vertices, so the part is shaded flat (boxes, discs)"""
    me.unmerge_vertices()
    return me


def _ellipse(cx, cy, rx, ry, n=20):
    return [(cx + rx * math.cos(t), cy + ry * math.sin(t)) for t in np.linspace(0, 2 * math.pi, n, endpoint=False)]


def _rrect(a0, b0, a1, b1, r, n=4):
    r = min(r, (a1 - a0) / 2, (b1 - b0) / 2)
    pts = []
    for cx, cy, t0 in ((a1 - r, b0 + r, -90), (a1 - r, b1 - r, 0), (a0 + r, b1 - r, 90), (a0 + r, b0 + r, 180)):
        for k in range(n + 1):
            t = math.radians(t0 + 90 * k / n)
            pts.append((cx + r * math.cos(t), cy + r * math.sin(t)))
    return pts


def _strip(points, width):
    """a thin polygon along a polyline"""
    P = np.asarray(points, float)
    left, right = [], []
    for i, p in enumerate(P):
        t = P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]
        t /= np.linalg.norm(t)
        nrm = np.array([-t[1], t[0]]) * width / 2
        left.append(p + nrm); right.append(p - nrm)
    return [tuple(p) for p in left + right[::-1]]


def _wheel(s: Shape, sections=18):
    """tyre and rim around the z axis, outer face towards +z; centre at the origin"""
    r, ri, tw = s.r, s.rim, s.tyre_w
    h = tw / 2
    prof = [(ri, -h + 0.01), (r - 0.035, -h), (r - 0.008, -h + 0.025), (r, -h + 0.055), (r, h - 0.055),
            (r - 0.008, h - 0.025), (r - 0.035, h), (ri, h - 0.01)]
    tyre = trimesh.creation.revolve(np.array(prof), sections=sections)
    tyre.fix_normals()
    rim_out = h - 0.01
    lip = trimesh.creation.revolve(np.array([(ri + 0.006, rim_out), (ri - 0.012, rim_out + 0.004),
                                             (ri - 0.028, rim_out - 0.01), (ri - 0.02, rim_out - 0.03)]),
                                   sections=sections)
    lip.fix_normals()
    dish = _flat(trimesh.creation.cylinder(radius=ri - 0.02, height=0.01, sections=sections))
    dish.apply_translation((0, 0, rim_out - 0.06))
    spokes = []
    for k in range(5):
        a = 2 * math.pi * k / 5
        sp = _flat(trimesh.creation.box(extents=(ri - 0.05, 0.045, 0.03)))
        sp.apply_translation(((ri - 0.05) / 2 + 0.035, 0, rim_out - 0.025))
        sp.apply_transform(trimesh.transformations.rotation_matrix(a, (0, 0, 1)))
        spokes.append(sp)
    hub = _flat(trimesh.creation.cylinder(radius=0.055, height=0.05, sections=12))
    hub.apply_translation((0, 0, rim_out - 0.02))
    return tyre, [lip, hub] + spokes, dish


def _text(text: str, x0: float, y0: float, h: float, mirror: bool = False, stroke: float = 0.14):
    """the polygons of a line of text in the stroke font (GLYPHS), its left end at x0, its baseline at y0, capitals h
    high; `mirror` lays it out the other way, as it reads on the car's left side (the view's x runs backwards there)"""
    k = h / 6
    out, x = [], 0.0
    for ch in text.upper():
        for line in GLYPHS.get(ch, []):
            pts = [(x + gx * k, gy * k) for gx, gy in line]
            out.append(LineString(pts).buffer(stroke * h / 2, cap_style=3, join_style=2))
        x += 5.6 * k
    width = x - 1.6 * k
    shapes = unary_union(out)
    polys = list(getattr(shapes, "geoms", [shapes]))
    res = []
    for g in polys:
        ext = [((x0 + width - px) if mirror else (x0 + px), y0 + py) for px, py in g.exterior.coords]
        holes = [[((x0 + width - px) if mirror else (x0 + px), y0 + py) for px, py in r.coords] for r in g.interiors]
        res.append(Polygon(ext, holes))
    return res, width


class CarKit:
    """materials and the built pieces of every shape, so a street of cars reuses them"""

    def __init__(self, B: Builder, drivable: bool = False):
        """drivable: the pieces of a car the game drives (assets/src/drivable.py): window openings along split
        profile points, the side glass in front and rear parts, no wheels (they are separate nodes)"""
        self.B = B
        self.drivable = drivable
        self.info = {}
        M = lambda n, rgb, rough=0.6, metal=0.0: B.material(n, mat(n, rgb, rough, metal))
        self.glass = M("car_glass", (26, 32, 38), 0.06, 0.1)
        self.black = M("car_trim_black", (24, 24, 26), 0.55)
        self.plastic = M("car_plastic", (38, 38, 40), 0.85)
        self.under = M("car_underbody", (30, 30, 30), 0.95)
        self.tyre = M("car_tyre", (26, 26, 28), 0.92)
        self.rim = M("car_rim", (190, 194, 198), 0.3, 0.3)
        self.dark = M("car_wheel_dark", (40, 40, 42), 0.7)
        self.head = M("car_headlight", (214, 220, 226), 0.12, 0.2)
        self.drl = M("car_headlight_inner", (150, 156, 162), 0.2, 0.3)
        self.tail = M("car_tail_light", (150, 16, 22), 0.2)
        self.amber = M("car_indicator", (215, 120, 30), 0.3)
        self.plate = M("car_plate_blank", (236, 236, 232), 0.6)
        self.blue = M("car_plate_band", (30, 60, 150), 0.6)
        self.gap = M("car_panel_gap", (18, 18, 20), 0.9)
        self.cache = {}

    def livery(self):
        """the rally livery's red, night blue and white (made the first time a car needs them)"""
        M = lambda n, rgb: self.B.material(n, mat(n, rgb, 0.35, 0.05))
        return M("car_livery_red", LIVERY_RED), M("car_livery_blue", LIVERY_BLUE), M("car_livery_white", LIVERY_WHITE)

    def paint(self, colour):
        rgb = hexrgb(colour)
        # the game has no environment map: a low metalness keeps the paint its colour, low roughness gives the gloss
        return self.B.material("car_paint_" + colour, mat("car_paint_" + colour, rgb, 0.3, 0.1))

    def pieces(self, kind):
        """[(slot, mesh)] of one car in its own frame; slot is a material key or 'paint'"""
        if kind in self.cache:
            return self.cache[kind]
        s = SHAPES[kind]
        d_f = s.fo + s.r + 0.065 + 0.03                                  # front door's leading edge
        d_b = s.fo + s.wb * (0.47 if s.doors == 5 else 0.62)              # B-pillar (or the quarter-light bar)
        pil_w = 0.075 if s.doors == 5 else 0.035
        c_end = s.roof_r - (0.05 if s.doors == 3 else 0.12)
        if self.drivable:
            extra = [s.ws - 0.05, c_end, d_f, d_b - pil_w, d_b + pil_w, s.ws + 0.04, s.roof_f - 0.03]
            body = Body(s, extra, split=True)
        else:
            body = Body(s)
        self.info[kind] = dict(body=body, d_f=d_f, d_b=d_b, pil_w=pil_w, c_end=c_end)
        shell, bottom = body.mesh()
        dec = Decals(trimesh.util.concatenate([shell, bottom]))
        out = [("paint", shell), (self.under, bottom)]

        def add(slot, poly, view, offset=0.006, both=True, h=0.035, tag=""):
            """project a polygon; with both, also its mirror image on the car's other side. The decal keeps its
            view and tag in its metadata (drivable.py sorts the decals of the door by them)"""
            todo = [(poly, view)]
            if both and view == "right":
                todo.append((poly, "left"))
            elif both and view in ("front", "rear"):
                todo.append(([(-a, b) for a, b in poly], view))
            for pg, v in todo:
                me = dec.project(pg, v, offset, h)
                if me is not None:
                    me.metadata.update(view=v, tag=tag)
                    out.append((slot, me))

        X = body.x
        D = body.d
        sec = body.sections
        L, W = s.L, s.W
        # ---- side glass: between the belt and the glasshouse top, behind the A-pillar, ahead of the C-pillar
        yl = sec[:, body.I["belt"], 1]
        yg = sec[:, body.I["gtop"], 1]
        top = np.minimum(yg, np.interp(D - 0.09, D, yg)) - 0.035          # A-pillar 9 cm thick
        idx = [i for i in range(len(D)) if s.ws - 0.05 <= D[i] <= c_end]
        if idx:
            def side_glass(ii, tag=""):
                xs = [X(D[i]) for i in ii]
                lo = [yl[i] + 0.02 for i in ii]
                hi = [max(top[i], yl[i] + 0.02) for i in ii]          # the front comes to a point under the A-pillar
                add(self.glass, list(zip(xs, lo)) + list(zip(xs, hi))[::-1], "right", 0.005, h=0.1, tag=tag)
            if self.drivable:                     # the front door's window apart (the driver's one is broken in)
                side_glass([i for i in idx if D[i] <= d_b - pil_w + 1e-6], "glass_front")
                side_glass([i for i in idx if D[i] >= d_b + pil_w - 1e-6], "glass_rear")
            else:
                side_glass(idx)
            yb_ = float(np.interp(d_b, D, yl))
            add(self.black, [(X(d_b) - pil_w, yb_), (X(d_b) + pil_w, yb_), (X(d_b) + pil_w - 0.03, s.H),
                             (X(d_b) - pil_w - 0.03, s.H)], "right", 0.008)
        # ---- windscreen and rear window, from above
        wr = sec[:, body.I["roof"], 0]

        def roof_glass(d0, d1, inset):
            ii = [i for i in range(len(D)) if d0 <= D[i] <= d1]
            if len(ii) < 2:
                return
            xs = [X(D[i]) for i in ii]
            hw = [max(0.05, wr[i] - inset) for i in ii]
            add(self.glass, list(zip(xs, hw)) + list(zip(xs, [-v for v in hw]))[::-1], "top", 0.005, both=False, h=0.09)

        roof_glass(s.ws + 0.04, s.roof_f - 0.03, 0.06)
        # rear window, from behind (hatchbacks: the glass is steep)
        y0, y1 = s.belt_r + 0.04, s.H - 0.15
        w0 = W / 2 - 0.24
        w1 = wr[int(np.searchsorted(D, s.roof_r))] - 0.16
        add(self.glass, [(-w0, y0), (w0, y0), (w1, y1), (-w1, y1)], "rear", 0.005, both=False, h=0.08)
        # wipers
        xw = X(s.ws + 0.06)
        for z0 in (-0.55, 0.0):
            add(self.black, _strip([(xw, z0), (xw - 0.22, z0 + 0.5)], 0.016), "top", 0.012, both=False)
        # ---- headlights, grille, lower intake (front view: a = z, b = y)
        n_, hw = s.nose, W / 2
        if s.lamps == "rect":
            # the eighties: a rectangular lamp each side in a black grille band across the whole nose
            add(self.black, _rrect(-hw + 0.06, n_ - 0.21, hw - 0.06, n_ - 0.04, 0.01), "front", 0.006, both=False)
            add(self.head, _rrect(hw - 0.30, n_ - 0.19, hw - 0.08, n_ - 0.06, 0.012), "front", 0.009)
            add(self.drl, _rrect(hw - 0.27, n_ - 0.16, hw - 0.11, n_ - 0.09, 0.01), "front", 0.012)
            for yb_ in (n_ - 0.17, n_ - 0.125, n_ - 0.08):
                add(self.plastic, _rrect(-hw + 0.34, yb_, hw - 0.34, yb_ + 0.018, 0.005), "front", 0.009, both=False)
        elif s.lamps == "quad":
            # four round lamps in a black band (the rally hatch)
            add(self.black, _rrect(-hw + 0.08, n_ - 0.19, hw - 0.08, n_ - 0.02, 0.03), "front", 0.006, both=False)
            for zc in (hw - 0.17, hw - 0.37):
                add(self.head, _ellipse(zc, n_ - 0.105, 0.072, 0.068), "front", 0.009)
                add(self.drl, _ellipse(zc, n_ - 0.105, 0.035, 0.033), "front", 0.012)
            add(self.plastic, _rrect(-0.5, 0.22, 0.5, 0.40, 0.04), "front", 0.008, both=False)
        elif s.lamps == "slit":
            # a low nose is seen from above more than from the front: thin lamps that follow its rounded corners
            # just inside the outline, projected from the top
            def along(d0, d1, i0, i1, sg):
                ds = np.linspace(d0, d1, 10)
                return ([(X(d), sg * (body.half_width(d) - i0)) for d in ds]
                        + [(X(d), sg * (body.half_width(d) - i1)) for d in ds[::-1]])
            for sg in (1, -1):
                add(self.head, along(0.16, 0.62, 0.05, 0.15, sg), "top", 0.008, both=False)
                add(self.drl, along(0.24, 0.56, 0.085, 0.11, sg), "top", 0.011, both=False)
        elif s.lamps == "round":
            add(self.head, _ellipse(hw - 0.27, n_ - 0.07, 0.105, 0.095), "front")
            add(self.drl, _ellipse(hw - 0.27, n_ - 0.07, 0.05, 0.045), "front", 0.01)
            add(self.head, _ellipse(hw - 0.33, 0.50, 0.05, 0.035), "front")
            add(self.plastic, _rrect(-0.32, 0.30, 0.32, 0.44, 0.05), "front", both=False)
            add(self.black, _rrect(-0.2, n_ - 0.14, 0.2, n_ - 0.1, 0.02), "front", both=False)
        else:
            if s.lamps == "tall":
                lamp = _rrect(hw - 0.33, n_ - 0.2, hw - 0.02, n_ - 0.01, 0.04)
            else:
                lamp = [(0.36, n_ - 0.13), (hw - 0.02, n_ - 0.11), (hw - 0.02, n_ - 0.03), (0.4, n_ - 0.025)]
            add(self.head, lamp, "front")
            inner = _rrect(hw - 0.24, n_ - 0.11, hw - 0.12, n_ - 0.045, 0.03)
            add(self.drl, inner, "front", 0.01)
            if not s.intakes:
                add(self.black, _rrect(-0.32, n_ - 0.15, 0.32, n_ - 0.04, 0.03), "front", both=False)
                add(self.plastic, _rrect(-0.45, 0.28, 0.45, 0.43, 0.05), "front", both=False)
        if s.grille == "bars":
            # horizontal bars between the round lamps (the off-roader; a shape of its own, no maker's grille)
            for yb_ in (n_ - 0.20, n_ - 0.14, n_ - 0.08):
                add(self.black, _rrect(-hw + 0.44, yb_, hw - 0.44, yb_ + 0.035, 0.01), "front", 0.009, both=False)
        # front plate (blank, with the blue band)
        fy = 0.45 if s.nose >= 0.6 else 0.27                  # a low nose (the mid-engined car) carries it lower
        add(self.plate, [(-0.26, fy), (0.26, fy), (0.26, fy + 0.11), (-0.26, fy + 0.11)], "front", 0.012, both=False)
        add(self.blue, [(0.22, fy), (0.26, fy), (0.26, fy + 0.11), (0.22, fy + 0.11)], "front", 0.016, both=False)
        # ---- rear: tail lights, plate, bumper strip (rear view: a = z, b = y; the car's right is +z)
        t_ = s.tail
        if s.tails == "pillar":
            add(self.tail, _rrect(hw - 0.2, t_ - 0.62, hw - 0.08, t_ - 0.22, 0.03), "rear")
            add(self.amber, _rrect(hw - 0.19, t_ - 0.48, hw - 0.09, t_ - 0.4, 0.01), "rear", 0.01)
        elif s.tails == "bar":
            add(self.black, _rrect(-hw + 0.08, t_ - 0.17, hw - 0.08, t_ - 0.03, 0.03), "rear", 0.006, both=False)
            add(self.tail, _rrect(-hw + 0.12, t_ - 0.13, hw - 0.12, t_ - 0.07, 0.02), "rear", 0.009, both=False)
        else:
            add(self.tail, [(hw - 0.32, t_ - 0.16), (hw - 0.04, t_ - 0.2), (hw - 0.04, t_ - 0.03), (hw - 0.24, t_ - 0.04)],
                "rear")
            add(self.amber, [(hw - 0.14, t_ - 0.17), (hw - 0.05, t_ - 0.18), (hw - 0.05, t_ - 0.12), (hw - 0.14, t_ - 0.11)],
                "rear", 0.01)
        py = 0.62 if s.tails == "corner" else 0.44
        add(self.plate, [(-0.26, py), (0.26, py), (0.26, py + 0.11), (-0.26, py + 0.11)], "rear", 0.012, both=False)
        add(self.blue, [(-0.26, py), (-0.22, py), (-0.22, py + 0.11), (-0.26, py + 0.11)], "rear", 0.016, both=False)
        add(self.plastic, [(-hw + 0.12, 0.24), (hw - 0.12, 0.24), (hw - 0.1, 0.34), (-hw + 0.1, 0.34)], "rear", both=False)
        # ---- door gaps and handles (side view)
        lo = s.clear + 0.06
        cuts = [d_f, d_b]
        if s.doors == 5:
            cuts.append(s.fo + s.wb - body.Ra - 0.02)
        for k, dc in enumerate(cuts):
            ytop = float(np.interp(dc, D, top)) + 0.035
            add(self.gap, _strip([(X(dc), lo + (0.1 if k == len(cuts) - 1 and s.doors == 5 else 0.0)),
                                  (X(dc) - 0.02, ytop)], 0.007), "right", 0.007, tag=f"gap{k}")
        for dc in cuts[1:]:
            hx = X(dc) + 0.12
            hy = float(np.interp(dc, D, yl)) - 0.09
            add(self.black if s.cladding else "paint", _rrect(hx, hy, hx + 0.17, hy + 0.035, 0.015), "right", 0.012,
                tag="handle")
        # ---- plastic cladding round the arches and along the sills (crossovers)
        if s.cladding:
            for a in body.axles:
                ring = [(X(a) + (body.Ra + 0.005 + w) * math.cos(t), s.r + (body.Ra + 0.005 + w) * math.sin(t))
                        for w, ts in ((0.0, np.linspace(0, math.pi, 18)), (0.07, np.linspace(math.pi, 0, 18))) for t in ts]
                add(self.plastic, ring, "right", 0.009)
            add(self.plastic, [(X(s.fo + body.Ra), s.clear - 0.02), (X(s.fo + s.wb - body.Ra), s.clear - 0.02),
                               (X(s.fo + s.wb - body.Ra), s.clear + 0.11), (X(s.fo + body.Ra), s.clear + 0.11)],
                "right", 0.009)
        # ---- the eighties' wide grey band round the bottom: sides, nose and tail (the plates sit on it)
        if s.band:
            yb0, yb1 = s.clear - 0.03, 0.44
            add(self.plastic, [(X(0.0) + 0.05, yb0), (X(L) - 0.05, yb0), (X(L) - 0.05, yb1), (X(0.0) + 0.05, yb1)],
                "right", 0.009, tag="band")
            add(self.plastic, _rrect(-hw + 0.02, 0.2, hw - 0.02, 0.44, 0.03), "front", 0.009, both=False)
            add(self.plastic, _rrect(-hw + 0.02, 0.2, hw - 0.02, 0.44, 0.03), "rear", 0.009, both=False)
        # ---- side intakes behind the doors and big ones in the nose (the mid-engined car)
        if s.intakes:
            d0 = s.fo + s.wb - body.Ra - 0.62
            add(self.black, [(X(d0), 0.38), (X(d0 + 0.5), 0.36), (X(d0 + 0.5), 0.62), (X(d0 + 0.12), 0.70), (X(d0), 0.62)],
                "right", 0.009)
            add(self.black, _rrect(0.40, 0.15, hw - 0.30, 0.29, 0.04), "front", 0.009)
            add(self.black, _rrect(-0.30, 0.12, 0.30, 0.22, 0.03), "front", 0.009, both=False)
            add(self.black, _rrect(-hw + 0.15, 0.16, hw - 0.15, 0.36, 0.03), "rear", 0.009, both=False)
        # ---- the rally's livery: two stripes along the sides and over the bonnet and roof, the number on the front
        # doors, the name on the rear ones (split where the front doors open, so each piece moves with its panel)
        if s.livery == "rally":
            red, blue, white = self.livery()
            cuts_ = [s.end_f + 0.04, d_f, d_b, L - s.end_r - 0.04]          # not round the rounded ends
            # nor over the arches' lips, where a projected stripe breaks into splinters
            arches = unary_union([Point(X(a), s.r).buffer(body.Ra + 0.03 + s.flares, 24) for a in body.axles])
            for c0, c1 in zip(cuts_, cuts_[1:]):
                xa, xb = X(c0) - (0.006 if c0 > s.end_f + 0.04 else 0.0), X(c1) + (0.006 if c1 < cuts_[-1] else 0.0)
                for slot, y0_, y1_ in ((red, 0.585, 0.655), (blue, 0.52, 0.585)):
                    left_ = box(min(xa, xb), y0_, max(xa, xb), y1_).difference(arches)
                    for g in getattr(left_, "geoms", [left_]):
                        if not g.is_empty and g.bounds[2] - g.bounds[0] > 0.12:
                            add(slot, g, "right", 0.008)
            for d0_, d1_ in ((s.end_f, s.ws - 0.02), (s.roof_f + 0.06, s.roof_r - 0.08)):      # bonnet and roof
                add(red, [(X(d1_), -0.30), (X(d0_), -0.30), (X(d0_), -0.20), (X(d1_), -0.20)], "top", 0.008, both=False)
                add(blue, [(X(d1_), -0.20), (X(d0_), -0.20), (X(d0_), -0.12), (X(d1_), -0.12)], "top", 0.008, both=False)
            xc, yc = X((d_f + d_b) / 2), 0.78
            for view, mirror in (("right", False), ("left", True)):
                add(self.black, _ellipse(xc, yc, 0.137, 0.127, 28), view, 0.009, both=False)
                add(white, _ellipse(xc, yc, 0.125, 0.115, 28), view, 0.010, both=False)
                nw = _text("4", 0.0, 0.0, 0.15)[1]
                for g in _text("4", xc - nw / 2, yc - 0.075, 0.15, mirror)[0]:
                    add(self.black, g, view, 0.013, both=False)
                ww = _text("Rally di San Pietro", 0.0, 0.0, 0.045)[1]
                for g in _text("Rally di San Pietro", X(d_b) - 0.08 - ww, 0.68, 0.045, mirror)[0]:
                    add(self.black, g, view, 0.012, both=False)
        # ---- the spare wheel on the tailgate (the off-roader)
        if s.spare:
            tyre_, rim_, dish_ = _wheel(s)
            Tsp = trimesh.transformations.translation_matrix((X(L) - s.tyre_w / 2 - 0.01, s.tail - 0.62, 0))
            Tsp = Tsp @ trimesh.transformations.rotation_matrix(-math.pi / 2, (0, 1, 0))
            for slot, ps in ((self.tyre, [tyre_]), (self.rim, rim_), (self.dark, [dish_])):
                for p in ps:
                    q = p.copy(); q.apply_transform(Tsp); out.append((slot, q))
        # ---- a spoiler on the roof's rear edge, or a wing on posts over the tail
        if s.spoiler == "roof":
            wr_ = wr[int(np.searchsorted(D, s.roof_r))]
            sp = _flat(trimesh.creation.box(extents=(0.26, 0.035, 2 * wr_ - 0.06)))
            sp.apply_translation((X(s.roof_r) - 0.06, s.H - 0.03, 0))
            out.append(("paint", sp))
        elif s.spoiler == "wing":
            xw_ = X(L - 0.22)
            ytail = float(body.top(L - 0.22))
            wing = _flat(trimesh.creation.box(extents=(0.30, 0.025, W - 0.16)))
            wing.apply_translation((xw_, ytail + 0.17, 0))
            out.append((self.black, wing))
            for sg in (1, -1):
                post = _flat(trimesh.creation.box(extents=(0.06, 0.18, 0.025)))
                post.apply_translation((xw_ + 0.02, ytail + 0.08, sg * (W / 2 - 0.4)))
                out.append((self.black, post))
        # ---- mirrors
        dm = s.ws + 0.2
        im = int(np.searchsorted(D, dm))
        wm, ym = sec[im, 6, 0], sec[im, 7, 1]
        for sg in (1, -1):
            cap = trimesh.creation.icosphere(subdivisions=2, radius=1.0)
            cap.apply_scale((0.085, 0.06, 0.11))
            cap.apply_translation((X(dm), ym + 0.1, sg * (wm + 0.1)))
            out.append(("paint", cap))
            glass = _flat(trimesh.creation.box(extents=(0.01, 0.09, 0.17)))
            glass.apply_translation((X(dm) - 0.085, ym + 0.1, sg * (wm + 0.1)))
            out.append((self.black, glass))
            arm = _flat(trimesh.creation.box(extents=(0.07, 0.04, 0.09)))
            arm.apply_translation((X(dm) + 0.01, ym + 0.06, sg * (wm + 0.035)))
            out.append((self.black, arm))
        # ---- wheels and the dark wheel wells behind them
        tyre, rim, dish = _wheel(s)
        zw = W / 2 - s.tyre_w / 2 - 0.035
        for a in body.axles:
            for sg in (() if self.drivable else (1, -1)):              # drivable cars: separate wheels
                T = trimesh.transformations.translation_matrix((X(a), s.r, sg * zw))
                if sg < 0:
                    T = T @ trimesh.transformations.rotation_matrix(math.pi, (0, 1, 0))
                for slot, parts in ((self.tyre, [tyre]), (self.rim, rim), (self.dark, [dish])):
                    for p in parts:
                        q = p.copy(); q.apply_transform(T); out.append((slot, q))
            wh = body.Ra
            if s.nose < 0.6:                       # a low nose (the mid-engined car): the well stays under the bonnet
                wh = min(wh, float(body.top(a)) - 0.05 - s.r)
            well = _flat(trimesh.creation.box(extents=(2 * body.Ra * 0.9, wh, W - 2 * s.tyre_w - 0.12)))
            well.apply_translation((X(a), s.r + wh * 0.5, 0))
            out.append((self.under, well))
        # ---- roof rails and aerial
        if s.rails:
            for sg in (1, -1):
                zr = sg * (wr[np.searchsorted(D, (s.roof_f + s.roof_r) / 2)] - 0.07)
                x0, x1 = X(s.roof_f + 0.25), X(s.roof_r - 0.15)
                yr = s.H + 0.03
                rail = _flat(trimesh.creation.box(extents=(x0 - x1, 0.03, 0.035)))
                rail.apply_translation(((x0 + x1) / 2, yr, zr))
                out.append((self.black, rail))
                for xf in (x0 - 0.04, x1 + 0.04):
                    leg = _flat(trimesh.creation.box(extents=(0.08, 0.05, 0.04)))
                    leg.apply_translation((xf, yr - 0.025, zr))
                    out.append((self.black, leg))
        fin = _flat(trimesh.creation.box(extents=(0.16, 0.05, 0.05)))
        fin.apply_translation((X(s.roof_r - 0.2), s.H + 0.02, 0))
        out.append((self.black, fin))
        self.cache[kind] = out
        return out


def car(kit: CarKit, kind: str, colour: str, pos, heading: float, gy: float = 0.0):
    """add a car to the kit's Builder: centre `pos` (x, z) in the model frame, front towards `heading`
    (three.js yaw: 0 faces +z, pi/2 faces +x); returns its footprint for the collider"""
    s = SHAPES[kind]
    paint = kit.paint(colour)
    # car frame: x forward, z right -> model frame: forward (sin h, cos h), right (-cos h, sin h)... built so
    # that the car-frame +x maps to the heading and +z to its right-hand side
    fx, fz = math.sin(heading), math.cos(heading)
    R = np.array([[fx, 0, -fz, 0], [0, 1, 0, 0], [fz, 0, fx, 0], [0, 0, 0, 1]], float)
    R[0, 3], R[1, 3], R[2, 3] = pos[0], gy, pos[1]
    for slot, me in kit.pieces(kind):
        q = me.copy()
        q.apply_transform(R)
        q.vertex_normals                    # cached normals go into the glb: smooth shading where vertices are shared
        kit.B.add(paint if slot == "paint" else slot, q)
    return s.L, s.W, s.H
