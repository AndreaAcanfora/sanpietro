"""Dietro i Forni: the seafront square with the three stone steles, the iron barriers at its entrance and the railing
along the sea. From the owner's photos IMG_4210-4214 (dietro-i-forni/, December 2026) and the 2022 orthophoto.

- Steles: travertine shafts with horizontal joints and a floodlight on top, on square plinths. A (the nearest to the
  road) is seen close in IMG_4212: plinth about 3.2 m square and 0.55 m high, shaft about 0.75 x 0.55 m and 3.8 m
  above it. B and C stand further south along the railing on lower plinths (IMG_4212 far, IMG_4213 close to C).
  Positions: the plinth of A and the tops of B and C on the orthophoto (the shafts' shadows).
- Barriers: three cast-iron barriers with an X between two rails and ball finials, 1.45 m wide and 1.0 m high,
  separating the road from the square (IMG_4211, IMG_4210); the row is placed from the camera of IMG_4211 (GPS
  error 6 m), so its position is the least certain part here.
- Railing: posts every 1.6 m with five horizontal bars, 1.0 m above a 0.3 m curb, along the edge seen on the
  orthophoto, following the ground.

Run: .venv/bin/python assets/src/forni.py -> assets/models/forni_{stele_a,stele_b,stele_c,barriere,ringhiera}/
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from houses import Builder, MODELS, ROOT, hexrgb, mat  # noqa: E402

sys.path.insert(0, str(ROOT / "pipeline"))

SRC_PHOTOS = "survey:photos by the repository owner, Dietro i Forni, December 2026"
ORTHO = {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "positions on the 10 cm orthophoto"}
LIDAR = {"photo": "lidar:Regione Sardegna 2008, DTM 1 m", "note": "ground heights"}

# (name, centre x, z, plinth w, d, h, shaft w, d, h, yaw, photos, confidence)
STELES = [
    ("a", 3922.3, 107.1, 3.2, 3.0, 0.55, 0.75, 0.55, 3.8, 0.0, "IMG_4211, IMG_4212 (close)",
     "position medium (plinth on the orthophoto); size medium (from the photo, no measurements)"),
    ("b", 3929.3, 119.4, 2.6, 2.0, 0.35, 0.6, 0.5, 3.9, 0.0, "IMG_4211, IMG_4212 (far)",
     "position medium-low (shadow on the orthophoto, bearing from IMG_4212); size low (far)"),
    ("c", 3933.2, 135.6, 2.6, 2.0, 0.35, 0.6, 0.5, 3.9, 0.0, "IMG_4212 (far), IMG_4213 (close)",
     "position medium-low; size medium (IMG_4213, a person beside it for scale)"),
]
BARRIERS = dict(x=3920.25, z=92.65, heading=73.0, n=3, w=1.45, h=1.0, gap=1.2)
RAILING = [(3924.0, 91.2), (3924.8, 96.5), (3925.3, 102.4), (3925.4, 107.4), None,
           (3928.6, 115.6), (3934.2, 122.9), (3934.9, 123.6), (3934.9, 135.5)]


def write(slug, B: Builder, meta):
    tris = B.save(MODELS / slug / "model.glb")
    meta.setdefault("license", "CC BY-SA 4.0")
    meta.setdefault("author", "Francesco")
    (MODELS / slug / "model.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    print(slug, tris, "triangles")


def stele(name, x, z, pw, pd, ph, sw, sd, sh, yaw, photos, conf):
    B = Builder()
    stone = B.material("travertine", mat("travertine", hexrgb("#e6e0d2"), 0.8))
    joint = B.material("joint", mat("joint", hexrgb("#b8b0a0"), 0.9))
    steel = B.material("lamp_steel", mat("lamp_steel", hexrgb("#2c2e30"), 0.5, 0.5))
    u, n = (1.0, 0.0), (0.0, 1.0)
    B.box(stone, (0, (ph - 0.5) / 2, 0), (pw, ph + 0.5, pd), u, n)                  # 50 cm into the ground (slope)
    B.box(joint, (0, ph * 0.45, pd / 2 + 0.002), (pw * 0.7, 0.02, 0.004), u, n)     # the groove on its face
    B.box(stone, (0, ph + sh / 2, 0), (sw, sh, sd), u, n)
    for k in range(1, int(sh / 0.45)):
        y = ph + k * 0.45
        B.box(joint, (0, y, 0), (sw + 0.006, 0.012, sd + 0.006), u, n)
    for dx in (-0.18, 0.18):                                                        # two floodlights on top
        B.box(steel, (dx, ph + sh + 0.08, 0), (0.2, 0.05, 0.16), u, n)
        B.box(steel, (dx, ph + sh + 0.03, 0), (0.03, 0.06, 0.03), u, n)
    write(f"forni_stele_{name}", B, {
        "name": f"Dietro i Forni, stone stele {name.upper()}", "x": x, "z": z, "yaw": yaw,
        "collide": [{"box": [-pw / 2, -pd / 2, pw / 2, pd / 2], "top": ph},
                    {"box": [-sw / 2, -sd / 2, sw / 2, sd / 2], "top": round(ph + sh, 2)}],
        "sources": [{"photo": SRC_PHOTOS + f" ({photos})", "note": "shape, proportions, joints, floodlights; " + conf},
                    ORTHO],
    })


def barriers():
    """The row in its own frame (s along the row, metres), turned onto the ground with the row's heading."""
    import trimesh
    b = BARRIERS
    B = Builder()
    iron = B.material("cast_iron", mat("cast_iron", hexrgb("#26282a"), 0.5, 0.5))
    hd = math.radians(b["heading"])
    u = (math.sin(hd), -math.cos(hd))                       # along the row (x east, z south)
    n = (-u[1], u[0])
    span = b["n"] * b["w"] + (b["n"] - 1) * b["gap"]
    P = lambda s, y: (u[0] * s, y, u[1] * s)                # noqa: E731
    collide = []
    for k in range(b["n"]):
        s0 = -span / 2 + k * (b["w"] + b["gap"])
        s1 = s0 + b["w"]
        for s in (s0, s1):                                   # posts with ball finials, 10 cm into the ground
            B.box(iron, P(s, (b["h"] - 0.1) / 2), (0.06, b["h"] + 0.1, 0.06), u, n)
            B.box(iron, P(s, b["h"] + 0.04), (0.09, 0.09, 0.09), u, n)
        for y in (0.12, b["h"] - 0.08):                      # two rails
            B.box(iron, P((s0 + s1) / 2, y), (s1 - s0, 0.035, 0.025), u, n)
        ya, yb = 0.14, b["h"] - 0.1                          # the X between the rails
        L = math.hypot(s1 - s0, yb - ya)
        for sign in (1, -1):
            m = trimesh.creation.box((L, 0.025, 0.02))
            m.apply_transform(trimesh.transformations.rotation_matrix(sign * math.atan2(yb - ya, s1 - s0), (0, 0, 1)))
            m.apply_transform(trimesh.transformations.rotation_matrix(-math.atan2(u[1], u[0]), (0, 1, 0)))
            m.apply_translation(P((s0 + s1) / 2, (ya + yb) / 2))
            B.add(iron, m)
        q = lambda s, d: [round(u[0] * s + n[0] * d, 2), round(u[1] * s + n[1] * d, 2)]  # noqa: E731
        collide.append({"poly": [q(s0, -0.05), q(s1, -0.05), q(s1, 0.05), q(s0, 0.05)], "top": b["h"]})
    write("forni_barriere", B, {
        "name": "Dietro i Forni, iron barriers at the entrance of the square", "x": b["x"], "z": b["z"], "yaw": 0.0,
        "collide": collide,
        "sources": [{"photo": SRC_PHOTOS + " (IMG_4211 front, IMG_4210)",
                     "note": "three barriers, X pattern, ball finials, sizes from the photo; position from the camera "
                             "of IMG_4211 (GPS error 6 m): low confidence"}, LIDAR],
    })


def railing():
    from build_models import ground_fn
    g = ground_fn()
    runs, cur = [], []
    for p in RAILING:
        if p is None:
            runs.append(cur)
            cur = []
        else:
            cur.append(p)
    runs.append(cur)
    ox, oz = RAILING[0]
    B = Builder()
    steel = B.material("galvanised", mat("galvanised", hexrgb("#8c9092"), 0.45, 0.6))
    curb = B.material("concrete", mat("concrete", hexrgb("#c9c4b8"), 0.9))
    collide = []
    for run in runs:
        pts = []                                             # posts every 1.6 m along the run
        for (ax, az), (bx, bz) in zip(run[:-1], run[1:]):
            L = math.hypot(bx - ax, bz - az)
            k = max(1, round(L / 1.6))
            pts += [(ax + (bx - ax) * i / k, az + (bz - az) * i / k) for i in range(k)]
        pts.append(run[-1])
        H = [g(x, z) for x, z in pts]
        for (ax, az), (bx, bz), ha, hb in zip(pts[:-1], pts[1:], H[:-1], H[1:]):
            L = math.hypot(bx - ax, bz - az)
            u = ((bx - ax) / L, (bz - az) / L)
            n = (-u[1], u[0])
            cx, cz = (ax + bx) / 2 - ox, (az + bz) / 2 - oz
            hm = (ha + hb) / 2
            B.box(curb, (cx, hm + 0.3 / 2 - 0.15, cz), (L + 0.02, 0.6, 0.3), u, n)
            for y in np.linspace(0.42, 1.25, 5):
                B.box(steel, (cx, hm + y, cz), (L, 0.016, 0.016), u, n)
            B.box(steel, (ax - ox, ha + 0.3 + 0.5, az - oz), (0.045, 1.0, 0.045), u, n)
            B.box(steel, (ax - ox + n[0] * 0.08, ha + 1.31, az - oz + n[1] * 0.08), (0.045, 0.04, 0.2), u, n)
            collide.append({"poly": [[round(ax - ox - n[0] * 0.15, 2), round(az - oz - n[1] * 0.15, 2)],
                                     [round(bx - ox - n[0] * 0.15, 2), round(bz - oz - n[1] * 0.15, 2)],
                                     [round(bx - ox + n[0] * 0.15, 2), round(bz - oz + n[1] * 0.15, 2)],
                                     [round(ax - ox + n[0] * 0.15, 2), round(az - oz + n[1] * 0.15, 2)]],
                            "top": round(hm + 1.3, 2)})
        B.box(steel, (pts[-1][0] - ox, H[-1] + 0.8, pts[-1][1] - oz), (0.045, 1.0, 0.045), (1, 0), (0, 1))
    write("forni_ringhiera", B, {
        "name": "Dietro i Forni, railing along the sea", "x": ox, "z": oz, "yaw": 0.0, "y": 0.0,
        "collide": collide,
        "sources": [{"photo": SRC_PHOTOS + " (IMG_4210-4213)", "note": "posts with bent tops, five bars, low curb"},
                    {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "the line of the railing"}, LIDAR],
    })


def main():
    for s in STELES:
        stele(*s)
    barriers()
    railing()


if __name__ == "__main__":
    main()
