import heapq
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import build_nav as bn  # noqa: E402

BASE = (39.1400, 8.3000)          # near Carloforte; 0.001 deg lat ~ 111 m


def pt(dx, dy):
    """(lat, lon) roughly dx metres east, dy metres north of BASE"""
    return (BASE[0] + dy / 111_000, BASE[1] + dx / 86_000)


def elements(ways, geometry=False):
    """Overpass-like dump from [(tags, [(lat, lon), ...]), ...]; shared
    coordinates share a node id, as in OSM."""
    ids, els = {}, []
    for tags, pts in ways:
        if geometry:
            els.append({"type": "way", "tags": tags,
                        "geometry": [{"lat": la, "lon": lo} for la, lo in pts]})
            continue
        nodes = []
        for la, lo in pts:
            if (la, lo) not in ids:
                ids[(la, lo)] = len(ids) + 1
                els.append({"type": "node", "id": ids[(la, lo)], "lat": la, "lon": lo})
            nodes.append(ids[(la, lo)])
        els.append({"type": "way", "tags": tags, "nodes": nodes})
    return {"osm3s": {"timestamp_osm_base": "2026-12-09T14:48:06Z"}, "elements": els}


def route(graph, start, goal, car):
    """Dijkstra distance (m) between the nodes nearest start/goal, or None."""
    mode = bn.CAR if car else bn.FOOT
    usable = {i for a, b, flags, *_ in graph["edges"] if flags & mode
              for i in (a, b)}

    def nearest(p):
        return min(usable,
                   key=lambda i: (graph["nodes"][i][0] - p[0]) ** 2
                   + (graph["nodes"][i][1] - p[1]) ** 2)
    adj = defaultdict(list)
    for a, b, flags, *_ in graph["edges"]:
        (x0, z0), (x1, z1) = graph["nodes"][a], graph["nodes"][b]
        w = math.hypot(x1 - x0, z1 - z0)
        if car:
            if not flags & bn.CAR:
                continue
            adj[a].append((b, w))
            if not flags & bn.ONEWAY:
                adj[b].append((a, w))
        elif flags & bn.FOOT:
            adj[a].append((b, w))
            adj[b].append((a, w))
    src, dst = nearest(start), nearest(goal)
    dist, pq = {src: 0.0}, [(0.0, src)]
    while pq:
        d, u = heapq.heappop(pq)
        if u == dst:
            return d
        if d > dist.get(u, math.inf):
            continue
        for v, w in adj[u]:
            if d + w < dist.get(v, math.inf):
                dist[v] = d + w
                heapq.heappush(pq, (d + w, v))
    return dist.get(dst)


def test_projection():
    x, z = bn.to_local(0.0, 9.0)      # equator on the UTM 32 central meridian
    assert abs(x - (500000 - bn.ORIGIN[0])) < 0.01
    assert abs(z - bn.ORIGIN[1]) < 0.01
    x, z = bn.to_local(39.1444532, 8.3078274)   # Carloforte ferry terminal
    assert 3300 < x < 3600 and -650 < z < -400


def test_classify_filters():
    c = bn.classify
    assert c({"highway": "tertiary"})[1] == bn.CAR | bn.FOOT
    assert c({"highway": "track"})[1] == bn.CAR | bn.FOOT
    assert c({"highway": "pedestrian"})[1] == bn.FOOT
    assert c({"highway": "steps"})[1] == bn.FOOT
    assert c({"highway": "residential", "access": "private"}) is None
    assert c({"highway": "residential", "access": "no"}) is None
    assert c({"highway": "service", "access": "private", "foot": "yes"})[1] == bn.FOOT
    assert c({"highway": "residential", "motor_vehicle": "no"})[1] == bn.FOOT
    assert c({"highway": "tertiary", "foot": "no"})[1] == bn.CAR
    assert c({"highway": "pedestrian", "motor_vehicle": "yes"})[1] == bn.CAR | bn.FOOT
    assert c({"highway": "construction"}) is None
    assert c({"highway": "residential", "oneway": "yes"})[2] == 1
    assert c({"highway": "residential", "oneway": "-1"})[2] == -1
    assert c({"highway": "residential", "oneway": "no",
              "junction": "roundabout"})[2] == 0
    assert c({"highway": "residential", "junction": "roundabout"})[2] == 1
    assert bn.parse_speed({"maxspeed": "50"}, "residential") == 50
    assert bn.parse_speed({}, "track") == 15


def test_graph_geometry_format_joins_and_oneway():
    # an east-west one-way street crossed by a north-south footway, in the
    # osm_features.json "out geom" flavour (no node ids): the shared vertex
    # coordinate must join them
    g = bn.build_graph(elements([
        ({"highway": "residential", "name": "Via Prova", "oneway": "yes",
          "maxspeed": "50"}, [pt(-100, 0), pt(0, 0), pt(100, 0)]),
        ({"highway": "footway"}, [pt(0, -100), pt(0, 0), pt(0, 100)]),
    ], geometry=True))
    assert g["version"] == 1 and g["generated"] == "2026-12-09"
    assert g["names"][0] == "" and "Via Prova" in g["names"]
    assert "ODbL" in g["source"]
    street = [e for e in g["edges"] if e[4] == g["names"].index("Via Prova")]
    assert street and all(e[2] == bn.CAR | bn.FOOT | bn.ONEWAY and e[3] == 50
                          for e in street)
    # one-way edges are oriented west -> east (allowed car direction)
    assert all(g["nodes"][e[0]][0] < g["nodes"][e[1]][0] for e in street)
    assert all(e[0] < e[1] for e in g["edges"] if not e[2] & bn.ONEWAY)
    # cars: west to east works, east to west does not; on foot both do
    west = bn.to_local(*pt(-100, 0))
    east = bn.to_local(*pt(100, 0))
    assert route(g, west, east, car=True) is not None
    assert route(g, east, west, car=True) is None
    assert route(g, east, west, car=False) is not None
    # the crossing joins: foot route from the footway onto the street
    north = bn.to_local(*pt(0, 100))
    assert route(g, north, east, car=False) is not None


def test_simplification_and_subdivision():
    # collinear intermediate points go, a long straight is subdivided
    g = bn.build_graph(elements([
        ({"highway": "unclassified"},
         [pt(0, 0), pt(100, 0), pt(200, 0), pt(400, 0)]),
    ]))
    lengths = [math.hypot(g["nodes"][a][0] - g["nodes"][b][0],
                          g["nodes"][a][1] - g["nodes"][b][1])
               for a, b, *_ in g["edges"]]
    assert lengths and max(lengths) <= bn.MAX_EDGE_M + 0.2
    assert all(e[3] == 40 for e in g["edges"])          # class default speed
    # a real bend is kept
    g = bn.build_graph(elements([
        ({"highway": "path"}, [pt(0, 0), pt(100, 0), pt(100, 100)]),
    ]))
    corner = bn.to_local(*pt(100, 0))
    assert any(abs(x - corner[0]) < 0.2 and abs(z - corner[1]) < 0.2
               for x, z in g["nodes"])


def test_publish_override_and_raw(tmp_path, monkeypatch):
    override = tmp_path / "nav.json"
    override.write_text('{"version": 1, "nodes": [], "edges": []}')
    monkeypatch.setattr(bn, "OVERRIDE", override)
    monkeypatch.setattr(bn, "RAW", tmp_path / "raw")
    monkeypatch.setattr(bn, "OUT", tmp_path / "world")
    bn.main([])                                          # no raw: copy override
    assert json.loads((tmp_path / "world" / "nav.json").read_text())["version"] == 1

    (tmp_path / "raw").mkdir()
    (tmp_path / "raw" / "osm_features.json").write_text(json.dumps(elements([
        ({"highway": "tertiary", "name": "Via Raw"}, [pt(0, 0), pt(200, 0)]),
    ], geometry=True)))
    bn.main([])                                          # raw present: regenerate
    g = json.loads((tmp_path / "world" / "nav.json").read_text())
    assert "Via Raw" in g["names"] and g["edges"]


def test_committed_override():
    g = json.loads(bn.OVERRIDE.read_text())
    assert bn.OVERRIDE.stat().st_size < 600 * 1024
    assert g["names"][0] == "" and g["version"] == 1
    for a, b, flags, speed, name_idx, class_idx in g["edges"]:
        assert 0 <= a < len(g["nodes"]) and 0 <= b < len(g["nodes"]) and a != b
        assert flags & (bn.CAR | bn.FOOT) and speed > 0
        assert 0 <= name_idx < len(g["names"])
        assert 0 <= class_idx < len(g["classes"])
        if not flags & bn.ONEWAY:
            assert a < b
    comps = bn.components(g)
    assert comps[0] > 0.95 * len(g["nodes"])             # one island-wide graph
    # Piazza Repubblica to the west (Capo Sandalo side) and the south, by car
    # and on foot
    piazza = (3314, -649)
    for goal in ((-3460, -1803), (514, 4501), (2970, -4650)):
        assert route(g, piazza, goal, car=True) is not None
        assert route(g, piazza, goal, car=False) is not None
