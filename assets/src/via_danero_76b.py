"""Via Bruno Danero 76B, Carloforte: the two-storey house of Beppe's photo of 19 December 2026, built in the
style of the Via XX Settembre houses (assets/src/via_xx_settembre.py, whose builder and parts it uses) instead of
the generated block (osmw1571739669) the world drew there.

What the photo shows (own: Beppe, from the street north-east of the house, and his street video):
- Upper floor in sage-green render under a white cornice, a white string course between the floors. In the
  middle a French window with white louvred shutters and a white frame, opening on a balcony: white ornate
  railing with a scalloped band under the handrail, a stone slab on four corbels. A small square window to the
  right of the balcony door.
- Ground floor in weathered beige render, peeled in patches down to the grey, over a darker stained plinth.
  Left, the tall weathered pale wooden double door of no. 76B with a dark transom opening over it and its plaque
  beside it; right, the cream panelled door of no. 76 with three small square lights at the top, a white surround
  and its plaque. Both doors stand in the same green-over-beige front: the pink house with the white decorated
  pilaster begins to the right of the 76 door, the beige house with the arched door to the left (the video), so
  the model is the whole front between the salmon-pink downpipe on the left and that pilaster on the right.
- The street in front is cobbled (already in the world).

Where it is: the even numbers of Via Bruno Danero run along the north-east front of the block osmw1571739669
(OpenStreetMap address nodes: no. 76 at 3203.7, -436.1 and no. 76a at 3199.6, -438.5, the wooden door of the
photo, 4.7 m north-west of the cream one). The front is that block's street edge; the model is the slice of the
block behind it, 9 m deep, cut out with carve and hidden in the client until the next world build. Heights from
the photo's two floors (ground floor 3.7 m, eave 7.5 m); the roof is not in the photo, so a flat roof behind the
cornice, low confidence. The sides and back are not photographed: plain plaster in the front's colours.

The textures are drawn here, not taken from the photo, as for Via XX Settembre. Colours sampled from the photo
(overcast light, brightened to the game's sun): green #48615d, beige #857263, the wooden door #706054, the
cream door #726e65.

Run: .venv/bin/python assets/src/via_danero_76b.py (writes assets/models/via_danero_76b/)
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(HERE))
import via_xx_settembre as vx  # noqa: E402

OUT = ROOT / "assets" / "models" / "via_danero_76b"
# the front's frame: the origin on the street edge at the front's middle, +x south-east along Via Bruno Danero
# (left to right as seen from the street), +z north-east out of the front; yaw turns the model's +x onto that axis
ORIGIN = (3200.56, -437.95)
AXIS = (0.859, 0.512)                    # south-east along the front (the block's street edge, OSM)
YAW = math.pi - math.atan2(AXIS[1], AXIS[0])   # the model's +z out of the front, north-east to the street
Y0 = 1.86                                # the terrain at the front (published terrain tiles)
W = 10.63                                # the front, downpipe to pilaster
DEPTH = 9.0
GF = 3.7                                 # the string course over the ground floor
EAVE = 7.5
# openings along the front, x from its south-east end (the downpipe, left in the photo) to the north-west end
# (the pink neighbour's pilaster, right in the photo), in the photo's left-to-right order: the wooden door of 76B
# with the balcony over it, the small square window, the cream door of 76, 4.73 m from the wooden one (the
# spacing of the OSM 76 and 76a address nodes on this front)
WOOD_X, SMALL_X, CREAM_X = 4.2, 7.55, 8.93
HIDE = [[-W / 2 - 0.3, -DEPTH - 0.3, W / 2 + 0.3, 0.3]]

# ------------------------------------------------------------------------------------------------- new parts
# The doors and the small window of this house, drawn into free slots of the Via XX Settembre atlas (this model's
# own copy: the Via XX Settembre models are not touched)
NEW_SLOTS = {"door_wood76b": 17, "door_cream76": 18, "win_small76b": 19}
vx.ATLAS_H = 2048                        # one more row of slots (24-31) under the Via XX Settembre ones
vx.SLOT.update(NEW_SLOTS)
WHITE = (238, 236, 228)


def _bevel_panel(d, box, col, depth=3):
    """a raised door panel with stepped mouldings: dark groove, lit bevel, shaded bevel, flat field"""
    x0, y0, x1, y1 = box
    dark = tuple(int(c * 0.68) for c in col)
    shade = tuple(int(c * 0.86) for c in col)
    lite = tuple(min(255, int(c * 1.1)) for c in col)
    d.rounded_rectangle(box, radius=10, fill=dark)
    d.rounded_rectangle([x0 + depth, y0 + depth, x1 - depth, y1 - depth], radius=8, fill=lite)
    d.rounded_rectangle([x0 + depth * 2, y0 + depth * 2, x1 - depth * 2, y1 - depth * 2], radius=7, fill=shade)
    d.rounded_rectangle([x0 + depth * 3, y0 + depth * 2, x1 - depth * 3, y1 - depth * 3], radius=6, fill=col)
    d.line([x0 + depth * 3, y1 - depth * 3, x1 - depth * 3, y1 - depth * 3], fill=lite, width=2)


def draw_new_slots(img: Image.Image):
    # the wooden door of 76B, as Beppe asked it again from the photo: two tall leaves of two wide vertical
    # planks each, pale paint weathered grey-brown with grain, streaks and damp at the foot, three pale strap
    # hinges a leaf (also in geometry, see door_hardware), a small central handle and lock, and over the leaves
    # the recessed transom: a dark opening with a paler inner panel at each side
    sl = vx.slot_box("door_wood76b")
    x0, y0, x1, y1 = sl
    w, h = x1 - x0, y1 - y0
    rng = np.random.default_rng(76)
    arr = np.zeros((h, w, 3), float)
    top = 64                                                 # the leaves' top edge; the transom is above it
    # transom: near-black opening, inner side panels catching a little light, a worn lintel shadow at the top
    arr[:top] = (38, 34, 30)
    arr[8:top, 14:74] = (112, 98, 80)
    arr[8:top, w - 74:w - 14] = (104, 92, 76)
    arr[8:top, 74:w - 74] = (16, 15, 14)
    arr[:8] = (70, 62, 52)
    arr[top - 5:top] *= 0.55                                 # shadow under the transom over the leaf tops
    # planks: four across the door, each its own pale tone, lit at its left edge, shaded at the seam
    seams = [6, w // 4, w // 2, 3 * w // 4, w - 6]
    for i in range(4):
        a, c = seams[i], seams[i + 1]
        tone = np.array((232, 214, 188), float) * rng.uniform(0.92, 1.04)
        grad = np.linspace(1.03, 0.95, c - a)[None, :, None]
        arr[top:, a:c] = tone * grad
    # wood grain: long vertical streaks, darker and lighter, wandering a little; a few knots
    yy = np.arange(top, h)
    for _ in range(150):
        gx = rng.uniform(8, w - 8)
        drift = np.cumsum(rng.normal(0, 0.25, h - top))
        xs = np.clip((gx + drift).astype(int), 0, w - 1)
        dark = rng.random() < 0.62
        k = rng.uniform(0.88, 0.96) if dark else rng.uniform(1.02, 1.07)
        y_start = int(rng.uniform(top, top + 120))
        arr[y_start:, xs[y_start - top:]] *= k
    for _ in range(9):                                       # knots with a dark heart and a pale ring
        kx, ky = rng.uniform(24, w - 24), rng.uniform(top + 60, h - 60)
        for r, k in ((7, 1.08), (4, 0.82), (2, 0.55)):
            ys, xs = np.mgrid[max(top, int(ky - r)):int(ky + r), max(0, int(kx - r)):int(kx + r)]
            m = (xs - kx) ** 2 + ((ys - ky) * 1.8) ** 2 < r * r
            arr[ys[m], xs[m]] *= k
    # weathering: grey blotches, rain streaks running down, scuffs and damp rising from the foot
    wear = np.clip(vx._noise((h, w), 7, 77) - 0.35, 0, 1)[..., None] * 0.3
    arr[top:] = arr[top:] * (1 - wear[top:]) + np.array((158, 148, 132), float) * wear[top:]
    for _ in range(46):
        gx = int(rng.uniform(8, w - 8)); length = int(rng.uniform(60, 320)); y_start = int(rng.uniform(top, h - length))
        arr[y_start:y_start + length, gx:gx + 2] *= rng.uniform(0.88, 0.96)
    damp = np.linspace(0, 0.42, 90)[:, None, None]
    arr[h - 90:] = arr[h - 90:] * (1 - damp) + np.array((96, 82, 66), float) * damp
    arr[top:top + 3] *= 1.12                                 # the worn top edge of the leaves catching the light
    img.paste(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)), (x0, y0))
    d = ImageDraw.Draw(img)
    mid = (x0 + x1) // 2
    for sx in seams[1:-1]:                                   # plank seams and the centre meeting gap
        d.line([x0 + sx, y0 + top, x0 + sx, y1], fill=(74, 64, 52), width=3 if sx == w // 2 else 2)
        d.line([x0 + sx + 2, y0 + top, x0 + sx + 2, y1], fill=(228, 214, 192), width=1)
    for a, c in ((x0 + 8, mid - 4), (mid + 4, x1 - 8)):     # strap shadows under the geometry straps
        for fy in (0.1, 0.5, 0.92):
            yy2 = y0 + top + int((h - top) * fy)
            d.rectangle([a, yy2 + 5, c, yy2 + 12], fill=(128, 112, 92))
    hy = y0 + top + int((h - top) * 0.5)                     # handle shadow and the lock plate (geometry on top)
    d.rectangle([mid - 20, hy - 16, mid - 8, hy + 22], fill=(66, 58, 48))
    d.ellipse([mid + 6, hy + 2, mid + 20, hy + 18], fill=(52, 46, 40))
    # the cream door of 76: three panelled columns under three small dark square lights, raised mouldings with
    # lit and shaded bevels, a round dark knob and a small lock below it, paint a little worn at the foot
    sl = vx.slot_box("door_cream76")
    x0, y0, x1, y1 = sl
    d = ImageDraw.Draw(img)
    cream = (222, 216, 192)
    d.rectangle(sl, fill=tuple(int(v * 0.66) for v in cream))
    cols = [(x0 + 10, x0 + 84), (x0 + 92, x1 - 92), (x1 - 84, x1 - 10)]
    for a, c in cols:
        d.rectangle([a, y0 + 8, c, y1 - 4], fill=cream)
        d.line([a, y0 + 8, a, y1 - 4], fill=tuple(min(255, int(v * 1.08)) for v in cream), width=2)
        d.line([c - 2, y0 + 8, c - 2, y1 - 4], fill=tuple(int(v * 0.8) for v in cream), width=2)
        _bevel_panel(d, (a + 9, y0 + 84, c - 9, y0 + 322), cream)      # the long upper panel
        _bevel_panel(d, (a + 9, y0 + 348, c - 9, y0 + 478), cream)     # the shorter lower panel
    for a, c in cols:                                        # the three square lights, dark with a lit top edge
        cx = (a + c) // 2
        d.rectangle([cx - 21, y0 + 24, cx + 21, y0 + 66], fill=tuple(int(v * 0.72) for v in cream))
        d.rectangle([cx - 18, y0 + 27, cx + 18, y0 + 63], fill=(30, 29, 28))
        d.line([cx - 18, y0 + 27, cx + 18, y0 + 27], fill=(120, 124, 120), width=2)
    arr = np.array(img.crop(sl)).astype(float)               # gentle wear and damp at the foot
    wear = np.clip(vx._noise((512, 256), 9, 79) - 0.6, 0, 1)[..., None] * 0.18
    arr = arr * (1 - wear) + np.array((176, 168, 148), float) * wear
    damp = np.linspace(0, 0.25, 60)[:, None, None]
    arr[452:] = arr[452:] * (1 - damp) + np.array((140, 132, 112), float) * damp
    img.paste(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)), (x0, y0))
    # the small square window right of the balcony door: dark glass in a plain reveal
    sl = vx.slot_box("win_small76b")
    d = ImageDraw.Draw(img)
    d.rectangle(sl, fill=(226, 222, 210))
    vx._glass(img, (sl[0] + 16, sl[1] + 16, sl[2] - 16, sl[3] - 16), 78, -0.5)


def tex_rail_scallop() -> Image.Image:
    """the balcony railing of the photo: white bars with a scalloped band of arcs under the handrail, alpha mask,
    0.5 m along x 1.0 m up (256 x 512) as the Via XX Settembre railings"""
    w, h = 256, 512
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    col = (240, 240, 234, 255)
    d.rectangle([0, 0, w, 20], fill=col)                     # the handrail
    d.rectangle([0, h - 16, w, h], fill=col)                 # the foot bar
    for x in range(0, w + 1, 64):                            # the scallops: arcs hanging from the handrail
        d.arc([x - 32, 14, x + 32, 118], 0, 180, fill=col, width=13)
    d.rectangle([0, 118, w, 124], fill=col)
    for x in range(16, w, 32):                               # the bars
        d.rectangle([x - 5, 20, x + 5, h], fill=col)
    return img


def tex_plaque(text: str) -> Image.Image:
    """a house-number plaque: black figures on a white tile, as beside both doors in the photo"""
    img = Image.new("RGB", (128, 96), (240, 238, 232))
    d = ImageDraw.Draw(img)
    d.rectangle([2, 2, 125, 93], outline=(90, 88, 84), width=3)
    f = vx._sans(52 if len(text) < 3 else 42)
    tw = d.textlength(text, font=f)
    d.text(((128 - tw) / 2, 20), text, font=f, fill=(30, 30, 30))
    return img


# ------------------------------------------------------------------------------------------------- materials
COL = {"verde": (134, 174, 162), "beige": (224, 200, 172), "bianco": WHITE, "plinto": (152, 136, 118),
       "salmone": (206, 128, 112), "pietra": (150, 144, 136)}


def materials() -> dict:
    m = vx._m
    atlas = vx.tex_atlas()
    draw_new_slots(atlas)
    return {
        # the upper floor's sage-green render: clean and even in the photo (Beppe asked the stains off),
        # only the faintest plaster variation so it does not read as flat paint
        "w_verde": m("w_verde", None, 0.92, tex=vx.tex_plaster(COL["verde"], 761, amount=0.008, blotch=0.0,
                                                                patches=0.0)),
        # the ground floor: beige render peeled in patches down to the grey (the photo)
        "w_beige": m("w_beige", None, 0.94, tex=vx.tex_plaster(COL["beige"], 762, amount=0.03, blotch=0.09,
                                                                patches=0.16)),
        "w_plinto": m("w_plinto", None, 0.95, tex=vx.tex_plaster(COL["plinto"], 763, amount=0.04, blotch=0.1,
                                                                  patches=0.15)),
        "t_bianco": m("t_bianco", vx._lighter(COL["bianco"], 1.02), 0.8),
        "win": m("win", None, 0.55, tex=atlas),
        "rail_white": m("rail_white", None, 0.6, tex=tex_rail_scallop(), double=True, mask=True),
        "flat": m("flat", None, 0.95, tex=vx.tex_plaster((176, 170, 160), 764, amount=0.05, blotch=0.06)),
        "stone": m("stone", COL["pietra"], 0.85),
        "dark": m("dark", (40, 40, 42), 0.5, 0.5),
        "strap": m("strap", (196, 180, 152), 0.55, 0.35),   # the wooden door's pale strap hinges
        "iron": m("iron", (58, 54, 50), 0.45, 0.5),         # handles, lock and the cream door's knob
        "pipe": m("pipe", COL["salmone"], 0.7),
        "plaque76b": m("plaque76b", None, 0.6, tex=tex_plaque("76B")),
        "plaque76": m("plaque76", None, 0.6, tex=tex_plaque("76")),
    }


vx.TILE["w_plinto"] = 3.0


# ------------------------------------------------------------------------------------------------- the front
class Front(vx.Front):
    """the Via XX Settembre front with this house's doors and small window (the spec's openings carry their slots
    by x), its balcony on four corbels, the downpipe and the plaques"""

    def layout(self):
        super().layout()
        for o in self.ops:
            for x, slot in ((WOOD_X, "door_wood76b"), (CREAM_X, "door_cream76"), (SMALL_X, "win_small76b")):
                if abs(o.xc - x) < 0.05:
                    o.slot = slot
            if o.kind == "fr":                               # white louvred shutters, closed (the photo)
                o.slot = "fr_white"
            if abs(o.xc - SMALL_X) < 0.05:                   # the small square window, high on the green wall
                o.x0, o.x1, o.y0, o.y1 = SMALL_X - 0.28, SMALL_X + 0.28, GF + 1.85, GF + 2.45
        # the balcony is wider and deeper than the street's default, on the French window over the wooden door
        self.balconies = [(WOOD_X, GF + 0.2, 3.1, 0.95, "white")]

    def surround(self, o):
        # the doors' surrounds as in the photo: worn beige stone round the wooden door, a wide white frame
        # round the cream one; everything else keeps the street's white trim
        if o.kind == "door" and abs(o.xc - WOOD_X) < 0.05:
            f, mat = 0.16, "w_plinto"
        elif o.kind == "door" and abs(o.xc - CREAM_X) < 0.05:
            f, mat = 0.2, self.trim
        else:
            return super().surround(o)
        b = self.b
        b.box(mat, o.x0 - f, o.x0, 0.0, o.y1 + f, -vx.T, 0.045)
        b.box(mat, o.x1, o.x1 + f, 0.0, o.y1 + f, -vx.T, 0.045)
        b.box(mat, o.x0 - f, o.x1 + f, o.y1, o.y1 + f, -vx.T, 0.045)
        if abs(o.xc - CREAM_X) < 0.05:                      # the cream door's stone threshold step
            b.box("stone", o.x0 - f, o.x1 + f, -0.04, 0.05, -vx.RECESS, 0.16)


SPEC = vx.S(gf=GF, floors=[GF + 0.2], eave=EAVE, bays=[WOOD_X, SMALL_X], upper=["bw"],
            gfo=[(WOOD_X, 1.5, "door_brown"), (CREAM_X, 1.25, "door_brown")],
            gfw=[(0.0, 99.0, "beige")], lesene=(False, False), cornice=0.32, plinth=False)


def extras(b: vx.B):
    """in the front's frame (x from its left end, wall at z = 0): the stained plinth along the foot, the balcony's
    two extra corbels, the salmon-pink downpipe at the left end and the number plaques beside the doors"""
    doors = [(WOOD_X - 0.75, WOOD_X + 0.75, -1, 1), (CREAM_X - 0.63, CREAM_X + 0.63, -1, 1)]
    for (p, q, ya, yb) in vx.wall_pieces(0.0, W, -0.3, 0.85, doors):
        b.box("w_plinto", p, q, ya, yb, -vx.T, 0.03)
    for x in (WOOD_X - 0.52, WOOD_X + 0.52):                 # the middle corbels (the outer two are the balcony's)
        b.box("t_bianco", x - 0.09, x + 0.09, GF - 0.22, GF + 0.12, 0.0, 0.72)
        b.box("t_bianco", x - 0.07, x + 0.07, GF - 0.42, GF - 0.22, 0.0, 0.34)
    pipe = trimesh.creation.cylinder(radius=0.055, height=EAVE - 0.2, sections=10)
    pipe.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, (1, 0, 0)))   # upright (AGENTS #1)
    pipe.apply_translation((0.32, (EAVE - 0.2) / 2, 0.1))
    b.add("pipe", pipe)
    railing(b)
    door_hardware(b)
    b.quad("plaque76b", WOOD_X + 0.92, WOOD_X + 1.2, 2.35, 2.56, 0.02, (0, 0, 1, 1))
    b.quad("plaque76", CREAM_X + 0.8, CREAM_X + 1.05, 2.5, 2.69, 0.02, (0, 0, 1, 1))



def door_hardware(b: vx.B):
    """the doors' ironwork in real geometry over their drawn textures (the photo): the wooden door's three pale
    strap hinges a leaf with their rivets, its small central handle and lock, the transom's recessed dark
    opening stepped back from the leaf tops; the cream door's round knob and small lock. Door quads sit at
    z = -RECESS, tops at 2.7; the wooden leaves end at 2.37, under the transom"""
    z0, z1 = -vx.RECESS, -vx.RECESS + 0.028
    leaf_top = 2.7 * (1 - 64 / 512)
    for a, c in ((WOOD_X - 0.72, WOOD_X - 0.06), (WOOD_X + 0.06, WOOD_X + 0.72)):
        for fy in (0.1, 0.5, 0.92):
            y = leaf_top * (1 - fy)
            b.box("strap", a, c, y - 0.024, y + 0.024, z0, z1)
            for fx in (0.08, 0.38, 0.68, 0.94):              # rivets along the strap
                x = a + (c - a) * fx
                b.box("iron", x - 0.011, x + 0.011, y - 0.011, y + 0.011, z1, z1 + 0.012)
    hy = leaf_top * 0.5                                      # the small handle and lock at the meeting stile
    b.box("iron", WOOD_X - 0.1, WOOD_X - 0.045, hy - 0.02, hy + 0.1, z0, z1 + 0.03)
    b.box("iron", WOOD_X + 0.045, WOOD_X + 0.11, hy - 0.05, hy + 0.05, z0, z1 + 0.015)
    # the transom stepped back: dark reveal sides and a lintel shadow over the opening
    b.box("dark", WOOD_X - 0.75, WOOD_X - 0.68, leaf_top, 2.7, -0.3, z0)
    b.box("dark", WOOD_X + 0.68, WOOD_X + 0.75, leaf_top, 2.7, -0.3, z0)
    b.box("dark", WOOD_X - 0.75, WOOD_X + 0.75, 2.64, 2.7, -0.3, z0)
    knob = trimesh.creation.icosphere(subdivisions=2, radius=0.042)   # the cream door's round knob
    knob.apply_translation((CREAM_X + 0.17, 1.32, z1 + 0.02))
    b.add("iron", knob)
    b.box("iron", CREAM_X - 0.03, CREAM_X + 0.03, 0.98, 1.06, z0, z1 + 0.01)   # its small lock below


def _bar(b: vx.B, p0, p1, t=0.03):
    """a square bar between two points in a vertical plane (the railing's festoon arcs), white"""
    p0, p1 = np.array(p0, float), np.array(p1, float)
    d = p1 - p0
    length = float(np.linalg.norm(d))
    m = trimesh.creation.box((length, t, t))
    axis = np.cross((1, 0, 0), d / length)
    if np.linalg.norm(axis) > 1e-6:
        ang = math.acos(float(np.clip(d[0] / length, -1, 1)))
        m.apply_transform(trimesh.transformations.rotation_matrix(ang, axis))
    m.apply_translation((p0 + p1) / 2)
    b.add("t_bianco", m)


def railing(b: vx.B):
    """the balcony railing in real geometry over its alpha picture (Beppe: the picture alone read as no railing
    from the street): white vertical bars, corner posts, a mid rail and the festoon arcs of the photo, on the
    front and both returns. Balcony: centre WOOD_X, slab top GF + 0.3, front at z 0.91, half-width 1.51"""
    xc, zf, half = WOOD_X, 0.91, 1.51
    y0, y1 = GF + 0.32, GF + 1.25                       # foot of the bars to the handrail
    for i in range(25):                                  # front bars, every 12.6 cm
        x = xc - half + i * (2 * half / 24)
        b.box("t_bianco", x - 0.014, x + 0.014, y0, y1, zf - 0.014, zf + 0.014)
    for x in (xc - half, xc + half):                     # side returns and corner posts
        for i in range(7):
            z = 0.1 + i * (zf - 0.1) / 6
            b.box("t_bianco", x - 0.014, x + 0.014, y0, y1, z - 0.014, z + 0.014)
        b.box("t_bianco", x - 0.026, x + 0.026, y0 - 0.02, y1 + 0.03, zf - 0.026, zf + 0.026)
    ym = GF + 0.92                                       # the band the festoons hang to
    b.box("t_bianco", xc - half, xc + half, ym - 0.018, ym + 0.018, zf - 0.018, zf + 0.018)
    for x in (xc - half, xc + half):
        b.box("t_bianco", x - 0.018, x + 0.018, ym - 0.018, ym + 0.018, 0.0, zf)
    def festoon(a, c, fixed, front=True):                # one scallop: an arc from a to c hanging to ym
        pts = []
        for k in range(7):
            t = k / 6
            u = a + (c - a) * t
            y = y1 - (y1 - ym) * math.sin(math.pi * t)
            pts.append((u, y, fixed) if front else (fixed, y, u))
        for p0, p1 in zip(pts, pts[1:]):
            _bar(b, p0, p1, 0.028)
    for i in range(6):                                   # six festoons across the front
        festoon(xc - half + i * (2 * half / 6), xc - half + (i + 1) * (2 * half / 6), zf)
    for x in (xc - half, xc + half):                     # two on each return
        festoon(0.02, zf / 2, x, front=False)
        festoon(zf / 2, zf, x, front=False)


SOURCES = [
    {"photo": "own:Beppe, Via Bruno Danero 76B from the street, 19 December 2026 (reference/photos/"
              "own-danero76b.jpg) and his street video of the same morning (not committed: cars and plates in it)",
     "note": "the whole front: sage-green upper floor with white cornice and string course, the French window with "
             "white louvred shutters on the balcony with the scalloped white railing, stone slab on four corbels, "
             "the small square window to its right; the weathered beige ground floor peeled to the grey over the "
             "stained plinth, the pale wooden double door of 76B with its dark transom and plaque, the cream "
             "panelled door of 76 with three square lights and its plaque, the salmon-pink downpipe at the left "
             "end. The pink house with the decorated pilaster begins right of the 76 door and the beige house with "
             "the arched door left of the downpipe (the video), so both doors are this house's front"},
    {"photo": "osm:OpenStreetMap contributors (ODbL): the block outline (way 1571739669) and the address nodes "
              "of nos. 76 and 76a on Via Bruno Danero, which put the two doors"},
    {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "the roof behind the cornice is not in the photo: "
                                                                "a flat roof, low confidence"},
]


def build(out: Path = OUT):
    mats = materials()
    b = vx.B()
    # the front, built along x from its south-east end, placed with its middle on the origin
    fr = Front(W, SPEC, "w_verde", "t_bianco", 76)
    front = fr.build()
    extras(front)
    M = np.eye(4)
    M[0, 3] = -W / 2
    b.place(front, M)
    # the body behind the front: plain walls in the front's colours, split at the string course, a flat roof
    for (x0, x1, z0, z1) in ((-W / 2, -W / 2 + vx.T, -DEPTH, 0.0), (W / 2 - vx.T, W / 2, -DEPTH, 0.0),
                             (-W / 2, W / 2, -DEPTH, -DEPTH + vx.T)):
        b.box("w_beige", x0, x1, -1.0, GF, z0, z1)
        b.box("w_verde", x0, x1, GF, EAVE, z0, z1)
    b.box("flat", -W / 2, W / 2, EAVE - 0.15, EAVE, -DEPTH, 0.0)
    tris = b.save(out / "model.glb", mats, "via_danero_76b")
    ring = [[-W / 2, 0.0], [W / 2, 0.0], [W / 2, -DEPTH], [-W / 2, -DEPTH]]
    meta = {
        "name": "Via Bruno Danero 76B",
        "x": ORIGIN[0], "z": ORIGIN[1], "y": Y0, "yaw": round(YAW, 5),
        "carve": [ring],
        # until the next world build cuts the slice out of the generated block (carve), the client hides the
        # block's geometry inside this box (model frame); it stops at the party walls, short of the neighbours
        "hide": HIDE,
        "collide": [{"poly": [[round(x, 2), round(z, 2)] for x, z in ring], "top": EAVE}],
        "license": "CC BY-SA 4.0",
        "author": "Beppe",
        "sources": SOURCES,
    }
    out.mkdir(parents=True, exist_ok=True)
    (out / "model.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False) + "\n")
    return tris


def main():
    print("via_danero_76b", build(), "triangles")


if __name__ == "__main__":
    main()
