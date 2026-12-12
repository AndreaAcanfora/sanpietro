"""Bar Napoleone, on the waterfront between Via Garibaldi and Via Porcile (owner's video of 2026-12-10,
reference/to-generate-3d-models/bar-napoleone): the harbour front of the yellow palazzo and the bar's dehors under the
ficus row. The front (building osmw1571752618~2, the part of the block not covered by the bank palazzo model) is drawn
by its override; this area places the street furniture: dark square umbrellas with lamps, round tables, grey
textilene chairs, black planters with hedges round the dehors, menu boards, and the two wall lanterns on brackets.

The front runs from A (the Via Garibaldi corner) to B (Via Porcile); positions along it are s metres from A, across
it d metres out from the wall. Props are appended at the end (the shared map keys them by index)."""
import json
import math
from pathlib import Path

A, B = (3416.5, -683.8), (3424.9, -707.5)
L = math.hypot(B[0] - A[0], B[1] - A[1])
U = ((B[0] - A[0]) / L, (B[1] - A[1]) / L)          # along the front, south to north
N = (-U[1], U[0])                                    # out of the wall, towards the harbour (east)
if N[0] < 0:
    N = (-N[0], -N[1])


def P(s, d):
    return (round(A[0] + U[0] * s + N[0] * d, 2), round(A[1] + U[1] * s + N[1] * d, 2))


FACE = math.atan2(-N[0], -N[1])          # yaw of an object whose -z faces out of the wall (the harbour)
ALONG = math.atan2(-U[0], -U[1])         # yaw of an object whose -z runs along the front, north

props = []  # dehors furniture lives in assets/src/napoleone.py (generated model) since 2026-12-12


def put(asset, s, d, yaw=0.0):
    pass  # dehors props are built by the bar_napoleone_palazzo generated model now


# the dehors: from s 4 to s 21, 1.2 to 6.6 m out from the wall (the ficus trunks stand beyond)
for s in (6.0, 10.0, 14.0, 18.0):                   # four umbrellas in a row, two tables under each
    put("parasol_square_dark", s, 3.9, ALONG)
    for ds in (-0.95, 0.95):
        put("table_round_beige", s + ds, 3.9)
        for k, (cs, cd) in enumerate(((0, -0.68), (0, 0.68), (-0.62, 0), (0.62, 0))):
            if ds < 0 and k == 3 or ds > 0 and k == 2:
                continue                              # no chair between the two tables of an umbrella
            yaw = math.atan2(-(-cs * U[0] - cd * N[0]), -(-cs * U[1] - cd * N[1]))   # facing the table
            put("chair_textilene_grey", s + ds + cs, 3.9 + cd, yaw)
# the harbour side: grey banners with the bar's name between planters with small ficus, a gap at the entrance (video)
for s, asset in ((4.9, "banner_screen_napoleone"), (6.6, "planter_rect_ficus"), (8.1, "banner_screen_napoleone"),
                 (9.6, "planter_rect_ficus"), (14.4, "planter_rect_ficus"), (15.9, "banner_screen_napoleone"),
                 (17.4, "planter_rect_ficus"), (18.9, "banner_screen_napoleone"), (20.4, "planter_rect_ficus")):
    put(asset, s, 6.8, ALONG + math.pi / 2)
for d in (2.2, 3.4, 4.6, 5.8):                       # and across both ends
    put("planter_box_hedge", 4.0, d, ALONG)
    put("planter_box_hedge", 20.9, d, ALONG)
put("menu_board_black", 12.0, 7.3, FACE + math.pi)     # at the entrance of the dehors, facing the street
put("menu_board_black", 8.9, 0.6, FACE + math.pi)      # by the bar's door

# everything stands on the raised pavement in front of the bar (piazza_carlo_emanuele, "napoleone_pavement")
_pce = json.loads((Path(__file__).resolve().parent.parent / "piazza_carlo_emanuele.json").read_text())
_pl = next(p_ for p_ in _pce["planes"] if p_.get("name") == "napoleone_pavement")


def _top(x, z):
    (ax, az), (bx, bz) = _pl["a"], _pl["b"]
    t = min(1.0, max(0.0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)))
    return _pl["ya"] + (_pl["yb"] - _pl["ya"]) * t


def _ground():
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))
    from build_buildings import Rasters
    from common import ORIGIN
    R = Rasters()
    return lambda x, z: float(R.ground_at([ORIGIN[0] + x], [ORIGIN[1] - z])[0])   # noqa: E731


_g = _ground()
for p_ in props:
    p_["dy"] = round(_top(p_["x"], p_["z"]) + 0.02 - _g(p_["x"], p_["z"]), 3)

hero = {
    "id": "bar_napoleone",
    "name": "Bar Napoleone",
    "centre": list(P(L / 2, 3.0)),
    "street": {"line": [list(P(1.0, 3.0)), list(P(L - 2.5, 3.0))], "width": 6.0},
    "radius": 0,
    "exclude": 0,
    "balcony_share": 0.0,
    "benches": False,
    "wall_lanterns": False,
    "lantern_points": [list(P(0.6, 0.0)), list(P(L - 0.6, 0.0))],
    "osm_names": [],
    "trees": [],
    "props": props,
    "surfaces": [],
    "sources": [{"photo": "survey:video by the repository owner, Bar Napoleone, 2026-12-10 (reference/to-generate-3d-models/bar-napoleone)",
                 "note": "front of the palazzo (bays, ground floor in stone with arched doors, balustrade balconies, shutters), "
                         "dehors furniture"},
                {"photo": "lidar:Regione Sardegna 2008, DSM and DTM 1 m", "note": "the front line and the eave (16 m)"}],
}
out = Path(__file__).resolve().parent.parent / "bar_napoleone.json"
out.write_text(json.dumps(hero, indent=1, ensure_ascii=False) + "\n")
print(f"{len(props)} props -> {out.name}; front {L:.1f} m")
