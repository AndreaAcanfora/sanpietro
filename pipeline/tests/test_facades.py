"""Facade sides (build_facades.py, audit D-001/D-002), on a small made-up world.

Layout (local x east, z south; one mask tile x 0..250, z -250..0): an east-west road at
z -104..-96 with a pavement north of it. House A (x 120..132, z -120..-110) fronts the road
to the south and shares its east wall with house B (x 132..144). House C (x 40..52,
z -92..-82) fronts the road to the north, on a named commercial street (Via Roma, x 20..70).
House E is ashlar. One plain wall and one roof quad must never be touched."""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import build_facades as bf  # noqa: E402
import build_lamps as bl  # noqa: E402
from glb import write_glb  # noqa: E402

PX = bl.PX


def wall(p0, p1, normal, alpha=255, eave=6.0):
    """one wall quad as build_buildings.py emits it: bottom pair, top pair, unshared vertices"""
    L = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
    pos = [(p0[0], -1, p0[1]), (p1[0], -1, p1[1]), (p1[0], eave, p1[1]), (p0[0], eave, p0[1])]
    return {"pos": pos, "nrm": [(normal[0], 0, normal[1])] * 4,
            "col": [(200, 180, 150, alpha)] * 4,
            "uv0": [(0, -1), (L, -1), (L, eave), (0, eave)], "uv1": [(L, eave)] * 4}


# (name, quad) in file order; the expected code after classification is in EXPECTED
WALLS = [
    ("A south, street front", wall((120, -110), (132, -110), (0, 1))),
    ("A north, back", wall((132, -120), (120, -120), (0, -1))),
    ("A east, party wall", wall((132, -110), (132, -120), (1, 0))),
    ("B west, party wall", wall((132, -120), (132, -110), (-1, 0))),
    ("B south, street front", wall((132, -110), (144, -110), (0, 1))),
    ("C north, commercial", wall((52, -92), (40, -92), (0, -1))),
    ("C south, back", wall((40, -82), (52, -82), (0, 1))),
    ("E south, ashlar front", wall((180, -110), (192, -110), (0, 1), alpha=230)),
    ("E north, ashlar back", wall((192, -120), (180, -120), (0, -1), alpha=230)),
    ("plain wall, untouched", wall((200, -110), (212, -110), (0, 1), alpha=128)),
]
EXPECTED = [bf.FRONT, bf.BACK, bf.BLIND, bf.BLIND, bf.FRONT, bf.COMMERCIAL, bf.BACK,
            bf.FRONT - bf.ASHLAR_OFF, bf.BACK - bf.ASHLAR_OFF, 128]

OUTLINES = [
    [(120, -120), (132, -120), (132, -110), (120, -110)],     # A
    [(132, -120), (144, -120), (144, -110), (132, -110)],     # B, touching A
    [(40, -92), (52, -92), (52, -82), (40, -82)],             # C
    [(180, -120), (192, -120), (192, -110), (180, -110)],     # E
    [(200, -120), (212, -120), (212, -110), (200, -110)],
]


def world(tmp_path):
    m = np.zeros((bl.MASK_PX, bl.MASK_PX, 3), np.uint8)

    def rows(z0, z1):
        return slice(int((250 + z0) / PX), int((250 + z1) / PX))

    m[rows(-104, -96), :, 0] = 255            # asphalt
    m[rows(-106, -104), :, 1] = 255           # pavement north of the road
    (tmp_path / "masks").mkdir()
    Image.fromarray(m).save(tmp_path / "masks" / "0_0.png")
    (tmp_path / "collide").mkdir()
    (tmp_path / "collide" / "0_0.json").write_text(json.dumps(
        [{"p": [round(v * 10) for xz in b for v in xz], "t": 6} for b in OUTLINES]))
    (tmp_path / "nav.json").write_text(json.dumps({
        "version": 1, "names": ["", "Via Roma"], "classes": ["residential"],
        "nodes": [[20, -100], [70, -100]], "edges": [[0, 1, 3, 30, 1, 0]]}))
    (tmp_path / "heroes").mkdir()
    pos = np.array([p for _, w in WALLS for p in w["pos"]], np.float32)
    # one roof quad on top of A (alpha 0, normal up): never classified
    pos = np.vstack([pos, [(120, 6, -120), (132, 6, -120), (132, 6, -110), (120, 6, -110)]]).astype(np.float32)
    n = len(pos)
    nrm = np.array([p for _, w in WALLS for p in w["nrm"]] + [(0, 1, 0)] * 4, np.float32)
    col = np.array([p for _, w in WALLS for p in w["col"]] + [(160, 90, 70, 0)] * 4, np.uint8)
    uv0 = np.array([p for _, w in WALLS for p in w["uv0"]] + [(0, 0)] * 4, np.float32)
    uv1 = np.array([p for _, w in WALLS for p in w["uv1"]] + [(0, 6)] * 4, np.float32)
    idx = np.array([[4 * i, 4 * i + 1, 4 * i + 2, 4 * i, 4 * i + 2, 4 * i + 3]
                    for i in range(n // 4)], np.uint32).ravel()
    (tmp_path / "buildings").mkdir()
    write_glb(tmp_path / "buildings" / "0_0.glb",
              {"POSITION": pos, "NORMAL": nrm, "COLOR_0": col, "TEXCOORD_0": uv0, "TEXCOORD_1": uv1},
              idx, normalized=("COLOR_0",))
    return tmp_path


def alphas(root):
    data, gltf, off = bf.read_glb(root / "buildings" / "0_0.glb")
    col, _ = bf.accessor(gltf, data, off, "COLOR_0")
    return [int(col[4 * i, 3]) for i in range(len(WALLS))], int(col[-1, 3])


def test_sides_are_classified(tmp_path):
    root = world(tmp_path)
    stats = bf.main(root, root / "heroes")
    got, roof = alphas(root)
    assert got == EXPECTED, [(name, g, e) for (name, _), g, e in zip(WALLS, got, EXPECTED) if g != e]
    assert roof == 0
    assert stats[bf.FRONT] == 2 and stats[bf.COMMERCIAL] == 1 and stats[bf.BLIND] == 2


def test_running_again_changes_nothing(tmp_path):
    root = world(tmp_path)
    bf.main(root, root / "heroes")
    once = (root / "buildings" / "0_0.glb").read_bytes()
    bf.main(root, root / "heroes")
    assert (root / "buildings" / "0_0.glb").read_bytes() == once


def test_no_buildings_published_is_not_an_error(tmp_path):
    assert bf.main(tmp_path, tmp_path / "heroes").total() == 0
