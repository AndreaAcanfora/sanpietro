"""The oval flower bed at the harbour end of Via Garibaldi, as it will be when the works of winter 2026 are over.

In the owner's photo IMG_4316 (December 2026) the bed is a building site: fences, a site cabin, the old curb dug out,
rubble. None of that is modelled. The finished design, as announced, closes the bed with a low masonry wall people
can sit on: here a wall of squared stone blocks 0.45 m high and 0.40 m thick with a light granite cap, the planted
soil inside 10 cm under the cap. The palm (Phoenix) and the fan palms inside it are already trees of the hero area
piazza_carlo_emanuele, so the bed is built around them.

Outline: an ellipse 9.2 x 14.4 m along the axis of the waterfront (the ficus row, about 11 degrees east of north),
centred where the 2022 orthophoto shows the bed, its curb and its trees (the fan palm at its north end and the
Phoenix inside, as in IMG_4316); the paving around is the hero area's.
Assumptions (no drawings of the project were available): height, thickness, stone and cap.

Run: .venv/bin/python assets/src/aiuola_porto.py -> assets/models/aiuola_porto/model.{glb,json}
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import trimesh
from trimesh.visual.material import PBRMaterial

OUT = Path(__file__).resolve().parent.parent / "models" / "aiuola_porto"
CX, CZ = 3408.0, -657.5          # centre, local metres (moved 1 m south 2026-12-14:
#                                  its north tip overlapped the bar's south front tendone)
A, B = 4.6, 7.2                  # semi-axes across and along the waterfront
TURN = math.radians(-11)         # the long axis 11 degrees east of north (yaw of the model)
WALL_H, WALL_T, CAP_T, CAP_OVER = 0.45, 0.40, 0.06, 0.03
BLOCK = 0.75                     # length of a stone block along the wall
N = 72                           # segments around the ellipse


def ellipse(a, b, n=N):
    t = np.linspace(0, 2 * math.pi, n, endpoint=False)
    return np.stack([a * np.cos(t), b * np.sin(t)], 1)


def ring_band(outer, inner, y0, y1):
    """closed band between two rings (same count) from y0 to y1: outer face, inner face, top"""
    n = len(outer)
    V, F = [], []
    for ring in (outer, inner):
        for y in (y0, y1):
            V += [(x, y, z) for x, z in ring]
    V = np.array(V, float)
    o0, o1, i0, i1 = 0, n, 2 * n, 3 * n
    for k in range(n):
        j = (k + 1) % n
        F += [(o0 + k, o0 + j, o1 + j), (o0 + k, o1 + j, o1 + k)]          # outer wall
        F += [(i0 + k, i1 + j, i0 + j), (i0 + k, i1 + k, i1 + j)]          # inner wall
        F += [(o1 + k, o1 + j, i1 + j), (o1 + k, i1 + j, i1 + k)]          # top
    me = trimesh.Trimesh(V, np.array(F), process=False)
    me.fix_normals()
    return me


def main():
    outer = ellipse(A, B)
    inner = ellipse(A - WALL_T, B - WALL_T)
    # the stone wall in blocks: cut the band where the running length passes a block length (1 cm joints)
    per = np.r_[0, np.cumsum(np.linalg.norm(np.roll(outer, -1, 0) - outer, axis=1))]
    blocks = []
    start = 0
    for k in range(1, N + 1):
        if per[k] - per[start] >= BLOCK or k == N:
            idx = [i % N for i in range(start, k + 1)]
            o, ii = outer[idx], inner[idx]
            # open band for this block (no wrap): build as a small closed solid
            n = len(idx)
            V, F = [], []
            for ring in (o, ii):
                for y in (0.0, WALL_H):
                    V += [(x, y, z) for x, z in ring]
            V = np.array(V)
            o0, o1, i0, i1 = 0, n, 2 * n, 3 * n
            for a in range(n - 1):
                b = a + 1
                F += [(o0 + a, o0 + b, o1 + b), (o0 + a, o1 + b, o1 + a), (i0 + a, i1 + b, i0 + b), (i0 + a, i1 + a, i1 + b),
                      (o1 + a, o1 + b, i1 + b), (o1 + a, i1 + b, i1 + a)]
            F += [(o0, o1, i1), (o0, i1, i0), (o0 + n - 1, i0 + n - 1, i1 + n - 1), (o0 + n - 1, i1 + n - 1, o1 + n - 1)]
            me = trimesh.Trimesh(V, np.array(F), process=False)
            # 1 cm joint: shrink the block a little along the wall
            c = me.vertices.mean(0)
            me.vertices = c + (me.vertices - c) * np.array([1, 1, 1]) * 0.995
            me.fix_normals()
            blocks.append(me)
            start = k
    cap = ring_band(ellipse(A + CAP_OVER, B + CAP_OVER), ellipse(A - WALL_T - CAP_OVER, B - WALL_T - CAP_OVER),
                    WALL_H, WALL_H + CAP_T)
    v2 = ellipse(A - WALL_T, B - WALL_T)
    soil = trimesh.Trimesh(np.array([(x, WALL_H - 0.04, z) for x, z in v2] + [(0, WALL_H - 0.04, 0)]),
                           np.array([(N, (k + 1) % N, k) for k in range(N)]), process=False)
    if soil.face_normals[:, 1].mean() < 0:
        soil.invert()
    mats = {
        "stone": PBRMaterial(name="stone_blocks", baseColorFactor=[176, 168, 156, 255], roughnessFactor=0.9, metallicFactor=0.0),
        "cap": PBRMaterial(name="granite_cap", baseColorFactor=[214, 210, 202, 255], roughnessFactor=0.6, metallicFactor=0.0),
        "soil": PBRMaterial(name="soil_planted", baseColorFactor=[92, 104, 58, 255], roughnessFactor=0.95, metallicFactor=0.0),
    }
    scene = trimesh.Scene()
    for name, me in (("stone", trimesh.util.concatenate(blocks)), ("cap", cap), ("soil", soil)):
        me.visual = trimesh.visual.TextureVisuals(uv=np.zeros((len(me.vertices), 2)), material=mats[name])
        scene.add_geometry(me, geom_name=name)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "model.glb").write_bytes(scene.export(file_type="glb"))
    ring = [[round(float(x), 2), round(float(z), 2)] for x, z in ellipse(A + CAP_OVER, B + CAP_OVER, 24)]
    meta = {
        "name": "Oval flower bed at the harbour, with its seating wall (finished state)",
        "x": CX, "z": CZ, "yaw": round(TURN, 4),
        "collide": [{"poly": ring, "top": round(WALL_H + CAP_T, 2)}],
        "license": "CC BY-SA 4.0", "author": "Francesco",
        "sources": [
            {"photo": "survey:photos by the repository owner, Via Garibaldi and the harbour, December 2026 (IMG_4316)",
             "note": "the bed during the works (fences, cabin, dug-out curb: not modelled); palms and trees inside"},
            {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "outline and position of the bed, axis of the waterfront"},
        ],
    }
    (OUT / "model.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    print("aiuola_porto", sum(len(g.faces) for g in scene.geometry.values()), "triangles")


if __name__ == "__main__":
    main()
