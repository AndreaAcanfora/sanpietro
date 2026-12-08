"""Via Porcile 43 (assets/src/porcile43.py): the committed models are valid, the stair can be walked, what hangs on
the wall is in front of it."""
import json
import sys
from pathlib import Path

import trimesh

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from overrides import MODELS, validate_model  # noqa: E402

STEP_UP = 0.55          # client/src/decks.ts
HOUSE, DETAILS = "via_porcile_43", "via_porcile_43_dettagli"


def model(slug):
    m = json.loads((MODELS / slug / "model.json").read_text())
    m["slug"] = slug
    return m


def test_models_are_valid():
    for slug in (HOUSE, DETAILS):
        assert validate_model(model(slug), MODELS / slug / "model.glb") == []


def test_the_stair_goes_down_step_by_step():
    m = model(DETAILS)
    floors = sorted((f["floor"], m["y"] + f["h"]) for f in m["collide"] if "floor" in f)
    assert len(floors) == 8                                     # the landing, 6 steps, the plinth by the gate
    heights = [h for _, h in floors]
    assert heights == sorted(heights, reverse=True)             # down to the east
    assert all(0.15 < a - b < STEP_UP for a, b in zip(heights, heights[1:]))
    for (a, _), (b, _) in zip(floors, floors[1:]):
        assert abs(a[2] - b[0]) < 0.03                          # one tread after the other, no gap
    assert abs(heights[0] - 7.52) < 0.01                        # the landing at the door's sill


def test_the_front_is_straight_and_the_tiles_hang_in_front_of_it():
    house = model(HOUSE)
    # the front: the footprint's south edge, at z = front of the collide polygon (model frame)
    poly = house["collide"][0]["poly"]
    front_z = house["z"] + max(z for _, z in poly)
    assert {round(house["z"] + z, 2) for _, z in poly if z > 0} == {round(front_z, 2)}
    det = model(DETAILS)
    scene = trimesh.load(MODELS / DETAILS / "model.glb")
    for name in ("tile_43_t", "tile_dog_t", "bell_bronze_p", "tile_edge_p"):
        z = scene.geometry[name].vertices[:, 2] + det["z"]
        assert z.min() > front_z - 1e-3, name


def test_the_gate_closes_the_stair():
    m = model(DETAILS)
    plinth = max((f for f in m["collide"] if "floor" in f), key=lambda f: f["floor"][2])
    gate = [b for b in m["collide"] if "box" in b and b["box"][2] - b["box"][0] < 0.1]
    assert gate, "no gate in the collide"
    x0, z0, x1, z1 = gate[0]["box"]
    # across the plinth, from the parapet to the wall, too tall to step over
    assert plinth["floor"][0] < x0 < plinth["floor"][2]
    assert z0 <= plinth["floor"][1] + 0.05 and z1 >= plinth["floor"][3] - 0.05
    assert gate[0]["top"] - plinth["h"] > 1.0
