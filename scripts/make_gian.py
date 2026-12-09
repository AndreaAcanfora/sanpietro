"""Make the "Gian" character from the CC0 "ragazzo" (Man in T-Shirt) model.

The reference is a video supplied by the contributor himself (170 cm, 60 kg): short dark-brown
hair and beard, charcoal zip-up hoodie with a cream sherpa-lined hood, drawstrings and a kangaroo
pocket, grey sweatpants, black sneakers with a light sole. This script derives the character
from ragazzo so the 24-bone rig and the walk/run clips are reused unchanged:

- the base-colour texture is recoloured region by region (classified by skin weights and bind-pose
  position, rasterised in UV space): sleeves and torso become the hoodie, jeans become sweatpants,
  shoes become black sneakers;
- the face is the contributor's own face, projected photographically from his video: the atlas in
  scripts/assets/gian_face.jpg holds four crops of frames he supplied (front at 6.0 s, left
  three-quarter at 8.0 s, left profile at 10.4 s, back of the head at 13.0 s; the video itself is not in the repository). Each head texel
  is mapped to the atlas by its bind-pose position, with landmark-anchored warps (eyes, brows, nose,
  mouth, chin, hairline, ears) and soft blending between the front / profile (mirrored for the right
  side) / back views by azimuth, so skin, eyes, hair and beard are the real pixels from the video.
  Small geometry tweaks fill the cheeks, widen the jaw, narrow/shorten the nose, trim the beard bulk
  and add a little quiff volume to match his proportions;
- the girth is slimmed towards each bone axis (sleeves get a little bulk over the bare arms);
- the whole model is scaled to 1.70 m;
- hood (outer + cream lining + back drape), zip, drawstrings and kangaroo pocket are added as
  extra skinned primitives with plain materials, weighted to the spine/neck/hips bones.

    .venv/bin/python scripts/make_gian.py client/public/characters/ragazzo.glb client/public/characters/gian.glb
    .venv/bin/python scripts/make_gian.py client/public/characters/ragazzo_hd.glb client/public/characters/gian_hd.glb
"""
import io, json, struct, sys
from pathlib import Path

import numpy as np
from PIL import Image

CT = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
HEIGHT = 1.70
# girth factor per bone (towards the bone axis): slim build, but sleeves/hoodie sit over the body
GIRTH = {"Hips": 0.95, "Spine02": 0.94, "Spine01": 0.94, "Spine": 0.95, "LeftShoulder": 0.98,
         "RightShoulder": 0.98, "LeftArm": 0.98, "RightArm": 0.98, "LeftForeArm": 1.27,
         "RightForeArm": 1.27, "LeftUpLeg": 0.97, "RightUpLeg": 0.97, "LeftLeg": 0.98,
         "RightLeg": 0.98, "Head": 0.99}
CATS = ["head", "hand", "sleeve", "torso", "leg", "foot", "neck"]
CAT_OF = {"Head": "head", "head_end": "head", "headfront": "head", "LeftHand": "hand",
          "RightHand": "hand", "LeftShoulder": "sleeve", "RightShoulder": "sleeve",
          "LeftArm": "sleeve", "RightArm": "sleeve", "LeftForeArm": "sleeve",
          "RightForeArm": "sleeve", "Hips": "torso", "Spine02": "torso", "Spine01": "torso",
          "Spine": "torso", "LeftUpLeg": "leg", "RightUpLeg": "leg", "LeftLeg": "leg",
          "RightLeg": "leg", "LeftFoot": "foot", "RightFoot": "foot", "LeftToeBase": "foot",
          "RightToeBase": "foot", "neck": "neck"}
HOODIE = np.array([112, 112, 116], float)      # charcoal grey, from the video
PANTS = np.array([128, 131, 140], float)      # medium blue-grey sweatpants
SHOE = np.array([30, 30, 33], float)        # black sneakers


def quat_mat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def main():
    src, dst = Path(sys.argv[1]), Path(sys.argv[2])
    d = src.read_bytes()
    jl = struct.unpack("<I", d[12:16])[0]
    g = json.loads(d[20:20 + jl])
    binoff = 20 + jl + 8
    blob = d[binoff:binoff + struct.unpack("<I", d[20 + jl:24 + jl])[0]]
    views = [blob[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]
             for bv in g["bufferViews"]]

    def read(ai):
        a = g["accessors"][ai]; bv = g["bufferViews"][a["bufferView"]]
        dt, n = CT[a["componentType"]], NC[a["type"]]
        start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        stride = bv.get("byteStride", np.dtype(dt).itemsize * n)
        raw = np.frombuffer(blob, np.uint8, count=stride * (a["count"] - 1) + np.dtype(dt).itemsize * n, offset=start)
        rows = np.lib.stride_tricks.as_strided(raw, (a["count"], np.dtype(dt).itemsize * n), (stride, 1))
        return rows.copy().view(dt).reshape(a["count"], n) if n > 1 else rows.copy().view(dt).reshape(-1)

    prim = g["meshes"][0]["primitives"][0]
    pos = read(prim["attributes"]["POSITION"]).astype(np.float64)
    uv = read(prim["attributes"]["TEXCOORD_0"]).astype(np.float64)
    joints = read(prim["attributes"]["JOINTS_0"]).astype(int)
    weights = read(prim["attributes"]["WEIGHTS_0"]).astype(np.float64)
    idx = read(prim["indices"]).astype(np.int64).reshape(-1, 3)
    joint_nodes = g["skins"][0]["joints"]
    names = [g["nodes"][j]["name"] for j in joint_nodes]
    jid = {n: i for i, n in enumerate(names)}

    # bind-pose world position of every node (metres)
    parent = {}
    for i, n in enumerate(g["nodes"]):
        for c in n.get("children", []):
            parent[c] = i
    world = {}

    def node_world(i):
        if i in world:
            return world[i]
        n = g["nodes"][i]
        m = np.eye(4)
        m[:3, :3] = quat_mat(n.get("rotation", [0, 0, 0, 1])) * np.array(n.get("scale", [1, 1, 1]))
        m[:3, 3] = n.get("translation", [0, 0, 0])
        if i in parent:
            m = node_world(parent[i]) @ m
        world[i] = m
        return m

    jpos = {n: node_world(joint_nodes[jid[n]])[:3, 3] for n in names}
    child = {"Hips": "Spine02", "Spine02": "Spine01", "Spine01": "Spine", "Spine": "neck",
             "neck": "Head", "Head": "head_end", "LeftShoulder": "LeftArm", "LeftArm": "LeftForeArm",
             "LeftForeArm": "LeftHand", "RightShoulder": "RightArm", "RightArm": "RightForeArm",
             "RightForeArm": "RightHand", "LeftUpLeg": "LeftLeg", "LeftLeg": "LeftFoot",
             "LeftFoot": "LeftToeBase", "RightUpLeg": "RightLeg", "RightLeg": "RightFoot",
             "RightFoot": "RightToeBase"}

    # ---- slim the girth towards each bone axis (weighted by the skin weights)
    disp = np.zeros_like(pos)
    for n, f in GIRTH.items():
        a = jpos[n]; axis = jpos[child[n]] - a; axis /= np.linalg.norm(axis)
        rel = pos - a
        off = rel - np.outer(rel @ axis, axis)
        w = np.where(joints == jid[n], weights, 0).sum(1)
        disp += (f - 1) * off * w[:, None]
    pos = pos + disp

    # ---- small face geometry tweaks (the base face is older and more hollow than the reference):
    # fuller cheeks, a narrower straighter nose, less beard bulk on the chin, ears tucked in and a
    # little fringe volume. Weighted by the Head bone so the rig/animations are untouched.
    hw = np.where(joints == jid["Head"], weights, 0).sum(1)
    px_, py_, pz_ = pos[:, 0], pos[:, 1], pos[:, 2]
    def sstep(a, b, v):
        t = np.clip((v - a) / (b - a), 0, 1)
        return t * t * (3 - 2 * t)
    def gauss(v, c, s):
        return np.exp(-0.5 * ((v - c) / s) ** 2)
    cheek = hw * gauss(py_, 1.605, 0.034) * gauss(np.abs(px_), 0.057, 0.02) * sstep(0.015, 0.05, pz_)
    pos[:, 2] += 0.0035 * cheek
    pos[:, 0] += np.sign(px_) * 0.0016 * cheek
    nose = hw * gauss(py_, 1.595, 0.032) * sstep(0.085, 0.115, pz_) * (1 - sstep(0.02, 0.034, np.abs(px_)))
    pos[:, 0] *= 1 - 0.15 * nose
    pos[:, 2] -= 0.003 * nose
    pos[:, 1] += 0.0025 * nose * sstep(0.1, 0.13, pz_)
    socket = hw * gauss(py_, 1.642, 0.016) * gauss(np.abs(px_), 0.037, 0.018) * sstep(0.05, 0.08, pz_)
    pos[:, 2] += 0.0032 * socket                                # eyes less sunken
    chin = hw * gauss(py_, 1.522, 0.026) * sstep(0.06, 0.095, pz_) * (1 - sstep(0.045, 0.065, np.abs(px_)))
    pos[:, 2] -= 0.0028 * chin                                  # short beard, not a full one
    ear = hw * gauss(py_, 1.64, 0.045) * sstep(0.08, 0.1, np.abs(px_)) * (1 - sstep(0.0, 0.03, pz_))
    pos[:, 0] -= np.sign(px_) * 0.004 * ear
    ridge = hw * gauss(py_, 1.66, 0.012) * gauss(np.abs(px_), 0.038, 0.024) * sstep(0.06, 0.09, pz_)
    pos[:, 2] -= 0.0075 * ridge                                  # soften the heavy brow ridge
    fringe = hw * sstep(1.695, 1.735, py_) * sstep(0.0, 0.045, pz_)
    pos[:, 2] += 0.0032 * fringe
    # proportions from the video: a wider jaw than the base model, a slightly shorter nose tip and
    # the swept-up quiff (front hair sits higher and further forward than the base hairline)
    jaw = hw * gauss(py_, 1.545, 0.038) * sstep(0.025, 0.055, np.abs(px_)) * sstep(-0.03, 0.02, pz_)
    pos[:, 0] *= 1 + 0.11 * jaw
    tip = hw * gauss(py_, 1.59, 0.018) * sstep(0.11, 0.13, pz_) * (1 - sstep(0.012, 0.024, np.abs(px_)))
    pos[:, 2] -= 0.004 * tip
    quiff = hw * sstep(1.705, 1.75, py_) * sstep(0.01, 0.05, pz_) * (1 - sstep(0.055, 0.085, np.abs(px_)))
    pos[:, 2] += 0.009 * quiff
    pos[:, 1] += 0.004 * quiff * sstep(1.74, 1.78, py_)
    lid_g = hw * gauss(py_, 1.652, 0.005) * gauss(np.abs(px_), 0.04, 0.022) * sstep(0.04, 0.075, pz_)
    pos[:, 1] += 0.0015 * lid_g
    # flatten the brow-to-eye shelf (its underside shades as a black wing over each eye)
    shelf = hw * gauss(py_, 1.652, 0.009) * gauss(np.abs(px_), 0.04, 0.026) * sstep(0.04, 0.07, pz_)
    pos[:, 2] += (0.096 - 0.32 * np.maximum(0, np.abs(px_) - 0.035) - pos[:, 2]) * 0.78 * shelf
    # smooth welded normals on the head only (the scan normals shade the brow/cheeks in hard facets)
    nrm = read(prim["attributes"]["NORMAL"]).astype(np.float64)
    fn = np.cross(pos[idx[:, 1]] - pos[idx[:, 0]], pos[idx[:, 2]] - pos[idx[:, 0]])
    acc_n = np.zeros_like(pos)
    for k in range(3):
        np.add.at(acc_n, idx[:, k], fn)
    _, weld = np.unique(np.round(pos * 4000).astype(np.int64), axis=0, return_inverse=True)
    welded = np.zeros_like(acc_n)
    np.add.at(welded, weld, acc_n)
    smooth_n = welded[weld]
    smooth_n /= np.maximum(np.linalg.norm(smooth_n, axis=1, keepdims=True), 1e-9)
    nrm = nrm * (1 - 0.95 * hw[:, None]) + smooth_n * (0.95 * hw[:, None])
    nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)

    # front surface of the torso, for the zip / pocket / drawstrings to sit on
    def front_z(x, y):
        m = (np.abs(pos[:, 0] - x) < 0.025) & (np.abs(pos[:, 1] - y) < 0.025) & (pos[:, 2] > 0)
        return pos[m, 2].max() if m.any() else 0.11

    # ---- recolour the base-colour texture, classified per texel
    img_i = next(i for i, im in enumerate(g["images"]) if im["name"] == "rig_basecolor")
    bv = g["bufferViews"][g["images"][img_i]["bufferView"]]
    img = Image.open(io.BytesIO(blob[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]])).convert("RGB")
    W, H = img.size
    tex = np.asarray(img).astype(np.float64)
    cat_w = np.zeros((len(pos), len(CATS)))
    for k in range(4):
        for ji, n in enumerate(names):
            sel = joints[:, k] == ji
            cat_w[sel, CATS.index(CAT_OF[n])] += weights[sel, k]
    # rasterise triangles in UV space, interpolating position and category
    acc_pos = np.zeros((H, W, 3)); acc_cat = np.zeros((H, W, len(CATS))); cover = np.zeros((H, W))
    px = uv * [W - 1, H - 1]
    for tri in idx:
        p = px[tri]
        x0, x1 = max(int(np.floor(p[:, 0].min())), 0), min(int(np.ceil(p[:, 0].max())), W - 1)
        y0, y1 = max(int(np.floor(p[:, 1].min())), 0), min(int(np.ceil(p[:, 1].max())), H - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        den = (p[1, 1] - p[2, 1]) * (p[0, 0] - p[2, 0]) + (p[2, 0] - p[1, 0]) * (p[0, 1] - p[2, 1])
        if abs(den) < 1e-9:
            continue
        l0 = ((p[1, 1] - p[2, 1]) * (xs - p[2, 0]) + (p[2, 0] - p[1, 0]) * (ys - p[2, 1])) / den
        l1 = ((p[2, 1] - p[0, 1]) * (xs - p[2, 0]) + (p[0, 0] - p[2, 0]) * (ys - p[2, 1])) / den
        l2 = 1 - l0 - l1
        inside = (l0 >= -0.02) & (l1 >= -0.02) & (l2 >= -0.02)
        if not inside.any():
            continue
        lam = np.stack([l0, l1, l2], -1)[inside]
        acc_pos[ys[inside], xs[inside]] = lam @ pos[tri]
        acc_cat[ys[inside], xs[inside]] = lam @ cat_w[tri]
        cover[ys[inside], xs[inside]] = 1
    cat = acc_cat.argmax(2)
    lum = tex @ [0.299, 0.587, 0.114]
    x, y, z = acc_pos[:, :, 0], acc_pos[:, :, 1], acc_pos[:, :, 2]
    out = tex.copy()

    def paint(mask, base, ref):
        f = np.minimum(0.78 + 0.32 * lum / ref, 1.14)[..., None]
        out[mask] = np.clip(base * f, 0, 255)[mask]

    hoodie = ((cat == CATS.index("sleeve")) | ((cat == CATS.index("torso")) & (y > 0.93))
              | ((cat == CATS.index("leg")) & (y > 0.985))) & (cover > 0)
    paint(hoodie, HOODIE, 115)
    # dark t-shirt showing at the neckline
    paint(hoodie & (y > 1.428) & (np.abs(x) < 0.034) & (z > 0.03), np.array([66, 66, 70], float), 115)
    pants = (((cat == CATS.index("leg")) & (y <= 0.985) | ((cat == CATS.index("torso")) & (y <= 0.93))) & (cover > 0))
    paint(pants, PANTS, 58)
    out[pants & (y < 0.10)] *= 0.88                      # ankle cuffs
    out[pants & (y > 1.03)] *= 0.9                       # waistband
    out[hoodie & (np.abs(x) > 0.43)] *= 0.85             # sleeve cuffs at the wrists
    out[hoodie & (y < 0.985) & (y > 0.93)] *= 0.86        # hoodie hem
    shoe = (cat == CATS.index("foot")) & (cover > 0)
    paint(shoe, SHOE, 85)
    sole = shoe & (y < 0.03)
    out[sole] = np.clip(lum[sole][:, None] * [0.92, 0.92, 0.9], 0, 255)   # light sole kept
    logo = shoe & (y > 0.042) & (y < 0.07) & (z > 0.0) & (z < 0.035) & (np.abs(x) > 0.218)
    out[logo] = [118, 121, 126]                          # light side mark of the sneakers
    skin = (np.isin(cat, [CATS.index("head"), CATS.index("hand"), CATS.index("neck")])
            & (cover > 0) & (tex[:, :, 0] > 90) & (tex[:, :, 0] > tex[:, :, 1]) & (tex[:, :, 1] > tex[:, :, 2]))
    out[skin] = np.clip(tex[skin] * [1.1, 1.14, 1.2] * 0.55 + tex[skin] * 0.45, 0, 255)
    hair = (cat == CATS.index("head")) & (cover > 0) & (lum < 115) & (y > 1.5)
    out[hair] = tex[hair] * [0.84, 0.79, 0.74]          # darker hair and beard, less grey

    # ---- project the contributor's real face from his video (atlas: front 6.0 s | left
    # three-quarter 8.0 s | left profile 10.4 s | back 13.0 s, four 570x840 crops). Landmarks were measured on those frames and on the
    # base model (eyes x+-0.037 y1.645, brows 1.66, nose tip 1.59 z0.132, mouth 1.559, chin 1.505,
    # ears x+-0.10 y1.64, top 1.78). Each texel is sampled from the view(s) facing its azimuth, with
    # piecewise warps that put the photo features exactly on the model features; the profile is
    # mirrored for the right side, which the video never shows in close-up.
    head = (cat == CATS.index("head")) & (cover > 0)
    ax = np.abs(x)
    neck = ((cat == CATS.index("neck")) | head) & (cover > 0) & (y <= 1.52) & (y > 1.435)
    region = head | neck
    xr, yr, zr, axr = x[region], y[region], z[region], ax[region]
    atlas_img = Image.open(Path(__file__).parent / "assets" / "gian_face.jpg").convert("RGB")
    atlas = np.asarray(atlas_img).astype(np.float64)
    # side/back views are sampled from a blurred copy: at grazing angles the sharp photo features
    # (beard edge, ear shadow) would otherwise smear into hard horizontal bands across the cheek
    atlas_soft = np.asarray(atlas_img.resize((atlas_img.width // 4, atlas_img.height // 4),
                                             Image.LANCZOS).resize(atlas_img.size,
                                                                   Image.BILINEAR)).astype(np.float64)
    TW = 570                                            # tile width: front|three-quarter|profile|back

    def warp(v, pairs):                                 # piecewise-linear map through (model, px) pairs
        return np.interp(v, [p[0] for p in pairs], [p[1] for p in pairs])

    def sample(tile, u, v, soft=False):                 # bilinear sample of one atlas tile
        u = np.clip(u, 0, TW - 1.001); v = np.clip(v, 0, atlas.shape[0] - 1.001)
        u0, v0 = u.astype(int), v.astype(int); fu, fv = u - u0, v - v0
        c = (atlas_soft if soft else atlas)[:, tile * TW:(tile + 1) * TW]
        return (c[v0, u0] * ((1 - fu) * (1 - fv))[:, None]
                + c[v0, u0 + 1] * (fu * (1 - fv))[:, None]
                + c[v0 + 1, u0] * ((1 - fu) * fv)[:, None]
                + c[v0 + 1, u0 + 1] * (fu * fv)[:, None])

    # front view: u from x (compressed past the cheeks so the ears land on the photo ears), with a
    # horizontal scale that peaks at the mouth (his mouth is wider than his eye spacing); v from y
    kx = warp(yr, [(1.44, 2400), (1.505, 2500), (1.545, 2650), (1.559, 2720), (1.59, 2620),
                   (1.645, 2700), (1.68, 2550), (1.73, 2400), (1.78, 2250)])
    # cap the sampled |x| on the cheeks/temples so side texels take interior cheek skin instead of
    # the hair/ear edge of the front frame (which smears across the cheek in three-quarter view)
    cap = warp(yr, [(1.44, 0.085), (1.53, 0.078), (1.58, 0.066), (1.64, 0.064), (1.68, 0.078), (1.70, 0.084),
                    (1.73, 0.088), (1.78, 0.09)])
    xeff = np.sign(xr) * np.where(axr < cap, axr, cap + (axr - cap) * 0.3)
    front = sample(0, 285 + xeff * kx,
                   warp(yr, [(1.44, 855), (1.505, 750), (1.559, 610), (1.59, 525), (1.645, 395),
                             (1.66, 350), (1.69, 285), (1.728, 172), (1.76, 95), (1.785, 38)]))
    # profile view (his left, model +x): u from z, v from y; ears get their own map because the ear
    # protrudes sideways and its z range does not line up with the cheek behind it
    pu = warp(zr, [(-0.13, 548), (-0.08, 462), (-0.04, 372), (0.0, 288), (0.03, 228), (0.06, 168),
                   (0.09, 108), (0.11, 68), (0.132, 14)])
    pv = warp(yr, [(1.44, 700), (1.505, 610), (1.559, 510), (1.59, 435), (1.645, 358),
                   (1.66, 322), (1.70, 228), (1.73, 168), (1.785, 52)])
    ear_m = (axr > 0.086) & (yr > 1.575) & (yr < 1.705) & (zr < 0.04)
    pu = np.where(ear_m, 355 - zr * 1850, pu)
    pv = np.where(ear_m, 438 + (1.64 - yr) * 1850, pv)
    prof = np.where((xr >= 0)[:, None], sample(2, pu, pv, soft=True), sample(2, TW - 1 - pu, pv, soft=True))
    prof *= [1.03, 1.01, 0.99]                          # profile frame is a touch darker/cooler
    # back view: u from -x (model +x appears on the left from behind), v from y; darken the
    # grey-lit hair back towards the front view's dark brown
    back = sample(3, 300 - xr * 2350,
                  warp(yr, [(1.44, 745), (1.505, 645), (1.56, 565), (1.64, 468), (1.70, 352),
                            (1.74, 248), (1.785, 58)]), soft=True) * [1.1, 1.07, 1.03]
    # three-quarter view (his left): u from a compressed x and from z, v from y; mirrored on the right
    tq_u = 306 + 2320 * np.sign(xr) * np.minimum(axr, 0.055) - 1070 * zr
    tq_v = warp(yr, [(1.44, 855), (1.505, 770), (1.559, 645), (1.59, 562), (1.645, 435),
                     (1.69, 322), (1.728, 212), (1.785, 42)])
    tq = np.where((xr >= 0)[:, None], sample(1, tq_u, tq_v, soft=True), sample(1, TW - 1 - tq_u, tq_v, soft=True))
    tq *= [1.02, 1.0, 0.98]
    # blend by azimuth around the head axis: front, three-quarter, profile, back
    ath = np.abs(np.degrees(np.arctan2(xr, zr + 0.012)))
    front_edge = 38 + 14 * sstep(1.56, 1.62, yr)
    w_front = 1 - sstep(front_edge, front_edge + 26, ath)
    w_back = sstep(112, 148, ath)
    w_tq = (1 - w_front) * (1 - sstep(76, 104, ath))
    w_prof = np.clip(1 - w_front - w_tq - w_back, 0, 1)
    photo = (front * w_front[:, None] + tq * w_tq[:, None] + prof * w_prof[:, None]
             + back * w_back[:, None])
    # the video is bright and warm and the game lighting lifts it further: darken, saturate, and
    # keep the hair from going grey; the cream hood lining must not leak onto the jaw/neck
    lum_p = photo @ [0.299, 0.587, 0.114]
    photo = lum_p[:, None] + (photo - lum_p[:, None]) * 1.16
    photo *= [0.855, 0.82, 0.78]
    photo *= (1 - 0.16 * sstep(1.695, 1.74, yr))[:, None]
    # cream hood lining leaking onto the jaw becomes beard; bright background in the hair zone and
    # the skull side behind the ear become dark hair; the neck fades to plain skin
    lining_a = np.maximum(sstep(192, 224, lum_p) * (1 - sstep(1.545, 1.575, yr)),
                          sstep(165, 205, lum_p) * (1 - sstep(1.53, 1.56, yr)) * sstep(42, 62, ath))
    photo = photo * (1 - lining_a[:, None]) + np.array([90, 72, 58], float) * lining_a[:, None]
    hair_a = np.maximum(0.8 * sstep(0.056, 0.076, axr) * sstep(0.032, -0.012, zr)
                        * sstep(1.545, 1.58, yr) * (1 - ear_m),
                        sstep(160, 205, lum_p) * sstep(1.675, 1.71, yr) * sstep(70, 100, ath))
    hair_tone = np.array([74, 60, 48], float) * (0.72 + 0.55 * np.clip(lum_p, 0, 160) / 160)[:, None]
    photo = photo * (1 - hair_a[:, None]) + hair_tone * hair_a[:, None]
    neck_a = 0.55 * (1 - sstep(1.49, 1.515, yr))
    photo = photo * (1 - neck_a[:, None]) + np.array([198, 152, 126], float) * neck_a[:, None]
    # apply to the whole head and fade into the neck skin below the jaw
    alpha = np.where(head[region], 1.0, 0.45 * sstep(1.435, 1.49, yr))
    out[region] = out[region] * (1 - alpha[:, None]) + np.clip(photo, 0, 255) * alpha[:, None]
    filled = cover > 0                                   # dilate over UV seams (no skin/black lines)
    for _ in range(6):
        acc = np.zeros_like(out); cnt = np.zeros((H, W))
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            sh = np.roll(out * filled[..., None], (dy, dx), (0, 1))
            m = np.roll(filled, (dy, dx), (0, 1))
            acc += sh; cnt += m
        new = ~filled & (cnt > 0)
        out[new] = acc[new] / cnt[new][:, None]
        filled |= new
    buf = io.BytesIO()
    Image.fromarray(out.astype(np.uint8)).save(buf, "JPEG", quality=90)
    views[g["images"][img_i]["bufferView"]] = buf.getvalue()
    nrm_i = next(i for i, im in enumerate(g["images"]) if im["name"] == "rig_normal")
    bv = g["bufferViews"][g["images"][nrm_i]["bufferView"]]
    nimg = Image.open(io.BytesIO(blob[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]])).convert("RGB")
    if nimg.size == (W, H):                              # fleece/sweatpants are smoother than denim/tee
        ntex = np.asarray(nimg).astype(np.float64)
        cloth = hoodie | pants | shoe
        ntex[cloth] = ntex[cloth] * 0.18 + np.array([128, 128, 255]) * 0.82
        ntex[head] = ntex[head] * 0.03 + np.array([128, 128, 255]) * 0.97   # young smooth face: no wrinkle relief
        buf = io.BytesIO(); Image.fromarray(ntex.astype(np.uint8)).save(buf, "JPEG", quality=90)
        views[g["images"][nrm_i]["bufferView"]] = buf.getvalue()
        mr_i = next(i for i, im in enumerate(g["images"]) if "metallic" in im["name"])
        bv = g["bufferViews"][g["images"][mr_i]["bufferView"]]
        mimg = Image.open(io.BytesIO(blob[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]])).convert("RGB")
        if mimg.size == (W, H):                          # matte skin/hair, no dark specular patches
            mtex = np.asarray(mimg).astype(np.float64)
            mtex[head] = [0, 215, 0]
            buf = io.BytesIO(); Image.fromarray(mtex.astype(np.uint8)).save(buf, "JPEG", quality=90)
            views[g["images"][mr_i]["bufferView"]] = buf.getvalue()
    g["images"][img_i]["name"] = "gian_basecolor"

    # ---- extra skinned geometry: hood, lining, zip, drawstrings, kangaroo pocket
    extra = []  # (positions, normals, indices, joints, weights, colour, double-sided)

    def add(verts, tris, skin, colour, double=False):
        v = np.array(verts, float); t = np.array(tris, np.uint32)
        nrm = np.zeros_like(v)
        fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
        for k in range(3):
            np.add.at(nrm, t[:, k], fn)
        nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-9)
        jj = np.zeros((len(v), 4), np.uint8); ww = np.zeros((len(v), 4))
        for i, s in enumerate(skin):
            for k, (n, w) in enumerate(s):
                jj[i, k], ww[i, k] = jid[n], w
        extra.append((v, nrm, t, jj, ww.astype(np.float32), colour, double))

    def torus(centre, R, r, scale, tilt, arc, skin):
        verts, tris, skins = [], [], []
        na, nb = 40, 14
        for i in range(na + 1):
            th = arc[0] + (arc[1] - arc[0]) * i / na       # 0 = front (+z), pi = back
            c = np.array([R * np.sin(th), 0, R * np.cos(th)])
            tang = np.array([np.cos(th), 0, -np.sin(th)])
            taper = 0.18 + 0.82 * min(1.0, min(i, na - i) / 6)
            for j in range(nb + 1):
                ph = 2 * np.pi * j / nb
                off = r * taper * (np.cos(ph) * np.array([np.sin(th), 0, np.cos(th)]) + np.sin(ph) * np.array([0, 1, 0]))
                p = (c + off) * scale
                p = np.array([p[0], p[1] * np.cos(tilt) - p[2] * np.sin(tilt),
                              p[1] * np.sin(tilt) + p[2] * np.cos(tilt)]) + centre
                verts.append(p); skins.append(skin)
        for i in range(na):
            for j in range(nb):
                a, b = i * (nb + 1) + j, (i + 1) * (nb + 1) + j
                tris += [[a, b, a + 1], [b, b + 1, a + 1]]
        return verts, tris, skins

    hood_skin = [("Spine", 0.7), ("neck", 0.3)]
    v, t, s = torus([0, 1.438, -0.045], 0.1, 0.04, [1.18, 0.78, 1.05], -0.42,
                    (1.12, 2 * np.pi - 1.12), hood_skin)
    add(v, t, s, [0.17, 0.17, 0.185, 1])
    v, t, s = torus([0, 1.45, -0.04], 0.094, 0.034, [1.18, 0.78, 1.05], -0.42,
                    (0.92, 2 * np.pi - 0.92), hood_skin)
    add(v, t, s, [0.72, 0.65, 0.52, 1])                     # cream sherpa lining
    # hood drape down the upper back
    verts, tris, skins = [], [], []
    for i in range(17):
        u = -1 + 2 * i / 16
        for j in range(9):
            vv = j / 8
            verts.append([0.145 * u * (1 - 0.38 * vv), 1.46 - vv * (0.175 - 0.075 * u * u),
                          -0.148 - 0.032 * (1 - u * u) * (1 - 0.4 * vv) - 0.004 * vv])
            skins.append([("Spine", 0.8), ("neck", 0.2)])
    for i in range(16):
        for j in range(8):
            a, b = i * 9 + j, (i + 1) * 9 + j
            tris += [[a, a + 1, b], [b, a + 1, b + 1]]
    add(verts, tris, skins, [0.2, 0.2, 0.215, 1], double=True)

    def spine_skin(y):
        stops = [(0.95, "Hips"), (1.1, "Spine02"), (1.25, "Spine01"), (1.4, "Spine")]
        for (y0, n0), (y1, n1) in zip(stops, stops[1:]):
            if y <= y1:
                f = max(0.0, (y - y0) / (y1 - y0))
                return [(n0, 1 - f), (n1, f)] if f > 0 else [(n0, 1.0)]
        return [("Spine", 1.0)]

    def ribbon(pts, half_w, skin_of):
        verts, tris, skins = [], [], []
        for p in pts:
            verts += [[p[0] - half_w, p[1], p[2]], [p[0] + half_w, p[1], p[2]]]
            skins += [skin_of(p[1])] * 2
        for i in range(len(pts) - 1):
            a = 2 * i
            tris += [[a, a + 2, a + 1], [a + 1, a + 2, a + 3]]
        return verts, tris, skins

    zip_pts = [[0, yy, front_z(0, yy) + 0.005] for yy in np.arange(0.97, 1.425, 0.03)]
    v, t, s = ribbon(zip_pts, 0.008, spine_skin)
    add(v, t, s, [0.07, 0.07, 0.075, 1], double=True)       # zip tape
    v, t, s = ribbon([[p[0], p[1], p[2] + 0.0015] for p in zip_pts], 0.0022, spine_skin)
    add(v, t, s, [0.18, 0.19, 0.2, 1], double=True)         # zip teeth
    # kangaroo pocket panel + slanted opening welts
    verts, tris, skins = [], [], []
    for i in range(13):
        u = -1 + 2 * i / 12
        for j in range(7):
            vv = j / 6; yy = 0.975 + 0.13 * vv; xx = u * (0.14 - 0.018 * vv)
            verts.append([xx, yy, front_z(xx, yy) + 0.006])
            skins.append(spine_skin(yy))
    for i in range(12):
        for j in range(6):
            a, b = i * 7 + j, (i + 1) * 7 + j
            tris += [[a, b, a + 1], [b, b + 1, a + 1]]
    add(verts, tris, skins, [0.155, 0.155, 0.17, 1], double=True)

    def tube(pts, r, skin_of, colour):
        verts, tris, skins = [], [], []
        nb = 7
        for i, p in enumerate(pts):
            d = np.array(pts[min(i + 1, len(pts) - 1)]) - np.array(pts[max(i - 1, 0)])
            d = d / max(np.linalg.norm(d), 1e-9)
            e1 = np.cross(d, [0, 0, 1]); e1 /= max(np.linalg.norm(e1), 1e-9)
            e2 = np.cross(d, e1)
            for j in range(nb + 1):
                ph = 2 * np.pi * j / nb
                verts.append(np.array(p) + r * (np.cos(ph) * e1 + np.sin(ph) * e2))
                skins.append(skin_of(p[1]))
        for i in range(len(pts) - 1):
            for j in range(nb):
                a, b = i * (nb + 1) + j, (i + 1) * (nb + 1) + j
                tris += [[a, b, a + 1], [b, b + 1, a + 1]]
        add(verts, tris, skins, colour)

    for sgn in (1, -1):                                     # hoodie drawstrings + pocket welts
        pts = [[sgn * 0.036, 1.428, front_z(sgn * 0.036, 1.428) + 0.01],
               [sgn * 0.045, 1.34, front_z(sgn * 0.045, 1.34) + 0.016],
               [sgn * 0.048, 1.25, front_z(sgn * 0.048, 1.25) + 0.018],
               [sgn * 0.047, 1.205, front_z(sgn * 0.047, 1.21) + 0.016]]
        tube(pts, 0.0042, spine_skin, [0.2, 0.2, 0.21, 1])
        welt = [[sgn * (0.138 - 0.042 * k / 4), 0.99 + 0.11 * k / 4,
                 front_z(sgn * (0.138 - 0.042 * k / 4), 0.99 + 0.11 * k / 4) + 0.009] for k in range(5)]
        tube(welt, 0.005, spine_skin, [0.09, 0.09, 0.1, 1])

    # ---- write the GLB back: replaced positions/texture, appended primitives, 1.70 m
    pos32 = pos.astype(np.float32)
    views[g["accessors"][prim["attributes"]["POSITION"]]["bufferView"]] = pos32.tobytes()
    views[g["accessors"][prim["attributes"]["NORMAL"]]["bufferView"]] = nrm.astype(np.float32).tobytes()
    pa = g["accessors"][prim["attributes"]["POSITION"]]
    pa["min"], pa["max"] = pos32.min(0).tolist(), pos32.max(0).tolist()
    root = g["nodes"][g["scenes"][0]["nodes"][0]]
    root["scale"] = [s * HEIGHT / 1.78 for s in root["scale"]]
    g["meshes"][0]["name"] = "gian"

    def add_view(data, target=None):
        views.append(data)
        bv = {"buffer": 0, "byteLength": len(data)}
        if target:
            bv["target"] = target
        g["bufferViews"].append(bv)
        return len(views) - 1

    def add_acc(data, typ, ct, target, arr=None):
        a = {"bufferView": add_view(data, target), "componentType": ct,
             "count": len(data) // (np.dtype(CT[ct]).itemsize * NC[typ]), "type": typ}
        if arr is not None:
            a["min"], a["max"] = arr.min(0).tolist(), arr.max(0).tolist()
        g["accessors"].append(a)
        return len(g["accessors"]) - 1

    for v, nrm, t, jj, ww, colour, double in extra:
        mat = {"name": "gian_detail", "doubleSided": double,
               "pbrMetallicRoughness": {"baseColorFactor": colour, "metallicFactor": 0.0,
                                        "roughnessFactor": 0.92}}
        g["materials"].append(mat)
        g["meshes"][0]["primitives"].append({
            "attributes": {"POSITION": add_acc(v.astype(np.float32).tobytes(), "VEC3", 5126, 34962, v.astype(np.float32)),
                           "NORMAL": add_acc(nrm.astype(np.float32).tobytes(), "VEC3", 5126, 34962),
                           "JOINTS_0": add_acc(jj.tobytes(), "VEC4", 5121, 34962),
                           "WEIGHTS_0": add_acc(ww.tobytes(), "VEC4", 5126, 34962)},
            "indices": add_acc(t.tobytes(), "SCALAR", 5125, 34963),
            "material": len(g["materials"]) - 1})
    blob_out = b""
    for bv, data in zip(g["bufferViews"], views):
        blob_out += b"\0" * (-len(blob_out) % 4)
        bv["byteOffset"], bv["byteLength"] = len(blob_out), len(data)
        blob_out += data
    g["buffers"][0]["byteLength"] = len(blob_out)
    js = json.dumps(g, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    blob_out += b"\0" * (-len(blob_out) % 4)
    out_glb = (struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob_out))
               + struct.pack("<II", len(js), 0x4E4F534A) + js
               + struct.pack("<II", len(blob_out), 0x004E4942) + blob_out)
    dst.write_bytes(out_glb)
    print(dst, len(out_glb), "bytes; height", HEIGHT, "m; extra primitives", len(extra))


if __name__ == "__main__":
    main()
