"""The ground check's geometry (check_ground.py): what counts as a covered step."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import check_ground as cg  # noqa: E402


def square(x0, z0, x1, z1, y):
    V = np.array([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], float)
    return V, np.array([[0, 1, 2], [0, 2, 3]])


def test_heights_read_on_the_paving():
    V, F = square(0, 0, 2, 2, 1.0)
    g = cg.TriGrid(V[F])
    assert g.heights(1.0, 1.0) and set(g.heights(1.0, 1.0)) == {1.0}
    assert g.heights(3.0, 1.0) == []


def test_a_step_is_covered_only_by_a_face_spanning_it():
    f = cg.Faces()
    f.add(2.0, 0.0, 2.0, 2.0, 0.0, 1.0)              # a kerb face from 0 to 1 m along x = 2
    assert f.covers(2.1, 1.0, 0.2, 1.0)             # next to it, inside its height: covered
    assert not f.covers(2.6, 1.0, 0.2, 1.0)         # too far from the edge
    assert not f.covers(2.1, 1.0, 0.2, 1.4)         # the gap goes higher than the face: a slice of nothing


def test_vertical_triangles_become_faces_and_quay_faces_reach_the_sea():
    V = np.array([[0, -2, 0], [4, -2, 0], [4, 1.2, 0], [0, 1.2, 0], [0, 1, 5], [4, 1, 5], [4, 1, 9]], float)
    F = np.array([[0, 1, 2], [0, 2, 3], [4, 5, 6]])  # a quay face and a flat triangle
    f = cg.Faces()
    f.add_mesh(V, F)
    assert len(f.seg) == 2                          # the flat triangle is not a face
    assert all(s[4] == -2 and abs(s[5] - 1.2) < 1e-9 for s in f.seg)
    assert len(f.quay_faces()) == 2
