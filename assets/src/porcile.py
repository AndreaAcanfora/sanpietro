"""Via Porcile and Via Solferino: the street lanterns (lit at night) and the street furniture, from the owner's photos
IMG_4236-4268 (archiotto-via-portcile-via-garibaldi/, 7 December 2026), the 2008 LiDAR ground (DTM 1 m) and the
house fronts of assets/src/houses/{porcile,solferino,archiotto}.json.

- lampioni_porcile: the wall lanterns of the area, Carloforte's black lantern (a tapering glass box under a flared
  hat) standing on a scrolled cast-iron arm (IMG_4249, 4250, 4252, 4258, 4260, 4262, 4266, 4268; the two of the
  Archiotto, IMG_4237, 4240). Their glass is the material `lamp_light`: the client makes it glow at night and puts
  a warm point light at each `lights` point; `clear_lamps` removes the generic street lamps (5 m poles in the
  middle of these 4-5 m lanes, not real) around the area.
- via_porcile_arredi: the white stair of the mint house (IMG_4254), the red awning of the orange corner house
  (IMG_4259, 4260, 4263), signs and bollards (IMG_4259, 4265, 4267), and the blue plastic chair and the potted
  plant outside the shop at Via Solferino 8 (owner's video, 9 December 2026), which are masked out of the
  palazzo's facade texture. The stair is walkable (one platform per step).
  The yellow house's masonry stair, with its gate, is in assets/src/porcile43.py (via_porcile_43_dettagli).

Run: .venv/bin/python assets/src/porcile.py -> assets/models/{lampioni_porcile,via_porcile_arredi}/model.{glb,json}
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh

sys.path.insert(0, str(Path(__file__).resolve().parent))
from houses import ROOT, Builder, MODELS, hexrgb, mat  # noqa: E402
from library import spline, tube, volute  # noqa: E402
import archiotto  # noqa: E402

SRC = "survey:photos by the repository owner, Via Porcile, Via Solferino and the Archiotto, 7 December 2026"
DTM = {"photo": "lidar:Regione Sardegna 2008, DSM and DTM 1 m", "note": "ground of the streets"}
IRON = "#232426"



def ycyl(**kw):
    """trimesh's cylinder stands on the z axis: this one stands upright (y up, as in the game)"""
    c = trimesh.creation.cylinder(**kw)
    c.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, (1, 0, 0)))
    return c

def ground(X, Z):
    """the street, or the Archiotto's steps where they are"""
    return archiotto.ground(X, Z)


def write(slug, B, meta):
    (MODELS / slug).mkdir(parents=True, exist_ok=True)
    tris = B.save(MODELS / slug / "model.glb")
    meta.update({"license": "CC BY-SA 4.0", "author": "Francesco"})
    (MODELS / slug / "model.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    print(slug, tris, "triangles")


def M(B, name, rgb, rough=0.85, metal=0.0):
    return B.material(name, mat(name, hexrgb(rgb), rough, metal))


def frustum(b, t, y0, y1):
    """square frustum: side b at y0, side t at y1"""
    v = [(sx * b / 2, y0, sz * b / 2) for sx in (-1, 1) for sz in (-1, 1)] + \
        [(sx * t / 2, y1, sz * t / 2) for sx in (-1, 1) for sz in (-1, 1)]
    return trimesh.convex.convex_hull(np.array(v))


def rot_y(mesh, a):
    return mesh.apply_transform(trimesh.transformations.rotation_matrix(a, (0, 1, 0)))


# ----------------------------------------------------------------------------------------------- the lantern

ARM = 0.72           # from the wall to the lantern's axis
GLASS_C = (0.0, 0.42, ARM)   # centre of the glass, from the arm's fixing point


def lantern():
    """Carloforte's wall lantern, built at the wall's fixing point of the arm (y up, +z out of the wall).
    Returns (iron meshes, glass meshes)."""
    iron, glass = [], []
    iron.append(trimesh.creation.box((0.09, 0.5, 0.03)).apply_translation((0, -0.17, 0.015)))      # wall plate
    iron.append(tube([(0, 0, 0.02), (0, 0.02, ARM)], 0.017, 6))                                     # the arm
    brace = spline([(0, -0.40, 0.03), (0, -0.30, 0.22), (0, -0.12, 0.42), (0, -0.02, 0.6)], 14)   # the brace below
    iron.append(tube(brace, 0.013, 5))
    for cz, cy, r in ((0.17, -0.13, 0.085), (0.38, -0.06, 0.06)):                                  # two scrolls
        pts = [(0, y, x) for x, y, _ in volute(cz, cy, r, 1.3, math.pi / 2, 1, 24)]
        iron.append(tube(pts, 0.008, 4))
    iron.append(tube([(0, 0.0, ARM), (0, 0.14, ARM)], 0.022, 8))                                  # post and collar
    iron.append(frustum(0.06, 0.15, 0.12, 0.22).apply_translation((0, 0, ARM)))                    # foot of the box
    glass.append(frustum(0.15, 0.29, 0.22, 0.60).apply_translation((0, 0, ARM)))                   # the glass
    for sx in (-1, 1):                                                                              # corner posts
        for sz in (-1, 1):
            iron.append(tube([(sx * 0.077, 0.22, ARM + sz * 0.077), (sx * 0.147, 0.60, ARM + sz * 0.147)], 0.008, 4))
    iron.append(frustum(0.33, 0.33, 0.60, 0.63).apply_translation((0, 0, ARM)))                    # top ring
    iron.append(frustum(0.40, 0.07, 0.63, 0.80).apply_translation((0, 0, ARM)))                    # the hat
    iron.append(trimesh.creation.icosphere(1, 0.035).apply_translation((0, 0.84, ARM)))            # finial
    return iron, glass


# (x, z) on the wall, the direction out of the wall, height of the arm above the street, photos
LANTERNS = [
    ((3311.6, -714.05), (0.0, 1.0), 4.5, "between Via Porcile 45 and the yellow house, IMG_4249, 4250"),
    ((3320.59, -703.75), (0.993, 0.12), 4.5, "pink palazzo, Via Solferino, IMG_4259, 4261, 4262"),
    ((3319.81, -697.29), (0.993, 0.12), 4.8, "south end of the pink palazzo, IMG_4266, 4268"),
    ((3326.57, -709.15), (-0.993, -0.12), 5.0, "corner of Via Porcile and Via Solferino, IMG_4260"),
    ((3332.1, -709.5), (0.0, -1.0), 5.2, "orange house on Via Porcile, by no. 54, IMG_4251, 4252"),
    ((3315.21, -692.6), (0.75, -0.66), 4.6, "yellow corner of Via San Martino, IMG_4266"),
    ((3348.6, -715.3), (0.0, 1.0), 4.4, "pink house with the stone ground floor, Via Porcile, IMG_4258"),
    ((3328.01, -723.76), (-0.4509, -0.8926), 3.5, "the Archiotto, corner of the grey-green house, IMG_4240, 4241"),
    ((3325.68, -730.97), (math.sin(archiotto.UP.yaw - math.pi / 2), math.cos(archiotto.UP.yaw - math.pi / 2)), 3.9,
     "the Archiotto, upper flight, IMG_4237"),
]


# Via Garibaldi (and the east end of Via Porcile): wall lanterns where the photos show them, on the house fronts
# of the DBGT/LiDAR outlines (south side z -681.5 at x 3323 to -679.5 at x 3401.5; north side -687.2 at x 3341.8
# to -685.5 at x 3400.9). The street has no lamp posts: the generic ones (every 28 m down the middle of Via
# Garibaldi and Via Porcile east) are cleared within 72 m of the model's origin.
def _south(x):
    return round(-681.5 + (x - 3323.0) * 2.0 / 78.5, 2)


def _north(x):
    return round(-687.2 + (x - 3341.8) * 1.7 / 59.1, 2)


LANTERNS_GARIBALDI = [
    ((3332.8, _south(3332.8)), (0.025, -1.0), 4.0, "blue house, Via Garibaldi 38, IMG_4283"),
    ((3371.0, _south(3371.0)), (0.025, -1.0), 4.6, "red palazzo with pilasters, IMG_4323, 4324"),
    ((3398.0, _south(3398.0)), (0.025, -1.0), 4.8, "orange building by the harbour, IMG_4317"),
    ((3353.0, _north(3353.0)), (0.029, 1.0), 4.6, "orange house with the grey stone ground floor, IMG_4294-4296"),
    ((3383.5, _north(3383.5)), (0.029, 1.0), 4.4, "pink palazzo, civic 13, IMG_4301, 4302"),
    ((3321.25, -678.0), (-1.0, 0.0), 4.6, "red house at the corner of the lane south of Via Garibaldi, IMG_4275"),
]


def lanterns(slug="lampioni_porcile", origin=(3326.0, -716.0), items=LANTERNS, clear=33,
             name="Street lanterns of Via Porcile, Via Solferino and the Archiotto (lit at night)",
             photos="IMG_4237, 4240, 4249-4252, 4258-4262, 4266, 4268", src=SRC):
    B = Builder()
    iron = M(B, "iron", IRON, 0.5, 0.5)
    glass = B.material("lamp_light", mat("lamp_light", hexrgb("#d8d4c4"), 0.25, 0.0))
    OX, OZ = origin
    y0 = ground(OX, OZ)
    lights = []
    for (X, Z), (dx, dz), h, _ in items:
        k = math.hypot(dx, dz)
        dx, dz = dx / k, dz / k
        a = math.atan2(dx, dz)
        y = ground(X, Z) + h - y0
        it, gl = lantern()
        for m in it:
            B.add(iron, rot_y(m, a).apply_translation((X - OX, y, Z - OZ)))
        for m in gl:
            B.add(glass, rot_y(m, a).apply_translation((X - OX, y, Z - OZ)))
        lights.append([round(X - OX + dx * GLASS_C[2], 2), round(y + GLASS_C[1], 2), round(Z - OZ + dz * GLASS_C[2], 2)])
    write(slug, B, {
        "name": name,
        "x": OX, "z": OZ, "y": round(y0, 3), "yaw": 0.0, "lights": lights, "clear_lamps": clear,
        "sources": [
            {"photo": src + f" ({photos})", "note": f"{len(items)} wall lanterns: the "
             "black lantern (glass box widening upwards, flared hat, finial) standing on a scrolled arm about 0.7 m "
             "from the wall, as photographed; positions on the house fronts from the photos (about 0.5 m on Via "
             "Porcile, 2 m on Via Garibaldi, where the photos are wider), heights against the floors (about 0.3 m). "
             + "; ".join(n for *_, n in items)},
            DTM],
    })


# ----------------------------------------------------------------------------------------------- street furniture

class Local:
    def __init__(self, ox, oz, y0):
        self.ox, self.oz, self.y0 = ox, oz, y0

    def p(self, X, Z, h=0.0):
        """local point of world (X, Z) at h above that point's ground"""
        return (X - self.ox, ground(X, Z) - self.y0 + h, Z - self.oz)


def box_at(B, name, L, X, Z, w, d, h0, h1, u):
    """box centred on world (X, Z): w along u (unit, ground plane), d across it, from h0 to h1 above the ground at X, Z
    (heights relative to the ground of (X, Z))"""
    n = (-u[1], u[0])
    x, y, z = L.p(X, Z)
    B.box(name, (x, y + (h0 + h1) / 2, z), (w, h1 - h0, d), u, n)


def furniture():
    B = Builder()
    OX, OZ = 3326.0, -708.0
    L = Local(OX, OZ, 2.0)          # below the lowest street of the area: platform heights stay positive
    plaster, base, white, iron = M(B, "plaster", "#d9c6a3", 0.9), M(B, "stone_base", "#5d5853", 0.95), \
        M(B, "limewash", "#eeece6", 0.9), M(B, "iron", IRON, 0.6, 0.4)
    red, grey = M(B, "awning", "#b5473a", 0.8), M(B, "pole", "#7a7f84", 0.5, 0.5)
    collide = []

    def floor(X0, Z0, X1, Z1, h):
        x0, z0, x1, z1 = min(X0, X1) - OX, min(Z0, Z1) - OZ, max(X0, X1) - OX, max(Z0, Z1) - OZ
        collide.append({"floor": [round(x0, 2), round(z0, 2), round(x1, 2), round(z1, 2)], "h": round(h, 2)})

    def solid(X0, Z0, X1, Z1, top):
        x0, z0, x1, z1 = min(X0, X1) - OX, min(Z0, Z1) - OZ, max(X0, X1) - OX, max(Z0, Z1) - OZ
        collide.append({"box": [round(x0, 2), round(z0, 2), round(x1, 2), round(z1, 2)], "top": round(top, 2)})

    # -- the white stair of the mint house (IMG_4254): front z -714.85 .. -715.0; 10 risers of 0.2 m going up east
    # from x 3335.6 to a landing 2.0 m up (x 3337.7-3341.8, 1.0 m deep) on two posts; white railings
    FZ2 = lambda X: -714.85 - (X - 3335.3) * 0.03                                                     # noqa: E731
    D2, g0 = 1.0, ground(3337.0, -714.4)
    for i in range(10):
        X0 = 3335.6 + i * 0.21
        h = (i + 1) * 0.2
        Xc = X0 + 0.105
        B.box(white, (Xc - OX, g0 - L.y0 + h / 2, FZ2(Xc) + D2 / 2 - OZ), (0.21, h, D2), (1, 0), (0, 1))
        floor(X0, FZ2(Xc), X0 + 0.21, FZ2(Xc) + D2, g0 + h - L.y0)
    XL0, XL1 = 3335.6 + 10 * 0.21, 3341.8
    Xm = (XL0 + XL1) / 2
    B.box(white, (Xm - OX, g0 - L.y0 + 2.0 - 0.1, FZ2(Xm) + D2 / 2 - OZ), (XL1 - XL0, 0.2, D2), (1, 0), (0, 1))
    floor(XL0, FZ2(Xm), XL1, FZ2(Xm) + D2, g0 + 2.0 - L.y0)
    for Xp in (XL0 + 0.1, XL1 - 0.1):
        B.box(white, (Xp - OX, g0 - L.y0 + 0.9, FZ2(Xp) + D2 - 0.1 - OZ), (0.2, 1.8, 0.2), (1, 0), (0, 1))
        solid(Xp - 0.1, FZ2(Xp) + D2 - 0.2, Xp + 0.1, FZ2(Xp) + D2, g0 + 1.8 - L.y0)
    solid(3335.6, FZ2(3336.6) + D2 - 0.05, XL0, FZ2(3336.6) + D2, g0 + 1.2 - L.y0)
    # railing: posts every 0.6 m and a top rail, along the flight and the landing (street side)
    rail = [(3335.6, 0.2), (XL0, 2.0), (XL1, 2.0)]
    zr = lambda X: FZ2(X) + D2 - 0.05                                                                 # noqa: E731
    for (Xa, ha), (Xb, hb) in zip(rail, rail[1:]):
        Ln = Xb - Xa
        B.add(white, tube([(Xa - OX, g0 - L.y0 + ha + 0.95, zr(Xa) - OZ), (Xb - OX, g0 - L.y0 + hb + 0.95, zr(Xb) - OZ)], 0.025, 6))
        for j in range(int(Ln / 0.12) + 1):
            X = Xa + min(Ln, j * 0.12)
            hh = ha + (hb - ha) * (X - Xa) / Ln
            B.add(white, tube([(X - OX, g0 - L.y0 + hh, zr(X) - OZ), (X - OX, g0 - L.y0 + hh + 0.95, zr(X) - OZ)], 0.01, 4))

    # -- the red awning of the orange corner house (IMG_4259, 4260, 4263): over its balcony on Via Solferino,
    # the whole 6.7 m, from 7.1 m on the wall down to 6.3 m at 1.3 m out, a 0.25 m valance; iron arms
    A0, A1 = np.array([3326.6, -709.4]), np.array([3325.8, -702.7])
    u = (A1 - A0) / np.linalg.norm(A1 - A0); n = np.array([-0.993, -0.12])
    gA = ground(*(A0 + A1) / 2) + 0.0
    hA = 4.3 - L.y0                       # the house's street level (its spec's y)
    for s0 in np.arange(0, 6.7, 0.35):
        s1 = min(6.7, s0 + 0.35)
        P = [A0 + u * s0, A0 + u * s1, A0 + u * s1 + n * 1.3, A0 + u * s0 + n * 1.3]
        Y = [7.1, 7.1, 6.3, 6.3]
        V = [(p[0] - OX, hA + yy, p[1] - OZ) for p, yy in zip(P, Y)]
        m = trimesh.Trimesh(V, [[0, 1, 2], [0, 2, 3], [0, 2, 1], [0, 3, 2]], process=False)
        B.add(red, m)
        V2 = [(P[3][0] - OX, hA + 6.3, P[3][1] - OZ), (P[2][0] - OX, hA + 6.3, P[2][1] - OZ),
              (P[2][0] - OX, hA + 6.05, P[2][1] - OZ), (P[3][0] - OX, hA + 6.05, P[3][1] - OZ)]
        B.add(red, trimesh.Trimesh(V2, [[0, 1, 2], [0, 2, 3], [0, 2, 1], [0, 3, 2]], process=False))
    for s in (0.3, 3.35, 6.4):
        a = A0 + u * s
        b = a + n * 1.3
        B.add(iron, tube([(a[0] - OX, hA + 5.2, a[1] - OZ), (b[0] - OX, hA + 6.3, b[1] - OZ)], 0.015, 5))
    del gA

    # -- signs: no parking "ambo i lati" at the corner of the pink palazzo (IMG_4259), blue P with an arrow on
    # Via San Martino (IMG_4267); black bollards at the bottom of Via Solferino (IMG_4265)
    def pole(X, Z, h=3.0, r=0.03):
        x, y, z = L.p(X, Z)
        B.add(grey, ycyl(radius=r, height=h, sections=8).apply_translation((x, y + h / 2, z)))

    def disc(X, Z, h, face, r, col, off=0.05):
        x, y, z = L.p(X, Z)
        d = ycyl(radius=r, height=0.02, sections=24)
        d.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, (1, 0, 0)))
        rot_y(d, face).apply_translation((x + off * math.sin(face), y + h, z + off * math.cos(face)))
        B.add(col, d)

    def plate(X, Z, h, face, w, ht, col, off=0.06):
        x, y, z = L.p(X, Z)
        p = trimesh.creation.box((w, ht, 0.02))
        rot_y(p, face).apply_translation((x + off * math.sin(face), y + h, z + off * math.cos(face)))
        B.add(col, p)

    red_s, blue_s, white_s = M(B, "sign_red", "#c8202a", 0.5), M(B, "sign_blue", "#1f4fa0", 0.5), M(B, "sign_white", "#f2f2ee", 0.6)
    SX, SZ, face = 3322.0, -708.9, math.radians(30)
    with B.editable('cartello_divieto', 'sign_no_parking', *L.p(SX, SZ)):
        pole(SX, SZ)
        disc(SX, SZ, 2.65, face, 0.3, red_s); disc(SX, SZ, 2.65, face, 0.24, blue_s, 0.052)
        bar = trimesh.creation.box((0.07, 0.48, 0.024)); bar.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 4, (0, 0, 1)))
        x, y, z = L.p(SX, SZ)
        rot_y(bar, face).apply_translation((x + 0.064 * math.sin(face), y + 2.65, z + 0.064 * math.cos(face)))
        B.add(red_s, bar)
        plate(SX, SZ, 2.2, face, 0.42, 0.2, white_s)
    PX, PZ, face = 3316.9, -690.3, math.radians(80)
    with B.editable('cartello_parcheggio', 'sign_parking', *L.p(PX, PZ)):
        pole(PX, PZ, 2.6)
        plate(PX, PZ, 2.35, face, 0.4, 0.4, blue_s)
        plate(PX, PZ, 1.95, face, 0.6, 0.15, white_s)
    for bi, Z in enumerate((-695.6, -693.9)):
        X = 3324.35 + (Z + 696) * 0.0
        x, y, z = L.p(X, Z)
        with B.editable(f'paletto_{bi}', 'bollard_black', x, y, z):
            B.add(iron, ycyl(radius=0.06, height=0.9, sections=10).apply_translation((x, y + 0.45, z)))
            B.add(iron, trimesh.creation.icosphere(1, 0.07).apply_translation((x, y + 0.92, z)))

    # -- Via Solferino 8: the blue plastic chair and the potted plant outside the shop (owner's video,
    # 9 December 2026; masked out of the palazzo texture). Front line from (3319.7, -696.4) heading north,
    # u along it, n out into the street; s metres from the southern end, as in houses/solferino.json.
    uS = np.array([0.12, -0.993]); nS = np.array([0.993, 0.12]); S0 = np.array([3319.7, -696.4])
    blue = M(B, "chair_blue", "#5b8fc4", 0.55)
    pot_m = M(B, "pot_white", "#e8e2d4", 0.85)
    leaf1 = M(B, "plant_green", "#4a6b35", 0.95)
    leaf2 = M(B, "plant_green_light", "#6d8f4a", 0.95)

    def at(s, dist):
        q = S0 + uS * s + nS * dist
        return float(q[0]), float(q[1])

    # chair at s=5.45, facing the street: seat, slatted back, four splayed legs
    CX, CZ = at(5.45, 0.55)
    with B.editable('sedia_blu', 'chair_resin_black', *L.p(CX, CZ)):
        box_at(B, blue, L, CX, CZ, 0.44, 0.42, 0.42, 0.47, tuple(uS))                    # seat
        for ds in (-0.19, 0.19):
            for dn in (-0.17, 0.17):
                X, Z = at(5.45 + ds, 0.55 + dn)
                x, y, z = L.p(X, Z)
                B.add(blue, ycyl(radius=0.022, height=0.44, sections=6).apply_translation((x, y + 0.22, z)))
        for hh in (0.62, 0.76, 0.90):                                                    # back slats, on the wall side
            X, Z = at(5.45, 0.55 - 0.20)
            box_at(B, blue, L, X, Z, 0.44, 0.035, hh - 0.045, hh + 0.045, tuple(uS))
        for ds in (-0.19, 0.19):                                                         # back posts
            X, Z = at(5.45 + ds, 0.55 - 0.20)
            x, y, z = L.p(X, Z)
            B.add(blue, ycyl(radius=0.02, height=0.5, sections=6).apply_translation((x, y + 0.7, z)))

    # potted plant at s=3.9: white tapered pot on a low pallet, bushy green crown
    PX2, PZ2 = at(3.9, 0.45)
    with B.editable('vaso_solferino', 'pot_topiary', *L.p(PX2, PZ2)):
        box_at(B, pot_m, L, PX2, PZ2, 0.62, 0.5, 0.0, 0.07, tuple(uS))                   # pallet
        x, y, z = L.p(PX2, PZ2)
        B.add(pot_m, frustum(0.30, 0.42, 0.07, 0.48).apply_translation((x, y, z)))       # pot
        rng = np.random.default_rng(8)
        for k in range(26):                                                              # leaf clusters
            a, r = rng.uniform(0, 2 * math.pi), rng.uniform(0.02, 0.30)
            hh = rng.uniform(0.52, 0.98) - r * 0.55
            sp = trimesh.creation.icosphere(1, rng.uniform(0.09, 0.16))
            sp.apply_scale((1.0, 0.72, 1.0))
            sp.apply_translation((x + r * math.cos(a), y + hh, z + r * math.sin(a)))
            B.add(leaf1 if k % 3 else leaf2, sp)


    # shop signboard at s=6.35: pink A-frame leaning on the wall, white panel with the shop's red mark
    pink = M(B, "signboard_pink", "#a52a4a", 0.7)
    panel = M(B, "signboard_panel", "#f2ede2", 0.8)
    mark = M(B, "signboard_mark", "#8a4a3a", 0.8)
    SX2, SZ2 = at(6.35, 0.42)
    with B.editable('lavagna', 'menu_board', *L.p(SX2, SZ2)):
        box_at(B, pink, L, SX2, SZ2, 0.78, 0.05, 0.02, 1.02, tuple(uS))                 # frame board
        X, Z = at(6.35, 0.46)
        box_at(B, panel, L, X, Z, 0.64, 0.02, 0.16, 0.92, tuple(uS))                    # white panel
        X, Z = at(6.35, 0.48)
        box_at(B, mark, L, X, Z, 0.34, 0.012, 0.62, 0.8, tuple(uS))                     # logo block
        for hh in (0.3, 0.42, 0.54):                                                    # text lines
            box_at(B, mark, L, X, Z, 0.42, 0.012, hh, hh + 0.035, tuple(uS))
        box_at(B, pink, L, SX2, SZ2, 0.84, 0.34, 0.0, 0.09, tuple(uS))                  # base tray


    # hanging shop sign at s=5.6: black rod out of the wall, white panel hung perpendicular to the front
    # (owner's photo, 9 December 2026; removed from the palazzo texture)
    iron2 = M(B, "sign_iron", "#1e1f22", 0.6, 0.4)
    with B.editable('insegna_sospesa', 'sign_hanging', *L.p(*at(5.6, 0.5))):
        X0, Z0 = at(5.6, 0.02); X1, Z1 = at(5.6, 0.92)
        x0, y0, z0 = L.p(X0, Z0); x1, y1, z1 = L.p(X1, Z1)
        B.add(iron2, tube([(x0, y0 + 2.72, z0), (x1, y1 + 2.72, z1)], 0.016, 6))        # rod
        B.add(iron2, tube([(x0, y0 + 2.72, z0), (x0, y0 + 2.35, z0)], 0.014, 6))        # wall fixing
        for dist in (0.22, 0.78):                                                       # chains
            X, Z = at(5.6, dist); x, y, z = L.p(X, Z)
            B.add(iron2, tube([(x, y + 2.72, z), (x, y + 2.52, z)], 0.008, 4))
        X, Z = at(5.6, 0.5)
        box_at(B, panel, L, X, Z, 0.035, 0.72, 1.92, 2.52, tuple(uS))                   # panel, across the street
        for ds in (-0.025, 0.025):                                                      # logo mark, both faces
            X, Z = at(5.6 + ds, 0.5)
            box_at(B, M(B, "sign_mark_pink", "#c2185b", 0.7), L, X, Z, 0.012, 0.2, 2.12, 2.32, tuple(uS))
            box_at(B, mark, L, X, Z, 0.012, 0.5, 1.98, 2.03, tuple(uS))


    write("via_porcile_arredi", B, {
        "name": "Via Porcile and Via Solferino: the mint house's stair, the red awning, signs, bollards, blue chair, potted plant, signboard and hanging sign",
        "x": OX, "z": OZ, "y": round(L.y0, 3), "yaw": 0.0, "collide": collide,
        "sources": [
            {"photo": SRC + " (IMG_4254)", "note": "the mint house's white stair: 10 risers up to a landing 2.0 m up on "
             "two posts, white railings, from the front view rectified on its vanishing points"},
            {"photo": SRC + " (IMG_4259, 4260, 4263)", "note": "the red awning over the orange house's balcony (may be "
             "rolled up)"},
            {"photo": SRC + " (IMG_4259, 4265, 4267)", "note": "signs and bollards, positions from the photos (about 0.5 m)"},
            {"photo": "survey:video of the west side of Via Solferino by the repository owner, 9 December 2026",
             "note": "the blue plastic chair, the white pot with a bushy green plant, the pink signboard and the white hanging sign outside the shop at no. 8, "
             "against the palazzo front; masked out of its texture"},
            DTM],
    })


if __name__ == "__main__":
    lanterns()
    lanterns("lampioni_garibaldi", (3350.0, -695.0), LANTERNS_GARIBALDI, 72,
             "Street lanterns of Via Garibaldi (lit at night; no lamp posts down the street)",
             "IMG_4275, 4283, 4294-4296, 4301, 4302, 4317, 4323, 4324",
             "survey:photos by the repository owner, Via Garibaldi, 7 December 2026")
    furniture()
