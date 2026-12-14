"""Measure the levels of Corso Cavour north (Via Caprera to Ristorante 035) for assets/src/cavour_nord.py.

Writes assets/src/cavour_nord_levels.json, which the generator reads: the generator runs at publish time on the
Pages runner, which has the published world but not the raw LiDAR, so the measured numbers are committed.

For every 1 m along the kerb (the east edge of the DBGT pedestrian area AC_PED_76, see cavour_nord.KERB_RUNS):

- `walk`: the pavement level, from the 2008 regional LiDAR DTM at 1 m (sheet 563080_04, Regione Sardegna),
  2-3 m inside the kerb, smoothed over 9 m (the DTM cell is 1 m, so a single sample next to the kerb mixes the
  step into it);
- `road`: the top of the carriageway as the game draws it: the published lungomare hero ground mesh (asphalt,
  draped on the terrain), 0.5 m out from the kerb; the kerb and the band must meet it, not the DTM under it;
- `asphalt`: the same mesh at 0.5, 1.5, ... 16.5 m out from the kerb, where the road markings are draped;
- `rise_dtm`: walk minus the DTM 2 m out in the road, the measured kerb height (two steps where it is high);
- `east`: how far out the asphalt reaches (the ground mask of the published world, R = asphalt), where the angled
  parking bays on the harbour side end.

And the LiDAR trees the published world draws on the pavement (client/public/world/trees), in the run's frame:
the generator rebuilds each of them and hides the generic one.

Needs data/raw/lidar/dtm/563080_04_WGS.ASC (`python pipeline/fetch.py` or the sheet's ZIP from the regional
download) and the published world (`make world-release`).

    python assets/src/cavour_nord_measure.py
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
import cavour_nord as C  # noqa: E402

DTM = ROOT / "data" / "raw" / "lidar" / "dtm" / "563080_04_WGS.ASC"
WORLD = ROOT / "client" / "public" / "world"
ORIGIN = (436750.0, 4332500.0)   # pipeline/common.py
OFFSETS = [0.5 + k for k in range(17)]


class Dtm:
    def __init__(self, path=DTM):
        head = {}
        with open(path) as f:
            for _ in range(6):
                k, v = f.readline().split()
                head[k.upper()] = float(v)
        self.h = head
        self.a = np.loadtxt(path, skiprows=6)
        self.a[self.a == head["NODATA_VALUE"]] = np.nan

    def __call__(self, x, z):
        """bilinear height at local (x, z)"""
        e, n = ORIGIN[0] + x, ORIGIN[1] - z
        c = e - self.h["XLLCENTER"]
        r = (self.a.shape[0] - 1) - (n - self.h["YLLCENTER"])
        c0, r0 = int(math.floor(c)), int(math.floor(r))
        fc, fr = c - c0, r - r0
        q = self.a[r0:r0 + 2, c0:c0 + 2]
        return float(q[0, 0] * (1 - fc) * (1 - fr) + q[0, 1] * fc * (1 - fr) + q[1, 0] * (1 - fc) * fr + q[1, 1] * fc * fr)


class HeroGround:
    """Top of the published hero ground meshes (lungomare, piazza_carlo_emanuele) at a point: the highest triangle
    above it, found through a 2 m bucket grid of the triangles' footprints."""

    def __init__(self):
        heroes = {h["id"]: h for h in json.loads((WORLD / "hero.json").read_text())}
        tris = []
        for hid in ("lungomare", "piazza_carlo_emanuele"):
            m = trimesh.load(WORLD / "hero" / f"{hid}_ground.glb", force="scene").to_geometry()
            m.apply_translation((heroes[hid]["x"], 0, heroes[hid]["z"]))
            tris.append(m.triangles)
        self.t = np.concatenate(tris)
        self.grid = {}
        lo = np.floor(self.t[:, :, [0, 2]].min(axis=1) / 2).astype(int)
        hi = np.floor(self.t[:, :, [0, 2]].max(axis=1) / 2).astype(int)
        for i, (a, b) in enumerate(zip(lo, hi)):
            for gx in range(a[0], b[0] + 1):
                for gz in range(a[1], b[1] + 1):
                    self.grid.setdefault((gx, gz), []).append(i)

    def __call__(self, x, z):
        best = None
        for i in self.grid.get((int(math.floor(x / 2)), int(math.floor(z / 2))), []):
            (ax, ay, az), (bx, by, bz), (cx, cy, cz) = self.t[i]
            d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz)
            if abs(d) < 1e-12:
                continue
            l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d
            l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d
            l3 = 1 - l1 - l2
            if min(l1, l2, l3) < -1e-6:
                continue
            y = l1 * ay + l2 * by + l3 * cy
            best = y if best is None else max(best, y)
        return best


class Mask:
    """the asphalt layer of the published ground masks: 512 px per 250 m tile, R = asphalt"""

    def __init__(self):
        from PIL import Image
        self.Image, self.tiles = Image, {}

    def __call__(self, x, z):
        ix, iy = math.floor(x / 250), math.floor(-z / 250)
        if (ix, iy) not in self.tiles:
            self.tiles[ix, iy] = np.asarray(self.Image.open(WORLD / "masks" / f"{ix}_{iy}.png"))
        a = self.tiles[ix, iy]
        col = int((x - ix * 250) * 512 / 250)
        row = int((250 - (-z - iy * 250)) * 512 / 250)
        return a[min(row, 511), min(col, 511), 0] > 128


def lidar_trees():
    import glob
    import struct
    out = []
    for f in glob.glob(str(WORLD / "trees" / "*.bin")):
        cx, cy = map(int, Path(f).stem.split("_"))
        b = Path(f).read_bytes()
        n = struct.unpack("<I", b[:4])[0]
        a = np.frombuffer(b, np.int16, n * 5, 4).reshape(n, 5) / 10
        for i in range(n):
            out.append((cx * 1000.0 + a[i, 0], -cy * 1000.0 + a[i, 1], a[i, 3], a[i, 4]))
    return out


def smooth(v, w=9):
    v = np.asarray(v, float)
    k = np.ones(w) / w
    pad = np.pad(v, w // 2, mode="edge")
    return np.convolve(pad, k, mode="valid")


def main():
    dtm, hero, mask = Dtm(), HeroGround(), Mask()
    trees = lidar_trees()
    out = {"source": "LiDAR DTM 1 m 2008 sheet 563080_04 (Regione Sardegna); published lungomare hero ground",
           "offsets": OFFSETS, "runs": []}
    for run in C.KERB_RUNS:
        s_len = C.run_length(run)
        rows = []
        for s in np.arange(0.0, s_len + 0.001, 1.0):
            (x, z), (tx, tz) = C.at(run, float(s))
            nx, nz = -tz, tx                       # towards the road
            recess = C.depths(run, float(s))[0]     # past the ramp's recess, on the pavement itself
            walk = np.nanmean([dtm(x - nx * (recess + d), z - nz * (recess + d)) for d in (2.0, 2.5, 3.0)])
            road_dtm = dtm(x + nx * 2.0, z + nz * 2.0)
            asphalt = [hero(x + nx * d, z + nz * d) for d in OFFSETS]
            asphalt = [a if a is not None else road_dtm for a in asphalt]
            # the asphalt's far edge: the first metre past 6 m where the mask has no asphalt for 2 m
            east = next((d for d in np.arange(6.0, 30.0, 0.5)
                         if not mask(x + nx * d, z + nz * d) and not mask(x + nx * (d + 2), z + nz * (d + 2))), 30.0)
            rows.append((float(s), walk, asphalt[0], road_dtm, asphalt, float(east)))
        walk_s = smooth([r[1] for r in rows])
        road_s = smooth([r[2] for r in rows], 5)
        east_s = smooth([r[5] for r in rows], 15)
        poly = C.run_polygon(run)
        mine = []
        for x, z, h, r in trees:
            if poly.buffer(0.5).contains(C.Point(x, z)):
                s_, u_ = C.to_run(run, x, z)
                mine.append({"s": round(s_, 2), "u": round(u_, 2), "h": round(h, 1), "r": round(r, 1)})
        out["runs"].append({"levels": [{"s": r[0], "walk": round(float(w), 3), "road": round(float(rd), 3),
                                        "rise_dtm": round(float(w - r[3]), 3), "east": round(float(e), 1),
                                        "asphalt": [round(float(a), 3) for a in r[4]]}
                                       for r, w, rd, e in zip(rows, walk_s, road_s, east_s)],
                            "trees": sorted(mine, key=lambda t: t["s"])})
    (Path(__file__).resolve().parent / "cavour_nord_levels.json").write_text(json.dumps(out, indent=0) + "\n")
    for run in out["runs"]:
        for r in run["levels"][::6]:
            print(r["s"], r["walk"], r["road"], r["rise_dtm"], r["east"])
        print(len(run["trees"]), "trees")


if __name__ == "__main__":
    main()
