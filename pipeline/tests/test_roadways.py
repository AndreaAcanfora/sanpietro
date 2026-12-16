"""The extra-urban roads made to be driven (build_roadways.py): rounder corners on the mapped line, a smooth profile,
the ground levelled once, painted lines on the asphalt, kerbs along the pavements."""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from shapely.geometry import LineString, Point

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import build_roadways as br  # noqa: E402


def test_corners_are_rounded_close_to_the_mapped_line():
    pts = [(0.0, 0.0), (100.0, 0.0), (100.0, 100.0)]            # a right-angle bend
    r = br.rounded(pts)
    line = LineString(r)
    assert r[0] == pts[0] and r[-1] == pts[-1]
    # it no longer goes through the corner, but stays within ROUND_DEV of it
    d = Point(100, 0).distance(line)
    assert 0.5 * br.ROUND_DEV < d <= br.ROUND_DEV + 0.05
    # and never further than that from the mapped polyline anywhere
    assert LineString(pts).hausdorff_distance(line) <= br.ROUND_DEV + 0.05
    # a straight line stays as it is
    assert br.rounded([(0, 0), (50, 0), (100, 0)]) == [(0, 0), (50.0, 0.0), (100, 0)]


def test_chains_join_ways_between_junctions():
    nav = {"nodes": [[0, 0], [10, 0], [20, 0], [30, 0], [20, 10]], "classes": ["tertiary", "footway"],
           "edges": [[0, 1, 3, 50, 0, 0], [1, 2, 3, 50, 0, 0], [2, 3, 3, 50, 0, 0], [2, 4, 3, 50, 0, 0],
                     [3, 4, 2, 5, 0, 1]]}                      # the last one is a footway: not a road
    ch = br.chains(nav)
    lengths = sorted(len(p) for _c, p in ch)
    assert lengths == [2, 2, 3]                                 # 0-1-2, then 2-3 and 2-4 from the junction
    assert all(c == "tertiary" for c, _ in ch)


def test_the_profile_is_smooth_and_keeps_its_ends():
    rng = np.random.default_rng(1)
    s = np.arange(0, 400, br.ARC_STEP)
    ground = 0.05 * s + rng.normal(0, 0.4, len(s))              # a 5 % climb with LiDAR bumps
    ground[100] += 3.0                                          # a wall the line runs over
    p = br.profile(ground)
    assert abs(p[0] - ground[0]) < 0.05 and abs(p[-1] - ground[-1]) < 0.05     # the junctions' heights
    mid = slice(20, -20)
    assert np.abs(np.diff(p[mid], 2)).max() < 0.05              # no bumps left
    assert abs(p[100] - 0.05 * s[100]) < 0.4                    # the wall is not followed
    assert np.abs(np.diff(p)).max() <= br.MAX_GRADE * br.ARC_STEP + 1e-9


def test_tight_bends_are_wider():
    straight = br.resample([(0, 0), (200, 0)])
    bend = br.resample(br.rounded([(0, 0), (60, 0), (60, 60)], dev=8))
    assert np.allclose(br.widths("tertiary", straight), br.WIDTH["tertiary"])
    assert br.widths("tertiary", bend).max() > br.WIDTH["tertiary"] + 0.5


def world_fixture(tmp_path: Path) -> Path:
    """one 250 m tile with a bumpy slope, a building by the road, a mask, and a road along it"""
    out = tmp_path / "world"
    (out / "terrain").mkdir(parents=True)
    (out / "masks").mkdir()
    (out / "collide").mkdir()
    rng = np.random.default_rng(2)
    T, n = 250.0, br.N
    zz = np.linspace(-T, 0, n)[:, None] * np.ones((1, n))
    h = 10 + 0.04 * (zz + T) + rng.normal(0, 0.3, (n, n))
    (out / "terrain" / "0_0.bin").write_bytes(np.round(h * 100).astype("<i2").tobytes())
    (out / "world.json").write_text(json.dumps({"tile": T, "n": n, "tiles": [{"x": 0, "y": 0, "min": 0, "max": 30}]}))
    Image.fromarray(np.zeros((512, 512, 3), np.uint8)).save(out / "masks" / "0_0.png")
    # a small building 5 m east of the road
    b = [round(v * 10) for p in [(130, -100), (140, -100), (140, -90), (130, -90), (130, -100)] for v in p]
    (out / "collide" / "0_0.json").write_text(json.dumps([{"p": b, "t": 20}]))
    nav = {"nodes": [[125, -240], [125, -10]], "classes": ["tertiary"], "edges": [[0, 1, 3, 50, 0, 0]]}
    (tmp_path / "nav.json").write_text(json.dumps(nav))
    return out


def test_the_ground_is_levelled_once_painted_and_lined(tmp_path):
    out = world_fixture(tmp_path)
    before = np.frombuffer((out / "terrain" / "0_0.bin").read_bytes(), "<i2").reshape(br.N, br.N) / 100
    stats = br.build(out, tmp_path / "nav.json")
    after = np.frombuffer((out / "terrain" / "0_0.bin").read_bytes(), "<i2").reshape(br.N, br.N) / 100
    step = 250 / (br.N - 1)
    col = round(125 / step)
    # across the carriageway: level (the camber's 2 %), along it: smooth
    rows = slice(20, 100)
    across = after[rows, col - 1:col + 2]
    assert np.abs(across - across.mean(axis=1, keepdims=True)).max() < 0.1
    assert np.abs(np.diff(after[rows, col], 2)).max() < 0.15
    assert np.abs(np.diff(before[rows, col], 2)).max() > 0.6
    # far from the road the ground is as it was; next to the building too
    assert np.array_equal(after[:, :40], before[:, :40])
    bx, br_ = round(136 / step), round((250 - 95) / step)
    assert after[br_, bx] == before[br_, bx]
    assert stats["heights"] > 0
    # asphalt in the mask under the road, lines on it
    m = np.array(Image.open(out / "masks" / "0_0.png"))
    assert m[256, round(125 / 250 * 512), 0] == 255
    assert (out / "marks" / "0_0.bin").exists() and json.loads((out / "marks.json").read_text())["tiles"] == ["0_0"]
    tri = np.frombuffer((out / "marks" / "0_0.bin").read_bytes(), "<f4").reshape(-1, 3)
    assert len(tri) % 3 == 0 and np.abs(tri[:, 0] - 125).max() < br.WIDTH["tertiary"] / 2
    # once only: run again, nothing moves
    br.build(out, tmp_path / "nav.json")
    again = np.frombuffer((out / "terrain" / "0_0.bin").read_bytes(), "<i2").reshape(br.N, br.N) / 100
    assert np.array_equal(again, after)


def test_kerbs_follow_the_asphalt_where_it_meets_paving():
    m = np.zeros((512, 512, 3), np.uint8)
    m[:, 200:300, 0] = 255            # a street 49 m wide running north-south
    m[:, 300:330, 1] = 255            # a pavement on its east side only
    lines = br.kerb_lines(m, 0.0, -250.0, 250.0)
    assert lines
    xs = np.concatenate([P[:, 0] for P, _n in lines])
    assert np.abs(xs - 300 * 250 / 512).max() < 1.0             # along the east edge, not the west one
    nrm = np.concatenate([n for _P, n in lines])
    assert nrm[:, 0].mean() > 0.95 and (nrm[:, 0] > 0.7).all()   # the top of the kerb lies towards the pavement


def test_no_painted_lines_on_the_channel_bridge_deck():
    # the deck paints its own stripes on its profile; ground-draped lines floated there
    assert br.on_ponte_deck(3491.5, -179.5)      # before the bridge
    assert br.on_ponte_deck(3515.4, -161.9)      # on the span
    assert br.on_ponte_deck(3543.5, -130.1)      # level road after it
    assert not br.on_ponte_deck(3560.0, -99.3)   # back on the road: lines resume
    assert not br.on_ponte_deck(3400.0, -300.0)
