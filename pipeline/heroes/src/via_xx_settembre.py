"""Writes pipeline/heroes/via_xx_settembre.json: the paving of the west end of Via XX Settembre, house numbers 99 to
179, from the crossing with Via Genova at the bend to the crossing with Via Porta Cassebba, the same as along the rest
of the street.

Why this stretch was asphalt in the game:
- The regional house numbers (civici) carry Via XX Settembre right up to the old town's western edge.
- But the DBGT names the road area of this stretch VIA CORVETTO, the street that goes on west from the crossing.
- So the asphalt carriageways (pipeline/survey_roads.py) took it for Via Corvetto, and centro_storico.py, which leaves
  the asphalt alone, did not pave it.

The contributor's photos of December 2026 show the setts and the pavements of the street, and the contributor says
they stay the same for its whole length.

Laid as the old town's streets (centro_storico.lay):
- a 1 m porphyry pavement along the houses;
- a granite kerb strip;
- cubetti in fan arcs in the middle, each piece along its DBGT axis.

The area:
- the DBGT road area of the stretch, grown up to the house fronts (as centro_storico.py does);
- inside the old town and east of the crossing with Via Porta Cassebba (WEST_END: the line through the two corner
  houses, across the street);
- less the paving of the other hero areas and the asphalt of the other streets (the Via Genova crossing).

Run: .venv/bin/python pipeline/heroes/src/via_xx_settembre.py  (needs data/raw/dbgt and client/public/world/collide)
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

from shapely.geometry import Polygon
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import centro_storico as cs  # noqa: E402

ID = "via_xx_settembre"
DBGT_NAME = "VIA CORVETTO"           # the DBGT's name for the road area of this stretch
# the crossing with Via Porta Cassebba: a point on the line through the two corner houses, and the street's direction
# (east, uphill) there, along the DBGT axis
WEST_END = ((3089.0, -572.0), (0.880, -0.475))


def stretch() -> Polygon:
    """the side of the WEST_END line the street is on, inside the old town"""
    (px, pz), (ux, uz) = WEST_END
    L = math.hypot(ux, uz)
    ux, uz = ux / L, uz / L
    nx, nz = -uz, ux
    half = Polygon([(px + nx * 80, pz + nz * 80), (px + nx * 80 + ux * 300, pz + nz * 80 + uz * 300),
                    (px - nx * 80 + ux * 300, pz - nz * 80 + uz * 300), (px - nx * 80, pz - nz * 80)])
    return half.intersection(Polygon(cs.PERIMETER))


def other_asphalt():
    """the asphalt carriageways of pipeline/overrides/roads.json but this street's"""
    o = json.loads((cs.HEROES.parent / "overrides" / "roads.json").read_text())
    return unary_union([Polygon(r).buffer(0) for a in o.get("asphalt", []) if a["street"] != "Via Corvetto"
                        for r in a["rings"]])


def other_heroes():
    polys = []
    for p in sorted(cs.HEROES.glob("*.json")):
        if p.stem == ID:
            continue
        for s in json.loads(p.read_text()).get("surfaces", []):
            polys.append(Polygon(s["polygon"]).buffer(0))
    return unary_union(polys)


def streets():
    """the area to pave and the house outlines along it"""
    keep = stretch()
    R0 = unary_union([cs.local(f["geometry"]) for f in cs.dbgt("01_area_stradale")
                      if (f["properties"].get("nomeesamm") or "").upper() == DBGT_NAME]).intersection(keep)
    near = R0.buffer(15)
    B = cs.buildings(near)
    R = unary_union([R0, R0.buffer(3.0, join_style="mitre").intersection(B.buffer(3.0))])   # up to the house fronts
    S = R.intersection(keep).difference(unary_union([other_heroes(), other_asphalt()])).difference(B.buffer(0.02))
    return S.buffer(0.05).buffer(-0.05), B, near


def main():
    S, B, near = streets()
    print("street", round(S.area), "m2")
    segs = cs.axes(near)
    reg = cs.regions(segs, near)
    surfs, total = [], {}
    for material, q, ang, off in cs.lay(S, B, segs, reg):
        surfs.append(cs.surface(material, cs.COLOUR_CUBETTI if material == "sanpietrini" else cs.COLOUR_STONE,
                                q, ang, off))
        total[material] = total.get(material, 0.0) + q.area
    print({k: round(v) for k, v in total.items()}, len(surfs), "surfaces")
    c = S.centroid
    hero = {
        "id": ID, "name": "Via XX Settembre", "centre": [round(c.x, 1), round(c.y, 1)],
        "radius": 0, "exclude": 0, "grid": 2.0, "one_layer": True, "balcony_share": 0.0, "benches": False,
        "wall_lanterns": False, "osm_names": [], "trees": [], "props": [], "surfaces": surfs,
        "sources": [
            {"photo": "own:Francesco, Via XX Settembre towards the harbour from the mouth of Via Don Nicolo Segni "
                      "(photo sent by the contributor)",
             "note": "the setts and pavements of the street, which the contributor says stay the same for its whole "
                     "length; the textures are those of the old town (centro_storico.py)"},
            {"photo": "survey:photo of an old-town pavement by the contributor (GitHub francescofarris3-droid), "
                      "December 2026, CC BY-SA 4.0",
             "note": "1 m pavement of rectangular porphyry setts, granite kerb strip, cubetti in fan arcs"},
            {"photo": "dbgt:Regione Sardegna, Civici centri urbani - Accessibilita' (dbu:civici_accessibilita_cu)",
             "note": "Via XX Settembre numbers 99-179 along this stretch, up to the crossing with Via Porta Cassebba"},
            {"photo": "dbgt:Regione Sardegna DBGT 10k, area stradale and elemento stradale layers",
             "note": "the road area of the stretch (named VIA CORVETTO there) and its axis, the laying direction"},
            {"photo": "ppr:Regione Sardegna, Piano Paesaggistico Regionale, centri di antica e prima formazione "
                      "(centri_antica_prima_formaz_rev), Carloforte",
             "note": "the edge of the old town"},
            {"photo": "osm:building outlines of the game (OpenStreetMap contributors, ODbL)",
             "note": "the house fronts the pavements run along"},
        ],
    }
    (cs.HEROES / f"{ID}.json").write_text(json.dumps(hero, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(ID, len(surfs), "surfaces, centre", hero["centre"])


if __name__ == "__main__":
    main()
