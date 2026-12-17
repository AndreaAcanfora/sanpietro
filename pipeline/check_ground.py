"""Ground check: the hero paving must not show steps nobody drew, nor spill over the sea.

Run it on a built or published world (make hero, or build_hero_publish.py over a release):

    python check_ground.py                     # report, every area
    python check_ground.py --area lungomare    # one area
    python check_ground.py --baseline          # CI: fail when an area gets worse than ground_baseline.json
    python check_ground.py --write-baseline    # after fixing: record the new (lower) numbers
    python check_ground.py --world W --publish # first lay the committed hero JSON over the release in W,
                                               # as the Pages deploy does (what CI runs, with --baseline)

The hero paving is draped by several rules stacked in build_surfaces (terrain, quay decks, raised
platforms, ramps and flat planes), and where one rule hands over to the next two pieces of paving
can meet at different heights. A step is wanted only where something vertical is drawn on it -- a
wall, a kerb, a quay face, a facade: a "texture at 90 degrees" (owner, 2026-12-17). Everywhere
else it is a mistake: the paving's edge floats in the air and the player sees a slice of nothing.

Three findings, each a spot on the map with its size:

- step: two pieces of paving meet more than STEP apart in height and no vertical face covers the
  gap there (from the lower piece up to the higher one);
- over_water: the paving ends over the sea (the terrain under its edge is below sea level) and no
  quay face goes down from its edge into the water: a tablecloth hanging off the quay;
- past_quay: paving on the water side of a quay face (a vertical face that goes into the sea, with
  the sea behind it): the paving runs past the quay edge (the DBGT/tiles land is metres off the
  true quay profile in places).

Vertical faces come from what the game draws: the walls and port structures (walls/*.glb), the
areas' own meshes (hero/<id>.glb: facades, kerbs, quay copings) and the areas' retaining walls
(props of kind "wall", built by the client).
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import trimesh

from common import ORIGIN, OUT

STEP = 0.08          # m: a step the eye notices at a paving edge; the layers of one area are drawn up to
                     # ~6 cm apart on purpose (build_surfaces: 0.0008 m per surface, road markings last)
PROBE = 0.04         # m: how far past an open edge the other side is read
FACE_REACH = 0.25    # m: a vertical face this close to the edge (in plan) covers it
FACE_SLACK = 0.04    # m: the face may stop this short of the gap's bottom or top
SPOT = 3.0           # m: findings closer than this are one spot
BASELINE = Path(__file__).parent / "ground_baseline.json"
CHUNK = 1000.0       # walls/*.glb chunk size (build_details.py)


def load_mesh(path: Path, offset=(0.0, 0.0)) -> tuple[np.ndarray, np.ndarray]:
    """(vertices, faces) in world local metres (x east, y up, z south)."""
    m = trimesh.load(path, force="mesh", process=False)
    V = np.asarray(m.vertices, float) + [offset[0], 0.0, offset[1]]
    return V, np.asarray(m.faces, np.int64)


class TriGrid:
    """Triangles hashed on a 1 m plan grid: the heights of a mesh at a plan point."""

    def __init__(self, tri: np.ndarray):
        self.tri = tri
        self.cells = defaultdict(list)
        lo = np.floor(tri[:, :, [0, 2]].min(axis=1)).astype(int)
        hi = np.floor(tri[:, :, [0, 2]].max(axis=1)).astype(int)
        for i, ((x0, z0), (x1, z1)) in enumerate(zip(lo, hi)):
            for gx in range(x0, x1 + 1):
                for gz in range(z0, z1 + 1):
                    self.cells[(gx, gz)].append(i)

    def heights(self, x: float, z: float) -> list[float]:
        out = []
        for i in self.cells.get((math.floor(x), math.floor(z)), ()):
            a, b, c = self.tri[i]
            d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2])
            if abs(d) < 1e-12:
                continue
            l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d
            l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d
            l3 = 1.0 - l1 - l2
            if min(l1, l2, l3) >= -1e-6:
                out.append(l1 * a[1] + l2 * b[1] + l3 * c[1])
        return out


class Faces:
    """Vertical faces as plan segments with a bottom and a top, hashed on a 1 m grid."""

    def __init__(self):
        self.seg: list[tuple[float, float, float, float, float, float]] = []
        self.cells = defaultdict(list)

    def add(self, x0, z0, x1, z1, bottom, top):
        k = len(self.seg)
        self.seg.append((x0, z0, x1, z1, bottom, top))
        r = FACE_REACH + PROBE
        for gx in range(math.floor(min(x0, x1) - r), math.floor(max(x0, x1) + r) + 1):
            for gz in range(math.floor(min(z0, z1) - r), math.floor(max(z0, z1) + r) + 1):
                self.cells[(gx, gz)].append(k)

    def add_mesh(self, V: np.ndarray, F: np.ndarray):
        """every near-vertical triangle of a mesh: its plan extent and its height range"""
        tri = V[F]
        n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        L = np.linalg.norm(n, axis=1)
        ok = (L > 1e-9) & (np.abs(n[:, 1]) < 0.2 * np.maximum(L, 1e-9))
        for t in tri[ok]:
            # the two plan points farthest apart: the face's foot
            p = t[:, [0, 2]]
            d = [(np.hypot(*(p[i] - p[j])), i, j) for i, j in ((0, 1), (1, 2), (0, 2))]
            dist, i, j = max(d)
            if dist < 0.03:
                continue
            self.add(p[i][0], p[i][1], p[j][0], p[j][1], float(t[:, 1].min()), float(t[:, 1].max()))

    def covers(self, x, z, lo, hi) -> bool:
        """a face within FACE_REACH of (x, z) spanning lo..hi (the gap of a step)"""
        for k in self.cells.get((math.floor(x), math.floor(z)), ()):
            x0, z0, x1, z1, b, t = self.seg[k]
            if b > lo + FACE_SLACK or t < hi - FACE_SLACK:
                continue
            if seg_dist(x, z, x0, z0, x1, z1) <= FACE_REACH:
                return True
        return False

    def quay_faces(self):
        """faces that go down into the sea: a quay or pier edge"""
        return [s for s in self.seg if s[4] < -0.3 and s[5] > 0.3]


def seg_dist(x, z, x0, z0, x1, z1) -> float:
    ex, ez = x1 - x0, z1 - z0
    L2 = ex * ex + ez * ez
    t = 0.0 if L2 < 1e-12 else max(0.0, min(1.0, ((x - x0) * ex + (z - z0) * ez) / L2))
    return math.hypot(x - x0 - t * ex, z - z0 - t * ez)


def terrain(world: Path):
    from build_hero_publish import TileGround
    g = TileGround(world)
    return lambda x, z: float(g.ground_at([ORIGIN[0] + x], [ORIGIN[1] - z])[0])


def all_faces(world: Path, heroes: list[dict], near) -> Faces:
    faces = Faces()
    for path in sorted((world / "walls").glob("*.glb")):
        cx, cy = map(int, path.stem.split("_"))
        if not near(cx * CHUNK, -(cy + 1) * CHUNK, (cx + 1) * CHUNK, -cy * CHUNK):
            continue
        faces.add_mesh(*load_mesh(path, (cx * CHUNK, -cy * CHUNK)))
    for h in heroes:
        if h.get("glb"):
            faces.add_mesh(*load_mesh(world / h["glb"], (h["x"], h["z"])))
        for p in h.get("props", []):
            if p.get("kind") == "wall" and p.get("pts"):
                for a, b in zip(p["pts"][:-1], p["pts"][1:]):
                    faces.add(a[0], a[1], b[0], b[1], min(a[2], b[2]), max(a[3], b[3]))
    return faces


def cluster(hits: list[tuple]) -> list[dict]:
    """findings (x, z, y, dy, length) -> spots: where, how long, how high at most"""
    spots: dict[tuple[int, int], dict] = {}
    for x, z, y, dy, L in hits:
        s = spots.setdefault((round(x / SPOT), round(z / SPOT)), {"x": round(x, 1), "z": round(z, 1), "y": round(y, 2),
                                                                   "length": 0.0, "dy": 0.0})
        s["length"] += L
        s["dy"] = max(s["dy"], abs(dy))
    out = sorted(spots.values(), key=lambda s: -s["length"] * s["dy"])
    for s in out:
        s["length"], s["dy"] = round(s["length"], 1), round(s["dy"], 2)
    return out


def paving_grid(world: Path, heroes: list[dict]) -> TriGrid:
    """every area's paving together: areas overlap (the lungomare strip under the piazza's approach), and
    a step one area hides under another's paving is not seen"""
    tris = [load_mesh(world / h["ground"], (h["x"], h["z"])) for h in heroes if h.get("ground")]
    return TriGrid(np.concatenate([V[F] for V, F in tris]))


def check_area(world: Path, hero: dict, faces: Faces, ground, everyone: TriGrid) -> dict:
    V, F = load_mesh(world / hero["ground"], (hero["x"], hero["z"]))
    # one vertex per position (colour and pattern split them): open edges are then the paving's real borders
    _, first, inv = np.unique(np.round(V * 1000).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    F = inv.ravel()[F]
    V = V[first]
    grid = TriGrid(V[F])
    E = np.sort(np.vstack([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), axis=1)
    edges, count = np.unique(E, axis=0, return_counts=True)
    steps, water = [], []
    for e0, e1 in edges[count == 1]:
        a, b = V[e0], V[e1]
        L = math.hypot(b[0] - a[0], b[2] - a[2])
        if L < 1e-3:
            continue
        nx, nz = (b[2] - a[2]) / L, -(b[0] - a[0]) / L
        mx, my, mz = (a + b) / 2
        if any(h > my + STEP for h in everyone.heights(mx, mz)):
            continue                             # under another area's paving: not seen
        for s in (1.0, -1.0):
            px, pz = mx + s * nx * PROBE, mz + s * nz * PROBE
            hs = everyone.heights(px, pz)
            if hs:
                if any(abs(h - my) <= STEP for h in hs):
                    continue                     # paving goes on at this height (another layer, the next cell)
                h = max(hs)                      # what is seen past the edge: the top paving there
                if not faces.covers(mx, mz, min(h, my), max(h, my)):
                    steps.append((mx, mz, my, h - my, L))
            elif ground(px, pz) < 0.0 and not faces.covers(mx, mz, min(0.0, my), my):
                water.append((mx, mz, my, -my, L))
    # paving on the water side of a quay face, every metre along it, 0.3 m out. The water side is the one
    # where the terrain 3 m out is below the sea; a face with land on both sides is the buried inland
    # edge of a DBGT quay polygon, under the paving on purpose, not a quay edge
    past = []
    for x0, z0, x1, z1, _, top in faces.quay_faces():
        L = math.hypot(x1 - x0, z1 - z0)
        if L < 0.2 or not grid.cells.get((math.floor((x0 + x1) / 2), math.floor((z0 + z1) / 2))):
            continue
        nx, nz = (z1 - z0) / L, -(x1 - x0) / L
        cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
        sea = [s for s in (1.0, -1.0) if ground(cx + s * nx * 3.0, cz + s * nz * 3.0) < 0.0]
        if len(sea) != 1:
            continue
        sx, sz = sea[0] * nx, sea[0] * nz
        n = max(1, round(L))
        for k in range(n):
            t = (k + 0.5) / n
            x, z = x0 + t * (x1 - x0), z0 + t * (z1 - z0)
            if grid.heights(x + sx * 0.3, z + sz * 0.3):
                past.append((x, z, top, 0.0, L / n))
    return {"step": cluster(steps), "over_water": cluster(water), "past_quay": cluster(past)}


def totals(report: dict) -> dict:
    """per area and finding: metres of bad edge (what the baseline ratchets)"""
    return {area: {k: round(sum(s["length"] for s in spots), 1) for k, spots in r.items()} for area, r in report.items()}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--world", type=Path, default=OUT)
    ap.add_argument("--area", action="append", help="only these hero areas")
    ap.add_argument("--json", type=Path, help="write every spot here")
    ap.add_argument("--top", type=int, default=6, help="spots listed per area and finding")
    ap.add_argument("--baseline", action="store_true", help="fail when an area is worse than ground_baseline.json")
    ap.add_argument("--write-baseline", action="store_true")
    ap.add_argument("--publish", action="store_true",
                    help="first run build_hero_publish over --world (the paving the Pages deploy publishes)")
    args = ap.parse_args(argv)
    if args.publish:
        import build_hero_publish
        build_hero_publish.main(args.world)

    heroes = [h for h in json.loads((args.world / "hero.json").read_text())
              if h.get("ground") and (not args.area or h["id"] in args.area)]
    boxes = []
    for h in heroes:
        V, _ = load_mesh(args.world / h["ground"], (h["x"], h["z"]))
        boxes.append((V[:, 0].min(), V[:, 2].min(), V[:, 0].max(), V[:, 2].max()))

    def near(x0, z0, x1, z1):
        return any(x0 <= b[2] + 50 and x1 >= b[0] - 50 and z0 <= b[3] + 50 and z1 >= b[1] - 50 for b in boxes)

    faces = all_faces(args.world, heroes, near)
    ground = terrain(args.world)
    everyone = paving_grid(args.world, json.loads((args.world / "hero.json").read_text()))
    report = {h["id"]: check_area(args.world, h, faces, ground, everyone) for h in heroes}

    names = {"step": "scalini senza faccia", "over_water": "bordi sospesi sul mare", "past_quay": "oltre il bordo banchina"}
    for area, r in report.items():
        tot = totals({area: r})[area]
        print(f"{area}: " + ", ".join(f"{names[k]} {tot[k]} m" for k in names))
        for k in names:
            for s in r[k][:args.top]:
                print(f"    {k:10s} x={s['x']:8.1f} z={s['z']:8.1f} y={s['y']:6.2f}  {s['length']:5.1f} m, "
                      f"fino a {s['dy'] * 100:.0f} cm")
    if args.json:
        args.json.write_text(json.dumps(report, indent=1))
    if args.write_baseline:
        BASELINE.write_text(json.dumps(totals(report), indent=1, sort_keys=True) + "\n")
        print(f"baseline written: {BASELINE}")
    if args.baseline:
        base = json.loads(BASELINE.read_text())
        worse = [(a, k, v, base.get(a, {}).get(k, 0.0)) for a, t in totals(report).items() for k, v in t.items()
                 if v > base.get(a, {}).get(k, 0.0) + 1.0]
        for a, k, v, b in worse:
            print(f"WORSE {a} {k}: {v} m (baseline {b} m)", file=sys.stderr)
        return 1 if worse else 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
