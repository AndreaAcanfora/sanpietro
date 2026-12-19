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


def draw_new_slots(img: Image.Image):
    # the wooden door of 76B: two weathered pale plank leaves with strap hinges under a dark transom opening
    sl = vx.slot_box("door_wood76b")
    x0, y0, x1, y1 = sl
    d = ImageDraw.Draw(img)
    d.rectangle(sl, fill=(52, 46, 40))                       # the dark transom opening
    d.rectangle([x0 + 30, y0 + 8, x1 - 30, y0 + 52], fill=(24, 22, 20))
    top = y0 + 62
    mid = (x0 + x1) // 2
    rng = np.random.default_rng(76)
    for a, c in ((x0 + 6, mid - 2), (mid + 2, x1 - 6)):
        for xx in range(a, c - 20, 42):                      # vertical planks, each its own pale tone
            tone = int(rng.uniform(176, 198))
            d.rectangle([xx, top, min(xx + 40, c), y1], fill=(tone, tone - 18, tone - 42))
        for fy in (0.06, 0.52, 0.93):                       # the strap hinges
            yy = top + int((y1 - top) * fy)
            d.rectangle([a + 4, yy, c - 4, yy + 9], fill=(120, 104, 84))
    d.rectangle([mid - 16, top + int((y1 - top) * 0.5), mid - 9, top + int((y1 - top) * 0.5) + 24],
                fill=(70, 62, 54))                           # the handle
    arr = np.array(img.crop((x0, top, x1, y1))).astype(float)
    wear = np.clip(vx._noise((y1 - top, x1 - x0), 5, 77) - 0.25, 0, 1)[..., None] * 0.55
    arr = arr * (1 - wear) + np.array((150, 138, 120), float) * wear
    img.paste(Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)), (x0, top))
    # the cream door of 76: two panelled leaves, three small square lights at the top, a round knob
    sl = vx.slot_box("door_cream76")
    x0, y0, x1, y1 = sl
    d = ImageDraw.Draw(img)
    cream = (216, 210, 188)
    d.rectangle(sl, fill=tuple(int(v * 0.72) for v in cream))
    mid = (x0 + x1) // 2
    for a, c in ((x0 + 8, mid - 3), (mid + 3, x1 - 8)):
        d.rectangle([a, y0 + 6, c, y1], fill=cream)
        h = y1 - y0 - 20
        for s, e in ((0.16, 0.52), (0.58, 0.82), (0.86, 0.98)):
            vx._panel(d, (a + 14, y0 + 10 + int(h * s), c - 14, y0 + 10 + int(h * e)), cream)
    for cx in (x0 + 42, mid, x1 - 42):                       # the three square lights
        d.rectangle([cx - 20, y0 + 22, cx + 20, y0 + 62], fill=(38, 36, 34))
    d.ellipse([mid + 26, y0 + int((y1 - y0) * 0.52), mid + 42, y0 + int((y1 - y0) * 0.52) + 16],
              fill=(60, 56, 50))                             # the knob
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
        # the upper floor's sage-green render, a little weathered (the photo)
        "w_verde": m("w_verde", None, 0.92, tex=vx.tex_plaster(COL["verde"], 761, amount=0.02, blotch=0.045,
                                                                patches=0.03)),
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
    b.quad("plaque76b", WOOD_X + 0.92, WOOD_X + 1.2, 2.35, 2.56, 0.02, (0, 0, 1, 1))
    b.quad("plaque76", CREAM_X + 0.8, CREAM_X + 1.05, 2.5, 2.69, 0.02, (0, 0, 1, 1))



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
