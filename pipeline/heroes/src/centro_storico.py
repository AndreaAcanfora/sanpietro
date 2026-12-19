"""Writes pipeline/heroes/centro_storico_{nord,centro,sud}.json: the paving of every street of Carloforte's old
town, as in the contributor's photo of December 2026 (client/public/textures/SOURCES.md):
- a pavement about 1 m wide along the houses, of rectangular porphyry setts, not raised;
- a granite kerb strip of 15 cm;
- in the middle, porphyry cubetti in fan arcs ("sanpietrini").
Lanes narrower than 3.2 m are cubetti wall to wall.

Where:
- The old town is the "centro di antica e prima formazione" of Carloforte. Its perimeter comes from the
  Piano Paesaggistico Regionale, layer centri_antica_prima_formaz_rev of the Regione Sardegna WFS
  (Det. 518/DG of 13 June 2007).
- The streets are the DBGT road areas, plus the narrow pedestrian lanes, grown up to the house fronts.
- The house fronts are the game's own building outlines: the collide/*.json chunks of the world release, OSM and
  DBGT, after the overrides.

Left as they are:
- the squares (DBGT pedestrian areas wider than 5 m and road areas named PIAZZA or LARGO);
- the lungomare (the provincial road along the harbour and its promenade);
- the asphalt carriageways of pipeline/overrides/roads.json;
- the paving of the other hero areas (squares, Corso Tagliafico, Via Vittorio Emanuele, Piazza San Carlo, ...).

Laying:
- Each piece takes the direction of the nearest DBGT road axis. The courses run along the street, and the
  pavement texture starts on the house front (`offset`).
- The area is split in three heroes north to south, so each one loads near the player.

Run: .venv/bin/python pipeline/heroes/src/centro_storico.py  (needs data/raw/dbgt and client/public/world/collide)
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

from shapely import voronoi_polygons
from shapely.geometry import LineString, MultiPoint, Point, Polygon, box, shape
from shapely.ops import split, unary_union

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent))
from common import ORIGIN, OUT, RAW  # noqa: E402

HEROES = HERE.parent
REPLACES = {"centro_lastricato"}          # the first, smaller paving of the Archiotto area, now part of this one
PAVEMENT, KERB, NARROW = 1.0, 0.15, 3.2
COLOUR_STONE = "#8f8b86"                  # photo textures as they are
COLOUR_CUBETTI = "#6f675f"                # the cubes of the photo, under the game's sun

# PPR, centri di antica e prima formazione (rev), Carloforte "CENTRO": local x east, z south
PERIMETER = [(3388.5, -433.1), (3389.1, -402.9), (3393.4, -402.9), (3393.7, -370.6), (3405.4, -366.3), (3416.8, -332.7),
             (3415.6, -325.3), (3444.9, -261.5), (3457.5, -236.0), (3604.1, -50.4), (3591.0, -38.4), (3546.4, -88.7),
             (3538.6, -81.5), (3499.7, -127.4), (3505.1, -131.5), (3456.1, -182.3), (3440.5, -197.6), (3419.6, -215.8),
             (3403.4, -226.9), (3335.5, -260.4), (3325.4, -263.4), (3312.5, -266.7), (3297.6, -267.3), (3272.7, -266.7),
             (3256.3, -264.9), (3229.7, -257.4), (3217.9, -251.0), (3206.0, -244.5), (3182.1, -278.2), (3175.0, -301.9),
             (3150.0, -347.8), (3148.5, -360.4), (3159.6, -394.6), (3180.2, -457.2), (3174.1, -461.2), (3159.9, -463.6),
             (3038.5, -537.9), (3073.0, -560.7), (3081.3, -565.0), (3079.8, -566.8), (3084.8, -602.6), (3096.3, -647.6),
             (3113.6, -693.7), (3126.3, -741.0), (3171.3, -794.1), (3215.1, -850.6), (3249.7, -882.9), (3256.6, -877.2),
             (3293.6, -907.1), (3380.1, -970.6), (3435.4, -1011.0), (3435.4, -1022.5), (3450.4, -1022.5), (3450.4, -1006.3),
             (3479.3, -992.5), (3497.7, -983.3), (3542.7, -953.3), (3540.4, -917.5), (3505.8, -842.5), (3483.9, -797.6),
             (3452.7, -727.2), (3429.7, -690.3), (3403.1, -587.6)]
# three heroes, north to south (z of the cuts)
BANDS = {"centro_storico_nord": (-1100.0, -700.0), "centro_storico_centro": (-700.0, -420.0), "centro_storico_sud": (-420.0, 0.0)}
NAMES = {"centro_storico_nord": "Old town streets, north", "centro_storico_centro": "Old town streets, centre",
         "centro_storico_sud": "Old town streets, south"}


def local(geom):
    """DBGT geometry (UTM 32N, EPSG:7791) -> shapely geometry in local metres (x east, z south)"""
    def tr(coords):
        return [(x - ORIGIN[0], ORIGIN[1] - y) for x, y, *_ in coords]

    def poly(rings):
        return Polygon(tr(rings[0]), [tr(r) for r in rings[1:]])
    t, c = geom["type"], geom["coordinates"]
    if t == "Polygon":
        return poly(c).buffer(0)
    if t == "MultiPolygon":
        return unary_union([poly(p).buffer(0) for p in c])
    if t == "LineString":
        return LineString(tr(c))
    if t == "MultiLineString":
        return [LineString(tr(l)) for l in c]
    return shape(geom)


def dbgt(name):
    return json.loads((RAW / "dbgt" / f"dbgt_10k_22_v05_{name}.json").read_text())["features"]


def buildings(area: Polygon):
    """the game's building outlines near the area (collide chunks: decimetres, local x and z)"""
    out = []
    for p in sorted((OUT / "collide").glob("*.json")):
        for item in json.loads(p.read_text()):
            q = item.get("p")
            if not q or len(q) < 6:
                continue
            ring = [(q[i] / 10, q[i + 1] / 10) for i in range(0, len(q) - 1, 2)]
            if len(ring) < 3:
                continue
            g = Polygon(ring).buffer(0)
            if not g.is_empty and g.intersects(area):
                out.append(g)
    return unary_union(out)


def other_heroes():
    polys = []
    for p in sorted(HEROES.glob("*.json")):
        if p.stem in REPLACES or p.stem in BANDS:
            continue
        for s in json.loads(p.read_text()).get("surfaces", []):
            polys.append(Polygon(s["polygon"]).buffer(0))
    return unary_union(polys)


def asphalt():
    o = json.loads((HEROES.parent / "overrides" / "roads.json").read_text())
    return unary_union([Polygon(r).buffer(0) for a in o.get("asphalt", []) for r in a["rings"]])


def parts(g):
    return [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and not p.is_empty]


def simple(p: Polygon, depth=0) -> list[Polygon]:
    """a polygon with holes -> polygons without (hero surfaces are single rings): cut through the first hole"""
    if not p.interiors or depth > 40:
        return [p] if not p.interiors else [Polygon(p.exterior)]
    hx, hz = Polygon(p.interiors[0]).representative_point().coords[0]
    x0, z0, x1, z1 = p.bounds
    cut = LineString([(hx, z0 - 1), (hx, z1 + 1)]) if (x1 - x0) < (z1 - z0) * 3 else LineString([(x0 - 1, hz), (x1 + 1, hz)])
    out = []
    for q in split(p, cut).geoms:
        out += simple(q, depth + 1)
    return out


def axes(area: Polygon):
    """straight pieces of the DBGT road axes near the area: (LineString, unit direction)"""
    segs = []
    for f in dbgt("01_elemento_stradale"):
        g = local(f["geometry"])
        for line in (g if isinstance(g, list) else [g]):
            if not line.intersects(area):
                continue
            # consecutive vertices while the direction stays within 12 degrees of the run's: one straight piece
            c = [q for k, q in enumerate(line.coords) if k == 0 or math.dist(q, line.coords[k - 1]) > 0.05]
            start = 0
            for k in range(1, len(c) + 1):
                if k < len(c):
                    if k - 1 == start:
                        continue
                    d0 = math.atan2(c[k - 1][1] - c[start][1], c[k - 1][0] - c[start][0])
                    d1 = math.atan2(c[k][1] - c[k - 1][1], c[k][0] - c[k - 1][0])
                    if abs((d1 - d0 + math.pi) % (2 * math.pi) - math.pi) < math.radians(12):
                        continue
                if k - 1 > start:
                    a, b = c[start], c[k - 1]
                    L = math.dist(a, b)
                    if L > 0.3:
                        segs.append((LineString(c[start:k]), ((b[0] - a[0]) / L, (b[1] - a[1]) / L)))
                start = k - 1
    return segs


def regions(segs, area: Polygon):
    """the area split by nearest axis piece (Voronoi of points every 1.5 m along the axes)"""
    pts, owner = [], []
    for i, (line, _) in enumerate(segs):
        n = max(2, int(line.length / 1.5) + 1)
        for k in range(n):
            pts.append(line.interpolate(k / (n - 1), normalized=True))
            owner.append(i)
    from shapely import STRtree
    cells = voronoi_polygons(MultiPoint(pts), extend_to=area.buffer(50))
    tree = STRtree(pts)
    by = {}
    for cell in cells.geoms:
        j = tree.query(cell, predicate="contains")
        if len(j):
            by.setdefault(owner[int(j[0])], []).append(cell)
    return {i: unary_union(c) for i, c in by.items()}


def surface(material, colour, poly: Polygon, angle_deg, offset=None):
    ring = [(round(x, 2), round(z, 2)) for x, z in poly.exterior.coords[:-1]]
    s = {"material": material, "color": colour, "angle": round(angle_deg, 2), "polygon": ring}
    if offset is not None:
        s["offset"] = [0.0, round(offset, 3)]
    return s


def uv_v(angle_deg, x, z):
    a = math.radians(angle_deg)
    return x * math.sin(a) + z * math.cos(a)


def lay(S, B, segs, reg):
    """the streets S laid as in the photo: a pavement along the houses B where the street is at least NARROW wide,
    its kerb, cubetti in the rest; each piece along the axis piece of its region (axes, regions), the pavement's
    texture starting on the house front. Yields (material, polygon, angle, offset)."""
    wide = S.buffer(-NARROW / 2, join_style="mitre").buffer(NARROW / 2, join_style="mitre")
    house = B.buffer(PAVEMENT, join_style="mitre")
    SW = S.intersection(wide).intersection(house)
    K = S.intersection(wide).intersection(B.buffer(PAVEMENT + KERB, join_style="mitre")).difference(house)
    C = S.difference(SW).difference(K)
    for i, cell in reg.items():
        line, (tx, tz) = segs[i]
        base = math.degrees(math.atan2(-tz, tx))             # u along the street
        n = (-tz, tx)                                        # direction of +v at this angle
        for material, geom in (("porfido_marciapiede", SW), ("cordolo_granito", K), ("sanpietrini", C)):
            piece = geom.intersection(cell)
            for p in parts(piece):
                for q in simple(p.simplify(0.04)):
                    if q.area < 0.05:
                        continue
                    ang, off = base, None
                    if material != "sanpietrini":
                        # +v from the house to the street: the axis is on the +v side of the piece
                        c = q.representative_point()
                        a = line.interpolate(line.project(c))
                        if (a.x - c.x) * n[0] + (a.y - c.y) * n[1] < 0:
                            ang = base + 180.0
                        vmin = min(uv_v(ang, x, z) for x, z in q.exterior.coords)
                        # the house-side edge: v = 0 on the front (pavement), v = 0 on the pavement edge (kerb)
                        off = -vmin
                    yield material, q, ang, off


# The grass bank south of the canal bridge, down to the cycle path (client/src/rotonda.ts
# slopePavingCut): the DBGT road area there is the bridge apron, not an old-town street, and
# the owner had the sanpietrini beside the wooden passerella removed (2026-12-19). The client
# also cuts this outline at runtime, so the published hero data needs no rebuild for it.
SLOPE_BANK = [(3515.8, -149.4), (3524.1, -139.9), (3532.2, -129.8), (3526.1, -124.2),
              (3520.0, -118.5), (3509.3, -125.6), (3498.6, -132.6), (3507.2, -141.0)]


def main():
    per = Polygon(PERIMETER)
    near = per.buffer(15)
    B = buildings(near)
    print("buildings", round(B.area))

    roads, squares, lungomare = [], [], []
    for f in dbgt("01_area_stradale"):
        g = local(f["geometry"])
        if not g.intersects(near):
            continue
        name = (f["properties"].get("nomeesamm") or "").upper()
        if "PROVINCIALE" in name:
            lungomare.append(g)
        elif name.startswith(("PIAZZA", "LARGO")):
            squares.append(g)
        else:
            roads.append(g)
    for f in dbgt("01_area_circolazione_pedonale"):
        g = local(f["geometry"])
        if not g.intersects(near):
            continue
        (squares if not g.buffer(-2.5).is_empty else roads).append(g)   # wider than 5 m: a square or the promenade
    R0 = unary_union(roads)
    R = unary_union([R0, R0.buffer(3.0, join_style="mitre").intersection(B.buffer(3.0))])   # up to the house fronts
    excl = unary_union([unary_union(squares).buffer(0.3), unary_union(lungomare).buffer(1.0), asphalt(), other_heroes(),
                        Polygon(SLOPE_BANK).buffer(0.5)])
    S = R.intersection(per).difference(excl).difference(B.buffer(0.02))
    S = S.buffer(0.05).buffer(-0.05)            # close slivers between the pieces subtracted
    print("streets", round(S.area), "m2")

    segs = axes(near)
    reg = regions(segs, near)
    print("axis pieces", len(segs), "regions", len(reg))
    out = {k: [] for k in BANDS}
    total = {"porfido_marciapiede": 0.0, "cordolo_granito": 0.0, "sanpietrini": 0.0}
    for material, q, ang, off in lay(S, B, segs, reg):
        zc = q.centroid.y
        band = next(k for k, (z0, z1) in BANDS.items() if z0 <= zc < z1)
        out[band].append(surface(material, COLOUR_CUBETTI if material == "sanpietrini" else COLOUR_STONE, q, ang, off))
        total[material] += q.area
    print({k: round(v) for k, v in total.items()})
    for key, surfs in out.items():
        z0, z1 = BANDS[key]
        mid = per.intersection(box(3000, max(z0, -1030), 3700, min(z1, -30)))
        cx, cz = mid.centroid.x, mid.centroid.y
        hero = {
            "id": key, "name": NAMES[key], "centre": [round(cx, 1), round(cz, 1)],
            "radius": 0, "exclude": 0, "grid": 2.0, "one_layer": True, "balcony_share": 0.0, "benches": False, "wall_lanterns": False,
            "osm_names": [], "trees": [], "props": [], "surfaces": surfs,
            "sources": [
                {"photo": "survey:photo of an old-town pavement by the contributor (GitHub francescofarris3-droid), December 2026, CC BY-SA 4.0",
                 "note": "1 m pavement of rectangular porphyry setts, granite kerb strip, cubetti in fan arcs; "
                         "textures client/public/textures/marciapiede.jpg and cordolo.jpg"},
                {"photo": "ppr:Regione Sardegna, Piano Paesaggistico Regionale, centri di antica e prima formazione "
                          "(centri_antica_prima_formaz_rev), Carloforte",
                 "note": "the perimeter of the old town"},
                {"photo": "dbgt:Regione Sardegna DBGT 10k, area stradale, elemento stradale and area di circolazione "
                          "pedonale layers", "note": "the streets, their axes (laying direction) and the squares left out"},
                {"photo": "osm:building outlines of the game (OpenStreetMap contributors, ODbL)",
                 "note": "the house fronts the pavements run along"},
            ],
        }
        (HEROES / f"{key}.json").write_text(json.dumps(hero, ensure_ascii=False, separators=(",", ":")) + "\n")
        print(key, len(surfs), "surfaces, centre", hero["centre"])


if __name__ == "__main__":
    main()
