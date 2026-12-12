"""The publish-time carve (build_carved.py) on a small made-up chunk built by build_buildings.build_one.

Layout (local x east, z south): a flat block (x 10..30, z -20..-10, 9 m) and, against it, a gabled house
(x 30..42, eave 6 m, ridge 9 m along x at z -15). A model that carves the box x 22..34, z -22..-8 stands across
both: what is left is the block's west part and the house's east part, each closed by a plain wall on the cut."""
import json
import sys
from pathlib import Path

import numpy as np
from shapely.geometry import Polygon, box

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import build_carved  # noqa: E402
from build_buildings import Mesh, build_one  # noqa: E402
from build_facades import accessor, read_glb, wall_units  # noqa: E402
from common import ORIGIN  # noqa: E402
from glb import write_glb  # noqa: E402

BLOCK_RGB, HOUSE_RGB = (210, 120, 90), (120, 160, 200)
MODEL = {"slug": "test", "x": 0.0, "z": 0.0, "yaw": 0.0, "carve": True, "collide": [{"box": [22, -22, 34, -8]}]}
CUT = box(22, -22, 34, -8)


class FlatGround:
    def ground_at(self, xs, ys):
        return np.zeros(len(xs))


def utm(ring):
    return Polygon([(ORIGIN[0] + x, ORIGIN[1] - z) for x, z in ring])


def world(root: Path) -> None:
    mesh = Mesh()
    base = (ORIGIN[0], ORIGIN[1])
    build_one(mesh, utm([(10, -20), (30, -20), (30, -10), (10, -10)]), 0.0, 9.0, None, "flat",
              np.array(BLOCK_RGB, float), np.array((150, 150, 150), float), base, FlatGround())
    build_one(mesh, utm([(30, -20), (42, -20), (42, -10), (30, -10)]), 0.0, 6.0, 9.0, "pitched",
              np.array(HOUSE_RGB, float), np.array((180, 90, 60), float), base, FlatGround())
    pos, nrm, col, uv0, uv1, idx = mesh.arrays()
    (root / "buildings").mkdir(parents=True)
    write_glb(root / "buildings" / "0_0.glb", {"POSITION": pos, "NORMAL": nrm, "COLOR_0": col, "TEXCOORD_0": uv0,
                                               "TEXCOORD_1": uv1}, idx, normalized=("COLOR_0",))
    (root / "buildings.json").write_text(json.dumps({"chunk": 1000.0, "chunks": [{"x": 0, "y": 0, "tris": len(idx) // 3}]}))
    (root / "collide").mkdir()
    outlines = [{"p": [v for x, z in ring for v in (x * 10, z * 10)], "t": t} for ring, t in (
        ([(10, -20), (30, -20), (30, -10), (10, -10), (10, -20)], 9.0),
        ([(30, -20), (42, -20), (42, -10), (30, -10), (30, -20)], 9.0))]
    (root / "collide" / "0_0.json").write_text(json.dumps(outlines))


def chunk(root: Path):
    data, gltf, off = read_glb(root / "buildings" / "0_0.glb")
    get = lambda name: accessor(gltf, data, off, name)[0]  # noqa: E731
    return data, gltf, off, get


def run(tmp_path: Path):
    world(tmp_path)
    return build_carved.main(root=tmp_path, models=[MODEL], ground=lambda x, z: 0.0)


def test_nothing_is_left_inside_the_model(tmp_path):
    assert run(tmp_path) == (1, 1)
    _, _, _, get = chunk(tmp_path)
    pos, tris = get("POSITION"), get("indices").reshape(-1, 3)
    plan = pos[:, [0, 2]].astype(float)
    inner = CUT.buffer(-0.01)
    roofs = [Polygon(plan[t]) for t in tris if Polygon(plan[t]).area > 1e-6]
    assert sum(p.intersection(inner).area for p in roofs) < 1e-6
    walls = np.abs(get("NORMAL")[tris[:, 0], 1]) <= 0.5
    assert not any(22.02 < plan[v, 0] < 33.98 for t in tris[walls] for v in t)
    # what is left of the roofs: the block's west part and the house's east part (5 cm more cut, as apply_carves)
    assert abs(sum(p.area for p in roofs) - ((21.95 - 10) * 10 + (42 - 34.05) * 10)) < 0.05


def test_the_cut_houses_are_closed_by_plain_walls(tmp_path):
    run(tmp_path)
    _, _, _, get = chunk(tmp_path)
    pos, nrm, col, tris = get("POSITION"), get("NORMAL"), get("COLOR_0"), get("indices").reshape(-1, 3)
    plain = [t for t in tris if col[t[0], 3] == build_carved.PLAIN and abs(nrm[t[0], 1]) <= 0.5]
    block = [t for t in plain if abs(pos[t, 0] - 21.95).max() < 1e-3]
    house = [t for t in plain if abs(pos[t, 0] - 34.05).max() < 1e-3]
    assert block and house
    # the block's closing wall: the whole depth, from under the ground to its flat roof, facing the model (east)
    v = np.unique(np.concatenate(block))
    assert abs(pos[v, 2].min() + 20) < 1e-3 and abs(pos[v, 2].max() + 10) < 1e-3
    assert pos[v, 1].min() <= -1 + 1e-3 and abs(pos[v, 1].max() - 9) < 1e-3
    assert (nrm[v, 0] > 0.99).all() and tuple(col[v[0], :3]) == BLOCK_RGB
    # the house's: up to the ridge in the middle, down to the eave at the ends, facing west, the house's colour
    v = np.unique(np.concatenate(house))
    top = {round(float(z), 2): float(y) for z, y in zip(pos[v, 2], pos[v, 1]) if y > 0}
    assert abs(top[-15.0] - 9) < 0.05 and abs(top[-20.0] - 6) < 0.05 and abs(top[-10.0] - 6) < 0.05
    assert (nrm[v, 0] < -0.99).all() and tuple(col[v[0], :3]) == HOUSE_RGB
    # each closing wall is drawn from outside: its triangles wind towards its normal
    for t in block + house:
        p = pos[t].astype(float)
        assert np.dot(np.cross(p[1] - p[0], p[2] - p[0]), nrm[t[0]]) > 0


def test_shortened_walls_stay_quads_with_their_windows_in_place(tmp_path):
    run(tmp_path)
    data, gltf, off, get = chunk(tmp_path)
    units = wall_units(gltf, data, off, 0, 0)
    assert units and all(len(u["verts"]) == 6 for u in units)        # two triangles, one wall each
    south = [u for u in units if u["n"] == (0.0, 1.0) and u["alpha"] != build_carved.PLAIN]
    block = next(u for u in south if min(u["p0"][0], u["p1"][0]) < 15)
    xs = sorted((block["p0"][0], block["p1"][0]))
    assert abs(xs[0] - 10) < 1e-3 and abs(xs[1] - 21.95) < 1e-3
    assert block["length"] == 20.0          # the window layout of the whole 20 m wall, as before the cut
    uv0 = get("TEXCOORD_0")
    us = sorted(float(uv0[v, 0]) for v in block["verts"])
    assert abs(us[-1] - us[0] - 11.95) < 1e-3 and (abs(us[0]) < 1e-3 or abs(us[-1] - 20) < 1e-3)


def test_collision_outlines_lose_the_model(tmp_path):
    run(tmp_path)
    items = json.loads((tmp_path / "collide" / "0_0.json").read_text())
    polys = [Polygon([(it["p"][i] / 10, it["p"][i + 1] / 10) for i in range(0, len(it["p"]), 2)]) for it in items]
    assert len(polys) == 2 and all(it["t"] == 9.0 for it in items)
    assert sorted(round(p.area) for p in polys) == [80, 120]
    assert sum(p.intersection(CUT.buffer(-0.1)).area for p in polys) == 0


def test_a_second_run_changes_nothing(tmp_path):
    run(tmp_path)
    files = {p: p.read_bytes() for p in tmp_path.rglob("*") if p.is_file()}
    assert build_carved.main(root=tmp_path, models=[MODEL], ground=lambda x, z: 0.0) == (0, 0)
    assert {p: p.read_bytes() for p in tmp_path.rglob("*") if p.is_file()} == files
    index = json.loads((tmp_path / "buildings.json").read_text())
    _, _, _, get = chunk(tmp_path)
    assert index["chunks"][0]["tris"] == len(get("indices")) // 3


def test_no_carving_model_no_change(tmp_path):
    world(tmp_path)
    files = {p: p.read_bytes() for p in tmp_path.rglob("*") if p.is_file()}
    far = {**MODEL, "collide": [{"box": [200, -200, 210, -190]}]}
    assert build_carved.main(root=tmp_path, models=[{**MODEL, "carve": False}, far], ground=None) == (0, 0)
    assert {p: p.read_bytes() for p in tmp_path.rglob("*") if p.is_file()} == files
