"""Via Porcile 43, the yellow house with the external stair next to the Archiotto, in detail: from the owner's photos
IMG_4248, 4249 (archiotto-via-portcile-via-garibaldi/, 7 December 2026) and the owner's video of the house (December
2026; the frames used are in video_43/, the surname on the house-number tile blurred).

- via_porcile_43: the house. Its front is IMG_4249 rectified with the photo's camera (rotation from the front's
  vanishing points, 14 mm; placed by the front's 4.2 m between the LiDAR roof steps), a true perspective mapping.
  What the photo shows in front of the wall is taken out of the texture and modelled: the stair's parapet hides the
  ground floor (the wall behind it is the plaster and the dark roughcast dado of the video), the awning, the tiles,
  the bell, the balcony and its awning frame, the downpipe. Openings: the door, the balcony's French window, the small window on the
  landing.
- via_porcile_43_dettagli: everything in front of the wall, measured on the rectified photos (both photos'
  cameras, so things out of the wall's plane are triangulated) and drawn from the video:
  * the door: granite reveals and threshold, the green door of 2 x 5 raised panels with its curved brass pull and
    lock, the frosted sidelight, the green marble-like transom;
  * the house-number tile (blurred surname), the bronze bell on its iron bar, the "attenti al cane" tile with the
    sleeping dog;
  * the landing window: green louvred shutter in its frame, granite sill;
  * the awning over the door (mostly rolled up), the balcony on three scrolled corbels with its iron railing and
    the frame of its drop-arm awning (two arms and a front bar 1.5 m out, the cloth taken down), the French
    window's moulded frame, the downpipe with its red couplings, the two striped domes on the roof;
  * the masonry stair: landing 1.76 m above the gate's plinth, 7 risers of 0.25 m down to the east between the
    house and a parapet 1.38 m out (its front is the photo: plaster over a dark roughcast base, the green door of
    the room under the landing, the meter box), granite cap and corner post, marble steps;
  * the iron gate at the stair's foot (arched top rail, spear finials, collars, latch, letter box) on its
    concrete plinth, closed as in every photo;
  * the aloe in its pot by the gate (video, IMG_4247).
  The bicycle parked on the landing in the video and the scooter in the street are not modelled.

Run: .venv/bin/python assets/src/porcile43.py -> assets/models/via_porcile_43{,_dettagli}/model.{glb,json}
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter
from shapely.geometry import Polygon

sys.path.insert(0, str(Path(__file__).resolve().parent))
from houses import (MODELS, PHOTOS, Builder, as_jpeg, build_house, hexrgb, homography,  # noqa: E402
                    load_photo, mat)
from library import lathe, tube  # noqa: E402
import archiotto  # noqa: E402

SRC = "survey:photos by the repository owner, Via Porcile, 7 December 2026"
VIDEO = "survey:video of Via Porcile 43 by the repository owner, December 2026 (frames in video_43/)"
VID = "archiotto-via-portcile-via-garibaldi/video_43/"

# ----------------------------------------------------------------------------------------------- the photo's camera
# IMG_4249 (14 mm, 4284 x 5712): K from the EXIF focal length, R from the front's vertical and horizontal vanishing
# points (assets/src/vprect.py's method); the camera stands 4.77 m out from the front, which puts the front's
# 4.2 m (LiDAR roof steps x 3311.7 - 3315.9) between its two neighbours' edges, and 1.0 m above the street at the
# lavender house's garage door. Wall frame: a = X - xc, b = Yc - Y (down), c = zc - Z (into the wall).
K = np.array([[2310.15, 0.0, 2142.0], [0.0, 2310.15, 2856.0], [0.0, 0.0, 1.0]])
R = np.array([[0.845916, -0.033211, 0.532281], [-0.117717, 0.961816, 0.24709], [-0.520163, -0.271676, 0.809706]])
CAM = (3317.04, 7.005, -709.28)      # X, Y (absolute height), Z of IMG_4249's camera

FZ = -714.05          # the front
X0, X1 = 3311.7, 3315.9
Y_HOUSE = 5.55        # the house model's base (absolute)
PZ = -712.67          # the parapet's street face, 1.38 m out (the parapet's west end and its foot on the street)
PT = 0.22             # parapet thickness
LAND = 7.52           # landing (absolute): the door's sill 7.54, the brass pull 0.9 m above it (IMG_4248)
PLINTH = 5.76         # top of the gate's plinth
RISER, N_RISERS = (LAND - PLINTH) / 7, 7
X_LAND = 3314.70      # the landing's edge (first riser), just past the door
TREAD = 0.30
XG = 3316.85          # the gate's plane (IMG_4248 and 4249)
PAR_TOP, PAR_SLOPE0, PAR_END, PAR_END_TOP = 8.40, 3314.95, 3316.97, 7.05
DADO = 8.05           # top of the dark roughcast dado on the front, along the landing and the flight


def px(X, Y, Z):
    """world point(s) -> IMG_4249 pixels"""
    P = np.stack([np.asarray(X, float) - CAM[0], CAM[1] - np.asarray(Y, float), CAM[2] - np.asarray(Z, float)], -1)
    q = P @ R.T @ K.T
    return q[..., :2] / q[..., 2:3]


def plane_view(photo, Z, x0, x1, y0, y1, k):
    """front view of the vertical plane Z (world X x0..x1, absolute heights y0..y1), k px per metre: the plane's
    homography to the photo, so lines stay straight and lengths true"""
    w, h = int(round((x1 - x0) * k)), int(round((y1 - y0) * k))
    corners = [(x0, y1), (x1, y1), (x1, y0), (x0, y0)]
    quad = [tuple(px(X, Y, Z)) for X, Y in corners]
    H = homography([(0, 0), (w, 0), (w, h), (0, h)], quad)
    return photo.transform((w, h), Image.PERSPECTIVE, tuple((H / H[2, 2]).ravel()[:8]), Image.BICUBIC)


def onwall(X, Y, Z):
    """where the photo's ray through a point in front of the wall meets the front (what it hides there)"""
    t = (CAM[2] - FZ) / (CAM[2] - Z)
    return CAM[0] + (X - CAM[0]) * t, CAM[1] + (Y - CAM[1]) * t


# ----------------------------------------------------------------------------------------------- textures

RNG = np.random.default_rng(43)


def speckle(base, specks, n=256, blur=0.6, grain=10):
    """stone with grains: base colour, then (colour, share, size) speckles"""
    a = np.empty((n, n, 3)); a[:] = base
    a += RNG.normal(0, grain, (n, n, 1))
    for col, share, size in specks:
        m = RNG.random((n, n)) < share
        if size > 1:
            m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(size))) > 0
        a[m] = col
    img = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    return img.filter(ImageFilter.GaussianBlur(blur)) if blur else img


def granite():
    """the pink-grey speckled granite of the door's reveals, the sills, the cap and the corner post (video)"""
    return speckle((198, 184, 174), [((92, 86, 84), 0.05, 3), ((236, 232, 228), 0.06, 3), ((176, 132, 122), 0.05, 3),
                                     ((60, 56, 56), 0.02, 1)], blur=0.7)


def roughcast(base=(88, 80, 76)):
    """the dark grey roughcast of the parapet's base and the front's dado"""
    img = speckle(base, [((58, 52, 50), 0.10, 3), ((122, 114, 108), 0.07, 3)], blur=0.9, grain=14)
    return img


def graniglia():
    """the landing's floor: grey terrazzo grit (video)"""
    return speckle((152, 148, 142), [((88, 84, 82), 0.10, 3), ((214, 210, 204), 0.10, 3), ((122, 100, 92), 0.04, 3)], blur=0.5)


def marble():
    """the steps' cream marble with grey clouds (video)"""
    n = 256
    a = np.empty((n, n, 3)); a[:] = (216, 210, 198)
    cloud = np.asarray(Image.fromarray(RNG.integers(0, 255, (n // 8, n // 8)).astype(np.uint8)).resize((n, n), Image.BICUBIC), float)
    a -= ((cloud - 128) / 128 * 16)[..., None] * np.array([1.0, 1.0, 1.1])
    a += RNG.normal(0, 4, (n, n, 1))
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def tile_crop(rel, quad, w, h):
    """a flat thing filmed almost frontally, cut out of a video frame by its four corners TL TR BR BL"""
    img = load_photo(rel)
    H = homography([(0, 0), (w, 0), (w, h), (0, h)], quad)
    return img.transform((w, h), Image.PERSPECTIVE, tuple((H / H[2, 2]).ravel()[:8]), Image.BICUBIC)


# ----------------------------------------------------------------------------------------------- the front texture

K_TEX = 190                       # px per metre (4.2 x 10.6 m -> 798 x 2014)
FRONT_Y1 = 16.15                  # top of the cornice (absolute; LiDAR roof 9.6-9.9 m over the street)


def nconv(a, w, sig):
    """normalized convolution: a's mean around each pixel over the pixels where w (0..1), and the weight found"""
    den = gaussian_filter(w, sig)
    num = np.stack([gaussian_filter(a[..., k] * w, sig) for k in range(a.shape[2])], -1)
    return num / np.maximum(den, 1e-6)[..., None], den


def laplace_fill(a, known, k=3):
    """smooth membrane over the pixels not known (harmonic: it meets the known plaster around every hole without a
    seam), solved at 1/k resolution with the known values held"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.linalg import spsolve
    H, W = known.shape
    h, w = -(-H // k), -(-W // k)
    pad = lambda x: np.pad(x, [(0, h * k - H), (0, w * k - W)] + [(0, 0)] * (x.ndim - 2), mode="edge")  # noqa: E731
    kn = pad(known.astype(float)).reshape(h, k, w, k).mean((1, 3))
    val = (pad(a * known[..., None]).reshape(h, k, w, k, -1).sum((1, 3)) /
           np.maximum(pad(known.astype(float)).reshape(h, k, w, k).sum((1, 3)), 1e-6)[..., None])
    fixed = kn > 0.5
    idx = -np.ones((h, w), int)
    unk = np.argwhere(~fixed)
    idx[~fixed] = np.arange(len(unk))
    rows, cols, vals = [], [], []
    rhs = np.zeros((len(unk), a.shape[2]))
    for n, (i, j) in enumerate(unk):
        nb = [(i + di, j + dj) for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)) if 0 <= i + di < h and 0 <= j + dj < w]
        rows.append(n); cols.append(n); vals.append(len(nb))
        for p_, q_ in nb:
            if fixed[p_, q_]:
                rhs[n] += val[p_, q_]
            else:
                rows.append(n); cols.append(idx[p_, q_]); vals.append(-1.0)
    A = coo_matrix((vals, (rows, cols)), shape=(len(unk), len(unk))).tocsc()
    sol = val.copy()
    x = spsolve(A, rhs)
    sol[~fixed] = x.reshape(len(unk), -1)
    up = np.asarray(Image.fromarray(np.clip(sol, 0, 255).astype(np.uint8)).resize((w * k, h * k), Image.BILINEAR), float)
    return up[:H, :W]


def plaster_grain(lum, ok, shape, rng, n=64):
    """the photo's own plaster grain and mottling (its luminance less a 6 px blur), in random patches from where it
    is plaster, turned and mirrored at random, cross-faded: a zero-mean relief to put on a smooth fill"""
    H, W = shape
    hf = lum - gaussian_filter(lum, 6)
    hf = np.clip(hf, -3 * hf[ok].std(), 3 * hf[ok].std())          # no nail holes or cable dots repeated
    cand = [(i, j) for i in range(0, lum.shape[0] - n, n // 4) for j in range(0, lum.shape[1] - n, n // 4)
            if ok[i:i + n, j:j + n].mean() > 0.98]
    out = np.zeros((H + n, W + n)); wsum = np.zeros((H + n, W + n))
    win = np.outer(np.hanning(n), np.hanning(n)) + 1e-3
    for i in range(0, H, n // 2):
        for j in range(0, W, n // 2):
            ci, cj = cand[rng.integers(len(cand))]
            p = np.rot90(hf[ci:ci + n, cj:cj + n], rng.integers(4))
            out[i:i + n, j:j + n] += (p[:, ::-1] if rng.random() < 0.5 else p) * win
            wsum[i:i + n, j:j + n] += win ** 2
    return (out / np.sqrt(np.maximum(wsum, 1e-6)))[:H, :W]


# the photo's warm cast (the pink corner palazzo's light, the camera's balance) taken off with the video, filmed in
# the shade close to the wall: the upper floor a soft yellow, the ground floor a pale grey-beige, the parapet grey
UPPER, LOWER, PARAPET = (214, 178, 118), (196, 186, 170), (172, 168, 160)
SUN_ROW = 339                     # IMG_4249: the sun on the top of the front, a level shadow edge 14.37 m up


def front_image():
    photo = load_photo("archiotto-via-portcile-via-garibaldi/IMG_4249.jpg")
    img = plane_view(photo, FZ, X0, X1, Y_HOUSE, FRONT_Y1, K_TEX)
    W, H = img.size
    a = np.asarray(img, float)
    col = lambda X: int(round((X - X0) * K_TEX))          # noqa: E731
    row = lambda Y: int(round((FRONT_Y1 - Y) * K_TEX))    # noqa: E731
    rng = np.random.default_rng(4249)

    M = np.zeros((H, W), bool)                         # painted out

    def rect(x0, y0, x1, y1):
        M[max(0, row(y1)):min(H, row(y0)), max(0, col(x0)):min(W, col(x1))] = True

    def stroke(pts, width):
        """a polyline in the texture's pixels (the photo's lines on the wall)"""
        m = Image.new("L", (W, H), 0)
        ImageDraw.Draw(m).line([tuple(p) for p in pts], fill=255, width=int(width * K_TEX), joint="curve")
        M[np.asarray(m) > 0] = True

    # in front of the wall, modelled apart. The awning's frame as the photo draws it on the wall: the front bar
    # (level, row 72), the right arm through the railing's corner, the left arm bent at its corner
    stroke([(-5, 72), (492, 72)], 0.08)
    stroke([(488, 66), (597, 500), (642, 672)], 0.09)
    stroke([(-40, 278), (0, 339), (67, 473), (100, 500), (133, 560), (173, 613), (220, 660), (258, 688)], 0.10)
    # the downpipe (and its shadow in the sun), the balcony and its corbels, the railing beside the French window,
    # the awning, the tiles and the bell
    stroke([(112, 30), (112, 765), (12, 905)], 0.26)
    rect(X0, 9.30, X0 + 0.26, 11.55)
    rect(3313.30, 7.50, 3314.73, 10.30)               # the door's opening and reveals (the model's own)
    rect(3312.36, 14.30, 3312.56, 15.75)
    rect(3312.08, 12.25, 3313.18, 13.80)
    rect(3314.85, 12.30, 3315.55, 13.80)
    rect(3312.25, 10.80, 3315.55, 12.30)
    rect(3311.90, 9.80, 3313.36, 10.80)               # the awning and the shadow it casts (the model casts its own)
    rect(3314.67, 9.80, 3315.60, 10.80)
    rect(X0, 8.85, 3312.10, 9.45)                     # the landing window's leaf, open in the photo (shut in the video)
    rect(3313.36, 10.24, 3314.67, 10.80)
    rect(3314.70, 9.25, 3315.38, 10.08)
    # the parapet hides the ground floor up to its projection on the wall, down to the dado
    top = [(X0, PAR_TOP + 0.06), (PAR_SLOPE0, PAR_TOP + 0.06), (PAR_END, PAR_END_TOP + 0.06)]
    hid = [onwall(X, Y, PZ) for X, Y in top]
    for c in range(W):
        X = X0 + (c + 0.5) / K_TEX
        seg = [(p, q) for p, q in zip(hid, hid[1:]) if p[0] <= X <= q[0]] or [(hid[0], hid[1])]
        (xa, ya), (xb, yb) = seg[0]
        M[max(0, row(ya + (yb - ya) * (X - xa) / max(xb - xa, 1e-6) + 0.04)):row(DADO), c] = True
    dado = np.zeros((H, W), bool); dado[row(DADO):] = True

    # the photo's plaster: not the shutters, the openings, the cables or the white frames
    lum = a.mean(2)
    ref = gaussian_filter(lum, 40)
    plaster = ~M & ~dado & (lum > 0.78 * ref) & (lum < 1.3 * ref)

    # the sun on the top: the lit rows brought to the shade below (per channel; the penumbra row by row)
    r0 = SUN_ROW - 6
    lit = plaster.copy(); lit[r0:] = False; lit[:180] = False
    shade = plaster.copy(); shade[:SUN_ROW + 4] = False; shade[SUN_ROW + 80:] = False
    g = a[shade].mean(0) / a[lit].mean(0)
    a[:r0] *= g
    for r in range(r0, SUN_ROW + 4):
        sel = plaster[r]
        if sel.sum() > 20:
            a[r] *= a[shade].mean(0) / a[r, sel].mean(0)

    # fill: a smooth membrane from the plaster round each hole, then the plaster's own grain on it
    fill = laplace_fill(a, plaster)
    grain = plaster_grain(lum, plaster & (np.arange(H)[:, None] > SUN_ROW + 4), (H, W), rng)
    out = fill * (1 + grain[..., None] / np.maximum(fill.mean(2, keepdims=True), 1))
    soft = gaussian_filter(M.astype(float), 2.0)[..., None]
    a = a * (1 - soft) + out * soft
    a[M] = out[M]

    # the colour: the upper floor and the ground floor to the video's (the string course between them)
    yb0, yb1 = row(11.50), row(11.19)
    up = plaster.copy(); up[yb0:] = False
    lo = plaster.copy(); lo[:yb1] = False
    gu = np.array(UPPER) / a[up].mean(0)
    gl = np.array(LOWER) / a[lo].mean(0)
    t = np.clip((np.arange(H) - yb0) / (yb1 - yb0), 0, 1)[:, None, None]
    a *= gu * (1 - t) + gl * t

    # the dark roughcast dado (video), along the landing and the flight
    rc = np.asarray(roughcast().resize((int(1.2 * K_TEX), int(1.2 * K_TEX))), float)
    r0 = row(DADO)
    a[r0:] = np.tile(rc, ((H - r0) // rc.shape[0] + 1, W // rc.shape[1] + 1, 1))[:H - r0, :W]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def house_spec(image):
    loc = lambda Y: round(Y - Y_HOUSE, 3)              # noqa: E731
    s = lambda X: round(X - X0, 3)                     # noqa: E731
    return {
        "id": "POR-S2", "slug": "via_porcile_43", "name": "Via Porcile 43, the yellow house with the external stair",
        "street": "Via Porcile", "civic": ["43"],
        "footprint": [[X0, FZ], [X1, FZ], [X1, -722.0], [X0, -722.0]],
        "y": Y_HOUSE, "walls": "#e8c47a", "eave": 10.3, "roof": {"type": "flat", "parapet": 0.3},
        "fronts": [{
            "edge": [0, 1], "image": image, "s0": 0, "s1": round(X1 - X0, 3), "y0": 0, "y1": loc(FRONT_Y1),
            "openings": [
                {"kind": "door", "s": s((3313.40 + 3314.63) / 2), "w": 1.23, "y": loc(7.54), "h": 2.66, "depth": 0.27},
                {"kind": "window", "s": s((3313.43 + 3314.63) / 2), "w": 1.2, "y": loc(11.72), "h": 2.73, "depth": 0.22},
                {"kind": "window", "s": s((3312.08 + 3312.66) / 2), "w": 0.58, "y": loc(8.56), "h": 0.675, "depth": 0.16},
            ],
            "bands": [
                {"y": loc(11.19), "h": 0.31, "d": 0.05, "color": "#e3d2ad"},
                {"y": loc(11.44), "h": 0.07, "d": 0.09, "color": "#e3d2ad"},
                {"y": loc(15.40), "h": 0.08, "d": 0.05, "color": "#e3d2ad"},
                {"y": loc(15.55), "h": 0.32, "d": 0.30, "color": "#e3d2ad"},
            ],
        }],
        "sources": [
            {"photo": SRC + " (IMG_4249, 4248)",
             "note": "4249 rectified with its camera (vanishing points, 14 mm; 4.2 m between the LiDAR roof steps, "
                     "the street at the neighbour's garage door), a true perspective mapping; door, windows, "
                     "string course and cornice measured on it, the balcony triangulated with IMG_4248's camera. "
                     "Parapet, awning, awning frame, balcony, downpipe, tiles and bell painted out of the texture "
                     "(modelled in via_porcile_43_dettagli; the holes filled with a smooth membrane and the photo's "
                     "own plaster grain); the sun on the top of the front evened to the shade below"},
            {"photo": VIDEO, "note": "the ground floor behind the parapet: plaster, dark roughcast dado 0.5 m above "
                                     "the landing, the landing window; the colours of the wall (filmed in the shade, "
                                     "close): the photo's warm cast taken off, the upper floor soft yellow, the "
                                     "ground floor pale grey-beige"},
            {"photo": "lidar:Regione Sardegna 2008, DSM and DTM 1 m",
             "note": "height of the roof (9.6-9.9 m over the street), limits between the houses (roof steps)"},
            {"photo": "dbgt:DBGT 10k Regione Sardegna, edifici", "note": "front line of the block"},
            {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "roof"},
        ],
    }


# ----------------------------------------------------------------------------------------------- details

OX, OZ, OY = 3314.3, -713.4, 5.0      # the details model's origin (world X, Z, absolute height)


def L(X, Y, Z):
    return (X - OX, Y - OY, Z - OZ)


def ground(X, Z):
    return float(archiotto.ground(X, Z))


class D:
    """the details model: materials, axis-aligned boxes in world coordinates (textured or not), meshes"""

    def __init__(self):
        self.B = Builder()
        self.tex = {}

    def m(self, name, rgb, rough=0.85, metal=0.0, tex=None, double=False):
        if tex is not None:
            self.tex[name] = tex
        return self.B.material(name, mat(name, hexrgb(rgb) if isinstance(rgb, str) else rgb, rough, metal,
                                         tex=as_jpeg(tex) if tex is not None else None, double=double))

    def box(self, name, x0, y0, z0, x1, y1, z1, rep=None):
        """box between two world corners; rep: metres per texture repeat (planar UVs on each face)"""
        x0, x1 = sorted((x0, x1)); y0, y1 = sorted((y0, y1)); z0, z1 = sorted((z0, z1))
        if rep is None:
            c = L((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
            self.B.box(name, c, (x1 - x0, y1 - y0, z1 - z0), (1, 0), (0, 1))
            return
        P = lambda X, Y, Z: L(X, Y, Z)                     # noqa: E731
        faces = [  # (corners counter-clockwise seen from outside, uv axes)
            ([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], (0, 1)),   # south (+z)
            ([P(x1, y0, z0), P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0)], (0, 1)),   # north
            ([P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1)], (2, 1)),   # east
            ([P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)], (2, 1)),   # west
            ([P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), P(x0, y1, z0)], (0, 2)),   # top
            ([P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], (0, 2)),   # bottom
        ]
        for pts, (i, j) in faces:
            uv = [(p[i] / rep, p[j] / rep) for p in pts]
            self.B.quad(name, *pts, uv=uv)

    def mesh(self, name, me):
        self.B.add(name, me)

    def hull(self, name, pts):
        self.B.add(name, trimesh.convex.convex_hull(np.array([L(*p) for p in pts])))

    def poly_xy(self, name, ring, Z, uvf=None, double=False):
        """a flat polygon in the plane Z (world X, Y ring), facing south; uvf(X, Y) -> uv"""
        v2, faces = trimesh.creation.triangulate_polygon(Polygon(ring))
        V = np.array([L(x, y, Z) for x, y in v2])
        me = trimesh.Trimesh(V, faces, process=False)
        if me.face_normals[:, 2].mean() < 0:
            me.invert()
        if uvf is not None:
            me.visual = trimesh.visual.TextureVisuals(uv=np.array([uvf(x, y) for x, y in v2]))
        self.B.add(name, me)
        if double:
            back = me.copy(); back.invert(); self.B.add(name, back)


def ellipsoid(c, r, sub=2):
    s = trimesh.creation.icosphere(sub, 1.0)
    s.apply_scale(r)
    s.apply_translation(c)
    return s


def build_details():
    d = D()
    gran = d.m("granite", (255, 255, 255), 0.6, tex=granite())
    rough_dark = d.m("roughcast", (255, 255, 255), 0.95, tex=roughcast())
    plaster = d.m("parapet_plaster", "#aca79e", 0.95)
    floor = d.m("graniglia", (255, 255, 255), 0.7, tex=graniglia())
    marb = d.m("marble", (255, 255, 255), 0.45, tex=marble())
    concrete = d.m("concrete", "#8d887d", 0.95)
    green = d.m("door_green", "#233a31", 0.45)
    brass = d.m("brass", "#c69a3c", 0.3, 0.85)
    iron = d.m("gate_iron", "#4f5559", 0.55, 0.45)
    black = d.m("iron_black", "#25231f", 0.5, 0.4)
    white = d.m("stucco_white", "#ece6d8", 0.85)
    cream = d.m("frame_cream", "#e9dcc0", 0.85)
    awning = d.m("awning", "#efe3d6", 0.9, double=True)
    pvc = d.m("downpipe", "#e8e5de", 0.6)
    steel = d.m("letterbox", "#a7abad", 0.4, 0.7)
    bronze = d.m("bell_bronze", "#5b4630", 0.45, 0.8)
    shutter = d.m("shutter_green", "#24503c", 0.6)
    collide = []
    loc4 = lambda x0, z0, x1, z1: [round(min(x0, x1) - OX, 2), round(min(z0, z1) - OZ, 2),  # noqa: E731
                                   round(max(x0, x1) - OX, 2), round(max(z0, z1) - OZ, 2)]

    def floor_at(x0, z0, x1, z1, h):
        collide.append({"floor": loc4(x0, z0, x1, z1), "h": round(h - OY, 3)})

    def solid(x0, z0, x1, z1, top):
        collide.append({"box": loc4(x0, z0, x1, z1), "top": round(top - OY, 2)})

    gW, gE = ground(X0 + 0.3, PZ), ground(PAR_END, PZ)
    base = min(gW, gE) - 0.4
    PIN = PZ - PT                                         # the parapet's inner face

    # ---------------------------------------------------------------- the parapet, its photo face, cap, post
    # parapet body (plaster) under its top: flat over the landing, then down with the flight
    d.box(plaster, X0, base, PIN, PAR_SLOPE0, PAR_TOP, PZ)
    d.hull(plaster, [(x, y, z) for z in (PIN, PZ) for x, y in ((PAR_SLOPE0, base), (PAR_END, base), (PAR_END, PAR_END_TOP),
                                                              (PAR_SLOPE0, PAR_TOP))])
    # the street face: IMG_4249 rectified on the parapet's plane (plaster, the dark base, the green door of the room
    # under the landing, the meter box)
    photo = load_photo("archiotto-via-portcile-via-garibaldi/IMG_4249.jpg")
    PX0, PX1, PY0, PY1 = X0, PAR_END - 0.06, 5.30, 8.50
    face = plane_view(photo, PZ, PX0, PX1, PY0, PY1, 200)
    f = np.asarray(face, float)                           # the warm cast off: its plaster to the video's grey
    pl = f[30:250, 250:640].reshape(-1, 3)
    lm = pl.mean(1)
    pl = pl[(lm > 0.8 * np.median(lm)) & (lm < 1.25 * np.median(lm))]
    face = Image.fromarray(np.clip(f * (np.array(PARAPET) / pl.mean(0)), 0, 255).astype(np.uint8))
    fm = d.m("parapet_photo", (255, 255, 255), 0.95, tex=face)
    ring = [(PX0, base), (PX1, base), (PX1, PAR_END_TOP + (PAR_TOP - PAR_END_TOP) * (PAR_END - PX1) / (PAR_END - PAR_SLOPE0)),
            (PAR_SLOPE0, PAR_TOP), (PX0, PAR_TOP)]
    d.poly_xy(fm, ring, PZ + 0.004, uvf=lambda X, Y: ((X - PX0) / (PX1 - PX0), (Y - PY0) / (PY1 - PY0)))
    # the corner post at the gate: granite on the street side and the end
    d.box(gran, PX1, base, PIN - 0.01, PAR_END + 0.01, PAR_END_TOP, PZ + 0.012, rep=0.5)
    # the cap: granite slabs, 2 cm over both faces
    d.box(gran, X0 - 0.01, PAR_TOP, PIN - 0.02, PAR_SLOPE0, PAR_TOP + 0.05, PZ + 0.02, rep=0.5)
    sl = math.atan2(PAR_TOP - PAR_END_TOP, PAR_END - PAR_SLOPE0)
    d.hull(gran, [(x, y + dy, z) for z in (PIN - 0.02, PZ + 0.02) for (x, y) in ((PAR_SLOPE0, PAR_TOP), (PAR_END + 0.01, PAR_END_TOP))
                  for dy in (0.0, 0.05 / math.cos(sl))])
    # the landing's west wall (the parapet turns along the neighbour) and its cap
    d.box(plaster, X0, base, FZ, X0 + PT, PAR_TOP, PIN)
    d.box(gran, X0 - 0.01, PAR_TOP, FZ, X0 + PT + 0.02, PAR_TOP + 0.05, PIN, rep=0.5)
    d.box(rough_dark, X0 - 0.006, base, FZ, X0 + 0.01, 6.65, PZ + 0.006, rep=1.2)   # its dark base, west side
    solid(X0, PIN, PAR_SLOPE0, PZ, PAR_TOP + 0.05)
    solid(PAR_SLOPE0, PIN, PAR_SLOPE0 + 1.0, PZ, PAR_TOP - 0.3)
    solid(PAR_SLOPE0 + 1.0, PIN, PAR_END, PZ, PAR_END_TOP + 0.4)
    solid(X0, FZ, X0 + PT, PIN, PAR_TOP + 0.05)

    # ---------------------------------------------------------------- the landing and the flight
    d.box(plaster, X0 + PT, base, FZ, X_LAND, LAND - 0.03, PIN)
    d.box(floor, X0 + PT, LAND - 0.03, FZ, X_LAND + 0.02, LAND, PIN, rep=0.8)
    floor_at(X0 + PT, FZ, X_LAND, PIN, LAND)
    for k in range(1, N_RISERS):
        xa, xb = X_LAND + (k - 1) * TREAD, X_LAND + k * TREAD
        h = LAND - k * RISER
        d.box(marb, xa, base, FZ if xa < X1 else -714.0, xb + 0.02, h, PIN, rep=0.6)
        d.box(gran, xb - 0.005, h - 0.025, FZ if xa < X1 else -714.0, xb + 0.025, h + 0.003, PIN, rep=0.5)  # the nosing
        floor_at(xa, FZ, xb, PIN, h)
    xa = X_LAND + (N_RISERS - 1) * TREAD
    d.box(concrete, xa, base, -714.0, XG + 0.15, PLINTH, PIN)            # the plinth, through the gate to the street
    d.box(gran, XG - 0.06, PLINTH, -714.0, XG + 0.06, PLINTH + 0.02, PIN, rep=0.5)   # the gate's granite sill
    floor_at(xa, -714.0, XG + 0.15, PIN, PLINTH + 0.02)

    # ---------------------------------------------------------------- the gate (closed), on the plinth
    gz0, gz1 = PIN - 0.03, -714.0 + 0.03                 # the posts' axes (latch side by the parapet, hinges by the wall)
    gy = PLINTH + 0.02
    arch = lambda t: 7.02 + 0.09 * math.sin(math.pi * t)  # noqa: E731
    for z, top in ((gz0, 7.12), (gz1, 7.16)):
        d.box(iron, XG - 0.025, gy, z - 0.025, XG + 0.025, top, z + 0.025)
        d.mesh(iron, trimesh.creation.icosphere(1, 0.028).apply_translation(L(XG, top + 0.02, z)))
    d.box(iron, XG - 0.02, gy + 0.03, gz1, XG + 0.02, gy + 0.07, gz0)                   # bottom rail
    pts = [L(XG, arch(t), gz0 + (gz1 - gz0) * t) for t in np.linspace(0, 1, 17)]
    d.mesh(iron, tube(pts, 0.019, 6))                                                    # the arched top rail
    nb = 8
    for i in range(nb):
        t = (i + 1) / (nb + 1)
        z = gz0 + (gz1 - gz0) * t
        tip = arch(t) + 0.13
        d.mesh(iron, tube([L(XG, gy + 0.05, z), L(XG, tip - 0.07, z)], 0.008, 6))
        spear = lathe([(0.0, 0), (0.016, 0.025), (0.012, 0.055), (0.0, 0.085)], 8)    # spear finial
        d.mesh(iron, spear.apply_translation(L(XG, tip - 0.085, z)))
        for f in ((0.30, 0.68) if i % 2 == 0 else (0.50,)):                           # the collars
            y = gy + (arch(t) - gy) * f
            d.mesh(iron, ellipsoid(L(XG, y, z), (0.02, 0.03, 0.02), 1))
            d.mesh(iron, ellipsoid(L(XG, y + 0.045, z), (0.014, 0.018, 0.014), 1))
    d.box(black, XG + 0.02, 6.60, gz0 + 0.03, XG + 0.12, 6.64, gz0 + 0.06)                # latch lever
    d.box(black, XG + 0.02, 6.55, gz0 + 0.02, XG + 0.05, 6.75, gz0 + 0.07)
    for y in (5.95, 6.95):                                                               # hinges
        d.mesh(black, trimesh.creation.cylinder(radius=0.014, height=0.1).apply_transform(
            trimesh.transformations.rotation_matrix(-math.pi / 2, (1, 0, 0))).apply_translation(L(XG + 0.03, y, gz1 - 0.035)))
    d.box(steel, XG + 0.03, 6.82, -713.80, XG + 0.12, 7.13, -713.56)                    # the letter box
    d.box(black, XG + 0.12, 7.05, -713.76, XG + 0.125, 7.08, -713.60)                   # its slot
    solid(XG - 0.04, -714.0, XG + 0.04, PIN, 7.2)

    # ---------------------------------------------------------------- the door
    dx0, dx1, dy0, dy1, dep = 3313.40, 3314.63, 7.54, 10.20, 0.27
    zb = FZ - dep
    d.box(gran, dx0, LAND - 0.02, zb, dx1, dy0, FZ + 0.03, rep=0.5)                         # threshold
    d.box(gran, dx0, dy0, zb, dx0 + 0.012, dy1, FZ, rep=0.5)                                 # reveals and soffit
    d.box(gran, dx1 - 0.012, dy0, zb, dx1, dy1, FZ, rep=0.5)
    d.box(gran, dx0, dy1 - 0.012, zb, dx1, dy1, FZ, rep=0.5)
    zf = zb + 0.07                                       # the door's face
    fr = 0.05
    d.box(green, dx0 + 0.012, dy0, zb, dx0 + 0.012 + fr, dy1 - 0.012, zf)                   # frame
    d.box(green, dx1 - 0.012 - fr, dy0, zb, dx1 - 0.012, dy1 - 0.012, zf)
    d.box(green, dx0, dy1 - 0.012 - fr, zb, dx1, dy1 - 0.012, zf)
    tr0, tr1 = 9.95, dy1 - 0.012 - fr                     # the transom: green marble-like panel (video)
    transom = tile_crop(VID + "frame_27_5.jpg", [(20, 92), (446, 92), (446, 174), (20, 174)], 512, 96)
    tm = d.m("transom", (255, 255, 255), 0.35, tex=transom)
    d.box(green, dx0, tr0 - 0.05, zb, dx1, tr0, zf)
    d.poly_xy(tm, [(dx0 + 0.06, tr0), (dx1 - 0.06, tr0), (dx1 - 0.06, tr1), (dx0 + 0.06, tr1)], zf - 0.03,
              uvf=lambda X, Y: ((X - dx0 - 0.06) / (dx1 - dx0 - 0.12), (Y - tr0) / (tr1 - tr0)))
    # the leaf: 0.82 m, 2 x 5 raised panels, the curved brass pull 0.9 m up, the lock
    lx0, lx1, ly0, ly1 = dx0 + 0.062, dx0 + 0.88, dy0 + 0.01, tr0 - 0.05
    d.box(green, lx0, ly0, zb, lx1, ly1, zf)
    rows = [(ly0 + 0.10, 0.36), (ly0 + 0.56, 0.40), (ly0 + 1.04, 0.40), (ly0 + 1.52, 0.36), (ly0 + 1.96, 0.30)]
    pw = (lx1 - lx0 - 0.30) / 2
    for y, h in rows:
        for c in range(2):
            x = lx0 + 0.11 + c * (pw + 0.08)
            d.box(green, x, y, zf, x + pw, y + h, zf + 0.012)
            d.box(green, x + 0.04, y + 0.04, zf + 0.012, x + pw - 0.04, y + h - 0.04, zf + 0.022)
    hy, hc = dy0 + 0.90, lx0 + 0.45
    pull = [L(hc + 0.135 * math.cos(a), hy - 0.035 * math.sin(a), zf + 0.06 * min(1.0, 3 * math.sin(a))) for a in
            np.linspace(0, math.pi, 17)]
    d.mesh(brass, tube(pull, 0.009, 8))
    d.mesh(brass, ellipsoid(L(lx1 - 0.06, hy + 0.14, zf + 0.012), (0.017, 0.03, 0.006), 1))
    # mullion and the frosted green sidelight
    d.box(green, lx1, ly0, zb, lx1 + 0.06, ly1, zf)
    side = tile_crop(VID + "frame_27_5.jpg", [(374, 240), (426, 240), (426, 960), (374, 960)], 64, 512)
    sm = d.m("sidelight_glass", (255, 255, 255), 0.25, tex=side)
    sx0, sx1 = lx1 + 0.06, dx1 - 0.012 - fr
    d.poly_xy(sm, [(sx0 + 0.035, ly0 + 0.09), (sx1 - 0.02, ly0 + 0.09), (sx1 - 0.02, ly1 - 0.06), (sx0 + 0.035, ly1 - 0.06)],
              zf - 0.035, uvf=lambda X, Y: ((X - sx0) / (sx1 - sx0), (Y - ly0) / (ly1 - ly0)))
    d.box(green, sx0, ly0, zb, sx1, ly0 + 0.09, zf)
    d.box(green, sx0, ly1 - 0.06, zb, sx1, ly1, zf)
    d.box(green, sx0, ly0, zf - 0.06, sx0 + 0.035, ly1, zf)
    d.box(green, sx1 - 0.02, ly0, zf - 0.06, sx1, ly1, zf)

    # ---------------------------------------------------------------- the tiles and the bell (video, IMG_4249)
    tile43 = tile_crop(VID + "frame_24_5.jpg", [(114, 161), (257, 171), (257, 305), (113, 303)], 256, 256)
    t43 = d.m("tile_43", (255, 255, 255), 0.35, tex=tile43)
    edge = d.m("tile_edge", "#e9e6e0", 0.4)
    d.box(edge, 3314.785, 9.60, FZ, 3315.005, 9.82, FZ + 0.011)
    d.poly_xy(t43, [(3314.785, 9.60), (3315.005, 9.60), (3315.005, 9.82), (3314.785, 9.82)], FZ + 0.0115,
              uvf=lambda X, Y: ((X - 3314.785) / 0.22, (Y - 9.60) / 0.22))
    dog = tile_crop(VID + "frame_24_5.jpg", [(296, 411), (429, 413), (428, 503), (296, 504)], 256, 176)
    dm = d.m("tile_dog", (255, 255, 255), 0.35, tex=dog)
    d.box(edge, 3315.075, 9.265, FZ, 3315.31, 9.425, FZ + 0.011)
    d.poly_xy(dm, [(3315.075, 9.265), (3315.31, 9.265), (3315.31, 9.425), (3315.075, 9.425)], FZ + 0.0115,
              uvf=lambda X, Y: ((X - 3315.075) / 0.235, (Y - 9.265) / 0.16))
    china = d.m("china_white", "#f1efea", 0.3)
    china_k = d.m("china_black", "#1d1c1b", 0.3)
    d.mesh(china, ellipsoid(L(3315.235, 9.455, FZ + 0.035), (0.065, 0.032, 0.03)))           # the sleeping dog
    d.mesh(china, ellipsoid(L(3315.135, 9.462, FZ + 0.045), (0.034, 0.034, 0.03)))
    d.mesh(china_k, ellipsoid(L(3315.098, 9.462, FZ + 0.045), (0.012, 0.03, 0.022)))         # its ears and patch
    d.mesh(china_k, ellipsoid(L(3315.172, 9.462, FZ + 0.045), (0.012, 0.03, 0.022)))
    d.mesh(china_k, ellipsoid(L(3315.26, 9.478, FZ + 0.04), (0.035, 0.016, 0.024)))
    d.box(black, 3314.85, 9.30, FZ, 3314.87, 9.60, FZ + 0.006)                                # the bell's iron bar
    d.mesh(black, tube([L(3314.86, 9.56, FZ + 0.006), L(3314.86, 9.56, FZ + 0.08), L(3314.86, 9.51, FZ + 0.09)], 0.005, 6))
    bell = lathe([(0.066, 0.0), (0.06, 0.012), (0.046, 0.04), (0.04, 0.08), (0.034, 0.11), (0.026, 0.125), (0.0, 0.13)], 20)
    d.mesh(bronze, bell.apply_translation(L(3314.86, 9.37, FZ + 0.09)))
    d.mesh(bronze, trimesh.creation.icosphere(1, 0.014).apply_translation(L(3314.86, 9.355, FZ + 0.09)))
    d.mesh(black, tube([L(3314.86, 9.36, FZ + 0.09), L(3314.865, 9.05, FZ + 0.085)], 0.0025, 4))   # the pull wire

    # ---------------------------------------------------------------- the landing window (video): shutter, sill
    wx0, wx1, wy0, wy1 = 3312.08, 3312.66, 8.56, 9.235
    d.box(gran, wx0 - 0.08, wy0 - 0.05, FZ - 0.02, wx1 + 0.08, wy0, FZ + 0.05, rep=0.5)
    d.box(shutter, wx0 - 0.04, wy0, FZ, wx0, wy1 + 0.04, FZ + 0.03)                         # fixed frame
    d.box(shutter, wx1, wy0, FZ, wx1 + 0.04, wy1 + 0.04, FZ + 0.03)
    d.box(shutter, wx0 - 0.04, wy1, FZ, wx1 + 0.04, wy1 + 0.04, FZ + 0.03)
    zs = FZ - 0.01
    d.box(shutter, wx0, wy0, zs, wx0 + 0.045, wy1, zs + 0.035)                             # the leaf
    d.box(shutter, wx1 - 0.045, wy0, zs, wx1, wy1, zs + 0.035)
    d.box(shutter, wx0, wy1 - 0.05, zs, wx1, wy1, zs + 0.035)
    d.box(shutter, wx0, wy0, zs, wx1, wy0 + 0.16, zs + 0.035)
    n = 13
    for i in range(n):
        y = wy0 + 0.18 + i * (wy1 - 0.05 - wy0 - 0.18) / n
        slat = trimesh.creation.box((wx1 - wx0 - 0.09, 0.006, 0.04))
        slat.apply_transform(trimesh.transformations.rotation_matrix(math.radians(40), (1, 0, 0)))
        d.mesh(shutter, slat.apply_translation(L((wx0 + wx1) / 2, y + 0.012, zs + 0.018)))
    for y in (wy0 + 0.1, wy1 - 0.1):
        d.box(black, wx0 - 0.05, y, FZ, wx0 - 0.03, y + 0.05, FZ + 0.035)

    # ---------------------------------------------------------------- awning over the door (mostly rolled up)
    # (IMG_4249: the box's top 10.68 m and the scallops' 10.30 m where the photo draws them on the wall, i.e. 10.58
    # and 10.15 m at 0.13 and 0.22 m out)
    ax0, ax1 = 3311.92, 3315.40
    d.box(white, ax0, 10.48, FZ, ax1, 10.58, FZ + 0.13)
    for x in (ax0 + 0.02, ax1 - 0.02):
        d.box(white, x - 0.03, 10.44, FZ, x + 0.03, 10.61, FZ + 0.16)
    d.box(steel, ax1 + 0.01, 10.40, FZ, ax1 + 0.10, 10.64, FZ + 0.03)                   # the wall bracket (right)
    d.B.quad(awning, L(ax0, 10.27, FZ + 0.22), L(ax1, 10.27, FZ + 0.22), L(ax1, 10.50, FZ + 0.12), L(ax0, 10.50, FZ + 0.12))
    sc = 20
    wsc = (ax1 - ax0) / sc
    ring = [(ax0, 10.27)]
    for i in range(sc):
        for t in np.linspace(0, 1, 7)[1:]:
            ring.append((ax0 + (i + t) * wsc, 10.18 - 0.035 * math.sin(math.pi * t)))
    ring.append((ax1, 10.27))
    d.poly_xy(awning, ring, FZ + 0.22, double=True)
    d.box(cream, ax0, 10.255, FZ + 0.21, ax1, 10.28, FZ + 0.235)

    # ---------------------------------------------------------------- the balcony: slab on three scrolled corbels
    bx0, bx1, by, dep = 3312.70, 3315.10, 11.72, 0.60
    d.box(white, bx0, by - 0.14, FZ, bx1, by, FZ + dep)
    d.box(white, bx0 - 0.02, by - 0.11, FZ, bx1 + 0.02, by - 0.05, FZ + dep + 0.025)
    prof = [(0.0, 0.0), (0.52, 0.0), (0.52, -0.07), (0.44, -0.09), (0.32, -0.15), (0.22, -0.25), (0.14, -0.35),
            (0.10, -0.44), (0.0, -0.46)]
    for xc in (bx0 + 0.15, (bx0 + bx1) / 2, bx1 - 0.15):
        pts = [(xc + dx, by - 0.14 + y, FZ + dd) for dd, y in prof for dx in (-0.075, 0.075)]
        d.hull(white, pts)
        for (dd, y, r) in ((0.10, -0.40, 0.065), (0.45, -0.06, 0.05)):
            cyl = trimesh.creation.cylinder(radius=r, height=0.17, sections=14)
            cyl.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, (0, 1, 0)))
            d.mesh(white, cyl.apply_translation(L(xc, by - 0.14 + y, FZ + dd)))
    rt = by + 1.0
    zr = FZ + dep - 0.03
    for (xa, za), (xb, zb2) in (((bx0 + 0.02, FZ), (bx0 + 0.02, zr)), ((bx0 + 0.02, zr), (bx1 - 0.02, zr)),
                                ((bx1 - 0.02, zr), (bx1 - 0.02, FZ))):
        for y, h in ((rt, 0.045), (by + 0.08, 0.03)):
            d.box(black, min(xa, xb) - 0.008, y - h / 2, min(za, zb2) - 0.008, max(xa, xb) + 0.008, y + h / 2, max(za, zb2) + 0.008)
        ln = abs(xb - xa) + abs(zb2 - za)
        for j in range(int(ln / 0.11) + 1):
            t = j * 0.11 / ln
            x, z = xa + (xb - xa) * t, za + (zb2 - za) * t
            d.box(black, x - 0.007, by, z - 0.007, x + 0.007, rt, z + 0.007)
    # the drop-arm awning's frame (no cloth): two arms from pivots by the wall over the railing's front corners out to
    # a front bar 1.5 m from the wall. IMG_4249 draws the bar level at 15.78 m on the wall and each arm through its
    # corner; a bar 1.5 m out makes the frame as wide as the railing, square to it (IMG_4248 shows it so)
    ft, fz = 13.02, FZ + 1.50
    for piv, corner, tip in (((3315.07, 12.63, FZ + 0.02), (bx1 - 0.02, rt, zr), (3315.14, ft, fz)),
                             ((3313.02, 12.57, FZ + 0.02), (bx0 + 0.02, rt, zr), (3312.78, ft, fz))):
        d.mesh(black, tube([L(*piv), L(*corner), L(*tip)], 0.011, 6))
        d.mesh(black, ellipsoid(L(*piv), (0.025, 0.025, 0.025), 1))
    d.mesh(black, tube([L(3312.70, ft, fz), L(3315.18, ft, fz)], 0.015, 6))
    # the French window's moulded frame (stands 4-6 cm out, its ears at the top)
    d.box(cream, 3313.20, by, FZ, 3313.32, 14.50, FZ + 0.04)
    d.box(cream, 3314.71, by, FZ, 3314.83, 14.50, FZ + 0.04)
    d.box(cream, 3313.14, 14.45, FZ, 3314.89, 14.66, FZ + 0.05)
    d.box(cream, 3313.10, 14.66, FZ, 3314.93, 14.81, FZ + 0.07)

    # ---------------------------------------------------------------- downpipe and the roof's two striped domes
    pipe = [L(3312.30, 15.70, FZ + 0.07), L(3312.30, 12.25, FZ + 0.07), L(3311.77, 11.45, FZ + 0.07),
            L(3311.77, 9.55, FZ + 0.07), L(3311.72, 9.45, FZ + 0.03)]
    d.mesh(pvc, tube(pipe, 0.04, 10))
    collar = d.m("pipe_collar", "#b5583c", 0.6)          # the two terracotta-red couplings at the bends (IMG_4249)
    d.mesh(collar, tube([L(3312.247, 12.17, FZ + 0.07), L(3312.15, 12.026, FZ + 0.07)], 0.046, 10))
    d.mesh(collar, tube([L(3311.77, 11.40, FZ + 0.07), L(3311.77, 11.28, FZ + 0.07)], 0.046, 10))
    stripe = d.m("dome_terracotta", "#c98a62", 0.8)
    roof = Y_HOUSE + 10.3
    for xc in (3312.45, 3314.65):
        bands = 6
        for i in range(bands):
            a0, a1 = math.pi / 2 * i / bands, math.pi / 2 * (i + 1) / bands
            prof = [(0.42 * math.cos(a), 0.42 * math.sin(a)) for a in np.linspace(a0, a1, 4)]
            ring_m = lathe(prof, 20, cap_top=(i == bands - 1), cap_bottom=False)
            d.mesh(stripe if i % 2 == 0 else white, ring_m.apply_translation(L(xc, roof, -715.0)))

    # ---------------------------------------------------------------- the aloe in its pot by the gate (video, IMG_4247)
    pot = d.m("terracotta", "#9a5a3c", 0.9)
    leaf = d.m("aloe", "#6f8a6a", 0.7)
    soil = d.m("soil", "#3b3029", 1.0)
    ax, az = 3317.22, -713.72
    gy0 = ground(ax, az)
    d.mesh(pot, lathe([(0.13, 0.0), (0.15, 0.04), (0.19, 0.30), (0.20, 0.32), (0.0, 0.32)], 20).apply_translation(L(ax, gy0, az)))
    d.mesh(soil, trimesh.creation.cylinder(radius=0.18, height=0.01, sections=16).apply_transform(
        trimesh.transformations.rotation_matrix(-math.pi / 2, (1, 0, 0))).apply_translation(L(ax, gy0 + 0.30, az)))
    rng = np.random.default_rng(7)
    for i in range(14):
        a = i * 2.4 + rng.normal(0, 0.2)
        ln = rng.uniform(0.35, 0.6)
        tilt = rng.uniform(0.35, 0.9)
        pts = [(ax + math.cos(a) * r * tilt * ln, gy0 + 0.30 + r * ln * (1.0 - 0.3 * r * tilt), az + math.sin(a) * r * tilt * ln)
               for r in np.linspace(0, 1, 6)]
        d.mesh(leaf, tube([L(*p) for p in pts], 0.035, 5, radius_end=0.004))
    solid(ax - 0.2, az - 0.2, ax + 0.2, az + 0.2, gy0 + 0.5)

    slug = "via_porcile_43_dettagli"
    (MODELS / slug).mkdir(parents=True, exist_ok=True)
    tris = d.B.save(MODELS / slug / "model.glb")
    meta = {
        "name": "Via Porcile 43: door, stair, gate, balcony, awning, tiles and bell",
        "x": OX, "z": OZ, "y": OY, "yaw": 0.0, "collide": collide,
        "license": "CC BY-SA 4.0", "author": "Francesco",
        "sources": [
            {"photo": SRC + " (IMG_4249, 4248, 4247)",
             "note": "both photos' cameras (vanishing points) placed on the front: the parapet's street face 1.38 m "
                     "out (its west end on the neighbour's edge, its foot on the street), flat top 8.40 m to x "
                     "3314.95 then down to the corner post at x 3316.97; the gate in the plane x 3316.85 between "
                     "the parapet and the next house (1.1 m), top rail 7.02-7.11 m; the door 1.23 x 2.66 m in a "
                     "0.27 m reveal, sill 7.54 m; tiles and bell on the wall; balcony floor 11.72 m triangulated "
                     "with the two cameras; the door's awning (box 10.48-10.58 m, scallops to 10.15 m) and the "
                     "balcony's drop-arm awning frame (cloth taken down: arms from the wall over the railing's "
                     "front corners to a bar 1.5 m out at 13.02 m) where IMG_4249 draws them on the wall, the frame "
                     "as wide as the railing as IMG_4248 shows it. The parapet's face is IMG_4249 rectified on its "
                     "plane, its warm cast taken to the grey plaster of the video"},
            {"photo": VIDEO,
             "note": "the stair seen through the gate (7 risers above the plinth: landing 1.76 m up, risers 0.25 m), "
                     "the marble steps, the granite cap and post, the gate's bars, collars, finials, latch and letter "
                     "box; the door (2 x 5 raised panels, curved brass pull, frosted sidelight, transom), the tiles "
                     "(house number with the surname blurred, 'attenti al cane' with the sleeping dog) and the bell; "
                     "the landing window's louvred shutter and granite sill; the aloe. The bicycle on the landing "
                     "is left out"},
            {"photo": "lidar:Regione Sardegna 2008, DSM and DTM 1 m", "note": "ground of the street at the stair's foot"},
        ],
    }
    (MODELS / slug / "model.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    print(slug, tris, "triangles")
    rect = Path(__file__).resolve().parent / "houses" / "rectified"
    if rect.exists():
        face.save(rect / "via_porcile_43_parapetto.jpg", quality=80)


def main():
    img = front_image()
    r = build_house(house_spec(img), MODELS)
    print(r["slug"], r["tris"], "triangles")
    build_details()


if __name__ == "__main__":
    main()
