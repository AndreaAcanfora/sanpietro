"""Box hedges around the lawn beds of Piazza Pegli: clipped, about 0.8 m high and 0.6 m thick, on the outer
sides of the beds. Seen in the owner's photos IMG_4199-4205 (December 2026), and as dark bands on the 2022
orthophoto. The beds and hedge runs come from pipeline/heroes/src/piazza_pegli.py.

Run: .venv/bin/python assets/src/pegli_siepi.py -> assets/models/pegli_siepi/
"""
from __future__ import annotations

import math
import random
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent.parent / "pipeline" / "heroes" / "src"))
import numpy as np  # noqa: E402
import trimesh  # noqa: E402
from PIL import Image, ImageDraw, ImageFilter  # noqa: E402
from houses import Builder, mat  # noqa: E402
from porcile import ground, write  # noqa: E402
import piazza_pegli as pp  # noqa: E402

THICK, HIGH, INSET, PIECE = 0.6, 0.8, 0.35, 1.5


def run(bed, side):
    """the hedge's centre line as two (u, v) points"""
    u0, u1, v0, v1 = pp.BEDS[bed]
    return {"u0": ((u0 + INSET, v0 + INSET), (u0 + INSET, v1 - INSET)),
            "u1": ((u1 - INSET, v0 + INSET), (u1 - INSET, v1 - INSET)),
            "v0": ((u0 + INSET, v0 + INSET), (u1 - INSET, v0 + INSET)),
            "v1": ((u0 + INSET, v1 - INSET), (u1 - INSET, v1 - INSET))}[side]


TILE = 0.9      # metres of hedge per texture repeat


def leaves(n=256, seed=3):
    """clipped box foliage: a dark green ground under small leaves of mixed greens and a few dark gaps"""
    rnd = random.Random(seed)
    im = Image.new("RGB", (n, n), (34, 52, 24))
    d = ImageDraw.Draw(im)
    for _ in range(2600):
        x, y, r = rnd.uniform(0, n), rnd.uniform(0, n), rnd.uniform(1.5, 4.0)
        g = rnd.uniform(0.6, 1.25)
        c = (int(52 * g), int(80 * g), int(34 * g)) if rnd.random() > 0.12 else (18, 28, 14)
        for dx in (-n, 0, n):                       # wrap, so the tile repeats seamlessly
            for dy in (-n, 0, n):
                d.ellipse([x + dx - r, y + dy - r * 0.7, x + dx + r, y + dy + r * 0.7], fill=c)
    return im.filter(ImageFilter.GaussianBlur(0.6))


def hedge_box(c, size, d, n):
    """a box with its own vertices per face and UVs in metres / TILE on each face"""
    u = np.array([d[0], 0, d[1]]); w = np.array([n[0], 0, n[1]]); up = np.array([0, 1.0, 0])
    h = np.array(size) / 2
    axes = [(u, h[0]), (up, h[1]), (w, h[2])]
    V, F, UV = [], [], []
    for k in range(3):
        a, ha = axes[k]
        b, hb = axes[(k + 1) % 3]
        e, he = axes[(k + 2) % 3]
        for s in (-1, 1):
            base = len(V)
            corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
            for i, j in corners:
                V.append(np.array(c) + s * ha * a + i * hb * b + j * he * e)
                UV.append((i * hb / TILE, j * he / TILE))
            F += [(base, base + 1, base + 2), (base, base + 2, base + 3)] if s > 0 else \
                 [(base, base + 2, base + 1), (base, base + 3, base + 2)]
    m = trimesh.Trimesh(np.array(V), np.array(F), process=False)
    m.fix_normals()
    m.visual = trimesh.visual.TextureVisuals(uv=np.array(UV))
    return m


def main():
    B = Builder()
    g = B.material("hedge", mat("hedge", (0, 0, 0), 1.0, 0.0, tex=leaves()))
    ox, oz = pp.O
    ends = [pp.at(*e) for bed, side in pp.HEDGES for e in run(bed, side)]
    y0 = min(ground(x, z) for x, z in ends) - 0.05     # the garden falls about 1 m to the north-west
    rnd = random.Random(7)
    collide = []
    for bed, side in pp.HEDGES:
        a, b = run(bed, side)
        A, Bw = pp.at(*a), pp.at(*b)
        L = math.hypot(Bw[0] - A[0], Bw[1] - A[1])
        d = ((Bw[0] - A[0]) / L, (Bw[1] - A[1]) / L)
        n = (-d[1], d[0])
        k = max(1, round(L / PIECE))
        for i in range(k):
            t = (i + 0.5) / k
            X, Z = A[0] + (Bw[0] - A[0]) * t, A[1] + (Bw[1] - A[1]) * t
            gy = ground(X, Z) - y0
            h = HIGH + rnd.uniform(-0.05, 0.05)
            w = THICK + rnd.uniform(-0.04, 0.04)
            B.add(g, hedge_box((X - ox, gy + h / 2 - 0.05, Z - oz), (L / k + 0.04, h + 0.1, w), d, n))
            B.add(g, hedge_box((X - ox, gy + h + 0.03, Z - oz), (L / k + 0.02, 0.06, w - 0.12), d, n))  # rounded top
        gy = ground((A[0] + Bw[0]) / 2, (A[1] + Bw[1]) / 2) - y0
        h2 = THICK / 2
        pts = [(A[0] - ox + s * n[0] * h2, A[1] - oz + s * n[1] * h2) for s in (-1, 1)]
        pts += [(Bw[0] - ox + s * n[0] * h2, Bw[1] - oz + s * n[1] * h2) for s in (1, -1)]
        collide.append({"poly": [[round(p, 2), round(q, 2)] for p, q in pts], "top": round(gy + HIGH, 2)})
    write("pegli_siepi", B, {
        "name": "Piazza Pegli, box hedges around the lawns",
        "x": ox, "z": oz, "y": round(y0, 3), "yaw": 0.0, "collide": collide,
        "sources": [{"photo": "survey:photos by the repository owner, Piazza Pegli, December 2026 (IMG_4199-4205)",
                     "note": "clipped box hedges about 0.8 m high around the lawn beds (height estimated)"},
                    {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "the hedge runs, dark bands on the beds' outer sides"}],
    })


if __name__ == "__main__":
    main()
