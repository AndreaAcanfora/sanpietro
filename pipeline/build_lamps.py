"""Street lamps by the road, not in it.

The generic street lamps (build_lights.py) are set every ~28 m on the OSM road axes, so nearly all of them stand in
the middle of the carriageway. This step moves each lamp that stands on the asphalt to the edge of the road, from
the published world alone (so it runs with the models, after build_roads.py, without the raw data):

- where the road is: the asphalt and the dirt tracks of the ground masks (masks/<tile>.png: R channel, B 255), the
  same the game draws, and the carriageways of the hero areas (pipeline/heroes: surfaces of sanpietrini or asphalt,
  and their zebra crossings), less the old town's porphyry pavements and kerbs the heroes lay over the asphalt;
- from the lamp, in 72 directions, how far the road goes (to a building, if it comes first); the nearest edges are where the road can be left
  across;
- each edge gives a place just past it (MARGIN); the nearest is taken, a place on a verge counting PENALTY metres
  further than one on the pavement, one against a wall further still:
  1. on the pavement or another paved walkway (masks G channel, the heroes' other surfaces), off the road, on dry
     land, outside buildings and parked cars;
  2. on other free ground (a verge, a yard in front of a house);
  3. in a lane between walls, where there is nothing past the edge but a building: against its wall (WALL_GAP
     from the facade), the edge of the lane;
  a place in a hero's or model's "no generic lamps" circle, or nearer than SPACING to another lamp, is not taken;
- the ground height of the new place from the terrain tiles.

In the old town (the heroes' sanpietrini streets) and in the town's narrow streets (NARROW m or less from
facade to facade) the lamp is not a pole but a lantern on a bracket (library lamp_wall_lantern, from the
contributor's photo own:own-ce23d3e1f5f6), on the nearest facade, LANTERN_H m up: its place in lamps.bin is the
bracket's plate on the wall, and lamp_walls.json lists those lamps with the way the bracket points (yaw).

A lamp already off the road, or on it but within EDGE of a wall, does not move, so running the step again changes nothing. Each pole's head
is turned towards the road here (lamp_walls.json "heads": the centroid of the asphalt within HEAD_R, so the client
needs no pseudo-random yaw), a generic pole within DUPE_R of a hero lamp of the lungomare/piazza (the ornate
double/swan/four-lantern/quay lamps from the owner's photos, already in the library) is suppressed as a duplicate
("hidden"), and the counts are published in stats.json. Lamps keep their order
(the editor's key is the original position: a lamp moved in the shared map by hand before this change goes back to
its new place). The light pools of the night maps (lights/, far_lights.png) are drawn again for the new places.
"""
from __future__ import annotations

import json
import math
import struct
from pathlib import Path

import numpy as np
from PIL import Image
import shapely
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import nearest_points, unary_union

from common import OUT, TILE, tile_key

HEROES = Path(__file__).parent / "heroes"
CARRIAGEWAY = {"sanpietrini", "asphalt", "zebra"}     # as survey_parking.py, and the crossings
PAVEMENT = {"porfido_marciapiede", "cordolo_granito"}  # the old town's pavements and kerbs, laid over the asphalt
SIZES = {"tonda": (3.57, 1.63), "squadrata": (3.65, 1.64), "utilitaria": (4.02, 1.72), "tre_porte": (3.62, 1.66),
         "micro": (2.69, 1.56), "crossover": (4.25, 1.80), "scooter": (1.88, 0.74),
         "moto": (2.19, 0.8)}   # the cars and two-wheelers (survey_parking.py), length x width
CAR_GAP = 0.3                  # m from a parked car at least

MASK_PX = 512
PX = TILE / MASK_PX            # 0.49 m a pixel
DIRS = 72
REACH = 30.0                   # m: lamps further than this from any edge (a big car park) stay
STEP = 0.1
MARGIN = 0.6                   # m past the asphalt's edge (a mask pixel is 0.49 m)
WALL_GAP = 0.35                # m from a facade, in a lane
RUN = 0.6                      # m of no road at least past an edge (not a speck of the mask)
EDGE = 0.9                     # m: a lamp on the road this near a wall is already by it (in a lane)
SPACING = 2.0                  # m between two lamps at least
PENALTY = (0.0, 1.5, 2.5)      # m added to the distance of a place on a verge, against a wall (vs on the pavement)
SLIDE = (0.0, 1.0, -1.0, 2.0, -2.0, 3.0, -3.0, 4.0, -4.0)   # m along the edge, to find a gap (between parked cars)
SLIDE_COST = 0.5               # m of cost a metre slid
DRY = 0.3                      # m above the sea at least
NARROW = 7.0                   # m from facade to facade at most: a narrow street, lanterns on the walls
FACADE = 8.0                   # m from the lamp to the facade of its lantern at most
LANTERN_H = 3.7                # m from the street to the lantern's bar
LANTERN_ARM = 0.7              # m from the wall to the lantern
PLATE_GAP = 0.03               # m from the wall to the plate's origin
TOWN = (3315.0, -650.0)        # Carloforte, as survey_parking.py: lanterns only in town
TOWN_R = 1500.0
HEAD_R = 8.0                   # m: the asphalt whose centroid a pole's head is turned towards
DUPE_R = 15.0                  # m: a generic pole this near a hero lamp is a duplicate of it (the rows on the two
                               # sides of Via Cavour are 19-20 m apart and both real: not a duplicate)
HERO_LAMP_ASSETS = {"lamp_lungomare_double", "lamp_lungomare_swan", "lamp_piazza_four", "lamp_quay_lantern"}


class Masks:
    """where the road is and where people walk, by local x, z: the published ground masks (R asphalt, G paving,
    B 255 dirt track) and the heroes' surfaces"""

    def __init__(self, root: Path = OUT, heroes: Path = HEROES):
        self.root = root
        self.tiles: dict[tuple[int, int], np.ndarray | None] = {}
        road, pave, walk = [], [], []
        for p in sorted(heroes.glob("*.json")) if heroes.exists() else []:
            for srf in json.loads(p.read_text()).get("surfaces") or []:
                poly, mat = srf.get("polygon"), srf.get("material")
                if poly and len(poly) >= 3:
                    (road if mat in CARRIAGEWAY else pave if mat in PAVEMENT else walk).append(Polygon(poly).buffer(0))
        self.hero_road = unary_union(road) if road else None
        self.hero_pave = unary_union(pave) if pave else None
        self.hero_walk = unary_union(walk) if walk else None
        for g in (self.hero_road, self.hero_pave, self.hero_walk):
            if g is not None:
                shapely.prepare(g)

    def tile(self, ix: int, iy: int):
        k = (ix, iy)
        if k not in self.tiles:
            p = self.root / "masks" / f"{tile_key(ix, iy)}.png"
            if p.exists():
                img = Image.open(p)
                self.tiles[k] = np.array(img if img.mode == "RGB" else img.convert("RGB"))
            else:
                self.tiles[k] = None
        return self.tiles[k]

    def sample(self, x: np.ndarray, z: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """(road, walkway) booleans at local points; no mask there: neither"""
        ix, iy = np.floor(x / TILE).astype(int), np.floor(-z / TILE).astype(int)
        asphalt = np.zeros(x.shape, bool)
        paving = np.zeros(x.shape, bool)
        for key in set(zip(ix.ravel().tolist(), iy.ravel().tolist())):
            m = self.tile(*key)
            if m is None:
                continue
            sel = (ix == key[0]) & (iy == key[1])
            c = np.clip(((x[sel] - key[0] * TILE) / PX).astype(int), 0, MASK_PX - 1)
            r = np.clip((((key[1] + 1) * TILE + z[sel]) / PX).astype(int), 0, MASK_PX - 1)   # row 0 = north
            asphalt[sel] = (m[r, c, 0] > 127) | (m[r, c, 2] == 255)
            paving[sel] = m[r, c, 1] > 127
        if self.hero_pave is not None:     # a pavement, whatever the masks say under it
            hp = shapely.contains_xy(self.hero_pave, x, z)
            asphalt &= ~hp
            paving |= hp
        if self.hero_road is not None:
            hr = shapely.contains_xy(self.hero_road, x, z)
            asphalt |= hr
            paving &= ~hr
        if self.hero_walk is not None:     # a walkway, unless the masks say cars go there (setts round a square)
            paving |= shapely.contains_xy(self.hero_walk, x, z) & ~asphalt
        return asphalt, paving


def read_lamps(root: Path = OUT) -> np.ndarray:
    """lamps.bin: n x (x, z, ground y), local"""
    b = (root / "lamps.bin").read_bytes()
    n = struct.unpack("<I", b[:4])[0]
    return np.frombuffer(b[4:4 + n * 12], "<f4").reshape(n, 3).astype(float)


def write_lamps(lamps: np.ndarray, root: Path = OUT):
    (root / "lamps.bin").write_bytes(struct.pack("<I", len(lamps)) + lamps.astype("<f4").tobytes())


def buildings(root: Path = OUT) -> list[Polygon]:
    """the outlines the walker collides with (collide/<chunk>.json: local x, z in decimetres)"""
    out = []
    for f in sorted((root / "collide").glob("*.json")):
        for b in json.loads(f.read_text()):
            p = b["p"]
            ring = Polygon([(p[i] / 10, p[i + 1] / 10) for i in range(0, len(p), 2)]).buffer(0)
            if not ring.is_empty:
                out.append(ring)
    return out


def parked_cars(root: Path = OUT) -> list[Polygon]:
    """the parked cars' footprints (cars/parked.json, written by build_cars.py), CAR_GAP around"""
    p = root / "cars" / "parked.json"
    out = []
    for c in json.loads(p.read_text()) if p.exists() else []:
        L, W = SIZES.get(c.get("kind"), (4.3, 1.8))
        f = np.array([-math.sin(c["yaw"]), -math.cos(c["yaw"])])
        r = np.array([math.cos(c["yaw"]), -math.sin(c["yaw"])])
        o = np.array([c["x"], c["z"]])
        out.append(Polygon([tuple(o + a * f * L / 2 + b * r * W / 2) for a, b in ((1, 1), (1, -1), (-1, -1), (-1, 1))])
                   .buffer(CAR_GAP))
    return out


def exclusions(root: Path = OUT) -> list[tuple[float, float, float]]:
    """the circles where the game hides the generic lamps (hero.json, the models' clear_lamps), as the client"""
    out = []
    hp = root / "hero.json"
    for h in json.loads(hp.read_text()) if hp.exists() else []:
        out.append((h["x"], h["z"], h.get("exclude") or 0))
        out += [tuple(e) for e in h.get("excl") or []]
    mp = root / "models.json"
    for m in json.loads(mp.read_text()) if mp.exists() else []:
        if m.get("clear_lamps"):
            out.append((m["x"], m["z"], m["clear_lamps"]))
    return [e for e in out if e[2] > 0]


def old_town(heroes: Path = HEROES):
    """the old town's streets: the heroes' sanpietrini"""
    polys = [Polygon(srf["polygon"]).buffer(0) for p in sorted(heroes.glob("*.json")) if heroes.exists()
             for srf in json.loads(p.read_text()).get("surfaces") or []
             if srf.get("material") == "sanpietrini" and len(srf.get("polygon") or []) >= 3]
    return unary_union(polys).buffer(0.5) if polys else None


def facade_normal(walls, e: Point):
    """the outward normal of the walls' outline at e (a point on it)"""
    best = None
    for g in getattr(walls, "geoms", [walls]):
        for ring in [g.exterior, *g.interiors]:
            c = np.asarray(ring.coords)
            a, b = c[:-1], c[1:]
            ab = b - a
            t = np.clip(((e.x - a[:, 0]) * ab[:, 0] + (e.y - a[:, 1]) * ab[:, 1]) / np.maximum((ab ** 2).sum(1), 1e-9), 0, 1)
            q = a + ab * t[:, None]
            dd = np.hypot(q[:, 0] - e.x, q[:, 1] - e.y)
            k = int(np.argmin(dd))
            if best is None or dd[k] < best[0]:
                best = (dd[k], ab[k])
    v = best[1] / max(np.linalg.norm(best[1]), 1e-9)
    n = np.array([v[1], -v[0]])
    if walls.contains(Point(e.x + n[0] * 0.05, e.y + n[1] * 0.05)):
        n = -n
    return n


def lanterns(lamps: np.ndarray, blds: list[Polygon], excl, ground, town=None, keep: dict | None = None) -> dict:
    """the lamps that become lanterns on a facade: in the old town (`town`) or in a narrow street of the town.
    {index: (x, z, ground y, yaw)}, the plate's place on the wall and the way the bracket points; `keep`: those
    of a run before (lamp_walls.json), left as they are"""
    tree = STRtree(blds)
    out: dict[int, tuple] = {}
    placed = [(lamps[i, 0], lamps[i, 1]) for i in range(len(lamps))]
    ang = np.arange(36) * 2 * math.pi / 36
    ux, uz = np.cos(ang), np.sin(ang)
    steps = np.arange(1, int(15 / STEP) + 1) * STEP
    for i, (x, z, y) in enumerate(lamps):
        if keep is not None:         # put up before: the same ones (the others are by the road now, not on its axis)
            if i in keep:
                out[i] = (x, z, y, keep[i])
            continue
        if math.hypot(x - TOWN[0], z - TOWN[1]) > TOWN_R or any(math.hypot(x - a, z - b) < r for a, b, r in excl):
            continue
        near = [blds[j] for j in tree.query(Point(x, z).buffer(15))]
        if not near:
            continue
        walls = unary_union(near)
        p = Point(x, z)
        if not (town is not None and town.contains(p)):
            hit = shapely.contains_xy(walls, x + ux[:, None] * steps[None, :], z + uz[:, None] * steps[None, :])
            b = np.where(hit.any(1), steps[np.argmax(hit, 1)], np.inf)
            if (b[:18] + b[18:]).min() > NARROW:
                continue
        # the facades: the nearest, then the one across the street
        e = nearest_points(walls.boundary, p)[0]
        cands = [e]
        n0 = facade_normal(walls, e)
        ray = LineString([(x, z), (x - n0[0] * FACADE, z - n0[1] * FACADE)])
        h = ray.intersection(walls.boundary)
        if not h.is_empty:
            pts = [g for g in getattr(h, "geoms", [h]) if g.geom_type == "Point"]
            if pts:
                cands.append(min(pts, key=p.distance))
        for e in cands:
            if e.distance(p) > FACADE:
                continue
            n = facade_normal(walls, e)
            qx, qz = e.x + n[0] * PLATE_GAP, e.y + n[1] * PLATE_GAP
            if any(math.hypot(qx - a, qz - b) < r for a, b, r in excl) or any(
                    math.hypot(qx - a, qz - b) < SPACING for j, (a, b) in enumerate(placed) if j != i and abs(qx - a) < SPACING):
                continue
            g = ground(e.x + n[0], e.y + n[1])
            out[i] = (qx, qz, y if g is None else g, math.atan2(-n[0], -n[1]))
            placed[i] = (qx, qz)
            break
    return out


def lantern_light(x, z, yaw):
    """where a lantern's light is, from its plate's place and its yaw"""
    return x - math.sin(yaw) * LANTERN_ARM, z - math.cos(yaw) * LANTERN_ARM


def roadside(lamps: np.ndarray, masks: Masks, blds: list[Polygon], excl: list[tuple[float, float, float]],
             ground, cars: list[Polygon] = (), skip=()) -> tuple[np.ndarray, dict]:
    """the lamps moved off the road (see the module); returns them and counts by what was done. `skip`: the
    lanterns, already on their walls"""
    tree = STRtree(blds)
    cars = list(cars)
    car_tree = STRtree(cars) if cars else None
    out = lamps.copy()
    stats = {"lantern": 0, "off": 0, "edge": 0, "out of a building": 0, "pavement": 0, "verge": 0, "wall": 0, "stuck": 0,
             "hidden": 0}
    ang = np.arange(DIRS) * 2 * math.pi / DIRS
    ux, uz = np.cos(ang), np.sin(ang)
    steps = np.arange(1, int(REACH / STEP) + 1) * STEP

    def hidden(x, z):
        return any(math.hypot(x - ex, z - ez) < er for ex, ez, er in excl)

    def by_car(x, z):
        if car_tree is None:
            return False
        p = Point(x, z)
        return any(cars[i].contains(p) for i in car_tree.query(p))

    def in_building(x, z):
        p = Point(x, z)
        return any(blds[i].contains(p) for i in tree.query(p))

    # the lamps that stay where they are count for the spacing too
    placed = {i: (lamps[i, 0], lamps[i, 1]) for i in range(len(lamps))}
    asph0, _ = masks.sample(lamps[:, 0], lamps[:, 1])
    for i, (x, z, y) in enumerate(lamps):
        if i in skip:
            stats["lantern"] += 1
            continue
        if not asph0[i]:
            stats["off"] += 1
            continue
        if hidden(x, z):            # not drawn anyway: left alone, so it does not come out of its circle
            stats["hidden"] += 1
            continue
        if in_building(x, z):       # the road runs under a building here: out of it first, against its wall
            p = Point(x, z)
            b = unary_union([blds[j] for j in tree.query(p.buffer(REACH))])   # out of a row of them too
            b = max(getattr(b, "geoms", [b]), key=lambda g: g.contains(p))
            e = b.exterior.interpolate(b.exterior.project(p))
            v = np.array([e.x - x, e.y - z])
            v /= max(np.linalg.norm(v), 1e-6)
            qx, qz = e.x + v[0] * WALL_GAP, e.y + v[1] * WALL_GAP
            if not in_building(qx, qz):
                g = ground(qx, qz)
                x, z, y = qx, qz, (y if g is None else g)
                out[i] = (x, z, y)
                placed[i] = (x, z)
                stats["out of a building"] += 1
        px, pz = x + ux[:, None] * steps[None, :], z + uz[:, None] * steps[None, :]
        asph, _ = masks.sample(px, pz)
        off = ~asph
        near = [blds[j] for j in tree.query(Point(x, z).buffer(REACH))]
        wall = np.zeros_like(off)
        if near:                     # a building ends the road too (the masks may run under it)
            walls = unary_union(near)
            shapely.prepare(walls)
            wall = shapely.contains_xy(walls, px, pz)
            off |= wall
        run = off.copy()             # an edge has RUN metres of no road past it
        for j in range(1, int(round(RUN / STEP))):
            run[:, :-j] &= off[:, j:]
            run[:, -j:] = False
        off = run
        has = off.any(axis=1)
        d = np.where(has, steps[np.argmax(off, axis=1)], np.inf)            # metres to the edge, by direction
        if wall[:, :int(EDGE / STEP)].any():   # already against a wall, in a lane
            stats["edge"] += 1
            continue
        # the edges across the road: local minima of the distance around the circle, nearest first
        prev, nxt = np.roll(d, 1), np.roll(d, -1)
        cand = [k for k in np.argsort(d) if np.isfinite(d[k]) and d[k] <= prev[k] and d[k] <= nxt[k]]
        best = None
        for k in cand:
            if best is not None and best[1] <= d[k]:     # nothing further can cost less
                break
            for t in SLIDE:          # straight across first, then along the edge
                sx, sz = x - uz[k] * t, z + ux[k] * t
                if t:                # the edge where the road is left from there, the same way
                    ray = np.arange(1, int((d[k] + 3) / STEP)) * STEP
                    r, _ = masks.sample(sx + ux[k] * ray, sz + uz[k] * ray)
                    if r.all() or not r[0]:
                        continue
                    dk = ray[np.argmin(r)]
                else:
                    dk = d[k]
                for rank, q in places(sx, sz, ux[k], uz[k], dk, masks, tree, blds, in_building, ground):
                    if hidden(q[0], q[1]) or by_car(q[0], q[1]) or any(
                            math.hypot(q[0] - a, q[1] - b) < SPACING
                            for j, (a, b) in placed.items() if j != i and abs(q[0] - a) < SPACING):
                        continue
                    cost = d[k] + PENALTY[rank] + SLIDE_COST * abs(t)
                    if best is None or cost < best[1]:
                        best = (rank, cost, q)
                if best is not None and best[1] <= d[k] + SLIDE_COST * abs(t):
                    break
        if best is None:
            stats["stuck"] += 1
            continue
        rank, _, (qx, qz) = best
        g = ground(qx, qz)
        out[i] = (qx, qz, y if g is None else g)
        placed[i] = (qx, qz)
        stats[("pavement", "verge", "wall")[rank]] += 1
    return out, stats


def places(x, z, ux, uz, d, masks: Masks, tree, blds, in_building, ground):
    """the place past the edge at distance d along (ux, uz), with its rank (0 pavement, 1 free ground, 2 against a
    wall), or nothing"""
    qx, qz = x + ux * (d + MARGIN), z + uz * (d + MARGIN)
    asph, pav = masks.sample(np.array([qx]), np.array([qz]))
    g = ground(qx, qz)
    if not asph[0] and not in_building(qx, qz) and (g is None or g > DRY):
        yield (0 if pav[0] else 1), (qx, qz)
        return
    # a building past the edge: the lamp against its wall, in the lane
    ray = LineString([(x, z), (x + ux * (d + 2), z + uz * (d + 2))])
    hits = [ray.intersection(blds[j].exterior) for j in tree.query(ray)]
    dist = [Point(x, z).distance(h) for h in hits if not h.is_empty]
    if dist:
        t = min(dist) - WALL_GAP
        if t > 0.5:
            yield 2, (x + ux * t, z + uz * t)


def hero_lamps(heroes: Path = HEROES) -> dict[str, list[tuple[float, float]]]:
    """the hero areas' own lamps by asset (pipeline/heroes props), the ornate ones of the lungomare and piazza"""
    out: dict[str, list[tuple[float, float]]] = {}
    for p in sorted(heroes.glob("*.json")) if heroes.exists() else []:
        for prop in json.loads(p.read_text()).get("props") or []:
            if prop.get("asset") in HERO_LAMP_ASSETS and "x" in prop and "z" in prop:
                out.setdefault(prop["asset"], []).append((float(prop["x"]), float(prop["z"])))
    return out


def head_yaws(lamps: np.ndarray, masks: Masks, skip=()) -> dict[int, float]:
    """each pole's head turned towards the road: the centroid of the asphalt within HEAD_R of it. The head's
    offset in the client is +x rotated by the yaw, i.e. (cos yaw, -sin yaw) in x, z. No asphalt near, or the
    centroid on the pole (the middle of a wide road): no yaw, the client keeps its fallback"""
    offs = np.array([(dx, dz) for dx in range(-int(HEAD_R), int(HEAD_R) + 1)
                     for dz in range(-int(HEAD_R), int(HEAD_R) + 1) if 0 < dx * dx + dz * dz <= HEAD_R ** 2], float)
    out: dict[int, float] = {}
    for i, (x, z, _) in enumerate(lamps):
        if i in skip:
            continue
        road, _ = masks.sample(x + offs[:, 0], z + offs[:, 1])
        if not road.any():
            continue
        cx, cz = offs[road].mean(0)
        if math.hypot(cx, cz) < 0.5:
            continue
        out[i] = round(math.atan2(-cz, cx), 4)
    return out


def duplicates(lamps: np.ndarray, excl, walls, heroes: Path = HEROES) -> list[int]:
    """generic poles within DUPE_R of a hero lamp, visible ones only (not wall lanterns, not already hidden by
    an exclusion circle): the same light twice. The two real rows of Via Cavour, 19-20 m apart across the
    carriageway, are further than DUPE_R and both stay"""
    pts = [q for v in hero_lamps(heroes).values() for q in v]
    if not pts:
        return []
    return [i for i, (x, z, _) in enumerate(lamps)
            if i not in walls and not any(math.hypot(x - a, z - b) < r for a, b, r in excl)
            and any(math.hypot(x - a, z - b) < DUPE_R for a, b in pts)]



def main(root: Path = OUT, ground=None, heroes: Path = HEROES) -> dict:
    if not (root / "lamps.bin").exists() or not (root / "masks").exists():
        print("no lamps or no masks: lamps not moved")
        return {}
    if ground is None:
        from build_models import ground_from_tiles
        ground = lambda x, z: ground_from_tiles(x, z, root)   # noqa: E731
    lamps = read_lamps(root)
    blds, excl = buildings(root), exclusions(root)
    wp = root / "lamp_walls.json"
    keep = None
    if wp.exists():
        keep = {}                  # lanterns of a run before, still where they were put
        for i, yaw in json.loads(wp.read_text()).get("lamps", []):
            if i < len(lamps):
                keep[i] = yaw
    walls = lanterns(lamps, blds, excl, ground, old_town(heroes), keep)
    start = lamps.copy()
    for i, (x, z, y, _) in walls.items():
        start[i] = (x, z, y)
    masks = Masks(root, heroes)
    moved, stats = roadside(start, masks, blds, excl, ground, parked_cars(root), skip=set(walls))
    heads = head_yaws(moved, masks, skip=set(walls))
    dupes = duplicates(moved, excl, walls, heroes)
    doc = {"height": LANTERN_H, "arm": LANTERN_ARM, "asset": "lamp_wall_lantern",
           "lamps": [[i, round(walls[i][3], 4)] for i in sorted(walls)],
           "heads": [[i, heads[i]] for i in sorted(heads)], "hidden": dupes}
    hero_by_asset = {k: len(v) for k, v in sorted(hero_lamps(heroes).items())}
    hidden_excl = sum(1 for x, z, _ in moved if any(math.hypot(x - a, z - b) < r for a, b, r in excl))
    stats_doc = {"lamps": {"total": len(lamps), "poles": len(lamps) - len(walls), "wall_lanterns": len(walls),
                           "hidden_by_exclusion": hidden_excl, "duplicates_suppressed": len(dupes),
                           "visible": len(lamps) - hidden_excl - len(dupes),
                           "head_yaw_computed": len(heads),
                           "head_yaw_fallback": len(lamps) - len(walls) - len(heads),
                           "hero_lamps": hero_by_asset}}
    sp = root / "stats.json"
    if not sp.exists() or json.loads(sp.read_text()) != stats_doc:
        sp.write_text(json.dumps(stats_doc, indent=1) + "\n")
    old = json.loads(wp.read_text()) if wp.exists() else None
    if not np.array_equal(moved, lamps) or doc != old:
        write_lamps(moved, root)
        wp.write_text(json.dumps(doc) + "\n")
        if (root / "world.json").exists():
            from build_lights import write_light_maps
            from common import ORIGIN
            lx, lz = moved[:, 0].copy(), moved[:, 1].copy()
            for i, (x, z, _, yaw) in walls.items():
                lx[i], lz[i] = lantern_light(moved[i, 0], moved[i, 1], yaw)
            keep_l = [i for i in range(len(moved)) if i not in set(dupes)]
            write_light_maps(np.stack([ORIGIN[0] + lx[keep_l], ORIGIN[1] - lz[keep_l]], -1), root)
    print(f"street lamps: {len(lamps)}, " + ", ".join(f"{k} {v}" for k, v in stats.items()))
    return stats


if __name__ == "__main__":
    main()
