"""Monument in Piazza Pegli, Carloforte: an ochre sandstone aedicule on a granite stepped base, a round
arch with a wrought-iron gate on each side, rusticated piers, a pedimented frontispiece and an attic,
stepped square tiers, a bell-shaped drum, a banded stone ball and a bronze eagle with raised wings on top.

Reference: own photo own-13931688a093 (front view from the north, December 2026, see reference/photos), the 2008
LiDAR DSM (top at 12.9 m above the square, body about 4.6 m wide) and the 2022 orthophoto (position, the
square's axis). No survey on site: sizes are read off the photo with the pixel scale below, which is fitted
to the LiDAR. The side faces are not in the photo: they are drawn like the front (the back is open too,
the sky shows through the arch).

Textures: the photo itself, projected on the model. Every vertex is sent back to the pixel of the photo
where it is seen (front view), so the bossage, mouldings, rings and weathering come from the real monument;
the sky and the view through the arch are filled with the stone around them and the light is evened out.

Model frame: front face (the one in the photo) on z = -W/2 facing -z, x across it, y up, origin on the
ground at the centre of the base. Run: python assets/src/pegli.py -> assets/models/monumento_pegli/model.glb
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage
from shapely.geometry import Point, Polygon, box as sbox
from trimesh.visual.material import PBRMaterial

import library as L
from library import lathe, tube

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "assets" / "models" / "monumento_pegli"
PHOTO_ID = "own-13931688a093"            # reference/photos/<id>.jpg (written by contrib add_own_photo)
PHOTO = ROOT / "reference" / "photos" / f"{PHOTO_ID}.jpg"

# ----------------------------------------------------------------------------- photo scale
# Pixel coordinates below are in the original 2212 x 1659 photo; the reference copy is scaled to fit.
PW = 2212
CX = 1141            # axis of the monument in the photo
Y_FOOT = 1400        # foot of the body (top of the steps)
STEPS = 0.68         # 4 granite steps of 0.17 m
K_TOP = 1.352        # vertical stretch at the top of the photo (camera tilted up); fitted to the LiDAR top, 12.9 m


def s_h(ypx):
    """Pixels per metre across, at photo row ypx: the body is 512 px wide at its foot and 460 px under the
    cornice for 4.6 m, so the scale shrinks upwards with the distance."""
    return 100.0 + 0.025 * (np.asarray(ypx, float) - 960.0)


_ROWS = np.arange(380.0, Y_FOOT + 1.0)
_K = 1.0 + (K_TOP - 1.0) * (Y_FOOT - _ROWS) / 1010.0
_dh = _K / s_h(_ROWS)                     # metres per pixel row
_H = STEPS + np.concatenate([np.cumsum((_dh[1:] + _dh[:-1])[::-1] / 2)[::-1], [0.0]])


def H(ypx):
    """height above the ground (m) of photo row ypx on the monument's axis"""
    return float(np.interp(ypx, _ROWS, _H))


def ROW(h):
    """inverse of H: the photo row of a height"""
    return np.interp(h, _H[::-1], _ROWS[::-1])


def M(px, ypx):
    """a horizontal size in pixels at row ypx, in metres"""
    return float(px / s_h(ypx))


W = 2 * M(256, Y_FOOT)                     # body width at the foot, 4.6 m
T = 0.8                                    # wall thickness of the piers
OPEN_W = 2 * M(107, 1300)                  # arch opening, about 2.0 m
SPRING = H(1015) - OPEN_W / 2              # semicircular arch: top at photo row 1015
TOP_BODY = H(955)                          # under the main cornice

# ----------------------------------------------------------------------------- textures from the photo
ATLAS_BOX = (880, 380, 1420, 1410)         # monument crop of the photo, original pixels
STONE_RGB = np.array([194, 164, 124], float)   # mean colour of the sandstone in daylight (the photo is backlit)


def _photo():
    im = Image.open(PHOTO).convert("RGB")
    return im, im.width / PW


def _fill(a, hole):
    """Fill the masked pixels with the colours around them (normalised blur, growing radius)."""
    a = a.copy()
    known = ~hole
    for r in (2, 4, 8, 16, 32, 64):
        w = ndimage.gaussian_filter(known.astype(float), r)
        acc = np.stack([ndimage.gaussian_filter(a[..., c] * known, r) for c in range(3)], -1)
        est = acc / np.maximum(w[..., None], 1e-6)
        take = ~known & (w > 0.05)
        a[take] = est[take]
        known = known | take
    return a


def atlas() -> tuple[Image.Image, tuple]:
    """The monument cut out of the photo, sky and arch opening replaced by stone, light evened out."""
    im, f = _photo()
    x0, y0, x1, y1 = ATLAS_BOX
    crop = im.crop(tuple(int(round(v * f)) for v in ATLAS_BOX)).resize((x1 - x0, y1 - y0), Image.LANCZOS)
    a = np.asarray(crop, float)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    lum = a.mean(-1)
    sky = (lum > 150) | ((b > r - 6) & (lum > 95))
    sky = ndimage.binary_dilation(ndimage.binary_opening(sky, iterations=1), iterations=2)
    # the arch opening (gate, tree, sea): the interior faces sample it, so it becomes stone too
    yy, xx = np.mgrid[y0:y1, x0:x1]
    opening = ((np.abs(xx - CX) < 108) & (yy > 1015 + 107) & (yy < Y_FOOT)) | \
              (np.hypot(xx - CX, yy - (1015 + 107)) < 108)
    hole = sky | opening
    a = _fill(a, hole)
    # even out the light (backlit, darker at the bottom): keep the shading of the stonework relative to its
    # surroundings, softened, and give it the colour of the sandstone in daylight with a little of its own
    lum = a.mean(-1)
    lumb = ndimage.gaussian_filter(lum, 70)
    detail = np.clip(lum / np.maximum(lumb, 1.0), 0.2, 2.5) ** 0.75
    own = a / np.maximum(lum[..., None], 1.0)
    col = 0.3 * own + 0.7 * (STONE_RGB / STONE_RGB.mean())
    out = np.clip(detail[..., None] * col * STONE_RGB.mean(), 0, 255)
    img = Image.fromarray(out.astype(np.uint8))
    return _jpeg(img), (x0, y0, x1, y1)


def _jpeg(img, q=86):
    import io
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "JPEG", quality=q)
    buf.seek(0)
    out = Image.open(buf)
    out.load()
    return out


def granite_tex(n=256):
    """grey granite of the steps: speckles of white feldspar and black mica"""
    rnd = np.random.default_rng(11)
    a = np.full((n, n, 3), (176, 174, 168), np.float32)
    a += ndimage.gaussian_filter(rnd.normal(0, 14, (n, n)), 1.2)[..., None]
    for col, k in (((228, 226, 220), 0.06), ((70, 70, 72), 0.05)):
        m = rnd.random((n, n)) < k
        a[m] = col
    a = ndimage.gaussian_filter(a, (0.6, 0.6, 0))
    return _jpeg(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)))


def gate_tex(w=512, h=448):
    """Wrought-iron gate of the photo: double leaf, frame, two rows of C-scrolls and rosettes, upright bars,
    the meeting post rising to a small cross. RGBA, transparent around the iron."""
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    iron = (32, 32, 34, 255)
    top = 70                                   # the gate body starts under the cross
    lw = 7
    d.rectangle([4, top, w - 5, h - 5], outline=iron, width=lw)
    d.line([(w // 2, top - 50), (w // 2, h - 5)], fill=iron, width=12)                  # meeting post
    d.line([(w // 2 - 24, top - 32), (w // 2 + 24, top - 32)], fill=iron, width=9)      # cross
    d.line([(w // 2, top - 70), (w // 2, top - 50)], fill=iron, width=9)
    d.ellipse([w // 2 - 14, top - 14, w // 2 + 14, top + 14], outline=iron, width=6)
    for y in (top + 120, h - 70):
        d.line([(4, y), (w - 5, y)], fill=iron, width=lw)
    for x in range(30, w - 20, 34):                                                     # upright bars
        if abs(x - w // 2) > 16:
            d.line([(x, top + 120), (x, h - 70)], fill=iron, width=5)
    for half in (0, 1):                                                                # scroll bands
        x0 = 10 + half * (w // 2)
        for k in range(4):
            cx = x0 + 31 + k * 60
            for cy in (top + 60, h - 38):
                r = 26 if cy < h - 40 else 22
                d.arc([cx - r, cy - r, cx + r, cy + r], 200, 520, fill=iron, width=6)
                d.arc([cx - r // 2, cy - r // 2, cx + r // 2, cy + r // 2], 20, 320, fill=iron, width=5)
                d.ellipse([cx - 5, cy - 5, cx + 5, cy + 5], fill=iron)
    return im


# ----------------------------------------------------------------------------- projected UVs


class Proj:
    """UVs that send each vertex to the photo pixel where it is seen (front view along +z). Faces turned
    mostly to the sides, up or down are read sideways (the coordinate along the face is z): their pixels
    are the piers and the edges of the stonework, never the arch opening."""

    def __init__(self, box):
        self.x0, self.y0, self.x1, self.y1 = box

    def uv(self, P, N):
        P, N = np.asarray(P, float), np.asarray(N, float)
        side = np.abs(N[:, 2]) < np.maximum(np.abs(N[:, 0]), np.abs(N[:, 1]))
        a = np.where(side, P[:, 2], P[:, 0])
        row = ROW(np.clip(P[:, 1], STEPS, _H.max()))
        col = CX - 0.96 * a * s_h(row)          # a little inside the silhouette: no sky or palm at the edges
        u = (col - self.x0) / (self.x1 - self.x0)
        v = 1.0 - (row - self.y0) / (self.y1 - self.y0)
        return np.stack([np.clip(u, 0.002, 0.998), np.clip(v, 0.002, 0.998)], -1)


class Model:
    """Meshes by material; each mesh is 'photo' (projected UVs), 'tile' (planar UVs in metres / tile)
    or 'own' (its metadata['uv'])."""

    def __init__(self, mats, proj):
        self.mats, self.proj, self.parts = mats, proj, {}

    def add(self, mat, *meshes, smooth=False, tile=None):
        for m in meshes:
            m.metadata["smooth"] = smooth
            if tile is not None:
                m.metadata["tile"] = tile
            self.parts.setdefault(mat, []).append(m)

    def _uv(self, mat, m):
        if "uv" in m.metadata:
            return np.asarray(m.vertices), np.asarray(m.faces), np.asarray(m.metadata["uv"], float)
        if not m.metadata.get("smooth"):
            m = m.copy()
            m.unmerge_vertices()
            N = np.repeat(m.face_normals, 3, axis=0)
            order = np.asarray(m.faces).reshape(-1)
            Nv = np.zeros((len(m.vertices), 3)); Nv[order] = N
        else:
            Nv = m.vertex_normals
        V, F = np.asarray(m.vertices), np.asarray(m.faces)
        if mat in ("stone", "stone_dark"):
            return V, F, self.proj.uv(V, Nv)
        t = m.metadata.get("tile", 0.5)
        ax = np.argmax(np.abs(Nv), axis=1)
        uv = np.where(ax[:, None] == 0, V[:, [2, 1]], np.where(ax[:, None] == 1, V[:, [0, 2]], V[:, [0, 1]]))
        return V, F, uv / t

    def save(self, path: Path):
        scene = trimesh.Scene()
        tris = 0
        for mat, meshes in self.parts.items():
            Vs, Fs, UVs, n = [], [], [], 0
            for m in meshes:
                V, F, uv = self._uv(mat, m)
                Vs.append(V); Fs.append(F + n); UVs.append(uv); n += len(V)
            mesh = trimesh.Trimesh(np.vstack(Vs), np.vstack(Fs), process=False)
            mesh.visual = trimesh.visual.TextureVisuals(uv=np.vstack(UVs), material=self.mats[mat])
            scene.add_geometry(mesh, node_name=f"pegli_{mat}", geom_name=f"pegli_{mat}")
            tris += len(mesh.faces)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(scene.export(file_type="glb"))
        lo, hi = scene.bounds
        return tris, [round(float(v), 2) for v in hi - lo]


# ----------------------------------------------------------------------------- geometry helpers

def bx(x0, x1, y0, y1, z0, z1):
    return L.box(abs(x1 - x0), abs(y1 - y0), abs(z1 - z0), ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))


def sq(half, y0, y1):
    """square block centred on the axis"""
    return bx(-half, half, y0, y1, -half, half)


def frustum(h0, h1, y0, y1):
    """square frustum (the sloping course above the attic)"""
    m = lathe([(h0 * math.sqrt(2), y0), (h1 * math.sqrt(2), y1)], seg=4)
    m.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 4, [0, 1, 0]))
    return m


def around(meshes_fn):
    """the same piece on the four faces (front, then turned by 90 degrees)"""
    out = []
    for k in range(4):
        R = trimesh.transformations.rotation_matrix(k * math.pi / 2, [0, 1, 0])
        out += [m.apply_transform(R) for m in meshes_fn()]
    return out


def arch_hole():
    r = OPEN_W / 2
    return sbox(-r, STEPS - 0.01, r, SPRING).union(Point(0, SPRING).buffer(r, 24))


def wall(x0, x1, y0, y1, z_out, depth, hole=None):
    """a slab of the body in the XY plane between z_out and z_out + depth, with the arch cut out"""
    p = sbox(x0, y0, x1, y1)
    if hole is not None:
        p = p.difference(hole)
    m = trimesh.creation.extrude_polygon(p, depth)
    m.apply_translation((0, 0, z_out))
    return m


# ----------------------------------------------------------------------------- the monument

def steps(m):
    """four granite steps, 0.17 m rise and 0.35 m tread, square around the body"""
    w = W + 0.5
    for k in range(4):
        half = w / 2 + (3 - k) * 0.35
        m.add("granite", sq(half, k * 0.17, (k + 1) * 0.17), tile=0.6)


def body(m):
    h = W / 2
    hole = arch_hole()
    # front and back slabs over the full width, sides between them
    for s in (-1, 1):
        sl = wall(-h, h, STEPS, TOP_BODY, -h, T, hole)
        if s == 1:
            sl.apply_transform(trimesh.transformations.rotation_matrix(math.pi, [0, 1, 0]))
        m.add("stone", sl)
        sd = wall(-h + T, h - T, STEPS, TOP_BODY, -h, T, hole)
        sd.apply_transform(trimesh.transformations.rotation_matrix(s * math.pi / 2, [0, 1, 0]))
        m.add("stone", sd)
    # corner pilasters standing proud of both faces, smooth plinth and its moulding (the piers only)
    pil = 0.08
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.add("stone", bx(sx * (h - 0.5), sx * (h + pil), H(1300), TOP_BODY, sz * (h - 0.5), sz * (h + pil)))
    r = OPEN_W / 2

    def plinth():
        return [bx(-h - 0.05, -r, STEPS, H(1300), -h - 0.05, -h + 0.2), bx(r, h + 0.05, STEPS, H(1300), -h - 0.05, -h + 0.2),
                bx(-h - 0.1, -r, H(1300) - 0.06, H(1300) + 0.06, -h - 0.1, -h + 0.2),
                bx(r, h + 0.1, H(1300) - 0.06, H(1300) + 0.06, -h - 0.1, -h + 0.2)]
    m.add("stone", *around(plinth))

    def archivolt():
        ring = Point(0, SPRING).buffer(r + 0.24, 32).difference(Point(0, SPRING).buffer(r, 32)).intersection(
            sbox(-2 * r, SPRING, 2 * r, SPRING + 2 * r))
        a = trimesh.creation.extrude_polygon(ring, 0.07)
        a.apply_translation((0, 0, -h - 0.07))
        # keystone tablet above the arch: wide at the top, narrow at the arch (photo rows 915-990)
        yk0, yk1 = H(990), H(915)
        tab = trimesh.creation.extrude_polygon(Polygon([(-M(40, 990), yk0), (M(40, 990), yk0), (M(92, 915), yk1),
                                                        (-M(92, 915), yk1)]), 0.2)
        tab.apply_translation((0, 0, -h - 0.2))
        # impost blocks at the springing
        imp = [bx(sx * r, sx * (r + 0.3), SPRING - 0.08, SPRING + 0.08, -h - 0.05, -h + T) for sx in (-1, 1)]
        return [a, tab] + imp
    m.add("stone", *around(archivolt))
    # vaulted ceiling of the small room inside, and the room's floor in marble
    m.add("stone_dark", sq(h - T + 0.01, SPRING + r + 0.2, TOP_BODY))
    m.add("marble", sq(h - T + 0.02, STEPS, STEPS + 0.02), tile=0.4)


def cornice_and_attic(m):
    y = TOP_BODY
    for hw_px, row in ((238, 945), (228, 930), (217, 915)):             # main cornice, three courses
        y1 = H(row - 13) if row != 915 else H(902)
        m.add("stone", sq(M(hw_px, row), y, y1))
        y = y1
    # pedimented frontispiece in front of the attic: raking cornice from row 905 to the apex at row 857
    eave, apex = H(905), H(857)
    hw = M(140, 905)

    def pediment():
        tri = Polygon([(-hw - 0.15, eave), (hw + 0.15, eave), (0, apex + 0.1)])
        inner = Polygon([(-hw + 0.25, eave + 0.12), (hw - 0.25, eave + 0.12), (0, apex - 0.18)])
        t = trimesh.creation.extrude_polygon(tri.difference(inner), 0.22)
        t.apply_translation((0, 0, -M(189, 875) - 0.22))
        face = trimesh.creation.extrude_polygon(Polygon([(-hw, H(1000)), (hw, H(1000)), (hw, eave), (-hw, eave)]), 0.11)
        face.apply_translation((0, 0, -W / 2 - 0.11))
        return [t, face]
    m.add("stone", *around(pediment))
    m.add("stone", sq(M(189, 875), y, H(850)))                           # attic
    m.add("stone", sq(M(175, 838), H(850), H(835)))                       # step
    m.add("stone", frustum(M(172, 830), M(150, 812), H(835), H(810)))     # sloping course
    m.add("stone", sq(M(143, 805), H(810), H(795)))                       # cornice
    m.add("stone", sq(M(137, 750), H(795), H(705)))                       # square block
    m.add("stone", sq(M(140, 790), H(800), H(788)))                       # its moulded foot
    m.add("stone", sq(M(124, 690), H(705), H(668)))                       # upper step


def crown(m):
    """bell-shaped drum, neck and the banded ball, traced on the photo's silhouette (row, half-width px)"""
    prof = [(668, 110), (660, 108), (652, 106), (650, 103), (640, 102), (632, 98), (630, 94), (620, 90), (610, 81),
            (600, 76), (590, 68), (585, 65), (578, 66), (570, 70), (560, 74), (552, 79), (548, 82), (544, 80),
            (530, 80), (510, 80), (502, 79), (499, 82), (494, 82), (491, 78), (480, 74), (470, 70), (460, 62),
            (450, 50), (444, 30), (442, 22), (441.5, 0)]
    pts = [(M(hw, row), H(row)) for row, hw in prof]
    m.add("stone", lathe(pts, seg=40), smooth=True)
    # bronze eagle with raised wings on a short perch (rows 442-390)
    y0, y1 = H(442), H(390)
    m.add("bronze", L.disc(0.07, 0.2, (0, y0 + 0.1, 0)), smooth=True)
    bod = trimesh.creation.icosphere(2, 0.13); bod.apply_scale((1.0, 1.6, 0.9)); bod.apply_translation((0, y0 + 0.38, 0))
    head = trimesh.creation.icosphere(2, 0.065); head.apply_translation((0, y0 + 0.64, -0.06))
    beak = L.tube([(0, y0 + 0.63, -0.11), (0, y0 + 0.6, -0.16)], 0.025, 5, 0.005)
    tail = trimesh.creation.extrude_polygon(Polygon([(-0.07, 0), (0.07, 0), (0.12, -0.2), (-0.12, -0.2)]), 0.03)
    tail.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    tail.apply_translation((0, y0 + 0.24, 0.1))
    m.add("bronze", bod, head, beak, tail, smooth=True)
    span = M(27, 400)
    for sx in (-1, 1):
        k, top = span / 0.34, y1 - y0 - 0.42           # raised wing: tip at the top, feathers along the inner edge
        wing = Polygon([(0.05 * k, 0.0), (0.30 * k, 0.12), (0.34 * k, 0.3 * top / 0.48), (0.30 * k, top),
                        (0.24 * k, 0.40 * top / 0.48), (0.20 * k, 0.44 * top / 0.48), (0.16 * k, 0.30 * top / 0.48),
                        (0.12 * k, 0.30 * top / 0.48), (0.06 * k, 0.12)])
        wm = trimesh.creation.extrude_polygon(wing, 0.035)
        if sx < 0:
            wm.apply_transform(trimesh.transformations.reflection_matrix((0, 0, 0), (1, 0, 0)))
            wm.invert()
        wm.apply_transform(trimesh.transformations.rotation_matrix(sx * -0.25, [0, 1, 0]))
        wm.apply_translation((0, y0 + 0.42, -0.02))
        m.add("bronze", wm)


def gates(m):
    r = OPEN_W / 2
    gh = H(1245) - STEPS                      # the cross reaches photo row 1245

    def gate():
        q = L.uv_quad((-r, STEPS, -W / 2 + T / 2), (r, STEPS, -W / 2 + T / 2), (r, STEPS + gh, -W / 2 + T / 2),
                      (-r, STEPS + gh, -W / 2 + T / 2))
        return [q]
    for q in around(gate):
        m.add("gate", q)


def build():
    tex, box = atlas()
    mats = {
        "stone": PBRMaterial(name="pegli_stone", baseColorTexture=tex, metallicFactor=0.0, roughnessFactor=0.9),
        "stone_dark": PBRMaterial(name="pegli_stone_dark", baseColorTexture=tex, baseColorFactor=[150, 140, 130, 255],
                                  metallicFactor=0.0, roughnessFactor=0.95),
        "granite": PBRMaterial(name="pegli_granite", baseColorTexture=granite_tex(), metallicFactor=0.0, roughnessFactor=0.7),
        "marble": PBRMaterial(name="pegli_marble", baseColorFactor=[226, 222, 212, 255], metallicFactor=0.0, roughnessFactor=0.4),
        "bronze": PBRMaterial(name="pegli_bronze", baseColorFactor=[58, 66, 56, 255], metallicFactor=0.7, roughnessFactor=0.5),
        "gate": PBRMaterial(name="pegli_gate", baseColorTexture=gate_tex(), metallicFactor=0.4, roughnessFactor=0.55,
                            alphaMode="MASK", alphaCutoff=0.5, doubleSided=True),
    }
    m = Model(mats, Proj(box))
    steps(m); body(m); cornice_and_attic(m); crown(m); gates(m)
    return m


if __name__ == "__main__":
    tris, size = build().save(OUT / "model.glb")
    print(tris, "triangles", size, f"{(OUT / 'model.glb').stat().st_size / 1e6:.2f} MB")
