"""Metric front view of a wall from its vanishing points, to read a house front for assets/src/houses/*.json.

The wall's vertical and horizontal lines (OpenCV's line segment detector) give two vanishing points (RANSAC); with
the focal length (EXIF 35 mm equivalent, f35) they give the camera's rotation relative to the wall, and the photo
is turned into a front view where right angles and proportions are true (up to scale). On that view read the
wall's rectangle and its openings; the scale comes from one known length (the house's width between the LiDAR
roof steps, or its height). Used for the Via Porcile and Via Solferino houses (photos at 14 mm, seen at an angle).

  .venv/bin/python assets/src/vprect.py IMG_4250 14 x0 y0 x1 y1 out.jpg [ex0 ey0 ex1 ey1]

x0 y0 x1 y1: the part of the photo (full pixels) where the wall's lines are (one wall only); ex*: the part shown
(default the same). Writes out.jpg (front view, grid every 50 px) and out.json with H (photo px -> view px): the
`quad` of a rectangle L T R B of the view is inv(H) applied to its corners. Needs opencv-python (not a pipeline
dependency: pip install opencv-python-headless)."""
import sys, glob, json, math, random
from pathlib import Path
import numpy as np, cv2
from PIL import Image, ImageOps, ImageDraw
name, f35 = sys.argv[1], float(sys.argv[2]); x0, y0, x1, y1 = map(int, sys.argv[3:7]); out = sys.argv[7]
E = list(map(int, sys.argv[8:12])) if len(sys.argv) > 11 else [x0, y0, x1, y1]   # output extent
p = glob.glob(str(Path(__file__).resolve().parents[2] / 'reference' / 'to-generate-3d-models' / '*' / f'{name}.jpg'))[0]
im = np.asarray(ImageOps.exif_transpose(Image.open(p)).convert('RGB'))
H, W = im.shape[:2]
f = f35 * math.hypot(W, H) / 43.27
K = np.array([[f, 0, W / 2], [0, f, H / 2], [0, 0, 1]]); Ki = np.linalg.inv(K)
s = 0.5
g = cv2.cvtColor(cv2.resize(im, None, fx=s, fy=s, interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2GRAY)
segs = cv2.createLineSegmentDetector().detect(g)[0].reshape(-1, 4) / s
keep = []
for a, b, c, d in segs:
    L = math.hypot(c - a, d - b)
    mx, my = (a + c) / 2, (b + d) / 2
    if L > 60 and x0 <= mx <= x1 and y0 <= my <= y1:
        keep.append((a, b, c, d, L))
segs = np.array(keep)
ang = np.degrees(np.arctan2(segs[:, 3] - segs[:, 1], segs[:, 2] - segs[:, 0])) % 180
vert = segs[np.abs(ang - 90) < 25]; hor = segs[(ang < 40) | (ang > 140)]
def hl(sg): return np.cross([sg[0], sg[1], 1.0], [sg[2], sg[3], 1.0])
def vp(sgs, iters=3000):
    best, bs = None, -1
    lines = [hl(x) for x in sgs]
    for _ in range(iters):
        i, j = random.sample(range(len(sgs)), 2)
        v = np.cross(lines[i], lines[j])
        if abs(v[2]) < 1e-12 and np.linalg.norm(v[:2]) < 1e-9: continue
        sc = score(v, sgs)
        if sc > bs: bs, best = sc, v
    # refine: least squares on inliers (smallest singular vector of normalised lines)
    inl = [k for k in range(len(sgs)) if err(best, sgs[k]) < 1.5]
    A = np.array([lines[k] / np.linalg.norm(lines[k][:2]) * sgs[k][4] for k in inl])
    v = np.linalg.svd(A)[2][-1]
    return v, len(inl)
def errs(v, sgs):
    mx, my = (sgs[:, 0] + sgs[:, 2]) / 2, (sgs[:, 1] + sgs[:, 3]) / 2
    d1 = np.stack([sgs[:, 2] - sgs[:, 0], sgs[:, 3] - sgs[:, 1]], 1)
    d2 = np.stack([v[0] - mx * v[2], v[1] - my * v[2]], 1)
    c = np.abs((d1 * d2).sum(1)) / (np.linalg.norm(d1, axis=1) * np.linalg.norm(d2, axis=1) + 1e-12)
    return np.degrees(np.arccos(np.clip(c, 0, 1)))
def err(v, sg): return errs(v, sg[None])[0]
def score(v, sgs): return sgs[errs(v, sgs) < 1.5, 4].sum()
random.seed(1)
vv, nv = vp(vert); vh, nh = vp(hor)
r2 = Ki @ vv; r2 /= np.linalg.norm(r2)
if r2[1] < 0: r2 = -r2                        # down
r1 = Ki @ vh; r1 /= np.linalg.norm(r1)
if r1[0] < 0: r1 = -r1                        # right
r1 = r1 - (r1 @ r2) * r2; r1 /= np.linalg.norm(r1)
r3 = np.cross(r1, r2)
R = np.stack([r1, r2, r3], 1)                 # columns: wall right, down, normal (into the wall)
Hr = K @ R.T @ Ki                             # photo -> virtual camera facing the wall
# fit the ROI corners in the output
c = np.array([[E[0], E[1], 1], [E[2], E[1], 1], [E[2], E[3], 1], [E[0], E[3], 1]], float).T
q = Hr @ c; q = q[:2] / q[2]
sc = 1500 / max(q[0].max() - q[0].min(), q[1].max() - q[1].min())
T = np.array([[sc, 0, -q[0].min() * sc], [0, sc, -q[1].min() * sc], [0, 0, 1]])
Hf = T @ Hr
w, h = int((q[0].max() - q[0].min()) * sc), int((q[1].max() - q[1].min()) * sc)
img = cv2.warpPerspective(im, Hf, (w, h), flags=cv2.INTER_AREA)
pil = Image.fromarray(img); d = ImageDraw.Draw(pil)
for x in range(0, w, 50):
    d.line([(x, 0), (x, h)], fill=(255, 255, 0) if x % 100 == 0 else (255, 140, 0))
    if x % 100 == 0: d.text((x + 2, 2), str(x), fill=(255, 0, 0))
for y in range(0, h, 50):
    d.line([(0, y), (w, y)], fill=(0, 255, 255) if y % 100 == 0 else (0, 140, 255))
    if y % 100 == 0: d.text((2, y + 2), str(y), fill=(255, 0, 0))
pil.save(out, quality=85)
json.dump({"H": Hf.tolist(), "size": [w, h], "inliers": [nv, nh]}, open(out.rsplit('.', 1)[0] + '.json', 'w'))
print("inliers vert/hor", nv, nh, "size", w, h)
