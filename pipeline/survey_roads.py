"""Road surface corrections: writes the asphalt carriageways of named streets into pipeline/overrides/roads.json.

The carriageway of a street is its DBGT road area (`01_area_stradale`, matched by name) joined with a band along its
DBGT axis (`01_elemento_stradale`, half the width class), minus the DBGT pedestrian areas (pavements stay paved).
The band covers streets whose DBGT area is drawn off the real street (Via Genova). The zebra crossings in the same
file are measured by hand on the 2022 orthophoto and kept as they are.

Needs the raw DBGT layers (data/raw/dbgt, from `make fetch`). Run: .venv/bin/python pipeline/survey_roads.py
"""
from __future__ import annotations

import json

from shapely.geometry import MultiPolygon, Polygon, shape
from shapely.ops import unary_union

from common import ORIGIN, RAW
from overrides import ROADS

# street as named in the DBGT -> as written in the file
STREETS = {
    "VIA ROMA": "Via Roma",
    "VIA GENOVA": "Via Genova",
    "VIA CORVETTO": "Via Corvetto",
    "VIA CORALLARI": "Via Corallari",
    "VIA SALVO D'ACQUISTO": "Via Salvo d'Acquisto",
    "VIA I MAGGIO": "Via I Maggio",
}
HALF_WIDTH = {"minore di  3.5 m": 1.6, "compresa tra 3.5 m e 7.0 m": 2.6, "maggiore di 7.0 m": 3.6}
# Stretches the DBGT names after a street they are not part of, paved with setts: not asphalt (local x, z).
# The west end of Via XX Settembre, house numbers 99-179, is VIA CORVETTO in the DBGT. It is paved like the rest of the
# street (pipeline/heroes/src/via_xx_settembre.py) from the crossing with Via Porta Cassebba, whose zebra crossing
# stays on the asphalt, to the bend.
NOT_ASPHALT = {"VIA CORVETTO": [(3074.8, -598.4), (3103.3, -545.6), (3235.3, -616.9), (3206.8, -669.7)]}


def dbgt(name: str):
    return json.loads((RAW / "dbgt" / f"dbgt_10k_22_v05_{name}.json").read_text())["features"]


def flat(g):
    return shape({"type": g["type"], "coordinates": g["coordinates"]})


def half_width(props) -> float:
    w = props.get("larghezza") or ""
    return next((v for k, v in HALF_WIDTH.items() if k in w), 2.6)


def local_rings(g) -> list[list[list[float]]]:
    polys = g.geoms if isinstance(g, MultiPolygon) else [g]
    out = []
    for p in polys:
        if not isinstance(p, Polygon) or p.area < 4:
            continue
        out.append([[round(x - ORIGIN[0], 2), round(ORIGIN[1] - y, 2)] for x, y, *_ in p.exterior.coords])
    return out


def main():
    areas, axes = dbgt("01_area_stradale"), dbgt("01_elemento_stradale")
    pedestrian = unary_union([flat(f["geometry"]).buffer(0) for f in dbgt("01_area_circolazione_pedonale")])
    asphalt = []
    for key, street in STREETS.items():
        parts = [flat(f["geometry"]).buffer(0) for f in areas if f["properties"].get("nomeesamm") == key]
        parts += [flat(f["geometry"]).buffer(half_width(f["properties"]), cap_style="flat")
                  for f in axes if f["properties"].get("nome") == key]
        g = unary_union(parts).difference(pedestrian)
        if key in NOT_ASPHALT:
            g = g.difference(Polygon([(ORIGIN[0] + x, ORIGIN[1] - z) for x, z in NOT_ASPHALT[key]]))
        g = g.simplify(0.15)
        rings = local_rings(g)
        asphalt.append({"street": street, "rings": rings})
        print(f"{street}: {g.area:.0f} m2, {len(rings)} rings")
    data = json.loads(ROADS.read_text()) if ROADS.exists() else {}
    data["asphalt"] = asphalt
    ROADS.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
