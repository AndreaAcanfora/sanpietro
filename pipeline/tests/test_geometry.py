import json
import struct
import sys
from pathlib import Path

import numpy as np
from shapely.geometry import Polygon

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from build_buildings import Mesh, ring_with_ridge, roof_height_fn  # noqa: E402
from glb import write_glb  # noqa: E402


def rect(w=10.0, d=6.0):
    return Polygon([(0, 0), (w, 0), (w, d), (0, d)])


def test_flat_roof_is_constant():
    fn, ridge = roof_height_fn(rect(), 6.0, None)
    assert ridge is None
    assert np.allclose(fn(np.array([0.0, 5.0, 10.0]), np.array([0.0, 3.0, 6.0])), 6.0)


def test_gable_ridge_runs_along_the_long_side():
    fn, ridge = roof_height_fn(rect(10, 6), 6.0, 8.0)
    # eaves on the long walls, ridge in the middle
    assert np.isclose(fn(5.0, 0.0), 6.0)
    assert np.isclose(fn(5.0, 6.0), 6.0)
    assert np.isclose(fn(5.0, 3.0), 8.0)
    # gable ends: the short walls reach the ridge in their middle
    assert np.isclose(fn(0.0, 3.0), 8.0)


def test_ring_gets_the_ridge_crossings():
    _, ridge = roof_height_fn(rect(10, 6), 6.0, 8.0)
    ring = list(rect(10, 6).exterior.coords)
    out = ring_with_ridge(ring, ridge)
    assert len(out) == len(ring) + 2
    added = [p for p in out if p not in ring]
    assert all(np.isclose(p[1], 3.0) for p in added)


def test_glb_roundtrip(tmp_path):
    m = Mesh()
    m.add([[0, 0, 0], [1, 0, 0], [1, 1, 0]], [0, 0, 1], [255, 0, 0, 255], [[0, 0], [1, 0], [1, 1]], [1, 2], [[0, 1, 2]])
    pos, nrm, col, uv0, uv1, idx = m.arrays()
    p = tmp_path / "t.glb"
    size = write_glb(p, {"POSITION": pos, "NORMAL": nrm, "COLOR_0": col, "TEXCOORD_0": uv0, "TEXCOORD_1": uv1}, idx,
                     normalized=("COLOR_0",))
    data = p.read_bytes()
    magic, version, total = struct.unpack("<III", data[:12])
    assert (magic, version, total) == (0x46546C67, 2, size)
    jlen, jtype = struct.unpack("<II", data[12:20])
    gltf = json.loads(data[20:20 + jlen])
    attrs = gltf["meshes"][0]["primitives"][0]["attributes"]
    assert set(attrs) == {"POSITION", "NORMAL", "COLOR_0", "TEXCOORD_0", "TEXCOORD_1"}
    assert gltf["accessors"][attrs["COLOR_0"]]["normalized"] is True
    assert gltf["accessors"][attrs["POSITION"]]["count"] == 3
