"""Models from the 2026-12-09 game-vs-reality audit, built from code at publish time.

le_colonne (assets/models/le_colonne): the two sea stacks off Punta delle Colonne. The
published terrain (LiDAR DTM) has no stacks at all -- the DTM filters them out, so in game
the cliff ended in a low reef (checked by screenshot from the sea, 2026-12-09). One stack
stands about 16 m; the one nearer the shore collapsed in the November 2013 storm and only
its base remains (SardegnaTurismo / SardegnaForeste natural-monument notes, Commons photo
by trolvag). Grey rhyolitic ignimbrite, near-horizontal strata, columnar fractures: rings
with angular noise in three grey-brown bands.

arredi_cavour (removed, December 2026): the seven benches OpenStreetMap maps on the
east promenade / south forecourt of Piazza Carlo Emanuele III (amenity=bench,
backrest=yes), which the game did not have (11 bench assets on the whole island). Geometry
is the library bench_lungomare (owner's photos IMG_4155/4159) recoloured light wood on a
dark frame; positions are the OSM nodes, heights from the published terrain tiles.
The owner had them taken out (December 2026): four stood in the road and on the ferry forecourt, the three of
the spartitraffico by Bar Napoleone are its stone benches (hero piazza_carlo_emanuele). Kept for reference.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh

sys.path.insert(0, str(Path(__file__).resolve().parent))
from houses import Builder, MODELS, hexrgb, mat  # noqa: E402
from library import bench_lungomare  # noqa: E402


def M(B: Builder, name: str, colour: str, rough: float = 0.9, metal: float = 0.0) -> str:
    return B.material(name, mat(name, hexrgb(colour), rough, metal))


def _stack(B: Builder, mats: list[str], cx: float, cz: float, height: float, r_base: float,
           r_top: float, seed: int, lean: float = 0.0):
    """A fractured sea stack: stacked rings, radius noisy by angle and height, flat top."""
    rng = np.random.default_rng(seed)
    seg, rings = 36, max(6, int(height / 0.9))
    phase = rng.uniform(0, 2 * math.pi, 6)
    verts, faces, band_faces = [], [], [[] for _ in mats]
    for j in range(rings + 1):
        t = j / rings
        y = height * t
        r = r_base + (r_top - r_base) * t ** 0.55
        r *= 1.0 + 0.07 * math.sin(t * 14.0 + seed)         # strata ledges
        cxj = cx + lean * t
        for i in range(seg):
            a = 2 * math.pi * i / seg
            # columnar fractures: strong angular ribs that twist slowly with height
            w = 1.0 + sum(0.20 / (k + 1) * math.sin((k + 3) * a + phase[k] + 1.6 * t) for k in range(6))
            w += 0.10 * math.sin(11 * a + phase[0])
            yj = y + (0.55 * math.sin(5 * a + phase[1]) if j == rings else 0.0)   # jagged top
            verts.append((cxj + r * w * math.cos(a), yj, cz + r * w * 0.82 * math.sin(a)))
    for j in range(rings):
        band = int((j / rings) * len(mats) * 4) % len(mats)
        for i in range(seg):
            a, b = j * seg + i, j * seg + (i + 1) % seg
            c, d = a + seg, b + seg
            band_faces[band] += [(a, c, b), (b, c, d)]
    top_c = len(verts)
    verts.append((cx + lean, height + 0.35, cz))
    for i in range(seg):
        a, b = rings * seg + i, rings * seg + (i + 1) % seg
        band_faces[-1].append((a, top_c, b))
    v = np.array(verts, float)
    for band, f in enumerate(band_faces):
        if f:
            B.add(mats[band], trimesh.Trimesh(v, np.array(f), process=False))


def colonne() -> Builder:
    B = Builder()
    mats = [M(B, "colonne_rock_dark", "#5d5a55"), M(B, "colonne_rock", "#7a756c"),
            M(B, "colonne_rock_pale", "#97907f")]
    # origin y is -2 (model.json): heights above the sea = geometry y - 2.
    # the standing stack, further from the shore (south-west), top about 16 m over the sea
    _stack(B, mats, -7.0, 7.0, 18.0, 5.2, 2.9, seed=11, lean=1.2)
    # the collapsed one, nearer the shore (north-east): base only, about 3 m over the sea
    _stack(B, mats, 8.0, -7.0, 5.2, 5.6, 4.4, seed=23, lean=-0.4)
    # remains of other pillars at the waterline, and the reef joining them
    _stack(B, mats, 1.0, 1.0, 2.6, 4.6, 3.8, seed=37)
    _stack(B, mats, -14.0, 13.0, 2.2, 3.2, 2.5, seed=41)
    _stack(B, mats, 14.0, -12.0, 2.4, 3.6, 2.8, seed=53)
    return B


# OSM amenity=bench nodes (backrest=yes), x/z local, ground y from the terrain tiles.
# The north cluster (nodes 14204740403-05, a line on the spartitraffico by Bar Napoleone) is now the stone block
# benches of that island in the hero piazza_carlo_emanuele (the owner's video IMG_4345 shows no backrest); the
# south cluster on the forecourt stays here.
BENCHES = [
    # (x, z, ground y, yaw)  bench_lungomare faces -z; yaw -2.03 faces ESE, -pi/2 faces east
    (3435.4, -550.6, 1.11, -math.pi / 2),  # osm node 5400319913
    (3414.7, -562.8, 0.76, -math.pi / 2),  # osm node 5400319910
    (3439.8, -567.2, 1.12, -math.pi / 2),  # osm node 5400319912
    (3443.0, -582.2, 1.10, -math.pi / 2),  # osm node 5400319911
]
ARREDI_ORIGIN = (3440.0, -620.0, 0.95)   # x, z, y in model.json


def arredi_cavour() -> Builder:
    B = Builder()
    wood = M(B, "bench_wood_light", "#b98d5f", 0.8)
    frame = M(B, "bench_frame_dark", "#3a3d3f", 0.55, 0.4)
    ox, oz, oy = ARREDI_ORIGIN
    for x, z, gy, yaw in BENCHES:
        bench = bench_lungomare()
        R = trimesh.transformations.rotation_matrix(yaw, [0, 1, 0])
        for mat_name, meshes in bench.parts.items():
            target = wood if mat_name == "bench_wood" else frame
            for m in meshes:
                m = m.copy()
                m.apply_transform(R)
                m.apply_translation((x - ox, gy - oy, z - oz))
                B.add(target, m)
    return B


def collide_benches() -> list[dict]:
    """Rotated footprint of each bench (1.9 x 0.7 m) in the model frame, for model.json."""
    ox, oz, _ = ARREDI_ORIGIN
    out = []
    for x, z, _gy, yaw in BENCHES:
        pts = []
        for dx, dz in ((-0.95, -0.35), (0.95, -0.35), (0.95, 0.35), (-0.95, 0.35)):
            c, s = math.cos(yaw), math.sin(yaw)
            pts.append([round(x - ox + dx * c + dz * s, 2), round(z - oz - dx * s + dz * c, 2)])
        out.append({"poly": pts, "top": 0.95})
    return out


def build_glbs() -> list[str]:
    out = []
    for slug, fn in (("le_colonne", colonne),):
        tris = fn().save(MODELS / slug / "model.glb")
        print(f"{slug}: {tris} triangles")
        out.append(slug)
    return out


if __name__ == "__main__":
    build_glbs()
    print(json.dumps(collide_benches()))
