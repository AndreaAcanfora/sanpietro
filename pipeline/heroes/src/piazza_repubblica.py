"""Writes pipeline/heroes/piazza_repubblica.json: Piazza della Repubblica, "piazza dei 4 alberi".

Sources: the 2022 orthophoto (tree positions and crowns, building outlines), the 2008 LiDAR (heights),
the owner's photos of summer 2026 (1-3) and of November 2026 (IMG_4087-4102). Left out on purpose:
the wooden Christmas huts, people, flags and the Christmas lights on the cables."""
import json
import math
from pathlib import Path

from shapely.geometry import LineString, Polygon

# axis of Via Vittorio Emanuele (via_vittorio_emanuele.py): the square's slabs are laid square to it
VIA = [(3399.0, -631.4), (3328.0, -646.9)]
ang = math.degrees(math.atan2(VIA[1][1] - VIA[0][1], VIA[1][0] - VIA[0][0]))


def poly_coords(p):
    return [(round(x, 2), round(z, 2)) for x, z in p.exterior.coords[:-1]]


from streets import via_area
via = via_area()
# the square and the first stretch of the street to San Carlo;
# the outline runs under the facades, the buildings hide the excess
# Via Solferino, first stretch: from the square north to Via Garibaldi, as in the contributor's photo of December 2026
# taken from Via Garibaldi (textures and measures: assets/src/tex_solferino.py). Across, east to west: grey stone
# slabs to the house front, a granite band of 21 cm, river cobbles in mortar 2.27 m wide (8 cm east of the middle
# of the street), a granite band, slabs to the house front; at Via Garibaldi a steel drain grate 0.665 m deep
# right across, along the line of the two corners. The house fronts are the game's outlines.
W_N, W_S = (3317.7, -681.6), (3315.6, -667.1)      # west house front: corner on Via Garibaldi, corner on the square
E_N, E_S = (3323.0, -681.5), (3321.2, -667.4)      # east house front
COB, BAND, GRATE = 2.27, 0.21, 0.665


def solferino():
    """the lane's surfaces: each pattern starts on its edge (offset), so the photo's courses run where they should"""
    add = lambda a, b, k=1.0: (a[0] + k * b[0], a[1] + k * b[1])
    dot = lambda a, b: a[0] * b[0] + a[1] * b[1]
    c_n = ((W_N[0] + E_N[0]) / 2, (W_N[1] + E_N[1]) / 2)
    c_s = ((W_S[0] + E_S[0]) / 2, (W_S[1] + E_S[1]) / 2)
    ln = math.dist(c_n, c_s)
    d = ((c_s[0] - c_n[0]) / ln, (c_s[1] - c_n[1]) / ln)           # along the street, north to south
    w = (-d[1], d[0])                                               # across, towards the west house
    g = ((E_N[0] - W_N[0]) / math.dist(W_N, E_N), (E_N[1] - W_N[1]) / math.dist(W_N, E_N))   # the corners' line
    gs = (-g[1], g[0])                                              # square to it, south
    c = add(c_n, w, -0.08)                                          # middle of the cobbles
    # the street between the house fronts, which it runs 0.3 m under, from the grate to the square
    lane = Polygon([add(add(W_N, w, 0.3), d, -2.0), add(add(E_N, w, -0.3), d, -2.0), add(E_S, w, -0.3), add(W_S, w, 0.3)])
    g0 = add(c_n, gs, GRATE)
    lane = lane.intersection(Polygon([add(g0, g, -6), add(g0, g, 6), add(add(g0, g, 6), gs, 30), add(add(g0, g, -6), gs, 30)]))
    deg = lambda v: round(math.degrees(math.atan2(-v[1], v[0])), 3)
    ang, back = deg(d), deg((-d[0], -d[1]))
    u0 = -dot(c_n, d)

    def strip(s0, s1):
        q = Polygon([add(add(c, d, -3), w, s0), add(add(c, d, 30), w, s0), add(add(c, d, 30), w, s1), add(add(c, d, -3), w, s1)])
        return poly_coords(lane.intersection(q))
    # v = position . w with the street's angle; with the angle turned round, v = -position . w and u = -position . d
    vw = dot(c, w)
    out = [
        {"material": "ciottoli", "color": "#808080", "angle": ang, "offset": [round(u0, 3), round(-(vw - COB / 2), 3)],
         "polygon": strip(-COB / 2, COB / 2)},
        # bands: v = 0 on the pavement side
        {"material": "fascia_granito", "color": "#808080", "angle": ang,
         "offset": [round(u0, 3), round(-(vw - COB / 2 - BAND), 3)], "polygon": strip(-COB / 2 - BAND, -COB / 2)},
        {"material": "fascia_granito", "color": "#808080", "angle": back,
         "offset": [round(-u0, 3), round(vw + COB / 2 + BAND, 3)], "polygon": strip(COB / 2, COB / 2 + BAND)},
        # slabs: v = 0 on the granite band, growing towards the house
        {"material": "lastre_solferino", "color": "#808080", "angle": back,
         "offset": [round(-u0, 3), round(vw - COB / 2 - BAND, 3)], "polygon": strip(-4.0, -COB / 2 - BAND)},
        {"material": "lastre_solferino", "color": "#808080", "angle": ang,
         "offset": [round(u0, 3), round(-(vw + COB / 2 + BAND), 3)], "polygon": strip(COB / 2 + BAND, 4.0)},
    ]
    # the grate, between the corners and 0.3 m under both houses; v = 0 on its north edge (Via Garibaldi)
    t0, t1 = -math.dist(W_N, E_N) / 2 - 0.3, math.dist(W_N, E_N) / 2 + 0.3
    grate = [add(c_n, g, t0), add(c_n, g, t1), add(add(c_n, g, t1), gs, GRATE), add(add(c_n, g, t0), gs, GRATE)]
    out.append({"material": "grata", "color": "#808080", "angle": deg(g), "offset": [round(-dot(c_n, g), 3), round(-dot(c_n, gs), 3)],
                "polygon": [(round(x, 2), round(z, 2)) for x, z in grate]})
    return out, lane.union(Polygon(grate))


solferino_surfaces, solferino_area = solferino()

square = Polygon([(3297, -669.5), (3334, -669.5), (3334, -629.0), (3329.5, -626.0), (3312, -630.0), (3297, -633.5)]).difference(via)
square = square.difference(solferino_area)
assert square.geom_type == "Polygon"
surfaces = [
    # pink-beige terrazzo slabs 40 x 40 (photos 4091, 4093, 4095, 4101)
    {"material": "terrazzo", "color": "#c8aa9d", "angle": -ang, "polygon": poly_coords(square)},
    # cobbled lanes with stone edges: south from the square by palazzo 'dai Giurnoli' (photos 4105, 4106) and
    # north towards the stairs (4109)
    # Via Don Nicolo Segni runs SSW from the square to Via Venti Settembre and straight on to Piazza Pegli
    # (OSM way 136507020; walls from the 2008 LiDAR): about 4 m between the houses, cobbles between stone edges
    {"material": "basalt", "color": "#b3ada5", "angle": -11.0,
     # starts on the line of the house fronts on the square (corner of 'dai Giurnoli' to corner of Bunker)
     "polygon": [(3308.57, -632.22), (3312.2, -630.4), (3306.5, -601.5), (3302.5, -601.5)]},
    {"material": "cobbles", "color": "#77716b", "angle": -11.0,
     "polygon": [(3309.27, -631.87), (3311.5, -630.75), (3305.8, -601.5), (3303.2, -601.5)]},
    # Vico di Piazza Carlo Emanuele III: narrow lane from the square between palazzo n. 42 and the houses south of it
    {"material": "basalt", "color": "#9d978f", "angle": 13.0,
     "polygon": [(3326.0, -628.9), (3341.0, -625.4), (3340.6, -623.5), (3326.0, -626.8)]},
    # a row of rose slabs where the square meets Via Vittorio Emanuele (photo 4093 foreground)
    {"material": "terrazzo_pink", "color": "#c48d80", "angle": -ang,
     "polygon": [(3328.6, -652.0), (3329.0, -652.0), (3331.0, -641.4), (3330.6, -641.4)]},
] + solferino_surfaces

# trees: crowns from the orthophoto; the two on the south side have their trunks further apart than the
# crowns, which lean over the square: the cobbled lane opens between them (owner's photos 4104, 4105); the two on the west are Ficus elastica (big leathery
# leaves, photos 4096, 4097), the two on the east have smaller narrow leaves and smooth grey trunks
# (photos 4099-4101, north-east): modelled with the Ficus microcarpa of the waterfront; the south-east one
# has the aerial roots of a rubber fig (photos 4103, 4105)
trees = [
    {"x": 3310.6, "z": -659.6, "r": 6.4, "h": 10.5, "crown": 3.8, "bench": 3.5, "species": "Ficus elastica (rubber fig)"},
    {"x": 3324.2, "z": -657.8, "r": 7.3, "h": 11.5, "crown": 4.3, "bench": 3.5, "species": "ficus_microcarpa"},
    {"x": 3307.6, "z": -642.0, "r": 7.2, "h": 11.5, "crown": 3.8, "bench": 3.5, "species": "Ficus elastica (rubber fig)"},
    {"x": 3322.8, "z": -640.0, "r": 7.6, "h": 12.0, "crown": 3.9, "bench": 3.5, "species": "Ficus elastica (rubber fig)"},
]

props = []
# cables with hanging bell lamps (photos 4089, 4093, 4095): a junction over the middle of the square,
# cables to the corners, then one along the axis of each street
J = (3316.5, -650.5)
for corner in ((3300.0, -657.5), (3298.6, -648.8), (3330.6, -650.8), (3329.6, -642.0)):
    props.append({"kind": "cable", "x": corner[0], "z": corner[1], "x2": J[0], "z2": J[1], "h": 7.4, "sag": 0.35, "lamps": []})
props[0]["lamps"] = [1.0]
props.append({"kind": "cable", "x": 3298.5, "z": -653.4, "x2": 3263.0, "z2": -658.6, "h": 7.2, "sag": 0.4, "lamps": [0.3, 0.75]})
props.append({"kind": "cable", "x": 3330.5, "z": -647.2, "x2": 3364.0, "z2": -639.9, "h": 7.2, "sag": 0.45, "lamps": [0.25, 0.75]})
props.append({"kind": "cable", "x": 3364.0, "z": -639.9, "x2": 3397.0, "z2": -632.8, "h": 7.2, "sag": 0.45, "lamps": [0.5]})

# cast-iron bins (photos 4090, 4095)
props.append({"asset": "bin_cast_iron", "x": 3326.4, "z": -640.8, "yaw": 0.0})
props.append({"asset": "bin_cast_iron", "x": 3297.6, "z": -646.9, "yaw": 0.0})

# bar Tabarka, north-east (photos 4091, 4098, 4100): light grey umbrellas, round tables, light woven chairs,
# a trellis screen with plants towards the red house
for i, x in enumerate((3322.4, 3325.8, 3329.2)):
    props.append({"asset": "cafe_umbrella", "x": x, "z": -663.4, "yaw": 0.12})
for x in (3321.2, 3323.4, 3325.6, 3327.8, 3330.0):
    z = -663.6 + (0.3 if int(x) % 2 else -0.2)
    props.append({"asset": "cafe_table_round", "x": x, "z": z, "yaw": 0.0})
    for dx, yaw in ((-0.62, -math.pi / 2), (0.62, math.pi / 2)):
        props.append({"asset": "cafe_chair_rattan", "x": round(x + dx, 2), "z": round(z, 2), "yaw": yaw})
for z in (-660.4, -662.3):
    props.append({"asset": "lattice_screen", "x": 3331.4, "z": z, "yaw": math.pi / 2})
# bar Bunker (photos 4105, 4106): pergola against the facade, by the cobbled lane
# Bunker: building, pergola and planters are the model assets/models/bunker (photos 4160-4169);
# its wall lanterns on curled brackets: front between n. 22 and the pergola, and on Via Segni
W, U, V = (3312.2, -630.4), (0.973, 0.231), (-0.231, 0.973)
bw = lambda mx, mz: (round(W[0] + mx * U[0] + mz * V[0], 2), round(W[1] + mx * U[1] + mz * V[1], 2))
fx, fz = bw(6.4, 0.0)
props.append({"asset": "lamp_wall_bracket", "x": fx, "z": fz, "yaw": -0.2335, "dy": 4.35})
wx, wz = bw(-0.03, 4.3)
props.append({"asset": "lamp_wall_bracket", "x": wx, "z": wz, "yaw": 1.376, "dy": 4.9})
# planters (4107-4110): terracotta troughs by Tabarka, barrels with prickly pears by AMARSI, white ones by the optician
for x, z in ((3322.4, -666.3), (3324.3, -666.0), (3327.6, -665.7)):
    props.append({"asset": "planter_terracotta", "x": x, "z": z, "yaw": 0.13})
for x, z in ((3312.8, -667.2), (3316.4, -667.6)):
    props.append({"asset": "planter_barrel_cactus", "x": x, "z": z, "yaw": 0.0})
for x, z in ((3299.5, -635.0), (3302.0, -634.4)):
    props.append({"asset": "planter_square_white", "x": x, "z": z, "yaw": 0.0})
props.append({"asset": "bin_cast_iron", "x": 3308.2, "z": -633.6, "yaw": 0.0})
# bar Indere under the north-west ficus (photos 4096, 4097, 4108, 4113): wooden chairs: two umbrellas, tables and chairs
for x in (3305.8, 3311.2):
    props.append({"asset": "cafe_umbrella", "x": x, "z": -665.6, "yaw": 0.1})
for x in (3304.4, 3307.0, 3310.0, 3312.6):
    props.append({"asset": "cafe_table_round", "x": x, "z": -665.6, "yaw": 0.0})
    for dx, yaw in ((-0.6, -math.pi / 2), (0.6, math.pi / 2)):
        props.append({"asset": "cafe_chair_wood", "x": round(x + dx, 2), "z": -665.6, "yaw": yaw})

# wall lanterns on curled brackets where the photos show them
lantern_points = [
    (3331.2, -653.6),   # red house, side on the square (4101, 4102)
    (3328.4, -641.2),   # corner n. 42 (4090, 4102)
    (3309.6, -634.0),   # yellow palazzo, south side (4092)
    (3302.4, -633.3),   # pink house, south side (4093)
    (3300.5, -659.6),   # gelateria palazzo, side on the square (4096)
    (3296.0, -657.9),   # same, towards the church (4095)
    (3294.0, -649.4),   # pink corner with travertine ground floor, towards the church (4095)
    (3322.6, -667.0),   # cream house by the stairs (4097, 4099)
    (3298.4, -646.4),   # Miamar corner, side on the square (4104)
    (3321.4, -670.5),   # lane to the stairs (4109)
]

hero = {
    "id": "piazza_repubblica",
    "name": "Piazza della Repubblica (piazza dei 4 alberi)",
    "centre": [3314.6, -648.8],
    "radius": 30.0,
    "exclude": 26.0,
    "osm_names": ["Piazza della Repubblica"],
    "trees": trees,
    "balcony_share": 0.55,
    "benches": True,
    "props": props,
    "lantern_points": lantern_points,
    "surfaces": surfaces,
    "sources": [
        {"photo": "ortho:Regione Sardegna, volo costa 2022", "note": "tree positions and crown radius at 12 cm/px, outlines"},
        {"photo": "lidar:Regione Sardegna 2008", "note": "canopy height 9-10 m, buildings"},
        {"photo": "survey:photos by the repository owner, Piazza della Repubblica, summer 2026",
         "note": "photos 1 and 3: Ficus with aerial roots, round green iron benches, wall lanterns"},
        {"photo": "survey:photos by the repository owner, Piazza della Repubblica and Via Vittorio Emanuele, November 2026 (IMG_4087-4102)",
         "note": "paving, benches and raised beds, the two species of ficus, cables with hanging lamps, bins, bar furniture"},
        {"photo": "survey:photo of the first stretch of Via Solferino from Via Garibaldi by the contributor (GitHub francescofarris3-droid), December 2026, CC BY-SA 4.0",
         "note": "slabs, granite bands, river cobbles and the drain grate of the lane to Via Garibaldi; textures and measures in assets/src/tex_solferino.py"},
    ],
}
out = Path(__file__).resolve().parent.parent / "piazza_repubblica.json"
out.write_text(json.dumps(hero, indent=1, ensure_ascii=False) + "\n")
print(f"{len(trees)} trees, {len(props)} props, {len(surfaces)} surfaces -> {out.name}")
