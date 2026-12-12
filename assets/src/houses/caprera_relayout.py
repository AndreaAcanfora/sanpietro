"""Via Caprera 51a interior laid out on Danilo's Planner 5D plan.

Danilo's room (caprera_interior.glb.b64, PR #191) was assembled from his step models on a wedge 9.82 x 3.66 m
with the stanzino below its bottom-left corner. His Planner 5D project ("Progetto #16",
https://planner5d.com/view?key=c9408928069c384f02fb2459946957ed, read from planner5d.com/api/project/<key>) is
narrower and deeper: the main room 7.95 x 4.23 m to the bathroom wall, the stanzino an alcove 1.92 x 0.83 m opening
on the west wall's south end, the bathroom 1.43 m wide behind a white partition with a doorway in its middle. With
the room 0.57 m shallower than the plan, the sofa sat half a metre from the TV and closed the way into the bathroom.

This script rebuilds the shell (floor, ceiling, walls, partition, stanzino) on the plan and moves Danilo's furniture,
group by group, unchanged, to where the plan and his five videos put it (10 December 2026, CC BY-SA 4.0):
  north wall    the door (where it was), hoodies and shoe bench right of it, bar holder and bands, the power rack
                under the window at the start of the diagonal;
  west wall     the pendulum squat machine, the leg-extension bench by the door corner;
  south wall    the black platform with the spin bike and the slatted wall with rings and dip station, then the TV
                console and the shelves above it up to the corner;
  diagonal      the red corner sofa along it, its chaise towards the TV, the ottoman and the rug in front;
  partition     the poster wall above the side table at the sofa's end, the doorway into the bathroom, the corner
                shelves and the rattan table by the TV corner;
  bathroom      WC, bidet and washbasin on the outer wall, the tall cabinet in the corner, the shower by the
                partition, dark split-stone tiles as in the video.
In the plan the icons of the rack and the pendulum are swapped (the videos show the rack under the window and the
pendulum against the west wall); positions follow the videos there.

Coordinates: Danilo's model frame (x east, z south, metres, y up), the door kept where it was: model x = (Planner
x + 330) / 100, z = (Planner y - 82) / 100 from the Planner room's own coordinates (centimetres).

Run once over Danilo's asset (it refuses to run twice):  python3 assets/src/houses/caprera_relayout.py
"""
from __future__ import annotations

import base64
import io
import json
import math
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
GLB_B64 = HERE / "caprera_interior.glb.b64"
META = HERE / "caprera_interior.json"
MARK = "A13_divisorio_bagno_nord"

H = 3.00          # ceiling underside: 3 m (Andrea, 12 December 2026; Danilo's model had 2.70)
T = 0.10          # wall thickness (Planner)

# ------------------------------------------------------------------------------------------- the plan (model frame)
def P(x: float, y: float) -> tuple[float, float]:
    """Planner room coordinates (cm) to the model frame (m)"""
    return round((x + 330) / 100, 3), round((y - 82) / 100, 3)


# wall centrelines of the Planner room, clockwise from the top-left chamfer
ROOM = [P(-306.43, 82.00), P(-1.56, 82.00), P(49.59, 102.88), P(158.86, 142.66), P(342.28, 212.57),
        P(510.17, 293.92), P(508.94, 504.69), P(-286.09, 506.33), P(-483.42, 506.33), P(-483.42, 413.39),
        P(-286.09, 413.39), P(-286.09, 118.22)]
WEST = ROOM[-1][0]                    # 0.439: west wall
SOUTH = ROOM[6][1]                    # 4.227: south wall
EAST = ROOM[5][0]                     # 8.402: outer wall of the bathroom
ALC = (ROOM[8][0], ROOM[9][1])        # alcove (stanzino): x from -1.534, z from 3.314
PART_X = 6.80                         # bathroom partition (Planner x 350)
DOOR_X = (0.51, 1.59)                 # the entrance door's opening in the north wall (Danilo's door and jambs)
DOOR_TOP = 2.26
DOOR_Z = (2.80, 3.55)                 # its doorway, 0.75 m (Planner y 349..424, moved 20 cm south: the poster
                                      # wall on the partition is 1.5 m long)


def diag_z(x: float) -> float:
    """z of the diagonal wall's centreline at x"""
    pts = ROOM[1:6]
    for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
        if x <= x1:
            return z0 + (x - x0) / (x1 - x0) * (z1 - z0)
    return pts[-1][1]


def inner(x: float) -> float:
    """z of the diagonal wall's inner face at x"""
    return diag_z(x) + T / 2 / math.cos(math.atan(diag_slope(x)))


def diag_slope(x: float) -> float:
    return (diag_z(x + 0.05) - diag_z(x - 0.05)) / 0.1


# ----------------------------------------------------------------------------------------------------- GLB access
class Glb:
    def __init__(self, raw: bytes):
        jl = struct.unpack("<I", raw[12:16])[0]
        self.g = json.loads(raw[20:20 + jl])
        bl = struct.unpack("<I", raw[20 + jl:24 + jl])[0]
        self.bin = raw[28 + jl:28 + jl + bl]
        self.names = [n.get("name", "") for n in self.g["nodes"]]

    def view(self, i: int) -> bytes:
        bv = self.g["bufferViews"][i]
        o = bv.get("byteOffset", 0)
        return self.bin[o:o + bv["byteLength"]]

    def positions(self, node: int) -> np.ndarray:
        out = []
        for p in self.g["meshes"][self.g["nodes"][node]["mesh"]]["primitives"]:
            a = self.g["accessors"][p["attributes"]["POSITION"]]
            bv = self.g["bufferViews"][a["bufferView"]]
            st = bv.get("byteStride", 12) // 4
            arr = np.frombuffer(self.bin, np.float32, a["count"] * st, bv.get("byteOffset", 0) + a.get("byteOffset", 0))
            out.append(arr.reshape(-1, st)[:, :3])
        return np.vstack(out)


def xz_matrix(rot_deg: float, src: tuple[float, float], dst: tuple[float, float]) -> list[float]:
    """column-major 4x4: rotate by rot_deg in the x-z plane (counter-clockwise from x towards z) about src, then
    move src onto dst; y unchanged"""
    c, s = math.cos(math.radians(rot_deg)), math.sin(math.radians(rot_deg))
    # x' = c (x - sx) - s (z - sz) + dx ;  z' = s (x - sx) + c (z - sz) + dz
    tx = dst[0] - c * src[0] + s * src[1]
    tz = dst[1] - s * src[0] - c * src[1]
    return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, tx, 0, tz, 1]


def apply(m: list[float], p: np.ndarray) -> np.ndarray:
    M = np.array(m).reshape(4, 4).T
    return (np.c_[p, np.ones(len(p))] @ M.T)[:, :3]


# the diagonal wall from the top wall's end to the partition, as one straight line (its Planner segments differ by
# less than 2 degrees there): rack and sofa stand along it, one after the other (Danilo's videos)
WALL_DIR = math.atan2(1.306 - 0.209, 6.723 - 3.796)                  # 20.55 degrees
WU = np.array([math.cos(WALL_DIR), math.sin(WALL_DIR)])                # along it, towards the partition
WN = np.array([WU[1], -WU[0]])                                         # towards the wall (north-east)


def wall_point(a: float, gap: float = 0.0) -> np.ndarray:
    """the inner face of the diagonal at `a` metres from the corner with the top wall, `gap` m into the room"""
    face_off = T / 2 / math.cos(WALL_DIR)
    z_at = lambda x: 0.209 + (x - 3.796) * math.tan(WALL_DIR) + face_off
    x0 = 3.796 + (T / 2 - 0.209 - face_off) / math.tan(WALL_DIR)        # meets the top wall's inner face (z = 0.05)
    p = np.array([x0, z_at(x0)]) + WU * a
    return p - WN * gap


def stz_matrix(cx: float, a: float, east: float = 0.0, scale: float = 1.0) -> list[float]:
    """Danilo's stanzino frame (his counter along x, his back wall at z = 4.18) onto the alcove's back wall (x =
    ALC[0], facing east): his x (minus cx, times `scale`) becomes `a` along the back wall (positive towards the south),
    his distance from his back wall becomes the distance east of the alcove's"""
    bx = ALC[0] + T / 2 + east
    zm = (ALC[1] + SOUTH) / 2
    # X = -z + (bx + 4.18) ;  Z = scale * x + (zm + a - scale * cx)
    return [0, 0, scale, 0, 0, 1, 0, 0, -1, 0, 0, 0, bx + 4.18, 0, zm + a - scale * cx, 1]


# --------------------------------------------------------------------------------------------- new shell geometry
class Builder:
    def __init__(self):
        self.meshes: list[tuple[str, int, np.ndarray, np.ndarray, np.ndarray]] = []   # name, material, pos, uv, idx

    def add(self, name, mat, pos, uv, idx):
        self.meshes.append((name, mat, np.asarray(pos, np.float32), np.asarray(uv, np.float32), np.asarray(idx, np.uint32)))

    def box_along(self, name, mat, a, b, y0, y1, depth, offset=0.0, tile=1.0, ext=0.0):
        """a box along the segment a-b (x, z), from y0 to y1, `depth` thick, centred `offset` to the segment's left
        (towards +normal); each face mapped in metres / tile (u along, v up)"""
        a, b = np.array(a, float), np.array(b, float)
        d = b - a
        L = float(np.hypot(*d))
        u = d / L
        n = np.array([-u[1], u[0]])
        a, b = a - u * ext, b + u * ext
        L += 2 * ext
        o0, o1 = offset - depth / 2, offset + depth / 2
        c = [a + n * o0, b + n * o0, b + n * o1, a + n * o1]
        faces = [(0, 1), (1, 2), (2, 3), (3, 0)]
        pos, uv, idx = [], [], []
        for i, j in faces:
            p0, p1 = c[i], c[j]
            w = float(np.hypot(*(p1 - p0)))
            k = len(pos)
            pos += [(p0[0], y0, p0[1]), (p1[0], y0, p1[1]), (p1[0], y1, p1[1]), (p0[0], y1, p0[1])]
            uv += [(0, 0), (w / tile, 0), (w / tile, (y1 - y0) / tile), (0, (y1 - y0) / tile)]
            idx += [k, k + 2, k + 1, k, k + 3, k + 2, k, k + 1, k + 2, k, k + 2, k + 3]   # both windings: seen from both sides
        for y, order in ((y0, (0, 3, 2, 1)), (y1, (0, 1, 2, 3))):
            k = len(pos)
            for q in order:
                pos.append((c[q][0], y, c[q][1]))
                uv.append((0, 0))
            idx += [k, k + 1, k + 2, k, k + 2, k + 3]
        self.add(name, mat, pos, uv, idx)

    def polygon(self, name, mat, ring, y, tile=1.0, up=True):
        """a flat polygon at height y (ear clipping), UV = (x, z) / tile"""
        pts = [tuple(p) for p in ring]
        if signed_area(pts) < 0:
            pts = pts[::-1]
        idx = []
        rest = list(range(len(pts)))
        guard = 0
        while len(rest) > 3 and guard < 1000:
            guard += 1
            for k in range(len(rest)):
                i0, i1, i2 = rest[k - 1], rest[k], rest[(k + 1) % len(rest)]
                a, b, c = pts[i0], pts[i1], pts[i2]
                if cross(a, b, c) <= 1e-9:
                    continue
                if any(inside_tri(pts[j], a, b, c) for j in rest if j not in (i0, i1, i2)):
                    continue
                idx.append((i0, i1, i2))
                rest.pop(k)
                break
        idx.append(tuple(rest))
        flat = []
        for t in idx:
            flat += list(t) if not up else [t[0], t[2], t[1]]
        pos = [(p[0], y, p[1]) for p in pts]
        uv = [(p[0] / tile, p[1] / tile) for p in pts]
        self.add(name, mat, pos, uv, flat)


def signed_area(pts):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1])) / 2


def cross(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def inside_tri(p, a, b, c):
    return cross(a, b, p) > 0 and cross(b, c, p) > 0 and cross(c, a, p) > 0


def offset_ring(ring, d):
    """the ring's edges moved d inwards (ring clockwise in x-z with z down = counter-clockwise in math terms)"""
    pts = np.array(ring, float)
    n = len(pts)
    sign = 1 if signed_area([tuple(p) for p in ring]) > 0 else -1
    out = []
    for i in range(n):
        p0, p1, p2 = pts[i - 1], pts[i], pts[(i + 1) % n]
        e0, e1 = (p1 - p0) / np.linalg.norm(p1 - p0), (p2 - p1) / np.linalg.norm(p2 - p1)
        n0, n1 = sign * np.array([-e0[1], e0[0]]), sign * np.array([-e1[1], e1[0]])
        # intersection of the two offset lines
        a0, a1 = p0 + n0 * d, p1 + n1 * d
        A = np.array([e0, -e1]).T
        try:
            t = np.linalg.solve(A, a1 - a0)[0]
            out.append(tuple(np.round(a0 + e0 * t, 4)))
        except np.linalg.LinAlgError:
            out.append(tuple(np.round(p1 + n1 * d, 4)))
    return out


def stone_tiles(size=512) -> bytes:
    """dark split-face stone strips of the bathroom walls (Danilo's video V5): grey slips of uneven length in rows"""
    rng = np.random.default_rng(51)
    img = Image.new("RGB", (size, size), (52, 52, 54))
    d = ImageDraw.Draw(img)
    y = 0
    while y < size:
        h = int(rng.integers(14, 24))
        x = -int(rng.integers(0, 60))
        while x < size:
            w = int(rng.integers(40, 130))
            g = int(rng.integers(70, 118))
            col = (g, g, g + int(rng.integers(0, 6)))
            d.rectangle([x + 1, y + 1, x + w - 2, y + h - 2], fill=col)
            for _ in range(w * h // 60):        # the stone's grain
                px, py = x + int(rng.integers(1, max(2, w - 1))), y + int(rng.integers(1, max(2, h - 1)))
                v = g + int(rng.integers(-22, 22))
                d.point((px, py), fill=(v, v, v))
            x += w
        y += h
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def floor_tiles(size=256) -> bytes:
    """light grey porcelain tiles of the bathroom floor, 60 cm (one texture = one tile)"""
    rng = np.random.default_rng(7)
    base = 196 + rng.normal(0, 4, (size, size))
    img = Image.fromarray(np.clip(np.dstack([base, base, base + 3]), 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, size - 1, size - 1], outline=(150, 150, 152), width=2)
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    return buf.getvalue()


# ------------------------------------------------------------------------------------------------------ relayout
def main():
    raw = base64.b64decode(GLB_B64.read_text())
    glb = Glb(raw)
    if MARK in glb.names:
        raise SystemExit("already laid out on the Planner plan (found %s)" % MARK)
    g, names = glb.g, glb.names

    def nodes(*prefixes, exclude=()):
        return [i for i, n in enumerate(names) if n.startswith(prefixes) and not n.startswith(tuple(exclude))]

    def pts(idx):
        return np.vstack([glb.positions(i) for i in idx])

    matrices: dict[int, list[float]] = {}

    def move(idx, rot, src, dst):
        m = xz_matrix(rot, src, dst)
        for i in idx:
            matrices[i] = m
        return m

    def bbox(idx, m=None):
        p = pts(idx)
        if m is not None:
            p = apply(m, p)
        return p[:, 0].min(), p[:, 0].max(), p[:, 2].min(), p[:, 2].max()

    def on_wall(idx, rot, a, gap, end="start", ref=None, stretch=1.0):
        """turn the group by rot and stand it with its back on the diagonal wall line, `gap` m off it; its
        north-west end (end="start"), south-east end ("end") or middle ("mid") at `a` m along the wall from the
        corner with the top wall; stretch scales it along the wall (about that point)"""
        c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        R2 = np.array([[c, -s], [s, c]])
        q = pts(ref or idx)[:, [0, 2]] @ R2.T
        al, bk = q @ WU, (q @ WN).max()
        a_ref = {"start": al.min(), "end": al.max(), "mid": (al.min() + al.max()) / 2}[end]
        anchor = WU * a_ref + WN * bk                              # rotated frame
        S2 = np.eye(2) + (stretch - 1) * np.outer(WU, WU)
        A = S2 @ R2
        t = wall_point(a, gap) - S2 @ anchor
        m = [A[0, 0], 0, A[1, 0], 0, 0, 1, 0, 0, A[0, 1], 0, A[1, 1], 0, t[0], 0, t[1], 1]
        for i in idx:
            matrices[i] = m
        return m

    # shell pieces rebuilt below, dropped
    drop = set(nodes("A01_", "A02_parete", "A02_battiscopa", "A03_", "A04_", "A10_", "B44_", "F01_", "F23_",
                     "E23_divisorio", "A11_", "A07_porta_legno_scuro"))

    # --- sofa, ottoman, cushions, things on and behind it: its backrest along the diagonal's inner face
    sofa = nodes("E01_", "E02_", "E03_", "E04_", "E05_", "E06_", "E07_", "E08_", "E12_", "E13_", "E14_", "E15_",
                 "E16_", "E17_", "E18_", "E19_", "E20_", "E35_", "E36_", "A12_ombra_divano")
    back = pts(nodes("E01_divano_schienale"))
    ang0 = math.degrees(math.atan2(*np.linalg.svd(back[:, [0, 2]] - back[:, [0, 2]].mean(0))[2][0][::-1]))
    if ang0 < 0:
        ang0 += 180
    if ang0 > 90:
        ang0 -= 180
    # against the diagonal wall all along (Andrea), right after the rack: the rack takes the first 0.99 m from the
    # top wall's corner, the wall has 3.77 m to the partition; Danilo's sofa is 2.85 m over its arms, 4% longer than
    # what is left: made 4% shorter along the wall
    rot = math.degrees(WALL_DIR) - ang0
    avail = (PART_X - T / 2 - wall_point(0.0)[0]) / math.cos(WALL_DIR) - 1.01 - 0.01
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    body = pts(nodes("E01_"))[:, [0, 2]] @ np.array([[c, -s], [s, c]]).T
    length = (body @ WU).max() - (body @ WU).min()
    on_wall(sofa, rot, 1.01, 0.02, "start", ref=nodes("E01_"), stretch=min(1.0, avail / length))
    for i in nodes("E15_", "E16_", "E17_", "E18_", "E19_", "E20_"):   # the shelf of model cars: off the partition
        m = list(matrices[i])
        m[12] -= 0.12 * WU[0]
        m[14] -= 0.12 * WU[1]
        matrices[i] = m
    # Danilo's second window with dark curtains over the sofa: the plan has one window, at the start of the
    # diagonal, over the rack (Andrea); that one stays
    drop.update(nodes("A02_finestra"))
    # the plant, the blue box and the little camera at the sofa's north-west end: in front of the rack's corner
    corner_pl = nodes("E32_", "E33_", "E34_")
    x0, x1, z0, z1 = bbox(corner_pl)
    move(corner_pl, math.degrees(WALL_DIR) - ang0, ((x0 + x1) / 2, (z0 + z1) / 2), tuple(wall_point(0.92, 1.62)))

    # --- rug in front of the sofa, towards the TV (Planner rug centre)
    rug = nodes("E09_")
    x0, x1, z0, z1 = bbox(rug)
    move(rug, -6.0, ((x0 + x1) / 2, (z0 + z1) / 2), (4.85, 2.80))

    # --- the partition's north side: poster wall (green panel, posters, shelf, plants, cards, headphones) facing
    # west, the side table with its controller on the floor in front of it, by the sofa's end
    poster = nodes("E21_", "E22_", "E23_pannello_verde", "E24_", "E25_", "E26_", "E27_", "E28_", "E29_", "E30_",
                   "E31_")
    shelf = pts(nodes("E24_mensola_poster"))[:, [0, 2]]
    a0 = math.degrees(math.atan2(*np.linalg.svd(shelf - shelf.mean(0))[2][0][::-1]))
    best = None
    for r in (90 - a0, 270 - a0, -90 - a0, 90 - a0 + 180):
        m = xz_matrix(r, tuple(shelf.mean(0)), (0.0, 0.0))
        pp = apply(m, pts(poster))
        panel = apply(m, pts(nodes("E23_pannello_verde")))
        posters = apply(m, pts(nodes("E21_", "E22_", "E29_")))
        spread = pp[:, 0].max() - pp[:, 0].min()
        if posters[:, 0].mean() < panel[:, 0].mean() and (best is None or spread < best[1]):
            best = (r, spread)
    rot_p = best[0]
    m0 = xz_matrix(rot_p, tuple(shelf.mean(0)), (0.0, 0.0))
    pp = apply(m0, pts(poster))
    wall_face = PART_X - T / 2 - 0.005
    move(poster, rot_p, tuple(shelf.mean(0)), (wall_face - pp[:, 0].max(), DOOR_Z[0] - 0.03 - pp[:, 2].max()))

    side = nodes("E10_", "E11_")
    x0, x1, z0, z1 = bbox(side)
    m = xz_matrix(rot_p - 90, ((x0 + x1) / 2, (z0 + z1) / 2), (0.0, 0.0))
    sb = bbox(side, m)
    sofa_end = max(apply(matrices[i], glb.positions(i))[:, 2].max() for i in nodes("E01_divano_bracciolo_sud"))
    move(side, rot_p - 90, ((x0 + x1) / 2, (z0 + z1) / 2),
         (PART_X - T / 2 - 0.05 - sb[1], max(sofa_end + 0.03, DOOR_Z[0] - 0.05 - (sb[3] - sb[2])) - sb[2]))

    # --- the corner by the TV and the bathroom doorway: the corner shelves on the white partition south of the
    # doorway, facing west (video V4: figures and controllers on the white wall, the long shelves on the lilac one),
    # shortened from Danilo's 1.0 m to the 0.6 m of wall there; the rattan table in front of them
    corner = nodes("C27_", "C28_", "C29_", "C30_", "C31_", "C32_", "C33_", "C54_")
    x0, x1, z0, z1 = bbox(corner)
    za, zb = DOOR_Z[1] + 0.02, SOUTH - T / 2 - 0.01
    m = xz_matrix(-90, ((x0 + x1) / 2, z1), (0.0, 0.0))          # back (south) to the east, facing west
    cb = bbox(corner, m)
    k = min(1.0, (zb - za) / (cb[3] - cb[2]))
    zc = (cb[2] + cb[3]) / 2
    M = np.array(m).reshape(4, 4).T
    S = np.eye(4)
    S[2, 2], S[2, 3] = k, zc * (1 - k)                              # squeeze along z about the middle
    Tm = np.eye(4)
    Tm[0, 3], Tm[2, 3] = PART_X - T / 2 - 0.005 - cb[1], (za + zb) / 2 - zc
    mm = (Tm @ S @ M).T.reshape(-1).tolist()
    for i in corner:
        matrices[i] = mm
    rattan = nodes("C25_", "C26_")
    x0, x1, z0, z1 = bbox(rattan)
    move(rattan, 0, ((x0 + x1) / 2, (z0 + z1) / 2), (PART_X - T / 2 - 0.42, SOUTH - T / 2 - 0.36))

    # --- TV wall: console, TV, PS5, laptop, keyboard, certificates, the shelves and collections above; ends before
    # the rattan table
    ivy_tv = [i for i in nodes("C09_") if glb.positions(i)[:, 0].mean() > 3.0]   # the ivy under the long shelves
    tv = nodes("C17_", "C18_", "C19_", "C20_", "C21_", "C22_", "C23_", "C24_", "C34_", "C35_", "C36_", "C37_",
               "C38_", "C39_", "C40_", "C41_", "C42_", "C43_", "C44_", "C45_", "C46_", "C47_", "C48_", "C49_",
               "C50_", "C51_", "C52_", "C53_", "A12_ombra_mobile_tv") + ivy_tv
    # the console up to the rattan table in the corner (Andrea: the TV further towards the corner)
    x0, x1, z0, z1 = bbox(nodes("C18_"))
    move(tv, 0, (x1, z1), (PART_X - T / 2 - 0.80, SOUTH - T / 2 - 0.01))

    # --- south wall, west part: black platform with the spin bike, slatted wall with rings, dip station, bamboo,
    # chalkboard, supplements, sword; starts at the west wall, by the stanzino's opening
    # from the west: the spin bike on its black platform (30 cm clear of the stanzino's opening), then the slatted
    # wall with the rings, the dip station and the bamboo pole, the chalkboard, the shelves with supplements and the
    # sword, up to the TV console (Andrea; video V4 pans from the bike to the rings to the TV)
    bike = nodes("C01_", "C03_", "C04_", "A12_ombra_piattaforma_bike")
    x0, x1, z0, z1 = bbox(nodes("C01_"))
    move(bike, 0, (x0, z1), (WEST + T / 2 + 0.31, SOUTH - T / 2 - 0.01))
    slat = nodes("A05_", "C05_", "C06_", "C07_", "C08_", "C10_", "C11_", "C12_", "C13_", "C14_", "C15_", "C16_") + \
        [i for i in nodes("C09_") if i not in ivy_tv]
    sx0, sx1, _, _ = bbox(slat)
    x0, x1, z0, z1 = bbox(nodes("A05_"))
    console_x0 = bbox(nodes("C18_"), matrices[nodes("C18_")[0]])[0]
    move(slat, 0, (sx1, z1), (console_x0 - 0.03, SOUTH - T / 2 - 0.10))
    mat = nodes("C02_")
    x0, x1, z0, z1 = bbox(mat)
    move(mat, 0, (x0, z0), (WEST + T / 2 + 0.05, 0.62))

    # --- west wall: pendulum squat machine (south part) and leg-extension bench (north part, by the door corner),
    # both turned with their backs to the wall
    pend = nodes("G01_", "G02_", "G03_", "G04_", "G05_", "G06_", "G07_", "G08_", "G13_", "A12_ombra_pendulum")
    x0, x1, z0, z1 = bbox(nodes("G01_", "G13_"))
    # Danilo's machine stands with its back (the slatted panel, z = 1.15) to the north: turn it to the west
    m = xz_matrix(-90, ((x0 + x1) / 2, z0), (0.0, 0.0))
    pb = bbox(nodes("G01_", "G13_"), m)
    # the west wall has 2.95 m from the door's corner to the stanzino's opening: the leg bench (1.50 m, side to the
    # wall) takes the north end, the pendulum (1.45 m) the rest; its slatted panel stops at the wall's end
    gb = bbox(nodes("G01_"), xz_matrix(-90, ((x0 + x1) / 2, z0), (0.0, 0.0)))
    move(pend, -90, ((x0 + x1) / 2, z0), (WEST + T / 2 + 0.03 - pb[0], ALC[1] - gb[3]))
    panel_end = bbox(nodes("G13_"), matrices[nodes("G13_")[0]])[3]
    for i in nodes("G13_"):
        m = list(matrices[i])
        m[14] -= max(0.0, panel_end - ALC[1])
        matrices[i] = m
    # the leg-extension bench against the west wall, its side to the wall (Andrea): Danilo's stood 27 degrees off
    # its own axis, so its long axis (the seat's beam) is turned onto the wall's, the leg pad with the towel towards
    # the door (video V1), the backrest to the south
    leg = nodes("G09_", "G10_", "G11_")
    beam = pts(nodes("G09_longherone_sedile"))[:, [0, 2]]
    v = np.linalg.svd(beam - beam.mean(0))[2][0]
    a_beam = math.degrees(math.atan2(v[1], v[0]))
    piv = tuple(beam.mean(0))
    pad = pts(nodes("G09_rullo_gambe"))[:, [0, 2]].mean(0)
    for r in (90 - a_beam, 270 - a_beam):
        if apply(xz_matrix(r, piv, (0.0, 0.0)), np.array([[pad[0], 0, pad[1]]]))[0, 2] < 0:   # pad to the north
            rot_l = r
            break
    lb = bbox(leg, xz_matrix(rot_l, piv, (0.0, 0.0)))
    move(leg, rot_l, piv, (WEST + T / 2 + 0.005 - lb[0], 0.36 - lb[2]))

    # --- north wall: shoe bench, hooks, hoodies, fitness ball, shelf with supplements, right of the door, turned to
    # face south; the bar holder and bands next; the rack under the window
    shoe = nodes("D18_", "D19_", "D20_", "D21_", "D22_", "D23_", "D24_", "D25_", "D26_", "D27_", "D28_", "D29_", "D30_", "D31_",
                 "D32_", "D33_")
    x0, x1, z0, z1 = bbox(shoe)
    m = xz_matrix(90, (x0, (z0 + z1) / 2), (0.0, 0.0))
    sb = bbox(shoe, m)
    move(shoe, 90, (x0, (z0 + z1) / 2), (1.66 - sb[0], T / 2 + 0.02 - sb[2]))
    bars = nodes("D37_", "D38_", "D39_", "D40_", "D13_", "D14_")
    x0, x1, z0, z1 = bbox(bars)
    move(bars, 0, (x0, z0), (2.68, T / 2 + 0.06))
    # the rack under the window (Andrea): its back along the diagonal from the corner with the top wall, its rubber
    # platform under it and in front of it
    rack = nodes("D01_", "D02_", "D03_", "D04_", "D05_", "D06_", "D07_", "D08_", "D10_", "D11_", "D12_",
                 "D41_", "D42_", "G12_", "A12_ombra_rack")
    rot_r = math.degrees(WALL_DIR)                       # Danilo's rack has its back to the north
    on_wall(rack, rot_r, 0.0, 0.01, "start", ref=nodes("D01_"))
    on_wall(nodes("D09_"), rot_r, 0.99, 0.0, "end")      # its far end under the wall's corner: hidden in the walls

    # --- the window with its sill things and the basketball hoop above the rack; the dark slatted column with its
    # LED behind the sofa's north-west end
    win = nodes("D15_", "D16_", "D17_", "D43_", "D44_")
    fr = pts(nodes("D15_finestra_infisso"))[:, [0, 2]]
    aw = math.degrees(math.atan2(*np.linalg.svd(fr - fr.mean(0))[2][0][::-1]))
    aw = aw - 180 if aw > 90 else aw + 180 if aw < -90 else aw
    on_wall(win, math.degrees(WALL_DIR) - aw, 0.50, -0.02, "mid", ref=nodes("D15_finestra_infisso"))
    on_wall(nodes("A06_"), math.degrees(WALL_DIR), 1.30, -0.005, "mid")

    # --- the entrance door: its leaf, jambs, lock and handle, the keys and the weighted vest hung on it, set into the
    # wall's opening (Danilo's stood behind the wall, out of sight)
    door = nodes("A07_stipite", "A08_", "D34_", "D35_", "D36_")
    move(door, 0, (0.0, 0.0), (0.0, 0.12))

    # --- stanzino: the counter on the alcove's back wall, facing its opening (Andrea), as in video V2: burners on the
    # left, bread, utensils, glasses and the coffee machine on the right, the fridge under the right end, the gas
    # bottle under the left with the grill box in front; one shelf above with the checked bag and a stack of two
    # bins. Danilo's counter and shelf were 1.27 m, the alcove's back wall is 0.83 m: shortened to 0.80, the small
    # things on the counter squeezed along it, his second stack of bins left out (one stack in the video)
    zhalf = (SOUTH - ALC[1] - T) / 2 - 0.005

    def stz(idx, a, east=0.0, scale=1.0):
        if not idx:
            return
        x0, x1, _, _ = bbox(idx)
        m = stz_matrix((x0 + x1) / 2, a, east, scale)
        for i in idx:
            matrices[i] = m

    bins2 = [i for i in nodes("F04_") if glb.positions(i)[:, 0].min() < 1.08]
    drop.update(bins2)
    stz(nodes("F07_"), 0.0, scale=0.80 / 1.27)                          # counter
    stz(nodes("F02_"), 0.0, scale=0.80 / 1.27)                          # shelf
    stz(nodes("F03_"), 0.0, scale=0.80 / 0.87)                          # LED strip under it
    stz(nodes("F22_"), 0.05, scale=0.55)                                # socket and cables
    stz(nodes("F08_", "F09_"), zhalf - 0.245)                           # burners (south end)
    stz(nodes("F10_", "F11_", "F12_", "F13_", "F14_", "F15_"), -zhalf + 0.20, scale=0.55)   # the rest, north
    stz(nodes("F16_", "F17_", "F18_"), -zhalf + 0.235)                 # fridge under the north end
    stz(nodes("F19_"), zhalf - 0.18)                                    # gas bottle under the south end
    stz(nodes("F20_", "F21_"), zhalf - 0.19, east=0.40)                 # grill box and bag in front of it
    stz(nodes("F27_"), -zhalf + 0.12, east=0.52)                        # cans on the floor
    stz([i for i in nodes("F04_") if i not in bins2], -zhalf + 0.19)   # two bins, stacked
    stz(nodes("F05_", "F06_"), zhalf - 0.17)                            # checked bag, jar
    stz(nodes("A12_ombra_stanzino"), 0.0, scale=0.45)
    jamb = nodes("F24_")                                                # the slatted panel's edge at the opening
    x0, x1, z0, z1 = bbox(jamb)
    move(jamb, 0, (x0, z1), (WEST + 0.005, SOUTH - T / 2))

    # --- bathroom: outer-wall fixtures, the tall cabinet and cleaning things in the south-east corner, the shower
    # by the partition's south end, the mats
    wall_b = nodes("B08_", "B09_", "B10_", "B11_", "B12_", "B13_", "B14_", "B15_", "B16_", "B17_", "B18_", "B19_",
                   "B20_", "B21_", "B22_")
    xb = bbox(wall_b)[1]                                # Danilo's fixtures stood a little into his wall
    move(wall_b, 0, (xb, 2.60), (EAST - T / 2 - 0.005, 2.62))
    cab = nodes("B37_", "B38_", "B39_", "B40_", "B41_", "B42_")
    x0, x1, z0, z1 = bbox(cab)
    move(cab, 0, (x1, z1), (EAST - T / 2 - 0.005, SOUTH - T / 2 - 0.01))
    shower = nodes("B29_", "B30_", "B31_", "B32_", "B33_", "B34_", "B35_", "B36_")
    x0, x1, z0, z1 = bbox(shower)
    move(shower, 0, (x0, z1), (PART_X + T / 2 + 0.01, SOUTH - T / 2 - 0.01))
    mats = nodes("B43_")
    move(mats, 0, (8.5, 2.33), (PART_X + T / 2 + 0.45, 2.75))

    # the slatted panels Danilo ran from the floor to his 2.70 m ceiling (behind the rings, the dark one by the rack
    # and the strip in the west corner) still reach the ceiling, as in video V3: stretched up to H
    for i in nodes("A05_pannello_doghe", "A06_pannello_doghe_scuro", "F24_pannello_doghe_bordo"):
        top = glb.positions(i)[:, 1].max()
        m = list(matrices.get(i, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]))
        for c in range(4):                      # y' = y * H / top (the room's floor is y = 0)
            m[c * 4 + 1] *= H / top
        matrices[i] = m

    # ------------------------------------------------------------------------------------------- the new shell
    bld = Builder()
    mat_white, mat_lilac, mat_base, mat_floor, mat_ceil = 90, 92, 91, 45, 89
    mat_tiles = len(g["materials"])
    mat_btile = mat_tiles + 1
    lilac = {"north": False, "west": True, "south": True, "diag": False, "east": False}

    ring = ROOM
    walls = [  # name, a, b, side
        # the north wall in three pieces round the entrance door's opening (x 0.51..1.59, up to 2.26 m)
        ("A02_parete_superiore", (DOOR_X[1], 0.0), ring[1], "north"),
        ("A02_parete_diagonale_1", ring[1], ring[2], "diag"),
        ("A02_parete_diagonale_2", ring[2], ring[3], "diag"),
        ("A02_parete_diagonale_3", ring[3], ring[4], "diag"),
        ("A02_parete_diagonale_4", ring[4], ring[5], "diag"),
        ("A02_parete_destra_bagno", ring[5], ring[6], "east"),
        ("A01_parete_inferiore_lilla", ring[6], ring[7], "south"),
        ("A02_parete_appendice_sud", ring[7], ring[8], "south"),
        ("A02_parete_appendice_ovest", ring[8], ring[9], "west"),
        ("A02_parete_appendice_nord", ring[9], ring[10], "west"),
        ("A02_parete_sinistra", ring[10], ring[11], "west"),
        ("A02_parete_taglio_alto_sinistra", ring[11], ring[0], "north"),
    ]
    for name, a, b, side in walls:
        # the wall's inner half is the room's; walls of the bathroom get the stone tiles on that stretch
        mat = mat_lilac if lilac[side] else mat_white
        if name == "A02_parete_superiore":                         # starts at the door's jamb, not before
            a = (a[0] + T / 2, a[1])
        bld.box_along(name, mat, a, b, 0.0, H, T, 0.0, tile=0.94, ext=T / 2)
        bld.box_along(name.replace("parete", "battiscopa"), mat_base, a, b, 0.0, 0.09, T + 0.02, 0.0, ext=T / 2 - 0.01)
    bld.box_along("A02_parete_superiore_ovest", mat_white, ring[0], (DOOR_X[0], 0.0), 0.0, H, T, 0.0, tile=0.94)
    bld.box_along("A02_battiscopa_superiore_ovest", mat_base, ring[0], (DOOR_X[0], 0.0), 0.0, 0.09, T + 0.02, 0.0)
    bld.box_along("A02_architrave_porta", mat_white, (DOOR_X[0], 0.0), (DOOR_X[1], 0.0), DOOR_TOP, H, T, 0.0, tile=0.94)
    # bathroom tiles: a skin on the inside of its walls (outer wall, south and diagonal stretches, partition)
    bx0, bx1 = PART_X + T / 2, EAST - T / 2
    skin = 0.012
    bld.box_along("A14_piastrelle_bagno_est", mat_tiles, (bx1 - skin / 2, inner(bx1)), (bx1 - skin / 2, SOUTH - T / 2), 0.0, H, skin, tile=1.2)
    bld.box_along("A14_piastrelle_bagno_sud", mat_tiles, (bx0, SOUTH - T / 2 - skin / 2), (bx1, SOUTH - T / 2 - skin / 2), 0.0, H, skin, tile=1.2)
    bld.box_along("A14_piastrelle_bagno_diagonale", mat_tiles, (bx0, inner(bx0) + skin / 2), (bx1, inner(bx1) + skin / 2), 0.0, H, skin, tile=1.2)
    for nm, za, zb in (("nord", inner(bx0), DOOR_Z[0]), ("sud", DOOR_Z[1], SOUTH - T / 2)):
        bld.box_along(f"A14_piastrelle_bagno_divisorio_{nm}", mat_tiles, (bx0 + skin / 2, za), (bx0 + skin / 2, zb), 0.0, H, skin, tile=1.2)

    # partition: north and south of the doorway, lintel over it (white plaster, no door: Danilo's video)
    pz = diag_z(PART_X)
    bld.box_along(MARK, mat_white, (PART_X, pz), (PART_X, DOOR_Z[0]), 0.0, H, T * 0.8)
    bld.box_along("A13_divisorio_bagno_sud", mat_white, (PART_X, DOOR_Z[1]), (PART_X, SOUTH), 0.0, H, T * 0.8)
    bld.box_along("B44_ingresso_aperto_bagno_senza_porta", mat_white, (PART_X, DOOR_Z[0]), (PART_X, DOOR_Z[1]), 2.10, H, T * 0.8)
    for nm, za, zb in (("nord", pz, DOOR_Z[0]), ("sud", DOOR_Z[1], SOUTH)):
        bld.box_along(f"A13_battiscopa_divisorio_{nm}", mat_base, (PART_X, za), (PART_X, zb), 0.0, 0.09, T * 0.8 + 0.02)

    # stanzino: lintel over its opening, its ceiling tiles
    bld.box_along("A10_stanzino_fornelli_architrave", mat_white, (WEST, ALC[1]), (WEST, SOUTH), 2.10, H, T)
    alc = [(ALC[0] + T / 2, ALC[1] + T / 2), (WEST, ALC[1] + T / 2), (WEST, SOUTH - T / 2), (ALC[0] + T / 2, SOUTH - T / 2)]
    bld.polygon("A10_stanzino_fornelli_soffitto", mat_ceil, alc, H - 0.005, tile=1.79, up=False)

    # floor and ceiling over the room's inner outline; bathroom floor tiles over its part
    inside = offset_ring(ROOM, T / 2)
    bld.polygon("A03_pavimento_planner", mat_floor, inside, -0.002, tile=1.79)
    bld.polygon("A04_soffitto_planner", mat_ceil, inside, H, tile=1.79, up=False)
    bath = [(bx0, inner(bx0)), (bx1, inner(bx1)), (bx1, SOUTH - T / 2), (bx0, SOUTH - T / 2)]
    bld.polygon("A14_pavimento_bagno", mat_btile, bath, 0.003, tile=0.6)

    # the door leaf: Danilo's was a box of 8 shared vertices, so the room saw only the light strip of the transom at
    # the top of its texture, stretched (a grey door); now the dark brown planks with the Z brace show whole on each
    # face (glTF's v runs down the image)
    k0 = len(bld.meshes)
    bld.box_along("A07_porta_legno_scuro", 65, (0.58, 0.005), (1.52, 0.005), 0.0, 2.15, 0.07)
    name, mat, pos, uv, idx = bld.meshes[k0]
    uv = uv.copy()
    for f in range(4):                                    # the four sides, 4 vertices each
        q = slice(4 * f, 4 * f + 4)
        w = max(uv[q, 0].max(), 1e-6)
        uv[q, 0] = uv[q, 0] / w
        uv[q, 1] = 1.0 - pos[q, 1] / 2.15
    bld.meshes[k0] = (name, mat, pos, uv, idx)

    # ceiling lights: gym, living room, bathroom, stanzino (interior.ts lights the same spots)
    lights = [(1.85, 1.75), (4.15, 1.95), (5.15, 3.05), (7.60, 3.05), (-0.55, 3.78)]
    for k, (lx, lz) in enumerate(lights, 1):
        disc = [(lx + 0.17 * math.cos(t), lz + 0.17 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 16, endpoint=False)]
        bld.polygon(f"A11_plafoniera_{k}", 94, disc, H - 0.035, tile=1.0, up=False)
        bld.box_along(f"A11_plafoniera_stelo_{k}", 93, (lx - 0.02, lz), (lx + 0.02, lz), H - 0.035, H, 0.04)

    write(glb, drop, matrices, bld, [stone_tiles(), floor_tiles()])
    update_meta(glb, matrices)
    print("relaid out:", len(matrices), "nodes moved,", len(drop), "shell nodes rebuilt as", len(bld.meshes))


# --------------------------------------------------------------------------------------------------- GLB writing
# black things that had the door's wood texture (and no texture coordinates): Danilo's gym mat and bath mats
MATERIAL = {"C02_tappeto_nero_palestra": 13, "B43_tappeto_nero_bagno": 13}


def write(glb: Glb, drop: set[int], matrices: dict[int, list[float]], bld: Builder, pngs: list[bytes]):
    g = glb.g
    out_bin = bytearray()
    bvs, accs, meshes, nodes_out = [], [], [], []
    bv_map: dict[int, int] = {}
    acc_map: dict[int, int] = {}

    def add_view(data: bytes, target: int | None = None) -> int:
        while len(out_bin) % 4:
            out_bin.append(0)
        bv = {"buffer": 0, "byteOffset": len(out_bin), "byteLength": len(data)}
        if target:
            bv["target"] = target
        out_bin.extend(data)
        bvs.append(bv)
        return len(bvs) - 1

    def copy_view(i: int) -> int:
        if i not in bv_map:
            old = g["bufferViews"][i]
            j = add_view(glb.view(i), old.get("target"))
            if "byteStride" in old:
                bvs[j]["byteStride"] = old["byteStride"]
            bv_map[i] = j
        return bv_map[i]

    def copy_acc(i: int) -> int:
        if i not in acc_map:
            a = dict(g["accessors"][i])
            a["bufferView"] = copy_view(a["bufferView"])
            accs.append(a)
            acc_map[i] = len(accs) - 1
        return acc_map[i]

    for i, n in enumerate(g["nodes"]):
        if i in drop:
            continue
        mesh = g["meshes"][n["mesh"]]
        prims = []
        for p in mesh["primitives"]:
            q = dict(p)
            q["attributes"] = {k: copy_acc(v) for k, v in p["attributes"].items()}
            if "indices" in p:
                q["indices"] = copy_acc(p["indices"])
            for pre, mat in MATERIAL.items():
                if n["name"].startswith(pre):
                    q["material"] = mat
            prims.append(q)
        meshes.append({"name": mesh.get("name", n.get("name")), "primitives": prims})
        node = {"name": n["name"], "mesh": len(meshes) - 1}
        if i in matrices:
            node["matrix"] = [round(v, 7) for v in matrices[i]]
        nodes_out.append(node)

    for name, mat, pos, uv, idx in bld.meshes:
        pa = add_view(pos.tobytes(), 34962)
        accs.append({"bufferView": pa, "componentType": 5126, "count": len(pos), "type": "VEC3",
                     "min": pos.min(0).tolist(), "max": pos.max(0).tolist()})
        a_pos = len(accs) - 1
        ua = add_view(uv.tobytes(), 34962)
        accs.append({"bufferView": ua, "componentType": 5126, "count": len(uv), "type": "VEC2"})
        a_uv = len(accs) - 1
        ia = add_view(idx.astype(np.uint32).tobytes(), 34963)
        accs.append({"bufferView": ia, "componentType": 5125, "count": len(idx), "type": "SCALAR"})
        meshes.append({"name": name, "primitives": [{"attributes": {"POSITION": a_pos, "TEXCOORD_0": a_uv},
                                                     "indices": len(accs) - 1, "material": mat}]})
        nodes_out.append({"name": name, "mesh": len(meshes) - 1})

    images = []
    for im in g.get("images", []):
        im = dict(im)
        im["bufferView"] = copy_view(im["bufferView"])
        images.append(im)
    textures = list(g.get("textures", []))
    materials = [dict(m) for m in g["materials"]]
    for i in (2, 3, 5):        # black and dark grey: the weighted vest on the door, now in sight, has faces wound inwards
        materials[i]["doubleSided"] = True
    for k, (png, name, rough) in enumerate(zip(pngs, ("piastrelle_pietra_bagno", "pavimento_bagno_grigio"), (0.85, 0.5))):
        images.append({"bufferView": add_view(png), "mimeType": "image/png"})
        textures.append({"source": len(images) - 1, **({"sampler": textures[0]["sampler"]} if textures and "sampler" in textures[0] else {})})
        materials.append({"name": name, "pbrMetallicRoughness": {"baseColorTexture": {"index": len(textures) - 1},
                          "metallicFactor": 0.0, "roughnessFactor": rough}})

    out = {k: v for k, v in g.items() if k not in ("nodes", "meshes", "accessors", "bufferViews", "buffers", "scenes",
                                                   "images", "textures", "materials")}
    out.update({"nodes": nodes_out, "meshes": meshes, "accessors": accs, "bufferViews": bvs, "images": images,
                "textures": textures, "materials": materials, "scene": 0,
                "scenes": [{"nodes": list(range(len(nodes_out)))}], "buffers": [{"byteLength": len(out_bin)}]})
    js = json.dumps(out, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    while len(out_bin) % 4:
        out_bin.append(0)
    total = 12 + 8 + len(js) + 8 + len(out_bin)
    data = struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(js), 0x4E4F534A) + js + \
        struct.pack("<II", len(out_bin), 0x004E4942) + bytes(out_bin)
    GLB_B64.write_text(base64.encodebytes(data).decode())        # 76 columns, as the file always was


# ------------------------------------------------------------------------------------------- collision and notes
def update_meta(glb: Glb, matrices):
    meta = json.loads(META.read_text())
    walls = [[round(x, 3), round(z, 3)] for x, z in offset_ring(ROOM, T / 2)]
    collide = [
        {"deck": [round(ROOM[0][0], 2), 0, round(EAST, 2), round(SOUTH, 2)], "y": 0},
        {"deck": [round(ALC[0], 2), round(ALC[1], 2), round(WEST, 2), round(SOUTH, 2)], "y": 0},
        {"poly": walls, "top": H, "bottom": 0},
    ]

    def foot(prefixes, top, pad=0.0):
        idx = [i for i, n in enumerate(glb.names) if n.startswith(prefixes)]
        p = np.vstack([apply(matrices[i], glb.positions(i)) if i in matrices else glb.positions(i) for i in idx])
        return {"box": [round(p[:, 0].min() - pad, 2), round(p[:, 2].min() - pad, 2),
                        round(p[:, 0].max() + pad, 2), round(p[:, 2].max() + pad, 2)], "top": top}

    collide += [
        # partition north and south of the bathroom doorway
        {"box": [PART_X - 0.04, round(diag_z(PART_X), 2), PART_X + 0.04, DOOR_Z[0]], "top": H},
        {"box": [PART_X - 0.04, DOOR_Z[1], PART_X + 0.04, round(SOUTH, 2)], "top": H},
        foot(("G01_", "G02_"), 1.0),            # pendulum squat machine
        foot(("C01_",), 0.55),                  # platform with the spin bike
        foot(("D01_",), 2.2),                   # power rack
        foot(("C18_",), 0.75),                  # TV console
        foot(("E10_",), 0.7),                   # side table
        foot(("C25_",), 0.65),                  # rattan table
        foot(("G09_",), 0.9),                   # leg-extension bench
        foot(("D30_",), 0.5),                   # shoe bench
        foot(("F07_", "F16_"), 0.92),           # stanzino counter and fridge
        foot(("B29_",), 2.1),                   # shower
        foot(("B11_",), 0.85),                  # washbasin cabinet
    ]
    # the sofa as its four turned corners (base and chaise), not its bounding box
    idx = [i for i, n in enumerate(glb.names) if n.startswith(("E01_divano_base", "E01_divano_chaise", "E01_divano_bracciolo"))]
    p = np.vstack([apply(matrices[i], glb.positions(i)) for i in idx])[:, [0, 2]]
    hull = convex_hull([tuple(q) for q in np.round(p, 3)])
    collide.append({"poly": [[round(x, 2), round(z, 2)] for x, z in hull], "top": 0.75})
    meta["collide"] = collide
    src = meta["sources"][0]
    note = (" Laid out again on Danilo's Planner 5D plan (Progetto #16, planner5d.com, read through its public "
            "project API) by assets/src/houses/caprera_relayout.py: main room 7.95 x 4.23 m to the bathroom "
            "partition (it was 9.82 x 3.66), stanzino as the plan's alcove off the west wall's south end, bathroom "
            "1.43 m wide entered through the partition's middle; the furniture groups moved unchanged where the plan "
            "and the five videos put them, with Andrea's answers where the videos left doubts (rack under the window in the "
            "corner of the diagonal, the sofa against the diagonal all along up to the partition, made 4% shorter to "
            "fit, the bar holder right of the door, the stanzino's counter on its back wall facing the opening, shortened "
            "to the alcove's 0.80 m with one stack of bins as in video V2, along the south wall the spin bike, then "
            "the rings, then the TV console up to the corner): pendulum and leg bench on the west wall, shoe bench "
            "right of the door, the corner shelves on the white partition south of the bathroom doorway with the "
            "rattan table in front, poster wall on the partition with the side table in front of it; the entrance "
            "door set into an opening of the north wall (it stood behind it) with its brown planks mapped whole; Danilo's second window over the sofa left out (the plan "
            "has one); bathroom walls in dark split-stone tiles and a light grey tiled floor as in video V5; the ceiling raised "
            "from 2.70 to 3 m (Andrea), the slatted panels with it up to the ceiling.")
    if "Laid out again" not in src["note"]:
        src["note"] += note
    META.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")


def convex_hull(points):
    pts = sorted(set(points))
    if len(pts) < 3:
        return pts

    def half(seq):
        h = []
        for p in seq:
            while len(h) >= 2 and cross(h[-2], h[-1], p) <= 0:
                h.pop()
            h.append(p)
        return h
    lower, upper = half(pts), half(reversed(pts))
    return lower[:-1] + upper[:-1]


if __name__ == "__main__":
    main()
