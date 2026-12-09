"""Navigation graph (roads and paths) for the in-game navigator / autopilot.

Publishes client/public/world/nav.json. Like build_roads.py this runs from
build_models.py, so a merged graph is published by the Pages workflow over a
downloaded world release, without rebuilding the world:

- if data/raw/osm_features.json exists (full pipeline checkout), the graph is
  regenerated from its highway ways and written to client/public/world/nav.json;
- otherwise the committed graph pipeline/overrides/nav.json is copied there.

Regenerating the committed graph from a fresh Overpass download (ways with
node ids, plus the node elements):

    python3 build_nav.py --from-osm /tmp/nav/osm_highways.json \
        --out overrides/nav.json

The osm_features.json flavour ("out geom;") has no shared node ids: ways are
joined on identical (quantised) vertex coordinates instead, which is how the
shared nodes show up in that format.

nav.json schema (version 1), coordinates are game metres (x east, z south of
common.ORIGIN), one decimal:

    {"version": 1,
     "source": "OpenStreetMap contributors (ODbL), osm base <date>",
     "generated": "YYYY-MM-DD",          # date of the OSM data used
     "names": ["", "Via Roma", ...],     # street names; index 0 = unnamed
     "classes": ["tertiary", ...],       # highway classes (extra field)
     "nodes": [[x, z], ...],
     "edges": [[a, b, flags, speedKmh, nameIdx, classIdx], ...]}

flags: bit 1 = cars allowed, bit 2 = pedestrians allowed, bit 4 = one-way for
cars, only a -> b (pedestrians still go both ways when bit 2 is set). Two-way
edges always have a < b; one-way edges are oriented along the allowed car
direction, so a > b is possible there. speedKmh is the maxspeed tag when
present, else a per-class default (advisory speed for autopilot / ETA; the
class, via classIdx, lets the client add its own penalties, e.g. tracks and
steps). The geometry of a route is the node sequence: junction nodes and
attribute changes are kept, intermediate points are Douglas-Peucker
simplified (1.5 m) and long straights are subdivided so no edge is longer
than ~35 m (25 m would push the file past 680 KiB:
the network is ~325 km long).

Filtering: cars get primary..living_street, service and track; pedestrians
get everything kept, including pedestrian, footway, path, steps and cycleway
(pedestrian/footway/path/steps are foot-only unless motor_vehicle says yes).
access=no/private excludes a way unless a mode-specific tag overrides it;
motor_vehicle/vehicle=no removes cars, foot=no removes pedestrians. oneway
(yes/1/-1, or junction=roundabout) applies to cars only.

Standard library only (the UTM 32N projection is implemented here), so this
also runs outside the pipeline venv.
"""
from __future__ import annotations

import argparse
import json
import math
import shutil
from collections import Counter, defaultdict
from pathlib import Path

try:  # single source of truth when the pipeline deps are installed
    from common import ORIGIN, OUT, RAW
except Exception:  # stdlib-only fallback, keep in sync with common.py
    ROOT = Path(__file__).resolve().parent.parent
    ORIGIN = (436750.0, 4332500.0)
    OUT = ROOT / "client" / "public" / "world"
    RAW = ROOT / "data" / "raw"

OVERRIDE = Path(__file__).resolve().parent / "overrides" / "nav.json"

CAR, FOOT, ONEWAY = 1, 2, 4
SIMPLIFY_M = 1.5        # Douglas-Peucker tolerance for intermediate points
MAX_EDGE_M = 35.0       # subdivide longer segments (autopilot waypoints);
                        # 25 m would push nav.json past 680 KiB (325 km of network)

# highway class -> (cars by default, pedestrians by default, default speed km/h)
CLASSES = {
    "motorway": (True, False, 90), "trunk": (True, False, 70),
    "primary": (True, True, 60), "secondary": (True, True, 50),
    "tertiary": (True, True, 50), "unclassified": (True, True, 40),
    "residential": (True, True, 30), "living_street": (True, True, 10),
    "service": (True, True, 15), "track": (True, True, 15),
    "pedestrian": (False, True, 5), "footway": (False, True, 5),
    "path": (False, True, 5), "steps": (False, True, 3),
    "cycleway": (False, True, 15),
}
DENIED = {"no", "private"}
ALLOWED = {"yes", "designated", "permissive", "destination", "customers"}


# ---------------------------------------------------------------- projection
def to_local(lat: float, lon: float) -> tuple[float, float]:
    """WGS84 lat/lon -> game (x, z) metres: UTM 32N (EPSG:32632) minus ORIGIN,
    z flipped south. Transverse Mercator series (Snyder), mm-accurate here."""
    a, f = 6378137.0, 1 / 298.257223563
    e2 = f * (2 - f)
    ep2 = e2 / (1 - e2)
    k0, lon0 = 0.9996, math.radians(9.0)          # UTM zone 32 central meridian
    phi, lam = math.radians(lat), math.radians(lon)
    sinp, cosp, tanp = math.sin(phi), math.cos(phi), math.tan(phi)
    n = a / math.sqrt(1 - e2 * sinp ** 2)
    t, c = tanp ** 2, ep2 * cosp ** 2
    A = (lam - lon0) * cosp
    m = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
             - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * phi)
             + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * phi)
             - (35 * e2 ** 3 / 3072) * math.sin(6 * phi))
    east = 500000 + k0 * n * (A + (1 - t + c) * A ** 3 / 6
                              + (5 - 18 * t + t ** 2 + 72 * c - 58 * ep2) * A ** 5 / 120)
    north = k0 * (m + n * tanp * (A ** 2 / 2 + (5 - t + 9 * c + 4 * c ** 2) * A ** 4 / 24
                                  + (61 - 58 * t + t ** 2 + 600 * c - 330 * ep2) * A ** 6 / 720))
    return east - ORIGIN[0], -(north - ORIGIN[1])


# ------------------------------------------------------------------- tagging
def parse_speed(tags: dict, cls: str) -> int:
    raw = str(tags.get("maxspeed", "")).strip().lower()
    if raw.isdigit():
        return int(raw)
    if raw in ("it:urban", "urban"):
        return 50
    if raw in ("it:rural", "rural"):
        return 90
    if raw == "walk":
        return 5
    return CLASSES[cls][2]


def classify(tags: dict):
    """(class, flags without oneway, oneway) or None to drop the way.
    oneway: 0 both ways, +1 along the way direction, -1 against it (cars)."""
    cls = tags.get("highway")
    if cls not in CLASSES:
        return None
    car, foot, _ = CLASSES[cls]
    access = tags.get("access")
    for key in ("motor_vehicle", "motorcar", "vehicle"):
        v = tags.get(key)
        if v in DENIED:
            car = False
        elif v in ALLOWED and key != "vehicle":
            car = True
    if tags.get("foot") in DENIED:
        foot = False
    elif tags.get("foot") in ALLOWED:
        foot = True
    if access in DENIED:                      # mode tags above override this
        if tags.get("motor_vehicle") not in ALLOWED and tags.get("motorcar") not in ALLOWED:
            car = False
        if tags.get("foot") not in ALLOWED:
            foot = False
    if not car and not foot:
        return None
    ow = str(tags.get("oneway", "")).strip().lower()
    if ow in ("yes", "true", "1"):
        oneway = 1
    elif ow == "-1":
        oneway = -1
    elif ow in ("no", "false", "0"):
        oneway = 0
    elif tags.get("junction") == "roundabout":
        oneway = 1
    else:
        oneway = 0
    return cls, (CAR if car else 0) | (FOOT if foot else 0), oneway


# -------------------------------------------------------------------- input
def read_ways(data: dict) -> list[dict]:
    """Normalise an Overpass JSON dump to ways with local-metre vertices.
    Handles both node-id ways (with node elements) and geometry ways
    (osm_features.json). Vertex identity: node id when available, else the
    quantised coordinate, so shared junctions join up either way."""
    coords = {e["id"]: (e["lat"], e["lon"]) for e in data.get("elements", [])
              if e.get("type") == "node"}
    ways = []
    for e in data.get("elements", []):
        if e.get("type") != "way" or "highway" not in e.get("tags", {}):
            continue
        pts = []                              # (identity, x, z)
        if e.get("geometry"):
            raw = [(None, p["lat"], p["lon"]) for p in e["geometry"]]
        elif e.get("nodes"):
            raw = [(nid, *coords[nid]) for nid in e["nodes"] if nid in coords]
        else:
            continue
        for nid, lat, lon in raw:
            x, z = to_local(lat, lon)
            q = (round(x * 10), round(z * 10))
            pts.append((nid if nid is not None else q, q[0] / 10, q[1] / 10))
        # drop consecutive duplicates (same junction or same quantised point)
        pts = [p for i, p in enumerate(pts)
               if i == 0 or (p[1], p[2]) != (pts[i - 1][1], pts[i - 1][2])]
        if len(pts) >= 2:
            ways.append({"tags": e["tags"], "pts": pts})
    return ways


# ------------------------------------------------------------------ geometry
def simplify(pts: list[tuple[float, float]], tol: float = SIMPLIFY_M):
    """Douglas-Peucker, endpoints kept."""
    if len(pts) <= 2:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        (x0, z0), (x1, z1) = pts[i], pts[j]
        dx, dz = x1 - x0, z1 - z0
        length = math.hypot(dx, dz)
        worst, at = tol, -1
        for k in range(i + 1, j):
            if length == 0:
                d = math.hypot(pts[k][0] - x0, pts[k][1] - z0)
            else:
                d = abs(dz * pts[k][0] - dx * pts[k][1] + x1 * z0 - z1 * x0) / length
            if d > worst:
                worst, at = d, k
        if at >= 0:
            keep[at] = True
            stack += [(i, at), (at, j)]
    return [p for p, k in zip(pts, keep) if k]


def subdivide(pts, max_len: float = MAX_EDGE_M):
    """Insert points so no segment is longer than max_len."""
    out = [pts[0]]
    for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
        n = max(1, math.ceil(math.hypot(x1 - x0, z1 - z0) / max_len))
        for i in range(1, n + 1):
            out.append((round(x0 + (x1 - x0) * i / n, 1),
                        round(z0 + (z1 - z0) * i / n, 1)))
    return [p for i, p in enumerate(out) if i == 0 or p != out[i - 1]]


# --------------------------------------------------------------------- graph
def build_graph(data: dict) -> dict:
    ways = []
    for w in read_ways(data):
        c = classify(w["tags"])
        if c is None:
            continue
        cls, flags, oneway = c
        ways.append({**w, "cls": cls, "flags": flags, "oneway": oneway,
                     "name": (w["tags"].get("name") or "").strip(),
                     "speed": parse_speed(w["tags"], cls)})

    # Segments between consecutive vertices, exact duplicates (overlapping
    # ways) removed. A segment: endpoints (identity, x, z), attributes, and
    # oneway relative to p -> q (+1 allowed p->q only, -1 q->p only, 0 both).
    segments, seen_seg = [], set()
    for w in ways:
        for p, q in zip(w["pts"], w["pts"][1:]):
            if p[0] == q[0]:
                continue
            attrs = (w["cls"], w["flags"], w["name"], w["speed"])
            allowed = None
            if w["oneway"] and w["flags"] & CAR:
                allowed = (p[0], q[0]) if w["oneway"] > 0 else (q[0], p[0])
            key = (frozenset((p[0], q[0])), attrs, allowed)
            if key in seen_seg:
                continue
            seen_seg.add(key)
            ow = 0 if allowed is None else (1 if allowed[0] == p[0] else -1)
            segments.append({"p": p, "q": q, "attrs": attrs, "ow": ow})

    adj = defaultdict(list)                   # vertex identity -> segment ids
    for i, seg in enumerate(segments):
        adj[seg["p"][0]].append(i)
        adj[seg["q"][0]].append(i)
    coord = {}
    for seg in segments:
        coord[seg["p"][0]] = (seg["p"][1], seg["p"][2])
        coord[seg["q"][0]] = (seg["q"][1], seg["q"][2])

    def through(vid, came_from, ow_along):
        """Segment id to continue a chain through vertex vid, or None when vid
        is a junction (degree != 2) or the attributes/oneway change there."""
        if len(adj[vid]) != 2:
            return None
        nxt = adj[vid][0] if adj[vid][1] == came_from else adj[vid][1]
        seg, prev = segments[nxt], segments[came_from]
        if seg["attrs"] != prev["attrs"]:
            return None
        ow = seg["ow"] if seg["p"][0] == vid else -seg["ow"]
        return nxt if ow == ow_along else None

    # Maximal chains through degree-2 vertices with constant attributes, so
    # Douglas-Peucker also runs across way boundaries. Chain endpoints are
    # junctions, dead ends and attribute changes.
    chains, visited = [], [False] * len(segments)
    starts = [i for i, seg in enumerate(segments)
              if len(adj[seg["p"][0]]) != 2 or len(adj[seg["q"][0]]) != 2]
    for first in starts + list(range(len(segments))):   # then pure cycles
        if visited[first]:
            continue
        seg = segments[first]
        # start at a junction end when there is one, else anywhere (cycle)
        start_vid = seg["p"][0] if len(adj[seg["p"][0]]) != 2 else seg["q"][0]
        pts, cur, vid = [coord[start_vid]], first, start_vid
        ow_along = None
        while not visited[cur]:
            visited[cur] = True
            seg = segments[cur]
            nxt_vid = seg["q"][0] if seg["p"][0] == vid else seg["p"][0]
            ow_along = seg["ow"] if seg["p"][0] == vid else -seg["ow"]
            pts.append(coord[nxt_vid])
            vid = nxt_vid
            nxt = through(vid, cur, ow_along)
            if nxt is None or visited[nxt]:
                break
            cur = nxt
        if len(pts) >= 2:
            chains.append((pts, segments[first]["attrs"], ow_along or 0))

    names, classes = [""], []
    name_idx, class_idx = {"": 0}, {}
    node_idx: dict[tuple[float, float], int] = {}
    nodes: list[list[float]] = []
    edges: dict[tuple, list] = {}

    def node(p):
        if p not in node_idx:
            node_idx[p] = len(nodes)
            nodes.append([p[0], p[1]])
        return node_idx[p]

    for pts, (cls, flags, name, speed), ow_along in chains:
        if name not in name_idx:
            name_idx[name] = len(names)
            names.append(name)
        if cls not in class_idx:
            class_idx[cls] = len(classes)
            classes.append(cls)
        line = subdivide(simplify(pts))
        for p, q in zip(line, line[1:]):
            a, b = node(p), node(q)
            if a == b:
                continue
            eflags = flags
            if ow_along:
                eflags |= ONEWAY
                if ow_along < 0:              # orient along allowed direction
                    a, b = b, a
            elif a > b:                       # two-way: canonical orientation
                a, b = b, a
            edge = [a, b, eflags, speed, name_idx[name], class_idx[cls]]
            edges[tuple(edge)] = edge         # dedupe exact parallels

    # drop nodes left isolated by dedupe, remap, sort deterministically
    used = sorted({e[0] for e in edges.values()} | {e[1] for e in edges.values()},
                  key=lambda i: nodes[i])
    remap = {old: new for new, old in enumerate(used)}
    nodes = [nodes[i] for i in used]
    # remapping breaks the a<b / oneway orientation rules: restore them
    out_edges = []
    for a, b, flags, speed, ni, ci in edges.values():
        a, b = remap[a], remap[b]
        if not flags & ONEWAY and a > b:
            a, b = b, a
        out_edges.append([a, b, flags, speed, ni, ci])
    out_edges = sorted({tuple(e) for e in out_edges})

    stamp = (data.get("osm3s") or {}).get("timestamp_osm_base", "")
    generated = stamp[:10] if len(stamp) >= 10 else ""
    return {"version": 1,
            "source": "OpenStreetMap contributors (ODbL)"
                      + (f", osm base {stamp}" if stamp else ""),
            "generated": generated,
            "names": names, "classes": classes,
            "nodes": nodes, "edges": [list(e) for e in out_edges]}


def components(graph: dict) -> list[int]:
    """Undirected connected-component sizes, largest first."""
    adj = defaultdict(list)
    for a, b, *_ in graph["edges"]:
        adj[a].append(b)
        adj[b].append(a)
    seen, sizes = set(), []
    for start in range(len(graph["nodes"])):
        if start in seen:
            continue
        stack, size = [start], 0
        seen.add(start)
        while stack:
            size += 1
            for nxt in adj[stack.pop()]:
                if nxt not in seen:
                    seen.add(nxt)
                    stack.append(nxt)
        sizes.append(size)
    return sorted(sizes, reverse=True)


def summarise(graph: dict, path: Path | None = None) -> str:
    comps = components(graph)
    car = sum(1 for e in graph["edges"] if e[2] & CAR)
    foot = sum(1 for e in graph["edges"] if e[2] & FOOT)
    oneway = sum(1 for e in graph["edges"] if e[2] & ONEWAY)
    size = f", {path.stat().st_size // 1024} KiB" if path and path.exists() else ""
    return (f"nav: {len(graph['nodes'])} nodes, {len(graph['edges'])} edges "
            f"({car} car, {foot} foot, {oneway} one-way), {len(graph.get('names', [])) - 1} names, "
            f"{len(comps)} components (largest {comps[0] if comps else 0} nodes){size}")


def dumps_graph(graph: dict) -> str:
    """Compact JSON: coordinates keep one decimal, but a trailing .0 is
    dropped (3314.0 -> 3314, still the same number for the client)."""
    def num(v: float) -> str:
        s = f"{v:.1f}"
        return s[:-2] if s.endswith(".0") else s
    head = {k: graph[k] for k in ("version", "source", "generated", "names", "classes")}
    nodes = ",".join(f"[{num(x)},{num(z)}]" for x, z in graph["nodes"])
    edges = ",".join("[" + ",".join(map(str, e)) + "]" for e in graph["edges"])
    return (json.dumps(head, ensure_ascii=False, separators=(",", ":"))[:-1]
            + f',"nodes":[{nodes}],"edges":[{edges}]}}')


def write_graph(graph: dict, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(dumps_graph(graph))


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--from-osm", type=Path,
                    help="regenerate the graph from this Overpass JSON instead "
                         "of publishing (node-id or geometry ways)")
    ap.add_argument("--out", type=Path, help="output path (default: publish target)")
    args = ap.parse_args(argv)

    if args.from_osm:
        graph = build_graph(json.loads(args.from_osm.read_text()))
        out = args.out or OVERRIDE
        write_graph(graph, out)
        print(f"{summarise(graph, out)} -> {out}")
        return

    out = args.out or OUT / "nav.json"
    raw = RAW / "osm_features.json"
    if raw.exists():
        graph = build_graph(json.loads(raw.read_text()))
        write_graph(graph, out)
        print(f"{summarise(graph, out)} (from {raw}) -> {out}")
    elif OVERRIDE.exists():
        out.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(OVERRIDE, out)
        graph = json.loads(OVERRIDE.read_text())
        print(f"{summarise(graph, out)} (override) -> {out}")
    else:
        print("nav: no raw OSM data and no overrides/nav.json, skipped")


if __name__ == "__main__":
    main()
